// src/components/BarcodeScanner.jsx
import { useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'

// onDetected puede devolver { ok, nombre } o una promesa (ej. fichadas, que consultan al servidor).
// info.fijo (con ok false): el error queda en pantalla hasta tocar "Volver a intentar" o cerrar
// titulo: texto del encabezado · autoCerrarMs: cierra solo tras un resultado ok (0 = no cierra)
// ayuda: { desdeMs, texto } si pasa ese tiempo sin leer nada · cerrarSinLeerMs: cierra solo si no se lee nada
export default function BarcodeScanner({ onDetected, onClose, onErrorCamara, titulo = 'ESCANEAR QR', autoCerrarMs = 0, ayuda = null, cerrarSinLeerMs = 0, zIndex = 0 }) {
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const streamRef = useRef(null)
  const animFrameRef = useRef(null)
  const detectorRef = useRef(null)
  const [confirmacion, setConfirmacion] = useState(null)
  const [error, setError] = useState(null)
  const pausedRef = useRef(false)
  const [usando, setUsando] = useState('') // 'native' | 'jsqr'

  const turno = useRef(0)   // cambia al desmontar: una cámara que termina de abrir después se apaga y no avisa error
  useEffect(() => {
    pausedRef.current = false
    startCamera(++turno.current)
    return () => {
      turno.current++
      pausedRef.current = true
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current)
      stopStream()
    }
  }, [])

  async function startCamera(mio) {
    try {
      // Intentar BarcodeDetector nativo primero
      if ('BarcodeDetector' in window) {
        try {
          const supported = await window.BarcodeDetector.getSupportedFormats()
          if (supported.includes('qr_code')) {
            detectorRef.current = new window.BarcodeDetector({ formats: ['qr_code'] })
            setUsando('native')
          }
        } catch (_) {}
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'user' }, // cámara delantera
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        }
      })
      if (mio !== turno.current) { stream.getTracks().forEach(t => t.stop()); return }
      streamRef.current = stream

      // Autoenfoque continuo
      const track = stream.getVideoTracks()[0]
      try {
        const caps = track.getCapabilities?.()
        if (caps?.focusMode?.includes('continuous')) {
          await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] })
        }
      } catch (_) {}

      if (videoRef.current) {
        videoRef.current.srcObject = stream
        videoRef.current.setAttribute('playsinline', true)
        await videoRef.current.play()
        if (!usando) setUsando(detectorRef.current ? 'native' : 'jsqr')
        scanLoop()
      }
    } catch (e) {
      if (mio !== turno.current) return
      setError('No se pudo acceder a la cámara. Verificá los permisos.')
      onErrorCamara?.(e?.message || String(e))
    }
  }

  function stopStream() {
    try {
      streamRef.current?.getTracks().forEach(t => t.stop())
      streamRef.current = null
      if (videoRef.current) videoRef.current.srcObject = null
    } catch (_) {}
  }

  async function scanLoop() {
    if (pausedRef.current) return

    const video = videoRef.current
    if (!video || video.readyState !== video.HAVE_ENOUGH_DATA) {
      animFrameRef.current = requestAnimationFrame(scanLoop)
      return
    }

    try {
      // Intento 1: BarcodeDetector nativo (más preciso, usa hardware)
      if (detectorRef.current) {
        const barcodes = await detectorRef.current.detect(video)
        if (barcodes.length > 0) {
          handleDetected(barcodes[0].rawValue)
          return
        }
        animFrameRef.current = requestAnimationFrame(scanLoop)
        return
      }

      // Fallback: jsQR
      const canvas = canvasRef.current
      if (!canvas) { animFrameRef.current = requestAnimationFrame(scanLoop); return }

      const w = video.videoWidth
      const h = video.videoHeight
      canvas.width = w
      canvas.height = h

      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      ctx.drawImage(video, 0, 0, w, h)
      const imageData = ctx.getImageData(0, 0, w, h)

      const code = jsQR(imageData.data, w, h, { inversionAttempts: 'attemptBoth' })
      if (code?.data) {
        handleDetected(code.data)
        return
      }
    } catch (_) {}

    animFrameRef.current = requestAnimationFrame(scanLoop)
  }

  const cerradoRef = useRef(false)

  // Cámara abierta sin leer nada: primero explica qué hacer y después cierra (se reinicia con cada lectura)
  const [sinLeer, setSinLeer] = useState(false)
  useEffect(() => {
    setSinLeer(false)
    if (confirmacion) return
    const a = ayuda && setTimeout(() => setSinLeer(true), ayuda.desdeMs)
    const b = cerrarSinLeerMs && setTimeout(() => { if (!cerradoRef.current) handleClose() }, cerrarSinLeerMs)
    return () => { clearTimeout(a); clearTimeout(b) }
  }, [confirmacion])

  async function handleDetected(valor) {
    pausedRef.current = true
    let info = onDetected(valor)
    if (info && typeof info.then === 'function') {
      setConfirmacion({ ok: null, nombre: 'Verificando…' })
      try { info = await info } catch (e) { info = { ok: false, nombre: e.message || 'Error' } }
    }
    if (cerradoRef.current) return
    setConfirmacion(info)
    if (info?.ok && autoCerrarMs > 0) { setTimeout(() => { if (!cerradoRef.current) handleClose() }, autoCerrarMs); return }
    if (info?.fijo) return
    setTimeout(seguir, info?.duracionMs || 1500)
  }

  function seguir() {
    if (cerradoRef.current) return
    setConfirmacion(null)
    pausedRef.current = false
    scanLoop()
  }

  // Mientras verifica no se puede cerrar (se perdería el resultado), y un error fijo no se cierra tocando afuera
  const verificando = confirmacion?.ok === null
  const errorFijo = confirmacion?.ok === false && confirmacion.fijo

  function handleClose() {
    cerradoRef.current = true
    pausedRef.current = true
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current)
    stopStream()
    onClose()
  }

  return (
    <div style={zIndex ? { ...S.overlay, zIndex } : S.overlay} onClick={() => { if (!verificando && !errorFijo) handleClose() }}>
      <div style={S.box} onClick={e => e.stopPropagation()}>
        <div style={S.header}>
          <span style={S.title}>{titulo}</span>
          <div style={{display:'flex', alignItems:'center', gap:8}}>
            {usando && (
              <span style={{...S.badge, ...(usando==='native' ? S.badgeNative : S.badgeJsqr)}}>
                {usando === 'native' ? '⚡ Nativo' : 'jsQR'}
              </span>
            )}
            <button style={{ ...S.closeBtn, ...(verificando ? { opacity: 0.3 } : {}) }} onClick={handleClose} disabled={verificando} aria-label="Cerrar">✕</button>
          </div>
        </div>

        {error ? (
          <div style={S.error}>{error}</div>
        ) : (
          <div style={S.videoWrap}>
            <video ref={videoRef} style={S.video} muted playsInline />
            <canvas ref={canvasRef} style={{ display: 'none' }} />
            <div style={S.crosshair} />
            {!confirmacion && (sinLeer ? <div style={S.ayuda} role="status">{ayuda.texto}</div> : <div style={S.hint}>Apuntá el QR al recuadro</div>)}
            {confirmacion && (
              <div style={{...S.confirmBanner, ...(confirmacion.ok === null ? S.confirmPendiente : confirmacion.ok ? S.confirmOk : S.confirmError)}}>
                <div style={S.confirmIcon}>{confirmacion.ok === null ? '…' : confirmacion.ok ? '✓' : '✕'}</div>
                <div style={S.confirmNombre}>{confirmacion.nombre}</div>
                {confirmacion.detalle && <div style={S.confirmDetalle}>{confirmacion.detalle}</div>}
                {errorFijo && <button style={S.reintentar} onClick={seguir}>Volver a intentar</button>}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

const S = {
  overlay: { position:'fixed', inset:0, background:'var(--overlay)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:300 },
  box: { background:'var(--surface)', border:'1px solid transparent', borderRadius:6, overflow:'hidden', width:'min(480px, 95vw)', display:'flex', flexDirection:'column' },
  header: { display:'flex', justifyContent:'space-between', alignItems:'center', padding:'14px 18px', borderBottom:'none' },
  title: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:20, color:'var(--accent-text)' },
  badge: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, padding:'2px 8px', borderRadius:6 },
  badgeNative: { background:'color-mix(in srgb, var(--success) 20%, transparent)', color:'var(--success)' },
  badgeJsqr: { background:'color-mix(in srgb, var(--accent) 9%, transparent)', color:'var(--accent-text)' },
  closeBtn: { background:'none', border:'none', color:'var(--muted)', fontSize:20, cursor:'pointer', padding:'0 4px' },
  videoWrap: { position:'relative', background:'#000', aspectRatio:'4/3' },
  video: { width:'100%', height:'100%', objectFit:'cover', display:'block' },
  crosshair: { position:'absolute', inset:0, margin:'auto', width:'65%', height:'65%', border:'2.5px solid var(--accent)', borderRadius:6, boxShadow:'0 0 0 2000px rgba(0,0,0,0.4)' },
  hint: { position:'absolute', bottom:16, left:0, right:0, textAlign:'center', fontFamily:'Barlow, sans-serif', fontSize:14, color:'rgba(255,255,255,0.8)' },
  ayuda: { position:'absolute', left:0, right:0, bottom:0, padding:'14px 18px', background:'rgba(3,26,74,0.94)', textAlign:'center', fontFamily:'Barlow, sans-serif', fontSize:17, lineHeight:1.4, color:'#fff' },
  confirmBanner: { position:'absolute', inset:0, display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:12 },
  confirmOk: { background:'color-mix(in srgb, var(--success) 92%, transparent)' },
  confirmError: { background:'color-mix(in srgb, var(--mal) 92%, transparent)' },
  confirmPendiente: { background:'rgba(3,26,74,0.92)' },
  confirmDetalle: { fontFamily:'Barlow, sans-serif', fontSize:16, color:'#fff', textAlign:'center', padding:'0 20px', opacity:0.95 },
  reintentar: { minHeight:48, padding:'0 24px', border:'none', borderRadius:6, background:'#fff', color:'#991b1b', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:20, cursor:'pointer' },
  confirmIcon: { fontSize:64, color:'#fff', lineHeight:1 },
  confirmNombre: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:26, color:'#fff', textAlign:'center', padding:'0 20px' },
  error: { padding:32, textAlign:'center', fontFamily:'Barlow, sans-serif', fontSize:15, color:'var(--mal)' },
}
