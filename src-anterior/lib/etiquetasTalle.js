// src/lib/etiquetasTalle.js
// Etiquetas colgantes con QR para prendas por talle: hoja A4 de 5 × 5 etiquetas de 4 × 5,5 cm, con la
// línea de corte y el agujero marcado para pasar la plastiflecha de la pistola etiquetadora.
// El QR tiene el código del talle (TB01143-L): al leerlo con la cámara o la pistola entra ese talle.
import { QRCodeEncoder, QRCodeDecoderErrorCorrectionLevel } from '@zxing/library'
import { talleDe, padreDe } from './talles.js'

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

export function svgQr(texto, margen = 1) {
  const m = QRCodeEncoder.encode(texto, QRCodeDecoderErrorCorrectionLevel.M).getMatrix()
  const n = m.getWidth()
  let d = ''
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m.get(x, y) === 1) d += `M${x + margen},${y + margen}h1v1h-1z`
  const t = n + margen * 2
  return `<svg viewBox="0 0 ${t} ${t}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`
}

// items: [{ id, nombre (del modelo), cantidad }]
export function htmlEtiquetas(items, titulo = 'Etiquetas') {
  const lista = items.flatMap(it => Array.from({ length: Math.max(0, Math.round(Number(it.cantidad) || 0)) }, () => it))
  const qrs = {}
  const tarjetas = lista.map(it => {
    qrs[it.id] ||= svgQr(it.id)
    return `<div class="tag"><div class="aguj"></div><div class="talle">${esc(talleDe(it.id))}</div><div class="qr">${qrs[it.id]}</div><div class="nom">${esc(it.nombre)}</div><div class="cod">${esc(padreDe(it.id))} · ${esc(talleDe(it.id))}</div></div>`
  }).join('')
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>
@page{size:A4;margin:8mm 5mm}
*{box-sizing:border-box}
body{margin:0;font-family:Arial,Helvetica,sans-serif;color:#000;background:#fff}
.hoja{display:grid;grid-template-columns:repeat(5,40mm);grid-auto-rows:55mm;justify-content:center}
.tag{border:0.3mm dashed #999;display:flex;flex-direction:column;align-items:center;padding:2mm 2mm 1.5mm;overflow:hidden;break-inside:avoid}
.aguj{width:4mm;height:4mm;border:0.4mm solid #666;border-radius:50%;margin-bottom:1mm;flex-shrink:0}
.talle{font-weight:800;font-size:22pt;line-height:1;margin-bottom:1mm}
.qr{width:27mm;height:27mm;flex-shrink:0}.qr svg{width:100%;height:100%;display:block}
.nom{font-size:7pt;line-height:1.15;text-align:center;margin-top:1.2mm;max-height:2.3em;overflow:hidden}
.cod{font-size:7pt;font-weight:700;margin-top:auto}
.nota{font-size:10pt;padding:6mm;text-align:center}
@media screen{body{padding:10px;background:#eee}.hoja{background:#fff;width:210mm;margin:auto;padding:8mm 5mm}}
</style></head><body>${lista.length ? `<div class="hoja">${tarjetas}</div>` : '<div class="nota">No hay etiquetas para imprimir: poné cuántas querés de cada talle.</div>'}</body></html>`
}

// Abre la hoja en una pestaña nueva con el diálogo de impresión (o "Guardar como PDF"). Si la pestaña
// no se puede abrir (app instalada en la tablet), imprime desde un iframe oculto.
export function imprimirEtiquetas(items, titulo) {
  const html = htmlEtiquetas(items, titulo)
  const w = window.open('', '_blank')
  if (w) {
    w.document.open(); w.document.write(html); w.document.close()
    setTimeout(() => { try { w.focus(); w.print() } catch {} }, 400)
    return
  }
  const f = document.createElement('iframe')
  Object.assign(f.style, { position: 'fixed', right: 0, bottom: 0, width: 0, height: 0, border: 0 })
  document.body.appendChild(f)
  f.contentDocument.open(); f.contentDocument.write(html); f.contentDocument.close()
  setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print() } catch {} setTimeout(() => f.remove(), 60000) }, 400)
}
