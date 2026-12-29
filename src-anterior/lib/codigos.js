// src/lib/codigos.js
// Códigos de entrada (USUARIOS · C) guardados cifrados: en la planilla queda "h1:" + SHA-256 de nombre y código,
// así nadie puede leer el código mirando la planilla. Los códigos que todavía están escritos tal cual se siguen
// aceptando y se cifran solos la próxima vez que entra un Admin (ver migrarCodigos en App.jsx).
// Con 4 números, alguien con conocimientos técnicos podría probar las 10.000 combinaciones: con 6 es más seguro.
const PREFIJO = 'h1:'
export const estaCifrado = v => String(v || '').trim().startsWith(PREFIJO)

export async function cifrarCodigo(nombre, codigo) {
  const datos = new TextEncoder().encode(`todoboca|${String(nombre).trim()}|${String(codigo || '').trim()}`)
  const h = await crypto.subtle.digest('SHA-256', datos)
  return PREFIJO + [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('')
}

// Lo guardado en la planilla, siempre en su forma cifrada (sirve para comparar y para la huella de la sesión)
export async function codigoGuardadoCifrado(usuario) {
  const v = String(usuario?.codigo || '').trim()
  if (!v) return ''
  return estaCifrado(v) ? v : cifrarCodigo(usuario.nombre, v)
}

export async function codigoCoincide(usuario, ingresado) {
  const guardado = await codigoGuardadoCifrado(usuario)
  if (!guardado || !String(ingresado || '').trim()) return false
  return guardado === await cifrarCodigo(usuario.nombre, ingresado)
}
