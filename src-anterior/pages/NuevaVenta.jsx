// src/pages/NuevaVenta.jsx
import { urlLiviana } from '../lib/comprimirImagen.js'
import { useState, useEffect, useRef, useMemo } from 'react'
import { calcularPromosConfig, fijaPausada, promoVigente as promoConfigVigente, etiquetaPromo } from '../lib/promos.js'
import { idCanonico, coincideCodigoProv, registrarVenta, registrarLog, REMERAS_XXXL, calcularPromoXXXL, getPromoXXXLEstado, POSNET_METODOS, posnetDeMetodo, posnetDeVenta, metodosDe, socioPermitido, calcularRedondeoSocio, usaPosnet as metodoUsaPosnet, SEP_METODOS } from '../api/sheets.js'
import BarcodeScanner from '../components/BarcodeScanner.jsx'
import ElegirTalle from '../components/ElegirTalle.jsx'
import { variantesPorPadre, esVariante, buscarPorCodigo, conTalles } from '../lib/talles.js'
import useLectorPistola, { sinCodigo } from '../lib/useLectorPistola.js'
import { encolarVenta } from '../lib/colaVentas.js'
import ElegirRegalo from '../components/ElegirRegalo.jsx'
import DescuentoExcepcional from '../components/DescuentoExcepcional.jsx'
import { LOCAL } from '../config/local.js'
import { variantesDe, quedanVariantes } from '../lib/variantesPrecio.js'
import { getHistoricoVentas } from '../api/sheets.js'

const METODOS_PAGO_BASE = [
  { valor: 'Efectivo Pesos',    icon: '💵', label: 'Efectivo $' },
  { valor: 'Efectivo Dólares',  icon: '🇺🇸', label: 'Dólares' },
  { valor: 'Efectivo Reales',   icon: '🇧🇷', label: 'Reales' },
  { valor: 'Efectivo Euros',    icon: '🇪🇺', label: 'Euros' },
  { valor: 'Tarjeta de Crédito', icon: '💳', label: 'Crédito' },
  { valor: 'Tarjeta de Débito',  icon: '💳', label: 'Débito' },
  { valor: 'QR',                icon: '📱', label: 'QR' },
  { valor: 'Transferencia',     icon: '🏦', label: 'Transfer.' },
  { valor: 'Pix',               icon: '💠', label: 'Pix' },
]
// Donde el local tiene varias cuentas (LOCAL.cuentasTransferencia), "Transferencia" se elige por cuenta
const METODOS_PAGO = METODOS_PAGO_BASE.flatMap(m => m.valor === 'Transferencia' && LOCAL.cuentasTransferencia?.length
  ? LOCAL.cuentasTransferencia.map(c => ({ valor: c.valor, icon: '🏦', label: c.label }))
  : [m])

const DTO_SOCIO = 10 // % de descuento para socios del Club Atlético Boca Juniors

// ── Imanes ───────────────────────────────────────────────────────────────────
const IMANES_A = new Set(['TB00049','TB00050','TB00051','TB00052','TB00053','TB00054','TB00055','TB00056','TB00058','TB00359','TB01011','TB01043','TB01044','TB01089','TB01090','TB01127'])
const IMANES_B = new Set(['TB00399','TB00433','TB00587','TB00741','TB00805','TB00059'])

function precioImanConDescuento(grupo, cantidadTotal) {
  if (grupo === 'A') {
    if (cantidadTotal >= 3) return 6000
    if (cantidadTotal === 2) return 7000
    return 8000
  }
  if (grupo === 'B') {
    if (cantidadTotal >= 3) return 4000
    if (cantidadTotal === 2) return 5000
    return 6000
  }
  return null
}

// ── Promos temporales (vencen 15/06/2026 23:00 ART = 16/06/2026 02:00 UTC) ──
const PROMO_EXPIRY = new Date('2026-06-16T02:00:00.000Z')

const LLAVEROS_PROMO = new Set([
  'TB00156','TB00157','TB00158','TB00159','TB00160','TB00161','TB00162','TB00164',
  'TB00165','TB00166','TB00167','TB00168','TB00169','TB00171','TB00240','TB00487',
  'TB00499','TB00558','TB00779','TB00802','TB00819','TB00836','TB00839','TB00847',
  'TB00855','TB00856','TB00865','TB00871','TB00879','TB01008','TB01012','TB01021',
  'TB01034','TB01039','TB01042','TB01064','TB01072','TB01079','TB01080','TB01081',
])
const REMERAS_PROMO = conTalles(new Set(['TB00708','TB00714']))
const CHOMBAS_PROMO = conTalles(new Set(['TB00969','TB00970']))

// ── Combo Alfajores (sin vencimiento): 6 unidades combinadas = $13.000 ──────
const ALFAJORES_PROMO = new Set(['TB01118','TB01117','TB01098'])
const ALFAJORES_PRECIO_GRUPO = 13000
const ALFAJORES_CANT_GRUPO = 6

// Reparte el combo en el orden en que los alfajores fueron agregados al carrito:
// las primeras unidades hasta completar cada grupo de 6 van al precio de combo,
// el resto (sueltas) queda al precio de lista de su propio renglón.
function calcularComboAlfajores(carrito) {
  const itemsAlf = carrito.filter(i => ALFAJORES_PROMO.has(i.id))
  const cantTotal = itemsAlf.reduce((s, i) => s + i.cantidad, 0)
  const grupos = Math.floor(cantTotal / ALFAJORES_CANT_GRUPO)
  const unidadesEnCombo = grupos * ALFAJORES_CANT_GRUPO
  const precioPorUnidadCombo = ALFAJORES_PRECIO_GRUPO / ALFAJORES_CANT_GRUPO

  let acumulado = 0
  let descuento = 0
  const detallePorId = {}
  itemsAlf.forEach(item => {
    const desde = acumulado
    const hasta = acumulado + item.cantidad
    const enCombo = Math.max(0, Math.min(hasta, unidadesEnCombo) - desde)
    const sueltas = item.cantidad - enCombo
    const totalLinea = enCombo * precioPorUnidadCombo + sueltas * item.precioUnitario
    detallePorId[item.id] = {
      enCombo, sueltas, totalLinea,
      precioPromedioLinea: item.cantidad > 0 ? totalLinea / item.cantidad : item.precioUnitario,
    }
    descuento += enCombo * (item.precioUnitario - precioPorUnidadCombo)
    acumulado = hasta
  })

  return { cantTotal, grupos, unidadesEnCombo, descuento, detallePorId }
}

function promosActivas() {
  return Date.now() < PROMO_EXPIRY.getTime()
}

function precioLlaveroPromo(cantTotal) {
  if (cantTotal >= 6) return 4667  // $28.000 / 6 = $4.666,67 → redondeado $4.667
  if (cantTotal >= 3) return 5000  // $15.000 / 3 = $5.000
  return 6000
}

// ── Cálculo de totales ────────────────────────────────────────────────────────
function calcularTotalesConDescuento(carrito, descCarrito, xxxlDisponibles = 0, promos = []) {
  const activo = promosActivas()
  // Promos fijas que se pueden pausar desde la solapa Promos
  const imanesPausados = fijaPausada(promos, 'FIJA-IMANES'), alfajoresPausados = fijaPausada(promos, 'FIJA-ALFAJORES')

  let cantA = 0, cantB = 0, cantLlaveros = 0
  carrito.forEach(item => {
    if (imanesPausados) {}
    else if (IMANES_A.has(item.id)) cantA += item.cantidad
    else if (IMANES_B.has(item.id)) cantB += item.cantidad
    if (activo && LLAVEROS_PROMO.has(item.id)) cantLlaveros += item.cantidad
  })

  let subtotalBruto = 0
  let descuentoImanes = 0
  let descuentoPromo = 0

  carrito.forEach(item => {
    const subtotalItem = item.precioUnitario * item.cantidad
    subtotalBruto += subtotalItem

    if (IMANES_A.has(item.id) && cantA > 1) {
      descuentoImanes += (item.precioUnitario - precioImanConDescuento('A', cantA)) * item.cantidad
    } else if (IMANES_B.has(item.id) && cantB > 1) {
      descuentoImanes += (item.precioUnitario - precioImanConDescuento('B', cantB)) * item.cantidad
    }

    if (activo) {
      if (LLAVEROS_PROMO.has(item.id)) {
        descuentoPromo += (item.precioUnitario - precioLlaveroPromo(cantLlaveros)) * item.cantidad
      } else if (REMERAS_PROMO.has(item.id)) {
        descuentoPromo += (item.precioUnitario - 11500) * item.cantidad
      } else if (CHOMBAS_PROMO.has(item.id)) {
        descuentoPromo += (item.precioUnitario - 18000) * item.cantidad
      }
    }
  })

  const comboAlfajores = alfajoresPausados ? { grupos: 0, descuento: 0, detallePorId: {} } : calcularComboAlfajores(carrito)
  const descuentoAlfajores = comboAlfajores.descuento

  // Promo 2x1 remeras XXXL: se aplica antes de los descuentos de socio / manuales
  const promoXXXL = calcularPromoXXXL(carrito, xxxlDisponibles)
  const descuentoXXXL = promoXXXL.descuento
  const xxxlPorId = {}
  carrito.forEach((item, idx) => { xxxlPorId[item.id] = promoXXXL.porItem[idx] })

  // Promos configurables (solapa Promos): no entran los artículos con promo fija ni las remeras del 2x1
  const excluir = new Set([...(imanesPausados ? [] : [...IMANES_A, ...IMANES_B]), ...(alfajoresPausados ? [] : ALFAJORES_PROMO),
    ...carrito.filter(i => (i.xxxl || 0) > 0).map(i => i.id)])
  const promosCfg = calcularPromosConfig(carrito, promos, { excluir })
  const descuentoPromosCfg = promosCfg.total
  const cfgPorId = {}
  carrito.forEach((item, idx) => { cfgPorId[item.id] = (cfgPorId[item.id] || 0) + (promosCfg.porItem[idx] || 0) })

  const subtotalConDesc = subtotalBruto - descuentoImanes - descuentoPromo - descuentoAlfajores - descuentoXXXL - descuentoPromosCfg
  // Base del descuento de socio: sin las remeras del 2x1 XXXL (lo que se paga por ellas = descuentoXXXL)
  const baseDescuentos = subtotalConDesc - descuentoXXXL
  const descCarritoMonto = baseDescuentos * (descCarrito / 100)
  const totalNeto = subtotalConDesc - descCarritoMonto

  return { totalBruto: subtotalBruto, descuentoImanes, descuentoPromo, descuentoAlfajores, descuentoXXXL, promoXXXL, xxxlPorId, descuentoPromosCfg, promosCfg, cfgPorId, subtotalConDesc, baseDescuentos, descCarritoMonto, totalNeto, cantA, cantB, cantLlaveros, comboAlfajores }
}

function precioEfectivoItem(item, totales) {
  const cfg = totales.cfgPorId?.[item.id] || 0
  if (cfg > 0) return item.precioUnitario - cfg / item.cantidad
  const activo = promosActivas()
  if (IMANES_A.has(item.id) && totales.cantA > 1) return precioImanConDescuento('A', totales.cantA)
  if (IMANES_B.has(item.id) && totales.cantB > 1) return precioImanConDescuento('B', totales.cantB)
  if (ALFAJORES_PROMO.has(item.id) && totales.comboAlfajores?.grupos > 0) {
    const detalle = totales.comboAlfajores.detallePorId?.[item.id]
    if (detalle) return detalle.precioPromedioLinea
  }
  const xxxl = totales.xxxlPorId?.[item.id]
  if (xxxl?.descuento > 0) return item.precioUnitario - xxxl.descuento / item.cantidad
  if (activo) {
    if (LLAVEROS_PROMO.has(item.id)) return precioLlaveroPromo(totales.cantLlaveros)
    if (REMERAS_PROMO.has(item.id)) return 11500
    if (CHOMBAS_PROMO.has(item.id)) return 18000
  }
  return item.precioUnitario
}

