// src/lib/plataPorPersona.js
// Cuánta plata le entra a cada uno (Adrián y Jorge) por día, aproximado. Las reglas salen de cómo se
// maneja el local (LOCAL.plataPorPersona):
//   · Efectivo: al cerrar cada día se lo lleva el que está al cierre (según las fichadas o, si no
//     ficharon, el turno del día); los días de partido se lo lleva Adrián. Se lleva todo lo cobrado en efectivo desde el último retiro,
//     menos los gastos pagados con la caja (más los ingresos a la caja). El cambio que se deja (~$70.000)
//     va pasando de un día al otro, así que no cambia la cuenta.
//   · Pix: va a la cuenta de un proveedor, que después lo descuenta del pago de mercadería. No es de
//     nadie: se muestra aparte.
//   · Transferencias: mientras está Adrián o Jorge, a la cuenta del que está. Cuando están solo las
//     empleadas, a la cuenta que manejan ellas desde la tablet, que Adrián se pasa los miércoles.
//     (Quién está a cada hora: ver presenciasDelDia.)
//   · Posnet blanco (Payway) y su QR → Adrián, el día que acredita. Si está cargado el monto real de ese
//     día (hoja PAYWAY ACREDITACIONES), se usa ese; si no, se estima con las ventas, los plazos y las
//     comisiones de cada medio (src/lib/costosCobro.js).
//   · Posnet amarillo y QR de Mercado Pago → Jorge, el día que Mercado Pago libera la plata (neto),
//     según la planilla "Jorge Mercado Pago".
// El local abre todos los días (feriados incluidos). Para los plazos de acreditación los feriados se
// cuentan como días hábiles.
import { LOCAL } from '../config/local.js'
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

