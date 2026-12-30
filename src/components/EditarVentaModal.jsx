// src/components/EditarVentaModal.jsx
// Editar una venta ya cerrada (solo Admin): artículos (agregar, quitar, cambiar), cantidades, precios,
// totales, medio de pago (uno o dos), posnet, notas y vendedor, o anularla entera. Siempre con motivo:
// queda constancia de quién, por qué y qué cambió. Es el único lugar para corregir una venta cerrada.
import FotoArticulo from './FotoArticulo.jsx'
import { LOCAL } from '../config/local.js'
import { variantesPorPadre } from '../lib/talles.js'
import { useState, useMemo, useEffect, useRef } from 'react'
import { parseMonto as num } from '../lib/montos.js'
import { editarVenta, anularVentaConMotivo, MOTIVOS_EDICION, POSNETS, POSNET_AMBOS, posnetDeVenta, usaPosnet, metodosDe, SEP_METODOS, coincideCodigoProv } from '../api/sheets.js'

const METODOS = ['Efectivo Pesos', 'Efectivo Dólares', 'Efectivo Reales', 'Efectivo Euros', 'Tarjeta de Crédito', 'Tarjeta de Débito', 'QR', ...(LOCAL.cuentasTransferencia?.length ? LOCAL.cuentasTransferencia.map(c => c.valor) : []), 'Transferencia', 'Pix']
const fmt$ = n => (n < 0 ? '−$' : '$') + Math.abs(Math.round(n || 0)).toLocaleString('es-AR')
const normalizar = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

const MAX_RESULTADOS = 40
// Busca por nombre o código; con varias palabras ("pulsera raul") tienen que estar todas.
// Orden: código exacto, nombre que empieza con lo buscado y, después, los artículos más nuevos primero
// (los últimos de la planilla). Antes mostraba solo los primeros 8 de la planilla y un artículo recién
// cargado no aparecía si había muchos con la misma palabra.
export function buscarArticulos(articulos, q) {
  const t = normalizar(q).trim()
  if (t.length < 2) return { res: [], total: 0 }
  const palabras = t.split(/\s+/)
  const encontrados = []
  articulos.forEach((a, i) => {
    const n = normalizar(a.nombre), id = normalizar(a.id)
    if (!palabras.every(p => n.includes(p) || id.includes(p)) && !coincideCodigoProv(a.id, q)) return
    encontrados.push({ a, orden: (id === t ? 0 : n.startsWith(t) ? 1 : 2) * 1e6 - i })
  })
  encontrados.sort((x, y) => x.orden - y.orden)
  return { res: encontrados.slice(0, MAX_RESULTADOS).map(x => x.a), total: encontrados.length }
}

