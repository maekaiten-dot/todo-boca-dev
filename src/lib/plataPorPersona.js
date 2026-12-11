// src/lib/plataPorPersona.js
// Cuánta plata le entra a cada uno (Adrián y Jorge) por día, aproximado. Las reglas salen de cómo se
// maneja el local (LOCAL.plataPorPersona):
//   · Efectivo: al cerrar cada día se lo lleva el que está a la tarde (turnos por día de la semana); los
//     días de partido se lo lleva Adrián. Se lleva todo lo cobrado en efectivo desde el último retiro,
//     menos los gastos pagados con la caja (más los ingresos a la caja). El cambio que se deja (~$70.000)
//     va pasando de un día al otro, así que no cambia la cuenta.
//   · Pix: va a la cuenta de un proveedor, que después lo descuenta del pago de mercadería. No es de
//     nadie: se muestra aparte.
//   · Transferencias: desde que llega el de la tarde, a su cuenta. Antes (solo las empleadas),
//     a la cuenta que manejan ellas desde la tablet, que Adrián se pasa los miércoles.
//   · Posnet blanco (Payway) y su QR → Adrián, el día que acredita. Si está cargado el monto real de ese
//     día (hoja PAYWAY ACREDITACIONES), se usa ese; si no, se estima con las ventas, los plazos y las
//     comisiones de cada medio (src/lib/costosCobro.js).
//   · Posnet amarillo y QR de Mercado Pago → Jorge, el día que Mercado Pago libera la plata (neto),
//     según la planilla "Jorge Mercado Pago".
// El local abre todos los días (feriados incluidos). Para los plazos de acreditación los feriados se
// cuentan como días hábiles.
import { partesApp, partirFechaMP } from './cruceMP.js'
import { comisionDe, tipoDeMetodo, PLAN_OTROS_PLAZOS_DESDE } from './costosCobro.js'

export const PERSONAS = ['Adrián', 'Jorge']
const EFECTIVO_PESOS = 'Efectivo Pesos'
const DIVISAS = new Set(['Efectivo Dólares', 'Efectivo Reales', 'Efectivo Euros'])
const TRANSFER = new Set(['Transferencia'])
const PIX = 'Pix'

