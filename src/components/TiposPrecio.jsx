// src/components/TiposPrecio.jsx
// Rotación → "Tipos y precios": cada artículo activo en Popular / Estándar / Premium (por precio) y
// rotación alta / media / baja dentro de su tipo. Matriz 3×3 con la ganancia por semana de cada
// casillero y la acción de precio sugerida; tocando un casillero se ven sus artículos.
import FotoArticulo from './FotoArticulo.jsx'
import { useEffect, useMemo, useState } from 'react'
import { clasificarArticulos, TIPOS, NIVELES, NOMBRE_TIPO, NOMBRE_NIVEL, ACCION, SEMANAS_VENTANA } from '../lib/tiposProducto.js'
import { metodosDe, getDiasConStock } from '../api/sheets.js'

const $ = n => '$' + Math.round(n || 0).toLocaleString('es-AR')
const pct = x => x == null ? '–' : Math.round(x * 100) + '%'
const u1 = n => !n ? '–' : n < 0.1 ? '<0,1' : n.toLocaleString('es-AR', { maximumFractionDigits: 1 })
const COLOR = { POPULAR: 'var(--success)', ESTANDAR: 'var(--info)', PREMIUM: 'var(--accent)' }
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

// Fila de un grupo (columna GRUPO de ARTICULOS): suma los modelos que pasaron los filtros
function armarFilaGrupo(nombre, modelos) {
  const conU = modelos.filter(m => m.pctTurista != null && m.u > 0)
  const uTot = conU.reduce((s, m) => s + m.u, 0)
  const conCosto = modelos.filter(m => m.margen != null)
  const vtaSem = conCosto.reduce((s, m) => s + m.precio * m.uSem, 0)
  const tipos = {}
  modelos.forEach(m => { tipos[m.tipo] = (tipos[m.tipo] || 0) + 1 })
  const acciones = {}
  modelos.forEach(m => { if (m.accion) acciones[m.accion] = (acciones[m.accion] || 0) + 1 })
  const [accion, nAccion] = Object.entries(acciones).sort((a, b) => b[1] - a[1])[0] || ['', 0]
  const precios = modelos.map(m => m.precio)
  return {
    id: 'G:' + nombre.toLowerCase(), esGrupo: true, nombre, modelos, grupo: nombre,
    tipo: Object.entries(tipos).sort((a, b) => b[1] - a[1])[0][0], tipos,
    precio: Math.min(...precios), precioMax: Math.max(...precios),
    // Margen del grupo: ganancia / venta por semana (pesa más lo que más se vende)
    margen: vtaSem > 0 ? conCosto.reduce((s, m) => s + (m.precio - m.costo) * m.uSem, 0) / vtaSem
      : conCosto.length ? conCosto.map(m => m.margen).sort((a, b) => a - b)[Math.floor(conCosto.length / 2)] : null,
    uSem: modelos.reduce((s, m) => s + m.uSem, 0),
    ganSem: modelos.some(m => m.ganSem != null) ? modelos.reduce((s, m) => s + (m.ganSem || 0), 0) : null,
    pctTurista: uTot ? conU.reduce((s, m) => s + m.pctTurista * m.u, 0) / uTot : null,
    pctLocal: uTot ? conU.reduce((s, m) => s + m.pctLocal * m.u, 0) / uTot : null,
    accion: modelos.length > 1 && nAccion < modelos.length ? `${accion} (${nAccion} de ${modelos.length})` : accion,
  }
}

