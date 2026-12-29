// src/components/CostosSobreVentas.jsx
// Estadísticas → "Costos sobre ventas" (SOLO Admin: tiene sueldos y regalías; nunca Supervisor ni Caja).
// Por mes: sueldos y cargas de empleadas, sueldos de los dueños, gastos del local, administración y
// regalías, en pesos y como % de lo vendido. Sale de los gastos de Pagos (etiqueta y "corresponde a").
// La cuenta está en src/lib/indicadores.js (costosSobreVentas).
import { useEffect, useMemo, useState } from 'react'
import { LOCAL } from '../config/local.js'
import { getPagos } from '../api/sheets.js'
import { costosSobreVentas } from '../lib/indicadores.js'
import { diaDe } from '../lib/reposicion.js'

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const nombreMes = k => { const [a, m] = k.split('-'); return `${MESES[Number(m) - 1]} ${a.slice(2)}` }
const $M = n => n >= 1e6 ? `$${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M` : `$${Math.round(n / 1e3).toLocaleString('es-AR')} mil`
const pct = v => `${(v * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`
// Referencias: personal de empleadas hasta 13 % de la venta está bien; más de 15 % es mucho
const colorEmp = v => v <= 0.13 ? '#22c55e' : v <= 0.15 ? '#eab308' : '#ef4444'
const mesDeFecha = f => { const d = diaDe(f); if (d == null) return null; const x = new Date(d * 86400000); return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}` }

const COLS = [
  ['empleadas', 'Empleadas', 'Sueldos, bonos, aguinaldos, horas extra, 931 y obra social'],
  ['socios', 'Sueldos dueños', 'Sueldos y aguinaldos de los dueños'],
  ['local', 'Local', 'Alquiler, servicios, internet, arreglos, insumos…'],
  ['admin', 'Administración', 'Monotributo, contador, comisiones'],
  ['regalias', 'Regalías', 'Regalías de los hermanos del mes'],
]

export default function CostosSobreVentas({ ventas = [] }) {
  const cfg = LOCAL.costosSobreVentas
  const [pagos, setPagos] = useState(null)
  const [error, setError] = useState('')
  const [abierto, setAbierto] = useState(() => { try { return localStorage.getItem('tb_costos_abierto') === '1' } catch { return false } })
  useEffect(() => { if (cfg) getPagos().then(setPagos).catch(e => setError(e.message)) }, [cfg])
  const mesActual = useMemo(() => { const [, m, a] = new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }).split('/'); return `${a}-${String(m).padStart(2, '0')}` }, [])
  const desdeCompleto = mesDeFecha(LOCAL.pagosCompletosDesde)
  const filas = useMemo(() => pagos ? costosSobreVentas({ ventas, pagos, socios: cfg?.socios || [], hastaMes: mesActual }).slice(-13) : [], [pagos, ventas, cfg, mesActual])
  if (!cfg) return null
  const alternar = () => setAbierto(v => { try { localStorage.setItem('tb_costos_abierto', v ? '0' : '1') } catch {} return !v })
  // Para los resúmenes: meses cerrados con los gastos completos (desde LOCAL.pagosCompletosDesde) y con
  // sueldos ya cargados (se cargan a mes vencido: el último mes puede no tenerlos todavía)
  const cerrados = filas.filter(f => f.mes < mesActual && (!desdeCompleto || f.mes >= desdeCompleto) && f.empleadas > 0)
  const ult = cerrados[cerrados.length - 1]
  const ult12 = cerrados.slice(-12)
  const suma = k => ult12.reduce((s, f) => s + f[k], 0)
  const venta12 = suma('venta')

  return (
    <div style={S.card}>
      <button style={S.barra} onClick={alternar} aria-expanded={abierto}>
        <span style={S.titulo}>Costos sobre ventas</span>
        {ult && <span style={{ ...S.barraNum, color: colorEmp(ult.pctEmpleadas) }}>{pct(ult.pctEmpleadas)}</span>}
        {ult && <span style={S.barraSub}>empleadas en {nombreMes(ult.mes)}</span>}
        <span style={S.toggle}>{abierto ? 'Ocultar ▴' : 'Detalle ▾'}</span>
      </button>
      {abierto && (<>
        <div style={S.hint}>Solo lo ven los Admin. Gastos de Pagos según el mes al que corresponden, sobre lo vendido ese mes. No incluye la mercadería ni los costos de cobro (están en Rentabilidad).</div>
        {error && <div style={S.error}>⚠ No se pudieron leer los gastos: {error}</div>}
        {!pagos && !error && <div style={S.hint}>Leyendo los gastos…</div>}
        {pagos && !filas.length && <div style={S.hint}>Todavía no hay gastos con etiqueta y mes cargados en Pagos.</div>}
        {ult && (
          <div style={S.kpis}>
            <Kpi t={`Empleadas · ${nombreMes(ult.mes)}`} v={pct(ult.pctEmpleadas)} s={`${$M(ult.empleadas)} de ${$M(ult.venta)} vendidos`} c={colorEmp(ult.pctEmpleadas)} />
            <Kpi t={`Todo el personal · ${nombreMes(ult.mes)}`} v={pct(ult.pctPersonal)} s="empleadas + sueldos de los dueños" />
            <Kpi t={`Gastos fijos y del local · ${nombreMes(ult.mes)}`} v={pct(ult.pctGastos)} s={`${$M(ult.gastos)} sin contar regalías`} />
            {ult12.length >= 2 && <Kpi t={`Promedio ${ult12.length} meses`} v={pct(suma('empleadas') / venta12)} s={`empleadas · gastos ${pct(suma('gastos') / venta12)} · regalías ${pct(suma('regalias') / venta12)}`} c={colorEmp(suma('empleadas') / venta12)} />}
          </div>
        )}
        {filas.length > 0 && (
          <div style={S.tablaWrap}>
            <table style={S.tabla}>
              <thead><tr>
                <th style={{ ...S.th, textAlign: 'left' }}>Mes</th><th style={S.th}>Venta</th>
                {COLS.map(([k, t, ayuda]) => <th key={k} style={S.th} title={ayuda}>{t}</th>)}
                <th style={S.th}>Total sin regalías</th>
              </tr></thead>
              <tbody>
                {filas.map(f => {
                  const incompleto = desdeCompleto && f.mes < desdeCompleto
                  return (
                    <tr key={f.mes} style={{ opacity: incompleto ? 0.6 : 1 }}>
                      <td style={{ ...S.td, textAlign: 'left', fontWeight: 700 }}>{nombreMes(f.mes)}{f.mes === mesActual && <div style={S.chico}>en curso</div>}{incompleto && <div style={S.chico}>gastos incompletos</div>}</td>
                      <td style={S.td}>{$M(f.venta)}</td>
                      {COLS.map(([k]) => (
                        <td key={k} style={S.td}>
                          <div style={{ fontWeight: 700, color: k === 'empleadas' ? colorEmp(f.pctEmpleadas) : 'var(--text)' }}>{pct(f[k] / f.venta)}</div>
                          <div style={S.chico}>{$M(f[k])}</div>
                        </td>
                      ))}
                      <td style={S.td}><div style={{ fontWeight: 800 }}>{pct(f.pctGastos)}</div><div style={S.chico}>{$M(f.gastos)}</div></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <div style={S.hint}>Empleadas: verde hasta 13 % de la venta, amarillo hasta 15 %, rojo más. En los meses flojos sube solo porque se vende menos: miralo junto con el promedio.{desdeCompleto ? ` Los gastos están completos desde ${nombreMes(desdeCompleto)}.` : ''}</div>
      </>)}
    </div>
  )
}

function Kpi({ t, v, s, c }) {
  return (
    <div style={S.kpi}>
      <div style={S.kpiT}>{t}</div>
      <div style={{ ...S.kpiV, color: c || 'var(--text)' }}>{v}</div>
      <div style={S.chico}>{s}</div>
    </div>
  )
}

const BC = 'Barlow Condensed, sans-serif', B = 'Barlow, sans-serif'
const S = {
  card: { margin: '0 20px 16px', background: 'var(--surface)', borderRadius: 14, border: '1.5px solid var(--accent)', padding: 16 },
  barra: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 14px', width: '100%', background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', color: 'inherit', minHeight: 44 },
  titulo: { fontFamily: BC, fontWeight: 800, fontSize: 18, color: 'var(--accent-text)', letterSpacing: 1, textTransform: 'uppercase' },
  barraNum: { fontFamily: BC, fontWeight: 800, fontSize: 28, lineHeight: 1 },
  barraSub: { fontFamily: BC, fontWeight: 700, fontSize: 14, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: 1 },
  toggle: { marginLeft: 'auto', fontFamily: B, fontSize: 13, color: 'var(--muted)' },
  hint: { fontFamily: B, fontSize: 12, color: 'var(--muted)', lineHeight: 1.45, margin: '6px 0 8px' },
  error: { fontFamily: B, fontSize: 14, color: '#ef4444', margin: '6px 0' },
  kpis: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, margin: '6px 0 12px' },
  kpi: { background: 'var(--surface2)', borderRadius: 10, padding: '10px 12px' },
  kpiT: { fontFamily: BC, fontWeight: 700, fontSize: 13, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: 1 },
  kpiV: { fontFamily: BC, fontWeight: 800, fontSize: 28, lineHeight: 1.1 },
  tablaWrap: { overflowX: 'auto', WebkitOverflowScrolling: 'touch' },
  tabla: { width: '100%', minWidth: 720, borderCollapse: 'collapse' },
  th: { fontFamily: BC, fontWeight: 700, fontSize: 12, color: 'var(--muted)', letterSpacing: 1, textTransform: 'uppercase', padding: 8, borderBottom: '1.5px solid var(--border)', textAlign: 'right', verticalAlign: 'bottom' },
  td: { fontFamily: B, fontSize: 14, color: 'var(--text)', padding: 8, borderBottom: '1px solid var(--border)', textAlign: 'right', whiteSpace: 'nowrap', verticalAlign: 'top' },
  chico: { fontFamily: B, fontSize: 11, color: 'var(--muted)', fontWeight: 400, marginTop: 2 },
}
