// src/pages/MisPagos.jsx
// Más → "Mis pagos" (solo Adrián, ver LOCAL.pagosPersonalesPara): la cuenta personal de Adrián con su mamá.
// Funciona como Pagos del local (cargar, pagar o cobrar total o en partes, editar, anular, reportes de
// cuenta), pero todo va a hojas propias de la planilla (MIS PAGOS…, ver src/api/personal.js) y no toca nada del local.
//   · "Me debe": productos 3D que le pasa (de ARTICULOS, a su costo, sin mover el stock del local) o gastos.
//   · "Le debo": alquiler Martín García, prepaga Alemán u otros.
import FotoArticulo from '../components/FotoArticulo.jsx'
import { ListaHuesos, useActualizar, clasePagina } from '../tema/tema.jsx'
import { useEffect, useMemo, useState } from 'react'
import { getArticulosAdmin } from '../api/sheets.js'
import { LOCAL } from '../config/local.js'
import { getMovimientos, registrarMovimiento, actualizarMovimiento, registrarPagoMovimiento, anularMovimiento, apiReportesPersonal,
  TIPO_ME_DEBE, TIPO_LE_DEBO, TIPO_PRODUCTO_LE_DEBO, TIPO_SALDO, CONTRAPARTE, ETIQUETAS_PERSONALES } from '../api/personal.js'
import { parseMonto } from '../lib/montos.js'
import { nombreMesGasto } from '../lib/etiquetasGastos.js'
import ReporteCuenta from '../components/ReporteCuenta.jsx'

