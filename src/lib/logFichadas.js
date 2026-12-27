// src/lib/logFichadas.js
// Deja en APP_LOG cada intento de fichar de la tablet, salga bien o mal. Si no hay conexión, queda guardado
// en la tablet con su hora real y se manda después (al volver internet, al abrir la app o en la próxima fichada).
//   FICHADA_OK · FICHADA_REPETIDA (ya estaba) · FICHADA_ERROR · FICHADA_SIN_LEER (se abrió y se cerró sin leer un QR)
//   FICHADA_RECORDADA (confirmó las novedades sin haber fichado y se le avisó)
import { registrarLog } from '../api/sheets.js'

const CLAVE = 'tb_log_fichadas'
const MAX = 200
const leer = () => { try { const x = JSON.parse(localStorage.getItem(CLAVE) || '[]'); return Array.isArray(x) ? x : [] } catch { return [] } }
const guardar = l => { try { localStorage.setItem(CLAVE, JSON.stringify(l.slice(-MAX))) } catch { /* sin espacio */ } }

let enviando = false
export async function enviarLogFichadas() {
  if (enviando) return
  enviando = true
  try {
    for (let l = leer(); l.length; l = leer()) {
      if (!(await registrarLog(l[0]))) break
      guardar(leer().slice(1))
    }
  } finally { enviando = false }
}
export function anotarFichada({ accion, detalle, empleado = 'Tablet', idReferencia = '', resultado = 'OK' }) {
  guardar([...leer(), { accion, detalle, empleado, idReferencia, resultado, momento: Date.now() }])
  return enviarLogFichadas()
}
