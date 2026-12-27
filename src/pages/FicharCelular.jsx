// src/pages/FicharCelular.jsx
// Pantalla que abre cada empleada en SU celular (?fichar=1).
// Muestra un QR firmado que cambia cada 10 segundos para escanear en la tablet, y avisa cuando la fichada
// quedó guardada (lo consulta en la planilla: el celular no se entera por su cuenta).
import { useEffect, useRef, useState } from 'react'
import QrSvg from '../components/QrSvg.jsx'
import { CSS_GLOBAL } from '../App.jsx'
import { leerLlave, borrarLlave, vincularCelular, generarQrFichada, sincronizarHora, ahoraServidor, estadoCelular, fichadasDeHoy, pedirAlmacenamientoPersistente, esIphone, esIconoInicio, CLAVE_CELULAR, QR_ROTACION_MS } from '../api/fichadas.js'

export default function FicharCelular() {
  const tokenUrl = new URLSearchParams(window.location.search).get('v')
  const [estado, setEstado] = useState('cargando') // cargando | sinVincular | vinculando | listo | dadoDeBaja | error
  const [llave, setLlave] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    (async () => {
      if (!window.crypto?.subtle || !window.indexedDB) { setError('Este navegador no es compatible. Abrí el link con Chrome o Safari.'); setEstado('error'); return }
      await sincronizarHora()
      const guardada = await leerLlave(CLAVE_CELULAR)
      if (guardada) {
        const activo = await estadoCelular(guardada.idDispositivo)
        if (activo !== false) {
          // Ya vinculado: mostrar el QR aunque el link (o el acceso directo) traiga un código de vinculación viejo
          if (tokenUrl) window.history.replaceState(null, '', `${window.location.pathname}?fichar=1`)
          pedirAlmacenamientoPersistente()
          setLlave(guardada); setEstado('listo'); return
        }
        await borrarLlave(CLAVE_CELULAR)
        if (!tokenUrl) { setLlave(guardada); setEstado('dadoDeBaja'); return }
      }
      setEstado('sinVincular')
    })()
  }, [])

  async function vincular() {
    setEstado('vinculando'); setError('')
    try {
      const datos = await vincularCelular(tokenUrl)
      window.history.replaceState(null, '', `${window.location.pathname}?fichar=1`)
      pedirAlmacenamientoPersistente()
      setLlave(datos); setEstado('listo')
    } catch (e) { setError(e.message); setEstado('sinVincular') }
  }

  return (
    <>
      <style>{CSS_GLOBAL}</style>
      <div style={S.page}>
        <div style={S.logo}><span style={S.todo}>TODO</span><span style={S.boca}>BOCA</span></div>
        {estado === 'cargando' && <div style={S.muted}>Cargando…</div>}
        {estado === 'error' && <div style={S.error}>{error}</div>}

        {(estado === 'sinVincular' || estado === 'vinculando') && (
          tokenUrl && esIphone() && !esIconoInicio() ? (
            <div style={S.card}>
              <div style={S.titulo}>Antes de vincular</div>
              <div style={S.muted}>En iPhone hay que vincular desde el ícono de la pantalla de inicio:</div>
              <div style={S.pasos}>
                <div>1. Tocá el botón <b>Compartir</b> de Safari (el cuadrado con la flecha).</div>
                <div>2. Elegí <b>Agregar a inicio</b> y después <b>Agregar</b>.</div>
                <div>3. Abrí el ícono nuevo de TODO BOCA y tocá <b>Vincular</b> ahí.</div>
              </div>
              <div style={S.muted}>Hacelo dentro de los próximos 10 minutos, mientras el código de vinculación siga vigente.</div>
            </div>
          ) : tokenUrl ? (
            <div style={S.card}>
              <div style={S.titulo}>Vincular este celular</div>
              <div style={S.muted}>Este va a ser el único celular desde el que vas a poder fichar. Si ya tenías otro vinculado, queda dado de baja.</div>
              {error && <div style={S.error}>{error}</div>}
              <button style={S.btn} onClick={vincular} disabled={estado === 'vinculando'}>{estado === 'vinculando' ? 'Vinculando…' : 'Vincular'}</button>
            </div>
          ) : (
            <div style={S.card}>
              <div style={S.titulo}>Celular sin vincular</div>
              <div style={S.muted}>Pedile al admin que te muestre el QR de vinculación desde TODO BOCA (Más → Equipo → Fichadas) y escanealo con la cámara de este celular.</div>
            </div>
          )
        )}

        {estado === 'dadoDeBaja' && (
          <div style={S.card}>
            <div style={S.titulo}>Celular desvinculado</div>
            <div style={S.muted}>{llave?.nombre ? `${llave.nombre}, este` : 'Este'} celular ya no está habilitado para fichar (se vinculó otro o lo dieron de baja). Pedile al admin un QR de vinculación nuevo.</div>
          </div>
        )}
        {estado === 'listo' && llave && <Fichar llave={llave} />}
      </div>
    </>
  )
}

