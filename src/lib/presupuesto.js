// src/lib/presupuesto.js
// Presupuesto del mes de la Esquina (Adrián y Jorge juntos). La idea: pagar los gastos del mes
// (mercadería, gastos fijos, sueldos y regalías) con lo que entra ese mismo mes, para poder ahorrar.
//
//   ENTRA   = lo que entró en el mes + lo ya vendido que acredita antes de fin de mes (Plata por persona,
//             sin Pix: el Pix lo descuenta el proveedor) + las ventas que faltan en el mes (estimadas).
//   SALE    = lo pagado en el mes en Pagos (por fecha de pago) + los gastos fijos que faltan pagar este mes.
//   LIBRE   = ENTRA − SALE: lo que queda para comprar mercadería.
//
// Todo se calcula con los datos, sin montos elegidos a mano, y teniendo en cuenta la temporada:
//   · Ventas que faltan: lo que se vendió el año pasado en esos mismos días del mes, por el crecimiento
//     (ventas de los últimos 90 días contra los mismos 90 días del año anterior).
//   · Mercadería "normal" para el mes: el costo de lo que se espera vender (costo de lo vendido en ese mes
//     del año pasado, por el crecimiento). Así diciembre, enero, febrero y julio piden más que el resto.
//   · Para reponer: esa mercadería normal menos lo que ya se compró en el mes.
// Avisos:
//   · Rojo: lo libre (aun contando las ventas que faltan) no alcanza: hay que frenar compras o usar ahorro.
//   · Amarillo: alcanza para los gastos pero no para reponer lo que se espera vender; o, sin contar las
//     ventas que faltan, todavía no alcanza.
//   · Mercadería: lo comprado en el mes ya pasó la mercadería normal del mes.
import { sugerirEtiqueta, sugerirMes, ETIQUETAS_MES_VENCIDO, ETIQUETAS_AGUINALDO } from './etiquetasGastos.js'

