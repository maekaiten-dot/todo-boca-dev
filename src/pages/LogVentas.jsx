// src/pages/LogVentas.jsx
import { R, Renglon, useCelular } from '../components/Renglones.jsx'
import { Esqueleto, clasePagina } from '../tema/tema.jsx'
import { urlLiviana } from '../lib/comprimirImagen.js'
import { useState, useMemo, useEffect } from 'react'
import { getHistoricoVentas, getVentasDesde, registrarLog, metodosDe, coincideCodigoProv, idCanonico } from '../api/sheets.js'
import DetalleVentaModal from '../components/DetalleVentaModal.jsx'
import { MarcaDtoExcepcional } from '../components/DescuentoExcepcional.jsx'

const m$ = n => (n < 0 ? '−$' : '$') + Math.abs(Math.round(n || 0)).toLocaleString('es-AR')  // monto con signo (los cambios tienen renglones en negativo)
const METODO_ICONS = {
  'Efectivo Pesos':'💵','Efectivo ARS':'💵',
  'Tarjeta de Crédito':'💳','Tarjeta de Débito':'💳','Tarjeta':'💳',
  'QR':'📱','Transferencia':'🏦','Pix':'💠','Cambio':'🔄',
  'Efectivo Dólares':'🇺🇸','Efectivo USD':'🇺🇸',
  'Efectivo Reales':'🇧🇷','Efectivo BRL':'🇧🇷',
  'Efectivo Euros':'🇪🇺','Efectivo EUR':'🇪🇺',
}

const DIAS_POR_TANDA = 30
// Fecha de hace 12 meses (aaaa-mm-dd), en hora de Argentina
function hace12Meses() {
  const h = new Date(Date.now() - 3 * 3600000)
  return `${h.getUTCFullYear() - 1}-${String(h.getUTCMonth() + 1).padStart(2, '0')}-${String(h.getUTCDate()).padStart(2, '0')}`
}

