// Estreno del diseño nuevo: hasta el 30/12/2026 a las 6:00 (hora de Buenos Aires) se ve el diseño anterior
// (carpeta src-anterior) y desde ese momento el nuevo (src), en los dos locales, sin publicar nada.
// Para mirar uno u otro en un solo dispositivo: ?diseno=nuevo o ?diseno=anterior en la dirección.
// Cuando el nuevo quede firme: borrar src-anterior y dejar acá solo import('./inicio.jsx').
const ESTRENO = Date.parse('2026-12-30T06:00:00-03:00')

const pedido = new URLSearchParams(window.location.search).get('diseno')
const nuevo = pedido ? pedido !== 'anterior' : Date.now() >= ESTRENO

const pantalla = nuevo ? import('./inicio.jsx') : import('../src-anterior/main.jsx')
pantalla.catch(e => {
  console.error(e)
  document.getElementById('root').textContent = 'No se pudo abrir la app. Revisá la conexión y recargá la página.'
})

// Si la app quedó abierta de antes, se recarga sola al llegar la hora (solo si hay conexión)
if (!nuevo && !pedido) {
  let probando = false
  const revisar = async () => {
    if (probando || Date.now() < ESTRENO) return
    probando = true
    try { const r = await fetch(window.location.href, { cache: 'no-store' }); if (r.ok) window.location.reload() } catch { /* sin conexión: prueba de nuevo en un rato */ }
    probando = false
  }
  setInterval(revisar, 30000)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) revisar() })
}
