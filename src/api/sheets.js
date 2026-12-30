// src/api/sheets.js
import { NOTA_REGALO } from '../lib/regalos.js'
import { parseMonto } from '../lib/montos.js'
import { calcularPromosConfig, fijaPausada } from '../lib/promos.js'
import { LOCAL } from '../config/local.js'
import { idVariante, nombreVariante, talleDe, esVariante, padreDe, conTalles } from '../lib/talles.js'
// Promos fijas por código (imanes, alfajores, llaveros/remeras/chombas, 2x1 XXXL): solo en los locales que las usan
const PROMOS_FIJAS = LOCAL.promosFijas !== false
const SHEET_ID = import.meta.env.VITE_SHEET_ID
const CLIENT_EMAIL = import.meta.env.VITE_GOOGLE_CLIENT_EMAIL
const PRIVATE_KEY = import.meta.env.VITE_GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n')
const SCOPES = ['https://www.googleapis.com/auth/spreadsheets']
let _cachedToken = null
let _tokenExpiry = 0
let _tokenPromesa = null

// Si varias lecturas arrancan juntas (al abrir la app), comparten el mismo pedido de token
function getAccessToken() {
  if (_cachedToken && Date.now() < _tokenExpiry - 60000) return Promise.resolve(_cachedToken)
  if (!_tokenPromesa) _tokenPromesa = pedirToken().finally(() => { _tokenPromesa = null })
  return _tokenPromesa
}

async function pedirToken() {
  const header = { alg: 'RS256', typ: 'JWT' }
  const now = Math.floor(Date.now() / 1000)
  const claim = { iss: CLIENT_EMAIL, scope: SCOPES.join(' '), aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }
  const encode = (obj) => btoa(JSON.stringify(obj)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
  const headerB64 = encode(header)
  const claimB64 = encode(claim)
  const signingInput = `${headerB64}.${claimB64}`
  const pemBody = PRIVATE_KEY.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\n/g, '')
  const binaryKey = Uint8Array.from(atob(pemBody), (c) => c.charCodeAt(0))
  const cryptoKey = await crypto.subtle.importKey('pkcs8', binaryKey, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', cryptoKey, new TextEncoder().encode(signingInput))
  const sigB64 = btoa(String.fromCharCode(...new Uint8Array(signature))).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
  const jwt = `${signingInput}.${sigB64}`
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
  })
  const data = await res.json()
  _cachedToken = data.access_token
  _tokenExpiry = Date.now() + data.expires_in * 1000
  return _cachedToken
}

// sinFormato: devuelve el valor guardado (5500) y no el que muestra la celda. Sirve para columnas de
// montos que en la planilla quedaron con formato de fecha y se ven como "21/1/1915".
// Error 429: Google limita cuántas lecturas por minuto puede hacer la app (todas las tablets y
// celulares juntos usan la misma cuenta). En vez de fallar, espera y reintenta (1,5 s, 3 s, 6 s, 12 s).
const ESPERAS_429 = [1500, 3000, 6000, 12000]
async function sheetsGet(range, { sinFormato = false, id = SHEET_ID } = {}) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(range)}${sinFormato ? '?valueRenderOption=UNFORMATTED_VALUE' : ''}`
  for (let intento = 0; ; intento++) {
    const token = await getAccessToken()
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
    if (res.ok) return res.json()
    if ((res.status === 429 || res.status >= 500) && intento < ESPERAS_429.length) {
      await new Promise(r => setTimeout(r, ESPERAS_429[intento] * (0.8 + Math.random() * 0.4)))
      continue
    }
    throw new Error(`Sheets GET error: ${res.status}`)
  }
}

async function sheetsAppend(range, values, id = SHEET_ID) {
  const token = await getAccessToken()
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ values }),
  })
  if (!res.ok) throw new Error(`Sheets APPEND error: ${res.status}`)
  return res.json()
}

async function sheetsUpdate(range, values, id = SHEET_ID) {
  const token = await getAccessToken()
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`
  const res = await fetch(url, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ values }),
  })
  if (!res.ok) throw new Error(`Sheets UPDATE error: ${res.status}`)
  return res.json()
}

// Varias actualizaciones en un solo pedido: [{ range, values }]
async function sheetsBatchUpdate(data, id = SHEET_ID) {
  if (!data.length) return
  const token = await getAccessToken()
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${id}/values:batchUpdate`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data }),
  })
  if (!res.ok) throw new Error(`Sheets BATCH UPDATE error: ${res.status}`)
  return res.json()
}

// Otra planilla (con la misma cuenta de servicio): por ejemplo la personal de Adrián (src/api/personal.js).
// Nada de lo que se haga con esto toca la planilla del local.
export function planilla(id) {
  return {
    get: (range, op = {}) => sheetsGet(range, { ...op, id }),
    append: (range, values) => sheetsAppend(range, values, id),
    update: (range, values) => sheetsUpdate(range, values, id),
    batch: data => sheetsBatchUpdate(data, id),
    // Crea las hojas que falten, con su fila de encabezados
    async asegurarHojas(hojas) {
      const token = await getAccessToken()
      const meta = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${id}?fields=sheets.properties.title`, { headers: { Authorization: `Bearer ${token}` } })
      if (!meta.ok) throw new Error(`PLANILLA_${meta.status}`)
      const tiene = new Set(((await meta.json()).sheets || []).map(s => s.properties?.title))
      const faltan = Object.keys(hojas).filter(h => !tiene.has(h))
      if (!faltan.length) return
      const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${id}:batchUpdate`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests: faltan.map(title => ({ addSheet: { properties: { title } } })) }),
      })
      if (!res.ok) { const t = await res.text().catch(() => ''); throw new Error(`Sheets ADD SHEET error: ${res.status} ${(t.match(/"message":\s*"([^"]+)/) || [])[1] || ''}`.trim()) }
      await sheetsBatchUpdate(faltan.map(h => ({ range: `'${h}'!A1`, values: [hojas[h]] })), id)
    },
  }
}

export function getArgentinaDate() {
  const now = new Date()
  const locale = now.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour12: false })
  const [fechaPart, horaPart] = locale.split(', ')
  const [dia, mes, anio] = fechaPart.split('/')
  const meses = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre']
  return { fecha: fechaPart, hora: horaPart, mes: meses[parseInt(mes) - 1], anio: parseInt(anio), raw: now }
}

// "59999.94" (punto decimal, como quedan algunas celdas guardadas como texto) no es 5.999.994
function parsePrecio(v) { return parseMonto(v) }

// ── Imanes ───────────────────────────────────────────────────────────────────
const IMANES_A = new Set(['TB00049','TB00050','TB00051','TB00052','TB00053','TB00054','TB00055','TB00056','TB00058','TB00359','TB01011','TB01043','TB01044','TB01089','TB01090','TB01127'])
const IMANES_B = new Set(['TB00399','TB00433','TB00587','TB00741','TB00805','TB00059'])

// ── Promos temporales (vencen 15/06/2026 23:00 ART) ─────────────────────────
const PROMO_EXPIRY = new Date('2026-06-16T02:00:00.000Z')
const LLAVEROS_PROMO = new Set([
  'TB00156','TB00157','TB00158','TB00159','TB00160','TB00161','TB00162','TB00164',
  'TB00165','TB00166','TB00167','TB00168','TB00169','TB00171','TB00240','TB00487',
  'TB00499','TB00558','TB00779','TB00802','TB00819','TB00836','TB00839','TB00847',
  'TB00855','TB00856','TB00865','TB00871','TB00879','TB01008','TB01012','TB01021',
  'TB01034','TB01039','TB01042','TB01064','TB01072','TB01079','TB01080','TB01081',
])
const REMERAS_PROMO = conTalles(new Set(['TB00708','TB00714']))
const CHOMBAS_PROMO = conTalles(new Set(['TB00969','TB00970']))

// ── Combo Alfajores (sin vencimiento): 6 unidades combinadas = $13.000 ──────
const ALFAJORES_PROMO = new Set(['TB01118','TB01117','TB01098'])
const ALFAJORES_PRECIO_GRUPO = 13000
const ALFAJORES_CANT_GRUPO = 6

function _promosActivas() { return PROMOS_FIJAS && Date.now() < PROMO_EXPIRY.getTime() }
function _precioLlaveroPromo(cantTotal) {
  if (cantTotal >= 6) return 4667
  if (cantTotal >= 3) return 5000
  return 6000
}

function calcularDescuentosImanesItems(items, pausada = false) {
  if (pausada || !PROMOS_FIJAS) items = items.map(i => ({ ...i, articulo: '~', id: '~' }))
  const itemsA = items.filter(i => IMANES_A.has(i.articulo || i.id))
  const itemsB = items.filter(i => IMANES_B.has(i.articulo || i.id))
  const cantA = itemsA.reduce((s, i) => s + i.cantidad, 0)
  const cantB = itemsB.reduce((s, i) => s + i.cantidad, 0)
  const totalPrecioA = itemsA.reduce((s, i) => s + i.precioUnitario * i.cantidad, 0)
  const totalPrecioB = itemsB.reduce((s, i) => s + i.precioUnitario * i.cantidad, 0)
  const dtoTotalA_x3 = cantA >= 3 ? Math.round(totalPrecioA * 0.25) : 0
  const dtoTotalA_x2 = cantA === 2 ? Math.round(totalPrecioA * 0.125) : 0
  const dtoTotalB_x3 = cantB >= 3 ? Math.round(totalPrecioB * 0.333333) : 0
  const dtoTotalB_x2 = cantB === 2 ? Math.round(totalPrecioB * 0.166666) : 0
  return items.map(item => {
    const sku = item.articulo || item.id
    const precioItem = item.precioUnitario * item.cantidad
    let dtoX3 = 0, dtoX2 = 0
    if (IMANES_A.has(sku) && totalPrecioA > 0) {
      const p = precioItem / totalPrecioA
      dtoX3 = cantA >= 3 ? Math.round(dtoTotalA_x3 * p) : 0
      dtoX2 = cantA === 2 ? Math.round(dtoTotalA_x2 * p) : 0
    } else if (IMANES_B.has(sku) && totalPrecioB > 0) {
      const p = precioItem / totalPrecioB
      dtoX3 = cantB >= 3 ? Math.round(dtoTotalB_x3 * p) : 0
      dtoX2 = cantB === 2 ? Math.round(dtoTotalB_x2 * p) : 0
    }
    return {
      dtoIman8000x3: IMANES_A.has(sku) ? dtoX3 : 0,
      dtoIman8000x2: IMANES_A.has(sku) ? dtoX2 : 0,
      dtoIman6000x3: IMANES_B.has(sku) ? dtoX3 : 0,
      dtoIman6000x2: IMANES_B.has(sku) ? dtoX2 : 0,
      descuentoImanes: dtoX3 + dtoX2,
    }
  })
}

function calcularDescuentoPromoItem(item, items) {
  if (!_promosActivas()) return 0
  const sku = item.articulo || item.id
  if (LLAVEROS_PROMO.has(sku)) {
    const cantLlaveros = items.filter(i => LLAVEROS_PROMO.has(i.articulo || i.id)).reduce((s, i) => s + i.cantidad, 0)
    return (item.precioUnitario - _precioLlaveroPromo(cantLlaveros)) * item.cantidad
  }
  if (REMERAS_PROMO.has(sku)) return (item.precioUnitario - 11500) * item.cantidad
  if (CHOMBAS_PROMO.has(sku)) return (item.precioUnitario - 18000) * item.cantidad
  return 0
}

// Reparte el combo en el orden en que los items vienen en el carrito: las primeras
// unidades hasta completar cada grupo de 6 van al precio de combo, el resto queda
// a precio de lista de su propio item. Debe coincidir con el mismo criterio del
// front-end (NuevaVenta.jsx) para que lo cobrado coincida con lo mostrado en pantalla.
function calcularDescuentoAlfajorItem(item, items, pausada = false) {
  const sku = item.articulo || item.id
  if (pausada || !PROMOS_FIJAS || !ALFAJORES_PROMO.has(sku)) return 0
  const itemsAlf = items.filter(i => ALFAJORES_PROMO.has(i.articulo || i.id))
  const cantTotal = itemsAlf.reduce((s, i) => s + i.cantidad, 0)
  const grupos = Math.floor(cantTotal / ALFAJORES_CANT_GRUPO)
  if (grupos === 0) return 0
  const unidadesEnCombo = grupos * ALFAJORES_CANT_GRUPO
  const precioPorUnidadCombo = ALFAJORES_PRECIO_GRUPO / ALFAJORES_CANT_GRUPO

  let acumulado = 0
  let enComboDeEsteItem = 0
  for (const i of itemsAlf) {
    const skuI = i.articulo || i.id
    const desde = acumulado
    const hasta = acumulado + i.cantidad
    const enCombo = Math.max(0, Math.min(hasta, unidadesEnCombo) - desde)
    if (skuI === sku) enComboDeEsteItem = enCombo
    acumulado = hasta
  }
  return enComboDeEsteItem * (item.precioUnitario - precioPorUnidadCombo)
}

// ── Exports ───────────────────────────────────────────────────────────────────

// Modo partido: no se anota en el LOG cada producto tocado o escaneado (menos pedidos a internet)
let _modoPartidoLog = false
export function setModoPartidoLog(on) { _modoPartidoLog = !!on }
const LOG_RUIDOSO = new Set(['PRODUCTO_AGREGADO', 'PRODUCTO_QUITADO', 'SCAN_EXITOSO', 'SCANNER_ABIERTO', 'CARRITO_REINICIADO', 'PAGO_DIVIDIDO_ACTIVADO', 'PAGO_DIVIDIDO_DESACTIVADO', 'DTO_SOCIO_ACTIVADO', 'DTO_SOCIO_DESACTIVADO', 'NAVEGACION'])

// momento (ms): cuándo pasó, si se manda más tarde. Devuelve si se pudo guardar.
export async function registrarLog({ accion, detalle, idReferencia = '', empleado = '', resultado = 'OK', momento = 0 }) {
  if (_modoPartidoLog && LOG_RUIDOSO.has(accion)) return true
  try {
    const dt = getArgentinaDate()
    const timestamp = new Date(momento || Date.now()).toISOString()
    if (momento) {
      const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      const p = Object.fromEntries(f.formatToParts(new Date(momento)).map(x => [x.type, x.value]))
      dt.fecha = `${Number(p.day)}/${Number(p.month)}/${p.year}`; dt.hora = `${p.hour}:${p.minute}:${p.second}`
    }
    const row = [`'${timestamp}`, `'${dt.fecha}`, `'${dt.hora}`, empleado, accion, detalle, idReferencia, resultado]
    await sheetsAppend('APP_LOG!A1', [row])
    return true
  } catch (e) { console.warn('Error al registrar log:', e); return false }
}

