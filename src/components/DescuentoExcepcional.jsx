// src/components/DescuentoExcepcional.jsx
// Descuento excepcional del carrito (solo Admin): % o monto en pesos, y el motivo, que se pide al cerrar.
// Queda en DETALLE DE VENTAS · AP (monto por renglón) y AQ (detalle y motivo); en HOY lo ven solo los Admin.
import { useState } from 'react'

const soloNum = v => v.replace(/[^\d,.]/g, '').replace(',', '.')

// paso 'valor': elegir % o $ · paso 'motivo': por qué (al cerrar la venta)
export default function DescuentoExcepcional({ paso, actual, totalBase, onAplicar, onQuitar, onMotivo, onCerrar }) {
  const [tipo, setTipo] = useState(actual?.tipo || '%')
  const [valor, setValor] = useState(actual ? String(actual.valor) : '')
  const [motivo, setMotivo] = useState(actual?.motivo || '')
  const [error, setError] = useState('')
  const n = Number(valor) || 0
  const monto = tipo === '%' ? Math.round(totalBase * n / 100) : Math.round(n)

  function aplicar(e) {
    e.preventDefault()
    if (!(n > 0)) return setError('Poné el descuento.')
    if (tipo === '%' && n >= 100) return setError('El porcentaje tiene que ser menor a 100.')
    if (tipo === '$' && n >= totalBase) return setError('El descuento tiene que ser menor que el total.')
    onAplicar({ tipo, valor: n })
  }
  function confirmarMotivo(e) {
    e.preventDefault()
    if (motivo.trim().length < 5) return setError('Escribí por qué se hace el descuento (al menos 5 letras).')
    onMotivo(motivo.trim())
  }

  return (
    <div style={S.overlay} onClick={onCerrar}>
      {paso === 'motivo' ? (
        <form style={S.modal} onClick={e => e.stopPropagation()} onSubmit={confirmarMotivo} role="dialog" aria-label="Motivo del descuento excepcional">
          <div style={S.titulo}>Motivo del descuento</div>
          <div style={S.sub}>Descuento excepcional de {actual?.tipo === '%' ? `${actual.valor}%` : `$${Math.round(actual?.valor || 0).toLocaleString('es-AR')}`}. Contá por qué se hizo: queda registrado y lo ven solo los Admin.</div>
          <textarea style={S.area} autoFocus value={motivo} onChange={e => { setMotivo(e.target.value); setError('') }} placeholder="Ej.: cliente frecuente, producto con detalle, compra grande…" rows={3} maxLength={200} />
          {error && <div style={S.error} role="alert">{error}</div>}
          <div style={S.botones}>
            <button type="button" style={S.btnSec} onClick={onCerrar}>Volver</button>
            <button type="submit" style={S.btnPri}>Cerrar venta</button>
          </div>
        </form>
      ) : (
        <form style={S.modal} onClick={e => e.stopPropagation()} onSubmit={aplicar} role="dialog" aria-label="Descuento excepcional">
          <div style={S.titulo}>Descuento excepcional</div>
          <div style={S.tipos}>
            {[['%', 'Porcentaje'], ['$', 'Pesos']].map(([k, t]) => (
              <button key={k} type="button" style={{ ...S.tipo, ...(tipo === k ? S.tipoOn : {}) }} aria-pressed={tipo === k} onClick={() => { setTipo(k); setError('') }}>{t}</button>
            ))}
          </div>
          <label style={S.lbl}>{tipo === '%' ? 'Porcentaje de descuento' : 'Descuento en pesos'}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {tipo === '$' && <span style={S.unidad}>$</span>}
              <input style={S.input} inputMode="decimal" autoFocus value={valor} onChange={e => { setValor(soloNum(e.target.value)); setError('') }} />
              {tipo === '%' && <span style={S.unidad}>%</span>}
            </div>
          </label>
          {n > 0 && <div style={S.sub}>Sobre ${Math.round(totalBase).toLocaleString('es-AR')}: <b>−${monto.toLocaleString('es-AR')}</b> → se cobra ${Math.max(0, Math.round(totalBase) - monto).toLocaleString('es-AR')}</div>}
          {error && <div style={S.error} role="alert">{error}</div>}
          <div style={S.botones}>
            {actual && <button type="button" style={{ ...S.btnSec, marginRight: 'auto', color: 'var(--mal)' }} onClick={onQuitar}>Quitar</button>}
            <button type="button" style={S.btnSec} onClick={onCerrar}>Cancelar</button>
            <button type="submit" style={S.btnPri}>Aplicar</button>
          </div>
        </form>
      )}
    </div>
  )
}

const BC = 'Barlow Condensed, sans-serif', BA = 'Barlow, sans-serif'
const S = {
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 },
  modal: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: 18, width: '100%', maxWidth: 420, fontFamily: BA, color: 'var(--text)' },
  titulo: { fontFamily: BC, fontWeight:700, fontSize: 22, color: 'var(--accent-text)', marginBottom: 8 },
  sub: { fontSize: 14, color: 'var(--muted)', marginTop: 8, lineHeight: 1.45 },
  tipos: { display: 'flex', gap: 8, marginBottom: 6 },
  tipo: { flex: 1, padding: '9px 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: BC, fontWeight: 700, fontSize: 17, cursor: 'pointer' },
  tipoOn: { border: '1px solid var(--accent)', background: 'color-mix(in srgb, var(--accent) 7%, transparent)', color: 'var(--accent-text)' },
  lbl: { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13, color: 'var(--muted)', marginTop: 8 },
  input: { flex: 1, padding: '10px 12px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)', fontSize: 22, fontFamily: BC, fontWeight: 700 },
  unidad: { fontFamily: BC, fontWeight:700, fontSize: 22, color: 'var(--muted)' },
  area: { width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)', fontSize: 16, fontFamily: BA, marginTop: 10, resize: 'vertical' },
  error: { marginTop: 10, padding: '8px 10px', borderRadius: 6, background: 'color-mix(in srgb, var(--mal) 12%, transparent)', color: 'var(--mal)', fontSize: 14 },
  botones: { display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 },
  btnPri: { padding: '10px 16px', borderRadius: 6, border: 'none', background: 'var(--accent)', color:'var(--on-accent)', fontFamily: BC, fontWeight:700, fontSize: 17, cursor: 'pointer' },
  btnSec: { padding: '10px 16px', borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: BC, fontWeight: 700, fontSize: 17, cursor: 'pointer' },
}

// Marca en HOY / HISTORIAL / detalle de la venta: solo se muestra a los Admin (quien la usa ya lo controla)
export function MarcaDtoExcepcional({ items, conMotivo = true }) {
  if (!items?.some(i => i.dtoExcepcional > 0)) return null
  const it = items.find(i => i.motivoExcepcional) || {}
  return <>
    <span style={{ marginLeft: 8, fontSize:13, fontWeight:700, color: '#f472b6', border: '1px solid #f472b6', borderRadius: 3, padding: '0 5px' }} title={it.motivoExcepcional || ''}>✂ Dto excepcional</span>
    {conMotivo && it.motivoExcepcional && <div style={{ fontSize:13, fontWeight: 500, color: '#f472b6', marginTop: 2, whiteSpace: 'normal' }}>{it.motivoExcepcional}</div>}
  </>
}
