// src/components/IndicadoresStock.jsx
// Rentabilidad → dos paneles (Admin y Supervisor):
//  · Stock parado: artículos con stock que no se vendieron en 90 días (y no entraron en ese tiempo),
//    con la plata que tienen inmovilizada a costo. Son los candidatos a liquidar en temporada baja.
//  · Precios a revisar: artículos cuyo precio no acompaña el costo de la última compra (costo de
//    reposición). Con inflación, vender al precio de hace meses puede ser vender casi sin margen.
// Las cuentas están en src/lib/indicadores.js.
import { useMemo, useState } from 'react'
import { LOCAL } from '../config/local.js'
import { stockParado, preciosAReponer } from '../lib/indicadores.js'
import { urlLiviana } from '../lib/comprimirImagen.js'

const $ = n => `$${Math.round(n || 0).toLocaleString('es-AR')}`
const pct = v => v == null ? '–' : `${(v * 100).toLocaleString('es-AR', { maximumFractionDigits: 0 })} %`
const DIAS_PARADO = 90

export default function IndicadoresStock({ articulos = [], stockMap = {}, ventas = [], ingresos = [] }) {
  const cfg = LOCAL.preciosReposicion || { margenMin: 0.45, subaMin: 0.10 }
  const parado = useMemo(() => stockParado({ articulos, ventas, ingresos, stockMap, dias: DIAS_PARADO }), [articulos, ventas, ingresos, stockMap])
  const precios = useMemo(() => preciosAReponer({ articulos, ventas, ingresos, stockMap, ...cfg }), [articulos, ventas, ingresos, stockMap, cfg])
  return (<>
    <Panel id="parado" titulo="Stock parado" resumen={parado.items.length ? `${$(parado.total)} a costo en ${parado.items.length} artículos` : 'nada parado'} alerta={parado.total > 0}>
      <div style={S.hint}>Artículos con stock que no se vendieron en los últimos {DIAS_PARADO} días y que tampoco entraron en ese tiempo. Es plata inmovilizada: candidatos para una promo o liquidación en temporada baja.{parado.sinCosto ? ` ${parado.sinCosto} no tienen costo cargado y suman $0.` : ''}</div>
      {parado.items.length > 0 && <Lista items={parado.items} columnas={[
        ['Stock', x => `${x.stock} u.`], ['Costo', x => x.sinCosto ? 'sin costo' : $(x.costo)], ['Parado', x => <b>{$(x.valor)}</b>],
        ['Última venta', x => x.diasSinVenta == null ? 'nunca' : `hace ${x.diasSinVenta} días`],
      ]} />}
    </Panel>
    <Panel id="precios" titulo="Precios a revisar" resumen={precios.items.length ? `${precios.items.length} artículos` : 'todo en orden'} alerta={precios.items.length > 0}>
      <div style={S.hint}>Se compara el precio con el costo de la <b>última compra</b> (lo que cuesta reponerlo). Aparecen si el margen con ese costo queda debajo de {pct(cfg.margenMin)}, o si la última compra salió más de {pct(cfg.subaMin)} arriba del costo guardado en el artículo (el margen que muestra la app es mejor que el real). El precio sugerido devuelve el {pct(cfg.margenMin)} de margen, redondeado a $500.</div>
      {precios.items.length > 0 && <Lista items={precios.items} columnas={[
        ['Precio', x => $(x.precio)], ['Última compra', x => <>{$(x.costoRepo)}<div style={S.chico}>hace {x.diasCompra} días</div></>],
        ['Costo guardado', x => x.costoGuardado ? <>{$(x.costoGuardado)}{x.suba != null && <div style={{ ...S.chico, color: x.suba > cfg.subaMin ? '#ef4444' : undefined }}>{x.suba >= 0 ? '+' : ''}{pct(x.suba)} la compra</div>}</> : 'sin costo'],
        ['Margen real', x => <b style={{ color: x.margenRepo < cfg.margenMin ? '#ef4444' : 'var(--text)' }}>{pct(x.margenRepo)}</b>],
        ['Sugerido', x => x.precioSugerido > x.precio ? <b style={{ color: 'var(--accent-text)' }}>{$(x.precioSugerido)}</b> : <span style={S.chico}>actualizar costo</span>],
      ]} />}
    </Panel>
  </>)
}