function badgePromo(artId, cantLlaveros) {
  if (ALFAJORES_PROMO.has(artId)) return '🥮 6× combinados $13.000'
  if (!promosActivas()) return null
  if (LLAVEROS_PROMO.has(artId)) {
    if (cantLlaveros >= 6) return '🏷️ $4.667 c/u'
    if (cantLlaveros >= 3) return '🏷️ $5.000 c/u'
    return '🏷️ 3×$15k · 6×$28k'
  }
  if (REMERAS_PROMO.has(artId)) return '🏷️ $11.500'
  if (CHOMBAS_PROMO.has(artId)) return '🏷️ $18.000'
  return null
}

// Control para marcar cuántas unidades de una remera de la promo son talle XXXL
function XXXLControl({ item, estado, onCambiar }) {
  const n = item.xxxl || 0
  if (!estado) return <div style={S.xxxlInfo}>Consultando promo XXXL…</div>
  if (estado.error) return <div style={S.xxxlInfo}>No se pudo consultar la promo XXXL</div>
  if (!estado.activa && n === 0) return <div style={S.xxxlInfo}>{estado.vencida ? 'Promo 2x1 XXXL terminada (31/12)' : 'Promo 2x1 XXXL agotada'}</div>
  const leyenda = `2x1 · sin otros descuentos · quedan ${estado.disponibles}`
  if (item.cantidad === 1) {
    return (
      <div style={S.xxxlWrap}>
        <button style={{...S.xxxlBtn, ...(n > 0 ? S.xxxlBtnActivo : {})}} onClick={() => onCambiar(n > 0 ? -1 : 1)} aria-pressed={n > 0}>
          {n > 0 ? '✓ XXXL' : 'XXXL'}
        </button>
        <span style={S.xxxlSub}>{leyenda}</span>
      </div>
    )
  }
  return (
    <div style={S.xxxlWrap}>
      <div style={{...S.xxxlBtn, ...(n > 0 ? S.xxxlBtnActivo : {}), cursor:'default'}}>
        <button style={{...S.xxxlStep, opacity: n === 0 ? 0.4 : 1}} onClick={() => onCambiar(-1)} disabled={n === 0} aria-label="Una XXXL menos">−</button>
        <span>XXXL: {n} de {item.cantidad}</span>
        <button style={{...S.xxxlStep, opacity: n >= item.cantidad ? 0.4 : 1}} onClick={() => onCambiar(1)} disabled={n >= item.cantidad} aria-label="Una XXXL más">+</button>
      </div>
      <span style={S.xxxlSub}>{leyenda}</span>
    </div>
  )
}

