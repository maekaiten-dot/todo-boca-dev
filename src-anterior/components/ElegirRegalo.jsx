// src/components/ElegirRegalo.jsx
// Vender → 🎁 Agregar regalo: se elige el producto (primero el que más se regala) y la cantidad.
import { urlLiviana } from '../lib/comprimirImagen.js'
import { useMemo, useState } from 'react'
import { REGALO_HABITUAL } from '../lib/regalos.js'

const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
const activo = a => { const d = String(a.disponibilidad || '').toUpperCase(); return !d || d === 'ACTIVO' || d === 'SI' || d === 'TRUE' || d === '1' }

export default function ElegirRegalo({ articulos = [], stockMap = {}, onElegir, onCerrar }) {
  const [q, setQ] = useState('')
  const [elegido, setElegido] = useState(() => articulos.find(a => a.id === REGALO_HABITUAL) || null)
  const [cantidad, setCantidad] = useState(1)
  const lista = useMemo(() => {
    const t = norm(q).trim()
    return articulos
      .filter(a => activo(a) || a.id === REGALO_HABITUAL)
      .filter(a => !t || norm(a.nombre).includes(t) || norm(a.id).includes(t))
      .sort((a, b) => (b.id === REGALO_HABITUAL) - (a.id === REGALO_HABITUAL) || String(a.nombre).localeCompare(String(b.nombre)))
      .slice(0, 60)
  }, [articulos, q])
  const stock = id => stockMap?.[id]?.stock ?? stockMap?.[id]

  return (
    <div style={S.overlay} onClick={onCerrar}>
      <div style={S.caja} onClick={e => e.stopPropagation()} role="dialog" aria-label="Agregar regalo">
        <div style={S.tit}>AGREGAR SIN CARGO</div>
        <input style={S.buscar} placeholder="Buscar producto o código…" value={q} onChange={e => setQ(e.target.value)} aria-label="Buscar regalo" />
        <div style={S.lista}>
          {lista.map(a => {
            const on = elegido?.id === a.id, st = stock(a.id)
            return (
              <button key={a.id} style={{ ...S.fila, ...(on ? S.filaOn : {}) }} onClick={() => { setElegido(a); setCantidad(1) }} aria-pressed={on}>
                {a.foto ? <img src={urlLiviana(a.foto, 300)} alt="" style={S.foto} onError={e => { e.currentTarget.style.display = 'none' }} /> : <span style={S.fotoPH}>📦</span>}
                <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                  {a.nombre}{a.id === REGALO_HABITUAL && <span style={S.habitual}>★</span>}
                  <span style={S.sub}>{a.id}{typeof st === 'number' ? ` · stock ${st}` : ''}</span>
                </span>
              </button>
            )
          })}
          {!lista.length && <div style={S.sub}>No hay productos con ese nombre.</div>}
        </div>
        <div style={S.pie}>
          <span style={{ flex: 1, minWidth: 0, fontWeight: 700 }}>{elegido ? elegido.nombre : 'Elegí un producto'}</span>
          <button style={S.qtyBtn} onClick={() => setCantidad(c => Math.max(1, c - 1))} aria-label="Uno menos">−</button>
          <span style={S.qty} aria-label="Cantidad de regalo">{cantidad}</span>
          <button style={S.qtyBtn} onClick={() => setCantidad(c => c + 1)} aria-label="Uno más">+</button>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <button style={S.btnSec} onClick={onCerrar}>Cancelar</button>
          <button style={{ ...S.btn, ...(elegido ? {} : { opacity: 0.4 }) }} disabled={!elegido} onClick={() => onElegir(elegido, cantidad)}>Agregar {cantidad > 1 ? `${cantidad} ` : ''}sin cargo</button>
        </div>
      </div>
    </div>
  )
}

const S = {
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 },
  caja: { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 18, width: '100%', maxWidth: 520, maxHeight: '92vh', display: 'flex', flexDirection: 'column', fontFamily: 'Barlow, sans-serif', color: 'var(--text)' },
  tit: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 800, fontSize: 22, letterSpacing: 1, color: 'var(--accent-text)', marginBottom: 10 },
  buscar: { padding: '10px 12px', borderRadius: 8, border: '1.5px solid var(--border)', background: 'var(--bg)', color: 'var(--text)', fontSize: 16, marginBottom: 10 },
  lista: { flex: 1, overflowY: 'auto', minHeight: 120 },
  fila: { width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', marginBottom: 6, borderRadius: 8, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: 'Barlow, sans-serif', fontSize: 15, cursor: 'pointer' },
  filaOn: { borderColor: 'var(--accent)', background: 'rgba(250,204,21,0.12)' },
  foto: { width: 44, height: 44, objectFit: 'contain', borderRadius: 4, background: '#fff', flexShrink: 0 },
  fotoPH: { width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, flexShrink: 0 },
  habitual: { marginLeft: 8, fontSize: 11, fontWeight: 800, color: 'var(--accent-text)', border: '1px solid var(--accent)', borderRadius: 4, padding: '0 5px' },
  sub: { display: 'block', fontSize: 12, color: 'var(--muted)' },
  pie: { display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)' },
  qtyBtn: { width: 40, height: 40, borderRadius: 8, border: '1.5px solid var(--border)', background: 'none', color: 'var(--text)', fontSize: 22, cursor: 'pointer' },
  qty: { minWidth: 28, textAlign: 'center', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 800, fontSize: 22 },
  btn: { flex: 2, padding: '12px 14px', borderRadius: 8, border: 'none', background: 'var(--accent)', color: '#000', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 800, fontSize: 18, cursor: 'pointer' },
  btnSec: { flex: 1, padding: '12px 14px', borderRadius: 8, border: '1.5px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: 17, cursor: 'pointer' },
}