export default function LogVentas({ esAdmin = false, soloLectura = false, articulos = [], usuarios = [], perfilNombre = '' }) {
  const [ventas, setVentas] = useState([])
  const [rango, setRango] = useState('12m') // '12m' | 'todo'
  const [diasVisibles, setDiasVisibles] = useState(DIAS_POR_TANDA)
  const [loading, setLoading] = useState(false)
  const celular = useCelular()
  const [error, setError] = useState(null)
  const [busqueda, setBusqueda] = useState('')
  const [ventaSeleccionada, setVentaSeleccionada] = useState(null)

  async function cargar(r = rango) {
    setLoading(true)
    setError(null)
    try {
      const data = r === 'todo' ? await getHistoricoVentas() : await getVentasDesde(hace12Meses())
      setVentas(data); setRango(r); setDiasVisibles(DIAS_POR_TANDA)
      await registrarLog({ accion: 'HISTORIAL_CARGADO', detalle: `${data.length} registros (${r === 'todo' ? 'todo' : 'últimos 12 meses'})`, resultado: 'OK' })
    } catch (e) {
      await registrarLog({ accion: 'ERROR_CARGA_HISTORIAL', detalle: e?.message || 'Error desconocido', resultado: 'ERROR' })
      setError('No se pudo cargar el historial.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { setDiasVisibles(DIAS_POR_TANDA) }, [busqueda])

  const todasVentas = useMemo(() => {
  const ventasAgrupadas = ventas.reduce((acc, v) => {
    const key = v.idVenta || v.idDetalle
    if (!acc[key]) {
      acc[key] = { idVenta: key, fecha: v.fecha, hora: v.hora, metodoPago: v.metodoPago, empleado: v.empleado, items: [], total: 0, totalOriginal: 0, anulado: false }
    }
    acc[key].items.push(v)
    acc[key].totalOriginal += v.precioTotalFinal || v.precioTotal || 0
    if (!v.anulado) acc[key].total += v.precioTotalFinal || v.precioTotal || 0
    return acc
  }, {})

  Object.values(ventasAgrupadas).forEach(v => {
    v.anulado = v.items.length > 0 && v.items.every(i => i.anulado)
  })

  // orden por fecha real (aaaammdd con ceros), más nuevas primero
  const orden = v => { const [d, m, a] = String(v.fecha || '').split('/'); return `${a}${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}${String(v.hora || '').padStart(8, '0')}` }
  return Object.values(ventasAgrupadas).sort((a, b) => orden(b).localeCompare(orden(a)))
  }, [ventas])

  const ventasFiltradas = useMemo(() => busqueda.trim()
    ? todasVentas.filter(v =>
        v.idVenta?.toLowerCase().includes(busqueda.toLowerCase()) ||
        v.metodoPago?.toLowerCase().includes(busqueda.toLowerCase()) ||
        v.empleado?.toLowerCase().includes(busqueda.toLowerCase()) ||
        v.items.some(i => i.nombre?.toLowerCase().includes(busqueda.toLowerCase()) || String(i.articulo || '').toLowerCase() === busqueda.trim().toLowerCase() || coincideCodigoProv(idCanonico(i.articulo), busqueda))
      )
    : todasVentas, [todasVentas, busqueda])

  const porFecha = useMemo(() => ventasFiltradas.reduce((acc, v) => {
    const f = v.fecha || 'Sin fecha'
    if (!acc[f]) acc[f] = []
    acc[f].push(v)
    return acc
  }, {}), [ventasFiltradas])
  // Se dibujan los días de a tandas: dibujar miles de filas con foto es lo que más tarda
  const diasTodos = Object.entries(porFecha)
  const diasMostrados = diasTodos.slice(0, diasVisibles)

  const totalGeneral = todasVentas.filter(v => !v.anulado).reduce((s, v) => s + v.total, 0)
  const cantTotal = todasVentas.filter(v => !v.anulado).length
  const cantAnuladas = todasVentas.filter(v => v.anulado).length

  if (ventas.length === 0 && !loading && !error) return (
    <div style={S.center}>
      <button style={S.loadBtn} onClick={() => cargar('12m')}>Cargar historial</button>
      <div style={{fontFamily:'Barlow, sans-serif', fontSize:14, color:'var(--muted)', marginTop:8}}>
        Últimos 12 meses
      </div>
    </div>
  )

  if (loading && !ventas.length) return <Esqueleto titulo="Historial de ventas" tipo="tarjetas" />

  if (error) return (
    <div style={S.center}>
      <div style={S.errorText}>{error}</div>
      <button style={S.retryBtn} onClick={() => cargar()}>Reintentar</button>
    </div>
  )

  return (
    <div className={clasePagina(loading)} style={S.page}>
      <div style={S.header}>
        <div style={S.headerTitle}>Historial de ventas</div>
        <button style={S.refreshBtn} onClick={() => cargar()}><span className="giro">↻</span></button>
      </div>

      {celular ? (
        <div style={{ padding:'0 20px 16px' }}>
          <div style={{ fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:48, lineHeight:1 }}>${Math.round(totalGeneral).toLocaleString('es-AR')}</div>
          <div style={{ color:'var(--muted)', fontSize:16, paddingTop:4 }}>{cantTotal.toLocaleString('es-AR')} ventas {rango === 'todo' ? 'desde que abrió el local' : 'en los últimos 12 meses'}, {cantAnuladas} anuladas</div>
        </div>
      ) : <div style={S.statsRow}>
        <div style={S.statCard}>
          <div style={S.statValue}>${Math.round(totalGeneral).toLocaleString('es-AR')}</div>
          <div style={S.statLabel}>{rango === 'todo' ? 'Total histórico' : 'Total últimos 12 meses'}</div>
        </div>
        <div style={S.statCard}>
          <div style={S.statValue}>{cantTotal}</div>
          <div style={S.statLabel}>Ventas</div>
        </div>
        <div style={S.statCard}>
          <div style={{...S.statValue, color:'var(--mal)'}}>{cantAnuladas}</div>
          <div style={S.statLabel}>Anuladas</div>
        </div>
      </div>}

      <div style={S.searchWrap}>
        <span style={S.searchIcon}>⌕</span>
        <input
          style={S.searchInput}
          value={busqueda}
          onChange={e => setBusqueda(e.target.value)}
          placeholder="Buscar por ID, producto, empleado, método..."
        />
        {busqueda && <button style={S.clearBtn} onClick={() => setBusqueda('')}>✕</button>}
      </div>

      <div style={celular ? R.lista : S.tableWrap}>
        {ventasFiltradas.length === 0 ? (
          <div style={S.emptyText}>Sin resultados para "{busqueda}"</div>
        ) : celular ? diasMostrados.map(([fecha, vs]) => {
          const ok = vs.filter(v => !v.anulado), [d, m, a] = String(fecha).split('/').map(Number)
          const dia = d && m && a ? new Date(a, m - 1, d).toLocaleDateString('es-AR', { weekday:'long', day:'numeric', month:'numeric' }).replace('-', '/') : fecha
          return (
            <section key={fecha} style={{ paddingBottom:18 }}>
              <h2 style={S.diaCab}><span style={{ textTransform:'capitalize' }}>{dia}</span><span style={{ textAlign:'right' }}>{m$(ok.reduce((s, v) => s + v.total, 0))}<span style={{ display:'block', fontWeight:400, fontSize:14, color:'var(--muted)' }}>{ok.length} {ok.length === 1 ? 'venta' : 'ventas'}</span></span></h2>
              {vs.map(v => {
                const abrir = () => { setVentaSeleccionada(v); registrarLog({ accion: 'MODAL_HISTORIAL_ABIERTO', detalle: `Venta ${v.idVenta}`, idReferencia: v.idVenta, resultado: 'OK' }) }
                const marcas = [v.anulado ? 'Anulada' : v.items.some(i => i.anulado) ? 'Anulada en parte' : '', v.items.some(i => i.cantidad < 0) ? 'Cambio' : ''].filter(Boolean).join(', ')
                return (
                  <div key={v.idVenta} style={{ borderTop:'1px solid var(--border)' }}>
                    {v.items.map((it, i) => (
                      <Renglon key={i} linea={false} foto={it.foto} nombre={`${Number(it.cantidad) !== 1 ? `${it.cantidad} × ` : ''}${it.nombre}`} tachado={it.anulado} apagado={v.anulado} onClick={abrir} label={`Venta ${v.idVenta}, ${it.nombre}`}
                        sub={i === 0 ? [String(v.hora || '').slice(0, 5), v.metodoPago, v.empleado].filter(Boolean).join(', ') : ''} monto={m$(it.precioTotalFinal || it.precioTotal || 0)}
                        nota={i === 0 ? marcas : ''} colorNota="var(--mal)" />
                    ))}
                    {v.items.length > 1 && !v.anulado && <div style={S.totalVenta}><span>Total de la venta</span><b style={{ color:'var(--text)', fontWeight:600 }}>{m$(v.total)}</b></div>}
                    {esAdmin && <MarcaDtoExcepcional items={v.items} />}
                  </div>
                )
              })}
            </section>
          )
        }) : (
          <table style={S.table}>
            <thead>
              <tr>
                <th style={S.th}>Fecha</th>
                <th style={S.th}>Hora</th>
                <th style={S.th}>Artículo</th>
                <th style={S.th}>Cant.</th>
                <th style={S.th}>P. Unit.</th>
                <th style={S.th}>Total</th>
                <th style={S.th}>Método</th>
                <th style={S.th}>Empleado</th>
              </tr>
            </thead>
            <tbody>
              {diasMostrados.map(([fecha, ventasDelDia]) => (
                <>
                  {/* Separador de fecha */}
                  <tr key={`fecha-${fecha}`}>
                    <td colSpan={8} style={S.fechaSep}>
                      <span>{fecha}</span>
                      <span style={S.fechaSepTotal}>
                        ${Math.round(ventasDelDia.filter(v=>!v.anulado).reduce((s,v)=>s+v.total,0)).toLocaleString('es-AR')}
                        {' · '}{ventasDelDia.filter(v=>!v.anulado).length} ventas
                      </span>
                    </td>
                  </tr>
                  {ventasDelDia.map(v => {
                    const tieneParcial = !v.anulado && v.items.some(i => i.anulado)
                    return (
                      <>
                        {/* Header de venta */}
                        <tr key={`h-${v.idVenta}`} style={{...S.ventaHeaderRow, ...(v.anulado ? S.ventaHeaderAnulada : {})}} onClick={() => { setVentaSeleccionada(v); registrarLog({ accion: 'MODAL_HISTORIAL_ABIERTO', detalle: `Venta ${v.idVenta} · ${v.fecha}`, idReferencia: v.idVenta, resultado: 'OK' }) }}>
                          <td colSpan={6} style={S.ventaHeaderId}>
                            {v.anulado && <span style={S.badge_anulada}>Anulada</span>}
                            {tieneParcial && <span style={S.badge_parcial}>Parcial</span>}
                            <span>{v.idVenta}</span>{v.items.some(i => i.cantidad < 0) && <span style={{ marginLeft: 8, fontSize:13, fontWeight:700, color: 'var(--aviso)', border: '1px solid var(--aviso)', borderRadius: 3, padding: '0 5px' }}>🔄 Cambio</span>}
                            {esAdmin && <MarcaDtoExcepcional items={v.items} />}
                          </td>
                          <td colSpan={2} style={S.ventaHeaderTotal}>
                            {v.anulado ? (
                              <span style={{textDecoration:'line-through', opacity:0.5}}>${Math.round(v.totalOriginal).toLocaleString('es-AR')}</span>
                            ) : tieneParcial ? (
                              <span>
                                <span style={{textDecoration:'line-through', opacity:0.4, fontSize:13, marginRight:6}}>${Math.round(v.totalOriginal).toLocaleString('es-AR')}</span>
                                ${Math.round(v.total).toLocaleString('es-AR')}
                              </span>
                            ) : (
                              `$${Math.round(v.total).toLocaleString('es-AR')}`
                            )}
                          </td>
                        </tr>
                        {/* Items */}
                        {v.items.map((item, i) => (
                          <tr key={`${v.idVenta}-${i}`} style={{...S.itemRow, ...(item.anulado ? S.itemRowAnulado : {})}} onClick={() => { setVentaSeleccionada(v); registrarLog({ accion: 'MODAL_HISTORIAL_ABIERTO', detalle: `Venta ${v.idVenta}`, idReferencia: v.idVenta, resultado: 'OK' }) }}>
                            <td style={S.td}>{item.fecha}</td>
                            <td style={S.td}>{item.hora}</td>
                            <td style={{...S.td, ...S.tdArticulo}}>
                              <div style={S.articuloCell}>
                                <div style={S.fotoBox}>
                                  <span style={{fontSize:14}}>📦</span>
                                  {item.foto && <img src={urlLiviana(item.foto, 300)} alt="" style={S.foto} onError={e => e.currentTarget.style.display='none'} />}
                                </div>
                                <span style={{...(item.anulado ? {textDecoration:'line-through', opacity:0.5} : {})}}>{item.nombre}</span>
                              </div>
                            </td>
                            <td style={{...S.td, textAlign:'center'}}>{item.cantidad}</td>
                            <td style={S.td}>${(item.precioUnitario || 0).toLocaleString('es-AR')}</td>
                            <td style={{...S.td, color: item.anulado ? 'var(--muted)' : 'var(--accent-text)', fontWeight:700, textDecoration: item.anulado ? 'line-through' : 'none'}}>
                              {m$(item.precioTotalFinal || item.precioTotal || 0)}
                            </td>
                            <td style={S.td}>{metodosDe(item.metodoPago).map(m => METODO_ICONS[m] || (/^Transferencia/.test(m) ? '🏦' : '💰')).join('') || '💰'} {item.metodoPago}</td>
                            <td style={S.td}>{item.empleado}</td>
                          </tr>
                        ))}
                      </>
                    )
                  })}
                </>
              ))}
            </tbody>
          </table>
        )}
        <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:8, padding:'16px 0 24px' }}>
          {diasMostrados.length < diasTodos.length && (
            <button style={S.retryBtn} onClick={() => setDiasVisibles(n => n + DIAS_POR_TANDA)}>
              Mostrar {Math.min(DIAS_POR_TANDA, diasTodos.length - diasMostrados.length)} días más ({diasTodos.length - diasMostrados.length} restantes)
            </button>
          )}
          {rango !== 'todo' && diasMostrados.length >= diasTodos.length && (
            <>
              <div style={{ fontFamily:'Barlow, sans-serif', fontSize:13, color:'var(--muted)' }}>Se muestran los últimos 12 meses.</div>
              <button style={S.retryBtn} onClick={() => cargar('todo')}>Cargar también las ventas más viejas (tarda más)</button>
            </>
          )}
        </div>
      </div>

      {ventaSeleccionada && (
        <DetalleVentaModal
          venta={ventaSeleccionada}
          esAdmin={esAdmin} soloLectura={soloLectura} articulos={articulos} usuarios={usuarios} editor={perfilNombre}
          onClose={() => setVentaSeleccionada(null)}
          onActualizar={async () => {
            await cargar()
            setVentaSeleccionada(null)
          }}
        />
      )}
    </div>
  )
}

const S = {
  diaCab: { display:'flex', justifyContent:'space-between', alignItems:'flex-start', gap:12, padding:'6px 0 12px', fontFamily:'Barlow, sans-serif', fontWeight:600, fontSize:20, lineHeight:1.25 },
  totalVenta: { display:'flex', justifyContent:'space-between', padding:'0 0 12px 68px', fontSize:14, color:'var(--muted)' },
  page: { display:'flex', flexDirection:'column', height:'100%', overflowY:'auto', position:'relative' },
  center: { display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', height:'100%', gap:12 },
  loadingText: { fontFamily:'Barlow Condensed, sans-serif', fontSize:22, color:'var(--muted)' },
  loadingSub: { fontFamily:'Barlow, sans-serif', fontSize:14, color:'var(--muted)' },
  errorText: { fontFamily:'Barlow, sans-serif', fontSize:16, color:'var(--mal)', textAlign:'center' },
  retryBtn: { background:'var(--surface)', border:'1px solid transparent', borderRadius:6, color:'var(--text)', fontFamily:'Barlow, sans-serif', fontSize:15, padding:'10px 24px', cursor:'pointer' },
  loadBtn: { background:'var(--accent)', border:'none', borderRadius:6, color:'var(--on-accent)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:20, padding:'16px 40px', cursor:'pointer' },
  header: { flexWrap:'wrap', rowGap:10, columnGap:10, display:'flex', alignItems:'center', justifyContent:'space-between', padding:'16px 20px 12px', borderBottom:'none', flexShrink:0 },
  headerTitle: { fontFamily:'Barlow, sans-serif', fontWeight:600, fontSize:20, color:'var(--accent-text)' },
  refreshBtn: { background:'var(--surface)', border:'1px solid transparent', borderRadius:6, color:'var(--text)', fontSize:24, width:44, height:44, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center' },
  statsRow: { display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:10, padding:'14px 20px 10px' },
  statCard: { background:'var(--surface)', borderRadius:6, padding:'12px 14px', border:'1px solid transparent' },
  statValue: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:22, color:'var(--accent-text)' },
  statLabel: { fontFamily:'Barlow, sans-serif', fontSize:13, color:'var(--muted)', marginTop:2 },
  searchWrap: { display:'flex', alignItems:'center', margin:'0 20px 10px', background:'var(--surface)', border:'1px solid transparent', borderRadius:6, padding:'0 12px' },
  searchIcon: { fontSize:20, color:'var(--muted)' },
  searchInput: { flex:1, background:'none', border:'none', outline:'none', color:'var(--text)', fontFamily:'Barlow, sans-serif', fontSize:15, padding:'10px 6px' },
  clearBtn: { background:'none', border:'none', color:'var(--muted)', cursor:'pointer', fontSize:14 },
  tableWrap: { flex:1, overflowX:'auto', padding:'0 20px 20px' },
  table: { width:'100%', borderCollapse:'collapse' },
  th: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, color:'var(--muted)', padding:'8px 10px', borderBottom:'1px solid var(--border)', textAlign:'left', background:'var(--surface)', position:'sticky', top:0, zIndex:1, whiteSpace:'nowrap' },
  td: { fontFamily:'Barlow, sans-serif', fontSize:13, color:'var(--text)', padding:'7px 10px', borderBottom:'1px solid var(--border)', verticalAlign:'middle', whiteSpace:'nowrap' },
  tdArticulo: { maxWidth:200, whiteSpace:'normal' },
  articuloCell: { display:'flex', alignItems:'center', gap:8 },
  fotoBox: { width:44, height:44, borderRadius:6, overflow:'hidden', flexShrink:0, background:'var(--surface2)', border:'1px solid transparent', position:'relative', display:'flex', alignItems:'center', justifyContent:'center' },
  foto: { position:'absolute', inset:0, width:'100%', height:'100%', objectFit:'cover' },
  fechaSep: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, color:'var(--muted)', padding:'14px 10px 6px', borderTop:'1px solid var(--border)', display:'flex', justifyContent:'space-between' },
  fechaSepTotal: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, color:'var(--accent-text)', float:'right' },
  ventaHeaderRow: { background:'var(--surface2)', cursor:'pointer' },
  ventaHeaderAnulada: { background:'color-mix(in srgb, var(--mal) 8%, transparent)' },
  ventaHeaderId: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, color:'var(--muted)', padding:'8px 10px 5px', borderTop:'1px solid var(--border)' },
  ventaHeaderTotal: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:16, color:'var(--accent-text)', padding:'8px 10px 5px', borderTop:'1px solid var(--border)', textAlign:'right' },
  badge_anulada: { fontFamily:'Barlow Condensed, sans-serif', fontSize:13, fontWeight:700, color:'var(--mal)', background:'color-mix(in srgb, var(--mal) 15%, transparent)', borderRadius:3, padding:'2px 5px', marginRight:7 },
  badge_parcial: { fontFamily:'Barlow Condensed, sans-serif', fontSize:13, fontWeight:700, color:'var(--aviso)', background:'color-mix(in srgb, var(--aviso) 15%, transparent)', borderRadius:3, padding:'2px 5px', marginRight:7 },
  itemRow: { cursor:'pointer' },
  itemRowAnulado: { opacity:0.4 },
  emptyText: { fontFamily:'Barlow, sans-serif', color:'var(--muted)', textAlign:'center', padding:40, fontSize:16 },
}