const DIA = 86400000
export const isoDeDia = n => new Date(n * DIA).toISOString().slice(0, 10)
export const diaDeIso = s => Math.floor(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DIA)
const diaSemana = iso => new Date(iso + 'T12:00:00Z').getUTCDay()   // 0 domingo … 6 sábado
function sumarHabiles(iso, n) {
  let d = diaDeIso(iso)
  while (n > 0) { d++; const s = new Date(d * DIA).getUTCDay(); if (s !== 0 && s !== 6) n-- }
  return isoDeDia(d)
}
const minutos = h => { const [a, b] = String(h || '0:0').replace(/^'/, '').split(':').map(Number); return (a || 0) * 60 + (b || 0) }
const isoDeFechaApp = f => { const [d, m, a] = String(f || '').replace(/^'/, '').split(' ')[0].split('/').map(Number); return d && m && a ? `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '' }

// Cuándo acredita Payway una venta del posnet blanco (días hábiles)
export function acreditacionPayway(diaVenta, metodo, cfg) {
  const t = tipoDeMetodo(metodo)
  if (t === 'qr') return diaVenta
  if (t === 'debito') return sumarHabiles(diaVenta, cfg.plazosPayway.debito)
  return sumarHabiles(diaVenta, diaVenta >= PLAN_OTROS_PLAZOS_DESDE ? cfg.plazosPayway.credito : cfg.plazosPayway.creditoAnticipado)
}

// ventas: filas de getVentasDesde · cobrosMP: getCobrosMP · gastosCaja: todos · paywayReal: { 'aaaa-mm-dd': monto }
// desde/hasta: 'aaaa-mm-dd' (los días a mostrar). Devuelve { dias: [...], ... }
export function calcularPlata({ ventas, cobrosMP = [], gastosCaja = [], paywayReal = {}, cfg, desde, hasta, hoy }) {
  const dia = {}
  const fila = iso => (dia[iso] ||= {
    iso, partido: false, ventasEfectivo: 0, gastosCaja: 0,
    Adrián: { efectivo: 0, divisas: 0, transfer: 0, posnet: 0, posnetReal: false },
    Jorge: { efectivo: 0, divisas: 0, transfer: 0, posnet: 0 },
    pix: 0, chicasEntra: 0, chicasRetiro: 0,
  })
  const dueno = iso => cfg.turnos[diaSemana(iso)]
  const inicio = iso => minutos(cfg.horaLlegada[diaSemana(iso)] || '14:30')

  // Días de partido (alguna venta marcada)
  for (const v of ventas) if (v.partido && !v.anulado) { const i = isoDeFechaApp(v.fecha); if (i) fila(i).partido = true }

  // Ventas por medio
  const efectivoDia = {}, divisasDia = {}, paywayEstim = {}
  for (const p of partesApp(ventas)) {
    const iso = p.dia
    if (p.metodo === PIX) { fila(iso).pix += p.monto; continue }
    if (TRANSFER.has(p.metodo)) {
      const quien = minutos(p.hora) >= inicio(iso) ? dueno(iso) : null
      if (quien) fila(iso)[quien].transfer += p.monto
      else fila(iso).chicasEntra += p.monto
    } else if (p.metodo === EFECTIVO_PESOS) efectivoDia[iso] = (efectivoDia[iso] || 0) + p.monto
    else if (DIVISAS.has(p.metodo)) divisasDia[iso] = (divisasDia[iso] || 0) + p.monto
    else if (p.posnet === 'BLANCO') {
      const acr = acreditacionPayway(iso, p.metodo, cfg)
      paywayEstim[acr] = (paywayEstim[acr] || 0) + p.monto * (1 - comisionDe(p.metodo, 'BLANCO', iso))
    }
  }
  // Gastos e ingresos de la caja (efectivo)
  const cajaDia = {}
  for (const g of gastosCaja) {
    if (g.anulado) continue
    const iso = isoDeFechaApp(g.fecha); if (!iso) continue
    cajaDia[iso] = (cajaDia[iso] || 0) + (g.tipo === 'SALIDA' ? -g.monto : g.monto)
  }

  // Recorrido día por día desde el primer dato: efectivo (retiro diario) y cuenta de las chicas (retiro los miércoles)
  const todos = [...new Set([...Object.keys(efectivoDia), ...Object.keys(divisasDia), ...Object.keys(dia), ...Object.keys(cajaDia)])].sort()
  const primero = todos[0] || desde
  let chicas = 0
  for (let d = diaDeIso(primero < desde ? primero : desde); d <= diaDeIso(hasta); d++) {
    const iso = isoDeDia(d), f = fila(iso)
    f.ventasEfectivo = efectivoDia[iso] || 0
    f.gastosCaja = -(cajaDia[iso] || 0)
    if (iso <= hoy) {
      const quien = f.partido ? 'Adrián' : dueno(iso)
      f[quien].efectivo += (efectivoDia[iso] || 0) + (cajaDia[iso] || 0)
      f[quien].divisas += divisasDia[iso] || 0
      chicas += f.chicasEntra
      if (diaSemana(iso) === cfg.diaRetiroChicas) { f.chicasRetiro = chicas; f['Adrián'].transfer += chicas; chicas = 0 }
    }
    f.saldoChicas = chicas
  }

  // Posnets: Payway (real o estimado) y Mercado Pago (liberaciones)
  for (const [iso, monto] of Object.entries(paywayEstim)) fila(iso)['Adrián'].posnet += monto
  for (const [iso, monto] of Object.entries(paywayReal)) { const f = fila(iso); f['Adrián'].posnet = monto; f['Adrián'].posnetReal = true }
  for (const c of cobrosMP) {
    if (!/approved/i.test(c.estado) || !c.fechaLiberacion) continue
    const iso = partirFechaMP(c.fechaLiberacion).dia
    if (iso) fila(iso)['Jorge'].posnet += c.neto || 0
  }

  const dias = []
  for (let d = diaDeIso(desde); d <= diaDeIso(hasta); d++) {
    const f = fila(isoDeDia(d))
    for (const p of PERSONAS) { const x = f[p]; x.total = x.efectivo + x.divisas + x.transfer + x.posnet }
    f.dueno = f.partido ? 'Adrián' : dueno(f.iso)
    f.futuro = f.iso > hoy
    dias.push(f)
  }
  // Acumulado desde el primer día mostrado
  const acum = { Adrián: 0, Jorge: 0 }
  for (const f of dias) for (const p of PERSONAS) { acum[p] += f[p].total; f[p].acumulado = acum[p] }
  // Totales hasta hoy; lo que acredita después (posnets) va aparte como "a acreditar"
  const pasados = dias.filter(f => !f.futuro), futuros = dias.filter(f => f.futuro)
  const suma = (lista, p, k) => lista.reduce((s, f) => s + f[p][k], 0)
  const totales = Object.fromEntries(PERSONAS.map(p => [p, {
    efectivo: suma(pasados, p, 'efectivo'), divisas: suma(pasados, p, 'divisas'), transfer: suma(pasados, p, 'transfer'),
    posnet: suma(pasados, p, 'posnet'), total: suma(pasados, p, 'total'), aAcreditar: suma(futuros, p, 'posnet'),
  }]))
  const pix = pasados.reduce((s, f) => s + f.pix, 0)
  return { dias, totales, pix, saldoChicas: pasados.length ? pasados[pasados.length - 1].saldoChicas : 0 }
}
