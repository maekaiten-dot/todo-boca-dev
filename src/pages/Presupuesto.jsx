// src/pages/Presupuesto.jsx
// Más → "Presupuesto" (solo Admin, donde LOCAL.presupuesto): si con lo que entra en el mes alcanza para
// los gastos fijos (con sus vencimientos) y para seguir comprando mercadería; y los ahorros (pozo de
// liquidez inmediata y CEDEARs). Las cuentas están en src/lib/presupuesto.js.
import { ListaHuesos, useActualizar, clasePagina } from '../tema/tema.jsx'
import { useEffect, useMemo, useState } from 'react'
import { getPagos, getAhorros, guardarAhorros } from '../api/sheets.js'
import { LOCAL } from '../config/local.js'
import { recibeVencimientos } from '../lib/vencimientos.js'
import { calcularPlata } from '../lib/plataPorPersona.js'
import { calcularPresupuesto, etiquetaPresupuesto, ETIQUETAS_PRESUPUESTO } from '../lib/presupuesto.js'
import { cargarDatosPlata, conReintentos } from '../lib/datosPlata.js'
import { leerDatosRegalias, calcularMes } from '../lib/datosRegalias.js'
import { REGALIAS, sumarMes } from '../lib/regalias.js'

const $ = n => (Math.round(n || 0) < 0 ? '−$' : '$') + Math.abs(Math.round(n || 0)).toLocaleString('es-AR')
const num = (n, dec = 2) => (Number(n) || 0).toLocaleString('es-AR', { maximumFractionDigits: dec })
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const COLORES = { verde: 'var(--success)', amarillo: 'var(--aviso)', rojo: 'var(--mal)' }
const MONEDAS = [['ARS', 'Pesos'], ['USD', 'Dólares'], ['BRL', 'Reales'], ['EUR', 'Euros']]
function hoyISO() { const [d, m, a] = new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }).split('/'); return `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` }
const restarDias = (iso, n) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - n * 86400000).toISOString().slice(0, 10)
const finDeMes = iso => { const [a, m] = iso.split('-').map(Number); return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10) }

// Presupuesto del mes con los datos ya leídos (lo usan esta solapa y el aviso de App)
export async function leerPresupuesto(hoy = hoyISO()) {
  const cfg = LOCAL.plataPorPersona
  const [d, pagos] = await Promise.all([
    conReintentos(() => cargarDatosPlata(restarDias(hoy, 470))),   // un año y tres meses: temporada y crecimiento
    conReintentos(() => getPagos()),
  ])
  const plataMes = calcularPlata({ ...d, cfg, desde: `${hoy.slice(0, 7)}-01`, hasta: finDeMes(hoy), hoy })
  // Regalías que se pagan este mes (las del mes anterior), calculadas con la regla nueva
  const calculados = {}, mesReg = sumarMes(hoy.slice(0, 7), -1)
  if (LOCAL.regalias && mesReg >= LOCAL.regalias.desde) {
    try { calculados[REGALIAS] = calcularMes(await conReintentos(() => leerDatosRegalias(pagos)), mesReg).total }
    catch (e) { console.warn('No se pudieron calcular las regalías: se usa lo último pagado', e) }
  }
  return { presupuesto: calcularPresupuesto({ ventas: d.ventas, pagos, plataMes, fijos: LOCAL.presupuesto.fijos, hoy, calculados, cfgPlata: cfg, gastosCaja: d.gastosCaja }), avisos: d.avisos }
}

// Cotizaciones de hoy (para pasar el ahorro a pesos). Si no hay conexión, se usan las guardadas.
async function cotizacionesHoy() {
  const pedir = async url => { const r = await fetch(url); if (!r.ok) throw new Error(r.status); const j = await r.json(); return Number(j.compra) || Number(j.venta) || 0 }
  const [USD, EUR, BRL] = await Promise.all([
    pedir('https://dolarapi.com/v1/dolares/blue').catch(() => 0),
    pedir('https://dolarapi.com/v1/cotizaciones/eur').catch(() => 0),
    pedir('https://dolarapi.com/v1/cotizaciones/brl').catch(() => 0),
  ])
  return { ARS: 1, USD, EUR, BRL }
}

