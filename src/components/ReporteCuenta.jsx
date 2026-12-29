// src/components/ReporteCuenta.jsx
// Pagos → 🧾 Reporte: se eligen renglones pendientes con una persona (los "a cobrar" suman a favor del
// local, los pagos restan), se ve la hoja y se exporta en PDF o imagen. Exportar no guarda nada.
// "Cerrar" deja los renglones saldados con el número del reporte (ver cerrarReporte en sheets.js).
// También lista los reportes cerrados, para volver a verlos, exportarlos o reabrirlos.
import { urlLiviana } from '../lib/comprimirImagen.js'
import { useEffect, useMemo, useState } from 'react'
import { getReportes as getReportesLocal, cerrarReporte as cerrarLocal, reabrirReporte as reabrirLocal, editarMontoACobrar, FORMAS_SALDO, TIPO_A_COBRAR } from '../api/sheets.js'
import { parseMonto } from '../lib/montos.js'
import { saldoPago } from './DeudasPorMes.jsx'
import { contrapartes, puedeEntrar, ladoDe, lineaDe, claveContraparte as claveLocal, nombreContraparte as nombreLocalDe, nombreLocal as nombreLocalPropio, estiloNombre, totales, secciones, textoSaldo, textoForma, fmt$, pngDelReporte, pdfDelReporte, compartirODescargar, nombreArchivo } from '../lib/reporteCuenta.js'

const hoyAR = () => new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })
const formaDeTexto = t => Object.keys(FORMAS_SALDO).find(k => FORMAS_SALDO[k] === t) || ''
const ERRORES = {
  CAMBIARON: 'Algún renglón cambió mientras armabas el reporte (alguien lo pagó, editó o anuló). Volvé a elegir las líneas.',
  SALDO_EN_OTRO_REPORTE: 'No se puede reabrir: la diferencia de este reporte ya entró en otro reporte cerrado. Reabrí primero ese.',
  SALDO_YA_PAGADO: 'No se puede reabrir: la diferencia que pasó al próximo reporte ya se pagó en parte.',
  YA_REABIERTO: 'Este reporte ya estaba reabierto.',
}

