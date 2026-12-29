// src/lib/stockIndice.js
// GMROI y stock parado para la fila de stock del Índice de eficiencia (Estadísticas), con cuánto falta
// contar y cuántos costos faltan. Los números son los mismos de Rentabilidad → 90 días.
import { aModelo } from './talles.js'
import { calcularRentabilidad, sumarRentabilidad } from './rentabilidad.js'
import { stockParado } from './indicadores.js'

export const DIAS_STOCK = 90
export const MIN_COMPLETO = 0.95   // con 95% de los artículos contados y con costo, el número es confiable

// conStock: lo que devuelve calcularStockTodos (artículos activos con stockActualCalculado y stockContado)
export function resumenStock({ conStock, ventas, ingresos, hoy }) {
  const stockMap = Object.fromEntries(conStock.map(a => [a.id, a.stockActualCalculado]))
  const contados = conStock.filter(a => a.stockContado).length
  const enStock = conStock.filter(a => a.stockActualCalculado > 0)
  const ultimoCosto = new Set(ingresos.filter(i => !i.anulado && i.costoUnitario > 0).map(i => i.articuloId))
  const sinCosto = enStock.filter(a => !(Number(a.costoUnitario) > 0) && !ultimoCosto.has(a.id))
  const m = aModelo({ articulos: conStock, ventas, ingresos, stockMap })
  const extra = hoy ? { hoy } : {}
  const r = calcularRentabilidad({ ventas: m.ventas, ingresos: m.ingresos, articulos: m.articulos, stockMap: m.stockMap, dias: DIAS_STOCK, ...extra })
  const t = sumarRentabilidad(r.items, DIAS_STOCK)
  const p = stockParado({ articulos: conStock, ventas, ingresos, stockMap, dias: DIAS_STOCK, ...extra })
  const completo = conStock.length > 0 && contados / conStock.length >= MIN_COMPLETO && (enStock.length - sinCosto.length) >= MIN_COMPLETO * enStock.length
  return { total: conStock.length, contados, sinCosto, completo, gmroi: t.gmroi, inventario: t.invActual, parado: p.total, nParado: p.items.length }
}
