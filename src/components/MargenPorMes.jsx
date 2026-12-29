// Rentabilidad → margen de cada mes (en % de la venta) desde que abrió el local. Tocar un mes lo elige.
// Los meses con más de la mitad de la venta con costo estimado van con el punto hueco.
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { nombreMesGasto } from '../lib/etiquetasGastos.js'

const $ = n => (n < 0 ? '−$' : '$') + Math.abs(Math.round(n || 0)).toLocaleString('es-AR')
const pct = v => v == null ? '–' : `${(v * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`
const CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const corto = k => `${CORTO[Number(k.slice(5)) - 1]} ${k.slice(2, 4)}`
export const MUY_ESTIMADO = 0.5
const IZQ = 42, DER = 26   // lugar a los costados del gráfico (px)

export default function MargenPorMes({ meses, elegido, onElegir }) {
  const datos = meses.filter(m => m.margenPct != null).map(m => ({ ...m, y: m.margenPct * 100 }))
  if (datos.length < 2) return null
  const ys = datos.map(d => d.y), min = Math.max(0, Math.floor(Math.min(...ys) / 5) * 5), max = Math.ceil((Math.max(...ys) + 1) / 5) * 5
  // Elige el mes más cercano a donde se tocó, sin tener que acertarle al punto
  const tocar = e => {
    const c = e.currentTarget.getBoundingClientRect(), ancho = c.width - IZQ - DER
    const i = Math.round((e.clientX - c.left - IZQ) / ancho * (datos.length - 1))
    onElegir(datos[Math.min(datos.length - 1, Math.max(0, i))].mes)
  }
  const punto = ({ cx, cy, payload }) => {
    if (cx == null || cy == null) return null
    const sel = payload.mes === elegido
    return (
        <circle key={payload.mes} cx={cx} cy={cy} r={sel ? 7 : 4} strokeWidth={2} stroke={sel ? 'var(--accent)' : 'var(--barras)'}
          fill={sel ? 'var(--accent)' : payload.estimado > MUY_ESTIMADO ? 'var(--surface)' : 'var(--barras)'} />
    )
  }
  const hayEstimados = datos.some(d => d.estimado > MUY_ESTIMADO)
  return (
    <div style={S.caja} aria-label="Margen de cada mes">
      <div style={S.tit}>Margen de cada mes</div>
      <div style={S.sub}>En % de la venta. Tocá un mes para ver sus números.</div>
      <div className="tb-margen-mes" style={{ marginTop: 10, cursor: 'pointer' }} onClick={tocar}>
        <style>{'.tb-margen-mes *:focus { outline: none }'}</style>
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={datos} margin={{ top: 10, right: DER, left: 0, bottom: 4 }}>
            <CartesianGrid stroke="var(--border)" strokeOpacity={0.6} vertical={false} />
            <XAxis dataKey="mes" tickFormatter={corto} tick={EJE} tickLine={false} axisLine={false} minTickGap={18} />
            <YAxis domain={[min, max]} tickFormatter={v => `${v}%`} tick={EJE} tickLine={false} axisLine={false} width={IZQ} />
            <Tooltip content={<Cartel />} cursor={{ stroke: 'var(--muted)', strokeOpacity: 0.5 }} />
            <Line type="linear" dataKey="y" stroke="var(--barras)" strokeWidth={2.5} dot={punto} activeDot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {hayEstimados && <div style={S.sub}>Punto hueco: más de la mitad de la venta de ese mes tiene el costo estimado, así que el margen es aproximado.</div>}
    </div>
  )
}

function Cartel({ active, payload }) {
  const d = active && payload?.[0]?.payload
  if (!d) return null
  return (
    <div style={S.cartel}>
      <div style={{ color: 'var(--muted)', textTransform: 'capitalize' }}>{nombreMesGasto(d.mes)}{d.enCurso ? ' (hasta hoy)' : ''}</div>
      <div style={{ fontWeight: 600, fontSize: 18 }}>{pct(d.margenPct)}</div>
      <div>Margen {$(d.margen)}</div>
      <div>Venta {$(d.venta)}</div>
    </div>
  )
}

const EJE = { fontFamily: 'Barlow, sans-serif', fontSize: 13, fill: 'var(--muted)' }
const S = {
  caja: { background: 'var(--surface)', borderRadius: 6, padding: '14px 14px 12px' },
  tit: { fontFamily: 'Barlow, sans-serif', fontWeight: 600, fontSize: 17, color: 'var(--text)' },
  sub: { fontFamily: 'Barlow, sans-serif', fontSize: 14, color: 'var(--muted)', lineHeight: 1.4 },
  cartel: { background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 6, padding: '8px 12px', fontFamily: 'Barlow, sans-serif', fontSize: 14, lineHeight: 1.45, color: 'var(--text)' },
}
