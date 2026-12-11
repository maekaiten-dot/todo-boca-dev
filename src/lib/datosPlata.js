// src/lib/datosPlata.js
// Lectura de lo que necesitan "Plata por persona" y "Presupuesto": ventas, cobros de Mercado Pago,
// movimientos de la caja, acreditaciones de Payway y fichadas (con el nombre de cada uno).
import { getVentasDesde, getCobrosMP, getGastosCajaTodos, getAcreditacionesPayway, getUsuarios } from '../api/sheets.js'
import { asistencia } from '../api/fichadas.js'

async function leerFichadas() {
  const [r, usuarios] = await Promise.all([asistencia('', 'datos'), getUsuarios()])
  const nombre = Object.fromEntries(usuarios.map(u => [String(u.id), u.nombre]))
  return (r.fichadas || []).map(f => ({ ...f, nombre: nombre[String(f.idUsuario)] || '' }))
}

// Devuelve { ventas, cobrosMP, gastosCaja, paywayReal, fichadas, avisos: [texto] }. Solo las ventas son
// imprescindibles: si falla otra lectura, sigue sin ese dato y lo avisa.
export async function cargarDatosPlata(desde) {
  const avisos = []
  const [ventas, cobrosMP, gastosCaja, paywayReal, fichadas] = await Promise.all([
    getVentasDesde(desde),
    getCobrosMP().catch(e => { avisos.push(e.message === 'MP_SIN_ACCESO' ? 'No se pudo leer la planilla de Mercado Pago: lo del posnet amarillo no aparece.' : 'No se pudo leer Mercado Pago.'); return [] }),
    getGastosCajaTodos().catch(() => []),
    getAcreditacionesPayway().catch(() => ({})),
    leerFichadas().catch(e => { console.error(e); avisos.push('No se pudieron leer las fichadas: se usan los turnos de siempre.'); return [] }),
  ])
  return { ventas, cobrosMP, gastosCaja, paywayReal, fichadas, avisos }
}

// Reintenta ante errores pasajeros (límite de lecturas de Google, conexión)
export async function conReintentos(fn, veces = 3) {
  for (let i = 1; ; i++) {
    try { return await fn() }
    catch (e) { if (i >= veces) throw e; await new Promise(r => setTimeout(r, 2500 * i)) }
  }
}
