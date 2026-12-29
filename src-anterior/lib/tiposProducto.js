// src/lib/tiposProducto.js
// Tipos de producto: POPULAR / ESTÁNDAR / PREMIUM según el precio de venta (ver cortesDePrecio).
// Dentro de cada tipo, la rotación (unidades por semana) se compara contra los de su mismo tipo:
// ALTA / MEDIA / BAJA. Cada casillero tipo × rotación lleva una acción de precio sugerida.
// El tipo se puede forzar a mano por artículo (columna O de ARTICULOS: TIPO).
import { parseMonto } from './montos.js'
import { esRegalo } from './regalos.js'

// "23/9/2026" → número de día
const diaDe = f => { const p = String(f || '').replace(/^'/, '').split(' ')[0].split('/').map(Number); return p[2] ? Math.floor(Date.UTC(p[2], p[1] - 1, p[0]) / 86400000) : null }

const fechaDeDia = n => { const d = new Date(n * 86400000); return `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}` }

export const TIPOS = ['POPULAR', 'ESTANDAR', 'PREMIUM']
export const NOMBRE_TIPO = { POPULAR: 'Popular', ESTANDAR: 'Estándar', PREMIUM: 'Premium' }
export const NIVELES = ['ALTA', 'MEDIA', 'BAJA']
export const NOMBRE_NIVEL = { ALTA: 'Rotación alta', MEDIA: 'Rotación media', BAJA: 'Rotación baja', NUEVO: 'Nuevo', CAMBIO: 'Precio recién cambiado', SIN_STOCK: 'Sin stock' }
export const SEMANAS_VENTANA = 26          // se mira el último medio año
const SEMANAS_MIN = 4                      // con menos historia, el artículo es "nuevo" y no se clasifica por rotación
// Sin ventas en las últimas 8 semanas: no puede ser rotación alta ni media aunque el promedio del
// medio año dé alto (se vendió hace meses y después no). Sin stock además: queda aparte, sin sugerencia de precio.
const DIAS_SIN_VENTAS = 56
const DIAS_TRAS_CAMBIO = 28                // después de cambiar el precio, la rotación se mide solo con lo vendido a ese precio
// Comparación antes / después de un cambio de precio, para que sea pareja:
//   · "antes" mira hasta 8 semanas antes del cambio, pero sin las primeras 4 semanas del producto (el arranque
//     de un producto nuevo vende más y no sirve para comparar);
//   · los dos ritmos se calculan sobre los días con stock (si el dato de stock es confiable);
//   · con menos de 14 días comparables antes del cambio, la comparación se marca como no confiable.
const DIAS_ANTES_MAX = 56, DIAS_LANZAMIENTO = 28, DIAS_ANTES_MIN = 14
                                           // y no se sugiere otro cambio hasta juntar 4 semanas

export const ACCION = {
  POPULAR: { ALTA: 'Probar subir ~10%', MEDIA: 'Mantener · sumar a combos', BAJA: 'Combo o liquidar' },
  ESTANDAR: { ALTA: 'Probar subir 5–10%', MEDIA: 'Mantener', BAJA: 'Revisar exhibición o bajar' },
  PREMIUM: { ALTA: 'Probar subir ~5%', MEDIA: 'Mantener · cuidar el stock', BAJA: 'Bajar o dejar de reponer' },
}

export const esActivo = a => { const d = String(a.disponibilidad || '').toUpperCase(); return !d || d === 'ACTIVO' || d === 'SI' || d === 'TRUE' || d === '1' }
const precioDe = a => parseMonto(a.precioUnitario || 0)
export const tipoManualDe = a => { const t = String(a.tipoManual || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(); return TIPOS.includes(t) ? t : '' }

// Cortes (se recalculan una vez por mes, con las ventas de las 26 semanas hasta el fin del mes pasado):
// · Premium: desde el precio donde arranca el tercio más caro de la facturación (pocos artículos,
//   los más caros: buzos, camisetas oficiales, mates, copas).
// · Popular / Estándar: entre lo que queda debajo, el salto natural de precios más marcado (lo chico
//   de impulso: llaveros, imanes, alfajores, bebidas; y la indumentaria y accesorios medianos).
// Sin ventas para calcular, se usan tercios por cantidad de artículos.
export const hoyArgentina = () => {
  const [d, m, a] = new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }).split('/').map(Number)
  return Math.floor(Date.UTC(a, m - 1, d) / 86400000)
}
const finMesPasado = hoy => { const f = new Date(hoy * 86400000); return Math.floor(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), 1) / 86400000) - 1 }

