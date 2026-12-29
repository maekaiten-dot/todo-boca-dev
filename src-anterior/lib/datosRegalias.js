// src/lib/datosRegalias.js
// Lectura de lo que necesita la cuenta de las regalías. La usan Plata → Regalías, el Presupuesto (lo que
// falta pagar) y el Cierre de mes de Administración, así los tres muestran el mismo número.
import { getHistoricoVentas, getArticulos, getIngresos, getPagos, getConfig, setConfig } from '../api/sheets.js'
import { LOCAL } from '../config/local.js'
import { regaliasDelMes } from './regalias.js'

const claveNoContar = mes => `REGALIAS NO CONTAR ${mes}`
export const noContarDe = (config, mes) => String(config?.[claveNoContar(mes)]?.valor || '').split('|').map(x => x.trim()).filter(Boolean)
export const guardarNoContar = (mes, etiquetas, quien) => setConfig({ [claveNoContar(mes)]: etiquetas.join('|') }, quien)

export async function leerDatosRegalias(pagosLeidos = null) {
  const [ventas, articulos, ingresos, pagos, config] = await Promise.all([
    getHistoricoVentas({ unificar: true }), getArticulos(), getIngresos({ unificar: true }), pagosLeidos || getPagos(), getConfig(),
  ])
  return { ventas, articulos, ingresos, pagos, config }
}
export const calcularMes = (datos, mes) => regaliasDelMes({ ...datos, mes, regla: LOCAL.regalias, socios: LOCAL.regalias.socios, noContar: noContarDe(datos.config, mes) })