// ventas: filas de getVentasDesde · cobrosMP: getCobrosMP · gastosCaja: todos
// paywayReal: { 'aaaa-mm-dd': { monto, estimado } } (estimado = lo que Payway prevé acreditar; si no, ya acreditado)
// fichadas: [{ nombre, fecha 'd/m/aaaa', hora, tipo ENTRADA/SALIDA }] (solapa Asistencia, con el nombre ya puesto)
// desde/hasta: 'aaaa-mm-dd' (los días a mostrar). Devuelve { dias: [...], totales, pix, saldoChicas, pendientesChicas }
//
// Quién está en el local a cada hora (para las transferencias y el efectivo del cierre):
//   · El que fichó ese día: sus fichadas (entrada → salida; sin salida, hasta el cierre).
//   · El del turno del día (LOCAL.plataPorPersona) que no fichó: desde la hora de llegada hasta el cierre.
//   · Si a una hora están los dos, cuenta el que fichó (es el dato real); si los dos ficharon o ninguno,
//     el del turno.
//   · Cuando no está ninguno de los dos (solo las empleadas), las transferencias van a la cuenta de las chicas.
// Las fichadas de las empleadas no cambian la cuenta: se muestran para poder controlar cada día.
export function presenciasDelDia(iso, fichadasDia, cfg) {
  const cierre = minutos(cfg.horaCierre || '19:00')
  const porPersona = {}
  for (const f of [...fichadasDia].sort((a, b) => minutos(a.hora) - minutos(b.hora))) {
    const x = (porPersona[f.nombre] ||= { tramos: [], abierto: null })
    if (f.tipo === 'ENTRADA') { if (x.abierto == null) x.abierto = minutos(f.hora) }
    else if (f.tipo === 'SALIDA' && x.abierto != null) { x.tramos.push([x.abierto, minutos(f.hora)]); x.abierto = null }
  }
  const tramosDe = {}
  for (const [n, x] of Object.entries(porPersona)) tramosDe[n] = x.abierto != null ? [...x.tramos, [x.abierto, cierre]] : x.tramos
  const admins = {}, delTurno = cfg.turnos[diaSemana(iso)]
  for (const p of PERSONAS) {
    if (tramosDe[p]?.length) admins[p] = { tramos: tramosDe[p], fuente: 'fichada', sinSalida: porPersona[p].abierto != null }
    else if (p === delTurno) admins[p] = { tramos: [[minutos(cfg.horaLlegada[diaSemana(iso)] || '14:30'), cierre]], fuente: 'turno' }
  }
  // Empleadas: solo para mostrar. Por ahora fichan solo la entrada: la salida se estima con la duración del
  // turno (LOCAL.plataPorPersona.horasTurnoEmpleadas, 5 h), sin pasar del cierre.
  const horasEmp = cfg.horasTurnoEmpleadas || 5
  const empleadas = Object.entries(porPersona).filter(([n]) => !PERSONAS.includes(n)).map(([nombre, x]) => ({
    nombre, tramos: x.tramos, entradaSinSalida: x.abierto, salidaEstimada: x.abierto != null ? Math.min(cierre, x.abierto + horasEmp * 60) : null,
  }))
  return { admins, empleadas, cierre }
}
function adminEn(pres, min, iso, cfg) {
  const ahi = PERSONAS.filter(p => pres.admins[p]?.tramos.some(([a, b]) => min >= a && min < b))
  if (ahi.length <= 1) return ahi[0] || null
  const ficharon = ahi.filter(p => pres.admins[p].fuente === 'fichada')
  if (ficharon.length === 1) return ficharon[0]
  const delTurno = cfg.turnos[diaSemana(iso)]
  return ahi.includes(delTurno) ? delTurno : ahi[0]
}
function quienCierra(pres, iso, cfg) {
  const alCierre = adminEn(pres, pres.cierre - 1, iso, cfg)
  if (alCierre) return alCierre
  let mejor = null, fin = -1   // el último que estuvo
  for (const p of PERSONAS) for (const [, b] of pres.admins[p]?.tramos || []) if (b > fin) { fin = b; mejor = p }
  return mejor || cfg.turnos[diaSemana(iso)]
}
const hhmm = m => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, '0')}`
export const textoEmpleada = e => [textoTramos(e.tramos), e.entradaSinSalida != null ? `${hhmm(e.entradaSinSalida)}–≈${hhmm(e.salidaEstimada)}` : ''].filter(Boolean).join(', ')
export const textoTramos = tramos => tramos.map(([a, b]) => `${hhmm(a)}–${hhmm(b)}`).join(', ')

export function calcularPlata({ ventas, cobrosMP = [], gastosCaja = [], paywayReal = {}, fichadas = [], cfg, desde, hasta, hoy }) {
  const dia = {}
  const fila = iso => (dia[iso] ||= {
    iso, partido: false, ventasEfectivo: 0, gastosCaja: 0,
    Adrián: { efectivo: 0, divisas: 0, transfer: 0, posnet: 0, posnetReal: false, posnetPayway: false },
    Jorge: { efectivo: 0, divisas: 0, transfer: 0, posnet: 0 },
    pix: 0, chicasEntra: 0, chicasRetiro: 0, transfChicas: [],
  })
  const fichPorDia = {}
  for (const f of fichadas) { const i = isoDeFechaApp(f.fecha); if (i && f.nombre) (fichPorDia[i] ||= []).push(f) }
  const presCache = {}
  const pres = iso => (presCache[iso] ||= presenciasDelDia(iso, fichPorDia[iso] || [], cfg))

  // Días de partido (alguna venta marcada)
  for (const v of ventas) if (v.partido && !v.anulado) { const i = isoDeFechaApp(v.fecha); if (i) fila(i).partido = true }

  // Ventas por medio
  const efectivoDia = {}, divisasDia = {}, paywayEstim = {}
  for (const p of partesApp(ventas)) {
    const iso = p.dia
    if (p.metodo === PIX) { fila(iso).pix += p.monto; continue }
    const cuentaT = (LOCAL.cuentasTransferencia || []).find(c => c.valor === p.metodo)?.cuenta
    if (cuentaT) {
      // Transferencia elegida por cuenta en el carrito: va directo a esa cuenta
      if (cuentaT === 'chicas') { fila(iso).chicasEntra += p.monto; fila(iso).transfChicas.push({ iso, hora: p.hora, monto: p.monto }) }
      else fila(iso)[cuentaT].transfer += p.monto
    } else if (TRANSFER.has(p.metodo)) {
      const quien = adminEn(pres(iso), minutos(p.hora), iso, cfg)
      if (quien) fila(iso)[quien].transfer += p.monto
      else { fila(iso).chicasEntra += p.monto; fila(iso).transfChicas.push({ iso, hora: p.hora, monto: p.monto }) }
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

  // Recorrido día por día desde el primer dato: efectivo (retiro diario) y cuenta de las chicas (retiro los
  // miércoles). En los días que vienen, el miércoles se cuenta que Adrián se pasa lo que quedó juntado.
  const todos = [...new Set([...Object.keys(efectivoDia), ...Object.keys(divisasDia), ...Object.keys(dia), ...Object.keys(cajaDia)])].sort()
  const primero = todos[0] || desde
  let chicas = 0, pendientes = []
  for (let d = diaDeIso(primero < desde ? primero : desde); d <= diaDeIso(hasta); d++) {
    const iso = isoDeDia(d), f = fila(iso)
    f.ventasEfectivo = efectivoDia[iso] || 0
    f.gastosCaja = -(cajaDia[iso] || 0)
    if (iso <= hoy) {
      const quien = f.partido ? 'Adrián' : quienCierra(pres(iso), iso, cfg)
      f.cierra = quien
      f[quien].efectivo += (efectivoDia[iso] || 0) + (cajaDia[iso] || 0)
      f[quien].divisas += divisasDia[iso] || 0
      chicas += f.chicasEntra; pendientes.push(...f.transfChicas)
    }
    if (diaSemana(iso) === cfg.diaRetiroChicas && chicas > 0) { f.chicasRetiro = chicas; f['Adrián'].transfer += chicas; chicas = 0; pendientes = [] }
    f.saldoChicas = chicas
    if (iso === hoy) f.pendientesChicas = [...pendientes]
  }

  // Posnets: Payway (real o estimado) y Mercado Pago (liberaciones)
  for (const [iso, monto] of Object.entries(paywayEstim)) fila(iso)['Adrián'].posnet += monto
  for (const [iso, v] of Object.entries(paywayReal)) {
    const { monto, estimado } = typeof v === 'number' ? { monto: v, estimado: false } : v
    const a = fila(iso)['Adrián']
    a.posnet = monto
    if (estimado) a.posnetPayway = true; else a.posnetReal = true
  }
  for (const c of cobrosMP) {
    if (!/approved/i.test(c.estado) || !c.fechaLiberacion) continue
    const iso = partirFechaMP(c.fechaLiberacion).dia
    if (iso) fila(iso)['Jorge'].posnet += c.neto || 0
  }

  const dias = []
  for (let d = diaDeIso(desde); d <= diaDeIso(hasta); d++) {
    const f = fila(isoDeDia(d))
    for (const p of PERSONAS) { const x = f[p]; x.total = x.efectivo + x.divisas + x.transfer + x.posnet }
    f.presencia = pres(f.iso)
    f.dueno = f.cierra || (f.partido ? 'Adrián' : quienCierra(f.presencia, f.iso, cfg))
    f.futuro = f.iso > hoy
    dias.push(f)
  }
  // Acumulado desde el primer día mostrado
  const acum = { Adrián: 0, Jorge: 0 }
  for (const f of dias) for (const p of PERSONAS) { acum[p] += f[p].total; f[p].acumulado = acum[p] }
  // Totales: lo que ya entró (hasta hoy) y lo que va a entrar en los días que vienen del tramo
  const pasados = dias.filter(f => !f.futuro), futuros = dias.filter(f => f.futuro)
  const suma = (lista, p, k) => lista.reduce((s, f) => s + f[p][k], 0)
  const totales = Object.fromEntries(PERSONAS.map(p => [p, {
    efectivo: suma(pasados, p, 'efectivo'), divisas: suma(pasados, p, 'divisas'), transfer: suma(pasados, p, 'transfer'),
    posnet: suma(pasados, p, 'posnet'), total: suma(pasados, p, 'total'),
    aAcreditar: suma(futuros, p, 'total'), aAcreditarPosnet: suma(futuros, p, 'posnet'), aAcreditarChicas: suma(futuros, p, 'transfer'),
  }]))
  const pix = pasados.reduce((s, f) => s + f.pix, 0)
  const hoyF = dia[hoy]
  return { dias, totales, pix, saldoChicas: hoyF ? hoyF.saldoChicas : 0, pendientesChicas: hoyF?.pendientesChicas || [] }
}

// Calendario de acreditaciones que se baja de Payway (CSV: FECHA,DIA,MONTO EN ARS,MONTO EN USD,ESTADO).
// Devuelve [{ iso, monto, estimado }]: PAGADO = ya acreditado; ESTIMADO = lo que Payway prevé.
export function leerCalendarioPayway(texto) {
  const out = []
  for (const linea of String(texto || '').split(/\r?\n/)) {
    const c = linea.split(/[,;]/).map(x => x.trim().replace(/^"|"$/g, ''))
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(c[0]) || /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(c[0])
    if (!m) continue
    const iso = c[0].includes('-') ? c[0] : `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
    const monto = Number(c[2])
    if (!Number.isFinite(monto)) continue
    out.push({ iso, monto, estimado: /ESTIMADO/i.test(c[4] || '') })
  }
  return out
}