export function cortesDePrecio(articulos, ventas = [], hoy = hoyArgentina()) {
  const activos = articulos.filter(esActivo).map(a => ({ id: a.id, p: precioDe(a) })).filter(a => a.p > 0)
  const precios = activos.map(a => a.p).sort((a, b) => a - b)
  if (precios.length < 3) return null
  const hasta = finMesPasado(hoy), desde = hasta - SEMANAS_VENTANA * 7
  const fact = {}
  for (const v of ventas) {
    if (v.anulado || !v.articulo) continue
    const d = diaDe(v.fecha); if (d == null || d <= desde || d > hasta) continue
    fact[v.articulo] = (fact[v.articulo] || 0) + (v.precioTotalFinal || v.precioTotal || 0)
  }
  const conFact = activos.filter(a => fact[a.id] > 0).sort((a, b) => a.p - b.p)
  const total = conFact.reduce((s, a) => s + fact[a.id], 0)
  if (!total) return { c1: precios[Math.floor(precios.length / 3)], c2: precios[Math.floor(precios.length * 2 / 3)], n: precios.length, porVentas: false }
  let acc = 0, pCorte = conFact[conFact.length - 1].p
  for (const a of conFact) { acc += fact[a.id]; if (acc >= total * 2 / 3) { pCorte = a.p; break } }
  const c2 = precios.find(p => p > pCorte) ?? pCorte
  // Salto natural (2 grupos) en escala logarítmica entre los precios debajo de Premium
  const x = precios.filter(p => p < c2).map(Math.log)
  let c1 = precios[Math.floor(precios.length / 3)]
  if (x.length >= 2) {
    const s1 = [0], s2 = [0]
    x.forEach(v => { s1.push(s1[s1.length - 1] + v); s2.push(s2[s2.length - 1] + v * v) })
    const ss = (i, j) => s2[j] - s2[i] - (s1[j] - s1[i]) ** 2 / (j - i)
    let mejor = null
    for (let i = 1; i < x.length; i++) {
      if (x[i] === x[i - 1]) continue
      const v = ss(0, i) + ss(i, x.length)
      if (!mejor || v < mejor.v) mejor = { v, i }
    }
    if (mejor) c1 = Math.round(Math.exp(x[mejor.i]))
  }
  return { c1, c2, n: precios.length, porVentas: true, hasta }
}

export function tipoAutomatico(precio, cortes) {
  if (!cortes || !(precio > 0)) return ''
  return precio < cortes.c1 ? 'POPULAR' : precio < cortes.c2 ? 'ESTANDAR' : 'PREMIUM'
}
export const tipoDe = (a, cortes) => tipoManualDe(a) || tipoAutomatico(precioDe(a), cortes)

// Quién paga: dólares, reales, euros o Pix = turista seguro; efectivo en pesos o transferencia =
// local probable; tarjeta y QR los usan los dos (sin dato).
export function claseDePago(metodo) {
  const m = String(metodo || '').toLowerCase()
  if (/d[oó]lar|real|euro|pix/.test(m)) return 'turista'
  if (/transfer|efectivo( pesos| ars)?$|^efectivo$/.test(m.trim())) return 'local'
  return 'mixto'
}