export default function NuevaVenta({ promos = [], articulos, loadingArticulos, onVentaRegistrada, usuarios: usuariosProp, stockMap = {}, empleadoFijo = null, esAdmin = false, cargadoPor = '', modoPartido = false, masVendidos = [] }) {
  // Fecha de la venta (solo Admin): por defecto es "ahora". Se cambia a mano para cargar una venta de
  // otro día, y después de guardarla vuelve sola a "ahora".
  const [fechaOtra, setFechaOtra] = useState(null) // null | { dia: 'aaaa-mm-dd', hora: 'hh:mm' }
  const hoyInput = () => { const [d, m, a] = new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }).split('/'); return `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` }
  const horaAhora = () => new Date().toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour12: false }).slice(0, 5)
  const fechaOtraTexto = fechaOtra ? `${fechaOtra.dia.split('-').reverse().map((x, i) => i < 2 ? String(Number(x)) : x).join('/')} ${fechaOtra.hora}` : ''
  const [carrito, setCarrito] = useState([])
  // Posnet elegido por el vendedor para cada medio ({ 'Tarjeta de Crédito': 'BLANCO', … }).
  // Si no eligió, se usa el que corresponde por regla (crédito blanco; débito y QR amarillo).
  const [posnetElegido, setPosnetElegido] = useState({})
  const [busqueda, setBusqueda] = useState('')
  const [metodoPago, setMetodoPago] = useState('Efectivo Pesos')
  // Cambio de producto: lo que devuelve el cliente (al precio actual) entra en negativo.
  // Si queda saldo a favor del cliente no se devuelve: tiene que llevar algo más en el momento.
  const [modoCambio, setModoCambio] = useState(false)
  const [devueltos, setDevueltos] = useState([])
  const [destino, setDestino] = useState('devuelve') // a dónde van los productos que se tocan / escanean
  // Cobro con 2 medios: el primero es metodoPago (con el monto que se cobró con él) y el segundo se lleva el resto
  const [dividido, setDividido] = useState(false)
  const [metodo2, setMetodo2] = useState('')
  const [monto1, setMonto1] = useState('')
  const [montoDivisa2, setMontoDivisa2] = useState('')
  const metodoCompleto = dividido && metodo2 ? `${metodoPago}${SEP_METODOS}${metodo2}` : metodoPago
  const [empleado, setEmpleado] = useState('')
  const [socio, setSocio] = useState(false)
  const [dtoExc, setDtoExc] = useState(null)          // { tipo: '%' | '$', valor, motivo? }
  const [modalExc, setModalExc] = useState(null)      // 'valor' | 'motivo'
  // Si se saca un producto del carrito (o se vacía o se reinicia), el descuento excepcional se borra
  // (se mira qué productos hay, no cuántos renglones: marcar una copa 2025 no cuenta como sacar un producto)
  const productosAntes = useRef([])
  const productosClave = [...new Set(carrito.map(i => i.id))].sort().join('|')
  useEffect(() => {
    const ahora = productosClave ? productosClave.split('|') : []
    if (dtoExc && productosAntes.current.some(id => !ahora.includes(id))) {
      setDtoExc(null); setModalExc(null)
      registrarLog({ accion: 'DTO_EXCEPCIONAL_QUITADO', detalle: ahora.length ? 'Se sacó un producto del carrito' : 'Carrito vacío o reiniciado', empleado: cargadoPor || empleado, resultado: 'OK' })
    }
    productosAntes.current = ahora
  }, [productosClave])
  // El descuento manual por porcentaje se sacó: el único descuento de carrito es el de socio
  const descAplicado = socio && !modoCambio && socioPermitido(metodoCompleto) ? DTO_SOCIO : 0
  const [usuarios, setUsuarios] = useState([])
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState(null)
  const [confirmarReinicio, setConfirmarReinicio] = useState(false)
  // Regalos de esta venta: van aparte del carrito (no tocan precios ni promos) y se guardan con la venta
  const [regalos, setRegalos] = useState([])
  const [eligiendoRegalo, setEligiendoRegalo] = useState(false)
  const [scannerAbierto, setScannerAbierto] = useState(false)
  const [montoDivisa, setMontoDivisa] = useState('')
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 600)
  // Estado de la promo 2x1 XXXL (unidades que le quedan). null = todavía no se consultó
  const [promoXXXLEstado, setPromoXXXLEstado] = useState(null)

  // Si cambió el precio de un artículo que ya está en el carrito, se actualiza (se cobra el precio nuevo)
  useEffect(() => {
    if (!articulos.length) return
    const porId = Object.fromEntries(articulos.map(a => [a.id, a]))
    setCarrito(prev => {
      let cambio = false
      const nuevo = prev.map(i => {
        const a = porId[i.id]
        if (i.variante) {   // las unidades viejas mantienen su precio; solo se actualiza el costo
          if (!a || a.costoUnitario === i.costoUnitario) return i
          cambio = true
          return { ...i, costoUnitario: a.costoUnitario }
        }
        if (!a || (a.precioUnitario === i.precioUnitario && a.costoUnitario === i.costoUnitario)) return i
        cambio = true
        return { ...i, precioUnitario: a.precioUnitario, costoUnitario: a.costoUnitario }
      })
      return cambio ? nuevo : prev
    })
  }, [articulos])

  useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth < 600)
    window.addEventListener('resize', handler)
    return () => window.removeEventListener('resize', handler)
  }, [])

  const DIVISA_INFO = {
    'Efectivo Dólares': { code: 'USD', simbolo: 'US$', label: 'MONTO EN DÓLARES' },
    'Efectivo Euros':   { code: 'EUR', simbolo: '€',   label: 'MONTO EN EUROS' },
    'Efectivo Reales':  { code: 'BRL', simbolo: 'R$',  label: 'MONTO EN REALES' },
    // Pix: se cobra en reales pero no entra a la caja. Se anota "PIX BRL 150" para no sumarlo a las divisas en efectivo
    'Pix':              { code: 'BRL', simbolo: 'R$',  label: 'MONTO EN REALES (PIX)', prefijo: 'PIX ' },
  }
  const divisaActual = DIVISA_INFO[metodoPago] || null
  const divisa2 = dividido ? DIVISA_INFO[metodo2] || null : null
  const labelMetodo = v => METODOS_PAGO.find(m => m.valor === v)?.label || v
  function elegirMetodo1(v) {
    setMetodoPago(v)
    if (v === metodo2) { setMetodo2(''); setMontoDivisa2('') }
  }
  function cambiarDividido(on) {
    setDividido(on); setMetodo2(''); setMonto1(''); setMontoDivisa2('')
    registrarLog({ accion: on ? 'PAGO_DIVIDIDO_ACTIVADO' : 'PAGO_DIVIDIDO_DESACTIVADO', detalle: '', empleado, resultado: 'OK' })
  }

  useEffect(() => {
    if (usuariosProp && usuariosProp.length > 0) {
      setUsuarios(usuariosProp)
      setEmpleado(empleadoFijo || usuariosProp[0].nombre)
    }
  }, [usuariosProp, empleadoFijo])

  const normalizr = str => str.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  // Prendas por talle: en la lista va el modelo (al tocarlo se elige el talle); cada talle aparece solo
  // si se busca su código exacto. Con la etiqueta QR entra directo el talle.
  const tallesDe = useMemo(() => variantesPorPadre(articulos), [articulos])
  const [eligiendoTalle, setEligiendoTalle] = useState(null)
  function tocarArticulo(art) {
    if (tallesDe[art.id]?.length) setEligiendoTalle(art)
    else agregarAlCarrito(art)
  }
  const articulosFiltrados = articulos.filter(a => {
    if (esVariante(a.id)) return !!busqueda.trim() && normalizr(a.id) === normalizr(busqueda.trim())
    if (!busqueda.trim()) return true
    const q = normalizr(busqueda)
    // El código viejo de un artículo unificado encuentra el que quedó
    return normalizr(a.nombre).includes(q) || normalizr(a.id).includes(q) || coincideCodigoProv(a.id, busqueda) || (busqueda.trim().length >= 5 && idCanonico(busqueda) === a.id && idCanonico(busqueda) !== busqueda.trim())
  })

  const hayRemeraXXXL = carrito.some(i => REMERAS_XXXL.has(i.id))
  async function actualizarPromoXXXL() {
    try { setPromoXXXLEstado(await getPromoXXXLEstado()) }
    catch (e) { console.error(e); setPromoXXXLEstado({ error: true, disponibles: 0, activa: false }) }
  }
  // Se consulta la primera vez que entra al carrito una remera de la promo
  useEffect(() => { if (hayRemeraXXXL && !promoXXXLEstado) actualizarPromoXXXL() }, [hayRemeraXXXL])

  function cambiarXXXL(idx, delta) {
    setCarrito(prev => {
      const updated = [...prev]
      const item = updated[idx]
      const nuevo = Math.max(0, Math.min(item.cantidad, (item.xxxl || 0) + delta))
      updated[idx] = { ...item, xxxl: nuevo }
      return updated
    })
  }

  function agregarAlCarrito(art) {
    if (modoCambio && destino === 'devuelve') {
      setDevueltos(prev => {
        const idx = prev.findIndex(i => i.id === art.id)
        if (idx >= 0) return prev.map((i, k) => k === idx ? { ...i, cantidad: i.cantidad + 1 } : i)
        return [...prev, { id: art.id, nombre: art.nombre, foto: art.foto, precioUnitario: art.precioUnitario, costoUnitario: art.costoUnitario, cantidad: 1, articulo: art.id }]
      })
      registrarLog({ accion:'CAMBIO_DEVUELVE', detalle:`${art.nombre} (${art.id}) · $${art.precioUnitario.toLocaleString('es-AR')}`, empleado, resultado:'OK' })
      return
    }
    setCarrito(prev => {
      const idx = prev.findIndex(i => i.id === art.id && !i.variante)
      if (idx >= 0) {
        const updated = [...prev]
        updated[idx] = { ...updated[idx], cantidad: updated[idx].cantidad + 1 }
        return updated
      }
      return [...prev, { id: art.id, nombre: art.nombre, foto: art.foto, precioUnitario: art.precioUnitario, costoUnitario: art.costoUnitario, cantidad: 1, descuento: 0, articulo: art.id, xxxl: 0 }]
    })
    registrarLog({ accion:'PRODUCTO_AGREGADO', detalle:`${art.nombre} (${art.id}) · $${art.precioUnitario.toLocaleString('es-AR')}`, empleado, resultado:'OK' })
  }

  function agregarRegalo(art, cantidad) {
    setRegalos(prev => {
      const i = prev.findIndex(r => r.id === art.id)
      if (i >= 0) return prev.map((r, k) => k === i ? { ...r, cantidad: r.cantidad + cantidad } : r)
      return [...prev, { id: art.id, nombre: art.nombre, foto: art.foto, costoUnitario: art.costoUnitario, cantidad }]
    })
    setEligiendoRegalo(false)
    registrarLog({ accion: 'REGALO_AGREGADO', detalle: `${cantidad}× ${art.nombre} (${art.id})`, empleado, resultado: 'OK' })
  }
  function cambiarRegalo(idx, delta) {
    setRegalos(prev => prev.map((r, k) => k === idx ? { ...r, cantidad: r.cantidad + delta } : r).filter(r => r.cantidad > 0))
  }

  // Unidades viejas a otro precio (LOCAL.variantesPrecio): cuántas quedan, según lo vendido con esa nota
  const [quedanVar, setQuedanVar] = useState(null)
  const hayVarEnCarrito = carrito.some(i => variantesDe(i.id).length)
  useEffect(() => {
    if (!hayVarEnCarrito) return
    getHistoricoVentas({ unificar: true }).then(v => setQuedanVar(quedanVariantes(v))).catch(() => {})
  }, [hayVarEnCarrito])
  const quedanDe = v => {
    const base = quedanVar?.[`${v.articulo}|${v.etiqueta}`]
    if (base == null) return null
    return Math.max(0, base - carrito.filter(i => i.id === v.articulo && i.variante === v.etiqueta).reduce((s, i) => s + i.cantidad, 0))
  }
  // Pasa una unidad del renglón normal al renglón de la variante (o la devuelve)
  function marcarVariante(idx, v) {
    setCarrito(prev => {
      const item = prev[idx]; if (!item) return prev
      let upd = item.cantidad > 1 ? prev.map((x, k) => k === idx ? { ...x, cantidad: x.cantidad - 1 } : x) : prev.filter((_, k) => k !== idx)
      const j = upd.findIndex(x => x.id === item.id && x.variante === v.etiqueta)
      if (j >= 0) upd = upd.map((x, k) => k === j ? { ...x, cantidad: x.cantidad + 1 } : x)
      else upd = [...upd, { ...item, cantidad: 1, precioUnitario: v.precio, variante: v.etiqueta, xxxl: 0, descuento: 0 }]
      return upd
    })
    registrarLog({ accion: 'VARIANTE_MARCADA', detalle: `${carrito[idx]?.nombre} (${carrito[idx]?.id}) · ${v.etiqueta} $${v.precio}`, empleado, resultado: 'OK' })
  }
  function desmarcarVariante(idx) {
    setCarrito(prev => {
      const item = prev[idx]; if (!item) return prev
      let upd = item.cantidad > 1 ? prev.map((x, k) => k === idx ? { ...x, cantidad: x.cantidad - 1 } : x) : prev.filter((_, k) => k !== idx)
      const art = articulos.find(a => a.id === item.id)
      const j = upd.findIndex(x => x.id === item.id && !x.variante)
      if (j >= 0) upd = upd.map((x, k) => k === j ? { ...x, cantidad: x.cantidad + 1 } : x)
      else upd = [...upd, { ...item, cantidad: 1, precioUnitario: art ? art.precioUnitario : item.precioUnitario, variante: undefined }]
      return upd
    })
  }

  function cambiarCantidad(idx, delta) {
    setCarrito(prev => {
      const updated = [...prev]
      const nueva = updated[idx].cantidad + delta
      if (nueva <= 0) {
        registrarLog({ accion:'PRODUCTO_QUITADO', detalle:`${updated[idx].nombre} eliminado`, empleado, resultado:'OK' })
        return updated.filter((_, i) => i !== idx)
      }
      // Una variante no puede superar las unidades viejas que quedan
      if (delta > 0 && updated[idx].variante) {
        const v = variantesDe(updated[idx].id).find(x => x.etiqueta === updated[idx].variante)
        if (v && quedanDe(v) != null && quedanDe(v) <= 0) return prev
      }
      // Las unidades marcadas XXXL nunca pueden superar la cantidad de la línea
      updated[idx] = { ...updated[idx], cantidad: nueva, xxxl: Math.min(updated[idx].xxxl || 0, nueva) }
      return updated
    })
  }

  function quitarDelCarrito(idx) {
    registrarLog({ accion:'PRODUCTO_QUITADO', detalle:`${carrito[idx]?.nombre} eliminado`, empleado, resultado:'OK' })
    setCarrito(prev => prev.filter((_, i) => i !== idx))
  }

  function cambiarDevuelto(idx, delta) {
    setDevueltos(prev => prev.map((i, k) => k === idx ? { ...i, cantidad: i.cantidad + delta } : i).filter(i => i.cantidad > 0))
  }
  function activarCambio(on) {
    setModoCambio(on); setDevueltos([]); setDestino('devuelve')
    registrarLog({ accion: on ? 'CAMBIO_INICIADO' : 'CAMBIO_CANCELADO', detalle: '', empleado, resultado: 'OK' })
  }

  function reiniciarCarrito() {
    registrarLog({ accion:'CARRITO_REINICIADO', detalle:`${carrito.length} producto(s)`, empleado, resultado:'OK' })
    setModoCambio(false); setDevueltos([])
    setCarrito([]); setRegalos([])
    setSocio(false)
    setPosnetElegido({})
    setConfirmarReinicio(false)
  }

  const totales = calcularTotalesConDescuento(carrito, descAplicado, promoXXXLEstado?.disponibles || 0, promos)
  // Socio pagando en Efectivo Pesos: el total se redondea hacia abajo a $500
  const redondeoCalc = calcularRedondeoSocio({ montoActual: totales.totalNeto, metodoPago: metodoCompleto, socio: descAplicado > 0 })
  // Descuento excepcional (solo Admin): sobre lo que se cobraría, después de promos, socio y redondeo
  const totalSinExc = redondeoCalc.total
  const montoExc = !dtoExc || modoCambio ? 0
    : Math.min(Math.round(totalSinExc), dtoExc.tipo === '%' ? Math.round(totalSinExc * dtoExc.valor / 100) : Math.round(dtoExc.valor))
  const totalFinal = totalSinExc - montoExc
  // Cambio: lo devuelto se toma al precio actual, sin promos. Se cobra solo la diferencia.
  const totalDevuelto = devueltos.reduce((s, i) => s + i.precioUnitario * i.cantidad, 0)
  const aCobrar = modoCambio ? totalFinal - totalDevuelto : totalFinal
  const cobraAlgo = Math.round(aCobrar) > 0
  const errorCambio = !modoCambio ? '' : devueltos.length === 0 ? 'Agregá lo que devuelve el cliente'
    : carrito.length === 0 ? 'Agregá lo que se lleva el cliente'
    : aCobrar < 0 ? `Saldo a favor del cliente: $${Math.round(-aCobrar).toLocaleString('es-AR')}. No se devuelve: tiene que llevar algo más.` : ''
  // Pago con 2 medios: monto del primero (en pesos, sin decimales) y el resto para el segundo
  const monto1Num = Number(String(monto1).replace(/[^\d]/g, '')) || 0
  const resto2 = Math.round(aCobrar) - monto1Num
  const errorDividido = !dividido || !cobraAlgo ? '' : !metodo2 ? 'Elegí el segundo medio de pago'
    : !monto1Num ? `Poné cuánto se cobró con ${labelMetodo(metodoPago)}`
    : resto2 <= 0 ? 'El monto tiene que ser menor que el total' : ''
  // Aclaración en el renglón de socio cuando hay remeras del 2x1 (que quedan afuera)
  const notaBaseDescuentos = totales.descuentoXXXL > 0 ? (
    <span style={{display:'block',fontSize:12,color:'var(--muted)'}}>
      {totales.baseDescuentos > 0 ? `sobre $${Math.round(totales.baseDescuentos).toLocaleString('es-AR')} · no aplica a la promo 2x1` : 'No aplica a la promo 2x1'}
    </span>
  ) : null

  // Posnet: lo elige el vendedor para cada medio. Viene marcado el que corresponde por regla
  // (crédito → blanco · débito y QR → amarillo); si elige otro, solo se le avisa.
  // Con 2 medios en posnets distintos queda "AMBOS".
  const usaPosnet = cobraAlgo && metodoUsaPosnet(metodoCompleto)
  const posnetsPorMedio = usaPosnet ? metodosDe(metodoCompleto).filter(m => posnetDeMetodo(m))
    .map(m => ({ metodo: m, sugerido: posnetDeMetodo(m), posnet: posnetElegido[m] || posnetDeMetodo(m) })) : []
  const posnet = !usaPosnet ? '' : (() => { const ps = [...new Set(posnetsPorMedio.map(x => x.posnet))]; return ps.length > 1 ? 'AMBOS' : ps[0] || posnetDeVenta(metodoCompleto) })()
  const avisoPosnet = x => x.posnet === x.sugerido ? ''
    : x.sugerido === 'BLANCO' ? 'Con crédito deberías usar el posnet BLANCO.'
    : `Con ${x.metodo === 'QR' ? 'QR' : 'débito'}, el posnet BLANCO es solo para tarjetas del exterior.`

  // Socio: no corresponde pagando con dólares, euros, reales o Pix (se apaga solo si cambian el método)
  const socioHabilitado = !modoCambio && socioPermitido(metodoCompleto)
  useEffect(() => {
    if (socio && !socioHabilitado) setSocio(false)
  }, [socio, socioHabilitado])

  function toggleSocio() {
    if (!socioHabilitado) return
    const nuevo = !socio
    setSocio(nuevo)
    registrarLog({ accion: nuevo ? 'DTO_SOCIO_ACTIVADO' : 'DTO_SOCIO_DESACTIVADO', detalle: `Descuento socio ${DTO_SOCIO}%`, empleado, resultado:'OK' })
  }

  // Modo partido: lo que no se usa (cambio, fecha de otro día) se apaga solo
  useEffect(() => { if (modoPartido) { setModoCambio(false); setDevueltos([]); setFechaOtra(null) } }, [modoPartido])

  function limpiarDespuesDeCerrar() {
    setFechaOtra(null)
    setDtoExc(null); setModalExc(null)
    setPosnetElegido({})
    setModoCambio(false); setDevueltos([])
    setCarrito([]); setRegalos([])
    setSocio(false)
    setMontoDivisa('')
    setDividido(false); setMetodo2(''); setMonto1(''); setMontoDivisa2('')
  }

  async function cerrarVenta(motivoExc) {
    if (carrito.length === 0) return
    // Descuento excepcional: antes de cerrar se pide el motivo
    if (montoExc > 0 && typeof motivoExc !== 'string') { setModalExc('motivo'); return }
    if (errorCambio) { showToast(errorCambio, 'error'); return }
    if (errorDividido) { showToast(errorDividido, 'error'); return }
    if (modoPartido) {
      // Se cobra y se sigue: la venta queda en la cola y se guarda sola en segundo plano
      if (totales.promoXXXL.totalMarcadas > 0 && (!promoXXXLEstado || promoXXXLEstado.error)) { showToast('Esperá un segundo: se está consultando la promo XXXL.', 'error'); return }
      const params = armarVenta(motivoExc)
      const unidades = carrito.reduce((s, i) => s + i.cantidad, 0)
      const total = Math.round(totalFinal)
      encolarVenta(params, `${empleado} · ${unidades} u. · ${labelMetodo(metodoPago)}${dividido && metodo2 ? ' + ' + labelMetodo(metodo2) : ''} · $${total.toLocaleString('es-AR')}`)
      // La promo XXXL: se descuentan en este dispositivo las unidades que usó esta venta
      if (totales.promoXXXL.unidadesEnPromo > 0) setPromoXXXLEstado(e => e ? { ...e, disponibles: Math.max(0, e.disponibles - totales.promoXXXL.unidadesEnPromo) } : e)
      limpiarDespuesDeCerrar()
      showToast(`Venta de $${total.toLocaleString('es-AR')} cobrada ✓ · se guarda sola`, 'success')
      return
    }
    setSaving(true)
    try {
      const idVenta = await registrarVenta(armarVenta(motivoExc))
      showToast((modoCambio ? 'Cambio ' : 'Venta ') + idVenta + ' registrado ✓' + (fechaOtra ? ` con fecha ${fechaOtraTexto}` : ''), 'success')
      const habiaXXXL = totales.promoXXXL.totalMarcadas > 0
      limpiarDespuesDeCerrar()
      if (habiaXXXL) actualizarPromoXXXL()
      onVentaRegistrada?.()
    } catch (e) {
      manejarErrorCierre(e)
    } finally {
      setSaving(false)
    }
  }

  function armarVenta(motivoExc) {
      const notaDivisa = (d, monto) => d && monto ? `${d.prefijo || ''}${d.code} ${monto}` : ''
      const notas = [modoCambio ? 'CAMBIO' : '', ...(cobraAlgo ? [notaDivisa(divisaActual, montoDivisa), notaDivisa(divisa2, montoDivisa2)] : [])].filter(Boolean).join(' · ')
      return {
        items: carrito,
        devueltos: modoCambio ? devueltos : [],
        regalos: regalos.map(r => ({ id: r.id, articulo: r.id, nombre: r.nombre, foto: r.foto || '', cantidad: r.cantidad, costoUnitario: r.costoUnitario || 0 })),
        metodoPago: cobraAlgo ? metodoPago : 'Cambio',
        pagos: dividido && cobraAlgo ? [{ metodo: metodoPago, monto: monto1Num }, { metodo: metodo2 }] : null,
        descCarrito: descAplicado,
        socio,
        descuentoXXXLEsperado: totales.descuentoXXXL,
        totalEsperado: redondeoCalc.aplica ? redondeoCalc.total : null,
        posnet,
        empleado,
        notas,
        descuentoImanes: totales.descuentoImanes,
        descuentoPromo: totales.descuentoPromo,
        promos,
        descuentoPromosConfigEsperado: totales.descuentoPromosCfg,
        ...(esAdmin && fechaOtra ? { fechaVenta: { fecha: fechaOtraTexto.split(' ')[0], hora: fechaOtra.hora }, cargadaPor: cargadoPor } : {}),
        // En la cola no se vuelve a consultar la promo XXXL: vale lo que se mostró al cobrar
        ...(modoPartido && promoXXXLEstado && !promoXXXLEstado.error ? { estadoXXXL: promoXXXLEstado } : {}),
        // Queda marcada en la planilla como venta de partido (columna AO)
        ...(modoPartido ? { partido: true } : {}),
        ...(montoExc > 0 ? { dtoExcepcional: { tipo: dtoExc.tipo, valor: dtoExc.valor, motivo: motivoExc || '', quien: cargadoPor || empleado }, totalExcEsperado: Math.round(totalFinal) } : {}),
      }
  }

  function manejarErrorCierre(e) {
    {
      if (e?.message === 'PROMO_XXXL_CAMBIO') {
        // Otra venta usó unidades de la promo mientras tanto: se actualiza el total y no se guarda
        setPromoXXXLEstado(e.estadoPromoXXXL)
        showToast(`La promo XXXL cambió (quedan ${e.estadoPromoXXXL.disponibles}). Revisá el total y cerrá de nuevo.`, 'error')
        setSaving(false)
        return
      }
      if (e?.message === 'TOTAL_NO_COINCIDE') {
        showToast('El total cambió. Revisalo y cerrá de nuevo.', 'error')
        setSaving(false)
        return
      }
      if (e?.message === 'CAMBIO_SALDO_A_FAVOR') {
        showToast('Queda saldo a favor del cliente: tiene que llevar algo más.', 'error')
        setSaving(false)
        return
      }
      if (e?.message === 'PAGOS_MONTO' || e?.message === 'PAGOS_INVALIDOS') {
        showToast('Revisá los montos de los 2 medios de pago y cerrá de nuevo.', 'error')
        setSaving(false)
        return
      }
      if (e?.message === 'FECHA_INVALIDA') {
        showToast('La fecha de la venta no puede ser futura. Revisala y cerrá de nuevo.', 'error')
        setSaving(false)
        return
      }
      if (e?.message === 'SOCIO_NO_APLICA') {
        showToast('En moneda extranjera no hay descuento de socio. Revisá el total y cerrá de nuevo.', 'error')
        setSocio(false)
        setSaving(false)
        return
      }
      showToast('Error al guardar. Revisá la conexión.', 'error')
      registrarLog({ accion:'ERROR_CERRAR_VENTA', detalle:e?.message||'Error desconocido', empleado, resultado:'ERROR' })
      console.error(e)
    }
  }

  function handleScan(codigo) {
    // Una etiqueta vieja de un artículo unificado carga el que quedó; la de un talle, ese talle
    const art = buscarPorCodigo(articulos, codigo, idCanonico)
    if (art && tallesDe[art.id]?.length) {
      // Etiqueta del modelo (sin talle) de una prenda que ya está separada por talle
      setEligiendoTalle(art)
      registrarLog({ accion:'SCAN_EXITOSO', detalle:`${art.nombre} (${art.id}) · elegir talle`, empleado, resultado:'OK' })
      return { ok: true, nombre: `${art.nombre}: elegí el talle` }
    }
    if (art) {
      agregarAlCarrito(art)
      registrarLog({ accion:'SCAN_EXITOSO', detalle:`${art.nombre} (${art.id})`, empleado, resultado:'OK' })
      return { ok: true, nombre: art.nombre }
    }
    registrarLog({ accion:'SCAN_NO_ENCONTRADO', detalle:`No encontrado: ${codigo}`, empleado, resultado:'ERROR' })
    return { ok: false, nombre: `No encontrado: ${codigo}` }
  }

  // Lector de QR de mano (pistola): escribe el código como un teclado y aprieta Enter
  useLectorPistola(codigo => {
    setBusqueda(b => sinCodigo(b, codigo))
    const r = handleScan(codigo)
    showToast(r.ok ? `✓ ${r.nombre}` : r.nombre, r.ok ? 'success' : 'error')
  }, !scannerAbierto)

  function showToast(msg, type) {
    setToast({ msg, type })
    setTimeout(() => setToast(null), 3500)
  }

  const porIdArt = Object.fromEntries(articulos.map(a => [a.id, a]))
  const botonesRapidos = modoPartido ? masVendidos.map(id => porIdArt[idCanonico(id)] || porIdArt[id]).filter(Boolean).slice(0, isMobile ? 12 : 16) : []
  const promoVigente = promosActivas()
  const cantLlavCarrito = carrito.filter(i => LLAVEROS_PROMO.has(i.id)).reduce((s,i) => s+i.cantidad, 0)
  // Promos configurables vigentes: qué artículo está en cuál (para mostrar la etiqueta en el buscador)
  const promoDeArticulo = {}
  promos.filter(p => promoConfigVigente(p)).forEach(p => [...p.articulosA, ...p.articulosB].forEach(id => { promoDeArticulo[id] ||= `🏷️ ${etiquetaPromo(p)}` }))

  return (
    <div style={isMobile ? S.layoutMobile : S.layout}>
      {toast && (
        <div style={{...S.toast, ...(toast.type==='error' ? S.toastError : S.toastSuccess)}}>{toast.msg}</div>
      )}

      {/* PRODUCTOS */}
      <div style={isMobile ? S.blockMobile : S.col}>
        <div style={S.colHeader}>
          <span style={S.colTitle}>PRODUCTOS</span>
          {loadingArticulos && <span style={{color:'var(--accent-text)',fontSize:12}}>●</span>}
        </div>
        <div style={S.searchWrap}>
          <span style={S.searchIcon}>⌕</span>
          <input style={S.searchInput} value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar nombre o SKU..." disabled={loadingArticulos} />
          {busqueda && (
            <>
              <button style={S.clearBtn} onClick={() => setBusqueda('')}>✕</button>
              <div style={{width:1, alignSelf:'stretch', background:'var(--border)', margin:'8px 0'}} />
            </>
          )}
          <button style={S.scanBtn} onClick={() => { setScannerAbierto(true); registrarLog({ accion:'SCANNER_ABIERTO', detalle:'Escáner abierto', empleado, resultado:'OK' }) }}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 5v14"/><path d="M6 5v14"/><path d="M9 5v14"/><path d="M12 5v14"/>
              <path d="M15 5v14"/><path d="M18 5v14"/><path d="M21 5v14"/>
              <rect x="1" y="3" width="22" height="18" rx="2" strokeWidth="1.5"/>
            </svg>
          </button>
        </div>
        {modoPartido && botonesRapidos.length > 0 && !busqueda && (
          <div style={S.rapidosWrap}>
            <div style={S.rapidosTitulo}>⚡ MÁS VENDIDOS</div>
            <div style={{...S.rapidosGrid, gridTemplateColumns: `repeat(${isMobile ? 3 : 4}, minmax(0, 1fr))`}}>
              {botonesRapidos.map(art => {
                const enCarrito = carrito.find(i => i.id === art.id)?.cantidad || 0
                return (
                  <button key={art.id} style={{...S.rapidoBtn, ...(enCarrito ? S.rapidoBtnActivo : {})}} onClick={() => tocarArticulo(art)} aria-label={`Agregar ${art.nombre}`}>
                    {art.foto ? <img src={urlLiviana(art.foto, 300)} alt="" style={S.rapidoFoto} onError={e => e.target.style.display='none'} /> : <div style={S.rapidoFotoPH}>📦</div>}
                    <span style={S.rapidoNombre}>{art.nombre}</span>
                    <span style={S.rapidoPrecio}>${art.precioUnitario.toLocaleString('es-AR')}</span>
                    {enCarrito > 0 && <span style={S.rapidoCant}>{enCarrito}</span>}
                  </button>
                )
              })}
            </div>
          </div>
        )}
        <div style={isMobile ? S.scrollListMobile : S.scrollList}>
          {articulosFiltrados.map(art => {
            const stock = tallesDe[art.id]?.length ? tallesDe[art.id].reduce((t, v) => t + (Number(stockMap[v.id]) || 0), 0) : stockMap[art.id]   // modelo por talle: suma de sus talles
            const promo = ((promoVigente || ALFAJORES_PROMO.has(art.id)) ? badgePromo(art.id, cantLlavCarrito) : null) || promoDeArticulo[art.id] || null
            return (
              <button key={art.id} style={isMobile ? S.artRowMobile : S.artRow} onClick={() => tocarArticulo(art)}>
                {art.foto
                  ? <img src={urlLiviana(art.foto, 300)} alt="" style={isMobile ? S.thumbMobile : S.thumb} onError={e => e.target.style.display='none'} />
                  : <div style={isMobile ? S.thumbPHMobile : S.thumbPH}>📦</div>
                }
                <div style={S.artInfo}>
                  <div style={isMobile ? S.artNombreMobile : S.artNombre}>{art.nombre}</div>
                  <div style={{display:'flex', alignItems:'center', gap:6, flexWrap:'wrap'}}>
                    <div style={S.artSku}>{art.id}</div>
                    {tallesDe[art.id]?.length > 0 && (
                      <span style={{ fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:12, color:'#60a5fa', background:'rgba(96,165,250,0.12)', borderRadius:4, padding:'1px 6px' }}>talles {tallesDe[art.id].map(v => v.id.split('-').pop()).join(' · ')}</span>
                    )}
                    {stock !== undefined && !tallesDe[art.id]?.length && (
                      <span style={{ fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13,
                        color: stock <= 0 ? '#ef4444' : stock <= 3 ? '#f59e0b' : '#22c55e',
                        background: stock <= 0 ? 'rgba(239,68,68,0.1)' : stock <= 3 ? 'rgba(245,158,11,0.1)' : 'rgba(34,197,94,0.1)',
                        borderRadius:4, padding:'1px 6px' }}>stock: {stock}</span>
                    )}
                    {promo && (
                      <span style={{ fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:12,
                        color:'#f59e0b', background:'rgba(245,158,11,0.15)', borderRadius:4, padding:'1px 6px' }}>{promo}</span>
                    )}
                  </div>
                </div>
                <div style={S.artPrecio}>${art.precioUnitario.toLocaleString('es-AR')}</div>
              </button>
            )
          })}
          {!loadingArticulos && articulosFiltrados.length === 0 && <div style={S.emptyMsg}>Sin resultados</div>}
        </div>
      </div>

      {/* CARRITO */}
      <div style={isMobile ? S.blockMobile : S.col}>
        <div style={S.colHeader}>
          <span style={S.colTitle}>{modoCambio ? '🔄 CAMBIO' : 'DETALLE ÚLTIMA VENTA'}</span>
          {carrito.length > 0 && <span style={S.badge}>{carrito.reduce((s,i)=>s+i.cantidad,0)}</span>}
          {!modoPartido && <button style={{...S.cambioBtn, ...(modoCambio ? S.cambioBtnActivo : {})}} onClick={() => activarCambio(!modoCambio)} aria-pressed={modoCambio}>
            {modoCambio ? '✕ Salir de cambio' : '🔄 Cambio'}
          </button>}
          {esAdmin && !modoPartido && (
            <button style={{...S.cambioBtn, marginLeft: 0, ...(fechaOtra ? S.fechaBtnActivo : {})}} onClick={() => setFechaOtra(f => f ? null : { dia: hoyInput(), hora: horaAhora() })} aria-pressed={!!fechaOtra} title="Fecha de la venta (para cargar una venta de otro día)">
              📅 {fechaOtra ? '✕ Volver a hoy' : 'Hoy'}
            </button>
          )}
        </div>
        {esAdmin && fechaOtra && (
          <div style={S.fechaRow} aria-label="Fecha de la venta">
            <span style={S.destinoTxt}>📅 Fecha de la venta:</span>
            <input type="date" style={S.fechaInput} value={fechaOtra.dia} max={hoyInput()} onChange={e => e.target.value && setFechaOtra(f => ({ ...f, dia: e.target.value }))} aria-label="Día de la venta" />
            <input type="time" style={S.fechaInput} value={fechaOtra.hora} onChange={e => e.target.value && setFechaOtra(f => ({ ...f, hora: e.target.value }))} aria-label="Hora de la venta" />
            <span style={{...S.destinoTxt, color:'var(--accent-text)'}}>Se guarda con esta fecha y queda anotado que la cargaste vos.</span>
          </div>
        )}
        {modoCambio && (
          <div style={S.destinoRow}>
            <span style={S.destinoTxt}>Lo que toques o escanees va a:</span>
            <button style={{...S.destinoBtn, ...(destino === 'devuelve' ? S.destinoDevuelve : {})}} onClick={() => setDestino('devuelve')}>↩ Devuelve</button>
            <button style={{...S.destinoBtn, ...(destino === 'lleva' ? S.destinoLleva : {})}} onClick={() => setDestino('lleva')}>🛍 Se lleva</button>
          </div>
        )}
        <div style={isMobile ? S.scrollListMobile : S.scrollList}>
          {modoCambio && (
            <>
              <div style={{...S.seccionCambio, color:'#ef4444'}}>↩ DEVUELVE (precio actual)</div>
              {devueltos.length === 0 && <div style={S.cambioVacio}>Tocá o escaneá lo que trae el cliente.</div>}
              {devueltos.map((item, idx) => (
                <div key={'d' + item.id} style={{...(isMobile ? S.artRowMobile : S.cartItem), background:'rgba(239,68,68,0.07)'}}>
                  {item.foto
                    ? <img src={urlLiviana(item.foto, 300)} alt="" style={isMobile ? S.thumbMobile : S.thumb} onError={e=>e.target.style.display='none'} />
                    : <div style={isMobile ? S.thumbPHMobile : S.thumbPH}>📦</div>}
                  <div style={S.artInfo}>
                    <div style={isMobile ? S.artNombreMobile : S.artNombre}>{item.nombre}</div>
                    <div style={S.artSku}>{item.id} · ${item.precioUnitario.toLocaleString('es-AR')} c/u</div>
                  </div>
                  <div style={S.cartRight}>
                    <div style={S.qtyRow}>
                      <button style={S.qtyBtn} onClick={()=>cambiarDevuelto(idx,-1)} aria-label={`Quitar uno de ${item.nombre} (devuelve)`}>−</button>
                      <span style={S.qty}>{item.cantidad}</span>
                      <button style={S.qtyBtn} onClick={()=>cambiarDevuelto(idx,+1)}>+</button>
                    </div>
                    <div style={{...S.cartTotal, color:'#ef4444'}}>−${(item.precioUnitario * item.cantidad).toLocaleString('es-AR')}</div>
                  </div>
                </div>
              ))}
              <div style={{...S.seccionCambio, color:'#22c55e'}}>🛍 SE LLEVA</div>
            </>
          )}
          {carrito.length === 0 ? (modoCambio ? <div style={S.cambioVacio}>Elegí “Se lleva” y agregá lo que se lleva.</div> :
            <div style={S.emptyCarrito}><div style={{fontSize:48}}>🛒</div><div>El carrito está vacío</div></div>
          ) : carrito.map((item, idx) => {
            const precioEfectivo = precioEfectivoItem(item, totales)
            const tieneDesc = precioEfectivo < item.precioUnitario
            return (
              <div key={item.id+idx} style={{...(isMobile ? S.artRowMobile : S.cartItem), flexWrap:'wrap'}}>
                {item.foto
                  ? <img src={urlLiviana(item.foto, 300)} alt="" style={isMobile ? S.thumbMobile : S.thumb} onError={e=>e.target.style.display='none'} />
                  : <div style={isMobile ? S.thumbPHMobile : S.thumbPH}>📦</div>
                }
                <div style={S.artInfo}>
                  <div style={isMobile ? S.artNombreMobile : S.artNombre}>{item.nombre}</div>
                  <div style={S.artSku}>{item.id}{item.variante && <span style={S.varianteTag}> · {item.variante}</span>}</div>
                  <div style={{display:'flex', alignItems:'center', gap:6, marginTop:2}}>
                    {tieneDesc && <span style={{...S.artSku, textDecoration:'line-through', opacity:0.5}}>${item.precioUnitario.toLocaleString('es-AR')}</span>}
                    <span style={{...S.artSku, color: tieneDesc ? '#22c55e' : 'var(--muted)'}}>${Math.round(precioEfectivo).toLocaleString('es-AR')} c/u</span>
                  </div>
                </div>
                <div style={S.cartRight}>
                  <div style={S.qtyRow}>
                    <button style={S.qtyBtn} onClick={()=>cambiarCantidad(idx,-1)}>−</button>
                    <span style={S.qty}>{item.cantidad}</span>
                    <button style={S.qtyBtn} onClick={()=>cambiarCantidad(idx,+1)}>+</button>
                  </div>
                  <div style={{...S.cartTotal, color: tieneDesc ? '#22c55e' : 'var(--accent)'}}>
                    ${(precioEfectivo * item.cantidad).toLocaleString('es-AR')}
                  </div>
                  <button style={S.removeBtn} onClick={()=>quitarDelCarrito(idx)}>✕</button>
                </div>
                {/* Unidades viejas a otro precio (ej. copa 2025): debajo del artículo */}
                {!item.variante && variantesDe(item.id).map(v => {
                  const q = quedanDe(v)
                  if (q === 0) return null
                  return (
                    <div key={v.etiqueta} style={{ flexBasis:'100%', paddingLeft: isMobile ? 62 : 100 }}>
                      <button style={S.varianteBtn} onClick={() => marcarVariante(idx, v)} disabled={q == null}>
                        ¿Es {v.etiqueta.toLowerCase()}? Cobrar ${v.precio.toLocaleString('es-AR')}{q != null ? ` · quedan ${q}` : ''}
                      </button>
                    </div>
                  )
                })}
                {item.variante && (
                  <div style={{ flexBasis:'100%', paddingLeft: isMobile ? 62 : 100 }}>
                    <button style={{ ...S.varianteBtn, opacity: 0.7 }} onClick={() => desmarcarVariante(idx)}>↩ No era {item.variante.toLowerCase()} (cobrar precio normal)</button>
                  </div>
                )}
                {/* Control XXXL en su propio renglón, debajo del artículo, para que tenga lugar */}
                {REMERAS_XXXL.has(item.id) && (
                  <div style={{ flexBasis:'100%', paddingLeft: isMobile ? 62 : 100 }}>
                    <XXXLControl
                      item={item}
                      estado={promoXXXLEstado}
                      onCambiar={delta => cambiarXXXL(idx, delta)}
                    />
                  </div>
                )}
              </div>
            )
          })}
          {regalos.map((r, idx) => (
            <div key={'g' + r.id} style={isMobile ? S.artRowMobile : S.cartItem} aria-label={`Regalo ${r.nombre}`}>
              {r.foto
                ? <img src={urlLiviana(r.foto, 300)} alt="" style={isMobile ? S.thumbMobile : S.thumb} onError={e=>e.target.style.display='none'} />
                : <div style={isMobile ? S.thumbPHMobile : S.thumbPH}>📦</div>}
              <div style={S.artInfo}>
                <div style={isMobile ? S.artNombreMobile : S.artNombre}>{r.nombre}</div>
                <div style={S.artSku}>{r.id} · sin cargo</div>
              </div>
              <div style={S.cartRight}>
                <div style={S.qtyRow}>
                  <button style={S.qtyBtn} onClick={()=>cambiarRegalo(idx,-1)} aria-label={`Un regalo menos de ${r.nombre}`}>−</button>
                  <span style={S.qty}>{r.cantidad}</span>
                  <button style={S.qtyBtn} onClick={()=>cambiarRegalo(idx,+1)} aria-label={`Un regalo más de ${r.nombre}`}>+</button>
                </div>
                <div style={{...S.cartTotal, color:'var(--muted)'}}>$0</div>
                <button style={S.removeBtn} onClick={()=>cambiarRegalo(idx,-r.cantidad)} aria-label={`Quitar regalo ${r.nombre}`}>✕</button>
              </div>
            </div>
          ))}
          {carrito.length > 0 && (
            // Discreto a propósito: el cliente puede estar mirando la pantalla y no se le regala a todos
            <div style={{ textAlign: 'right' }}><button style={S.regaloBtn} onClick={() => setEligiendoRegalo(true)} aria-label="Agregar regalo" title="Agregar sin cargo">+ sin cargo</button></div>
          )}
        </div>
      </div>
      {eligiendoRegalo && <ElegirRegalo articulos={articulos} stockMap={stockMap} onElegir={agregarRegalo} onCerrar={() => setEligiendoRegalo(false)} />}

      {/* TOTAL */}
      <div style={{...(isMobile ? S.blockMobile : S.col), borderRight:'none'}}>
        <div style={S.colHeader}><span style={S.colTitle}>TOTAL VENTA</span></div>
        <div style={S.totalPanel}>
          {modoCambio ? (
            <>
              <div style={{...S.totalNeto, ...(aCobrar < 0 ? { color:'#f59e0b' } : {})}}>${Math.round(Math.abs(aCobrar)).toLocaleString('es-AR')}</div>
              <div style={S.totalNetoLabel}>{aCobrar < 0 ? 'SALDO A FAVOR DEL CLIENTE' : cobraAlgo ? 'DIFERENCIA A COBRAR' : 'SIN DIFERENCIA'}</div>
              <div style={S.totalBrutoRow}>
                <span style={{fontFamily:'Barlow,sans-serif',fontSize:16,color:'var(--muted)'}}>Se lleva</span>
                <span style={{fontFamily:'Barlow Condensed,sans-serif',fontWeight:700,fontSize:18,color:'var(--text)'}}>${Math.round(totalFinal).toLocaleString('es-AR')}</span>
              </div>
              <div style={S.totalBrutoRow}>
                <span style={{fontFamily:'Barlow,sans-serif',fontSize:16,color:'var(--muted)'}}>Devuelve</span>
                <span style={{fontFamily:'Barlow Condensed,sans-serif',fontWeight:700,fontSize:18,color:'#ef4444'}}>−${Math.round(totalDevuelto).toLocaleString('es-AR')}</span>
              </div>
              {aCobrar < 0 && carrito.length + devueltos.length > 0 && (
                <div style={S.saldoAviso}>El saldo a favor no se devuelve. Decile al cliente que todavía tiene <b>${Math.round(-aCobrar).toLocaleString('es-AR')}</b> y que tiene que completarlo llevando algo más ahora.</div>
              )}
              <div style={{...S.totalNetoLabel, marginTop:8}}>LO QUE SE LLEVA</div>
            </>
          ) : (
            <>
              <div style={S.totalNeto}>${Math.round(totalFinal).toLocaleString('es-AR')}</div>
              <div style={S.totalNetoLabel}>TOTAL NETO</div>
            </>
          )}

          <div style={S.totalBrutoRow}>
            <span style={{fontFamily:'Barlow,sans-serif',fontSize:16,color:'var(--muted)'}}>TOTAL BRUTO</span>
            <span style={{fontFamily:'Barlow Condensed,sans-serif',fontWeight:700,fontSize:18,color:'var(--text)'}}>${totales.totalBruto.toLocaleString('es-AR')}</span>
          </div>
          {totales.descuentoImanes > 0 && (
            <div style={S.totalBrutoRow}>
              <span style={{fontFamily:'Barlow,sans-serif',fontSize:14,color:'#22c55e'}}>🧲 Descuento imanes</span>
              <span style={{fontFamily:'Barlow Condensed,sans-serif',fontWeight:700,fontSize:15,color:'#22c55e'}}>−${totales.descuentoImanes.toLocaleString('es-AR')}</span>
            </div>
          )}
          {totales.descuentoPromo > 0 && (
            <div style={S.totalBrutoRow}>
              <span style={{fontFamily:'Barlow,sans-serif',fontSize:14,color:'#f59e0b'}}>🏷️ Descuento promos</span>
              <span style={{fontFamily:'Barlow Condensed,sans-serif',fontWeight:700,fontSize:15,color:'#f59e0b'}}>−${Math.round(totales.descuentoPromo).toLocaleString('es-AR')}</span>
            </div>
          )}
          {totales.promosCfg.aplicadas.map(a => (
            <div key={a.id} style={S.totalBrutoRow}>
              <span style={{fontFamily:'Barlow,sans-serif',fontSize:14,color:'#f59e0b'}}>🏷️ {a.nombre}{a.veces > 1 ? ` ×${a.veces}` : ''}</span>
              <span style={{fontFamily:'Barlow Condensed,sans-serif',fontWeight:700,fontSize:15,color:'#f59e0b'}}>−${Math.round(a.descuento).toLocaleString('es-AR')}</span>
            </div>
          ))}
          {totales.descuentoAlfajores > 0 && (
            <div style={S.totalBrutoRow}>
              <span style={{fontFamily:'Barlow,sans-serif',fontSize:14,color:'#f59e0b'}}>🥮 Descuento alfajores</span>
              <span style={{fontFamily:'Barlow Condensed,sans-serif',fontWeight:700,fontSize:15,color:'#f59e0b'}}>−${Math.round(totales.descuentoAlfajores).toLocaleString('es-AR')}</span>
            </div>
          )}
          {totales.promoXXXL.totalMarcadas > 0 && (
            <div style={S.totalBrutoRow}>
              <span style={{fontFamily:'Barlow,sans-serif',fontSize:14,color:'#f59e0b'}}>
                👕 2x1 remeras XXXL{totales.promoXXXL.unidadesEnPromo > 0 ? ` (${totales.promoXXXL.unidadesEnPromo} u.)` : ''}
                {totales.promoXXXL.sueltas > 0 && (
                  <span style={{display:'block',fontSize:12,color:'var(--muted)'}}>
                    {promoXXXLEstado && !promoXXXLEstado.activa
                      ? (promoXXXLEstado.vencida ? 'Promo terminada el 31/12' : 'Promo agotada')
                      : totales.promoXXXL.sueltas === 1 ? '1 XXXL sin par: va a precio de lista' : `${totales.promoXXXL.sueltas} XXXL sin promo disponible`}
                  </span>
                )}
              </span>
              <span style={{fontFamily:'Barlow Condensed,sans-serif',fontWeight:700,fontSize:15,color:'#f59e0b'}}>−${Math.round(totales.descuentoXXXL).toLocaleString('es-AR')}</span>
            </div>
          )}
          {descAplicado > 0 && (
            <div style={S.totalBrutoRow}>
              <span style={{fontFamily:'Barlow,sans-serif',fontSize:14,color:socio?'var(--accent)':'var(--muted)'}}>{`⭐ Descuento socio ${DTO_SOCIO}%`}{notaBaseDescuentos}</span>
              <span style={{fontFamily:'Barlow Condensed,sans-serif',fontWeight:700,fontSize:15,color:'#22c55e'}}>−${Math.round(totales.descCarritoMonto).toLocaleString('es-AR')}</span>
            </div>
          )}
          {montoExc > 0 && (
            <div style={S.totalBrutoRow}>
              <span style={{fontFamily:'Barlow,sans-serif',fontSize:14,color:'var(--muted)'}}>Descuento{dtoExc.tipo === '%' ? ` ${dtoExc.valor}%` : ''}</span>
              <span style={{fontFamily:'Barlow Condensed,sans-serif',fontWeight:700,fontSize:15,color:'#22c55e'}}>−${montoExc.toLocaleString('es-AR')}</span>
            </div>
          )}
          {redondeoCalc.aplica && Math.round(redondeoCalc.redondeo) > 0 && (
            <div style={S.totalBrutoRow}>
              <span style={{fontFamily:'Barlow,sans-serif',fontSize:14,color:'var(--accent-text)'}}>
                🪙 Redondeo
                <span style={{display:'block',fontSize:12,color:'var(--muted)'}}>${Math.round(redondeoCalc.antesRedondeo).toLocaleString('es-AR')} → ${Math.round(redondeoCalc.total).toLocaleString('es-AR')}</span>
              </span>
              <span style={{fontFamily:'Barlow Condensed,sans-serif',fontWeight:700,fontSize:15,color:'#22c55e'}}>−${Math.round(redondeoCalc.redondeo).toLocaleString('es-AR')}</span>
            </div>
          )}

          <div style={S.divider}/>

          {cobraAlgo && (<>
          <div style={S.fieldLabel}>{modoCambio ? 'MEDIO DE PAGO DE LA DIFERENCIA' : 'MÉTODO DE PAGO'}</div>
          <div style={S.metodosGrid}>
            {METODOS_PAGO.map(m => (
              <button key={m.valor} style={{...S.metodoBtn,...(metodoPago===m.valor?S.metodoBtnActive:{})}} onClick={()=>elegirMetodo1(m.valor)}>
                <span style={S.metodoBtnIcon}>{m.icon}</span>
                <span style={S.metodoBtnLabel}>{m.label}</span>
              </button>
            ))}
          </div>

          {divisaActual && (
            <>
              <div style={S.fieldLabel}>{divisaActual.label}</div>
              <div style={S.divisaInputWrap}>
                <span style={S.divisaSimbolo}>{divisaActual.simbolo}</span>
                <input type="text" inputMode="decimal" placeholder="0.00" value={montoDivisa} onChange={e=>setMontoDivisa(e.target.value)} style={S.divisaInput} />
              </div>
            </>
          )}

          <button style={{...S.dividirBtn, ...(dividido ? S.dividirBtnActivo : {})}} onClick={() => cambiarDividido(!dividido)} aria-pressed={dividido}>
            {dividido ? '✕ Cobrar con un solo medio' : '➗ Cobrar con 2 medios de pago'}
          </button>

          {dividido && (
            <>
              <div style={S.fieldLabel}>COBRADO CON {labelMetodo(metodoPago).toUpperCase()} (EN PESOS)</div>
              <div style={S.divisaInputWrap}>
                <span style={S.divisaSimbolo}>$</span>
                <input type="text" inputMode="numeric" placeholder="0" aria-label="Monto del primer medio de pago"
                  value={monto1} onChange={e => { const d = e.target.value.replace(/[^\d]/g, ''); setMonto1(d ? Number(d).toLocaleString('es-AR') : '') }} style={S.divisaInput} />
              </div>
              <div style={S.fieldLabel}>SEGUNDO MEDIO DE PAGO</div>
              <div style={S.metodosGrid}>
                {METODOS_PAGO.filter(m => m.valor !== metodoPago).map(m => (
                  <button key={m.valor} style={{...S.metodoBtn,...(metodo2===m.valor?S.metodoBtnActive:{})}} onClick={()=>{ setMetodo2(m.valor); if (!DIVISA_INFO[m.valor]) setMontoDivisa2('') }} aria-label={`Segundo medio: ${m.label}`}>
                    <span style={S.metodoBtnIcon}>{m.icon}</span>
                    <span style={S.metodoBtnLabel}>{m.label}</span>
                  </button>
                ))}
              </div>
              {divisa2 && (
                <>
                  <div style={S.fieldLabel}>{divisa2.label}</div>
                  <div style={S.divisaInputWrap}>
                    <span style={S.divisaSimbolo}>{divisa2.simbolo}</span>
                    <input type="text" inputMode="decimal" placeholder="0.00" value={montoDivisa2} onChange={e=>setMontoDivisa2(e.target.value)} style={S.divisaInput} aria-label="Monto en divisa del segundo medio" />
                  </div>
                </>
              )}
              <div style={S.resumenDividido}>
                {errorDividido && monto1Num > 0 && resto2 <= 0 ? <span style={{color:'#ef4444'}}>{errorDividido}</span> : (
                  <>
                    <span>{labelMetodo(metodoPago)}: <b>${monto1Num.toLocaleString('es-AR')}</b></span>
                    <span>{metodo2 ? labelMetodo(metodo2) : 'Segundo medio'}: <b>${Math.max(0, resto2).toLocaleString('es-AR')}</b></span>
                  </>
                )}
              </div>
            </>
          )}

          {/* Posnet: lo elige el vendedor. Viene marcado el que corresponde por regla y, si elige
              el otro, aparece un aviso (no bloquea). Con 2 medios, uno por medio. */}
          {usaPosnet && carrito.length > 0 && posnetsPorMedio.map(x => (
            <div key={x.metodo} style={{ marginTop: 8 }}>
              <div style={S.posnetTit}>POSNET{posnetsPorMedio.length > 1 ? ` · ${labelMetodo(x.metodo)}` : ''}</div>
              <div style={S.posnetGrid} role="radiogroup" aria-label={`Posnet para ${labelMetodo(x.metodo)}`}>
                {['AMARILLO', 'BLANCO'].map(op => (
                  <button key={op} role="radio" aria-checked={x.posnet === op}
                    style={{ ...S.posnetBtn, ...(x.posnet === op ? (op === 'AMARILLO' ? S.posnetAmarilloActivo : S.posnetBlancoActivo) : {}) }}
                    onClick={() => setPosnetElegido(p => ({ ...p, [x.metodo]: op }))}>
                    {op === 'AMARILLO' ? 'AMARILLO' : 'BLANCO'}
                    <span style={S.posnetSub}>{op === 'AMARILLO' ? 'Mercado Pago' : 'Payway'}</span>
                  </button>
                ))}
              </div>
              {avisoPosnet(x) && <div style={S.posnetAvisoFuerte} role="alert">⚠ {avisoPosnet(x)}</div>}
            </div>
          ))}
          </>)}

          <div style={S.fieldLabel}>EMPLEADO</div>
          <div style={S.metodosGrid}>
            {empleadoFijo
              ? <div style={{...S.empleadoBtn,...S.metodoBtnActive,gridColumn:'span 4'}}>{empleadoFijo}</div>
              : usuarios.filter(u=>u.nombre!=='Tablet').map(u => (
                  <button key={u.id} style={{...S.empleadoBtn,...(empleado===u.nombre?S.metodoBtnActive:{})}} onClick={()=>setEmpleado(u.nombre)}>{u.nombre}</button>
                ))
            }
            {!empleadoFijo && usuarios.length===0 && <span style={{color:'var(--muted)',fontSize:13}}>Sin usuarios</span>}
          </div>

          {/* Descuentos: chips chicos y de bajo contraste, para que no llamen la atención del cliente */}
          <div style={S.dtoDiscretoRow}>
            <button
              style={{...S.dtoDiscreto, ...(socio ? S.dtoDiscretoActivo : {}), ...(!socioHabilitado ? {opacity:0.35, cursor:'not-allowed'} : {})}}
              onClick={toggleSocio}
              disabled={!socioHabilitado}
              aria-pressed={socio}
              title={socioHabilitado ? `Socio ${DTO_SOCIO}%` : 'Sin descuento en moneda extranjera'}
            >
              {socio ? '✓ ' : ''}Soc.
            </button>
            {esAdmin && LOCAL.descuentoExcepcional && (
              <button
                style={{...S.dtoDiscreto, ...(dtoExc ? S.dtoDiscretoActivo : {}), ...(modoCambio || carrito.length === 0 ? {opacity:0.35, cursor:'not-allowed'} : {})}}
                onClick={() => setModalExc('valor')}
                disabled={modoCambio || carrito.length === 0}
                aria-pressed={!!dtoExc}
                aria-label="Descuento excepcional"
                title="Descuento excepcional (solo Admin)"
              >
                {dtoExc ? `✓ Exc. ${dtoExc.tipo === '%' ? `${dtoExc.valor}%` : `$${Math.round(dtoExc.valor).toLocaleString('es-AR')}`}` : 'Exc.'}
              </button>
            )}
          </div>
          {modalExc && (
            <DescuentoExcepcional paso={modalExc} actual={dtoExc} totalBase={totalSinExc}
              onAplicar={d => { setDtoExc(d); setModalExc(null); registrarLog({ accion: 'DTO_EXCEPCIONAL_APLICADO', detalle: d.tipo === '%' ? `${d.valor}%` : `$${d.valor}`, empleado: cargadoPor || empleado, resultado: 'OK' }) }}
              onQuitar={() => { setDtoExc(null); setModalExc(null) }}
              onMotivo={m => { setModalExc(null); cerrarVenta(m) }}
              onCerrar={() => setModalExc(null)} />
          )}

          <div style={S.divider}/>

          <button style={{...S.cerrarBtn,opacity:(saving||carrito.length===0||errorDividido||errorCambio)?0.5:1}} onClick={() => cerrarVenta()} disabled={saving||carrito.length===0}>
            {saving?'Guardando...':modoCambio ? (errorCambio && aCobrar < 0 ? 'FALTA COMPLETAR EL SALDO' : `CERRAR CAMBIO · $${Math.round(Math.max(0, aCobrar)).toLocaleString('es-AR')}`) : `CERRAR VENTA · $${Math.round(totalFinal).toLocaleString('es-AR')}`}
          </button>
          <button style={{...S.reiniciarBtn,opacity:carrito.length===0?0.4:1}} onClick={()=>setConfirmarReinicio(true)} disabled={carrito.length===0}>
            REINICIAR CARRITO
          </button>
        </div>
      </div>

      {confirmarReinicio && (
        <div style={S.overlay} onClick={()=>setConfirmarReinicio(false)}>
          <div style={S.confirmBox} onClick={e=>e.stopPropagation()}>
            <div style={{fontFamily:'Barlow Condensed,sans-serif',fontWeight:800,fontSize:24,color:'var(--text)',marginBottom:10}}>¿Reiniciar carrito?</div>
            <div style={{fontFamily:'Barlow,sans-serif',fontSize:16,color:'var(--muted)',marginBottom:24}}>Se van a borrar {carrito.length} producto{carrito.length!==1?'s':''}.</div>
            <div style={{display:'flex',gap:10}}>
              <button style={S.confirmCancel} onClick={()=>setConfirmarReinicio(false)}>Cancelar</button>
              <button style={S.confirmOk} onClick={reiniciarCarrito}>Sí, reiniciar</button>
            </div>
          </div>
        </div>
      )}

      {scannerAbierto && <BarcodeScanner onDetected={handleScan} onClose={()=>setScannerAbierto(false)} />}
      {eligiendoTalle && (
        <ElegirTalle padre={eligiendoTalle} variantes={tallesDe[eligiendoTalle.id] || []} stockMap={stockMap}
          onElegir={v => { agregarAlCarrito(v); setEligiendoTalle(null) }} onCerrar={() => setEligiendoTalle(null)} />
      )}
    </div>
  )
}

