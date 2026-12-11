// src/lib/diasConStock.js
// Días con stock de cada artículo en los últimos 30 y 90 días, para que el ritmo de venta no baje por los días
// en que estuvo agotado (ritmo = unidades vendidas ÷ días con stock, en vez de ÷ días corridos).
// Se reconstruye el stock de cada día con el mismo criterio que el stock actual: stock inicial o conteo,
// más ingresos, menos ventas y bajas. Un día cuenta "con stock" si empezó o terminó con stock, o si se vendió.
// Solo se usa cuando el dato es confiable: el stock reconstruido termina igual al stock actual y nunca fue
// negativo en los 90 días. Si no (artículos que nunca se contaron, stock mal cargado), queda el cálculo
// por días corridos. Con menos de MIN_DIAS días con stock tampoco se corrige (poco dato).
export const MIN_DIAS = 7
const DIA = 86400000
const diaDeMs = ms => Math.floor((ms - 3 * 3600000) / DIA)   // día AR (mismo número que Date.UTC(a, m, d) / DIA)

// datos: getDatosStock() · articulos: [{ id, stockInicial }] · canon: id → id que queda (unificados)
// stockMap: stock actual (para verificar) · hoy: número de día AR
export function calcularDiasConStock({ datos, articulos, canon = id => id, stockMap = {}, hoy }) {
  const ev = {}
  const add = (id, e) => { const c = canon(id); if (c) (ev[c] ||= []).push(e) }
  datos.ventas.forEach(v => v.ms && add(v.id, { ms: v.ms, d: -v.cant, venta: v.cant > 0 }))
  datos.ingresos.forEach(i => i.ms && add(i.id, { ms: i.ms, d: i.cant }))
  datos.movimientos.forEach(m => {
    if (m.anulado || !m.ms) return
    if (m.tipo === 'CONTEO') add(m.articuloId, { ms: m.ms, conteo: Number(m.cantidad) || 0 })
    else if (m.tipo === 'BAJA') add(m.articuloId, { ms: m.ms, d: -(Number(m.cantidad) || 0) })
  })
  const inicial = {}
  articulos.forEach(a => { const c = canon(a.id); inicial[c] = (inicial[c] || 0) + (Number(a.stockInicial) || 0) })

  const desde = hoy - 89, out = {}
  for (const a of articulos) {
    const id = a.id
    if (canon(id) !== id || out[id]) continue
    const lista = (ev[id] || []).sort((x, y) => x.ms - y.ms)
    let stock = inicial[id] || 0, k = 0, minimo = Infinity
    // Hasta el comienzo de la ventana
    while (k < lista.length && diaDeMs(lista[k].ms) < desde) { const e = lista[k++]; stock = e.conteo != null ? e.conteo : stock + e.d }
    const con = new Array(90).fill(false)
    for (let i = 0; i < 90; i++) {
      const dia = desde + i, inicio = stock
      let vendio = false
      while (k < lista.length && diaDeMs(lista[k].ms) <= dia) {
        const e = lista[k++]; stock = e.conteo != null ? e.conteo : stock + e.d
        if (e.venta) vendio = true
        minimo = Math.min(minimo, stock)
      }
      minimo = Math.min(minimo, inicio, stock)
      con[i] = inicio > 0 || stock > 0 || vendio
    }
    while (k < lista.length) { const e = lista[k++]; stock = e.conteo != null ? e.conteo : stock + e.d }   // eventos de "hoy" con hora futura
    const actual = stockMap[id]
    const confiable = minimo >= 0 && actual != null && Math.round(actual) === Math.round(stock)
    out[id] = { d30: con.slice(60).filter(Boolean).length, d90: con.filter(Boolean).length, confiable, con }
  }
  return out
}

// Grupo: un día tuvo stock si lo tuvo alguno de sus modelos; es confiable si lo son todos
export function dispDeGrupo(ids, disp) {
  const ds = ids.map(id => disp[id]).filter(Boolean)
  if (!ds.length) return null
  const con = new Array(90).fill(false).map((_, i) => ds.some(d => d.con[i]))
  return { d30: con.slice(60).filter(Boolean).length, d90: con.filter(Boolean).length, confiable: ds.length === ids.length && ds.every(d => d.confiable), con }
}

// Ritmo diario: el mayor entre 30 y 90 días; si el dato de stock es confiable, sobre los días con stock
export function ritmoDiario(u30, u90, disp) {
  const div = (u, dias, ventana) => u / (disp?.confiable && dias >= MIN_DIAS && dias < ventana ? dias : ventana)
  return Math.max(div(u30, disp?.d30 ?? 30, 30), div(u90, disp?.d90 ?? 90, 90))
}
