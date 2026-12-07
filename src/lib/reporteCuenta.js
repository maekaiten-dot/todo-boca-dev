// src/lib/reporteCuenta.js
// Reporte de cuenta con una persona (Mamá u otro): qué renglones de Pagos entran, cómo se agrupan y
// cómo se exporta (imagen PNG o PDF de hojas A4, dibujados en un canvas, sin librerías).
import { TIPO_A_COBRAR, TIPO_SALDO, FORMAS_SALDO, esCuentaMitad, claveContraparte } from '../api/sheets.js'
import { saldoPago } from '../components/DeudasPorMes.jsx'
import { nombreMesGasto } from './etiquetasGastos.js'
import { LOCAL } from '../config/local.js'

export const normNombre = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()

// Los dos locales. Lo que está a nombre de "Mamá" (mama, mami, mamita…) o de "Mitad de cuadra"
// (mitad, mitad cuadra, mitad de la cuadra…) es la misma cuenta: TODO BOCA Mitad de cuadra.
export const ESQUINA = 'TODO BOCA Esquina', MITAD = 'TODO BOCA Mitad de cuadra'
export const esMitad = esCuentaMitad
export { claveContraparte }
export const nombreContraparte = n => esMitad(n) ? MITAD : String(n || '').trim()
export const nombreLocal = () => LOCAL.id === 'mitad' ? MITAD : ESQUINA
// Colores de cada local en el título: Esquina en azul, Mitad de cuadra en amarillo con borde negro
export const estiloNombre = n => n === ESQUINA ? { color: '#0b3d91' } : n === MITAD ? { color: '#ffcc00', borde: '#000000' } : { color: '#111827' }
export const fmt$ = n => '$' + Math.round(n || 0).toLocaleString('es-AR')
const fechaNum = f => { const [d, m, a] = String(f || '').replace(/^'/, '').split(' ')[0].split('/').map(Number); return a ? a * 10000 + m * 100 + d : 99999999 }

// Renglones que pueden entrar en un reporte: pendientes, sin anular y que no estén en otro reporte cerrado
export const puedeEntrar = p => !p.anulado && !p.reporte && saldoPago(p) > 0
export const ladoDe = p => p.tipo === TIPO_A_COBRAR ? 'cobrar' : 'pagar'

// Con quién se puede armar un reporte: quienes tienen renglones pendientes (primero el de siempre)
// clave / nombre: cómo se agrupa y se muestra cada contraparte (por defecto, Mamá y Mitad de cuadra son una)
export function contrapartes(pagos, primero = '', { clave = claveContraparte, nombre = nombreContraparte } = {}) {
  const m = {}
  for (const p of pagos) {
    if (!puedeEntrar(p) || !String(p.proveedor || '').trim()) continue
    const k = clave(p.proveedor)
    const x = (m[k] ||= { clave: k, nombre: nombre(p.proveedor), cobrar: 0, pagar: 0, n: 0 })
    x[ladoDe(p)] += saldoPago(p); x.n++
  }
  const kp = clave(primero)
  return Object.values(m).sort((a, b) => (b.clave === kp) - (a.clave === kp) || (b.cobrar > 0) - (a.cobrar > 0) || b.n - a.n)
}

function grupoDe(p) {
  if (p.tipo === TIPO_SALDO || /^Saldo del reporte/i.test(p.descripcion || '')) return 'Saldo anterior'
  if (p.articuloId || p.tipo === 'MERCADERÍA') return 'Mercadería'
  return p.etiqueta || 'Gastos'
}

// Una línea del reporte. monto: lo que entra en este reporte (lo que faltaba del renglón).
// art: el artículo de ARTICULOS (nombre completo, INFO y foto); si no está, lo que quedó guardado en PAGOS.
export function lineaDe(p, monto = saldoPago(p), art = null) {
  const esProducto = !!p.articuloId
  const detalle = esProducto ? (art?.nombre || p.articuloNombre || p.articuloId) : (p.descripcion || p.etiqueta || 'Sin descripción')
  const extra = [
    esProducto ? `SKU ${p.articuloId}` : '',
    esProducto ? `${p.cantidad || 1} u.${p.costoUnitario ? ` × ${fmt$(p.costoUnitario)}` : ''}` : '',
    esProducto && String(art?.info || '').trim() ? String(art.info).trim() : '',
    esProducto && p.descripcion && !/^Mercader[ií]a pasada/i.test(p.descripcion) ? p.descripcion : '',
    p.correspondeA ? nombreMesGasto(p.correspondeA) : '',
  ].filter(Boolean)
  const parcial = (p.costoTotal || 0) - monto > 0.5
  if (parcial) extra.push(`total ${fmt$(p.costoTotal)}, ya pagado ${fmt$(p.costoTotal - monto)}`)
  return { idPago: p.idPago, lado: ladoDe(p), grupo: grupoDe(p), fecha: String(p.fechaIngreso || p.fechaPago || '').replace(/^'/, '').split(' ')[0], detalle, extra: extra.join(' · '), monto, producto: esProducto, foto: esProducto ? String(art?.foto || p.articuloFoto || '').trim() : '' }
}

// rep: { id?, fecha, hora?, usuario, contraparte, local, lineas, forma?, lineaSaldo?, estado? }
export function totales(lineas) {
  const totalCobrar = lineas.filter(l => l.lado === 'cobrar').reduce((s, l) => s + l.monto, 0)
  const totalPagar = lineas.filter(l => l.lado === 'pagar').reduce((s, l) => s + l.monto, 0)
  return { totalCobrar, totalPagar, saldo: totalCobrar - totalPagar }
}

// Las dos partes del reporte, con sus grupos y subtotales, en orden de fecha
export function secciones(rep) {
  return [['cobrar', `A COBRAR · a favor de ${rep.local}`], ['pagar', `PAGOS · a favor de ${rep.contraparte}`]].map(([lado, titulo]) => {
    const ls = rep.lineas.filter(l => l.lado === lado).sort((a, b) => fechaNum(a.fecha) - fechaNum(b.fecha) || String(a.idPago).localeCompare(String(b.idPago)))
    const grupos = []
    for (const l of ls) { let g = grupos.find(x => x.nombre === l.grupo); if (!g) grupos.push(g = { nombre: l.grupo, lineas: [], total: 0 }); g.lineas.push(l); g.total += l.monto }
    return { lado, titulo, grupos, total: ls.reduce((s, l) => s + l.monto, 0), n: ls.length }
  }).filter(s => s.n)
}

export function textoSaldo(rep) {
  const { saldo } = totales(rep.lineas)
  if (Math.abs(saldo) < 0.5) return 'Quedan a mano: no se deben nada'
  return saldo > 0 ? `${rep.contraparte} le debe a ${rep.local} ${fmt$(saldo)}` : `${rep.local} le debe a ${rep.contraparte} ${fmt$(-saldo)}`
}
export function textoForma(rep) {
  if (!rep.forma) return ''
  if (rep.forma === 'PROXIMO') return `La diferencia pasa al próximo reporte${rep.lineaSaldo ? ` (renglón ${rep.lineaSaldo})` : ''}`
  return FORMAS_SALDO[rep.forma] || rep.forma
}
// Sin tildes ni espacios: algunos navegadores descartan el nombre y bajan "download"
export const nombreArchivo = (rep, ext) => `Cuenta ${rep.contraparte} ${rep.id || 'borrador'} ${String(rep.fecha).replace(/\//g, '-')}`
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') + `.${ext}`

// ── Dibujo ─────────────────────────────────────────────────────────────────────
// Hoja A4 a 150 dpi. Con paginar: varias hojas de 1240 × 1754 (para el PDF); si no, una sola imagen alta.
const ANCHO = 1240, ALTO = 1754, MARGEN = 80, FOTO = 96, FUENTE = 'Barlow, Arial, sans-serif'
const C = { texto: '#111827', suave: '#6b7280', linea: '#e5e7eb', cobrar: '#0f766e', pagar: '#b45309', fondoCobrar: '#ecfdf5', fondoPagar: '#fff7ed', fondoSaldo: '#f3f4f6' }

function cortar(ctx, texto, ancho) {
  const palabras = String(texto).split(' '), out = []
  let linea = ''
  for (const w of palabras) {
    const prueba = linea ? `${linea} ${w}` : w
    if (ctx.measureText(prueba).width > ancho && linea) { out.push(linea); linea = w } else linea = prueba
  }
  if (linea) out.push(linea)
  return out.length ? out : ['']
}

// Bloques a dibujar, cada uno con su alto: así se reparten en hojas sin cortar una línea al medio
function bloques(ctx, rep, imagenes = new Map()) {
  const B = []
  const t = totales(rep.lineas)
  const xImporte = ANCHO - MARGEN, anchoDetalle = ANCHO - MARGEN * 2 - 150 - 210
  B.push({ h: 70, dibujar: (c, y) => {
    // Título: "TODO BOCA Esquina · TODO BOCA Mitad de cuadra", cada local con su color
    let x = MARGEN
    c.font = `700 42px ${FUENTE}`; c.lineJoin = 'round'
    for (const [txt, est] of [[rep.local, estiloNombre(rep.local)], [' · ', { color: '#6b7280' }], [rep.contraparte, estiloNombre(rep.contraparte)]]) {
      if (est.borde) { c.strokeStyle = est.borde; c.lineWidth = 3.5; c.strokeText(txt, x, y + 50) }
      c.fillStyle = est.color; c.fillText(txt, x, y + 50)
      x += c.measureText(txt).width
    }
  } })
  B.push({ h: 46, dibujar: (c, y) => {
    c.font = `600 26px ${FUENTE}`
    c.fillStyle = rep.id ? C.texto : '#b91c1c'
    const cab = rep.id ? `Reporte ${rep.id}${rep.estado === 'REABIERTO' ? ' (reabierto)' : ''}` : 'BORRADOR — sin cerrar'
    c.fillText(cab, MARGEN, y + 30)
    const w = c.measureText(cab).width
    c.fillStyle = C.suave; c.font = `400 26px ${FUENTE}`
    c.fillText(` · ${rep.fecha}${rep.hora ? ` ${String(rep.hora).slice(0, 5)}` : ''} · hecho por ${rep.usuario || '—'}`, MARGEN + w, y + 30)
  } })
  B.push({ h: 30, dibujar: () => {} })
  for (const s of secciones(rep)) {
    const color = s.lado === 'cobrar' ? C.cobrar : C.pagar, fondo = s.lado === 'cobrar' ? C.fondoCobrar : C.fondoPagar
    B.push({ h: 64, junto: 2, dibujar: (c, y) => {
      c.fillStyle = fondo; c.fillRect(MARGEN, y + 6, ANCHO - MARGEN * 2, 52)
      c.fillStyle = color; c.font = `700 28px ${FUENTE}`; c.fillText(s.titulo, MARGEN + 16, y + 42)
      c.textAlign = 'right'; c.fillText(`${s.lado === 'pagar' ? '− ' : ''}${fmt$(s.total)}`, xImporte - 16, y + 42); c.textAlign = 'left'
    } })
    for (const g of s.grupos) {
      if (s.grupos.length > 1 || g.nombre !== 'Mercadería') B.push({ h: 48, junto: 1, dibujar: (c, y) => {
        c.fillStyle = C.texto; c.font = `700 24px ${FUENTE}`; c.fillText(g.nombre, MARGEN + 8, y + 34)
        c.fillStyle = C.suave; c.font = `400 22px ${FUENTE}`; c.textAlign = 'right'
        c.fillText(`${g.lineas.length} ${g.lineas.length === 1 ? 'línea' : 'líneas'} · ${fmt$(g.total)}`, xImporte, y + 34); c.textAlign = 'left'
      } })
      for (const l of g.lineas) {
        // Los productos llevan su foto (o un recuadro vacío) entre la fecha y el texto
        const xTexto = MARGEN + 160 + (l.producto ? FOTO + 18 : 0), anchoTexto = anchoDetalle - (l.producto ? FOTO + 18 : 0)
        ctx.font = `400 24px ${FUENTE}`
        const det = cortar(ctx, l.detalle, anchoTexto)
        ctx.font = `400 20px ${FUENTE}`
        const ext = l.extra ? cortar(ctx, l.extra, anchoTexto) : []
        const h = Math.max(l.producto ? FOTO + 28 : 78, 40 + (det.length - 1) * 32 + (ext.length ? 28 + (ext.length - 1) * 26 : 0) + 22)
        B.push({ h, dibujar: (c, y) => {
          c.fillStyle = C.suave; c.font = `400 22px ${FUENTE}`; c.fillText(l.fecha || '—', MARGEN + 8, y + 40)
          c.fillStyle = C.texto; c.font = `400 24px ${FUENTE}`
          det.forEach((t2, k) => c.fillText(t2, xTexto, y + 40 + k * 32))
          c.fillStyle = C.suave; c.font = `400 20px ${FUENTE}`
          ext.forEach((t2, k) => c.fillText(t2, xTexto, y + 40 + (det.length - 1) * 32 + 28 + k * 26))
          if (l.producto) {
            const img = imagenes.get(l.foto), x0 = MARGEN + 160, y0 = y + 12
            c.fillStyle = '#f3f4f6'; c.fillRect(x0, y0, FOTO, FOTO)
            if (img) {   // la foto entera dentro del cuadrado, sin deformarla
              const k = Math.min(FOTO / img.naturalWidth, FOTO / img.naturalHeight), w = img.naturalWidth * k, hh = img.naturalHeight * k
              c.drawImage(img, x0 + (FOTO - w) / 2, y0 + (FOTO - hh) / 2, w, hh)
            } else { c.fillStyle = '#9ca3af'; c.font = `400 16px ${FUENTE}`; c.textAlign = 'center'; c.fillText('sin foto', x0 + FOTO / 2, y0 + FOTO / 2 + 6); c.textAlign = 'left' }
            c.strokeStyle = C.linea; c.strokeRect(x0 + 0.5, y0 + 0.5, FOTO - 1, FOTO - 1)
          }
          c.font = `600 24px ${FUENTE}`; c.fillStyle = color; c.textAlign = 'right'
          c.fillText(`${l.lado === 'pagar' ? '− ' : ''}${fmt$(l.monto)}`, xImporte - 8, y + 40); c.textAlign = 'left'
          c.fillStyle = C.suave; c.font = `400 16px ${FUENTE}`; c.textAlign = 'right'; c.fillText(l.idPago, xImporte - 8, y + 64); c.textAlign = 'left'
          c.strokeStyle = C.linea; c.lineWidth = 1; c.beginPath(); c.moveTo(MARGEN, y + h - 1); c.lineTo(ANCHO - MARGEN, y + h - 1); c.stroke()
        } })
      }
    }
    B.push({ h: 24, dibujar: () => {} })
  }
  const forma = textoForma(rep)
  ctx.font = `700 34px ${FUENTE}`
  const saldoLineas = cortar(ctx, textoSaldo(rep), ANCHO - MARGEN * 2 - 48), extraSaldo = (saldoLineas.length - 1) * 42
  B.push({ h: 230 + extraSaldo + (forma ? 44 : 0), dibujar: (c, y) => {
    const alto = 210 + extraSaldo + (forma ? 44 : 0)
    c.fillStyle = C.fondoSaldo; c.fillRect(MARGEN, y + 10, ANCHO - MARGEN * 2, alto)
    c.font = `400 28px ${FUENTE}`
    const fila = (txt, val, yy, col) => { c.fillStyle = C.texto; c.fillText(txt, MARGEN + 24, yy); c.fillStyle = col; c.textAlign = 'right'; c.fillText(val, xImporte - 24, yy); c.textAlign = 'left' }
    fila(`A cobrar (a favor de ${rep.local})`, fmt$(t.totalCobrar), y + 60, C.cobrar)
    fila(`Pagos (a favor de ${rep.contraparte})`, `− ${fmt$(t.totalPagar)}`, y + 104, C.pagar)
    c.strokeStyle = '#9ca3af'; c.beginPath(); c.moveTo(MARGEN + 24, y + 124); c.lineTo(ANCHO - MARGEN - 24, y + 124); c.stroke()
    c.font = `700 34px ${FUENTE}`; c.fillStyle = C.texto
    saldoLineas.forEach((t2, k) => c.fillText(t2, MARGEN + 24, y + 174 + k * 42))
    if (forma) { c.font = `400 26px ${FUENTE}`; c.fillStyle = C.suave; c.fillText(forma, MARGEN + 24, y + 218 + extraSaldo) }
  } })
  return B
}

// Devuelve una lista de canvas: una hoja A4 cada uno (paginar) o uno solo con todo
// Fotos para dibujar en el canvas. Se piden con CORS: si el servidor de la foto no lo permite, esa
// foto sale como "sin foto" (si no, el canvas quedaría bloqueado y no se podría exportar).
const cacheFotos = new Map()
function cargarFoto(url) {
  if (!cacheFotos.has(url)) cacheFotos.set(url, new Promise(ok => {
    const img = new Image(), fin = r => { clearTimeout(t); ok(r) }
    const t = setTimeout(() => fin(null), 8000)
    img.crossOrigin = 'anonymous'
    img.onload = () => fin(img.naturalWidth ? img : null)
    img.onerror = () => fin(null)
    img.src = url
  }))
  return cacheFotos.get(url)
}
async function cargarFotos(urls) {
  const unicas = [...new Set(urls)]
  const imgs = await Promise.all(unicas.map(cargarFoto))
  return new Map(unicas.map((u, k) => [u, imgs[k]]))
}

export async function dibujarReporte(rep, { paginar = false } = {}) {
  try { await document.fonts?.load(`400 24px Barlow`); await document.fonts?.load(`700 24px Barlow`) } catch {}
  const medidor = document.createElement('canvas').getContext('2d')
  const imagenes = await cargarFotos(rep.lineas.map(l => l.foto).filter(Boolean))
  const B = bloques(medidor, rep, imagenes)
  const paginas = []
  if (paginar) {
    const util = ALTO - MARGEN * 2 - 40
    let actual = [], usado = 0
    B.forEach((b, k) => {
      // Un título no queda solo al pie de la hoja: va con lo que lo sigue
      const conSiguientes = b.h + B.slice(k + 1, k + 1 + (b.junto || 0)).reduce((s, x) => s + x.h, 0)
      if (usado + conSiguientes > util && actual.length) { paginas.push(actual); actual = []; usado = 0 }
      actual.push(b); usado += b.h
    })
    if (actual.length) paginas.push(actual)
  } else paginas.push(B)
  return paginas.map((bs, k) => {
    const alto = paginar ? ALTO : bs.reduce((s, b) => s + b.h, 0) + MARGEN * 2
    const cv = document.createElement('canvas')
    cv.width = ANCHO; cv.height = alto
    const c = cv.getContext('2d')
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, ANCHO, alto)
    c.textBaseline = 'alphabetic'
    let y = MARGEN
    for (const b of bs) { c.save(); b.dibujar(c, y); c.restore(); y += b.h }
    if (!rep.id) {   // marca de agua del borrador
      c.save(); c.translate(ANCHO / 2, alto / 2); c.rotate(-Math.PI / 6)
      c.font = `800 150px ${FUENTE}`; c.fillStyle = 'rgba(185,28,28,0.08)'; c.textAlign = 'center'; c.fillText('BORRADOR', 0, 50); c.restore()
    }
    if (paginar) {
      c.font = `400 20px ${FUENTE}`; c.fillStyle = C.suave; c.textAlign = 'right'
      c.fillText(`${rep.id || 'Borrador'} · hoja ${k + 1} de ${paginas.length}`, ANCHO - MARGEN, ALTO - MARGEN / 2)
    }
    return cv
  })
}

const aBlob = (cv, tipo, calidad) => new Promise((ok, mal) => cv.toBlob(b => b ? ok(b) : mal(new Error('CANVAS')), tipo, calidad))

export async function pngDelReporte(rep) {
  const [cv] = await dibujarReporte(rep)
  return aBlob(cv, 'image/png')
}

// PDF mínimo: una imagen JPEG por hoja A4
export async function pdfDelReporte(rep) {
  const hojas = await dibujarReporte(rep, { paginar: true })
  const jpgs = await Promise.all(hojas.map(async cv => ({ bytes: new Uint8Array(await (await aBlob(cv, 'image/jpeg', 0.9)).arrayBuffer()), w: cv.width, h: cv.height })))
  const enc = new TextEncoder(), partes = [], offs = []
  let largo = 0
  const poner = x => { const b = typeof x === 'string' ? enc.encode(x) : x; partes.push(b); largo += b.length }
  const objeto = (n, ...cuerpo) => { offs[n] = largo; poner(`${n} 0 obj\n`); cuerpo.forEach(poner); poner('\nendobj\n') }
  const W = 595.28, H = 841.89
  poner('%PDF-1.4\n')
  const n = jpgs.length
  objeto(1, '<< /Type /Catalog /Pages 2 0 R >>')
  objeto(2, `<< /Type /Pages /Count ${n} /Kids [${jpgs.map((_, k) => `${3 + k * 3} 0 R`).join(' ')}] >>`)
  jpgs.forEach((j, k) => {
    const pag = 3 + k * 3, cont = pag + 1, img = pag + 2
    const flujo = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`
    objeto(pag, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${img} 0 R >> >> /Contents ${cont} 0 R >>`)
    objeto(cont, `<< /Length ${flujo.length} >>\nstream\n${flujo}\nendstream`)
    objeto(img, `<< /Type /XObject /Subtype /Image /Width ${j.w} /Height ${j.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${j.bytes.length} >>\nstream\n`, j.bytes, '\nendstream')
  })
  const total = 3 + n * 3
  const inicioXref = largo
  poner(`xref\n0 ${total}\n0000000000 65535 f \n`)
  for (let k = 1; k < total; k++) poner(`${String(offs[k]).padStart(10, '0')} 00000 n \n`)
  poner(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${inicioXref}\n%%EOF\n`)
  return new Blob(partes, { type: 'application/pdf' })
}

// En el celular abre "Compartir" (WhatsApp…); en la compu lo descarga
export async function compartirODescargar(blob, nombre) {
  const archivo = new File([blob], nombre, { type: blob.type })
  if (navigator.canShare?.({ files: [archivo] })) {
    try { await navigator.share({ files: [archivo], title: nombre }); return 'compartido' }
    catch (e) { if (e?.name === 'AbortError') return 'cancelado' }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = nombre; a.style.display = 'none'; document.body.appendChild(a); a.click()
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url) }, 5000)
  return 'descargado'
}
