// src/lib/comprimirImagen.js
// Fotos de artículos más livianas, para no gastar los créditos del plan gratis de Cloudinary.
//  · comprimirImagen: antes de subir, achica la foto de la cámara (3–5 MB) a 800 px de ancho como
//    máximo y la pasa a WebP (o JPEG si el navegador no sabe hacer WebP). Queda en ~50–150 KB.
//    Si algo falla, o si la comprimida no pesa menos, se sube el archivo original.
//  · urlLiviana: para MOSTRAR una foto, pide a Cloudinary una versión chica (ancho dado, formato y
//    calidad automáticos, sin agrandar). La URL guardada en la planilla sigue siendo la original.
//    Se usan solo dos tamaños (300 para listas, 800 para el detalle) para que Cloudinary genere
//    pocas versiones distintas de cada foto.

export async function comprimirImagen(archivo, { anchoMax = 800, calidad = 0.75, formato = 'image/webp' } = {}) {
  if (!archivo || !archivo.type?.startsWith('image/')) return archivo
  try {
    const bitmap = await createImageBitmap(archivo, { imageOrientation: 'from-image' })
    const escala = Math.min(1, anchoMax / bitmap.width)
    const ancho = Math.round(bitmap.width * escala)
    const alto = Math.round(bitmap.height * escala)
    const canvas = document.createElement('canvas')
    canvas.width = ancho; canvas.height = alto
    canvas.getContext('2d').drawImage(bitmap, 0, 0, ancho, alto)
    bitmap.close?.()
    let blob = await new Promise(res => canvas.toBlob(res, formato, calidad))
    if (!blob || blob.type !== formato) blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', calidad))
    if (!blob || blob.size >= archivo.size) return archivo
    const ext = blob.type === 'image/webp' ? 'webp' : 'jpg'
    return new File([blob], (archivo.name || 'foto').replace(/\.[^.]+$/, '') + '.' + ext, { type: blob.type })
  } catch {
    return archivo
  }
}

export function urlLiviana(url, ancho = 300) {
  if (!url || typeof url !== 'string' || !url.includes('res.cloudinary.com') || !url.includes('/image/upload/')) return url
  // si ya tiene una transformación (w_..., f_..., etc.) no se toca
  const resto = url.split('/image/upload/')[1] || ''
  if (/^[a-z]{1,2}_[^/]*\//.test(resto)) return url
  return url.replace('/image/upload/', `/image/upload/w_${ancho},c_limit,f_auto,q_auto/`)
}
