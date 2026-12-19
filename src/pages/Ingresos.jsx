// src/pages/Ingresos.jsx
import { urlLiviana } from '../lib/comprimirImagen.js'
import { useState, useEffect } from 'react'
import { getIngresos, getArticulosAdmin, fechaHoraAMsAR, coincideCodigoProv } from '../api/sheets.js'

export default function Ingresos() {
  const [ingresos, setIngresos] = useState([])
  const [articulos, setArticulos] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [busqueda, setBusqueda] = useState('')

  useEffect(() => { cargar() }, [])

  async function cargar() {
    setLoading(true)
    setError(null)
    try {
      const [ing, arts] = await Promise.all([getIngresos(), getArticulosAdmin()])
      setIngresos(ing)
      setArticulos(arts)
    } catch (e) {
      setError('No se pudo cargar.')
    } finally {
      setLoading(false)
    }
  }

  const normalizr = str => str.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

  // Orden de la tabla: por defecto, última modificación primero. Tocar el título de una columna
  // ordena por esa columna; tocarlo de nuevo invierte el orden (igual que en Pagos).
  const [orden, setOrden] = useState({ col: 'modificado', dir: 'desc' })
  const COLUMNAS = [
    { id: 'idIngreso', label: 'ID', valor: i => i.idIngreso },
    { id: 'fecha', label: 'Fecha', valor: i => fechaHoraAMsAR(i.fecha, i.hora), num: true },
    { id: 'articulo', label: 'Artículo', valor: i => normalizr(i.articuloNombre || i.articuloId || '') },
    { id: 'cantidad', label: 'Cant.', valor: i => i.cantidad || 0, num: true },
    { id: 'costoUnitario', label: 'Costo unit.', valor: i => i.costoUnitario || 0, num: true },
    { id: 'costoTotal', label: 'Costo total', valor: i => i.costoTotal || 0, num: true },
    { id: 'proveedor', label: 'Proveedor', valor: i => normalizr(i.proveedor || '') },
    { id: 'compra', label: 'Compra', valor: i => i.compra || '' },
    { id: 'empleado', label: 'Empleado', valor: i => normalizr(i.empleado || '') },
    { id: 'modificado', label: 'Modificado', valor: i => i.modificadoMs || 0, num: true },
  ]
  function ordenarPor(col) {
    const c = COLUMNAS.find(x => x.id === col)
    setOrden(o => o.col === col ? { col, dir: o.dir === 'asc' ? 'desc' : 'asc' } : { col, dir: c?.num ? 'desc' : 'asc' })
  }
  const colOrden = COLUMNAS.find(x => x.id === orden.col) || COLUMNAS[COLUMNAS.length - 1]
  const comparar = (a, b) => {
    const va = colOrden.valor(a), vb = colOrden.valor(b)
    const r = colOrden.num ? va - vb : String(va).localeCompare(String(vb), 'es', { numeric: true })
    return (orden.dir === 'asc' ? r : -r) || (b.modificadoMs - a.modificadoMs) || (b.rowNum - a.rowNum)
  }
  const thOrden = col => {
    const c = COLUMNAS.find(x => x.id === col), activa = orden.col === col
    return (
      <th key={col} style={{ ...S.th, cursor: 'pointer', userSelect: 'none', ...(activa ? { color:'var(--accent-text)' } : {}) }} onClick={() => ordenarPor(col)} title="Tocá para ordenar" aria-sort={activa ? (orden.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
        {c.label}<span style={{ marginLeft: 4, opacity: activa ? 1 : 0.3 }}>{activa ? (orden.dir === 'asc' ? '▲' : '▼') : '↕'}</span>
      </th>
    )
  }
  const fmtModif = i => i.modificado
    ? i.modificado.replace(/^(\d{1,2}\/\d{1,2})\/\d{4}\s+(\d{1,2}:\d{2}).*$/, '$1 $2')
    : i.modificadoMs ? new Date(i.modificadoMs - 3 * 3600000).toISOString().slice(5, 16).replace(/^(\d{2})-(\d{2})T/, '$2/$1 ') : '—'

  const ingresosFiltrados = ingresos.filter(i => {
    if (!busqueda.trim()) return true
    const q = normalizr(busqueda)
    return normalizr(i.articuloNombre).includes(q) ||
      normalizr(i.articuloId).includes(q) ||
      coincideCodigoProv(i.articuloId, busqueda) ||
      normalizr(i.proveedor).includes(q) ||
      normalizr(i.idIngreso).includes(q) ||
      normalizr(i.compra || '').includes(q) ||
      normalizr(i.comprobante || '').includes(q)
  }).sort(comparar)

  if (loading) return <div style={S.center}><div style={S.loadingText}>Cargando ingresos...</div></div>
  if (error) return (
    <div style={S.center}>
      <div style={S.errorText}>{error}</div>
      <button style={S.retryBtn} onClick={cargar}>Reintentar</button>
    </div>
  )

  return (
    <div style={S.page}>
      <div style={S.header}>
        <div style={S.headerTitle}>INGRESOS</div>
        <button style={S.refreshBtn} onClick={cargar}>↻</button>
      </div>

      <div style={S.infoBar}>
        <span style={S.infoText}>📋 Solo lectura — los ingresos se registran automáticamente desde PAGOS</span>
      </div>

      <div style={S.searchWrap}>
        <span style={S.searchIcon}>⌕</span>
        <input style={S.searchInput} value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar por artículo, proveedor, ID, compra o comprobante..." />
        {busqueda && <button style={S.clearBtn} onClick={() => setBusqueda('')}>✕</button>}
      </div>

      <div style={S.tableWrap}>
        {ingresosFiltrados.length === 0 ? (
          <div style={S.emptyText}>Sin ingresos registrados</div>
        ) : (
          <table style={S.table}>
            <thead>
              <tr>
                {COLUMNAS.map(c => thOrden(c.id))}
              </tr>
            </thead>
            <tbody>
              {ingresosFiltrados.map(ing => {
                const art = articulos.find(a => a.id === ing.articuloId)
                return (
                  <tr key={ing.rowNum} style={{...S.tr, ...(ing.anulado ? S.trAnulado : {})}}>
                    <td style={{...S.td, ...S.tdId}}>{ing.idIngreso}</td>
                    <td style={S.td}>{ing.fecha}</td>
                    <td style={{...S.td, ...S.tdNombre}}>
                      <div style={{display:'flex', alignItems:'center', gap:8}}>
                        {art?.foto && <img src={urlLiviana(art.foto, 300)} alt="" style={S.miniThumb} onError={e => e.currentTarget.style.display='none'} />}
                        <span>
                          {ing.anulado && <span style={S.badgeAnulado}>ANULADO</span>}
                          {ing.articuloNombre || ing.articuloId}
                        </span>
                      </div>
                    </td>
                    <td style={{...S.td, textAlign:'center', fontWeight:700}}>{ing.cantidad}</td>
                    <td style={S.td}>${(ing.costoUnitario||0).toLocaleString('es-AR')}</td>
                    <td style={{...S.td, color:'var(--accent-text)', fontWeight:700}}>${(ing.costoTotal||0).toLocaleString('es-AR')}</td>
                    <td style={{...S.td, color:'var(--muted)'}}>{ing.proveedor}</td>
                    <td style={{...S.td, whiteSpace:'nowrap'}}>{ing.compra || <span style={{color:'var(--muted)'}}>—</span>}{ing.comprobante && <div style={{fontSize:11, color:'var(--muted)'}}>Nº {ing.comprobante}</div>}</td>
                    <td style={{...S.td, color:'var(--muted)'}}>{ing.empleado}</td>
                    <td style={{...S.td, color:'var(--muted)', whiteSpace:'nowrap', fontSize:12}} title={ing.modificado ? `Modificado ${ing.modificado}` : 'Fecha de carga'}>{fmtModif(ing)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

const S = {
  page: { display:'flex', flexDirection:'column', height:'100%', overflowY:'auto', position:'relative' },
  center: { display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', height:'100%', gap:12 },
  loadingText: { fontFamily:'Barlow Condensed, sans-serif', fontSize:22, color:'var(--muted)' },
  errorText: { fontFamily:'Barlow, sans-serif', fontSize:16, color:'#ef4444', textAlign:'center' },
  retryBtn: { background:'var(--surface)', border:'1.5px solid var(--border)', borderRadius:10, color:'var(--text)', fontFamily:'Barlow, sans-serif', fontSize:15, padding:'10px 24px', cursor:'pointer' },
  header: { display:'flex', alignItems:'center', justifyContent:'space-between', padding:'16px 20px 12px', borderBottom:'2px solid var(--accent)', flexShrink:0 },
  headerTitle: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:800, fontSize:28, color:'var(--accent-text)', textTransform:'uppercase', letterSpacing:2 },
  refreshBtn: { background:'var(--surface)', border:'1.5px solid var(--border)', borderRadius:10, color:'var(--text)', fontSize:22, width:40, height:40, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center' },
  infoBar: { margin:'10px 20px 0', background:'rgba(59,130,246,0.1)', border:'1px solid rgba(59,130,246,0.3)', borderRadius:8, padding:'8px 14px' },
  infoText: { fontFamily:'Barlow, sans-serif', fontSize:13, color:'#93c5fd' },
  searchWrap: { display:'flex', alignItems:'center', margin:'10px 20px 6px', background:'var(--surface)', border:'1.5px solid var(--border)', borderRadius:8, padding:'0 12px' },
  searchIcon: { fontSize:18, color:'var(--muted)' },
  searchInput: { flex:1, background:'none', border:'none', outline:'none', color:'var(--text)', fontFamily:'Barlow, sans-serif', fontSize:15, padding:'8px 6px' },
  clearBtn: { background:'none', border:'none', color:'var(--muted)', cursor:'pointer', fontSize:14 },
  tableWrap: { flex:1, overflowX:'auto', padding:'0 20px 20px' },
  table: { width:'100%', borderCollapse:'collapse' },
  th: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:800, fontSize:12, color:'var(--muted)', letterSpacing:1, textTransform:'uppercase', padding:'8px 10px', borderBottom:'2px solid var(--border)', textAlign:'left', background:'var(--surface)', position:'sticky', top:0, zIndex:1, whiteSpace:'nowrap' },
  td: { fontFamily:'Barlow, sans-serif', fontSize:14, color:'var(--text)', padding:'8px 10px', borderBottom:'1px solid rgba(13,48,128,0.3)', verticalAlign:'middle' },
  tdId: { fontFamily:'Barlow Condensed, sans-serif', fontSize:12, color:'var(--muted)', whiteSpace:'nowrap' },
  tdNombre: { maxWidth:220 },
  miniThumb: { width:28, height:28, objectFit:'cover', borderRadius:4, flexShrink:0, border:'1px solid var(--border)' },
  tr: {},
  trAnulado: { opacity:0.4 },
  badgeAnulado: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:800, fontSize:10, color:'#ef4444', background:'rgba(239,68,68,0.15)', borderRadius:4, padding:'1px 5px', marginRight:6, letterSpacing:1 },
  emptyText: { fontFamily:'Barlow, sans-serif', color:'var(--muted)', textAlign:'center', padding:40, fontSize:16 },
}