// editarMonto: solo en la planilla del local (en Mis pagos no está, y no aparece el ✏️)
const API_LOCAL = { getReportes: getReportesLocal, cerrarReporte: cerrarLocal, reabrirReporte: reabrirLocal, editarMonto: editarMontoACobrar }
// api / local / claveDe / nombreDe: para usar el mismo reporte con otra planilla (Mis pagos de Adrián)
export default function ReporteCuenta({ pagos, articulos = [], empleado = '', contraparteInicial = '', verId = '', onCerrar, onCambio, api = API_LOCAL, local = '', claveDe = claveLocal, nombreDe = nombreLocalDe }) {
  const { getReportes, cerrarReporte, reabrirReporte, editarMonto } = api
  const claveContraparte = claveDe, nombreContraparte = nombreDe
  const nombreLocal = () => local || nombreLocalPropio()
  const [vista, setVista] = useState(verId ? 'cerrados' : 'elegir')
  const opciones = useMemo(() => contrapartes(pagos, contraparteInicial || 'Mamá', { clave: claveDe, nombre: nombreDe }), [pagos, contraparteInicial])
  const [contraparte, setContraparte] = useState(() => nombreContraparte(contraparteInicial) || opciones[0]?.nombre || '')
  const [sel, setSel] = useState(() => new Set())
  const [rep, setRep] = useState(null)          // el reporte que se está viendo
  const [reportes, setReportes] = useState(null)
  const [confirmar, setConfirmar] = useState(null) // 'cerrar' | 'reabrir'
  const [forma, setForma] = useState('')
  const [ocupado, setOcupado] = useState('')
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [busca, setBusca] = useState('')   // filtra las líneas para elegir (no cambia lo ya elegido)
  const [editando, setEditando] = useState(null) // { p, monto, motivo, detalle, error, guardando }

  const porId = useMemo(() => Object.fromEntries(pagos.map(p => [p.idPago, p])), [pagos])
  const artPorId = useMemo(() => Object.fromEntries(articulos.map(a => [a.id, a])), [articulos])
  const linea = (p, monto) => lineaDe(p, monto, artPorId[p.articuloId])
  const cargarReportes = () => getReportes().then(r => setReportes(r.slice().reverse())).catch(() => setReportes([]))
  useEffect(() => { cargarReportes() }, [])
  // Abrir directo un reporte cerrado (desde el número en un renglón de Pagos)
  useEffect(() => { if (verId && reportes) { const r = reportes.find(x => x.id === verId); if (r) verReporte(r) } }, [verId, reportes])

  const disponibles = useMemo(() => pagos.filter(p => puedeEntrar(p) && claveContraparte(p.proveedor) === claveContraparte(contraparte)), [pagos, contraparte])
  // Buscador: todas las palabras tienen que estar en el producto, código, fecha, número de pago o monto
  const sinTildes = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const palabras = sinTildes(busca).split(/\s+/).filter(Boolean)
  const coincide = p => { if (!palabras.length) return true; const l = linea(p); const txt = sinTildes([l.detalle, l.extra, l.grupo, l.fecha, p.idPago, p.articuloId, p.descripcion, Math.round(saldoPago(p))].join(' ')); return palabras.every(w => txt.includes(w)) }
  const lados = ['cobrar', 'pagar'].map(lado => ({ lado, lista: disponibles.filter(p => ladoDe(p) === lado && coincide(p)).sort((a, b) => String(a.idPago).localeCompare(String(b.idPago))) }))
  const ocultasElegidas = palabras.length ? disponibles.filter(p => sel.has(p.idPago) && !coincide(p)).length : 0
  const elegidas = disponibles.filter(p => sel.has(p.idPago)).map(p => linea(p))
  const t = totales(elegidas)

  function cambiarContraparte(n) { setContraparte(n); setSel(new Set()); setBusca('') }
  const alternar = id => setSel(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const todasDe = lista => lista.length > 0 && lista.every(p => sel.has(p.idPago))
  const alternarTodas = lista => setSel(s => { const n = new Set(s); const todas = lista.every(p => n.has(p.idPago)); lista.forEach(p => todas ? n.delete(p.idPago) : n.add(p.idPago)); return n })

  function verBorrador() {
    setError(''); setAviso('')
    setRep({ fecha: hoyAR(), usuario: empleado, contraparte, local: nombreLocal(), lineas: elegidas })
    setVista('ver')
  }
  function verReporte(r) {
    setError(''); setAviso('')
    const lineas = r.detalle.map(d => {
      const p = porId[d.i]
      const base = p ? linea(p, d.m) : { idPago: d.i, grupo: 'Otros', fecha: '', detalle: '(renglón no encontrado)', extra: '' }
      return { ...base, lado: d.l === 'c' ? 'cobrar' : 'pagar', monto: d.m }
    })
    setRep({ id: r.id, fecha: r.fecha, hora: r.hora, usuario: r.usuario, contraparte: nombreContraparte(r.contraparte), local: nombreLocal(), lineas, forma: formaDeTexto(r.forma), lineaSaldo: r.lineaSaldo, estado: r.estado, guardado: r })
    setVista('ver')
  }

  async function exportar(tipo) {
    setOcupado(tipo); setError('')
    try {
      const blob = tipo === 'pdf' ? await pdfDelReporte(rep) : await pngDelReporte(rep)
      const r = await compartirODescargar(blob, nombreArchivo(rep, tipo === 'pdf' ? 'pdf' : 'png'))
      if (r === 'descargado') setAviso(`Se descargó el ${tipo === 'pdf' ? 'PDF' : 'la imagen'}.${rep.id ? '' : ' No se guardó nada en la planilla.'}`)
    } catch (e) { console.error(e); setError('No se pudo generar el archivo.') }
    finally { setOcupado('') }
  }

  async function hacerCierre() {
    const saldo = totales(rep.lineas).saldo
    if (Math.abs(saldo) >= 0.5 && !forma) { setError('Elegí qué pasa con la diferencia.'); return }
    setOcupado('cerrar'); setError('')
    try {
      const r = await cerrarReporte({ contraparte: rep.contraparte, lineas: rep.lineas.map(l => ({ idPago: l.idPago, lado: l.lado, monto: l.monto })), forma, empleado })
      setRep(x => ({ ...x, id: r.id, fecha: r.fecha, hora: r.hora, forma: r.forma, lineaSaldo: r.lineaSaldo, estado: 'CERRADO' }))
      setConfirmar(null); setSel(new Set())
      setAviso(`Reporte ${r.id} cerrado: ${rep.lineas.length} líneas saldadas.${r.lineaSaldo ? ` La diferencia quedó en ${r.lineaSaldo}.` : ''} Ya podés exportarlo con su número.`)
      cargarReportes()
      onCambio?.()
    } catch (e) { console.error(e); setError(ERRORES[e.message] || 'No se pudo cerrar el reporte. No se cambió nada o se cambió en parte: tocá ↻ en Pagos y revisá.') }
    finally { setOcupado('') }
  }

  async function hacerReapertura() {
    setOcupado('reabrir'); setError('')
    try {
      const guardado = rep.guardado || (await getReportes()).find(x => x.id === rep.id)
      await reabrirReporte(guardado, empleado)
      setConfirmar(null)
      setAviso(`Reporte ${rep.id} reabierto: sus líneas volvieron a como estaban.`)
      setRep(x => ({ ...x, estado: 'REABIERTO' }))
      cargarReportes()
      onCambio?.()
    } catch (e) { console.error(e); setError(ERRORES[e.message] || 'No se pudo reabrir el reporte.') }
    finally { setOcupado('') }
  }

  const nCerrados = (reportes || []).filter(r => r.estado === 'CERRADO').length

  // ✏️ Cambiar el total de un "a cobrar" (servicio pagado vencido, con recargo): se guarda en el renglón de Pagos
  const editable = p => p.tipo === TIPO_A_COBRAR && !p.articuloId
  async function guardarMonto() {
    const e = editando, nuevo = parseMonto(e.monto)
    if (!(nuevo > 0)) { setEditando({ ...e, error: 'Escribí el monto nuevo.' }); return }
    if (nuevo < (e.p.montoPagado || 0)) { setEditando({ ...e, error: `No puede ser menor a lo que ya se cobró (${fmt$(e.p.montoPagado)}).` }); return }
    if (e.motivo === 'Otro' && !e.detalle.trim()) { setEditando({ ...e, error: 'Contá por qué cambia el monto.' }); return }
    if (Math.abs(nuevo - (e.p.costoTotal || 0)) < 0.5) { setEditando(null); return }
    setEditando({ ...e, guardando: true, error: '' })
    try {
      await editarMonto(e.p, nuevo, { motivo: e.motivo, detalle: e.detalle, editor: empleado })
      await onCambio?.()
      setEditando(null)
    } catch (err) {
      console.error(err)
      setEditando({ ...e, guardando: false, error: err.message === 'CAMBIARON' ? 'Este renglón cambió en Pagos (lo pagaron, editaron o anularon). Cerrá y volvé a abrir el reporte.' : 'No se pudo guardar. Probá de nuevo.' })
    }
  }

  return (
    <div style={S.overlay} role="dialog" aria-label="Reporte de cuenta">
      <div style={S.panel}>
        <div style={S.cabecera}>
          <div style={S.titulo}>🧾 Reporte de cuenta</div>
          <button style={S.cerrarX} onClick={onCerrar} aria-label="Cerrar">✕</button>
        </div>
        {vista !== 'ver' && (
          <div style={S.tabs}>
            <button style={{ ...S.tab, ...(vista === 'elegir' ? S.tabOn : {}) }} onClick={() => setVista('elegir')} aria-pressed={vista === 'elegir'}>Armar reporte</button>
            <button style={{ ...S.tab, ...(vista === 'cerrados' ? S.tabOn : {}) }} onClick={() => setVista('cerrados')} aria-pressed={vista === 'cerrados'}>Reportes cerrados{reportes ? ` (${nCerrados})` : ''}</button>
          </div>
        )}

        {vista === 'elegir' && (<>
          <div style={S.cuerpo}>
            {!opciones.length ? <div style={S.vacio}>No hay líneas pendientes para armar un reporte.</div> : (<>
              <div style={S.etiqueta}>Cuenta con</div>
              <div style={S.chips}>
                {opciones.map(o => (
                  <button key={o.nombre} style={{ ...S.chip, ...(o.clave === claveContraparte(contraparte) ? S.chipOn : {}) }} onClick={() => cambiarContraparte(o.nombre)} aria-pressed={o.clave === claveContraparte(contraparte)}>
                    {o.nombre} <span style={S.chipSub}>{o.n}</span>
                  </button>
                ))}
              </div>
              <div style={S.buscaWrap}>
                <input style={S.busca} value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar producto, código, fecha o monto…" aria-label="Buscar en las líneas" />
                {busca && <button style={S.buscaX} onClick={() => setBusca('')} aria-label="Borrar búsqueda">✕</button>}
              </div>
              {ocultasElegidas > 0 && <div style={S.vacioChico}>Hay {ocultasElegidas} línea{ocultasElegidas > 1 ? 's' : ''} elegida{ocultasElegidas > 1 ? 's' : ''} que no se ve{ocultasElegidas > 1 ? 'n' : ''} con esta búsqueda (siguen en el reporte).</div>}
              {lados.map(({ lado, lista }) => (
                <div key={lado} style={{ marginTop: 18 }}>
                  <div style={{ ...S.ladoTitulo, color: lado === 'cobrar' ? 'var(--info)' : 'var(--aviso)' }}>
                    <span>{lado === 'cobrar' ? `A COBRAR · suman a favor de ${nombreLocal()}` : `PAGOS · restan, a favor de ${contraparte}`}</span>
                    {lista.length > 0 && <button style={S.todas} onClick={() => alternarTodas(lista)}>{todasDe(lista) ? 'Sacar todas' : `Elegir todas (${lista.length})`}</button>}
                  </div>
                  {!lista.length ? <div style={S.vacioChico}>{palabras.length ? 'Nada con esta búsqueda.' : 'Nada pendiente.'}</div> : lista.map(p => {
                    const l = linea(p), on = sel.has(p.idPago)
                    return (
                      <label key={p.idPago} style={{ ...S.fila, ...(on ? S.filaOn : {}) }}>
                        <input type="checkbox" checked={on} onChange={() => alternar(p.idPago)} style={S.check} aria-label={`${l.detalle} ${fmt$(l.monto)}`} />
                        <span style={S.filaFecha}>{l.fecha || '—'}</span>
                        {l.producto && <Foto src={l.foto} tam={44} />}
                        <span style={S.filaDet}>{l.detalle}<span style={S.filaExtra}>{[l.grupo !== 'Mercadería' ? l.grupo : '', l.extra, p.idPago].filter(Boolean).join(' · ')}</span></span>
                        <span style={{ ...S.filaMonto, color: lado === 'cobrar' ? 'var(--info)' : 'var(--aviso)' }}>{lado === 'pagar' ? '− ' : ''}{fmt$(saldoPago(p))}</span>
                        {editarMonto && editable(p) && (
                          <button style={S.lapiz} title="Cambiar el monto (recargo por pago vencido)" aria-label={`Cambiar el monto de ${l.detalle}`}
                            onClick={e => { e.preventDefault(); e.stopPropagation(); setEditando({ p, monto: String(Math.round(p.costoTotal || 0)), motivo: 'Recargo por pago vencido', detalle: '', error: '' }) }}>✏️</button>
                        )}
                      </label>
                    )
                  })}
                </div>
              ))}
            </>)}
          </div>
          <div style={S.pie}>
            <div style={S.pieTotales}>
              <span>A cobrar <b style={{ color: 'var(--info)' }}>{fmt$(t.totalCobrar)}</b></span>
              <span>Pagos <b style={{ color: 'var(--aviso)' }}>− {fmt$(t.totalPagar)}</b></span>
              <span>Saldo <b style={{ color: t.saldo >= 0 ? 'var(--info)' : 'var(--aviso)' }}>{t.saldo >= 0 ? fmt$(t.saldo) : `− ${fmt$(-t.saldo)}`}</b></span>
            </div>
            <button style={{ ...S.btnPrincipal, ...(elegidas.length ? {} : S.btnOff) }} disabled={!elegidas.length} onClick={verBorrador}>Ver reporte ({elegidas.length})</button>
          </div>
        </>)}

        {vista === 'cerrados' && (
          <div style={S.cuerpo}>
            {!reportes ? <div style={S.vacio}>Cargando…</div> : !reportes.length ? <div style={S.vacio}>Todavía no se cerró ningún reporte.</div> : reportes.map(r => (
              <button key={r.id} style={{ ...S.filaRep, ...(r.estado !== 'CERRADO' ? { opacity: 0.6 } : {}) }} onClick={() => verReporte(r)}>
                <span style={S.repId}>{r.id}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <b>{nombreContraparte(r.contraparte)}</b> · {r.fecha} · {r.nLineas} líneas · por {r.usuario || '—'}
                  <span style={S.filaExtra}>{r.saldo > 0 ? `${nombreContraparte(r.contraparte)} debía ${fmt$(r.saldo)}` : r.saldo < 0 ? `${nombreLocal()} debía ${fmt$(-r.saldo)}` : 'A mano'} · {r.forma}{r.estado !== 'CERRADO' ? ` · Reabierto ${r.reabierto}` : ''}</span>
                </span>
                <span style={S.ver}>Ver ›</span>
              </button>
            ))}
          </div>
        )}

        {vista === 'ver' && rep && (<>
          <div style={S.cuerpo}>
            {aviso && <div style={S.aviso} role="status">{aviso}</div>}
            {error && <div style={S.error} role="alert">{error}</div>}
            <HojaReporte rep={rep} />
          </div>
          <div style={{ ...S.pie, flexWrap: 'wrap' }}>
            <button style={S.btnSec} onClick={() => { setVista(rep.id ? 'cerrados' : 'elegir'); setAviso(''); setError('') }}>← {rep.id ? 'Reportes' : 'Cambiar líneas'}</button>
            <div style={{ flex: 1 }} />
            <button style={S.btnSec} onClick={() => exportar('pdf')} disabled={!!ocupado}>{ocupado === 'pdf' ? 'Armando…' : '📄 PDF'}</button>
            <button style={S.btnSec} onClick={() => exportar('png')} disabled={!!ocupado}>{ocupado === 'png' ? 'Armando…' : '🖼 Imagen'}</button>
            {!rep.id && <button style={S.btnPrincipal} onClick={() => { setForma(''); setError(''); setConfirmar('cerrar') }} disabled={!!ocupado}>✅ Cerrar {rep.lineas.length} líneas…</button>}
            {rep.id && rep.estado === 'CERRADO' && <button style={S.btnPeligro} onClick={() => { setError(''); setConfirmar('reabrir') }} disabled={!!ocupado}>↩ Reabrir</button>}
          </div>
        </>)}

        {confirmar === 'cerrar' && rep && (() => {
          const tt = totales(rep.lineas), hayDif = Math.abs(tt.saldo) >= 0.5
          return (
            <div style={S.overlay2} onClick={() => !ocupado && setConfirmar(null)}>
              <div style={S.dialogo} onClick={e => e.stopPropagation()} role="alertdialog" aria-label="Cerrar reporte">
                <div style={S.dialogoTitulo}>Cerrar el reporte</div>
                <div style={S.dialogoTexto}>
                  Las <b>{rep.lineas.length} líneas</b> quedan pagadas con su total como monto pagado, con fecha <b>{hoyAR()}</b> y el número del reporte. Ya no se pueden elegir para otro reporte. Si te equivocás, se puede reabrir.
                </div>
                <div style={{ ...S.dialogoTexto, fontWeight: 700 }}>{textoSaldo(rep)}</div>
                {hayDif && (<>
                  <div style={S.etiqueta}>¿Qué pasa con esa diferencia?</div>
                  {['PROXIMO', 'EFECTIVO', 'TRANSFERENCIA'].map(k => (
                    <label key={k} style={{ ...S.opcion, ...(forma === k ? S.filaOn : {}) }}>
                      <input type="radio" name="forma" checked={forma === k} onChange={() => setForma(k)} style={S.check} />
                      <span>{FORMAS_SALDO[k]}{k === 'PROXIMO' && <span style={S.filaExtra}>Queda una línea pendiente "Saldo del reporte" de {fmt$(Math.abs(tt.saldo))} {tt.saldo > 0 ? `que ${rep.contraparte} te debe` : `que le debés a ${rep.contraparte}`}, para el próximo reporte.</span>}</span>
                    </label>
                  ))}
                </>)}
                {error && <div style={S.error} role="alert">{error}</div>}
                <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                  <button style={{ ...S.btnSec, flex: 1 }} onClick={() => setConfirmar(null)} disabled={!!ocupado}>Cancelar</button>
                  <button style={{ ...S.btnPrincipal, flex: 2 }} onClick={hacerCierre} disabled={!!ocupado}>{ocupado === 'cerrar' ? 'Cerrando…' : 'Cerrar reporte'}</button>
                </div>
              </div>
            </div>
          )
        })()}

        {editando && (() => {
          const e = editando, l = linea(e.p), nuevo = parseMonto(e.monto) || 0, dif = nuevo - (e.p.costoTotal || 0)
          return (
            <div style={S.overlay2} onClick={() => !e.guardando && setEditando(null)}>
              <div style={S.dialogo} onClick={ev => ev.stopPropagation()} role="dialog" aria-label="Cambiar monto">
                <div style={S.dialogoTitulo}>Cambiar monto</div>
                <div style={S.dialogoTexto}><b>{l.detalle}</b><span style={S.filaExtra}>{e.p.idPago} · cargado por {fmt$(e.p.costoTotal)}</span></div>
                <div style={S.etiqueta}>Monto nuevo</div>
                <input style={S.inputMonto} inputMode="decimal" autoFocus value={e.monto} disabled={e.guardando}
                  onChange={ev => setEditando({ ...e, monto: ev.target.value, error: '' })} onKeyDown={ev => ev.key === 'Enter' && guardarMonto()} aria-label="Monto nuevo" />
                {Math.abs(dif) >= 0.5 && nuevo > 0 && <div style={{ ...S.filaExtra, fontFamily: 'Barlow, sans-serif', fontSize: 14, color: dif > 0 ? 'var(--aviso)' : 'var(--info)' }}>{dif > 0 ? `+ ${fmt$(dif)} de recargo` : `− ${fmt$(-dif)} menos`}</div>}
                <div style={S.etiqueta}>¿Por qué?</div>
                <div style={S.chips}>
                  {['Recargo por pago vencido', 'Monto mal cargado', 'Otro'].map(m => (
                    <button key={m} style={{ ...S.chip, ...(e.motivo === m ? S.chipOn : {}) }} onClick={() => setEditando({ ...e, motivo: m, error: '' })} aria-pressed={e.motivo === m} disabled={e.guardando}>{m}</button>
                  ))}
                </div>
                <input style={{ ...S.busca, marginTop: 8 }} value={e.detalle} maxLength={140} disabled={e.guardando} onChange={ev => setEditando({ ...e, detalle: ev.target.value, error: '' })}
                  placeholder={e.motivo === 'Otro' ? 'Contá qué pasó (obligatorio)' : 'Detalle (opcional, p. ej. "2° vencimiento")'} aria-label="Detalle" />
                <div style={{ ...S.dialogoTexto, fontSize: 13, color: 'var(--muted)', marginTop: 10 }}>Se guarda en el renglón de Pagos ({e.p.idPago}), con la constancia de quién lo cambió y por qué.</div>
                {e.error && <div style={S.error} role="alert">{e.error}</div>}
                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  <button style={{ ...S.btnSec, flex: 1 }} onClick={() => setEditando(null)} disabled={e.guardando}>Cancelar</button>
                  <button style={{ ...S.btnPrincipal, flex: 2 }} onClick={guardarMonto} disabled={e.guardando}>{e.guardando ? 'Guardando…' : 'Guardar'}</button>
                </div>
              </div>
            </div>
          )
        })()}

        {confirmar === 'reabrir' && rep && (
          <div style={S.overlay2} onClick={() => !ocupado && setConfirmar(null)}>
            <div style={S.dialogo} onClick={e => e.stopPropagation()} role="alertdialog" aria-label="Reabrir reporte">
              <div style={S.dialogoTitulo}>Reabrir {rep.id}</div>
              <div style={S.dialogoTexto}>
                Las {rep.lineas.length} líneas vuelven a como estaban antes del cierre (monto pagado, pagado y fecha) y quedan libres para otro reporte.
                {rep.lineaSaldo && <> La línea de la diferencia ({rep.lineaSaldo}) se anula.</>} El reporte queda en la lista como reabierto.
              </div>
              {error && <div style={S.error} role="alert">{error}</div>}
              <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                <button style={{ ...S.btnSec, flex: 1 }} onClick={() => setConfirmar(null)} disabled={!!ocupado}>Cancelar</button>
                <button style={{ ...S.btnPeligro, flex: 2 }} onClick={hacerReapertura} disabled={!!ocupado}>{ocupado === 'reabrir' ? 'Reabriendo…' : 'Reabrir'}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function NombreLocal({ n }) {
  const e = estiloNombre(n)
  return <span style={{ color: e.color, ...(e.borde ? { WebkitTextStroke: `1.5px ${e.borde}`, paintOrder: 'stroke fill' } : {}) }}>{n}</span>
}

function Foto({ src, tam }) {
  const [mal, setMal] = useState(false)
  const caja = { width: tam, height: tam, flexShrink: 0, borderRadius: 3, background: '#f3f4f6', border: '1px solid #e5e7eb', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', fontSize:13, color: '#9ca3af', textAlign: 'center' }
  return <span style={caja}>{src && !mal ? <img src={urlLiviana(src, 300)} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} onError={() => setMal(true)} /> : 'sin foto'}</span>
}

// La hoja tal como sale en el PDF (en pantalla, para revisarla antes de exportar o cerrar)
function HojaReporte({ rep }) {
  const t = totales(rep.lineas), forma = textoForma(rep)
  return (
    <div style={H.hoja}>
      {!rep.id && <div style={H.marca} aria-hidden="true">Borrador</div>}
      <div style={H.titulo}><NombreLocal n={rep.local} /> <span style={{ color: '#6b7280' }}>·</span> <NombreLocal n={rep.contraparte} /></div>
      <div style={H.sub}><b style={{ color: rep.id ? '#111827' : '#b91c1c' }}>{rep.id ? `Reporte ${rep.id}${rep.estado === 'REABIERTO' ? ' (reabierto)' : ''}` : 'BORRADOR — sin cerrar'}</b> · {rep.fecha}{rep.hora ? ` ${String(rep.hora).slice(0, 5)}` : ''} · hecho por {rep.usuario || '—'}</div>
      {secciones(rep).map(s => {
        const color = s.lado === 'cobrar' ? '#0f766e' : '#b45309'
        return (
          <div key={s.lado} style={{ marginTop: 18 }}>
            <div style={{ ...H.seccion, background: s.lado === 'cobrar' ? '#ecfdf5' : '#fff7ed', color }}><span>{s.titulo}</span><span>{s.lado === 'pagar' ? '− ' : ''}{fmt$(s.total)}</span></div>
            {s.grupos.map(g => (
              <div key={g.nombre}>
                {(s.grupos.length > 1 || g.nombre !== 'Mercadería') && <div style={H.grupo}><span>{g.nombre}</span><span style={H.suave}>{g.lineas.length} {g.lineas.length === 1 ? 'línea' : 'líneas'} · {fmt$(g.total)}</span></div>}
                {g.lineas.map(l => (
                  <div key={l.idPago} style={H.linea}>
                    <span style={H.fecha}>{l.fecha || '—'}</span>
                    {l.producto && <Foto src={l.foto} tam={56} />}
                    <span style={{ flex: 1, minWidth: 0 }}>{l.detalle}{l.extra && <span style={H.extra}>{l.extra}</span>}</span>
                    <span style={{ textAlign: 'right', color, fontWeight: 600, whiteSpace: 'nowrap' }}>{l.lado === 'pagar' ? '− ' : ''}{fmt$(l.monto)}<span style={H.id}>{l.idPago}</span></span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )
      })}
      <div style={H.saldo}>
        <div style={H.saldoFila}><span>A cobrar (a favor de {rep.local})</span><span style={{ color: '#0f766e' }}>{fmt$(t.totalCobrar)}</span></div>
        <div style={H.saldoFila}><span>Pagos (a favor de {rep.contraparte})</span><span style={{ color: '#b45309' }}>− {fmt$(t.totalPagar)}</span></div>
        <div style={H.saldoTotal}>{textoSaldo(rep)}</div>
        {forma && <div style={H.suave}>{forma}</div>}
      </div>
    </div>
  )
}

const BC = 'Barlow Condensed, sans-serif', BA = 'Barlow, sans-serif'
const S = {
  buscaWrap: { position: 'relative', marginTop: 14 },
  busca: { width: '100%', boxSizing: 'border-box', padding: '10px 36px 10px 12px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)', fontSize: 16, fontFamily: 'Barlow, sans-serif' },
  buscaX: { position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'var(--muted)', fontSize: 16, cursor: 'pointer' },
  overlay: { position: 'fixed', inset: 0, background: 'var(--overlay, rgba(0,0,0,0.6))', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 },
  panel: { position: 'relative', background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, width: '100%', maxWidth: 900, maxHeight: '94vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  cabecera: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 18px', borderBottom: '1px solid var(--border)' },
  titulo: { fontFamily: BC, fontWeight:700, fontSize: 22, color: 'var(--accent-text)' },
  cerrarX: { background: 'none', border: 'none', color: 'var(--muted)', fontSize: 22, cursor: 'pointer', padding: 6 },
  tabs: { display: 'flex', gap: 8, padding: '10px 18px 0' },
  tab: { padding: '8px 14px', borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--muted)', fontFamily: BC, fontWeight: 700, fontSize: 16, cursor: 'pointer' },
  tabOn: { background: 'var(--accent)', color: 'var(--on-accent, #00122e)', border: '1px solid var(--accent)' },
  cuerpo: { flex: 1, overflowY: 'auto', padding: '12px 18px 18px' },
  etiqueta: { fontFamily: BC, fontWeight: 700, fontSize: 14, color: 'var(--muted)', margin: '6px 0' },
  chips: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  chip: { padding: '8px 14px', borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: BA, fontSize: 15, cursor: 'pointer' },
  chipOn: { border: '1px solid var(--info)', background: 'rgba(45,212,191,0.15)', fontWeight: 700 },
  chipSub: { fontSize:13, color: 'var(--muted)', marginLeft: 4 },
  ladoTitulo: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontFamily: BC, fontWeight:700, fontSize: 16, marginBottom: 6 },
  todas: { background: 'none', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text)', fontFamily: BA, fontSize: 13, padding: '4px 10px', cursor: 'pointer' },
  fila: { display: 'flex', alignItems: 'center', gap: 10, padding: '9px 10px', borderRadius: 6, border: '1px solid var(--border)', marginBottom: 6, cursor: 'pointer', fontFamily: BA, fontSize: 15, color: 'var(--text)' },
  filaOn: { border: '1px solid var(--info)', background: 'rgba(45,212,191,0.08)' },
  check: { width: 20, height: 20, flexShrink: 0, accentColor: 'var(--info)', cursor: 'pointer' },
  filaFecha: { width: 82, flexShrink: 0, color: 'var(--muted)', fontSize: 13 },
  filaDet: { flex: 1, minWidth: 0 },
  filaExtra: { display: 'block', fontSize:13, color: 'var(--muted)', marginTop: 2 },
  filaMonto: { fontWeight: 700, whiteSpace: 'nowrap' },
  lapiz: { flexShrink: 0, minWidth: 40, minHeight: 40, background: 'none', border: '1px solid var(--border)', borderRadius: 6, fontSize: 17, cursor: 'pointer', padding: 0 },
  inputMonto: { width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 6, border: '1px solid var(--accent)', background: 'var(--bg)', color: 'var(--text)', fontSize: 22, fontWeight: 700, fontFamily: 'Barlow, sans-serif' },
  vacio: { padding: 30, textAlign: 'center', color: 'var(--muted)', fontFamily: BA },
  vacioChico: { padding: '6px 4px', color: 'var(--muted)', fontFamily: BA, fontSize: 14 },
  pie: { display: 'flex', alignItems: 'center', gap: 10, padding: '12px 18px', borderTop: '1px solid var(--border)', background: 'var(--surface2, var(--surface))' },
  pieTotales: { flex: 1, display: 'flex', gap: 14, flexWrap: 'wrap', fontFamily: BA, fontSize: 15, color: 'var(--text)' },
  btnPrincipal: { padding: '10px 18px', borderRadius: 6, border: 'none', background: 'var(--accent)', color: 'var(--on-accent, #00122e)', fontFamily: BC, fontWeight:700, fontSize: 17, cursor: 'pointer' },
  btnOff: { opacity: 0.4, cursor: 'default' },
  btnSec: { padding: '10px 14px', borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: BC, fontWeight: 700, fontSize: 16, cursor: 'pointer' },
  btnPeligro: { padding: '10px 16px', borderRadius: 6, border: '1px solid var(--mal)', background: 'color-mix(in srgb, var(--mal) 12%, transparent)', color: 'var(--mal)', fontFamily: BC, fontWeight:700, fontSize: 16, cursor: 'pointer' },
  filaRep: { width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '12px 12px', marginBottom: 8, borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: BA, fontSize: 15, textAlign: 'left', cursor: 'pointer' },
  repId: { fontFamily: BC, fontWeight:700, fontSize: 18, color: 'var(--accent-text)', minWidth: 90 },
  ver: { color: 'var(--muted)', fontFamily: BC, fontWeight: 700 },
  aviso: { padding: '10px 12px', borderRadius: 6, background: 'color-mix(in srgb, var(--success) 12%, transparent)', color: 'var(--success)', fontFamily: BA, fontSize: 15, marginBottom: 10 },
  error: { padding: '10px 12px', borderRadius: 6, background: 'color-mix(in srgb, var(--mal) 12%, transparent)', color: 'var(--mal)', fontFamily: BA, fontSize: 15, margin: '10px 0' },
  overlay2: { position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 2 },
  dialogo: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: 20, maxWidth: 500, width: '100%', maxHeight: '90%', overflowY: 'auto' },
  dialogoTitulo: { fontFamily: BC, fontWeight:700, fontSize: 20, color: 'var(--accent-text)', marginBottom: 10 },
  dialogoTexto: { fontFamily: BA, fontSize: 15, lineHeight: 1.5, color: 'var(--text)', marginBottom: 10 },
  opcion: { display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 12px', borderRadius: 6, border: '1px solid var(--border)', marginBottom: 6, cursor: 'pointer', fontFamily: BA, fontSize: 15, color: 'var(--text)' },
}
const H = {
  hoja: { position: 'relative', overflow: 'hidden', background: '#ffffff', color: '#111827', borderRadius: 6, padding: '28px 30px', fontFamily: 'Barlow, Arial, sans-serif', fontSize: 15, boxShadow: '0 2px 10px rgba(0,0,0,0.25)' },
  marca: { position: 'absolute', top: '40%', left: '50%', transform: 'translate(-50%,-50%) rotate(-30deg)', fontSize: 110, fontWeight:700, color: 'rgba(185,28,28,0.07)', pointerEvents: 'none', whiteSpace: 'nowrap' },
  titulo: { fontSize: 26, fontWeight: 700 },
  sub: { fontSize: 14, color: '#6b7280', marginTop: 4 },
  seccion: { display: 'flex', justifyContent: 'space-between', gap: 10, padding: '8px 10px', fontWeight: 700, fontSize: 15 },
  grupo: { display: 'flex', justifyContent: 'space-between', gap: 10, padding: '10px 4px 4px', fontWeight: 700, fontSize: 14 },
  linea: { display: 'flex', gap: 12, padding: '8px 4px', borderBottom: '1px solid #e5e7eb', alignItems: 'flex-start' },
  fecha: { width: 78, flexShrink: 0, color: '#6b7280', fontSize: 13 },
  extra: { display: 'block', fontSize:13, color: '#6b7280' },
  id: { display: 'block', fontSize:13, color: '#9ca3af', fontWeight: 400 },
  suave: { color: '#6b7280', fontWeight: 400, fontSize: 13 },
  saldo: { marginTop: 18, background: '#f3f4f6', padding: '14px 16px', borderRadius: 6 },
  saldoFila: { display: 'flex', justifyContent: 'space-between', padding: '3px 0' },
  saldoTotal: { borderTop: '1px solid #9ca3af', marginTop: 8, paddingTop: 8, fontSize: 19, fontWeight: 700 },
}
