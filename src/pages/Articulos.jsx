// src/pages/Articulos.jsx
import { MostrarMas, OrdenarPor, R, Renglon, useCelular } from '../components/Renglones.jsx'
import { Esqueleto, usePrimeraCarga, clasePagina } from '../tema/tema.jsx'
import { urlLiviana, comprimirImagen } from '../lib/comprimirImagen.js'
import { useState, useEffect, useRef, useMemo } from 'react'
import { parseMonto as numArs } from '../lib/montos.js'
import ModalArticulo from '../components/ModalArticulo.jsx'
import DesgloseStock from '../components/DesgloseStock.jsx'
import DetalleArticulo from '../components/DetalleArticulo.jsx'
import TallesArticulo from '../components/TallesArticulo.jsx'
import { aModelo } from '../lib/talles.js'
import ReenviarAvisos from '../components/ReenviarAvisos.jsx'
import { GRUPOS_INICIALES } from '../lib/gruposIniciales.js'
import { cargarGruposIniciales, getArticulosAdmin, generarIdArticulo, agregarArticulo, editarArticulo, calcularStockTodos, esCostoEstimado, coincideCodigoProv } from '../api/sheets.js'

const CLOUDINARY_CLOUD = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME
const CLOUDINARY_PRESET = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET

const FORM_VACIO = {
  id: '', nombre: '', stockInicial: '0', info: '',
  disponibilidad: 'ACTIVO', foto: '',
  precioUnitario: '0', costoUnitario: '0',
  cantidadReponer: '0', stockCierre: '0', stockActual: '0',
}

