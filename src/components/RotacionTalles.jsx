// src/components/RotacionTalles.jsx
// Rotación → "Por talle": para cada prenda separada por talle, qué talles se venden más.
// Mira desde que la prenda se empezó a registrar por talle (la primera venta, ingreso o conteo de algún
// talle): las ventas de antes no tienen talle. Muestra lo vendido de cada talle, su parte del total
// (la "curva" que conviene comprar), el ritmo por semana y para cuántos días alcanza el stock.
// Con pocos días o pocas ventas el ritmo es poco firme: se avisa.
import FotoArticulo from './FotoArticulo.jsx'
import { useMemo } from 'react'
import { variantesPorPadre, talleDe } from '../lib/talles.js'

const DIA = 86400000
function diaDe(fecha) {
  const [d, m, a] = String(fecha || '').replace(/^'/, '').split(' ')[0].split('/').map(Number)
  return d && m && a ? Math.floor(Date.UTC(a, m - 1, d) / DIA) : null
}
const fechaDe = n => { const f = new Date(n * DIA); return `${f.getUTCDate()}/${f.getUTCMonth() + 1}` }
const u1 = n => (Math.round(n * 10) / 10).toLocaleString('es-AR')
const DIAS_FIRME = 30, VENTAS_FIRME = 20

// ventas: getHistoricoVentas (con los códigos de talle) · ingresos y movimientos opcionales (para la fecha de inicio)
export function rotacionPorTalle({ articulos, ventas, ingresos = [], stockMap = {}, hoy }) {
  const vp = variantesPorPadre(articulos)
  const nombre = Object.fromEntries(articulos.map(a => [a.id, a.nombre]))
  const out = []
  for (const [padre, vs] of Object.entries(vp)) {
    if (!nombre[padre]) continue
    const ids = new Set(vs.map(v => v.id))
    let inicio = null
    const u = Object.fromEntries(vs.map(v => [v.id, 0]))
    for (const v of ventas) {
      if (v.anulado || !ids.has(v.articulo)) continue
      const d = diaDe(v.fecha); if (d == null || d > hoy) continue
      u[v.articulo] += v.cantidad || 0
      if (inicio == null || d < inicio) inicio = d
    }
    for (const i of ingresos) {
      if (i.anulado || !ids.has(i.articuloId)) continue
      const d = diaDe(i.fecha); if (d != null && (inicio == null || d < inicio)) inicio = d
    }
    const dias = inicio != null ? hoy - inicio + 1 : 0
    const total = Object.values(u).reduce((s, x) => s + x, 0)
    const talles = vs.map(v => {
      const porSem = dias > 0 ? u[v.id] / (dias / 7) : 0
      const stock = Number(stockMap[v.id]) || 0
      return { id: v.id, talle: talleDe(v.id), vendidas: u[v.id], parte: total ? u[v.id] / total : 0, porSem, stock, alcanza: porSem > 0 ? Math.max(0, stock) / (porSem / 7) : null }
    })
    out.push({ padre, nombre: nombre[padre], inicio, dias, total, talles, firme: dias >= DIAS_FIRME && total >= VENTAS_FIRME })
  }
  return out.sort((a, b) => b.total - a.total)
}

export default function RotacionTalles({ articulos, ventas, ingresos, stockMap, hoy }) {
  const modelos = useMemo(() => rotacionPorTalle({ articulos, ventas, ingresos, stockMap, hoy }), [articulos, ventas, ingresos, stockMap, hoy])
  if (!modelos.length) return <div style={S.vacio}>Todavía no hay prendas separadas por talle. Se separan desde Arts. → abrir el artículo → 👕 Talles.</div>
  return (
    <div>
      <div style={S.ayuda}>Desde que cada prenda se registra por talle (las ventas de antes no tienen talle). "Parte" es qué porcentaje de lo vendido fue de ese talle: sirve para armar la curva del próximo pedido.</div>
      {modelos.map(m => {
        const max = Math.max(...m.talles.map(t => t.parte), 0.0001)
        return (
          <div key={m.padre} style={S.card}>
            <div style={S.cardHead}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <FotoArticulo id={m.padre} />
                <div><div style={S.nombre}>{m.nombre}</div>
                <div style={S.sub}>{m.padre} · {m.inicio != null ? `desde el ${fechaDe(m.inicio)} (${m.dias} días)` : 'sin ventas por talle todavía'} · {m.total} vendidas</div></div>
              </div>
              {!m.firme && m.total > 0 && <span style={S.aviso}>Pocos datos todavía: el ritmo se vuelve firme con ~{DIAS_FIRME} días y ~{VENTAS_FIRME} ventas</span>}
            </div>
            <table style={S.tabla}>
              <thead><tr><th style={{ ...S.th, textAlign: 'left' }}>Talle</th><th style={S.th}>Vendidas</th><th style={{ ...S.th, width: '32%' }}>Parte</th><th style={S.th}>u/sem</th><th style={S.th}>Stock</th><th style={S.th}>Alcanza</th></tr></thead>
              <tbody>
                {m.talles.map(t => (
                  <tr key={t.id}>
                    <td style={{ ...S.td, textAlign: 'left', fontWeight:700 }}>{t.talle}</td>
                    <td style={S.td}>{t.vendidas}</td>
                    <td style={S.td}>
                      <div style={S.barraWrap}><div style={{ ...S.barra, width: `${t.parte / max * 100}%` }} /><span style={S.pct}>{Math.round(t.parte * 100)}%</span></div>
                    </td>
                    <td style={S.td}>{u1(t.porSem)}</td>
                    <td style={{ ...S.td, color: t.stock <= 0 ? 'var(--mal)' : 'var(--text)' }}>{t.stock}</td>
                    <td style={{ ...S.td, color: t.alcanza != null && t.alcanza < 7 ? 'var(--mal)' : t.alcanza != null && t.alcanza < 14 ? 'var(--aviso)' : 'var(--text)' }}>{t.alcanza == null ? '–' : `${Math.round(t.alcanza)} d`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      })}
    </div>
  )
}

const BC = 'Barlow Condensed, sans-serif'
const S = {
  vacio: { padding: 24, color: 'var(--muted)', textAlign: 'center' },
  ayuda: { fontSize: 13, color: 'var(--muted)', margin: '4px 0 12px' },
  card: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: 14, marginBottom: 12 },
  cardHead: { display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 8 },
  nombre: { fontFamily: BC, fontWeight:700, fontSize: 18, color: 'var(--text)' },
  sub: { fontSize: 13, color: 'var(--muted)' },
  aviso: { fontSize:13, color: 'var(--aviso)', alignSelf: 'center' },
  tabla: { width: '100%', borderCollapse: 'collapse', fontSize: 14 },
  th: { padding: '6px 8px', fontFamily: BC, fontWeight: 700, color: 'var(--muted)', borderBottom: '1px solid var(--border)', textAlign: 'right' },
  td: { padding: '6px 8px', borderBottom: '1px solid var(--border)', textAlign: 'right', color: 'var(--text)' },
  barraWrap: { position: 'relative', height: 18, background: 'var(--bg)', borderRadius: 3, overflow: 'hidden' },
  barra: { position: 'absolute', left: 0, top: 0, bottom: 0, background: 'var(--accent)', opacity: 0.7 },
  pct: { position: 'relative', fontSize:13, fontWeight: 700, padding: '0 6px', lineHeight: '18px' },
}
