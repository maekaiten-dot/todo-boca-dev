// src/pages/PlataPorPersona.jsx
// Más → "Plata por persona" (solo Admin, donde LOCAL.plataPorPersona): cuánto le entra a Adrián y a Jorge
// cada día (efectivo que se llevan, transferencias, posnet) y el acumulado del período. Es un aproximado:
// las reglas están en src/lib/plataPorPersona.js.
import { ListaHuesos, useActualizar, clasePagina } from '../tema/tema.jsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { guardarAcreditacionPayway, guardarCalendarioPayway } from '../api/sheets.js'
import { cargarDatosPlata, conReintentos } from '../lib/datosPlata.js'
import { LOCAL } from '../config/local.js'
import { calcularPlata, PERSONAS, isoDeDia, diaDeIso, leerCalendarioPayway, textoTramos, textoEmpleada } from '../lib/plataPorPersona.js'

const $ = n => (Math.round(n || 0) < 0 ? '−$' : '$') + Math.abs(Math.round(n || 0)).toLocaleString('es-AR')
const DIAS_SEM = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const COLOR = { 'Adrián': 'var(--info)', 'Jorge': 'var(--aviso)' }
function hoyISO() { const [d, m, a] = new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }).split('/'); return `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` }
const etiquetaDia = iso => { const d = new Date(iso + 'T12:00:00Z'); return `${DIAS_SEM[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1}` }
const finDeMes = iso => { const [a, m] = iso.split('-').map(Number); return isoDeDia(Math.floor(Date.UTC(a, m, 0) / 86400000)) }
const mesAnterior = iso => { const [a, m] = iso.split('-').map(Number); const d = new Date(Date.UTC(a, m - 2, 1)); return d.toISOString().slice(0, 10) }
// Tramos rápidos: [clave, etiqueta, (hoy) => [desde, hasta]]
const TRAMOS = [
  ['mes', 'Este mes', h => [`${h.slice(0, 7)}-01`, finDeMes(h)]],
  ['hoyFin', 'De hoy a fin de mes', h => [h, finDeMes(h)]],
  ['semana', 'Últimos 7 días', h => [isoDeDia(diaDeIso(h) - 6), h]],
  ['mesPasado', 'Mes pasado', h => { const d = mesAnterior(h); return [d, finDeMes(d)] }],
]

