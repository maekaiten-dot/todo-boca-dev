// src/lib/variantesPrecio.js
// Unidades viejas de un artículo que se venden a otro precio sin crear un artículo aparte
// (ej. las últimas copas Libertadores 2025 a $60.000 cuando las 2026 están a $65.000).
// Se configuran en LOCAL.variantesPrecio: { articulo, etiqueta, precio, unidades }.
// En el carrito, el renglón del artículo muestra "<etiqueta> · $precio · quedan N"; al tocarlo, una unidad pasa a
// un renglón aparte con ese precio. En DETALLE DE VENTAS el renglón queda con la etiqueta en NOTAS, y así se
// cuentan las que quedan (unidades − las ya vendidas con esa nota). El stock sigue siendo uno solo.
import { LOCAL } from '../config/local.js'

export const variantesDe = id => (LOCAL.variantesPrecio || []).filter(v => v.articulo === id)
export const hayVariantes = () => (LOCAL.variantesPrecio || []).length > 0

// ventas: getHistoricoVentas({ unificar: true }) → { 'TB00114|COPA 2025': unidades que quedan }
export function quedanVariantes(ventas) {
  const r = {}
  for (const v of LOCAL.variantesPrecio || []) {
    const vendidas = ventas.filter(x => !x.anulado && x.articulo === v.articulo && String(x.notas || '').toUpperCase().split(' · ').includes(v.etiqueta.toUpperCase()))
      .reduce((s, x) => s + (Number(x.cantidad) || 0), 0)
    r[`${v.articulo}|${v.etiqueta}`] = Math.max(0, v.unidades - vendidas)
  }
  return r
}