// ── Artículos unificados ─────────────────────────────────────────────────────────
// ARTICULOS · M: UNIFICADO EN (el código que queda) · N: UNIFICADO EL (fecha y hora).
// El artículo unificado queda INACTIVO y todo lo suyo (ventas, ingresos, stock, etiquetas) se toma
// como del que queda. No se reescribe nada del historial: deshacerlo es borrar M y N.
let _alias = {}            // { idViejo: { a: idQueQueda, ms, stockInicial } }
let _aliasPromesa = null
// Fotos de los artículos ya leídos, por código y por nombre (para mostrarlas en cualquier lista)
let _fotos = {}, _fotosPorNombre = {}
const claveNombre = n => String(n || '').trim().toLowerCase().replace(/\s+/g, ' ')
function recordarFotos(rows, h) {
  const i = h.findIndex(x => /FOTO|IMAGEN|IMAGE|IMG|URL/.test(x)), iFoto = i >= 0 ? i : 5
  _fotos = {}; _fotosPorNombre = {}
  for (const r of rows.slice(1)) if (r[0] && r[iFoto]) { _fotos[String(r[0]).trim()] = r[iFoto]; _fotosPorNombre[claveNombre(r[1])] ||= r[iFoto] }
}
// Un talle sin foto propia usa la del modelo; un código unificado, la del que quedó
export const fotoDe = (id, nombre = '') => {
  const c = String(id || '').trim(), can = c && idCanonico(c)
  return (c && (_fotos[c] || _fotos[can] || _fotos[padreDe(can)])) || (nombre && _fotosPorNombre[claveNombre(nombre)]) || ''
}
function armarAlias(rows) {
  const h = (rows[0] || []).map(x => String(x || '').toUpperCase().trim())
  recordarFotos(rows, h)
  const iEn = h.indexOf('UNIFICADO EN') >= 0 ? h.indexOf('UNIFICADO EN') : 12
  const iEl = h.indexOf('UNIFICADO EL') >= 0 ? h.indexOf('UNIFICADO EL') : 13
  const out = {}
  rows.slice(1).forEach(r => {
    const id = String(r[0] || '').trim(), a = String(r[iEn] || '').trim()
    if (!id || !a || a === id) return
    const [f, hr] = String(r[iEl] || '').replace(/^'/, '').split(' ')
    out[id] = { a, ms: fechaHoraAMsAR(f, hr || '') || 0, stockInicial: Number(r[2]) || 0 }
  })
  _alias = out
  _aliasPromesa = Promise.resolve(out)
  return out
}
async function asegurarAlias() {
  if (!_aliasPromesa) _aliasPromesa = sheetsGet('ARTICULOS').then(d => armarAlias(d.values || [])).catch(e => { console.warn('No se pudieron leer los unificados', e); _aliasPromesa = null; return {} })
  return _aliasPromesa
}
export const getAlias = () => _alias
// Código que queda para un código (sigue la cadena si se unificó más de una vez)
export function idCanonico(id) {
  let x = String(id ?? '').trim(), n = 0
  if (!_alias[x] && _alias[x.toUpperCase()]) x = x.toUpperCase()
  // Código de un proveedor (ej. el código de barras de su etiqueta) → nuestro artículo
  if (!_alias[x] && x && !/^TB\d+$/i.test(x)) { const a = _codProvPorCodigo[normCod(x)]; if (a && a !== x) x = a }
  while (_alias[x] && n++ < 10) x = _alias[x].a
  return x
}
// Los códigos que fueron unificados en este (directa o indirectamente)
export const unificadosEn = id => Object.keys(_alias).filter(k => k !== id && idCanonico(k) === id)

export async function getArticulos() {
  const data = await sheetsGet('ARTICULOS')
  const rows = data.values || []
  if (rows.length === 0) return []
  const headers = rows[0].map(h => h?.toString().toUpperCase().trim() ?? '')
  const col = (...keys) => {
    for (const key of keys) { const idx = headers.findIndex(h => h === key); if (idx >= 0) return idx }
    for (const key of keys) { const idx = headers.findIndex(h => h.includes(key)); if (idx >= 0) return idx }
    return -1
  }
  const iId = col('ID','ARTICULO','SKU','CODIGO','COD')
  const iNombre = col('NOMBRE','DESCRIPCION','PRODUCTO')
  const iStock = col('STOCK INICIAL','STOCK')
  const iInfo = col('INFO','DETALLE')
  const iDisp = col('DISPONIBILIDAD','DISPONIB','ACTIVO','ESTADO')
  const iFoto = col('FOTO','IMAGEN','IMAGE','IMG','URL')
  const iPrecio = col('PRECIO UNITARIO','PRECIO')
  const iCosto = col('COSTO UNITARIO','COSTO')
  const iReponer = col('CANTIDAD REPONER','REPONER','CANT REPONER')
  const iStockC = col('STOCK CIERRE','CIERRE')
  const iStockA = col('STOCK ACTUAL','ACTUAL')
  const iGrupo = headers.findIndex(h => h === 'GRUPO')
  const iTipo = headers.findIndex(h => h === 'TIPO')
  // CATEGORÍA: botones de categoría de la pantalla simple de Vender (opcional)
  const iCat = headers.findIndex(h => h === 'CATEGORIA' || h === 'CATEGORÍA')
  armarAlias(rows)
  const idx = (found, fallback) => found >= 0 ? found : fallback
  const parseNum = v => parseMonto(v)
  return rows.slice(1)
    .filter(r => r[idx(iId,0)])
    .map(r => ({
      id: r[idx(iId,0)]||'', nombre: r[idx(iNombre,1)]||'',
      stockInicial: parseNum(r[idx(iStock,2)]), info: r[idx(iInfo,3)]||'',
      disponibilidad: r[idx(iDisp,4)]||'', foto: r[idx(iFoto,5)]||'',
      precioUnitario: parseNum(r[idx(iPrecio,6)]), costoUnitario: parseNum(r[idx(iCosto,7)]),
      cantidadReponer: parseNum(r[idx(iReponer,8)]), stockCierre: parseNum(r[idx(iStockC,9)]),
      stockActual: parseNum(r[idx(iStockA,10)]),
      grupo: String(r[idx(iGrupo,11)] || '').trim(),
      tipoManual: String(r[idx(iTipo,14)] || '').trim(),
      categoria: iCat >= 0 ? String(r[iCat] || '').trim() : '',
    }))
    .filter(a => { const d = a.disponibilidad?.toString().toUpperCase(); return !d||d==='ACTIVO'||d==='SI'||d==='TRUE'||d==='1' })
}

export async function getUsuarios() {
  const data = await sheetsGet('USUARIOS!A2:E')
  const rows = data.values || []
  return rows.map((r, i) => [r, i + 2]).filter(([r]) => r[0]&&r[1]).map(([r, fila]) => ({ id:r[0]||'', nombre:r[1]||'', codigo:r[2]||'', tipo:r[3]||'', fila }))
}

// Código de entrada (ya cifrado, ver src/lib/codigos.js) de uno o varios usuarios: [{ fila, codigo }]
export async function guardarCodigosUsuarios(lista) {
  if (lista.length) await sheetsBatchUpdate(lista.map(x => ({ range: `USUARIOS!C${x.fila}`, values: [[x.codigo]] })))
}

function mapRow(r) {
  return {
    idDetalle:r[0], idVenta:r[1], fecha:r[2], hora:r[3], mes:r[4], anio:r[5],
    articulo:r[6], nombre:r[7], foto:r[8],
    cantidad: Number(r[9])||0,
    precioUnitario: parsePrecio(r[10]),
    precioTotal: parsePrecio(r[11]),
    costoUnitario: parsePrecio(r[12]),
    costoTotal: parsePrecio(r[13]),
    empleado:r[14], metodoPago:r[15],
    descuento: Number(r[16])||0,
    descCarrito:r[17],
    precioTotalFinal: parsePrecio(r[18]),
    notas:r[19],
    anulado: r[20]==='TRUE'||r[20]===true,
    ingresoNeto: parsePrecio(r[21]),
    posnet: r[34] || '',
    correccionPosnet: r[35] || '',
    pagos: parsePagos(r[36]),
    partido: String(r[40] || '').trim().toUpperCase() === 'SI',
    dtoExcepcional: parsePrecio(r[49]) || 0, motivoExcepcional: r[50] || '',
    ediciones: r[37] || '',
    promos: r[38] || '',
  }
}

// ── Caché de DETALLE DE VENTAS ──────────────────────────────────────────────────
// La hoja tiene decenas de miles de renglones: bajarla entera cada vez (stock cada 3 minutos, Hoy,
// Estadísticas…) era lo que hacía lenta la app. Ahora se baja entera una vez y después solo se
// vuelve a leer el final (las ventas de hoy y los últimos renglones), que es lo que cambia.
// Cada 15 minutos se vuelve a bajar entera, por si se tocó algo viejo desde otro equipo o a mano.
// Antes de pegar el final se controla que la planilla no se haya movido (filas borradas o
// insertadas arriba); si se movió, se baja entera.
const DV = { filas: null, tCompleta: 0, tCola: 0, invalida: false, promesa: null }
const DV_COMPLETA_MS = 15 * 60 * 1000
const DV_FRESCA_MS = 8 * 1000      // dos pedidos casi juntos usan la misma lectura
const DV_COLA = 300                // renglones del final que se releen siempre (además de los de hoy)

function inicioColaDetalle(filas) {
  const { fecha } = getArgentinaDate()
  let i = filas.length - 1
  while (i >= 0 && String(filas[i]?.[2] || '').replace(/^'/, '') === fecha) i--
  return Math.max(0, Math.min(i + 1, filas.length - DV_COLA))
}

// DETALLE DE VENTAS desde la fila desde+2: A:AO (lo de siempre) y AX:AY (descuento excepcional) en un solo
// pedido. AP:AW son las comisiones que carga otro proceso: no se bajan, para no agrandar la lectura.
async function leerRangoDetalle(desde = 0) {
  const [a, x] = await sheetsBatchGet([`DETALLE DE VENTAS!A${desde + 2}:AO`, `DETALLE DE VENTAS!${COL_DTO_EXC}${desde + 2}:${COL_MOTIVO_EXC}`])
  for (let i = 0; i < Math.min(a.length, x.length); i++) {
    if (!x[i]?.length) continue
    const r = a[i]; while (r.length < IDX_DTO_EXC) r.push('')
    r[IDX_DTO_EXC] = x[i][0] ?? ''; r[IDX_MOTIVO_EXC] = x[i][1] ?? ''
  }
  return { values: a }
}

// La relectura completa de cada 15 minutos se hace en segundo plano: nadie espera los ~7 MB
// (antes, la primera venta después de 15 minutos esperaba a que bajara la planilla entera).
let _completaFondo = null
function releerCompletaEnFondo() {
  if (_completaFondo) return
  _completaFondo = leerRangoDetalle(0)
    .then(d => { if (!DV.promesa) { DV.filas = d.values || []; DV.tCompleta = DV.tCola = Date.now(); DV.invalida = false } })
    .catch(e => console.warn('No se pudo releer DETALLE DE VENTAS', e))
    .finally(() => { _completaFondo = null })
}

function leerDetalle() {
  if (DV.promesa) return DV.promesa
  if (DV.filas && !DV.invalida && Date.now() - DV.tCompleta >= DV_COMPLETA_MS) releerCompletaEnFondo()
  if (DV.filas && !DV.invalida && Date.now() - DV.tCola < DV_FRESCA_MS) return Promise.resolve(DV.filas)
  DV.promesa = (async () => {
    const completa = async () => {
      const d = await leerRangoDetalle(0)
      DV.filas = d.values || []; DV.tCompleta = DV.tCola = Date.now(); DV.invalida = false
    }
    if (!DV.filas || DV.invalida) await completa()
    else {
      const desde = inicioColaDetalle(DV.filas)
      const d = await leerRangoDetalle(desde)
      const cola = d.values || []
      const antes = String(DV.filas[desde]?.[0] || ''), ahora = String(cola[0]?.[0] || '')
      if (desde < DV.filas.length && antes !== ahora) await completa()   // la planilla se movió
      else { DV.filas = DV.filas.slice(0, desde).concat(cola); DV.tCola = Date.now() }
    }
    return DV.filas
  })().finally(() => { DV.promesa = null })
  return DV.promesa
}

// Después de escribir en DETALLE DE VENTAS: la próxima lectura vuelve a leer el final.
// filas: las filas de la planilla que se tocaron; si alguna es vieja (fuera del final), se baja entera.
function detalleCambio(filas = []) {
  DV.tCola = 0
  if (DV.filas && filas.some(f => f - 2 < DV.filas.length - DV_COLA)) DV.invalida = true
}

export async function getVentasHoy() {
  const rows = await leerDetalle()
  const { fecha } = getArgentinaDate()
  return rows.filter(r => String(r[2] || '').replace(/^'/, '')===fecha).map(mapRow)
}

// unificar: true → las ventas de artículos unificados se cuentan como del artículo que quedó
// (para estadísticas y rotación). El listado de ventas usa el código original.
export async function getHistoricoVentas({ unificar = false } = {}) {
  // Hasta AK para incluir el POSNET (amarillo/blanco) y su corrección manual
  const [rows] = await Promise.all([leerDetalle(), unificar ? asegurarAlias() : null])
  const ventas = rows.filter(r => r[0]).map(mapRow)
  if (unificar) ventas.forEach(v => { const c = idCanonico(v.articulo); if (c !== v.articulo) { v.articuloOriginal = v.articulo; v.articulo = c } })
  return ventas
}

// Ventas desde una fecha (aaaa-mm-dd). Primero lee solo la columna FECHA (liviana) para ubicar
// la primera fila del período, y después baja completas solo las filas desde ahí. Así el Historial
// no descarga todas las ventas desde que arrancó el negocio.
export async function getVentasDesde(desde) {
  const clave = f => { const [d, m, a] = String(f || '').replace(/^'/, '').split(' ')[0].split('/').map(Number); return d && m && a ? `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '' }
  const rows = await leerDetalle()
  return rows.filter(r => r[0] && clave(r[2]) >= desde).map(mapRow)
}

export async function anularVenta(idVenta, empleado = '') {
  const rows = (await sheetsGet('DETALLE DE VENTAS!B2:B')).values || []
  const filas = []
  rows.forEach((r, idx) => { if (r[0]===idVenta) filas.push(idx + 2) })
  if (filas.length===0) throw new Error('No se encontraron filas para anular')
  await sheetsBatchUpdate(filas.map(f => ({ range: `DETALLE DE VENTAS!U${f}`, values: [['TRUE']] })))
  detalleCambio(filas)
  await registrarLog({ accion:'VENTA_ANULADA', detalle:`Venta ${idVenta} anulada (${filas.length} items)`, idReferencia:idVenta, empleado, resultado:'OK' })
  return filas.length
}

// fecha: 'd/m/aaaa' para una venta cargada con fecha de otro día (el código lleva ese día)
export async function generarIdVenta(fecha = null, filasAB = null) {
  const rows = filasAB || (await sheetsGet('DETALLE DE VENTAS!A2:B')).values || []
  let { raw } = getArgentinaDate()
  if (fecha) { const [d, m, a] = String(fecha).split('/').map(Number); raw = new Date(a, m - 1, d) }
  const prefix = `V${String(raw.getFullYear()).slice(2)}${String(raw.getMonth()+1).padStart(2,'0')}${String(raw.getDate()).padStart(2,'0')}`
  const idsHoy = new Set(rows.map(r => r[1]).filter(id => id?.startsWith(prefix)))
  let finalSeq = idsHoy.size + 1
  while (idsHoy.has(`${prefix}-${String(finalSeq).padStart(3,'0')}`)) finalSeq++
  return `${prefix}-${String(finalSeq).padStart(3,'0')}`
}

// ── Columnas extra de DETALLE DE VENTAS ──────────────────────────────────────
// AE: monto descontado por socio del club · AF: monto descontado por la promo 2x1 remeras XXXL
const COL_DTO_SOCIO = 'AE'
const COL_DTO_XXXL = 'AF'
const _columnasListas = new Set()

function numeroDeColumna(letras) {
  return letras.split('').reduce((n, c) => n * 26 + (c.charCodeAt(0) - 64), 0)
}

// Se asegura de que DETALLE DE VENTAS tenga la columna y su encabezado (si la celda está vacía)
async function asegurarColumna(letra, encabezado) {
  if (_columnasListas.has(letra)) return
  const token = await getAccessToken()
  const metaRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?fields=sheets.properties(sheetId,title,gridProperties.columnCount)`, { headers: { Authorization: `Bearer ${token}` } })
  if (!metaRes.ok) throw new Error(`Sheets META error: ${metaRes.status}`)
  const hoja = ((await metaRes.json()).sheets || []).find(h => h.properties?.title === 'DETALLE DE VENTAS')
  if (!hoja) throw new Error('No se encontró la hoja DETALLE DE VENTAS')
  const columnas = hoja.properties.gridProperties?.columnCount || 0
  const necesarias = numeroDeColumna(letra)
  if (columnas < necesarias) {
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}:batchUpdate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: [{ appendDimension: { sheetId: hoja.properties.sheetId, dimension: 'COLUMNS', length: necesarias - columnas } }] }),
    })
    if (!res.ok) throw new Error(`Sheets ADD COLUMN error: ${res.status}`)
  }
  const enc = await sheetsGet(`DETALLE DE VENTAS!${letra}1`)
  if (!enc.values?.[0]?.[0]) await sheetsUpdate(`DETALLE DE VENTAS!${letra}1`, [[encabezado]])
  _columnasListas.add(letra)
}

// ── Corrección manual del posnet de una venta ────────────────────────────────
// Cambia AI (POSNET) en todas las filas de la venta y deja constancia en AJ (CORRECCIÓN POSNET):
// "AMARILLO → BLANCO · motivo · quién · fecha hora". Si ya había correcciones, se suman separadas por " | ".
const COL_CORRECCION_POSNET = 'AJ'
export const MOTIVOS_CORRECCION_POSNET = ['Se cobró con el otro posnet', 'El posnet indicado no funcionaba', 'Error al cargar la venta', 'Otro']

export async function corregirPosnetVenta({ idVenta, posnetNuevo, motivo, detalle = '', quien = '' }) {
  if (!POSNETS.includes(posnetNuevo)) throw new Error('POSNET_INVALIDO')
  if (!motivo || (motivo === 'Otro' && !detalle.trim())) throw new Error('FALTA_MOTIVO')
  // Solo las columnas que hacen falta: B (venta), P (método) y AI:AJ (posnet y su corrección)
  const [b, pm, ai] = await Promise.all(['B2:B', 'P2:P', 'AI2:AJ'].map(r => sheetsGet(`DETALLE DE VENTAS!${r}`).then(d => d.values || [])))
  const filas = []
  b.forEach((r, i) => { if (r[0] === idVenta) filas.push({ fila: i + 2, metodo: pm[i]?.[0] || '', posnet: ai[i]?.[0] || '', nota: ai[i]?.[1] || '' }) })
  if (filas.length === 0) throw new Error('VENTA_NO_ENCONTRADA')
  if (!filas.some(f => usaPosnet(f.metodo))) throw new Error('VENTA_SIN_POSNET')
  const anterior = filas[0].posnet || 'SIN DATO'
  if (anterior === posnetNuevo) throw new Error('MISMO_POSNET')
  await asegurarColumna(COL_POSNET, 'POSNET')
  await asegurarColumna(COL_CORRECCION_POSNET, 'CORRECCIÓN POSNET')
  const dt = getArgentinaDate()
  const texto = `${anterior} → ${posnetNuevo} · ${motivo}${detalle.trim() ? ` (${detalle.trim()})` : ''} · ${quien || 'sin nombre'} · ${dt.fecha} ${String(dt.hora).slice(0, 5)}`
  await sheetsBatchUpdate(filas.map(f => ({ range: `DETALLE DE VENTAS!AI${f.fila}:AJ${f.fila}`, values: [[posnetNuevo, f.nota ? `${f.nota} | ${texto}` : texto]] })))
  detalleCambio(filas.map(f => f.fila))
  await registrarLog({ accion: 'POSNET_CORREGIDO', detalle: `${idVenta} · ${texto}`, idReferencia: idVenta, empleado: quien, resultado: 'OK' })
  return { anterior, posnetNuevo }
}

// ── Promo 2x1 remeras XXXL ───────────────────────────────────────────────────
// Llevando 2 remeras XXXL de esta lista, pagás 1 (cada remera del par sale 50% off).
// Las unidades impares van a precio de lista. La promo termina sola al llegar a 16 unidades vendidas
// o al terminar el 31/12/2026 (hora de Argentina), lo que pase primero.
export const REMERAS_XXXL = conTalles(new Set([
  'TB00708','TB00714','TB00840','TB00845','TB00882','TB00961','TB00963',
  'TB01010','TB01023','TB01047','TB01113','TB01114','TB01142',
]))
export const PROMO_XXXL_TOPE = 16
export const PROMO_XXXL_VENCE = new Date('2027-01-01T03:00:00.000Z') // 31/12/2026 23:59:59 ART

// Reparte la promo entre los items marcados como XXXL (item.xxxl = unidades XXXL de esa línea).
// Se aplica por pares y sin pasar las unidades que le quedan a la promo.
// Devuelve, alineado con items: { unidades, descuento } y el total. Debe usarse igual en carrito y al guardar.
export function calcularPromoXXXL(items, unidadesDisponibles) {
  const marcadas = items.map(i => REMERAS_XXXL.has(i.articulo || i.id) ? Math.max(0, Math.min(i.xxxl || 0, i.cantidad)) : 0)
  const totalMarcadas = marcadas.reduce((s, n) => s + n, 0)
  const paresPosibles = Math.floor(totalMarcadas / 2)
  const paresDisponibles = Math.floor(Math.max(0, unidadesDisponibles) / 2)
  let restantes = Math.min(paresPosibles, paresDisponibles) * 2
  const porItem = items.map((item, idx) => {
    const unidades = Math.min(marcadas[idx], restantes)
    restantes -= unidades
    return { unidades, descuento: unidades * item.precioUnitario * 0.5 }
  })
  const unidadesEnPromo = porItem.reduce((s, x) => s + x.unidades, 0)
  return {
    porItem,
    totalMarcadas,
    unidadesEnPromo,
    descuento: porItem.reduce((s, x) => s + x.descuento, 0),
    sueltas: totalMarcadas - unidadesEnPromo,
  }
}

// Cuántas unidades se vendieron con la promo (ventas no anuladas con monto en AF)
export async function getPromoXXXLEstado() {
  if (Date.now() >= PROMO_XXXL_VENCE.getTime()) return { vendidas: null, disponibles: 0, activa: false, vencida: true }
  const token = await getAccessToken()
  const rangos = ['G2:G', 'K2:K', 'U2:U', `${COL_DTO_XXXL}2:${COL_DTO_XXXL}`].map(r => `ranges=${encodeURIComponent('DETALLE DE VENTAS!' + r)}`).join('&')
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values:batchGet?${rangos}`, { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) throw new Error(`Sheets BATCHGET error: ${res.status}`)
  const [art, precio, anulado, dto] = ((await res.json()).valueRanges || []).map(v => v.values || [])
  let vendidas = 0
  for (let i = 0; i < dto.length; i++) {
    const monto = parsePrecio(dto[i]?.[0])
    if (monto <= 0) continue
    if (!REMERAS_XXXL.has(art[i]?.[0])) continue
    if (anulado[i]?.[0] === 'TRUE') continue
    const p = parsePrecio(precio[i]?.[0])
    if (p > 0) vendidas += Math.round(monto / (p * 0.5))
  }
  const disponibles = Math.max(0, PROMO_XXXL_TOPE - vendidas)
  return { vendidas, disponibles, activa: disponibles >= 2, vencida: false }
}

// ── Redondeo para socios que pagan en Efectivo Pesos ─────────────────────────
// Si la venta lleva descuento de socio y se paga en Efectivo Pesos, el total se redondea
// SIEMPRE hacia abajo al múltiplo de $500 (a favor del cliente). Se guarda en AH (REDONDEO).
// (El descuento por pago en efectivo se sacó: la columna AG queda solo con datos viejos.)
export const REDONDEO_METODO = 'Efectivo Pesos'
export const REDONDEO_MULTIPLO = 500
const COL_DTO_EFECTIVO = 'AG'
const COL_REDONDEO = 'AH'

// ── Posnet con el que se cobra (tarjeta y QR) ────────────────────────────────
// Desde nov 2026 se decide por el MEDIO DE PAGO, sin importar el monto:
//   crédito → posnet BLANCO (Payway) · débito y QR → posnet AMARILLO (Mercado Pago)
// Se guarda en AI (POSNET). Con 2 medios que van a posnets distintos (crédito + débito, crédito + QR)
// queda "AMBOS": cada parte se cobra en el posnet de su medio (ver posnetDeParte).
// Antes (hasta nov 2026) era por monto: menos de $50.000 amarillo, desde $50.000 blanco; las ventas
// viejas conservan el posnet que se anotó.
export const POSNET_METODOS = new Set(['Tarjeta de Crédito', 'Tarjeta de Débito', 'Tarjeta', 'QR'])
export const POSNETS = ['AMARILLO', 'BLANCO']
export const POSNET_AMBOS = 'AMBOS'
const COL_POSNET = 'AI'
// Posnet que corresponde a un medio de pago ('' si no usa posnet). "Tarjeta" sin aclarar = crédito.
export function posnetDeMetodo(metodo) {
  if (metodo === 'Tarjeta de Crédito' || metodo === 'Tarjeta') return 'BLANCO'
  if (metodo === 'Tarjeta de Débito' || metodo === 'QR') return 'AMARILLO'
  return ''
}
// Posnet de una venta según sus medios: AMARILLO, BLANCO, AMBOS o ''
export function posnetDeVenta(metodoPago) {
  const ps = [...new Set(metodosDe(metodoPago).map(posnetDeMetodo).filter(Boolean))]
  return ps.length > 1 ? POSNET_AMBOS : ps[0] || ''
}
// Posnet con el que se cobró UNA parte de la venta (un medio de pago). Las ventas con un solo
// posnet anotado (las viejas, o las de un solo posnet) devuelven ese; las "AMBOS", el de su medio.
export function posnetDeParte(v, metodo) {
  if (!POSNET_METODOS.has(metodo)) return ''
  const pos = String(v?.posnet || '').trim().toUpperCase()
  return pos === POSNET_AMBOS ? posnetDeMetodo(metodo) : pos
}
export const nombrePosnet = p => p === POSNET_AMBOS ? 'amarillo y blanco' : String(p || '').toLowerCase()

// ── Moneda extranjera: sin descuentos ────────────────────────────────────────
// Pagando en efectivo con dólares, euros o reales, o con Pix, no hay descuento de socio ni de efectivo.
export const METODOS_MONEDA_EXTRANJERA = new Set(['Efectivo Dólares', 'Efectivo Euros', 'Efectivo Reales', 'Pix'])
export function socioPermitido(metodoPago) {
  return metodosDe(metodoPago).every(m => !METODOS_MONEDA_EXTRANJERA.has(m))
}

// ── Pago con 2 medios ────────────────────────────────────────────────────────
// La venta sigue siendo UNA: en METODO PAGO (P) quedan los dos medios ("Efectivo Pesos + Tarjeta de Débito")
// y en AK (PAGOS) cuánto se cobró con cada uno: "Efectivo Pesos: 20000 | Tarjeta de Débito: 15000".
// Los totales por medio (caja, posnet, monotributo, estadísticas) reparten cada fila en esa proporción,
// así si se anula un artículo de la venta, se descuenta de los dos medios en proporción.
export const SEP_METODOS = ' + '
const COL_PAGOS = 'AK'
export function metodosDe(metodoPago) {
  return String(metodoPago || '').split(SEP_METODOS).map(s => s.trim()).filter(Boolean)
}
export function usaPosnet(metodoPago) {
  return metodosDe(metodoPago).some(m => POSNET_METODOS.has(m))
}
export function parsePagos(texto) {
  const pagos = String(texto || '').split('|').map(s => {
    const i = s.lastIndexOf(':')
    if (i < 0) return null
    const monto = Number(s.slice(i + 1).replace(/[^\d.-]/g, ''))
    const metodo = s.slice(0, i).trim()
    return metodo && monto > 0 ? { metodo, monto } : null
  }).filter(Boolean)
  return pagos.length >= 2 ? pagos : null
}
export function textoPagos(pagos) {
  return pagos.map(p => `${p.metodo}: ${Math.round(p.monto)}`).join(' | ')
}
// Lo cobrado en una fila de DETALLE DE VENTAS, repartido por medio de pago: [{ metodo, monto }]
export function repartoPago(v) {
  const t = v.precioTotalFinal || v.precioTotal || 0
  const total = typeof t === 'number' ? t : parsePrecio(t)
  if (!v.pagos || v.pagos.length < 2) return [{ metodo: v.metodoPago || '', monto: total }]
  const suma = v.pagos.reduce((s, p) => s + p.monto, 0) || 1
  return v.pagos.map(p => ({ metodo: p.metodo, monto: total * p.monto / suma }))
}
// Parte de la fila cobrada con los medios que cumplen la condición
export function montoConMetodo(v, condicion) {
  return repartoPago(v).filter(p => condicion(p.metodo)).reduce((s, p) => s + p.monto, 0)
}

// montoActual: total con promos y descuento de socio. Usar la MISMA función en carrito y al guardar.
export function calcularRedondeoSocio({ montoActual, metodoPago, socio }) {
  const aplica = !!socio && metodoPago === REDONDEO_METODO && montoActual > 0
  if (!aplica) return { aplica: false, redondeo: 0, antesRedondeo: montoActual, total: montoActual }
  let total = Math.floor((montoActual + 1e-6) / REDONDEO_MULTIPLO) * REDONDEO_MULTIPLO
  // Compras de menos de $500: no se redondea (quedaría en $0)
  if (total <= 0) total = Math.round(montoActual)
  return { aplica: true, redondeo: montoActual - total, antesRedondeo: montoActual, total }
}

// fechaVenta: { fecha: 'd/m/aaaa', hora: 'hh:mm' } para cargar una venta de otro día (solo Admin).
// Queda la constancia en EDICIONES: quién la cargó y cuándo.
export async function registrarVenta({ items, devueltos = [], regalos = [], metodoPago, pagos = null, descCarrito = 0, empleado = '', notas = '', descuentoImanes = 0, descuentoPromo = 0, socio = false, descuentoXXXLEsperado = 0, totalEsperado = null, posnet = '', fechaVenta = null, cargadaPor = '', promos = [], descuentoPromosConfigEsperado = null, uid = '', momento = null, estadoXXXL = null, partido = false, dtoExcepcional = null, totalExcEsperado = null }) {
  // partido: la venta se hizo con el MODO PARTIDO prendido → 'SI' en AO (PARTIDO).
  // uid: clave única de esta carga (columna AN). Si la venta ya está en la planilla con esa clave
  // (por ejemplo, se guardó pero se cortó internet antes de la respuesta), no se vuelve a cargar.
  // momento: { fecha, hora } en que se cobró (ventas que esperaron en la cola del modo partido).
  // estadoXXXL: lo que mostraba la pantalla de la promo XXXL (en la cola no se vuelve a consultar).
  uid = uid || nuevoUid()
  // Pago con 2 medios: [{ metodo, monto }, { metodo }]. El segundo se lleva el resto del total.
  const dividido = Array.isArray(pagos) && pagos.length === 2
  if (dividido) {
    if (!pagos[0].metodo || !pagos[1].metodo || pagos[0].metodo === pagos[1].metodo) throw new Error('PAGOS_INVALIDOS')
    metodoPago = pagos.map(p => p.metodo).join(SEP_METODOS)
  }
  // Moneda extranjera: el descuento de socio no corresponde (control final antes de guardar)
  if (socio && !socioPermitido(metodoPago)) throw new Error('SOCIO_NO_APLICA')
  // Promo 2x1 XXXL: se vuelve a verificar contra la planilla justo antes de guardar
  const hayXXXL = items.some(i => REMERAS_XXXL.has(i.articulo || i.id) && (i.xxxl || 0) > 0)
  let promoXXXL = null
  if (hayXXXL) {
    const estado = estadoXXXL && !estadoXXXL.error ? estadoXXXL : await getPromoXXXLEstado()
    promoXXXL = calcularPromoXXXL(items, estado.disponibles)
    if (Math.round(promoXXXL.descuento) !== Math.round(descuentoXXXLEsperado)) {
      const err = new Error('PROMO_XXXL_CAMBIO')
      err.estadoPromoXXXL = estado
      throw err
    }
    if (promoXXXL.descuento > 0) await asegurarColumna(COL_DTO_XXXL, 'DTO 2x1 XXXL')
  }
  const conXXXL = promoXXXL?.descuento > 0
  if (socio) await asegurarColumna(COL_DTO_SOCIO, 'DTO SOCIO')
  const posnetVenta = usaPosnet(metodoPago) && (POSNETS.includes(posnet) || posnet === POSNET_AMBOS) ? posnet : ''
  if (posnetVenta) await asegurarColumna(COL_POSNET, 'POSNET')
  const ahora = getArgentinaDate()
  let dt = ahora, constancia = ''
  if (momento?.fecha && !fechaVenta?.fecha) {
    const [d, m, a] = momento.fecha.split('/').map(Number)
    const meses = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre']
    dt = { fecha: momento.fecha, hora: momento.hora, mes: meses[m - 1], anio: a, raw: new Date(a, m - 1, d) }
  }
  if (fechaVenta?.fecha) {
    const [d, m, a] = fechaVenta.fecha.split('/').map(Number)
    const [hh, mm] = String(fechaVenta.hora || '12:00').split(':').map(Number)
    const msVenta = Date.UTC(a, m - 1, d, (hh || 0) + 3, mm || 0)
    if (!(a && m && d) || msVenta > Date.now() + 60000) throw new Error('FECHA_INVALIDA')
    const meses = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre']
    dt = { fecha: `${d}/${m}/${a}`, hora: `${String(hh || 0).padStart(2, '0')}:${String(mm || 0).padStart(2, '0')}:00`, mes: meses[m - 1], anio: a, raw: new Date(a, m - 1, d) }
    constancia = `${ahora.fecha} ${ahora.hora} ${cargadaPor || empleado || 'Admin'}: cargada después, con fecha ${dt.fecha} ${dt.hora.slice(0, 5)}`
    await asegurarColumna(COL_EDICIONES, 'EDICIONES')
  }
  // Se relee solo el final de la planilla (las ventas de hoy): alcanza para el código de la venta
  // y para saber dónde termina. Antes se bajaba la columna entera (más de 20.000 filas) en cada venta.
  await prepararGuardadoVentas()
  const filasAB = await leerFinalParaVenta()
  const yaGuardada = filasAB.find(r => r[0] && String(r[IDX_UID] || '') === uid)
  if (yaGuardada) return String(yaGuardada[1])
  const fechaId = dt.fecha !== ahora.fecha ? dt.fecha : null
  let idVenta = await generarIdVenta(fechaId, filasAB)
  const imanesPausados = fijaPausada(promos, 'FIJA-IMANES'), alfajoresPausados = fijaPausada(promos, 'FIJA-ALFAJORES')
  const dtosPorItem = calcularDescuentosImanesItems(items, imanesPausados)
  // Promos configurables (hoja PROMOS): no entran los artículos con promo fija ni las remeras del 2x1
  const excluirPromos = new Set([...(imanesPausados ? [] : [...IMANES_A, ...IMANES_B]), ...(alfajoresPausados ? [] : ALFAJORES_PROMO),
    ...items.filter(i => (i.xxxl || 0) > 0).map(i => i.articulo || i.id)])
  const promosCfg = calcularPromosConfig(items, promos, { excluir: excluirPromos })
  if (descuentoPromosConfigEsperado != null && Math.round(promosCfg.total) !== Math.round(descuentoPromosConfigEsperado)) throw new Error('TOTAL_NO_COINCIDE')
  let lastDataRow = 1
  filasAB.forEach((r, i) => { if (r[0] && String(r[0]).trim()) lastDataRow = i+2 })
  const nextRow = lastDataRow + 1

  // 1) Precio final de cada línea con promos y descuento socio/manual (sin redondear todavía)
  const lineas = items.map((item, idx) => {
    const precioTotal = item.cantidad * item.precioUnitario
    const descuentoItem = item.descuento || 0
    const dto = dtosPorItem[idx]
    const dtoPromoItem = calcularDescuentoPromoItem(item, items)
    const dtoAlfajorItem = calcularDescuentoAlfajorItem(item, items, alfajoresPausados)
    const dtoXXXLItem = conXXXL ? promoXXXL.porItem[idx].descuento : 0
    const dtoConfigItem = promosCfg.porItem[idx] || 0
    const baseConDtos = precioTotal - dto.descuentoImanes - dtoPromoItem - dtoAlfajorItem - dtoXXXLItem - dtoConfigItem
    // Las remeras del 2x1 XXXL no se combinan con socio/efectivo: lo que se paga por ellas
    // (la mitad de cada par = dtoXXXLItem) queda fuera de la base de esos descuentos
    const baseDescuentos = baseConDtos - dtoXXXLItem
    let precioTotalFinal
    let dtoSocioItem = 0
    if (descuentoItem > 0) {
      precioTotalFinal = baseConDtos - (baseDescuentos * descuentoItem / 100)
    } else if (descCarrito > 0) {
      const pct = typeof descCarrito === 'string' ? parseFloat(descCarrito.replace('%','')) : descCarrito
      precioTotalFinal = baseConDtos - (baseDescuentos * pct / 100)
      if (socio) dtoSocioItem = baseDescuentos * pct / 100
    } else {
      precioTotalFinal = baseConDtos
    }
    return { item, idx, precioTotal, descuentoItem, dto, dtoXXXLItem, dtoSocioItem, baseConDtos, baseDescuentos, precioTotalFinal, redondeoItem: 0 }
  })

  // 2) Redondeo (socio + Efectivo Pesos): se calcula sobre el total y se reparte entre las líneas
  //    de forma que la suma de PRECIO TOTAL FINAL dé exactamente el total redondeado.
  const redondeoCalc = calcularRedondeoSocio({
    montoActual: lineas.reduce((s, l) => s + l.precioTotalFinal, 0), metodoPago, socio: socio && descCarrito > 0,
  })
  const conRedondeo = redondeoCalc.aplica
  if (conRedondeo) {
    await asegurarColumna(COL_DTO_EFECTIVO, 'DTO EFECTIVO')
    await asegurarColumna(COL_REDONDEO, 'REDONDEO')
    // Se reparte entre las líneas que llevan el descuento de socio (las remeras del 2x1 quedan
    // intactas); si ninguna lleva, entre todas
    const sumaBase = lineas.reduce((s, l) => s + Math.max(0, l.baseDescuentos), 0)
    const peso = l => sumaBase > 0 ? Math.max(0, l.baseDescuentos) : l.precioTotalFinal
    const sumaPesos = lineas.reduce((s, l) => s + peso(l), 0) || 1
    lineas.forEach(l => { l.finalEntero = Math.round(l.precioTotalFinal - redondeoCalc.redondeo * peso(l) / sumaPesos) })
    // Ajuste de pesos sueltos en la línea con más peso para que cierre exacto
    const diferencia = redondeoCalc.total - lineas.reduce((s, l) => s + l.finalEntero, 0)
    if (diferencia !== 0 && lineas.length) lineas.reduce((a, b) => peso(b) > peso(a) ? b : a).finalEntero += diferencia
    lineas.forEach(l => {
      l.redondeoItem = l.precioTotalFinal - l.finalEntero
      l.precioTotalFinal = l.finalEntero
    })
    // Lo que se cobra tiene que coincidir con lo que mostró el carrito
    const totalCalculado = lineas.reduce((s, l) => s + l.precioTotalFinal, 0)
    if (totalEsperado == null || totalCalculado !== Math.round(totalEsperado)) throw new Error('TOTAL_NO_COINCIDE')
  } else if (totalEsperado != null) {
    // El carrito esperaba redondeo y acá no corresponde (cambió el método de pago o el socio)
    throw new Error('TOTAL_NO_COINCIDE')
  }

  // 2b) Descuento excepcional (solo Admin, con motivo): sobre el total ya con promos, socio y redondeo.
  //     Se reparte entre los renglones según lo que pesa cada uno; AP = lo descontado en el renglón,
  //     AQ = detalle y motivo (en HOY lo ven solo los Admin).
  let dtoExcTotal = 0, textoExc = ''
  if (dtoExcepcional) {
    if (String(dtoExcepcional.motivo || '').trim().length < 5) throw new Error('DTO_EXC_SIN_MOTIVO')
    if ((devueltos || []).some(d => d && d.cantidad > 0)) throw new Error('DTO_EXC_EN_CAMBIO')
    const base = lineas.reduce((s, l) => s + Math.round(l.precioTotalFinal), 0)
    const v = Number(dtoExcepcional.valor) || 0
    dtoExcTotal = Math.max(0, Math.min(base, dtoExcepcional.tipo === '%' ? Math.round(base * v / 100) : Math.round(v)))
    const pesos = lineas.map(l => Math.max(0, Math.round(l.precioTotalFinal)))
    const suma = pesos.reduce((s, x) => s + x, 0) || 1
    lineas.forEach((l, k) => { l.precioTotalFinal = Math.round(l.precioTotalFinal); l.dtoExcItem = Math.round(dtoExcTotal * pesos[k] / suma) })
    const dif = dtoExcTotal - lineas.reduce((s, l) => s + l.dtoExcItem, 0)
    if (dif !== 0 && lineas.length) lineas.reduce((a, b, k) => pesos[k] > pesos[lineas.indexOf(a)] ? b : a).dtoExcItem += dif
    lineas.forEach(l => { l.precioTotalFinal -= l.dtoExcItem })
    const totalConExc = lineas.reduce((s, l) => s + l.precioTotalFinal, 0)
    if (totalExcEsperado != null && totalConExc !== Math.round(totalExcEsperado)) throw new Error('TOTAL_NO_COINCIDE')
    textoExc = `${dtoExcepcional.tipo === '%' ? `${v}%` : `$${Math.round(v).toLocaleString('es-AR')}`} (−$${dtoExcTotal.toLocaleString('es-AR')}) · ${String(dtoExcepcional.motivo).trim()} · ${dtoExcepcional.quien || empleado}`
  }

  // Cambio de producto: lo que devuelve el cliente va en negativo, al precio actual y sin promos.
  // El saldo a favor del cliente no se devuelve: lo nuevo tiene que valer igual o más.
  const devs = (devueltos || []).filter(d => d && d.cantidad > 0)
  const totalDevuelto = devs.reduce((s, d) => s + Math.round(d.cantidad * d.precioUnitario), 0)
  if (devs.length) {
    if (socio) throw new Error('SOCIO_NO_APLICA')
    if (lineas.reduce((s, l) => s + Math.round(l.precioTotalFinal), 0) - totalDevuelto < 0) throw new Error('CAMBIO_SALDO_A_FAVOR')
  }

  // Pago con 2 medios: lo del primero tiene que ser más que 0 y menos que el total
  let textoPagosVenta = ''
  if (dividido) {
    const total = lineas.reduce((s, l) => s + Math.round(l.precioTotalFinal), 0) - totalDevuelto
    const m1 = Math.round(Number(pagos[0].monto) || 0)
    if (!(m1 > 0 && m1 < total)) throw new Error('PAGOS_MONTO')
    textoPagosVenta = textoPagos([{ metodo: pagos[0].metodo, monto: m1 }, { metodo: pagos[1].metodo, monto: total - m1 }])
    await asegurarColumna(COL_PAGOS, 'PAGOS')
  }

  // 3) Filas para la planilla. Columnas extra: AE socio · AF 2x1 XXXL · AG (vacía) · AH redondeo · AI posnet · AJ (corrección) · AK pagos
  const conPromosCfg = promosCfg.total > 0
  if (conPromosCfg) await asegurarColumna(COL_PROMOS, 'PROMOS')
  const ultimaExtra = conPromosCfg ? 8 : constancia ? 7 : dividido ? 6 : posnetVenta ? 4 : conRedondeo ? 3 : conXXXL ? 1 : socio ? 0 : -1
  const rows = lineas.map(l => {
    const { item, idx, precioTotal, descuentoItem, dto } = l
    const idDetalle = `${idVenta}-${String(idx+1).padStart(2,'0')}`
    const costoTotal = item.cantidad * item.costoUnitario
    const ingresoNeto = l.precioTotalFinal - costoTotal
    const extras = [
      socio ? Math.round(l.dtoSocioItem) : '',
      conXXXL && l.dtoXXXLItem > 0 ? Math.round(l.dtoXXXLItem) : '',
      '',
      conRedondeo ? Math.round(l.redondeoItem) : '',
      posnetVenta,
      '',
      textoPagosVenta,
      constancia,
      promosCfg.textoPorItem[idx] || '',
    ]
    return [
      idDetalle, idVenta, `'${dt.fecha}`, `'${dt.hora}`, dt.mes, dt.anio,
      item.articulo, item.nombre, item.foto||'',
      item.cantidad, item.precioUnitario, precioTotal,
      item.costoUnitario, costoTotal,
      empleado, metodoPago,
      descuentoItem||'', descCarrito>0?`${descCarrito}%`:'',
      Math.round(l.precioTotalFinal), [item.variante, notas].filter(Boolean).join(' · '), false,
      Math.round(ingresoNeto),
      dto.descuentoImanes, dto.dtoIman8000x3, dto.dtoIman8000x2, dto.dtoIman6000x3, dto.dtoIman6000x2,
      '', '', '',
      ...extras.slice(0, ultimaExtra + 1),
    ]
  })
  // Renglones de lo devuelto (cantidad, precio, costo e ingreso en negativo): el stock lo vuelve a sumar
  devs.forEach((d, k) => {
    const cant = -Math.abs(d.cantidad)
    const total = Math.round(cant * d.precioUnitario), costo = Math.round(cant * (d.costoUnitario || 0))
    const extras = ['', '', '', '', posnetVenta, '', textoPagosVenta, constancia]
    rows.push([
      `${idVenta}-${String(lineas.length + k + 1).padStart(2,'0')}`, idVenta, `'${dt.fecha}`, `'${dt.hora}`, dt.mes, dt.anio,
      d.articulo || d.id, d.nombre, d.foto || '',
      cant, d.precioUnitario, total,
      d.costoUnitario || 0, costo,
      empleado, metodoPago,
      '', '',
      total, notas, false,
      total - costo,
      0, 0, 0, 0, 0,
      '', '', '',
      ...extras.slice(0, ultimaExtra + 1),
    ])
  })
  // Regalos: renglones de la misma venta con cantidad y costo reales, precio 0 y la nota REGALO.
  // Bajan el stock y su costo entra en la rentabilidad (ver src/lib/regalos.js).
  const regs = (regalos || []).filter(r => r && r.cantidad > 0)
  regs.forEach((r, k) => {
    const cant = Math.abs(r.cantidad), costo = Math.round(cant * (r.costoUnitario || 0))
    const extras = ['', '', '', '', posnetVenta, '', textoPagosVenta, constancia]
    rows.push([
      `${idVenta}-${String(lineas.length + devs.length + k + 1).padStart(2,'0')}`, idVenta, `'${dt.fecha}`, `'${dt.hora}`, dt.mes, dt.anio,
      r.articulo || r.id, r.nombre, r.foto || '',
      cant, 0, 0,
      r.costoUnitario || 0, costo,
      empleado, metodoPago,
      '', '',
      0, [NOTA_REGALO, notas].filter(Boolean).join(' · '), false,
      -costo,
      0, 0, 0, 0, 0,
      '', '', '',
      ...extras.slice(0, ultimaExtra + 1),
    ])
  })
  // Clave de la carga en AN (todas las filas de la venta)
  rows.forEach(r => { while (r.length < IDX_UID) r.push(''); r[IDX_UID] = uid })
  if (partido) {
    await asegurarColumna(COL_PARTIDO, 'PARTIDO')
    rows.forEach(r => { while (r.length < IDX_PARTIDO) r.push(''); r[IDX_PARTIDO] = 'SI' })
  }
  if (dtoExcTotal > 0) {
    await asegurarColumna(COL_DTO_EXC, 'DTO EXCEPCIONAL')
    await asegurarColumna(COL_MOTIVO_EXC, 'MOTIVO DTO EXCEPCIONAL')
    lineas.forEach((l, k) => { const r = rows[k]; while (r.length < IDX_MOTIVO_EXC) r.push(''); r[IDX_DTO_EXC] = l.dtoExcItem || 0; r[IDX_MOTIVO_EXC] = textoExc })
  }

  // Se AGREGA al final de la hoja con "appendCells": Google pone las filas una después de otra
  // aunque carguen varios dispositivos a la vez (nunca se pisan) y SIEMPRE desde la columna A.
  // (El "append" de valores que se usó el 2/11 adivinaba dónde empezaba la tabla y dejó ventas
  // corridas 17 columnas a la derecha.)
  void nextRow
  await agregarFilasDetalle(rows)
  detalleCambio()
  mantenerFilasLibresDetalle()
  // En segundo plano (la venta ya quedó guardada): se ubica la venta por su clave y se confirma
  // que su número no se repita con el de otro dispositivo; si se repite, se corrige solo.
  const idProvisorio = idVenta
  ;(async () => {
    const filasDespues = await leerFinalParaVenta()
    const idx = filasDespues.findIndex(r => r[0] && String(r[IDX_UID] || '') === uid)
    if (idx >= 0) await verificarCodigoVenta({ idVenta: idProvisorio, primera: idx + 2, cantidad: rows.length, filas: filasDespues })
    detalleCambio()
  })().catch(e => console.warn('No se pudo verificar el código de la venta', e))

  const totalVenta = rows.reduce((s, r) => s+(r[18]||0), 0)
  const totalDtoImanes = dtosPorItem.reduce((s, d) => s+d.descuentoImanes, 0)
  const totalDtoAlfajores = items.reduce((s, item) => s + calcularDescuentoAlfajorItem(item, items, alfajoresPausados), 0)
  registrarLog({
    accion:'VENTA_REGISTRADA',
    detalle:`${constancia ? `CON FECHA ${dt.fecha} ${dt.hora.slice(0, 5)} (cargada por ${cargadaPor || empleado}) · ` : ''}${devs.length ? `CAMBIO · devuelve ${devs.map(d => `${d.cantidad}× ${d.id}`).join(', ')} · ` : ''}${regs.length ? `REGALO ${regs.map(r => `${r.cantidad}× ${r.articulo || r.id}`).join(', ')} · ` : ''}${items.length} producto(s) · ${textoPagosVenta || metodoPago}${posnetVenta?` · POSNET ${posnetVenta}`:''}${socio?' · SOCIO':''}${conRedondeo?` · REDONDEO $${Math.round(redondeoCalc.redondeo)}`:''}${conXXXL?` · 2x1 XXXL $${Math.round(promoXXXL.descuento)} (${promoXXXL.unidadesEnPromo}u)`:''}${descCarrito>0?` · DTO ${descCarrito}%`:''}${totalDtoImanes>0?` · DTO imanes $${totalDtoImanes}`:''}${descuentoPromo>0?` · DTO promos $${Math.round(descuentoPromo)}`:''}${totalDtoAlfajores>0?` · DTO alfajores $${Math.round(totalDtoAlfajores)}`:''}${conPromosCfg?` · PROMOS ${promosCfg.aplicadas.map(a => `${a.id} $${Math.round(a.descuento)}`).join(', ')}`:''}${dtoExcTotal>0?` · DTO EXCEPCIONAL ${textoExc}`:''} · Total $${Math.round(totalVenta).toLocaleString('es-AR')}`,
    idReferencia:idVenta, empleado, resultado:'OK',
  }).catch(() => {})   // el LOG no frena la venta
  return idVenta
}

// Código definitivo de la venta: su número es el lugar que ocupa entre las ventas de ese día
// (cuántas ventas distintas hay arriba + 1). Como Google pone cada venta en su propia fila, dos
// ventas nunca ocupan el mismo lugar, así que el número no se repite aunque carguen los 3
// dispositivos en el mismo segundo. Normalmente coincide con el que ya tenía y no se toca nada;
// si otro dispositivo guardó en el medio, se corrige el código de esta venta (A y B).
async function verificarCodigoVenta({ idVenta, primera, cantidad, filas }) {
  const prefijo = idVenta.split('-')[0]
  const claves = new Set(), numeros = []
  filas.slice(0, primera - 2).forEach(r => {
    const id = String(r?.[1] || '')
    if (!r?.[0] || !id.startsWith(prefijo + '-')) return
    claves.add(String(r[IDX_UID] || '') || id)
    numeros.push(Number(id.split('-')[1]) || 0)
  })
  let numero = claves.size + 1
  // Si alguien borró filas a mano, el lugar puede coincidir con un número que ya está arriba
  if (numeros.includes(numero)) numero = Math.max(...numeros) + 1
  const nuevo = `${prefijo}-${String(numero).padStart(3, '0')}`
  if (nuevo === idVenta) return idVenta
  const data = []
  for (let k = 0; k < cantidad; k++) data.push({ range: `DETALLE DE VENTAS!A${primera + k}:B${primera + k}`, values: [[`${nuevo}-${String(k + 1).padStart(2, '0')}`, nuevo]] })
  await sheetsBatchUpdate(data)
  registrarLog({ accion: 'VENTA_RENUMERADA', detalle: `${idVenta} → ${nuevo} (otro dispositivo guardó una venta al mismo tiempo)`, idReferencia: nuevo, resultado: 'OK' }).catch(() => {})
  return nuevo
}

// Deja lista la hoja para guardar ventas con 2 pedidos en total (antes, la primera venta de cada
// sesión hacía 2 pedidos por cada columna extra: posnet, pagos, clave…). Se llama al abrir la app.
let _prepGuardado = null
export function prepararGuardadoVentas() {
  if (!_prepGuardado) _prepGuardado = (async () => {
    const extras = [[COL_DTO_SOCIO, 'DTO SOCIO'], [COL_DTO_XXXL, 'DTO 2x1 XXXL'], [COL_DTO_EFECTIVO, 'DTO EFECTIVO'], [COL_REDONDEO, 'REDONDEO'], [COL_POSNET, 'POSNET'], [COL_CORRECCION_POSNET, 'CORRECCIÓN POSNET'], [COL_PAGOS, 'PAGOS'], [COL_EDICIONES, 'EDICIONES'], [COL_PROMOS, 'PROMOS'], [COL_UID, 'CLAVE CARGA']]
    const token = await getAccessToken()
    const metaRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?fields=sheets.properties(sheetId,title,gridProperties.columnCount)`, { headers: { Authorization: `Bearer ${token}` } })
    if (!metaRes.ok) throw new Error(`Sheets META error: ${metaRes.status}`)
    const hoja = ((await metaRes.json()).sheets || []).find(h => h.properties?.title === 'DETALLE DE VENTAS')
    if (!hoja) throw new Error('No se encontró la hoja DETALLE DE VENTAS')
    _sheetIdDetalle = hoja.properties.sheetId ?? 0
    if ((hoja.properties.gridProperties?.columnCount || 0) < numeroDeColumna(COL_UID)) { await asegurarColumna(COL_UID, 'CLAVE CARGA'); }
    const enc = ((await sheetsGet(`DETALLE DE VENTAS!A1:${COL_UID}1`)).values || [])[0] || []
    const faltan = extras.filter(([l]) => !String(enc[numeroDeColumna(l) - 1] || '').trim())
    if (faltan.length) await sheetsBatchUpdate(faltan.map(([l, h]) => ({ range: `DETALLE DE VENTAS!${l}1`, values: [[h]] })))
    extras.forEach(([l]) => _columnasListas.add(l))
  })().catch(e => { _prepGuardado = null; throw e })
  return _prepGuardado
}

// Agrega filas al final de DETALLE DE VENTAS empezando en la columna A (appendCells)
let _sheetIdDetalle = null
// ── Filas libres al final de una hoja ────────────────────────────────────────
// Escribir en una fila que no existe (la hoja se quedó sin filas vacías al final) da error 400 y la app
// mostraba "error de conexión" hasta que alguien agregaba filas a mano. Antes de escribir filas nuevas
// se verifica que la hoja llegue hasta esa fila; si no, se le agregan filas (las necesarias + un margen).
const MARGEN_FILAS = 500
let _ultimoControlFilasDetalle = 0
export async function asegurarFilas(titulo, filaNecesaria) {
  const token = await getAccessToken()
  const metaRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?fields=sheets.properties(sheetId,title,gridProperties.rowCount)`, { headers: { Authorization: `Bearer ${token}` } })
  if (!metaRes.ok) throw new Error(`Sheets META error: ${metaRes.status}`)
  const hoja = ((await metaRes.json()).sheets || []).find(h => h.properties?.title === titulo)
  if (!hoja) return
  const filas = hoja.properties.gridProperties?.rowCount || 0
  if (filaNecesaria <= filas) return
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}:batchUpdate`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests: [{ appendDimension: { sheetId: hoja.properties.sheetId, dimension: 'ROWS', length: filaNecesaria - filas + MARGEN_FILAS } }] }),
  })
  if (!res.ok) throw new Error(`Sheets ADD ROWS error: ${res.status}`)
  registrarLog({ accion: 'FILAS_AGREGADAS', detalle: `${titulo}: se agregaron ${filaNecesaria - filas + MARGEN_FILAS} filas vacías al final`, resultado: 'OK' }).catch(() => {})
}
// Después de cada venta, como mucho una vez cada 10 minutos y sin hacer esperar a nadie: que
// DETALLE DE VENTAS tenga siempre al menos 200 filas vacías al final (para cargar a mano o editar).
function mantenerFilasLibresDetalle() {
  if (!DV.filas || Date.now() - _ultimoControlFilasDetalle < 10 * 60 * 1000) return
  _ultimoControlFilasDetalle = Date.now()
  asegurarFilas('DETALLE DE VENTAS', DV.filas.length + 1 + 200).catch(e => console.warn('No se pudieron agregar filas a DETALLE DE VENTAS', e))
}

async function agregarFilasDetalle(rows) {
  const token = await getAccessToken()
  if (_sheetIdDetalle == null) {
    const metaRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?fields=sheets.properties(sheetId,title)`, { headers: { Authorization: `Bearer ${token}` } })
    if (!metaRes.ok) throw new Error(`Sheets META error: ${metaRes.status}`)
    const hoja = ((await metaRes.json()).sheets || []).find(h => h.properties?.title === 'DETALLE DE VENTAS')
    if (!hoja) throw new Error('No se encontró la hoja DETALLE DE VENTAS')
    _sheetIdDetalle = hoja.properties.sheetId
  }
  const celda = v => {
    if (v === '' || v == null) return {}
    if (typeof v === 'boolean') return { userEnteredValue: { boolValue: v } }
    if (typeof v === 'number') return Number.isFinite(v) ? { userEnteredValue: { numberValue: v } } : {}
    const t = String(v)
    return { userEnteredValue: { stringValue: t.startsWith("'") ? t.slice(1) : t } }
  }
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}:batchUpdate`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests: [{ appendCells: { sheetId: _sheetIdDetalle, fields: 'userEnteredValue', rows: rows.map(r => ({ values: r.map(celda) })) } }] }),
  })
  if (!res.ok) throw new Error(`Sheets APPEND CELLS error: ${res.status}`)
}

// ── Cobros de Mercado Pago (planilla aparte, solo lectura) ─────────────────────────
// Hoja "Cobros MP" de la planilla LOCAL.planillaMP: una fila por cobro aprobado del Point y del QR.
// Se lee sin formato (números como números). Nunca se escribe: la reescribe un Apps Script.
export const CUENTA_APP = CLIENT_EMAIL
export async function getCobrosMP() {
  if (!LOCAL.planillaMP) return []
  const token = await getAccessToken()
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${LOCAL.planillaMP}/values/${encodeURIComponent("'Cobros MP'!A2:T")}?valueRenderOption=UNFORMATTED_VALUE`
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  if (res.status === 403 || res.status === 404) throw new Error('MP_SIN_ACCESO')
  if (!res.ok) throw new Error(`Sheets GET error: ${res.status}`)
  const n = v => typeof v === 'number' ? v : parseMonto(v)
  return ((await res.json()).values || []).filter(r => r[0] && r[1]).map(r => ({
    fecha: String(r[0]), id: String(r[1]), estado: String(r[2] || ''), canal: String(r[3] || '').toUpperCase(),
    medio: String(r[4] || ''), tipoMedio: String(r[5] || ''), cuotas: Number(r[6]) || 1,
    bruto: n(r[7]), comision: n(r[8]), financiacion: n(r[9]), retIIBB: n(r[10]), retSirtac: n(r[11]),
    impDebCred: n(r[12]), otrosImp: n(r[13]), descuentos: n(r[14]), pctDescontado: n(r[15]), neto: n(r[16]),
    control: n(r[17]), fechaLiberacion: String(r[18] || ''), liberado: String(r[19] || '').toLowerCase() === 'released',
  }))
}

// Hoja "Tarjetas MP" (la llena otro Apps Script en la planilla de Jorge): datos de la tarjeta y de
// los cargos de cada cobro. Si la hoja no existe todavía, devuelve {} y la solapa sigue igual.
export async function getTarjetasMP() {
  if (!LOCAL.planillaMP) return {}
  const token = await getAccessToken()
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${LOCAL.planillaMP}/values/${encodeURIComponent("'Tarjetas MP'!A2:O")}?valueRenderOption=UNFORMATTED_VALUE`
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) return {}
  const out = {}
  for (const r of (await res.json()).values || []) {
    if (!r[0]) continue
    out[String(r[0])] = { bin: String(r[1] || '').replace(/^'/, ''), banco: String(r[2] || ''), pais: String(r[3] || ''), tipo: String(r[4] || ''), lectura: String(r[5] || ''), detalleCargos: String(r[9] || ''), bancoBin: String(r[11] || ''), tipoBanco: String(r[12] || ''), nivel: String(r[13] || ''), coincide: String(r[14] || '') }
  }
  return out
}

async function sheetsBatchGet(rangos) {
  const token = await getAccessToken()
  const q = rangos.map(r => `ranges=${encodeURIComponent(r)}`).join('&')
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values:batchGet?${q}`, { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) throw new Error(`Sheets BATCHGET error: ${res.status}`)
  return ((await res.json()).valueRanges || []).map(v => v.values || [])
}

// Lectura liviana para guardar una venta: solo A:C y la clave (AN) de las filas de hoy (y las
// últimas 30), en un solo pedido de pocos KB. Devuelve todas las filas con ese formato: las viejas
// salen de la copia en memoria. Sin copia en memoria, se lee como siempre.
async function leerFinalParaVenta() {
  if (!DV.filas) return leerDetalleFresco()
  const { fecha } = getArgentinaDate()
  let i = DV.filas.length - 1
  while (i >= 0 && String(DV.filas[i]?.[2] || '').replace(/^'/, '') === fecha) i--
  const desde = Math.max(0, Math.min(i + 1, DV.filas.length - 30))   // índice (fila = índice + 2)
  const [abc, claves] = await sheetsBatchGet([`DETALLE DE VENTAS!A${desde + 2}:C`, `DETALLE DE VENTAS!${COL_UID}${desde + 2}:${COL_UID}`])
  // Si la planilla se movió (filas borradas o insertadas arriba), se lee como siempre
  if (desde < DV.filas.length && String(DV.filas[desde]?.[0] || '') !== String(abc[0]?.[0] || '')) { DV.invalida = true; return leerDetalleFresco() }
  const cola = abc.map((r, k) => { const x = [r[0], r[1], r[2]]; x[IDX_UID] = claves[k]?.[0] || ''; return x })
  return DV.filas.slice(0, desde).concat(cola)
}

// Lee el final de DETALLE DE VENTAS ahora (sin usar la copia en memoria de hace unos segundos)
async function leerDetalleFresco() {
  if (DV.promesa) await DV.promesa.catch(() => {})
  DV.tCola = 0
  return leerDetalle()
}

const COL_UID = 'AN'
const IDX_UID = 39
// AO: PARTIDO ('SI' = vendida con el modo partido prendido)
const COL_PARTIDO = 'AO'
const IDX_PARTIDO = 40
// AX: DTO EXCEPCIONAL (lo descontado en el renglón) · AY: MOTIVO DTO EXCEPCIONAL ("10% (−$5.000) · motivo · quién")
// (AP:AW son COMISION PAYWAY … ORIGEN CARGOS, que carga otro proceso)
const COL_DTO_EXC = 'AX', IDX_DTO_EXC = 49
const COL_MOTIVO_EXC = 'AY', IDX_MOTIVO_EXC = 50
export function nuevoUid() {
  const r = (globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`)
  return r.replace(/-/g, '').slice(0, 16)
}

// ── Configuración compartida (hoja CONFIG): la ven todos los dispositivos ─────────
// A: CLAVE · B: VALOR · C: CAMBIADO POR · D: CAMBIADO EL
const HOJA_CONFIG = 'CONFIG'
let _hojaConfigLista = false
async function asegurarHojaConfig() {
  if (_hojaConfigLista) return
  const token = await getAccessToken()
  const metaRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?fields=sheets.properties.title`, { headers: { Authorization: `Bearer ${token}` } })
  if (!metaRes.ok) throw new Error(`Sheets META error: ${metaRes.status}`)
  const meta = await metaRes.json()
  if (!(meta.sheets || []).some(s => s.properties?.title === HOJA_CONFIG)) {
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}:batchUpdate`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: [{ addSheet: { properties: { title: HOJA_CONFIG } } }] }),
    })
    if (!res.ok) throw new Error(`Sheets ADD SHEET error: ${res.status}`)
    await sheetsUpdate(`${HOJA_CONFIG}!A1:D1`, [['CLAVE', 'VALOR', 'CAMBIADO POR', 'CAMBIADO EL']])
  }
  _hojaConfigLista = true
}
export async function getConfig() {
  let data
  try { data = await sheetsGet(`${HOJA_CONFIG}!A2:D`) }
  catch (e) { if (String(e.message).includes('400')) return {}; throw e }
  const out = {}
  ;(data.values || []).forEach((r, i) => { if (r[0]) out[String(r[0]).trim()] = { valor: String(r[1] ?? ''), quien: r[2] || '', cuando: r[3] || '', fila: i + 2 } })
  return out
}
export async function setConfig(valores, quien = '') {
  await asegurarHojaConfig()
  const actual = await getConfig()
  const { fecha, hora } = getArgentinaDate()
  let siguiente = Math.max(1, ...Object.values(actual).map(x => x.fila)) + 1
  const data = Object.entries(valores).map(([clave, valor]) => {
    const fila = actual[clave]?.fila || siguiente++
    return { range: `${HOJA_CONFIG}!A${fila}:D${fila}`, values: [[clave, String(valor), quien, `'${fecha} ${hora.slice(0, 5)}`]] }
  })
  await sheetsBatchUpdate(data)
}

// Modo partido: lo prende o apaga un admin y lo toman todos los dispositivos
export async function getModoPartido() {
  const c = await getConfig()
  const m = c['MODO PARTIDO'] || {}
  return {
    activo: String(m.valor).toUpperCase() === 'SI', quien: m.quien || '', cuando: m.cuando || '',
    masVendidos: String(c['MAS VENDIDOS PARTIDO']?.valor || '').split(',').map(x => x.trim()).filter(Boolean),
    reenvio: leerReenvioConfig(c[CLAVE_REENVIO]?.valor),
  }
}

// ── Reenviar avisos de novedades ─────────────────────────────────────────────────
// Un Admin reenvía a la tablet (y a los otros dispositivos de Caja) los artículos nuevos y los cambios
// de precio de las últimas 24 o 48 h. Va en CONFIG · AVISO REENVIO como JSON { id, horas, quien, cambios };
// cada dispositivo lo ve al revisar CONFIG (cada 30 s) y lo suma al aviso de cada empleada.
const CLAVE_REENVIO = 'AVISO REENVIO'
function leerReenvioConfig(v) {
  try { const r = JSON.parse(v || 'null'); return r && r.id && r.cambios ? r : null } catch { return null }
}
// Lo que se reenvía: sale del HISTORICO DE PRECIOS Y COSTOS (cada artículo nuevo abre ahí su primer
// intervalo y cada cambio de precio cierra uno y abre otro). Solo artículos activos y con el precio de hoy.
export async function armarReenvioAvisos(horas, articulos) {
  const hist = await getHistoricoPrecios()
  const desde = Date.now() - horas * 3600 * 1000
  const ms = t => fechaHoraAMsAR(t)
  const porId = {}
  hist.forEach(h => { (porId[h.id] ||= []).push(h) })
  const arts = Object.fromEntries(articulos.filter(a => String(a.disponibilidad || 'ACTIVO').toUpperCase() === 'ACTIVO').map(a => [a.id, a]))
  const nuevos = [], precios = []
  for (const [id, filas] of Object.entries(porId)) {
    const a = arts[id]; if (!a || esVariante(id)) continue   // los talles avisan con su modelo
    const precioHoy = parsePrecio(a.precioUnitario)
    filas.forEach((f, i) => {
      if (!f.desde || ms(f.desde) < desde) return
      const anterior = filas.slice(0, i).reverse().find(x => x.hasta === f.desde) || (i > 0 ? filas[i - 1] : null)
      if (!anterior) { if (!nuevos.some(x => x.id === id)) nuevos.push({ id, nombre: a.nombre, foto: a.foto, precio: precioHoy }) }
      else if (anterior.precio !== f.precio && f.precio === precioHoy && !f.hasta) precios.push({ id, nombre: a.nombre, foto: a.foto, antes: anterior.precio, ahora: f.precio })
    })
  }
  // Un artículo creado y después cambiado de precio en el mismo período va solo como nuevo
  return { nuevos, precios: precios.filter(p => !nuevos.some(n => n.id === p.id)), reactivados: [], bajas: [] }
}
export async function reenviarAvisos({ horas, cambios, quien = '' }) {
  const id = Date.now()
  const chico = { nuevos: cambios.nuevos.slice(0, 60).map(({ id, nombre, precio }) => ({ id, nombre, precio })), precios: cambios.precios.slice(0, 60).map(({ id, nombre, antes, ahora }) => ({ id, nombre, antes, ahora })) }
  await setConfig({ [CLAVE_REENVIO]: JSON.stringify({ id, horas, quien, cambios: chico }) }, quien)
  await registrarLog({ accion: 'AVISO_REENVIADO', detalle: `Últimas ${horas} h · ${chico.nuevos.length} nuevos · ${chico.precios.length} precios: ${[...chico.nuevos.map(x => x.id), ...chico.precios.map(x => x.id)].join(', ')}`.slice(0, 400), empleado: quien, resultado: 'OK' })
  return id
}
// Lo reenviado que todavía no leyó cada empleada (o el dispositivo) se guarda en el dispositivo
const CLAVE_REENVIO_PEND = 'tb_reenvio_pendiente', CLAVE_REENVIO_APLICADO = 'tb_reenvio_aplicado'
export function leerReenvioPendiente(persona = '') { try { return JSON.parse(localStorage.getItem(clavePersona(CLAVE_REENVIO_PEND, persona))) || null } catch { return null } }
export function guardarReenvioPendiente(c, persona = '') { try { localStorage.setItem(clavePersona(CLAVE_REENVIO_PEND, persona), JSON.stringify(c)) } catch {} }
export function borrarReenvioPendiente(persona = '') { try { localStorage.removeItem(clavePersona(CLAVE_REENVIO_PEND, persona)) } catch {} }
export function reenvioYaAplicado(id) { try { return localStorage.getItem(CLAVE_REENVIO_APLICADO) === String(id) } catch { return true } }
export function marcarReenvioAplicado(id) { try { localStorage.setItem(CLAVE_REENVIO_APLICADO, String(id)) } catch {} }
export async function setModoPartido(activo, quien = '', masVendidos = null) {
  await setConfig({ 'MODO PARTIDO': activo ? 'SI' : 'NO', ...(masVendidos ? { 'MAS VENDIDOS PARTIDO': masVendidos.join(',') } : {}) }, quien)
  registrarLog({ accion: activo ? 'MODO_PARTIDO_ACTIVADO' : 'MODO_PARTIDO_DESACTIVADO', detalle: '', empleado: quien, resultado: 'OK' }).catch(() => {})
}

// ── Editar una venta ya cerrada (solo Admin) ─────────────────────────────────────
// DETALLE DE VENTAS · AL: EDICIONES — quién editó, cuándo y qué cambió, en todas las filas de la venta
// ("25/10/2026 11:30 Adrián: agregó 1× TB01150 $8.000; método Efectivo Pesos → QR"). Las ediciones
// se suman separadas por " | ". Lo quitado se marca ANULADO (no se borra). El stock lo toma solo.
const COL_EDICIONES = 'AL'
// AM: PROMOS — promos configurables que tuvo el renglón y cuánto descontó cada una ("P003:2500 | P004:1200")
const COL_PROMOS = 'AM'
const fmtPesos = n => '$' + Math.round(n || 0).toLocaleString('es-AR')
// lineas: [{ idDetalle (si ya existía), articulo, nombre, foto, cantidad, precioUnitario, precioTotalFinal, costoUnitario, quitar }]
// pagos: null (un medio) o [{ metodo, monto }, { metodo, monto }]
// Motivos para editar o anular una venta ya cerrada (solo Admin). "Otro" pide detalle.
export const MOTIVOS_EDICION = ['Posnet equivocado', 'Faltó cargar un producto', 'Producto equivocado', 'Precio o descuento mal', 'Método de pago mal', 'Cliente devolvió o cambió', 'Venta cargada dos veces', 'El cliente no la llevó', 'Otro']
function textoMotivo(motivo = '', detalle = '') {
  if (!motivo || (motivo === 'Otro' && !String(detalle).trim())) throw new Error('FALTA_MOTIVO')
  return `motivo: ${motivo}${String(detalle).trim() ? ` (${String(detalle).trim()})` : ''}`
}

export async function editarVenta({ venta, lineas, metodoPago, pagos = null, posnet = '', notas = '', vendedor = '', editor = '', motivo = '', detalleMotivo = '' }) {
  const porQue = textoMotivo(motivo, detalleMotivo)
  const items = venta.items || []
  const activos = items.filter(i => !i.anulado)
  const dividido = Array.isArray(pagos) && pagos.length === 2
  if (dividido) {
    if (!pagos[0].metodo || !pagos[1].metodo || pagos[0].metodo === pagos[1].metodo) throw new Error('PAGOS_INVALIDOS')
    metodoPago = pagos.map(p => p.metodo).join(SEP_METODOS)
  }
  const quedan = lineas.filter(l => !l.quitar)
  if (!quedan.length) throw new Error('VENTA_VACIA')
  const total = quedan.reduce((sum, l) => sum + Math.round(Number(l.precioTotalFinal) || 0), 0)
  let textoPagosVenta = ''
  if (dividido) {
    const m1 = Math.round(Number(pagos[0].monto) || 0)
    if (!(m1 > 0 && m1 < total)) throw new Error('PAGOS_MONTO')
    textoPagosVenta = textoPagos([{ metodo: pagos[0].metodo, monto: m1 }, { metodo: pagos[1].metodo, monto: total - m1 }])
  }
  const posnetVenta = usaPosnet(metodoPago) && (POSNETS.includes(posnet) || posnet === POSNET_AMBOS) ? posnet : ''

  // Qué cambió (para dejar constancia)
  const cambios = []
  const porId = Object.fromEntries(items.map(i => [i.idDetalle, i]))
  for (const l of lineas) {
    const a = l.idDetalle ? porId[l.idDetalle] : null
    if (!a) { if (!l.quitar) cambios.push(`agregó ${l.cantidad}× ${l.articulo} ${l.nombre} ${fmtPesos(l.precioTotalFinal)}`); continue }
    if (l.quitar) { cambios.push(`quitó ${a.cantidad}× ${a.articulo} ${fmtPesos(a.precioTotalFinal || a.precioTotal)}`); continue }
    const d = []
    if (a.articulo !== l.articulo) d.push(`artículo ${a.articulo} → ${l.articulo}`)
    if (Number(a.cantidad) !== Number(l.cantidad)) d.push(`cantidad ${a.cantidad} → ${l.cantidad}`)
    if (Math.round(a.precioUnitario) !== Math.round(l.precioUnitario)) d.push(`precio ${fmtPesos(a.precioUnitario)} → ${fmtPesos(l.precioUnitario)}`)
    if (Math.round(a.precioTotalFinal || a.precioTotal) !== Math.round(l.precioTotalFinal)) d.push(`total ${fmtPesos(a.precioTotalFinal || a.precioTotal)} → ${fmtPesos(l.precioTotalFinal)}`)
    if (d.length) cambios.push(`${l.articulo}: ${d.join(', ')}`)
  }
  const ref = activos[0] || items[0] || {}
  if ((ref.metodoPago || '') !== metodoPago) cambios.push(`método ${ref.metodoPago || '—'} → ${metodoPago}`)
  else if (dividido && textoPagos(ref.pagos || []) !== textoPagosVenta) cambios.push(`reparto ${textoPagos(ref.pagos || [])} → ${textoPagosVenta}`)
  if ((ref.posnet || '') !== posnetVenta) cambios.push(`posnet ${ref.posnet || '—'} → ${posnetVenta || '—'}`)
  if ((ref.notas || '') !== notas) cambios.push(`notas "${ref.notas || ''}" → "${notas}"`)
  if ((ref.empleado || '') !== vendedor) cambios.push(`vendedor ${ref.empleado || '—'} → ${vendedor || '—'}`)
  if (!cambios.length) return ''

  const dt = getArgentinaDate()
  const registro = `${dt.fecha} ${dt.hora} ${editor || 'Admin'}: ${cambios.join('; ')} · ${porQue}`
  const ediciones = [items.find(i => i.ediciones)?.ediciones, registro].filter(Boolean).join(' | ')

  await asegurarColumna(COL_POSNET, 'POSNET')
  await asegurarColumna(COL_PAGOS, 'PAGOS')
  await asegurarColumna(COL_EDICIONES, 'EDICIONES')
  const colA = (await sheetsGet('DETALLE DE VENTAS!A:A')).values || []
  const filaDe = {}
  let lastDataRow = 1
  colA.forEach((r, i) => { const v = String(r[0] || '').trim(); if (v) { lastDataRow = i + 1; filaDe[v] = i + 1 } })
  const data = []
  // Filas existentes de la venta
  for (const it of items) {
    const fila = filaDe[it.idDetalle]
    if (!fila) throw new Error('La planilla cambió: recargá y probá de nuevo')
    const l = lineas.find(x => x.idDetalle === it.idDetalle)
    // Las filas anuladas o quitadas también llevan el medio de pago, posnet y vendedor nuevos (así la
    // venta se muestra igual en todos lados), pero siguen anuladas
    if (it.anulado || !l || l.quitar) {
      if (l?.quitar) data.push({ range: `DETALLE DE VENTAS!U${fila}`, values: [['TRUE']] })
      data.push({ range: `DETALLE DE VENTAS!O${fila}:P${fila}`, values: [[vendedor, metodoPago]] })
      data.push({ range: `DETALLE DE VENTAS!${COL_POSNET}${fila}`, values: [[posnetVenta]] })
      data.push({ range: `DETALLE DE VENTAS!${COL_PAGOS}${fila}:${COL_EDICIONES}${fila}`, values: [[textoPagosVenta, ediciones]] })
      continue
    }
    const cant = Number(l.cantidad) || 0, pu = Math.round(Number(l.precioUnitario) || 0), fin = Math.round(Number(l.precioTotalFinal) || 0)
    const cu = Number(l.costoUnitario) || 0, costo = Math.round(cant * cu)
    data.push({ range: `DETALLE DE VENTAS!G${fila}:P${fila}`, values: [[l.articulo, l.nombre, l.foto || '', cant, pu, cant * pu, cu, costo, vendedor, metodoPago]] })
    data.push({ range: `DETALLE DE VENTAS!S${fila}:T${fila}`, values: [[fin, notas]] })
    data.push({ range: `DETALLE DE VENTAS!V${fila}`, values: [[fin - costo]] })
    data.push({ range: `DETALLE DE VENTAS!${COL_POSNET}${fila}`, values: [[posnetVenta]] })
    data.push({ range: `DETALLE DE VENTAS!${COL_PAGOS}${fila}:${COL_EDICIONES}${fila}`, values: [[textoPagosVenta, ediciones]] })
  }
  // Renglones nuevos: misma fecha y hora que la venta, con el número de renglón siguiente
  let n = Math.max(0, ...items.map(i => Number(String(i.idDetalle || '').split('-').pop()) || 0))
  let fila = lastDataRow
  const fecha = String(ref.fecha || items[0]?.fecha || '').replace(/^'/, ''), hora = String(ref.hora || items[0]?.hora || '').replace(/^'/, '')
  for (const l of lineas.filter(x => !x.idDetalle && !x.quitar)) {
    n++; fila++
    const cant = Number(l.cantidad) || 0, pu = Math.round(Number(l.precioUnitario) || 0), fin = Math.round(Number(l.precioTotalFinal) || 0)
    const cu = Number(l.costoUnitario) || 0, costo = Math.round(cant * cu)
    data.push({ range: `DETALLE DE VENTAS!A${fila}:${COL_EDICIONES}${fila}`, values: [[
      `${venta.idVenta}-${String(n).padStart(2, '0')}`, venta.idVenta, `'${fecha}`, `'${hora}`, ref.mes || items[0]?.mes || '', ref.anio || items[0]?.anio || '',
      l.articulo, l.nombre, l.foto || '', cant, pu, cant * pu, cu, costo, vendedor, metodoPago,
      '', '', fin, notas, false, fin - costo,
      0, 0, 0, 0, 0, '', '', '',
      '', '', '', '', posnetVenta, '', textoPagosVenta, ediciones,
    ]] })
  }
  // Los renglones nuevos van después de la última fila con datos: que la hoja llegue hasta ahí
  if (fila > lastDataRow) await asegurarFilas('DETALLE DE VENTAS', fila)
  await sheetsBatchUpdate(data)
  detalleCambio(data.map(d => Number(String(d.range).match(/(\d+)$/)?.[1]) || 0))
  await registrarLog({ accion: 'VENTA_EDITADA', detalle: `${venta.idVenta} · ${registro} · Total ${fmtPesos(total)}`, idReferencia: venta.idVenta, empleado: editor, resultado: 'OK' })
  return registro
}

// Anular una venta entera desde Editar (solo Admin), con motivo: marca ANULADO en todos sus renglones
// y deja la constancia en EDICIONES (AL), igual que una edición.
export async function anularVentaConMotivo({ venta, motivo = '', detalleMotivo = '', editor = '' }) {
  const porQue = textoMotivo(motivo, detalleMotivo)
  const items = venta.items || []
  const dt = getArgentinaDate()
  const total = items.filter(i => !i.anulado).reduce((s, i) => s + (i.precioTotalFinal || i.precioTotal || 0), 0)
  const registro = `${dt.fecha} ${dt.hora} ${editor || 'Admin'}: anuló la venta (${fmtPesos(total)}) · ${porQue}`
  const ediciones = [items.find(i => i.ediciones)?.ediciones, registro].filter(Boolean).join(' | ')
  await asegurarColumna(COL_EDICIONES, 'EDICIONES')
  const colA = (await sheetsGet('DETALLE DE VENTAS!A:A')).values || []
  const filaDe = {}
  colA.forEach((r, i) => { const v = String(r[0] || '').trim(); if (v) filaDe[v] = i + 1 })
  const data = []
  for (const it of items) {
    const fila = filaDe[it.idDetalle]
    if (!fila) throw new Error('La planilla cambió: recargá y probá de nuevo')
    data.push({ range: `DETALLE DE VENTAS!U${fila}`, values: [['TRUE']] })
    data.push({ range: `DETALLE DE VENTAS!${COL_EDICIONES}${fila}`, values: [[ediciones]] })
  }
  await sheetsBatchUpdate(data)
  detalleCambio(data.map(d => Number(String(d.range).match(/(\d+)$/)?.[1]) || 0))
  await registrarLog({ accion: 'VENTA_ANULADA', detalle: `${venta.idVenta} · ${registro}`, idReferencia: venta.idVenta, empleado: editor, resultado: 'OK' })
  return registro
}

export async function anularItemVenta(idDetalle, todosLosItems, empleado = '') {
  // Solo A (id del renglón), B (id de la venta) y U (anulado)
  const [ab, u] = await Promise.all([sheetsGet('DETALLE DE VENTAS!A2:B'), sheetsGet('DETALLE DE VENTAS!U2:U')])
  const rows = (ab.values || []).map((r, i) => { const x = [r[0], r[1]]; x[20] = (u.values || [])[i]?.[0]; return x })
  const filas = []
  let idVenta = ''
  rows.forEach((r, idx) => { if (r[0]===idDetalle) { idVenta=r[1]; filas.push(idx + 2) } })
  if (filas.length===0) throw new Error('No se encontró el item')
  await sheetsBatchUpdate(filas.map(f => ({ range: `DETALLE DE VENTAS!U${f}`, values: [['TRUE']] })))
  detalleCambio(filas)
  await registrarLog({ accion:'ITEM_ANULADO', detalle:`Item ${idDetalle} anulado`, idReferencia:idDetalle, empleado, resultado:'OK' })
  const idVentaFinal = idVenta || todosLosItems[0]?.idVenta
  if (idVentaFinal) {
    const itemsActivos = todosLosItems.filter(i => i.idDetalle!==idDetalle && !i.anulado)
    if (itemsActivos.length===0) {
      const vr = []
      rows.forEach((r, idx) => { if (r[1]===idVentaFinal && r[20]!=='TRUE') vr.push(idx + 2) })
      await sheetsBatchUpdate(vr.map(f => ({ range: `DETALLE DE VENTAS!U${f}`, values: [['TRUE']] })))
      detalleCambio(vr)
      await registrarLog({ accion:'VENTA_ANULADA_AUTO', detalle:`Venta ${idVentaFinal} anulada automáticamente`, idReferencia:idVentaFinal, empleado, resultado:'OK' })
    }
  }
}

// ── Histórico de precios y costos ─────────────────────────────────────────────
// Hoja: HISTORICO DE PRECIOS Y COSTOS
//   A:ID ARTICULO  B:NOMBRE  C:VIGENTE DESDE  D:VIGENTE HASTA  E:PRECIO UNITARIO  F:COSTO UNITARIO
//   G:CAMBIÓ (precio / costo / precio y costo)  H:QUIÉN LO CAMBIÓ
// Intervalos abiertos: la fila con HASTA vacío es el valor vigente. Al cambiar precio o costo desde
// la app, se cierra esa fila (HASTA = fecha y hora del cambio) y se agrega una nueva abierta.
// Los cambios hechos a mano en la planilla ARTICULOS no quedan registrados.
const HOJA_HIST = 'HISTORICO DE PRECIOS Y COSTOS'
const ENCABEZADOS_HIST = ['ID ARTICULO', 'NOMBRE', 'VIGENTE DESDE', 'VIGENTE HASTA', 'PRECIO UNITARIO', 'COSTO UNITARIO', 'CAMBIÓ', 'QUIÉN LO CAMBIÓ']
let _histFormatoOk = false

// Solo verifica que la hoja tenga el formato con VIGENTE DESDE / HASTA. Nunca mueve ni borra filas:
// si el encabezado no coincide, no escribe nada (el error queda en el LOG como ERROR_HISTORICO).
async function asegurarFormatoHistorico() {
  if (_histFormatoOk) return
  const data = await sheetsGet(`${HOJA_HIST}!A1:H1`)
  const header = ((data.values || [])[0] || []).map(h => String(h || '').trim().toUpperCase())
  if (header[0] !== 'ID ARTICULO' || header[2] !== 'VIGENTE DESDE' || header[3] !== 'VIGENTE HASTA' || header[4] !== 'PRECIO UNITARIO' || header[5] !== 'COSTO UNITARIO') {
    throw new Error('HISTORICO_FORMATO_DISTINTO: ' + header.join(' | '))
  }
  _histFormatoOk = true
}

function fechaHoraHist() {
  const dt = getArgentinaDate()
  return `'${dt.fecha} ${String(dt.hora).slice(0, 5)}`
}

async function proximaFilaHist() {
  const data = await sheetsGet(`${HOJA_HIST}!A:A`)
  let ultima = 1
  ;(data.values || []).forEach((r, i) => { if (String(r[0] || '').trim()) ultima = i + 1 })
  await asegurarFilas(HOJA_HIST, ultima + 2)   // se pueden escribir hasta 2 filas nuevas
  return ultima + 1
}

// Registra un cambio de precio y/o costo. No hace nada si los valores no cambiaron.
export async function registrarCambioPrecioCosto({ id, nombre, precioAnterior, costoAnterior, precioNuevo, costoNuevo, quien = '' }) {
  const pA = parsePrecio(precioAnterior), cA = parsePrecio(costoAnterior)
  const pN = parsePrecio(precioNuevo), cN = parsePrecio(costoNuevo)
  const cambioPrecio = pA !== pN, cambioCosto = cA !== cN
  if (!cambioPrecio && !cambioCosto) return false
  const cambio = cambioPrecio && cambioCosto ? 'precio y costo' : cambioPrecio ? 'precio' : 'costo'
  await asegurarFormatoHistorico()
  const ahora = fechaHoraHist()
  const data = await sheetsGet(`${HOJA_HIST}!A2:D`)
  const rows = data.values || []
  let idxAbierta = -1
  rows.forEach((r, i) => { if (r[0] === id && !String(r[3] || '').trim()) idxAbierta = i })
  let fila = await proximaFilaHist()
  if (idxAbierta >= 0) {
    // Cierra el intervalo vigente
    await sheetsUpdate(`${HOJA_HIST}!D${idxAbierta + 2}`, [[ahora]])
    await sheetsUpdate(`${HOJA_HIST}!G${idxAbierta + 2}:H${idxAbierta + 2}`, [[cambio, quien]])
  } else {
    // No había intervalo abierto: se guarda el valor anterior con "desde" desconocido
    await sheetsUpdate(`${HOJA_HIST}!A${fila}:H${fila}`, [[id, nombre, '', ahora, pA, cA, cambio, quien]])
    fila++
  }
  // Nuevo intervalo vigente
  await sheetsUpdate(`${HOJA_HIST}!A${fila}:H${fila}`, [[id, nombre, ahora, '', pN, cN, '', '']])
  await registrarLog({ accion: 'HISTORICO_PRECIO_COSTO', detalle: `${id} · ${cambio}: $${pA.toLocaleString('es-AR')}/$${cA.toLocaleString('es-AR')} → $${pN.toLocaleString('es-AR')}/$${cN.toLocaleString('es-AR')}`, idReferencia: id, empleado: quien, resultado: 'OK' })
  return true
}

// Intervalos de precio de cada artículo (para saber desde cuándo rige el precio actual)
export async function getHistoricoPrecios() {
  let data
  try { data = await sheetsGet(`${HOJA_HIST}!A2:F`) }
  catch (e) { if (String(e.message).includes('400')) return []; throw e }
  return (data.values || []).filter(r => r[0]).map(r => ({
    id: idCanonico(String(r[0]).trim()), desde: String(r[2] || '').replace(/^'/, '').trim(), hasta: String(r[3] || '').replace(/^'/, '').trim(),
    precio: parsePrecio(r[4]),
  }))
}

// Artículo nuevo: abre su primer intervalo
async function registrarAltaEnHistorico(art, quien = '') {
  await asegurarFormatoHistorico()
  const fila = await proximaFilaHist()
  await sheetsUpdate(`${HOJA_HIST}!A${fila}:H${fila}`, [[art.id, art.nombre, fechaHoraHist(), '', parsePrecio(art.precioUnitario), parsePrecio(art.costoUnitario), '', '']])
}

// El histórico nunca frena el guardado del artículo: si falla, queda anotado en el LOG
// Interruptor del histórico (ARTICULOS ya no tiene fórmulas que lean esta hoja)
const HISTORICO_ACTIVO = true

async function historicoSeguro(fn, id, empleado) {
  if (!HISTORICO_ACTIVO) return
  try { await fn() }
  catch (e) {
    console.error(e)
    try { await registrarLog({ accion: 'ERROR_HISTORICO', detalle: e?.message || 'Error desconocido', idReferencia: id, empleado, resultado: 'ERROR' }) } catch {}
  }
}

export const esCostoEstimado = origen => /^costo estimado/i.test(String(origen || '').trim())

export async function getArticulosAdmin() {
  // Se lee la hoja entera (sin poner hasta qué columna): si se pide una columna que la planilla no
  // tiene, Google da error. La planilla de Mitad de cuadra tiene menos columnas que la de la Esquina.
  const data = await sheetsGet('ARTICULOS')
  const rows = data.values || []
  if (rows.length===0) return []
  armarAlias(rows)
  const iOrigen = (rows[0] || []).findIndex(h => String(h || '').trim().toUpperCase() === 'ORIGEN DEL COSTO')
  return rows.slice(1).map((r, idx) => ({
    rowNum:idx+2, id:r[0]||'', nombre:r[1]||'', stockInicial:r[2]||'0', info:r[3]||'',
    disponibilidad:r[4]||'ACTIVO', foto:r[5]||'', precioUnitario:r[6]||'0',
    costoUnitario:r[7]||'0', cantidadReponer:r[8]||'0', stockCierre:r[9]||'0', stockActual:r[10]||'0',
    grupo:String(r[11]||'').trim(),
    unificadoEn:String(r[12]||'').trim(), unificadoEl:String(r[13]||'').replace(/^'/, '').trim(),
    tipoManual:String(r[14]||'').trim(),
    // P: ORIGEN DEL COSTO ("Costo estimado 31/10/2026 (similares …)" si lo puso el script de costos)
    origenCosto: iOrigen >= 0 ? String(r[iOrigen]||'').trim() : '',
  })).filter(r => r.id)
}

// Columna L de ARTICULOS: GRUPO (une modelos del mismo producto para Rotación). Se crea el
// encabezado la primera vez que se guarda un artículo con grupo.
async function asegurarColumnaGrupo() {
  try {
    const enc = await sheetsGet('ARTICULOS!L1')
    if (!enc.values?.[0]?.[0]) await sheetsUpdate('ARTICULOS!L1', [['GRUPO']])
  } catch (e) { console.warn('No se pudo crear la columna GRUPO:', e) }
}
// Columna O de ARTICULOS: TIPO forzado a mano (POPULAR / ESTANDAR / PREMIUM). Vacío = automático
// por precio (ver src/lib/tiposProducto.js).
async function guardarTipoManual(rowNum, art) {
  if (art.tipoManual === undefined || String(art.tipoManual || '') === String(art.tipoManualAntes || '')) return
  try {
    const enc = await sheetsGet('ARTICULOS!O1')
    if (!enc.values?.[0]?.[0]) await sheetsUpdate('ARTICULOS!O1', [['TIPO']])
    await sheetsUpdate(`ARTICULOS!O${rowNum}`, [[art.tipoManual || '']])
  } catch (e) { console.warn('No se pudo guardar el tipo:', e) }
}
async function asegurarColumnasUnificado() {
  try {
    const enc = await sheetsGet('ARTICULOS!M1:N1')
    const v = (enc.values || [])[0] || []
    if (!v[0] || !v[1]) await sheetsUpdate('ARTICULOS!M1:N1', [['UNIFICADO EN', 'UNIFICADO EL']])
  } catch (e) { console.warn('No se pudieron crear las columnas de unificados:', e) }
}

// Unifica "viejo" en "queda": el viejo pasa a INACTIVO y se anota en M/N a qué código se unificó.
export async function unificarArticulo(viejo, queda, empleado = '') {
  if (!viejo?.rowNum || !queda?.id || viejo.id === queda.id) throw new Error('Datos incompletos')
  if (idCanonico(queda.id) === viejo.id) throw new Error('No se puede: el otro ya está unificado en este')
  await asegurarColumnasUnificado()
  const prev = await sheetsGet(`ARTICULOS!A${viejo.rowNum}`)
  if (String((prev.values || [])[0]?.[0] || '').trim() !== viejo.id) throw new Error('La planilla cambió: recargá Arts. y probá de nuevo')
  const dt = getArgentinaDate()
  await sheetsUpdate(`ARTICULOS!E${viejo.rowNum}`, [['INACTIVO']])
  await sheetsUpdate(`ARTICULOS!M${viejo.rowNum}:N${viejo.rowNum}`, [[idCanonico(queda.id), `'${dt.fecha} ${dt.hora}`]])
  _alias = { ..._alias, [viejo.id]: { a: idCanonico(queda.id), ms: Date.now(), stockInicial: Number(viejo.stockInicial) || 0 } }
  _aliasPromesa = Promise.resolve(_alias)
  marcarArticuloVisto(viejo, false)
  await registrarLog({ accion:'ARTICULO_UNIFICADO', detalle:`${viejo.id} · ${viejo.nombre} → ${queda.id} · ${queda.nombre}`, idReferencia:viejo.id, empleado, resultado:'OK' })
}

// Deshace la unificación: vuelve a ACTIVO y se borra M/N
export async function deshacerUnificacion(art, empleado = '') {
  if (!art?.rowNum) throw new Error('Datos incompletos')
  const prev = await sheetsGet(`ARTICULOS!A${art.rowNum}`)
  if (String((prev.values || [])[0]?.[0] || '').trim() !== art.id) throw new Error('La planilla cambió: recargá Arts. y probá de nuevo')
  await sheetsUpdate(`ARTICULOS!E${art.rowNum}`, [['ACTIVO']])
  await sheetsUpdate(`ARTICULOS!M${art.rowNum}:N${art.rowNum}`, [['', '']])
  const { [art.id]: _, ...resto } = _alias
  _alias = resto; _aliasPromesa = Promise.resolve(_alias)
  marcarArticuloVisto(art, true)
  await registrarLog({ accion:'ARTICULO_DESUNIFICADO', detalle:`${art.id} · ${art.nombre} (estaba en ${art.unificadoEn})`, idReferencia:art.id, empleado, resultado:'OK' })
}

// Carga de una sola vez los grupos aprobados (mapa: nombre del grupo → [ids]). Escribe toda la
// columna L en un solo pedido, sin tocar los grupos que ya estén cargados. Devuelve cuántos asignó.
export async function cargarGruposIniciales(mapa, empleado = '') {
  const data = await sheetsGet('ARTICULOS!A1:L')
  const rows = data.values || []
  const grupoDe = {}
  Object.entries(mapa).forEach(([g, ids]) => ids.forEach(id => { grupoDe[id] = g }))
  let asignados = 0
  const col = rows.map((r, i) => {
    if (i === 0) return ['GRUPO']
    const actual = String(r[11] || '').trim()
    if (actual) return [actual]
    const g = grupoDe[String(r[0] || '').trim()]
    if (g) { asignados++; return [g] }
    return ['']
  })
  if (!asignados) return 0
  await sheetsUpdate(`ARTICULOS!L1:L${rows.length}`, col)
  await registrarLog({ accion:'GRUPOS_CARGADOS', detalle:`${asignados} artículos en ${Object.keys(mapa).length} grupos`, idReferencia:'', empleado, resultado:'OK' })
  return asignados
}

const filaArticulo = art => {
  // Precio y costo se guardan como número (si se escribió "3333.33" no tiene que quedar 333333)
  const row = [art.id,art.nombre,art.stockInicial||'0',art.info||'',art.disponibilidad||'ACTIVO',art.foto||'',parseMonto(art.precioUnitario),parseMonto(art.costoUnitario),art.cantidadReponer||'0',art.stockCierre||'0',art.stockActual||'0']
  if (art.grupo !== undefined) row.push(String(art.grupo || '').trim())
  return row
}

export async function generarIdArticulo() {
  const data = await sheetsGet('ARTICULOS!A2:A')
  const rows = data.values || []
  const ids = rows.map(r=>r[0]).filter(id=>id&&/^TB\d+$/.test(id)).map(id=>parseInt(id.replace('TB','')))
  const maxId = ids.length>0 ? Math.max(...ids) : 0
  return `TB${String(maxId+1).padStart(5,'0')}`
}

// ── Artículos ya vistos por este dispositivo (para el aviso de cambios en artículos) ──
// Guarda, de cada artículo, precio y nombre, separados en activos e inactivos:
//   { v: 2, activos: { TB00001: { p: 35000, n: 'Camiseta…' } }, inactivos: { … } }
// Cuando un artículo se crea, se edita o se activa/desactiva desde la app en este mismo dispositivo,
// se marca como visto: así a quien hizo el cambio no le aparece el aviso de su propio cambio.
// En la tablet cada empleada tiene lo suyo (persona = su nombre): así el aviso no se pierde cuando una
// lo lee y la otra todavía no entró. Sin persona, es lo que vio el dispositivo.
export const CLAVE_PRECIOS_VISTOS = 'tb_precios_vistos'
const clavePersona = (base, persona) => persona ? `${base}::${persona}` : base
// Todas las claves de una base que hay en este dispositivo (la general y las de cada persona)
function clavesDe(base) {
  const out = []
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k === base || k?.startsWith(base + '::')) out.push(k) } } catch {}
  return out
}
export function leerArticulosVistos(persona = '') {
  try {
    const v = JSON.parse(localStorage.getItem(clavePersona(CLAVE_PRECIOS_VISTOS, persona)))
    if (!v) return null
    if (v.v === 2) return v
    // Formato viejo { id: precio } (solo activos)
    return { v: 2, activos: Object.fromEntries(Object.entries(v).map(([id, p]) => [id, { p, n: '' }])), inactivos: {} }
  } catch { return null }
}
export function guardarArticulosVistos(v, persona = '') { try { localStorage.setItem(clavePersona(CLAVE_PRECIOS_VISTOS, persona), JSON.stringify({ v: 2, activos: v.activos || {}, inactivos: v.inactivos || {} })) } catch {} }
const DISP_ACTIVA = d => { const x = String(d ?? '').toUpperCase().trim(); return !x || x === 'ACTIVO' || x === 'SI' || x === 'TRUE' || x === '1' }
// Se marca en todas las claves del dispositivo (la general y la de cada empleada)
function marcarArticuloVisto(art, activo = DISP_ACTIVA(art.disponibilidad)) {
  if (!art?.id) return
  for (const k of clavesDe(CLAVE_PRECIOS_VISTOS)) {
    const persona = k.includes('::') ? k.split('::')[1] : ''
    const v = leerArticulosVistos(persona)
    if (!v) continue
    const p = parseMonto(art.precioUnitario || '0')
    const anterior = v.activos[art.id] || v.inactivos[art.id] || {}
    const dato = { p: art.precioUnitario != null ? p : anterior.p || 0, n: art.nombre || anterior.n || '' }
    delete v.activos[art.id]; delete v.inactivos[art.id]
    ;(activo ? v.activos : v.inactivos)[art.id] = dato
    guardarArticulosVistos(v, persona)
  }
}

export async function agregarArticulo(art, empleado = '') {
  const data = await sheetsGet('ARTICULOS!A:A')
  const rows = data.values || []
  let lastTBRow = 1
  rows.forEach((r, i) => { if (r[0]&&String(r[0]).trim().startsWith('TB')) lastTBRow=i+1 })
  const nextRow = lastTBRow+1
  const row = filaArticulo(art)
  if (art.grupo) await asegurarColumnaGrupo()
  let fila = nextRow
  try { await sheetsUpdate(`ARTICULOS!A${nextRow}:${row.length > 11 ? 'L' : 'K'}${nextRow}`, [row]) }
  catch (e) { await sheetsAppend('ARTICULOS!A1', [row]); fila = null }
  if (fila) await guardarTipoManual(fila, art)
  marcarArticuloVisto(art)
  await registrarLog({ accion:'ARTICULO_CREADO', detalle:`${art.id} · ${art.nombre} · $${art.precioUnitario}`, idReferencia:art.id, empleado, resultado:'OK' })
  await historicoSeguro(() => registrarAltaEnHistorico(art, empleado), art.id, empleado)
}

export async function editarArticulo(rowNum, art, empleado = '') {
  // Valores que había en la planilla justo antes del cambio (para el histórico)
  let anterior = null
  try {
    const [prev, enc] = await Promise.all([sheetsGet(`ARTICULOS!${rowNum}:${rowNum}`), sheetsGet('ARTICULOS!1:1')])
    const r = (prev.values || [])[0] || []
    const iOrigen = ((enc.values || [])[0] || []).findIndex(h => String(h || '').trim().toUpperCase() === 'ORIGEN DEL COSTO')
    if (r[0] === art.id) anterior = { precio: r[6], costo: r[7], origenCosto: iOrigen === 15 ? String(r[15] || '') : '' }
  } catch (e) { console.error(e) }
  const row = filaArticulo(art)
  if (art.grupo) await asegurarColumnaGrupo()
  await sheetsUpdate(`ARTICULOS!A${rowNum}:${row.length > 11 ? 'L' : 'K'}${rowNum}`, [row])
  await guardarTipoManual(rowNum, art)
  // Si tenía un costo estimado y se cargó otro a mano, deja de figurar como estimado
  if (anterior && esCostoEstimado(anterior.origenCosto) && parsePrecio(anterior.costo) !== parsePrecio(art.costoUnitario)) {
    try { await sheetsUpdate(`ARTICULOS!P${rowNum}`, [[`Costo cargado a mano ${getArgentinaDate().fecha} por ${empleado || 'Admin'}`]]) }
    catch (e) { console.warn('No se pudo actualizar el origen del costo', e) }
  }
  marcarArticuloVisto(art)
  await registrarLog({ accion:'ARTICULO_EDITADO', detalle:`${art.id} · ${art.nombre} · $${art.precioUnitario}`, idReferencia:art.id, empleado, resultado:'OK' })
  if (anterior) {
    await historicoSeguro(() => registrarCambioPrecioCosto({
      id: art.id, nombre: art.nombre,
      precioAnterior: anterior.precio, costoAnterior: anterior.costo,
      precioNuevo: art.precioUnitario, costoNuevo: art.costoUnitario, quien: empleado,
    }), art.id, empleado)
  }
}

export async function toggleDisponibilidad(rowNum, artId, nuevaDisp, empleado = '', art = null) {
  await sheetsUpdate(`ARTICULOS!E${rowNum}`, [[nuevaDisp]])
  marcarArticuloVisto({ ...(art || {}), id: artId, precioUnitario: art?.precioUnitario }, DISP_ACTIVA(nuevaDisp))
  await registrarLog({ accion:'ARTICULO_DISPONIBILIDAD', detalle:`${artId} → ${nuevaDisp}`, idReferencia:artId, empleado, resultado:'OK' })
}

// INGRESOS · L: MODIFICADO (fecha y hora en que se cargó o anuló desde la app).
// Los ingresos viejos no lo tienen: se usa la fecha y hora de la fila (o la del ID si es posterior).
let _encabezadoModifIngresosOk = false
async function asegurarModificadoIngresos() {
  if (_encabezadoModifIngresosOk) return
  try {
    const h = await sheetsGet('INGRESOS!L1')
    if (!String((h.values || [])[0]?.[0] || '').trim()) await sheetsUpdate('INGRESOS!L1', [['MODIFICADO']])
    _encabezadoModifIngresosOk = true
  } catch (e) { console.warn('No se pudo verificar la columna MODIFICADO de INGRESOS', e) }
}
function msModificadoIngreso(modificado, id, fecha, hora) {
  const m = String(modificado || '').replace(/^'/, '').trim()
  if (m) { const ms = fechaHoraAMsAR(m.split(' ')[0], m.split(' ')[1] || ''); if (ms) return ms }
  const deFila = fechaHoraAMsAR(fecha, hora)
  const x = String(id || '').match(/^I(\d{2})(\d{2})(\d{2})-/)
  const deId = x ? fechaHoraAMsAR(`${Number(x[3])}/${Number(x[2])}/${2000 + Number(x[1])}`, hora) : 0
  return Math.max(deFila, deId)
}

export async function getIngresos({ unificar = false } = {}) {
  // Costo unitario y total (G:H) se leen sin formato: si la columna quedó con formato de fecha, la
  // celda muestra "21/1/1915" en vez de 5.500 (pasó en nov 2026 con el costo unitario)
  const [data, montos] = await Promise.all([sheetsGet('INGRESOS!A2:N'), sheetsGet('INGRESOS!G2:H', { sinFormato: true }).catch(() => null), unificar ? asegurarAlias() : null])
  const rows = (data.values || []).map((r, i) => {
    const m = montos?.values?.[i]
    if (!m) return r
    const x = r.slice(); x[6] = m[0] ?? r[6]; x[7] = m[1] ?? r[7]; return x
  })
  return rows.map((r, idx) => [r, idx]).filter(([r]) => r[0]).map(([r, idx]) => ({
    rowNum:idx+2, idIngreso:r[0]||'', fecha:r[1]||'', hora:r[2]||'',
    articuloId: unificar ? idCanonico(r[3]||'') : r[3]||'', articuloNombre:r[4]||'', cantidad:Number(r[5])||0,
    costoUnitario:parsePrecio(r[6]), costoTotal:parsePrecio(r[7]),
    proveedor:r[8]||'', empleado:r[9]||'', anulado:r[10]==='TRUE'||r[10]===true,
    modificado: String(r[11] || '').replace(/^'/, ''), modificadoMs: msModificadoIngreso(r[11], r[0], r[1], r[2]),
    compra: String(r[12] || '').trim(), comprobante: String(r[13] || '').replace(/^'/, '').trim(),
  }))
}

export async function registrarIngreso({ articuloId, articuloNombre, cantidad, costoUnitario, proveedor, empleado }) {
  const dt = getArgentinaDate()
  const data = await sheetsGet('INGRESOS!A2:A')
  const rows = data.values || []
  const prefix = `I${String(dt.raw.getFullYear()).slice(2)}${String(dt.raw.getMonth()+1).padStart(2,'0')}${String(dt.raw.getDate()).padStart(2,'0')}`
  const hoy = rows.filter(r => r[0]?.startsWith(prefix))
  const idIngreso = `${prefix}-${String(hoy.length+1).padStart(3,'0')}`
  const costoTotal = cantidad * (Number(costoUnitario)||0)
  await asegurarModificadoIngresos()
  const row = [idIngreso,`'${dt.fecha}`,`'${dt.hora}`,articuloId,articuloNombre,cantidad,costoUnitario||0,costoTotal,proveedor||'',empleado||'',false,ahoraModificado()]
  await sheetsAppend('INGRESOS!A1', [row])
  await registrarLog({ accion:'INGRESO_REGISTRADO', detalle:`${articuloId} · ${articuloNombre} · x${cantidad}`, idReferencia:idIngreso, empleado, resultado:'OK' })
  return idIngreso
}

export async function anularIngreso(rowNum, idIngreso, empleado = '') {
  await asegurarModificadoIngresos()
  await sheetsUpdate(`INGRESOS!K${rowNum}:L${rowNum}`, [['TRUE', ahoraModificado()]])
  await registrarLog({ accion:'INGRESO_ANULADO', detalle:`Ingreso ${idIngreso} anulado`, idReferencia:idIngreso, empleado, resultado:'OK' })
}

// ── Prendas por talle (ver src/lib/talles.js) ────────────────────────────────
// Crea los talles de un modelo como artículos nuevos (TB01143-S, TB01143-M…), con el precio, el
// costo, la foto y el tipo del modelo, y el mismo GRUPO (si el modelo no tenía, el grupo pasa a ser
// su nombre: así en Rotación por grupo se ven juntos). Se escriben todos de una vez.
export async function crearTalles(padre, talles, empleado = '') {
  if (!padre?.rowNum || !padre.id || esVariante(padre.id)) throw new Error('Elegí el modelo (no un talle)')
  const data = await sheetsGet('ARTICULOS!A:A')
  const rows = data.values || []
  const ids = new Set(rows.map(r => String(r[0] || '').trim()))
  const prev = await sheetsGet(`ARTICULOS!A${padre.rowNum}`)
  if (String((prev.values || [])[0]?.[0] || '').trim() !== padre.id) throw new Error('La planilla cambió: recargá Arts. y probá de nuevo')
  const grupo = String(padre.grupo || '').trim() || String(padre.nombre || '').trim()
  const arts = talles.map(t => ({
    id: idVariante(padre.id, t), nombre: nombreVariante(padre.nombre, t), stockInicial: '0', info: '', disponibilidad: 'ACTIVO',
    foto: padre.foto || '', precioUnitario: padre.precioUnitario, costoUnitario: padre.costoUnitario,
    cantidadReponer: '0', stockCierre: '0', stockActual: '0', grupo,
  })).filter(a => !ids.has(a.id))
  if (!arts.length) return []
  await asegurarColumnaGrupo()
  if (!String(padre.grupo || '').trim()) await sheetsUpdate(`ARTICULOS!L${padre.rowNum}`, [[grupo]])
  let ultima = 1
  rows.forEach((r, i) => { if (String(r[0] || '').trim().startsWith('TB')) ultima = i + 1 })
  const desde = ultima + 1, hasta = ultima + arts.length
  await asegurarFilas('ARTICULOS', hasta + 1)
  await sheetsUpdate(`ARTICULOS!A${desde}:L${hasta}`, arts.map(filaArticulo))
  if (padre.tipoManual) { try { await sheetsUpdate(`ARTICULOS!O${desde}:O${hasta}`, arts.map(() => [padre.tipoManual])) } catch (e) { console.warn(e) } }
  arts.forEach(a => marcarArticuloVisto(a))
  await registrarLog({ accion: 'TALLES_CREADOS', detalle: `${padre.id} · ${arts.map(a => talleDe(a.id)).join(', ')}`, idReferencia: padre.id, empleado, resultado: 'OK' })
  await historicoSeguro(async () => {
    await asegurarFormatoHistorico()
    const fila = await proximaFilaHist()
    await asegurarFilas(HOJA_HIST, fila + arts.length + 1)
    const f = fechaHoraHist()
    await sheetsUpdate(`${HOJA_HIST}!A${fila}:H${fila + arts.length - 1}`, arts.map(a => [a.id, a.nombre, f, '', parsePrecio(a.precioUnitario), parsePrecio(a.costoUnitario), '', '']))
  }, padre.id, empleado)
  return arts
}

// Conteo por talle: un conteo de cada talle que se contó y, si el modelo todavía tenía stock propio
// (de antes de separarlo), un conteo en 0 del modelo marcado "Pasado a talles": esas unidades ahora
// están en los talles, no se perdieron (no se anota diferencia ni valor).
// conteos: [{ art, cantidad }]
export async function contarTalles(padre, conteos, empleado = '') {
  const lista = conteos.filter(c => c.art && c.cantidad !== '' && c.cantidad != null && Number.isFinite(Number(c.cantidad)))
  if (!lista.length) return { guardados: 0 }
  await asegurarHojaMovimientos()
  const datos = await getDatosStock()
  const dt = getArgentinaDate()
  const usados = [...datos.movimientos]
  const nuevoId = () => { const id = nuevoIdMovimiento(dt, usados); usados.push({ id }); return id }
  const filas = []
  const stockDe = arts => calcularStockDesdeDatos(arts, datos)
  for (const { art, cantidad } of lista) {
    const contado = Math.max(0, Math.round(Number(cantidad)))
    const inicial = !datos.movimientos.some(m => !m.anulado && m.tipo === 'CONTEO' && m.articuloId === art.id)
    const esperado = inicial ? '' : stockDe([art])[art.id].stock
    const dif = inicial ? '' : contado - esperado
    const costo = parsePrecio(art.costoUnitario)
    filas.push([nuevoId(), `'${dt.fecha}`, `'${dt.hora}`, 'CONTEO', art.id, art.nombre, contado, esperado, dif, costo, inicial ? '' : Math.round(dif * costo), '', empleado, 'FALSE', inicial ? 'Conteo inicial por talle' : 'Conteo por talle'])
  }
  const stPadre = stockDe([padre])[padre.id]?.stock || 0
  if (stPadre !== 0) filas.push([nuevoId(), `'${dt.fecha}`, `'${dt.hora}`, 'CONTEO', padre.id, padre.nombre, 0, '', '', parsePrecio(padre.costoUnitario), '', '', empleado, 'FALSE', `Pasado a talles (tenía ${stPadre} u. sin talle)`])
  await sheetsAppend(`${HOJA_MOV}!A1`, filas)
  await registrarLog({ accion: 'STOCK_CONTEO_TALLES', detalle: `${padre.id} · ${lista.map(c => `${talleDe(c.art.id)}:${Math.round(Number(c.cantidad))}`).join(' ')}${stPadre ? ` · modelo ${stPadre} → 0` : ''}`, idReferencia: padre.id, empleado, resultado: 'OK' })
  return { guardados: lista.length, padreEnCero: stPadre !== 0 ? stPadre : 0 }
}

// Al editar el modelo, sus talles copian el nombre (con su talle), la foto, el precio, el costo y el
// grupo. El cambio de precio o costo de cada talle queda en el histórico, como cualquier artículo.
export async function actualizarTallesDesdeModelo(padre, variantes, empleado = '') {
  if (!variantes?.length) return 0
  const cambios = []
  for (const v of variantes) {
    if (!v.rowNum) continue
    const t = talleDe(v.id)
    cambios.push({ range: `ARTICULOS!B${v.rowNum}`, values: [[nombreVariante(padre.nombre, t)]] })
    cambios.push({ range: `ARTICULOS!F${v.rowNum}:H${v.rowNum}`, values: [[padre.foto || '', parseMonto(padre.precioUnitario), parseMonto(padre.costoUnitario)]] })
    if (padre.grupo !== undefined) cambios.push({ range: `ARTICULOS!L${v.rowNum}`, values: [[String(padre.grupo || '').trim()]] })
    // Si el modelo pasa a INACTIVO (o vuelve a ACTIVO), sus talles también
    if (padre.disponibilidad && String(padre.disponibilidad).toUpperCase() !== String(v.disponibilidad || '').toUpperCase()) cambios.push({ range: `ARTICULOS!E${v.rowNum}`, values: [[String(padre.disponibilidad).toUpperCase()]] })
  }
  await sheetsBatchUpdate(cambios)
  for (const v of variantes) {
    marcarArticuloVisto({ ...v, nombre: nombreVariante(padre.nombre, talleDe(v.id)), precioUnitario: padre.precioUnitario })
    await historicoSeguro(() => registrarCambioPrecioCosto({ id: v.id, nombre: nombreVariante(padre.nombre, talleDe(v.id)), precioAnterior: v.precioUnitario, costoAnterior: v.costoUnitario, precioNuevo: padre.precioUnitario, costoNuevo: padre.costoUnitario, quien: empleado }), v.id, empleado)
  }
  await registrarLog({ accion: 'TALLES_ACTUALIZADOS', detalle: `${padre.id} → ${variantes.length} talles · $${padre.precioUnitario}`, idReferencia: padre.id, empleado, resultado: 'OK' })
  return variantes.length
}

// ── Stock: conteos, bajas y cálculo ──────────────────────────────────────────
// El último CONTEO de cada artículo es su punto de partida (con fecha y hora). Desde ahí:
//   stock = contado + ingresos posteriores − ventas posteriores − bajas posteriores
// Si el artículo nunca se contó: STOCK INICIAL (ARTICULOS) + todos los ingresos − todas las ventas − bajas,
// y se marca como "sin contar" (no confiable).
// Hoja MOVIMIENTOS STOCK:
//   A:ID  B:FECHA  C:HORA  D:TIPO (CONTEO/BAJA)  E:ID ARTICULO  F:NOMBRE  G:CANTIDAD (contada, o unidades dadas de baja)
//   H:STOCK ESPERADO  I:DIFERENCIA  J:COSTO UNITARIO  K:VALOR DIFERENCIA  L:MOTIVO  M:EMPLEADO  N:ANULADO  O:NOTAS
const HOJA_MOV = 'MOVIMIENTOS STOCK'
const ENCABEZADOS_MOV = ['ID', 'FECHA', 'HORA', 'TIPO', 'ID ARTICULO', 'NOMBRE', 'CANTIDAD', 'STOCK ESPERADO', 'DIFERENCIA', 'COSTO UNITARIO', 'VALOR DIFERENCIA', 'MOTIVO', 'EMPLEADO', 'ANULADO', 'NOTAS']
let _hojaMovLista = false

// Frecuencia de conteo según la clase del artículo (ventas de los últimos 90 días, en $):
// A = el 80% de la facturación · B = el 15% siguiente · C = el resto (incluye lo que no se vendió)
export const FRECUENCIA_CONTEO = { A: 14, B: 30, C: 90 }
export const ARTICULOS_POR_DIA = 15
export const MOTIVOS_BAJA = ['Rotura / daño', 'Faltante / robo', 'Uso interno', 'Regalo / canje', 'Otro']

// "5/10/2026" + "14:32:10" → ms (hora de Argentina). También acepta "2026-10-05".
export function fechaHoraAMsAR(fecha, hora) {
  const f = String(fecha || '').trim().replace(/^'/, '')
  let d, m, a
  if (/^\d{4}-\d{1,2}-\d{1,2}/.test(f)) { [a, m, d] = f.slice(0, 10).split('-').map(Number) }
  else { [d, m, a] = f.split(' ')[0].split('/').map(Number) }
  if (!d || !m || !a) return 0
  const hh = String(hora || '').trim() || (f.includes(' ') ? f.split(' ')[1] : '')
  const [h = 0, mi = 0, se = 0] = String(hh || '0:0:0').split(':').map(n => Number(n) || 0)
  return Date.UTC(a, m - 1, d, h + 3, mi, se) // UTC-3
}

async function asegurarHojaMovimientos() {
  if (_hojaMovLista) return
  const token = await getAccessToken()
  const metaRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?fields=sheets.properties.title`, { headers: { Authorization: `Bearer ${token}` } })
  if (!metaRes.ok) throw new Error(`Sheets META error: ${metaRes.status}`)
  const meta = await metaRes.json()
  if (!(meta.sheets || []).some(s => s.properties?.title === HOJA_MOV)) {
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}:batchUpdate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: [{ addSheet: { properties: { title: HOJA_MOV } } }] }),
    })
    if (!res.ok) throw new Error(`Sheets ADD SHEET error: ${res.status}`)
    await sheetsUpdate(`${HOJA_MOV}!A1:O1`, [ENCABEZADOS_MOV])
  }
  _hojaMovLista = true
}

function mapMovimiento(r) {
  return {
    id: r[0] || '', fecha: r[1] || '', hora: r[2] || '', tipo: String(r[3] || '').toUpperCase(),
    articuloId: r[4] || '', nombre: r[5] || '', cantidad: Number(r[6]) || 0,
    esperado: r[7] === '' || r[7] == null ? null : Number(r[7]) || 0,
    diferencia: Number(r[8]) || 0, costoUnitario: parsePrecio(r[9]), valorDiferencia: Number(String(r[10] || '0').replace(/[$\s.]/g, '').replace(',', '.')) || 0,
    motivo: r[11] || '', empleado: r[12] || '', anulado: r[13] === 'TRUE' || r[13] === true, notas: r[14] || '',
    ms: fechaHoraAMsAR(r[1], r[2]),
  }
}

async function getMovimientosRows() {
  try { const d = await sheetsGet(`${HOJA_MOV}!A2:O`); return (d.values || []).filter(r => r[0]).map(mapMovimiento) }
  catch (e) { if (String(e.message).includes('400')) return []; throw e }
}

// Lee todo lo necesario para calcular stock (ventas, ingresos y movimientos)
export async function getDatosStock() {
  const [dvFilas, di, movs] = await Promise.all([leerDetalle(), sheetsGet('INGRESOS!A2:L'), getMovimientosRows()])
  const ventas = dvFilas.filter(r => r[0] && r[6] && r[20] !== 'TRUE')
    .map(r => ({ id: r[6], cant: Number(r[9]) || 0, ms: fechaHoraAMsAR(r[2], r[3]), total: parsePrecio(r[18]) || parsePrecio(r[11]) }))
  const ingresos = (di.values || []).filter(r => r[0] && r[3] && r[10] !== 'TRUE')
    .map(r => ({ id: r[3], cant: Number(r[5]) || 0, ms: fechaHoraAMsAR(r[1], r[2]) }))
  return { ventas, ingresos, movimientos: movs }
}

// Días con stock de cada artículo en los últimos 30/90 días (ver src/lib/diasConStock.js)
let _diasCache = null   // { ms, clave, valor }: se recalcula cada 10 minutos o si cambia el stock
export async function getDiasConStock(articulos, stockMap, hoy) {
  const clave = `${hoy}|${articulos.length}|${Object.values(stockMap).reduce((s, x) => s + (Number(x) || 0), 0)}`
  if (_diasCache && _diasCache.clave === clave && Date.now() - _diasCache.ms < 10 * 60000) return _diasCache.valor
  await asegurarAlias()
  const { calcularDiasConStock } = await import('../lib/diasConStock.js')
  const datos = await getDatosStock()
  const arts = [...articulos, ...Object.keys(_alias).map(id => ({ id, stockInicial: _alias[id].stockInicial }))]
  const valor = calcularDiasConStock({ datos, articulos: arts, canon: idCanonico, stockMap, hoy })
  _diasCache = { ms: Date.now(), clave, valor }
  return valor
}

// Cálculo puro (sin leer la planilla): devuelve { [id]: { stock, contado, ultimoConteoMs, ultimoConteo } }
// Con artículos unificados: hasta que se cuenta el que queda (después de unificar), su stock es el
// suyo más el que tenían los unificados. Cuando se lo cuenta, el conteo ya incluye todo.
export function calcularStockDesdeDatos(articulos, datos) {
  const ids = new Set(articulos.map(a => a.id))
  const viejos = Object.keys(_alias).filter(k => ids.has(idCanonico(k)) && !ids.has(k))
  const out = calcularStockCrudo(viejos.length ? [...articulos, ...viejos.map(id => ({ id, stockInicial: _alias[id].stockInicial }))] : articulos, datos)
  for (const v of Object.keys(_alias)) {
    const c = idCanonico(v)
    if (!out[c] || !out[v] || c === v) continue
    // Un conteo del que queda posterior a la unificación ya incluye las unidades del viejo
    const msUnif = Math.max(...Object.keys(_alias).filter(k => idCanonico(k) === c).map(k => _alias[k].ms || 0))
    if (!(out[c].ultimoConteoMs > msUnif)) out[c].stock += out[v].stock
  }
  viejos.forEach(id => { delete out[id] })
  return out
}
function calcularStockCrudo(articulos, { ventas, ingresos, movimientos }) {
  const ultimoConteo = {}
  movimientos.forEach(m => {
    if (m.anulado || m.tipo !== 'CONTEO') return
    const u = ultimoConteo[m.articuloId]
    if (!u || m.ms >= u.ms) ultimoConteo[m.articuloId] = m
  })
  const out = {}
  articulos.forEach(a => { out[a.id] = { stock: 0, contado: false, ultimoConteoMs: 0, ultimoConteo: null, base: Number(a.stockInicial) || 0 } })
  Object.entries(out).forEach(([id, o]) => { const c = ultimoConteo[id]; if (c) { o.contado = true; o.ultimoConteoMs = c.ms; o.ultimoConteo = c; o.base = c.cantidad } })
  const desde = id => out[id]?.ultimoConteoMs || -Infinity
  ingresos.forEach(x => { const o = out[x.id]; if (o && x.ms > desde(x.id)) o.base += x.cant })
  ventas.forEach(x => { const o = out[x.id]; if (o && x.ms > desde(x.id)) o.base -= x.cant })
  movimientos.forEach(m => { const o = out[m.articuloId]; if (o && !m.anulado && m.tipo === 'BAJA' && m.ms > desde(m.articuloId)) o.base -= m.cantidad })
  Object.values(out).forEach(o => { o.stock = o.base; delete o.base })
  return out
}

// Desglose del stock de un artículo: de dónde sale el número (para "¿De dónde sale este número?").
// Punto de partida: el último conteo (o el stock inicial); después, cada ingreso, venta, cambio y baja
// posteriores. Si tiene artículos unificados, suma lo de ellos como en el cálculo normal.
export async function desgloseStock(art) {
  await asegurarAlias()
  const [dvFilas, di, movs] = await Promise.all([leerDetalle(), sheetsGet('INGRESOS!A2:L'), getMovimientosRows()])
  const id = art.id
  const conteos = movs.filter(m => !m.anulado && m.tipo === 'CONTEO' && m.articuloId === id).sort((a, b) => a.ms - b.ms)
  const conteo = conteos[conteos.length - 1] || null
  const desde = conteo ? conteo.ms : -Infinity
  const eventos = []
  ;dvFilas.forEach(r => {
    if (!r[0] || r[6] !== id || r[20] === 'TRUE') return
    const ms = fechaHoraAMsAR(r[2], r[3]); if (!(ms > desde)) return
    const cant = Number(r[9]) || 0
    eventos.push({ tipo: cant < 0 ? 'DEVOLUCION' : 'VENTA', ms, fecha: String(r[2]).replace(/^'/, ''), hora: String(r[3]).replace(/^'/, ''), cant: -cant, ref: r[1], quien: r[14] || '' })
  })
  // Ingresos con fecha anterior al conteo pero cargados (o corregidos) después: no se suman, porque se
  // supone que ya estaban contados. Casi siempre es una fecha mal puesta (la de la factura en vez de la
  // del día que llegó): se avisan para revisarlos.
  const ignorados = []
  ;(di.values || []).forEach(r => {
    if (!r[0] || r[3] !== id || String(r[10]).toUpperCase() === 'TRUE') return
    const ms = fechaHoraAMsAR(r[1], r[2])
    if (!(ms > desde)) {
      const mod = String(r[11] || '').replace(/^'/, '').trim(), [fm, hm] = mod.split(' ')
      const msMod = mod ? fechaHoraAMsAR(fm, hm || '00:00') : 0
      if (conteo && msMod > conteo.ms) ignorados.push({ fecha: String(r[1]).replace(/^'/, ''), cant: Number(r[5]) || 0, ref: r[0], proveedor: r[8] || '', cargado: mod })
      return
    }
    eventos.push({ tipo: 'INGRESO', ms, fecha: String(r[1]).replace(/^'/, ''), hora: String(r[2]).replace(/^'/, ''), cant: Number(r[5]) || 0, ref: r[0], quien: r[9] || '', detalle: r[8] || '' })
  })
  movs.forEach(m => {
    if (m.anulado || m.tipo !== 'BAJA' || m.articuloId !== id || !(m.ms > desde)) return
    eventos.push({ tipo: 'BAJA', ms: m.ms, fecha: m.fecha, hora: m.hora, cant: -m.cantidad, ref: m.id, quien: m.empleado, detalle: m.motivo })
  })
  eventos.sort((a, b) => a.ms - b.ms)
  const base = conteo ? conteo.cantidad : Number(art.stockInicial) || 0
  let saldo = base
  eventos.forEach(e => { saldo += e.cant; e.saldo = saldo })
  // Unificados: suman su stock hasta que se cuenta el que queda (después de unificar)
  const unificados = []
  const viejos = unificadosEn(id)
  if (viejos.length) {
    const full = await getDatosStock()
    const msUnif = Math.max(...viejos.map(k => _alias[k].ms || 0))
    if (!(conteo && conteo.ms > msUnif)) {
      viejos.forEach(v => {
        const st = calcularStockDesdeDatos([{ id: v, stockInicial: _alias[v].stockInicial }], full)[v]?.stock || 0
        unificados.push({ id: v, stock: st }); saldo += st
      })
    }
  }
  return {
    base: conteo ? { tipo: 'CONTEO', cant: conteo.cantidad, fecha: conteo.fecha, hora: conteo.hora, quien: conteo.empleado, notas: conteo.notas } : { tipo: 'INICIAL', cant: base },
    eventos, unificados, total: saldo,
    conteosAnteriores: conteos.length - (conteo ? 1 : 0),
    ignorados,
  }
}

// Último conteo de cada artículo: { id: { ms, fecha, hora, cantidad, empleado } } (para avisar en Pagos si
// una mercadería se carga con fecha de ingreso anterior al conteo: no sumaría al stock)
export async function ultimosConteos() {
  const movs = await getMovimientosRows()
  const u = {}
  for (const m of movs) if (!m.anulado && m.tipo === 'CONTEO' && (!u[m.articuloId] || m.ms > u[m.articuloId].ms)) u[m.articuloId] = { ms: m.ms, fecha: m.fecha, hora: m.hora, cantidad: m.cantidad, empleado: m.empleado }
  return u
}

// Clase A/B/C por facturación de los últimos 90 días
export function calcularClasesABC(articulos, ventas, ahoraMs = Date.now()) {
  const desde = ahoraMs - 90 * 86400000
  const fact = {}
  ventas.forEach(v => { if (v.ms >= desde) fact[v.id] = (fact[v.id] || 0) + v.total })
  const ids = articulos.map(a => a.id).sort((x, y) => (fact[y] || 0) - (fact[x] || 0))
  const total = ids.reduce((s, id) => s + (fact[id] || 0), 0)
  const clase = {}
  let acum = 0
  ids.forEach(id => {
    const f = fact[id] || 0
    if (f <= 0 || total <= 0) { clase[id] = 'C'; return }
    acum += f
    clase[id] = acum - f < 0.8 * total ? 'A' : acum - f < 0.95 * total ? 'B' : 'C'
  })
  return clase
}

// Lista de conteo del día: los más atrasados según su frecuencia. Estable durante el día:
// se calcula con los conteos de ANTES de hoy, y los contados hoy aparecen como hechos.
// tandasExtra: tandas adicionales pedidas a mano (días tranquilos). Suman los artículos que siguen
// en prioridad, aunque todavía no les toque (los que están más cerca de vencer van primero).
export function armarListaConteoDelDia(articulos, estadoStock, clases, ahoraMs = Date.now(), cantidad = ARTICULOS_POR_DIA, tandasExtra = 0) {
  const hoyAR = new Date(ahoraMs - 3 * 3600000); hoyAR.setUTCHours(0, 0, 0, 0)
  const inicioHoy = hoyAR.getTime() + 3 * 3600000
  const prioridad = a => {
    const e = estadoStock[a.id] || {}
    const ultimoAntesDeHoy = e.ultimoConteoMs && e.ultimoConteoMs < inicioHoy ? e.ultimoConteoMs : (e.ultimoConteoAnteriorMs || 0)
    // Stock negativo suma prioridad, pero se mira el de ANTES de hoy: si no, al contarlo cambia la lista
    const negativo = (e.stockAntesDeHoy ?? e.stock) < 0
    if (!ultimoAntesDeHoy) return 1e6 + (negativo ? 1 : 0)
    const dias = (inicioHoy - ultimoAntesDeHoy) / 86400000
    return dias / FRECUENCIA_CONTEO[clases[a.id] || 'C'] + (negativo ? 0.5 : 0)
  }
  // Un modelo separado por talle no se cuenta: se cuentan sus talles
  const padres = new Set(articulos.filter(a => esVariante(a.id)).map(a => padreDe(a.id)))
  const todos = articulos.filter(a => !padres.has(a.id)).map(a => ({ a, p: prioridad(a) }))
  todos.sort((x, y) => y.p - x.p || x.a.nombre.localeCompare(y.a.nombre))
  const base = Math.min(cantidad, todos.filter(x => x.p >= 1).length)
  return todos.slice(0, base + tandasExtra * cantidad).map((x, i) => ({ ...x.a, contadoHoy: (estadoStock[x.a.id]?.ultimoConteoMs || 0) >= inicioHoy, tandaExtra: i >= base }))
}

// Estado completo para la solapa Conteo
export async function getEstadoStock(articulos) {
  const datos = await getDatosStock()
  const estado = calcularStockDesdeDatos(articulos, datos)
  // Para que la lista del día no cambie al contar ni al vender: guardamos el conteo anterior al de hoy,
  // el stock como estaba al empezar el día y las clases calculadas hasta ayer.
  const hoy0 = new Date(Date.now() - 3 * 3600000); hoy0.setUTCHours(0, 0, 0, 0)
  const inicioDia = hoy0.getTime() + 3 * 3600000
  const antes = x => x.ms < inicioDia
  const estadoInicioDia = calcularStockDesdeDatos(articulos, { ventas: datos.ventas.filter(antes), ingresos: datos.ingresos.filter(antes), movimientos: datos.movimientos.filter(antes) })
  Object.entries(estadoInicioDia).forEach(([id, e]) => { if (estado[id]) estado[id].stockAntesDeHoy = e.stock })
  const conteosPorArt = {}
  datos.movimientos.forEach(m => { if (!m.anulado && m.tipo === 'CONTEO') (conteosPorArt[m.articuloId] ||= []).push(m.ms) })
  Object.entries(conteosPorArt).forEach(([id, lista]) => {
    if (!estado[id]) return
    lista.sort((x, y) => x - y)
    const hoyAR = new Date(Date.now() - 3 * 3600000); hoyAR.setUTCHours(0, 0, 0, 0)
    const inicioHoy = hoyAR.getTime() + 3 * 3600000
    estado[id].ultimoConteoAnteriorMs = [...lista].reverse().find(ms => ms < inicioHoy) || 0
  })
  const clases = calcularClasesABC(articulos, datos.ventas.filter(antes), inicioDia)
  return { estado, clases, movimientos: datos.movimientos }
}

function nuevoIdMovimiento(dt, rows) {
  const prefix = `M${String(dt.raw.getFullYear()).slice(2)}${String(dt.raw.getMonth()+1).padStart(2,'0')}${String(dt.raw.getDate()).padStart(2,'0')}`
  const ids = new Set(rows.map(r => r.id).filter(id => id.startsWith(prefix)))
  let seq = ids.size + 1
  while (ids.has(`${prefix}-${String(seq).padStart(3,'0')}`)) seq++
  return `${prefix}-${String(seq).padStart(3,'0')}`
}

// Conteo de un artículo. Calcula el stock esperado con los datos frescos de la planilla.
// Si no coincide y todavía no se recontó, NO guarda: devuelve { necesitaRecuento: true } para pedir
// que se cuente de nuevo. El segundo conteo se guarda siempre (con el primero en NOTAS).
export async function registrarConteo({ articulo, cantidad, empleado = '', primerConteo = null }) {
  const contado = Math.max(0, Math.round(Number(cantidad) || 0))
  await asegurarHojaMovimientos()
  const datos = await getDatosStock()
  // Primer conteo del artículo: no hay contra qué comparar (el stock "esperado" sale de la cuenta vieja,
  // que no es confiable), así que se guarda directo como punto de partida, sin pedir recuento ni marcar diferencia.
  const esInicial = !datos.movimientos.some(m => !m.anulado && m.tipo === 'CONTEO' && m.articuloId === articulo.id)
  const esperado = esInicial ? '' : calcularStockDesdeDatos([articulo], datos)[articulo.id].stock
  const diferencia = esInicial ? 0 : contado - esperado
  if (diferencia !== 0 && primerConteo == null) return { necesitaRecuento: true, guardado: false }
  const dt = getArgentinaDate()
  const id = nuevoIdMovimiento(dt, datos.movimientos)
  const costo = Number(articulo.costoUnitario) || 0
  const notas = esInicial ? 'Conteo inicial (punto de partida)' : primerConteo != null ? `Recontado (1er conteo: ${primerConteo})` : ''
  await sheetsAppend(`${HOJA_MOV}!A1`, [[id, `'${dt.fecha}`, `'${dt.hora}`, 'CONTEO', articulo.id, articulo.nombre, contado, esperado, esInicial ? '' : diferencia, costo, esInicial ? '' : Math.round(diferencia * costo), '', empleado, 'FALSE', notas]])
  await registrarLog({ accion: 'STOCK_CONTEO', detalle: esInicial ? `${articulo.id} · conteo inicial ${contado}` : `${articulo.id} · contado ${contado} · esperado ${esperado} · dif ${diferencia}`, idReferencia: id, empleado, resultado: 'OK' })
  return { guardado: true, id, esperado, diferencia, inicial: esInicial }
}

export async function registrarBaja({ articulo, cantidad, motivo, detalle = '', empleado = '' }) {
  const unidades = Math.max(1, Math.round(Number(cantidad) || 0))
  await asegurarHojaMovimientos()
  const movs = await getMovimientosRows()
  const dt = getArgentinaDate()
  const id = nuevoIdMovimiento(dt, movs)
  const costo = Number(articulo.costoUnitario) || 0
  await sheetsAppend(`${HOJA_MOV}!A1`, [[id, `'${dt.fecha}`, `'${dt.hora}`, 'BAJA', articulo.id, articulo.nombre, unidades, '', -unidades, costo, -Math.round(unidades * costo), motivo, empleado, 'FALSE', detalle]])
  await registrarLog({ accion: 'STOCK_BAJA', detalle: `${articulo.id} · ${unidades} u. · ${motivo}${detalle ? ` (${detalle})` : ''}`, idReferencia: id, empleado, resultado: 'OK' })
  return id
}

export async function anularMovimientoStock(id, empleado = '') {
  const data = await sheetsGet(`${HOJA_MOV}!A2:A`)
  const idx = (data.values || []).findIndex(r => r[0] === id)
  if (idx < 0) throw new Error('No se encontró el movimiento')
  await sheetsUpdate(`${HOJA_MOV}!N${idx + 2}`, [['TRUE']])
  await registrarLog({ accion: 'STOCK_MOVIMIENTO_ANULADO', detalle: `Movimiento ${id} anulado`, idReferencia: id, empleado, resultado: 'OK' })
}

export async function calcularStockActual(articuloId, stockInicial) {
  const datos = await getDatosStock()
  return calcularStockDesdeDatos([{ id: articuloId, stockInicial }], datos)[articuloId].stock
}

export async function calcularStockTodos(articulos) {
  const datos = await getDatosStock()
  const estado = calcularStockDesdeDatos(articulos, datos)
  return articulos.map(art => ({ ...art, stockActualCalculado: estado[art.id]?.stock ?? 0, stockContado: !!estado[art.id]?.contado, ultimoConteoMs: estado[art.id]?.ultimoConteoMs || 0 }))
}

// PAGOS · P: MODIFICADO (fecha y hora de la última vez que se creó, editó o anuló desde la app).
// Los pagos viejos no tienen el dato: se usa la fecha que lleva el ID (P261020-001 → 20/10/2026).
let _encabezadoModificadoOk = false
async function asegurarModificadoPagos() {
  if (_encabezadoModificadoOk) return
  try {
    const [h, x] = await Promise.all([sheetsGet('PAGOS!P1'), sheetsGet('PAGOS!X1')])
    if (!String((h.values || [])[0]?.[0] || '').trim()) await sheetsUpdate('PAGOS!P1', [['MODIFICADO']])
    if (!String((x.values || [])[0]?.[0] || '').trim()) await sheetsUpdate('PAGOS!X1', [['MODIFICADO POR']])
    _encabezadoModificadoOk = true
  } catch (e) { console.warn('No se pudo verificar la columna MODIFICADO de PAGOS', e) }
}
function ahoraModificado() { const dt = getArgentinaDate(); return `'${dt.fecha} ${dt.hora}` }
// PAGOS · X: MODIFICADO POR (quién hizo la última edición, pago, cobro, anulación o cierre de reporte desde la app).
// En los pagos recién cargados queda vacío: los cargó quien figura en EMPLEADO (N).
const modPor = (rowNum, quien) => ({ range: `PAGOS!X${rowNum}`, values: [[quien || '']] })
function msModificadoPago(modificado, idPago) {
  const m = String(modificado || '').replace(/^'/, '').trim()
  if (m) { const ms = fechaHoraAMsAR(m.split(' ')[0], m.split(' ')[1] || ''); if (ms) return ms }
  const x = String(idPago || '').match(/^P(\d{2})(\d{2})(\d{2})-(\d+)/)
  return x ? Date.UTC(2000 + Number(x[1]), Number(x[2]) - 1, Number(x[3]), 3) + Number(x[4]) : 0
}

// PAGOS · S: ETIQUETA (concepto del gasto, ver src/lib/etiquetasGastos.js) · T: CORRESPONDE A (mes "aaaa-mm")
let _columnasGastoOk = false
async function asegurarColumnasGasto() {
  if (_columnasGastoOk) return
  try {
    const v = ((await sheetsGet('PAGOS!S1:T1')).values || [])[0] || []
    if (!v[0] || !v[1]) await sheetsUpdate('PAGOS!S1:T1', [['ETIQUETA', 'CORRESPONDE A']])
    _columnasGastoOk = true
  } catch (e) { console.warn('No se pudieron crear las columnas de etiqueta de gastos', e) }
}
// Correcciones de gastos y de "a cobrar": por qué y quién (columna U "EDICIONES" de PAGOS, una línea
// por corrección separadas por " | ", y en APP_LOG como PAGO_CORREGIDO)
export const MOTIVOS_CORRECCION_PAGO = ['Monto mal cargado', 'Recargo por pago vencido', 'Artículo o cantidad equivocada', 'Fecha equivocada', 'Etiqueta o mes equivocado', 'Descripción', 'Otro']
let _columnaEdicionesOk = false
let _columnaCodProvOk = false
async function asegurarColumnaCodigoProveedor() {
  if (_columnaCodProvOk) return
  try {
    const v = ((await sheetsGet('PAGOS!V1')).values || [])[0] || []
    if (!v[0]) await sheetsUpdate('PAGOS!V1', [['CODIGO PROVEEDOR']])
    _columnaCodProvOk = true
  } catch (e) { console.warn('No se pudo crear la columna CODIGO PROVEEDOR de PAGOS', e) }
}
async function asegurarColumnaEdicionesPagos() {
  if (_columnaEdicionesOk) return
  try {
    const v = ((await sheetsGet('PAGOS!U1')).values || [])[0] || []
    if (!v[0]) await sheetsUpdate('PAGOS!U1', [['EDICIONES']])
    _columnaEdicionesOk = true
  } catch (e) { console.warn('No se pudo crear la columna EDICIONES de PAGOS', e) }
}
export async function anotarCorreccionPago(p, { motivo, detalle = '', editor = '', cambios = '' }) {
  if (!motivo || (motivo === 'Otro' && !String(detalle).trim())) throw new Error('FALTA_MOTIVO')
  await asegurarColumnaEdicionesPagos()
  const dt = getArgentinaDate()
  const linea = `${dt.fecha} ${dt.hora.slice(0, 5)} · ${editor || '?'} · ${motivo}${String(detalle).trim() ? `: ${String(detalle).trim()}` : ''}`
  const todas = [p.ediciones, linea].filter(Boolean).join(' | ')
  await sheetsUpdate(`PAGOS!U${p.rowNum}`, [[todas]])
  await registrarLog({ accion: 'PAGO_CORREGIDO', detalle: `${p.idPago} · ${motivo}${String(detalle).trim() ? ` (${String(detalle).trim()})` : ''}${cambios ? ` · ${cambios}` : ''}`.slice(0, 480), idReferencia: p.idPago, empleado: editor, resultado: 'OK' })
}

// "'2026-10", "2026-10" o la fecha en que Sheets lo haya convertido ("1/10/2026") → "2026-10"
function mesGasto(v) {
  const s = String(v || '').replace(/^'/, '').trim()
  if (/^\d{4}-\d{2}/.test(s)) return s.slice(0, 7)
  const p = s.split(' ')[0].split('/')
  return p.length >= 3 && p[2] ? `${p[2]}-${String(p[1]).padStart(2, '0')}` : ''
}
const columnasGasto = (tipo, etiqueta, correspondeA) => tipo !== 'MERCADERÍA' ? [etiqueta || '', correspondeA ? `'${correspondeA}` : ''] : ['', '']

// rapido: una sola lectura (para el aviso de pagos, que solo mira costo total, pagado y anulado)
export async function getPagos({ rapido = false } = {}) {
  // Cantidad, costo unitario y total (G:I) sin formato, por si alguna columna quedó con formato de fecha
  const [data, montos] = await Promise.all([sheetsGet('PAGOS!A2:X'), rapido ? null : sheetsGet('PAGOS!G2:I', { sinFormato: true }).catch(() => null)])
  const rows = (data.values || []).map((r, i) => {
    const m = montos?.values?.[i]
    if (!m) return r
    const x = r.slice(); x[6] = m[0] ?? r[6]; x[7] = m[1] ?? r[7]; x[8] = m[2] ?? r[8]; return x
  })
  return rows.map((r, idx) => [r, idx]).filter(([r]) => r[0]).map(([r, idx]) => ({
    rowNum:idx+2, idPago:r[0]||'', tipo:r[1]||'',
    fechaIngreso:r[2]||'', fechaPago:r[3]||'',
    articuloId:r[4]||'', articuloNombre:r[5]||'',
    cantidad:Number(r[6])||0, costoUnitario:parsePrecio(r[7]),
    // Si COSTO TOTAL quedó vacío o en 0 (pagos cargados con el bug del "$"), se recalcula
    costoTotal:parsePrecio(r[8]) || (Number(r[6])||0) * parsePrecio(r[7]),
    descripcion:r[9]||'', proveedor:r[10]||'', montoPagado:parsePrecio(r[11]),
    pagado:r[12]==='TRUE'||r[12]===true, empleado:r[13]||'', anulado:r[14]==='TRUE'||r[14]===true,
    modificado: String(r[15] || '').replace(/^'/, ''), modificadoMs: msModificadoPago(r[15], r[0]),
    compra: String(r[16] || '').trim(), comprobante: String(r[17] || '').replace(/^'/, '').trim(),
    etiqueta: String(r[18] || '').trim(), correspondeA: mesGasto(r[19]), ediciones: String(r[20] || '').trim(), codigoProveedor: String(r[21] || '').replace(/^'/, '').trim(),
    reporte: String(r[22] || '').trim(),
    modificadoPor: String(r[23] || '').trim(),
  }))
}

// ── Pagos ya vistos por este dispositivo (aviso a los Admin de los pagos que cargó el otro) ──
// { idPago: firma } con la firma de lo que importa (costo, pagado, estado, anulado). Lo que se guarda
// desde este dispositivo se anota como "propio" y no avisa a quien lo cargó.
export const CLAVE_PAGOS_VISTOS = 'tb_pagos_vistos'
const CLAVE_PAGOS_PROPIOS = 'tb_pagos_propios'
export const firmaPago = p => `${Math.round(p.costoTotal || 0)}|${Math.round(p.montoPagado || 0)}|${p.pagado ? 1 : 0}|${p.anulado ? 1 : 0}`
export function leerPagosVistos() { try { const v = JSON.parse(localStorage.getItem(CLAVE_PAGOS_VISTOS)); return v && typeof v === 'object' ? v : null } catch { return null } }
export function guardarPagosVistos(v) { try { localStorage.setItem(CLAVE_PAGOS_VISTOS, JSON.stringify(v)) } catch {} }
export function leerPagosPropios() { try { return JSON.parse(localStorage.getItem(CLAVE_PAGOS_PROPIOS)) || {} } catch { return {} } }
export function limpiarPagosPropios(ids) { try { const v = leerPagosPropios(); ids.forEach(id => delete v[id]); localStorage.setItem(CLAVE_PAGOS_PROPIOS, JSON.stringify(v)) } catch {} }
function marcarPagosPropios(ids) {
  try {
    const v = leerPagosPropios(), ahora = Date.now()
    ids.filter(Boolean).forEach(id => { v[id] = ahora })
    // Los que quedaron de hace más de 2 días ya no hacen falta
    Object.keys(v).forEach(id => { if (ahora - v[id] > 2 * 86400000) delete v[id] })
    localStorage.setItem(CLAVE_PAGOS_PROPIOS, JSON.stringify(v))
  } catch {}
}

// ── Compras a proveedores ──────────────────────────────────────────────────────
// PAGOS · Q: COMPRA, R: COMPROBANTE · INGRESOS · M: COMPRA, N: COMPROBANTE.
// Todos los renglones (productos) de una misma compra llevan el mismo código, ej. C261022-01.
// Las compras viejas no tienen código: se agrupan por proveedor y fecha de ingreso.
let _columnasCompraOk = false
async function asegurarColumnasCompra() {
  if (_columnasCompraOk) return
  try {
    const [p, i] = await Promise.all([sheetsGet('PAGOS!Q1:R1'), sheetsGet('INGRESOS!M1:N1')])
    const vp = (p.values || [])[0] || [], vi = (i.values || [])[0] || []
    const pedidos = []
    if (!vp[0] || !vp[1]) pedidos.push({ range: 'PAGOS!Q1:R1', values: [['COMPRA', 'COMPROBANTE']] })
    if (!vi[0] || !vi[1]) pedidos.push({ range: 'INGRESOS!M1:N1', values: [['COMPRA', 'COMPROBANTE']] })
    await sheetsBatchUpdate(pedidos)
    _columnasCompraOk = true
  } catch (e) { console.warn('No se pudieron crear las columnas de compra', e) }
}
export async function generarIdCompra() {
  const dt = getArgentinaDate()
  const prefix = `C${String(dt.raw.getFullYear()).slice(2)}${String(dt.raw.getMonth()+1).padStart(2,'0')}${String(dt.raw.getDate()).padStart(2,'0')}`
  const usados = new Set(((await sheetsGet('PAGOS!Q2:Q')).values || []).map(r => String(r[0] || '').trim()).filter(c => c.startsWith(prefix)))
  let n = usados.size + 1
  while (usados.has(`${prefix}-${String(n).padStart(2, '0')}`)) n++
  return `${prefix}-${String(n).padStart(2, '0')}`
}
// Clave de agrupación de un pago de mercadería: su código de compra, o proveedor + fecha si es viejo
export const claveCompra = p => p.compra || `~${String(p.proveedor || '').trim().toLowerCase()}|${p.fechaIngreso || p.fechaPago || ''}`

// Paga una compra entera (o una parte): reparte el monto entre los renglones según lo que le falta a
// cada uno. Si el monto cubre todo, quedan todos pagados.
export function repartirPagoCompra(renglones, monto) {
  const falta = renglones.map(r => Math.max(0, (r.costoTotal || 0) - (r.montoPagado || 0)))
  const totalFalta = falta.reduce((s, x) => s + x, 0)
  const m = Math.round(Math.min(Math.max(0, monto), totalFalta))
  let asignado = 0
  const ultimoConSaldo = falta.reduce((u, f, k) => f > 0 ? k : u, -1)
  return renglones.map((r, k) => {
    const ultimo = k === ultimoConSaldo
    // En pesos enteros: el último renglón con saldo se lleva el redondeo
    const parte = totalFalta > 0 ? (ultimo ? Math.round(m - asignado) : Math.min(falta[k], Math.round(m * falta[k] / totalFalta))) : 0
    asignado += parte
    const nuevoPagado = Math.round((r.montoPagado || 0) + parte)
    return { ...r, parte, montoPagado: nuevoPagado, pagado: falta[k] <= 0 || nuevoPagado >= (r.costoTotal || 0) - 0.5 }
  })
}
export async function pagarCompra({ renglones, monto, fechaPago, empleado = '' }) {
  await asegurarModificadoPagos()
  const reparto = repartirPagoCompra(renglones, monto)
  const mod = ahoraModificado()
  const data = []
  reparto.forEach(r => {
    if (!(r.parte > 0) && r.pagado === renglones.find(x => x.rowNum === r.rowNum)?.pagado) return
    data.push({ range: `PAGOS!D${r.rowNum}`, values: [[fechaPago ? `'${fechaPago}` : '']] })
    data.push({ range: `PAGOS!L${r.rowNum}:M${r.rowNum}`, values: [[r.montoPagado, r.pagado ? 'TRUE' : 'FALSE']] })
    data.push({ range: `PAGOS!P${r.rowNum}`, values: [[mod]] }, modPor(r.rowNum, empleado))
  })
  await sheetsBatchUpdate(data)
  const total = reparto.reduce((s, r) => s + r.parte, 0)
  await registrarLog({ accion:'COMPRA_PAGADA', detalle:`${renglones[0]?.compra || renglones[0]?.proveedor || ''} · $${Math.round(total).toLocaleString('es-AR')} en ${reparto.filter(r => r.parte > 0).length} renglón(es)${reparto.every(r => r.pagado) ? ' · completa' : ' · parcial'}`, idReferencia: renglones[0]?.compra || renglones[0]?.idPago || '', empleado, resultado:'OK' })
  return reparto
}
// Cambia el número de comprobante de todos los renglones de una compra (PAGOS e INGRESOS)
export async function actualizarComprobanteCompra(renglones, comprobante) {
  await asegurarColumnasCompra()
  const ids = new Set(renglones.map(r => `I${r.idPago.slice(1)}`))
  const ing = (await sheetsGet('INGRESOS!A2:A')).values || []
  const data = renglones.map(r => ({ range: `PAGOS!R${r.rowNum}`, values: [[comprobante ? `'${comprobante}` : '']] }))
  ing.forEach((r, i) => { if (ids.has(r[0])) data.push({ range: `INGRESOS!N${i + 2}`, values: [[comprobante ? `'${comprobante}` : '']] }) })
  await sheetsBatchUpdate(data)
}

export async function registrarPago({ codigoProveedor = '', etiqueta = '', correspondeA = '', tipo, fechaIngreso, fechaPago, articuloId, articuloNombre, cantidad, costoUnitario, descripcion, proveedor, montoPagado, pagado, empleado, compra = '', comprobante = '' }) {
  const dt = getArgentinaDate()
  const data = await sheetsGet('PAGOS!A2:A')
  const rows = data.values || []
  const prefix = `P${String(dt.raw.getFullYear()).slice(2)}${String(dt.raw.getMonth()+1).padStart(2,'0')}${String(dt.raw.getDate()).padStart(2,'0')}`
  const hoy = rows.filter(r=>r[0]?.startsWith(prefix))
  const idPago = `${prefix}-${String(hoy.length+1).padStart(3,'0')}`
  // Montos como número limpio: acepta "$8.000", "8.000" o "8000"
  const cant = Number(cantidad)||0, cu = parsePrecio(costoUnitario), mp = parsePrecio(montoPagado)
  const costoTotal = cant*cu
  await asegurarModificadoPagos()
  // Mercadería con compra o comprobante, o un gasto (flete…) asociado a una compra
  const esCompra = !!compra || (tipo === 'MERCADERÍA' && !!comprobante)
  if (esCompra) await asegurarColumnasCompra()
  const extra = esCompra ? [compra || '', comprobante ? `'${comprobante}` : ''] : []
  const row = [idPago,tipo||'GASTO',fechaIngreso?`'${fechaIngreso}`:'',fechaPago?`'${fechaPago}`:'',articuloId||'',articuloNombre||'',cant,cu,costoTotal,descripcion||'',proveedor||'',mp,pagado?'TRUE':'FALSE',empleado||'','FALSE',ahoraModificado(),...extra]
  if (tipo !== 'MERCADERÍA' && (etiqueta || correspondeA)) {
    await asegurarColumnasGasto()
    while (row.length < 18) row.push('')
    row.push(...columnasGasto(tipo, etiqueta, correspondeA))
  }
  // Código que usa el proveedor para este producto (columna V)
  if (codigoProveedor) {
    await asegurarColumnaCodigoProveedor()
    while (row.length < 21) row.push('')
    row.push(`'${String(codigoProveedor).trim()}`)
  }
  await sheetsAppend('PAGOS!A1', [row])
  if (tipo==='MERCADERÍA'&&fechaIngreso&&articuloId) {
    await asegurarModificadoIngresos()
    const rowIngreso = [`I${idPago.slice(1)}`,`'${fechaIngreso}`,`'${dt.hora}`,articuloId,articuloNombre,cant,cu,costoTotal,proveedor||'',empleado||'',false,ahoraModificado(),...extra]
    await sheetsAppend('INGRESOS!A1', [rowIngreso])
  }
  await registrarLog({ accion:'PAGO_REGISTRADO', detalle:`${tipo} · ${articuloNombre||descripcion} · $${montoPagado}`, idReferencia:idPago, empleado, resultado:'OK' })
  marcarPagosPropios([idPago])
  return idPago
}

// Fila de INGRESOS que corresponde a un pago (mismo número, con I en vez de P). Si hubiera más de
// una, la última. Devuelve { fila, r } o null.
async function filaIngresoDePago(idPago) {
  const id = `I${String(idPago).slice(1)}`
  const rows = (await sheetsGet('INGRESOS!A2:N')).values || []
  for (let k = rows.length - 1; k >= 0; k--) if (rows[k][0] === id) return { fila: k + 2, r: rows[k] }
  return null
}

// Edita un pago y deja su ingreso (lo que suma al stock) igual que el pago:
//  - mercadería con fecha de ingreso → el ingreso se actualiza (artículo, cantidad, costo, fecha,
//    proveedor, compra) o se crea si no existía;
//  - sin fecha de ingreso o pasado a GASTO → el ingreso, si existía, se anula.
export async function actualizarPago(rowNum, campos, empleado = '') {
  marcarPagosPropios([campos.idPago])
  const cant = Number(campos.cantidad)||0, cu = parsePrecio(campos.costoUnitario), mp = parsePrecio(campos.montoPagado)
  const costoTotal = cant*cu
  await asegurarModificadoPagos()
  const conCompra = campos.compra !== undefined && (campos.tipo === 'MERCADERÍA' || !!campos.compra || !!campos.compraAnterior)
  if (conCompra && (campos.compra || campos.comprobante || campos.compraAnterior)) await asegurarColumnasCompra()
  const extra = conCompra ? [campos.compra || '', campos.comprobante ? `'${campos.comprobante}` : ''] : []
  const mod = ahoraModificado()
  const row = [campos.idPago,campos.tipo||'GASTO',campos.fechaIngreso?`'${campos.fechaIngreso}`:'',campos.fechaPago?`'${campos.fechaPago}`:'',campos.articuloId||'',campos.articuloNombre||'',cant,cu,costoTotal,campos.descripcion||'',campos.proveedor||'',mp,campos.pagado?'TRUE':'FALSE',campos.empleado||'',campos.anulado?'TRUE':'FALSE',mod,...extra]
  await sheetsBatchUpdate([{ range: `PAGOS!A${rowNum}:${extra.length ? 'R' : 'P'}${rowNum}`, values: [row] }, modPor(rowNum, empleado)])
  if (campos.etiqueta !== undefined || campos.correspondeA !== undefined) {
    await asegurarColumnasGasto()
    await sheetsUpdate(`PAGOS!S${rowNum}:T${rowNum}`, [columnasGasto(campos.tipo || 'GASTO', campos.etiqueta, campos.correspondeA)])
  }

  const debeTener = campos.tipo === 'MERCADERÍA' && !!campos.fechaIngreso && !!campos.articuloId && !campos.anulado
  const existente = await filaIngresoDePago(campos.idPago)
  let cambioIngreso = ''
  if (existente) {
    const r = existente.r
    if (debeTener) {
      await asegurarModificadoIngresos()
      // Se conserva la hora original (es la que ordena el ingreso respecto de los conteos)
      const nueva = [r[0], `'${campos.fechaIngreso}`, r[2] ? `'${String(r[2]).replace(/^'/, '')}` : '', campos.articuloId, campos.articuloNombre || '', cant, cu, costoTotal, campos.proveedor || '', r[9] || empleado || '', 'FALSE', mod, ...(extra.length ? extra : [r[12] || '', r[13] ? `'${String(r[13]).replace(/^'/, '')}` : ''])]
      await sheetsUpdate(`INGRESOS!A${existente.fila}:N${existente.fila}`, [nueva])
      const antes = `${r[3]}×${r[5]}`, ahora = `${campos.articuloId}×${cant}`
      cambioIngreso = antes !== ahora || String(r[10]).toUpperCase() === 'TRUE' ? ` · ingreso ${String(r[10]).toUpperCase() === 'TRUE' ? 'reactivado' : 'corregido'} (${antes} → ${ahora})` : ''
    } else if (String(r[10]).toUpperCase() !== 'TRUE') {
      await asegurarModificadoIngresos()
      await sheetsUpdate(`INGRESOS!K${existente.fila}:L${existente.fila}`, [['TRUE', mod]])
      cambioIngreso = ` · ingreso ${r[0]} anulado (ya no suma al stock)`
    }
  } else if (debeTener) {
    const hora = new Date().toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires',hour12:false}).split(', ')[1]
    await asegurarModificadoIngresos()
    const rowIngreso = [`I${campos.idPago.slice(1)}`,`'${campos.fechaIngreso}`,`'${hora}`,campos.articuloId,campos.articuloNombre,cant,cu,costoTotal,campos.proveedor||'',empleado||'',false,mod,...extra]
    await sheetsAppend('INGRESOS!A1', [rowIngreso])
    cambioIngreso = ' · ingreso creado'
  }
  await registrarLog({ accion:'PAGO_ACTUALIZADO', detalle:`${campos.idPago} actualizado${cambioIngreso}`, idReferencia:campos.idPago, empleado, resultado:'OK' })
  return cambioIngreso
}

// Reporte de cuenta: cambia el total de un "a cobrar" que no es mercadería (p. ej. un servicio que se pagó
// vencido, con recargo). Antes de escribir revisa que el renglón siga igual; deja la constancia en EDICIONES.
export async function editarMontoACobrar(p, nuevoTotal, { motivo, detalle = '', editor = '' }) {
  const total = Math.round(Number(nuevoTotal) * 100) / 100
  if (!(total > 0)) throw new Error('MONTO_INVALIDO')
  if (p.tipo !== TIPO_A_COBRAR || p.articuloId) throw new Error('NO_EDITABLE')
  if (total < (p.montoPagado || 0)) throw new Error('MENOR_A_PAGADO')
  if (!motivo || (motivo === 'Otro' && !String(detalle).trim())) throw new Error('FALTA_MOTIVO')
  const actual = ((await sheetsGet(`PAGOS!A${p.rowNum}:W${p.rowNum}`)).values || [])[0] || []
  if (actual[0] !== p.idPago || String(actual[14]).toUpperCase() === 'TRUE' || String(actual[22] || '').trim() ||
      Math.abs((parsePrecio(actual[8]) || (Number(actual[6]) || 0) * parsePrecio(actual[7])) - (p.costoTotal || 0)) > 0.5) throw new Error('CAMBIARON')
  marcarPagosPropios([p.idPago])
  await asegurarModificadoPagos()
  const cant = Number(actual[6]) || 1
  await sheetsBatchUpdate([
    { range: `PAGOS!G${p.rowNum}:I${p.rowNum}`, values: [[cant, total / cant, total]] },
    { range: `PAGOS!P${p.rowNum}`, values: [[ahoraModificado()]] },
    modPor(p.rowNum, editor),
  ])
  await anotarCorreccionPago(p, { motivo, detalle, editor, cambios: `monto ${Math.round(p.costoTotal || 0)} → ${Math.round(total)}` })
}

// Anula un pago y también su ingreso, para que deje de sumar al stock
export async function anularPago(rowNum, idPago, empleado = '') {
  marcarPagosPropios([idPago])
  await asegurarModificadoPagos()
  const mod = ahoraModificado()
  await sheetsBatchUpdate([{ range: `PAGOS!O${rowNum}:P${rowNum}`, values: [['TRUE', mod]] }, modPor(rowNum, empleado)])
  let detalle = ''
  try {
    const ing = await filaIngresoDePago(idPago)
    if (ing && String(ing.r[10]).toUpperCase() !== 'TRUE') {
      await asegurarModificadoIngresos()
      await sheetsUpdate(`INGRESOS!K${ing.fila}:L${ing.fila}`, [['TRUE', mod]])
      detalle = ` · ingreso ${ing.r[0]} anulado (${ing.r[5]}× ${ing.r[3]})`
    }
  } catch (e) { console.error('No se pudo anular el ingreso del pago', e); detalle = ' · ERROR al anular su ingreso' }
  await registrarLog({ accion:'PAGO_ANULADO', detalle:`Pago ${idPago} anulado${detalle}`, idReferencia:idPago, empleado, resultado:'OK' })
  return detalle
}

// ── A cobrar: lo que le deben al local (ej. Mitad de cuadra / Mamá) ──────────
// Va en PAGOS con TIPO "A COBRAR": PROVEEDOR = quién debe, COSTO TOTAL = lo que debe, MONTO PAGADO = lo
// que ya se cobró (en plata o compensando con lo que el local le debe), PAGADO = saldado.
//  · Mercadería que se le pasa: sale del stock de la Esquina con una baja "Pasado a Mitad de cuadra"
//    (en NOTAS de MOVIMIENTOS STOCK queda el ID del renglón, para anularla junto con él).
//  · Gastos pagados por el local en su nombre: un renglón con descripción, etiqueta e importe.
export const TIPO_A_COBRAR = 'A COBRAR'
export const MOTIVO_TRASPASO = 'Pasado a Mitad de cuadra'
const normNombre = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
const saldoDe = p => p.pagado ? 0 : Math.max(0, (p.costoTotal || 0) - (p.montoPagado || 0))
const fechaOrden = p => { const f = String(p.fechaIngreso || p.fechaPago || '').replace(/^'/, '').split(' ')[0].split('/').map(Number); return f[2] ? f[2] * 10000 + f[1] * 100 + f[0] : 99999999 }
const hoyAR = () => new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })

// compra: id que agrupa varios productos pasados juntos (como una compra en Pagos)
export async function registrarACobrar({ deudor, fecha, articulo = null, cantidad = 1, costoUnitario = 0, descripcion = '', etiqueta = '', monto = 0, empleado = '', compra = '', correspondeA = '' }) {
  const esMerc = !!articulo
  const idPago = await registrarPago({
    tipo: TIPO_A_COBRAR, fechaIngreso: fecha || hoyAR(), fechaPago: '',
    articuloId: articulo?.id || '', articuloNombre: articulo?.nombre || '',
    cantidad: esMerc ? cantidad : 1, costoUnitario: esMerc ? costoUnitario : monto,
    descripcion: descripcion || (esMerc ? 'Mercadería pasada a Mitad de cuadra' : ''), proveedor: deudor,
    montoPagado: 0, pagado: false, empleado, etiqueta: esMerc ? '' : etiqueta, correspondeA: esMerc ? '' : correspondeA, compra,
  })
  if (esMerc) await registrarBaja({ articulo, cantidad, motivo: MOTIVO_TRASPASO, detalle: idPago, empleado })
  return idPago
}

// Anula un renglón A COBRAR y, si era mercadería, la baja de stock (vuelve al stock de la Esquina)
export async function anularACobrar(p, empleado = '') {
  await anularPago(p.rowNum, p.idPago, empleado)
  if (!p.articuloId) return ''
  try {
    const mov = (await getMovimientosRows()).find(m => m.tipo === 'BAJA' && !m.anulado && m.notas === p.idPago)
    if (mov) { await anularMovimientoStock(mov.id, empleado); return ' · la mercadería vuelve al stock' }
  } catch (e) { console.error('No se pudo anular la baja de stock', e); return ' · ERROR al devolver la mercadería al stock' }
  return ''
}

// Edita un renglón A COBRAR. Si es mercadería, también corrige su baja de stock (artículo, cantidad y
// costo), igual que al editar un pago se corrige su ingreso. Lo ya cobrado se mantiene.
export async function actualizarACobrar(p, { articulo = null, cantidad, costoUnitario, descripcion, etiqueta, monto, fecha }, empleado = '') {
  const esMerc = !!p.articuloId
  const cant = esMerc ? Math.max(1, Math.round(Number(cantidad) || 0)) : 1
  const cu = esMerc ? Number(costoUnitario) || 0 : Number(monto) || 0
  const total = cant * cu
  const art = esMerc ? (articulo || { id: p.articuloId, nombre: p.articuloNombre }) : null
  const saldado = (p.montoPagado || 0) >= total - 0.5
  await actualizarPago(p.rowNum, {
    idPago: p.idPago, tipo: TIPO_A_COBRAR, fechaIngreso: fecha || p.fechaIngreso, fechaPago: saldado ? (p.fechaPago || hoyAR()) : '',
    articuloId: art?.id || '', articuloNombre: art?.nombre || '', cantidad: cant, costoUnitario: cu,
    descripcion: descripcion ?? p.descripcion, proveedor: p.proveedor, montoPagado: p.montoPagado || 0, pagado: saldado,
    empleado: p.empleado || empleado, anulado: false,
    ...(esMerc ? {} : { etiqueta: etiqueta ?? p.etiqueta ?? '', correspondeA: p.correspondeA || '' }),
  }, empleado)
  if (!esMerc) return ''
  // La baja de stock de este renglón (NOTAS = ID del renglón)
  const filas = (await sheetsGet(`${HOJA_MOV}!A2:O`)).values || []
  const k = filas.findIndex(r => String(r[3]).toUpperCase() === 'BAJA' && r[14] === p.idPago && !(r[13] === 'TRUE' || r[13] === true))
  const costo = Number(articulo?.costoUnitario != null ? parsePrecio(articulo.costoUnitario) : parsePrecio(filas[k]?.[9])) || 0
  if (k < 0) {
    // No tenía baja (no debería pasar): se crea
    await registrarBaja({ articulo: { ...art, costoUnitario: costo }, cantidad: cant, motivo: MOTIVO_TRASPASO, detalle: p.idPago, empleado })
    return ' · baja de stock creada'
  }
  const antes = `${filas[k][4]}×${filas[k][6]}`, ahora = `${art.id}×${cant}`
  if (antes === ahora) return ''
  const fila = k + 2
  await sheetsBatchUpdate([{ range: `${HOJA_MOV}!E${fila}:K${fila}`, values: [[art.id, art.nombre, cant, '', -cant, costo, -Math.round(cant * costo)]] }])
  await registrarLog({ accion: 'STOCK_BAJA_CORREGIDA', detalle: `${filas[k][0]} · ${antes} → ${ahora} · ${MOTIVO_TRASPASO} (${p.idPago})`, idReferencia: filas[k][0], empleado, resultado: 'OK' })
  return ` · stock corregido (${antes} → ${ahora})`
}

// Cobro en plata (efectivo o transferencia) de un renglón A COBRAR
export async function registrarCobro(p, monto, forma = '', empleado = '') {
  const cobrado = (p.montoPagado || 0) + (Number(monto) || 0)
  const saldado = cobrado >= (p.costoTotal || 0) - 0.5
  await asegurarModificadoPagos()
  await sheetsBatchUpdate([...filasSaldo(p, cobrado, saldado, hoyAR()), modPor(p.rowNum, empleado)])
  marcarPagosPropios([p.idPago])
  await registrarLog({ accion: 'COBRO_REGISTRADO', detalle: `${p.idPago} · ${p.proveedor} · cobrado $${Math.round(monto)}${forma ? ` (${forma})` : ''}${saldado ? ' · saldado' : ''}`, idReferencia: p.idPago, empleado, resultado: 'OK' })
}

function filasSaldo(p, montoPagado, pagado, fecha) {
  return [
    { range: `PAGOS!D${p.rowNum}`, values: [[pagado ? `'${fecha}` : (p.fechaPago ? `'${String(p.fechaPago).replace(/^'/, '')}` : '')]] },
    { range: `PAGOS!L${p.rowNum}:M${p.rowNum}`, values: [[Math.round(montoPagado * 100) / 100, pagado ? 'TRUE' : 'FALSE']] },
    { range: `PAGOS!P${p.rowNum}`, values: [[ahoraModificado()]] },
  ]
}

// Cuenta corriente con alguien que es a la vez proveedor y deudor (Mamá): lo que el local le debe
// (renglones con saldo, mercadería o gastos) y lo que le deben a el local (A COBRAR con saldo).
// Lo que está a nombre de "Mamá" (mama, mami, mamita…) o de "Mitad de cuadra" (mitad, mitad cuadra,
// mitad de la cuadra…) es una sola cuenta: la de TODO BOCA Mitad de cuadra.
export const esCuentaMitad = n => { const t = normNombre(n).replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim(); return /\bmam(a|i|ita|y)\b/.test(t) || /\bmitad( de)?( la)? cuadra\b/.test(t) || t === 'mitad' }
export const claveContraparte = n => esCuentaMitad(n) ? 'mitad' : normNombre(n)

export function cuentaCon(pagos, nombre) {
  const n = claveContraparte(nombre)
  const deEl = p => !p.anulado && claveContraparte(p.proveedor) === n && saldoDe(p) > 0
  const leDebemos = pagos.filter(p => deEl(p) && p.tipo !== TIPO_A_COBRAR).sort((a, b) => fechaOrden(a) - fechaOrden(b))
  const nosDebe = pagos.filter(p => deEl(p) && p.tipo === TIPO_A_COBRAR).sort((a, b) => fechaOrden(a) - fechaOrden(b))
  const suma = l => l.reduce((t, p) => t + saldoDe(p), 0)
  return { leDebemos, nosDebe, totalLeDebemos: suma(leDebemos), totalNosDebe: suma(nosDebe) }
}

// ── Reportes de cuenta (Pagos → Reporte) ────────────────────────────────────
// Un reporte junta renglones pendientes con una misma persona (Mamá u otro): los A COBRAR suman a favor
// del local y los pagos (mercadería o gastos que el local le debe) restan. Exportarlo no guarda nada.
// Al CERRARLO, cada renglón queda saldado (MONTO PAGADO = su total, FECHA PAGO = la del reporte) y lleva
// el número del reporte en PAGOS · W "REPORTE". La hoja REPORTES guarda cada cierre: quién, con quién,
// totales, cómo se saldó la diferencia y, en DETALLE, cómo estaba cada renglón antes (para reabrirlo).
// La diferencia puede pasar al próximo reporte: queda un renglón pendiente "Saldo del reporte …"
// (A COBRAR si nos debe, SALDO CUENTA si le debemos; no es un gasto nuevo, solo arrastra la deuda).
export const TIPO_SALDO = 'SALDO CUENTA'
export const FORMAS_SALDO = { PROXIMO: 'Pasa al próximo reporte', EFECTIVO: 'Pagado en efectivo', TRANSFERENCIA: 'Pagado por transferencia', SIN_DIFERENCIA: 'Sin diferencia' }
const HOJA_REPORTES = 'REPORTES'
const ENC_REPORTES = ['ID', 'FECHA', 'HORA', 'USUARIO', 'CONTRAPARTE', 'A COBRAR', 'PAGOS', 'SALDO', 'COMO SE SALDO', 'LINEA SALDO', 'LINEAS', 'DETALLE', 'ESTADO', 'REABIERTO']
let _hojaReportesLista = false, _columnaReporteOk = false
async function asegurarHojaReportes() {
  if (_hojaReportesLista) return
  const token = await getAccessToken()
  const metaRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?fields=sheets.properties.title`, { headers: { Authorization: `Bearer ${token}` } })
  if (!metaRes.ok) throw new Error(`Sheets META error: ${metaRes.status}`)
  const meta = await metaRes.json()
  if (!(meta.sheets || []).some(s => s.properties?.title === HOJA_REPORTES)) {
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}:batchUpdate`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: [{ addSheet: { properties: { title: HOJA_REPORTES } } }] }),
    })
    if (!res.ok) throw new Error(`Sheets ADD SHEET error: ${res.status}`)
    await sheetsUpdate(`${HOJA_REPORTES}!A1:N1`, [ENC_REPORTES])
  }
  _hojaReportesLista = true
}
async function asegurarColumnaReporte() {
  if (_columnaReporteOk) return
  const v = ((await sheetsGet('PAGOS!W1')).values || [])[0] || []
  if (!v[0]) await sheetsUpdate('PAGOS!W1', [['REPORTE']])
  _columnaReporteOk = true
}

export async function getReportes() {
  let data
  try { data = await sheetsGet(`${HOJA_REPORTES}!A2:N`) }
  catch (e) { if (String(e.message).includes('400')) return []; throw e }
  return (data.values || []).map((r, i) => [r, i]).filter(([r]) => r[0]).map(([r, i]) => {
    let detalle = []
    try { detalle = JSON.parse(String(r[11] || '[]').replace(/^'/, '')) } catch {}
    return {
      fila: i + 2, id: r[0], fecha: String(r[1] || '').replace(/^'/, ''), hora: String(r[2] || '').replace(/^'/, ''),
      usuario: r[3] || '', contraparte: r[4] || '', totalCobrar: parsePrecio(r[5]), totalPagar: parsePrecio(r[6]),
      saldo: Number(String(r[7] ?? '').replace(/[$\s.]/g, '').replace(',', '.')) || 0, forma: r[8] || '', lineaSaldo: r[9] || '',
      nLineas: Number(r[10]) || 0, detalle, estado: String(r[12] || 'CERRADO').toUpperCase(), reabierto: r[13] || '',
    }
  })
}

// R + año y mes + número del mes: R2612-01
function idReporteNuevo(reportes) {
  const dt = getArgentinaDate()
  const prefix = `R${String(dt.raw.getFullYear()).slice(2)}${String(dt.raw.getMonth() + 1).padStart(2, '0')}`
  const usados = new Set(reportes.map(r => r.id).filter(id => id.startsWith(prefix)))
  let n = usados.size + 1
  while (usados.has(`${prefix}-${String(n).padStart(2, '0')}`)) n++
  return `${prefix}-${String(n).padStart(2, '0')}`
}

// lineas: [{ idPago, lado: 'cobrar' | 'pagar', monto }] (monto = lo que faltaba de ese renglón)
// forma: PROXIMO | EFECTIVO | TRANSFERENCIA (si el saldo es 0, SIN_DIFERENCIA)
export async function cerrarReporte({ contraparte, lineas, forma, empleado = '' }) {
  if (!lineas.length) throw new Error('SIN_LINEAS')
  await Promise.all([asegurarHojaReportes(), asegurarColumnaReporte(), asegurarModificadoPagos()])
  // Se vuelve a leer todo: si alguien cambió un renglón mientras tanto, no se cierra
  const [actuales, reportes] = await Promise.all([getPagos(), getReportes()])
  const porId = Object.fromEntries(actuales.map(p => [p.idPago, p]))
  const filas = lineas.map(l => {
    const p = porId[l.idPago]
    if (!p || p.anulado || p.reporte || Math.abs(saldoDe(p) - l.monto) > 0.5) throw new Error('CAMBIARON')
    return { ...l, p }
  })
  const totalCobrar = filas.filter(l => l.lado === 'cobrar').reduce((s, l) => s + l.monto, 0)
  const totalPagar = filas.filter(l => l.lado === 'pagar').reduce((s, l) => s + l.monto, 0)
  const saldo = Math.round((totalCobrar - totalPagar) * 100) / 100
  const formaFinal = Math.abs(saldo) < 0.5 ? 'SIN_DIFERENCIA' : forma
  if (!FORMAS_SALDO[formaFinal]) throw new Error('FALTA_FORMA')
  const id = idReporteNuevo(reportes)
  const dt = getArgentinaDate(), fecha = dt.fecha
  const nota = `Saldo del reporte ${id}`
  // 1) La diferencia que pasa al próximo reporte
  let lineaSaldo = ''
  if (formaFinal === 'PROXIMO') {
    lineaSaldo = saldo > 0
      ? await registrarACobrar({ deudor: contraparte, fecha, descripcion: nota, monto: saldo, empleado })
      : await registrarPago({ tipo: TIPO_SALDO, fechaIngreso: fecha, fechaPago: '', cantidad: 1, costoUnitario: -saldo, descripcion: nota, proveedor: contraparte, montoPagado: 0, pagado: false, empleado })
  }
  // 2) El reporte, con cómo estaba cada renglón antes de cerrarlo
  const detalle = filas.map(l => ({ i: l.idPago, l: l.lado === 'cobrar' ? 'c' : 'p', m: Math.round(l.monto * 100) / 100, a: [l.p.montoPagado || 0, l.p.pagado ? 1 : 0, String(l.p.fechaPago || '').replace(/^'/, '')] }))
  await sheetsAppend(`${HOJA_REPORTES}!A1`, [[id, `'${fecha}`, `'${dt.hora}`, empleado, contraparte, Math.round(totalCobrar), Math.round(totalPagar), Math.round(saldo),
    FORMAS_SALDO[formaFinal], lineaSaldo, filas.length, `'${JSON.stringify(detalle)}`, 'CERRADO', '']])
  // 3) Cada renglón queda saldado, con la fecha y el número del reporte
  const mod = ahoraModificado(), data = []
  filas.forEach(({ p }) => {
    data.push({ range: `PAGOS!D${p.rowNum}`, values: [[`'${fecha}`]] })
    data.push({ range: `PAGOS!L${p.rowNum}:M${p.rowNum}`, values: [[Math.round((p.costoTotal || 0) * 100) / 100, 'TRUE']] })
    data.push({ range: `PAGOS!P${p.rowNum}`, values: [[mod]] }, modPor(p.rowNum, empleado))
    data.push({ range: `PAGOS!W${p.rowNum}`, values: [[id]] })
  })
  await sheetsBatchUpdate(data)
  marcarPagosPropios([...filas.map(l => l.idPago), lineaSaldo])
  await registrarLog({ accion: 'REPORTE_CERRADO', detalle: `${id} · ${contraparte} · a cobrar $${Math.round(totalCobrar)} · pagos $${Math.round(totalPagar)} · saldo $${Math.round(saldo)} · ${FORMAS_SALDO[formaFinal]}${lineaSaldo ? ` (${lineaSaldo})` : ''} · ${filas.length} renglones`.slice(0, 480), idReferencia: id, empleado, resultado: 'OK' })
  return { id, fecha, hora: dt.hora, forma: formaFinal, lineaSaldo, totalCobrar, totalPagar, saldo }
}

// Reabre un reporte cerrado: cada renglón vuelve a como estaba antes y se le saca el número. Si la
// diferencia había pasado al próximo reporte, ese renglón se anula (si todavía no se usó).
export async function reabrirReporte(rep, empleado = '') {
  if (rep.estado !== 'CERRADO') throw new Error('YA_REABIERTO')
  await asegurarModificadoPagos()
  const actuales = await getPagos()
  const porId = Object.fromEntries(actuales.map(p => [p.idPago, p]))
  const saldoP = rep.lineaSaldo ? porId[rep.lineaSaldo] : null
  if (saldoP && !saldoP.anulado) {
    if (saldoP.reporte) throw new Error('SALDO_EN_OTRO_REPORTE')
    if ((saldoP.montoPagado || 0) > 0) throw new Error('SALDO_YA_PAGADO')
  }
  const mod = ahoraModificado(), data = []
  for (const d of rep.detalle) {
    const p = porId[d.i]
    if (!p || p.reporte !== rep.id) continue
    const [mp, pagado, fp] = d.a || [0, 0, '']
    data.push({ range: `PAGOS!D${p.rowNum}`, values: [[fp ? `'${fp}` : '']] })
    data.push({ range: `PAGOS!L${p.rowNum}:M${p.rowNum}`, values: [[mp, pagado ? 'TRUE' : 'FALSE']] })
    data.push({ range: `PAGOS!P${p.rowNum}`, values: [[mod]] }, modPor(p.rowNum, empleado))
    data.push({ range: `PAGOS!W${p.rowNum}`, values: [['']] })
  }
  await sheetsBatchUpdate(data)
  if (saldoP && !saldoP.anulado) await anularPago(saldoP.rowNum, saldoP.idPago, empleado)
  const dt = getArgentinaDate()
  await sheetsUpdate(`${HOJA_REPORTES}!M${rep.fila}:N${rep.fila}`, [['REABIERTO', `'${dt.fecha} ${dt.hora.slice(0, 5)} · ${empleado}`]])
  marcarPagosPropios(rep.detalle.map(d => d.i))
  await registrarLog({ accion: 'REPORTE_REABIERTO', detalle: `${rep.id} · ${rep.contraparte} · ${rep.detalle.length} renglones${saldoP ? ` · ${saldoP.idPago} anulado` : ''}`, idReferencia: rep.id, empleado, resultado: 'OK' })
}

// ── Gastos Fijos ─────────────────────────────────────────────────────────────

export async function getGastosFijos() {
  const data = await sheetsGet('GASTOS FIJOS!A2:F')
  const rows = data.values || []
  return rows
    .map((r, idx) => [r, idx]).filter(([r]) => r[0])
    .map(([r, idx]) => ({
      rowNum: idx + 2,
      concepto: r[0] || '',
      monto: parsePrecio(r[1]),
      semana: r[2] || '1ra semana',
      pagado: r[3] === 'TRUE' || r[3] === true,
      fechaPago: r[4] || '',
      mesActivo: r[5] || '',
    }))
}

export async function agregarGastoFijo({ concepto, monto, semana }) {
  await sheetsAppend('GASTOS FIJOS!A1', [[concepto, monto, semana, 'FALSE', '', '']])
}

export async function editarGastoFijo(rowNum, { concepto, monto, semana }) {
  // Conserva pagado/fechaPago/mesActivo, solo actualiza concepto/monto/semana
  const data = await sheetsGet(`GASTOS FIJOS!A${rowNum}:F${rowNum}`)
  const row = (data.values || [[]])[0]
  await sheetsUpdate(`GASTOS FIJOS!A${rowNum}:F${rowNum}`, [[
    concepto, monto, semana,
    row[3] || 'FALSE', row[4] || '', row[5] || ''
  ]])
}

export async function eliminarGastoFijo(rowNum) {
  await sheetsUpdate(`GASTOS FIJOS!A${rowNum}:F${rowNum}`, [['', '', '', '', '', '']])
}

export async function togglePagoGastoFijo(rowNum, pagado, mesActivo) {
  const now = new Date()
  const fecha = now.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })
  const data = await sheetsGet(`GASTOS FIJOS!A${rowNum}:F${rowNum}`)
  const row = (data.values || [[]])[0]
  await sheetsUpdate(`GASTOS FIJOS!A${rowNum}:F${rowNum}`, [[
    row[0] || '', row[1] || '', row[2] || '',
    pagado ? 'TRUE' : 'FALSE',
    pagado ? fecha : '',
    mesActivo,
  ]])
}

export async function cerrarMesGastosFijos(gastos, mesNuevo) {
  // 1. Guardar snapshot en GASTOS FIJOS LOG
  const mesAnterior = gastos[0]?.mesActivo || ''
  const filas = gastos.map(g => [
    mesAnterior,
    g.concepto, g.monto, g.semana,
    g.pagado ? 'TRUE' : 'FALSE',
    g.fechaPago || '',
  ])
  if (filas.length > 0) {
    await sheetsAppend('GASTOS FIJOS LOG!A1', filas)
  }

  // 2. Resetear pagados, arrastrar no pagados al mes nuevo
  await Promise.all(gastos.map(g =>
    sheetsUpdate(`GASTOS FIJOS!A${g.rowNum}:F${g.rowNum}`, [[
      g.concepto, g.monto, g.semana,
      'FALSE', '', mesNuevo,
    ]])
  ))
}

// ── Gastos de caja (movimientos de efectivo registrados por los empleados) ──
// Hoja: GASTOS CAJA · A:ID  B:FECHA  C:HORA  D:EMPLEADO  E:TIPO (SALIDA/ENTRADA)
//                     F:CATEGORIA  G:DETALLE  H:MONTO  I:ANULADO  J:REGISTRADO DESDE
const HOJA_GASTOS_CAJA = 'GASTOS CAJA'
const ENCABEZADOS_GASTOS_CAJA = ['ID', 'FECHA', 'HORA', 'EMPLEADO', 'TIPO', 'CATEGORIA', 'DETALLE', 'MONTO', 'ANULADO', 'REGISTRADO DESDE']
let _hojaGastosLista = false

// Crea la hoja GASTOS CAJA con sus encabezados si todavía no existe
async function asegurarHojaGastosCaja() {
  if (_hojaGastosLista) return
  const token = await getAccessToken()
  const metaRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?fields=sheets.properties.title`, { headers: { Authorization: `Bearer ${token}` } })
  if (!metaRes.ok) throw new Error(`Sheets META error: ${metaRes.status}`)
  const meta = await metaRes.json()
  const existe = (meta.sheets || []).some(s => s.properties?.title === HOJA_GASTOS_CAJA)
  if (!existe) {
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}:batchUpdate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: [{ addSheet: { properties: { title: HOJA_GASTOS_CAJA } } }] }),
    })
    if (!res.ok) throw new Error(`Sheets ADD SHEET error: ${res.status}`)
    await sheetsUpdate(`${HOJA_GASTOS_CAJA}!A1:J1`, [ENCABEZADOS_GASTOS_CAJA])
  }
  _hojaGastosLista = true
}

function mapGastoCaja(r, idx) {
  return {
    rowNum: idx + 2, id: r[0] || '', fecha: r[1] || '', hora: r[2] || '',
    empleado: r[3] || '', tipo: (r[4] || 'SALIDA').toUpperCase(), categoria: r[5] || '',
    detalle: r[6] || '', monto: parsePrecio(r[7]),
    anulado: r[8] === 'TRUE' || r[8] === true, registradoDesde: r[9] || '',
  }
}

// Movimientos de caja del día (incluye anulados, marcados con anulado=true).
// Si la hoja todavía no existe devuelve [] (se crea al registrar el primer gasto).
export async function getGastosCajaHoy() {
  let data
  try { data = await sheetsGet(`${HOJA_GASTOS_CAJA}!A2:J`) }
  catch (e) { if (String(e.message).includes('400')) return []; throw e }
  const { fecha } = getArgentinaDate()
  return (data.values || []).map(mapGastoCaja).filter(g => g.id && g.fecha === fecha)
}

// Todos los movimientos de la caja (para "Plata por persona")
export async function getGastosCajaTodos() {
  let data
  try { data = await sheetsGet(`${HOJA_GASTOS_CAJA}!A2:J`) }
  catch (e) { if (String(e.message).includes('400')) return []; throw e }
  return (data.values || []).map(mapGastoCaja).filter(g => g.id)
}

// ── PAYWAY ACREDITACIONES: lo que acreditó el posnet blanco cada día (del calendario de pagos de Payway) ──
// A FECHA (d/m/aaaa) · B MONTO (neto acreditado) · C NOTA · D USUARIO. Si hay varias filas del mismo día, vale la última.
const HOJA_PAYWAY = 'PAYWAY ACREDITACIONES'
let _paywayOk = null
function asegurarPayway() {
  if (!_paywayOk) _paywayOk = planilla(SHEET_ID).asegurarHojas({ [HOJA_PAYWAY]: ['FECHA', 'MONTO', 'NOTA', 'USUARIO'] }).catch(e => { _paywayOk = null; throw e })
  return _paywayOk
}
export async function getAcreditacionesPayway() {
  await asegurarPayway()
  const rows = (await sheetsGet(`'${HOJA_PAYWAY}'!A2:D`)).values || []
  const out = {}
  for (const r of rows) {
    const [d, m, a] = String(r[0] || '').replace(/^'/, '').split('/').map(Number)
    if (!d || !m || !a || String(r[1] ?? '').trim() === '') continue
    out[`${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`] = { monto: parsePrecio(r[1]), estimado: /ESTIMADO/i.test(String(r[2] || '')) }
  }
  return out
}
// filas: [{ iso, monto, estimado }] (del calendario de Payway). Se agregan todas juntas; vale la última de cada día.
export async function guardarCalendarioPayway(filas, usuario = '') {
  if (!filas.length) return
  await asegurarPayway()
  await sheetsAppend(`'${HOJA_PAYWAY}'!A1`, filas.map(f => { const [a, m, d] = f.iso.split('-').map(Number); return [`'${d}/${m}/${a}`, Math.round(f.monto * 100) / 100, f.estimado ? 'ESTIMADO (calendario Payway)' : 'PAGADO (calendario Payway)', usuario] }))
}
// ── AHORROS: pozo de liquidez inmediata y CEDEARs (Más → Presupuesto, solo Admin) ──
// A FECHA · B TIPO (POZO / CEDEARS) · C MONEDA (ARS USD BRL EUR) · D MONTO · E COTIZACION (pesos por unidad)
// · F NOTA · G USUARIO. Cada carga agrega filas; vale la última de cada tipo y moneda.
const HOJA_AHORROS = 'AHORROS'
let _ahorrosOk = null
function asegurarAhorros() {
  if (!_ahorrosOk) _ahorrosOk = planilla(SHEET_ID).asegurarHojas({ [HOJA_AHORROS]: ['FECHA', 'TIPO', 'MONEDA', 'MONTO', 'COTIZACION', 'NOTA', 'USUARIO'] }).catch(e => { _ahorrosOk = null; throw e })
  return _ahorrosOk
}
export async function getAhorros() {
  await asegurarAhorros()
  const rows = (await sheetsGet(`'${HOJA_AHORROS}'!A2:G`)).values || []
  const ult = {}
  for (const r of rows) {
    const tipo = String(r[1] || '').trim().toUpperCase(), moneda = String(r[2] || '').trim().toUpperCase()
    if (!tipo || !moneda) continue
    ult[`${tipo}|${moneda}`] = { fecha: String(r[0] || '').replace(/^'/, ''), tipo, moneda, monto: parsePrecio(r[3]), cotizacion: parsePrecio(r[4]) || (moneda === 'ARS' ? 1 : 0), nota: String(r[5] || ''), usuario: String(r[6] || '') }
  }
  return Object.values(ult)
}
// filas: [{ tipo, moneda, monto, cotizacion, nota }]
export async function guardarAhorros(filas, usuario = '') {
  if (!filas.length) return
  await asegurarAhorros()
  const { fecha } = getArgentinaDate()
  await sheetsAppend(`'${HOJA_AHORROS}'!A1`, filas.map(f => [`'${fecha}`, f.tipo, f.moneda, Math.round((Number(f.monto) || 0) * 100) / 100, Number(f.cotizacion) || '', f.nota || '', usuario]))
}

export async function guardarAcreditacionPayway(iso, monto, usuario = '', nota = '') {
  await asegurarPayway()
  const [a, m, d] = iso.split('-').map(Number)
  await sheetsAppend(`'${HOJA_PAYWAY}'!A1`, [[`'${d}/${m}/${a}`, monto === '' ? '' : Math.round(monto * 100) / 100, nota, usuario]])
}

export async function registrarGastoCaja({ empleado, tipo, categoria, detalle, monto, registradoDesde = '' }) {
  await asegurarHojaGastosCaja()
  const dt = getArgentinaDate()
  const data = await sheetsGet(`${HOJA_GASTOS_CAJA}!A2:A`)
  const prefix = `G${String(dt.raw.getFullYear()).slice(2)}${String(dt.raw.getMonth()+1).padStart(2,'0')}${String(dt.raw.getDate()).padStart(2,'0')}`
  const idsHoy = new Set((data.values || []).map(r => r[0]).filter(id => id?.startsWith(prefix)))
  let seq = idsHoy.size + 1
  while (idsHoy.has(`${prefix}-${String(seq).padStart(3,'0')}`)) seq++
  const id = `${prefix}-${String(seq).padStart(3,'0')}`
  const row = [id, `'${dt.fecha}`, `'${dt.hora}`, empleado, tipo, categoria, detalle || '', Math.round(Number(monto) || 0), 'FALSE', registradoDesde]
  await sheetsAppend(`${HOJA_GASTOS_CAJA}!A1`, [row])
  await registrarLog({ accion: 'GASTO_CAJA_REGISTRADO', detalle: `${tipo} · ${categoria}${detalle ? ` (${detalle})` : ''} · $${Math.round(Number(monto) || 0).toLocaleString('es-AR')}`, idReferencia: id, empleado, resultado: 'OK' })
  return id
}

export async function anularGastoCaja(id, empleado = '') {
  // Busca la fila por ID (no por posición) para no anular otra fila por error
  const data = await sheetsGet(`${HOJA_GASTOS_CAJA}!A2:A`)
  const idx = (data.values || []).findIndex(r => r[0] === id)
  if (idx < 0) throw new Error('No se encontró el movimiento')
  await sheetsUpdate(`${HOJA_GASTOS_CAJA}!I${idx + 2}`, [['TRUE']])
  await registrarLog({ accion: 'GASTO_CAJA_ANULADO', detalle: `Movimiento ${id} anulado`, idReferencia: id, empleado, resultado: 'OK' })
}

// ── Tutoriales (links a instructivos para los empleados) ─────────────────────
// Hoja: TUTORIALES · A:ID  B:FECHA  C:HORA  D:TITULO  E:DESCRIPCION  F:LINK  G:SUBIDO POR  H:ACTIVO
// Los cargan los Admin; los ven todos, del más nuevo al más viejo.
const HOJA_TUTORIALES = 'TUTORIALES'
const ENCABEZADOS_TUTORIALES = ['ID', 'FECHA', 'HORA', 'TITULO', 'DESCRIPCION', 'LINK', 'SUBIDO POR', 'ACTIVO']
let _hojaTutorialesLista = false

async function asegurarHojaTutoriales() {
  if (_hojaTutorialesLista) return
  const token = await getAccessToken()
  const metaRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?fields=sheets.properties.title`, { headers: { Authorization: `Bearer ${token}` } })
  if (!metaRes.ok) throw new Error(`Sheets META error: ${metaRes.status}`)
  const meta = await metaRes.json()
  const existe = (meta.sheets || []).some(s => s.properties?.title === HOJA_TUTORIALES)
  if (!existe) {
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}:batchUpdate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: [{ addSheet: { properties: { title: HOJA_TUTORIALES } } }] }),
    })
    if (!res.ok) throw new Error(`Sheets ADD SHEET error: ${res.status}`)
    await sheetsUpdate(`${HOJA_TUTORIALES}!A1:H1`, [ENCABEZADOS_TUTORIALES])
  }
  _hojaTutorialesLista = true
}

// "dd/mm/aaaa" + "hh:mm:ss" → milisegundos (para ordenar por fecha de subida)
function fechaHoraAMs(fecha, hora) {
  const [d, m, a] = String(fecha || '').split('/').map(Number)
  const [hh = 0, mm = 0, ss = 0] = String(hora || '').split(':').map(Number)
  if (!d || !m || !a) return 0
  return new Date(a, m - 1, d, hh, mm, ss).getTime()
}

// Tutoriales activos, del más nuevo al más viejo. Si la hoja no existe todavía devuelve [].
export async function getTutoriales() {
  let data
  try { data = await sheetsGet(`${HOJA_TUTORIALES}!A2:I`) }
  catch (e) { if (String(e.message).includes('400')) return []; throw e }
  return (data.values || [])
    .map(r => ({
      id: r[0] || '', fecha: r[1] || '', hora: r[2] || '', titulo: r[3] || '',
      descripcion: r[4] || '', link: r[5] || '', subidoPor: r[6] || '',
      activo: !(r[7] === 'FALSE' || r[7] === false),
      // Columna I "SOLO ADMIN": los ven solo los Admin (ej. los de Pagos, con gastos y sueldos)
      soloAdmin: r[8] === true || String(r[8] || '').toUpperCase() === 'TRUE',
    }))
    .filter(t => t.id && t.link && t.activo)
    .map(t => ({ ...t, ms: fechaHoraAMs(t.fecha, t.hora) }))
    .sort((a, b) => b.ms - a.ms)
}

// Tutoriales que ya vio este dispositivo (para el aviso de tutoriales nuevos). El que sube un
// tutorial desde la app lo marca como visto en su dispositivo: a quien lo subió no le avisa.
export const CLAVE_TUTORIALES_VISTOS = 'tb_tutoriales_vistos'
export function leerTutorialesVistos(persona = '') { try { const v = JSON.parse(localStorage.getItem(clavePersona(CLAVE_TUTORIALES_VISTOS, persona))); return Array.isArray(v) ? v : null } catch { return null } }
export function guardarTutorialesVistos(ids, persona = '') { try { localStorage.setItem(clavePersona(CLAVE_TUTORIALES_VISTOS, persona), JSON.stringify([...new Set(ids)])) } catch {} }

export async function agregarTutorial({ titulo, descripcion = '', link, subidoPor = '', soloAdmin = false }) {
  await asegurarHojaTutoriales()
  const dt = getArgentinaDate()
  const data = await sheetsGet(`${HOJA_TUTORIALES}!A2:A`)
  const ids = new Set((data.values || []).map(r => r[0]))
  let seq = ids.size + 1
  while (ids.has(`T${String(seq).padStart(3, '0')}`)) seq++
  const id = `T${String(seq).padStart(3, '0')}`
  if (soloAdmin) {
    const enc = ((await sheetsGet(`${HOJA_TUTORIALES}!I1`)).values || [])[0] || []
    if (!enc[0]) await sheetsUpdate(`${HOJA_TUTORIALES}!I1`, [['SOLO ADMIN']])
  }
  await sheetsAppend(`${HOJA_TUTORIALES}!A1`, [[id, `'${dt.fecha}`, `'${dt.hora}`, titulo, descripcion, link, subidoPor, 'TRUE', soloAdmin ? 'TRUE' : '']])
  for (const k of clavesDe(CLAVE_TUTORIALES_VISTOS)) {
    const persona = k.includes('::') ? k.split('::')[1] : ''
    const vistos = leerTutorialesVistos(persona)
    if (vistos) guardarTutorialesVistos([...vistos, id], persona)
  }
  await registrarLog({ accion: 'TUTORIAL_AGREGADO', detalle: `${titulo}${soloAdmin ? ' (solo Admin)' : ''}`, idReferencia: id, empleado: subidoPor, resultado: 'OK' })
  return id
}

// No se borra la fila: queda en la planilla con ACTIVO = FALSE
export async function quitarTutorial(id, empleado = '') {
  const data = await sheetsGet(`${HOJA_TUTORIALES}!A2:A`)
  const idx = (data.values || []).findIndex(r => r[0] === id)
  if (idx < 0) throw new Error('No se encontró el tutorial')
  await sheetsUpdate(`${HOJA_TUTORIALES}!H${idx + 2}`, [['FALSE']])
  await registrarLog({ accion: 'TUTORIAL_QUITADO', detalle: `Tutorial ${id} quitado`, idReferencia: id, empleado, resultado: 'OK' })
}

// ── Monotributo: ingresos por posnet cargados a mano ─────────────────────────
// Hoja MONOTRIBUTO POSNET · A:MES (aaaa-mm)  B:AMARILLO  C:BLANCO  D:NOTA
// Sirve para los meses en que la app no registraba el posnet: se cargan los totales reales de cada
// titular (de las liquidaciones del posnet o de ARCA). Si un mes está cargado acá, se usa este valor.
const HOJA_MONO = 'MONOTRIBUTO POSNET'
export async function getMonotributoManual() {
  let data
  try { data = await sheetsGet(`${HOJA_MONO}!A2:D`) }
  catch (e) {
    if (!String(e.message).includes('400')) throw e
    // La hoja no existe: se crea con los encabezados para poder completarla
    try {
      const token = await getAccessToken()
      await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}:batchUpdate`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests: [{ addSheet: { properties: { title: HOJA_MONO } } }] }),
      })
      await sheetsUpdate(`${HOJA_MONO}!A1:D1`, [['MES (aaaa-mm)', 'AMARILLO', 'BLANCO', 'NOTA']])
    } catch (e2) { console.error(e2) }
    return {}
  }
  const out = {}
  ;(data.values || []).forEach(r => {
    let mes = String(r[0] || '').trim().replace(/^'/, '')
    const m1 = mes.match(/^(\d{4})-(\d{1,2})$/), m2 = mes.match(/^(\d{1,2})\/(\d{4})$/)
    if (m1) mes = `${m1[1]}-${m1[2].padStart(2, '0')}`
    else if (m2) mes = `${m2[2]}-${m2[1].padStart(2, '0')}`
    else return
    if (r[1] === undefined && r[2] === undefined) return
    out[mes] = { amarillo: parsePrecio(r[1]), blanco: parsePrecio(r[2]), nota: r[3] || '' }
  })
  return out
}

// ── Avisos de artículos (anotaciones de los empleados para que los admin revisen) ──
// Hoja AVISOS ARTICULOS · A:ID  B:FECHA  C:HORA  D:ID ARTICULO  E:NOMBRE  F:TIPO  G:DETALLE  H:EMPLEADO
//                         I:ESTADO (PENDIENTE/RESUELTO)  J:RESUELTO POR  K:FECHA RESUELTO  L:NOTA RESOLUCIÓN
const HOJA_AVISOS = 'AVISOS ARTICULOS'
const ENCABEZADOS_AVISOS = ['ID', 'FECHA', 'HORA', 'ID ARTICULO', 'NOMBRE', 'TIPO', 'DETALLE', 'EMPLEADO', 'ESTADO', 'RESUELTO POR', 'FECHA RESUELTO', 'NOTA RESOLUCIÓN']
export const TIPOS_AVISO = ['Producto duplicado', 'Falta foto / foto incorrecta', 'No se pudo contar', 'Nombre o precio incorrecto', 'Otro']
let _hojaAvisosLista = false

async function asegurarHojaAvisos() {
  if (_hojaAvisosLista) return
  const token = await getAccessToken()
  const metaRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?fields=sheets.properties.title`, { headers: { Authorization: `Bearer ${token}` } })
  if (!metaRes.ok) throw new Error(`Sheets META error: ${metaRes.status}`)
  const meta = await metaRes.json()
  if (!(meta.sheets || []).some(s => s.properties?.title === HOJA_AVISOS)) {
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}:batchUpdate`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: [{ addSheet: { properties: { title: HOJA_AVISOS } } }] }),
    })
    if (!res.ok) throw new Error(`Sheets ADD SHEET error: ${res.status}`)
    await sheetsUpdate(`${HOJA_AVISOS}!A1:L1`, [ENCABEZADOS_AVISOS])
  }
  _hojaAvisosLista = true
}

export async function getAvisosArticulos() {
  let data
  try { data = await sheetsGet(`${HOJA_AVISOS}!A2:L`) }
  catch (e) { if (String(e.message).includes('400')) return []; throw e }
  return (data.values || []).map((r, i) => [r, i]).filter(([r]) => r[0]).map(([r, i]) => ({
    fila: i + 2, id: r[0], fecha: r[1] || '', hora: r[2] || '', articuloId: r[3] || '', nombre: r[4] || '',
    tipo: r[5] || '', detalle: r[6] || '', empleado: r[7] || '', estado: (r[8] || 'PENDIENTE').toUpperCase(),
    resueltoPor: r[9] || '', fechaResuelto: r[10] || '', notaResolucion: r[11] || '',
    ms: fechaHoraAMsAR(r[1], r[2]),
  }))
}

export async function registrarAvisoArticulo({ articulo, tipo, detalle = '', empleado = '' }) {
  if (!tipo || (tipo === 'Otro' && !detalle.trim())) throw new Error('FALTA_DETALLE')
  await asegurarHojaAvisos()
  const dt = getArgentinaDate()
  const data = await sheetsGet(`${HOJA_AVISOS}!A2:A`)
  const prefix = `AV${String(dt.raw.getFullYear()).slice(2)}${String(dt.raw.getMonth()+1).padStart(2,'0')}${String(dt.raw.getDate()).padStart(2,'0')}`
  const ids = new Set((data.values || []).map(r => r[0]).filter(x => x?.startsWith(prefix)))
  let seq = ids.size + 1
  while (ids.has(`${prefix}-${String(seq).padStart(3,'0')}`)) seq++
  const id = `${prefix}-${String(seq).padStart(3,'0')}`
  await sheetsAppend(`${HOJA_AVISOS}!A1`, [[id, `'${dt.fecha}`, `'${dt.hora}`, articulo.id, articulo.nombre, tipo, detalle.trim(), empleado, 'PENDIENTE', '', '', '']])
  await registrarLog({ accion: 'AVISO_ARTICULO', detalle: `${articulo.id} · ${tipo}${detalle ? ` (${detalle.trim()})` : ''}`, idReferencia: id, empleado, resultado: 'OK' })
  return id
}

export async function resolverAvisoArticulo({ id, nota = '', quien = '' }) {
  const data = await sheetsGet(`${HOJA_AVISOS}!A2:A`)
  const idx = (data.values || []).findIndex(r => r[0] === id)
  if (idx < 0) throw new Error('No se encontró el aviso')
  const dt = getArgentinaDate()
  await sheetsUpdate(`${HOJA_AVISOS}!I${idx + 2}:L${idx + 2}`, [['RESUELTO', quien, `'${dt.fecha} ${String(dt.hora).slice(0, 5)}`, nota.trim()]])
  await registrarLog({ accion: 'AVISO_RESUELTO', detalle: `Aviso ${id} resuelto${nota ? ` (${nota.trim()})` : ''}`, idReferencia: id, empleado: quien, resultado: 'OK' })
}

// ── Facturas de proveedores escaneadas ───────────────────────────────────────
// Hoja MEMORIA FACTURAS · A:PROVEEDOR  B:CODIGO  C:DESCRIPCION  D:ARTICULO  E:ACTUALIZADO  F:QUIEN
// Cada vez que se confirma una factura escaneada, se guarda qué artículo es cada renglón del proveedor:
// la próxima vez que llegue el mismo código o descripción, se asigna solo. Si hay repetidos, gana el último.
const HOJA_MEMORIA = 'MEMORIA FACTURAS'
const ENCABEZADOS_MEMORIA = ['PROVEEDOR', 'CODIGO', 'DESCRIPCION', 'ARTICULO', 'ACTUALIZADO', 'QUIEN']
let _hojaMemoriaLista = false
async function asegurarHojaMemoria() {
  if (_hojaMemoriaLista) return
  const token = await getAccessToken()
  const metaRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?fields=sheets.properties.title`, { headers: { Authorization: `Bearer ${token}` } })
  if (!metaRes.ok) throw new Error(`Sheets META error: ${metaRes.status}`)
  const meta = await metaRes.json()
  if (!(meta.sheets || []).some(s => s.properties?.title === HOJA_MEMORIA)) {
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}:batchUpdate`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: [{ addSheet: { properties: { title: HOJA_MEMORIA } } }] }),
    })
    if (!res.ok) throw new Error(`Sheets ADD SHEET error: ${res.status}`)
    await sheetsUpdate(`${HOJA_MEMORIA}!A1:F1`, [ENCABEZADOS_MEMORIA])
  }
  _hojaMemoriaLista = true
}

// ── Códigos de proveedor ───────────────────────────────────────────────────
// El código que usa cada proveedor para un producto, asociado a nuestro artículo (TB…). Se guardan en
// MEMORIA FACTURAS (la misma memoria que usa Escanear factura): PROVEEDOR, CODIGO, DESCRIPCION, ARTICULO.
// Con eso, en todos los buscadores se puede escribir o escanear indistintamente nuestro código o el del
// proveedor, y al leer una factura se reconoce el producto. Lo último cargado gana.
let _codProv = []                 // [{ proveedor, codigo, articuloId, descripcion }]
let _codProvPorCodigo = {}        // CODIGO normalizado → ID ARTICULO
let _codProvTexto = {}            // ID ARTICULO → "COD1 COD2…" (para buscar)
let _codProvPromesa = null
function normCod(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '') }
function armarCodigosProveedor(lista) {
  const ult = new Map()   // proveedor+código → entrada (la última)
  for (const e of lista) { const c = normCod(e.codigo); if (!c) continue; ult.set(`${normNombre(e.proveedor)}|${c}`, { ...e, codigo: String(e.codigo).replace(/^'/, '').trim() }) }
  _codProv = [...ult.values()].filter(e => e.articuloId)
  _codProvPorCodigo = {}; _codProvTexto = {}
  for (const e of _codProv) {
    const c = normCod(e.codigo)
    _codProvPorCodigo[c] = e.articuloId
    const id = idCanonico(e.articuloId)
    _codProvTexto[id] = `${_codProvTexto[id] || ''} ${c}`
  }
}
// Se llama al cargar los artículos (una lectura). forzar: vuelve a leer la hoja.
export function cargarCodigosProveedor(forzar = false) {
  if (!_codProvPromesa || forzar) {
    _codProvPromesa = filasMemoria().then(f => { armarCodigosProveedor(f); return _codProv })
      .catch(e => { console.warn('No se pudieron leer los códigos de proveedor', e); _codProvPromesa = null; return [] })
  }
  return _codProvPromesa
}
// Códigos de proveedor de un artículo: [{ proveedor, codigo, descripcion }]
export const textoCodigosProv = id => _codProvTexto[idCanonico(id)] || ''
export const proveedoresConCodigo = () => [...new Set(_codProv.map(e => String(e.proveedor).trim()).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'es'))
export const codigosDeArticulo = id => _codProv.filter(e => idCanonico(e.articuloId) === id)
// ¿Lo buscado (3+ caracteres) está en algún código de proveedor de este artículo?
export function coincideCodigoProv(id, q) {
  const t = normCod(q)
  return t.length >= 3 && !!_codProvTexto[id]?.includes(t)
}
// El código que este proveedor usa para este artículo ('' si no hay)
export function codigoDelProveedor(id, proveedor) {
  const n = normNombre(proveedor)
  const l = _codProv.filter(e => idCanonico(e.articuloId) === id && normNombre(e.proveedor) === n)
  return l.length ? l[l.length - 1].codigo : ''
}
// Asocia el código de un proveedor a un artículo (si ya estaba igual, no hace nada)
export async function agregarCodigoProveedor({ proveedor, codigo, articuloId, descripcion = '', quien = '' }) {
  const c = String(codigo || '').trim()
  if (!c || !articuloId || !String(proveedor || '').trim()) return false
  await cargarCodigosProveedor()
  const ya = _codProv.find(e => normCod(e.codigo) === normCod(c) && normNombre(e.proveedor) === normNombre(proveedor))
  if (ya && idCanonico(ya.articuloId) === idCanonico(articuloId)) return false
  await guardarMemoriaFacturas([{ proveedor: String(proveedor).trim(), codigo: c, descripcion, articuloId }], quien)
  armarCodigosProveedor([..._codProv, { proveedor: String(proveedor).trim(), codigo: c, descripcion, articuloId }])
  await registrarLog({ accion: 'CODIGO_PROVEEDOR_AGREGADO', detalle: `${proveedor} · ${c} → ${articuloId}${ya ? ` (antes ${ya.articuloId})` : ''}`, idReferencia: articuloId, empleado: quien, resultado: 'OK' })
  return true
}
// Código del proveedor de un renglón de PAGOS ya cargado (columna V)
export async function guardarCodigoProveedorPago(rowNum, codigo) {
  await asegurarColumnaCodigoProveedor()
  await sheetsUpdate(`PAGOS!V${rowNum}`, [[codigo ? `'${String(codigo).trim()}` : '']])
}
// Quita la asociación (deja vacío el artículo en esas filas de MEMORIA FACTURAS)
export async function quitarCodigoProveedor({ proveedor, codigo, quien = '' }) {
  const filas = await filasMemoria(true)
  const cambios = filas.filter(f => f.articuloId && normCod(f.codigo) === normCod(codigo) && normNombre(f.proveedor) === normNombre(proveedor))
    .map(f => ({ range: `${HOJA_MEMORIA}!D${f.fila}`, values: [['']] }))
  await sheetsBatchUpdate(cambios)
  await cargarCodigosProveedor(true)
  await registrarLog({ accion: 'CODIGO_PROVEEDOR_QUITADO', detalle: `${proveedor} · ${codigo}`, empleado: quien, resultado: 'OK' })
}
async function filasMemoria(conVacios = false) {
  let data
  try { data = await sheetsGet(`${HOJA_MEMORIA}!A2:F`) }
  catch (e) { if (String(e.message).includes('400')) return []; throw e }
  return (data.values || []).map((r, i) => ({ fila: i + 2, proveedor: r[0] || '', codigo: String(r[1] || '').replace(/^'/, ''), descripcion: r[2] || '', articuloId: r[3] || '' }))
    .filter(f => f.proveedor && (conVacios || f.articuloId))
}

export async function getMemoriaFacturas() {
  let data
  try { data = await sheetsGet(`${HOJA_MEMORIA}!A2:F`) }
  catch (e) { if (String(e.message).includes('400')) return []; throw e }
  return (data.values || []).filter(r => r[0] && r[3]).map(r => ({ proveedor: r[0], codigo: r[1] || '', descripcion: r[2] || '', articuloId: r[3] }))
}

export async function guardarMemoriaFacturas(entradas, quien = '') {
  if (!entradas.length) return
  await asegurarHojaMemoria()
  const dt = getArgentinaDate()
  await sheetsAppend(`${HOJA_MEMORIA}!A1`, entradas.map(e => [e.proveedor, e.codigo ? `'${e.codigo}` : '', e.descripcion || '', e.articuloId, `'${dt.fecha} ${dt.hora}`, quien]))
  // Los códigos nuevos quedan disponibles enseguida en los buscadores
  if (entradas.some(e => e.codigo)) armarCodigosProveedor([..._codProv, ...entradas.filter(e => e.codigo)])
}

// Carga todos los renglones de una factura como pagos de MERCADERÍA de una sola vez (una sola
// escritura en PAGOS y otra en INGRESOS, con IDs seguidos). montoPagado de cada renglón ya viene repartido.
export async function registrarPagosLote({ renglones, fechaIngreso, fechaPago, proveedor, descripcion = '', empleado = '', comprobante = '' }) {
  if (!renglones.length) return []
  await asegurarModificadoPagos()
  await asegurarModificadoIngresos()
  await asegurarColumnasCompra()
  const compra = await generarIdCompra()
  const extra = [compra, comprobante ? `'${comprobante}` : '']
  const dt = getArgentinaDate()
  const data = await sheetsGet('PAGOS!A2:A')
  const prefix = `P${String(dt.raw.getFullYear()).slice(2)}${String(dt.raw.getMonth()+1).padStart(2,'0')}${String(dt.raw.getDate()).padStart(2,'0')}`
  const usados = new Set((data.values || []).map(r => r[0]).filter(id => id?.startsWith(prefix)))
  let seq = usados.size + 1
  const ids = renglones.map(() => { while (usados.has(`${prefix}-${String(seq).padStart(3,'0')}`)) seq++; const id = `${prefix}-${String(seq).padStart(3,'0')}`; usados.add(id); return id })
  const mod = ahoraModificado()
  const filas = renglones.map((r, k) => {
    const cant = Number(r.cantidad) || 0, cu = Math.round((Number(r.costoUnitario) || 0) * 100) / 100
    return [ids[k], 'MERCADERÍA', fechaIngreso ? `'${fechaIngreso}` : '', r.pagado || r.montoPagado > 0 ? (fechaPago ? `'${fechaPago}` : '') : '', r.articuloId, r.articuloNombre, cant, cu, Math.round(cant * cu * 100) / 100, descripcion, proveedor || '', Math.round((Number(r.montoPagado) || 0) * 100) / 100, r.pagado ? 'TRUE' : 'FALSE', empleado || '', 'FALSE', mod, ...extra]
  })
  // Código del proveedor de cada renglón (columna V)
  if (renglones.some(r => r.codigoProveedor)) {
    await asegurarColumnaCodigoProveedor()
    filas.forEach((f, k) => { const c = String(renglones[k].codigoProveedor || '').trim(); if (c) { while (f.length < 21) f.push(''); f.push(`'${c}`) } })
  }
  await sheetsAppend('PAGOS!A1', filas)
  if (fechaIngreso) {
    await sheetsAppend('INGRESOS!A1', filas.map(f => [`I${f[0].slice(1)}`, `'${fechaIngreso}`, `'${dt.hora}`, f[4], f[5], f[6], f[7], f[8], proveedor || '', empleado || '', false, mod, ...extra]))
  }
  const total = filas.reduce((s, f) => s + f[8], 0)
  await registrarLog({ accion: 'FACTURA_ESCANEADA', detalle: `${compra} · ${proveedor} · ${descripcion} · ${filas.length} renglón(es) · $${Math.round(total).toLocaleString('es-AR')}`, idReferencia: ids[0], empleado, resultado: 'OK' })
  marcarPagosPropios(ids)
  return ids
}

// ── Promos configurables ──────────────────────────────────────────────────────
// Hoja PROMOS: A ID · B NOMBRE · C TIPO (CANTIDAD / COMBINACION / KIT) · D ARTICULOS A · E ARTICULOS B
// F CANTIDAD · G PRECIO · H PORCENTAJE · I DESDE · J HASTA · K ESTADO (ACTIVA / PAUSADA / TERMINADA)
// L CREADA POR · M CREADA EL · N HISTORIAL ("31/10/2026 22:50 Adrián: pausó | …")
// Las promos fijas de la app (imanes, alfajores) se pausan con una fila FIJA-… en ESTADO PAUSADA.
const HOJA_PROMOS = 'PROMOS'
const ENCABEZADOS_PROMOS = ['ID', 'NOMBRE', 'TIPO', 'ARTICULOS A', 'ARTICULOS B', 'CANTIDAD', 'PRECIO', 'PORCENTAJE', 'DESDE', 'HASTA', 'ESTADO', 'CREADA POR', 'CREADA EL', 'HISTORIAL']
let _hojaPromosLista = false
async function asegurarHojaPromos() {
  if (_hojaPromosLista) return
  const token = await getAccessToken()
  const metaRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?fields=sheets.properties.title`, { headers: { Authorization: `Bearer ${token}` } })
  if (!metaRes.ok) throw new Error(`Sheets META error: ${metaRes.status}`)
  const meta = await metaRes.json()
  if (!(meta.sheets || []).some(s => s.properties?.title === HOJA_PROMOS)) {
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}:batchUpdate`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: [{ addSheet: { properties: { title: HOJA_PROMOS } } }] }),
    })
    if (!res.ok) throw new Error(`Sheets ADD SHEET error: ${res.status}`)
    await sheetsUpdate(`${HOJA_PROMOS}!A1:N1`, [ENCABEZADOS_PROMOS])
  }
  _hojaPromosLista = true
}
const listaIds = t => String(t || '').split(/[,\s]+/).map(x => x.trim()).filter(Boolean)

export async function getPromos() {
  let data
  try { data = await sheetsGet(`${HOJA_PROMOS}!A2:N`) }
  catch (e) { if (String(e.message).includes('400')) return []; throw e }
  return (data.values || []).map((r, i) => [r, i]).filter(([r]) => r[0]).map(([r, i]) => ({
    fila: i + 2, id: String(r[0]).trim(), nombre: r[1] || '', tipo: String(r[2] || '').toUpperCase().trim(),
    articulosA: listaIds(r[3]), articulosB: listaIds(r[4]),
    cantidad: parseMonto(r[5]) || 0, precio: parseMonto(r[6]) || 0, porcentaje: parseMonto(r[7]) || 0,
    desde: String(r[8] || '').replace(/^'/, ''), hasta: String(r[9] || '').replace(/^'/, ''),
    estado: String(r[10] || 'ACTIVA').toUpperCase().trim(),
    creadaPor: r[11] || '', creadaEl: String(r[12] || '').replace(/^'/, ''), historial: r[13] || '',
  }))
}

// promo: { id? (si es edición), nombre, tipo, articulosA, articulosB, cantidad, precio, porcentaje, desde, hasta }
export async function guardarPromo(promo, quien = '') {
  await asegurarHojaPromos()
  const dt = getArgentinaDate()
  const cuando = `${dt.fecha} ${String(dt.hora).slice(0, 5)}`
  const lista = await getPromos()
  const fila = v => [v.id, v.nombre.trim(), v.tipo, (v.articulosA || []).join(', '), (v.articulosB || []).join(', '),
    v.cantidad || '', v.precio || '', v.porcentaje || '', v.desde ? `'${v.desde}` : '', v.hasta ? `'${v.hasta}` : '']
  if (promo.id) {
    const ex = lista.find(p => p.id === promo.id)
    if (!ex) throw new Error('PROMO_NO_ENCONTRADA')
    const hist = [ex.historial, `${cuando} ${quien || 'Admin'}: editó`].filter(Boolean).join(' | ')
    await sheetsUpdate(`${HOJA_PROMOS}!A${ex.fila}:J${ex.fila}`, [fila(promo)])
    await sheetsUpdate(`${HOJA_PROMOS}!N${ex.fila}`, [[hist]])
    await registrarLog({ accion: 'PROMO_EDITADA', detalle: `${promo.id} · ${promo.nombre}`, idReferencia: promo.id, empleado: quien, resultado: 'OK' })
    return promo.id
  }
  const nums = lista.map(p => Number(String(p.id).replace(/^P/, ''))).filter(n => Number.isFinite(n))
  const id = `P${String((nums.length ? Math.max(...nums) : 0) + 1).padStart(3, '0')}`
  await sheetsAppend(`${HOJA_PROMOS}!A1`, [[...fila({ ...promo, id }), 'ACTIVA', quien || 'Admin', `'${cuando}`, `${cuando} ${quien || 'Admin'}: la creó`]])
  await registrarLog({ accion: 'PROMO_CREADA', detalle: `${id} · ${promo.nombre}`, idReferencia: id, empleado: quien, resultado: 'OK' })
  return id
}

// estado: ACTIVA / PAUSADA / TERMINADA. Para una promo fija (FIJA-IMANES…) crea su fila la primera vez.
export async function cambiarEstadoPromo(id, estado, quien = '', nombre = '') {
  await asegurarHojaPromos()
  const dt = getArgentinaDate()
  const cuando = `${dt.fecha} ${String(dt.hora).slice(0, 5)}`
  const verbo = { ACTIVA: 'la activó', PAUSADA: 'la pausó', TERMINADA: 'la terminó' }[estado] || estado
  const ex = (await getPromos()).find(p => p.id === id)
  if (!ex) {
    if (!id.startsWith('FIJA-')) throw new Error('PROMO_NO_ENCONTRADA')
    await sheetsAppend(`${HOJA_PROMOS}!A1`, [[id, nombre, 'FIJA', '', '', '', '', '', '', '', estado, quien || 'Admin', `'${cuando}`, `${cuando} ${quien || 'Admin'}: ${verbo}`]])
  } else {
    const hist = [ex.historial, `${cuando} ${quien || 'Admin'}: ${verbo}`].filter(Boolean).join(' | ')
    const extra = estado === 'TERMINADA' && !ex.hasta ? [[`'${dt.fecha}`]] : null
    await sheetsUpdate(`${HOJA_PROMOS}!K${ex.fila}`, [[estado]])
    await sheetsUpdate(`${HOJA_PROMOS}!N${ex.fila}`, [[hist]])
    if (extra) await sheetsUpdate(`${HOJA_PROMOS}!J${ex.fila}`, extra)
  }
  await registrarLog({ accion: 'PROMO_' + estado, detalle: `${id}${nombre ? ' · ' + nombre : ''}`, idReferencia: id, empleado: quien, resultado: 'OK' })
}

// ── AVISOS STOCK: qué decidieron los admin con cada producto por agotarse (ver src/lib/alertasStock.js) ──
// A ID ARTICULO · B ARTICULO · C DECISION (PEDIDO | SIN_PROVEEDOR | NO_COMPRAR) · D NIVEL (amarillo | rojo)
// E DIAS (lo que alcanzaba al decidir) · F STOCK · G FECHA · H HORA · I USUARIO
// J ULTIMO INGRESO (fila de INGRESOS más nueva del artículo al decidir: si entra otra, la decisión deja de valer)
// K ESTADO (VIGENTE | CERRADA) · L CIERRE (fecha y motivo)
// M INACTIVADO (NO_COMPRAR: fecha en que la app lo pasó a INACTIVO, al quedarse sin stock; vacío mientras le queden unidades)
const HOJA_AVISOS_STOCK = 'AVISOS STOCK'
const ENC_AVISOS_STOCK = ['ID ARTICULO', 'ARTICULO', 'DECISION', 'NIVEL', 'DIAS', 'STOCK', 'FECHA', 'HORA', 'USUARIO', 'ULTIMO INGRESO', 'ESTADO', 'CIERRE', 'INACTIVADO']
let _avisosStockOk = null
function asegurarAvisosStock() {
  if (!_avisosStockOk) _avisosStockOk = planilla(SHEET_ID).asegurarHojas({ [HOJA_AVISOS_STOCK]: ENC_AVISOS_STOCK }).catch(e => { _avisosStockOk = null; throw e })
  return _avisosStockOk
}

export async function getDecisionesStock() {
  await asegurarAvisosStock()
  const rows = (await sheetsGet(`'${HOJA_AVISOS_STOCK}'!A2:M`)).values || []
  return rows.map((r, i) => ({
    fila: i + 2, articuloId: String(r[0] || '').trim(), nombre: r[1] || '', decision: String(r[2] || '').trim(), nivel: String(r[3] || '').trim(),
    dias: Number(r[4]) || 0, stock: Number(r[5]) || 0, fecha: String(r[6] || '').replace(/^'/, ''), hora: String(r[7] || '').replace(/^'/, ''),
    usuario: r[8] || '', ultimoIngreso: Number(r[9]) || 0, estado: String(r[10] || '').trim().toUpperCase(), cierre: r[11] || '',
    inactivado: String(r[12] || '').replace(/^'/, '').trim(),
  })).filter(d => d.articuloId)
}

// item: { id, nombre, nivel, dias, stock } · decision: PEDIDO | SIN_PROVEEDOR | NO_COMPRAR
export async function registrarDecisionStock(item, decision, empleado = '') {
  await asegurarAvisosStock()
  const dt = getArgentinaDate()
  const ing = await getIngresos({ unificar: true }).catch(() => [])
  const ultimo = ing.filter(i => i.articuloId === item.id && !i.anulado && i.cantidad > 0).reduce((m, i) => Math.max(m, i.rowNum), 0)
  // Una decisión anterior del mismo artículo que siga vigente queda reemplazada
  const previas = (await getDecisionesStock()).filter(d => d.articuloId === item.id && d.estado === 'VIGENTE')
  if (previas.length) await cerrarDecisionesStock(previas.map(d => ({ d, motivo: 'Reemplazada' })))
  // "No vamos a comprar más": pasa a INACTIVO ya si no le queda stock; si le quedan unidades, se sigue
  // vendiendo y la app lo pasa a INACTIVO cuando llegue a 0 (ver inactivarArticulosStock)
  const sinStock = decision === 'NO_COMPRAR' && !(item.stock > 0)
  await sheetsAppend(`'${HOJA_AVISOS_STOCK}'!A1`, [[item.id, item.nombre, decision, item.nivel, Math.round(item.dias * 10) / 10, item.stock,
    `'${dt.fecha}`, `'${dt.hora}`, empleado, ultimo, 'VIGENTE', '', sinStock ? `'${dt.fecha}` : '']])
  if (sinStock) {
    const art = (await getArticulosAdmin()).find(a => a.id === item.id)
    if (art) await toggleDisponibilidad(art.rowNum, art.id, 'INACTIVO', empleado, art)
    if (art) await toggleTallesDe(art.id, 'INACTIVO', empleado)
  }
  await registrarLog({ accion: 'AVISO_STOCK', detalle: `${item.id} · ${item.nombre} · ${decision} (${item.nivel}, alcanzaba ${Math.round(item.dias)} d)`, idReferencia: item.id, empleado, resultado: 'OK' })
}

export async function cerrarDecisionesStock(lista) {
  if (!lista.length) return
  const dt = getArgentinaDate()
  await sheetsBatchUpdate(lista.map(({ d, motivo }) => ({ range: `'${HOJA_AVISOS_STOCK}'!K${d.fila}:L${d.fila}`, values: [['CERRADA', `'${dt.fecha} ${dt.hora.slice(0, 5)} · ${motivo}`]] })))
}

// Un modelo separado por talle que pasa a INACTIVO / ACTIVO arrastra a sus talles
async function toggleTallesDe(padreId, valor, empleado, arts = null) {
  const lista = (arts || await getArticulosAdmin()).filter(a => esVariante(a.id) && padreDe(a.id) === padreId && String(a.disponibilidad).toUpperCase() !== valor)
  for (const v of lista) await toggleDisponibilidad(v.rowNum, v.id, valor, empleado, v)
}

// "No vamos a comprar más" y se quedó sin stock: pasa a INACTIVO (y se anota en M)
export async function inactivarArticulosStock(decisiones) {
  if (!decisiones.length) return
  const arts = await getArticulosAdmin(), dt = getArgentinaDate()
  for (const d of decisiones) {
    const art = arts.find(a => a.id === d.articuloId)
    if (art && String(art.disponibilidad).toUpperCase() !== 'INACTIVO') await toggleDisponibilidad(art.rowNum, art.id, 'INACTIVO', 'Automático (sin stock, no se compra más)', art)
    if (art) await toggleTallesDe(art.id, 'INACTIVO', 'Automático (sin stock, no se compra más)', arts)
    await sheetsUpdate(`'${HOJA_AVISOS_STOCK}'!M${d.fila}`, [[`'${dt.fecha}`]])
  }
}

// "No vamos a comprar más" y entró mercadería: el artículo vuelve a ACTIVO
export async function reactivarArticulosStock(decisiones, empleado = '') {
  if (!decisiones.length) return
  const arts = await getArticulosAdmin()
  for (const d of decisiones) {
    const art = arts.find(a => a.id === d.articuloId)
    if (art && String(art.disponibilidad).toUpperCase() !== 'ACTIVO') await toggleDisponibilidad(art.rowNum, art.id, 'ACTIVO', empleado || 'Automático (entró mercadería)', art)
    if (art) await toggleTallesDe(art.id, 'ACTIVO', empleado || 'Automático (entró mercadería)', arts)
  }
}

// ── CARGA HISTORICA: gastos fijos que NO corresponden a un mes (ver src/pages/CargaHistorica.jsx) ──
// A MES (aaaa-mm) · B ETIQUETA · C USUARIO · D FECHA. Lo que sí está cargado sale de PAGOS.
const HOJA_CARGA_HIST = 'CARGA HISTORICA'
let _cargaHistOk = null
function asegurarCargaHist() {
  if (!_cargaHistOk) _cargaHistOk = planilla(SHEET_ID).asegurarHojas({ [HOJA_CARGA_HIST]: ['MES', 'ETIQUETA', 'USUARIO', 'FECHA'] }).catch(e => { _cargaHistOk = null; throw e })
  return _cargaHistOk
}
export async function getNoCorresponde() {
  await asegurarCargaHist()
  const rows = (await sheetsGet(`'${HOJA_CARGA_HIST}'!A2:D`)).values || []
  return rows.map((r, i) => ({ fila: i + 2, mes: String(r[0] || '').replace(/^'/, '').trim(), etiqueta: String(r[1] || '').trim() })).filter(x => x.mes && x.etiqueta)
}
// claves: ['aaaa-mm|Etiqueta', …] · marcar: true agrega las que falten, false borra las que estén
export async function marcarNoCorresponde(claves, marcar, empleado = '') {
  const actuales = await getNoCorresponde()
  const hay = new Map(actuales.map(x => [`${x.mes}|${x.etiqueta}`, x]))
  if (marcar) {
    const dt = getArgentinaDate()
    const nuevas = claves.filter(k => !hay.has(k)).map(k => { const [mes, etiqueta] = k.split('|'); return [`'${mes}`, etiqueta, empleado, `'${dt.fecha}`] })
    if (nuevas.length) await sheetsAppend(`'${HOJA_CARGA_HIST}'!A1`, nuevas)
  } else {
    const borrar = claves.map(k => hay.get(k)).filter(Boolean)
    if (borrar.length) await sheetsBatchUpdate(borrar.map(x => ({ range: `'${HOJA_CARGA_HIST}'!A${x.fila}:D${x.fila}`, values: [['', '', '', '']] })))
  }
}