function BuscarArticulo({ articulos, onElegir, placeholder, autoFocus }) {
  const [q, setQ] = useState('')
  const { res, total } = useMemo(() => buscarArticulos(articulos, q), [articulos, q])
  return (
    <div style={{ position: 'relative' }}>
      <input style={S.input} autoFocus={autoFocus} value={q} onChange={e => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {q.trim().length >= 2 && (
        <div style={S.lista}>
          {res.map(a => (
            <button key={a.id} style={S.opcion} onClick={() => { onElegir(a); setQ('') }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}><FotoArticulo src={a.foto} id={a.id} tam={44} /><span><b>{a.id}</b> · {a.nombre} <span style={{ color: 'var(--muted)' }}>· {fmt$(num(a.precioUnitario))}</span></span></span>
            </button>
          ))}
          {!res.length && <div style={S.masRes}>No hay artículos con "{q.trim()}".</div>}
          {total > res.length && <div style={S.masRes}>Hay {total - res.length} más: escribí otra palabra para achicar la lista.</div>}
        </div>
      )}
    </div>
  )
}

export default function EditarVentaModal({ venta, articulos: articulosTodos = [], usuarios = [], editor = '', onCerrar, onGuardado }) {
  // Prendas por talle: se elige el talle (el modelo solo no lleva stock)
  const articulos = useMemo(() => { const conT = variantesPorPadre(articulosTodos); return articulosTodos.filter(a => !conT[a.id]?.length) }, [articulosTodos])
  const activos = venta.items.filter(i => !i.anulado)
  const ref = activos[0] || venta.items[0] || {}
  const [lineas, setLineas] = useState(() => activos.map(i => {
    const bruto = (i.cantidad || 0) * (i.precioUnitario || 0)
    const final = i.precioTotalFinal || i.precioTotal || 0
    return { idDetalle: i.idDetalle, articulo: i.articulo, nombre: i.nombre, foto: i.foto, cantidad: i.cantidad, precioUnitario: i.precioUnitario, precioTotalFinal: Math.round(final), costoUnitario: i.costoUnitario || 0, factor: bruto ? final / bruto : 1, quitar: false, cambiando: false }
  }))
  const metodosOrig = metodosDe(ref.metodoPago)
  const opcionesMetodo = [...new Set([...METODOS, ...metodosOrig])]
  const [metodo1, setMetodo1] = useState(metodosOrig[0] || 'Efectivo Pesos')
  const [dividido, setDividido] = useState(metodosOrig.length === 2)
  const [metodo2, setMetodo2] = useState(metodosOrig[1] || '')
  const [monto1, setMonto1] = useState(String(ref.pagos?.[0]?.monto ?? ''))
  const [posnet, setPosnet] = useState(ref.posnet || '')
  const [notas, setNotas] = useState(ref.notas || '')
  const [vendedor, setVendedor] = useState(ref.empleado || '')
  const [agregando, setAgregando] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [motivo, setMotivo] = useState('')
  const [detalleMotivo, setDetalleMotivo] = useState('')
  const [confirmarAnular, setConfirmarAnular] = useState(false)
  const faltaMotivo = !motivo || (motivo === 'Otro' && !detalleMotivo.trim())

  const totalAntes = activos.reduce((s, i) => s + (i.precioTotalFinal || i.precioTotal || 0), 0)
  const total = lineas.filter(l => !l.quitar).reduce((s, l) => s + Math.round(num(l.precioTotalFinal)), 0)
  const metodoFinal = dividido && metodo2 ? `${metodo1}${SEP_METODOS}${metodo2}` : metodo1
  const conPosnet = usaPosnet(metodoFinal)
  // Si se cambia el medio de pago, el posnet se pone solo según la regla (crédito blanco; débito y
  // QR amarillo). Igual se puede cambiar a mano, por si se cobró con el otro.
  const primeraVez = useRef(true)
  useEffect(() => {
    if (primeraVez.current) { primeraVez.current = false; return }
    setPosnet(posnetDeVenta(metodoFinal))
  }, [metodoFinal])
  const opcionesPosnet = posnetDeVenta(metodoFinal) === POSNET_AMBOS || posnet === POSNET_AMBOS ? [...POSNETS, POSNET_AMBOS] : POSNETS
  const vendedores = useMemo(() => [...new Set([...usuarios.filter(u => u.nombre && u.nombre !== 'Tablet').map(u => u.nombre), ref.empleado].filter(Boolean))], [usuarios, ref.empleado])

  const cambiar = (k, campos) => setLineas(ls => ls.map((l, i) => i === k ? { ...l, ...campos } : l))
  const recalcular = (l, cambios) => {
    const n = { ...l, ...cambios }
    n.precioTotalFinal = Math.round(num(n.cantidad) * num(n.precioUnitario) * (n.factor || 1))
    return n
  }
  function ponerArticulo(k, a) {
    setLineas(ls => ls.map((l, i) => i !== k ? l : recalcular(l, { articulo: a.id, nombre: a.nombre, foto: a.foto || '', precioUnitario: num(a.precioUnitario), costoUnitario: num(a.costoUnitario), factor: 1, cambiando: false })))
  }
  function agregar(a) {
    setLineas(ls => [...ls, { articulo: a.id, nombre: a.nombre, foto: a.foto || '', cantidad: 1, precioUnitario: num(a.precioUnitario), precioTotalFinal: Math.round(num(a.precioUnitario)), costoUnitario: num(a.costoUnitario), factor: 1, quitar: false, nueva: true }])
    setAgregando(false)
  }

  async function anularTodo() {
    setError('')
    if (faltaMotivo) { setError(motivo === 'Otro' ? 'Escribí el motivo' : 'Elegí por qué se anula la venta'); setConfirmarAnular(false); return }
    setGuardando(true)
    try { await anularVentaConMotivo({ venta, motivo, detalleMotivo, editor }); await onGuardado('Venta anulada ✓') }
    catch (e) { setError(e.message?.startsWith('La planilla') ? e.message : 'No se pudo anular') }
    finally { setGuardando(false); setConfirmarAnular(false) }
  }

  async function guardar() {
    setError('')
    if (faltaMotivo) { setError(motivo === 'Otro' ? 'Escribí el motivo' : 'Elegí por qué se edita la venta'); return }
    if (!lineas.some(l => !l.quitar)) { setError('La venta tiene que quedar con al menos un artículo. Para anularla entera, usá 🗑 Anular venta.'); return }
    if (lineas.some(l => !l.quitar && !(num(l.cantidad) !== 0))) { setError('Hay un artículo con cantidad 0'); return }
    if (dividido && (!metodo2 || metodo2 === metodo1)) { setError('Elegí dos medios de pago distintos'); return }
    const m1 = Math.round(num(monto1))
    if (dividido && !(m1 > 0 && m1 < total)) { setError(`Lo cobrado con ${metodo1} tiene que ser más que $0 y menos que el total`); return }
    if (conPosnet && !opcionesPosnet.includes(posnet)) { setError('Elegí con qué posnet se cobró'); return }
    setGuardando(true)
    try {
      const registro = await editarVenta({
        venta,
        lineas: lineas.filter(l => !(l.nueva && l.quitar)).map(l => ({ ...l, cantidad: num(l.cantidad), precioUnitario: num(l.precioUnitario), precioTotalFinal: Math.round(num(l.precioTotalFinal)) })),
        metodoPago: metodo1, pagos: dividido ? [{ metodo: metodo1, monto: m1 }, { metodo: metodo2, monto: total - m1 }] : null,
        posnet: conPosnet ? posnet : '', notas: notas.trim(), vendedor, editor, motivo, detalleMotivo,
      })
      await onGuardado(registro ? 'Venta editada ✓' : 'No había cambios')
    } catch (e) {
      setError(e.message === 'FALTA_MOTIVO' ? 'Elegí el motivo' : e.message === 'PAGOS_MONTO' ? 'Revisá el reparto entre los dos medios de pago' : e.message === 'VENTA_VACIA' ? 'La venta no puede quedar vacía' : e.message?.startsWith('La planilla') ? e.message : 'No se pudo guardar')
    } finally { setGuardando(false) }
  }

  return (
    <div style={S.overlay} onClick={() => !guardando && onCerrar()}>
      <div style={S.modal} onClick={e => e.stopPropagation()} role="dialog" aria-label="Editar venta">
        <div style={S.header}>
          <div>
            <div style={S.titulo}>Editar venta {venta.idVenta}</div>
            <div style={S.sub}>{ref.fecha} {venta.hora} · queda registrado que lo editó {editor || 'Admin'}</div>
          </div>
          <button style={S.cerrar} onClick={onCerrar} aria-label="Cerrar">✕</button>
        </div>
        <div style={S.cuerpo}>
          <div style={{ ...S.caja, borderColor: faltaMotivo ? 'var(--accent)' : 'var(--border)' }} aria-label="Motivo de la edición">
            <span style={S.label}>¿Por qué se corrige esta venta? *</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {MOTIVOS_EDICION.map(m => <button key={m} style={{ ...S.mini, fontSize: 13, padding: '6px 10px', ...(motivo === m ? S.activo : {}) }} onClick={() => setMotivo(m)} aria-pressed={motivo === m}>{m}</button>)}
            </div>
            <input style={S.input} value={detalleMotivo} onChange={e => setDetalleMotivo(e.target.value)} placeholder={motivo === 'Otro' ? 'Contá qué pasó (obligatorio)' : 'Detalle (opcional)'} aria-label="Detalle del motivo" />
          </div>
          {lineas.map((l, k) => (
            <div key={l.idDetalle || `n${k}`} style={{ ...S.linea, ...(l.quitar ? { opacity: 0.45 } : {}), ...(l.nueva ? { borderColor: 'var(--success)' } : {}) }} data-linea={l.articulo}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                <FotoArticulo src={l.foto} id={l.articulo} tam={48} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ ...S.nombre, ...(l.quitar ? { textDecoration: 'line-through' } : {}) }}>{l.nombre}</div>
                  <div style={S.chico}>{l.articulo}{l.nueva ? ' · Nuevo' : ''}{l.quitar ? ' · Se quita' : ''}</div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  {!l.quitar && <button style={S.mini} onClick={() => cambiar(k, { cambiando: !l.cambiando })}>Cambiar artículo</button>}
                  <button style={{ ...S.mini, color: l.quitar ? 'var(--text)' : 'var(--mal)' }} onClick={() => cambiar(k, { quitar: !l.quitar })}>{l.quitar ? 'Volver a poner' : 'Quitar'}</button>
                </div>
              </div>
              {l.cambiando && <BuscarArticulo articulos={articulos} autoFocus placeholder="Buscá el artículo correcto…" onElegir={a => ponerArticulo(k, a)} />}
              {!l.quitar && (
                <div style={S.campos}>
                  <label style={S.campo}><span style={S.label}>Cant.</span><input style={S.input} inputMode="numeric" value={l.cantidad} onChange={e => setLineas(ls => ls.map((x, i) => i === k ? recalcular(x, { cantidad: e.target.value }) : x))} aria-label={`Cantidad ${l.articulo}`} /></label>
                  <label style={S.campo}><span style={S.label}>Precio unit.</span><input style={S.input} inputMode="numeric" value={l.precioUnitario} onChange={e => setLineas(ls => ls.map((x, i) => i === k ? recalcular(x, { precioUnitario: e.target.value }) : x))} aria-label={`Precio ${l.articulo}`} /></label>
                  <label style={S.campo}><span style={S.label}>Total cobrado</span><input style={S.input} inputMode="numeric" value={l.precioTotalFinal} onChange={e => cambiar(k, { precioTotalFinal: e.target.value })} aria-label={`Total ${l.articulo}`} /></label>
                </div>
              )}
            </div>
          ))}
          {agregando
            ? <BuscarArticulo articulos={articulos} autoFocus placeholder="Buscá el artículo a agregar…" onElegir={agregar} />
            : <button style={S.btnSec} onClick={() => setAgregando(true)}>➕ Agregar artículo</button>}
          <div style={S.chico}>¿No está en la lista? Crealo primero en Arts. y después agregalo acá.</div>

          <div style={S.caja}>
            <div style={S.totales}>
              <span>Total: {Math.round(total) !== Math.round(totalAntes) && <span style={{ color: 'var(--muted)', textDecoration: 'line-through', marginRight: 6 }}>{fmt$(totalAntes)}</span>}<b style={{ color:'var(--accent-text)', fontSize: 22 }}>{fmt$(total)}</b></span>
              {Math.round(total) !== Math.round(totalAntes) && <span style={{ color: total > totalAntes ? 'var(--success)' : 'var(--aviso)' }}>{total > totalAntes ? `+${fmt$(total - totalAntes)} más que antes` : `${fmt$(totalAntes - total)} menos que antes`}</span>}
            </div>
            <div style={S.campos}>
              <label style={S.campo}><span style={S.label}>Medio de pago</span>
                <select style={S.input} value={metodo1} onChange={e => setMetodo1(e.target.value)} aria-label="Medio de pago">{opcionesMetodo.map(m => <option key={m}>{m}</option>)}</select></label>
              {dividido && <label style={S.campo}><span style={S.label}>Monto con ese medio</span><input style={S.input} inputMode="numeric" value={monto1} onChange={e => setMonto1(e.target.value)} aria-label="Monto del primer medio" /></label>}
            </div>
            <label style={S.check}><input type="checkbox" checked={dividido} onChange={e => setDividido(e.target.checked)} /> Se cobró con 2 medios</label>
            {dividido && (
              <div style={S.campos}>
                <label style={S.campo}><span style={S.label}>Segundo medio</span>
                  <select style={S.input} value={metodo2} onChange={e => setMetodo2(e.target.value)} aria-label="Segundo medio"><option value="">Elegí…</option>{opcionesMetodo.filter(m => m !== metodo1).map(m => <option key={m}>{m}</option>)}</select></label>
                <div style={S.campo}><span style={S.label}>Resto</span><div style={{ ...S.input, display: 'flex', alignItems: 'center' }}>{fmt$(total - Math.round(num(monto1)))}</div></div>
              </div>
            )}
            {conPosnet && (
              <div style={S.campo}><span style={S.label}>Posnet</span>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{opcionesPosnet.map(p => <button key={p} style={{ ...S.btnSec, ...(posnet === p ? S.activo : {}) }} onClick={() => setPosnet(p)}>{p === POSNET_AMBOS ? 'Los dos' : p}</button>)}</div>
                {posnet === POSNET_AMBOS && <div style={{ fontFamily: 'Barlow, sans-serif', fontSize:13, color: 'var(--muted)', marginTop: 4 }}>El crédito en el blanco y el débito o QR en el amarillo.</div>}
              </div>
            )}
            <div style={S.campos}>
              <label style={S.campo}><span style={S.label}>Vendedor</span>
                <select style={S.input} value={vendedor} onChange={e => setVendedor(e.target.value)} aria-label="Vendedor">{vendedores.map(v => <option key={v}>{v}</option>)}</select></label>
              <label style={S.campo}><span style={S.label}>Notas</span><input style={S.input} value={notas} onChange={e => setNotas(e.target.value)} placeholder="Ej: USD 20" aria-label="Notas" /></label>
            </div>
          </div>
          {error && <div style={S.error}>{error}</div>}
        </div>
        <div style={S.pie}>
          {confirmarAnular
            ? <button style={{ ...S.btnSec, color:'var(--on-accent)', background: 'var(--mal)', borderColor: 'var(--mal)' }} onClick={anularTodo} disabled={guardando}>¿Seguro? Anular toda</button>
            : <button style={{ ...S.btnSec, color: 'var(--mal)', borderColor: 'color-mix(in srgb, var(--mal) 50%, transparent)' }} onClick={() => setConfirmarAnular(true)} disabled={guardando}>🗑 Anular venta</button>}
          <button style={S.btnSec} onClick={onCerrar} disabled={guardando}>Cancelar</button>
          <button style={S.btn} onClick={guardar} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar cambios'}</button>
        </div>
      </div>
    </div>
  )
}

