// src/components/FicharTablet.jsx
// Botón "Fichar" de la tablet del local: escanea el QR del celular y lo manda al servidor.
// Cada intento queda en APP_LOG, también si falla o si se cierra sin leer un QR (src/lib/logFichadas.js).
import { useEffect, useRef, useState } from 'react'
import BarcodeScanner from './BarcodeScanner.jsx'
import { leerLlave, registrarFichada, fichoHoy, CLAVE_TERMINAL } from '../api/fichadas.js'
import { anotarFichada, enviarLogFichadas } from '../lib/logFichadas.js'
import { prepararSonido, sonar } from '../lib/sonidoFichada.js'

const corta = h => String(h || '').split(':').slice(0, 2).join(':')

// onFichada(nombre, tipo): avisa a la app quién fichó (para abrirle el aviso de novedades que no leyó)
// recordar: { nombre } de quien acaba de confirmar las novedades: si hoy no fichó, se le avisa
export default function FicharTablet({ onFichada, recordar }) {
  const [abierto, setAbierto] = useState(false)
  const [aviso, setAviso] = useState('')
  const ultimoQr = useRef({ qr: '', info: null })
  const intento = useRef({ desde: 0, anotado: false })

  // Lo que quedó sin mandar por falta de internet
  useEffect(() => {
    enviarLogFichadas()
    window.addEventListener('online', enviarLogFichadas)
    return () => window.removeEventListener('online', enviarLogFichadas)
  }, [])

  const [sinFichar, setSinFichar] = useState('')
  useEffect(() => {
    if (!recordar?.nombre) return
    let vivo = true
    ;(async () => {
      if (!(await leerLlave(CLAVE_TERMINAL))) return
      if ((await fichoHoy(recordar.nombre)) === false && vivo) {
        setSinFichar(recordar.nombre)
        anotarFichada({ accion: 'FICHADA_RECORDADA', detalle: 'Confirmó las novedades sin haber fichado: se le avisó', empleado: recordar.nombre })
      }
    })()
    return () => { vivo = false }
  }, [recordar])

  async function abrir() {
    prepararSonido()
    setSinFichar('')
    const term = await leerLlave(CLAVE_TERMINAL)
    if (!term) { anotarFichada({ accion: 'FICHADA_ERROR', detalle: 'La tablet no está habilitada para fichar', resultado: 'ERROR' }); setAviso('Esta tablet todavía no está habilitada para fichar. Un admin tiene que habilitarla en Más → Equipo → Fichadas.'); return }
    ultimoQr.current = { qr: '', info: null }
    intento.current = { desde: Date.now(), anotado: false }
    setAbierto(true)
  }

  function cerrar() {
    setAbierto(false)
    if (!intento.current.anotado) anotarFichada({ accion: 'FICHADA_SIN_LEER', detalle: `Se abrió Fichar y se cerró sin leer ningún QR (${Math.round((Date.now() - intento.current.desde) / 1000)} s)`, resultado: 'AVISO' })
  }

  async function procesar(qr) {
    // El mismo QR puede leerse dos veces seguidas: no lo mandamos de nuevo
    if (qr === ultimoQr.current.qr && ultimoQr.current.info) return ultimoQr.current.info
    const r = await registrarFichada(qr).catch(e => ({ ok: false, error: e?.message || String(e) }))
    intento.current.anotado = true
    let info
    if (r.ok && r.duplicada) info = { ok: true, nombre: r.nombre, detalle: `Ya habías fichado hoy a las ${corta(r.hora)}` }
    else if (r.ok) info = { ok: true, nombre: r.nombre, detalle: `${r.tipo === 'SALIDA' ? 'Salida' : 'Fichaste'} a las ${corta(r.hora)}` }
    else info = { ok: false, fijo: true, nombre: r.nombre ? `${r.nombre}: no se registró` : 'No se registró', detalle: r.error || 'Error desconocido' }
    sonar(r.ok ? 'ok' : 'error')
    if (r.ok && !r.duplicada) { try { onFichada?.(r.nombre, r.tipo) } catch {} }
    // Sin nombre (falló la conexión), el celular se reconoce por su ID, que está en DISPOSITIVOS
    const celular = /^TBF1\.([0-9a-f]{16})\./.exec(qr)?.[1] || ''
    anotarFichada({
      accion: !r.ok ? 'FICHADA_ERROR' : r.duplicada ? 'FICHADA_REPETIDA' : 'FICHADA_OK', empleado: r.nombre || 'Tablet', idReferencia: celular,
      detalle: r.ok ? info.detalle : `${r.error || 'Error desconocido'}${r.tecnico && r.tecnico !== r.error ? ` (${r.tecnico})` : ''}`, resultado: r.ok ? 'OK' : 'ERROR',
    })
    // Si no hubo respuesta, el mismo QR se tiene que poder mandar de nuevo
    ultimoQr.current = r.sinRed ? { qr: '', info: null } : { qr, info }
    return info
  }

  return (
    <>
      <button style={S.btn} onClick={abrir}>⏱ Fichar</button>
      {abierto && <BarcodeScanner titulo="FICHAR" onDetected={procesar} onClose={cerrar} autoCerrarMs={4000}
        ayuda={{ desdeMs: 8000, texto: 'Todavía no leí ningún QR. Si tu celular ya muestra el ✓, tu fichada está guardada y podés cerrar. Si no, acercá el QR y subí el brillo.' }} cerrarSinLeerMs={60_000}
        onErrorCamara={m => { sonar('error'); intento.current.anotado = true; anotarFichada({ accion: 'FICHADA_ERROR', detalle: `No se pudo usar la cámara (${m})`, resultado: 'ERROR' }) }} />}
      {sinFichar && !abierto && (
        <div style={S.overlay}>
          <div style={S.box} role="dialog" aria-label="Todavía no fichaste">
            <div style={S.titulo}>{sinFichar}, todavía no fichaste hoy</div>
            <div style={S.texto}>Leer las novedades no es fichar. Abrí el QR en tu celular y acercalo a la tablet.</div>
            <button style={{ ...S.ok, padding: 16, fontSize: 20 }} onClick={abrir}>⏱ Fichar ahora</button>
            <button style={S.despues} onClick={() => setSinFichar('')}>Después</button>
          </div>
        </div>
      )}
      {aviso && (
        <div style={S.overlay} onClick={() => setAviso('')}>
          <div style={S.box} onClick={e => e.stopPropagation()}>
            <div style={S.texto}>{aviso}</div>
            <button style={S.ok} onClick={() => setAviso('')}>Entendido</button>
          </div>
        </div>
      )}
    </>
  )
}

const S = {
  btn: { background: 'var(--accent)', border: 'none', borderRadius: 20, padding: '5px 14px', color: '#000', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 800, fontSize: 14, letterSpacing: 1, textTransform: 'uppercase', cursor: 'pointer' },
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,10,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 500, padding: 16 },
  box: { background: 'var(--surface)', border: '2px solid var(--border)', borderRadius: 16, padding: 24, maxWidth: 360, display: 'flex', flexDirection: 'column', gap: 16 },
  titulo: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 800, fontSize: 24, color: 'var(--accent-text)', lineHeight: 1.15 },
  despues: { minHeight: 44, background: 'none', border: '1.5px solid var(--border)', borderRadius: 10, color: 'var(--text)', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: 16, cursor: 'pointer' },
  texto: { fontFamily: 'Barlow, sans-serif', fontSize: 15, color: 'var(--text)', lineHeight: 1.5 },
  ok: { padding: 12, background: 'var(--accent)', border: 'none', borderRadius: 10, color: '#000', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 800, fontSize: 16, cursor: 'pointer' },
}
