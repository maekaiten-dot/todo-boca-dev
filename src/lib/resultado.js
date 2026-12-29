// src/lib/resultado.js
// Resultado del período (Rentabilidad, solo la Esquina): lo que gana el local y lo que queda en la caja.
//
// GANANCIA = margen (venta − mercadería vendida a costo − costo de cobro)
//          − gastos fijos del período  − otros gastos del período  − regalías calculadas
//   · Gastos fijos (etiquetas de equilibrio.js): por cada mes que toca el período, lo cargado para ese
//     mes ("corresponde a"); si un mes no está cargado, el último anterior (o el primero posterior), y
//     queda marcado como estimado. Los meses que el período toca en parte cuentan en proporción.
//   · Otros gastos (bolsas, arreglos, horas extra, fletes…): los que corresponden a los meses del período,
//     en la misma proporción.
//   · Regalías: hasta octubre 2026, 16% × (venta − alquiler − sueldos de Adrián y Jorge). Desde noviembre 2026,
//     30% del resultado de cada mes si es positivo (regalias.js); el período se parte en tramos (`tramos`).
//
// CAJA = venta − costo de cobro − mercadería pagada − gastos pagados − regalías pagadas
//        ± cobros y pagos de cuentas con otros (a cobrar, saldos y diferencias de reportes de cuenta)
//   · "Pagado" = renglones de Pagos con FECHA PAGO dentro del período (lo pagado hasta esa fecha). Los
//     renglones cerrados en un reporte de cuenta no movieron plata: se compensaron con lo que el otro
//     debía; solo cuenta la diferencia si se saldó en efectivo o por transferencia.
//
// La diferencia entre las dos se explica por mercadería (stock que crece o se achica, deudas con
// proveedores), gastos pagados antes o después del mes al que corresponden, y regalías.
import { ETIQUETAS_FIJAS, DEDUCIBLES_REGALIAS, REGALIAS_PCT } from './equilibrio.js'
import { sugerirEtiqueta, sugerirMes } from './etiquetasGastos.js'
import { diaDe } from './reposicion.js'
import { regaliasDeTramos } from './regalias.js'

const TIPO_A_COBRAR = 'A COBRAR', TIPO_SALDO = 'SALDO CUENTA', REGALIAS = 'Regalías hermanos'
const MESES_CARRY = 6
const mesNum = k => { const [a, m] = String(k).split('-').map(Number); return a * 12 + m - 1 }
const mesTxt = n => `${Math.floor(n / 12)}-${String(n % 12 + 1).padStart(2, '0')}`
const diaAMes = dia => { const f = new Date(dia * 86400000); return f.getUTCFullYear() * 12 + f.getUTCMonth() }
const primerDia = n => Math.floor(Date.UTC(Math.floor(n / 12), n % 12, 1) / 86400000)
const importe = p => Math.max(Number(p.montoPagado) || 0, Number(p.costoTotal) || 0)

// Meses que toca el período [desde, hasta] (días), con la parte de cada mes que cae adentro
function mesesDelPeriodo(desde, hasta) {
  const out = []
  for (let n = diaAMes(desde); n <= diaAMes(hasta); n++) {
    const ini = primerDia(n), fin = primerDia(n + 1) - 1
    const dentro = Math.min(fin, hasta) - Math.max(ini, desde) + 1
    if (dentro > 0) out.push({ n, mes: mesTxt(n), parte: dentro / (fin - ini + 1) })
  }
  return out
}

function etiquetaDe(p) { return p.etiqueta || sugerirEtiqueta(p.descripcion) }
function mesDe(p, etq) { return p.correspondeA || sugerirMes(p.descripcion, p.fechaPago || p.fechaIngreso, etq) }

// Gastos devengados del período: fijos (con meses faltantes estimados) y otros
export function gastosDelPeriodo(pagos, desde, hasta) {
  const meses = mesesDelPeriodo(desde, hasta)
  const fijos = {}, otros = {}   // etiqueta → { mesNum → monto }
  for (const p of pagos) {
    if (p.anulado || p.tipo !== 'GASTO') continue
    const etq = etiquetaDe(p)
    if (etq === REGALIAS) continue
    const mes = mesDe(p, etq), monto = importe(p)
    if (!mes || !(monto > 0)) continue
    const dest = ETIQUETAS_FIJAS.includes(etq) ? fijos : otros
    const e = (dest[etq || 'Sin etiqueta'] ||= {})
    e[mesNum(mes)] = (e[mesNum(mes)] || 0) + monto
  }
  const detalleFijos = [], estimados = new Set(), mesesConFijos = new Set()
  let totalFijos = 0, deducibles = 0
  for (const [etq, porMes] of Object.entries(fijos)) {
    const cargados = Object.keys(porMes).map(Number).sort((a, b) => a - b)
    let suma = 0, est = 0
    for (const { n, parte } of meses) {
      let v = porMes[n]
      if (v == null) {   // mes sin cargar: el último anterior; si no hay, el primero posterior
        const antes = cargados.filter(k => k < n && n - k <= MESES_CARRY).pop()
        const despues = cargados.find(k => k > n && k - n <= MESES_CARRY)
        const k = antes ?? despues
        if (k == null) continue
        // El mes en curso y el anterior todavía pueden no estar cargados (se pagan a mes vencido): se
        // estiman sin avisar. Los más viejos sí se avisan, porque falta cargarlos.
        v = porMes[k]; est++
        if (n < diaAMes(hasta) - 1) estimados.add(etq)
      }
      suma += v * parte; mesesConFijos.add(n)
    }
    if (suma > 0) {
      detalleFijos.push({ etiqueta: etq, monto: suma, estimado: est > 0 })
      totalFijos += suma
      if (DEDUCIBLES_REGALIAS.includes(etq)) deducibles += suma
    }
  }
  const detalleOtros = []
  let totalOtros = 0
  for (const [etq, porMes] of Object.entries(otros)) {
    const suma = meses.reduce((s, { n, parte }) => s + (porMes[n] || 0) * parte, 0)
    if (suma > 0) { detalleOtros.push({ etiqueta: etq, monto: suma }); totalOtros += suma }
  }
  detalleFijos.sort((a, b) => b.monto - a.monto); detalleOtros.sort((a, b) => b.monto - a.monto)
  return { totalFijos, detalleFijos, totalOtros, detalleOtros, deducibles, estimados: [...estimados], meses, mesesSinFijos: meses.filter(m => !mesesConFijos.has(m.n)).map(m => m.mes) }
}

