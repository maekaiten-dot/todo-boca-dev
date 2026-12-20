// src/components/MetaAnual.jsx
// Estadísticas → "Meta del año" (Admin y Supervisor): cuánto se vendió contra la meta (año anterior +
// LOCAL.metaVentas.crecimiento), todo en pesos de hoy con la inflación del INDEC. El mes en curso se
// compara contra los mismos días del año anterior. La cuenta está en src/lib/indicadores.js.
import { useEffect, useMemo, useState } from 'react'
import { LOCAL } from '../config/local.js'
import { metaVentas } from '../lib/indicadores.js'
import { factoresInflacion } from './IndiceEficiencia.jsx'

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
const $M = n => n >= 1e6 ? `$${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M` : `$${Math.round(n).toLocaleString('es-AR')}`
const pct = v => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`
const VERDE = '#22c55e', AMARILLO = '#eab308', ROJO = '#ef4444'
// Semáforo: en meta o arriba verde; hasta 5 % abajo amarillo; más rojo
const color = v => v == null ? 'var(--muted)' : v >= 0 ? VERDE : v >= -0.05 ? AMARILLO : ROJO

export default function MetaAnual({ ventas = [] }) {
  const cfg = LOCAL.metaVentas
  const [indices, setIndices] = useState(null)
  const [abierto, setAbierto] = useState(() => { try { return localStorage.getItem('tb_meta_abierta') !== '0' } catch { return true } })
  useEffect(() => { fetch('/api/indices').then(r => r.ok ? r.json() : null).then(setIndices).catch(() => setIndices(null)) }, [])
  const aHoy = useMemo(() => factoresInflacion(indices), [indices])
  const hoyAnio = Number(new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }).split('/')[2])
  const anio = Math.max(hoyAnio, cfg?.desde || hoyAnio)
  const r = useMemo(() => cfg && ventas.length ? metaVentas({ ventas, aHoy, crecimiento: cfg.crecimiento, anio }) : null, [ventas, aHoy, cfg, anio])
  if (!cfg || !r) return null
  const alternar = () => setAbierto(v => { try { localStorage.setItem('tb_meta_abierta', v ? '0' : '1') } catch {} return !v })
  const enCurso = r.filas.find(x => x.estado === 'curso')
  const max = Math.max(...r.filas.map(x => Math.max(x.meta, x.real || 0)), 1)
  const crec = `${Math.round(cfg.crecimiento * 100)} %`

  return (
    <div style={S.card}>
      <button style={S.barra} onClick={alternar} aria-expanded={abierto}>
        <span style={S.titulo}>Meta {r.anio}</span>
        {r.empezo
          ? <span style={{ ...S.barraNum, color: color(r.avanceAcum) }}>{r.avanceAcum == null ? '–' : pct(r.avanceAcum)}</span>
          : <span style={S.barraSub}>arranca en enero</span>}
        <span style={S.barraSub}>vender {crec} más que {r.anio - 1}</span>
        <span style={S.toggle}>{abierto ? 'Ocultar ▴' : 'Detalle ▾'}</span>
      </button>
      {abierto && (<>
        <div style={S.hint}>
          Meta de cada mes = lo vendido el mismo mes de {r.anio - 1} + {crec}. Todo en pesos de hoy (inflación del INDEC{indices?.ultimoIpc ? ` hasta ${MESES[Number(indices.ultimoIpc.split('-')[1]) - 1].toLowerCase()} ${indices.ultimoIpc.split('-')[0]}` : ''}), así se compara crecimiento real.
          {!indices && ' Sin datos de inflación por ahora: se compara en pesos de cada mes.'}
        </div>

        {r.empezo ? (
          <div style={S.kpis}>
            <Kpi t={`Acumulado ${r.anio}`} v={$M(r.realAcum)} s={`meta ${$M(r.metaAcum)}`} c={color(r.avanceAcum)} d={r.avanceAcum} />
            {enCurso && <Kpi t={`${MESES[r.mesHoy - 1]} hasta el día ${r.diaHoy}`} v={$M(enCurso.realAHoy)} s={`meta a hoy ${$M(enCurso.metaAHoy)}`} c={color(enCurso.avance)} d={enCurso.avance} />}
            <Kpi t={`Meta de todo ${r.anio}`} v={$M(r.metaAnual)} s={`falta vender ${$M(Math.max(0, r.metaAnual - r.realAcum))}`} />
          </div>
        ) : (
          <div style={S.aviso}>La meta arranca en enero {r.anio}. Estas son las metas de cada mes, con lo vendido en {r.anio - 1} + {crec}.
            {' '}Meta del año: <b>{$M(r.metaAnual)}</b> (en pesos de hoy).</div>
        )}

        <div style={S.lista} role="list">
          {r.filas.map((x, i) => {
            const d = x.avance
            const real = x.estado === 'curso' ? x.realAHoy : x.real
            const metaVis = x.estado === 'curso' ? x.metaAHoy : x.meta
            return (
              <div key={x.mes} role="listitem" style={{ ...S.fila, opacity: x.estado === 'futuro' && r.empezo ? 0.55 : 1 }}>
                <div style={S.mes}>{MESES[i]}{x.estado === 'curso' && <div style={S.chico}>al día {r.diaHoy}</div>}</div>
                <div style={S.barras}>
                  <div style={S.pista}>
                    <div style={{ ...S.metaBar, width: `${(metaVis || 0) / max * 100}%` }} />
                    {real != null && <div style={{ ...S.realBar, width: `${real / max * 100}%`, background: color(d) }} />}
                  </div>
                  <div style={S.chico}>{real != null ? `${$M(real)} de ${$M(metaVis)}` : x.baseIncompleta ? `meta ${$M(x.meta)} hasta ahora (${MESES[i].toLowerCase()} ${r.anio - 1} todavía no cerró)` : `meta ${$M(x.meta)}`}</div>
                </div>
                <div style={{ ...S.chip, color: color(d), borderColor: color(d) }}>{d == null ? (x.estado === 'futuro' ? '' : '–') : pct(d)}</div>
              </div>
            )
          })}
        </div>
        <div style={S.hint}>Verde: en meta o arriba · amarillo: hasta 5 % abajo · rojo: más de 5 % abajo. Si un mes cierra en rojo, conviene activar una promoción el mes siguiente.</div>
      </>)}
    </div>
  )
}

function Kpi({ t, v, s, c, d }) {
  return (
    <div style={S.kpi}>
      <div style={S.kpiT}>{t}</div>
      <div style={S.kpiV}>{v}</div>
      <div style={S.chico}>{s}</div>
      {d != null && <div style={{ ...S.kpiD, color: c }}>{pct(d)} contra la meta</div>}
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
  aviso: { fontFamily: B, fontSize: 14, color: 'var(--text)', background: 'var(--surface2)', borderRadius: 10, padding: '10px 12px', margin: '6px 0 10px', lineHeight: 1.45 },
  kpis: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, margin: '6px 0 12px' },
  kpi: { background: 'var(--surface2)', borderRadius: 10, padding: '10px 12px' },
  kpiT: { fontFamily: BC, fontWeight: 700, fontSize: 13, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: 1 },
  kpiV: { fontFamily: BC, fontWeight: 800, fontSize: 28, color: 'var(--text)', lineHeight: 1.1 },
  kpiD: { fontFamily: B, fontWeight: 700, fontSize: 14, marginTop: 2 },
  lista: { display: 'flex', flexDirection: 'column', gap: 8 },
  fila: { display: 'grid', gridTemplateColumns: '96px 1fr 74px', gap: 10, alignItems: 'center' },
  mes: { fontFamily: BC, fontWeight: 700, fontSize: 16, color: 'var(--text)' },
  barras: { minWidth: 0 },
  pista: { position: 'relative', height: 18, borderRadius: 5, background: 'var(--surface2)', overflow: 'hidden' },
  metaBar: { position: 'absolute', left: 0, top: 0, bottom: 0, border: '2px dashed var(--muted)', borderRadius: 5, boxSizing: 'border-box' },
  realBar: { position: 'absolute', left: 0, top: 4, bottom: 4, borderRadius: 3, opacity: 0.9 },
  chip: { fontFamily: B, fontWeight: 800, fontSize: 14, textAlign: 'right' },
  chico: { fontFamily: B, fontSize: 12, color: 'var(--muted)', marginTop: 2 },
}