const S = {
  overlay: { position: 'fixed', inset: 0, background: 'var(--overlay)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', zIndex: 320, backdropFilter: 'blur(6px)' },
  modal: { background: 'var(--surface)', borderRadius: '6px 6px 0 0', width: '100%', maxWidth: 640, maxHeight: '92vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '16px 20px 10px', borderBottom: 'none' },
  titulo: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight:700, fontSize: 21, color:'var(--accent-text)' },
  sub: { fontFamily: 'Barlow, sans-serif', fontSize:13, color: 'var(--muted)', marginTop: 2 },
  cerrar: { background: 'none', border: 'none', color: 'var(--muted)', fontSize: 20, cursor: 'pointer' },
  cuerpo: { overflowY: 'auto', padding: '12px 20px', display: 'flex', flexDirection: 'column', gap: 10 },
  linea: { display: 'flex', flexDirection: 'column', gap: 8, padding: 10, border:'1px solid transparent', borderRadius: 6, background: 'var(--surface2)' },
  nombre: { fontFamily: 'Barlow, sans-serif', fontSize: 15, color: 'var(--text)', fontWeight: 600 },
  chico: { fontFamily: 'Barlow, sans-serif', fontSize:13, color: 'var(--muted)' },
  campos: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 },
  campo: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
  label: { fontFamily: 'Barlow Condensed, sans-serif', fontSize:13, color:'var(--accent-text)', fontWeight: 700 },
  input: { width: '100%', boxSizing: 'border-box', minWidth: 0, background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, color: 'var(--text)', fontFamily: 'Barlow, sans-serif', fontSize: 15, padding: '8px 10px', outline: 'none' },
  lista: { position: 'absolute', zIndex: 5, left: 0, right: 0, top: '100%', background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, maxHeight: 260, overflowY: 'auto' },
  masRes: { padding: '8px 10px', fontFamily: 'Barlow, sans-serif', fontSize: 13, color: 'var(--muted)' },
  opcion: { display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 'none', borderBottom: '1px solid var(--border)', color: 'var(--text)', fontFamily: 'Barlow, sans-serif', fontSize: 14, padding: '8px 10px', cursor: 'pointer' },
  mini: { background: 'none', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text)', fontFamily: 'Barlow, sans-serif', fontSize:13, padding: '4px 8px', cursor: 'pointer' },
  caja: { display: 'flex', flexDirection: 'column', gap: 10, padding: 12, border: '1px solid var(--border)', borderRadius: 6 },
  totales: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', fontFamily: 'Barlow, sans-serif', fontSize: 14, color: 'var(--text)' },
  check: { display: 'flex', alignItems: 'center', gap: 8, fontFamily: 'Barlow, sans-serif', fontSize: 14, color: 'var(--text)' },
  btn: { flex: 2, padding: 13, background: 'var(--accent)', border: 'none', borderRadius: 6, color:'var(--on-accent)', fontFamily: 'Barlow Condensed, sans-serif', fontWeight:700, fontSize: 16, cursor: 'pointer' },
  btnSec: { flex: 1, padding: '10px 12px', background: 'var(--surface2)', border:'1px solid transparent', borderRadius: 6, color: 'var(--text)', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: 15, cursor: 'pointer' },
  activo: { border: '1px solid var(--accent)', color:'var(--accent-text)', background: 'color-mix(in srgb, var(--accent) 6%, transparent)' },
  pie: { display: 'flex', gap: 10, padding: '12px 20px', borderTop: '1px solid var(--border)' },
  error: { fontFamily: 'Barlow, sans-serif', fontSize: 13, color: 'var(--mal)' },
}
