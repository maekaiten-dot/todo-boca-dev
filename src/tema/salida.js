// Los íconos de línea solo existen dentro de la app: si un texto con ícono se guarda (planilla, registro),
// sale con el símbolo de siempre, para que en Google Sheets no aparezca un cuadradito.
import MAPA from './iconos.json'

const VUELTA = {}
for (const [simbolo, icono] of Object.entries(MAPA)) VUELTA[icono] ||= simbolo
export const sinIconos = t => t.replace(/[\uE000-\uE0FF]/g, c => VUELTA[c] || '')

const pedir = window.fetch.bind(window)
window.fetch = (url, op) => pedir(url, typeof op?.body === 'string' ? { ...op, body: sinIconos(op.body) } : op)
