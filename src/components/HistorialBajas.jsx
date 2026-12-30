// src/components/HistorialBajas.jsx
// Conteo y stock → "Historial de bajas" (SOLO Admin, no Supervisor): todas las bajas registradas en
// MOVIMIENTOS STOCK, con filtros por período, motivo y artículo, y totales por motivo y por mes.
// Los traspasos a Mitad de cuadra se muestran aparte: no son pérdida, se cobran en Pagos → A cobrar.
import FotoArticulo from './FotoArticulo.jsx'
import { useMemo, useState } from 'react'

const fmt$ = n => (n < 0 ? '−$' : '$') + Math.abs(Math.round(n)).toLocaleString('es-AR')
const normalizar = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const esTraspaso = m => /mitad de cuadra/i.test(m.motivo || '')
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const POR_PAGINA = 50

function rangoDe(periodo) {
  const ahora = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Argentina/Buenos_Aires' }))
  const a = ahora.getFullYear(), m = ahora.getMonth()
  const ms = (y, mo, d = 1) => Date.UTC(y, mo, d, 3)   // medianoche de Argentina
  switch (periodo) {
    case 'mes': return [ms(a, m), Infinity]
    case 'mesAnt': return [ms(a, m - 1), ms(a, m)]
    case '3m': return [ms(a, m - 2), Infinity]
    case '12m': return [ms(a, m - 11), Infinity]
    case 'anio': return [ms(a, 0), Infinity]
    default: return [0, Infinity]
  }
}
const PERIODOS = [['mes', 'Este mes'], ['mesAnt', 'Mes pasado'], ['3m', '3 meses'], ['12m', '12 meses'], ['anio', 'Este año'], ['todo', 'Todo']]