const $ = n => '$' + Math.round(n || 0).toLocaleString('es-AR')
const saldo = p => p.pagado ? 0 : Math.max(0, (p.costoTotal || 0) - (p.montoPagado || 0))
const meDebe = p => p.tipo === TIPO_ME_DEBE
const hoyISO = () => { const [d, m, a] = new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }).split('/'); return `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` }
const aAR = iso => { const [a, m, d] = String(iso || '').split('-'); return a ? `${Number(d)}/${Number(m)}/${a}` : '' }
const aISO = ar => { const [d, m, a] = String(ar || '').split(' ')[0].split('/'); return a ? `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : '' }
const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
const fechaNum = f => { const [d, m, a] = String(f || '').split('/').map(Number); return a ? a * 10000 + m * 100 + d : 0 }
const ERR = { EN_REPORTE: 'Está en un reporte cerrado: para cambiarlo, reabrí el reporte.', }
const errTxt = e => ERR[e?.message] || (String(e?.message).startsWith('PLANILLA_') ? 'No se pudo abrir la planilla. Probá de nuevo.' : 'No se pudo guardar. Probá de nuevo.')

export default function MisPagos({ usuario = 'Adrián' }) {
  const [movs, setMovs] = useState(null)
  const [articulos, setArticulos] = useState([])
  const [error, setError] = useState('')
  const [filtro, setFiltro] = useState('pend')
  const [q, setQ] = useState('')
  const [form, setForm] = useState(null)        // { lado, ...campos, editando? }
  const [pagar, setPagar] = useState(null)      // { p, monto, fecha }
  const [anular, setAnular] = useState(null)
  const [reporte, setReporte] = useState(null)  // { verId? }
  const [ocupado, setOcupado] = useState(false)
  const [toast, setToast] = useState('')

  const [actualizando, actualizar] = useActualizar()
  async function cargar() {
    setError('')
    try { setMovs(await getMovimientos()) } catch (e) { setError(errTxt(e)); setMovs([]) }
  }
  useEffect(() => {
    cargar()
    getArticulosAdmin().then(setArticulos).catch(() => {})
  }, [])
  const aviso = t => { setToast(t); setTimeout(() => setToast(''), 3500) }

  const activos = (movs || []).filter(p => !p.anulado)
  const meDebeTotal = activos.filter(meDebe).reduce((s, p) => s + saldo(p), 0)
  const leDeboTotal = activos.filter(p => !meDebe(p)).reduce((s, p) => s + saldo(p), 0)
  const neto = meDebeTotal - leDeboTotal

  const lista = useMemo(() => {
    const t = norm(q).trim()
    return (movs || []).filter(p => filtro === 'anul' ? p.anulado : !p.anulado && (filtro === 'todos' || saldo(p) > 0))
      .filter(p => !t || norm([p.idPago, p.articuloNombre, p.articuloId, p.descripcion, p.etiqueta, p.reporte].join(' ')).includes(t))
      .sort((a, b) => fechaNum(b.fechaIngreso) - fechaNum(a.fechaIngreso) || String(b.idPago).localeCompare(String(a.idPago)))
  }, [movs, filtro, q])

  function nuevo(lado) {
    setForm({ lado, clase: lado === 'me' ? 'producto' : 'gasto', articulo: null, cantidad: 1, costo: '', etiqueta: ETIQUETAS_PERSONALES[0], descripcion: '', monto: '', mes: hoyISO().slice(0, 7), fecha: hoyISO(), yaPagado: '' })
  }
  function editar(p) {
    const art = articulos.find(a => a.id === p.articuloId)
    setForm({ editando: p, lado: meDebe(p) ? 'me' : 'le', clase: p.articuloId ? 'producto' : 'gasto', articulo: p.articuloId ? (art || { id: p.articuloId, nombre: p.articuloNombre }) : null,
      cantidad: p.cantidad || 1, costo: String(p.costoUnitario || ''), etiqueta: p.etiqueta || 'Otros', descripcion: p.descripcion || '', monto: String(p.costoTotal || ''),
      mes: p.correspondeA || '', fecha: aISO(p.fechaIngreso) || hoyISO(), yaPagado: p.montoPagado ? String(p.montoPagado) : '' })
  }

  async function guardar() {
    const f = form, esProd = f.clase === 'producto'
    if (esProd && !f.articulo) return aviso('Elegí el producto')
    const costo = esProd ? parseMonto(f.costo) : parseMonto(f.monto)
    if (!(costo > 0)) return aviso(esProd ? 'Falta el costo del producto' : 'Falta el monto')
    const m = {
      tipo: f.lado === 'me' ? TIPO_ME_DEBE : (esProd ? TIPO_PRODUCTO_LE_DEBO : (f.editando?.tipo === TIPO_SALDO ? TIPO_SALDO : TIPO_LE_DEBO)),
      fecha: aAR(f.fecha), articuloId: esProd ? f.articulo.id : '', articuloNombre: esProd ? f.articulo.nombre : '',
      cantidad: esProd ? Math.max(1, Number(f.cantidad) || 1) : 1, costoUnitario: costo,
      descripcion: f.descripcion.trim(), etiqueta: esProd ? '' : f.etiqueta, correspondeA: esProd ? '' : f.mes,
      montoPagado: parseMonto(f.yaPagado) || 0, fechaPago: parseMonto(f.yaPagado) > 0 ? (f.editando?.fechaPago || aAR(f.fecha)) : '',
    }
    setOcupado(true)
    try {
      if (f.editando) await actualizarMovimiento(f.editando, m, usuario)
      else await registrarMovimiento(m, usuario)
      setForm(null); aviso(f.editando ? 'Cambios guardados' : 'Guardado'); await cargar()
    } catch (e) { aviso(errTxt(e)) } finally { setOcupado(false) }
  }
  async function hacerPago() {
    const monto = parseMonto(pagar.monto)
    if (!(monto > 0)) return aviso('Falta el monto')
    setOcupado(true)
    try { await registrarPagoMovimiento(pagar.p, Math.min(monto, saldo(pagar.p)), aAR(pagar.fecha), usuario); setPagar(null); aviso('Listo'); await cargar() }
    catch (e) { aviso(errTxt(e)) } finally { setOcupado(false) }
  }
  async function hacerAnular() {
    setOcupado(true)
    try { await anularMovimiento(anular, usuario); setAnular(null); aviso('Anulado'); await cargar() }
    catch (e) { aviso(errTxt(e)) } finally { setOcupado(false) }
  }


  const f = form
  // Productos 3D de Adrián: los que dicen "3D" en el nombre, menos los que no son suyos, más los que no lo dicen (LOCAL.productos3d)
  const P3D = LOCAL.productos3d || {}
  const es3d = a => (P3D.incluir || []).includes(a.id) || (/3\s?d/i.test(a.nombre) && !(P3D.excluir || []).includes(a.id))
  const art3d = f && f.clase === 'producto' ? articulos.filter(a => (f.todos || es3d(a)) && (!f.buscar || norm(a.nombre + ' ' + a.id).includes(norm(f.buscar)))).slice(0, 80) : []
  const totalForm = f ? (f.clase === 'producto' ? (Number(f.cantidad) || 0) * (parseMonto(f.costo) || 0) : parseMonto(f.monto) || 0) : 0

  return (
    <div className={clasePagina(actualizando)} style={S.page}>
      <div style={S.head}>
        <div style={S.titulo}>👤 Mis pagos con {CONTRAPARTE}</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button style={S.btnMe} onClick={() => nuevo('me')}>+ Me debe</button>
          <button style={S.btnLe} onClick={() => nuevo('le')}>+ Le debo</button>
          <button style={S.btnSec} onClick={() => setReporte({})}>🧾 Reporte</button>
          <button style={S.btnSec} onClick={() => actualizar(cargar)} aria-label="Actualizar"><span className="giro">↻</span></button>
        </div>
      </div>
      <div style={S.cards}>
        <div style={S.mini}><div style={S.miniL}>{CONTRAPARTE} te debe</div><div style={{ ...S.miniV, color: 'var(--info)' }}>{$(meDebeTotal)}</div></div>
        <div style={S.mini}><div style={S.miniL}>Le debés</div><div style={{ ...S.miniV, color: 'var(--aviso)' }}>{$(leDeboTotal)}</div></div>
        <div style={S.mini}><div style={S.miniL}>Neto</div><div style={{ ...S.miniV, color: neto >= 0 ? 'var(--info)' : 'var(--aviso)' }}>{neto >= 0 ? `Te debe ${$(neto)}` : `Le debés ${$(-neto)}`}</div></div>
      </div>
      <div style={S.filtros}>
        {[['pend', 'Pendientes'], ['todos', 'Todos'], ['anul', 'Anulados']].map(([k, t]) => <button key={k} style={{ ...S.chip, ...(filtro === k ? S.chipOn : {}) }} onClick={() => setFiltro(k)} aria-pressed={filtro === k}>{t}</button>)}
        <input style={S.buscar} placeholder="Buscar…" value={q} onChange={e => setQ(e.target.value)} aria-label="Buscar movimiento" />
      </div>
      {error && <div style={S.error}>{error}</div>}
      {!movs ? <ListaHuesos filas={3} /> : !lista.length ? <div style={S.vacio}>No hay movimientos{filtro === 'pend' ? ' pendientes' : ''}.</div> : (
        <div style={S.tablaWrap}><table style={S.tabla}><thead><tr>
          {['Fecha', '', 'Detalle', 'Total', 'Pagado', 'Falta', ''].map((h, i) => <th key={i} style={S.th}>{h}</th>)}
        </tr></thead><tbody>
          {lista.map(p => {
            const md = meDebe(p)
            return (
              <tr key={p.idPago} style={p.anulado ? { opacity: 0.45 } : {}}>
                <td style={S.td}>{p.fechaIngreso}</td>
                <td style={S.td}><span style={{ ...S.badge, color: md ? 'var(--info)' : 'var(--aviso)', borderColor: md ? 'var(--info)' : 'var(--aviso)' }}>{md ? 'Me debe' : p.tipo === TIPO_SALDO ? 'Saldo' : 'Le debo'}</span></td>
                <td style={{ ...S.td, minWidth: 220 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>{p.articuloId && <FotoArticulo id={p.articuloId} nombre={p.articuloNombre} tam={44} />}<div>
                  {p.articuloNombre ? `${p.articuloNombre}${p.cantidad > 1 ? ` × ${p.cantidad}` : ''}` : (p.etiqueta || 'Otros')}
                  <span style={S.sub}>{[p.articuloId, p.descripcion, p.correspondeA ? nombreMesGasto(p.correspondeA) : '', p.idPago].filter(Boolean).join(' · ')}</span>
                  </div></div>
                </td>
                <td style={S.td}>{$(p.costoTotal)}</td>
                <td style={S.td}>{p.montoPagado ? $(p.montoPagado) : '–'}{p.fechaPago && <span style={S.sub}>{p.fechaPago}</span>}</td>
                <td style={{ ...S.td, fontWeight: 700 }}>{saldo(p) > 0 ? $(saldo(p)) : '✓'}</td>
                <td style={S.td}>
                  {p.anulado ? 'Anulado' : p.reporte ? <button style={S.link} onClick={() => setReporte({ verId: p.reporte })}>🧾 {p.reporte}</button> : (
                    <div style={{ display: 'flex', gap: 6 }}>
                      {saldo(p) > 0 && <button style={S.accion} onClick={() => setPagar({ p, monto: String(Math.round(saldo(p))), fecha: hoyISO() })}>{md ? 'Cobrar' : 'Pagar'}</button>}
                      <button style={S.accion} onClick={() => editar(p)} aria-label={`Editar ${p.idPago}`}>✏️</button>
                      <button style={{ ...S.accion, color: 'var(--mal)' }} onClick={() => setAnular(p)}>Anular</button>
                    </div>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody></table></div>
      )}

      {f && (
        <div style={S.overlay} onClick={() => !ocupado && setForm(null)}>
          <div style={S.modal} onClick={e => e.stopPropagation()} role="dialog" aria-label="Movimiento">
            <div style={S.titulo}>{f.editando ? 'Editar' : 'Nuevo'} · {f.lado === 'me' ? `${CONTRAPARTE} Me debe` : `Le debo a ${CONTRAPARTE}`}</div>
            <div style={S.fila}>
              {[['me', 'Me debe'], ['le', 'Le debo']].map(([k, t]) => <button key={k} style={{ ...S.chip, ...(f.lado === k ? S.chipOn : {}) }} onClick={() => setForm({ ...f, lado: k })}>{t}</button>)}
              <span style={{ width: 12 }} />
              {[['producto', 'Productos 3D'], ['gasto', 'Gasto']].map(([k, t]) => <button key={k} style={{ ...S.chip, ...(f.clase === k ? S.chipOn : {}) }} onClick={() => setForm({ ...f, clase: k })}>{t}</button>)}
            </div>
            {f.clase === 'producto' ? (<>
              <div style={S.fila}>
                <input style={{ ...S.input, flex: 1 }} placeholder="Buscar producto…" value={f.buscar || ''} onChange={e => setForm({ ...f, buscar: e.target.value })} aria-label="Buscar producto" />
                <label style={S.check}><input type="checkbox" checked={!!f.todos} onChange={e => setForm({ ...f, todos: e.target.checked })} /> ver todos (no solo 3D)</label>
              </div>
              <div style={S.listaArts}>
                {art3d.map(a => (
                  <button key={a.id} style={{ ...S.art, ...(f.articulo?.id === a.id ? S.chipOn : {}) }} onClick={() => setForm({ ...f, articulo: a, costo: String(parseMonto(a.costoUnitario) || '') })}>
                    <FotoArticulo src={a.foto} id={a.id} tam={44} /><span style={{ flex: 1, textAlign: 'left' }}>{a.nombre}<span style={S.sub}>{a.id}</span></span><span>{$(parseMonto(a.costoUnitario))}</span>
                  </button>
                ))}
                {!art3d.length && <div style={S.sub}>Sin resultados.</div>}
              </div>
              <div style={S.fila}>
                <label style={S.lbl}>Cantidad<input style={S.input} type="number" min="1" value={f.cantidad} onChange={e => setForm({ ...f, cantidad: e.target.value })} /></label>
                <label style={S.lbl}>Costo c/u<input style={S.input} inputMode="numeric" value={f.costo} onChange={e => setForm({ ...f, costo: e.target.value })} /></label>
              </div>
            </>) : (<>
              <div style={S.fila}>
                <label style={S.lbl}>Concepto<select style={S.input} value={f.etiqueta} onChange={e => setForm({ ...f, etiqueta: e.target.value })}>{ETIQUETAS_PERSONALES.map(x => <option key={x}>{x}</option>)}</select></label>
                <label style={S.lbl}>Monto<input style={S.input} inputMode="numeric" value={f.monto} onChange={e => setForm({ ...f, monto: e.target.value })} /></label>
                <label style={S.lbl}>Corresponde a<input style={S.input} type="month" value={f.mes} onChange={e => setForm({ ...f, mes: e.target.value })} /></label>
              </div>
            </>)}
            <div style={S.fila}>
              <label style={{ ...S.lbl, flex: 2 }}>Detalle (opcional)<input style={S.input} value={f.descripcion} onChange={e => setForm({ ...f, descripcion: e.target.value })} /></label>
              <label style={S.lbl}>Fecha<input style={S.input} type="date" value={f.fecha} onChange={e => setForm({ ...f, fecha: e.target.value })} /></label>
              <label style={S.lbl}>Ya {f.lado === 'me' ? 'cobrado' : 'pagado'}<input style={S.input} inputMode="numeric" placeholder="0" value={f.yaPagado} onChange={e => setForm({ ...f, yaPagado: e.target.value })} /></label>
            </div>
            <div style={{ ...S.fila, justifyContent: 'space-between', marginTop: 10 }}>
              <b>Total {$(totalForm)}</b>
              <div style={{ display: 'flex', gap: 8 }}>
                <button style={S.btnSec} onClick={() => setForm(null)} disabled={ocupado}>Cancelar</button>
                <button style={S.btnMe} onClick={guardar} disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar'}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {pagar && (
        <div style={S.overlay} onClick={() => !ocupado && setPagar(null)}>
          <div style={{ ...S.modal, maxWidth: 420 }} onClick={e => e.stopPropagation()} role="dialog" aria-label="Pagar o cobrar">
            <div style={S.titulo}>{meDebe(pagar.p) ? 'Cobrar' : 'Pagar'}</div>
            <div style={S.p}>{pagar.p.articuloNombre || pagar.p.etiqueta} · falta {$(saldo(pagar.p))}</div>
            <div style={S.fila}>
              <label style={S.lbl}>Monto<input style={S.input} inputMode="numeric" value={pagar.monto} onChange={e => setPagar({ ...pagar, monto: e.target.value })} /></label>
              <label style={S.lbl}>Fecha<input style={S.input} type="date" value={pagar.fecha} onChange={e => setPagar({ ...pagar, fecha: e.target.value })} /></label>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 12, justifyContent: 'flex-end' }}>
              <button style={S.btnSec} onClick={() => setPagar(null)} disabled={ocupado}>Cancelar</button>
              <button style={S.btnMe} onClick={hacerPago} disabled={ocupado}>{ocupado ? 'Guardando…' : 'Confirmar'}</button>
            </div>
          </div>
        </div>
      )}

      {anular && (
        <div style={S.overlay} onClick={() => !ocupado && setAnular(null)}>
          <div style={{ ...S.modal, maxWidth: 420 }} onClick={e => e.stopPropagation()} role="dialog" aria-label="Anular">
            <div style={S.titulo}>Anular</div>
            <div style={S.p}>{anular.articuloNombre || anular.etiqueta} · {$(anular.costoTotal)} · {anular.idPago}</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 12, justifyContent: 'flex-end' }}>
              <button style={S.btnSec} onClick={() => setAnular(null)} disabled={ocupado}>Cancelar</button>
              <button style={{ ...S.btnLe, background: 'var(--mal)', color: 'var(--on-accent)' }} onClick={hacerAnular} disabled={ocupado}>Anular</button>
            </div>
          </div>
        </div>
      )}

      {reporte && movs && (
        <ReporteCuenta pagos={movs} articulos={articulos} empleado={usuario} contraparteInicial={CONTRAPARTE} verId={reporte.verId || ''}
          api={apiReportesPersonal} local={usuario} claveDe={() => 'mama'} nombreDe={() => CONTRAPARTE}
          onCerrar={() => setReporte(null)} onCambio={cargar} />
      )}
      {toast && <div style={S.toast} role="status">{toast}</div>}
    </div>
  )
}

const BC = 'Barlow Condensed, sans-serif', BA = 'Barlow, sans-serif'
const S = {
  page: { flex: 1, overflowY: 'auto', padding: 16, fontFamily: BA, color: 'var(--text)' },
  card: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: 20, maxWidth: 680 },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 },
  titulo: { fontFamily: BC, fontWeight:700, fontSize: 22, color: 'var(--accent-text)', marginBottom: 6 },
  p: { fontSize: 15, lineHeight: 1.5 },
  cards: { display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 },
  mini: { flex: '1 1 180px', background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: '10px 14px' },
  miniL: { fontFamily: BC, fontWeight: 700, fontSize: 13, color: 'var(--muted)' },
  miniV: { fontFamily: BC, fontWeight:700, fontSize: 26 },
  filtros: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 },
  chip: { padding: '7px 12px', borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: BA, fontSize: 14, cursor: 'pointer' },
  chipOn: { border: '1px solid var(--accent)', background: 'color-mix(in srgb, var(--accent) 7%, transparent)', fontWeight: 700 },
  buscar: { flex: 1, minWidth: 160, padding: '8px 12px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)', fontSize: 15 },
  tablaWrap: { overflowX: 'auto', background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6 },
  tabla: { width: '100%', borderCollapse: 'collapse', fontSize: 14 },
  th: { textAlign: 'left', padding: '8px 10px', fontFamily: BC, fontWeight: 700, color: 'var(--muted)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' },
  td: { padding: '8px 10px', borderBottom: '1px solid var(--border)', verticalAlign: 'top', whiteSpace: 'nowrap' },
  sub: { display: 'block', fontSize:13, color: 'var(--muted)', whiteSpace: 'normal' },
  badge: { fontFamily: BC, fontWeight:700, fontSize:13, border: '1px solid', borderRadius: 3, padding: '1px 6px' },
  accion: { padding: '5px 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontSize: 13, cursor: 'pointer' },
  link: { background: 'none', border: 'none', color: 'var(--accent-text)', cursor: 'pointer', fontFamily: BC, fontWeight: 700, fontSize: 14 },
  btnMe: { padding: '9px 14px', borderRadius: 6, border: 'none', background: 'var(--accent)', color:'var(--on-accent)', fontFamily: BC, fontWeight:700, fontSize: 16, cursor: 'pointer' },
  btnLe: { padding: '9px 14px', borderRadius: 6, border: '1px solid var(--aviso)', background: 'none', color: 'var(--aviso)', fontFamily: BC, fontWeight:700, fontSize: 16, cursor: 'pointer' },
  btnSec: { padding: '9px 14px', borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: BC, fontWeight: 700, fontSize: 16, cursor: 'pointer' },
  vacio: { padding: 30, textAlign: 'center', color: 'var(--muted)' },
  error: { padding: '10px 12px', borderRadius: 6, background: 'color-mix(in srgb, var(--mal) 12%, transparent)', color: 'var(--mal)', marginBottom: 10 },
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 },
  modal: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: 18, width: '100%', maxWidth: 640, maxHeight: '92vh', overflowY: 'auto' },
  fila: { display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap', marginTop: 10 },
  lbl: { flex: 1, minWidth: 120, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13, color: 'var(--muted)' },
  input: { padding: '9px 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)', fontSize: 15 },
  check: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--muted)' },
  listaArts: { maxHeight: 220, overflowY: 'auto', marginTop: 8, border: '1px solid var(--border)', borderRadius: 6, padding: 6 },
  art: { width: '100%', display: 'flex', gap: 10, alignItems: 'center', padding: '7px 10px', marginBottom: 4, borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontSize: 14, cursor: 'pointer' },
  toast: { position: 'fixed', bottom: 90, left: '50%', transform: 'translateX(-50%)', background: '#111827', color: '#fff', padding: '10px 18px', borderRadius: 6, zIndex: 500, fontFamily: BA },
}
