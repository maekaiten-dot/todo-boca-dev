// Movimiento y bloques de carga. Los íconos de línea se cargan desde src/tema/iconos.woff2.
import { useRef, useState } from 'react'
import iconos from './iconos.woff2?url'

const cara = (familia, pesos) => pesos.map(p => `@font-face { font-family: '${familia}'; font-weight: ${p}; src: url(${iconos}) format('woff2'); unicode-range: U+E000-E0FF; }`).join('\n  ')

export const CSS_TEMA = `
  ${cara('Barlow', [400, 500, 600, 700])}
  ${cara('Barlow Condensed', [400, 600, 700, 800])}
  @keyframes hueso { from { opacity: 1 } to { opacity: .55 } }
  @keyframes entra { from { opacity: 0; transform: translateY(6px) } to { opacity: 1; transform: none } }
  @keyframes cambia { from { opacity: .35 } to { opacity: 1 } }
  @keyframes franja { from { clip-path: inset(0 100% 0 0) } to { clip-path: inset(0) } }
  @keyframes crece { from { transform: scaleX(0) } to { transform: none } }
  .hueso { display: block; border-radius: 6px; background: var(--surface2); animation: hueso .8s ease-in-out infinite alternate; }
  .entra, .escalera > * { animation: entra .28s cubic-bezier(.2,.7,.3,1) backwards; }
  .escalera > *:nth-child(2) { animation-delay: 45ms } .escalera > *:nth-child(3) { animation-delay: 90ms } .escalera > *:nth-child(4) { animation-delay: 135ms }
  .escalera > *:nth-child(5) { animation-delay: 180ms } .escalera > *:nth-child(6) { animation-delay: 225ms } .escalera > *:nth-child(n+7) { animation-delay: 270ms }
  .cambia { animation: cambia .2s ease-out; }
  .franja { animation: franja .46s cubic-bezier(.2,.7,.3,1) backwards; }
  .crece { transform-origin: left; animation: crece .5s cubic-bezier(.2,.7,.3,1) backwards; }
  .sin-barra { scrollbar-width: none } .sin-barra::-webkit-scrollbar { display: none }
  .acciones-pago button { min-height: 44px !important; padding: 0 14px !important; border: none !important; border-radius: 6px !important; background: var(--surface2) !important; color: var(--text) !important; font: 500 16px Barlow, sans-serif !important; }
  .perfil-angosto { display: none }
  @media (max-width: 1099px) { .aviso-icono .aviso-texto { display: none } }
  @media (max-width: 599px) { .aviso-texto.corto, .perfil-ancho { display: none } .perfil-angosto { display: block } .cab-der { gap: 5px !important } .cab-der > button, .cab-der > div > button { min-width: 40px !important; padding: 0 7px !important } }
  @keyframes giro { to { transform: rotate(360deg) } }
  .pagina > * { animation: entra .3s cubic-bezier(.2,.7,.3,1) backwards; transition: opacity .28s ease; }
  .pagina > *:nth-child(2) { animation-delay: 50ms } .pagina > *:nth-child(3) { animation-delay: 100ms } .pagina > *:nth-child(4) { animation-delay: 150ms } .pagina > *:nth-child(n+5) { animation-delay: 200ms }
  .pagina > .franja { animation: franja .46s cubic-bezier(.2,.7,.3,1) .08s backwards; }
  .recargando > *:not(:first-child):not([style*="fixed"]) { opacity: .45; }
  .recargando > .franja { animation: none; opacity: 1 !important; }
  .giro { display: inline-block; } .recargando .giro { animation: giro .8s linear infinite; }
  .nav-marca { position: absolute; inset: 0 auto 0 0; background: var(--surface2); transition: transform .26s cubic-bezier(.2,.7,.3,1); }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
`

// true solo la primera vez: al actualizar se deja lo que ya se ve y los números cambian en su lugar
export function usePrimeraCarga(cargando, error) {
  const lista = useRef(false), antes = useRef(false)
  if (antes.current && !cargando && !error) lista.current = true
  antes.current = cargando
  return cargando && !lista.current
}
// Para las pantallas sin estado de carga propio: [actualizando, correr(fn que devuelve una promesa)]
export function useActualizar() {
  const [act, setAct] = useState(false)
  return [act, async fn => { setAct(true); try { await fn() } finally { setAct(false) } }]
}
export const clasePagina = cargando => cargando ? 'pagina recargando' : 'pagina'

const Hueso = p => <span className="hueso" style={p} />
export const ListaHuesos = ({ filas = 6 }) => Array.from({ length: filas }, (_, i) => (
  <span key={i} style={{ display:'flex', gap:14, alignItems:'center', padding:'12px 0', borderTop:'1px solid var(--border)' }}>
    <Hueso width={56} height={56} flexShrink={0} />
    <span style={{ flex:1, display:'flex', flexDirection:'column', gap:8 }}><Hueso height={15} width={`${68 - (i % 3) * 12}%`} /><Hueso height={12} width="36%" /></span>
    <Hueso width={72} height={22} flexShrink={0} />
  </span>
))

// Lo que se ve la primera vez: el título ya puesto y cada bloque en su lugar, para que nada salte
export function Esqueleto({ titulo = '', franja = false, tipo = 'lista' }) {
  return (
    <div role="status" aria-label={`Cargando ${titulo}`} style={{ flex:1, overflow:'hidden' }}>
      <div style={{ padding:'8px 20px 18px' }}>
        <div style={{ minHeight:44, display:'flex', alignItems:'center', fontFamily:'Barlow, sans-serif', fontWeight:600, fontSize:20 }}>{titulo || <Hueso height={20} width={150} />}</div>
        {franja && <Hueso height={62} width={250} />}
      </div>
      {franja && <span className="hueso" style={{ height:66, borderRadius:0 }} />}
      <div style={{ padding:'18px 20px' }}>
        {tipo === 'lista' ? <ListaHuesos /> : tipo === 'grafico' ? (
          <span style={{ display:'flex', alignItems:'flex-end', gap:4, height:260 }}>{Array.from({ length: 24 }, (_, i) => <Hueso key={i} flex={1} height={`${35 + ((i * 37) % 60)}%`} borderRadius="2px 2px 0 0" />)}</span>
        ) : (
          <span style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(150px, 1fr))', gap:12 }}>{Array.from({ length: 6 }, (_, i) => <Hueso key={i} height={82} />)}</span>
        )}
      </div>
    </div>
  )
}
