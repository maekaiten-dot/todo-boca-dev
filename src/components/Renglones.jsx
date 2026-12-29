// Listas en el celular: cada cosa en un renglón que entra entero (foto, nombre, dato chico y el número).
// En la tablet y la computadora las pantallas siguen usando su tabla.
import { useEffect, useState } from 'react'
import { urlLiviana } from '../lib/comprimirImagen.js'

export function useCelular() {
  const [celular, setCelular] = useState(() => window.innerWidth < 600)
  useEffect(() => {
    const h = () => setCelular(window.innerWidth < 600)
    window.addEventListener('resize', h)
    return () => window.removeEventListener('resize', h)
  }, [])
  return celular
}

export function Renglon({ foto, icono = '🏷', nombre, sub, monto, nota, colorNota, tachado, apagado, onClick, expandido, label, linea = true, children }) {
  const T = onClick ? 'button' : 'div'
  return (
    <div style={linea ? { borderTop:'1px solid var(--border)' } : undefined}>
      <T style={{ ...R.fila, ...(apagado ? { opacity:.55 } : {}), ...(onClick ? { cursor:'pointer' } : {}) }} onClick={onClick} aria-expanded={expandido} aria-label={label}>
        <span style={R.foto}><span aria-hidden="true">{icono}</span>{foto && <img src={urlLiviana(foto, 300)} alt="" loading="lazy" style={R.img} onError={e => { e.currentTarget.style.display = 'none' }} />}</span>
        <span style={{ flex:1, minWidth:0 }}><span style={{ ...R.nombre, ...(tachado ? { textDecoration:'line-through' } : {}) }}>{nombre}</span>{sub && <span style={R.sub}>{sub}</span>}</span>
        <span style={{ textAlign:'right', flexShrink:0 }}>
          <span style={{ ...R.monto, ...(tachado ? { textDecoration:'line-through' } : {}) }}>{monto}</span>
          {nota && <span style={{ ...R.nota, color: colorNota || 'var(--muted)' }}>{nota}</span>}
        </span>
      </T>
      {children}
    </div>
  )
}

export const MostrarMas = ({ faltan, tanda, onClick }) => faltan > 0
  ? <button style={R.mas} onClick={onClick}>Mostrar {Math.min(tanda, faltan)} más</button> : null

export function OrdenarPor({ valor, opciones, onCambio }) {
  return (
    <label style={R.orden}>Ordenar por
      <select style={R.select} value={valor} onChange={e => onCambio(e.target.value)}>{opciones.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
    </label>
  )
}

export const R = {
  lista: { background:'var(--surface)', padding:'14px 20px 24px', flex:'1 0 auto' },
  fila: { width:'100%', display:'flex', alignItems:'center', gap:12, padding:'12px 0', background:'none', border:'none', color:'var(--text)', textAlign:'left', fontFamily:'Barlow, sans-serif' },
  foto: { position:'relative', width:56, height:56, flexShrink:0, borderRadius:6, overflow:'hidden', background:'var(--surface2)', color:'var(--info)', fontSize:22, display:'flex', alignItems:'center', justifyContent:'center' },
  img: { position:'absolute', inset:0, width:'100%', height:'100%', objectFit:'cover' },
  nombre: { display:'block', fontWeight:500, fontSize:16, lineHeight:1.3 },
  sub: { display:'block', fontSize:14, color:'var(--muted)', lineHeight:1.35 },
  monto: { display:'block', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:22, lineHeight:1.1, whiteSpace:'nowrap' },
  nota: { display:'block', fontSize:14, whiteSpace:'nowrap' },
  mas: { width:'100%', minHeight:48, marginTop:14, background:'var(--surface2)', border:'none', borderRadius:6, color:'var(--text)', fontFamily:'Barlow, sans-serif', fontWeight:500, fontSize:16, cursor:'pointer' },
  orden: { display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, color:'var(--muted)', fontSize:15, paddingBottom:12 },
  select: { minHeight:44, padding:'0 12px', background:'var(--surface2)', border:'none', borderRadius:6, color:'var(--text)', fontFamily:'Barlow, sans-serif', fontWeight:500, fontSize:16 },
  datos: { display:'grid', gridTemplateColumns:'auto 1fr', gap:'4px 16px', padding:'0 0 14px 68px', fontSize:15 },
}
