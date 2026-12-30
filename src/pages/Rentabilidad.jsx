// src/pages/Rentabilidad.jsx
// Margen real y GMROI por artículo o por grupo (solo Admin).
import FotoArticulo from '../components/FotoArticulo.jsx'
import { Esqueleto, clasePagina } from '../tema/tema.jsx'
import { useEffect, useMemo, useState } from 'react'
import { getHistoricoVentas, getIngresos, coincideCodigoProv, getPagos, getReportes } from '../api/sheets.js'
import { LOCAL } from '../config/local.js'
import { resultadoDelPeriodo } from '../lib/resultado.js'
import { tramosDelPeriodo } from '../lib/regalias.js'
import { hoyDia, diaDe } from '../lib/reposicion.js'
import ResultadoPeriodo from '../components/ResultadoPeriodo.jsx'
import IndicadoresStock from '../components/IndicadoresStock.jsx'
import { aModelo } from '../lib/talles.js'
import MargenPorMes, { MUY_ESTIMADO } from '../components/MargenPorMes.jsx'
import { pctReglaVieja, DEDUCIBLES_REGALIAS } from '../lib/equilibrio.js'
import { nombreMesGasto } from '../lib/etiquetasGastos.js'
import { calcularRentabilidad, agruparRentabilidad, sumarRentabilidad, clasificarGmroi, rentabilidadPorMes } from '../lib/rentabilidad.js'

const $ = n => (n < 0 ? '−$' : '$') + Math.abs(Math.round(n || 0)).toLocaleString('es-AR')
const pct = v => v == null ? '–' : `${(v * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`
const num = (v, d = 1) => v == null ? '–' : v.toLocaleString('es-AR', { maximumFractionDigits: d })
const PERIODOS = [[30, '30 días'], [90, '90 días'], [180, '6 meses'], [365, '1 año']]
const ORDENES = [['margen', 'Margen $'], ['margenPct', 'Margen %'], ['gmroi', 'GMROI'], ['venta', 'Venta'], ['invActual', 'Inventario']]
const conMayuscula = t => t.charAt(0).toUpperCase() + t.slice(1)
const gm = v => v == null ? '–' : v > 50 ? '+50' : num(v, 1)
const colorPct = v => v == null ? 'var(--muted)' : v < 0.3 ? 'var(--mal)' : v < 0.5 ? 'var(--aviso)' : 'var(--success)'

