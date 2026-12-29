// src/pages/CargaHistorica.jsx
// Más → "Carga histórica" (solo Adrián, ver LOCAL.cargaHistoricaPara): los gastos fijos de cada mes desde que
// abrió el local, para ir cargando los que faltan en PAGOS.
//   · Cargado: hay un GASTO no anulado en PAGOS con esa etiqueta y ese "corresponde a" (o los que la app
//     deduce de la descripción y la fecha, igual que el punto de equilibrio).
//   · No corresponde: marcado a mano (hoja CARGA HISTORICA), p. ej. sueldos de antes de que alguien empezara.
//   · Al tocar uno que falta se abre el formulario y el gasto se guarda en PAGOS como desde la solapa Pagos.
import { Esqueleto, clasePagina } from '../tema/tema.jsx'
import { useEffect, useMemo, useState } from 'react'
import { getPagos, registrarPago, getNoCorresponde, marcarNoCorresponde } from '../api/sheets.js'
import { sugerirEtiqueta, sugerirMes, ETIQUETAS_MES_VENCIDO, nombreMesGasto, ETIQUETAS_AGUINALDO, mesCuotaAguinaldo } from '../lib/etiquetasGastos.js'
import { ETIQUETAS_FIJAS } from '../lib/equilibrio.js'
import { parseMonto } from '../lib/montos.js'

const DESDE = '2024-05'   // abrió el 1/5/2024
// Medio aguinaldo: solo en junio y diciembre (ver mesCuotaAguinaldo)
const AGUINALDOS = [...ETIQUETAS_AGUINALDO]
const CONCEPTOS = [...ETIQUETAS_FIJAS, 'Regalías hermanos', ...AGUINALDOS]
const esMesAguinaldo = mes => /-(06|12)$/.test(mes)
const conceptosDe = mes => esMesAguinaldo(mes) ? CONCEPTOS : CONCEPTOS.filter(e => !ETIQUETAS_AGUINALDO.has(e))
const CORTO = { 'Bono presentismo Stefi': 'Presentismo Stefi', 'Bono presentismo Brenda': 'Presentismo Brenda', 'Bono fin de semana Stefi': 'Bono finde Stefi',
  'Bono fin de semana Brenda': 'Bono finde Brenda', 'Impuesto 931 empleadores': '931', 'Obra social y sindicato': 'Obra social y sind.', 'Alquiler local': 'Alquiler',
  'Internet local': 'Internet', 'Servicios depto abuela': 'Servicios abuela', 'Regalías hermanos': 'Regalías',
  'Aguinaldo Stefi': '½ Aguinaldo Stefi', 'Aguinaldo Brenda': '½ Aguinaldo Brenda', 'Aguinaldo Adrián': '½ Aguinaldo Adrián', 'Aguinaldo Jorge': '½ Aguinaldo Jorge' }
