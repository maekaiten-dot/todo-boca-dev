// src/lib/sonidoFichada.js
// Sonidos de la tablet al fichar, generados en el navegador:
//   ok    → dos notas agudas que suben · error → tres pitidos graves y ásperos
let ctx = null
// El navegador solo deja sonar después de un toque: se llama al tocar "Fichar"
export function prepararSonido() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return
    ctx ||= new AC()
    if (ctx.state === 'suspended') ctx.resume()
  } catch { /* sin sonido */ }
}
const SONIDOS = {
  ok: { tipo: 'sine', vol: 0.5, notas: [[880, 0, 0.18], [1318.5, 0.15, 0.4]] },
  error: { tipo: 'square', vol: 0.28, notas: [[220, 0, 0.2], [220, 0.28, 0.2], [165, 0.56, 0.45]] },
}
export function sonar(cual) {
  prepararSonido()
  try {
    const s = SONIDOS[cual], t0 = ctx.currentTime + 0.02
    for (const [freq, desde, dura] of s.notas) {
      const o = ctx.createOscillator(), g = ctx.createGain()
      o.type = s.tipo; o.frequency.value = freq
      g.gain.setValueAtTime(0.0001, t0 + desde)
      g.gain.exponentialRampToValueAtTime(s.vol, t0 + desde + 0.02)
      g.gain.setValueAtTime(s.vol, t0 + desde + dura * 0.6)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + desde + dura)
      o.connect(g); g.connect(ctx.destination)
      o.start(t0 + desde); o.stop(t0 + desde + dura + 0.02)
    }
  } catch { /* sin sonido */ }
}
