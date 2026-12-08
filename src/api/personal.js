// src/api/personal.js
// "Mis pagos" de Adrián con su mamá: en la MISMA planilla del local, pero en hojas propias que solo usa esta
// solapa (solo Adrián la ve en la app). No se escribe nada en PAGOS, INGRESOS, stock ni en el LOG del local.
// Ojo: quien tenga acceso a la planilla en Google Sheets sí puede abrir estas hojas.
//
// Hojas (se crean solas la primera vez):
//   MIS PAGOS · mismas columnas que PAGOS del local (A–W), así los reportes funcionan igual.
//     TIPO "A COBRAR" = mamá le debe a Adrián (productos 3D que le pasa, gastos que paga por ella);
//     TIPO "GASTO" / "MERCADERÍA" = Adrián le debe a mamá; "SALDO CUENTA" = diferencia de un reporte.
//     Productos 3D: se eligen de ARTICULOS del local y se valúan a su costo, sin tocar el stock del local.
//   MIS PAGOS REPORTES · como REPORTES del local.   MIS PAGOS LOG · lo que se hace en esta solapa.
import { planilla, getArgentinaDate, FORMAS_SALDO } from './sheets.js'
import { parseMonto } from '../lib/montos.js'

const ID = import.meta.env.VITE_SHEET_ID || ''
export const hayPlanillaPersonal = !!ID
const P = ID ? planilla(ID) : null

export const TIPO_ME_DEBE = 'A COBRAR', TIPO_LE_DEBO = 'GASTO', TIPO_PRODUCTO_LE_DEBO = 'MERCADERÍA', TIPO_SALDO = 'SALDO CUENTA'
export const CONTRAPARTE = 'Mamá'
export const ETIQUETAS_PERSONALES = ['Alquiler Martín García', 'Prepaga Alemán', 'Otros']

const ENC_MOV = ['ID', 'TIPO', 'FECHA', 'FECHA PAGO', 'ID ARTICULO', 'ARTICULO', 'CANTIDAD', 'COSTO UNITARIO', 'TOTAL', 'DESCRIPCION', 'CON', 'MONTO PAGADO', 'PAGADO', 'USUARIO', 'ANULADO', 'MODIFICADO', 'COMPRA', 'COMPROBANTE', 'ETIQUETA', 'CORRESPONDE A', 'EDICIONES', 'CODIGO', 'REPORTE']
const ENC_REP = ['ID', 'FECHA', 'HORA', 'USUARIO', 'CONTRAPARTE', 'A COBRAR', 'PAGOS', 'SALDO', 'COMO SE SALDO', 'LINEA SALDO', 'LINEAS', 'DETALLE', 'ESTADO', 'REABIERTO']
const ENC_LOG = ['FECHA', 'HORA', 'USUARIO', 'ACCION', 'DETALLE']

