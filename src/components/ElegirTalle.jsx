// src/components/ElegirTalle.jsx
// Al tocar en Vender un modelo que está separado por talle: botones grandes con cada talle.
// (Con la etiqueta QR el talle entra directo y esto no aparece.)
import { useEffect } from 'react'
import { talleDe } from '../lib/talles.js'

export default function ElegirTalle({ padre, variantes, stockMap = {}, grande = false, onElegir, onCerrar }) {
  useEffect(() => {
    const esc = e => { if (e.key === 'Escape') onCerrar() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onCerrar])
  const k = grande ? 1.25 : 1
  return (
    <div style={S.overlay} onClick={onCerrar}>
      <div style={S.modal} onClick={e => e.stopPropagation()} role="dialog" aria-label={`Elegir talle de ${padre.nombre}`}>
        <div style={{ ...S.titulo, fontSize: 15 * k }}>Elegí el talle</div>
        <div style={{ ...S.nombre, fontSize: 20 * k }}>{padre.nombre}</div>
        <div style={S.grilla}>
          {variantes.map(v => {
            const st = stockMap[v.id]
            return (
              <button key={v.id} style={{ ...S.talle, minHeight: 72 * k }} onClick={() => onElegir(v)} aria-label={`Talle ${talleDe(v.id)}`}>
                <span style={{ ...S.talleTxt, fontSize: 30 * k }}>{talleDe(v.id)}</span>
                {st != null && <span style={{ ...S.stock, fontSize:13 * k, color: st > 0 ? 'var(--muted)' : 'var(--mal)' }}>{st > 0 ? `quedan ${st}` : 'sin stock'}</span>}
              </button>
            )
          })}
        </div>
        <button style={{ ...S.cancelar, fontSize: 17 * k }} onClick={onCerrar}>Cancelar</button>
      </div>
    </div>
  )
}

const S = {
  overlay: { position: 'fixed', inset: 0, background: 'var(--overlay)', zIndex: 400, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 },
  modal: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, width: '100%', maxWidth: 520, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 },
  titulo: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, color: 'var(--muted)' },
  nombre: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight:700, color: 'var(--accent-text)', lineHeight: 1.15 },
  grilla: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 10 },
  talle: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, background: 'var(--surface2, var(--bg))', border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer', color: 'var(--text)', padding: 8 },
  talleTxt: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight:700, lineHeight: 1 },
  stock: { fontFamily: 'Barlow, sans-serif' },
  cancelar: { padding: 12, background: 'none', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--muted)', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, cursor: 'pointer' },
}
