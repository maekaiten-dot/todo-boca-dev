// src/lib/equilibrio.js
// Punto de equilibrio: cuánto hay que vender para cubrir los gastos fijos del mes.
//  · Gastos fijos: los gastos de Pagos con etiqueta de gasto fijo (sueldos, cargas, alquiler, servicios,
//    monotributo, contador). De cada etiqueta se toma el último mes cargado (por "corresponde a"), así un
//    sueldo que todavía no se pagó este mes cuenta con el monto del mes anterior.
//  · Margen: de cada $100 vendidos en los últimos 90 días, cuánto queda después de la mercadería y los
//    costos de cobro (lo calcula rentabilidad.js).
//  · Regalías de los hermanos (costo variable): 4% para cada uno de los 4 hermanos sobre
//    (ventas del mes − alquiler − sueldo de Adrián − sueldo de Jorge). Con V = ventas, F = gastos fijos,
//    m = margen, r = 16% y D = alquiler + esos dos sueldos (último mes cargado de cada uno):
//      V·m − F − r·(V − D) = 0  →  V = (F − r·D) / (m − r)      (si V no supera D, no hay regalías: V = F / m)
//    Desde noviembre 2026 las regalías son un % del resultado (regalias.js): en el equilibrio el resultado es 0 y
//    no hay regalías, así que se llama con regaliasPct = 0 y V = F / m.
//  · Equilibrio del día = el del mes / días del mes (el local abre todos los días).
import { sugerirEtiqueta, sugerirMes, ETIQUETAS_MES_VENCIDO, ETIQUETAS_AGUINALDO } from './etiquetasGastos.js'

export const ETIQUETAS_FIJAS = [
  'Sueldo Stefi', 'Sueldo Brenda', 'Sueldo Adrián', 'Sueldo Jorge',
  'Bono presentismo Stefi', 'Bono presentismo Brenda', 'Bono fin de semana Stefi', 'Bono fin de semana Brenda',
  'Impuesto 931 empleadores', 'Obra social y sindicato',
  'Alquiler local', 'Servicios local', 'Internet local', 'Servicios depto abuela',
  'Monotributo', 'Contador',
]
export const pctReglaVieja = mes => mes < '2025-06' ? 0.12 : REGALIAS_PCT   // hasta mayo 2025 era 12%
export const REGALIAS_PCT = 0.16   // regla vieja, hasta octubre 2026: 4% × 4 hermanos
export const DEDUCIBLES_REGALIAS = ['Alquiler local', 'Sueldo Adrián', 'Sueldo Jorge']
const MESES_VIGENCIA = 6   // un gasto fijo cargado hace más de 6 meses ya no cuenta

const mesNum = k => { const [a, m] = String(k).split('-').map(Number); return a * 12 + m - 1 }
const mesAnterior = k => { const [a, m] = k.split('-').map(Number); return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}` }
// Mes que corresponde cargar este mes: el anterior para los de mes vencido (sueldos, alquiler…), si no el actual.
// Si lo último cargado es ese mes (o posterior), el monto es el de este mes; si es más viejo, es una estimación.
export const mesEsperado = (etiqueta, mesActual) => ETIQUETAS_MES_VENCIDO.has(etiqueta) ? mesAnterior(mesActual) : mesActual

// pagos: los de getPagos(). mesActual: 'aaaa-mm'.
// En junio y diciembre se suman los medios aguinaldos (cuota del mes; sin cargar: el anterior, o la mitad del sueldo).
export function gastosFijosVigentes(pagos, mesActual) {
  const conAguinaldo = /-(06|12)$/.test(mesActual)
  const porEtq = {}   // etiqueta → { mes → monto }
  for (const p of pagos) {
    if (p.anulado || p.tipo !== 'GASTO') continue
    const etiqueta = p.etiqueta || sugerirEtiqueta(p.descripcion)
    if (!ETIQUETAS_FIJAS.includes(etiqueta) && !(conAguinaldo && ETIQUETAS_AGUINALDO.has(etiqueta))) continue
    const mes = p.correspondeA || sugerirMes(p.descripcion, p.fechaPago || p.fechaIngreso, etiqueta)
    if (!mes || mesNum(mes) > mesNum(mesActual) || mesNum(mesActual) - mesNum(mes) > MESES_VIGENCIA) continue
    // Lo que cuesta el gasto (importe), aunque todavía no esté pagado; los gastos viejos solo tienen lo pagado
    const monto = Math.max(Number(p.montoPagado) || 0, Number(p.costoTotal) || 0)
    if (!(monto > 0)) continue
    const e = (porEtq[etiqueta] ||= {})
    e[mes] = (e[mes] || 0) + monto
  }
  const detalle = Object.entries(porEtq).map(([etiqueta, meses]) => {
    const mes = Object.keys(meses).sort().pop()
    return { etiqueta, mes, monto: meses[mes], actual: mesNum(mes) >= mesNum(mesEsperado(etiqueta, mesActual)) }
  })
  if (conAguinaldo) for (const etiqueta of ETIQUETAS_AGUINALDO) {
    if (porEtq[etiqueta]) continue
    const sueldo = detalle.find(d => d.etiqueta === etiqueta.replace('Aguinaldo', 'Sueldo'))
    if (sueldo) detalle.push({ etiqueta, mes: mesActual, monto: sueldo.monto / 2, actual: false, mitadSueldo: true })
  }
  detalle.sort((a, b) => b.monto - a.monto)
  const deducibles = detalle.filter(d => DEDUCIBLES_REGALIAS.includes(d.etiqueta)).reduce((s, d) => s + d.monto, 0)
  return { total: detalle.reduce((s, d) => s + d.monto, 0), detalle, deducibles, sinAlquiler: !porEtq['Alquiler local'] }
}

// fijos: total del mes; margenPct: 0..1; anio, mes (1-12), dia: hoy; vendidoHoy y vendidoMes en pesos
// deducibles: alquiler + sueldos de Adrián y Jorge (lo que se resta antes de calcular las regalías)
export function calcularEquilibrio({ fijos, margenPct, anio, mes, dia, vendidoHoy = 0, vendidoMes = 0, deducibles = 0, regaliasPct = REGALIAS_PCT }) {
  if (!(fijos > 0) || !(margenPct > 0)) return null
  const diasMes = new Date(Date.UTC(anio, mes, 0)).getUTCDate()
  const sinRegalias = fijos / margenPct
  let mensual = sinRegalias
  if (regaliasPct > 0 && sinRegalias > deducibles) {
    mensual = margenPct > regaliasPct ? (fijos - regaliasPct * deducibles) / (margenPct - regaliasPct) : Infinity
  }
  if (!isFinite(mensual)) return null
  const regalias = regaliasPct * Math.max(0, mensual - deducibles)
  const diario = mensual / diasMes
  const esperadoHastaHoy = diario * dia
  return {
    mensual, diario, diasMes, regalias, sinRegalias,
    faltaHoy: Math.max(0, diario - vendidoHoy),
    pctHoy: vendidoHoy / diario,
    pctMes: vendidoMes / mensual,
    // Positivo: vamos adelantados contra lo que haría falta a esta altura del mes
    diferenciaMes: vendidoMes - esperadoHastaHoy,
    // Lo que habría que vender por día de acá a fin de mes (contando hoy) para llegar al equilibrio
    porDiaRestante: Math.max(0, mensual - (vendidoMes - vendidoHoy)) / (diasMes - dia + 1),
  }
}
