// src/components/CambiarCodigo.jsx
// Más → "Cambiar mi código" (usuarios que entran con código, donde LOCAL.codigosCifrados).
// Pide el código actual y el nuevo dos veces; en la planilla se guarda cifrado (src/lib/codigos.js).
// Las sesiones de este usuario en otros dispositivos se cierran en la próxima revisión diaria.
import { useState } from 'react'
import { getUsuarios, guardarCodigosUsuarios, registrarLog } from '../api/sheets.js'
import { codigoCoincide, cifrarCodigo } from '../lib/codigos.js'

const soloNumeros = v => v.replace(/\D/g, '').slice(0, 6)

export default function CambiarCodigo({ nombre, onListo, onCerrar }) {
  const [actual, setActual] = useState('')
  const [nuevo, setNuevo] = useState('')
  const [repetir, setRepetir] = useState('')
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)

  async function guardar(e) {
    e.preventDefault(); setError('')
    if (nuevo.length < 4) return setError('El código nuevo tiene que tener entre 4 y 6 números (con 6 es más seguro).')
    if (nuevo !== repetir) return setError('El código nuevo y la repetición no coinciden.')
    if (nuevo === actual) return setError('El código nuevo es igual al actual.')
    setOcupado(true)
    try {
      const u = (await getUsuarios()).find(x => String(x.nombre).trim() === String(nombre).trim())
      if (!u) throw new Error('No encontré tu usuario en la planilla.')
      if (!(await codigoCoincide(u, actual))) { setError('El código actual no es correcto.'); setOcupado(false); return }
      const cifrado = await cifrarCodigo(u.nombre, nuevo)
      await guardarCodigosUsuarios([{ fila: u.fila, codigo: cifrado }])
      registrarLog({ accion: 'CODIGO_CAMBIADO', detalle: `${u.nombre} cambió su código de entrada`, empleado: u.nombre, resultado: 'OK' })
      await onListo({ ...u, codigo: cifrado })
    } catch (err) { console.error(err); setError(err?.message?.startsWith('No encontré') ? err.message : 'No se pudo guardar. Probá de nuevo.'); setOcupado(false) }
  }

  const campo = (label, valor, set, auto) => (
    <label style={S.lbl}>{label}
      <input style={S.input} type="password" inputMode="numeric" autoComplete={auto} value={valor} onChange={e => set(soloNumeros(e.target.value))} maxLength={6} />
    </label>
  )
  return (
    <div style={S.overlay} onClick={() => !ocupado && onCerrar()}>
      <form style={S.modal} onClick={e => e.stopPropagation()} onSubmit={guardar} role="dialog" aria-label="Cambiar mi código">
        <div style={S.titulo}>🔑 CAMBIAR MI CÓDIGO</div>
        <div style={S.sub}>En la planilla queda guardado cifrado: nadie puede leerlo. Tus sesiones en otros dispositivos se cierran en el día y vas a tener que entrar con el código nuevo.</div>
        {campo('Código actual', actual, setActual, 'current-password')}
        {campo('Código nuevo (4 a 6 números)', nuevo, setNuevo, 'new-password')}
        {campo('Repetí el código nuevo', repetir, setRepetir, 'new-password')}
        {error && <div style={S.error} role="alert">{error}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
          <button type="button" style={S.btnSec} onClick={onCerrar} disabled={ocupado}>Cancelar</button>
          <button type="submit" style={S.btnPri} disabled={ocupado}>{ocupado ? 'Guardando…' : 'Cambiar código'}</button>
        </div>
      </form>
    </div>
  )
}

const BC = 'Barlow Condensed, sans-serif', BA = 'Barlow, sans-serif'
const S = {
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 },
  modal: { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 18, width: '100%', maxWidth: 420, fontFamily: BA, color: 'var(--text)' },
  titulo: { fontFamily: BC, fontWeight: 800, fontSize: 22, letterSpacing: 1, color: 'var(--accent-text)', marginBottom: 6 },
  sub: { fontSize: 13, color: 'var(--muted)', marginBottom: 8, lineHeight: 1.45 },
  lbl: { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13, color: 'var(--muted)', marginTop: 10 },
  input: { padding: '10px 12px', borderRadius: 8, border: '1.5px solid var(--border)', background: 'var(--bg)', color: 'var(--text)', fontSize: 20, letterSpacing: 6 },
  error: { marginTop: 10, padding: '8px 10px', borderRadius: 8, background: 'rgba(239,68,68,0.12)', color: '#ef4444', fontSize: 14 },
  btnPri: { padding: '10px 16px', borderRadius: 8, border: 'none', background: 'var(--accent)', color: '#000', fontFamily: BC, fontWeight: 800, fontSize: 17, cursor: 'pointer' },
  btnSec: { padding: '10px 16px', borderRadius: 8, border: '1.5px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: BC, fontWeight: 700, fontSize: 17, cursor: 'pointer' },
}
