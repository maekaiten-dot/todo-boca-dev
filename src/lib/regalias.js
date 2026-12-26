// src/lib/regalias.js
// Regalías de los hermanos con la regla nueva (Plata → Regalías, solo Admin):
//
//   RESULTADO = ventas − mercadería vendida (a costo) − costo de cobro − todos los gastos del mes
//   REGALÍAS  = pct × RESULTADO, repartido en partes iguales. Si el resultado es negativo, $0 (la pérdida
//               no se descuenta de los meses siguientes).
//
//  · Gastos: los de Pagos con "corresponde a" = ese mes, aunque se paguen después. No cuentan las propias
//    regalías ni el reintegro de la tarjeta (son gastos que ya están cargados por separado).
//  · Gasto fijo que falta cargar: se estima con el último mes cargado y queda marcado (el número es
//    provisorio). Los bonos no se estiman, porque hay meses en que no corresponden. En junio y diciembre se
//    estiman los aguinaldos que falten: medio sueldo.
//  · noContar: gastos estimados que un Admin marcó como "este mes no hubo" (hoja CONFIG).
//
// Y el fijo que paga Mitad de cuadra a algunos hermanos, ajustado por IPC (fijoPorInflacion).
// La regla (porcentaje, desde qué mes, montos) está en api/_lib/cierre.js → REGLA_REGALIAS.
import { repartoPago, posnetDeParte } from '../api/sheets.js'
import { comisionDe, servicioPaywayDelMes } from './costosCobro.js'
import { calcularRentabilidad, sumarRentabilidad } from './rentabilidad.js'
import { ETIQUETAS_FIJAS } from './equilibrio.js'
import { sugerirEtiqueta, sugerirMes, grupoDeEtiqueta, ETIQUETAS_AGUINALDO } from './etiquetasGastos.js'
import { aModelo } from './talles.js'
import { diaDe, hoyDia } from './reposicion.js'

export const REGALIAS = 'Regalías hermanos'
const TARJETA = 'Tarjeta (reintegro a Adrián)'
const MESES_VIGENCIA = 6   // un gasto fijo cargado hace más de 6 meses ya no se estima

export const mesNum = k => { const [a, m] = String(k).split('-').map(Number); return a * 12 + m - 1 }
export const mesTxt = n => `${Math.floor(n / 12)}-${String(n % 12 + 1).padStart(2, '0')}`
export const sumarMes = (k, d = 1) => mesTxt(mesNum(k) + d)
export const mesDeDia = dia => { const f = new Date(dia * 86400000); return `${f.getUTCFullYear()}-${String(f.getUTCMonth() + 1).padStart(2, '0')}` }
export const primerDia = k => { const n = mesNum(k); return Math.floor(Date.UTC(Math.floor(n / 12), n % 12, 1) / 86400000) }

const montoFila = v => Number(v.precioTotalFinal) || Number(v.precioTotal) || 0
const importe = p => Math.max(Number(p.montoPagado) || 0, Number(p.costoTotal) || 0)
const etiquetaDe = p => p.etiqueta || sugerirEtiqueta(p.descripcion)
const mesDe = (p, etq) => p.correspondeA || sugerirMes(p.descripcion, p.fechaPago || p.fechaIngreso, etq)

// Bloques de la cuenta, en el orden en que se muestran
export const BLOQUES = ['socios', 'empleadas', 'alquiler', 'local', 'admin', 'otros']
function bloqueDe(etq, socios) {
  if (etq === 'Alquiler local') return 'alquiler'
  const g = grupoDeEtiqueta(etq)
  if (g === 'Sueldos y cargas') return socios.some(n => etq.includes(n)) ? 'socios' : 'empleadas'
  return g === 'Local' ? 'local' : g === 'Impuestos y administración' ? 'admin' : 'otros'
}

// Gastos del mes por bloque: { socios: [{ etiqueta, monto, estimado, deMes, noContar }], … }, más lo pagado de regalías
export function gastosDelMes({ pagos, mes, socios = [], noContar = [] }) {
  const porEtq = {}   // etiqueta → { mes → monto }
  let pagadoRegalias = 0, tarjeta = 0
  for (const p of pagos) {
    if (p.anulado || p.tipo !== 'GASTO') continue
    const etq = etiquetaDe(p) || 'Sin etiqueta'
    const m = mesDe(p, etq), monto = importe(p)
    if (!m) continue
    if (etq === REGALIAS) { if (m === mes) pagadoRegalias += Number(p.montoPagado) || 0; continue }
    if (!(monto > 0)) continue
    if (etq === TARJETA) { if (m === mes) tarjeta += monto; continue }
    const e = (porEtq[etq] ||= {})
    e[m] = (e[m] || 0) + monto
  }
  const items = Object.entries(porEtq).filter(([, x]) => x[mes] > 0).map(([etiqueta, x]) => ({ etiqueta, monto: x[mes], estimado: false }))
  const ultimo = etq => {
    const k = Object.keys(porEtq[etq] || {}).filter(x => x < mes && mesNum(mes) - mesNum(x) <= MESES_VIGENCIA).sort().pop()
    return k ? { deMes: k, monto: porEtq[etq][k] } : null
  }
  const estimar = (etiqueta, u) => items.push({ etiqueta, monto: u.monto, deMes: u.deMes, estimado: true, noContar: noContar.includes(etiqueta), mitadSueldo: !!u.mitadSueldo })
  for (const etq of ETIQUETAS_FIJAS) {
    if (etq.startsWith('Bono') || porEtq[etq]?.[mes] > 0) continue
    const u = ultimo(etq)
    if (u) estimar(etq, u)
  }
  if (/-(06|12)$/.test(mes)) for (const etq of ETIQUETAS_AGUINALDO) {
    if (porEtq[etq]?.[mes] > 0) continue
    const sueldo = items.find(i => i.etiqueta === etq.replace('Aguinaldo', 'Sueldo') && !i.noContar)
    if (sueldo) estimar(etq, { monto: sueldo.monto / 2, deMes: mes, mitadSueldo: true })
  }
  const bloques = Object.fromEntries(BLOQUES.map(b => [b, { items: [], total: 0 }]))
  for (const i of items.sort((a, b) => b.monto - a.monto)) {
    const b = bloques[bloqueDe(i.etiqueta, socios)]
    b.items.push(i)
    if (!i.noContar) b.total += i.monto
  }
  return { bloques, total: BLOQUES.reduce((s, b) => s + bloques[b].total, 0), faltan: items.filter(i => i.estimado && !i.noContar).map(i => i.etiqueta), pagadoRegalias, tarjeta }
}