async function subirFotoCloudinary(file) {
  // la foto se achica antes de subirla (ver src/lib/comprimirImagen.js); la URL que se guarda es la original
  const liviana = await comprimirImagen(file)
  const formData = new FormData()
  formData.append('file', liviana)
  formData.append('upload_preset', CLOUDINARY_PRESET)
  const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD}/image/upload`, {
    method: 'POST',
    body: formData,
  })
  if (!res.ok) throw new Error('Error al subir foto')
  const data = await res.json()
  return data.secure_url
}

export default function Articulos({ empleado = '', esAdmin = false, soloLectura = false }) {
  // soloLectura (Supervisor): ve todo como un Admin, pero sin crear ni editar artículos
  const puedeEditar = esAdmin && !soloLectura
  const [articulos, setArticulos] = useState([])
  const [loading, setLoading] = useState(true)
  const celular = useCelular()
  const [cuantos, setCuantos] = useState(40)
  const [error, setError] = useState(null)
  const [busqueda, setBusqueda] = useState('')
  const [orden, setOrden] = useState({ col: null, dir: 'asc' })
  const [desglose, setDesglose] = useState(null) // artículo cuyo stock se está explicando
  const [detalle, setDetalle] = useState(null)   // artículo que se está mirando (tocando su renglón)
  const [reenviando, setReenviando] = useState(false)
  const [cargandoGrupos, setCargandoGrupos] = useState(false)
  const [filtroDisp, setFiltroDisp] = useState('ACTIVO')
  const [modalAbierto, setModalAbierto] = useState(false)
  const [editando, setEditando] = useState(null)
  const [form, setForm] = useState(FORM_VACIO)
  const [saving, setSaving] = useState(false)
  const [uploadingFoto, setUploadingFoto] = useState(false)
  const [toast, setToast] = useState(null)
  const [stockMap, setStockMap] = useState({}) // articuloId -> stockActualCalculado
  const [loadingStock, setLoadingStock] = useState(false)
  const [stockContado, setStockContado] = useState({}) // articuloId -> se contó alguna vez
  const [tallesDe, setTallesDe] = useState(null)        // modelo abierto en "Talles"
  // Un modelo separado por talle muestra como stock la suma de sus talles
  const stockLista = useMemo(() => aModelo({ articulos, stockMap }).stockMap || stockMap, [articulos, stockMap])
  const fileInputCamara = useRef(null)
  const fileInputGaleria = useRef(null)

  useEffect(() => { cargar() }, [])

  async function cargar() {
    setLoading(true)
    setError(null)
    try {
      const data = await getArticulosAdmin()
      setArticulos(data)
      // Calcular stock dinámico en background
      setLoadingStock(true)
      calcularStockTodos(data).then(conStock => {
        const map = {}, contados = {}
        conStock.forEach(a => { map[a.id] = a.stockActualCalculado; contados[a.id] = a.stockContado })
        setStockMap(map)
        setStockContado(contados)
        setLoadingStock(false)
      }).catch(() => setLoadingStock(false))
    } catch (e) {
      console.error(e)
      setError(`No se pudo cargar los artículos. (${e?.message || 'error desconocido'})`)
    } finally {
      setLoading(false)
    }
  }

  async function abrirNuevo() {
    const nuevoId = await generarIdArticulo()
    setForm({ ...FORM_VACIO, id: nuevoId })
    setEditando(null)
    setModalAbierto(true)
  }

  function abrirEditar(art) {
    setForm({
      id: art.id, nombre: art.nombre, stockInicial: art.stockInicial,
      info: art.info, disponibilidad: art.disponibilidad, foto: art.foto,
      precioUnitario: art.precioUnitario, costoUnitario: art.costoUnitario,
      cantidadReponer: art.cantidadReponer, stockCierre: art.stockCierre,
      stockActual: art.stockActual, grupo: art.grupo || '',
      tipoManual: art.tipoManual || '', tipoManualAntes: art.tipoManual || '',
    })
    setEditando(art)
    setModalAbierto(true)
  }

  async function handleFotoSeleccionada(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setUploadingFoto(true)
    try {
      const url = await subirFotoCloudinary(file)
      setForm(f => ({ ...f, foto: url }))
      showToast('Foto subida ✓', 'success')
    } catch (err) {
      showToast('Error al subir la foto', 'error')
    } finally {
      setUploadingFoto(false)
      e.target.value = ''
    }
  }

  async function guardar() {
    if (!form.id.trim() || !form.nombre.trim()) {
      showToast('ID y Nombre son obligatorios', 'error')
      return
    }
    setSaving(true)
    try {
      if (editando) {
        await editarArticulo(editando.rowNum, form, empleado)
        showToast('Artículo actualizado', 'success')
      } else {
        await agregarArticulo(form, empleado)
        showToast('Artículo creado', 'success')
      }
      setModalAbierto(false)
      await cargar()
    } catch (e) {
      showToast('Error al guardar', 'error')
    } finally {
      setSaving(false)
    }
  }

  function showToast(msg, type, ms = 3000) {
    setToast({ msg, type })
    setTimeout(() => setToast(null), ms)
  }

  // Sin costo = costo vacío o en $0 (solo se marca para administradores)
  const sinCosto = a => numArs(a.costoUnitario) <= 0
  const [soloSinCosto, setSoloSinCosto] = useState(false)
  // Costo estimado = el costo lo puso el script de costos (columna P de ARTICULOS)
  const [soloEstimado, setSoloEstimado] = useState(false)
  const enFiltroDisp = a => filtroDisp === 'TODOS' || (filtroDisp === 'ACTIVO') === (a.disponibilidad?.toUpperCase() === 'ACTIVO')
  const cantEstimados = articulos.filter(a => esCostoEstimado(a.origenCosto) && enFiltroDisp(a)).length
  const hayEstimados = articulos.some(a => esCostoEstimado(a.origenCosto))

  const nombreDe = id => articulos.find(a => a.id === id)?.nombre || ''
  const normalizr = str => str.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  // Orden: por defecto, el de la planilla. Tocar el título de una columna ordena por ella; de nuevo, invierte.
  const COLS = {
    id: { label: 'SKU', valor: a => a.id, texto: true },
    nombre: { label: 'Nombre', valor: a => a.nombre, texto: true },
    precio: { label: 'Precio', valor: a => numArs(a.precioUnitario) },
    costo: { label: 'Costo', valor: a => numArs(a.costoUnitario) },
    stock: { label: 'Stock actual', valor: a => a.unificadoEn ? null : (stockLista[a.id] ?? null) },
    estado: { label: 'Estado', valor: a => a.disponibilidad?.toUpperCase() === 'ACTIVO' ? 'ACTIVO' : 'INACTIVO', texto: true },
  }
  const ordenar = lista => {
    const c = COLS[orden.col]; if (!c) return lista
    const sgn = orden.dir === 'asc' ? 1 : -1
    return [...lista].sort((a, b) => {
      const va = c.valor(a), vb = c.valor(b)
      if (va == null || vb == null) return va == null && vb == null ? 0 : va == null ? 1 : -1 // sin dato, siempre al final
      return (c.texto ? String(va).localeCompare(String(vb), 'es', { numeric: true }) : va - vb) * sgn
    })
  }
  const ordenarPor = col => setOrden(o => o.col === col ? (o.dir === (COLS[col].texto ? 'asc' : 'desc') ? { col, dir: COLS[col].texto ? 'desc' : 'asc' } : { col: null, dir: 'asc' }) : { col, dir: COLS[col].texto ? 'asc' : 'desc' })
  const thOrden = col => {
    const activa = orden.col === col
    return (
      <th style={{ ...S.th, cursor: 'pointer', userSelect: 'none', ...(activa ? { color:'var(--accent-text)' } : {}) }} onClick={() => ordenarPor(col)} title="Tocá para ordenar" aria-sort={activa ? (orden.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
        {COLS[col].label}<span style={{ marginLeft: 4, opacity: activa ? 1 : 0.3 }}>{activa ? (orden.dir === 'asc' ? '▲' : '▼') : '↕'}</span>
      </th>
    )
  }

  const articulosFiltrados = ordenar(articulos
    .filter(a => esAdmin || a.disponibilidad?.toUpperCase() === 'ACTIVO')
    .filter(a => {
      if (filtroDisp === 'ACTIVO') return a.disponibilidad?.toUpperCase() === 'ACTIVO'
      if (filtroDisp === 'INACTIVO') return a.disponibilidad?.toUpperCase() !== 'ACTIVO'
      return true
    })
    .filter(a => !(esAdmin && soloSinCosto) || sinCosto(a))
    .filter(a => !(esAdmin && soloEstimado) || esCostoEstimado(a.origenCosto))
    .filter(a => {
      if (!busqueda.trim()) return true
      const q = normalizr(busqueda)
      return normalizr(a.nombre).includes(q) || normalizr(a.id).includes(q) || normalizr(a.grupo || '').includes(q) || coincideCodigoProv(a.id, busqueda)
    }))

  const primera = usePrimeraCarga(loading, error)
  if (primera) return <Esqueleto titulo="Artículos" />

  if (error) return (
    <div style={S.center}>
      <div style={S.errorText}>{error}</div>
      <button style={S.retryBtn} onClick={cargar}>Reintentar</button>
    </div>
  )

  return (
    <div className={clasePagina(loading)} style={S.page}>
      {toast && (
        <div style={{...S.toast, ...(toast.type==='error' ? S.toastError : S.toastSuccess)}}>
          {toast.msg}
        </div>
      )}

      <div style={S.header}>
        <div style={S.headerTitle}>Artículos</div>
        <div style={{display:'flex', gap:8}}>
          <button style={S.refreshBtn} onClick={cargar}><span className="giro">↻</span></button>
          {puedeEditar && <button style={{...S.newBtn, background:'none', border:'1px solid var(--accent)', color:'var(--accent-text)'}} onClick={() => setReenviando(true)} title="Volver a mostrar en la tablet los artículos nuevos y los cambios de precio">📢 Reenviar avisos</button>}
          {puedeEditar && <button style={S.newBtn} onClick={abrirNuevo}>+ Nuevo</button>}
        </div>
      </div>

      <div style={S.filtrosRow}>
        <div style={S.searchWrap}>
          <span style={S.searchIcon}>⌕</span>
          <input style={S.searchInput} value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar nombre o SKU..." />
          {busqueda && <button style={S.clearBtn} onClick={() => setBusqueda('')}>✕</button>}
        </div>
        {esAdmin && <div style={S.dispTabs}>
          {['TODOS','ACTIVO','INACTIVO'].map(f => (
            <button key={f} style={{...S.dispTab, ...(filtroDisp===f ? S.dispTabActive : {})}} onClick={() => setFiltroDisp(f)}>{{ TODOS: 'Todos', ACTIVO: 'Activos', INACTIVO: 'Inactivos' }[f] || f}</button>
          ))}
        </div>}
        {esAdmin && (
          <button style={{...S.dispTab, ...S.sinCostoTab, ...(soloSinCosto ? S.sinCostoTabActivo : {})}} onClick={() => { setSoloSinCosto(v => !v); setSoloEstimado(false) }} aria-pressed={soloSinCosto}>
            Sin costo ({articulos.filter(a => sinCosto(a) && enFiltroDisp(a)).length})
          </button>
        )}
        {esAdmin && hayEstimados && (
          <button style={{...S.dispTab, ...S.estimadoTab, ...(soloEstimado ? S.estimadoTabActivo : {})}} onClick={() => { setSoloEstimado(v => !v); setSoloSinCosto(false) }} aria-pressed={soloEstimado}
            title="Artículos cuyo costo lo calculó el script de costos estimados. Al cargarles el costo real, salen de esta lista.">
            Costo estimado ({cantEstimados})
          </button>
        )}
      </div>

      {puedeEditar && !loading && articulos.length > 0 && !articulos.some(a => a.grupo) && (
        <div style={S.gruposBanner}>
          <div style={{ flex: 1 }}>
            <b>🔗 Grupos listos para cargar:</b> {Object.entries(GRUPOS_INICIALES).map(([g, ids]) => `${g} (${ids.length})`).join(' · ')}.
            <div style={{ color: 'var(--muted)', fontSize:13, marginTop: 2 }}>Se guardan en la columna GRUPO de ARTICULOS. Después se cambian editando cada artículo.</div>
          </div>
          <button style={S.newBtn} disabled={cargandoGrupos} onClick={async () => {
            setCargandoGrupos(true)
            try { const n = await cargarGruposIniciales(GRUPOS_INICIALES, empleado); showToast(`${n} artículos agrupados ✓`, 'success'); await cargar() }
            catch (e) { console.error(e); showToast('No se pudieron cargar los grupos', 'error') }
            finally { setCargandoGrupos(false) }
          }}>{cargandoGrupos ? 'Cargando…' : 'Cargar grupos'}</button>
        </div>
      )}

      <div style={S.conteo}>{articulosFiltrados.length} artículos</div>

      {celular && (
        <div style={R.lista}>
          <OrdenarPor valor={orden.col || ''} opciones={[['', 'Código'], ['nombre', 'Nombre'], ['precio', 'Precio más alto'], ['stock', 'Menos stock']]} onCambio={col => { setOrden({ col: col || null, dir: col === 'precio' ? 'desc' : 'asc' }); setCuantos(40) }} />
          {!articulosFiltrados.length && <div style={S.emptyText}>{busqueda ? `No hay artículos con "${busqueda}".` : 'No hay artículos con ese filtro.'}</div>}
          {articulosFiltrados.slice(0, cuantos).map(art => {
            const activo = art.disponibilidad?.toUpperCase() === 'ACTIVO', st = stockLista[art.id]
            return (
              <Renglon key={art.rowNum} foto={art.foto} nombre={art.nombre} apagado={!activo} onClick={() => setDetalle(art)} label={`Ver el detalle de ${art.nombre}`}
                sub={<>{art.id}{!activo && ', inactivo'}{esAdmin && !sinCosto(art) && `, costo $${numArs(art.costoUnitario).toLocaleString('es-AR')}${esCostoEstimado(art.origenCosto) ? ' estimado' : ''}`}{esAdmin && sinCosto(art) && <span style={{ color:'var(--aviso)' }}>, sin costo cargado</span>}</>}
                monto={`$${numArs(art.precioUnitario).toLocaleString('es-AR')}`}
                nota={art.unificadoEn ? `En ${art.unificadoEn}` : loadingStock ? 'Contando…' : st == null ? '' : st < 0 ? `Stock ${st}` : st === 0 ? 'Sin stock' : st === 1 ? 'Queda 1' : `Quedan ${st}`}
                colorNota={!art.unificadoEn && !loadingStock && st != null && st <= 3 ? 'var(--mal)' : undefined} />
            )
          })}
          <MostrarMas faltan={articulosFiltrados.length - cuantos} tanda={40} onClick={() => setCuantos(n => n + 40)} />
        </div>
      )}

      {!celular && <div style={S.tableWrap}>
        <table style={S.table}>
          <thead>
            <tr>
              <th style={S.th}>Foto</th>
              {thOrden('id')}
              {thOrden('nombre')}
              {thOrden('precio')}
              {esAdmin && thOrden('costo')}
              {thOrden('stock')}
              {thOrden('estado')}
              {puedeEditar && <th style={S.th}></th>}
            </tr>
          </thead>
          <tbody>
            {articulosFiltrados.map(art => {
              const activo = art.disponibilidad?.toUpperCase() === 'ACTIVO'
              return (
                <tr key={art.rowNum} style={{...S.tr, cursor:'pointer', ...(!activo ? S.trInactivo : {})}}
                  onClick={() => setDetalle(art)} tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') setDetalle(art) }}
                  title="Ver el detalle" aria-label={`Ver el detalle de ${art.nombre}`}>
                  <td style={S.td}>
                    <div style={S.fotoBox}>
                      <span style={{fontSize:16}}>📦</span>
                      {art.foto && <img src={urlLiviana(art.foto, 300)} alt="" style={S.foto} onError={e => e.currentTarget.style.display='none'} />}
                    </div>
                  </td>
                  <td style={{...S.td, ...S.tdSku}}>{art.id}</td>
                  <td style={{...S.td, ...S.tdNombre}}>
                    {art.nombre}
                    {art.grupo && <div style={S.grupoTag} title="Grupo: se suma con los otros modelos en Rotación">🔗 {art.grupo}</div>}
                    {art.unificadoEn && <div style={S.unificadoTag}>⇢ Unificado en {art.unificadoEn}{nombreDe(art.unificadoEn) ? ` · ${nombreDe(art.unificadoEn)}` : ''}</div>}
                    {esAdmin && sinCosto(art) && <div style={S.avisoSinCosto}>⚠ Sin costo unitario cargado</div>}
                  </td>
                  <td style={S.td}>${numArs(art.precioUnitario).toLocaleString('es-AR')}</td>
                  {esAdmin && <td style={{...S.td, color:'var(--muted)'}} title={art.origenCosto || undefined}>
                    ${numArs(art.costoUnitario).toLocaleString('es-AR')}
                    {esCostoEstimado(art.origenCosto) && <div style={S.estimadoTag}>estimado</div>}
                  </td>}
                  <td style={{...S.td, textAlign:'center'}}>
                    {art.unificadoEn ? <span style={{color:'var(--muted)', fontSize:13}} title="Su stock se suma al artículo en el que se unificó">→ {art.unificadoEn}</span> : loadingStock
                      ? <span style={{color:'var(--muted)', fontSize:13}}>...</span>
                      : <span style={{
                          fontFamily:'Barlow Condensed, sans-serif',
                          fontWeight:700,
                          fontSize:16,
                          color: (stockLista[art.id] ?? 0) <= 0 ? 'var(--mal)' : (stockLista[art.id] ?? 0) <= 3 ? 'var(--aviso)' : 'var(--success)'
                        }}>
                          {esAdmin && stockLista[art.id] != null
                            ? <button style={S.stockBtn} onClick={e => { e.stopPropagation(); setDesglose(art) }} title="¿De dónde sale este número?">{stockLista[art.id]} <span style={{fontSize:13, opacity:0.7}}>ⓘ</span></button>
                            : stockLista[art.id] ?? '—'}
                        </span>
                    }
                    {!loadingStock && stockContado[art.id] === false && <div style={{fontFamily:'Barlow, sans-serif', fontSize:13, color:'var(--muted)'}} title="Todavía no se contó: el número no es confiable">sin contar</div>}
                  </td>
                  <td style={S.td}>
                    {/* Solo se muestra: el estado se cambia desde ✏️ Editar (así no se toca por error) */}
                    <span style={{...S.toggleBtn, ...(activo ? S.toggleActivo : S.toggleInactivo), cursor:'default'}}>{activo ? 'Activo' : 'Inactivo'}</span>
                  </td>
                  {puedeEditar && <td style={S.td}>
                    <button style={S.editBtn} onClick={e => { e.stopPropagation(); abrirEditar(art) }}>✏️</button>
                  </td>}
                </tr>
              )
            })}
          </tbody>
        </table>
        {articulosFiltrados.length === 0 && <div style={S.emptyText}>Sin resultados</div>}
      </div>}

      {reenviando && (
        <ReenviarAvisos articulos={articulos} empleado={empleado} onCerrar={() => setReenviando(false)}
          onListo={msg => { setReenviando(false); showToast(msg, 'success', 6000) }} />
      )}
      {detalle && (
        <DetalleArticulo art={detalle} articulos={articulos} stockMap={stockMap} stockContado={stockContado}
          esAdmin={esAdmin} puedeEditar={puedeEditar} onCerrar={() => setDetalle(null)}
          onEditar={a => { setDetalle(null); abrirEditar(a) }} onDesglose={a => setDesglose(a)}
          onTalles={a => { setDetalle(null); setTallesDe(a) }} />
      )}
      {tallesDe && (
        <TallesArticulo padre={articulos.find(a => a.id === tallesDe.id) || tallesDe} articulos={articulos} stockMap={stockMap} empleado={empleado}
          onCerrar={() => setTallesDe(null)} onListo={async msg => { if (msg) showToast(msg, 'success', 6000); await cargar() }} />
      )}
      {desglose && <DesgloseStock art={desglose} onCerrar={() => setDesglose(null)} />}

      {/* Modal formulario */}
      {modalAbierto && (
        <ModalArticulo
          inicial={form} editando={editando} empleado={empleado} articulos={articulos} stockMap={stockMap}
          onCerrar={() => setModalAbierto(false)}
          onGuardado={async (_, mensaje) => { showToast(mensaje || (editando ? 'Artículo actualizado' : 'Artículo creado'), 'success', mensaje ? 7000 : 3000); setModalAbierto(false); await cargar() }}
        />
      )}
    </div>
  )
}

const S = {
  gruposBanner: { display:'flex', alignItems:'center', gap:12, margin:'10px 16px 0', padding:'10px 14px', background:'color-mix(in srgb, var(--info) 8%, transparent)', border:'1px solid var(--info)', borderRadius:6, fontFamily:'Barlow, sans-serif', fontSize:14, color:'var(--text)' },
  stockBtn: { background:'none', border:'none', padding:0, color:'inherit', font:'inherit', cursor:'pointer', textDecoration:'underline dotted', textUnderlineOffset:3 },
  unificadoTag: { fontFamily:'Barlow, sans-serif', fontSize:13, color:'var(--aviso)', marginTop:2 },
  grupoTag: { fontFamily:'Barlow, sans-serif', fontSize:13, color:'var(--info)', marginTop:2 },
  page: { display:'flex', flexDirection:'column', height:'100%', overflowY:'auto', position:'relative' },
  center: { display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', height:'100%', gap:12 },
  loadingText: { fontFamily:'Barlow Condensed, sans-serif', fontSize:22, color:'var(--muted)' },
  errorText: { fontFamily:'Barlow, sans-serif', fontSize:16, color:'var(--mal)', textAlign:'center' },
  retryBtn: { background:'var(--surface)', border:'1px solid transparent', borderRadius:6, color:'var(--text)', fontFamily:'Barlow, sans-serif', fontSize:15, padding:'10px 24px', cursor:'pointer' },
  toast: { position:'fixed', top:16, left:'50%', transform:'translateX(-50%)', zIndex:400, padding:'12px 28px', borderRadius:6, fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:18, whiteSpace:'nowrap', boxShadow:'0 4px 20px rgba(0,0,0,0.5)' },
  toastSuccess: { background:'var(--success)', color:'var(--on-accent)' },
  toastError: { background:'var(--mal)', color:'var(--on-accent)' },
  header: { flexWrap:'wrap', rowGap:10, columnGap:10, display:'flex', alignItems:'center', justifyContent:'space-between', padding:'16px 20px 12px', borderBottom:'none', flexShrink:0 },
  headerTitle: { fontFamily:'Barlow, sans-serif', fontWeight:600, fontSize:20, color:'var(--accent-text)' },
  refreshBtn: { background:'var(--surface)', border:'1px solid transparent', borderRadius:6, color:'var(--text)', fontSize:22, width:40, height:40, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center' },
  newBtn: { background:'var(--accent)', border:'none', borderRadius:6, color:'var(--on-accent)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:16, padding:'0 20px', height:40, cursor:'pointer' },
  filtrosRow: { display:'flex', alignItems:'center', gap:10, padding:'10px 20px 6px', flexWrap:'wrap' },
  searchWrap: { display:'flex', alignItems:'center', flex:1, minWidth:200, background:'var(--surface)', border:'1px solid transparent', borderRadius:6, padding:'0 12px' },
  searchIcon: { fontSize:18, color:'var(--muted)' },
  searchInput: { flex:1, background:'none', border:'none', outline:'none', color:'var(--text)', fontFamily:'Barlow, sans-serif', fontSize:15, padding:'8px 6px' },
  clearBtn: { background:'none', border:'none', color:'var(--muted)', cursor:'pointer', fontSize:14 },
  dispTabs: { display:'flex', gap:4 },
  dispTab: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, padding:'7px 14px', background:'var(--surface)', border:'1px solid transparent', borderRadius:6, color:'var(--muted)', cursor:'pointer' },
  dispTabActive: { background:'color-mix(in srgb, var(--accent) 7%, transparent)', border:'1px solid var(--accent)', color:'var(--accent-text)' },
  conteo: { fontFamily:'Barlow, sans-serif', fontSize:13, color:'var(--muted)', padding:'2px 20px 6px' },
  tableWrap: { flex:1, overflowX:'auto', padding:'0 20px 20px' },
  table: { width:'100%', borderCollapse:'collapse' },
  th: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, color:'var(--muted)', padding:'8px 10px', borderBottom:'1px solid var(--border)', textAlign:'left', background:'var(--surface)', position:'sticky', top:0, zIndex:1, whiteSpace:'nowrap' },
  td: { fontFamily:'Barlow, sans-serif', fontSize:14, color:'var(--text)', padding:'8px 10px', borderBottom:'1px solid var(--border)', verticalAlign:'middle' },
  tdSku: { fontFamily:'Barlow Condensed, sans-serif', fontSize:13, color:'var(--muted)', whiteSpace:'nowrap' },
  tdNombre: { maxWidth:250 },
  tr: { cursor:'default' },
  trInactivo: { opacity:0.45 },
  fotoBox: { width:40, height:40, borderRadius:6, overflow:'hidden', background:'var(--surface2)', border:'1px solid transparent', position:'relative', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 },
  foto: { position:'absolute', inset:0, width:'100%', height:'100%', objectFit:'cover' },
  toggleBtn: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, padding:'3px 10px', borderRadius:6, border:'none', cursor:'pointer' },
  toggleActivo: { background:'color-mix(in srgb, var(--success) 15%, transparent)', color:'var(--success)' },
  toggleInactivo: { background:'color-mix(in srgb, var(--mal) 15%, transparent)', color:'var(--mal)' },
  editBtn: { background:'none', border:'1px solid var(--border)', borderRadius:6, fontSize:16, padding:'4px 8px', cursor:'pointer' },
  emptyText: { fontFamily:'Barlow, sans-serif', color:'var(--muted)', textAlign:'center', padding:40, fontSize:16 },
  overlay: { position:'fixed', inset:0, background:'var(--overlay)', display:'flex', alignItems:'flex-end', justifyContent:'center', zIndex:300 },
  modal: { background:'var(--surface)', borderRadius:'6px 6px 0 0', width:'100%', maxWidth:600, maxHeight:'90vh', display:'flex', flexDirection:'column', overflow:'hidden' },
  modalHeader: { display:'flex', justifyContent:'space-between', alignItems:'center', padding:'20px 24px 14px', borderBottom:'1px solid var(--border)', flexShrink:0 },
  modalTitle: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:22, color:'var(--accent-text)' },
  closeBtn: { background:'none', border:'none', color:'var(--muted)', fontSize:20, cursor:'pointer' },
  formScroll: { flex:1, overflowY:'auto', padding:'16px 24px', display:'flex', flexDirection:'column', gap:14 },
  fieldGroup: { display:'flex', flexDirection:'column', gap:6 },
  fieldRow: { display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 },
  label: { fontFamily:'Barlow Condensed, sans-serif', fontSize:13, color:'var(--accent-text)', fontWeight:700 },
  input: { background:'var(--surface2)', border:'1px solid transparent', borderRadius:6, color:'var(--text)', fontFamily:'Barlow, sans-serif', fontSize:16, padding:'10px 12px', outline:'none' },
  textarea: { background:'var(--surface2)', border:'1px solid transparent', borderRadius:6, color:'var(--text)', fontFamily:'Barlow, sans-serif', fontSize:15, padding:'10px 12px', outline:'none', resize:'vertical' },
  dispBtns: { display:'flex', gap:8 },
  dispBtnOpt: { flex:1, padding:'10px', background:'var(--surface2)', border:'1px solid transparent', borderRadius:6, color:'var(--muted)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:15, cursor:'pointer' },
  dispBtnOptActive: { background:'color-mix(in srgb, var(--accent) 7%, transparent)', border:'1px solid var(--accent)', color:'var(--accent-text)' },
  fotoPreviewWrap: { width:'100%', height:160, borderRadius:6, overflow:'hidden', background:'var(--surface2)', border:'1px solid transparent', display:'flex', alignItems:'center', justifyContent:'center' },
  fotoPreviewImg: { width:'100%', height:'100%', objectFit:'cover' },
  fotoPreviewVacio: { display:'flex', alignItems:'center', justifyContent:'center', width:'100%', height:'100%' },
  fotoBtns: { display:'flex', gap:8, marginTop:6 },
  fotoBtn: { flex:1, padding:'10px', background:'var(--surface2)', border:'1px solid transparent', borderRadius:6, color:'var(--text)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:15, cursor:'pointer' },
  fotoBtnBorrar: { flex:'0 0 auto', padding:'10px 14px', color:'var(--mal)', border:'1px solid color-mix(in srgb, var(--mal) 40%, transparent)' },
  modalFooter: { display:'flex', gap:10, padding:'14px 24px', borderTop:'1px solid var(--border)', flexShrink:0 },
  cancelBtn: { flex:1, padding:'13px', background:'none', border:'1px solid var(--border)', borderRadius:6, color:'var(--muted)', fontFamily:'Barlow, sans-serif', fontSize:15, cursor:'pointer' },
  saveBtn: { flex:2, padding:'13px', background:'var(--accent)', border:'none', borderRadius:6, color:'var(--on-accent)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:17, cursor:'pointer' },
  avisoSinCosto: { fontFamily:'Barlow, sans-serif', fontSize:13, fontWeight:600, color:'var(--aviso)', marginTop:3 },
  sinCostoTab: { borderColor:'color-mix(in srgb, var(--aviso) 50%, transparent)', color:'var(--aviso)' },
  sinCostoTabActivo: { background:'color-mix(in srgb, var(--aviso) 15%, transparent)', border: '1px solid var(--aviso)', color:'var(--aviso)' },
  estimadoTab: { borderColor:'color-mix(in srgb, var(--info) 50%, transparent)', color:'var(--info)' },
  estimadoTabActivo: { background:'color-mix(in srgb, var(--info) 15%, transparent)', border: '1px solid var(--info)', color:'var(--info)' },
  estimadoTag: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, color:'var(--info)' },
}
