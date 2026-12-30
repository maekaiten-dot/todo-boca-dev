// src/components/FotoArticulo.jsx
// Foto chica de un artículo para listas, tablas y desplegables (o 📦 si no tiene o no carga).
// Se le pasa `src`, o solo el código (`id`) o el nombre: la foto sale de los artículos ya leídos.
// Regla de la app: donde se lista o se nombra un artículo, va su foto.
import { urlLiviana } from '../lib/comprimirImagen.js'
import { fotoDe } from '../api/sheets.js'
import { useState } from 'react'

export default function FotoArticulo({ src, id, nombre, tam = 52 }) {
  const url = src || fotoDe(id, nombre)
  const [mal, setMal] = useState('')
  const caja = { width: tam, height: tam, borderRadius: 6, flexShrink: 0, objectFit: 'cover', background: 'var(--surface2, var(--bg))', color: 'var(--info)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: Math.round(tam * 0.42) }
  return url && mal !== url ? <img src={urlLiviana(url, 300)} alt="" loading="lazy" data-foto-articulo="" style={caja} onError={() => setMal(url)} /> : <span style={caja} data-foto-articulo="" aria-hidden="true">📦</span>
}