let _lista = null
async function asegurar() {
  if (!P) throw new Error('SIN_PLANILLA')
  if (!_lista) _lista = P.asegurarHojas({ 'MIS PAGOS': ENC_MOV, 'MIS PAGOS REPORTES': ENC_REP, 'MIS PAGOS LOG': ENC_LOG }).catch(e => { _lista = null; throw e })
  return _lista
}
const ahora = () => { const dt = getArgentinaDate(); return `'${dt.fecha} ${dt.hora}` }
const txt = v => String(v ?? '').replace(/^'/, '').trim()
const esTrue = v => String(v).toUpperCase() === 'TRUE'

async function log(accion, detalle, usuario) {
  try { const dt = getArgentinaDate(); await P.append("'MIS PAGOS LOG'!A1", [[`'${dt.fecha}`, `'${dt.hora}`, usuario, accion, String(detalle).slice(0, 480)]]) } catch {}
}

// ── Movimientos ───────────────────────────────────────────────────────────────
export async function getMovimientos() {
  await asegurar()
  const data = await P.get("'MIS PAGOS'!A2:W")
  return (data.values || []).map((r, i) => ({
    rowNum: i + 2, idPago: r[0] || '', tipo: r[1] || '', fechaIngreso: txt(r[2]), fechaPago: txt(r[3]),
    articuloId: r[4] || '', articuloNombre: r[5] || '', cantidad: parseMonto(r[6]) || 0, costoUnitario: parseMonto(r[7]) || 0,
    costoTotal: parseMonto(r[8]) || 0, descripcion: r[9] || '', proveedor: r[10] || CONTRAPARTE, montoPagado: parseMonto(r[11]) || 0,
    pagado: esTrue(r[12]), empleado: r[13] || '', anulado: esTrue(r[14]), modificado: txt(r[15]),
    compra: '', comprobante: r[17] || '', etiqueta: r[18] || '', correspondeA: txt(r[19]), ediciones: r[20] || '', codigoProveedor: '',
    reporte: txt(r[22]),
  })).filter(p => p.idPago)
}

async function idNuevo() {
  const dt = getArgentinaDate(), [d, m, a] = dt.fecha.split('/')
  const prefijo = `M${String(a).slice(2)}${m.padStart(2, '0')}${d.padStart(2, '0')}-`
  const ids = ((await P.get("'MIS PAGOS'!A2:A")).values || []).map(r => r[0]).filter(x => String(x).startsWith(prefijo))
  return prefijo + String(ids.length + 1).padStart(3, '0')
}

// m: { tipo, fecha, articuloId, articuloNombre, cantidad, costoUnitario, descripcion, etiqueta, correspondeA, montoPagado, fechaPago }
function fila(id, m, usuario, extra = {}) {
  const total = Math.round((Number(m.cantidad) || 1) * (Number(m.costoUnitario) || 0) * 100) / 100
  const pagado = Number(m.montoPagado) || 0
  return [id, m.tipo, `'${m.fecha}`, m.fechaPago ? `'${m.fechaPago}` : '', m.articuloId || '', m.articuloNombre || '', Number(m.cantidad) || 1, Number(m.costoUnitario) || 0, total,
    m.descripcion || '', m.con || CONTRAPARTE, pagado, pagado >= total - 0.5 && total > 0 ? 'TRUE' : 'FALSE', usuario, extra.anulado ? 'TRUE' : 'FALSE', ahora(), '', '',
    m.etiqueta || '', m.correspondeA ? `'${m.correspondeA}` : '', extra.ediciones || '', '', extra.reporte || '']
}

export async function registrarMovimiento(m, usuario) {
  await asegurar()
  const id = await idNuevo()
  await P.append("'MIS PAGOS'!A1", [fila(id, m, usuario)])
  await log('ALTA', `${id} · ${m.tipo} · ${m.articuloNombre || m.etiqueta || ''} ${m.descripcion || ''} · $${Math.round((m.cantidad || 1) * (m.costoUnitario || 0))}`, usuario)
  return id
}

export async function actualizarMovimiento(p, m, usuario) {
  await asegurar()
  if (p.reporte) throw new Error('EN_REPORTE')
  const ed = [p.ediciones, `${getArgentinaDate().fecha} ${usuario}`].filter(Boolean).join(' | ').slice(-400)
  await P.update(`'MIS PAGOS'!A${p.rowNum}:W${p.rowNum}`, [fila(p.idPago, m, usuario, { ediciones: ed })])
  await log('EDICION', `${p.idPago} · ${m.articuloNombre || m.etiqueta || ''} ${m.descripcion || ''}`, usuario)
}

// Pago o cobro (total o parcial): suma al monto pagado
export async function registrarPagoMovimiento(p, monto, fecha, usuario) {
  await asegurar()
  const nuevo = Math.round(((p.montoPagado || 0) + monto) * 100) / 100
  await P.update(`'MIS PAGOS'!D${p.rowNum}`, [[`'${fecha}`]])
  await P.update(`'MIS PAGOS'!L${p.rowNum}:M${p.rowNum}`, [[nuevo, nuevo >= (p.costoTotal || 0) - 0.5 ? 'TRUE' : 'FALSE']])
  await P.update(`'MIS PAGOS'!P${p.rowNum}`, [[ahora()]])
  await log(p.tipo === TIPO_ME_DEBE ? 'COBRO' : 'PAGO', `${p.idPago} · $${Math.round(monto)} · ${fecha}`, usuario)
}

export async function anularMovimiento(p, usuario) {
  await asegurar()
  if (p.reporte) throw new Error('EN_REPORTE')
  await P.update(`'MIS PAGOS'!O${p.rowNum}:P${p.rowNum}`, [['TRUE', ahora()]])
  await log('ANULADO', p.idPago, usuario)
}

// ── Reportes (mismo funcionamiento que los del local) ───────────────────────────
const saldoDe = p => p.pagado ? 0 : Math.max(0, (p.costoTotal || 0) - (p.montoPagado || 0))

export async function getReportes() {
  await asegurar()
  const data = await P.get("'MIS PAGOS REPORTES'!A2:N")
  return (data.values || []).map((r, i) => [r, i]).filter(([r]) => r[0]).map(([r, i]) => {
    let detalle = []
    try { detalle = JSON.parse(txt(r[11]) || '[]') } catch {}
    return {
      fila: i + 2, id: r[0], fecha: txt(r[1]), hora: txt(r[2]), usuario: r[3] || '', contraparte: r[4] || '',
      totalCobrar: parseMonto(r[5]) || 0, totalPagar: parseMonto(r[6]) || 0, saldo: Number(String(r[7] ?? '').replace(/[$\s.]/g, '').replace(',', '.')) || 0,
      forma: r[8] || '', lineaSaldo: r[9] || '', nLineas: Number(r[10]) || 0, detalle, estado: String(r[12] || 'CERRADO').toUpperCase(), reabierto: r[13] || '',
    }
  })
}

export async function cerrarReporte({ contraparte, lineas, forma, empleado = '' }) {
  if (!lineas.length) throw new Error('SIN_LINEAS')
  await asegurar()
  const [actuales, reportes] = await Promise.all([getMovimientos(), getReportes()])
  const porId = Object.fromEntries(actuales.map(p => [p.idPago, p]))
  const filas = lineas.map(l => {
    const p = porId[l.idPago]
    if (!p || p.anulado || p.reporte || Math.abs(saldoDe(p) - l.monto) > 0.5) throw new Error('CAMBIARON')
    return { ...l, p }
  })
  const totalCobrar = filas.filter(l => l.lado === 'cobrar').reduce((s, l) => s + l.monto, 0)
  const totalPagar = filas.filter(l => l.lado === 'pagar').reduce((s, l) => s + l.monto, 0)
  const saldo = Math.round((totalCobrar - totalPagar) * 100) / 100
  const formaFinal = Math.abs(saldo) < 0.5 ? 'SIN_DIFERENCIA' : forma
  if (!FORMAS_SALDO[formaFinal]) throw new Error('FALTA_FORMA')
  const dt = getArgentinaDate()
  const pref = `R${String(dt.raw.getFullYear()).slice(2)}${String(dt.raw.getMonth() + 1).padStart(2, '0')}`
  const usados = new Set(reportes.map(r => r.id))
  let n = reportes.filter(r => String(r.id).startsWith(pref)).length + 1
  while (usados.has(`${pref}-${String(n).padStart(2, '0')}`)) n++
  const id = `${pref}-${String(n).padStart(2, '0')}`
  let lineaSaldo = ''
  if (formaFinal === 'PROXIMO') {
    lineaSaldo = await registrarMovimiento({ tipo: saldo > 0 ? TIPO_ME_DEBE : TIPO_SALDO, fecha: dt.fecha, cantidad: 1, costoUnitario: Math.abs(saldo), descripcion: `Saldo del reporte ${id}`, con: contraparte }, empleado)
  }
  const detalle = filas.map(l => ({ i: l.idPago, l: l.lado === 'cobrar' ? 'c' : 'p', m: Math.round(l.monto * 100) / 100, a: [l.p.montoPagado || 0, l.p.pagado ? 1 : 0, l.p.fechaPago || ''] }))
  await P.append("'MIS PAGOS REPORTES'!A1", [[id, `'${dt.fecha}`, `'${dt.hora}`, empleado, contraparte, Math.round(totalCobrar), Math.round(totalPagar), Math.round(saldo),
    FORMAS_SALDO[formaFinal], lineaSaldo, filas.length, `'${JSON.stringify(detalle)}`, 'CERRADO', '']])
  const mod = ahora(), data = []
  filas.forEach(({ p }) => {
    data.push({ range: `'MIS PAGOS'!D${p.rowNum}`, values: [[`'${dt.fecha}`]] })
    data.push({ range: `'MIS PAGOS'!L${p.rowNum}:M${p.rowNum}`, values: [[Math.round((p.costoTotal || 0) * 100) / 100, 'TRUE']] })
    data.push({ range: `'MIS PAGOS'!P${p.rowNum}`, values: [[mod]] })
    data.push({ range: `'MIS PAGOS'!W${p.rowNum}`, values: [[id]] })
  })
  await P.batch(data)
  await log('REPORTE_CERRADO', `${id} · a cobrar $${Math.round(totalCobrar)} · pagos $${Math.round(totalPagar)} · ${FORMAS_SALDO[formaFinal]}`, empleado)
  return { id, fecha: dt.fecha, hora: dt.hora, forma: formaFinal, lineaSaldo, totalCobrar, totalPagar, saldo }
}

export async function reabrirReporte(rep, empleado = '') {
  if (rep.estado !== 'CERRADO') throw new Error('YA_REABIERTO')
  await asegurar()
  const actuales = await getMovimientos()
  const porId = Object.fromEntries(actuales.map(p => [p.idPago, p]))
  const saldoP = rep.lineaSaldo ? porId[rep.lineaSaldo] : null
  if (saldoP && !saldoP.anulado) {
    if (saldoP.reporte) throw new Error('SALDO_EN_OTRO_REPORTE')
    if ((saldoP.montoPagado || 0) > 0) throw new Error('SALDO_YA_PAGADO')
  }
  const mod = ahora(), data = []
  for (const d of rep.detalle) {
    const p = porId[d.i]
    if (!p || p.reporte !== rep.id) continue
    const [mp, pagado, fp] = d.a || [0, 0, '']
    data.push({ range: `'MIS PAGOS'!D${p.rowNum}`, values: [[fp ? `'${fp}` : '']] })
    data.push({ range: `'MIS PAGOS'!L${p.rowNum}:M${p.rowNum}`, values: [[mp, pagado ? 'TRUE' : 'FALSE']] })
    data.push({ range: `'MIS PAGOS'!P${p.rowNum}`, values: [[mod]] })
    data.push({ range: `'MIS PAGOS'!W${p.rowNum}`, values: [['']] })
  }
  if (saldoP && !saldoP.anulado) data.push({ range: `'MIS PAGOS'!O${saldoP.rowNum}:P${saldoP.rowNum}`, values: [['TRUE', mod]] })
  await P.batch(data)
  const dt = getArgentinaDate()
  await P.update(`'MIS PAGOS REPORTES'!M${rep.fila}:N${rep.fila}`, [['REABIERTO', `'${dt.fecha} ${dt.hora.slice(0, 5)} · ${empleado}`]])
  await log('REPORTE_REABIERTO', rep.id, empleado)
}

export const apiReportesPersonal = { getReportes, cerrarReporte, reabrirReporte }
