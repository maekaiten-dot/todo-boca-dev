// src/components/ResultadoPeriodo.jsx
// Rentabilidad → "Resultado del período" (solo la Esquina): la ganancia del local y lo que quedó en la
// caja, lado a lado, y de dónde sale la diferencia. La cuenta está en src/lib/resultado.js.
import { useState } from 'react'
import { nombreMesGasto } from '../lib/etiquetasGastos.js'
import { REGALIAS_PCT } from '../lib/equilibrio.js'
import { LOCAL } from '../config/local.js'

const $ = n => (n < 0 ? '−$' : '$') + Math.abs(Math.round(n || 0)).toLocaleString('es-AR')
const pct = v => v == null ? '–' : `${(v * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`
const MINIMO = 1000   // diferencias más chicas no se explican

export default function ResultadoPeriodo({ r, titulo, pagosDesde = '' }) {
  const [verFijos, setVerFijos] = useState(false)
  const [verOtros, setVerOtros] = useState(false)
  if (!r) return null
  const g = r.gastos, d = r.diferencias, dif = r.caja - r.ganancia
  const colorRes = v => v >= 0 ? '#4ade80' : '#f87171'
  const explicaciones = [
    Math.abs(d.mercaderia) >= MINIMO && (d.mercaderia < 0
      ? `Mercadería: se pagaron ${$(-d.mercaderia)} más de lo que costó lo vendido. Quedó en el stock (se compró más de lo que se vendió) o se pagaron compras de antes.`
      : `Mercadería: lo vendido costó ${$(d.mercaderia)} más de lo que se pagó. El stock bajó o hay compras que todavía no se pagaron.`),
    Math.abs(d.gastos) >= MINIMO && (d.gastos < 0
      ? `Gastos: se pagaron ${$(-d.gastos)} más de los que corresponden al período (de meses anteriores o adelantados).`
      : `Gastos: ${$(d.gastos)} de gastos del período todavía no se pagaron (o se pagaron antes).`),
    Math.abs(d.regalias) >= MINIMO && (d.regalias > 0
      ? `Regalías: ${$(d.regalias)} calculadas que todavía no se pagaron (se pagan al mes siguiente).`
      : `Regalías: se pagaron ${$(-d.regalias)} más que las calculadas para el período (de meses anteriores).`),
    Math.abs(d.cuentas) >= MINIMO && (d.cuentas > 0
      ? `Cuentas con otros: entraron ${$(d.cuentas)} (cobros de "a cobrar" o diferencias de reportes de cuenta).`
      : `Cuentas con otros: salieron ${$(-d.cuentas)} (saldos pagados o diferencias de reportes de cuenta).`),
  ].filter(Boolean)

  return (
    <div style={S.caja} aria-label="Resultado del período">
      <div style={S.tit}>RESULTADO {titulo ? `· ${titulo.toUpperCase()}` : 'DEL PERÍODO'}</div>
      <div style={S.columnas}>
        <div style={S.col}>
          <div style={S.colTit}>Ganancia</div>
          <Fila t="Venta" v={$(r.venta)} />
          <Fila t="− Mercadería vendida (a costo)" v={$(r.costoVendido)} suave />
          <Fila t="− Costo de cobro" v={$(r.cobro)} suave />
          <Fila t="= Margen" v={`${$(r.margen)} · ${pct(r.venta ? r.margen / r.venta : null)}`} fuerte />
          <Fila t={<>− Gastos fijos {g.detalleFijos.length > 0 && <button style={S.ver} onClick={() => setVerFijos(v => !v)} aria-expanded={verFijos}>{verFijos ? 'ocultar' : 'ver'}</button>}</>} v={$(g.totalFijos)} suave />
          {verFijos && g.detalleFijos.map(x => <Fila key={x.etiqueta} t={`${x.etiqueta}${x.estimado ? ' (estimado)' : ''}`} v={$(x.monto)} sub />)}
          <Fila t={<>− Otros gastos {g.detalleOtros.length > 0 && <button style={S.ver} onClick={() => setVerOtros(v => !v)} aria-expanded={verOtros}>{verOtros ? 'ocultar' : 'ver'}</button>}</>} v={$(g.totalOtros)} suave />
          {verOtros && g.detalleOtros.map(x => <Fila key={x.etiqueta} t={x.etiqueta} v={$(x.monto)} sub />)}
          <Fila t={<>− Regalías hermanos <span style={S.chico}>({[r.reglas.nueva && `${LOCAL.regalias.pct}% del resultado de cada mes${r.reglas.vieja ? ` desde ${nombreMesGasto(LOCAL.regalias.desde)}` : ''}`, r.reglas.vieja && `${r.reglas.nueva ? 'antes, ' : ''}${Math.round(REGALIAS_PCT * 100)}% de venta − alquiler − sueldos de Adrián y Jorge`].filter(Boolean).join('; ')})</span></>} v={$(r.regaliasCalc)} suave />
          <div style={S.total}><span>= Margen final</span><span style={{ color: colorRes(r.ganancia) }}>{$(r.ganancia)} · {pct(r.gananciaPct)}</span></div>
        </div>
        <div style={S.col}>
          <div style={S.colTit}>Caja</div>
          <Fila t="Venta" v={$(r.venta)} />
          <Fila t="− Costo de cobro" v={$(r.cobro)} suave />
          <Fila t="− Mercadería pagada" v={$(r.pagado.mercaderia)} suave />
          <Fila t="− Gastos pagados" v={$(r.pagado.gastos)} suave />
          <Fila t="− Regalías pagadas" v={$(r.pagado.regalias)} suave />
          {Math.abs(r.pagado.cuentas) >= 1 && <Fila t="± Cuentas con otros (a cobrar, saldos, reportes)" v={$(r.pagado.cuentas)} suave />}
          <div style={S.total}><span>= Quedó en la caja</span><span style={{ color: r.cajaCompleta ? colorRes(r.caja) : 'var(--muted)' }}>{$(r.caja)}{!r.cajaCompleta && ' *'}</span></div>
          {!r.cajaCompleta && <div style={S.aviso}>* Incompleta: en Pagos están todas las compras y gastos recién desde el {pagosDesde}, y este período empieza antes. Para ver la caja completa elegí un período más corto.</div>}
        </div>
      </div>
      {r.cajaCompleta && <div style={S.dif}>
        <b>La caja quedó {$(Math.abs(dif))} {dif < 0 ? 'por debajo' : 'por encima'} de la ganancia.</b>
        {explicaciones.length > 0 && <ul style={S.lista}>{explicaciones.map((e, i) => <li key={i}>{e}</li>)}</ul>}
      </div>}
      {g.mesesSinFijos.length > 0 && <div style={S.aviso}>⚠ Sin gastos fijos cargados en {g.mesesSinFijos.map(nombreMesGasto).join(', ')}: para esos meses la ganancia sale más alta de lo real.</div>}
      {g.estimados.length > 0 && <div style={S.aviso}>⚠ Estimados (falta cargar algún mes del período, se usó el monto de otro mes): {g.estimados.join(', ')}.</div>}
      <div style={S.nota}>Ganancia: lo que gana el local, con la mercadería a costo de lo vendido y los gastos del mes al que corresponden. Caja: la plata que entró y salió de verdad según Pagos (fecha de pago). No incluye aguinaldo ni vacaciones si no están cargados, ni roturas o faltantes.</div>
    </div>
  )
}