function Panel({ id, titulo, resumen, alerta, children }) {
  const [abierto, setAbierto] = useState(false)
  return (
    <div style={{ ...S.panel, borderColor: alerta ? '#f87171' : 'var(--border)' }}>
      <button style={S.barra} onClick={() => setAbierto(v => !v)} aria-expanded={abierto} aria-controls={`ind-${id}`}>
        <span style={S.titulo}>{titulo}</span><span style={S.resumen}>{resumen}</span><span style={S.toggle}>{abierto ? 'Ocultar ▴' : 'Ver ▾'}</span>
      </button>
      {abierto && <div id={`ind-${id}`}>{children}</div>}
    </div>
  )
}

function Lista({ items, columnas }) {
  const [todos, setTodos] = useState(false)
  const vis = todos ? items : items.slice(0, 25)
  return (<>
    <div style={S.tablaWrap}>
      <table style={S.tabla}>
        <thead><tr><th style={{ ...S.th, textAlign: 'left' }}>Artículo</th>{columnas.map(([t]) => <th key={t} style={S.th}>{t}</th>)}</tr></thead>
        <tbody>
          {vis.map(x => (
            <tr key={x.id}>
              <td style={{ ...S.td, textAlign: 'left' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {x.foto ? <img src={urlLiviana(x.foto, 300)} alt="" style={S.foto} loading="lazy" /> : <div style={S.foto} />}
                  <div><div style={S.nombre}>{x.nombre}</div><div style={S.chico}>{x.id}</div></div>
                </div>
              </td>
              {columnas.map(([t, f]) => <td key={t} style={S.td}>{f(x)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    {items.length > 25 && <button style={S.btn} onClick={() => setTodos(v => !v)}>{todos ? 'Ver menos' : `Ver los ${items.length}`}</button>}
  </>)
}

const BC = 'Barlow Condensed, sans-serif', B = 'Barlow, sans-serif'
const S = {
  panel: { background: 'var(--surface)', border: '1px solid', borderRadius: 12, padding: '10px 12px' },
  barra: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 12px', width: '100%', background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', color: 'inherit', minHeight: 40 },
  titulo: { fontFamily: BC, fontWeight: 800, fontSize: 18, color: 'var(--accent-text)', textTransform: 'uppercase', letterSpacing: 0.5 },
  resumen: { fontFamily: B, fontSize: 14, color: 'var(--text)', fontWeight: 600 },
  toggle: { marginLeft: 'auto', fontFamily: B, fontSize: 13, color: 'var(--muted)' },
  hint: { fontFamily: B, fontSize: 13, color: 'var(--muted)', lineHeight: 1.45, margin: '6px 0 8px' },
  tablaWrap: { overflowX: 'auto' },
  tabla: { width: '100%', borderCollapse: 'collapse', minWidth: 640 },
  th: { fontFamily: BC, fontWeight: 700, fontSize: 12, letterSpacing: 0.5, color: 'var(--muted)', padding: 8, borderBottom: '1px solid var(--border)', textTransform: 'uppercase', whiteSpace: 'nowrap', textAlign: 'right' },
  td: { fontFamily: B, fontSize: 14, color: 'var(--text)', padding: '6px 8px', borderBottom: '1px solid var(--border)', textAlign: 'right', whiteSpace: 'nowrap', verticalAlign: 'top' },
  foto: { width: 34, height: 34, objectFit: 'cover', borderRadius: 6, background: 'var(--surface2)', flexShrink: 0 },
  nombre: { whiteSpace: 'normal', minWidth: 170, fontWeight: 600 },
  chico: { fontSize: 12, color: 'var(--muted)', fontWeight: 400 },
  btn: { marginTop: 8, fontFamily: BC, fontWeight: 700, fontSize: 15, background: 'none', color: 'var(--accent-text)', border: '1.5px solid var(--accent)', borderRadius: 10, padding: '6px 14px', cursor: 'pointer', minHeight: 40 },
}