// Cada cuánto se consulta si la fichada quedó guardada: seguido al principio, y después más espaciado
const CONSULTA_MS = 4000, CONSULTA_LENTA_MS = 20_000, RAPIDO_MS = 2 * 60_000
const horaCorta = h => String(h || '').split(':').slice(0, 2).join(':')

function useFichadasDeHoy(llave) {
  const [hoy, setHoy] = useState(undefined)   // undefined: consultando · null: no se pudo · [{ hora, tipo }]
  const [nueva, setNueva] = useState(null)    // la que se guardó con esta pantalla abierta
  const cuantas = useRef(null)
  useEffect(() => {
    let vivo = true, reloj, desde = Date.now(), vuelta = 0
    async function consultar() {
      clearTimeout(reloj)
      const mia = ++vuelta
      if (document.visibilityState === 'visible') {
        const l = await fichadasDeHoy(llave.idDispositivo)
        if (!vivo || mia !== vuelta) return
        setHoy(l)
        if (l) {
          if (cuantas.current !== null && l.length > cuantas.current) setNueva(l[l.length - 1])
          cuantas.current = l.length
        }
      }
      reloj = setTimeout(consultar, Date.now() - desde < RAPIDO_MS ? CONSULTA_MS : CONSULTA_LENTA_MS)
    }
    const alVolver = () => { if (document.visibilityState === 'visible') { desde = Date.now(); consultar() } }
    consultar()
    document.addEventListener('visibilitychange', alVolver)
    return () => { vivo = false; clearTimeout(reloj); document.removeEventListener('visibilitychange', alVolver) }
  }, [llave])
  return { hoy, nueva, olvidarNueva: () => setNueva(null) }
}

// Decide qué mostrar: el ✓ si ya fichó, o el QR
function Fichar({ llave }) {
  const { hoy, nueva, olvidarNueva } = useFichadasDeHoy(llave)
  const [verQr, setVerQr] = useState(false)
  useEffect(() => { if (nueva) setVerQr(false) }, [nueva])
  const ultima = nueva || hoy?.[hoy.length - 1]
  if (ultima && !verQr) return (
    <div style={{ ...S.card, borderColor: '#22c55e' }} role="status">
      <div style={S.nombre}>{llave.nombre}</div>
      <div style={S.tilde}>✓</div>
      <div style={S.fichaste}>{ultima.tipo === 'SALIDA' ? 'Fichaste la salida' : 'Fichaste'} a las {horaCorta(ultima.hora)}</div>
      <div style={S.muted}>Quedó guardado.</div>
      <button style={S.btnSec} onClick={() => { olvidarNueva(); setVerQr(true) }}>Mostrar el QR de nuevo</button>
    </div>
  )
  return (<>
    <div style={{ ...S.estado, ...(hoy === null ? S.estadoError : ultima ? S.estadoOk : {}) }} role="status">
      {hoy === undefined ? 'Verificando…' : hoy === null ? 'No se pudo verificar desde el celular: fijate que la tablet muestre el ✓ verde' : ultima ? `✓ Ya fichaste a las ${horaCorta(ultima.hora)}` : 'Todavía no fichaste hoy'}
    </div>
    <QrRotativo llave={llave} />
  </>)
}

