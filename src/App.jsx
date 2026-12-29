// src/App.jsx
import { aModelo } from './lib/talles.js'
import { etiquetaPresupuesto } from './lib/presupuesto.js'
import { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react'
import NuevaVenta from './pages/NuevaVenta.jsx'
import VentasDelDia from './pages/VentasDelDia.jsx'
import VenderSimple from './pages/VenderSimple.jsx'
import HoySimple from './pages/HoySimple.jsx'
import { LOCAL, TEMA, cssVariablesTema } from './config/local.js'
import FicharTablet from './components/FicharTablet.jsx'
import AvisoPrecios, { totalCambios, resumenCambios } from './components/AvisoPrecios.jsx'
import { vencimientosPendientes, recibeVencimientos, textoVencimiento } from './lib/vencimientos.js'
import { productosPorAgotarse, ultimoIngresoPorArticulo, cruzarDecisiones, hoyDia as hoyDiaAR } from './lib/alertasStock.js'
import { getDiasConStock, getDecisionesStock, registrarDecisionStock, cerrarDecisionesStock, reactivarArticulosStock, inactivarArticulosStock, getIngresos } from './api/sheets.js'
import AvisosStock from './components/AvisosStock.jsx'
import CambiarCodigo from './components/CambiarCodigo.jsx'
import { codigoCoincide, codigoGuardadoCifrado, cifrarCodigo, estaCifrado } from './lib/codigos.js'
import { BotonModoPartido, BarraModoPartido } from './components/ModoPartido.jsx'
import { escucharCola, procesarCola } from './lib/colaVentas.js'
import { calcularMasVendidos } from './lib/masVendidos.js'
import { prepararGuardadoVentas, getModoPartido, setModoPartido, setModoPartidoLog, getHistoricoVentas, guardarCodigosUsuarios, getPromos, getAlias, getArticulos, cargarCodigosProveedor, getUsuarios, registrarLog, calcularStockTodos, leerArticulosVistos, guardarArticulosVistos, getTutoriales, leerTutorialesVistos, guardarTutorialesVistos, getConfig, getPagos, leerPagosVistos, guardarPagosVistos, leerPagosPropios, limpiarPagosPropios, firmaPago, leerReenvioPendiente, guardarReenvioPendiente, borrarReenvioPendiente, reenvioYaAplicado, marcarReenvioAplicado } from './api/sheets.js'
import { datoVisto, calcularCambiosArticulos, vistoDespues, unirCambios, detalleLogCambios, calcularCambiosPagos } from './lib/novedades.js'
import { tocaRevisar, CLAVES_REPOSICION, REPOSICION_DEFAULT, puedeVerReposicion } from './lib/reposicion.js'
import { CSS_TEMA, Esqueleto } from './tema/tema.jsx'
// Las solapas que no son Vender ni Hoy se bajan aparte (la app abre más rápido). Unos segundos
// después de abrir se precargan en segundo plano, así al tocarlas ya están.
const CARGAS = {
  LogVentas: () => import('./pages/LogVentas.jsx'),
  Estadisticas: () => import('./pages/Estadisticas.jsx'),
  Articulos: () => import('./pages/Articulos.jsx'),
  Ingresos: () => import('./pages/Ingresos.jsx'),
  Pagos: () => import('./pages/Pagos.jsx'),
  MisPagos: () => import('./pages/MisPagos.jsx'),
  CargaHistorica: () => import('./pages/CargaHistorica.jsx'),
  PlataPorPersona: () => import('./pages/PlataPorPersona.jsx'),
  Presupuesto: () => import('./pages/Presupuesto.jsx'),
  Regalias: () => import('./pages/Regalias.jsx'),
  Rotacion: () => import('./pages/Rotacion.jsx'),
  GastosCaja: () => import('./pages/GastosCaja.jsx'),
  Tutoriales: () => import('./pages/Tutoriales.jsx'),
  Conteo: () => import('./pages/Conteo.jsx'),
  Fichadas: () => import('./pages/Fichadas.jsx'),
  Asistencia: () => import('./pages/Asistencia.jsx'),
  Administracion: () => import('./pages/Administracion.jsx'),
  Promos: () => import('./pages/Promos.jsx'),
  CobrosMP: () => import('./pages/CobrosMP.jsx'),
  Reposicion: () => import('./pages/Reposicion.jsx'),
  Rentabilidad: () => import('./pages/Rentabilidad.jsx'),
}
const LogVentas = lazy(CARGAS.LogVentas)
const Estadisticas = lazy(CARGAS.Estadisticas)
const Articulos = lazy(CARGAS.Articulos)
const Ingresos = lazy(CARGAS.Ingresos)
const Pagos = lazy(CARGAS.Pagos)
const MisPagos = lazy(CARGAS.MisPagos)
const CargaHistorica = lazy(CARGAS.CargaHistorica)
const PlataPorPersona = lazy(CARGAS.PlataPorPersona)
const Presupuesto = lazy(CARGAS.Presupuesto)
const Regalias = lazy(CARGAS.Regalias)
const Rotacion = lazy(CARGAS.Rotacion)
const GastosCaja = lazy(CARGAS.GastosCaja)
const Tutoriales = lazy(CARGAS.Tutoriales)
const Conteo = lazy(CARGAS.Conteo)
const Fichadas = lazy(CARGAS.Fichadas)
const Asistencia = lazy(CARGAS.Asistencia)
const Administracion = lazy(CARGAS.Administracion)
const Promos = lazy(CARGAS.Promos)
const CobrosMP = lazy(CARGAS.CobrosMP)
const Reposicion = lazy(CARGAS.Reposicion)
const Rentabilidad = lazy(CARGAS.Rentabilidad)
const precargarSolapas = () => Object.values(CARGAS).forEach(f => f().catch(() => {}))
const CargandoSolapa = () => <Esqueleto />


// Aviso de cambios en artículos (precios, productos nuevos, activados / desactivados): cada dispositivo
// guarda los artículos que ya vio y la app vuelve a leer ARTICULOS cada INTERVALO_PRECIOS (y al volver
// a la pestaña). Si algo cambió, se actualiza
// sin recargar la página y se avisa: en la tablet (perfiles Caja) con el recuadro por encima de todo,
// hasta tocar "Entendido"; a los Admin, con un aviso chico arriba que abre el detalle si lo tocan.
// Los cambios guardados desde este mismo dispositivo se marcan como vistos (no avisan a quien los hizo).
const INTERVALO_PRECIOS = 90 * 1000
const firmaArticulos = arts => arts.map(a => `${a.id}|${a.precioUnitario}|${a.costoUnitario}|${a.nombre}|${a.foto}|${a.grupo || ""}`).join('\n')

// Nombre y color de la pestaña del navegador según el local
if (typeof document !== 'undefined') {
  document.title = LOCAL.nombre
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', TEMA.metaColor)
}

// Barra inferior: solapas de uso diario. El resto de las solapas de Admin va en el menú "Más".
const TABS_POR_TIPO = {
  Admin: [{ id:'venta', label:'Vender', icon:'🛒' }, { id:'hoy', label:'Hoy', icon:'📊' }, { id:'caja', label:'Gastos', icon:'💵' }, { id:'log', label:'Historial', icon:'📋' }, { id:'arts', label:'Artículos', icon:'🏷' }],
  Caja:  [{ id:'venta', label:'Vender', icon:'🛒' }, { id:'hoy', label:'Hoy', icon:'📊' }, { id:'caja', label:'Gastos', icon:'💵' }, { id:'conteo', label:'Conteo', icon:'🔢' }, { id:'arts', label:'Artículos', icon:'🏷' }, { id:'asis', label:'Asistencia', icon:'🗓' }, { id:'tutos', label:'Tutoriales', icon:'📘' }],
}
// Solapas del menú "Más" (solo Admin). Para agregar una nueva, sumala acá y renderizala abajo con esAdmin.
const TABS_MAS_ADMIN = [
  { id:'stats', label:'Estadísticas', icon:'📈', desc:'Ventas por día y por mes' },
  { id:'rota', label:'Rotación', icon:'🔄', desc:'Más vendidos y reposición' },
  { id:'repo', label:'Reposición', icon:'🚚', desc:'Qué pedir, por urgencia o por proveedor' },
  { id:'rent', label:'Rentabilidad', icon:'💰', desc:'Margen real y GMROI por artículo' },
  { id:'promos', label:'Promos', icon:'🏷️', desc:'Armar promos y ver si funcionan' },
  { id:'ing', label:'Ingresos', icon:'📥', desc:'Mercadería que entró' },
  { id:'pagos', label:'Pagos', icon:'💳', desc:'Pagos a proveedores y gastos' },
  { id:'conteo', label:'Conteo y stock', icon:'🔢', desc:'Contar, bajas y diferencias' },
  { id:'tutos', label:'Tutoriales', icon:'📘', desc:'Instructivos para el equipo' },
  { id:'asis', label:'Asistencia', icon:'🗓', desc:'Tardes, francos y fichadas faltantes' },
  { id:'fich', label:'Fichadas', icon:'⏱', desc:'Tablet y celulares para fichar' },
  { id:'admin', label:'Administración', icon:'🔒', desc:'Cierre de mes, regalías, cuentas y ahorros' },
  { id:'mp', label:'Mercado Pago', icon:'💙', desc:'Cobros del Point y QR, y control contra las ventas' },
]

// Grupos del menú "Más": solo cambian cómo se llega. Cada solapa sigue siendo la misma pantalla, con sus
// cuentas y sus permisos; arriba aparece una fila para pasar de una a otra dentro del grupo.
// 'plata:…' son las vistas de la solapa Plata. Una solapa que no esté en ningún grupo sale suelta en el menú.
const GRUPOS_MAS = [
  { id:'g_ventas', label:'Ventas', icon:'📈', tabs:['stats', 'rent', 'promos'] },
  { id:'g_merca', label:'Mercadería', icon:'🚚', tabs:['repo', 'rota', 'ing', 'conteo'] },
  { id:'g_pagos', label:'Pagos', icon:'💳', tabs:['pagos', 'mp', 'mios', 'hist'] },
  { id:'g_plata', label:'Plata', icon:'💰', tabs:['plata:persona', 'plata:presupuesto', 'plata:regalias', 'admin'] },
  { id:'g_equipo', label:'Equipo', icon:'👥', tabs:['asis', 'fich', 'tutos'] },
]
const LABEL_CORTO = { conteo:'Conteo', hist:'Histórica' }   // en la fila de arriba, para que entren en el teléfono
// Arma el menú con las solapas que ese usuario puede ver: [{ id, label, icon, items }] y las sueltas al final
function agruparMas(tabs) {
  const usadas = new Set()
  const grupos = GRUPOS_MAS.map(g => {
    const items = g.tabs.map(id => tabs.find(t => t.id === id)).filter(Boolean)
    items.forEach(t => usadas.add(t.id))
    return { ...g, items }
  }).filter(g => g.items.length)
  return [...grupos.map(g => g.items.length === 1 ? { ...g.items[0], items: g.items } : g), ...tabs.filter(t => !usadas.has(t.id)).map(t => ({ ...t, items: [t] }))]
}

// Fila de arriba para moverse dentro de un grupo
// Aviso del encabezado: un ícono con la cantidad (el detalle se abre al tocarlo)
function AvisoIcono({ icono, cantidad, fuerte, texto, label, onClick }) {
  return (
    <button className="aviso-icono" style={{ ...S.avisoIcono, ...(fuerte ? S.avisoFuerte : {}) }} onClick={onClick} aria-label={label} title={label}>
      <span aria-hidden="true" style={{ fontSize:22, lineHeight:1 }}>{icono}</span>
      <span className="aviso-texto">{texto}</span>
      {(cantidad === '!' || cantidad > 0) && <span style={{ ...S.avisoCant, ...(fuerte ? S.avisoCantFuerte : {}) }}>{cantidad}</span>}
    </button>
  )
}

function FilaGrupo({ items, activa, onElegir, aviso }) {
  return (
    <div style={S.filaGrupo} role="tablist">
      {items.map(t => (
        <button key={t.id} role="tab" aria-selected={activa === t.id} style={{ ...S.tabGrupo, ...(activa === t.id ? S.tabGrupoOn : {}) }} onClick={() => onElegir(t.id)}>{LABEL_CORTO[t.id] || t.label}{aviso?.[t.id] || ''}</button>
      ))}
    </div>
  )
}

// Solapas según el local (src/config/local.js). Sin configuración: las de siempre.
const TODAS_LAS_TABS = [...TABS_POR_TIPO.Admin, ...TABS_POR_TIPO.Caja, ...TABS_MAS_ADMIN]
  .filter((t, i, arr) => arr.findIndex(x => x.id === t.id) === i)
const tabsPorIds = ids => (ids || []).map(id => TODAS_LAS_TABS.find(t => t.id === id)).filter(Boolean)
function tabsDelLocal(tipoKey) {
  if (!LOCAL.solapas) return TABS_POR_TIPO[tipoKey] || TABS_POR_TIPO['Caja']
  return tabsPorIds(LOCAL.solapas[tipoKey] || LOCAL.solapas.Caja)
}
function tabsMasDelLocal(esAdmin) {
  if (!esAdmin) return []
  return (LOCAL.solapas ? tabsPorIds(LOCAL.solapas.mas) : TABS_MAS_ADMIN).filter(t => t.id !== 'mp' || LOCAL.planillaMP)
}

function MenuMas({ grupos, tabActual, onElegir, onCerrar }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onCerrar() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCerrar])
  return (
    <div style={M.overlay} onClick={onCerrar}>
      <div style={M.sheet} onClick={e => e.stopPropagation()} role="dialog" aria-label="Más secciones">
        <div style={M.cab}>
          <div style={M.title}>Más secciones</div>
          <button style={M.cerrar} onClick={onCerrar} aria-label="Cerrar">✕</button>
        </div>
        <div style={M.grid}>
          {grupos.map(g => (
            <button key={g.id} style={{ ...M.item, ...(g.items.some(t => t.id === tabActual) ? M.itemActivo : {}) }} onClick={() => onElegir(g)}>
              <span style={M.icon}>{g.icon}</span>
              <span style={{ minWidth:0 }}>
                <span style={M.label}>{g.label}</span>
                <span style={M.desc}>{g.items.length > 1 ? g.items.map(t => t.label).join(' · ') : g.desc}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

const M = {
  overlay: { position:'fixed', inset:0, background:'var(--overlay)', zIndex:400, display:'flex', alignItems:'flex-end', justifyContent:'center' },
  // maxHeight + scroll: si no entran todas las secciones (pantallas bajas o zoom), se puede bajar dentro del menú
  sheet: { width:'100%', maxWidth:900, maxHeight:'80dvh', overflowY:'auto', overscrollBehavior:'contain', background:'var(--surface)', borderRadius:'6px 6px 0 0', padding:'10px 20px calc(16px + env(safe-area-inset-bottom))' },
  cab: { flexWrap:'wrap', rowGap:10, columnGap:10, display:'flex', alignItems:'center', justifyContent:'space-between', position:'sticky', top:-10, margin:'-10px 0 0', padding:'8px 0', background:'var(--surface)', zIndex:1 },
  cerrar: { width:44, height:44, border:'none', background:'none', color:'var(--text)', fontSize:22, cursor:'pointer' },
  title: { fontFamily:'Barlow, sans-serif', fontWeight:600, fontSize:20, color:'var(--text)' },
  grid: { display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(300px, 1fr))', columnGap:28 },
  item: { display:'flex', alignItems:'center', gap:16, minHeight:68, padding:'8px 0', background:'none', borderWidth:'1px 0 0', borderStyle:'solid', borderColor:'var(--border)', cursor:'pointer', textAlign:'left' },
  itemActivo: { color:'var(--text)' },
  icon: { fontSize:26, lineHeight:1, color:'var(--text)', flexShrink:0 },
  label: { display:'block', fontFamily:'Barlow, sans-serif', fontWeight:600, fontSize:18, color:'var(--text)' },
  desc: { display:'block', fontFamily:'Barlow, sans-serif', fontSize:14, color:'var(--muted)', lineHeight:1.3 },
}

function PinModal({ onConfirm, onCancel, usuario }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState(false)
  const [shake, setShake] = useState(false)
  const codigoEsperado = String(usuario?.codigo || '').trim()

  function presionar(digit) { if (pin.length >= 6) return; setPin(p => p + digit); setError(false) }
  function borrar() { setPin(p => p.slice(0, -1)); setError(false) }
  // El código de la planilla puede estar cifrado (src/lib/codigos.js) o todavía escrito tal cual
  async function confirmar() {
    const ok = codigoEsperado && await codigoCoincide(usuario, pin).catch(() => false)
    if (ok) { onConfirm() }
    else { setError(true); setShake(true); setPin(''); setTimeout(() => setShake(false), 500) }
  }
  function handleKey(e) {
    if (e.key >= '0' && e.key <= '9') presionar(e.key)
    else if (e.key === 'Backspace') borrar()
    else if (e.key === 'Enter') confirmar()
    else if (e.key === 'Escape') onCancel()
  }
  useEffect(() => { window.addEventListener('keydown', handleKey); return () => window.removeEventListener('keydown', handleKey) }, [pin])

  return (
    <div style={P.overlay} onClick={onCancel}>
      <div style={{...P.box, ...(shake ? {transform:'translateX(6px)'} : {})}} onClick={e => e.stopPropagation()}>
        <div style={P.title}>Código de acceso</div>
        <div style={P.subtitle}>{usuario?.nombre} · ingresá tu código</div>
        <div style={P.dots}>{[0,1,2,3,4,5].map(i => <div key={i} style={{...P.dot, ...(i < pin.length ? P.dotFilled : {}), ...(error ? P.dotError : {})}} />)}</div>
        {error && <div style={P.errorMsg}>Código incorrecto</div>}
        <div style={P.grid}>
          {['1','2','3','4','5','6','7','8','9','','0','⌫'].map((k, i) => (
            <button key={i} style={{...P.key, ...(k==='' ? P.keyEmpty : {}), ...(k==='⌫' ? P.keyDel : {})}}
              onClick={() => { if (k==='⌫') borrar(); else if (k!=='') presionar(k) }} disabled={k===''}>
              {k}
            </button>
          ))}
        </div>
        <div style={{display:'flex', gap:10, width:'100%'}}>
          <button style={P.cancelBtn} onClick={onCancel}>Cancelar</button>
          <button style={{...P.confirmBtn, opacity: pin.length===0 ? 0.5 : 1}} onClick={confirmar} disabled={pin.length===0}>Ingresar</button>
        </div>
      </div>
    </div>
  )
}

const P = {
  overlay: { position:'fixed', inset:0, background:'var(--overlay)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:500 },
  box: { background:'var(--surface)', border:'1px solid transparent', borderRadius:6, padding:'32px 28px', width:320, display:'flex', flexDirection:'column', alignItems:'center', gap:16, transition:'transform 0.1s' },
  title: { fontFamily:'Barlow, sans-serif', fontWeight:600, fontSize:20, color:'var(--accent-text)' },
  subtitle: { fontFamily:'Barlow, sans-serif', fontSize:14, color:'var(--muted)', marginTop:-8 },
  dots: { display:'flex', gap:12, margin:'8px 0' },
  dot: { width:14, height:14, borderRadius:'50%', border:'1px solid var(--border)', background:'transparent', transition:'all 0.15s' },
  dotFilled: { background:'var(--accent)', border:'1px solid var(--accent)' },
  dotError: { border:'1px solid var(--mal)' },
  errorMsg: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:15, color:'var(--mal)', marginTop:-8 },
  grid: { display:'grid', gridTemplateColumns:'repeat(3, 1fr)', gap:10, width:'100%' },
  key: { height:60, background:'var(--surface2)', border:'1px solid transparent', borderRadius:6, color:'var(--text)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:24, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center' },
  keyEmpty: { background:'transparent', border:'none', cursor:'default' },
  keyDel: { color:'var(--muted)', fontSize:20 },
  cancelBtn: { flex:1, padding:'13px', background:'none', border:'1px solid var(--border)', borderRadius:6, color:'var(--muted)', fontFamily:'Barlow, sans-serif', fontSize:15, cursor:'pointer' },
  confirmBtn: { flex:2, padding:'13px', background:'var(--accent)', border:'none', borderRadius:6, color:'var(--on-accent)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:17, cursor:'pointer' },
}

export default function App() {
  const [tab, setTab] = useState('venta')
  const [refreshKey, setRefreshKey] = useState(0)
  const [articulos, setArticulos] = useState([])
  // Promos configurables (hoja PROMOS): se releen junto con los artículos
  const [promos, setPromos] = useState([])
  const cargarPromos = () => getPromos().then(setPromos).catch(e => console.warn('No se pudieron leer las promos', e))
  const [loadingArticulos, setLoadingArticulos] = useState(true)
  const [usuarios, setUsuarios] = useState([])
  const [loadingUsuarios, setLoadingUsuarios] = useState(true)
  const [stockMap, setStockMap] = useState({})
  const [logoTaps, setLogoTaps] = useState(0)
  const [logoTapTimer, setLogoTapTimer] = useState(null)
  const [pinPendiente, setPinPendiente] = useState(null)
  const [tabsVisitadas, setTabsVisitadas] = useState(new Set(['venta']))
  const [menuMasAbierto, setMenuMasAbierto] = useState(false)
  const ultimaDelGrupo = useRef({})   // grupo del menú "Más" → última solapa usada

  const [perfilGuardado, setPerfilGuardado] = useState(() => {
    try { return JSON.parse(localStorage.getItem('tb_perfil_v2')) || null }
    catch { return null }
  })

  const [cambiosPrecio, setCambiosPrecio] = useState(null)
  // Tutoriales nuevos que este dispositivo todavía no vio (van en el mismo aviso)
  const [tutosNuevos, setTutosNuevos] = useState([])
  const [versionTutos, setVersionTutos] = useState(0)
  const tutosRef = useRef([])
  // Admin: pagos que cargó el otro Admin y este dispositivo todavía no vio (van en el mismo aviso)
  const [cambiosPagos, setCambiosPagos] = useState([])
  const [vencimientos, setVencimientos] = useState([])   // 931 y monotributo sin pagar (solo LOCAL.vencimientosPara)
  const [verVencimientos, setVerVencimientos] = useState(false)
  const pagosRef = useRef([])
  // Los pagos nuevos solo se muestran si el que usa la app AHORA es Admin: si en el mismo dispositivo
  // entra una empleada después de un Admin, no los ve aunque hayan quedado calculados
  const pagosVisibles = ['admin', 'supervisor'].includes(String(perfilGuardado?.tipo || '').toLowerCase()) ? cambiosPagos : []
  const avisoCambios = (cambiosPrecio || tutosNuevos.length || pagosVisibles.length) ? { ...(cambiosPrecio || {}), tutoriales: tutosNuevos, pagos: pagosVisibles } : null
  // Tablet (LOCAL.avisoPorEmpleada): cada empleada tiene su aviso hasta que toca su nombre
  const [artPorPersona, setArtPorPersona] = useState({})   // nombre → cambios en artículos
  const [tutPorPersona, setTutPorPersona] = useState({})   // nombre → tutoriales nuevos
  const [avisoTablet, setAvisoTablet] = useState({ abierto: false, para: null })
  const [recordarFichar, setRecordarFichar] = useState(null)   // { nombre }: confirmó las novedades, ver si fichó
  const usuariosRef = useRef([])
  usuariosRef.current = usuarios
  const [avisoReposicion, setAvisoReposicion] = useState(false)
  const [avisosStock, setAvisosStock] = useState([])
  const [presupuesto, setPresupuesto] = useState(null)   // resultado de calcularPresupuesto (aviso de poca plata)
  const [vistaPlata, setVistaPlata] = useState('persona')   // solapa Plata: 'persona' o 'presupuesto'
  const [vistasPlata, setVistasPlata] = useState(() => new Set(['persona']))   // las ya abiertas (quedan montadas)
  const [verAvisosStock, setVerAvisosStock] = useState(false)
  const [verAvisoPrecios, setVerAvisoPrecios] = useState(false) // Admin: abrió el detalle desde el aviso chico
  const perfilRef = useRef(perfilGuardado)
  perfilRef.current = perfilGuardado
  // Al cambiar de usuario se borra lo calculado para el anterior: recordatorio de impuestos y pagos nuevos
  useEffect(() => {
    setVencimientos([]); setVerVencimientos(false)
    setCambiosPagos([]); setVerAvisoPrecios(false)
    if (recibeVencimientos(perfilGuardado?.nombre, LOCAL.vencimientosPara)) revisarPagos({ forzar: true })
  }, [perfilGuardado?.nombre])
  const articulosRef = useRef([])

  // ── Modo partido ─────────────────────────────────────────────────────────────
  // Lo prende un Admin y lo toman todos los dispositivos (hoja CONFIG, se revisa cada 30 s).
  // Prendido: las ventas van a una cola y se guardan en segundo plano, no se recalcula el stock
  // después de cada venta, no se releen los artículos cada 90 s y el LOG no anota cada producto.
  const [modo, setModo] = useState(() => { try { return JSON.parse(localStorage.getItem('tb_modo_partido')) || { activo: false, masVendidos: [] } } catch { return { activo: false, masVendidos: [] } } })
  const modoRef = useRef(modo)
  modoRef.current = modo
  const [cambiandoModo, setCambiandoModo] = useState(false)
  const [cola, setCola] = useState(null)
  setModoPartidoLog(modo.activo)
  function aplicarModo(m) {
    const antes = modoRef.current.activo
    setModo(m); modoRef.current = m
    try { localStorage.setItem('tb_modo_partido', JSON.stringify(m)) } catch {}
    setModoPartidoLog(m.activo)
    // Al apagarlo se pone todo al día
    if (antes && !m.activo) { setRefreshKey(k => k + 1); recalcularStock(articulosRef.current); refrescarArticulos() }
  }
  async function revisarModo() {
    try { const m = await getModoPartido(); aplicarModo(m); aplicarReenvio(m.reenvio) } catch (e) { console.warn('No se pudo leer el modo partido', e) }
  }
  useEffect(() => {
    revisarModo()
    const id = setInterval(() => { if (document.visibilityState === 'visible') revisarModo() }, 30 * 1000)
    const alVolver = () => { if (document.visibilityState === 'visible') revisarModo() }
    document.addEventListener('visibilitychange', alVolver)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', alVolver) }
  }, [])
  async function cambiarModo(activo) {
    setCambiandoModo(true)
    try {
      // Al prenderlo se arman los botones de lo más vendido (con las ventas de este dispositivo)
      let masVendidos = null
      if (activo) {
        try { masVendidos = calcularMasVendidos(await getHistoricoVentas({ unificar: true }), articulosRef.current) }
        catch (e) { console.warn('No se pudieron calcular los más vendidos', e) }
      }
      await setModoPartido(activo, perfilRef.current?.nombre || '', masVendidos)
      await revisarModo()
    } catch (e) { console.error(e); alert('No se pudo cambiar el modo partido. Revisá la conexión.') }
    finally { setCambiandoModo(false) }
  }
  // Cola de ventas: se sigue guardando al abrir la app (si quedó algo de antes) y se muestra el estado.
  // Cuando se vacía, Hoy se actualiza (como mucho una vez por minuto).
  useEffect(() => {
    let pendAntes = 0, ultimaRecarga = 0
    const off = escucharCola(e => {
      setCola(e)
      if (pendAntes > 0 && e.pendientes === 0 && Date.now() - ultimaRecarga > 60 * 1000) { ultimaRecarga = Date.now(); setRefreshKey(k => k + 1) }
      pendAntes = e.pendientes
    })
    procesarCola()
    return off
  }, [])

  useEffect(() => { cargarArticulos(); cargarUsuarios() }, [])

  // ── Aviso de novedades ──
  // En la tablet (perfiles Caja) del local con LOCAL.avisoPorEmpleada, lo visto se guarda por empleada
  // (USUARIOS con TIPO Caja, sin "Tablet"): el aviso sigue hasta que cada una toca su nombre, aunque
  // otra ya lo haya leído. En los demás casos, por dispositivo (como antes).
  const esPerfilAdmin = () => ['admin', 'supervisor'].includes(String(perfilRef.current?.tipo || '').toLowerCase())
  // (USUARIOS Caja sin "Tablet") + los que se agregan en LOCAL.avisoTabletTambien (ej. Adrián)
  const empleadasAviso = () => {
    // Empleadas = todos los usuarios que no son Admin ni Supervisor (sea cual sea su TIPO), menos "Tablet"
    const caja = usuariosRef.current
      .filter(u => !['admin', 'supervisor'].includes(String(u.tipo || '').trim().toLowerCase()) && u.nombre && u.nombre.trim().toLowerCase() !== 'tablet')
      .map(u => u.nombre.trim())
    if (!caja.length) return []
    const extra = (LOCAL.avisoTabletTambien || [])
      .map(n => usuariosRef.current.find(u => u.nombre?.toLowerCase() === n.toLowerCase())?.nombre || n)
      .filter(n => !caja.some(c => c.toLowerCase() === n.toLowerCase()))
    return [...caja, ...extra]
  }
  // Sin empleadas en USUARIOS el aviso funciona por dispositivo (como antes), así nunca queda mudo
  const porEmpleada = () => !!LOCAL.avisoPorEmpleada && !!perfilRef.current && !esPerfilAdmin() && empleadasAviso().length > 0
  // La primera vez, cada empleada arranca con lo que había visto la tablet (así no se pierde lo pendiente);
  // una empleada que se suma después arranca sin avisos viejos
  const primeraVezPorEmpleada = clave => { try { if (localStorage.getItem(clave)) return false; localStorage.setItem(clave, '1'); return true } catch { return false } }

  // Suma lo que un Admin reenvió y todavía no se leyó (solo lo que sigue igual: activo y con ese precio)
  function conReenvio(c, arts, persona = '') {
    const pend = leerReenvioPendiente(persona)
    if (!pend) return c
    const porId = Object.fromEntries(arts.map(a => [a.id, a]))
    const vigente = {
      nuevos: (pend.nuevos || []).filter(x => porId[x.id]).map(x => ({ ...x, foto: porId[x.id].foto, precio: Number(String(porId[x.id].precioUnitario).replace(/\D/g, '')) || x.precio })),
      precios: (pend.precios || []).filter(x => porId[x.id] && (Number(String(porId[x.id].precioUnitario).replace(/\D/g, '')) || 0) === x.ahora).map(x => ({ ...x, foto: porId[x.id].foto })),
    }
    if (!vigente.nuevos.length && !vigente.precios.length) { borrarReenvioPendiente(persona); return c }
    return unirCambios([c, vigente])
  }
  // Un Admin reenvió los avisos: se le suman a cada empleada (o al dispositivo), una sola vez por reenvío
  function aplicarReenvio(r) {
    if (!r?.id || esPerfilAdmin() || !perfilRef.current || reenvioYaAplicado(r.id)) return
    if (Date.now() - Number(r.id) > 3 * 24 * 3600 * 1000) return   // uno viejo no se aplica en un dispositivo nuevo
    if (LOCAL.avisoPorEmpleada && !usuariosRef.current.length) return   // espera la lista de usuarios
    const personas = porEmpleada() ? empleadasAviso() : ['']
    for (const p of personas) guardarReenvioPendiente(unirCambios([leerReenvioPendiente(p), r.cambios]), p)
    marcarReenvioAplicado(r.id)
    if (articulosRef.current.length) detectarCambiosPrecio(articulosRef.current)
  }

  // Compara los artículos activos con los que ya vio cada uno
  function detectarCambiosPrecio(arts) {
    const actuales = Object.fromEntries(arts.map(a => [a.id, datoVisto(a)]))
    // En la tablet, hasta que lleguen los usuarios no se sabe si es por empleada: se revisa cuando lleguen
    if (LOCAL.avisoPorEmpleada && perfilRef.current && !esPerfilAdmin() && !usuariosRef.current.length) return
    if (porEmpleada()) {
      const personas = empleadasAviso()
      if (!personas.length) return   // todavía no se leyeron los usuarios: se revisa cuando lleguen
      const inicial = primeraVezPorEmpleada('tb_aviso_empleadas_art')
      const general = leerArticulosVistos()
      const res = {}
      for (const persona of personas) {
        let v = leerArticulosVistos(persona)
        if (!v) { v = (inicial && general) || { activos: actuales, inactivos: {} }; guardarArticulosVistos(v, persona) }
        const c = conReenvio(calcularCambiosArticulos(arts, v, getAlias()), arts, persona)
        if (totalCambios(c)) res[persona] = c
        else if (arts.some(a => v.activos[a.id]?.n !== a.nombre)) guardarArticulosVistos({ ...v, activos: actuales }, persona)
      }
      setArtPorPersona(res)
      return
    }
    const v = leerArticulosVistos()
    if (!v) { guardarArticulosVistos({ activos: actuales, inactivos: {} }); return }
    const cambios = conReenvio(calcularCambiosArticulos(arts, v, getAlias()), arts)
    if (!totalCambios(cambios)) {
      // Sin cambios: solo se actualizan los nombres guardados si alguno cambió
      if (arts.some(a => v.activos[a.id]?.n !== a.nombre)) guardarArticulosVistos({ ...v, activos: actuales })
      setCambiosPrecio(null)
      return
    }
    setCambiosPrecio(cambios)
  }

  // Compara los tutoriales activos con los que ya vio cada uno
  function detectarTutoriales(todos) {
    if (LOCAL.avisoPorEmpleada && perfilRef.current && !esPerfilAdmin() && !usuariosRef.current.length) { tutosRef.current = todos; return }
    // Los "solo Admin" no se avisan en la tablet de las empleadas ni a perfiles Caja
    const tutos = todos.filter(t => !t.soloAdmin || (esPerfilAdmin() && !porEmpleada()))
    const ids = tutos.map(t => t.id)
    if (ids.join('|') !== tutosRef.current.map(t => t.id).join('|')) setVersionTutos(v => v + 1)
    tutosRef.current = tutos
    const resumen = t => ({ id: t.id, titulo: t.titulo, descripcion: t.descripcion, subidoPor: t.subidoPor, fecha: t.fecha })
    if (porEmpleada()) {
      const personas = empleadasAviso()
      if (!personas.length) return
      const inicial = primeraVezPorEmpleada('tb_aviso_empleadas_tut')
      const general = leerTutorialesVistos()
      const res = {}
      for (const persona of personas) {
        let vistos = leerTutorialesVistos(persona)
        if (!vistos) { vistos = (inicial && general) || ids; guardarTutorialesVistos(vistos, persona) }
        const set = new Set(vistos), nuevos = tutos.filter(t => !set.has(t.id)).map(resumen)
        if (nuevos.length) res[persona] = nuevos
      }
      setTutPorPersona(res)
      return
    }
    const vistos = leerTutorialesVistos()
    if (!vistos) { guardarTutorialesVistos(ids); return }
    const vistosSet = new Set(vistos)
    setTutosNuevos(tutos.filter(t => !vistosSet.has(t.id)).map(resumen))
  }
  async function revisarTutoriales() {
    try { detectarTutoriales(await getTutoriales()) } catch (e) { console.warn('No se pudieron leer los tutoriales', e) }
  }

  // Admin: pagos que cargó el otro Admin (lo que se guarda desde este dispositivo no avisa)
  const hayPagos = () => esPerfilAdmin() && tabsMasDelLocal(true).some(t => t.id === 'pagos')
  // Cada 5 minutos como mucho (no en cada relectura de artículos): Google limita las lecturas por minuto
  const ultimaRevisionPagos = useRef(0)
  async function revisarPagos({ forzar = false } = {}) {
    if (!hayPagos()) return
    if (!forzar && Date.now() - ultimaRevisionPagos.current < 5 * 60 * 1000) return
    ultimaRevisionPagos.current = Date.now()
    try {
      const pagos = await getPagos({ rapido: true })
      pagosRef.current = pagos
      setVencimientos(recibeVencimientos(perfilRef.current?.nombre, LOCAL.vencimientosPara) ? vencimientosPendientes(pagos) : [])
      const vistos = leerPagosVistos()
      if (!vistos) { guardarPagosVistos(Object.fromEntries(pagos.map(p => [p.idPago, firmaPago(p)]))); return }
      const { items, absorbidos } = calcularCambiosPagos(pagos, vistos, leerPagosPropios())
      if (absorbidos.length) {
        const porId = Object.fromEntries(pagos.map(p => [p.idPago, p]))
        absorbidos.forEach(id => { vistos[id] = firmaPago(porId[id]) })
        guardarPagosVistos(vistos)
        limpiarPagosPropios(absorbidos)
      }
      setCambiosPagos(items)
    } catch (e) { console.warn('No se pudieron leer los pagos', e) }
  }

  function entendidoPrecios() {
    const tutosVistos = tutosNuevos
    if (tutosVistos.length) {
      guardarTutorialesVistos([...(leerTutorialesVistos() || []), ...tutosRef.current.map(t => t.id)])
      setTutosNuevos([])
      registrarLog({ accion: 'TUTORIALES_NUEVOS_VISTOS', detalle: tutosVistos.map(t => `${t.id} ${t.titulo}`).join(' · ').slice(0, 400), empleado: perfilRef.current?.nombre || '', resultado: 'OK' })
    }
    if (pagosVisibles.length) {
      guardarPagosVistos({ ...(leerPagosVistos() || {}), ...Object.fromEntries(pagosRef.current.map(p => [p.idPago, firmaPago(p)])) })
      registrarLog({ accion: 'PAGOS_DEL_OTRO_ADMIN_VISTOS', detalle: detalleLogCambios({ pagos: cambiosPagos }), empleado: perfilRef.current?.nombre || '', resultado: 'OK' })
      setCambiosPagos([])
    }
    setVerAvisoPrecios(false)
    if (!cambiosPrecio) return
    const c = cambiosPrecio
    guardarArticulosVistos(vistoDespues(articulosRef.current, leerArticulosVistos(), c))
    borrarReenvioPendiente()
    setCambiosPrecio(null)
    registrarLog({ accion: 'CAMBIOS_ARTICULOS_VISTOS', detalle: detalleLogCambios(c), empleado: perfilRef.current?.nombre || '', resultado: 'OK' })
  }

  // Tablet: una empleada toca su nombre → queda leído solo para ella
  function leidoPor(persona) {
    const c = artPorPersona[persona], tutos = tutPorPersona[persona] || []
    if (c) {
      guardarArticulosVistos(vistoDespues(articulosRef.current, leerArticulosVistos(persona), c), persona)
      registrarLog({ accion: 'CAMBIOS_ARTICULOS_VISTOS', detalle: detalleLogCambios(c), empleado: persona, resultado: 'OK' })
    }
    if (tutos.length) {
      guardarTutorialesVistos([...(leerTutorialesVistos(persona) || []), ...tutosRef.current.map(t => t.id)], persona)
      registrarLog({ accion: 'TUTORIALES_NUEVOS_VISTOS', detalle: tutos.map(t => `${t.id} ${t.titulo}`).join(' · ').slice(0, 400), empleado: persona, resultado: 'OK' })
    }
    borrarReenvioPendiente(persona)
    setArtPorPersona(x => { const y = { ...x }; delete y[persona]; return y })
    setTutPorPersona(x => { const y = { ...x }; delete y[persona]; return y })
    setAvisoTablet({ abierto: false, para: null })
    setRecordarFichar({ nombre: persona })
  }
  const avisoDe = persona => ({ ...(artPorPersona[persona] || {}), tutoriales: tutPorPersona[persona] || [] })
  const pendientesTablet = [...new Set([...Object.keys(artPorPersona), ...Object.keys(tutPorPersona)])]
    .filter(n => totalCambios(avisoDe(n)) > 0)
  const avisoTabletTodos = unirCambios(pendientesTablet.map(avisoDe))
  // Se abre solo cuando aparece algo nuevo (o al abrir la app con avisos pendientes)
  const firmaTablet = pendientesTablet.map(n => `${n}:${detalleLogCambios(avisoDe(n))}`).join('\n')
  const firmaTabletRef = useRef('')
  useEffect(() => {
    // Solo si hay algo que antes no estaba (cuando una empleada lo lee, la lista se achica y no se reabre)
    const antes = new Set(firmaTabletRef.current.split('\n'))
    if (firmaTablet && firmaTablet.split('\n').some(l => !antes.has(l))) setAvisoTablet({ abierto: true, para: null })
    if (!firmaTablet) setAvisoTablet({ abierto: false, para: null })
    firmaTabletRef.current = firmaTablet
  }, [firmaTablet])
  // Cuando ficha la entrada una empleada con avisos pendientes, se le abre su aviso
  function alFichar(nombre, tipo) {
    if (!/entr/i.test(String(tipo || ''))) return
    const persona = pendientesTablet.find(n => n.toLowerCase() === String(nombre || '').toLowerCase())
    if (persona) setTimeout(() => setAvisoTablet({ abierto: true, para: persona }), 2800)
  }

  // Productos por agotarse (solo admin, donde LOCAL.alertasStock): se revisa cada vez que se recalcula el stock.
  // Las ventas salen de la misma lectura que usa el stock (no se vuelve a bajar la planilla).
  const revisandoStock = useRef(false)
  async function revisarAvisosStock(map = stockMap) {
    const perfil = perfilRef.current
    if (!LOCAL.alertasStock || perfil?.tipo?.toLowerCase() !== 'admin' || !articulosRef.current.length || !Object.keys(map).length || revisandoStock.current) return
    revisandoStock.current = true
    try {
      const arts = articulosRef.current
      const [ventas, decisiones] = await Promise.all([getHistoricoVentas({ unificar: true }), getDecisionesStock()])
      const hayVigentes = decisiones.some(d => d.estado === 'VIGENTE')
      const ingresosRaw = hayVigentes ? await getIngresos({ unificar: true }) : []
      const dispRaw = await getDiasConStock(arts, map, hoyDiaAR()).catch(() => ({}))
      const m = aModelo({ articulos: arts, ventas, stockMap: map, disp: dispRaw })   // prendas por talle: a nivel modelo
      const items = productosPorAgotarse({ ventas: m.ventas, articulos: m.articulos, stockMap: m.stockMap, disp: m.disp })
      const ultIngreso = hayVigentes ? ultimoIngresoPorArticulo(aModelo({ articulos: arts, ingresos: ingresosRaw }).ingresos) : {}
      const { avisos, cerrar, reactivar, inactivar } = cruzarDecisiones({ items, decisiones, ultIngreso, activos: new Set(m.articulos.map(a => a.id)), stockMap: m.stockMap })
      setAvisosStock(avisos)
      if (cerrar.length) await cerrarDecisionesStock(cerrar)
      if (reactivar.length || inactivar.length) {
        if (reactivar.length) await reactivarArticulosStock(reactivar)
        if (inactivar.length) await inactivarArticulosStock(inactivar)
        refrescarArticulos()
      }
    } catch (e) { console.warn('No se pudieron revisar los productos por agotarse', e) }
    finally { revisandoStock.current = false }
  }
  async function decidirAvisoStock(item, decision) {
    await registrarDecisionStock(item, decision, perfilRef.current?.nombre || '')
    setAvisosStock(a => a.filter(x => x.id !== item.id))
    if (decision === 'NO_COMPRAR' && !(item.stock > 0)) refrescarArticulos()
  }

  // Relectura silenciosa de artículos (sin "Cargando..." ni registro en el LOG)
  async function refrescarArticulos() {
    try {
      const arts = await getArticulos()
      if (!arts.length) return
      if (firmaArticulos(arts) !== firmaArticulos(articulosRef.current)) { articulosRef.current = arts; setArticulos(arts) }
      detectarCambiosPrecio(arts)
    } catch (e) { console.warn('No se pudieron releer los artículos', e) }
    revisarTutoriales()
    revisarPagos()
    cargarPromos()
  }
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === 'visible' && !modoRef.current.activo) refrescarArticulos() }, INTERVALO_PRECIOS)
    const alVolver = () => { if (document.visibilityState === 'visible' && !modoRef.current.activo) refrescarArticulos() }
    document.addEventListener('visibilitychange', alVolver)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', alVolver) }
  }, [])
  // Stock: se recalcula cada 3 minutos y al volver a la app (antes se calculaba solo al abrirla, y
  // durante el día quedaba un número viejo)
  useEffect(() => {
    let ultimo = Date.now()
    const recalc = () => {
      if (document.visibilityState !== 'visible' || !articulosRef.current.length || Date.now() - ultimo < 60 * 1000 || modoRef.current.activo) return
      ultimo = Date.now(); recalcularStock(articulosRef.current)
    }
    const id = setInterval(recalc, 3 * 60 * 1000)
    const pre = setTimeout(() => { if (!modoRef.current.activo) precargarSolapas() }, 5000)
    document.addEventListener('visibilitychange', recalc)
    return () => { clearInterval(id); clearTimeout(pre); document.removeEventListener('visibilitychange', recalc) }
  }, [])
  // Al elegir perfil (o cambiarlo) se revisa enseguida
  useEffect(() => {
    if (perfilGuardado && articulosRef.current.length) detectarCambiosPrecio(articulosRef.current)
    if (perfilGuardado && tutosRef.current.length) detectarTutoriales(tutosRef.current)
    if (perfilGuardado) revisarPagos()
  }, [perfilGuardado])
  // Los avisos por empleada necesitan la lista de usuarios: se revisan cuando llega
  useEffect(() => {
    usuariosRef.current = usuarios
    if (!usuarios.length || !perfilRef.current || esPerfilAdmin()) return
    if (articulosRef.current.length) detectarCambiosPrecio(articulosRef.current)
    if (tutosRef.current.length) detectarTutoriales(tutosRef.current)
  }, [usuarios])
  useEffect(() => {
    if (perfilGuardado) registrarLog({ accion:'SESION_INICIADA', detalle:`App abierta · ${perfilGuardado.nombre} (${perfilGuardado.tipo})`, empleado:perfilGuardado.nombre, resultado:'OK' })
  }, [])

  async function cargarArticulos() {
    cargarPromos()
    setLoadingArticulos(true)
    try {
      const [arts] = await Promise.all([getArticulos(), cargarCodigosProveedor()])
      articulosRef.current = arts
      setArticulos(arts)
      detectarCambiosPrecio(arts)
      revisarTutoriales()
      revisarPagos()
      recalcularStock(arts)
      // Deja lista la planilla para que la primera venta no espere (columnas y datos de la hoja)
      prepararGuardadoVentas().catch(e => console.warn('No se pudo preparar el guardado de ventas', e))
      await registrarLog({ accion:'ARTICULOS_CARGADOS', detalle:`${arts.length} artículos cargados`, empleado:perfilGuardado?.nombre||'', resultado:'OK' })
    } catch (e) { console.error(e) }
    finally { setLoadingArticulos(false) }
  }

  // Después de cada venta: Hoy se actualiza enseguida (es liviano) y el stock 20 s después de la
  // última venta, así no compite con la venta siguiente si hay varias seguidas
  const stockTimer = useRef(null)
  function despuesDeVenta() {
    if (modoRef.current.activo) return
    setRefreshKey(k => k + 1)
    clearTimeout(stockTimer.current)
    stockTimer.current = setTimeout(() => recalcularStock(articulosRef.current), 20 * 1000)
  }

  // Stock calculado (último conteo + ingresos − ventas − bajas posteriores)
  function recalcularStock(arts = articulos) {
    return calcularStockTodos(arts).then(conStock => {
      const map = {}
      conStock.forEach(a => { map[a.id] = a.stockActualCalculado })
      setStockMap(map)
    }).catch(() => {})
  }

  async function cargarUsuarios() {
    setLoadingUsuarios(true)
    try { setUsuarios(await getUsuarios()) }
    catch (e) { console.error(e) }
    finally { setLoadingUsuarios(false) }
  }

  function elegirUsuario(usuario) {
    if (usuario.tipo?.toLowerCase() === 'admin' || (LOCAL.supervisor && usuario.tipo?.toLowerCase() === 'supervisor')) setPinPendiente(usuario)
    else confirmarPerfil(usuario)
  }

  // Sesiones con código: se guarda una huella del código con el que se entró (nunca el código). Si en la planilla
  // el código cambia, la huella deja de coincidir y la sesión se cierra en ese dispositivo.
  const requiereCodigo = tipo => tipo?.toLowerCase() === 'admin' || (LOCAL.supervisor && tipo?.toLowerCase() === 'supervisor')
  // La huella sale del código ya cifrado: así no cambia cuando un código escrito tal cual pasa a cifrado
  async function huellaCodigo(nombre, codigo) {
    return (await codigoGuardadoCifrado({ nombre, codigo })).slice(3, 27)
  }
  // Los códigos de los usuarios con código que todavía están escritos tal cual se cifran en la planilla
  async function migrarCodigos() {
    if (!LOCAL.codigosCifrados) return
    try {
      const pend = (await getUsuarios()).filter(u => requiereCodigo(u.tipo) && String(u.codigo || '').trim() && !estaCifrado(u.codigo))
      if (!pend.length) return
      await guardarCodigosUsuarios(await Promise.all(pend.map(async u => ({ fila: u.fila, codigo: await cifrarCodigo(u.nombre, u.codigo) }))))
      registrarLog({ accion: 'CODIGOS_CIFRADOS', detalle: `Códigos de entrada cifrados: ${pend.map(u => u.nombre).join(', ')}`, empleado: perfilRef.current?.nombre || '', resultado: 'OK' })
    } catch (e) { console.warn('No se pudieron cifrar los códigos', e) }
  }
  const [cambiandoCodigo, setCambiandoCodigo] = useState(false)
  async function codigoCambiado(u) {
    // Esta sesión sigue abierta con el código nuevo; las de otros dispositivos se cierran en la revisión diaria
    const perfil = { ...perfilRef.current, huella: await huellaCodigo(u.nombre, u.codigo) }
    localStorage.setItem('tb_perfil_v2', JSON.stringify(perfil))
    try { localStorage.setItem(CLAVE_REVISION_CODIGO, String(Date.now())) } catch {}
    setPerfilGuardado(perfil); setCambiandoCodigo(false)
    cargarUsuarios()
  }
  const [avisoSesion, setAvisoSesion] = useState('')
  function cerrarSesion(detalle) {
    registrarLog({ accion:'PERFIL_RESETEADO', detalle, empleado:perfilRef.current?.nombre || perfilGuardado?.nombre || '', resultado:'OK' })
    localStorage.removeItem('tb_perfil_v2')
    setPerfilGuardado(null)
    setTab('venta')
    setTabsVisitadas(new Set(['venta']))
    cargarUsuarios()   // la lista para entrar tiene que tener los códigos actuales
  }
  const revisandoCodigo = useRef(false)
  // Una vez por día por dispositivo (la última revisión se guarda en el dispositivo)
  const CLAVE_REVISION_CODIGO = 'tb_codigo_revisado'
  async function revisarCodigoSesion() {
    const perfil = perfilRef.current
    if (!LOCAL.cerrarSesionSiCambiaCodigo || !perfil || !requiereCodigo(perfil.tipo) || revisandoCodigo.current) return
    try { if (Date.now() - Number(localStorage.getItem(CLAVE_REVISION_CODIGO) || 0) < 24 * 3600 * 1000) return } catch {}
    revisandoCodigo.current = true
    try {
      const u = (await getUsuarios()).find(x => String(x.nombre).trim() === String(perfil.nombre).trim())
      if (!u) return   // si no se encuentra (planilla a medio editar), no se hace nada
      const h = await huellaCodigo(u.nombre, u.codigo)
      if (perfil.huella === h) { try { localStorage.setItem(CLAVE_REVISION_CODIGO, String(Date.now())) } catch {} ; return }
      cerrarSesion(perfil.huella ? `Sesión de ${perfil.nombre} cerrada: cambió su código de entrada` : `Sesión de ${perfil.nombre} cerrada: hay que volver a entrar con código (sesión anterior a la verificación)`)
      setAvisoSesion(perfil.huella ? `El código de ${perfil.nombre} cambió: volvé a entrar con el código nuevo.` : `Por seguridad, ${perfil.nombre} tiene que volver a entrar con su código.`)
    } catch (e) { console.warn('No se pudo verificar el código de la sesión', e) }
    finally { revisandoCodigo.current = false }
  }
  // Se revisa una vez por día: al abrir la app o al volver a ella (si pasaron 24 h desde la última revisión),
  // y cada hora se mira si ya toca (para la compu que queda abierta todo el día)
  useEffect(() => {
    if (!LOCAL.cerrarSesionSiCambiaCodigo || !perfilGuardado || !requiereCodigo(perfilGuardado.tipo)) return
    revisarCodigoSesion()
    const id = setInterval(revisarCodigoSesion, 3600 * 1000)
    const alVolver = () => { if (document.visibilityState === 'visible') revisarCodigoSesion() }
    document.addEventListener('visibilitychange', alVolver)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', alVolver) }
  }, [perfilGuardado?.nombre, perfilGuardado?.tipo, perfilGuardado?.huella])

  async function confirmarPerfil(usuario) {
    const perfil = { nombre: usuario.nombre, tipo: usuario.tipo || 'Caja' }
    if (requiereCodigo(perfil.tipo)) {
      try { perfil.huella = await huellaCodigo(usuario.nombre, usuario.codigo) } catch {}
      try { localStorage.setItem(CLAVE_REVISION_CODIGO, String(Date.now())) } catch {}
    }
    setAvisoSesion('')
    localStorage.setItem('tb_perfil_v2', JSON.stringify(perfil))
    setPerfilGuardado(perfil)
    setTab('venta')
    setTabsVisitadas(new Set(['venta']))
    setPinPendiente(null)
    setMenuMasAbierto(false)
    registrarLog({ accion:'PERFIL_CONFIGURADO', detalle:`${usuario.nombre} · ${usuario.tipo}`, empleado:usuario.nombre, resultado:'OK' })
    if (requiereCodigo(perfil.tipo)) migrarCodigos()
  }

  function handleLogoTap() {
    const newCount = logoTaps + 1
    setLogoTaps(newCount)
    if (logoTapTimer) clearTimeout(logoTapTimer)
    if (newCount >= 5) {
      setLogoTaps(0)
      cerrarSesion(`Perfil ${perfilGuardado?.nombre} reseteado`)
      return
    }
    setLogoTapTimer(setTimeout(() => setLogoTaps(0), 2000))
  }

  function handleTabChange(newTab) {
    if (newTab === '__codigo') { setMenuMasAbierto(false); setCambiandoCodigo(true); return }
    // Al salir de Pagos se vuelve a mirar: si ya cargó el 931 o el monotributo, el recordatorio se va
    if (tab === 'pagos' && newTab !== 'pagos' && vencimientos.length) revisarPagos({ forzar: true })
    setMenuMasAbierto(false)
    setTab(newTab)
    setTabsVisitadas(prev => new Set([...prev, newTab]))
    registrarLog({ accion:'NAVEGACION', detalle:`Navegó a ${newTab}`, empleado:perfilGuardado?.nombre||'', resultado:'OK' })
  }

  const esAdmin = perfilGuardado?.tipo?.toLowerCase() === 'admin'
  // Recordatorio de impuestos: solo si el perfil que está usando la app AHORA es el configurado (si
  // en el mismo dispositivo entra otro usuario, no lo ve aunque haya quedado calculado de antes)
  // Productos por agotarse: solo con un perfil Admin (si en el dispositivo entra otro, no los ve)
  const veoAvisosStock = !!LOCAL.alertasStock && esAdmin
  useEffect(() => { if (veoAvisosStock) revisarAvisosStock(stockMap); else setAvisosStock([]) }, [stockMap, veoAvisosStock])
  // Presupuesto del mes (Admin): si la plata no alcanza para mercadería, aviso arriba y en Pagos. Se revisa
  // unos segundos después de abrir y después cada hora (y al volver a Pagos o al Presupuesto).
  const veoPresupuesto = !!LOCAL.presupuesto && esAdmin
  const revisarPresupuesto = useCallback(async () => {
    try { const m = await CARGAS.Presupuesto(); const r = await m.leerPresupuesto(); setPresupuesto(r.presupuesto) }
    catch (e) { console.warn('No se pudo revisar el presupuesto', e) }
  }, [])
  useEffect(() => {
    if (!veoPresupuesto) { setPresupuesto(null); return }
    const t = setTimeout(revisarPresupuesto, 20000), i = setInterval(revisarPresupuesto, 3600000)
    return () => { clearTimeout(t); clearInterval(i) }
  }, [veoPresupuesto, revisarPresupuesto])
  useEffect(() => { if (veoPresupuesto && (tab === 'pagos' || (tab === 'plata' && vistaPlata === 'presupuesto'))) revisarPresupuesto() }, [tab, vistaPlata, veoPresupuesto])
  const elegirVistaPlata = v => { setVistaPlata(v); setVistasPlata(s => s.has(v) ? s : new Set([...s, v])) }
  const verPresupuesto = () => { elegirVistaPlata('presupuesto'); handleTabChange('plata') }
  const misVencimientos = recibeVencimientos(perfilGuardado?.nombre, LOCAL.vencimientosPara) ? vencimientos : []
  // Aviso a los admin cuando toca revisar la reposición (cada X días; se guarda en CONFIG)
  const hayReposicion = esAdmin && puedeVerReposicion(perfilGuardado?.nombre) && tabsMasDelLocal(true).some(t => t.id === 'repo')
  function revisarAvisoReposicion() {
    if (!hayReposicion) { setAvisoReposicion(false); return }
    getConfig().then(c => setAvisoReposicion(tocaRevisar(c[CLAVES_REPOSICION.ultima]?.valor, Number(c[CLAVES_REPOSICION.cadaDias]?.valor) || REPOSICION_DEFAULT.cadaDias))).catch(() => {})
  }
  useEffect(() => { revisarAvisoReposicion() }, [hayReposicion])
  // Supervisor (solo donde el local lo habilita): ve todo lo del Admin, pero sin modificar
  const esSupervisor = !!LOCAL.supervisor && perfilGuardado?.tipo?.toLowerCase() === 'supervisor'
  const veAdmin = esAdmin || esSupervisor
  // Tablet con aviso por empleada (ver detectarCambiosPrecio)
  const avisoPorEmpleada = !!LOCAL.avisoPorEmpleada && !veAdmin && empleadasAviso().length > 0
  const esAdrian = perfilGuardado?.nombre?.toLowerCase() === 'adrián' || perfilGuardado?.nombre?.toLowerCase() === 'adrian'
  const tipoKey = veAdmin ? 'Admin' : 'Caja'
  const tabsBase = tabsDelLocal(tipoKey)
  // Gastos Fijos visible para todos los Admin, editable solo por Adrián
  const tabs = tabsBase
  // "Mis pagos": solo el usuario de LOCAL.pagosPersonalesPara, con perfil Admin (no aparece para nadie más)
  const veoMisPagos = esAdmin && recibeVencimientos(perfilGuardado?.nombre, LOCAL.pagosPersonalesPara)
  const veoCargaHist = esAdmin && recibeVencimientos(perfilGuardado?.nombre, LOCAL.cargaHistoricaPara)
  const veoPlata = esAdmin && !!LOCAL.plataPorPersona
  const veoRegalias = esAdmin && !!LOCAL.regalias   // solo Admin: tiene sueldos y gastos
  const tabsMas = [...tabsMasDelLocal(veAdmin).filter(t => t.id !== 'repo' || hayReposicion),
    ...(veoPlata ? [{ id: 'plata:persona', label: 'Por persona', icon: '💰', desc: 'Cuánto le entra a cada uno por día' }] : []),
    ...(veoPresupuesto ? [{ id: 'plata:presupuesto', label: 'Presupuesto', icon: '💸', desc: 'Presupuesto del mes y ahorros' }] : []),
    ...(veoRegalias ? [{ id: 'plata:regalias', label: 'Regalías', icon: '🤝', desc: 'Regalías del mes y fijo de Mitad de cuadra' }] : []),
    ...(veoMisPagos ? [{ id: 'mios', label: 'Mis pagos', icon: '👤', desc: 'Cuenta personal con mamá (solo vos)' }] : []),
    ...(veoCargaHist ? [{ id: 'hist', label: 'Carga histórica', icon: '📚', desc: 'Gastos fijos de meses anteriores que faltan cargar' }] : []),
    ...(LOCAL.codigosCifrados && requiereCodigo(perfilGuardado?.tipo) ? [{ id: '__codigo', label: 'Cambiar mi código', icon: '🔑', desc: 'El código para entrar a la app' }] : [])]
  const gruposMas = agruparMas(tabsMas)
  const idMas = tab === 'plata' ? `plata:${vistaPlata}` : tab   // solapa del menú abierta ahora
  const grupoActivo = gruposMas.find(g => g.items.some(t => t.id === idMas))
  const elegirMas = id => {
    const g = gruposMas.find(x => x.items.some(t => t.id === id))
    if (g) ultimaDelGrupo.current[g.id] = id
    if (id.startsWith('plata:')) { elegirVistaPlata(id.slice(6)); handleTabChange('plata') } else handleTabChange(id)
  }
  // Al elegir un grupo se abre la última solapa que se usó de ese grupo (o la primera)
  const elegirGrupo = g => { const u = ultimaDelGrupo.current[g.id]; elegirMas(g.items.some(t => t.id === u) ? u : g.items[0].id) }
  const empleadoActual = perfilGuardado?.nombre || ''
  const usuariosLogin = usuarios.filter(u => u.tipo?.toLowerCase() === 'admin' || (LOCAL.supervisor && u.tipo?.toLowerCase() === 'supervisor') || u.nombre === 'Tablet')

  const tabStyle = (tabId) => ({
    display: tab === tabId ? 'flex' : 'none',
    flexDirection: 'column',
    flex: 1,
    overflow: 'hidden',
  })

  if (!perfilGuardado) {
    return (
      <>
        <style>{CSS_GLOBAL}</style>
        <div style={S.setupOverlay}>
          <div style={S.setupBox}>
            <div style={S.setupLogo}><span style={{ ...S.logoTodo, fontSize:44 }}>{LOCAL.nombre === 'TODO BOCA' ? 'Todo Boca' : LOCAL.nombre}</span></div>
            {avisoSesion && <div role="alert" style={{ background: 'color-mix(in srgb, var(--accent) 9%, transparent)', border: '1px solid var(--accent)', color: 'var(--accent-text)', borderRadius: 6, padding: '10px 12px', marginBottom: 12, fontFamily: 'Barlow, sans-serif', fontSize: 15 }}>🔒 {avisoSesion}</div>}
            <div style={S.setupTitle}>¿Quién sos?</div>
            <div style={S.setupSub}>{loadingUsuarios ? 'Cargando usuarios...' : 'Elegí tu usuario para continuar.'}</div>
            <div style={S.setupBtns}>
              {usuariosLogin.map(u => (
                <button key={u.id} style={S.setupBtn} onClick={() => elegirUsuario(u)}>
                  <span style={S.setupBtnLabel}>{u.nombre}</span>
                  <span style={S.setupBtnDesc}>{u.tipo?.toLowerCase()==='admin' ? 'Admin · requiere código' : u.tipo?.toLowerCase()==='supervisor' ? 'Supervisor · requiere código' : u.tipo||'Caja'}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
        {pinPendiente && <PinModal usuario={pinPendiente} onConfirm={() => confirmarPerfil(pinPendiente)} onCancel={() => setPinPendiente(null)} />}
      </>
    )
  }

  return (
    <>
      <style>{CSS_GLOBAL}</style>
      {avisoPorEmpleada ? (
        <AvisoPrecios cambios={avisoTablet.abierto ? (avisoTablet.para ? avisoDe(avisoTablet.para) : avisoTabletTodos) : null}
          personas={avisoTablet.para ? [avisoTablet.para] : pendientesTablet} onLeido={leidoPor}
          onCerrar={() => setAvisoTablet({ abierto: false, para: null })} onVerTutoriales={() => handleTabChange('tutos')} />
      ) : (
        <AvisoPrecios cambios={!veAdmin || verAvisoPrecios ? avisoCambios : null} onEntendido={entendidoPrecios}
          onVerTutoriales={() => { entendidoPrecios(); handleTabChange('tutos') }} />
      )}
      {verAvisosStock && veoAvisosStock && (
        <AvisosStock avisos={avisosStock} onDecidir={decidirAvisoStock} onCerrar={() => setVerAvisosStock(false)} />
      )}
      {verVencimientos && misVencimientos.length > 0 && (
        <div style={S.vencOverlay} onClick={() => setVerVencimientos(false)}>
          <div style={S.vencCaja} onClick={e => e.stopPropagation()} role="dialog" aria-label="Impuestos por pagar">
            <div style={S.vencTit}>🧾 Impuestos por pagar</div>
            {misVencimientos.map(v => (
              <div key={v.etiqueta + v.mes} style={S.vencFila}>
                <b>{v.nombre}</b> de {v.nombreMes}: vence el {v.vence} · <span style={{ color: v.dias < 0 ? 'var(--mal)' : 'var(--accent-text)', fontWeight: 700 }}>{textoVencimiento(v)}</span>
                <div style={S.vencSub}>{v.cargado ? 'Está cargado en Pagos pero todavía sin pagar.' : `No está cargado en Pagos (gasto con etiqueta "${v.etiqueta}" de ${v.nombreMes}).`}</div>
              </div>
            ))}
            <div style={S.vencSub}>El aviso se va solo cuando el pago queda cargado y pagado en Pagos.</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button style={S.vencBtnSec} onClick={() => setVerVencimientos(false)}>Cerrar</button>
              <button style={S.vencBtn} onClick={() => { setVerVencimientos(false); handleTabChange('pagos') }}>Ir a Pagos</button>
            </div>
          </div>
        </div>
      )}
      <div style={S.app}>
        <div style={S.header}>
          <div style={S.logo} onClick={handleLogoTap} role="button">
            <span style={{ ...S.logoTodo, color:'var(--header-text)' }}>{LOCAL.nombre === 'TODO BOCA' ? 'Todo Boca' : LOCAL.nombre}</span>
            <span className="perfil-angosto" style={{ fontSize:14, color:'var(--header-text)', opacity:.8 }}>{empleadoActual}</span>
          </div>
          <div style={S.headerRight} className="cab-der">
            {avisoPorEmpleada && pendientesTablet.length > 0 && !avisoTablet.abierto && (
              <button style={S.avisoPreciosPill} onClick={() => setAvisoTablet({ abierto: true, para: null })} title="Ver las novedades que faltan leer">
                📢 Falta leer: {pendientesTablet.length > 1 ? `${pendientesTablet.slice(0, -1).join(', ')} y ${pendientesTablet[pendientesTablet.length - 1]}` : pendientesTablet[0]}
              </button>
            )}
            {veAdmin && totalCambios(avisoCambios) > 0 && (
              <AvisoIcono icono="📢" texto="Novedades" cantidad={totalCambios(avisoCambios)} label={resumenCambios(avisoCambios)} onClick={() => setVerAvisoPrecios(true)} />
            )}
            {misVencimientos.length > 0 && (
              <AvisoIcono icono="📅" texto="Impuestos" cantidad={misVencimientos.length} fuerte={misVencimientos.some(v => v.dias < 0)} label={misVencimientos.length === 1 ? `${misVencimientos[0].nombre}: ${textoVencimiento(misVencimientos[0])}` : `${misVencimientos.length} impuestos por pagar`} onClick={() => setVerVencimientos(true)} />
            )}
            {veoPresupuesto && presupuesto && presupuesto.estado !== 'verde' && (
              <AvisoIcono icono="💰" texto="Presupuesto" cantidad="!" fuerte={presupuesto.estado === 'rojo'} label={etiquetaPresupuesto(presupuesto).etiqueta} onClick={verPresupuesto} />
            )}
            {veoAvisosStock && avisosStock.length > 0 && (
              <AvisoIcono icono="📦" texto="Por agotarse" cantidad={avisosStock.length} fuerte={avisosStock.some(a => a.nivel === 'rojo' && a.masVendido)} label={avisosStock.length === 1 ? `Se agota: ${avisosStock[0].nombre}` : `${avisosStock.length} productos por agotarse${avisosStock.some(a => a.masVendido) ? ` (${avisosStock.filter(a => a.masVendido).length} de los más vendidos)` : ''}`} onClick={() => setVerAvisosStock(true)} />
            )}
            {avisoReposicion && (
              <AvisoIcono icono="🚚" texto="Reponer" cantidad="!" label="Toca revisar qué hay que reponer" onClick={() => handleTabChange('repo')} />
            )}
            {esAdmin && LOCAL.modoPartido && <BotonModoPartido activo={modo.activo} cambiando={cambiandoModo} onCambiar={cambiarModo} />}
            {LOCAL.fichar && <FicharTablet onFichada={alFichar} recordar={recordarFichar} />}
            <div style={S.perfilPill} className="perfil-ancho"><span style={S.perfilLabel}>{empleadoActual}</span></div>
            
          </div>
        </div>

        <BarraModoPartido activo={modo.activo} quien={modo.quien} cola={cola} esAdmin={veAdmin} perfilNombre={empleadoActual} />

        <div style={S.content}>
          {grupoActivo && grupoActivo.items.length > 1 && (
            <FilaGrupo items={grupoActivo.items} activa={idMas} onElegir={elegirMas}
              aviso={{ 'plata:presupuesto': !presupuesto || presupuesto.estado === 'verde' ? '' : presupuesto.estado === 'rojo' ? ' ⛔' : ' ⚠️' }} />
          )}
          <div style={tabStyle('venta')}>
            {LOCAL.venderSimple ? (
              <VenderSimple articulos={articulos} loadingArticulos={loadingArticulos} usuarios={usuarios} stockMap={stockMap} perfilNombre={empleadoActual} esAdmin={veAdmin}
                onVentaRegistrada={despuesDeVenta} />
            ) : (
            <NuevaVenta promos={promos} articulos={articulos} loadingArticulos={loadingArticulos} usuarios={usuarios} stockMap={stockMap} empleadoFijo={veAdmin ? empleadoActual : null} esAdmin={veAdmin} cargadoPor={empleadoActual}
              modoPartido={modo.activo} masVendidos={modo.masVendidos || []}
              onVentaRegistrada={despuesDeVenta} />
            )}
          </div>
          {tabsVisitadas.has('hoy') && (
            <div style={tabStyle('hoy')}>{LOCAL.hoySimple && !veAdmin ? <HoySimple refreshKey={refreshKey} articulos={articulos} /> : <VentasDelDia soloLectura={esSupervisor} refreshKey={refreshKey} puedeAnular={true} usuarios={usuarios} perfilNombre={empleadoActual} esAdmin={veAdmin} articulos={articulos} verEquilibrio={esAdmin} />}</div>
          )}
          {tabsVisitadas.has('caja') && (
            <div style={tabStyle('caja')}><Suspense fallback={<CargandoSolapa />}><GastosCaja usuarios={usuarios} articulos={articulos} perfilNombre={empleadoActual} onRegistrado={() => setRefreshKey(k => k + 1)} /></Suspense></div>
          )}
          {veAdmin && tabsVisitadas.has('log') && (
            <div style={tabStyle('log')}><Suspense fallback={<CargandoSolapa />}><LogVentas soloLectura={esSupervisor} esAdmin={veAdmin} articulos={articulos} usuarios={usuarios} perfilNombre={empleadoActual} /></Suspense></div>
          )}
          {veAdmin && tabsVisitadas.has('stats') && (
            <div style={tabStyle('stats')}><Suspense fallback={<CargandoSolapa />}><Estadisticas esAdmin={veAdmin} veFinanzas={esAdmin} usuarios={usuarios} perfilNombre={empleadoActual} /></Suspense></div>
          )}
          {tabsVisitadas.has('arts') && (
            <div style={tabStyle('arts')}><Suspense fallback={<CargandoSolapa />}><Articulos soloLectura={esSupervisor} empleado={empleadoActual} esAdmin={veAdmin} /></Suspense></div>
          )}
          {tabsVisitadas.has('conteo') && (
            <div style={tabStyle('conteo')}><Suspense fallback={<CargandoSolapa />}><Conteo articulos={articulos} usuarios={usuarios} perfilNombre={empleadoActual} esAdmin={veAdmin} soloAdmin={esAdmin} onActualizado={() => recalcularStock()} onArticuloEditado={refrescarArticulos} stockMap={stockMap} /></Suspense></div>
          )}
          {tabsVisitadas.has('tutos') && (
            <div style={tabStyle('tutos')}><Suspense fallback={<CargandoSolapa />}><Tutoriales esAdmin={veAdmin} perfilNombre={empleadoActual} version={versionTutos} /></Suspense></div>
          )}
          {veAdmin && tabsVisitadas.has('rota') && (
            <div style={tabStyle('rota')}><Suspense fallback={<CargandoSolapa />}><Rotacion articulos={articulos} stockMap={stockMap} /></Suspense></div>
          )}
          {esAdmin && tabsVisitadas.has('rent') && (
            <div style={tabStyle('rent')}><Suspense fallback={<CargandoSolapa />}><Rentabilidad articulos={articulos} stockMap={stockMap} /></Suspense></div>
          )}
          {hayReposicion && tabsVisitadas.has('repo') && (
            <div style={tabStyle('repo')}><Suspense fallback={<CargandoSolapa />}><Reposicion articulos={articulos} stockMap={stockMap} perfilNombre={empleadoActual} onRevisado={revisarAvisoReposicion} /></Suspense></div>
          )}
          {esAdmin && LOCAL.planillaMP && tabsVisitadas.has('mp') && (
            <div style={tabStyle('mp')}><Suspense fallback={<CargandoSolapa />}><CobrosMP /></Suspense></div>
          )}
          {veAdmin && tabsVisitadas.has('promos') && (
            <div style={tabStyle('promos')}><Suspense fallback={<CargandoSolapa />}><Promos promos={promos} articulos={articulos} perfilNombre={empleadoActual} onCambio={cargarPromos} /></Suspense></div>
          )}
          {veAdmin && tabsVisitadas.has('ing') && (
            <div style={tabStyle('ing')}><Suspense fallback={<CargandoSolapa />}><Ingresos /></Suspense></div>
          )}
          {(veoPlata || veoPresupuesto || veoRegalias) && tabsVisitadas.has('plata') && (
            <div style={tabStyle('plata')}>
              {veoPlata && vistasPlata.has('persona') && <div style={{ display: vistaPlata === 'persona' ? 'flex' : 'none', flexDirection: 'column', flex: 1, overflow: 'hidden' }}><Suspense fallback={<CargandoSolapa />}><PlataPorPersona usuario={empleadoActual} /></Suspense></div>}
              {veoRegalias && vistasPlata.has('regalias') && <div style={{ display: vistaPlata === 'regalias' ? 'flex' : 'none', flexDirection: 'column', flex: 1, overflow: 'hidden' }}><Suspense fallback={<CargandoSolapa />}><Regalias usuario={empleadoActual} /></Suspense></div>}
              {veoPresupuesto && vistasPlata.has('presupuesto') && <div style={{ display: vistaPlata === 'presupuesto' ? 'flex' : 'none', flexDirection: 'column', flex: 1, overflow: 'hidden' }}><Suspense fallback={<CargandoSolapa />}><Presupuesto usuario={empleadoActual} /></Suspense></div>}
            </div>
          )}
          {veoCargaHist && tabsVisitadas.has('hist') && (
            <div style={tabStyle('hist')}><Suspense fallback={<CargandoSolapa />}><CargaHistorica usuario={empleadoActual} /></Suspense></div>
          )}
          {veoMisPagos && tabsVisitadas.has('mios') && (
            <div style={tabStyle('mios')}><Suspense fallback={<CargandoSolapa />}><MisPagos usuario={empleadoActual} /></Suspense></div>
          )}
          {veAdmin && tabsVisitadas.has('pagos') && (
            <div style={tabStyle('pagos')}><Suspense fallback={<CargandoSolapa />}><Pagos empleado={empleadoActual} empleadoFijo={empleadoActual} usuarios={usuarios} stockMap={stockMap} presupuesto={veoPresupuesto ? presupuesto : null} onVerPresupuesto={verPresupuesto} /></Suspense></div>
          )}
          {tabsVisitadas.has('asis') && (
            <div style={tabStyle('asis')}><Suspense fallback={<CargandoSolapa />}><Asistencia usuarios={usuarios} esAdmin={veAdmin} verBonos={esAdmin} perfilNombre={perfilGuardado?.nombre || ''} /></Suspense></div>
          )}
          {veAdmin && tabsVisitadas.has('fich') && (
            <div style={tabStyle('fich')}><Suspense fallback={<CargandoSolapa />}><Fichadas usuarios={usuarios} /></Suspense></div>
          )}
          {veAdmin && tabsVisitadas.has('admin') && (
            <div style={tabStyle('admin')}><Suspense fallback={<CargandoSolapa />}><Administracion perfilNombre={empleadoActual} /></Suspense></div>
          )}
        </div>

        <nav style={S.nav} aria-label="Secciones">
          <span aria-hidden="true" className="nav-marca" style={{ width: `${100 / (tabs.length + (tabsMas.length > 0 ? 1 : 0))}%`, transform: `translateX(${100 * (tabs.some(t => t.id === tab) ? tabs.findIndex(t => t.id === tab) : tabs.length)}%)` }} />
          {tabs.map(t => (
            <button key={t.id} style={{ ...S.navBtn, ...(tab === t.id ? S.navBtnActive : {}) }} onClick={() => handleTabChange(t.id)}>
              <span style={LOCAL.barraGrande ? S.navIconGrande : S.navIcon}>{t.icon}</span>
              <span style={LOCAL.barraGrande ? S.navLabelGrande : S.navLabel}>{t.label}</span>
            </button>
          ))}
          {tabsMas.length > 0 && (
            <button style={{ ...S.navBtn, ...(grupoActivo || menuMasAbierto ? S.navBtnActive : {}) }} onClick={() => setMenuMasAbierto(v => !v)} aria-expanded={menuMasAbierto}>
              <span style={S.navIcon}>{grupoActivo ? grupoActivo.icon : '☰'}</span>
              <span style={S.navLabel}>{grupoActivo ? grupoActivo.label : 'Más'}</span>
            </button>
          )}
        </nav>
      </div>
      {cambiandoCodigo && <CambiarCodigo nombre={perfilGuardado?.nombre || ''} onListo={codigoCambiado} onCerrar={() => setCambiandoCodigo(false)} />}
      {menuMasAbierto && <MenuMas grupos={gruposMas} tabActual={idMas} onElegir={elegirGrupo} onCerrar={() => setMenuMasAbierto(false)} />}
    </>
  )
}

export const CSS_GLOBAL = `
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  :root { ${cssVariablesTema()} }
  html, body, #root { height: 100%; width: 100%; background: var(--bg); color: var(--text); -webkit-font-smoothing: antialiased; overflow: hidden; }
  body, button, input, select, textarea { font-family: Barlow, sans-serif; }
  button { transition: opacity 0.12s, background-color 0.16s, color 0.16s; }
  button:active { opacity: 0.7; }
  button:focus-visible, input:focus-visible, select:focus-visible { outline: 3px solid var(--text); outline-offset: 2px; }
  input::placeholder { color: var(--muted); opacity: 1; }
  ${CSS_TEMA}
  select option { background: var(--surface); color: var(--text); }
  ::-webkit-scrollbar { width: 3px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: var(--border); border-radius: 2px; }
`

const S = {
  avisoIcono: { position:'relative', minWidth:44, height:44, padding:'0 10px', display:'flex', alignItems:'center', justifyContent:'center', gap:8, border:'none', borderRadius:6, background:'var(--surface2)', color:'var(--text)', fontFamily:'Barlow, sans-serif', fontWeight:600, fontSize:16, cursor:'pointer', whiteSpace:'nowrap' },
  // Urgente: el botón entero en coral. Lo demás, solo el número en naranja.
  avisoFuerte: { background:'var(--mal)', color:'var(--on-accent)' },
  avisoCant: { position:'absolute', top:-6, right:-6, minWidth:20, height:20, padding:'0 5px', borderRadius:10, background:'var(--aviso)', color:'var(--on-accent)', boxShadow:'0 0 0 2px var(--header-bg)', fontFamily:'Barlow, sans-serif', fontWeight:700, fontSize:13, lineHeight:'20px', textAlign:'center' },
  avisoCantFuerte: { background:'var(--text)' },
  app: { height:'100%', display:'flex', flexDirection:'column', overflow:'hidden' },
  header: { display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, minHeight:60, padding:'8px 14px 8px 20px', background:'var(--header-bg)', flexShrink:0 },
  logo: { display:'flex', flexDirection:'column', justifyContent:'center', gap:1, cursor:'pointer', userSelect:'none' },
  logoTodo: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:26, lineHeight:1, color:'var(--text)', whiteSpace:'nowrap' },
  logoBoca: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:24, color:'var(--accent-text)' },
  headerRight: { display:'flex', alignItems:'center', gap:8, minWidth:0 },
  vencOverlay: { position:'fixed', inset:0, background:'rgba(0,0,0,0.6)', zIndex:400, display:'flex', alignItems:'center', justifyContent:'center', padding:16 },
  vencCaja: { background:'var(--surface)', border:'1px solid transparent', borderRadius:6, padding:20, maxWidth:460, width:'100%', fontFamily:'Barlow, sans-serif', color:'var(--text)' },
  vencTit: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:20, color:'var(--accent-text)', marginBottom:12 },
  vencFila: { padding:'8px 0', borderBottom:'1px solid var(--border)', fontSize:15, lineHeight:1.4 },
  vencSub: { fontSize:13, color:'var(--muted)', marginTop:4 },
  vencBtn: { flex:2, padding:'10px 14px', borderRadius:6, border:'none', background:'var(--accent)', color:'var(--on-accent)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:17, cursor:'pointer' },
  vencBtnSec: { flex:1, padding:'10px 14px', borderRadius:6, border:'1px solid var(--border)', background:'none', color:'var(--text)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:16, cursor:'pointer' },
  // Con varias líneas si no entran: que nunca quede una solapa escondida a un costado
  filaGrupo: { display:'flex', flexWrap:'wrap', columnGap:26, padding:'0 20px', flexShrink:0, borderBottom:'1px solid var(--border)' },
  tabGrupo: { minHeight:48, padding:0, borderWidth:'0 0 3px', borderStyle:'solid', borderColor:'transparent', background:'none', color:'var(--muted)', fontFamily:'Barlow, sans-serif', fontWeight:500, fontSize:17, cursor:'pointer', whiteSpace:'nowrap' },
  tabGrupoOn: { borderColor:'var(--text)', color:'var(--text)', fontWeight:600 },
  avisoPreciosPill: { fontFamily:'Barlow, sans-serif', fontWeight:600, fontSize:15, minHeight:40, color:'var(--text)', background:'var(--surface2)', border:'none', borderRadius:6, padding:'0 12px', cursor:'pointer', whiteSpace:'nowrap' },
  perfilPill: { padding:'0 8px' },
  perfilLabel: { fontFamily:'Barlow, sans-serif', fontWeight:500, fontSize:16, color:'var(--header-text)' },
  loadingPill: { fontFamily:'Barlow, sans-serif', fontSize:13, color:'var(--muted)', background:'var(--bg)', padding:'3px 10px', borderRadius:6, border:'1px solid var(--border)' },
  content: { flex:1, overflow:'hidden', display:'flex', flexDirection:'column', position:'relative' },
  nav: { position:'relative', display:'flex', height:68, background:'var(--barra)', flexShrink:0 },
  navBtn: { position:'relative', flex:'1 1 0', minWidth:0, display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:4, padding:0, background:'none', border:'none', cursor:'pointer', color:'var(--muted)' },
  navBtnActive: { color:'var(--text)' },
  navBar: { position:'absolute', top:0, left:'50%', transform:'translateX(-50%)', width:32, height:2, background:'var(--accent)', borderRadius:'0 0 3px 3px' },
  navIcon: { fontSize:24, lineHeight:1 },
  navIconGrande: { fontSize:30, lineHeight:1.1 },
  navLabelGrande: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:20, paddingBottom:4 },
  navLabel: { fontFamily:'Barlow, sans-serif', fontWeight:500, fontSize:'clamp(11.5px, 3vw, 14px)', whiteSpace:'nowrap' },
  setupOverlay: { height:'100%', display:'flex', alignItems:'center', justifyContent:'center', background:'var(--bg)' },
  setupBox: { display:'flex', flexDirection:'column', alignItems:'center', gap:20, padding:32, maxWidth:380, width:'100%' },
  setupLogo: { display:'flex', alignItems:'baseline', gap:6 },
  setupTitle: { fontFamily:'Barlow, sans-serif', fontWeight:600, fontSize:22, color:'var(--text)' },
  setupSub: { fontFamily:'Barlow, sans-serif', fontSize:16, color:'var(--muted)', textAlign:'center', lineHeight:1.5 },
  setupBtns: { display:'flex', flexDirection:'column', gap:10, width:'100%' },
  setupBtn: { width:'100%', display:'flex', justifyContent:'space-between', alignItems:'center', padding:'18px 20px', background:'var(--surface2)', border:'none', borderRadius:6, cursor:'pointer', gap:8 },
  setupBtnLabel: { fontFamily:'Barlow, sans-serif', fontWeight:600, fontSize:20, color:'var(--text)' },
  setupBtnDesc: { fontFamily:'Barlow, sans-serif', fontSize:14, color:'var(--muted)' },
}
