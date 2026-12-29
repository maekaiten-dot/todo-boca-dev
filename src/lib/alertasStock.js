// src/lib/alertasStock.js
// Aviso a los admin de los productos que se están por terminar, con el mismo cálculo que la columna
// "Alcanza" de Rotación: stock ÷ ritmo diario, con el ritmo más alto entre los últimos 30 y 90 días.
//   amarillo: alcanza para menos de DIAS_AMARILLO días · rojo: menos de DIAS_ROJO (o sin stock).
// El aviso sigue hasta que un admin elige qué pasa (hoja AVISOS STOCK, ver sheets.js):
//   PEDIDO ("Ya está pedido") · SIN_PROVEEDOR ("No conseguimos proveedor") · NO_COMPRAR ("No vamos a comprar más":
//   el artículo pasa a INACTIVO cuando se queda sin stock; mientras le queden unidades se sigue vendiendo).
// Una decisión deja de valer (y el aviso vuelve si el producto sigue corto) cuando:
//   · entra mercadería del artículo después de decidir (INGRESOS, también los que se cargan desde PAGOS);
//   · el producto pasa de amarillo a rojo;
//   · el producto deja de estar corto (si después vuelve a estarlo, es un aviso nuevo).
// NO_COMPRAR: si entra mercadería antes de quedarse sin stock, la decisión se cierra; si ya estaba INACTIVO, vuelve
// a ACTIVO. Si lo activan a mano después de que la app lo pasó a INACTIVO, la decisión se cierra.
import { ritmoDiario } from './diasConStock.js'
export const DIAS_AMARILLO = 14, DIAS_ROJO = 7
export const DECISIONES = {
  PEDIDO: 'Ya está pedido',
  SIN_PROVEEDOR: 'No conseguimos proveedor',
  NO_COMPRAR: 'No vamos a comprar más',
}
// El botón de arriba se pone en coral solo si está en rojo alguno de los MAS_VENDIDOS que más salen
export const MAS_VENDIDOS = 30
const GRAVEDAD = { amarillo: 1, rojo: 2 }

function diaDe(fecha) {
  const p = String(fecha || '').replace(/^'/, '').split(' ')[0].split('/')
  if (p.length < 3) return null
  const d = Number(p[0]), m = Number(p[1]), a = Number(p[2])
  return d && m && a ? Math.floor(Date.UTC(a, m - 1, d) / 86400000) : null
}
export function hoyDia() {
  const [d, m, a] = new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }).split('/').map(Number)
  return Math.floor(Date.UTC(a, m - 1, d) / 86400000)
}

export const nivelDe = dias => dias == null ? null : dias < DIAS_ROJO ? 'rojo' : dias < DIAS_AMARILLO ? 'amarillo' : null

// Productos activos con stock calculado que se terminan en menos de DIAS_AMARILLO días
// ventas: getHistoricoVentas({ unificar: true }) · articulos: los activos · stockMap: id → stock
export function productosPorAgotarse({ ventas, articulos, stockMap, hoy = hoyDia(), disp = {} }) {
  const u = {}
  for (const v of ventas) {
    if (v.anulado || !v.articulo) continue
    const d = diaDe(v.fecha); if (d == null) continue
    const antig = hoy - d
    if (antig < 0 || antig >= 90) continue
    const x = (u[v.articulo] ||= { u30: 0, u90: 0 })
    x.u90 += v.cantidad; if (antig < 30) x.u30 += v.cantidad
  }
  const items = [], ritmos = []
  for (const a of articulos) {
    const x = u[a.id]
    if (!x || !Object.prototype.hasOwnProperty.call(stockMap, a.id)) continue
    const ritmo = ritmoDiario(x.u30, x.u90, disp[a.id])   // sobre los días con stock si se sabe (como Rotación)
    if (!(ritmo > 0)) continue
    ritmos.push(ritmo)
    const stock = Number(stockMap[a.id]) || 0
    const dias = Math.max(0, stock) / ritmo
    const nivel = nivelDe(dias)
    if (!nivel) continue
    items.push({ id: a.id, nombre: a.nombre, foto: a.foto || '', stock, dias, nivel, porSemana: ritmo * 7 })
  }
  const corte = ritmos.sort((a, b) => b - a)[Math.min(MAS_VENDIDOS, ritmos.length) - 1] || Infinity
  items.forEach(i => { i.masVendido = i.porSemana / 7 >= corte - 1e-9 })
  // Primero los que más se venden
  return items.sort((p, q) => q.masVendido - p.masVendido || GRAVEDAD[q.nivel] - GRAVEDAD[p.nivel] || p.dias - q.dias)
}

// Última fila de INGRESOS (no anulada, con cantidad) de cada artículo
export function ultimoIngresoPorArticulo(ingresos) {
  const ult = {}
  for (const i of ingresos) {
    if (i.anulado || !i.articuloId || !(i.cantidad > 0)) continue
    if (!ult[i.articuloId] || i.rowNum > ult[i.articuloId]) ult[i.articuloId] = i.rowNum
  }
  return ult
}

// Junta lo calculado con las decisiones vigentes.
// Devuelve { avisos, cerrar: [{ d, motivo }], reactivar: [d], inactivar: [d] }
//   avisos: los que se muestran (con .decisionPrevia si una decisión dejó de valer porque pasó a rojo)
//   cerrar: decisiones que ya no valen · reactivar: NO_COMPRAR con mercadería nueva (volver a ACTIVO)
//   inactivar: NO_COMPRAR que se quedaron sin stock (pasar a INACTIVO)
export function cruzarDecisiones({ items, decisiones, ultIngreso, activos, stockMap = {} }) {
  const vigentes = {}
  for (const d of decisiones) if (d.estado === 'VIGENTE') vigentes[d.articuloId] = d   // la última manda
  const porId = Object.fromEntries(items.map(i => [i.id, i]))
  const cerrar = [], reactivar = [], inactivar = [], tapados = new Set(), previas = {}
  for (const d of Object.values(vigentes)) {
    const entro = (ultIngreso[d.articuloId] || 0) > (d.ultimoIngreso || 0)
    if (d.decision === 'NO_COMPRAR') {
      if (entro) { if (d.inactivado) reactivar.push(d); cerrar.push({ d, motivo: 'Entró mercadería' }); continue }
      if (d.inactivado) {
        if (activos.has(d.articuloId)) { cerrar.push({ d, motivo: 'Lo activaron a mano' }); continue }
      } else if (activos.has(d.articuloId) && (Number(stockMap[d.articuloId]) || 0) <= 0) inactivar.push(d)
      tapados.add(d.articuloId)
      continue
    }
    const it = porId[d.articuloId]
    if (entro) { cerrar.push({ d, motivo: 'Entró mercadería' }); continue }
    if (!it) { cerrar.push({ d, motivo: 'Ya no está corto' }); continue }
    if (GRAVEDAD[it.nivel] > (GRAVEDAD[d.nivel] || 1)) { cerrar.push({ d, motivo: 'Pasó a rojo' }); previas[it.id] = d; continue }
    tapados.add(d.articuloId)
  }
  const avisos = items.filter(i => !tapados.has(i.id)).map(i => previas[i.id] ? { ...i, decisionPrevia: previas[i.id] } : i)
  return { avisos, cerrar, reactivar, inactivar }
}