export default function PlataPorPersona({ usuario = '' }) {
  const cfg = LOCAL.plataPorPersona
  const hoy = hoyISO()
  const [tramo, setTramo] = useState('mes')
  const [rango, setRango] = useState(() => TRAMOS[0][2](hoy))   // [desde, hasta]
  const [desde, hasta] = rango
  const elegirTramo = k => { setTramo(k); const t = TRAMOS.find(x => x[0] === k); if (t) setRango(t[2](hoy)) }
  const cambiarFecha = (i, v) => { if (!v) return; setTramo('otro'); setRango(r => { const n = [...r]; n[i] = v; return n[0] <= n[1] ? n : i === 0 ? [v, v] : [v, v] }) }
  // Se baja desde 40 días antes del tramo (o del mes actual): créditos que acreditan después y la cuenta de las chicas
  const desdeDatos = isoDeDia(diaDeIso(desde < `${hoy.slice(0, 7)}-01` ? desde : `${hoy.slice(0, 7)}-01`) - 40)
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [avisos, setAvisos] = useState([])
  const [cargaPayway, setCargaPayway] = useState(null)   // { iso, monto }
  const [guardando, setGuardando] = useState(false)
  const [importe, setImporte] = useState(null)   // { filas, nombre } antes de confirmar · { ok } después
  const archivoRef = useRef(null)

  function elegirCalendario(e) {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    const fr = new FileReader()
    fr.onload = () => {
      const filas = leerCalendarioPayway(fr.result)
      setImporte(filas.length ? { filas, nombre: file.name } : { error: 'No encontré acreditaciones en ese archivo. Tiene que ser el CSV del calendario de pagos que se baja de Payway.' })
    }
    fr.readAsText(file, 'windows-1252')
  }
  async function confirmarImporte() {
    setGuardando(true)
    try { await guardarCalendarioPayway(importe.filas, usuario); setImporte({ ok: importe.filas.length }); await cargar() }
    catch (e) { console.error(e); setImporte({ ...importe, error: 'No se pudo guardar. Probá de nuevo.' }) }
    finally { setGuardando(false) }
  }

  const [actualizando, actualizar] = useActualizar()
  async function cargar() {
    setError('')
    try {
      const d = await conReintentos(() => cargarDatosPlata(desdeDatos))
      setAvisos(d.avisos); setDatos(d)
    } catch (e) { console.error(e); setError(`No se pudo cargar. Probá de nuevo. (${e?.message || e})`) }
  }
  useEffect(() => { setDatos(null); cargar() }, [desdeDatos])

  const res = useMemo(() => {
    if (!datos) return null
    try {
      const r = calcularPlata({ ...datos, cfg, desde, hasta, hoy })
      r.hoyAFin = calcularPlata({ ...datos, cfg, desde: hoy, hasta: finDeMes(hoy), hoy })
      r.mesActual = calcularPlata({ ...datos, cfg, desde: `${hoy.slice(0, 7)}-01`, hasta: finDeMes(hoy), hoy })
      return r
    } catch (e) { console.error(e); return { fallo: e?.message || String(e) } }
  }, [datos, desde, hasta])
  const textoRango = desde === hasta ? etiquetaDia(desde) : `del ${etiquetaDia(desde)} al ${etiquetaDia(hasta)}`

  async function guardarPayway() {
    const monto = cargaPayway.monto === '' ? '' : Number(String(cargaPayway.monto).replace(/\./g, '').replace(',', '.'))
    if (monto !== '' && !(monto >= 0)) return
    setGuardando(true)
    try { await guardarAcreditacionPayway(cargaPayway.iso, monto, usuario); setCargaPayway(null); await cargar() }
    catch (e) { console.error(e); alert('No se pudo guardar') } finally { setGuardando(false) }
  }

  return (
    <div className={clasePagina(actualizando)} style={S.page}>
      <div style={S.head}>
        <div>
          <div style={S.titulo}>💰 Plata por persona</div>
          <div style={S.sub}>Aproximado de lo que le entra a cada uno por día: efectivo que se lleva, transferencias a su cuenta y lo que acredita su posnet.</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input ref={archivoRef} type="file" accept=".csv,text/csv" style={{ display: 'none' }} onChange={elegirCalendario} />
          <button style={S.btnSec} onClick={() => archivoRef.current?.click()} title="Subir el CSV del calendario de pagos de Payway">📅 Calendario Payway</button>
          <button style={S.btnSec} onClick={() => actualizar(cargar)} aria-label="Actualizar"><span className="giro">↻</span></button>
        </div>
      </div>
      <div style={S.filtros}>
        {TRAMOS.map(([k, label]) => <button key={k} style={{ ...S.chipBtn, ...(tramo === k ? S.chipBtnOn : {}) }} onClick={() => elegirTramo(k)}>{label}</button>)}
        <label style={S.fecha}>Desde <input type="date" style={S.input} value={desde} onChange={e => cambiarFecha(0, e.target.value)} aria-label="Desde" /></label>
        <label style={S.fecha}>Hasta <input type="date" style={S.input} value={hasta} onChange={e => cambiarFecha(1, e.target.value)} aria-label="Hasta" /></label>
      </div>
      {error && <div style={S.error}>{error}</div>}
      {avisos.map(t => <div key={t} style={S.aviso}>{t}</div>)}
      {res?.fallo && <div style={S.error}>No se pudo hacer la cuenta. ({res.fallo})</div>}
      {!res || res.fallo ? (error || res?.fallo ? null : <ListaHuesos />) : <>
        <div style={S.banda}>
          <div style={S.bandaTitulo}>📆 En {MESES[+hoy.slice(5, 7) - 1]}, lo que ya entró y lo que falta entrar</div>
          <div style={S.bandaFila}>
            {PERSONAS.map(p => {
              const t = res.hoyAFin.totales[p], m = res.mesActual.totales[p]
              const deHoyAFin = t.total + t.aAcreditar
              return (
                <div key={p} style={S.bandaItem}>
                  <span style={{ ...S.cardNombre, color: COLOR[p] }}>{p}</span>
                  <span style={S.bandaMonto}>{$(m.total + m.aAcreditar)} <span style={S.bandaMini}>mes completo</span></span>
                  <span style={S.sub}>ya entró (hasta ayer) {$(m.total - t.total)} · de hoy a fin de mes {$(deHoyAFin)}</span>
                  <span style={S.sub}>de hoy a fin de mes: hoy {$(t.total)} · {p === 'Adrián' ? 'Payway' : 'Mercado Pago'} a acreditar {$(t.aAcreditarPosnet)}{t.aAcreditarChicas > 0 ? ` · cuenta de las chicas ${$(t.aAcreditarChicas)}` : ''}</span>
                </div>
              )
            })}
          </div>
          <div style={{ ...S.sub, marginTop: 4 }}>"A entrar" es lo ya vendido que todavía no acreditó (y lo que hay en la cuenta de las chicas); no incluye ventas futuras.</div>
        </div>

        <div style={S.cards}>
          {PERSONAS.map(p => {
            const t = res.totales[p]
            return (
              <div key={p} style={{ ...S.card, borderColor: COLOR[p] }}>
                <div style={{ ...S.cardNombre, color: COLOR[p] }}>{p}</div>
                <div style={S.cardTotal}>{$(t.total)}</div>
                <div style={S.sub}>entró {textoRango}{hasta > hoy && desde <= hoy ? ' (hasta hoy)' : ''}</div>
                <div style={S.desglose}>
                  <span>💵 Efectivo {$(t.efectivo)}</span>
                  {t.divisas > 0 && <span>🌎 Divisas {$(t.divisas)}</span>}
                  <span>🏦 Transferencias {$(t.transfer)}</span>
                  <span>💳 {p === 'Adrián' ? 'Payway' : 'Mercado Pago'} {$(t.posnet)}</span>
                  {t.aAcreditar > 0 && <span style={{ color: 'var(--muted)' }}>⏳ Va a entrar en el tramo {$(t.aAcreditar)} · total {$(t.total + t.aAcreditar)}</span>}
                </div>
              </div>
            )
          })}
          <div style={{ ...S.card, borderColor: 'var(--success)' }}>
            <div style={{ ...S.cardNombre, color: 'var(--success)' }}>Pix · cuenta del proveedor</div>
            <div style={S.cardTotal}>{$(res.pix)}</div>
            <div style={S.sub}>Cobrado con Pix {textoRango}. No es de ninguno de los dos: el proveedor lo descuenta del pago de mercadería.</div>
          </div>
          <div style={{ ...S.card, borderColor: 'var(--border)' }}>
            <div style={S.cardNombre}>Cuenta de las chicas</div>
            <div style={S.cardTotal}>{$(res.hoyAFin.saldoChicas)}</div>
            <div style={S.sub}>Hoy: transferencias de cuando estaban solas las empleadas, sin pasar todavía. Adrián se las pasa los miércoles.</div>
            {res.hoyAFin.pendientesChicas.length > 0 && (
              <div style={S.listaChicas}>
                {res.hoyAFin.pendientesChicas.map((x, i) => <div key={i} style={S.lineaChicas}><span>{etiquetaDia(x.iso)} {x.hora}</span><span>{$(x.monto)}</span></div>)}
              </div>
            )}
          </div>
        </div>

        <div style={S.tablaWrap}>
          <table style={S.tabla}>
            <thead>
              <tr>
                <th style={S.th} rowSpan={2}>Día</th>
                <th style={{ ...S.th, ...S.thPersona, color: COLOR['Adrián'] }} colSpan={5}>Adrián</th>
                <th style={{ ...S.th, ...S.thPersona, color: COLOR['Jorge'] }} colSpan={5}>Jorge</th>
                <th style={{ ...S.th, color: 'var(--success)' }} rowSpan={2}>Pix (proveedor)</th>
                <th style={S.th} rowSpan={2}>Cuenta chicas</th>
              </tr>
              <tr>
                {PERSONAS.flatMap(p => ['Efectivo', 'Transf.', p === 'Adrián' ? 'Payway' : 'M. Pago', 'Total', 'Acumulado'].map(h => <th key={p + h} style={S.th}>{h}</th>))}
              </tr>
            </thead>
            <tbody>
              {res.dias.map(f => (
                <tr key={f.iso} style={{ ...(f.iso === hoy ? S.trHoy : {}), ...(f.futuro ? { opacity: 0.6 } : {}) }}>
                  <td style={{ ...S.td, textAlign: 'left', whiteSpace: 'nowrap' }}>
                    {etiquetaDia(f.iso)}
                    <span style={{ ...S.chip, color: COLOR[f.dueno] }} title="Se lleva el efectivo">{f.dueno}</span>
                    {f.partido && <span style={S.chip}>⚽</span>}
                    <div style={S.presencia}>
                      {PERSONAS.filter(p => f.presencia.admins[p]?.tramos.length).map(p => {
                        const a = f.presencia.admins[p]
                        return <span key={p} style={{ color: COLOR[p] }}>{p} {a.fuente === 'turno' ? `desde ${textoTramos(a.tramos).split('–')[0]} (turno)` : a.sinSalida ? `${textoTramos(a.tramos.slice(0, -1))}${a.tramos.length > 1 ? ', ' : ''}desde ${textoTramos(a.tramos.slice(-1)).split('–')[0]} 🕒` : `${textoTramos(a.tramos)} 🕒`} </span>
                      })}
                      {f.presencia.empleadas.map(e => <span key={e.nombre}>· {e.nombre} {textoEmpleada(e)} </span>)}
                    </div>
                  </td>
                  {PERSONAS.map(p => {
                    const x = f[p]
                    return [
                      <td key={p + 'e'} style={S.td} title={x.divisas ? `Incluye divisas ${$(x.divisas)}` : ''}>{x.efectivo + x.divisas ? $(x.efectivo + x.divisas) : '–'}</td>,
                      <td key={p + 't'} style={S.td} title={p === 'Adrián' && f.chicasRetiro ? `Incluye ${$(f.chicasRetiro)} de la cuenta de las chicas` : ''}>{x.transfer ? $(x.transfer) : '–'}{p === 'Adrián' && f.chicasRetiro > 0 && <span style={S.mini}> +chicas</span>}</td>,
                      <td key={p + 'p'} style={S.td}>
                        {p === 'Adrián'
                          ? <button style={S.celdaBtn} onClick={() => setCargaPayway({ iso: f.iso, monto: x.posnetReal ? String(Math.round(x.posnet)) : '' })} title={x.posnetReal ? 'Acreditado (calendario de Payway). Tocá para cambiarlo.' : x.posnetPayway ? 'Previsto por Payway (calendario). Tocá para cargar el monto real.' : 'Estimado con las ventas. Tocá para cargar el monto real.'}>
                              {x.posnetReal ? (x.posnet ? <>{$(x.posnet)}<span style={S.mini}> ✓</span></> : '–') : x.posnetPayway ? (x.posnet ? <>≈{$(x.posnet)}<span style={S.mini}> P</span></> : '–') : x.posnet ? `≈${$(x.posnet)}` : '–'}
                            </button>
                          : (x.posnet ? $(x.posnet) : '–')}
                      </td>,
                      <td key={p + 'T'} style={{ ...S.td, fontWeight: 700 }}>{x.total ? $(x.total) : '–'}</td>,
                      <td key={p + 'A'} style={{ ...S.td, color: 'var(--muted)' }}>{$(x.acumulado)}</td>,
                    ]
                  })}
                  <td style={S.td}>{f.pix ? $(f.pix) : '–'}</td>
                  <td style={{ ...S.td, color: 'var(--muted)' }}>{f.futuro ? '' : $(f.saldoChicas)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={S.nota}>
          <b>Cómo se calcula.</b> Efectivo: al cerrar el día se lo lleva el que está al cierre (los días de partido, Adrián), todo lo cobrado desde el último retiro menos los gastos pagados con la caja; el cambio que se deja va pasando de un día al otro. Pix: va a la cuenta del proveedor y se muestra aparte (no suma a nadie). Transferencias: las cobradas como Transf. Galicia van a Adrián, Transf. Mercado Pago a Jorge y Transf. Naranja X a la cuenta de las chicas (que se pasa Adrián los miércoles). Las viejas, cargadas como "Transferencia" a secas, se reparten por horario: mientras está Adrián o Jorge, a la cuenta del que está; cuando están solo las empleadas, a la de las chicas. Quién estaba: si Adrián o Jorge ficharon ese día (botón FICHAR), sus fichadas (🕒); si no, el turno de siempre (desde las 14:30, sábados y domingos 14:00). Si a una hora están los dos, cuenta el que fichó. Las fichadas de las empleadas se muestran debajo de cada día para controlar (fichan solo la entrada: la salida "≈" es la entrada + 5 h). Payway: el día que acredita; "≈" es estimado con las ventas del posnet blanco (débito al día hábil siguiente, crédito a {cfg.plazosPayway.credito} días hábiles, QR en el momento), "≈ P" es lo que prevé el calendario de Payway y ✓ es lo ya acreditado (subí el CSV con 📅 Calendario Payway, o tocá un día para cargarlo a mano). Mercado Pago: lo que libera cada día, según la planilla de Jorge. Los días con poca opacidad todavía no pasaron (solo muestran lo que se espera que acrediten). Los plazos de Payway cuentan los feriados como días hábiles (el estimado puede correrse un día; el monto real lo corrige). Si alguno cambia de turno o llega a otra hora, fichando queda bien.
        </div>
      </>}

      {importe && (
        <div style={S.overlay} onClick={() => !guardando && setImporte(null)}>
          <div style={S.modal} onClick={e => e.stopPropagation()} role="dialog" aria-label="Calendario de Payway">
            <div style={S.titulo}>📅 Calendario Payway</div>
            {importe.ok ? <div style={S.sub}>Listo: se cargaron {importe.ok} días.</div>
              : importe.filas ? <>
                <div style={S.sub}>{importe.nombre}: {importe.filas.length} días, del {etiquetaDia(importe.filas[0].iso)} al {etiquetaDia(importe.filas[importe.filas.length - 1].iso)}.</div>
                <div style={{ ...S.desglose, marginTop: 10 }}>
                  <span>✓ Acreditado (PAGADO): {importe.filas.filter(f => !f.estimado).length} días · {$(importe.filas.filter(f => !f.estimado).reduce((s, f) => s + f.monto, 0))}</span>
                  <span>≈ Previsto por Payway (ESTIMADO): {importe.filas.filter(f => f.estimado).length} días · {$(importe.filas.filter(f => f.estimado).reduce((s, f) => s + f.monto, 0))}</span>
                </div>
                <div style={{ ...S.sub, marginTop: 8 }}>Reemplaza lo estimado por la app en esos días. Si volvés a subir el calendario más adelante, se actualiza.</div>
              </> : null}
            {importe.error && <div style={{ ...S.error, marginTop: 10 }}>{importe.error}</div>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
              <button style={S.btnSec} onClick={() => setImporte(null)} disabled={guardando}>{importe.filas && !importe.ok ? 'Cancelar' : 'Cerrar'}</button>
              {importe.filas && !importe.ok && <button style={S.btnPri} onClick={confirmarImporte} disabled={guardando}>{guardando ? 'Guardando…' : 'Cargar'}</button>}
            </div>
          </div>
        </div>
      )}

      {cargaPayway && (
        <div style={S.overlay} onClick={() => !guardando && setCargaPayway(null)}>
          <div style={S.modal} onClick={e => e.stopPropagation()} role="dialog" aria-label="Acreditación de Payway">
            <div style={S.titulo}>Payway · {etiquetaDia(cargaPayway.iso)}</div>
            <div style={S.sub}>Monto acreditado ese día según el calendario de pagos de Payway. Reemplaza al estimado. Dejalo vacío para volver al estimado.</div>
            <input style={{ ...S.input, width: '100%', boxSizing: 'border-box', marginTop: 10, fontSize: 20 }} inputMode="decimal" autoFocus value={cargaPayway.monto} onChange={e => setCargaPayway({ ...cargaPayway, monto: e.target.value })} placeholder="Ej.: 1250000" />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
              <button style={S.btnSec} onClick={() => setCargaPayway(null)} disabled={guardando}>Cancelar</button>
              <button style={S.btnPri} onClick={guardarPayway} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const BC = 'Barlow Condensed, sans-serif', BA = 'Barlow, sans-serif'
const S = {
  page: { flex: 1, overflowY: 'auto', padding: 16, fontFamily: BA, color: 'var(--text)' },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap', marginBottom: 12 },
  titulo: { fontFamily: BC, fontWeight:700, fontSize: 22, color: 'var(--accent-text)', marginBottom: 4 },
  sub: { fontSize: 13, color: 'var(--muted)' },
  input: { padding: '9px 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)', fontSize: 15 },
  btnSec: { padding: '9px 14px', borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: BC, fontWeight: 700, fontSize: 16, cursor: 'pointer' },
  btnPri: { padding: '9px 14px', borderRadius: 6, border: 'none', background: 'var(--accent)', color:'var(--on-accent)', fontFamily: BC, fontWeight:700, fontSize: 16, cursor: 'pointer' },
  error: { padding: '10px 12px', borderRadius: 6, background: 'color-mix(in srgb, var(--mal) 12%, transparent)', color: 'var(--mal)', marginBottom: 10 },
  aviso: { padding: '8px 12px', borderRadius: 6, background: 'color-mix(in srgb, var(--accent) 7%, transparent)', color: 'var(--accent-text)', marginBottom: 10, fontSize: 14 },
  vacio: { padding: 30, textAlign: 'center', color: 'var(--muted)' },
  cards: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12, marginBottom: 14 },
  card: { background: 'var(--surface)', border: '1px solid', borderRadius: 6, padding: 14 },
  cardNombre: { fontFamily: BC, fontWeight:700, fontSize: 16 },
  cardTotal: { fontFamily: BC, fontWeight:700, fontSize: 32 },
  desglose: { display: 'flex', flexDirection: 'column', gap: 3, marginTop: 8, fontSize: 14 },
  tablaWrap: { overflowX: 'auto', background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6 },
  tabla: { width: '100%', borderCollapse: 'collapse', fontSize: 13 },
  th: { padding: '6px 8px', fontFamily: BC, fontWeight: 700, color: 'var(--muted)', borderBottom: '1px solid var(--border)', textAlign: 'right', whiteSpace: 'nowrap' },
  thPersona: { textAlign: 'center', fontSize: 15 },
  td: { padding: '6px 8px', borderBottom: '1px solid var(--border)', textAlign: 'right', whiteSpace: 'nowrap' },
  trHoy: { background: 'color-mix(in srgb, var(--accent) 5%, transparent)' },
  chip: { marginLeft: 6, fontSize:13, fontWeight: 700 },
  mini: { fontSize:13, color: 'var(--muted)' },
  celdaBtn: { background: 'none', border: 'none', color: 'inherit', font: 'inherit', cursor: 'pointer', padding: 0, textDecoration: 'underline dotted' },
  filtros: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 },
  chipBtn: { padding: '7px 12px', borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontSize: 14, cursor: 'pointer' },
  chipBtnOn: { border: '1px solid var(--accent)', color: 'var(--accent-text)', fontWeight: 700 },
  fecha: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--muted)' },
  banda: { background: 'var(--surface)', border: '1px solid var(--accent)', borderRadius: 6, padding: '10px 14px', marginBottom: 12 },
  bandaTitulo: { fontFamily: BC, fontWeight:700, fontSize: 15, color: 'var(--accent-text)', marginBottom: 6 },
  bandaFila: { display: 'flex', gap: 24, flexWrap: 'wrap' },
  bandaItem: { display: 'flex', flexDirection: 'column' },
  bandaMonto: { fontFamily: BC, fontWeight:700, fontSize: 26 },
  bandaMini: { fontFamily: BA, fontWeight: 400, fontSize:13, color: 'var(--muted)' },
  listaChicas: { marginTop: 8, maxHeight: 140, overflowY: 'auto', fontSize: 13, borderTop: '1px solid var(--border)', paddingTop: 6 },
  lineaChicas: { display: 'flex', justifyContent: 'space-between', padding: '2px 0' },
  presencia: { fontSize:13, color: 'var(--muted)', marginTop: 2, whiteSpace: 'normal', maxWidth: 260 },
  nota: { fontSize:13, color: 'var(--muted)', marginTop: 12, lineHeight: 1.5 },
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 },
  modal: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: 18, width: '100%', maxWidth: 420 },
}