export default function TiposPrecio({ articulos, ventas, ingresos, historico = [], hoy, vista = 'modelo', onVista, stockMap = null }) {
  // Días con stock (para comparar ritmos antes / después de un cambio de precio sin contar días agotados)
  const [disp, setDisp] = useState(null)
  useEffect(() => { if (stockMap && articulos.length) getDiasConStock(articulos, stockMap, hoy).then(setDisp).catch(() => setDisp(null)) }, [articulos, stockMap, hoy])
  const { cortes, filas } = useMemo(() => clasificarArticulos({ articulos, ventas, ingresos, historico, hoy, metodosDe, stockMap, disp }), [articulos, ventas, ingresos, historico, hoy, stockMap, disp])
  const [sel, setSel] = useState(null)       // { tipo, nivel } o null = todos
  const [busq, setBusq] = useState('')
  const [orden, setOrden] = useState({ k: 'ganSem', dir: -1 })

  const resumen = useMemo(() => {
    const factTot = filas.reduce((s, f) => s + f.fact, 0) || 1
    return Object.fromEntries(TIPOS.map(t => {
      const g = filas.filter(f => f.tipo === t)
      const m = g.map(f => f.margen).filter(x => x != null).sort((a, b) => a - b)
      const pagos = g.reduce((s, f) => { if (f.pctTurista != null) { s.t += f.pctTurista * f.u; s.l += f.pctLocal * f.u; s.n += f.u } return s }, { t: 0, l: 0, n: 0 })
      return [t, {
        n: g.length, uSem: g.reduce((s, f) => s + f.uSem, 0), fact: g.reduce((s, f) => s + f.fact, 0) / factTot,
        margen: m.length ? m[Math.floor(m.length / 2)] : null, ganSem: g.reduce((s, f) => s + (f.ganSem || 0), 0),
        turista: pagos.n ? pagos.t / pagos.n : null, local: pagos.n ? pagos.l / pagos.n : null,
      }]
    }))
  }, [filas])
  const celda = (t, n) => { const g = filas.filter(f => f.tipo === t && f.nivel === n); return { n: g.length, gan: g.reduce((s, f) => s + (f.ganSem || 0), 0) } }
  const nuevos = filas.filter(f => f.nivel === 'NUEVO')
  const recientes = filas.filter(f => f.nivel === 'CAMBIO')
  const sinStock = filas.filter(f => f.nivel === 'SIN_STOCK')

  const visibles = useMemo(() => {
    const q = norm(busq)
    const l = filas.filter(f => (!sel || (f.tipo === sel.tipo && f.nivel === sel.nivel)) && (!q || norm(`${f.nombre} ${f.id} ${f.grupo}`).includes(q)))
    const v = r => { const x = r[orden.k]; return x == null ? -Infinity : typeof x === 'string' ? x : x }
    return l.sort((a, b) => { const x = v(a), y = v(b); return (typeof x === 'string' ? x.localeCompare(y) : x - y) * orden.dir })
  }, [filas, sel, busq, orden])
  // Por grupo: los modelos con el mismo GRUPO se juntan en una fila (los que no tienen grupo quedan solos)
  const nGrupos = useMemo(() => new Set(filas.map(f => String(f.grupo || '').trim().toLowerCase()).filter(Boolean)).size, [filas])
  const porGrupo = vista === 'grupo' && nGrupos > 0
  const [abiertos, setAbiertos] = useState(() => new Set())
  const filasTabla = useMemo(() => {
    if (!porGrupo) return visibles
    const grupos = new Map(), sueltos = []
    for (const f of visibles) {
      const g = String(f.grupo || '').trim()
      if (!g) { sueltos.push(f); continue }
      const k = g.toLowerCase()
      if (!grupos.has(k)) grupos.set(k, { nombre: g, modelos: [] })
      grupos.get(k).modelos.push(f)
    }
    const l = [...sueltos, ...[...grupos.values()].map(g => armarFilaGrupo(g.nombre, g.modelos))]
    const v = r => { const x = r[orden.k]; return x == null ? -Infinity : x }
    return l.sort((a, b) => { const x = v(a), y = v(b); return (typeof x === 'string' ? x.localeCompare(y) : x - y) * orden.dir })
  }, [porGrupo, visibles, orden])
  const alternar = id => setAbiertos(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const ordenar = k => setOrden(o => ({ k, dir: o.k === k ? -o.dir : (k === 'nombre' ? 1 : -1) }))
  const flecha = k => orden.k === k ? (orden.dir > 0 ? ' ▲' : ' ▼') : ''

  if (!cortes) return <div style={S.nota}>Faltan precios en los artículos para armar los tipos.</div>
  return (
    <div style={S.wrap}>
      <div style={S.nota}>
        <b>Tipo por precio</b>: <b style={{ color: COLOR.PREMIUM }}>Premium</b> desde {$(cortes.c2)} (donde arranca el tercio más caro de la facturación: pocos artículos, los más caros) · <b style={{ color: COLOR.ESTANDAR }}>Estándar</b> de {$(cortes.c1)} a {$(cortes.c2 - 1)} · <b style={{ color: COLOR.POPULAR }}>Popular</b> hasta {$(cortes.c1 - 1)} (el corte entre los dos está en el salto de precios más marcado).
        {cortes.porVentas ? ' Se recalcula solo una vez por mes, con las ventas de las 26 semanas hasta el fin del mes pasado.' : ' Todavía sin ventas para calcular: se usan tercios por cantidad de artículos.'}
        {' '}<b>Rotación</b>: unidades por semana en las últimas {SEMANAS_VENTANA} semanas, comparada contra los de su mismo tipo (los artículos con menos tiempo se cuentan desde que llegaron; si cambió el precio, cuenta solo lo vendido al precio actual). Si no se vendió en las últimas 8 semanas, es rotación baja aunque antes se vendiera bien; y si además no tiene stock, queda fuera de la matriz.
        {' '}<b>Ganancia/semana</b> = (precio − costo) × unidades por semana, con el precio y el costo de hoy. Es lo que conviene maximizar, no las unidades.
        {' '}<b>🌎 Turistas</b>: parte de lo vendido que se pagó en dólares, reales, euros o Pix (seguro turista); <b>🏠 Locales</b>: efectivo en pesos o transferencia. La tarjeta y el QR los usan los dos y no cuentan para ninguno.
      </div>

      <div style={S.resumen}>
        {TIPOS.map(t => { const r = resumen[t]; return (
          <div key={t} style={{ ...S.card, borderColor: COLOR[t] }}>
            <div style={{ ...S.cardTit, color: COLOR[t] }}>{NOMBRE_TIPO[t]}</div>
            <div style={S.cardBig}>{Math.round(r.fact * 100)}% <span style={S.cardSub}>de la facturación</span></div>
            <div style={S.cardLin}>{r.n} artículos · {u1(r.uSem)} u./semana</div>
            <div style={S.cardLin}>Margen típico {pct(r.margen)} · gana {$(r.ganSem)}/semana</div>
            <div style={S.cardLin}>🌎 {pct(r.turista)} · 🏠 {pct(r.local)}</div>
          </div>
        ) })}
      </div>

      <div style={S.matrizWrap}>
        <div style={S.matriz}>
          <div />
          {NIVELES.map(n => <div key={n} style={S.mHead}>{NOMBRE_NIVEL[n]}</div>)}
          {TIPOS.map(t => [
            <div key={t} style={{ ...S.mTipo, color: COLOR[t] }}>{NOMBRE_TIPO[t]}</div>,
            ...NIVELES.map(n => {
              const c = celda(t, n), activa = sel && sel.tipo === t && sel.nivel === n
              return (
                <button key={t + n} style={{ ...S.mCelda, ...(activa ? { borderColor: COLOR[t], background: 'color-mix(in srgb, var(--accent) 5%, transparent)' } : {}) }}
                  onClick={() => setSel(activa ? null : { tipo: t, nivel: n })} aria-pressed={activa} aria-label={`${NOMBRE_TIPO[t]}, ${NOMBRE_NIVEL[n]}`}>
                  <div style={S.mN}>{c.n} <span style={S.mNsub}>art.</span></div>
                  <div style={S.mGan}>{$(c.gan)}/sem</div>
                  <div style={S.mAccion}>{ACCION[t][n]}</div>
                </button>
              )
            }),
          ])}
        </div>
      </div>
      {nuevos.length > 0 && <div style={S.nota}>Además hay {nuevos.length} artículos nuevos (menos de 4 semanas de historia) que todavía no se clasifican por rotación.</div>}
      {sinStock.length > 0 && <div style={S.nota}>{sinStock.length} {sinStock.length === 1 ? 'artículo no tiene' : 'artículos no tienen'} stock ni ventas en las últimas 8 semanas: no entran en la matriz (buscalos por nombre para ver la última venta).</div>}
      {recientes.length > 0 && <div style={S.nota}>{recientes.length} {recientes.length === 1 ? 'artículo cambió' : 'artículos cambiaron'} de precio hace menos de 4 semanas: no entran en la matriz hasta juntar 4 semanas de ventas al precio nuevo (así lo vendido al precio anterior no cuenta).</div>}

      <div style={S.filtros}>
        <input style={S.search} placeholder="Buscar artículo…" value={busq} onChange={e => setBusq(e.target.value)} aria-label="Buscar artículo" />
        {sel && <button style={S.chipSel} onClick={() => setSel(null)}>{NOMBRE_TIPO[sel.tipo]} · {NOMBRE_NIVEL[sel.nivel]} ✕</button>}
        <span style={S.cuenta}>{visibles.length} artículos{porGrupo ? ` · ${filasTabla.length} filas` : ''}</span>
        {onVista && (
          <div style={S.seg} role="group" aria-label="Ver por artículo o por grupo">
            {[['modelo', 'Por artículo'], ['grupo', `Por grupo${nGrupos ? ` (${nGrupos})` : ''}`]].map(([v, l], i) => (
              <button key={v} style={{ ...S.segBtn, ...(i ? S.segSep : {}), ...(vista === v ? S.segActivo : {}) }} onClick={() => onVista(v)} aria-pressed={vista === v}>{l}</button>
            ))}
          </div>
        )}
      </div>
      {vista === 'grupo' && !nGrupos && <div style={S.nota}>Todavía no hay grupos: se arman en Arts., editando cada artículo (campo GRUPO).</div>}
      {porGrupo && <div style={S.nota}>🔗 Los artículos con el mismo GRUPO van en una sola fila: precio de menor a mayor, unidades y ganancia sumadas, margen pesado por lo que más se vende. Tocá el grupo para ver sus artículos. La matriz y los totales de arriba siguen siendo por artículo.</div>}
      <div style={S.tablaWrap}>
        <table style={S.tabla}>
          <thead><tr>
            {[['nombre', 'Artículo'], ['tipo', 'Tipo'], ['precio', 'Precio'], ['margen', 'Margen'], ['uSem', 'u./sem'], ['ganSem', 'Gana/sem'], ['pctTurista', '🌎'], ['pctLocal', '🏠'], ['accion', 'Sugerencia']].map(([k, l]) => (
              <th key={k} style={{ ...S.th, textAlign: k === 'nombre' || k === 'accion' ? 'left' : 'right' }} onClick={() => ordenar(k)}>{l}{flecha(k)}</th>
            ))}
          </tr></thead>
          <tbody>
            {filasTabla.slice(0, 300).flatMap(f => f.esGrupo ? [
              <tr key={f.id} onClick={() => alternar(f.id)} style={{ cursor: 'pointer', background: 'color-mix(in srgb, var(--info) 6%, transparent)' }} aria-expanded={abiertos.has(f.id)}>
                <td style={{ ...S.td, textAlign: 'left', whiteSpace: 'normal', minWidth: 180, fontWeight: 700 }}><span style={{ color: 'var(--muted)', marginRight: 6 }}>{abiertos.has(f.id) ? '▾' : '▸'}</span>🔗 {f.nombre}<div style={{ ...S.cod, fontWeight: 400 }}>{f.modelos.length} {f.modelos.length === 1 ? 'artículo' : 'artículos'}</div></td>
                <td style={S.td}>{TIPOS.filter(t => f.tipos[t]).map(t => <div key={t} style={{ color: COLOR[t] }}>{f.tipos[t]} {NOMBRE_TIPO[t]}</div>)}</td>
                <td style={S.td}>{f.precio === f.precioMax ? $(f.precio) : <>{$(f.precio)}<div style={S.cod}>a {$(f.precioMax)}</div></>}</td>
                <td style={{ ...S.td, color: f.margen == null ? 'var(--muted)' : f.margen < 0.4 ? 'var(--aviso)' : 'var(--text)' }}>{pct(f.margen)}</td>
                <td style={S.td}>{u1(f.uSem)}</td>
                <td style={{ ...S.td, fontWeight: 700 }}>{f.ganSem == null ? '–' : $(f.ganSem)}</td>
                <td style={S.td}>{pct(f.pctTurista)}</td>
                <td style={S.td}>{pct(f.pctLocal)}</td>
                <td style={{ ...S.td, textAlign: 'left', whiteSpace: 'normal', minWidth: 170 }}>{f.accion}</td>
              </tr>,
              ...(abiertos.has(f.id) ? f.modelos.slice().sort((a, b) => (b.ganSem || 0) - (a.ganSem || 0)).map(m => filaArticulo(m, true)) : []),
            ] : [filaArticulo(f, false)])}
          </tbody>
        </table>
      </div>
      {filasTabla.length > 300 && <div style={S.nota}>Se muestran las primeras 300 filas. Usá la búsqueda o tocá un casillero de la matriz.</div>}
    </div>
  )

  function filaArticulo(f, modelo) {
    return (
              <tr key={f.id} style={modelo ? { background: 'color-mix(in srgb, var(--info) 3%, transparent)' } : undefined}>
                <td style={{ ...S.td, textAlign: 'left', whiteSpace: 'normal', minWidth: 180, ...(modelo ? { paddingLeft: 26 } : {}) }}><div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><FotoArticulo id={f.id} tam={44} /><div>{f.nombre}<div style={S.cod}>{f.id}{f.grupo && !modelo ? ` · ${f.grupo}` : ''}</div></div></div></td>
                <td style={{ ...S.td, color: COLOR[f.tipo] }}>{NOMBRE_TIPO[f.tipo]}{f.manual && <span title={`Forzado a mano (por precio sería ${NOMBRE_TIPO[f.tipoAuto] || '–'})`}> ✋</span>}<div style={S.cod}>{NOMBRE_NIVEL[f.nivel]}</div>
                  {f.cambioPrecio && <div style={{ ...S.cod, color: 'var(--info)', whiteSpace: 'normal', maxWidth: 190 }} title={`La rotación cuenta solo lo vendido al precio actual. "Antes" = hasta 8 semanas antes del cambio, sin las primeras 4 semanas del producto${f.cambioPrecio.sinStockAlgunosDias ? '; sin contar los días sin stock' : ''}.`}>
                    {$(f.cambioPrecio.precioAntes)} → {$(f.precio)} hace {f.cambioPrecio.dias} d · {f.cambioPrecio.comparable
                      ? <>antes {u1(f.cambioPrecio.uSemAntes)}/sem ({f.cambioPrecio.diasAntes} d), ahora {u1(f.cambioPrecio.uSemDesde)}/sem ({f.cambioPrecio.diasDesde} d)</>
                      : <>ahora {u1(f.cambioPrecio.uSemDesde)}/sem · <span style={{ color: 'var(--aviso)' }}>sin comparación: antes del cambio el producto era nuevo</span></>}
                  </div>}</td>
                <td style={S.td}>{$(f.precio)}</td>
                <td style={{ ...S.td, color: f.margen == null ? 'var(--muted)' : f.margen < 0.4 ? 'var(--aviso)' : 'var(--text)' }}>{pct(f.margen)}</td>
                <td style={S.td}>{u1(f.uSem)}</td>
                <td style={{ ...S.td, fontWeight: 700 }}>{f.ganSem == null ? '–' : $(f.ganSem)}</td>
                <td style={S.td}>{pct(f.pctTurista)}</td>
                <td style={S.td}>{pct(f.pctLocal)}</td>
                <td style={{ ...S.td, textAlign: 'left', whiteSpace: 'normal', minWidth: 170, ...(f.evaluacionCambio?.veredicto === 'volver' ? { color: 'var(--mal)', fontWeight: 700 } : {}) }}>{f.accion}{f.aviso && <div style={S.aviso}>{f.aviso}</div>}</td>
              </tr>
    )
  }
}

const S = {
  wrap: { display: 'flex', flexDirection: 'column', gap: 14, padding: '14px 20px 20px' },
  nota: { fontFamily: 'Barlow, sans-serif', fontSize:13, color: 'var(--muted)', lineHeight: 1.5 },
  resumen: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 },
  card: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 3 },
  cardTit: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight:700, fontSize: 15 },
  cardBig: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight:700, fontSize: 26, color: 'var(--text)' },
  cardSub: { fontFamily: 'Barlow, sans-serif', fontWeight: 400, fontSize:13, color: 'var(--muted)' },
  cardLin: { fontFamily: 'Barlow, sans-serif', fontSize: 13, color: 'var(--text)' },
  matrizWrap: { overflowX: 'auto' },
  matriz: { display: 'grid', gridTemplateColumns: '78px repeat(3, minmax(96px, 1fr))', gap: 8, minWidth: 380 },
  mHead: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize:13, color: 'var(--muted)', textAlign: 'center', alignSelf: 'end' },
  mTipo: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight:700, fontSize: 15, alignSelf: 'center' },
  mCelda: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: '8px 8px', textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 2, color: 'var(--text)' },
  mN: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight:700, fontSize: 20 },
  mNsub: { fontFamily: 'Barlow, sans-serif', fontWeight: 400, fontSize:13, color: 'var(--muted)' },
  mGan: { fontFamily: 'Barlow, sans-serif', fontSize:13, color: 'var(--success)', fontWeight: 600 },
  mAccion: { fontFamily: 'Barlow, sans-serif', fontSize:13, color: 'var(--muted)', lineHeight: 1.3 },
  filtros: { display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' },
  search: { fontFamily: 'Barlow, sans-serif', fontSize: 15, padding: '9px 12px', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text)', width: '100%', maxWidth: 300, boxSizing: 'border-box' },
  chipSel: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: 14, background: 'color-mix(in srgb, var(--accent) 7%, transparent)', border: '1px solid var(--accent)', color:'var(--accent-text)', borderRadius: 6, padding: '5px 12px', cursor: 'pointer' },
  cuenta: { fontFamily: 'Barlow, sans-serif', fontSize:13, color: 'var(--muted)' },
  tablaWrap: { overflowX: 'auto', WebkitOverflowScrolling: 'touch' },
  tabla: { width: '100%', minWidth: 860, borderCollapse: 'collapse' },
  th: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize:13, color: 'var(--muted)', padding: '8px', borderBottom: '1px solid var(--border)', cursor: 'pointer', whiteSpace: 'nowrap', userSelect: 'none' },
  td: { fontFamily: 'Barlow, sans-serif', fontSize: 14, color: 'var(--text)', padding: '8px', borderBottom: '1px solid var(--border)', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', verticalAlign: 'top' },
  cod: { fontSize:13, color: 'var(--muted)', marginTop: 2 },
  aviso: { fontSize:13, color: 'var(--aviso)', marginTop: 2, fontWeight: 600 },
  seg: { display: 'inline-flex', border: '1px solid var(--border)', borderRadius: 6, overflow: 'hidden', marginLeft: 'auto' },
  segBtn: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: 14, padding: '7px 14px', background: 'transparent', color: 'var(--muted)', border: 'none', cursor: 'pointer' },
  segSep: { borderLeft: '1px solid var(--border)' },
  segActivo: { background: 'color-mix(in srgb, var(--accent) 8%, transparent)', color: 'var(--accent-text)' },
}