// Lo que salió y entró de verdad en el período, según Pagos (y los reportes de cuenta saldados)
export function cajaDelPeriodo(pagos, reportes, desde, hasta) {
  const enPeriodo = f => { const d = diaDe(f); return d != null && d >= desde && d <= hasta }
  let mercaderia = 0, gastos = 0, regalias = 0, cuentas = 0
  for (const p of pagos) {
    if (p.anulado || p.reporte || !(Number(p.montoPagado) > 0) || !enPeriodo(p.fechaPago)) continue
    const m = Number(p.montoPagado)
    if (p.tipo === TIPO_A_COBRAR) cuentas += m                 // nos devolvieron
    else if (p.tipo === TIPO_SALDO) cuentas -= m               // le pagamos un saldo de cuenta
    else if (p.tipo === 'MERCADERÍA') mercaderia += m
    else if (etiquetaDe(p) === REGALIAS) regalias += m
    else gastos += m
  }
  // Diferencias de reportes de cuenta saldadas en efectivo o por transferencia
  for (const r of reportes || []) {
    if (r.estado !== 'CERRADO' || !/efectivo|transferencia/i.test(r.forma || '') || !enPeriodo(r.fecha)) continue
    cuentas += Number(r.saldo) || 0   // saldo > 0: el otro nos pagó; < 0: le pagamos
  }
  return { mercaderia, gastos, regalias, cuentas }
}

// total: lo de sumarRentabilidad (venta, costo, cobro, margen) del mismo período
// pagosDesde: primer día (número de día) desde el que Pagos tiene todo cargado; antes, la caja no está completa
export function resultadoDelPeriodo({ total, pagos, reportes, desde, hasta, pagosDesde = null, regaliasPct = REGALIAS_PCT, tramos = null, regla = null }) {
  const g = gastosDelPeriodo(pagos, desde, hasta)
  const regaliasCalc = regla && tramos
    ? regaliasDeTramos(tramos.map(t => ({ ...t, gastos: gastosDelPeriodo(pagos, t.desde, t.hasta) })), regla, regaliasPct)
    : regaliasPct * Math.max(0, total.venta - g.deducibles)
  const ganancia = total.margen - g.totalFijos - g.totalOtros - regaliasCalc
  const c = cajaDelPeriodo(pagos, reportes, desde, hasta)
  const cobrado = total.venta - total.cobro
  const caja = cobrado - c.mercaderia - c.gastos - c.regalias + c.cuentas
  // Mercadería vendida a costo, tal como la descuenta el margen (incluye lo vendido sin costo cargado como 0)
  const costoVendido = cobrado - total.margen
  return {
    pctVieja: regaliasPct,
    reglas: regla && tramos ? { vieja: tramos.some(t => !t.nueva), nueva: tramos.some(t => t.nueva) } : { vieja: true, nueva: false },
    venta: total.venta, cobro: total.cobro, margen: total.margen, costoVendido,
    gastos: g, regaliasCalc, ganancia, gananciaPct: total.venta > 0 ? ganancia / total.venta : null,
    cobrado, pagado: c, caja, cajaCompleta: pagosDesde == null || desde >= pagosDesde,
    // caja − ganancia, separado por de dónde sale (suma exacta)
    diferencias: {
      mercaderia: costoVendido - c.mercaderia,            // < 0: se compró más de lo que se vendió
      gastos: g.totalFijos + g.totalOtros - c.gastos,      // < 0: se pagaron gastos de otros meses
      regalias: regaliasCalc - c.regalias,
      cuentas: c.cuentas,
    },
  }
}

// regla: la nueva (% del resultado), si ya rige en el mes
// Margen final estimado del mes en curso, al ritmo de venta que lleva (para el panel del equilibrio)
export function margenFinalMes({ vendidoMes, dia, diasMes, margenPct, fijos, deducibles, regaliasPct = REGALIAS_PCT, regla = null }) {
  if (!(dia > 0) || !(vendidoMes > 0) || !(margenPct > 0)) return null
  const venta = vendidoMes / dia * diasMes
  const antes = margenPct * venta - fijos
  const neto = antes - (regla ? regla.pct / 100 * Math.max(0, antes) : regaliasPct * Math.max(0, venta - deducibles))
  return { venta, neto, pct: neto / venta }
}
