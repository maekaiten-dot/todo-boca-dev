// src/pages/PlataPorPersona.jsx
// Más → "Plata por persona" (solo Admin, donde LOCAL.plataPorPersona): cuánto le entra a Adrián y a Jorge
// cada día (efectivo que se llevan, transferencias, posnet) y el acumulado del período. Es un aproximado:
// las reglas están en src/lib/plataPorPersona.js.
import { useEffect, useMemo, useState } from 'react'
import { getVentasDesde, getCobrosMP, getGastosCajaTodos, getAcreditacionesPayway, guardarAcreditacionPayway } from '../api/sheets.js'
import { LOCAL } from '../config/local.js'
import { calcularPlata, PERSONAS, isoDeDia, diaDeIso } from '../lib/plataPorPersona.js'

const $ = n => (Math.round(n || 0) < 0 ? '−$' : '$') + Math.abs(Math.round(n || 0)).toLocaleString('es-AR')
const DIAS_SEM = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const COLOR = { 'Adrián': '#60a5fa', 'Jorge': '#facc15' }
function hoyISO() { const [d, m, a] = new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }).split('/'); return `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` }
const etiquetaDia = iso => { const d = new Date(iso + 'T12:00:00Z'); return `${DIAS_SEM[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1}` }

export default function PlataPorPersona({ usuario = '' }) {
  const cfg = LOCAL.plataPorPersona
  const hoy = hoyISO()
  const [mes, setMes] = useState(hoy.slice(0, 7))
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [avisoMP, setAvisoMP] = useState('')
  const [cargaPayway, setCargaPayway] = useState(null)   // { iso, monto }
  const [guardando, setGuardando] = useState(false)

  async function cargar() {
    setError('')
    try {
      const desdeDatos = isoDeDia(diaDeIso(`${mes}-01`) - 40)   // para lo que acredita en el mes (créditos) y el efectivo pendiente
      const [ventas, cobrosMP, gastosCaja, paywayReal] = await Promise.all([
        getVentasDesde(desdeDatos),
        getCobrosMP().catch(e => { setAvisoMP(e.message === 'MP_SIN_ACCESO' ? 'No se pudo leer la planilla de Mercado Pago: lo del posnet amarillo no aparece.' : 'No se pudo leer Mercado Pago.'); return [] }),
        getGastosCajaTodos().catch(() => []),
        getAcreditacionesPayway().catch(() => ({})),
      ])
      setDatos({ ventas, cobrosMP, gastosCaja, paywayReal })
    } catch (e) { console.error(e); setError('No se pudo cargar. Probá de nuevo.') }
  }
  useEffect(() => { setDatos(null); cargar() }, [mes])

  const res = useMemo(() => {
    if (!datos) return null
    const [a, m] = mes.split('-').map(Number)
    const ultimo = isoDeDia(diaDeIso(`${a}-${String(m).padStart(2, '0')}-01`) + new Date(Date.UTC(a, m, 0)).getUTCDate() - 1)
    return calcularPlata({ ...datos, cfg, desde: `${mes}-01`, hasta: ultimo, hoy })
  }, [datos, mes])

  async function guardarPayway() {
    const monto = cargaPayway.monto === '' ? '' : Number(String(cargaPayway.monto).replace(/\./g, '').replace(',', '.'))
    if (monto !== '' && !(monto >= 0)) return
    setGuardando(true)
    try { await guardarAcreditacionPayway(cargaPayway.iso, monto, usuario); setCargaPayway(null); await cargar() }
    catch (e) { console.error(e); alert('No se pudo guardar') } finally { setGuardando(false) }
  }

  const meses = []
  for (let k = 0; k < 8; k++) { const d = new Date(Date.UTC(+hoy.slice(0, 4), +hoy.slice(5, 7) - 1 - k, 1)); meses.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`) }

  return (
    <div style={S.page}>
      <div style={S.head}>
        <div>
          <div style={S.titulo}>💰 PLATA POR PERSONA</div>
          <div style={S.sub}>Aproximado de lo que le entra a cada uno por día: efectivo que se lleva, transferencias a su cuenta y lo que acredita su posnet.</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <select style={S.input} value={mes} onChange={e => setMes(e.target.value)} aria-label="Mes">
            {meses.map(k => <option key={k} value={k}>{MESES[+k.slice(5) - 1]} {k.slice(0, 4)}</option>)}
          </select>
          <button style={S.btnSec} onClick={() => { setDatos(null); cargar() }} aria-label="Actualizar">↻</button>
        </div>
      </div>
      {error && <div style={S.error}>{error}</div>}
      {avisoMP && <div style={S.aviso}>{avisoMP}</div>}
      {!res ? <div style={S.vacio}>{error ? '' : 'Calculando…'}</div> : <>
        <div style={S.cards}>
          {PERSONAS.map(p => {
            const t = res.totales[p]
            return (
              <div key={p} style={{ ...S.card, borderColor: COLOR[p] }}>
                <div style={{ ...S.cardNombre, color: COLOR[p] }}>{p.toUpperCase()}</div>
                <div style={S.cardTotal}>{$(t.total)}</div>
                <div style={S.sub}>en {MESES[+mes.slice(5) - 1]}{mes === hoy.slice(0, 7) ? ' hasta hoy' : ''}</div>
                <div style={S.desglose}>
                  <span>💵 Efectivo {$(t.efectivo)}</span>
                  {t.divisas > 0 && <span>🌎 Divisas {$(t.divisas)}</span>}
                  <span>🏦 Transferencias {$(t.transfer)}</span>
                  <span>💳 {p === 'Adrián' ? 'Payway' : 'Mercado Pago'} {$(t.posnet)}</span>
                  {t.aAcreditar > 0 && <span style={{ color: 'var(--muted)' }}>⏳ A acreditar en el mes {$(t.aAcreditar)}</span>}
                </div>
              </div>
            )
          })}
          <div style={{ ...S.card, borderColor: '#34d399' }}>
            <div style={{ ...S.cardNombre, color: '#34d399' }}>PIX · CUENTA DEL PROVEEDOR</div>
            <div style={S.cardTotal}>{$(res.pix)}</div>
            <div style={S.sub}>Cobrado con Pix en {MESES[+mes.slice(5) - 1]}{mes === hoy.slice(0, 7) ? ' hasta hoy' : ''}. No es de ninguno de los dos: el proveedor lo descuenta del pago de mercadería.</div>
          </div>
          <div style={{ ...S.card, borderColor: 'var(--border)' }}>
            <div style={S.cardNombre}>CUENTA DE LAS CHICAS</div>
            <div style={S.cardTotal}>{$(res.saldoChicas)}</div>
            <div style={S.sub}>Transferencias de cuando están solas las empleadas, sin pasar todavía. Adrián se las pasa los miércoles.</div>
          </div>
        </div>

        <div style={S.tablaWrap}>
          <table style={S.tabla}>
            <thead>
              <tr>
                <th style={S.th} rowSpan={2}>Día</th>
                <th style={{ ...S.th, ...S.thPersona, color: COLOR['Adrián'] }} colSpan={5}>ADRIÁN</th>
                <th style={{ ...S.th, ...S.thPersona, color: COLOR['Jorge'] }} colSpan={5}>JORGE</th>
                <th style={{ ...S.th, color: '#34d399' }} rowSpan={2}>Pix (proveedor)</th>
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
                    <span style={{ ...S.chip, color: COLOR[f.dueno] }}>{f.dueno}</span>
                    {f.partido && <span style={S.chip}>⚽</span>}
                  </td>
                  {PERSONAS.map(p => {
                    const x = f[p]
                    return [
                      <td key={p + 'e'} style={S.td} title={x.divisas ? `Incluye divisas ${$(x.divisas)}` : ''}>{x.efectivo + x.divisas ? $(x.efectivo + x.divisas) : '–'}</td>,
                      <td key={p + 't'} style={S.td} title={p === 'Adrián' && f.chicasRetiro ? `Incluye ${$(f.chicasRetiro)} de la cuenta de las chicas` : ''}>{x.transfer ? $(x.transfer) : '–'}{p === 'Adrián' && f.chicasRetiro > 0 && <span style={S.mini}> +chicas</span>}</td>,
                      <td key={p + 'p'} style={S.td}>
                        {p === 'Adrián'
                          ? <button style={S.celdaBtn} onClick={() => setCargaPayway({ iso: f.iso, monto: x.posnetReal ? String(Math.round(x.posnet)) : '' })} title={x.posnetReal ? 'Monto real (calendario de Payway). Tocá para cambiarlo.' : 'Estimado con las ventas. Tocá para cargar el monto real.'}>
                              {x.posnet ? (x.posnetReal ? $(x.posnet) : `≈${$(x.posnet)}`) : '–'}{x.posnetReal && <span style={S.mini}> ✓</span>}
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
          <b>Cómo se calcula.</b> Efectivo: al cerrar el día se lo lleva el que está a la tarde (los días de partido, Adrián), todo lo cobrado desde el último retiro menos los gastos pagados con la caja; el cambio que se deja va pasando de un día al otro. Pix: va a la cuenta del proveedor y se muestra aparte (no suma a nadie). Transferencias: desde que llega el de la tarde, a su cuenta; antes, a la cuenta de las chicas, que se pasa Adrián los miércoles. Payway: el día que acredita; "≈" es estimado con las ventas del posnet blanco (débito al día hábil siguiente, crédito a {cfg.plazosPayway.credito} días hábiles, QR en el momento) y ✓ es el monto real cargado del calendario de Payway. Mercado Pago: lo que libera cada día, según la planilla de Jorge. Los días con poca opacidad todavía no pasaron (solo muestran lo que se espera que acrediten). Los plazos de Payway cuentan los feriados como días hábiles (el estimado puede correrse un día; el monto real lo corrige). No tiene en cuenta los días en que alguien cambia de turno.
        </div>
      </>}

      {cargaPayway && (
        <div style={S.overlay} onClick={() => !guardando && setCargaPayway(null)}>
          <div style={S.modal} onClick={e => e.stopPropagation()} role="dialog" aria-label="Acreditación de Payway">
            <div style={S.titulo}>PAYWAY · {etiquetaDia(cargaPayway.iso).toUpperCase()}</div>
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
  titulo: { fontFamily: BC, fontWeight: 800, fontSize: 22, letterSpacing: 1, color: 'var(--accent-text)', marginBottom: 4 },
  sub: { fontSize: 13, color: 'var(--muted)' },
  input: { padding: '9px 10px', borderRadius: 8, border: '1.5px solid var(--border)', background: 'var(--bg)', color: 'var(--text)', fontSize: 15 },
  btnSec: { padding: '9px 14px', borderRadius: 8, border: '1.5px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: BC, fontWeight: 700, fontSize: 16, cursor: 'pointer' },
  btnPri: { padding: '9px 14px', borderRadius: 8, border: 'none', background: 'var(--accent)', color: '#000', fontFamily: BC, fontWeight: 800, fontSize: 16, cursor: 'pointer' },
  error: { padding: '10px 12px', borderRadius: 8, background: 'rgba(239,68,68,0.12)', color: '#ef4444', marginBottom: 10 },
  aviso: { padding: '8px 12px', borderRadius: 8, background: 'rgba(250,204,21,0.12)', color: 'var(--accent-text)', marginBottom: 10, fontSize: 14 },
  vacio: { padding: 30, textAlign: 'center', color: 'var(--muted)' },
  cards: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12, marginBottom: 14 },
  card: { background: 'var(--surface)', border: '1.5px solid', borderRadius: 12, padding: 14 },
  cardNombre: { fontFamily: BC, fontWeight: 800, fontSize: 16, letterSpacing: 1 },
  cardTotal: { fontFamily: BC, fontWeight: 800, fontSize: 32 },
  desglose: { display: 'flex', flexDirection: 'column', gap: 3, marginTop: 8, fontSize: 14 },
  tablaWrap: { overflowX: 'auto', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10 },
  tabla: { width: '100%', borderCollapse: 'collapse', fontSize: 13 },
  th: { padding: '6px 8px', fontFamily: BC, fontWeight: 700, color: 'var(--muted)', borderBottom: '1px solid var(--border)', textAlign: 'right', whiteSpace: 'nowrap' },
  thPersona: { textAlign: 'center', fontSize: 15, letterSpacing: 1 },
  td: { padding: '6px 8px', borderBottom: '1px solid var(--border)', textAlign: 'right', whiteSpace: 'nowrap' },
  trHoy: { background: 'rgba(250,204,21,0.08)' },
  chip: { marginLeft: 6, fontSize: 11, fontWeight: 700 },
  mini: { fontSize: 10, color: 'var(--muted)' },
  celdaBtn: { background: 'none', border: 'none', color: 'inherit', font: 'inherit', cursor: 'pointer', padding: 0, textDecoration: 'underline dotted' },
  nota: { fontSize: 12, color: 'var(--muted)', marginTop: 12, lineHeight: 1.5 },
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 },
  modal: { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 18, width: '100%', maxWidth: 420 },
}
