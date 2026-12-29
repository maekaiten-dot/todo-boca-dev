// src/lib/useLectorPistola.js
// Lector de QR de mano ("pistola", USB o Bluetooth): para la tablet es un teclado que escribe el
// código muy rápido y aprieta Enter. Se reconoce por la velocidad: en promedio menos de PROMEDIO_MAX ms
// entre teclas (una persona no escribe tan rápido). Se mira el promedio y no cada tecla porque, con la
// tablet ocupada redibujando la lista, algunas teclas llegan un poco más separadas. Funciona aunque el cursor esté en el buscador: el código
// leído no se queda escrito ahí (onLeido recibe también lo que había que sacar del buscador).
import { useEffect, useRef } from 'react'

const MAX_PAUSA = 150      // ms: una pausa más larga corta el código (empieza otro)
const PROMEDIO_MAX = 70    // ms promedio entre teclas para que sea la pistola
const MIN_LARGO = 5

export default function useLectorPistola(onLeido, activo = true) {
  const ref = useRef({ buf: '', ultimo: 0, inicio: 0 })
  const cb = useRef(onLeido)
  cb.current = onLeido
  useEffect(() => {
    if (!activo) return
    const onKey = e => {
      const st = ref.current
      // Hora en que se apretó la tecla (no cuando se atiende): con la tablet ocupada dibujando, las
      // teclas se atienden tarde pero la hora de cada una sigue siendo la de la pistola
      const ahora = e.timeStamp || performance.now()
      const pausa = ahora - st.ultimo
      st.ultimo = ahora
      if (e.key === 'Enter' || e.key === 'Tab') {
        const codigo = st.buf
        const promedio = codigo.length > 1 ? (st.ultimoChar - st.inicio) / (codigo.length - 1) : Infinity
        const esPistola = codigo.length >= MIN_LARGO && promedio < PROMEDIO_MAX && pausa < 300
        st.buf = ''
        if (esPistola) {
          e.preventDefault(); e.stopPropagation()
          cb.current?.(codigo)
        }
        return
      }
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return
      if (pausa > MAX_PAUSA) { st.buf = e.key; st.inicio = ahora }
      else st.buf += e.key
      st.ultimoChar = ahora
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [activo])
}

// Saca del texto del buscador lo que escribió la pistola (va al final)
export function sinCodigo(texto, codigo) {
  const t = String(texto || '')
  return t.endsWith(codigo) ? t.slice(0, -codigo.length) : t
}