const corto = e => CORTO[e] || e
const $ = n => '$' + Math.round(n || 0).toLocaleString('es-AR')
const mesK = k => { const [a, m] = k.split('-').map(Number); return a * 12 + m - 1 }
const kMes = n => `${Math.floor(n / 12)}-${String(n % 12 + 1).padStart(2, '0')}`
function hoyAR() { const [d, m, a] = new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }).split('/').map(Number); return { d, m, a } }
const aAR = iso => { const [a, m, d] = String(iso || '').split('-'); return a ? `${Number(d)}/${Number(m)}/${a}` : '' }
const iso = (a, m, d) => `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
// Fecha de pago sugerida: a mes vencido el 5 del mes siguiente; monotributo el 20; el resto el 10 del mismo mes.
// El medio aguinaldo se paga junto con el sueldo de junio o diciembre (a principios de julio o enero): igual que un sueldo.
function fechaSugerida(mes, etiqueta) {
  const vencido = ETIQUETAS_MES_VENCIDO.has(etiqueta) || ETIQUETAS_AGUINALDO.has(etiqueta)
  const n = mesK(mes) + (vencido ? 1 : 0), a = Math.floor(n / 12), m = n % 12 + 1
  return iso(a, m, vencido ? 5 : etiqueta === 'Monotributo' ? 20 : 10)
}
const aISO = ar => { const [d, m, a] = String(ar || '').replace(/^'/, '').split(' ')[0].split('/'); return a ? iso(a, Number(m), Number(d)) : '' }
const MSG = 'No se pudo guardar. Probá de nuevo.'

export default function CargaHistorica({ usuario = 'Adrián' }) {
  const [pagos, setPagos] = useState(null)
  const [nc, setNc] = useState(new Set())
  const [error, setError] = useState('')
  const [anio, setAnio] = useState('')
  const [ocultar, setOcultar] = useState(true)
  const [form, setForm] = useState(null)       // { mes, etiqueta, monto, fecha, descripcion, proveedor }
  const [ver, setVer] = useState(null)         // { mes, etiqueta } de uno cargado
  const [rango, setRango] = useState({ etiqueta: CONCEPTOS[0], desde: DESDE, hasta: '' })
  const [ocupado, setOcupado] = useState(false)
  const [toast, setToast] = useState('')
  const aviso = t => { setToast(t); setTimeout(() => setToast(''), 3000) }

  const { a, m } = hoyAR()
  const meses = useMemo(() => { const r = []; for (let n = mesK(DESDE); n < a * 12 + m - 1; n++) r.push(kMes(n)); return r }, [a, m])
  const anios = [...new Set(meses.map(k => k.slice(0, 4)))]
  const anioVer = anio || anios[0]

  // Los pagos y las marcas de "no corresponde" se leen por separado: si falla una, la otra se muestra igual
  const [recargando, setRecargando] = useState(false)
  async function cargar({ avisar = false } = {}) {
    setError(''); setRecargando(true)
    const [rp, rn] = await Promise.allSettled([getPagos(), getNoCorresponde()])
    const errs = []
    if (rp.status === 'fulfilled') setPagos(rp.value)
    else { console.error(rp.reason); errs.push(`No se pudieron leer los pagos (${rp.reason?.message || rp.reason}).`); setPagos(p => p || []) }
    if (rn.status === 'fulfilled') setNc(new Set(rn.value.map(x => `${x.mes}|${x.etiqueta}`)))
    else { console.error(rn.reason); errs.push(`No se pudo leer la hoja CARGA HISTORICA, así que por ahora no se puede marcar "no corresponde" (${rn.reason?.message || rn.reason}).`) }
    setError(errs.join(' ')); setRecargando(false)
    if (avisar && !errs.length) aviso('Actualizado con lo último de PAGOS')
  }
  useEffect(() => { cargar() }, [])

  // "aaaa-mm|Etiqueta" → gastos cargados (igual criterio que el punto de equilibrio)
  const cargados = useMemo(() => {
    const r = {}
    for (const p of pagos || []) {
      if (p.anulado || p.tipo !== 'GASTO') continue
      // "Otro" o sin etiqueta: se reconoce por la descripción (p. ej. "Medio aguinaldo Stefi junio 2026")
      const e = (p.etiqueta && p.etiqueta !== 'Otro' ? p.etiqueta : sugerirEtiqueta(p.descripcion)) || p.etiqueta
      if (!CONCEPTOS.includes(e)) continue
      let mes = p.correspondeA || sugerirMes(p.descripcion, p.fechaPago || p.fechaIngreso, e)
      if (ETIQUETAS_AGUINALDO.has(e)) mes = mesCuotaAguinaldo(mes)
      if (mes) (r[`${mes}|${e}`] ||= []).push(p)
    }
    return r
  }, [pagos])
  const estado = (mes, e) => cargados[`${mes}|${e}`] ? 'c' : nc.has(`${mes}|${e}`) ? 'n' : ''
  const faltanMes = mes => conceptosDe(mes).filter(e => !estado(mes, e)).length
  const totalFaltan = meses.reduce((s, k) => s + faltanMes(k), 0), total = meses.reduce((s, k) => s + conceptosDe(k).length, 0)
  const totalCargados = meses.reduce((s, k) => s + conceptosDe(k).filter(e => cargados[`${k}|${e}`]).length, 0)

  // Monto sugerido: el del mes cargado más cercano de la misma etiqueta
  function montoCercano(mes, e) {
    let mejor = null
    for (const [k, ps] of Object.entries(cargados)) {
      const [km, ke] = k.split('|'); if (ke !== e) continue
      const dist = Math.abs(mesK(km) - mesK(mes))
      if (!mejor || dist < mejor.dist) mejor = { dist, monto: ps.reduce((s, p) => s + Math.max(p.montoPagado || 0, p.costoTotal || 0), 0) }
    }
    return mejor ? String(Math.round(mejor.monto)) : ''
  }
  function abrir(mes, e) {
    // Medio aguinaldo: si el sueldo de esa persona de ese mes ya está cargado, la misma fecha de pago
    const sueldo = ETIQUETAS_AGUINALDO.has(e) ? (cargados[`${mes}|${e.replace('Aguinaldo', 'Sueldo')}`] || [])[0] : null
    setForm({ mes, etiqueta: e, monto: montoCercano(mes, e), fecha: aISO(sueldo?.fechaPago) || fechaSugerida(mes, e), descripcion: ETIQUETAS_AGUINALDO.has(e) ? `Medio aguinaldo ${e.replace('Aguinaldo ', '')} ${nombreMesGasto(mes)}` : `${e} ${nombreMesGasto(mes)}`, proveedor: '' })
  }
  function siguiente(mes, desde) {
    const cs = conceptosDe(mes), i = cs.indexOf(desde)
    return cs.slice(i + 1).find(e => !estado(mes, e)) || null
  }

  async function guardar(seguir) {
    const f = form, monto = parseMonto(f.monto)
    if (!(monto > 0)) return aviso('Falta el monto')
    if (!f.fecha) return aviso('Falta la fecha de pago')
    setOcupado(true)
    try {
      const fecha = aAR(f.fecha)
      const idPago = await registrarPago({ tipo: 'GASTO', fechaIngreso: fecha, fechaPago: fecha, cantidad: 1, costoUnitario: monto, descripcion: f.descripcion.trim(),
        proveedor: f.proveedor.trim(), montoPagado: monto, pagado: true, empleado: usuario, etiqueta: f.etiqueta, correspondeA: f.mes })
      // Se marca enseguida; la relectura de PAGOS confirma
      setPagos(ps => [...(ps || []), { idPago, tipo: 'GASTO', etiqueta: f.etiqueta, correspondeA: f.mes, descripcion: f.descripcion, fechaPago: fecha, montoPagado: monto, costoTotal: monto, pagado: true, anulado: false, empleado: usuario }])
      aviso(`Guardado: ${corto(f.etiqueta)} ${nombreMesGasto(f.mes)}`)
      const sig = seguir ? siguiente(f.mes, f.etiqueta) : null
      if (sig) abrir(f.mes, sig); else setForm(null)
    } catch (e) { console.error(e); aviso(MSG) } finally { setOcupado(false) }
  }
  async function noCorresponde(claves, marcar) {
    setOcupado(true)
    try {
      await marcarNoCorresponde(claves, marcar, usuario)
      setNc(s => { const x = new Set(s); claves.forEach(k => marcar ? x.add(k) : x.delete(k)); return x })
      return true
    } catch (e) { console.error(e); aviso(`${MSG} (${e?.message || e})`); return false } finally { setOcupado(false) }
  }
  async function aplicarRango() {
    const hasta = rango.hasta || meses[meses.length - 1]
    const claves = meses.filter(k => k >= rango.desde && k <= hasta && conceptosDe(k).includes(rango.etiqueta) && !cargados[`${k}|${rango.etiqueta}`]).map(k => `${k}|${rango.etiqueta}`)
    if (!claves.length) return aviso('No hay meses para marcar en ese rango')
    if (await noCorresponde(claves, true)) aviso(`${corto(rango.etiqueta)}: ${claves.length} ${claves.length === 1 ? 'mes marcado' : 'meses marcados'} como no corresponde`)
  }

  if (!pagos) return error ? <div style={S.page}><div style={S.vacio}>{error}</div></div> : <Esqueleto titulo="Carga histórica de gastos fijos" tipo="tarjetas" />
  const visibles = meses.filter(k => k.startsWith(anioVer)).filter(k => !ocultar || faltanMes(k) > 0)
  const verPs = ver ? cargados[`${ver.mes}|${ver.etiqueta}`] || [] : []

  return (
    <div className={clasePagina(recargando)} style={S.page}>
      <div style={S.head}>
        <div>
          <div style={S.titulo}>📚 Carga histórica de gastos fijos</div>
          <div style={S.sub}>Tocá un gasto que falta para cargarlo en PAGOS. Lo que ya está en PAGOS aparece en verde solo.</div>
        </div>
        <button style={S.btnSec} onClick={() => cargar({ avisar: true })} disabled={recargando} aria-label="Actualizar"><span className="giro">↻</span></button>
      </div>
      <div style={S.barra}><i style={{ ...S.barraIn, width: `${((total - totalFaltan) / total * 100).toFixed(1)}%` }} /></div>
      <div style={S.cifras}><span><b style={S.num}>{totalFaltan}</b> faltan</span><span><b style={S.num}>{totalCargados}</b> cargados</span><span><b style={S.num}>{total - totalFaltan - totalCargados}</b> no corresponden</span></div>
      {error && <div style={S.error}>{error}</div>}

      <div style={S.tabs}>
        {anios.map(y => {
          const f = meses.filter(k => k.startsWith(y)).reduce((s, k) => s + faltanMes(k), 0)
          return <button key={y} style={{ ...S.tab, ...(y === anioVer ? S.tabOn : {}) }} aria-pressed={y === anioVer} onClick={() => setAnio(y)}>{y} · {f ? `faltan ${f}` : '✓'}</button>
        })}
        <label style={S.check}><input type="checkbox" checked={ocultar} onChange={e => setOcultar(e.target.checked)} /> Ocultar meses completos</label>
      </div>
      <div style={S.ley}><span><i style={{ ...S.dot, background: 'var(--success)' }} />Cargado</span><span><i style={{ ...S.dot, border: '1px dashed var(--muted)' }} />No corresponde</span><span><i style={{ ...S.dot, border: '1px solid var(--border)' }} />Falta: tocá para cargarlo</span></div>

      <div style={S.grid}>
        {!visibles.length && <div style={S.vacio}>Este año está completo. 👌</div>}
        {visibles.map(k => {
          const f = faltanMes(k)
          return (
            <div key={k} style={{ ...S.mes, ...(f ? {} : { borderColor: 'var(--success)' }) }}>
              <div style={S.mesHead}><span style={S.mesNom}>{nombreMesGasto(k)}</span><span style={S.sub}>{f ? `faltan ${f}` : '✓ completo'}</span></div>
              <div style={S.chips}>
                {conceptosDe(k).map(e => {
                  const st = estado(k, e)
                  return <button key={e} style={{ ...S.chip, ...(st === 'c' ? S.chipC : st === 'n' ? S.chipN : {}) }}
                    aria-label={`${corto(e)}, ${st === 'c' ? 'cargado' : st === 'n' ? 'no corresponde' : 'falta'}`}
                    onClick={() => st === 'c' ? setVer({ mes: k, etiqueta: e }) : st === 'n' ? noCorresponde([`${k}|${e}`], false) : abrir(k, e)} disabled={ocupado && st !== 'c'}>
                    {st === 'c' ? '✓ ' : ''}{corto(e)}
                  </button>
                })}
              </div>
            </div>
          )
        })}
      </div>

      <div style={S.card}>
        <div style={S.mesNom}>Marcar varios meses como "no corresponde"</div>
        <div style={S.sub}>Por ejemplo los sueldos de Brenda antes de que empezara, o el internet si antes no lo tenían. Para desmarcar uno, tocalo en su mes.</div>
        <div style={S.fila}>
          <select style={S.input} value={rango.etiqueta} onChange={e => setRango({ ...rango, etiqueta: e.target.value })} aria-label="Gasto">{CONCEPTOS.map(e => <option key={e} value={e}>{corto(e)}</option>)}</select>
          <select style={S.input} value={rango.desde} onChange={e => setRango({ ...rango, desde: e.target.value })} aria-label="Desde">{meses.map(k => <option key={k} value={k}>desde {nombreMesGasto(k)}</option>)}</select>
          <select style={S.input} value={rango.hasta || meses[meses.length - 1]} onChange={e => setRango({ ...rango, hasta: e.target.value })} aria-label="Hasta">{meses.map(k => <option key={k} value={k}>hasta {nombreMesGasto(k)}</option>)}</select>
          <button style={S.btnSec} onClick={aplicarRango} disabled={ocupado}>Marcar</button>
        </div>
      </div>

      {form && (
        <div style={S.overlay} onClick={() => !ocupado && setForm(null)}>
          <div style={S.modal} onClick={e => e.stopPropagation()} role="dialog" aria-label="Cargar gasto">
            <div style={S.titulo}>{corto(form.etiqueta)} · {nombreMesGasto(form.mes)}</div>
            <div style={S.sub}>Se guarda en PAGOS como gasto pagado, con etiqueta "{form.etiqueta}" y corresponde a {nombreMesGasto(form.mes)}.</div>
            <div style={S.fila}>
              <label style={S.lbl}>Monto<input style={S.input} inputMode="numeric" autoFocus value={form.monto} onChange={e => setForm({ ...form, monto: e.target.value })} onFocus={e => e.target.select()} /></label>
              <label style={S.lbl}>Fecha de pago<input style={S.input} type="date" value={form.fecha} onChange={e => setForm({ ...form, fecha: e.target.value })} /></label>
            </div>
            <div style={S.fila}>
              <label style={{ ...S.lbl, flex: 2 }}>Descripción<input style={S.input} value={form.descripcion} onChange={e => setForm({ ...form, descripcion: e.target.value })} /></label>
              <label style={S.lbl}>Proveedor (opcional)<input style={S.input} value={form.proveedor} onChange={e => setForm({ ...form, proveedor: e.target.value })} /></label>
            </div>
            {form.monto && <div style={{ ...S.sub, marginTop: 6 }}>El monto propuesto es el del mes cargado más cercano: revisalo.</div>}
            <div style={{ ...S.fila, justifyContent: 'space-between', marginTop: 14 }}>
              <button style={S.btnSec} onClick={async () => { if (await noCorresponde([`${form.mes}|${form.etiqueta}`], true)) { const sig = siguiente(form.mes, form.etiqueta); sig ? abrir(form.mes, sig) : setForm(null) } }} disabled={ocupado}>No corresponde</button>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button style={S.btnSec} onClick={() => setForm(null)} disabled={ocupado}>Cancelar</button>
                <button style={S.btnSec} onClick={() => guardar(false)} disabled={ocupado}>Guardar</button>
                <button style={S.btnPri} onClick={() => guardar(true)} disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar y seguir →'}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {ver && (
        <div style={S.overlay} onClick={() => setVer(null)}>
          <div style={{ ...S.modal, maxWidth: 460 }} onClick={e => e.stopPropagation()} role="dialog" aria-label="Gasto cargado">
            <div style={S.titulo}>{corto(ver.etiqueta)} · {nombreMesGasto(ver.mes)}</div>
            {verPs.map(p => <div key={p.idPago} style={S.linea}><span>{p.descripcion || p.etiqueta}<span style={S.sub}> · {p.idPago} · pago {String(p.fechaPago || p.fechaIngreso || '').replace(/^'/, '')}</span></span><b>{$(Math.max(p.montoPagado || 0, p.costoTotal || 0))}</b></div>)}
            <div style={{ ...S.sub, marginTop: 8 }}>Para corregirlo o anularlo, buscalo en la solapa Pagos.</div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
              <button style={S.btnSec} onClick={() => { setVer(null); abrir(ver.mes, ver.etiqueta) }}>Cargar otro</button>
              <button style={S.btnPri} onClick={() => setVer(null)}>Listo</button>
            </div>
          </div>
        </div>
      )}
      {toast && <div style={S.toast} role="status">{toast}</div>}
    </div>
  )
}

const BC = 'Barlow Condensed, sans-serif', BA = 'Barlow, sans-serif'
const S = {
  page: { flex: 1, overflowY: 'auto', padding: 16, fontFamily: BA, color: 'var(--text)' },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  titulo: { fontFamily: BC, fontWeight:700, fontSize: 22, color: 'var(--accent-text)', marginBottom: 4 },
  sub: { fontSize: 13, color: 'var(--muted)' },
  barra: { height: 12, background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, overflow: 'hidden', margin: '12px 0 6px' },
  barraIn: { display: 'block', height: '100%', background: 'var(--accent)', transition: 'width .3s' },
  cifras: { display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 14, color: 'var(--muted)', marginBottom: 10 },
  num: { fontFamily: BC, fontSize: 22, color: 'var(--accent-text)', marginRight: 3 },
  tabs: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '8px 0' },
  tab: { minHeight: 40, padding: '0 14px', borderRadius: 6, border:'1px solid transparent', background: 'var(--surface)', color: 'var(--text)', fontFamily: BC, fontWeight: 700, fontSize: 16, cursor: 'pointer' },
  tabOn: { background: 'var(--accent)', border: '1px solid var(--accent)', color:'var(--on-accent)' },
  check: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--muted)', marginLeft: 'auto' },
  ley: { display: 'flex', gap: 14, flexWrap: 'wrap', fontSize:13, color: 'var(--muted)', margin: '6px 0 12px' },
  dot: { display: 'inline-block', width: 11, height: 11, borderRadius: 3, marginRight: 5, verticalAlign: -1 },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 12 },
  mes: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: 12 },
  mesHead: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 },
  mesNom: { fontFamily: BC, fontWeight:700, fontSize: 20, textTransform: 'capitalize' },
  chips: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  chip: { minHeight: 34, padding: '4px 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: BA, fontWeight: 600, fontSize: 13, cursor: 'pointer' },
  chipC: { background: 'var(--success)', border: '1px solid var(--success)', color: '#04210f' },
  chipN: { borderStyle: 'dashed', color: 'var(--muted)', textDecoration: 'line-through' },
  card: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: 14, marginTop: 18 },
  fila: { display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap', marginTop: 10 },
  lbl: { flex: 1, minWidth: 140, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13, color: 'var(--muted)' },
  input: { padding: '9px 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)', fontSize: 15, minHeight: 40 },
  btnPri: { padding: '9px 14px', borderRadius: 6, border: 'none', background: 'var(--accent)', color:'var(--on-accent)', fontFamily: BC, fontWeight:700, fontSize: 16, cursor: 'pointer' },
  btnSec: { padding: '9px 14px', borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: BC, fontWeight: 700, fontSize: 16, cursor: 'pointer' },
  linea: { display: 'flex', justifyContent: 'space-between', gap: 10, padding: '8px 0', borderBottom: '1px solid var(--border)', fontSize: 14 },
  vacio: { padding: 30, textAlign: 'center', color: 'var(--muted)' },
  error: { padding: '10px 12px', borderRadius: 6, background: 'color-mix(in srgb, var(--mal) 12%, transparent)', color: 'var(--mal)', marginBottom: 10 },
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 },
  modal: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: 18, width: '100%', maxWidth: 560, maxHeight: '92vh', overflowY: 'auto' },
  toast: { position: 'fixed', bottom: 90, left: '50%', transform: 'translateX(-50%)', background: '#111827', color: '#fff', padding: '10px 18px', borderRadius: 6, zIndex: 500, fontFamily: BA },
}