// Regalías de un mes con la regla nueva. regla: { pct (30 = 30 %), hermanos }
export function regaliasDelMes({ mes, ventas, articulos = [], ingresos = [], pagos, regla, socios = [], noContar = [], hoy = hoyDia() }) {
  const ini = primerDia(mes), finMes = primerDia(sumarMes(mes)) - 1, fin = Math.min(finMes, hoy)
  let venta = 0, cobro = 0
  for (const v of ventas) {
    if (v.anulado) continue
    const d = diaDe(v.fecha); if (d == null || d < ini || d > fin) continue
    venta += montoFila(v)
    cobro += repartoPago(v).reduce((s, p) => s + (p.monto > 0 ? p.monto * comisionDe(p.metodo, posnetDeParte(v, p.metodo), v.fecha) : 0), 0)
  }
  // Mercadería: mismo criterio que Rentabilidad. A lo vendido sin costo cargado se le pone el costo promedio del mes
  const dias = fin - ini + 1
  let costo = 0, ventaSinCosto = 0
  if (dias > 0) {
    const m = aModelo({ articulos, ventas, ingresos })
    const t = sumarRentabilidad(calcularRentabilidad({ ventas: m.ventas, articulos: m.articulos, ingresos: m.ingresos, dias, hoy: fin }).items, dias)
    ventaSinCosto = Math.max(0, venta - t.venta)
    costo = t.venta > 0 ? t.costo * (venta / t.venta) : 0
    if (ventaSinCosto < 1) { ventaSinCosto = 0; costo = t.costo }
  }
  cobro += servicioPaywayDelMes(mes)
  const g = gastosDelMes({ pagos, mes, socios, noContar })
  const resultado = venta - costo - cobro - g.total
  const porHermano = Math.round(Math.max(0, resultado) * regla.pct / 100 / regla.hermanos)
  const total = porHermano * regla.hermanos
  return { mes, mesPago: sumarMes(mes), enCurso: hoy <= finMes, venta, costo, ventaSinCosto, cobro, gastos: g.bloques, totalGastos: g.total,
    faltan: g.faltan, tarjeta: g.tarjeta, resultado, porHermano, total, quedaLocal: resultado - total, pagado: g.pagadoRegalias }
}

// Regalías de un período cualquiera (Rentabilidad), juntando la regla vieja y la nueva.
// tramos: [{ mes | null (regla vieja), margen, venta, gastos (de gastosDelPeriodo) }]
export function regaliasDeTramos(tramos, regla, pctViejo) {
  return tramos.reduce((s, t) => s + (t.nueva
    ? regla.pct / 100 * Math.max(0, t.margen - t.gastos.totalFijos - t.gastos.totalOtros)
    : pctViejo * Math.max(0, t.venta - t.gastos.deducibles)), 0)
}
// Parte [desde, hasta] (días) en lo anterior a la regla nueva y, después, mes por mes
export function tramosDelPeriodo(desde, hasta, desdeRegla) {
  const corte = primerDia(desdeRegla), out = []
  if (desde < corte) out.push({ desde, hasta: Math.min(hasta, corte - 1), nueva: false })
  for (let d = Math.max(desde, corte); d <= hasta;) {
    const fin = Math.min(hasta, primerDia(sumarMes(mesDeDia(d))) - 1)
    out.push({ desde: d, hasta: fin, nueva: true }); d = fin + 1
  }
  return out
}

// Fijo que paga Mitad de cuadra por hermano. fijo: { desde (mes de las regalías), monto, redondeo }.
// El primer pago es `monto`. Cada mes: el del mes anterior × (1 + IPC del mes anterior al de las regalías),
// que es el último publicado cuando se paga. Ej.: las regalías de diciembre se pagan en enero y se ajustan con
// el IPC de noviembre, que sale a mediados de diciembre. Se acumula sin redondear; se redondea lo que se paga.
// Un mes sin IPC publicado se estima con el último que haya, y de ahí en más queda marcado.
export function fijoPorInflacion({ inflacion = {}, fijo, hasta }) {
  const ultimo = Object.keys(inflacion).sort().pop()
  const out = []
  let v = fijo.monto, estimado = false
  for (let k = fijo.desde; k <= hasta; k = sumarMes(k)) {
    let mesIpc = null, ipc = null
    if (k !== fijo.desde) {
      mesIpc = sumarMes(k, -1)
      ipc = inflacion[mesIpc]
      if (!Number.isFinite(ipc)) { estimado = true; ipc = ultimo ? inflacion[ultimo] : 0 }
      v *= 1 + ipc / 100
    }
    out.push({ mes: k, mesPago: sumarMes(k), mesIpc, ipc, estimado, monto: Math.round(Math.round(v) / fijo.redondeo) * fijo.redondeo })
  }
  return out
}