// ventas: con artículos unificados (getHistoricoVentas({ unificar: true })); ingresos: getIngresos
// hoy: número de día. metodosDe: separa "A + B" en los medios de pago de la venta.
// Día desde el que rige el precio actual de cada artículo, si el precio cambió (si no, no figura).
// Primero con el histórico de precios (cambios hechos desde la app); si no hay, con las ventas:
// el primer día de la última racha de ventas al precio actual, si antes se vendió a otro precio.
export function cambiosDePrecio(articulos, ventas, historico = []) {
  const out = {}
  const precioHoy = Object.fromEntries(articulos.map(a => [a.id, Math.round(precioDe(a))]))
  const porArt = {}
  for (const h of historico) if (precioHoy[h.id] != null) (porArt[h.id] ||= []).push(h)
  for (const [id, l] of Object.entries(porArt)) {
    l.sort((a, b) => (diaDe(a.desde) ?? -1) - (diaDe(b.desde) ?? -1))
    let k = l.length - 1
    while (k >= 0 && Math.round(l[k].precio) === precioHoy[id]) k--
    if (k >= 0 && k < l.length - 1) { const d = diaDe(l[k + 1].desde); if (d != null) out[id] = { dia: d, precioAntes: l[k].precio } }
  }
  const vs = {}
  for (const v of ventas) if (!v.anulado && v.articulo && v.cantidad > 0 && precioHoy[v.articulo] != null) (vs[v.articulo] ||= []).push(v)
  // El precio anterior es el último al que se VENDIÓ antes del cambio: si el precio se cambió
  // sin pasar por la app (por ejemplo, directo en la planilla), el histórico no lo tiene.
  for (const [id, c] of Object.entries(out)) {
    const antes = (vs[id] || []).filter(v => { const d = diaDe(v.fecha); return d != null && d < c.dia && Math.round(v.precioUnitario) !== precioHoy[id] })
    if (antes.length) c.precioAntes = antes.reduce((a, b) => (diaDe(b.fecha) >= diaDe(a.fecha) ? b : a)).precioUnitario
  }
  for (const [id, l] of Object.entries(vs)) {
    if (out[id]) continue
    l.sort((a, b) => (diaDe(a.fecha) ?? 0) - (diaDe(b.fecha) ?? 0))
    const ult = l[l.length - 1]
    // Se cambió el precio después de la última venta (todavía no se vendió al precio nuevo)
    if (Math.round(ult.precioUnitario) !== precioHoy[id]) { out[id] = { dia: diaDe(ult.fecha) + 1, precioAntes: ult.precioUnitario, sinVentas: true }; continue }
    let k = l.length - 1
    while (k >= 0 && Math.round(l[k].precioUnitario) === precioHoy[id]) k--
    if (k >= 0) out[id] = { dia: diaDe(l[k + 1].fecha), precioAntes: l[k].precioUnitario }
  }
  return out
}

// stockMap: { id: stock calculado } (opcional). Sin el dato, un artículo sin ventas recientes queda en rotación baja.

const fmt$ = n => '$' + Math.round(n || 0).toLocaleString('es-AR')
// Compara la ganancia bruta por semana antes y después del último cambio de precio (con el costo actual
// para los dos lados y los ritmos sobre días con stock). Solo si la comparación es pareja (≥ 14 días antes)
// y pasaron las 4 semanas de espera. Veredictos:
//   · volver: con el precio nuevo se gana 10 % menos o más por semana
//   · techo: se gana parecido o más, pero se venden 20 % menos unidades o más (el precio está cerca del límite)
//   · mejor: se gana 10 % más o más
export function evaluarCambio(f) {
  const cp = f.cambioPrecio
  if (!cp || cp.reciente || !cp.comparable || !(cp.precioAntes > 0) || f.costo == null) return null
  if (!(cp.uSemAntes > 0) || cp.diasDesde < 21) return null
  const ganAntes = (cp.precioAntes - f.costo) * cp.uSemAntes
  const ganDesde = (f.precio - f.costo) * cp.uSemDesde
  if (!(ganAntes > 0)) return null
  const ratio = ganDesde / ganAntes
  const subio = f.precio > cp.precioAntes
  const veredicto = ratio < 0.9 ? 'volver' : subio && cp.uSemDesde < cp.uSemAntes * 0.8 ? 'techo' : ratio >= 1.1 && subio ? 'mejor' : 'igual'
  return { veredicto, ganAntes, ganDesde, ratio, subio, precioAntes: cp.precioAntes, uSemAntes: cp.uSemAntes, uSemDesde: cp.uSemDesde }
}

