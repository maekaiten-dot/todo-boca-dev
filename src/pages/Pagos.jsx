// src/pages/Pagos.jsx
import { Esqueleto, usePrimeraCarga, clasePagina } from '../tema/tema.jsx'
import { urlLiviana } from '../lib/comprimirImagen.js'
import { useState, useEffect } from 'react'
import { parseMonto } from '../lib/montos.js'
import { LOCAL } from '../config/local.js'
import { anotarCorreccionPago, actualizarTallesDesdeModelo, getPagos, registrarPago, actualizarPago, anularPago, getArticulosAdmin, idCanonico, coincideCodigoProv, codigoDelProveedor, agregarCodigoProveedor, guardarCodigoProveedorPago, generarIdCompra, claveCompra, editarArticulo, TIPO_A_COBRAR, TIPO_SALDO, anularACobrar, cuentaCon, claveContraparte, ultimosConteos, fechaHoraAMsAR } from '../api/sheets.js'
import { nombreContraparte } from '../lib/reporteCuenta.js'
import ReporteCuenta from '../components/ReporteCuenta.jsx'
import FotoArticulo from '../components/FotoArticulo.jsx'
import CobrarModal, { DEUDOR_POR_DEFECTO } from '../components/CobrarModal.jsx'
import MotivoCorreccion, { faltaMotivo } from '../components/MotivoCorreccion.jsx'
import CompraModal, { armarCompras, textoRenglones } from '../components/CompraModal.jsx'
import { variantesPorPadre, talleDe } from '../lib/talles.js'
import PagarModal from '../components/PagarModal.jsx'
import TallesArticulo from '../components/TallesArticulo.jsx'
import PagosPorMes from '../components/PagosPorMes.jsx'
import DeudasPorMes, { saldoPago } from '../components/DeudasPorMes.jsx'
import { GRUPOS_GASTO, sugerirEtiqueta, sugerirMes, mesesParaElegir, nombreMesGasto } from '../lib/etiquetasGastos.js'
import BarcodeScanner from '../components/BarcodeScanner.jsx'
import EscanearFactura from '../components/EscanearFactura.jsx'

// ── Helpers de estado ─────────────────────────────────────────────────────────
function getEstado(p) {
  if (p.anulado) return 'ANULADO'
  // Lo que le deben al local (Mitad de cuadra / Mamá)
  if (p.tipo === TIPO_A_COBRAR) return saldoPago(p) > 0 ? 'A_COBRAR' : 'COBRADO'
  // Diferencia de un reporte de cuenta que pasó al próximo (lo que el local le debe)
  if (p.tipo === TIPO_SALDO) return saldoPago(p) > 0 ? 'GASTO_PENDIENTE' : 'GASTO'
  // Gasto con importe cargado y todavía no pagado (o pagado en parte)
  if (p.tipo === 'GASTO') return saldoPago(p) > 0 ? 'GASTO_PENDIENTE' : 'GASTO'
  if (p.tipo === 'MERCADERÍA') {
    // Con todo el costo pagado cuenta como pagado aunque no se haya marcado "Pagado: Sí"
    const pagado = p.pagado || (p.costoTotal > 0 && p.montoPagado >= p.costoTotal)
    if (p.fechaIngreso && pagado)  return 'COMPLETO'
    if (p.fechaIngreso && !pagado) return 'PENDIENTE_PAGO'
    if (!p.fechaIngreso && pagado) return 'PENDIENTE_MERCADERIA'
  }
  return 'GASTO'
}

const ESTADO_CONFIG = {
  COMPLETO:              { color:'var(--success)', bg:'color-mix(in srgb, var(--success) 12%, transparent)',   label:'Recibido y pagado' },
  PENDIENTE_PAGO:        { color:'var(--aviso)', bg:'color-mix(in srgb, var(--aviso) 12%, transparent)',  label:'Recibido, pago pendiente' },
  PENDIENTE_MERCADERIA:  { color:'var(--info)', bg:'rgba(169,193,255,0.12)',  label:'Pagado, mercadería pendiente' },
  GASTO:                 { color:'#a78bfa', bg:'rgba(167,139,250,0.12)', label:'Gasto independiente' },
  GASTO_PENDIENTE:       { color:'#f472b6', bg:'rgba(244,114,182,0.12)', label:'Gasto sin pagar' },
  A_COBRAR:              { color:'var(--info)', bg:'rgba(45,212,191,0.12)',  label:'A cobrar (nos deben)' },
  COBRADO:               { color:'#5eaaa0', bg:'rgba(94,170,160,0.10)',  label:'Cobrado' },
  ANULADO:               { color:'var(--mal)', bg:'color-mix(in srgb, var(--mal) 12%, transparent)',   label:'Anulado' },
}

const FORM_VACIO = {
  tipo: 'MERCADERÍA',
  fechaIngreso: '', fechaPago: '',
  articuloId: '', articuloNombre: '', articuloFoto: '',
  cantidad: '1', costoUnitario: '0',
  descripcion: '', proveedor: '', codigoProveedor: '',
  montoPagado: '0', pagado: false,
  empleado: '',
  compraSel: 'NUEVA', comprobante: '',
  modoCosto: '', precioNuevo: '', cambiarPrecio: false,
  etiqueta: '', correspondeA: '', etiquetaTocada: false,
}

// "$8.000", "8.000" o "8000" → 8000

