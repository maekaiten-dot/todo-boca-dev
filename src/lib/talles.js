// src/lib/talles.js
// Prendas por talle. Cada talle es un artículo más de ARTICULOS, con el código del modelo y el talle:
// TB01143-L, TB01169-10. Así cada talle tiene su stock, sus ventas, sus ingresos y su etiqueta con QR,
// sin cambiar nada del resto de la app. El modelo (TB01143) queda como "padre": en Vender se lo toca y
// se elige el talle; con el QR de la etiqueta entra directo el talle.

export const SEP_TALLE = '-'
const ORDEN_LETRAS = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'XXXXL']
const RE_TALLE = /^(XXS|XS|S|M|L|XL|XXL|XXXL|XXXXL|\d{1,2})$/

// Curvas para elegir rápido al separar un modelo por talle
export const CURVAS = [
  { nombre: 'S a XXL', talles: ['S', 'M', 'L', 'XL', 'XXL'] },
  { nombre: 'XS a XXXL', talles: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'] },
  { nombre: 'Niño 6 a 16', talles: ['6', '8', '10', '12', '14', '16'] },
  { nombre: 'Niño 4 a 16', talles: ['4', '6', '8', '10', '12', '14', '16'] },
]
export const TALLES_SUELTOS = ['XXS', ...ORDEN_LETRAS.slice(1), '2', '4', '6', '8', '10', '12', '14', '16']

export function normalizarTalle(t) {
  const x = String(t || '').toUpperCase().replace(/\s+/g, '')
  return RE_TALLE.test(x) ? x : ''
}

// "TB01143-L" → { padre: "TB01143", talle: "L" }; un código sin talle → null
export function partesTalle(id) {
  const s = String(id || '').trim()
  const i = s.lastIndexOf(SEP_TALLE)
  if (i <= 0) return null
  const talle = normalizarTalle(s.slice(i + 1))
  if (!talle || s.slice(i + 1).toUpperCase() !== talle) return null
  return { padre: s.slice(0, i), talle }
}
export const esVariante = id => !!partesTalle(id)
export const padreDe = id => partesTalle(id)?.padre || String(id || '').trim()
export const talleDe = id => partesTalle(id)?.talle || ''
export const idVariante = (padre, talle) => `${padre}${SEP_TALLE}${normalizarTalle(talle)}`
export const nombreVariante = (nombrePadre, talle) => `${String(nombrePadre || '').trim()} · Talle ${talle}`

export function ordenTalle(t) {
  const x = normalizarTalle(t)
  const i = ORDEN_LETRAS.indexOf(x)
  if (i >= 0) return 100 + i
  const n = Number(x)
  return Number.isFinite(n) ? n : 999
}
export const ordenarTalles = lista => [...lista].sort((a, b) => ordenTalle(a) - ordenTalle(b))

// { padreId: [variantes ordenadas por talle] }
export function variantesPorPadre(articulos) {
  const out = {}
  for (const a of articulos || []) {
    const p = partesTalle(a.id)
    if (p) (out[p.padre] ||= []).push(a)
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => ordenTalle(talleDe(a.id)) - ordenTalle(talleDe(b.id)))
  return out
}

// Código leído por la cámara o la pistola → artículo. La pistola escribe como un teclado y, si el
// teclado de la tablet está en otro idioma, el "-" puede llegar como "'" u otro signo: se compara
// sin signos (TB01143-L = TB01143'L = TB01143L).
export const normCodigo = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
export function buscarPorCodigo(articulos, codigo, idCanonico = x => x) {
  const c = String(codigo || '').trim()
  if (!c) return null
  const can = idCanonico(c)
  const directo = articulos.find(a => a.id === can || a.id === c)
  if (directo) return directo
  const n = normCodigo(c)
  if (n.length < 4) return null
  return articulos.find(a => normCodigo(a.id) === n) || null
}

// Un conjunto de códigos (promos fijas) que también reconoce los talles de esos códigos
export const conTalles = set => ({ has: id => set.has(padreDe(id)) })

// ── Cálculos de ritmo, reposición y alertas a nivel modelo ──────────────────────────────────────────
// Un modelo separado por talle tiene su historia de ventas en el modelo (antes de separarlo) y las nuevas
// en cada talle. Para el ritmo de venta, lo que alcanza el stock, la reposición y los avisos de "por
// agotarse", los talles se cuentan como su modelo: ventas e ingresos de los talles pasan al modelo, el
// stock del modelo es la suma de sus talles (más lo que le quede sin talle) y los talles no van aparte.
// disp (getDiasConStock, opcional): un día cuenta con stock si lo tenía el modelo o algún talle.
export function aModelo({ articulos = [], ventas, ingresos, stockMap, disp }) {
  const vp = variantesPorPadre(articulos)
  const ids = new Set(articulos.map(a => a.id))
  const padreDeVar = {}
  for (const [p, vs] of Object.entries(vp)) if (ids.has(p)) for (const v of vs) padreDeVar[v.id] = p
  if (!Object.keys(padreDeVar).length) return { articulos, ventas, ingresos, stockMap, disp, padreDeVar }
  const out = { padreDeVar, articulos: articulos.filter(a => !padreDeVar[a.id]) }
  out.ventas = ventas && ventas.map(v => padreDeVar[v.articulo] ? { ...v, articulo: padreDeVar[v.articulo] } : v)
  out.ingresos = ingresos && ingresos.map(i => padreDeVar[i.articuloId] ? { ...i, articuloId: padreDeVar[i.articuloId] } : i)
  if (stockMap) {
    out.stockMap = { ...stockMap }
    for (const [vid, p] of Object.entries(padreDeVar)) {
      if (!Object.prototype.hasOwnProperty.call(stockMap, vid)) continue
      out.stockMap[p] = (Number(out.stockMap[p]) || 0) + (Number(stockMap[vid]) || 0)
    }
  }
  if (disp) {
    out.disp = { ...disp }
    for (const p of new Set(Object.values(padreDeVar))) {
      const ds = [p, ...vp[p].map(v => v.id)].map(id => disp[id]).filter(Boolean)
      if (!ds.length) continue
      const con = new Array(90).fill(false).map((_, i) => ds.some(d => d.con[i]))
      out.disp[p] = { d30: con.slice(60).filter(Boolean).length, d90: con.filter(Boolean).length, confiable: ds.every(d => d.confiable), con }
    }
  } else out.disp = disp
  return out
}

// "M 3 · L 5 · XL 0": stock de cada talle de un modelo (vacío si no está separado por talle)
export function textoStockTalles(padreId, articulos, stockMap = {}) {
  const vs = variantesPorPadre(articulos)[padreId] || []
  return vs.map(v => `${talleDe(v.id)} ${Number(stockMap[v.id]) || 0}`).join(' · ')
}