// costoDe: costo actual de cada artículo, para las bajas viejas que se guardaron sin valor
export default function HistorialBajas({ movimientos = [], precioDe = {}, costoDe = {}, onAnular, anulando }) {
  const [periodo, setPeriodo] = useState('3m')
  const [motivo, setMotivo] = useState('')          // '' = todos
  const [busqueda, setBusqueda] = useState('')
  const [verAnuladas, setVerAnuladas] = useState(false)
  const [pagina, setPagina] = useState(1)

  const bajas = useMemo(() => movimientos.filter(m => m.tipo === 'BAJA').map(m => {
    const u = Math.abs(Number(m.cantidad) || Number(m.diferencia) || 0)
    const v = Math.abs(Number(m.valorDiferencia) || 0)
    return { ...m, cantidad: u, valorDiferencia: v || u * (Number(m.costoUnitario) || costoDe[m.articuloId] || 0), valorEstimado: !v }
  }).sort((a, b) => b.ms - a.ms), [movimientos, costoDe])
  const motivos = useMemo(() => [...new Set(bajas.map(m => m.motivo || 'Sin motivo'))].sort(), [bajas])
  const filtradas = useMemo(() => {
    const [d, h] = rangoDe(periodo), q = normalizar(busqueda.trim())
    return bajas.filter(m => m.ms >= d && m.ms < h
      && (!motivo || (m.motivo || 'Sin motivo') === motivo)
      && (verAnuladas || !m.anulado)
      && (!q || normalizar(m.nombre).includes(q) || normalizar(m.articuloId).includes(q)))
  }, [bajas, periodo, motivo, busqueda, verAnuladas])

  const activas = filtradas.filter(m => !m.anulado)
  const unid = l => l.reduce((s, m) => s + Math.abs(Number(m.cantidad) || Math.abs(m.diferencia) || 0), 0)
  const valor = l => l.reduce((s, m) => s + Math.abs(Number(m.valorDiferencia) || 0), 0)
  const perdidas = activas.filter(m => !esTraspaso(m)), traspasos = activas.filter(esTraspaso)

  // Totales por motivo y por mes (solo las activas)
  const porMotivo = Object.entries(activas.reduce((o, m) => { const k = m.motivo || 'Sin motivo'; (o[k] ||= []).push(m); return o }, {}))
    .map(([k, l]) => ({ motivo: k, n: l.length, u: unid(l), v: valor(l), traspaso: esTraspaso(l[0]) })).sort((a, b) => b.v - a.v)
  const porMes = Object.entries(activas.reduce((o, m) => {
    const p = String(m.fecha || '').split(' ')[0].split('/'); const k = p[2] ? `${p[2]}-${String(p[1]).padStart(2, '0')}` : '?'
    const x = (o[k] ||= { perd: 0, trasp: 0, u: 0 }); x[esTraspaso(m) ? 'trasp' : 'perd'] += Math.abs(Number(m.valorDiferencia) || 0); x.u += Math.abs(Number(m.cantidad) || 0); return o
  }, {})).sort((a, b) => b[0].localeCompare(a[0]))
  // Artículos con más pérdidas
  const porArticulo = Object.values(perdidas.reduce((o, m) => { const x = (o[m.articuloId] ||= { id: m.articuloId, nombre: m.nombre, u: 0, v: 0 }); x.u += Math.abs(Number(m.cantidad) || 0); x.v += Math.abs(Number(m.valorDiferencia) || 0); return o }, {}))
    .sort((a, b) => b.v - a.v).slice(0, 8)
  const maxMotivo = Math.max(1, ...porMotivo.map(x => x.v))
  const vis = filtradas.slice(0, pagina * POR_PAGINA)

  return (
    <div>
      <div style={S.ayuda}>Todas las bajas registradas. Solo lo ven los Admin. Los traspasos a Mitad de cuadra van aparte porque no son pérdida: se cobran en Pagos → A cobrar.</div>

      <div style={S.chips}>{PERIODOS.map(([k, t]) => <button key={k} style={{ ...S.chip, ...(periodo === k ? S.chipOn : {}) }} onClick={() => { setPeriodo(k); setPagina(1) }}>{t}</button>)}</div>
      <div style={S.chips}>
        <button style={{ ...S.chip, ...(!motivo ? S.chipOn : {}) }} onClick={() => { setMotivo(''); setPagina(1) }}>Todos los motivos</button>
        {motivos.map(k => <button key={k} style={{ ...S.chip, ...(motivo === k ? S.chipOn : {}) }} onClick={() => { setMotivo(k); setPagina(1) }}>{k}</button>)}
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <input style={S.search} placeholder="Buscar artículo por nombre o código" value={busqueda} onChange={e => { setBusqueda(e.target.value); setPagina(1) }} />
        <label style={S.check}><input type="checkbox" checked={verAnuladas} onChange={e => { setVerAnuladas(e.target.checked); setPagina(1) }} /> Ver anuladas</label>
      </div>

      <div style={S.resumen}>
        <div style={S.resItem}><div style={{ ...S.resValor, color: 'var(--mal)' }}>{fmt$(valor(perdidas))}</div><div style={S.resLabel}>Pérdidas al costo · {unid(perdidas)} u.</div></div>
        <div style={S.resItem}><div style={S.resValor}>{fmt$(valor(traspasos))}</div><div style={S.resLabel}>Pasado a Mitad de cuadra · {unid(traspasos)} u.</div></div>
        <div style={S.resItem}><div style={S.resValor}>{activas.length}</div><div style={S.resLabel}>Bajas en el período</div></div>
      </div>

      {porMotivo.length > 0 && (<>
        <div style={S.subt}>Por motivo</div>
        <div style={S.lista}>
          {porMotivo.map(x => (
            <div key={x.motivo} style={S.motRow}>
              <div style={S.motNombre}>{x.motivo}{x.traspaso && <span style={S.badge}>se cobra</span>}</div>
              <div style={S.pista}><div style={{ ...S.barra, width: `${x.v / maxMotivo * 100}%`, background: x.traspaso ? 'var(--info)' : 'var(--mal)' }} /></div>
              <div style={S.motNum}><b>{fmt$(x.v)}</b><div style={S.chico}>{x.u} u. · {x.n} bajas</div></div>
            </div>
          ))}
        </div>
      </>)}

      {porMes.length > 1 && (<>
        <div style={S.subt}>Por mes</div>
        <div style={S.tablaWrap}><table style={S.tabla}><thead><tr><th style={{ ...S.th, textAlign: 'left' }}>Mes</th><th style={S.th}>Pérdidas</th><th style={S.th}>A Mitad de cuadra</th><th style={S.th}>Unidades</th></tr></thead>
          <tbody>{porMes.map(([k, x]) => <tr key={k}><td style={{ ...S.td, textAlign: 'left', fontWeight: 700 }}>{k === '?' ? 'Sin fecha' : `${MESES[Number(k.slice(5)) - 1]} ${k.slice(0, 4)}`}</td><td style={{ ...S.td, color: 'var(--mal)' }}>{fmt$(x.perd)}</td><td style={S.td}>{fmt$(x.trasp)}</td><td style={S.td}>{x.u}</td></tr>)}</tbody></table></div>
      </>)}

      {porArticulo.length > 0 && (<>
        <div style={S.subt}>Artículos con más pérdidas</div>
        <div style={S.lista}>{porArticulo.map(x => <div key={x.id} style={S.artRow}><FotoArticulo id={x.id} nombre={x.nombre} /><div style={{ minWidth: 0, flex: 1 }}><div style={S.itemNombre}>{x.nombre}</div><div style={S.chico}>{x.id}</div></div><div style={{ textAlign: 'right' }}><b style={{ color: 'var(--mal)' }}>{fmt$(x.v)}</b><div style={S.chico}>{x.u} u.</div></div></div>)}</div>
      </>)}

      <div style={S.subt}>Detalle ({filtradas.length})</div>
      {filtradas.length === 0 ? <div style={S.muted}>No hay bajas con estos filtros.</div> : (
        <div style={S.lista}>
          {vis.map(m => (
            <div key={m.id} style={{ ...S.difRow, ...(m.anulado ? { opacity: 0.45 } : {}) }}>
              <FotoArticulo id={m.articuloId} nombre={m.nombre} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={S.itemNombre}>{m.anulado && <span style={S.badgeAnulado}>Anulado</span>}{m.nombre}{precioDe[m.articuloId] > 0 && <span style={S.precio}>{fmt$(precioDe[m.articuloId])}</span>}</div>
                <div style={S.chico}>{m.fecha} {String(m.hora || '').slice(0, 5)} · {m.empleado || '—'} · {m.motivo || 'Sin motivo'}{m.notas && !esTraspaso(m) ? ` (${m.notas})` : ''} · {m.articuloId}</div>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div style={{ fontWeight:700, color: esTraspaso(m) ? 'var(--info)' : 'var(--mal)' }}>−{Math.abs(Number(m.cantidad) || 0)} u.</div>
                <div style={S.chico}>{fmt$(-Math.abs(Number(m.valorDiferencia) || 0))}{m.valorEstimado && m.valorDiferencia > 0 ? ' *' : ''}</div>
                {!m.anulado && onAnular && <button style={S.anularBtn} disabled={anulando === m.id} onClick={() => onAnular(m)}>{anulando === m.id ? '...' : 'Anular'}</button>}
              </div>
            </div>
          ))}
          {filtradas.length > vis.length && <button style={S.masBtn} onClick={() => setPagina(p => p + 1)}>Ver más ({filtradas.length - vis.length})</button>}
        </div>
      )}
      {filtradas.some(m => m.valorEstimado) && <div style={S.ayuda}>* Baja guardada sin valor: se calcula con el costo actual del artículo.</div>}
    </div>
  )
}