function Fila({ t, v, suave, fuerte, sub }) {
  return (
    <div style={{ ...S.fila, ...(suave ? { color: 'var(--muted)' } : {}), ...(fuerte ? { fontWeight: 700 } : {}), ...(sub ? S.sub : {}) }}>
      <span>{t}</span><span style={{ whiteSpace: 'nowrap' }}>{v}</span>
    </div>
  )
}

const S = {
  caja: { background: 'var(--surface)', border: '1.5px solid var(--border)', borderRadius: 12, padding: '14px 16px' },
  tit: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 800, fontSize: 16, letterSpacing: 1, color: 'var(--accent-text)', marginBottom: 10 },
  columnas: { display: 'flex', flexWrap: 'wrap', gap: 16 },
  col: { flex: '1 1 320px', minWidth: 0, fontFamily: 'Barlow, sans-serif', fontSize: 14, color: 'var(--text)' },
  colTit: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 800, fontSize: 18, marginBottom: 4 },
  fila: { display: 'flex', justifyContent: 'space-between', gap: 10, padding: '3px 0' },
  sub: { paddingLeft: 16, fontSize: 13 },
  chico: { fontSize: 11 },
  ver: { background: 'none', border: 'none', color: 'var(--accent-text)', fontSize: 12, cursor: 'pointer', textDecoration: 'underline', padding: '0 4px' },
  total: { display: 'flex', justifyContent: 'space-between', gap: 10, borderTop: '1px solid var(--border)', marginTop: 6, paddingTop: 6, fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 800, fontSize: 20 },
  dif: { marginTop: 12, fontFamily: 'Barlow, sans-serif', fontSize: 14, color: 'var(--text)' },
  lista: { margin: '6px 0 0', paddingLeft: 20, lineHeight: 1.5 },
  aviso: { marginTop: 8, color: '#fbbf24', fontFamily: 'Barlow, sans-serif', fontSize: 13 },
  nota: { marginTop: 8, fontSize: 11, color: 'var(--muted)', fontFamily: 'Barlow, sans-serif' },
}
