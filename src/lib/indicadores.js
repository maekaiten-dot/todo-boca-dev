// src/lib/indicadores.js
// Indicadores de gestión que se suman al índice de eficiencia y a Rentabilidad:
//  · stockParado: artículos con stock que no se vendieron en los últimos N días (plata inmovilizada).
//  · preciosAReponer: artículos cuyo precio no acompaña lo que cuesta volver a comprarlos (última compra).
//  · costosSobreVentas: sueldos, cargas y gastos fijos de cada mes sobre la venta del mes (solo Admin).
//  · metaVentas: avance contra la meta del año (año anterior + X %, descontando la inflación).
import { diaDe, hoyDia } from './reposicion.js'
import { sugerirEtiqueta, sugerirMes, grupoDeEtiqueta } from './etiquetasGastos.js'

const montoFila = v => Number(v.precioTotalFinal) || Number(v.precioTotal) || 0
const num = v => Number(v) || 0
const mesDeFecha = fecha => { const p = String(fecha || '').replace(/^'/, '').split(' ')[0].split('/'); return p.length >= 3 && p[2] ? `${p[2]}-${String(p[1]).padStart(2, '0')}` : null }

// Última venta y primer/último ingreso de cada artículo (día AR)
function fechasPorArticulo(ventas, ingresos) {
  const ultVenta = {}, primerIngreso = {}, ultIngreso = {}
  for (const v of ventas) {
    if (v.anulado || !v.articulo || !(v.cantidad > 0)) continue
    const d = diaDe(v.fecha); if (d == null) continue
    if (!(ultVenta[v.articulo] >= d)) ultVenta[v.articulo] = d
  }
  for (const i of ingresos) {
    if (i.anulado || !i.articuloId) continue
    const d = diaDe(i.fecha); if (d == null) continue
    if (!(primerIngreso[i.articuloId] <= d)) primerIngreso[i.articuloId] = d
    if (!(ultIngreso[i.articuloId] >= d)) ultIngreso[i.articuloId] = d
  }
  return { ultVenta, primerIngreso, ultIngreso }
}

// ── Stock parado ─────────────────────────────────────────────────────────────
// Artículo con stock > 0, sin ventas en los últimos `dias` días y que no entró en ese tiempo (lo recién
// llegado todavía no tuvo tiempo de venderse). Valor a costo = stock × costo del artículo (o de la última compra).
export function stockParado({ articulos = [], ventas = [], ingresos = [], stockMap = {}, dias = 90, hoy = hoyDia() }) {
  const { ultVenta, ultIngreso } = fechasPorArticulo(ventas, ingresos)
  const ultCosto = ultimoCostoCompra(ingresos)
  const desde = hoy - dias + 1
  const items = []
  for (const a of articulos) {
    const stock = num(stockMap[a.id]); if (!(stock > 0)) continue
    if (ultVenta[a.id] >= desde) continue
    if (ultIngreso[a.id] >= desde) continue
    const costo = num(a.costoUnitario) || ultCosto[a.id]?.costo || 0
    items.push({ id: a.id, nombre: a.nombre || a.id, foto: a.foto || '', grupo: a.grupo || '', stock, costo,
      valor: stock * costo, sinCosto: !(costo > 0),
      diasSinVenta: ultVenta[a.id] != null ? hoy - ultVenta[a.id] : null, ultimaVenta: ultVenta[a.id] ?? null })
  }
  items.sort((x, y) => y.valor - x.valor || y.stock - x.stock)
  return { items, total: items.reduce((s, x) => s + x.valor, 0), unidades: items.reduce((s, x) => s + x.stock, 0), sinCosto: items.filter(x => x.sinCosto).length }
}

// ── Precio contra costo de reposición ────────────────────────────────────────
// Último costo de compra (INGRESOS) de cada artículo
export function ultimoCostoCompra(ingresos = []) {
  const u = {}
  for (const i of ingresos) {
    if (i.anulado || !i.articuloId || !(i.costoUnitario > 0)) continue
    const d = diaDe(i.fecha); if (d == null) continue
    if (!u[i.articuloId] || d >= u[i.articuloId].dia) u[i.articuloId] = { dia: d, costo: i.costoUnitario, proveedor: i.proveedor || '' }
  }
  return u
}

// Artículos que hay que mirar: los que tienen stock o se vendieron en los últimos 90 días, con precio, y
//  · la última compra salió más de `subaMin` arriba del costo guardado en el artículo (costo desactualizado:
//    el margen que muestra la app es mejor que el real), o
//  · el margen al costo de reposición (precio − última compra, sobre el precio) quedó debajo de `margenMin`.
export function preciosAReponer({ articulos = [], ventas = [], ingresos = [], stockMap = {}, hoy = hoyDia(), margenMin = 0.45, subaMin = 0.10 }) {
  const ult = ultimoCostoCompra(ingresos)
  const { ultVenta } = fechasPorArticulo(ventas, ingresos)
  const items = []
  for (const a of articulos) {
    if (String(a.disponibilidad || 'ACTIVO').toUpperCase() === 'INACTIVO') continue
    const precio = num(a.precioUnitario), u = ult[a.id]
    if (!(precio > 0) || !u) continue
    const activo = num(stockMap[a.id]) > 0 || ultVenta[a.id] >= hoy - 89
    if (!activo) continue
    const guardado = num(a.costoUnitario)
    const margenRepo = (precio - u.costo) / precio
    const margenApp = guardado > 0 ? (precio - guardado) / precio : null
    const suba = guardado > 0 ? u.costo / guardado - 1 : null
    const motivos = []
    if (suba != null && suba > subaMin) motivos.push('costo')
    if (margenRepo < margenMin) motivos.push('margen')
    if (!motivos.length) continue
    // Precio que devuelve el margen mínimo con el costo de reposición, redondeado a $500 para arriba
    const precioSugerido = Math.ceil(u.costo / (1 - margenMin) / 500) * 500
    items.push({ id: a.id, nombre: a.nombre || a.id, foto: a.foto || '', precio, costoGuardado: guardado, costoRepo: u.costo,
      diasCompra: hoy - u.dia, proveedor: u.proveedor, margenRepo, margenApp, suba, motivos, precioSugerido: Math.max(precioSugerido, precio) })
  }
  items.sort((x, y) => x.margenRepo - y.margenRepo)
  return { items, margenMin, subaMin }
}

// ── Costos sobre ventas (solo Admin) ─────────────────────────────────────────
// socios: nombres de los dueños (sus sueldos van aparte de los de empleadas), de LOCAL.costosSobreVentas.
// Grupos: empleadas (sueldos, bonos, aguinaldos, horas extra, 931, obra social), socios, local (alquiler,
// servicios, arreglos…), administración (monotributo, contador…), regalías.
export function costosSobreVentas({ ventas = [], pagos = [], socios = [], desdeMes = null, hastaMes = null }) {
  const ventaMes = {}
  for (const v of ventas) {
    if (v.anulado) continue
    const m = mesDeFecha(v.fecha); if (!m) continue
    ventaMes[m] = (ventaMes[m] || 0) + montoFila(v)
  }
  const esSocio = etq => socios.some(n => etq.includes(n))
  const g = {}
  for (const p of pagos) {
    if (p.anulado || p.tipo !== 'GASTO') continue
    const etq = p.etiqueta || sugerirEtiqueta(p.descripcion)
    const mes = p.correspondeA || sugerirMes(p.descripcion, p.fechaPago || p.fechaIngreso, etq)
    if (!/^\d{4}-\d{2}$/.test(mes || '')) continue
    const monto = Math.max(num(p.montoPagado), num(p.costoTotal)); if (!(monto > 0)) continue
    const grupo = grupoDeEtiqueta(etq)
    const k = grupo === 'Sueldos y cargas' ? (esSocio(etq) ? 'socios' : 'empleadas')
      : grupo === 'Local' ? 'local' : grupo === 'Impuestos y administración' ? (etq === 'Tarjeta (reintegro a Adrián)' ? null : 'admin')
      : grupo === 'Socios' ? 'regalias' : 'otros'
    if (!k) continue   // el reintegro de la tarjeta son gastos que ya están cargados por separado
    const x = (g[mes] ||= { empleadas: 0, socios: 0, local: 0, admin: 0, regalias: 0, otros: 0 })
    x[k] += monto
  }
  const meses = Object.keys(g).filter(m => (!desdeMes || m >= desdeMes) && (!hastaMes || m <= hastaMes) && ventaMes[m] > 0).sort()
  return meses.map(mes => {
    const x = g[mes], venta = ventaMes[mes]
    const personal = x.empleadas + x.socios
    const gastos = personal + x.local + x.admin + x.otros
    return { mes, venta, ...x, personal, gastos,
      pctEmpleadas: x.empleadas / venta, pctPersonal: personal / venta, pctLocal: x.local / venta, pctGastos: gastos / venta, pctRegalias: x.regalias / venta }
  })
}

// ── Meta de ventas del año ───────────────────────────────────────────────────
// Meta de cada mes = venta del mismo mes del año anterior × (1 + crecimiento), en pesos de hoy
// (aHoy: factor de inflación de cada mes, de factoresInflacion). El mes en curso se compara contra los
// mismos días del año anterior. Si el año todavía no llegó a `desde`, devuelve las metas que vienen.
export function metaVentas({ ventas = [], aHoy = () => 1, crecimiento = 0.05, anio, hoy = hoyDia() }) {
  const f = new Date(hoy * 86400000)
  const anioHoy = f.getUTCFullYear(), mesHoy = f.getUTCMonth() + 1, diaHoy = f.getUTCDate()
  const A = anio || anioHoy
  const porMes = {}, porDia = {}   // 'aaaa-mm' → total; 'aaaa-mm' → [total por día 1..31]
  for (const v of ventas) {
    if (v.anulado) continue
    const p = String(v.fecha || '').replace(/^'/, '').split(' ')[0].split('/')
    if (p.length < 3) continue
    const d = Number(p[0]), k = `${p[2]}-${String(p[1]).padStart(2, '0')}`
    const $ = montoFila(v)
    porMes[k] = (porMes[k] || 0) + $
    ;(porDia[k] ||= Array(32).fill(0))[d] += $
  }
  const hasta = (k, dia) => (porDia[k] || []).slice(0, dia + 1).reduce((s, x) => s + x, 0)
  const filas = []
  for (let m = 1; m <= 12; m++) {
    const k = `${A}-${String(m).padStart(2, '0')}`, kAnt = `${A - 1}-${String(m).padStart(2, '0')}`
    const base = (porMes[kAnt] || 0) * aHoy(kAnt)
    const meta = base * (1 + crecimiento)
    const estado = A < anioHoy || (A === anioHoy && m < mesHoy) ? 'cerrado' : A === anioHoy && m === mesHoy ? 'curso' : 'futuro'
    const real = estado === 'futuro' ? null : (porMes[k] || 0) * aHoy(k)
    let metaAHoy = null, realAHoy = null
    if (estado === 'curso') {
      metaAHoy = hasta(kAnt, diaHoy) * aHoy(kAnt) * (1 + crecimiento)
      realAHoy = hasta(k, diaHoy) * aHoy(k)
    }
    const baseIncompleta = kAnt >= `${anioHoy}-${String(mesHoy).padStart(2, '0')}`   // el mes base todavía no cerró
    filas.push({ mes: k, base, meta, real, estado, baseIncompleta, metaAHoy, realAHoy,
      avance: estado === 'cerrado' && meta > 0 ? real / meta - 1 : estado === 'curso' && metaAHoy > 0 ? realAHoy / metaAHoy - 1 : null })
  }
  const hechos = filas.filter(x => x.estado !== 'futuro')
  const metaAcum = hechos.reduce((s, x) => s + (x.estado === 'curso' ? x.metaAHoy : x.meta), 0)
  const realAcum = hechos.reduce((s, x) => s + (x.estado === 'curso' ? x.realAHoy : x.real), 0)
  return { anio: A, crecimiento, filas, metaAnual: filas.reduce((s, x) => s + x.meta, 0), metaAcum, realAcum,
    avanceAcum: metaAcum > 0 ? realAcum / metaAcum - 1 : null, empezo: hechos.length > 0, diaHoy, mesHoy }
}
