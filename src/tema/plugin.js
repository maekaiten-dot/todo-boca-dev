// Plugin de Vite: en las pantallas de src/ cambia los emojis y flechas por los íconos de línea de
// iconos.woff2 (mapa en iconos.json). No toca src/api: ahí los símbolos se escriben y se leen de la planilla.
import fs from 'fs'

const MAPA = JSON.parse(fs.readFileSync(new URL('./iconos.json', import.meta.url), 'utf8'))
const RE = new RegExp('(' + Object.keys(MAPA).sort((a, b) => b.length - a.length).join('|') + ')\\uFE0F?', 'gu')

export default function iconos() {
  return {
    name: 'iconos-de-linea', enforce: 'pre',
    transform(codigo, id) {
      if (/\/src\/(?!api\/).*\.jsx?$/.test(id.split('?')[0])) return { code: codigo.replace(RE, (m, e) => MAPA[e]), map: null }
    },
  }
}