const DIA = 86400000
const diaN = iso => Math.floor(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DIA)
const isoN = n => new Date(n * DIA).toISOString().slice(0, 10)
export const isoDeFecha = f => { const [d, m, a] = String(f || '').replace(/^'/, '').split(' ')[0].split('/').map(Number); return d && m && a ? `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '' }
const finDeMes = iso => { const [a, m] = iso.split('-').map(Number); return isoN(Math.floor(Date.UTC(a, m, 0) / DIA)) }
const menosUnAnio = iso => `${+iso.slice(0, 4) - 1}${iso.slice(4)}`.replace(/-02-29$/, '-02-28')
const COMISION_MEDIA = 0.04   // lo que se va en comisiones e impuestos de las ventas, en promedio (para las ventas que faltan)

// Ventas y costo de lo vendido por día (sin anuladas). Pix aparte: no entra a ninguna cuenta.
function porDia(ventas) {
  const out = {}
  for (const v of ventas) {
    if (v.anulado) continue
    const iso = isoDeFecha(v.fecha); if (!iso) continue
    const x = (out[iso] ||= { venta: 0, costo: 0, pix: 0 })
    x.venta += v.precioTotalFinal || 0
    x.costo += v.costoTotal || 0
    for (const p of v.pagos || []) if (p.metodo === 'Pix') x.pix += p.monto || 0
    if (!(v.pagos || []).length && v.metodoPago === 'Pix') x.pix += v.precioTotalFinal || 0
  }
  return out
}
const sumaRango = (pd, desde, hasta, k) => { let s = 0; for (let d = diaN(desde); d <= diaN(hasta); d++) s += pd[isoN(d)]?.[k] || 0; return s }

const pagadoDe = p => (Number(p.montoPagado) || 0) > 0 ? Number(p.montoPagado) : p.pagado ? (p.costoTotal || 0) : 0
const etiquetaDe = p => p.etiqueta || sugerirEtiqueta(p.descripcion)
const esMercaderia = p => /MERCADER/i.test(p.tipo || '')
// El medio aguinaldo se paga hasta el 18 de junio / diciembre, pero se carga en Pagos con el recibo de julio /
// enero: para el presupuesto cuenta en el mes de la cuota (junio o diciembre), no en el de la fecha de pago.
const esAguinaldo = p => ETIQUETAS_AGUINALDO.has(etiquetaDe(p))
const cuotaAguinaldo = p => p.correspondeA || sugerirMes(p.descripcion, p.fechaPago || p.fechaIngreso, etiquetaDe(p))
// Mes (aaaa-mm) en que la plata salió: el de la fecha de pago, salvo el aguinaldo (el de su cuota)
const mesDeSalida = p => esAguinaldo(p) ? cuotaAguinaldo(p) : isoDeFecha(p.fechaPago).slice(0, 7)

// fijos: [{ etiqueta, dia, desde? }] (LOCAL.presupuesto.fijos)
// plataMes: resultado de calcularPlata para el mes en curso (desde el 1 hasta fin de mes)
// calculados: { etiqueta → monto } de los gastos que se pueden calcular (regalías): se usa ese monto y no el último pagado
export function calcularPresupuesto({ ventas, pagos, plataMes, fijos = [], hoy, calculados = {} }) {
  const mes = hoy.slice(0, 7), ini = `${mes}-01`, fin = finDeMes(hoy)
  const enMes = iso => iso >= ini && iso <= fin
  const pd = porDia(ventas)

  // Crecimiento: últimos 90 días contra los mismos 90 días del año anterior (si hay datos)
  const desde90 = isoN(diaN(hoy) - 90), hasta90 = isoN(diaN(hoy) - 1)
  const v90 = sumaRango(pd, desde90, hasta90, 'venta'), v90a = sumaRango(pd, menosUnAnio(desde90), menosUnAnio(hasta90), 'venta')
  const crecimiento = v90a > 0 ? Math.min(2.5, Math.max(0.4, v90 / v90a)) : null

  // Ventas que faltan en el mes (desde mañana): mismo tramo del año pasado × crecimiento; sin datos, ritmo de los últimos 14 días
  const manana = isoN(diaN(hoy) + 1)
  const diasFaltan = Math.max(0, diaN(fin) - diaN(hoy))
  let ventasFaltan = 0, fuenteFaltan = ''
  if (diasFaltan > 0) {
    const va = sumaRango(pd, menosUnAnio(manana), menosUnAnio(fin), 'venta') - sumaRango(pd, menosUnAnio(manana), menosUnAnio(fin), 'pix')
    if (crecimiento && va > 0) { ventasFaltan = va * crecimiento; fuenteFaltan = 'año pasado' }
    else { const r14 = (sumaRango(pd, isoN(diaN(hoy) - 14), hasta90, 'venta') - sumaRango(pd, isoN(diaN(hoy) - 14), hasta90, 'pix')) / 14; ventasFaltan = r14 * diasFaltan; fuenteFaltan = 'ritmo de los últimos 14 días' }
  }
  const ventasFaltanNeto = ventasFaltan * (1 - COMISION_MEDIA)

  // Mercadería normal del mes: costo de lo que se espera vender
  const costoMesAnt = sumaRango(pd, menosUnAnio(ini), menosUnAnio(fin), 'costo')
  let mercaderiaNormal, fuenteNormal
  if (crecimiento && costoMesAnt > 0) { mercaderiaNormal = costoMesAnt * crecimiento; fuenteNormal = 'costo de lo vendido en este mes del año pasado × crecimiento' }
  else { mercaderiaNormal = sumaRango(pd, isoN(diaN(hoy) - 30), hasta90, 'costo') * (diaN(fin) - diaN(ini) + 1) / 30; fuenteNormal = 'costo de lo vendido en los últimos 30 días' }
  const costoVendidoMes = sumaRango(pd, ini, hoy, 'costo')

  // Pagos del mes (por fecha de pago) y compras de mercadería del mes (por fecha de ingreso)
  const vivos = (pagos || []).filter(p => !p.anulado && !/COBRAR/i.test(p.tipo || ''))
  let pagadoMercaderia = 0, pagadoGastos = 0, comprasMes = 0
  const pagadoPorEtiqueta = {}
  for (const p of vivos) {
    const ii = isoDeFecha(p.fechaIngreso)
    const monto = pagadoDe(p)
    if (mesDeSalida(p) === mes && monto > 0) {
      if (esMercaderia(p)) pagadoMercaderia += monto
      else { pagadoGastos += monto; const e = etiquetaDe(p); pagadoPorEtiqueta[e] = (pagadoPorEtiqueta[e] || 0) + monto }
    }
    if (esMercaderia(p) && ii && enMes(ii)) comprasMes += p.costoTotal || 0
  }

  // Gastos fijos: pagados este mes, o pendientes (monto: lo cargado sin pagar, o lo del último mes que se pagó)
  const ultimoMonto = etiqueta => {
    const porMes = {}
    for (const p of vivos) {
      if (esMercaderia(p) || etiquetaDe(p) !== etiqueta) continue
      const ms = mesDeSalida(p); const m = pagadoDe(p)
      if (!ms || m <= 0 || ms >= mes) continue
      porMes[ms] = (porMes[ms] || 0) + m
    }
    const meses = Object.keys(porMes).sort()
    return meses.length ? porMes[meses[meses.length - 1]] : 0
  }
  const diaHoy = +hoy.slice(8, 10)
  const mesNum = +mes.slice(5, 7)
  const listaFijos = fijos.filter(f => !f.meses || f.meses.includes(mesNum)).map(f => {
    const pagado = pagadoPorEtiqueta[f.etiqueta] || 0
    const cargadoSinPagar = vivos.filter(p => !esMercaderia(p) && etiquetaDe(p) === f.etiqueta && pagadoDe(p) === 0 && (esAguinaldo(p) ? cuotaAguinaldo(p) === mes : enMes(isoDeFecha(p.fechaIngreso) || '0')))
      .reduce((s, p) => s + (p.costoTotal || 0), 0)
    // Aguinaldo sin uno anterior: la mitad del último sueldo
    const calculado = calculados[f.etiqueta]
    const estimado = cargadoSinPagar || (calculado ?? (ultimoMonto(f.etiqueta) || (ETIQUETAS_AGUINALDO.has(f.etiqueta) ? ultimoMonto(f.etiqueta.replace('Aguinaldo', 'Sueldo')) / 2 : 0)))
    const vence = `${mes}-${String(Math.min(f.dia, +fin.slice(8, 10))).padStart(2, '0')}`
    // A qué mes corresponde lo que se paga este mes (solo para mostrar: la cuenta va por fecha de pago)
    const [a, m] = mes.split('-').map(Number)
    const corresponde = ETIQUETAS_AGUINALDO.has(f.etiqueta) ? mes : ETIQUETAS_MES_VENCIDO.has(f.etiqueta) ? (m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`) : mes
    return { ...f, vence, corresponde, pagado, pendiente: pagado > 0 ? 0 : estimado, sinDato: pagado === 0 && !estimado && calculado == null, vencido: pagado === 0 && diaHoy > f.dia, cargado: cargadoSinPagar > 0 }
  })
  const fijosPendientes = listaFijos.reduce((s, f) => s + f.pendiente, 0)

  // Entradas del mes (los dos juntos)
  const tot = plataMes.totales
  const entro = (tot['Adrián']?.total || 0) + (tot['Jorge']?.total || 0)
  const aEntrar = (tot['Adrián']?.aAcreditar || 0) + (tot['Jorge']?.aAcreditar || 0)

  const pagado = pagadoMercaderia + pagadoGastos
  const libreSeguro = entro + aEntrar - pagado - fijosPendientes
  const libreEstimado = libreSeguro + ventasFaltanNeto
  const paraReponer = Math.max(0, mercaderiaNormal - comprasMes)

  const avisos = []
  let estado = 'verde'
  if (libreEstimado < 0) { estado = 'rojo'; avisos.push({ codigo: 'rojo', nivel: 'rojo', texto: 'No alcanza la plata del mes: aun con las ventas que faltan, los gastos superan lo que entra. Conviene frenar compras de mercadería.' }) }
  else if (libreEstimado < paraReponer) { estado = 'amarillo'; avisos.push({ codigo: 'poca', nivel: 'amarillo', texto: 'Poca plata para mercadería: alcanza para los gastos, pero no para reponer lo que se espera vender este mes.' }) }
  else if (libreSeguro < 0) { estado = 'amarillo'; avisos.push({ codigo: 'depende', nivel: 'amarillo', texto: 'Con lo ya vendido todavía no alcanza para los gastos del mes: depende de las ventas que faltan.' }) }
  if (comprasMes > mercaderiaNormal * 1.1 && mercaderiaNormal > 0) {
    if (estado === 'verde') estado = 'amarillo'
    avisos.push({ codigo: 'compras', nivel: 'amarillo', texto: `Este mes ya se compró más mercadería de la normal para la temporada (${Math.round(comprasMes / mercaderiaNormal * 100)}% de lo que se espera vender, a costo).` })
  }
  return {
    mes, hoy, fin, entro, aEntrar, ventasFaltan, ventasFaltanNeto, fuenteFaltan, diasFaltan, crecimiento,
    pagadoMercaderia, pagadoGastos, pagado, fijos: listaFijos, fijosPendientes,
    comprasMes, mercaderiaNormal, fuenteNormal, costoVendidoMes, paraReponer,
    libreSeguro, libreEstimado, estado, avisos,
  }
}

// Etiquetas del presupuesto (aviso de arriba y explicación en Plata → Presupuesto). Orden = prioridad.
export const ETIQUETAS_PRESUPUESTO = [
  { codigo: 'rojo', nivel: 'rojo', etiqueta: '⛔ No alcanza la plata del mes' },
  { codigo: 'poca', nivel: 'amarillo', etiqueta: '💸 Poca plata para mercadería' },
  { codigo: 'depende', nivel: 'amarillo', etiqueta: '⏳ Depende de las ventas que faltan' },
  { codigo: 'compras', nivel: 'amarillo', etiqueta: '📦 Compras de mercadería altas' },
  { codigo: 'verde', nivel: 'verde', etiqueta: '✅ Hay plata para mercadería' },
]
// La etiqueta principal del mes (la más grave de los avisos)
export function etiquetaPresupuesto(p) {
  const cods = new Set((p?.avisos || []).map(a => a.codigo))
  return ETIQUETAS_PRESUPUESTO.find(e => cods.has(e.codigo)) || ETIQUETAS_PRESUPUESTO[ETIQUETAS_PRESUPUESTO.length - 1]
}