function QrRotativo({ llave }) {
  const [qr, setQr] = useState('')
  const [, setTick] = useState(0)

  useEffect(() => {
    let vivo = true
    async function renovar() { const t = await generarQrFichada(llave); if (vivo) setQr(t) }
    renovar()
    const iv = setInterval(renovar, QR_ROTACION_MS)
    const tick = setInterval(() => setTick(t => t + 1), 250)
    const resync = setInterval(sincronizarHora, 5 * 60_000)
    return () => { vivo = false; clearInterval(iv); clearInterval(tick); clearInterval(resync) }
  }, [llave])

  const generado = Number(qr.split('.')[2]) || ahoraServidor()
  const restante = Math.max(0, 1 - (ahoraServidor() - generado) / QR_ROTACION_MS)
  const hora = new Date(ahoraServidor()).toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

  return (
    <div style={S.card}>
      <div style={S.nombre}>{llave.nombre}</div>
      <div style={S.qrBox}>{qr ? <QrSvg texto={qr} size={260} /> : <div style={S.muted}>Generando…</div>}</div>
      <div style={S.barra}><div style={{ ...S.barraLlena, width: `${restante * 100}%` }} /></div>
      <div style={S.hora}>{hora}</div>
      <div style={S.muted}>Mostrale este código a la tablet del local y esperá a que acá aparezca el ✓. Cambia cada 10 segundos: una captura de pantalla no sirve.</div>
    </div>
  )
}

const S = {
  page: { height: '100%', overflowY: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 20, padding: '28px 16px', background: 'var(--bg)' },
  logo: { display: 'flex', alignItems: 'baseline', gap: 6 },
  todo: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 800, fontSize: 28, color: 'var(--text)', letterSpacing: 3 },
  boca: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 800, fontSize: 28, color:'var(--accent-text)', letterSpacing: 3 },
  card: { width: '100%', maxWidth: 380, background: 'var(--surface)', border: '2px solid var(--border)', borderRadius: 16, padding: 20, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, textAlign: 'center' },
  titulo: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 800, fontSize: 24, color:'var(--accent-text)', letterSpacing: 1, textTransform: 'uppercase' },
  nombre: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 800, fontSize: 30, color: 'var(--text)', letterSpacing: 1 },
  estado: { width: '100%', maxWidth: 380, padding: '12px 16px', borderRadius: 12, border: '2px solid #f59e0b', color: '#f59e0b', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: 20, textAlign: 'center', lineHeight: 1.25 },
  estadoOk: { borderColor: '#22c55e', color: '#22c55e' },
  estadoError: { borderColor: '#ef4444', color: '#ef4444', fontSize: 17 },
  tilde: { width: 130, height: 130, borderRadius: '50%', background: '#22c55e', color: '#fff', fontSize: 84, lineHeight: '130px' },
  fichaste: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 800, fontSize: 30, color: '#22c55e', lineHeight: 1.15 },
  btnSec: { minHeight: 46, padding: '0 18px', background: 'none', border: '1.5px solid var(--border)', borderRadius: 10, color: 'var(--text)', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: 16, cursor: 'pointer' },
  muted: { fontFamily: 'Barlow, sans-serif', fontSize: 14, color: 'var(--muted)', lineHeight: 1.5 },
  error: { fontFamily: 'Barlow, sans-serif', fontSize: 14, color: '#ef4444', lineHeight: 1.5 },
  btn: { width: '100%', padding: 14, background: 'var(--accent)', border: 'none', borderRadius: 10, color: '#000', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 800, fontSize: 18, letterSpacing: 1, cursor: 'pointer' },
  pasos: { fontFamily: 'Barlow, sans-serif', fontSize: 14, color: 'var(--text)', lineHeight: 1.6, textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 6 },
  qrBox: { background: '#fff', padding: 10, borderRadius: 12, lineHeight: 0 },
  barra: { width: 260, height: 6, background: 'var(--surface2)', borderRadius: 3, overflow: 'hidden' },
  barraLlena: { height: '100%', background: 'var(--accent)', transition: 'width 0.25s linear' },
  hora: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: 22, color: 'var(--text)', letterSpacing: 2 },
}