const BC = 'Barlow Condensed, sans-serif', B = 'Barlow, sans-serif'
const S = {
  ayuda: { fontFamily: B, fontSize: 13, color: 'var(--muted)', lineHeight: 1.45, marginBottom: 10 },
  chips: { display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  chip: { fontFamily: BC, fontWeight: 700, fontSize: 15, padding: '6px 12px', minHeight: 38, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text)', cursor: 'pointer' },
  chipOn: { background: 'var(--accent)', border: '1px solid var(--accent)', color:'var(--on-accent)' },
  search: { flex: 1, minWidth: 200, fontFamily: B, fontSize: 16, padding: '10px 12px', borderRadius: 6, border:'1px solid transparent', background: 'var(--surface)', color: 'var(--text)', boxSizing: 'border-box' },
  check: { fontFamily: B, fontSize: 14, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 6, minHeight: 40 },
  resumen: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 14 },
  resItem: { background: 'var(--surface)', borderRadius: 6, padding: '12px 14px', border:'1px solid transparent' },
  resValor: { fontFamily: BC, fontWeight:700, fontSize: 26, color: 'var(--text)', lineHeight: 1.1 },
  resLabel: { fontFamily: B, fontSize: 13, color: 'var(--muted)', marginTop: 2 },
  subt: { fontFamily: BC, fontWeight: 700, fontSize: 14, color: 'var(--accent-text)', margin: '14px 0 6px' },
  lista: { display: 'flex', flexDirection: 'column', gap: 6 },
  motRow: { display: 'grid', gridTemplateColumns: 'minmax(110px, 200px) 1fr auto', gap: 10, alignItems: 'center', background: 'var(--surface)', borderRadius: 6, padding: '8px 12px' },
  motNombre: { fontFamily: B, fontWeight: 600, fontSize: 15, color: 'var(--text)' },
  pista: { height: 12, borderRadius: 6, background: 'var(--surface2)', overflow: 'hidden' },
  barra: { height: '100%', borderRadius: 6 },
  motNum: { fontFamily: B, fontSize: 15, color: 'var(--text)', textAlign: 'right', minWidth: 96 },
  badge: { marginLeft: 6, fontSize:13, fontWeight: 700, color: 'var(--info)', border: '1px solid var(--info)', borderRadius: 6, padding: '1px 6px' },
  tablaWrap: { overflowX: 'auto' },
  tabla: { width: '100%', borderCollapse: 'collapse', minWidth: 380 },
  th: { fontFamily: BC, fontWeight: 700, fontSize:13, color: 'var(--muted)', padding: 8, borderBottom: '1px solid var(--border)', textAlign: 'right' },
  td: { fontFamily: B, fontSize: 14, color: 'var(--text)', padding: '6px 8px', borderBottom: '1px solid var(--border)', textAlign: 'right' },
  artRow: { display: 'flex', gap: 10, alignItems: 'center', background: 'var(--surface)', borderRadius: 6, padding: '8px 12px' },
  difRow: { display: 'flex', gap: 10, alignItems: 'center', background: 'var(--surface)', borderRadius: 6, padding: '10px 12px' },
  itemNombre: { fontFamily: B, fontWeight: 600, fontSize: 15, color: 'var(--text)' },
  precio: { marginLeft: 6, fontSize: 13, color: 'var(--muted)', fontWeight: 400 },
  chico: { fontFamily: B, fontSize:13, color: 'var(--muted)', marginTop: 2 },
  badgeAnulado: { fontSize:13, fontWeight: 700, color: 'var(--mal)', border: '1px solid var(--mal)', borderRadius: 6, padding: '1px 5px', marginRight: 6 },
  anularBtn: { marginTop: 4, fontFamily: BC, fontWeight: 700, fontSize: 13, background: 'none', border: '1px solid var(--border)', color: 'var(--muted)', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', minHeight: 32 },
  masBtn: { fontFamily: BC, fontWeight: 700, fontSize: 15, background: 'none', color: 'var(--accent-text)', border: '1px solid var(--accent)', borderRadius: 6, padding: '8px 14px', cursor: 'pointer', minHeight: 44 },
  muted: { fontFamily: B, fontSize: 14, color: 'var(--muted)', padding: '8px 0' },
}