export default function Rentabilidad({ articulos = [], stockMap = {} }) {
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [periodo, setPeriodo] = useState(90)
  const [mes, setMes] = useState('')   // 'aaaa-mm' = un mes entero; '' = los últimos `periodo` días
  const [vista, setVista] = useState('articulo')
  const [orden, setOrden] = useState('margen')
  const [buscar, setBuscar] = useState('')
  const [abierto, setAbierto] = useState(null)
  const [verTodos, setVerTodos] = useState(false)
  const [ayuda, setAyuda] = useState(false)

  const [cargando, setCargando] = useState(false)
  function cargar() {
    setCargando(true); setError('')
    const extra = LOCAL.resultadoPeriodo ? [getPagos().catch(() => null), getReportes().catch(() => [])] : []
    Promise.all([getHistoricoVentas({ unificar: true }), getIngresos({ unificar: true }).catch(() => []), ...extra])
      .then(([ventas, ingresos, pagos = null, reportes = []]) => setDatos({ ventas, ingresos, pagos, reportes })).catch(e => setError(e.message)).finally(() => setCargando(false))
  }
  useEffect(() => { cargar() }, [])

  const modelo = useMemo(() => datos && aModelo({ articulos, ventas: datos.ventas, ingresos: datos.ingresos, stockMap }), [datos, articulos, stockMap])
  const meses = useMemo(() => modelo ? rentabilidadPorMes({ ventas: modelo.ventas, articulos: modelo.articulos, ingresos: modelo.ingresos || datos.ingresos }) : [], [modelo])
  const delMes = mes ? meses.find(m => m.mes === mes) || null : null
  const dias = delMes ? delMes.dias : periodo, hasta = delMes ? delMes.hasta : hoyDia()
  const elegirMes = k => { setMes(k); setAbierto(null); if (k && (orden === 'gmroi' || orden === 'invActual')) setOrden('margen') }

  // Prendas por talle: a nivel modelo (ventas, ingresos y stock de los talles cuentan al modelo)
  const { items } = useMemo(() => {
    if (!modelo) return { items: [] }
    // De un mes pasado no se sabe cuánto stock había: sin inventario ni GMROI
    return calcularRentabilidad({ ventas: modelo.ventas, ingresos: modelo.ingresos || datos.ingresos, articulos: modelo.articulos, stockMap: delMes ? {} : modelo.stockMap, dias, hoy: hasta })
  }, [modelo, delMes, dias, hasta])
  const total = useMemo(() => sumarRentabilidad(items, dias), [items, dias])
  // Ganancia y caja del período (solo la Esquina: necesita gastos fijos y regalías cargados en Pagos)
  const resultado = useMemo(() => {
    if (!LOCAL.resultadoPeriodo || !datos?.pagos) return null
    // Las regalías cambiaron de regla: la venta y el margen de cada tramo por separado
    const regla = LOCAL.regalias
    const m = regla && modelo
    const tramos = regla && tramosDelPeriodo(hasta - dias + 1, hasta, regla.desde).map(t => {
      const n = t.hasta - t.desde + 1
      const s = sumarRentabilidad(calcularRentabilidad({ ventas: m.ventas, ingresos: m.ingresos || datos.ingresos, articulos: m.articulos, dias: n, hoy: t.hasta }).items, n)
      return { ...t, venta: s.venta, margen: s.margen }
    })
    return resultadoDelPeriodo({ regla, tramos, total, pagos: datos.pagos, reportes: datos.reportes, desde: hasta - dias + 1, hasta, pagosDesde: diaDe(LOCAL.pagosCompletosDesde), ...(delMes ? { regaliasPct: pctReglaVieja(delMes.mes) } : {}) })
  }, [datos, modelo, total, dias, hasta, delMes])
  // Un mes viejo sin el alquiler y los sueldos cargados daría una ganancia que no es: se avisa y no se muestra
  // (el mes en curso y el anterior se estiman, porque se pagan a mes vencido)
  const faltanGastos = delMes && resultado && delMes.hasta < hoyDia() - 31
    ? DEDUCIBLES_REGALIAS.filter(e => !resultado.gastos.detalleFijos.some(x => x.etiqueta === e && !x.estimado)).map(e => e.charAt(0).toLowerCase() + e.slice(1)) : []
  const filas = useMemo(() => {
    const base = vista === 'grupo' ? agruparRentabilidad(items, dias) : items
    const q = buscar.trim().toLowerCase()
    const f = q ? base.filter(x => x.nombre.toLowerCase().includes(q) || String(x.id).toLowerCase().includes(q) || coincideCodigoProv(x.id, q)) : base
    const val = x => x[orden] ?? -Infinity
    return [...f].sort((a, b) => val(b) - val(a))
  }, [items, vista, buscar, orden, dias])
  const conEstimado = items.filter(x => x.costoEstimado > 0).length
  const sinCosto = items.filter(x => x.vendidasSinCosto > 0)
  const revisar = delMes ? [] : items.filter(x => x.gmroi != null && x.gmroi < 1 && x.invActual > 0).sort((a, b) => b.invActual - a.invActual)

  if (error) return <div style={S.page}><div style={S.wrap}><div style={S.error}>⚠ {error}</div><button style={S.btnChico} onClick={cargar}>Reintentar</button></div></div>
  if (!datos) return <Esqueleto titulo="Rentabilidad" tipo="tarjetas" />

  const mostradas = verTodos ? filas : filas.slice(0, 60)
  return (
    <div style={S.page}>
      <div className={clasePagina(cargando)} style={S.wrap}>
        <div style={S.filaTit}>
          <div style={S.tit}>Rentabilidad</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button style={S.btnChico} onClick={() => setAyuda(a => !a)}>{ayuda ? 'Cerrar' : '¿Cómo se calcula?'}</button>
            <button style={S.refreshBtn} onClick={cargar} disabled={cargando} aria-label="Actualizar" title="Volver a leer las ventas"><span className="giro">↻</span></button>
          </div>
        </div>
        {ayuda && (
          <div style={S.ayuda}>
            <b>Margen</b> = venta (precio final, con promos y descuentos) − costo de la mercadería − costo de cobro (comisión del posnet o QR con IVA, IIBB e impuesto al cheque). El servicio fijo de Payway no se reparte por artículo.<br />
            <b>GMROI</b> = margen del período llevado a un año ÷ inventario promedio a costo. Ej.: GMROI 3 = cada $1 invertido en stock de ese artículo deja $3 de margen por año. Más de 3: muy rentable · entre 1 y 3: bien · menos de 1: el stock rinde poco.<br />
            <b>Inventario promedio</b> = promedio entre el stock al principio y al final del período, al costo actual. <b>Días de inventario</b>: cuántos días alcanza el stock actual al ritmo de venta del período.
          </div>
        )}

        <div style={S.chips}>
          {PERIODOS.map(([d, t]) => <button key={d} style={{ ...S.chip, ...(!mes && periodo === d ? S.chipOn : {}) }} aria-pressed={!mes && periodo === d} onClick={() => { elegirMes(''); setPeriodo(d) }}>{t}</button>)}
          <select style={{ ...S.chip, ...(mes ? S.chipOn : {}) }} value={mes} onChange={e => elegirMes(e.target.value)} aria-label="Elegir un mes">
            <option value="">Elegir un mes</option>
            {[...meses].reverse().map(m => <option key={m.mes} value={m.mes}>{conMayuscula(nombreMesGasto(m.mes))}</option>)}
          </select>
        </div>

        <MargenPorMes meses={meses} elegido={mes} onElegir={elegirMes} />

        {delMes && <div style={S.mesTit}>{conMayuscula(nombreMesGasto(delMes.mes))}{delMes.enCurso ? ', hasta hoy' : ''}</div>}
        {delMes && delMes.estimado >= 0.05 && (
          <div style={S.aviso}>⚠ El {pct(Math.round(delMes.estimado * 100) / 100)} de la venta de este mes tiene el costo estimado{delMes.estimado > MUY_ESTIMADO ? ': tomá el margen como aproximado' : ''}.</div>
        )}

        <div style={S.cards}>
          <Card t="Venta" v={$(total.venta)} s={`${num(total.unidades, 0)} unidades`} />
          <Card t="Costo mercadería" v={$(total.costo)} s={pct(total.venta ? total.costo / total.venta : null) + ' de la venta'} />
          <Card t="Costo de cobro" v={$(total.cobro)} s={pct(total.venta ? total.cobro / total.venta : null) + ' de la venta'} />
          <Card t="Margen" v={$(total.margen)} s={pct(total.margenPct) + ' de la venta'} color={colorPct(total.margenPct)} />
          {!delMes && <Card t="Inventario a costo" v={$(total.invActual)} s={total.diasInventario != null ? `alcanza ${num(total.diasInventario, 0)} días` : ''} />}
          {!delMes && <Card t="GMROI" v={num(total.gmroi, 2)} s={`rotación ${num(total.rotacion, 1)} veces por año`} color={clasificarGmroi(total.gmroi).color} />}
        </div>

        {(conEstimado > 0 || sinCosto.length > 0) && (
          <div style={S.aviso}>
            {conEstimado > 0 && <div>⚠ {conEstimado === 1 ? '1 artículo tiene' : `${conEstimado} artículos tienen`} ventas sin costo guardado: se usó su costo actual.</div>}
            {sinCosto.length > 0 && <div>⚠ {sinCosto.length === 1 ? '1 artículo no tiene' : `${sinCosto.length} artículos no tienen`} costo cargado y sus ventas no entran en el margen:<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px', marginTop: 8 }}>{sinCosto.slice(0, 8).map(x => <span key={x.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><FotoArticulo src={x.foto} id={x.id} tam={40} />{x.nombre}</span>)}{sinCosto.length > 8 ? `y ${sinCosto.length - 8} más` : ''}</div></div>}
          </div>
        )}

        {faltanGastos.length > 0 && (
          <div style={S.ayuda}>Este margen no descuenta los gastos ni las regalías: falta cargar {faltanGastos.join(', ').replace(/, ([^,]*)$/, ' y $1')} de este mes en Pagos. Se cargan en Más → Pagos → Carga histórica, y acá aparece el resultado completo.</div>
        )}
        {resultado && !faltanGastos.length && <ResultadoPeriodo r={resultado} unMes={!!delMes} titulo={delMes ? nombreMesGasto(delMes.mes) : (PERIODOS.find(([d]) => d === periodo) || [])[1]} pagosDesde={LOCAL.pagosCompletosDesde} />}

        {revisar.length > 0 && (
          <div style={S.revisar}>
            <b>Stock que rinde poco (GMROI menor a 1):</b> {$(revisar.reduce((s, x) => s + x.invActual, 0))} a costo en {revisar.length} artículos. Los de más plata parada:
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px', marginTop: 8 }}>{revisar.slice(0, 5).map(x => <span key={x.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><FotoArticulo src={x.foto} id={x.id} tam={40} />{x.nombre} ({$(x.invActual)})</span>)}</div>
          </div>
        )}

        {!delMes && <IndicadoresStock articulos={articulos} stockMap={stockMap} ventas={datos.ventas} ingresos={datos.ingresos} />}

        <div style={S.controles}>
          <div style={S.chips}>
            {[['articulo', 'Por artículo'], ['grupo', 'Por grupo']].map(([k, t]) => <button key={k} style={{ ...S.chip, ...(vista === k ? S.chipOn : {}) }} aria-pressed={vista === k} onClick={() => setVista(k)}>{t}</button>)}
          </div>
          <label style={S.lbl}>Ordenar por <select style={S.select} value={orden} onChange={e => setOrden(e.target.value)}>{ORDENES.filter(([k]) => !delMes || (k !== 'gmroi' && k !== 'invActual')).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
          <input style={S.input} placeholder="Buscar…" value={buscar} onChange={e => setBuscar(e.target.value)} aria-label="Buscar artículo o grupo" />
        </div>

        <div style={S.tablaWrap}>
          <table style={S.tabla}>
            <thead><tr>{['', 'Unid.', 'Venta', 'Costo', 'Cobro', 'Margen', 'Margen %', 'Por unidad', ...(delMes ? [] : ['Stock (costo)', 'Días inv.', 'GMROI', ''])].map((h, i) => <th key={i} style={{ ...S.th, textAlign: i === 0 || i === 11 ? 'left' : 'right' }}>{h}</th>)}</tr></thead>
            <tbody>
              {mostradas.map(x => {
                const c = clasificarGmroi(x.gmroi)
                return [
                  <tr key={x.id} style={x.esGrupo ? { cursor: 'pointer' } : undefined} onClick={x.esGrupo ? () => setAbierto(a => a === x.id ? null : x.id) : undefined}>
                    <td style={{ ...S.td, textAlign: 'left' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {!x.esGrupo && <FotoArticulo src={x.foto} id={x.id} tam={44} />}
                        <div>
                          <div style={S.nombre}>{x.esGrupo ? `${abierto === x.id ? '▾' : '▸'} ${x.nombre}` : x.nombre}</div>
                          <div style={S.codigo}>{x.esGrupo ? `${x.cantidad} artículos` : x.id}{x.costoEstimado > 0 ? ' · costo estimado' : ''}{x.vendidasSinCosto > 0 ? ' · sin costo ⚠' : ''}</div>
                        </div>
                      </div>
                    </td>
                    <td style={S.td}>{num(x.unidades, 0)}</td>
                    <td style={S.td}>{$(x.venta)}</td>
                    <td style={S.td}>{$(x.costo)}</td>
                    <td style={S.td}>{$(x.cobro)}</td>
                    <td style={{ ...S.td, fontWeight: 700 }}>{$(x.margen)}</td>
                    <td style={{ ...S.td, fontWeight: 700, color: colorPct(x.margenPct) }}>{pct(x.margenPct)}</td>
                    <td style={S.td}>{x.esGrupo ? '–' : x.margenUnit != null ? $(x.margenUnit) : '–'}</td>
                    {!delMes && <><td style={S.td}>{$(x.invActual)}</td>
                    <td style={S.td}>{num(x.diasInventario, 0)}</td>
                    <td style={{ ...S.td, fontWeight: 700, color: c.color }}>{gm(x.gmroi)}</td>
                    <td style={{ ...S.td, textAlign: 'left', color: c.color }}>{c.texto}</td></>}
                  </tr>,
                  x.esGrupo && abierto === x.id && x.hijos.sort((a, b) => (b[orden] ?? -Infinity) - (a[orden] ?? -Infinity)).map(h => {
                    const ch = clasificarGmroi(h.gmroi)
                    return (
                      <tr key={x.id + h.id} style={{ background: 'var(--surface2)' }}>
                        <td style={{ ...S.td, textAlign: 'left', paddingLeft: 24 }}><div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><FotoArticulo src={h.foto} id={h.id} tam={44} /><div><div style={S.nombre}>{h.nombre}</div><div style={S.codigo}>{h.id}</div></div></div></td>
                        <td style={S.td}>{num(h.unidades, 0)}</td><td style={S.td}>{$(h.venta)}</td><td style={S.td}>{$(h.costo)}</td><td style={S.td}>{$(h.cobro)}</td>
                        <td style={S.td}>{$(h.margen)}</td><td style={{ ...S.td, color: colorPct(h.margenPct) }}>{pct(h.margenPct)}</td>
                        <td style={S.td}>{h.margenUnit != null ? $(h.margenUnit) : '–'}</td>{!delMes && <><td style={S.td}>{$(h.invActual)}</td><td style={S.td}>{num(h.diasInventario, 0)}</td>
                        <td style={{ ...S.td, color: ch.color }}>{gm(h.gmroi)}</td><td style={{ ...S.td, textAlign: 'left', color: ch.color }}>{ch.texto}</td></>}
                      </tr>
                    )
                  }),
                ]
              })}
            </tbody>
          </table>
        </div>
        {filas.length > 60 && <button style={S.btnChico} onClick={() => setVerTodos(v => !v)}>{verTodos ? 'Ver menos' : `Ver los ${filas.length}`}</button>}
      </div>
    </div>
  )
}

function Card({ t, v, s, color }) {
  return <div style={S.card}><div style={S.cardT}>{t}</div><div style={{ ...S.cardV, ...(color ? { color } : {}) }}>{v}</div>{s && <div style={S.cardS}>{s}</div>}</div>
}

const S = {
  refreshBtn: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, color: 'var(--text)', fontSize: 24, width: 44, height: 44, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  page: { flex: 1, minHeight: 0, overflowY: 'auto', width: '100%', paddingBottom: 24 },
  wrap: { padding: 16, display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 1200, margin: '0 auto' },
  filaTit: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  tit: { fontFamily:'Barlow, sans-serif', fontWeight:600, fontSize:20, color: 'var(--accent-text)' },
  muted: { fontFamily: 'Barlow, sans-serif', fontSize: 14, color: 'var(--muted)' },
  error: { fontFamily: 'Barlow, sans-serif', fontSize: 15, color: 'var(--mal)' },
  ayuda: { fontFamily: 'Barlow, sans-serif', fontSize: 14, color: 'var(--text)', background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: 12, lineHeight: 1.5 },
  btnChico: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: 15, background: 'none', color: 'var(--accent-text)', border: '1px solid var(--accent)', borderRadius: 6, padding: '6px 14px', cursor: 'pointer', alignSelf: 'flex-start' },
  chips: { display: 'flex', gap: 6, flexWrap: 'wrap' },
  chip: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: 15, background: 'var(--surface)', color: 'var(--muted)', border:'1px solid transparent', borderRadius: 6, padding: '6px 14px', cursor: 'pointer' },
  chipOn: { background: 'var(--accent)', color:'var(--on-accent)', border: '1px solid var(--accent)' },
  cards: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 },
  card: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: '10px 12px' },
  cardT: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: 13, color: 'var(--muted)' },
  cardV: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight:700, fontSize: 24, color: 'var(--text)' },
  cardS: { fontFamily: 'Barlow, sans-serif', fontSize:13, color: 'var(--muted)' },
  aviso: { fontFamily: 'Barlow, sans-serif', fontSize: 13, color: 'var(--aviso)', lineHeight: 1.5 },
  revisar: { fontFamily: 'Barlow, sans-serif', fontSize: 14, color: 'var(--text)', background: 'var(--surface)', border: '1px solid var(--mal)', borderRadius: 6, padding: '10px 12px', lineHeight: 1.5 },
  mesTit: { fontFamily: 'Barlow, sans-serif', fontWeight: 600, fontSize: 20, color: 'var(--text)', marginTop: 6 },
  controles: { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' },
  lbl: { fontFamily: 'Barlow, sans-serif', fontSize: 14, color: 'var(--muted)', display: 'flex', gap: 6, alignItems: 'center' },
  select: { fontFamily: 'Barlow, sans-serif', fontSize: 15, padding: '6px 8px', borderRadius: 6, border:'1px solid transparent', background: 'var(--surface2)', color: 'var(--text)' },
  input: { fontFamily: 'Barlow, sans-serif', fontSize: 15, padding: '6px 10px', borderRadius: 6, border:'1px solid transparent', background: 'var(--surface2)', color: 'var(--text)', minWidth: 160, flex: 1 },
  tablaWrap: { overflowX: 'auto', background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6 },
  tabla: { width: '100%', borderCollapse: 'collapse', minWidth: 980 },
  th: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize:13, color: 'var(--muted)', padding: '8px', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' },
  td: { fontFamily: 'Barlow, sans-serif', fontSize: 14, color: 'var(--text)', padding: '6px 8px', borderBottom: '1px solid var(--border)', textAlign: 'right', whiteSpace: 'nowrap' },
  foto: { width: 44, height: 44, objectFit: 'cover', borderRadius: 6, background: 'var(--surface2)', flexShrink: 0 },
  nombre: { whiteSpace: 'normal', minWidth: 170, fontWeight: 600 },
  codigo: { fontSize:13, color: 'var(--muted)' },
}