// disp: getDiasConStock (opcional): días con stock de los últimos 90 días, para los ritmos antes / después del cambio
export function clasificarArticulos({ articulos, ventas, ingresos = [], historico = [], hoy, metodosDe = m => [m], stockMap = null, disp = null }) {
  const cambios = cambiosDePrecio(articulos, ventas, historico)
  const cortes = cortesDePrecio(articulos, ventas, hoy)
  const desde = hoy - SEMANAS_VENTANA * 7
  const primerDia = {}, porArt = {}, ultimaVenta = {}
  const marcar = (id, d) => { if (id && d != null && (primerDia[id] == null || d < primerDia[id])) primerDia[id] = d }
  for (const i of ingresos) if (!i.anulado) marcar(i.articuloId, diaDe(i.fechaIngreso || i.fecha))
  for (const v of ventas) {
    if (v.anulado || !v.articulo || esRegalo(v)) continue
    const d = diaDe(v.fecha); marcar(v.articulo, d)
    if (d != null && d <= hoy && (Number(v.cantidad) || 0) > 0 && (ultimaVenta[v.articulo] == null || d > ultimaVenta[v.articulo])) ultimaVenta[v.articulo] = d
    if (d == null || d <= desde || d > hoy) continue
    const x = (porArt[v.articulo] ||= { u: 0, fact: 0, uDesdeCambio: 0, uAntesCambio: 0, pagos: { turista: 0, local: 0, mixto: 0 } })
    const cant = Number(v.cantidad) || 0
    x.u += cant; x.fact += v.precioTotalFinal || v.precioTotal || 0
    const c = cambios[v.articulo]
    if (c) { if (d >= c.dia) x.uDesdeCambio += cant; else if (d >= c.dia - DIAS_ANTES_MAX) (x.antesPorDia ||= []).push([d, cant]) }
    const ms = metodosDe(v.metodoPago)
    for (const m of ms.length ? ms : ['']) x.pagos[claseDePago(m)] += cant / (ms.length || 1)
  }
  const filas = articulos.filter(esActivo).map(a => {
    const precio = precioDe(a), costo = parseMonto(a.costoUnitario || 0)
    const costoOk = costo > 0 && costo <= precio * 1.5
    const x = porArt[a.id] || { u: 0, fact: 0, uDesdeCambio: 0, uAntesCambio: 0, pagos: { turista: 0, local: 0, mixto: 0 } }
    const semanas = primerDia[a.id] == null ? 0 : Math.min(SEMANAS_VENTANA, (hoy - Math.max(primerDia[a.id], desde)) / 7)
    const nuevo = semanas < SEMANAS_MIN
    // Si cambió el precio, la rotación cuenta solo lo vendido al precio actual
    const c = cambios[a.id] && cambios[a.id].dia > desde ? cambios[a.id] : null
    const diasCambio = c ? hoy - c.dia + 1 : null
    // Días con stock entre ini y fin (inclusive); sin dato confiable, días corridos
    const dsp = disp?.[a.id]?.confiable ? disp[a.id] : null
    const diasCon = (ini, fin) => { let n = 0; for (let d = ini; d <= fin; d++) { const i = d - (hoy - 89); n += dsp && i >= 0 && i < 90 ? (dsp.con[i] ? 1 : 0) : 1 } return n }
    let cambioPrecio = null, uSemDesde = 0
    if (c) {
      const dDesde = diasCon(c.dia, hoy)
      uSemDesde = dDesde > 0 ? x.uDesdeCambio / (dDesde / 7) : 0
      const iniAntes = Math.max(c.dia - DIAS_ANTES_MAX, primerDia[a.id] != null ? primerDia[a.id] + DIAS_LANZAMIENTO : -Infinity, desde + 1)
      const dAntes = iniAntes <= c.dia - 1 ? diasCon(iniAntes, c.dia - 1) : 0
      const uAntes = (x.antesPorDia || []).filter(([d]) => d >= iniAntes).reduce((s, [, n]) => s + n, 0)
      cambioPrecio = {
        desde: c.dia, dias: diasCambio, precioAntes: c.precioAntes, reciente: diasCambio < DIAS_TRAS_CAMBIO,
        uSemDesde, uSemAntes: dAntes > 0 ? uAntes / (dAntes / 7) : 0, diasDesde: dDesde, diasAntes: dAntes,
        comparable: dAntes >= DIAS_ANTES_MIN, sinStockAlgunosDias: !!dsp && (dDesde < diasCambio || dAntes < c.dia - iniAntes),
      }
    }
    const uSem = c ? (diasCambio >= DIAS_TRAS_CAMBIO ? uSemDesde : 0)
      : semanas > 0 ? x.u / Math.max(semanas, 1) : 0
    const tot = x.pagos.turista + x.pagos.local + x.pagos.mixto
    return {
      id: a.id, nombre: a.nombre, grupo: a.grupo || '', precio, costo: costoOk ? costo : null,
      margen: costoOk && precio > 0 ? (precio - costo) / precio : null,
      tipo: tipoDe(a, cortes), tipoAuto: tipoAutomatico(precio, cortes), manual: !!tipoManualDe(a),
      u: x.u, uSem, fact: x.fact, nuevo, semanas, cambioPrecio,
      ultimaVenta: ultimaVenta[a.id] ?? null,
      sinVentasRecientes: !nuevo && (ultimaVenta[a.id] == null || hoy - ultimaVenta[a.id] > DIAS_SIN_VENTAS),
      stock: stockMap && Object.prototype.hasOwnProperty.call(stockMap, a.id) ? stockMap[a.id] : null,
      ganSem: costoOk ? (precio - costo) * uSem : null,
      pctTurista: tot ? x.pagos.turista / tot : null, pctLocal: tot ? x.pagos.local / tot : null,
    }
  }).filter(f => f.tipo)
  // Rotación dentro de cada tipo: tercios de u/semana entre los que vendieron; sin ventas = baja
  for (const t of TIPOS) {
    const del = filas.filter(f => f.tipo === t && !f.nuevo && !f.cambioPrecio?.reciente)
    // Los cortes se calculan solo con los que se siguen vendiendo
    const v = del.filter(f => f.uSem > 0 && !f.sinVentasRecientes).map(f => f.uSem).sort((a, b) => a - b)
    const r1 = v[Math.floor(v.length / 3)] ?? 0, r2 = v[Math.floor(v.length * 2 / 3)] ?? 0
    for (const f of del) f.nivel = f.uSem <= 0 || f.sinVentasRecientes ? 'BAJA' : f.uSem >= r2 ? 'ALTA' : f.uSem >= r1 ? 'MEDIA' : 'BAJA'
    const corte = { r1, r2 }
    filas.filter(f => f.tipo === t).forEach(f => { f.cortesRotacion = corte })
  }
  for (const f of filas) {
    if (f.nuevo) { f.nivel = 'NUEVO'; f.accion = 'Nuevo: esperar 4 semanas de ventas'; continue }
    if (f.cambioPrecio?.reciente) {
      const cp = f.cambioPrecio
      f.nivel = 'CAMBIO'
      f.accion = `Precio cambiado hace ${cp.dias} ${cp.dias === 1 ? 'día' : 'días'}: esperar ${DIAS_TRAS_CAMBIO - cp.dias} más antes de volver a tocarlo`
      continue
    }
    if (f.sinVentasRecientes && f.stock != null && f.stock <= 0) {
      f.nivel = 'SIN_STOCK'
      f.accion = 'Sin stock: reponer solo si se vendía bien; si no, dar de baja'
      f.aviso = f.ultimaVenta != null ? `Última venta: ${fechaDeDia(f.ultimaVenta)}` : 'Nunca se vendió'
      continue
    }
    f.accion = ACCION[f.tipo][f.nivel]
    // Resultado del último cambio de precio: si con el precio nuevo se gana menos por semana que con el
    // anterior, eso manda sobre la rotación (un artículo puede seguir en "rotación alta" contra los de su
    // tipo aunque la suba le haya bajado las ventas y la ganancia).
    const ev = evaluarCambio(f)
    if (ev) {
      f.evaluacionCambio = ev
      if (ev.veredicto === 'volver') { f.accion = `La última ${ev.subio ? 'suba' : 'baja'} bajó la ganancia: volver a ${fmt$(ev.precioAntes)}`; f.aviso = `Ganaba ${fmt$(ev.ganAntes)}/sem, ahora ${fmt$(ev.ganDesde)}/sem`; continue }
      if (ev.veredicto === 'techo' && f.nivel === 'ALTA') { f.accion = 'Mantener: la última suba ya bajó las ventas'; f.aviso = `Gana parecido (${fmt$(ev.ganAntes)} → ${fmt$(ev.ganDesde)}/sem) vendiendo ${Math.round((1 - ev.uSemDesde / ev.uSemAntes) * 100)} % menos`; continue }
      if (ev.veredicto === 'mejor') f.aviso = `La última suba funcionó: ${fmt$(ev.ganAntes)} → ${fmt$(ev.ganDesde)}/sem`
    }
    if (f.sinVentasRecientes) { f.aviso = f.ultimaVenta != null ? `Sin ventas desde el ${fechaDeDia(f.ultimaVenta)}` : 'Nunca se vendió'; continue }
    if (f.margen != null && f.margen < 0.4 && f.nivel !== 'BAJA') f.aviso = 'Margen bajo: revisar costo o precio'
    else if (f.costo == null) f.aviso = 'Falta el costo'
    else if (f.aviso) { /* ya tiene el resultado del último cambio */ }
    else if (f.nivel === 'ALTA' && f.pctTurista >= 0.3) f.aviso = 'Lo compran mucho turistas: aguanta mejor una suba'
  }
  return { cortes, filas }
}