export default function Presupuesto({ usuario = '' }) {
  const hoy = hoyISO()
  const [res, setRes] = useState(null)
  const [error, setError] = useState('')
  const [ahorros, setAhorros] = useState(null)
  const [cotiz, setCotiz] = useState({ ARS: 1 })
  const [editAhorro, setEditAhorro] = useState(null)   // { POZO: {ARS:{monto,cot}}, CEDEARS: {...} }
  const [guardando, setGuardando] = useState(false)

  const [actualizando, actualizar] = useActualizar()
  async function cargar() {
    setError('')
    try { setRes(await leerPresupuesto(hoy)) }
    catch (e) { console.error(e); setError(`No se pudo cargar. Probá de nuevo. (${e?.message || e})`) }
  }
  async function cargarAhorros() {
    const [a, c] = await Promise.all([getAhorros().catch(() => []), cotizacionesHoy()])
    setAhorros(a); setCotiz(c)
  }
  useEffect(() => { cargar(); cargarAhorros() }, [])

  const p = res?.presupuesto
  const cotDe = (moneda, guardada) => moneda === 'ARS' ? 1 : (cotiz[moneda] || guardada || 0)
  const resumenAhorro = useMemo(() => {
    if (!ahorros) return null
    const grupos = { POZO: [], CEDEARS: [] }
    for (const a of ahorros) if (grupos[a.tipo] && a.monto) grupos[a.tipo].push({ ...a, enPesos: a.monto * cotDe(a.moneda, a.cotizacion) })
    const total = g => grupos[g].reduce((s, a) => s + a.enPesos, 0)
    return { grupos, pozo: total('POZO'), cedears: total('CEDEARS') }
  }, [ahorros, cotiz])

  function abrirEdicion() {
    const base = {}
    for (const tipo of ['POZO', 'CEDEARS']) {
      base[tipo] = {}
      for (const [m] of MONEDAS) {
        if (tipo === 'CEDEARS' && (m === 'BRL' || m === 'EUR')) continue
        const a = ahorros?.find(x => x.tipo === tipo && x.moneda === m)
        base[tipo][m] = { monto: a ? String(a.monto) : '', cot: m === 'ARS' ? '1' : String(Math.round(cotDe(m, a?.cotizacion) || '') || '') }
      }
    }
    setEditAhorro(base)
  }
  async function guardarEdicion() {
    const filas = []
    for (const [tipo, monedas] of Object.entries(editAhorro)) for (const [moneda, v] of Object.entries(monedas)) {
      const monto = v.monto === '' ? 0 : Number(String(v.monto).replace(/\./g, '').replace(',', '.'))
      const ant = ahorros?.find(x => x.tipo === tipo && x.moneda === moneda)
      if (!Number.isFinite(monto)) continue
      if (!ant && !monto) continue
      if (ant && ant.monto === monto && String(Math.round(ant.cotizacion)) === v.cot) continue
      filas.push({ tipo, moneda, monto, cotizacion: Number(String(v.cot).replace(/\./g, '').replace(',', '.')) || '' })
    }
    setGuardando(true)
    try { await guardarAhorros(filas, usuario); setEditAhorro(null); await cargarAhorros() }
    catch (e) { console.error(e); alert('No se pudo guardar') } finally { setGuardando(false) }
  }

  const nombreMes = MESES[+hoy.slice(5, 7) - 1]
  const cargaAhorros = recibeVencimientos(usuario, LOCAL.presupuesto?.ahorrosPara)
  return (
    <div className={clasePagina(actualizando)} style={S.page}>
      <div style={S.head}>
        <div>
          <div style={S.titulo}>💸 Presupuesto de {nombreMes}</div>
          <div style={S.sub}>¿Alcanza lo que entra este mes para los gastos fijos y para seguir comprando mercadería? (Adrián y Jorge juntos)</div>
        </div>
        <button style={S.btnSec} onClick={() => actualizar(() => Promise.all([cargar(), cargarAhorros()]))} aria-label="Actualizar"><span className="giro">↻</span></button>
      </div>
      {error && <div style={S.error}>{error}</div>}
      {res?.avisos?.map(t => <div key={t} style={S.aviso}>{t}</div>)}
      {!p ? (error ? null : <ListaHuesos />) : <>
        <div style={{ ...S.estado, borderColor: COLORES[p.estado], background: `${COLORES[p.estado]}1f` }}>
          <div style={{ ...S.estadoTitulo, color: COLORES[p.estado] }}>
            {p.estado === 'verde' ? '✅ Hay plata para seguir comprando mercadería' : etiquetaPresupuesto(p).etiqueta}
          </div>
          {p.avisos.map((a, i) => <div key={i} style={S.estadoTxt}>• {a.texto}</div>)}
          {p.atrasado > 0 && <div style={S.estadoTxt}>• Este mes se pagaron {$(p.atrasado)} de meses anteriores ({textoAtrasados(p.atrasados)}). Sin eso, lo libre sería ≈{$(p.libreSinAtrasados)}.</div>}
          <div style={S.libres}>
            <div><div style={S.libreMonto}>{$(p.libreEstimado)}</div><div style={S.sub}>libre para mercadería en el mes, contando las ventas que faltan</div></div>
            <div><div style={S.libreMonto}>{$(p.libreSeguro)}</div><div style={S.sub}>libre solo con lo ya vendido</div></div>
            <div><div style={S.libreMonto}>{$(p.paraReponer)}</div><div style={S.sub}>falta comprar para reponer lo que se espera vender</div></div>
          </div>
        </div>

        <QueSignifica p={p} nombreMes={nombreMes} />

        <div style={S.cards}>
          <div style={S.card}>
            <div style={S.cardTit}>Entra en {nombreMes}</div>
            <Linea t="Ya entró (hasta hoy)" v={p.entro} />
            {p.cobradoPlata > 0 && <Linea t="Nos devolvieron en plata (A cobrar)" v={p.cobradoPlata} />}
            <Linea t="Ya vendido, acredita antes de fin de mes" v={p.aEntrar} />
            <Linea t={`≈ Ventas que faltan (${p.diasFaltan} días, según ${p.fuenteFaltan || '—'}${p.crecimiento ? `, crecimiento ${Math.round((p.crecimiento - 1) * 100)}%` : ''})`} v={p.ventasFaltanNeto} />
            <Linea t="Total" v={p.entro + p.cobradoPlata + p.aEntrar + p.ventasFaltanNeto} fuerte />
            <div style={S.mini}>Sin Pix (lo descuenta el proveedor). Las ventas que faltan ya van sin comisiones (≈4%){p.ventasDespues > 0 ? ` y sin ≈${$(p.ventasDespues)} que se cobrarían con el posnet blanco y acreditan el mes que viene` : ''}.</div>
          </div>
          <div style={S.card}>
            <div style={S.cardTit}>Sale en {nombreMes}</div>
            <Linea t="Mercadería pagada" v={p.pagadoMercaderia} />
            <Linea t="Gastos pagados (fijos, sueldos, regalías y otros)" v={p.pagadoGastos} />
            {p.serviciosAdelantados > 0 && <Linea t="Servicios de Mamá que adelanta el local" v={p.serviciosAdelantados} />}
            {p.compensado > 0 && <Linea t="− Compensado en reportes (no salió de la caja)" v={-p.compensado} />}
            <Linea t="Gastos fijos que faltan pagar" v={p.fijosPendientes} />
            <Linea t="Total" v={p.pagado + p.fijosPendientes} fuerte />
            <div style={S.mini}>Lo pagado se toma por fecha de pago en la solapa Pagos.{p.atrasado > 0 && ` Incluye ${$(p.atrasado)} de meses anteriores.`}{p.reintegroTarjeta > 0 && ` El reintegro de la tarjeta a Adrián (${$(p.reintegroTarjeta)}) no se suma: esas compras ya están cargadas.`}</div>
          </div>
          <div style={S.card}>
            <div style={S.cardTit}>Mercadería del mes</div>
            <Linea t="Comprada en el mes (a costo, por fecha de ingreso)" v={p.comprasMes} />
            <Linea t="Normal para este mes" v={p.mercaderiaNormal} />
            <div style={S.barra}><div style={{ ...S.barraIn, width: `${Math.min(100, p.mercaderiaNormal ? p.comprasMes / p.mercaderiaNormal * 100 : 0)}%`, background: p.comprasMes > p.mercaderiaNormal * 1.1 ? COLORES.amarillo : COLORES.verde }} /></div>
            <Linea t="Costo de lo vendido hasta hoy" v={p.costoVendidoMes} />
            <div style={S.mini}>"Normal" = {p.fuenteNormal}. Tiene en cuenta la temporada: en diciembre, enero, febrero y julio es más alto.</div>
            {p.deudaMercaderia.length > 0 && <>
              <Linea t="Mercadería que se debe" v={p.deudaMercaderia.reduce((s, x) => s + x.monto, 0)} fuerte />
              <div style={S.mini}>{p.deudaMercaderia.slice(0, 4).map(x => `${x.proveedor} ${$(x.monto)}`).join(' · ')}{p.deudaMercaderia.length > 4 ? ` y ${p.deudaMercaderia.length - 4} más` : ''}. Es solo informativo: no se resta de este mes, se cuenta cuando se paga.</div>
            </>}
          </div>
        </div>

        <div style={S.seccion}>Gastos fijos de {nombreMes}</div>
        <div style={S.tablaWrap}>
          <table style={S.tabla}>
            <thead><tr><th style={{ ...S.th, textAlign: 'left' }}>Gasto</th><th style={S.th}>Corresponde a</th><th style={S.th}>Vence</th><th style={S.th}>Estado</th><th style={S.th}>Monto</th></tr></thead>
            <tbody>
              {[...p.fijos].sort((a, b) => (a.pagado > 0 && !a.parcial) - (b.pagado > 0 && !b.parcial) || a.dia - b.dia).map(f => (
                <tr key={f.etiqueta}>
                  <td style={{ ...S.td, textAlign: 'left' }}>{f.etiqueta}</td>
                  <td style={{ ...S.td, color: 'var(--muted)' }}>{MESES[+f.corresponde.slice(5) - 1]}{f.corresponde !== p.mes ? ' (mes vencido)' : ''}</td>
                  <td style={S.td}>{f.desde ? `del ${f.desde} al ${f.dia}` : `hasta el ${f.dia}`}</td>
                  <td style={{ ...S.td, color: f.parcial ? COLORES.amarillo : f.pagado ? COLORES.verde : f.vencido ? COLORES.rojo : 'var(--text)', fontWeight: 700 }}>
                    {f.parcial ? '⚠ Pagado en parte' : f.pagado ? '✓ Pagado' : f.vencido ? '⚠ Vencido' : f.cargado ? 'Cargado, sin pagar' : 'Pendiente'}
                  </td>
                  <td style={S.td}>{f.parcial ? <>{$(f.pagado)}<div style={S.mini}>falta {$(f.pendiente)}</div></> : f.pagado ? $(f.pagado) : f.sinDato ? <span style={S.mini}>sin pagos anteriores</span> : `≈${$(f.pendiente)}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={S.mini}>Los pendientes se estiman con lo cargado sin pagar o, si no, con lo que se pagó el último mes. Los gastos se reconocen por la etiqueta en Pagos. La cuenta va por fecha de pago: lo que se paga en {nombreMes} (aunque corresponda al mes anterior) sale de lo que entra en {nombreMes}.</div>
      </>}

      <div style={{ ...S.head, marginTop: 18 }}>
        <div style={S.seccion}>Ahorros</div>
        {cargaAhorros && <button style={S.btnSec} onClick={abrirEdicion} disabled={!ahorros}>✏️ Actualizar montos</button>}
      </div>
      {!resumenAhorro ? <ListaHuesos filas={3} /> : (
        <div style={S.cards}>
          {[['POZO', 'POZO DE LIQUIDEZ INMEDIATA', resumenAhorro.pozo], ['CEDEARS', 'CEDEARS (no inmediata)', resumenAhorro.cedears]].map(([k, tit, total]) => (
            <div key={k} style={S.card}>
              <div style={S.cardTit}>{tit}</div>
              <div style={S.libreMonto}>{$(total)}</div>
              {resumenAhorro.grupos[k].length === 0 ? <div style={S.mini}>Sin cargar{cargaAhorros ? '. Tocá "Actualizar montos".' : ` (lo carga ${LOCAL.presupuesto.ahorrosPara}).`}</div>
                : resumenAhorro.grupos[k].map(a => (
                  <div key={a.moneda} style={S.lineaAh}>
                    <span>{MONEDAS.find(m => m[0] === a.moneda)?.[1]} {a.moneda === 'ARS' ? $(a.monto) : `${num(a.monto)} × $${num(cotDe(a.moneda, a.cotizacion), 0)}`}</span>
                    <span>{$(a.enPesos)}</span>
                  </div>
                ))}
              {resumenAhorro.grupos[k][0] && <div style={S.mini}>Actualizado el {resumenAhorro.grupos[k].map(a => a.fecha).sort().slice(-1)[0]}</div>}
            </div>
          ))}
          <div style={S.card}>
            <div style={S.cardTit}>Total ahorrado</div>
            <div style={S.libreMonto}>{$(resumenAhorro.pozo + resumenAhorro.cedears)}</div>
            <div style={S.mini}>Pasado a pesos con la cotización de hoy (dólar blue, euro y real, valor de compra). Si no hay conexión, con la última guardada.</div>
          </div>
        </div>
      )}

      {editAhorro && cargaAhorros && (
        <div style={S.overlay} onClick={() => !guardando && setEditAhorro(null)}>
          <div style={S.modal} onClick={e => e.stopPropagation()} role="dialog" aria-label="Ahorros">
            <div style={S.titulo}>Ahorros</div>
            <div style={S.sub}>Cuánto hay hoy en cada lugar. La cotización es en pesos por unidad (se completa con la de hoy; podés cambiarla).</div>
            {[['POZO', 'Pozo de liquidez inmediata'], ['CEDEARS', 'CEDEARs (valor actual)']].map(([tipo, tit]) => (
              <div key={tipo} style={{ marginTop: 12 }}>
                <div style={S.cardTit}>{tit}</div>
                {Object.entries(editAhorro[tipo]).map(([m, v]) => (
                  <div key={m} style={S.filaEdit}>
                    <span style={{ width: 70 }}>{MONEDAS.find(x => x[0] === m)[1]}</span>
                    <input style={{ ...S.input, flex: 1, minWidth: 0 }} inputMode="decimal" placeholder="0" value={v.monto} aria-label={`${tipo} ${m}`}
                      onChange={e => setEditAhorro({ ...editAhorro, [tipo]: { ...editAhorro[tipo], [m]: { ...v, monto: e.target.value } } })} />
                    {m !== 'ARS' && <input style={{ ...S.input, width: 90 }} inputMode="decimal" placeholder="cotiz." value={v.cot} aria-label={`Cotización ${m}`}
                      onChange={e => setEditAhorro({ ...editAhorro, [tipo]: { ...editAhorro[tipo], [m]: { ...v, cot: e.target.value } } })} />}
                  </div>
                ))}
              </div>
            ))}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
              <button style={S.btnSec} onClick={() => setEditAhorro(null)} disabled={guardando}>Cancelar</button>
              <button style={S.btnPri} onClick={guardarEdicion} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// "Alquiler local de agosto, septiembre y octubre"
function textoAtrasados(lista) {
  const g = {}
  for (const x of lista) (g[x.etiqueta] ||= []).push(MESES[+x.corresponde.slice(5) - 1])
  return Object.entries(g).map(([e, ms]) => `${e} de ${ms.length > 1 ? `${ms.slice(0, -1).join(', ')} y ${ms[ms.length - 1]}` : ms[0]}`).join('; ')
}

// Explicación de cada aviso del presupuesto, con los números de este mes. El que está activo se marca.
function QueSignifica({ p, nombreMes }) {
  const [abierto, setAbierto] = useState(false)
  const activos = new Set(p.avisos.map(a => a.codigo))
  if (!activos.size) activos.add('verde')
  const entra = p.entro + p.cobradoPlata + p.aEntrar + p.ventasFaltanNeto, sale = p.pagado + p.fijosPendientes
  const pct = p.mercaderiaNormal ? Math.round(p.comprasMes / p.mercaderiaNormal * 100) : 0
  const INFO = {
    rojo: {
      cuando: 'Lo que entra en el mes (lo que ya entró, lo vendido que acredita antes de fin de mes y las ventas que faltan) no alcanza para pagar lo que sale (lo ya pagado, sin lo que se compensó, más los gastos fijos que faltan).',
      ahora: `Entra ≈${$(entra)} y sale ≈${$(sale)}: ${p.libreEstimado < 0 ? `faltan ${$(-p.libreEstimado)}` : `sobran ${$(p.libreEstimado)}`}.`,
      hacer: 'Frenar las compras de mercadería, postergar los pagos que se puedan y, si hace falta, cubrir con el pozo de liquidez.',
    },
    poca: {
      cuando: 'Alcanza para todos los gastos del mes, pero lo que sobra es menos que la mercadería que haría falta comprar para reponer lo que se espera vender.',
      ahora: `Libre para mercadería ≈${$(p.libreEstimado)}; para reponer lo que se espera vender faltan ${$(p.paraReponer)}.`,
      hacer: 'Comprar solo lo que más se vende o lo que se está agotando, y dejar para más adelante lo que rota poco.',
    },
    depende: {
      cuando: 'Contando solo lo que ya se vendió todavía no alcanza para los gastos del mes. Con las ventas que se esperan en los días que faltan sí alcanzaría.',
      ahora: `Solo con lo ya vendido: ${$(p.libreSeguro)}. Con las ventas que faltan (${p.diasFaltan} días): ${$(p.libreEstimado)}.`,
      hacer: 'Comprar con cuidado: esperar a que entren más ventas antes de hacer compras grandes. Suele pasar a principio de mes, cuando ya se pagaron alquiler, sueldos y regalías.',
    },
    compras: {
      cuando: 'Lo que se compró de mercadería en el mes (a costo) ya pasa en más de 10 % lo normal para esta temporada, que es el costo de lo que se espera vender.',
      ahora: `Comprado ${$(p.comprasMes)}; lo normal para ${nombreMes} es ≈${$(p.mercaderiaNormal)} (${pct} %).`,
      hacer: 'Revisar si fue a propósito (por ejemplo, stock para la temporada alta). Si no, frenar compras hasta que esa mercadería se venda.',
    },
    verde: {
      cuando: 'Alcanza para los gastos del mes y para reponer lo que se espera vender. No aparece ningún aviso arriba.',
      ahora: `Libre para mercadería ≈${$(p.libreEstimado)}; para reponer faltan ${$(p.paraReponer)}.`,
      hacer: 'Se puede seguir comprando con normalidad, priorizando lo que más rota.',
    },
  }
  const COL = { rojo: 'var(--mal)', amarillo: 'var(--aviso)', verde: 'var(--success)' }
  return (
    <div style={{ ...S.card, marginBottom: 14 }}>
      <button onClick={() => setAbierto(!abierto)} aria-expanded={abierto}
        style={{ ...S.btnSec, width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', border: 'none', padding: '4px 0', minHeight: 44 }}>
        <span style={{ ...S.cardTit, marginBottom: 0 }}>¿Qué significa cada aviso?</span><span>{abierto ? '▲' : '▼'}</span>
      </button>
      {abierto && <>
        <div style={S.mini}>Estos son los avisos posibles del presupuesto para mercadería. El que corresponde a este mes está marcado. Arriba, en la barra, se ve el más grave.</div>
        {ETIQUETAS_PRESUPUESTO.map(e => {
          const on = activos.has(e.codigo), i = INFO[e.codigo]
          return (
            <div key={e.codigo} style={{ marginTop: 10, padding: 12, borderRadius: 6, border: `${on ? 2 : 1}px solid ${on ? COL[e.nivel] : 'var(--border)'}`, background: on ? `${COL[e.nivel]}1a` : 'transparent' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ padding: '4px 12px', borderRadius: 6, fontFamily: BC, fontWeight:700, fontSize: 16, background: e.nivel === 'rojo' ? 'var(--mal)' : e.nivel === 'verde' ? 'color-mix(in srgb, var(--success) 18%, transparent)' : 'var(--accent)', color: e.nivel === 'rojo' ? '#fff' : e.nivel === 'verde' ? 'var(--text)' : '#000' }}>{e.etiqueta}</span>
                {on && <span style={{ fontWeight:700, color: COL[e.nivel] }}>← este mes</span>}
              </div>
              <div style={{ fontSize: 15, marginTop: 8 }}><b>Cuándo aparece:</b> {i.cuando}</div>
              {on && <div style={{ fontSize: 15, marginTop: 4 }}><b>Ahora:</b> {i.ahora}</div>}
              <div style={{ fontSize: 15, marginTop: 4 }}><b>Qué hacer:</b> {i.hacer}</div>
            </div>
          )
        })}
        <div style={S.mini}>Si hay más de un aviso a la vez, en la barra de arriba se muestra el más grave (en el orden de esta lista).</div>
      </>}
    </div>
  )
}

function Linea({ t, v, fuerte }) {
  return <div style={{ ...S.linea, ...(fuerte ? { fontWeight:700, borderTop: '1px solid var(--border)', paddingTop: 6, marginTop: 4 } : {}) }}><span>{t}</span><span style={{ whiteSpace: 'nowrap' }}>{$(v)}</span></div>
}

const BC = 'Barlow Condensed, sans-serif', BA = 'Barlow, sans-serif'
const S = {
  page: { flex: 1, overflowY: 'auto', padding: 16, fontFamily: BA, color: 'var(--text)' },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap', marginBottom: 12 },
  titulo: { fontFamily: BC, fontWeight:700, fontSize: 22, color: 'var(--accent-text)', marginBottom: 4 },
  sub: { fontSize: 13, color: 'var(--muted)' },
  mini: { fontSize:13, color: 'var(--muted)', marginTop: 6 },
  input: { padding: '9px 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)', fontSize: 16 },
  btnSec: { padding: '9px 14px', borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: BC, fontWeight: 700, fontSize: 16, cursor: 'pointer' },
  btnPri: { padding: '9px 14px', borderRadius: 6, border: 'none', background: 'var(--accent)', color:'var(--on-accent)', fontFamily: BC, fontWeight:700, fontSize: 16, cursor: 'pointer' },
  error: { padding: '10px 12px', borderRadius: 6, background: 'color-mix(in srgb, var(--mal) 12%, transparent)', color: 'var(--mal)', marginBottom: 10 },
  aviso: { padding: '8px 12px', borderRadius: 6, background: 'color-mix(in srgb, var(--accent) 7%, transparent)', color: 'var(--accent-text)', marginBottom: 10, fontSize: 14 },
  vacio: { padding: 30, textAlign: 'center', color: 'var(--muted)' },
  estado: { border: '1px solid', borderRadius: 6, padding: 14, marginBottom: 14 },
  estadoTitulo: { fontFamily: BC, fontWeight:700, fontSize: 22, marginBottom: 4 },
  estadoTxt: { fontSize: 15, marginTop: 2 },
  libres: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginTop: 10 },
  libreMonto: { fontFamily: BC, fontWeight:700, fontSize: 30 },
  cards: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12, marginBottom: 14 },
  card: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: 14 },
  cardTit: { fontFamily: BC, fontWeight:700, fontSize: 15, color: 'var(--accent-text)', marginBottom: 8 },
  linea: { display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 14, padding: '3px 0' },
  barra: { height: 10, borderRadius: 3, background: 'var(--border)', margin: '6px 0', overflow: 'hidden' },
  barraIn: { height: '100%', borderRadius: 3 },
  seccion: { fontFamily: BC, fontWeight:700, fontSize: 18, color: 'var(--accent-text)', margin: '6px 0 8px' },
  tablaWrap: { overflowX: 'auto', background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6 },
  tabla: { width: '100%', borderCollapse: 'collapse', fontSize: 14 },
  th: { padding: '7px 10px', fontFamily: BC, fontWeight: 700, color: 'var(--muted)', borderBottom: '1px solid var(--border)', textAlign: 'right' },
  td: { padding: '7px 10px', borderBottom: '1px solid var(--border)', textAlign: 'right' },
  lineaAh: { display: 'flex', justifyContent: 'space-between', fontSize: 14, padding: '2px 0' },
  filaEdit: { display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 },
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 },
  modal: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: 18, width: '100%', maxWidth: 460, maxHeight: '90vh', overflowY: 'auto' },
}