function hoy() {
  return new Date().toLocaleDateString('es-AR', { timeZone:'America/Argentina/Buenos_Aires' })
}
// "aaaa-mm" del mes anterior (los servicios se pagan a mes vencido)
function mesAnteriorInput() {
  const [d, m, a] = hoy().split('/').map(Number); void d
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`
}

// Convierte DD/MM/YYYY → YYYY-MM-DD para input type="date"
function toInputDate(ddmmyyyy) {
  if (!ddmmyyyy) return ''
  const [d, m, y] = ddmmyyyy.split('/')
  if (!d || !m || !y) return ''
  return `${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`
}

// Convierte YYYY-MM-DD → DD/MM/YYYY para guardar en sheet
function fromInputDate(yyyymmdd) {
  if (!yyyymmdd) return ''
  const [y, m, d] = yyyymmdd.split('-')
  return `${d}/${m}/${y}`
}

export default function Pagos({ empleado = '', empleadoFijo = null, usuarios = [], stockMap = {}, presupuesto = null, onVerPresupuesto }) {
  const [pagos, setPagos] = useState([])
  const [articulos, setArticulos] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [busqueda, setBusqueda] = useState('')
  const [filtroEstado, setFiltroEstado] = useState('TODOS')
  const [modalAbierto, setModalAbierto] = useState(false)
  // Celular: primero cargar un pago y ver lo que falta; el resto, detrás de "Ver todo"
  const [celular, setCelular] = useState(() => window.innerWidth < 600)
  useEffect(() => { const h = () => setCelular(window.innerWidth < 600); window.addEventListener('resize', h); return () => window.removeEventListener('resize', h) }, [])
  const [verTodo, setVerTodo] = useState(false)
  const [cuantos, setCuantos] = useState(12)
  const [filaAbierta, setFilaAbierta] = useState(null)
  const [editando, setEditando] = useState(null)
  const [form, setForm] = useState({...FORM_VACIO, empleado})
  const [artBusqueda, setArtBusqueda] = useState('')
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState(null)
  const [escaneando, setEscaneando] = useState(false)
  const [confirmAnular, setConfirmAnular] = useState(null)
  const [anulando, setAnulando] = useState(false)
  const [scannerAbierto, setScannerAbierto] = useState(false)
  const [articulosMostrar, setArticulosMostrar] = useState(false)
  const [vista, setVista] = useState('renglones') // renglones | compras
  const [separando, setSeparando] = useState(null)   // artículo a separar por talle desde el formulario
  const [pagando, setPagando] = useState(null)   // pago (gasto) a registrar como pagado total o parcial
  const [compraAbierta, setCompraAbierta] = useState(null) // clave de la compra
  const [cobrar, setCobrar] = useState(null)          // { modo: 'nuevo' } o { modo: 'cobro', renglon }
  const [reporte, setReporte] = useState(null)       // { contraparte } o { verId } (Pagos → 🧾 Reporte)
  const [motivoCorr, setMotivoCorr] = useState({ motivo: '', detalle: '' })   // al corregir un gasto

  useEffect(() => { cargar() }, [])
  useEffect(() => { setForm(f => ({...f, empleado})) }, [empleado])

  // silencioso: vuelve a leer sin tapar la pantalla (para no cerrar lo que esté abierto, como el reporte)
  async function cargar({ silencioso = false } = {}) {
    if (!silencioso) setLoading(true)
    setError(null)
    try {
      const [pgs, arts] = await Promise.all([getPagos(), getArticulosAdmin()])
      // Lo último que se cargó o modificó primero
      setPagos(pgs.sort((a, b) => b.modificadoMs - a.modificadoMs || b.rowNum - a.rowNum))
      setArticulos(arts.filter(a => a.disponibilidad?.toUpperCase() === 'ACTIVO'))
    } catch (e) {
      setError('No se pudo cargar.')
    } finally {
      setLoading(false)
    }
  }

  // Nuevo pago: la mercadería entra hoy y la fecha de pago queda en blanco hasta que se pague
  // (al marcar "¿Pagado? Sí" se completa con hoy)
  function abrirNuevo() {
    setForm({...FORM_VACIO, empleado, fechaIngreso: hoy()})
    setEditando(null)
    setArtBusqueda('')
    setModalAbierto(true)
  }

  // Nuevo gasto (flete, envío…) asociado a una compra
  function abrirGastoDeCompra(c) {
    setForm({ ...FORM_VACIO, tipo: 'GASTO', empleado, fechaPago: hoy(), descripcion: 'Flete', etiqueta: 'Flete', compraSel: c.compra, comprobante: c.comprobante || '', costoUnitario: '', cantidad: '1' })
    setEditando(null)
    setArtBusqueda('')
    setModalAbierto(true)
  }

  function abrirEditar(p) {
    setEditando(p)
    setMotivoCorr({ motivo: '', detalle: '' })
    setForm({
      tipo: p.tipo, fechaIngreso: p.fechaIngreso, fechaPago: p.fechaPago,
      articuloId: p.articuloId, articuloNombre: p.articuloNombre,
      articuloFoto: articulos.find(a => a.id === p.articuloId)?.foto || '',
      // Gastos cargados antes de que existiera "Importe": el importe es lo pagado
      ...(p.tipo === 'GASTO' && !(p.costoTotal > 0)
        ? { cantidad: '1', costoUnitario: String(p.montoPagado || '') }
        : { cantidad: String(p.cantidad), costoUnitario: String(p.costoUnitario) }),
      descripcion: p.descripcion, proveedor: p.proveedor, codigoProveedor: p.codigoProveedor || '',
      montoPagado: String(p.montoPagado), pagado: p.pagado,
      empleado: p.empleado || empleado,
      compraSel: p.compra || '', comprobante: p.comprobante || '',
      modoCosto: '', precioNuevo: '', cambiarPrecio: false,
      // Gastos viejos sin etiqueta: se sugiere una según la descripción (se guarda al tocar Guardar)
      etiqueta: p.etiqueta || (p.tipo === 'GASTO' ? sugerirEtiqueta(p.descripcion) : ''),
      // Sin mes guardado queda vacío: se sugiere en vivo según descripción, etiqueta y fecha de pago
      correspondeA: p.correspondeA || '',
      etiquetaTocada: !!p.etiqueta,
    })
    setArtBusqueda('')
    setModalAbierto(true)
  }

  // Proveedores a los que ya se les compró un artículo, del más reciente al más viejo
  function proveedoresDe(articuloId) {
    if (!articuloId) return []
    const id = idCanonico(articuloId), vistos = new Map()
    for (const p of pagos) {
      if (p.anulado || !p.proveedor?.trim() || idCanonico(p.articuloId) !== id) continue
      const k = normalizr(p.proveedor.trim()), cuando = (fechaNum(p.fechaIngreso) || fechaNum(p.fechaPago)) * 10000 + (p.rowNum || 0)
      const prev = vistos.get(k)
      if (!prev || cuando > prev.cuando) vistos.set(k, { nombre: p.proveedor.trim(), cuando })
    }
    return [...vistos.values()].sort((a, b) => b.cuando - a.cuando).map(x => x.nombre)
  }

  function seleccionarArticulo(art) {
    const anteriores = proveedoresDe(art.id)
    // Si todavía no se escribió el proveedor, se propone el último al que se le compró este producto
    const conTalles = !editando && (variantesPorPadre(articulos)[art.id] || []).length > 0
    setForm(f => ({...f, articuloId: art.id, articuloNombre: art.nombre, articuloFoto: art.foto, costoUnitario: String(parseMonto(art.costoUnitario)),
      cantTalles: {}, ...(conTalles ? { cantidad: '0' } : {}),
      proveedor: f.proveedor.trim() ? f.proveedor : (anteriores[0] || '')}))
    setArtBusqueda('')
  }

  // otro: true → después de guardar deja el formulario listo para otro producto de la misma compra
  // Servicios del negocio (LOCAL.serviciosGasto): una casilla por fila y servicio; cada importe es un gasto pagado
  const SERV_G = LOCAL.serviciosGasto
  const modoServ = form.tipo === 'GASTO' && !!form.modoServicios && !editando && !!SERV_G
  const cargadosServG = form.modoServicios && SERV_G ? Object.entries(form.servG || {}).map(([k, v]) => ({ k, monto: parseMonto(v) })).filter(x => x.monto > 0) : []
  async function guardarServicios() {
    if (!cargadosServG.length) { showToast('Poné el importe de al menos un servicio', 'error'); return }
    setSaving(true)
    try {
      const mes = form.mesServG || mesAnteriorInput()
      const [a, m] = mes.split('-')
      const mesTxt = `${['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][Number(m) - 1]} ${a}`
      const fp = form.fechaPago || hoy()
      for (const x of cargadosServG) {
        const [fila, serv] = x.k.split('|')
        const f = SERV_G.filas.find(y => y.nombre === fila)
        await registrarPago({ ...FORM_VACIO, tipo: 'GASTO', empleado: form.empleado || empleado, descripcion: `${serv} · ${fila} · ${mesTxt}`, etiqueta: f.etiqueta, correspondeA: mes,
          cantidad: '1', costoUnitario: String(x.monto), montoPagado: String(x.monto), pagado: true, fechaPago: fp, fechaIngreso: '' })
      }
      const tot = cargadosServG.reduce((s, x) => s + x.monto, 0)
      showToast(`${cargadosServG.length} servicio${cargadosServG.length > 1 ? 's' : ''} cargado${cargadosServG.length > 1 ? 's' : ''} · $${Math.round(tot).toLocaleString('es-AR')}`, 'success', 5000)
      setModalAbierto(false)
      await cargar()
    } catch (e) { console.error(e); showToast('No se pudo guardar. Revisá en la lista qué se cargó antes de reintentar.', 'error') }
    finally { setSaving(false) }
  }

  async function guardar(otro = false) {
    if (form.tipo === 'MERCADERÍA' && !form.articuloId) { showToast('Seleccioná un artículo', 'error'); return }
    if (form.tipo === 'GASTO' && form.modoServicios && !editando) { await guardarServicios(); return }
    if (form.tipo === 'GASTO' && !form.descripcion.trim()) { showToast('Ingresá una descripción', 'error'); return }
    if (form.tipo === 'GASTO' && !form.etiqueta) { showToast('Elegí una etiqueta para el gasto', 'error'); return }
    // Corregir un gasto pide por qué (queda en EDICIONES y en el historial, con quién lo corrigió)
    const pideMotivo = !!editando && (editando.tipo === 'GASTO' || form.tipo === 'GASTO')
    if (pideMotivo && faltaMotivo(motivoCorr)) { showToast(faltaMotivo(motivoCorr), 'error'); return }
    setSaving(true)
    try {
      const esMerc = form.tipo === 'MERCADERÍA'
      // Quién hace el cambio (el perfil que está usando la app), no quién cargó el renglón
      const editor = empleadoFijo || empleado || form.empleado
      // Un gasto puede ir asociado a una compra ya cargada (flete, envío): suma al total de esa compra
      const compra = !esMerc ? (form.compraSel && form.compraSel !== 'NUEVA' ? form.compraSel : '') : form.compraSel === 'NUEVA' ? await generarIdCompra() : form.compraSel
      if (!esMerc && !(parseMonto(form.costoUnitario) > 0)) { showToast('Poné el importe del gasto', 'error'); setSaving(false); return }
      const comprobante = esMerc || compra ? form.comprobante.trim() : ''
      // Mercadería con todo el costo pagado: queda marcada como pagada (si no, seguía figurando como deuda)
      // (igual un gasto con todo el importe pagado)
      const pagadoFinal = form.pagado || (montoTotalForm > 0 && parseMonto(form.montoPagado) >= montoTotalForm)
      // Gasto: cantidad 1 × importe → COSTO TOTAL es lo que cuesta; MONTO PAGADO, lo que ya se pagó
      const datosGasto = !esMerc ? { fechaIngreso: editando ? form.fechaIngreso : '', ...(!pagadoFinal && !(parseMonto(form.montoPagado) > 0) ? { fechaPago: '' } : {}), cantidad: '1', etiqueta: form.etiqueta, correspondeA: form.correspondeA || sugerirMes(form.descripcion, form.fechaPago || hoy(), form.etiqueta) } : { etiqueta: '', correspondeA: '' }
      // Costo y precio del artículo (si se pidió actualizarlos)
      const cambiosArt = []
      if (esMerc && artSel && (costoArtNuevo != null || precioNuevoOk)) {
        const nuevo = { ...artSel }
        if (costoArtNuevo != null) { nuevo.costoUnitario = String(costoArtNuevo); cambiosArt.push(`costo $${costoArtNuevo.toLocaleString('es-AR')}${modoCosto === 'promedio' ? ` (promedio de ${stockArt} en stock a $${Math.round(cuArt).toLocaleString('es-AR')} y ${cantForm} a $${cuForm.toLocaleString('es-AR')})` : ''}`) }
        if (precioNuevoOk) { nuevo.precioUnitario = String(precioNuevoNum); cambiosArt.push(`precio $${precioNuevoNum.toLocaleString('es-AR')}`) }
        await editarArticulo(artSel.rowNum, nuevo, form.empleado || empleado)
        if (porTalle) await actualizarTallesDesdeModelo(nuevo, tallesSel, form.empleado || empleado)   // los talles copian costo y precio
      }
      // Código que usa el proveedor para este producto: se guarda en el renglón (columna V) y queda
      // asociado al artículo para buscarlo o escanearlo después. Vacío: el que ya se conocía.
      const codTipeado = esMerc ? String(form.codigoProveedor || '').trim() : ''
      const codigoProveedor = esMerc ? codTipeado || codigoDelProveedor(form.articuloId, form.proveedor) : ''
      if (esMerc && porTalle && !editando) {
        const cants = tallesSel.map(v => ({ v, n: Math.max(0, Math.round(Number(form.cantTalles?.[v.id]) || 0)) })).filter(x => x.n > 0)
        if (!cants.length) { showToast('Poné cuántas entraron de cada talle', 'error'); setSaving(false); return }
      }
      if (codTipeado && form.proveedor.trim()) await agregarCodigoProveedor({ proveedor: form.proveedor, codigo: codTipeado, articuloId: form.articuloId, descripcion: form.articuloNombre, quien: editor })
      const notaArt = cambiosArt.length ? ` · artículo actualizado (${cambiosArt.join(', ')})` : ''
      if (editando) {
        const notaIngreso = await actualizarPago(editando.rowNum, {
          ...form, pagado: pagadoFinal, ...datosGasto, compra, comprobante, compraAnterior: editando.compra || '', comprobanteAnterior: editando.comprobante || '',
          idPago: editando.idPago, anulado: editando.anulado,
        }, editor)
        if ((editando.codigoProveedor || '') !== codigoProveedor) await guardarCodigoProveedorPago(editando.rowNum, codigoProveedor)
        if (pideMotivo) {
          const f$ = n => '$' + Math.round(n || 0).toLocaleString('es-AR')
          const importeAntes = editando.costoTotal > 0 ? editando.costoTotal : editando.montoPagado
          const cambios = [
            Math.round(importeAntes) !== Math.round(montoTotalForm) ? `importe ${f$(importeAntes)} → ${f$(montoTotalForm)}` : '',
            Math.round(editando.montoPagado || 0) !== Math.round(parseMonto(form.montoPagado)) ? `pagado ${f$(editando.montoPagado)} → ${f$(parseMonto(form.montoPagado))}` : '',
            (editando.etiqueta || '') !== (form.etiqueta || '') ? `etiqueta ${editando.etiqueta || '—'} → ${form.etiqueta}` : '',
            (editando.descripcion || '') !== (form.descripcion || '') ? 'descripción' : '',
            editando.tipo !== form.tipo ? `tipo ${editando.tipo} → ${form.tipo}` : '',
          ].filter(Boolean).join(', ')
          await anotarCorreccionPago(editando, { ...motivoCorr, editor, cambios })
        }
        showToast(`Pago actualizado${notaIngreso || ''}${notaArt}`, 'success', notaIngreso || notaArt ? 6000 : 3000)
      } else {
        if (esMerc && porTalle) {
          // Un renglón por talle, en la misma compra; lo ya pagado se reparte según la cantidad
          const cants = tallesSel.map(v => ({ v, n: Math.max(0, Math.round(Number(form.cantTalles?.[v.id]) || 0)) })).filter(x => x.n > 0)
          const total = cants.reduce((s, x) => s + x.n, 0), pagadoTot = parseMonto(form.montoPagado)
          const compraT = compra || await generarIdCompra()
          for (const { v, n } of cants) {
            await registrarPago({ ...form, articuloId: v.id, articuloNombre: v.nombre, cantidad: String(n),
              montoPagado: pagadoTot > 0 ? String(Math.round(pagadoTot * n / total * 100) / 100) : form.montoPagado,
              codigoProveedor, pagado: pagadoFinal, ...datosGasto, compra: compraT, comprobante })
          }
          showToast(`Mercadería cargada por talle (${cants.map(x => `${talleDe(x.v.id)}: ${x.n}`).join(', ')}) · compra ${compraT}${notaArt}`, 'success', 6000)
          if (otro) { setForm(f => ({ ...FORM_VACIO, tipo: 'MERCADERÍA', empleado: f.empleado, proveedor: f.proveedor, fechaIngreso: f.fechaIngreso, fechaPago: f.fechaPago, compraSel: compraT, comprobante: f.comprobante })); setArtBusqueda('') }
          else setModalAbierto(false)
          await cargar()
          return
        }
        await registrarPago({ ...form, codigoProveedor, pagado: pagadoFinal, ...datosGasto, compra, comprobante })
        showToast(`${otro ? `Guardado en ${compra}: cargá el siguiente producto` : `Pago registrado${compra ? ` · compra ${compra}` : ''}`}${notaArt}`, 'success', notaArt ? 6000 : 3000)
      }
      if (otro && !editando) {
        setForm(f => ({ ...FORM_VACIO, tipo: 'MERCADERÍA', empleado: f.empleado, proveedor: f.proveedor, fechaIngreso: f.fechaIngreso, fechaPago: f.fechaPago, compraSel: compra, comprobante: f.comprobante }))
        setArtBusqueda('')
      } else setModalAbierto(false)
      await cargar()
    } catch (e) {
      showToast('Error al guardar', 'error')
    } finally {
      setSaving(false)
    }
  }

  async function confirmarAnulacion() {
    setAnulando(true)
    try {
      const nota = confirmAnular.tipo === TIPO_A_COBRAR
        ? await anularACobrar(confirmAnular, empleado)
        : await anularPago(confirmAnular.rowNum, confirmAnular.idPago, empleado)
      showToast(`Pago anulado${nota || ''}`, 'success', nota ? 6000 : 3000)
      setConfirmAnular(null)
      await cargar()
    } catch (e) {
      showToast('Error al anular', 'error')
    } finally {
      setAnulando(false)
    }
  }

  function handleScan(codigo) {
    const cod = idCanonico(codigo.trim())
    const art = articulos.find(a => a.id === cod) || articulos.find(a => a.id === codigo.trim())
    if (art) {
      seleccionarArticulo(art)
      setScannerAbierto(false)
      return { ok: true, nombre: art.nombre }
    }
    return { ok: false, nombre: `No encontrado: ${codigo}` }
  }

  function showToast(msg, type, ms = 3000) {
    setToast({ msg, type })
    setTimeout(() => setToast(null), ms)
  }

  const normalizr = str => str.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

  // Orden de la tabla: por defecto, última modificación primero. Tocar el título de una columna
  // ordena por esa columna; tocarlo de nuevo invierte el orden.
  const [orden, setOrden] = useState({ col: 'modificado', dir: 'desc' })
  const fechaNum = f => { const [d, m, a] = String(f || '').split(' ')[0].split('/').map(Number); return d && m && a ? a * 10000 + m * 100 + d : 0 }
  const COLUMNAS = [
    { id: 'idPago', label: 'ID', valor: p => p.idPago },
    { id: 'compra', label: 'Compra', valor: p => p.compra || '' },
    { id: 'tipo', label: 'Tipo', valor: p => p.tipo },
    { id: 'nombre', label: 'Descripción / Artículo', valor: p => normalizr(p.articuloNombre || p.descripcion) },
    { id: 'fechaIngreso', label: 'F. Ingreso', valor: p => fechaNum(p.fechaIngreso), num: true },
    { id: 'fechaPago', label: 'F. Pago', valor: p => fechaNum(p.fechaPago), num: true },
    { id: 'cantidad', label: 'Cant.', valor: p => p.cantidad || 0, num: true },
    { id: 'costoTotal', label: 'Costo total', valor: p => p.costoTotal || 0, num: true },
    { id: 'montoPagado', label: 'Monto pagado', valor: p => p.montoPagado || 0, num: true },
    { id: 'proveedor', label: 'Proveedor', valor: p => normalizr(p.proveedor) },
    { id: 'empleado', label: 'Empleado', valor: p => normalizr(p.empleado) },
    { id: 'modificado', label: 'Modificado', valor: p => p.modificadoMs || 0, num: true },
  ]
  function ordenarPor(col) {
    const c = COLUMNAS.find(x => x.id === col)
    setOrden(o => o.col === col ? { col, dir: o.dir === 'asc' ? 'desc' : 'asc' } : { col, dir: c?.num ? 'desc' : 'asc' })
  }
  const colOrden = COLUMNAS.find(x => x.id === orden.col) || COLUMNAS[COLUMNAS.length - 1]
  const comparar = (a, b) => {
    const va = colOrden.valor(a), vb = colOrden.valor(b)
    const r = colOrden.num ? va - vb : String(va).localeCompare(String(vb), 'es', { numeric: true })
    // Desempate: lo modificado más recientemente primero
    return (orden.dir === 'asc' ? r : -r) || (b.modificadoMs - a.modificadoMs)
  }
  const thOrden = col => {
    const c = COLUMNAS.find(x => x.id === col), activa = orden.col === col
    return (
      <th style={{ ...S.th, ...S.thOrden, ...(activa ? { color:'var(--accent-text)' } : {}) }} onClick={() => ordenarPor(col)} title="Tocá para ordenar" aria-sort={activa ? (orden.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
        {c.label}<span style={{ marginLeft: 4, opacity: activa ? 1 : 0.3 }}>{activa ? (orden.dir === 'asc' ? '▲' : '▼') : '↕'}</span>
      </th>
    )
  }

  const pagosFiltrados = pagos
    .filter(p => {
      if (filtroEstado === 'TODOS') return true
      const e = getEstado(p)
      // Los gastos sin pagar aparecen con los pendientes de pago y con los gastos
      if (e === 'GASTO_PENDIENTE') return ['GASTO_PENDIENTE', 'PENDIENTE_PAGO', 'GASTO'].includes(filtroEstado)
      return e === filtroEstado
    })
    .filter(p => {
      if (!busqueda.trim()) return true
      const q = normalizr(busqueda)
      return normalizr(p.articuloNombre).includes(q) || normalizr(p.descripcion).includes(q) ||
        normalizr(p.proveedor).includes(q) || normalizr(p.idPago).includes(q) ||
        normalizr(p.compra || '').includes(q) || normalizr(p.comprobante || '').includes(q) ||
        normalizr(p.codigoProveedor || '').includes(q) || normalizr(p.reporte || '').includes(q) || coincideCodigoProv(idCanonico(p.articuloId), busqueda)
    })
    .sort(comparar)

  // Compras (renglones de mercadería agrupados por número de compra, o proveedor + fecha si son viejos)
  const compras = armarCompras(pagos.filter(p => p.tipo !== TIPO_A_COBRAR), claveCompra)
  const compraDe = clave => compras.find(c => c.clave === clave)
  const comprasFiltradas = compras
    .filter(c => {
      if (filtroEstado === 'TODOS') return true
      if (filtroEstado === 'PENDIENTE_PAGO') return c.saldo > 0
      if (filtroEstado === 'COMPLETO') return c.saldo <= 0
      return false
    })
    .filter(c => {
      if (!busqueda.trim()) return true
      const q = normalizr(busqueda)
      return [c.compra, c.comprobante, c.proveedor, ...c.renglones.map(r => r.articuloNombre)].some(x => normalizr(x || '').includes(q))
    })
    .sort((a, b) => b.ultimaMs - a.ultimaMs)
  // Compras recientes para sumar el pago que se está cargando (mismo proveedor si ya se escribió)
  const fechaMs = f => { const [d, m, a] = String(f || '').split('/').map(Number); return d && m && a ? Date.UTC(a, m - 1, d) : 0 }
  const comprasParaSumar = compras
    .filter(c => c.compra && (Date.now() - Math.max(fechaMs(c.fechaIngreso), c.ultimaMs)) < 15 * 86400000)
    .filter(c => !form.proveedor.trim() || normalizr(c.proveedor).includes(normalizr(form.proveedor.trim())) || c.compra === form.compraSel)
    .sort((a, b) => b.ultimaMs - a.ultimaMs).slice(0, 6)
  // Para un gasto (el flete suele ser de otro proveedor): las compras recientes de cualquier proveedor
  const comprasRecientes = compras
    .filter(c => c.compra && ((Date.now() - Math.max(fechaMs(c.fechaIngreso), c.ultimaMs)) < 30 * 86400000 || c.compra === form.compraSel))
    .sort((a, b) => b.ultimaMs - a.ultimaMs).slice(0, 8)
  function elegirCompra(c) {
    if (!c) { setForm(f => ({ ...f, compraSel: 'NUEVA' })); return }
    setForm(f => ({ ...f, compraSel: c.compra, proveedor: f.proveedor || c.proveedor, fechaIngreso: f.fechaIngreso || c.fechaIngreso, comprobante: c.comprobante || f.comprobante }))
  }

  // Últimos 10 artículos usados en pagos (por articuloId único, orden reciente)
  const ultimosUsados = (() => {
    const vistos = new Set()
    const result = []
    for (const p of pagos) {
      if (p.articuloId && !vistos.has(p.articuloId)) {
        const art = articulos.find(a => a.id === p.articuloId)
        if (art) { vistos.add(p.articuloId); result.push(art) }
      }
      if (result.length >= 10) break
    }
    return result
  })()

  const articulosFiltrados = (articulosMostrar || artBusqueda.trim())
    ? artBusqueda.trim()
      ? articulos.filter(a => {
          const q = normalizr(artBusqueda)
          return normalizr(a.nombre).includes(q) || normalizr(a.id).includes(q) || coincideCodigoProv(a.id, artBusqueda)
        })
      : ultimosUsados
    : []

  const costoTotal = (Number(form.cantidad) || 0) * parseMonto(form.costoUnitario)
  // Gasto asociado a una compra (flete…): "Importe" es lo que cuesta, "Monto pagado" lo que ya se pagó
  const montoTotalForm = form.tipo === 'MERCADERÍA' ? costoTotal : parseMonto(form.costoUnitario)
  // Costo y precio del artículo elegido, para ofrecer actualizarlos
  const artSel = form.tipo === 'MERCADERÍA' && form.articuloId ? articulos.find(a => a.id === form.articuloId) : null
  // Para escribir el proveedor: todos los que ya se usaron (sin los "a cobrar")
  const todosProveedores = [...new Map(pagos.filter(p => p.proveedor?.trim() && p.tipo !== TIPO_A_COBRAR).map(p => [normalizr(p.proveedor.trim()), p.proveedor.trim()])).values()].sort((a, b) => a.localeCompare(b, 'es'))
  const cuForm = Math.round(parseMonto(form.costoUnitario) * 100) / 100
  const cuArt = artSel ? parseMonto(artSel.costoUnitario) : 0
  const precioArt = artSel ? parseMonto(artSel.precioUnitario) : 0
  const cambiaCosto = !!artSel && cuForm > 0 && Math.abs(cuForm - cuArt) >= 1
  // Costo promedio: lo que hay en stock a su costo actual + lo que entra a su costo nuevo, dividido el total.
  // (en una edición el stock ya incluye este ingreso, así que solo se ofrece al cargar un pago nuevo)
  // Prenda separada por talle: al cargar mercadería se reparte la cantidad entre los talles (un renglón por talle)
  const tallesSel = artSel && !editando ? (variantesPorPadre(articulos)[artSel.id] || []) : []
  const porTalle = tallesSel.length > 0
  // Aviso: fecha de ingreso anterior al último conteo del artículo → ese ingreso no suma al stock (se supone
  // que ya estaba contado). Pasa cuando se pone la fecha de la factura en vez del día que llegó.
  const [conteosArt, setConteosArt] = useState(null)
  useEffect(() => { if (modalAbierto && form.tipo === 'MERCADERÍA' && conteosArt == null) ultimosConteos().then(setConteosArt).catch(() => setConteosArt({})) }, [modalAbierto, form.tipo, conteosArt])
  const diaAR = f => { const ms = fechaHoraAMsAR(f, '12:00'); return ms ? Math.floor((ms - 3 * 3600000) / 86400000) : null }
  const conteoPosterior = (() => {
    if (form.tipo !== 'MERCADERÍA' || !form.fechaIngreso || !conteosArt) return null
    const dIng = diaAR(form.fechaIngreso); if (dIng == null) return null
    const ids = porTalle ? tallesSel.map(v => v.id) : form.articuloId ? [idCanonico(form.articuloId)] : []
    const cs = ids.map(id => conteosArt[id]).filter(c => c && diaAR(c.fecha) > dIng)
    return cs.length ? cs.reduce((a, b) => (b.ms > a.ms ? b : a)) : null
  })()
  const stockArt = artSel ? Math.max(0, porTalle ? tallesSel.reduce((s, v) => s + (Number(stockMap[v.id]) || 0), 0) : Number(stockMap[artSel.id]) || 0) : 0
  const cantForm = Math.max(0, Number(form.cantidad) || 0)
  const cuPromedio = cambiaCosto && !editando && stockArt > 0 && cantForm > 0 ? Math.round((stockArt * cuArt + cantForm * cuForm) / (stockArt + cantForm)) : null
  // Qué hacer con el costo del artículo: 'promedio' (si se puede) · 'nuevo' · 'no'
  const modoCosto = !cambiaCosto ? 'no' : form.modoCosto === 'promedio' && cuPromedio == null ? 'nuevo' : (form.modoCosto || (cuPromedio != null ? 'promedio' : 'nuevo'))
  const costoArtNuevo = modoCosto === 'promedio' ? cuPromedio : modoCosto === 'nuevo' ? cuForm : null
  const precioNuevoNum = Math.round(parseMonto(form.precioNuevo))
  const precioNuevoOk = !!artSel && form.cambiarPrecio && precioNuevoNum > 0 && precioNuevoNum !== Math.round(precioArt)
  const margen = (precio, costo) => precio > 0 && costo > 0 ? `${Math.round((precio - costo) / precio * 100)}%` : '–'

  // Totales resumen
  const totalPagado = pagos.filter(p => !p.anulado && p.pagado && p.tipo !== TIPO_A_COBRAR).reduce((s, p) => s + p.montoPagado, 0)
  const totalPendiente = pagos.filter(p => !p.anulado && p.tipo !== TIPO_A_COBRAR).reduce((s, p) => s + saldoPago(p), 0)
  // Cuentas con quienes deben algo (A COBRAR): lo que nos deben contra lo que les debemos
  const deudores = [...new Set([DEUDOR_POR_DEFECTO, ...pagos.filter(p => p.tipo === TIPO_A_COBRAR && !p.anulado).map(p => p.proveedor).filter(Boolean)])]
  // Una barra por cuenta: "Mamá", "mami" y "Mitad de cuadra" son la misma (TODO BOCA Mitad de cuadra)
  const cuentas = [...new Map(deudores.map(n => [claveContraparte(n), n])).values()]
    .map(n => ({ nombre: nombreContraparte(n), ...cuentaCon(pagos, n) })).filter(c => c.totalNosDebe > 0)

  const primera = usePrimeraCarga(loading, error)
  if (primera) return <Esqueleto titulo="Pagos" franja />
  if (error) return (
    <div style={S.center}>
      <div style={S.errorText}>{error}</div>
      <button style={S.retryBtn} onClick={cargar}>Reintentar</button>
    </div>
  )

  const acciones = p => (<>
                      {p.reporte && !p.anulado ? (
                        // En un reporte cerrado: para cambiarla hay que reabrir el reporte
                        <button style={S.compraLink} onClick={() => setReporte({ verId: p.reporte })} title="Cerrada en este reporte. Para cambiarla, reabrí el reporte.">🧾 {p.reporte}</button>
                      ) : (
                      <div style={{display:'flex', gap:6}}>
                        {!p.anulado && p.tipo === TIPO_A_COBRAR && saldoPago(p) > 0 && <button style={S.pagarBtn} onClick={() => setCobrar({ modo: 'cobro', renglon: p })} title="Registrar lo que devolvió">Cobrar</button>}
                        {!p.anulado && p.tipo !== TIPO_A_COBRAR && p.tipo !== TIPO_SALDO && !p.pagado && (p.costoTotal || 0) - (p.montoPagado || 0) > 0.5 && (
                          <button style={S.pagarBtn} title={p.tipo === 'MERCADERÍA' || p.compra ? 'Pagar la compra (total o parcial)' : 'Registrar el pago (total o parcial)'}
                            onClick={() => p.tipo === 'MERCADERÍA' || p.compra ? setCompraAbierta(claveCompra(p)) : setPagando(p)}>{(p.montoPagado || 0) > 0 ? 'Pagar resto' : 'Pagar'}</button>
                        )}
                        {!p.anulado && p.tipo !== TIPO_SALDO && <button style={S.editBtn} onClick={() => p.tipo === TIPO_A_COBRAR ? setCobrar({ modo: 'editar', renglon: p }) : abrirEditar(p)}>✏️</button>}
                        {!p.anulado && <button style={S.anularBtn} onClick={() => setConfirmAnular(p)}>Anular</button>}
                      </div>
                      )}
  </>)

  // En el celular los pagos van en renglones que entran enteros (en la tablet y la compu, la tabla)
  const f$ = n => '$' + Math.round(n || 0).toLocaleString('es-AR')
  const lista = cuantos => (
    <ul style={{ listStyle:'none' }}>
      {pagosFiltrados.slice(0, cuantos).map(p => {
        const estado = getEstado(p), falta = (p.costoTotal || 0) - (p.montoPagado || 0)
        const art = articulos.find(a => a.id === p.articuloId)
        const [txt, color] = p.anulado ? ['Anulado', 'var(--muted)'] : estado === 'PENDIENTE_MERCADERIA' ? ['Pagado, falta que llegue', 'var(--info)'] : p.tipo === TIPO_A_COBRAR ? (saldoPago(p) > 0 ? ['Nos deben', 'var(--info)'] : ['Cobrado', 'var(--success)']) : !p.pagado && falta > 0.5 ? [p.montoPagado > 0 ? `Faltan ${f$(falta)}` : 'Falta pagar', 'var(--aviso)'] : ['Pagado', 'var(--success)']
        const abierto = filaAbierta === p.rowNum
        const sub = [p.tipo === 'MERCADERÍA' && p.cantidad ? `${p.cantidad} ${p.cantidad === 1 ? 'unidad' : 'unidades'}` : p.tipo === 'GASTO' ? (p.etiqueta && p.etiqueta !== p.descripcion ? p.etiqueta : 'Gasto') : '', String(p.fechaIngreso || p.fechaPago || '').split('/').slice(0, 2).join('/'), p.proveedor].filter(Boolean).join(', ')
        return (
          <li key={p.rowNum} style={{ borderTop:'1px solid var(--border)' }}>
            <button style={{ ...S.fila, ...(p.anulado ? { opacity:.55 } : {}) }} onClick={() => setFilaAbierta(abierto ? null : p.rowNum)} aria-expanded={abierto}>
              <span style={S.filaFoto}><span aria-hidden="true">{p.tipo === 'MERCADERÍA' ? '🏷' : '🧾'}</span>{art?.foto && <img src={urlLiviana(art.foto, 300)} alt="" loading="lazy" style={S.filaImg} onError={e => e.currentTarget.style.display='none'} />}</span>
              <span style={{ flex:1, minWidth:0 }}><span style={S.filaNombre}>{p.articuloNombre || p.descripcion || p.etiqueta}</span><span style={S.filaSub}>{sub}</span></span>
              <span style={{ textAlign:'right' }}><span style={S.filaMonto}>{f$(p.costoTotal || p.montoPagado)}</span><span style={{ display:'block', fontSize:14, color, whiteSpace:'nowrap' }}>{txt}</span></span>
            </button>
            {abierto && <div style={S.filaAcciones} className="acciones-pago">{(p.tipo === 'MERCADERÍA' || p.compra) && !p.anulado && p.tipo !== TIPO_A_COBRAR && <button style={S.editBtn} onClick={() => setCompraAbierta(claveCompra(p))}>Ver la compra</button>}{acciones(p)}</div>}
          </li>
        )
      })}
    </ul>
  )

  return (
    <div className={clasePagina(loading)} style={S.page}>
      {toast && (
        <div style={{...S.toast, ...(toast.type==='error' ? S.toastError : S.toastSuccess)}}>
          {toast.msg}
        </div>
      )}

      {celular && (
        <div>
          <div style={S.simpleCab}>
            <h1 style={{ fontWeight:600, fontSize:20 }}>Pagos</h1>
            <button style={S.simpleIcono} onClick={cargar} aria-label="Actualizar"><span className="giro">↻</span></button>
          </div>
          <button style={S.cargarBtn} onClick={abrirNuevo}><span>Cargar un pago</span><span aria-hidden="true">➕</span></button>
          <div style={S.simpleAcc}>
            <button style={S.simpleBtn} onClick={() => setEscaneando(true)}>📷 Escanear factura</button>
            <button style={S.simpleBtn} onClick={() => setCobrar({ modo: 'nuevo' })}>Anotar a cobrar</button>
          </div>
          {!verTodo && (<>
            <div style={S.simpleDeuda}>
              <span><span style={{ display:'block', color:'var(--muted)' }}>Falta pagar</span><span style={S.simpleNum}>{f$(totalPendiente)}</span></span>
              <button style={{ ...S.simpleBtn, flex:'none', ...(filtroEstado === 'PENDIENTE_PAGO' ? { background:'var(--accent)', color:'var(--on-accent)' } : {}) }} aria-pressed={filtroEstado === 'PENDIENTE_PAGO'} onClick={() => setFiltroEstado(filtroEstado === 'PENDIENTE_PAGO' ? 'TODOS' : 'PENDIENTE_PAGO')}>Ver qué falta</button>
            </div>
            <div style={S.simpleLista}>
              <h2 style={{ fontWeight:600, fontSize:20, paddingBottom:10 }}>{filtroEstado === 'PENDIENTE_PAGO' ? 'Falta pagar' : 'Últimos pagos'}</h2>
              {pagosFiltrados.length ? lista(cuantos) : <div style={S.emptyText}>No hay nada pendiente.</div>}
              {pagosFiltrados.length > cuantos && <button style={{ ...S.simpleBtn, width:'100%', marginTop:14 }} onClick={() => setCuantos(n => n + 20)}>Mostrar más</button>}
            </div>
          </>)}
          <div style={{ padding:'14px 20px' }}><button style={{ ...S.simpleBtn, width:'100%' }} aria-expanded={verTodo} onClick={() => { setVerTodo(v => !v); setFiltroEstado('TODOS') }}>{verTodo ? 'Volver a lo simple' : 'Ver todo: totales, cuentas, compras y filtros'}</button></div>
        </div>
      )}
      {!celular && <div style={S.header}>
        <div style={S.headerTitle}>Pagos</div>
        <div style={{display:'flex', gap:8, flexWrap:'wrap'}}>
          <button style={S.refreshBtn} onClick={cargar}><span className="giro">↻</span></button>
          <button style={{...S.newBtn, background:'none', border:'1px solid var(--accent)', color:'var(--accent-text)'}} onClick={() => setEscaneando(true)}>📷 Escanear factura</button>
          <button style={{...S.newBtn, background:'none', border:'1px solid var(--accent)', color:'var(--accent-text)'}} onClick={() => setReporte({})} title="Juntar pagos y &quot;a cobrar&quot; de una persona en una hoja, exportarla y, si querés, cerrarlos">🧾 Reporte</button>
          <button style={{...S.newBtn, background:'none', border:'1px solid var(--info)', color:'var(--info)'}} onClick={() => setCobrar({ modo: 'nuevo' })} title="Mercadería o gastos que nos debe Mitad de cuadra (Mamá) u otro">+ A cobrar</button>
          <button style={S.newBtn} onClick={abrirNuevo}>+ Nuevo</button>
        </div>
      </div>}

      {(!celular || verTodo) && presupuesto && presupuesto.estado !== 'verde' && (
        <div style={{ margin: '0 16px 10px', padding: '10px 12px', borderRadius: 6, border: `1px solid ${presupuesto.estado === 'rojo' ? 'var(--mal)' : 'var(--aviso)'}`, background: presupuesto.estado === 'rojo' ? 'color-mix(in srgb, var(--mal) 12%, transparent)' : 'color-mix(in srgb, var(--accent) 6%, transparent)', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontFamily: 'Barlow, sans-serif', color: 'var(--text)' }}>
          <div style={{ flex: 1, minWidth: 220, fontSize: 14 }}>
            {presupuesto.avisos.map((a, i) => <div key={i}>{a.nivel === 'rojo' ? '⛔' : '⚠️'} {a.texto}</div>)}
            <div style={{ color: 'var(--muted)', fontSize: 13, marginTop: 2 }}>Libre para mercadería este mes: ${Math.round(presupuesto.libreEstimado).toLocaleString('es-AR')} · para reponer lo que se espera vender: ${Math.round(presupuesto.paraReponer).toLocaleString('es-AR')}</div>
          </div>
          {onVerPresupuesto && <button style={{ ...S.refreshBtn, width: 'auto', height: 'auto', padding: '6px 12px', fontSize: 14 }} onClick={onVerPresupuesto}>Ver presupuesto</button>}
        </div>
      )}

      {escaneando && (
        <EscanearFactura
          articulos={articulos}
          proveedores={[...new Set(pagos.map(p => p.proveedor).filter(Boolean))]}
          empleado={empleadoFijo || empleado}
          onCerrar={() => setEscaneando(false)}
          onGuardado={async r => {
            setEscaneando(false)
            showToast(`Factura de ${r.proveedor} cargada: ${r.cantidad} ${r.cantidad === 1 ? 'producto' : 'productos'}${r.costosActualizados ? ` · ${r.costosActualizados} costo(s) actualizado(s)` : ''}`, 'success')
            await cargar()
          }}
        />
      )}

      {(!celular || verTodo) && (<>
      {celular && <div style={{ padding:'0 20px 12px' }}><button style={S.simpleBtn} onClick={() => setReporte({})}>🧾 Reporte</button></div>}
      {/* Resumen */}
      <div style={S.resumenRow}>
        <div style={S.resumenCard}>
          <div style={S.resumenValue}>${Math.round(totalPagado).toLocaleString('es-AR')}</div>
          <div style={S.resumenLabel}>Total pagado</div>
        </div>
        <div style={S.resumenCard}>
          <div style={{...S.resumenValue, color:'var(--aviso)'}}>${Math.round(totalPendiente).toLocaleString('es-AR')}</div>
          <div style={S.resumenLabel}>Deuda pendiente</div>
        </div>
      </div>
      <DeudasPorMes pagos={pagos} />
      {cuentas.map(c => {
        const neto = c.totalNosDebe - c.totalLeDebemos
        const f$ = n => '$' + Math.round(n).toLocaleString('es-AR')
        return (
          <div key={c.nombre} style={S.cuenta} aria-label={`Cuenta con ${c.nombre}`}>
            <span style={S.cuentaTitulo}>Cuenta con {c.nombre}</span>
            <span>Nos debe <b style={{ color: 'var(--info)' }}>{f$(c.totalNosDebe)}</b> <span style={S.cuentaSub}>({c.nosDebe.length})</span></span>
            <span>Le debemos <b style={{ color: 'var(--aviso)' }}>{f$(c.totalLeDebemos)}</b> <span style={S.cuentaSub}>({c.leDebemos.length})</span></span>
            <span>Neto: <b style={{ color: neto >= 0 ? 'var(--info)' : 'var(--aviso)' }}>{neto >= 0 ? `nos debe ${f$(neto)}` : `le debemos ${f$(-neto)}`}</b></span>
            <button style={S.compensarBtn} onClick={() => setReporte({ contraparte: c.nombre })}>🧾 Armar reporte</button>
          </div>
        )
      })}

      {/* Referencias de colores */}
      <div style={S.referencias}>
        <div style={S.refTitle}>Referencias</div>
        <div style={S.refGrid}>
          {Object.entries(ESTADO_CONFIG).map(([key, cfg]) => (
            <div key={key} style={S.refItem}>
              <div style={{...S.refDot, background: cfg.color}} />
              <span style={S.refLabel}>{cfg.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Filtros */}
      <div style={S.filtrosRow}>
        <div style={S.searchWrap}>
          <span style={S.searchIcon}>⌕</span>
          <input style={S.searchInput} value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar artículo, proveedor, ID..." />
          {busqueda && <button style={S.clearBtn} onClick={() => setBusqueda('')}>✕</button>}
        </div>
        <div style={S.filtroTabs}>
          {['TODOS', 'COMPLETO', 'PENDIENTE_PAGO', 'PENDIENTE_MERCADERIA', 'GASTO', 'GASTO_PENDIENTE', 'A_COBRAR'].map(f => (
            <button key={f} style={{...S.filtroTab, ...(filtroEstado===f ? S.filtroTabActive : {})}} onClick={() => setFiltroEstado(f)}
              title={f === 'TODOS' ? 'Todos' : ESTADO_CONFIG[f]?.label} aria-label={f === 'TODOS' ? 'Todos' : ESTADO_CONFIG[f]?.label}>
              {f === 'TODOS' ? 'Todos' :
               f === 'COMPLETO' ? '🟢' :
               f === 'PENDIENTE_PAGO' ? '🟡' :
               f === 'PENDIENTE_MERCADERIA' ? '🔵' :
               f === 'GASTO_PENDIENTE' ? <span style={{ display: 'inline-block', width: 16, height: 16, borderRadius: '50%', background: ESTADO_CONFIG.GASTO_PENDIENTE.color, verticalAlign: 'middle' }} /> :
               f === 'A_COBRAR' ? <span style={{ fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, color: ESTADO_CONFIG.A_COBRAR.color }}>A cobrar</span> : '⚪'}
            </button>
          ))}
        </div>
      </div>

      <div style={S.vistaRow}>
        {[['renglones', 'Renglones'], ['compras', `Compras (${compras.length})`], ['meses', '📅 Por mes']].map(([v, l]) => (
          <button key={v} style={{...S.filtroTab, ...(vista === v ? S.filtroTabActive : {})}} onClick={() => setVista(v)} aria-pressed={vista === v}>{l}</button>
        ))}
      </div>

      {vista === 'meses' && <PagosPorMes pagos={pagos} />}

      {vista === 'compras' && (
        <div style={S.tableWrap}>
          {comprasFiltradas.length === 0 ? <div style={S.emptyText}>Sin compras</div> : (
            <table style={S.table}>
              <thead><tr>
                <th style={S.th}></th><th style={S.th}>Compra</th><th style={S.th}>Proveedor</th><th style={S.th}>F. Ingreso</th>
                <th style={S.th}>Productos</th><th style={S.th}>Total</th><th style={S.th}>Pagado</th><th style={S.th}>Falta</th><th style={S.th}></th>
              </tr></thead>
              <tbody>
                {comprasFiltradas.map(c => (
                  <tr key={c.clave} style={S.tr} data-compra={c.compra || c.clave}>
                    <td style={{...S.td, padding:'0 0 0 4px'}}><div style={{width:4, height:36, borderRadius:3, background: c.saldo > 0 ? 'var(--aviso)' : 'var(--success)'}} /></td>
                    <td style={{...S.td, ...S.tdId}}>{c.compra || <span style={{color:'var(--muted)'}}>sin número</span>}{c.comprobante && <div style={{fontSize:13, color:'var(--muted)'}}>Nº {c.comprobante}</div>}</td>
                    <td style={S.td}>{c.proveedor || '—'}</td>
                    <td style={S.td}>{c.fechaIngreso || '—'}</td>
                    <td style={{...S.td, ...S.tdNombre}}><div style={{display:'flex', alignItems:'center', gap:6}}>{c.renglones.filter(r => r.articuloId).slice(0, 3).map((r, k) => <FotoArticulo key={k} id={r.articuloId} nombre={r.articuloNombre} tam={44} />)}<span style={{marginLeft:4}}>{textoRenglones(c)} · <span style={{color:'var(--muted)'}}>{c.renglones.slice(0, 3).map(r => r.articuloNombre || r.descripcion).join(', ')}{c.renglones.length > 3 ? '…' : ''}</span></span></div></td>
                    <td style={S.td}>${Math.round(c.total).toLocaleString('es-AR')}</td>
                    <td style={{...S.td, color:'var(--success)'}}>${Math.round(c.pagado).toLocaleString('es-AR')}</td>
                    <td style={{...S.td, fontWeight:700, color: c.saldo > 0 ? 'var(--aviso)' : 'var(--muted)'}}>{c.saldo > 0 ? `$${Math.round(c.saldo).toLocaleString('es-AR')}` : '✓'}</td>
                    <td style={S.td}><button style={c.saldo > 0 ? S.pagarBtn : {...S.editBtn, color:'var(--text)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, padding:'5px 12px'}} onClick={() => setCompraAbierta(c.clave)}>{c.saldo > 0 ? 'Pagar' : 'Ver'}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Tabla */}
      {vista === 'renglones' && <div style={S.tableWrap}>
        {pagosFiltrados.length === 0 ? (
          <div style={S.emptyText}>Sin registros</div>
        ) : celular ? (<>{lista(cuantos)}{pagosFiltrados.length > cuantos && <button style={{ ...S.simpleBtn, width:'100%', marginTop:14 }} onClick={() => setCuantos(n => n + 20)}>Mostrar más</button>}</>) : (
          <table style={S.table}>
            <thead>
              <tr>
                <th style={S.th}></th>
                {thOrden('idPago')}
                {thOrden('compra')}
                {thOrden('tipo')}
                {thOrden('nombre')}
                {thOrden('fechaIngreso')}
                {thOrden('fechaPago')}
                {thOrden('cantidad')}
                {thOrden('costoTotal')}
                {thOrden('montoPagado')}
                {thOrden('proveedor')}
                {thOrden('empleado')}
                {thOrden('modificado')}
                <th style={S.th}></th>
              </tr>
            </thead>
            <tbody>
              {pagosFiltrados.map(p => {
                const estado = getEstado(p)
                const cfg = ESTADO_CONFIG[estado]
                const art = articulos.find(a => a.id === p.articuloId)
                return (
                  <tr key={p.rowNum} style={{...S.tr, ...(p.anulado ? S.trAnulado : {})}}>
                    <td style={{...S.td, padding:'0 0 0 4px'}}>
                      <div style={{width:4, height:36, borderRadius:3, background: cfg.color}} />
                    </td>
                    <td style={{...S.td, ...S.tdId}}>{p.idPago}</td>
                    <td style={{...S.td, whiteSpace:'nowrap'}}>
                      {p.tipo === TIPO_A_COBRAR
                        ? (p.compra ? <button style={S.compraLink} onClick={() => setBusqueda(p.compra)} title="Ver los productos de esta tanda">{p.compra}</button> : <span style={{color:'var(--muted)'}}>—</span>)
                        : (p.tipo === 'MERCADERÍA' || p.compra) && !p.anulado
                        ? <button style={S.compraLink} onClick={() => setCompraAbierta(claveCompra(p))} title="Ver la compra">{p.compra || 'ver compra'}</button>
                        : <span style={{color:'var(--muted)'}}>—</span>}
                      {p.comprobante && <div style={{fontSize:13, color:'var(--muted)'}}>Nº {p.comprobante}</div>}
                    </td>
                    <td style={S.td}>
                      <span style={{...S.badge, background: cfg.bg, color: cfg.color}}>
                        {p.tipo === 'MERCADERÍA' ? 'Merc.' : p.tipo === TIPO_A_COBRAR ? 'Cobrar' : p.tipo === TIPO_SALDO ? 'Saldo' : 'Gasto'}
                      </span>
                    </td>
                    <td style={{...S.td, ...S.tdNombre}}>
                      <div style={{display:'flex', alignItems:'center', gap:8}}>
                        {p.articuloId && <FotoArticulo src={art?.foto} id={p.articuloId} nombre={p.articuloNombre} tam={44} />}
                        <span>{p.articuloNombre || p.descripcion}{p.ediciones && <span style={{ marginLeft: 6, fontSize:13, color: 'var(--accent-text)', cursor: 'help' }} title={p.ediciones.split(' | ').join('\n')} aria-label={`Corregido: ${p.ediciones}`}>✎{p.ediciones.split(' | ').length}</span>}{p.tipo === 'GASTO' && p.etiqueta && <span style={{ display: 'block', fontSize:13, color: 'var(--muted)' }}>{p.etiqueta}{p.correspondeA ? ` · ${nombreMesGasto(p.correspondeA)}` : ''}</span>}</span>
                      </div>
                    </td>
                    <td style={S.td}>{p.fechaIngreso || <span style={{color:'var(--muted)'}}>—</span>}</td>
                    <td style={S.td}>{p.fechaPago || <span style={{color:'var(--muted)'}}>—</span>}</td>
                    <td style={{...S.td, textAlign:'center'}}>{p.cantidad || '—'}</td>
                    <td style={S.td}>${(p.costoTotal||0).toLocaleString('es-AR')}</td>
                    <td style={{...S.td, fontWeight:700, color:'var(--accent-text)'}}>${(p.montoPagado||0).toLocaleString('es-AR')}</td>
                    <td style={{...S.td, color:'var(--muted)'}}>{p.proveedor}</td>
                    <td style={{...S.td, color:'var(--muted)'}}>{p.empleado}</td>
                    <td style={{...S.td, color:'var(--muted)', whiteSpace:'nowrap', fontSize:13}} title={p.modificado ? `Modificado ${p.modificado}` : 'Fecha de carga (según el ID)'}>
                      {p.modificado ? p.modificado.replace(/^(\d{1,2}\/\d{1,2})\/\d{4}\s+(\d{1,2}:\d{2}).*$/, '$1 $2') : (p.modificadoMs ? new Date(p.modificadoMs - 3 * 3600000).toISOString().slice(0, 10).split('-').reverse().slice(0, 2).join('/') : '—')}
                    </td>
                    <td style={S.td}>
                      {acciones(p)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>}
      </>)}

      {cobrar && (
        <CobrarModal modo={cobrar.modo} renglon={cobrar.renglon} articulos={articulos} deudores={deudores}
          empleado={empleadoFijo || empleado} onCerrar={() => setCobrar(null)}
          onGuardado={async msg => { setCobrar(null); showToast(msg, 'success', 5000); await cargar() }} />
      )}
      {reporte && (
        <ReporteCuenta pagos={pagos} articulos={articulos} empleado={empleadoFijo || empleado} contraparteInicial={reporte.contraparte || ''} verId={reporte.verId || ''}
          onCerrar={() => setReporte(null)} onCambio={() => cargar({ silencioso: true })} />
      )}
      {separando && (
        <TallesArticulo padre={separando} articulos={articulos} stockMap={stockMap} empleado={empleadoFijo || empleado} sinConteo
          onCerrar={() => setSeparando(null)}
          onListo={async msg => { setSeparando(null); setForm(f => ({ ...f, cantidad: '0', cantTalles: {} })); if (msg) showToast(`${msg} · ahora cargá la cantidad de cada talle`, 'success', 6000); await cargar({ silencioso: true }) }} />
      )}
      {pagando && (
        <PagarModal pago={pagando} empleado={empleadoFijo || empleado} onCerrar={() => setPagando(null)}
          onCambio={async msg => { showToast(msg, 'success', 5000); setPagando(null); await cargar() }} />
      )}
      {compraAbierta && compraDe(compraAbierta) && (
        <CompraModal compra={compraDe(compraAbierta)} empleado={empleadoFijo || empleado}
          onCerrar={() => setCompraAbierta(null)}
          onCambio={async msg => { showToast(msg, 'success'); setCompraAbierta(null); await cargar() }}
          onSumarGasto={c => { setCompraAbierta(null); abrirGastoDeCompra(c) }} />
      )}

      {/* Modal */}
      {modalAbierto && (
        <div style={S.overlay} onClick={() => !saving && setModalAbierto(false)}>
          <div style={S.modal} onClick={e => e.stopPropagation()}>
            <div style={S.modalHeader}>
              <div style={S.modalTitle}>{editando ? 'Editar pago' : 'Nuevo pago'}</div>
              <button style={S.closeBtn} onClick={() => setModalAbierto(false)}>✕</button>
            </div>

            <div style={S.formScroll}>

              {/* Tipo */}
              <div style={S.fieldGroup}>
                <label style={S.label}>Tipo</label>
                <div style={S.tipoBtns}>
                  {['MERCADERÍA', 'GASTO'].map(t => (
                    <button key={t} style={{...S.tipoBtn, ...(form.tipo===t ? S.tipoBtnActive : {})}} onClick={() => setForm(f => ({...f, tipo:t, compraSel: t === 'GASTO' ? (f.compraSel === 'NUEVA' ? '' : f.compraSel) : (f.compraSel || (editando ? '' : 'NUEVA'))}))}>
                      {t === 'MERCADERÍA' ? '📦 Mercadería' : '💸 Gasto'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Artículo (solo MERCADERÍA) */}
              {form.tipo === 'MERCADERÍA' && (
                <div style={S.fieldGroup}>
                  <label style={S.label}>Artículo *</label>
                  {form.articuloId ? (
                    <div style={S.artSeleccionado}>
                      <FotoArticulo src={form.articuloFoto} />
                      <div style={{flex:1}}>
                        <div style={{fontFamily:'Barlow, sans-serif', fontSize:15, color:'var(--text)'}}>{form.articuloNombre}</div>
                        <div style={{fontFamily:'Barlow Condensed, sans-serif', fontSize:13, color:'var(--muted)'}}>{form.articuloId}</div>
                      </div>
                      <button style={S.cambiarBtn} onClick={() => setForm(f => ({...f, articuloId:'', articuloNombre:'', articuloFoto:''}))}>Cambiar</button>
                    </div>
                  ) : (
                    <div style={{position:'relative'}}>
                      <div style={S.artSearchWrap}>
                        <input style={S.artSearchInput} value={artBusqueda} onChange={e => setArtBusqueda(e.target.value)} onFocus={() => setArticulosMostrar(true)} onBlur={() => setTimeout(() => setArticulosMostrar(false), 200)} placeholder="Buscar artículo..." />
                        <button style={S.artScanBtn} onClick={() => setScannerAbierto(true)} title="Escanear código">
                          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3 5v14"/><path d="M6 5v14"/><path d="M9 5v14"/><path d="M12 5v14"/>
                            <path d="M15 5v14"/><path d="M18 5v14"/><path d="M21 5v14"/>
                            <rect x="1" y="3" width="22" height="18" rx="2" strokeWidth="1.5"/>
                          </svg>
                        </button>
                      </div>
                      {articulosFiltrados.length > 0 && (
                        <div style={S.artDropdown}>
                          {articulosFiltrados.map(a => (
                            <button key={a.id} style={S.artDropdownItem} onClick={() => seleccionarArticulo(a)}>
                              <FotoArticulo src={a.foto} />
                              <div>
                                <div style={{fontFamily:'Barlow, sans-serif', fontSize:14, color:'var(--text)'}}>{a.nombre}</div>
                                <div style={{fontFamily:'Barlow Condensed, sans-serif', fontSize:13, color:'var(--muted)'}}>{a.id}</div>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Servicios del negocio (LOCAL.serviciosGasto): cuadro por fila y servicio */}
              {form.tipo === 'GASTO' && !editando && SERV_G && (
                <div style={S.fieldGroup}>
                  <button type="button" style={{ ...S.compraOpcion, ...(modoServ ? S.compraOpcionActiva : {}) }} onClick={() => setForm(f => ({ ...f, modoServicios: !f.modoServicios, ...(!f.modoServicios && !f.fechaPago ? { fechaPago: hoy() } : {}) }))}>
                    🧾 {modoServ ? 'Cargando servicios (AySA, Edesur, Metrogas, ABL) · tocá para cargar otro gasto' : 'Cargar servicios (AySA, Edesur, Metrogas, ABL)'}
                  </button>
                </div>
              )}
              {modoServ && (
                <div style={S.fieldGroup}>
                  <label style={S.label}>De qué mes son</label>
                  <input style={S.input} type="month" value={form.mesServG || mesAnteriorInput()} onChange={e => setForm(f => ({ ...f, mesServG: e.target.value }))} aria-label="Mes de los servicios" />
                  <label style={{ ...S.label, marginTop: 8 }}>Importes pagados <span style={{ fontWeight: 400 }}>(solo los que pagaste; cada uno queda como un gasto pagado)</span></label>
                  <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 6 }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontFamily: 'Barlow, sans-serif' }}>
                      <thead><tr><th style={S.servGTh}></th>{SERV_G.servicios.map(sv => <th key={sv} style={S.servGTh}>{sv}</th>)}</tr></thead>
                      <tbody>
                        {SERV_G.filas.map(fl => (
                          <tr key={fl.nombre}>
                            <td style={{ ...S.servGTd, textAlign: 'left', color: 'var(--text)', whiteSpace: 'nowrap' }}>{fl.nombre}<div style={{ fontSize:13, color: 'var(--muted)' }}>{fl.etiqueta}</div></td>
                            {SERV_G.servicios.map(sv => {
                              const k = `${fl.nombre}|${sv}`
                              return <td key={sv} style={S.servGTd}><input style={{ ...S.input, textAlign: 'right', padding: '8px 6px', ...(parseMonto(form.servG?.[k]) > 0 ? { borderColor: 'var(--info)' } : {}) }} inputMode="decimal" placeholder="–" aria-label={`${sv} ${fl.nombre}`}
                                value={form.servG?.[k] || ''} onChange={e => { const v = e.target.value; setForm(f => ({ ...f, servG: { ...(f.servG || {}), [k]: v } })) }} /></td>
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div style={{ fontFamily: 'Barlow, sans-serif', fontSize:13, color: 'var(--muted)', marginTop: 6 }}>
                    {cargadosServG.length ? `${cargadosServG.length} servicio${cargadosServG.length > 1 ? 's' : ''} · total $${Math.round(cargadosServG.reduce((t, x) => t + x.monto, 0)).toLocaleString('es-AR')} · ` : ''}Se guardan como pagados en la fecha de pago de abajo.
                  </div>
                </div>
              )}

              {/* Descripción (solo GASTO) */}
              {form.tipo === 'GASTO' && !modoServ && (
                <div style={S.fieldGroup}>
                  <label style={S.label}>Descripción *</label>
                  <input style={S.input} value={form.descripcion} onChange={e => { const d = e.target.value; setForm(f => ({ ...f, descripcion: d, ...(f.etiquetaTocada ? {} : { etiqueta: sugerirEtiqueta(d) }) })) }} placeholder="Alquiler, panadería, etc." />
                </div>
              )}
              {form.tipo === 'GASTO' && !modoServ && (
                <div style={S.fieldGroup}>
                  <label style={S.label}>Etiqueta *</label>
                  {GRUPOS_GASTO.map(g => (
                    <div key={g.grupo} style={{ marginBottom: 6 }}>
                      <div style={{ fontFamily: 'Barlow, sans-serif', fontSize:13, color: 'var(--muted)', margin: '2px 0 4px' }}>{g.grupo}</div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {g.etiquetas.map(e => (
                          <button key={e} type="button" onClick={() => setForm(f => ({ ...f, etiqueta: e, etiquetaTocada: true,
                            // La descripción se completa con la etiqueta si está vacía o si era la etiqueta anterior (no pisa lo que escribiste)
                            ...(!String(f.descripcion || '').trim() || f.descripcion === f.etiqueta ? { descripcion: e } : {}) }))}
                            style={{ ...S.tipoBtn, flex: '0 0 auto', padding: '6px 10px', fontSize: 13, ...(form.etiqueta === e ? S.tipoBtnActive : {}) }}>{e}</button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {form.tipo === 'GASTO' && !modoServ && (
                <div style={S.fieldGroup}>
                  <label style={S.label}>Corresponde a (mes)</label>
                  <select style={S.input} value={form.correspondeA || sugerirMes(form.descripcion, form.fechaPago || hoy(), form.etiqueta)} onChange={e => setForm(f => ({ ...f, correspondeA: e.target.value }))}>
                    {[...new Set([...(form.correspondeA ? [form.correspondeA] : []), ...mesesParaElegir()])].map(k => <option key={k} value={k}>{nombreMesGasto(k)}</option>)}
                  </select>
                  <div style={{ fontFamily: 'Barlow, sans-serif', fontSize:13, color: 'var(--muted)', marginTop: 4 }}>Ej.: el sueldo de octubre pagado en noviembre va en octubre.</div>
                </div>
              )}

              {/* Fechas */}
              <div style={S.fieldRow}>
                {form.tipo === 'MERCADERÍA' && (
                  <div style={S.fieldGroup}>
                    <label style={S.label}>Fecha ingreso mercadería</label>
                    <input
                      style={S.inputDate}
                      type="date"
                      value={toInputDate(form.fechaIngreso)}
                      onChange={e => setForm(f => ({...f, fechaIngreso: fromInputDate(e.target.value)}))}
                    />
                    {form.fechaIngreso
                      ? <button type="button" style={S.hoyBtn} onClick={() => setForm(f => ({ ...f, fechaIngreso: '' }))}>✕ Dejar en blanco (todavía no llegó)</button>
                      : <div style={S.notaFecha}>En blanco: la mercadería todavía no llegó (no suma stock).</div>}
                    {conteoPosterior && (
                      <div style={S.avisoConteo} role="alert">
                        ⚠ Este artículo se contó el <b>{conteoPosterior.fecha}</b>{conteoPosterior.empleado ? ` (${conteoPosterior.empleado} contó ${conteoPosterior.cantidad})` : ` (contaron ${conteoPosterior.cantidad})`}. Con fecha de ingreso <b>{form.fechaIngreso}</b>, este ingreso <b>no se va a sumar al stock</b>: se supone que ya estaba contado.
                        {' '}Si la mercadería llegó después del conteo, poné el día que llegó.
                        <button type="button" style={S.hoyBtn} onClick={() => setForm(f => ({ ...f, fechaIngreso: hoy() }))}>Llegó hoy: usar la fecha de hoy</button>
                      </div>
                    )}
                  </div>
                )}
                <div style={S.fieldGroup}>
                  <label style={S.label}>Fecha pago</label>
                  <input
                    style={S.inputDate}
                    type="date"
                    value={toInputDate(form.fechaPago)}
                    onChange={e => setForm(f => ({...f, fechaPago: fromInputDate(e.target.value)}))}
                  />
                  {form.fechaPago
                    ? <button type="button" style={S.hoyBtn} onClick={() => setForm(f => ({ ...f, fechaPago: '' }))}>✕ Dejar en blanco</button>
                    : <div style={S.notaFecha}>En blanco: todavía no se pagó.</div>}
                </div>
              </div>

              {/* Cantidad y costo (solo MERCADERÍA) */}
              {form.tipo === 'MERCADERÍA' && (
                <div style={S.fieldRow}>
                  {porTalle ? (
                  <div style={S.fieldGroup}>
                    <label style={S.label}>CANTIDAD POR TALLE · total {form.cantidad || 0}</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {tallesSel.map(v => (
                        <label key={v.id} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, color: 'var(--text)' }}>
                          {talleDe(v.id)}
                          <input style={{ ...S.qtyInput, width: 54, border: '1px solid var(--border)', borderRadius: 6 }} type="text" inputMode="numeric" aria-label={`Talle ${talleDe(v.id)}`}
                            value={form.cantTalles?.[v.id] || ''} placeholder="0"
                            onChange={e => setForm(f => { const ct = { ...(f.cantTalles || {}), [v.id]: e.target.value.replace(/\D/g, '') }; return { ...f, cantTalles: ct, cantidad: String(Object.values(ct).reduce((s, x) => s + (Number(x) || 0), 0)) } })} />
                        </label>
                      ))}
                    </div>
                  </div>
                  ) : (
                  <div style={S.fieldGroup}>
                    <label style={S.label}>Cantidad</label>
                    {artSel && !editando && /camiset|remera|chomba|buzo|campera|short|pantal|musculosa|conjunto|talle/i.test(artSel.nombre || '') && (
                      <button type="button" style={{ background: 'none', border: 'none', padding: 0, margin: '0 0 6px', color: 'var(--accent-text)', textDecoration: 'underline', cursor: 'pointer', fontSize: 13, textAlign: 'left' }}
                        onClick={() => setSeparando(artSel)}>👕 ¿Va por talle? Separar por talle</button>
                    )}
                    <div style={S.qtyWrap}>
                      <button style={S.qtyBtn} onClick={() => setForm(f => ({...f, cantidad: String(Math.max(1, Number(f.cantidad)-1))}))}>−</button>
                      <input style={S.qtyInput} type="text" inputMode="numeric" value={form.cantidad} onChange={e => setForm(f => ({...f, cantidad: e.target.value}))} />
                      <button style={S.qtyBtn} onClick={() => setForm(f => ({...f, cantidad: String(Number(f.cantidad)+1)}))}>+</button>
                    </div>
                  </div>
                  )}
                  <div style={S.fieldGroup}>
                    <label style={S.label}>Costo unitario</label>
                    <input style={S.input} type="text" inputMode="numeric" value={form.costoUnitario} onChange={e => setForm(f => ({...f, costoUnitario: e.target.value}))} />
                  </div>
                </div>
              )}

              {/* Costo total calculado */}
              {form.tipo === 'MERCADERÍA' && costoTotal > 0 && (
                <div style={S.costoTotalWrap}>
                  <span style={{fontFamily:'Barlow Condensed, sans-serif', fontSize:14, color:'var(--muted)'}}>Costo total</span>
                  <span style={{fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:22, color:'var(--accent-text)'}}>
                    ${costoTotal.toLocaleString('es-AR')}
                  </span>
                </div>
              )}

              {/* Costo y precio del artículo */}
              {artSel && cuForm > 0 && (
                <div style={S.artCostoBox} aria-label="Costo y precio del artículo">
                  {cambiaCosto && (
                    <div role="radiogroup" aria-label="Costo del artículo" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: 13, color: 'var(--muted)' }}>Costo del artículo (hoy ${Math.round(cuArt).toLocaleString('es-AR')})</div>
                      {cuPromedio != null && (
                        <label style={S.checkLabel}>
                          <input type="radio" name="modoCosto" checked={modoCosto === 'promedio'} onChange={() => setForm(f => ({ ...f, modoCosto: 'promedio' }))} />
                          <span>Costo promedio: <b>${cuPromedio.toLocaleString('es-AR')}</b> <span style={{ color: 'var(--muted)', fontSize:13 }}>({stockArt} en stock a ${Math.round(cuArt).toLocaleString('es-AR')} + {cantForm} a ${cuForm.toLocaleString('es-AR')})</span></span>
                        </label>
                      )}
                      <label style={S.checkLabel}>
                        <input type="radio" name="modoCosto" checked={modoCosto === 'nuevo'} onChange={() => setForm(f => ({ ...f, modoCosto: 'nuevo' }))} />
                        <span>Pasar a <b>${cuForm.toLocaleString('es-AR')}</b> (el de esta compra)</span>
                      </label>
                      <label style={S.checkLabel}>
                        <input type="radio" name="modoCosto" checked={modoCosto === 'no'} onChange={() => setForm(f => ({ ...f, modoCosto: 'no' }))} />
                        <span>Dejarlo en ${Math.round(cuArt).toLocaleString('es-AR')}</span>
                      </label>
                    </div>
                  )}
                  <div style={S.precioLinea}>
                    <span>Precio de venta <b>${Math.round(precioArt).toLocaleString('es-AR')}</b> · margen {cambiaCosto && costoArtNuevo != null ? <>{margen(precioArt, cuArt)} → <b style={{color: costoArtNuevo > cuArt ? 'var(--aviso)' : 'var(--success)'}}>{margen(precioArt, costoArtNuevo)}</b></> : <b>{margen(precioArt, cambiaCosto ? cuArt : cuForm)}</b>}</span>
                    {!form.cambiarPrecio && <button style={S.linkBtn} onClick={() => setForm(f => ({...f, cambiarPrecio: true, precioNuevo: String(Math.round(precioArt))}))}>Cambiar precio</button>}
                  </div>
                  {form.cambiarPrecio && (
                    <div style={{display:'flex', alignItems:'center', gap:10, flexWrap:'wrap'}}>
                      <input style={{...S.input, width:150, flex:'0 0 auto'}} inputMode="numeric" value={form.precioNuevo} onChange={e => setForm(f => ({...f, precioNuevo: e.target.value}))} aria-label="Nuevo precio de venta" />
                      <span style={{fontFamily:'Barlow, sans-serif', fontSize:13, color:'var(--muted)'}}>margen con este precio: <b style={{color:'var(--text)'}}>{margen(precioNuevoNum, cuForm)}</b>{precioNuevoOk ? ' · se avisa a las tablets' : ''}</span>
                      <button style={S.linkBtn} onClick={() => setForm(f => ({...f, cambiarPrecio: false, precioNuevo: ''}))}>No cambiar</button>
                    </div>
                  )}
                </div>
              )}

              {/* Gasto de una compra (flete, envío…): suma al total de esa compra */}
              {form.tipo === 'GASTO' && !modoServ && (
                <div style={S.fieldGroup}>
                  <label style={S.label}>¿Es parte de una compra?</label>
                  <div style={S.compraOpciones}>
                    <button style={{...S.compraOpcion, ...(!form.compraSel ? S.compraOpcionActiva : {})}} onClick={() => setForm(f => ({...f, compraSel: ''}))}>No, es un gasto suelto</button>
                    {comprasRecientes.map(c => (
                      <button key={c.compra} style={{...S.compraOpcion, ...(form.compraSel === c.compra ? S.compraOpcionActiva : {})}} onClick={() => setForm(f => ({...f, compraSel: c.compra, comprobante: c.comprobante || f.comprobante, cantidad: '1'}))}>
                        <b>{c.compra}</b> · {c.proveedor || 'sin proveedor'} · {c.fechaIngreso || '—'}
                        <span style={{color:'var(--muted)'}}> · {textoRenglones(c)} · ${Math.round(c.total).toLocaleString('es-AR')}</span>
                      </button>
                    ))}
                  </div>
                  <label style={{...S.label, marginTop:6}}>Importe del gasto *</label>
                  <input style={S.input} inputMode="numeric" value={form.costoUnitario} onChange={e => setForm(f => ({...f, costoUnitario: e.target.value, cantidad: '1'}))} placeholder="Ej: 15000" aria-label="Importe del gasto" />
                  <div style={{fontFamily:'Barlow, sans-serif', fontSize:13, color:'var(--muted)'}}>
                    {form.compraSel
                      ? <>Es lo que cuesta el flete o gasto. Se suma al total de la compra {form.compraSel} y cuenta en lo comprado del mes. </>
                      : <>Es lo que cuesta el gasto. </>}
                    Si ya lo pagaste, tocá "= Importe (ya lo pagué)" en Monto pagado; si no, dejá Monto pagado en 0 y queda como deuda hasta que lo pagues.
                  </div>
                </div>
              )}

              {/* Monto pagado y pagado */}
              <div style={{ ...S.fieldRow, ...(modoServ ? { display: 'none' } : {}) }}>
                <div style={S.fieldGroup}>
                  <label style={S.label}>Monto pagado {form.tipo === 'GASTO' && <span style={{fontWeight:400}}>(lo que ya pagaste)</span>}</label>
                  <input style={S.input} type="text" inputMode="numeric" value={form.montoPagado} onChange={e => setForm(f => ({...f, montoPagado: e.target.value}))} />
                  {form.tipo === 'MERCADERÍA' && costoTotal > 0 && (
                    <button style={S.hoyBtn} onClick={() => setForm(f => ({...f, montoPagado: String(costoTotal), pagado: true}))}>= Costo total</button>
                  )}
                  {form.tipo === 'GASTO' && parseMonto(form.costoUnitario) > 0 && (
                    <button style={S.hoyBtn} onClick={() => setForm(f => ({...f, montoPagado: String(parseMonto(f.costoUnitario)), pagado: true, fechaPago: f.fechaPago || hoy()}))}>= Importe (ya lo pagué)</button>
                  )}
                </div>
                <div style={S.fieldGroup}>
                  <label style={S.label}>¿Pagado?</label>
                  <div style={S.tipoBtns}>
                    <button style={{...S.tipoBtn, ...(form.pagado ? S.tipoBtnActive : {})}} onClick={() => setForm(f => ({...f, pagado: true, fechaPago: f.fechaPago || hoy(), montoPagado: parseMonto(f.montoPagado) > 0 ? f.montoPagado : String(montoTotalForm || f.montoPagado)}))}>✓ Sí</button>
                    <button style={{...S.tipoBtn, ...(!form.pagado ? S.tipoBtnActive : {})}} onClick={() => setForm(f => ({...f, pagado: false}))}>✗ No</button>
                  </div>
                </div>
              </div>

              {/* Proveedor */}
              <div style={{ ...S.fieldGroup, ...(modoServ ? { display: 'none' } : {}) }}>
                <label style={S.label}>Proveedor</label>
                <input style={S.input} value={form.proveedor} onChange={e => setForm(f => ({...f, proveedor: e.target.value}))} placeholder="Nombre del proveedor..." list="pagos-proveedores" autoComplete="off" />
                <datalist id="pagos-proveedores">{todosProveedores.map(n => <option key={n} value={n} />)}</datalist>
                {(() => {
                  const ant = form.tipo === 'MERCADERÍA' ? proveedoresDe(form.articuloId) : []
                  if (!ant.length) return null
                  return (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginTop: 6 }}>
                      <span style={{ fontFamily: 'Barlow, sans-serif', fontSize:13, color: 'var(--muted)' }}>Ya se compró a:</span>
                      {ant.slice(0, 6).map(n => (
                        <button key={n} type="button" style={{ ...S.provChip, ...(normalizr(n) === normalizr(form.proveedor.trim()) ? S.provChipOn : {}) }} onClick={() => setForm(f => ({ ...f, proveedor: n }))}>{n}</button>
                      ))}
                    </div>
                  )
                })()}
              </div>

              {/* Código que usa el proveedor para este producto (queda asociado a nuestro código) */}
              {form.tipo === 'MERCADERÍA' && (() => {
                const conocido = form.articuloId ? codigoDelProveedor(form.articuloId, form.proveedor) : ''
                return (
                  <div style={S.fieldGroup}>
                    <label style={S.label}>Código del proveedor <span style={{fontWeight:400}}>(opcional)</span></label>
                    <input style={S.input} value={form.codigoProveedor} onChange={e => setForm(f => ({...f, codigoProveedor: e.target.value}))}
                      placeholder={conocido ? `Ya asociado: ${conocido}` : 'El código del producto en la factura o etiqueta del proveedor'} aria-label="Código del proveedor" />
                    <div style={{fontFamily:'Barlow, sans-serif', fontSize:13, color:'var(--muted)'}}>
                      {form.codigoProveedor.trim() && !form.proveedor.trim()
                        ? 'Poné el proveedor para que el código quede asociado al artículo.'
                        : `Queda asociado a ${form.articuloId || 'el artículo'}: se puede buscar o escanear con cualquiera de los dos códigos.`}
                    </div>
                  </div>
                )
              })()}

              {/* Compra (solo MERCADERÍA): agrupa los productos que vinieron juntos */}
              {form.tipo === 'MERCADERÍA' && (
                <div style={S.fieldGroup}>
                  <label style={S.label}>Compra</label>
                  <div style={S.compraOpciones}>
                    <button style={{...S.compraOpcion, ...(form.compraSel === 'NUEVA' ? S.compraOpcionActiva : {})}} onClick={() => elegirCompra(null)}>
                      ➕ {editando ? 'Pasar a una compra nueva' : 'Compra nueva'}
                    </button>
                    {editando && !editando.compra && (
                      <button style={{...S.compraOpcion, ...(form.compraSel === '' ? S.compraOpcionActiva : {})}} onClick={() => setForm(f => ({...f, compraSel: ''}))}>Sin número (como estaba)</button>
                    )}
                    {comprasParaSumar.map(c => (
                      <button key={c.compra} style={{...S.compraOpcion, ...(form.compraSel === c.compra ? S.compraOpcionActiva : {})}} onClick={() => elegirCompra(c)}>
                        <b>{c.compra}</b> · {c.proveedor || 'sin proveedor'} · {c.fechaIngreso || '—'}
                        <span style={{color:'var(--muted)'}}> · {textoRenglones(c)} · ${Math.round(c.total).toLocaleString('es-AR')}</span>
                      </button>
                    ))}
                    {editando?.compra && !comprasParaSumar.some(c => c.compra === editando.compra) && (
                      <button style={{...S.compraOpcion, ...(form.compraSel === editando.compra ? S.compraOpcionActiva : {})}} onClick={() => setForm(f => ({...f, compraSel: editando.compra}))}><b>{editando.compra}</b> (la actual)</button>
                    )}
                  </div>
                  <div style={{fontFamily:'Barlow, sans-serif', fontSize:13, color:'var(--muted)'}}>
                    {form.compraSel === 'NUEVA' ? 'Se crea un número de compra nuevo. Si este producto vino con otros ya cargados, elegí esa compra.' : form.compraSel ? `Se suma a la compra ${form.compraSel}.` : 'Queda agrupado por proveedor y fecha, como las compras viejas.'}
                  </div>
                  <label style={{...S.label, marginTop:6}}>Nº de factura o remito</label>
                  <input style={S.input} value={form.comprobante} onChange={e => setForm(f => ({...f, comprobante: e.target.value}))} placeholder="Opcional (ej. 0003-00012345)" />
                </div>
              )}

              {/* Empleado */}
              <div style={S.fieldGroup}>
                <label style={S.label}>Empleado</label>
                <div style={S.empBtns}>
                  {empleadoFijo ? (
                    <div style={{...S.empBtn, ...S.empBtnActive, gridColumn:'span 4'}}>{empleadoFijo}</div>
                  ) : usuarios.filter(u => u.nombre !== 'Tablet').map(u => (
                    <button key={u.id} style={{...S.empBtn, ...(form.empleado===u.nombre ? S.empBtnActive : {})}} onClick={() => setForm(f => ({...f, empleado: u.nombre}))}>
                      {u.nombre}
                    </button>
                  ))}
                </div>
              </div>

            </div>

            {editando && (editando.tipo === 'GASTO' || form.tipo === 'GASTO') && (
              <div style={{ padding: '0 24px' }}>
                <MotivoCorreccion valor={motivoCorr} onChange={setMotivoCorr} editor={empleadoFijo || empleado} anteriores={editando.ediciones} />
              </div>
            )}
            <div style={S.modalFooter}>
              <button style={S.cancelBtn} onClick={() => setModalAbierto(false)} disabled={saving}>Cancelar</button>
              {!editando && form.tipo === 'MERCADERÍA' && (
                <button style={{...S.cancelBtn, color:'var(--accent-text)', borderColor:'var(--accent)', opacity: saving ? 0.6 : 1}} onClick={() => guardar(true)} disabled={saving} title="Guarda y deja listo para otro producto de la misma compra">
                  Guardar y sumar otro
                </button>
              )}
              <button style={{...S.saveBtn, opacity: saving ? 0.6 : 1}} onClick={() => guardar()} disabled={saving}>
                {saving ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm anular */}
      {confirmAnular && (
        <div style={S.overlay} onClick={() => !anulando && setConfirmAnular(null)}>
          <div style={S.confirmBox} onClick={e => e.stopPropagation()}>
            <div style={S.confirmTitle}>¿Anular pago?</div>
            {confirmAnular.articuloId && <div style={{display:'flex', justifyContent:'center', margin:'8px 0'}}><FotoArticulo id={confirmAnular.articuloId} tam={72} /></div>}
            <div style={S.confirmSub}>
              <strong style={{color:'var(--accent-text)'}}>{confirmAnular.idPago}</strong><br/>
              {confirmAnular.articuloNombre || confirmAnular.descripcion}
            </div>
            <div style={{display:'flex', gap:10, marginTop:20}}>
              <button style={S.confirmCancel} onClick={() => setConfirmAnular(null)} disabled={anulando}>Cancelar</button>
              <button style={S.confirmOk} onClick={confirmarAnulacion} disabled={anulando}>
                {anulando ? 'Anulando...' : 'Sí, anular'}
              </button>
            </div>
          </div>
        </div>
      )}
      {scannerAbierto && (
        <BarcodeScanner
          onDetected={handleScan}
          onClose={() => setScannerAbierto(false)}
        />
      )}
    </div>
  )
}

const S = {
  simpleCab: { display:'flex', alignItems:'center', justifyContent:'space-between', padding:'8px 20px' },
  simpleIcono: { width:44, height:44, marginRight:-10, background:'none', border:'none', color:'var(--text)', fontSize:24, cursor:'pointer' },
  cargarBtn: { width:'100%', minHeight:84, padding:'0 20px', display:'flex', alignItems:'center', justifyContent:'space-between', background:'var(--oro)', border:'none', color:'var(--on-accent)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:32, cursor:'pointer' },
  simpleAcc: { display:'flex', gap:8, padding:'14px 20px' },
  simpleBtn: { flex:1, minHeight:48, padding:'0 14px', background:'var(--surface2)', border:'none', borderRadius:6, color:'var(--text)', fontFamily:'Barlow, sans-serif', fontWeight:500, fontSize:16, cursor:'pointer' },
  simpleDeuda: { display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, padding:'6px 20px 18px', fontSize:16 },
  simpleNum: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:40, lineHeight:1 },
  simpleLista: { background:'var(--surface)', padding:'16px 20px' },
  fila: { width:'100%', display:'flex', alignItems:'center', gap:12, padding:'12px 0', background:'none', border:'none', color:'var(--text)', textAlign:'left', fontFamily:'Barlow, sans-serif', cursor:'pointer' },
  filaFoto: { position:'relative', width:56, height:56, flexShrink:0, borderRadius:6, overflow:'hidden', background:'var(--surface2)', color:'var(--info)', fontSize:22, display:'flex', alignItems:'center', justifyContent:'center' },
  filaImg: { position:'absolute', inset:0, width:'100%', height:'100%', objectFit:'cover' },
  filaNombre: { display:'block', fontWeight:500, fontSize:16, lineHeight:1.3 },
  filaSub: { display:'block', fontSize:14, color:'var(--muted)' },
  filaMonto: { display:'block', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:22, lineHeight:1.1 },
  filaAcciones: { display:'flex', flexWrap:'wrap', gap:8, padding:'0 0 14px 68px' },
  avisoConteo: { marginTop: 6, background: 'color-mix(in srgb, var(--aviso) 12%, transparent)', border: '1px solid var(--aviso)', borderRadius: 6, padding: '8px 10px', fontFamily: 'Barlow, sans-serif', fontSize: 13, color: 'var(--text)', lineHeight: 1.45, maxWidth: 420 },
  cuenta: { margin: '0 20px 10px', padding: '10px 14px', background: 'var(--surface)', border: '1px solid var(--info)', borderRadius: 6, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 18px', fontFamily: 'Barlow, sans-serif', fontSize: 15, color: 'var(--text)', flexShrink: 0 },
  cuentaTitulo: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight:700, fontSize: 14, color: 'var(--info)' },
  cuentaSub: { fontSize:13, color: 'var(--muted)' },
  compensarBtn: { marginLeft: 'auto', padding: '7px 14px', background: 'rgba(45,212,191,0.15)', border: '1px solid var(--info)', borderRadius: 6, color: 'var(--info)', fontFamily: 'Barlow Condensed, sans-serif', fontWeight:700, fontSize: 15, cursor: 'pointer' },
  page: { display:'flex', flexDirection:'column', height:'100%', overflowY:'auto', position:'relative' },
  center: { display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', height:'100%', gap:12 },
  loadingText: { fontFamily:'Barlow Condensed, sans-serif', fontSize:22, color:'var(--muted)' },
  errorText: { fontFamily:'Barlow, sans-serif', fontSize:16, color:'var(--mal)', textAlign:'center' },
  retryBtn: { background:'var(--surface)', border:'1px solid transparent', borderRadius:6, color:'var(--text)', fontFamily:'Barlow, sans-serif', fontSize:15, padding:'10px 24px', cursor:'pointer' },
  toast: { position:'fixed', top:16, left:'50%', transform:'translateX(-50%)', zIndex:400, padding:'12px 28px', borderRadius:6, fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:18, maxWidth:'92vw', width:'max-content', textAlign:'center', boxSizing:'border-box', boxShadow:'0 4px 20px rgba(0,0,0,0.5)' },
  toastSuccess: { background:'var(--success)', color:'var(--on-accent)' },
  toastError: { background:'var(--mal)', color:'var(--on-accent)' },
  header: { flexWrap:'wrap', rowGap:10, columnGap:10, display:'flex', alignItems:'center', justifyContent:'space-between', padding:'16px 20px 12px', borderBottom:'none', flexShrink:0 },
  headerTitle: { fontFamily:'Barlow, sans-serif', fontWeight:600, fontSize:20, color:'var(--accent-text)' },
  refreshBtn: { background:'var(--surface)', border:'1px solid transparent', borderRadius:6, color:'var(--text)', fontSize:22, width:40, height:40, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center' },
  newBtn: { whiteSpace:'nowrap', background:'var(--accent)', border:'none', borderRadius:6, color:'var(--on-accent)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:15, padding:'0 16px', height:40, cursor:'pointer' },
  resumenRow: { display:'grid', gridTemplateColumns:'1fr 1fr', gap:12, padding:'14px 20px 10px' },
  resumenCard: { background:'var(--surface)', borderRadius:6, padding:'12px 16px', border:'1px solid transparent' },
  resumenValue: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:28, color:'var(--accent-text)' },
  resumenLabel: { fontFamily:'Barlow, sans-serif', fontSize:13, color:'var(--muted)', marginTop:2 },
  referencias: { margin:'0 20px 10px', background:'var(--surface)', borderRadius:6, border:'1px solid transparent', padding:'10px 14px' },
  refTitle: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, color:'var(--muted)', marginBottom:8 },
  refGrid: { display:'flex', flexWrap:'wrap', gap:'6px 16px' },
  refItem: { display:'flex', alignItems:'center', gap:6 },
  refDot: { width:10, height:10, borderRadius:'50%', flexShrink:0 },
  refLabel: { fontFamily:'Barlow, sans-serif', fontSize:13, color:'var(--muted)' },
  filtrosRow: { display:'flex', alignItems:'center', gap:10, padding:'0 20px 8px', flexWrap:'wrap' },
  searchWrap: { display:'flex', alignItems:'center', flex:1, minWidth:180, background:'var(--surface)', border:'1px solid transparent', borderRadius:6, padding:'0 12px' },
  searchIcon: { fontSize:18, color:'var(--muted)' },
  searchInput: { flex:1, background:'none', border:'none', outline:'none', color:'var(--text)', fontFamily:'Barlow, sans-serif', fontSize:15, padding:'8px 6px' },
  clearBtn: { background:'none', border:'none', color:'var(--muted)', cursor:'pointer', fontSize:14 },
  filtroTabs: { display:'flex', gap:4 },
  filtroTab: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, padding:'7px 12px', background:'var(--surface)', border:'1px solid transparent', borderRadius:6, color:'var(--muted)', cursor:'pointer' },
  filtroTabActive: { background:'color-mix(in srgb, var(--accent) 7%, transparent)', border:'1px solid var(--accent)', color:'var(--accent-text)' },
  tableWrap: { flex:'1 0 auto', overflowX:'auto', padding:'0 20px 20px' },
  table: { width:'100%', borderCollapse:'collapse' },
  th: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, color:'var(--muted)', padding:'8px 10px', borderBottom:'1px solid var(--border)', textAlign:'left', background:'var(--surface)', position:'sticky', top:0, zIndex:1, whiteSpace:'nowrap' },
  thOrden: { cursor:'pointer', userSelect:'none' },
  artCostoBox: { display:'flex', flexDirection:'column', gap:8, padding:'10px 12px', border:'1px dashed var(--border)', borderRadius:6 },
  checkLabel: { display:'flex', alignItems:'center', gap:8, fontFamily:'Barlow, sans-serif', fontSize:14, color:'var(--text)', cursor:'pointer' },
  precioLinea: { display:'flex', alignItems:'center', justifyContent:'space-between', gap:10, flexWrap:'wrap', fontFamily:'Barlow, sans-serif', fontSize:14, color:'var(--muted)' },
  linkBtn: { background:'none', border:'none', padding:0, color:'var(--accent-text)', fontFamily:'Barlow, sans-serif', fontSize:13, cursor:'pointer', textDecoration:'underline' },
  vistaRow: { display:'flex', gap:6, padding:'0 20px 8px' },
  compraLink: { background:'none', border:'none', padding:0, color:'var(--accent-text)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:14, cursor:'pointer', textDecoration:'underline', textUnderlineOffset:2 },
  pagarBtn: { background:'var(--accent)', border:'none', borderRadius:6, color:'var(--on-accent)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:14, padding:'6px 14px', cursor:'pointer' },
  compraOpciones: { display:'flex', flexDirection:'column', gap:6 },
  compraOpcion: { textAlign:'left', background:'var(--surface2)', border:'1px solid transparent', borderRadius:6, color:'var(--text)', fontFamily:'Barlow, sans-serif', fontSize:14, padding:'9px 12px', cursor:'pointer' },
  compraOpcionActiva: { border:'1px solid var(--accent)', background:'color-mix(in srgb, var(--accent) 6%, transparent)' },
  td: { fontFamily:'Barlow, sans-serif', fontSize:13, color:'var(--text)', padding:'8px 10px', borderBottom:'1px solid var(--border)', verticalAlign:'middle' },
  tdId: { fontFamily:'Barlow Condensed, sans-serif', fontSize:13, color:'var(--muted)', whiteSpace:'nowrap' },
  tdNombre: { maxWidth:200 },
  badge: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, padding:'2px 7px', borderRadius:3 },
  miniThumb: { width:28, height:28, objectFit:'cover', borderRadius:3, flexShrink:0, border:'1px solid var(--border)' },
  tr: {},
  trAnulado: { opacity:0.4 },
  editBtn: { background:'none', border:'1px solid var(--border)', borderRadius:6, fontSize:14, padding:'3px 7px', cursor:'pointer' },
  anularBtn: { background:'none', border:'1px solid color-mix(in srgb, var(--mal) 40%, transparent)', borderRadius:6, color:'color-mix(in srgb, var(--mal) 80%, transparent)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, padding:'3px 8px', cursor:'pointer' },
  emptyText: { fontFamily:'Barlow, sans-serif', color:'var(--muted)', textAlign:'center', padding:40, fontSize:16 },
  servGTh: { padding: '6px', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, color: 'var(--muted)', borderBottom: '1px solid var(--border)', fontSize: 14 },
  servGTd: { padding: '4px', borderBottom: '1px solid var(--border)', fontSize: 14 },
  overlay: { position:'fixed', inset:0, background:'var(--overlay)', display:'flex', alignItems:'flex-end', justifyContent:'center', zIndex:300 },
  modal: { background:'var(--surface)', borderRadius:'6px 6px 0 0', width:'100%', maxWidth:580, maxHeight:'90vh', display:'flex', flexDirection:'column', overflow:'hidden' },
  modalHeader: { display:'flex', justifyContent:'space-between', alignItems:'center', padding:'20px 24px 14px', borderBottom:'1px solid var(--border)', flexShrink:0 },
  modalTitle: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:22, color:'var(--accent-text)' },
  closeBtn: { background:'none', border:'none', color:'var(--muted)', fontSize:20, cursor:'pointer' },
  formScroll: { flex:1, overflowY:'auto', padding:'16px 24px', display:'flex', flexDirection:'column', gap:14 },
  fieldGroup: { display:'flex', flexDirection:'column', gap:6 },
  fieldRow: { display:'grid', gridTemplateColumns:'minmax(0,1fr) minmax(0,1fr)', gap:12 },
  label: { fontFamily:'Barlow Condensed, sans-serif', fontSize:13, color:'var(--accent-text)', fontWeight:700 },
  input: { background:'var(--surface2)', border:'1px solid transparent', borderRadius:6, color:'var(--text)', fontFamily:'Barlow, sans-serif', fontSize:16, padding:'10px 12px', outline:'none', minWidth:0, width:'100%', boxSizing:'border-box' },
  inputDate: { background:'var(--surface2)', border:'1px solid transparent', borderRadius:6, color:'var(--text)', fontFamily:'Barlow, sans-serif', fontSize:16, padding:'10px 12px', outline:'none', colorScheme:'dark' },
  tipoBtns: { display:'flex', gap:8 },
  tipoBtn: { flex:1, padding:'10px', background:'var(--surface2)', border:'1px solid transparent', borderRadius:6, color:'var(--muted)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:15, cursor:'pointer' },
  tipoBtnActive: { background:'color-mix(in srgb, var(--accent) 7%, transparent)', border:'1px solid var(--accent)', color:'var(--accent-text)' },
  notaFecha: { fontFamily: 'Barlow, sans-serif', fontSize:13, color: 'var(--muted)', marginTop: 4 },
  provChip: { padding: '5px 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: 'Barlow, sans-serif', fontSize: 13, cursor: 'pointer' },
  provChipOn: { border: '1px solid var(--accent)', color: 'var(--accent-text)', fontWeight: 700 },
  hoyBtn: { background:'none', border:'none', color:'var(--muted)', fontFamily:'Barlow Condensed, sans-serif', fontSize:13, cursor:'pointer', textAlign:'left', padding:'2px 0', textDecoration:'underline' },
  artSeleccionado: { display:'flex', alignItems:'center', gap:10, background:'var(--surface2)', border:'1px solid var(--accent)', borderRadius:6, padding:'10px 12px' },
  artFoto: { width:40, height:40, objectFit:'cover', borderRadius:6, flexShrink:0 },
  cambiarBtn: { background:'none', border:'1px solid var(--border)', borderRadius:6, color:'var(--muted)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, padding:'4px 10px', cursor:'pointer' },
  artSearchWrap: { display:'flex', alignItems:'stretch', background:'var(--surface2)', border:'1px solid transparent', borderRadius:6, overflow:'hidden' },
  artSearchInput: { flex:1, background:'none', border:'none', outline:'none', color:'var(--text)', fontFamily:'Barlow, sans-serif', fontSize:16, padding:'10px 12px' },
  artScanBtn: { background:'none', border:'none', borderLeft:'1px solid var(--border)', color:'var(--accent-text)', cursor:'pointer', padding:'0 14px', display:'flex', alignItems:'center', justifyContent:'center' },
  artDropdown: { position:'absolute', top:'100%', left:0, right:0, background:'var(--surface)', border:'1px solid transparent', borderRadius:6, zIndex:10, maxHeight:280, overflowY:'auto', boxShadow:'0 8px 24px rgba(0,0,0,0.4)' },
  artDropdownItem: { width:'100%', display:'flex', alignItems:'center', gap:10, padding:'10px 14px', background:'none', border:'none', borderBottom:'1px solid var(--border)', cursor:'pointer', textAlign:'left', color:'var(--text)' },
  artDropdownFoto: { width:52, height:52, objectFit:'cover', borderRadius:6, flexShrink:0 },
  qtyWrap: { display:'flex', alignItems:'center', gap:8 },
  qtyBtn: { width:40, height:40, background:'var(--border)', border:'none', borderRadius:6, color:'var(--text)', fontSize:20, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', fontWeight:700, flexShrink:0 },
  qtyInput: { flex:1, background:'var(--surface2)', border:'1px solid transparent', borderRadius:6, color:'var(--text)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:20, padding:'8px 12px', outline:'none', textAlign:'center', minWidth:0, width:'100%' },
  costoTotalWrap: { display:'flex', justifyContent:'space-between', alignItems:'center', background:'var(--surface2)', borderRadius:6, padding:'10px 14px', border:'1px solid transparent' },
  empBtns: { display:'grid', gridTemplateColumns:'repeat(4, 1fr)', gap:6 },
  empBtn: { padding:'8px 6px', background:'var(--surface2)', border:'1px solid transparent', borderRadius:6, cursor:'pointer', color:'var(--muted)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:14, textAlign:'center' },
  empBtnActive: { background:'color-mix(in srgb, var(--accent) 7%, transparent)', border:'1px solid var(--accent)', color:'var(--accent-text)' },
  modalFooter: { display:'flex', gap:10, padding:'14px 24px', borderTop:'1px solid var(--border)', flexShrink:0 },
  cancelBtn: { flex:1, padding:'13px', background:'none', border:'1px solid var(--border)', borderRadius:6, color:'var(--muted)', fontFamily:'Barlow, sans-serif', fontSize:15, cursor:'pointer' },
  saveBtn: { flex:2, padding:'13px', background:'var(--accent)', border:'none', borderRadius:6, color:'var(--on-accent)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:17, cursor:'pointer' },
  confirmBox: { background:'var(--surface)', border:'1px solid var(--mal)', borderRadius:6, padding:28, width:320, textAlign:'center', margin:'auto' },
  confirmTitle: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:22, color:'var(--mal)', marginBottom:10 },
  confirmSub: { fontFamily:'Barlow, sans-serif', fontSize:14, color:'var(--muted)', lineHeight:1.6 },
  confirmCancel: { flex:1, padding:'11px', background:'none', border:'1px solid var(--border)', borderRadius:6, color:'var(--muted)', fontFamily:'Barlow, sans-serif', fontSize:14, cursor:'pointer' },
  confirmOk: { flex:1, padding:'11px', background:'var(--mal)', border:'none', borderRadius:6, color:'var(--on-accent)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:15, cursor:'pointer' },
}