const S = {
  varianteBtn: { margin:'4px 0', padding:'8px 12px', borderRadius:8, border:'1.5px dashed var(--accent)', background:'none', color:'var(--accent-text)', fontFamily:'Barlow, sans-serif', fontWeight:600, fontSize:16, cursor:'pointer' },
  varianteTag: { color:'var(--accent-text)', fontWeight:700 },
  regaloBtn: { margin:'6px 3px', padding:'9px 12px', border:'none', background:'none', color:'var(--muted)', opacity:0.55, fontFamily:'Barlow, sans-serif', fontSize:19.5, cursor:'pointer' },
  rapidosWrap: { padding:'8px 10px 10px', borderBottom:'1px solid var(--border)', background:'rgba(249,115,22,0.07)', flexShrink:0 },
  rapidosTitulo: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:800, fontSize:13, letterSpacing:1.5, color:'#f97316', marginBottom:6 },
  rapidosGrid: { display:'grid', gap:6 },
  rapidoBtn: { position:'relative', display:'flex', flexDirection:'column', alignItems:'center', gap:2, padding:'6px 4px', minHeight:96, background:'var(--surface2)', border:'1.5px solid var(--border)', borderRadius:10, cursor:'pointer', color:'var(--text)' },
  rapidoBtnActivo: { borderColor:'var(--accent)' },
  rapidoFoto: { width:44, height:44, objectFit:'contain', borderRadius:6 },
  rapidoFotoPH: { width:44, height:44, display:'flex', alignItems:'center', justifyContent:'center', fontSize:24 },
  rapidoNombre: { fontFamily:'Barlow, sans-serif', fontSize:12, lineHeight:1.15, textAlign:'center', overflowWrap:'anywhere', maxWidth:'100%', display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical', overflow:'hidden' },
  rapidoPrecio: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:14, color:'var(--accent-text)' },
  rapidoCant: { position:'absolute', top:-7, right:-7, boxShadow:'0 0 0 2px var(--bg)', minWidth:22, height:22, borderRadius:11, background:'var(--accent)', color:'#000', fontFamily:'Barlow Condensed, sans-serif', fontWeight:800, fontSize:14, display:'flex', alignItems:'center', justifyContent:'center' },
  layout: { display:'grid', gridTemplateColumns:'1fr 1fr 1fr', height:'100%', width:'100%', overflow:'hidden', position:'relative' },
  layoutMobile: { display:'flex', flexDirection:'column', height:'100%', width:'100%', overflowY:'auto', position:'relative' },
  blockMobile: { display:'flex', flexDirection:'column', borderBottom:'2px solid var(--border)', flexShrink:0 },
  toast: { position:'fixed', top:16, left:'50%', transform:'translateX(-50%)', zIndex:300, padding:'12px 28px', borderRadius:10, fontFamily:'Barlow Condensed,sans-serif', fontWeight:700, fontSize:18, whiteSpace:'nowrap', boxShadow:'0 4px 20px rgba(0,0,0,0.5)' },
  toastSuccess: { background:'#22c55e', color:'#000' },
  toastError: { background:'#ef4444', color:'#fff' },
  col: { display:'flex', flexDirection:'column', borderRight:'2px solid var(--border)', overflow:'hidden' },
  colHeader: { display:'flex', alignItems:'center', gap:8, padding:'12px 16px 10px', borderBottom:'2px solid var(--accent)', background:'var(--surface2)', flexShrink:0 },
  colTitle: { fontFamily:'Barlow Condensed,sans-serif', fontWeight:800, fontSize:16, color:'var(--accent-text)', textTransform:'uppercase', letterSpacing:2 },
  badge: { background:'var(--accent)', color:'#000', fontFamily:'Barlow Condensed,sans-serif', fontWeight:800, fontSize:14, borderRadius:20, padding:'2px 10px' },
  searchWrap: { display:'flex', alignItems:'stretch', margin:'10px 12px 4px', background:'var(--surface2)', border:'1.5px solid var(--border)', borderRadius:8, padding:'0 0 0 12px', flexShrink:0 },
  searchIcon: { fontSize:20, color:'var(--muted)', display:'flex', alignItems:'center' },
  searchInput: { flex:1, background:'none', border:'none', outline:'none', color:'var(--text)', fontFamily:'Barlow,sans-serif', fontSize:16, padding:'10px 6px' },
  clearBtn: { background:'none', border:'none', color:'var(--muted)', cursor:'pointer', fontSize:16, padding:'0 10px', display:'flex', alignItems:'center' },
  scanBtn: { background:'none', border:'none', borderLeft:'1.5px solid var(--border)', color:'var(--accent-text)', cursor:'pointer', padding:'0 14px', display:'flex', alignItems:'center', justifyContent:'center' },
  scrollList: { flex:1, overflowY:'auto' },
  scrollListMobile: { maxHeight:280, overflowY:'auto' },
  artRow: { width:'100%', display:'flex', alignItems:'center', gap:12, padding:'10px 14px', background:'none', border:'none', borderBottom:'1px solid var(--border)', cursor:'pointer', color:'var(--text)', textAlign:'left' },
  artRowMobile: { width:'100%', display:'flex', alignItems:'center', gap:10, padding:'8px 12px', background:'none', border:'none', borderBottom:'1px solid var(--border)', cursor:'pointer', color:'var(--text)', textAlign:'left' },
  thumb: { width:88, height:88, objectFit:'cover', borderRadius:8, flexShrink:0, border:'1px solid var(--border)' },
  thumbMobile: { width:52, height:52, objectFit:'cover', borderRadius:6, flexShrink:0, border:'1px solid var(--border)' },
  thumbPH: { width:88, height:88, display:'flex', alignItems:'center', justifyContent:'center', background:'var(--surface2)', borderRadius:8, fontSize:32, flexShrink:0, border:'1px solid var(--border)' },
  thumbPHMobile: { width:52, height:52, display:'flex', alignItems:'center', justifyContent:'center', background:'var(--surface2)', borderRadius:6, fontSize:22, flexShrink:0, border:'1px solid var(--border)' },
  artInfo: { flex:1, minWidth:0 },
  // El nombre completo, en varias líneas si hace falta (antes se cortaba con "…")
  artNombre: { fontFamily:'Barlow,sans-serif', fontWeight:600, fontSize:20, lineHeight:1.2, color:'var(--text)', whiteSpace:'normal', overflowWrap:'anywhere' },
  artNombreMobile: { fontFamily:'Barlow,sans-serif', fontWeight:600, fontSize:15, lineHeight:1.2, color:'var(--text)', whiteSpace:'normal', overflowWrap:'anywhere' },
  artSku: { fontFamily:'Barlow Condensed,sans-serif', fontSize:17, color:'var(--muted)' },
  artPrecio: { fontFamily:'Barlow Condensed,sans-serif', fontWeight:800, fontSize:22, color:'var(--accent-text)', flexShrink:0 },
  emptyMsg: { padding:28, textAlign:'center', color:'var(--muted)', fontFamily:'Barlow,sans-serif', fontSize:16 },
  emptyCarrito: { display:'flex', flexDirection:'column', alignItems:'center', gap:12, padding:40, color:'var(--muted)', fontFamily:'Barlow,sans-serif', fontSize:16 },
  cartItem: { display:'flex', alignItems:'center', gap:12, padding:'10px 14px', borderBottom:'1px solid var(--border)' },
  cartRight: { display:'flex', flexDirection:'column', alignItems:'flex-end', gap:6, flexShrink:0 },
  qtyRow: { display:'flex', alignItems:'center', gap:6 },
  qtyBtn: { width:32, height:32, background:'var(--border)', border:'none', borderRadius:6, color:'var(--text)', fontSize:20, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', fontWeight:700 },
  qty: { fontFamily:'Barlow Condensed,sans-serif', fontWeight:700, fontSize:20, minWidth:26, textAlign:'center', color:'var(--text)' },
  cartTotal: { fontFamily:'Barlow Condensed,sans-serif', fontWeight:700, fontSize:18, color:'var(--accent-text)' },
  removeBtn: { background:'none', border:'none', color:'var(--muted)', cursor:'pointer', fontSize:16, padding:'2px 6px' },
  totalPanel: { flex:1, overflowY:'auto', padding:'16px', display:'flex', flexDirection:'column', gap:10 },
  totalNeto: { fontFamily:'Barlow Condensed,sans-serif', fontWeight:800, fontSize:52, color:'var(--accent-text)', lineHeight:1 },
  totalNetoLabel: { fontFamily:'Barlow Condensed,sans-serif', fontSize:14, color:'var(--muted)', letterSpacing:2, marginBottom:4 },
  totalBrutoRow: { display:'flex', justifyContent:'space-between', alignItems:'center' },
  divider: { height:1, background:'var(--border)', margin:'6px 0' },
  fieldLabel: { fontFamily:'Barlow Condensed,sans-serif', fontSize:14, color:'var(--accent-text)', letterSpacing:1, marginBottom:4, marginTop:4 },
  metodosGrid: { display:'grid', gridTemplateColumns:'repeat(4, 1fr)', gap:6, marginBottom:2 },
  metodoBtn: { display:'flex', flexDirection:'column', alignItems:'center', gap:3, padding:'8px 4px', background:'var(--surface2)', border:'1.5px solid var(--border)', borderRadius:8, cursor:'pointer', color:'var(--muted)' },
  metodoBtnActive: { background:'rgba(245,200,0,0.12)', border:'1.5px solid var(--accent)', color:'var(--accent-text)' },
  metodoBtnIcon: { fontSize:20 },
  metodoBtnLabel: { fontFamily:'Barlow Condensed,sans-serif', fontWeight:700, fontSize:15, letterSpacing:0.5, textAlign:'center', lineHeight:1.2 },
  empleadoBtn: { padding:'8px 6px', background:'var(--surface2)', border:'1.5px solid var(--border)', borderRadius:8, cursor:'pointer', color:'var(--muted)', fontFamily:'Barlow Condensed,sans-serif', fontWeight:700, fontSize:15, letterSpacing:0.5, textAlign:'center' },
  fechaBtnActivo: { border:'1.5px solid var(--accent)', color:'var(--accent-text)', background:'rgba(245,200,0,0.12)' },
  fechaRow: { display:'flex', flexWrap:'wrap', alignItems:'center', gap:8, padding:'8px 16px', background:'rgba(245,200,0,0.08)', borderBottom:'1.5px solid var(--accent)' },
  fechaInput: { background:'var(--surface)', border:'1.5px solid var(--accent)', borderRadius:8, color:'var(--text)', fontFamily:'Barlow, sans-serif', fontSize:15, padding:'6px 8px', colorScheme:'dark' },
  cambioBtn: { marginLeft:'auto', padding:'4px 10px', background:'none', border:'1.5px solid var(--border)', borderRadius:8, color:'var(--muted)', fontFamily:'Barlow Condensed,sans-serif', fontWeight:700, fontSize:14, cursor:'pointer', whiteSpace:'nowrap' },
  cambioBtnActivo: { borderColor:'#ef4444', color:'#ef4444' },
  destinoRow: { display:'flex', alignItems:'center', gap:6, padding:'8px 12px', borderBottom:'1px solid var(--border)', flexWrap:'wrap' },
  destinoTxt: { fontFamily:'Barlow,sans-serif', fontSize:13, color:'var(--muted)', marginRight:'auto' },
  destinoBtn: { padding:'8px 14px', background:'var(--surface2)', border:'1.5px solid var(--border)', borderRadius:8, color:'var(--muted)', fontFamily:'Barlow Condensed,sans-serif', fontWeight:800, fontSize:16, cursor:'pointer' },
  destinoDevuelve: { borderColor:'#ef4444', color:'#ef4444', background:'rgba(239,68,68,0.12)' },
  destinoLleva: { borderColor:'#22c55e', color:'#22c55e', background:'rgba(34,197,94,0.12)' },
  seccionCambio: { fontFamily:'Barlow Condensed,sans-serif', fontWeight:800, fontSize:14, letterSpacing:1, padding:'10px 14px 4px' },
  cambioVacio: { fontFamily:'Barlow,sans-serif', fontSize:13, color:'var(--muted)', padding:'4px 14px 10px' },
  saldoAviso: { marginTop:8, padding:'10px 12px', borderRadius:8, background:'rgba(245,158,11,0.12)', border:'1.5px solid #f59e0b', color:'var(--text)', fontFamily:'Barlow,sans-serif', fontSize:14, lineHeight:1.35 },
  dividirBtn: { width:'100%', marginTop:6, padding:'9px 8px', background:'none', border:'1.5px dashed var(--border)', borderRadius:8, cursor:'pointer', color:'var(--muted)', fontFamily:'Barlow Condensed,sans-serif', fontWeight:700, fontSize:15, letterSpacing:0.5 },
  dividirBtnActivo: { borderStyle:'solid', color:'var(--text)' },
  resumenDividido: { display:'flex', justifyContent:'space-between', gap:8, flexWrap:'wrap', marginTop:6, padding:'8px 10px', background:'var(--surface2)', borderRadius:8, fontFamily:'Barlow,sans-serif', fontSize:14, color:'var(--muted)' },
  divisaInputWrap: { display:'flex', alignItems:'center', background:'var(--surface2)', border:'1.5px solid var(--accent)', borderRadius:8, marginBottom:2 },
  divisaSimbolo: { padding:'0 10px', fontFamily:'Barlow Condensed,sans-serif', fontWeight:700, fontSize:18, color:'var(--accent-text)', borderRight:'1.5px solid var(--border)' },
  divisaInput: { flex:1, background:'none', border:'none', outline:'none', color:'var(--text)', fontFamily:'Barlow Condensed,sans-serif', fontWeight:700, fontSize:20, padding:'10px 12px' },
  select: { width:'100%', background:'var(--surface2)', border:'1.5px solid var(--border)', borderRadius:8, color:'var(--text)', fontFamily:'Barlow,sans-serif', fontSize:16, padding:'10px 12px', outline:'none', cursor:'pointer' },
  cerrarBtn: { width:'100%', padding:'16px 8px', background:'var(--accent)', border:'none', borderRadius:10, cursor:'pointer', fontFamily:'Barlow Condensed,sans-serif', fontWeight:800, fontSize:18, color:'#000', textTransform:'uppercase', letterSpacing:1, marginTop:4, boxShadow:'0 3px 12px rgba(245,200,0,0.3)' },
  // Control XXXL 50% más grande que el resto de los chips, para tocarlo fácil en la tablet
  xxxlWrap: { display:'flex', alignItems:'center', flexWrap:'wrap', gap:'4px 12px', marginTop:-2 },
  xxxlBtn: { display:'inline-flex', alignItems:'center', gap:12, whiteSpace:'nowrap', padding:'6px 15px', background:'var(--surface2)', border:'1.5px solid var(--border)', borderRadius:12, cursor:'pointer', fontFamily:'Barlow Condensed,sans-serif', fontWeight:800, fontSize:21, letterSpacing:0.5, color:'var(--muted)' },
  xxxlBtnActivo: { background:'rgba(245,158,11,0.15)', border:'1.5px solid #f59e0b', color:'#f59e0b' },
  xxxlStep: { width:36, height:36, background:'var(--bg)', border:'1.5px solid var(--border)', borderRadius:9, color:'var(--text)', fontWeight:800, fontSize:23, lineHeight:1, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', padding:0 },
  xxxlSub: { fontFamily:'Barlow,sans-serif', fontWeight:400, fontSize:12, color:'var(--muted)', letterSpacing:0 },
  xxxlInfo: { marginTop:6, fontFamily:'Barlow,sans-serif', fontSize:11, color:'var(--muted)' },
  socioBtn: { width:'100%', display:'flex', flexDirection:'column', alignItems:'flex-start', gap:1, padding:'10px 14px', marginBottom:8, background:'var(--surface2)', border:'1.5px solid var(--border)', borderRadius:10, cursor:'pointer', fontFamily:'Barlow Condensed,sans-serif', fontWeight:800, fontSize:17, letterSpacing:0.5, color:'var(--text)', textAlign:'left' },
  // Indicador de posnet: solo un rectángulo del color del posnet, del ancho de un botón de método de pago
  posnetGrid4: { display:'grid', gridTemplateColumns:'repeat(4, 1fr)', gap:6, marginTop:8 },
  posnetRect: { height:36, borderRadius:10 },
  posnetDiscreto: { display:'flex', alignItems:'center', gap:6, marginTop:6, fontFamily:'Barlow,sans-serif', fontSize:12, color:'var(--muted)', opacity:0.7, userSelect:'none' },
  posnetPunto: { display:'inline-block', width:7, height:7, borderRadius:'50%', opacity:0.6 },
  dtoDiscretoRow: { display:'flex', gap:6, marginTop:10 },
  dtoDiscreto: { padding:'6px 12px', background:'transparent', border:'1px solid var(--border)', borderRadius:8, cursor:'pointer', fontFamily:'Barlow,sans-serif', fontSize:13, color:'var(--muted)', opacity:0.8 },
  dtoDiscretoActivo: { border:'1px solid var(--muted)', color:'var(--text)', background:'var(--surface2)', opacity:1 },
  posnetGrid: { display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 },
  posnetBtn: { display:'flex', flexDirection:'column', alignItems:'center', gap:2, padding:'12px 8px', background:'var(--surface2)', border:'1.5px solid var(--border)', borderRadius:10, cursor:'pointer', fontFamily:'Barlow Condensed,sans-serif', fontWeight:800, fontSize:18, letterSpacing:0.5, color:'var(--muted)' },
  posnetAmarilloActivo: { background:'#f5c800', border:'1.5px solid #f5c800', color:'#000' },
  posnetBlancoActivo: { background:'#f0f4ff', border:'1.5px solid #f0f4ff', color:'#000' },
  posnetSub: { fontFamily:'Barlow,sans-serif', fontWeight:400, fontSize:11, letterSpacing:0, opacity:0.75 },
  posnetTit: { fontFamily:'Barlow Condensed,sans-serif', fontWeight:700, fontSize:13, letterSpacing:1, color:'var(--muted)', marginBottom:4 },
  posnetAvisoFuerte: { fontFamily:'Barlow,sans-serif', fontSize:14, fontWeight:600, color:'#000', background:'#fbbf24', borderRadius:8, padding:'6px 10px', marginTop:6 },
  posnetAviso: { fontFamily:'Barlow,sans-serif', fontSize:12, color:'#f59e0b', marginTop:4 },
  efectivoBtnActivo: { background:'rgba(34,197,94,0.15)', border:'1.5px solid #22c55e', color:'#22c55e' },
  socioBtnActivo: { background:'rgba(245,200,0,0.15)', border:'1.5px solid var(--accent)', color:'var(--accent-text)' },
  socioBtnSub: { fontFamily:'Barlow,sans-serif', fontWeight:400, fontSize:12, color:'var(--muted)', letterSpacing:0 },
  reiniciarBtn: { width:'100%', padding:'13px', background:'none', border:'1.5px solid var(--border)', borderRadius:10, cursor:'pointer', fontFamily:'Barlow Condensed,sans-serif', fontWeight:700, fontSize:15, color:'var(--muted)', textTransform:'uppercase', letterSpacing:1 },
  overlay: { position:'fixed', inset:0, background:'rgba(0,0,10,0.8)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:200, backdropFilter:'blur(6px)' },
  confirmBox: { background:'var(--surface)', border:'2px solid var(--border)', borderRadius:16, padding:32, width:320, textAlign:'center' },
  confirmCancel: { flex:1, padding:'13px', background:'none', border:'1.5px solid var(--border)', borderRadius:8, color:'var(--muted)', fontFamily:'Barlow,sans-serif', fontSize:15, cursor:'pointer' },
  confirmOk: { flex:1, padding:'13px', background:'#ef4444', border:'none', borderRadius:8, color:'#fff', fontFamily:'Barlow Condensed,sans-serif', fontWeight:700, fontSize:17, cursor:'pointer' },
}
