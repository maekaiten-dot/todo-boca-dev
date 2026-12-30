// src/components/PagarModal.jsx
// Registrar el pago (total o parcial) de un pago cargado sin pagar, sin tener que editarlo: suma lo pagado,
// pone la fecha de pago y lo marca pagado si se completa. Queda en MODIFICADO POR y en el log.
// (Las compras de mercadería se pagan desde CompraModal, que reparte el pago entre sus renglones.)
import FotoArticulo from './FotoArticulo.jsx'
import { useState } from 'react'
import { parseMonto } from '../lib/montos.js'
import { pagarCompra } from '../api/sheets.js'

const fmt$ = n => '$' + Math.round(n || 0).toLocaleString('es-AR')
const hoy = () => new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })
const aInput = d => { const [dd, mm, aa] = String(d || '').split('/'); return dd && mm && aa ? `${aa}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}` : '' }
const deInput = v => { const [a, m, d] = String(v || '').split('-'); return a ? `${Number(d)}/${Number(m)}/${a}` : '' }

export default function PagarModal({ pago, empleado = '', onCerrar, onCambio }) {
  const total = pago.costoTotal || 0, yaPagado = pago.montoPagado || 0
  const saldo = Math.max(0, total - yaPagado)
  const [monto, setMonto] = useState(String(Math.round(saldo)))
  const [fecha, setFecha] = useState(hoy())
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const m = parseMonto(monto)
  const completa = m >= saldo - 0.5

  async function pagar() {
    if (!(m > 0)) { setError('Poné el monto pagado'); return }
    if (m > saldo + 0.5) { setError(`Es más de lo que falta pagar (${fmt$(saldo)})`); return }
    setGuardando(true); setError('')
    try {
      await pagarCompra({ renglones: [pago], monto: m, fechaPago: fecha, empleado })
      await onCambio(completa ? `Pagado completo: ${fmt$(m)}` : `Pago parcial de ${fmt$(m)} registrado · faltan ${fmt$(saldo - m)}`)
    } catch (e) { console.error(e); setError('No se pudo registrar el pago') }
    finally { setGuardando(false) }
  }

  return (
    <div style={S.overlay} onClick={() => !guardando && onCerrar()}>
      <div style={S.modal} onClick={e => e.stopPropagation()} role="dialog" aria-label="Registrar pago">
        <div style={S.header}>
          {pago.articuloId && <FotoArticulo id={pago.articuloId} />}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={S.titulo}>Registrar pago</div>
            <div style={S.sub}>{pago.articuloNombre || pago.descripcion}{pago.proveedor ? ` · ${pago.proveedor}` : ''} · {pago.idPago}</div>
          </div>
          <button style={S.cerrar} onClick={onCerrar} aria-label="Cerrar">✕</button>
        </div>
        <div style={S.resumen}>
          <div><div style={S.num}>{fmt$(total)}</div><div style={S.lbl}>Total</div></div>
          <div><div style={{ ...S.num, color: 'var(--success)' }}>{fmt$(yaPagado)}</div><div style={S.lbl}>Ya pagado</div></div>
          <div><div style={{ ...S.num, color: 'var(--aviso)' }}>{fmt$(saldo)}</div><div style={S.lbl}>Falta pagar</div></div>
        </div>
        <label style={S.label}>Monto que pagaste ahora</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input style={{ ...S.input, flex: 1 }} inputMode="decimal" value={monto} onChange={e => setMonto(e.target.value)} aria-label="Monto pagado" autoFocus />
          {m !== Math.round(saldo) && <button style={S.btnSec} onClick={() => setMonto(String(Math.round(saldo)))}>Todo</button>}
        </div>
        <label style={S.label}>Fecha de pago</label>
        <input style={S.input} type="date" value={aInput(fecha)} onChange={e => setFecha(deInput(e.target.value))} aria-label="Fecha de pago" />
        {m > 0 && m <= saldo + 0.5 && <div style={S.nota}>{completa ? '✓ Queda pagado completo.' : `Pago parcial: después de este pago faltan ${fmt$(saldo - m)}.`}</div>}
        {error && <div style={S.error}>{error}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
          <button style={S.btnSec} onClick={onCerrar} disabled={guardando}>Cancelar</button>
          <button style={S.btnPri} onClick={pagar} disabled={guardando}>{guardando ? 'Guardando…' : completa ? 'Marcar pagado' : 'Registrar pago parcial'}</button>
        </div>
      </div>
    </div>
  )
}

const BC = 'Barlow Condensed, sans-serif'
const S = {
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 },
  modal: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: 18, width: '100%', maxWidth: 440, color: 'var(--text)', fontFamily: 'Barlow, sans-serif' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 12 },
  titulo: { fontFamily: BC, fontWeight:700, fontSize: 22, color: 'var(--accent-text)' },
  sub: { fontSize: 13, color: 'var(--muted)' },
  cerrar: { background: 'none', border: 'none', color: 'var(--muted)', fontSize: 20, cursor: 'pointer' },
  resumen: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 12, textAlign: 'center' },
  num: { fontFamily: BC, fontWeight:700, fontSize: 22 },
  lbl: { fontSize:13, color: 'var(--muted)' },
  label: { display: 'block', fontSize: 13, color: 'var(--muted)', margin: '10px 0 4px' },
  input: { width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)', fontSize: 18 },
  nota: { marginTop: 10, fontSize: 14, color: 'var(--accent-text)' },
  error: { marginTop: 10, padding: '8px 10px', borderRadius: 6, background: 'color-mix(in srgb, var(--mal) 12%, transparent)', color: 'var(--mal)', fontSize: 14 },
  btnSec: { padding: '9px 14px', borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: BC, fontWeight: 700, fontSize: 16, cursor: 'pointer' },
  btnPri: { padding: '9px 14px', borderRadius: 6, border: 'none', background: 'var(--accent)', color:'var(--on-accent)', fontFamily: BC, fontWeight:700, fontSize: 16, cursor: 'pointer' },
}
