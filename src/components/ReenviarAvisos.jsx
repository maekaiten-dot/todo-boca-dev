// src/components/ReenviarAvisos.jsx
// Admin: vuelve a mandar a la tablet el aviso de los artículos nuevos y los cambios de precio de las
// últimas 24 o 48 h. A cada empleada le aparece de nuevo hasta que toca su nombre.
import FotoArticulo from './FotoArticulo.jsx'
import { useEffect, useState } from 'react'
import { armarReenvioAvisos, reenviarAvisos } from '../api/sheets.js'

const fmt$ = n => '$' + Math.round(n || 0).toLocaleString('es-AR')

export default function ReenviarAvisos({ articulos, empleado = '', onCerrar, onListo }) {
  const [horas, setHoras] = useState(24)
  const [cambios, setCambios] = useState(null)
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    let vivo = true
    setCambios(null); setError('')
    armarReenvioAvisos(horas, articulos).then(c => { if (vivo) setCambios(c) })
      .catch(e => { console.error(e); if (vivo) setError('No se pudo leer el histórico de precios. Probá de nuevo.') })
    return () => { vivo = false }
  }, [horas, articulos])

  const total = cambios ? cambios.nuevos.length + cambios.precios.length : 0
  async function enviar() {
    setEnviando(true); setError('')
    try { await reenviarAvisos({ horas, cambios, quien: empleado }); onListo(`Aviso reenviado: ${total} ${total === 1 ? 'novedad' : 'novedades'}. Le llega a la tablet en menos de un minuto.`) }
    catch (e) { console.error(e); setError('No se pudo reenviar. Revisá la conexión.'); setEnviando(false) }
  }

  return (
    <div style={S.overlay} onClick={() => !enviando && onCerrar()}>
      <div style={S.modal} onClick={e => e.stopPropagation()} role="dialog" aria-label="Reenviar avisos">
        <div style={S.titulo}>📢 Reenviar avisos</div>
        <div style={S.texto}>Vuelve a mostrar en la tablet los artículos nuevos y los cambios de precio. A cada empleada le aparece hasta que toca su nombre.</div>
        <div style={S.fila}>
          {[24, 48].map(h => <button key={h} style={{ ...S.chip, ...(horas === h ? S.chipOn : {}) }} onClick={() => setHoras(h)} aria-pressed={horas === h}>Últimas {h} h</button>)}
        </div>
        <div style={S.lista} aria-label="Lo que se reenvía">
          {!cambios && !error && <div style={S.ayuda}>Buscando…</div>}
          {cambios && total === 0 && <div style={S.ayuda}>No hubo artículos nuevos ni cambios de precio en las últimas {horas} h.</div>}
          {cambios?.nuevos.map(x => <div key={'n' + x.id} style={S.item}><FotoArticulo id={x.id} tam={44} /><span style={S.tag}>Nuevo</span><span style={{ flex: 1 }}>{x.nombre} <span style={S.id}>{x.id}</span></span><b>{fmt$(x.precio)}</b></div>)}
          {cambios?.precios.map(x => <div key={'p' + x.id} style={S.item}><FotoArticulo id={x.id} tam={44} /><span style={{ ...S.tag, color: 'var(--aviso)', borderColor: 'var(--aviso)' }}>Precio</span><span style={{ flex: 1 }}>{x.nombre} <span style={S.id}>{x.id}</span></span><span>{fmt$(x.antes)} → <b>{fmt$(x.ahora)}</b></span></div>)}
        </div>
        <div style={S.ayuda}>Salen del histórico de precios: los cambios hechos a mano en la planilla, y las altas o bajas de "activo", no se incluyen.</div>
        {error && <div style={S.error}>{error}</div>}
        <div style={{ ...S.fila, marginTop: 14 }}>
          <button style={S.cancelar} onClick={onCerrar} disabled={enviando}>Cancelar</button>
          <button style={{ ...S.enviar, opacity: total && !enviando ? 1 : 0.5 }} onClick={enviar} disabled={!total || enviando}>{enviando ? 'Reenviando…' : `Reenviar ${total || ''}`}</button>
        </div>
      </div>
    </div>
  )
}

const S = {
  overlay: { position: 'fixed', inset: 0, background: 'var(--overlay)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 },
  modal: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: 20, width: '100%', maxWidth: 520, maxHeight: '90vh', overflowY: 'auto', boxSizing: 'border-box' },
  titulo: { fontFamily:'Barlow, sans-serif', fontWeight:600, fontSize:20, color: 'var(--accent-text)', marginBottom: 8 },
  texto: { fontFamily: 'Barlow, sans-serif', fontSize: 14, color: 'var(--text)', marginBottom: 12 },
  fila: { display: 'flex', gap: 8 },
  chip: { flex: 1, padding: '10px 12px', background: 'none', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text)', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: 16, cursor: 'pointer' },
  chipOn: { border: '1px solid var(--accent)', color: 'var(--accent-text)', background: 'rgba(245,197,24,0.12)' },
  lista: { display: 'flex', flexDirection: 'column', gap: 6, margin: '12px 0 8px', maxHeight: 300, overflowY: 'auto' },
  item: { display: 'flex', alignItems: 'center', gap: 8, fontFamily: 'Barlow, sans-serif', fontSize: 14, color: 'var(--text)', background: 'var(--surface2, var(--bg))', borderRadius: 6, padding: '7px 10px' },
  tag: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize:13, color: 'var(--success)', border: '1px solid var(--success)', borderRadius: 3, padding: '1px 5px' },
  id: { color: 'var(--muted)', fontSize:13 },
  ayuda: { fontFamily: 'Barlow, sans-serif', fontSize:13, color: 'var(--muted)' },
  error: { marginTop: 8, color: 'var(--mal)', fontFamily: 'Barlow, sans-serif', fontSize: 14 },
  cancelar: { flex: 1, padding: 12, background: 'none', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--muted)', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: 16, cursor: 'pointer' },
  enviar: { flex: 2, padding: 12, background: 'var(--accent)', border: 'none', borderRadius: 6, color:'var(--on-accent)', fontFamily: 'Barlow Condensed, sans-serif', fontWeight:700, fontSize: 17, cursor: 'pointer' },
}
