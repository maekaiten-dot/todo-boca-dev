// src/pages/Regalias.jsx
// Plata → "Regalías" (solo Admin, donde LOCAL.regalias): cuánto cobra cada hermano por mes, con cada parte
// de la cuenta explicada, y el fijo que paga Mitad de cuadra actualizado por inflación.
// Las cuentas están en src/lib/regalias.js; la regla (porcentaje y montos), en api/_lib/cierre.js.
import { Esqueleto, clasePagina } from '../tema/tema.jsx'
import { useEffect, useMemo, useState } from 'react'
import { LOCAL } from '../config/local.js'
import { fijoPorInflacion, mesDeDia, sumarMes } from '../lib/regalias.js'
import { leerDatosRegalias, calcularMes, noContarDe, guardarNoContar } from '../lib/datosRegalias.js'
import { conReintentos } from '../lib/datosPlata.js'
import { hoyDia } from '../lib/reposicion.js'

const $ = n => (Math.round(n || 0) < 0 ? '−$' : '$') + Math.abs(Math.round(n || 0)).toLocaleString('es-AR')
const pct = v => `${Number(v).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const nombreMes = k => { const [a, m] = k.split('-'); return `${MESES[m - 1]} ${a}` }
const corto = k => { const [a, m] = k.split('-'); return `${MESES[m - 1].slice(0, 3)} ${a.slice(2)}` }
const mayus = s => s.charAt(0).toUpperCase() + s.slice(1)

const TEXTOS = {
  socios: ['Sueldos de Adrián y Jorge', 'Lo que cobran los dos por las horas trabajadas ese mes. Es un gasto del local, aparte de las regalías.'],
  empleadas: ['Empleadas', 'Sueldos, bonos, horas extra, aguinaldo, y las cargas (931, obra social y sindicato).'],
  alquiler: ['Alquiler', 'El alquiler de ese mes, aunque se pague los primeros días del mes siguiente.'],
  local: ['Gastos del local', 'Luz, agua, gas, internet, servicios del depto de la abuela, arreglos, limpieza, muebles, carteles.'],
  admin: ['Impuestos y administración', 'Monotributo, contador y comisiones.'],
  otros: ['Otros gastos', 'Fletes y gastos sueltos.'],
}

export default function Regalias({ usuario = '' }) {
  const regla = LOCAL.regalias, fijo = regla.fijoMitad
  const mesActual = mesDeDia(hoyDia())
  const [datos, setDatos] = useState(null)
  const [indices, setIndices] = useState(null)   // null: leyendo · false: no se pudo
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const anterior = sumarMes(mesActual, -1)
  const [mes, setMes] = useState(anterior >= regla.desde ? anterior : regla.desde)
  const [abierto, setAbierto] = useState(null)

  async function cargar() {
    setCargando(true); setError('')
    fetch('/api/indices').then(r => r.ok ? r.json() : Promise.reject(new Error(r.status))).then(j => setIndices(j?.inflacion && Object.keys(j.inflacion).length ? j.inflacion : false)).catch(() => setIndices(false))
    try { setDatos(await conReintentos(() => leerDatosRegalias())) }
    catch (e) { console.error(e); setError(`No se pudo cargar. Probá de nuevo. (${e?.message || e})`) }
    finally { setCargando(false) }
  }
  useEffect(() => { cargar() }, [])

  // Todos los meses con la regla nueva, hasta el que está en curso
  const meses = useMemo(() => {
    if (!datos) return []
    const out = []
    for (let k = regla.desde; k <= mesActual; k = sumarMes(k)) out.push(calcularMes(datos, k))
    return out
  }, [datos, mesActual, regla])
  const r = meses.find(x => x.mes === mes)

  // Fijo de Mitad de cuadra: desde el primer pago hasta 3 meses después del mes en curso
  const fijos = useMemo(() => fijoPorInflacion({ inflacion: indices || {}, fijo, hasta: sumarMes(mesActual, 2) }), [indices, fijo, mesActual])
  const fijoDe = k => fijos.find(f => f.mes === k)
  const f = fijoDe(mes)
  const sinIpc = !indices   // sin el dato de inflación solo se sabe el primer pago
  const montoFijo = x => !x ? null : sinIpc && x.mes !== fijo.desde ? null : x.monto

  async function alternarNoContar(etiqueta) {
    setGuardando(true); setError('')
    try {
      const antes = noContarDe(datos.config, mes)
      await guardarNoContar(mes, antes.includes(etiqueta) ? antes.filter(x => x !== etiqueta) : [...antes, etiqueta], usuario)
      setDatos(await leerDatosRegalias())
    } catch (e) { setError(`No se pudo guardar. (${e?.message || e})`) }
    finally { setGuardando(false) }
  }

  if (!datos) return <div style={S.page}>{error ? <><div style={S.error}>⚠ {error}</div><button style={S.btn} onClick={cargar}>Reintentar</button></> : <Esqueleto titulo="Regalías" tipo="tarjetas" />}</div>

  const linea = (k, t, v, ayuda, items) => (
    <div key={k} style={S.linea}>
      <div style={S.lineaTop}><span>{t}</span><b style={{ whiteSpace: 'nowrap' }}>{v}</b></div>
      <div style={S.ayuda}>{ayuda}{items?.length > 0 && <> <button style={S.link} aria-expanded={abierto === k} onClick={() => setAbierto(a => a === k ? null : k)}>{abierto === k ? 'Ocultar detalle' : 'Ver detalle'}</button></>}</div>
      {abierto === k && items.map(i => (
        <div key={i.etiqueta} style={{ ...S.item, ...(i.noContar ? { textDecoration: 'line-through', opacity: 0.6 } : {}) }}>
          <span>{i.etiqueta}{i.estimado && !i.noContar && <span style={S.est}> estimado</span>}</span><span>{$(i.monto)}</span>
        </div>
      ))}
    </div>
  )
  const estimados = r ? Object.values(r.gastos).flatMap(b => b.items).filter(i => i.estimado) : []
  const faltaPagar = r ? r.total - r.pagado : 0
  const conFijo = montoFijo(f)

  return (
    <div style={S.page}>
      <div className={clasePagina(cargando)} style={S.wrap}>
        <div style={S.cab}>
          <button style={S.flecha} disabled={mes <= regla.desde} onClick={() => setMes(sumarMes(mes, -1))} aria-label="Mes anterior">‹</button>
          <div style={S.mesTit}>Regalías de {nombreMes(mes)}</div>
          <button style={S.flecha} disabled={mes >= mesActual} onClick={() => setMes(sumarMes(mes))} aria-label="Mes siguiente">›</button>
          <button style={S.btn} onClick={cargar} disabled={cargando} aria-label="Actualizar"><span className="giro">↻</span></button>
        </div>
        {error && <div style={S.error}>⚠ {error}</div>}

        {r && (<>
          <div style={S.card}>
            <div style={S.sub}>{r.enCurso ? 'Con lo vendido hasta hoy, cada hermano cobraría' : 'Cada hermano cobra'}</div>
            <div style={S.grande}>{$(r.porHermano)}</div>
            <div style={S.txt}>Los {regla.hermanos} juntos: <b>{$(r.total)}</b>. Se paga en {nombreMes(r.mesPago)}.</div>
            {r.pagado > 0 && <div style={S.txt}>En Pagos figuran {$(r.pagado)} pagados. {faltaPagar > regla.hermanos ? <b>Falta pagar {$(faltaPagar)}.</b> : faltaPagar < -regla.hermanos ? <b>Se pagaron {$(-faltaPagar)} de más que esta cuenta.</b> : 'Está al día.'}</div>}
            {r.enCurso && <div style={S.aviso}>El mes no terminó: ya están restados los gastos del mes entero (los que faltan cargar, estimados con el último mes), pero solo las ventas hasta hoy. El número sube con cada venta.</div>}
            {!r.enCurso && r.faltan.length > 0 && <div style={S.aviso}>Número provisorio: falta cargar en Pagos {r.faltan.join(', ')}. Por ahora se usa un monto estimado.</div>}
          </div>

          <div style={S.card}>
            <div style={S.tit}>Cómo sale la cuenta</div>
            {linea('venta', 'Ventas del mes', $(r.venta), 'Todo lo que se cobró en el mes, con los descuentos ya aplicados y sin las ventas anuladas.')}
            {linea('costo', '− Mercadería vendida', $(r.costo), <>Lo que costó la mercadería <b>que se vendió</b> ese mes, no la que se compró. Lo que se compró y sigue en el local se descuenta recién cuando se vende.{r.ventaSinCosto > 0 && ` Hay ${$(r.ventaSinCosto)} vendidos sin costo cargado: se les puso el costo promedio del mes.`}</>)}
            {linea('cobro', '− Costo de cobro', $(r.cobro), 'Lo que se quedan los posnets y el QR: comisiones, IVA e Ingresos Brutos.')}
            {Object.entries(TEXTOS).map(([k, [t, ayuda]]) => r.gastos[k].items.length > 0 && linea(k, `− ${t}`, $(r.gastos[k].total), ayuda, r.gastos[k].items))}
            <div style={S.total}><span>= Resultado del mes</span><span style={{ color: r.resultado >= 0 ? 'var(--success)' : 'var(--mal)' }}>{$(r.resultado)}</span></div>
            <div style={S.ayuda}>Lo que deja el local después de pagar todo, antes de las regalías.</div>
            {r.resultado > 0 ? (<>
              <div style={S.lineaTop}><span>{pct(regla.pct)} para los hermanos</span><b>{$(r.total)}</b></div>
              <div style={S.lineaTop}><span>÷ {regla.hermanos} = cada hermano</span><b>{$(r.porHermano)}</b></div>
              <div style={S.lineaTop}><span>{pct(100 - regla.pct)} queda en el local</span><b>{$(r.quedaLocal)}</b></div>
            </>) : <div style={S.txt}>El mes dio pérdida, así que <b>no hay regalías</b>. La pérdida la absorbe el local y no se descuenta de los meses siguientes.</div>}
            {r.tarjeta > 0 && <div style={S.ayuda}>El reintegro de la tarjeta a Adrián ({$(r.tarjeta)}) no se resta: son gastos que ya están cargados por separado.</div>}
          </div>

          {!r.enCurso && estimados.length > 0 && (
            <div style={S.card}>
              <div style={S.tit}>Gastos estimados</div>
              <div style={S.ayuda}>No están cargados en Pagos para {nombreMes(mes)}. Al cargarlos, el número se corrige solo. Si ese mes no hubo ese gasto, tocá "No hubo".</div>
              {estimados.map(i => (
                <div key={i.etiqueta} style={S.estFila}>
                  <span style={{ flex: 1, minWidth: 150 }}>{i.etiqueta}<br /><span style={S.chico}>{i.noContar ? 'No se cuenta este mes' : `${$(i.monto)} · ${i.mitadSueldo ? 'la mitad del sueldo' : `lo de ${nombreMes(i.deMes)}`}`}</span></span>
                  <button style={S.btn} disabled={guardando} onClick={() => alternarNoContar(i.etiqueta)}>{i.noContar ? 'Volver a contar' : 'No hubo'}</button>
                </div>
              ))}
            </div>
          )}
        </>)}

        <div style={S.card}>
          <div style={S.tit}>Fijo de Mitad de cuadra</div>
          {conFijo != null && <>
            <div style={S.sub}>{mayus(nombreMes(f.mesPago))}: por las regalías de {nombreMes(mes)}, Mitad de cuadra paga{f.estimado ? ' (estimado)' : ''}</div>
            <div style={S.grande}>{$(conFijo * fijo.hermanos)}</div>
            <div style={S.txt}>{$(conFijo)} a cada uno de {fijo.hermanos} hermanos, aparte de lo que cobran de la Esquina.</div>
          </>}
          {indices === null && <div style={S.muted}>Leyendo la inflación…</div>}
          {indices === false && <div style={S.aviso}>No se pudo leer la inflación del INDEC, así que solo se ve el primer pago. Tocá ↻ para probar de nuevo.</div>}
          {indices && (
            <div style={S.tablaWrap}><table style={S.tabla} aria-label="Fijo de Mitad de cuadra por mes">
              <thead><tr><th style={S.thI}>Se paga en</th><th style={S.thI}>Regalías de</th><th style={S.th}>Inflación</th><th style={S.th}>Cada hermano</th><th style={S.th}>Los {fijo.hermanos}</th></tr></thead>
              <tbody>{fijos.map(x => (
                <tr key={x.mes} style={{ ...(x.mes === mes ? { background: 'var(--surface2)' } : {}), ...(x.estimado ? { color: 'var(--muted)' } : {}) }}>
                  <td style={S.tdI}>{corto(x.mesPago)}{x.estimado && <div style={S.chico}>estimado</div>}</td>
                  <td style={S.tdI}>{corto(x.mes)}</td>
                  <td style={S.td}>{x.mesIpc ? <>{pct(x.ipc)}<div style={S.chico}>{corto(x.mesIpc)}</div></> : 'arranca'}</td>
                  <td style={{ ...S.td, fontWeight: 700 }}>{$(x.monto)}</td>
                  <td style={S.td}>{$(x.monto * fijo.hermanos)}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          <div style={S.ayuda}>Arranca en {$(fijo.monto)} por hermano con el pago de {nombreMes(sumarMes(fijo.desde))}. Cada mes sube lo que subió el IPC del INDEC, con el último dato publicado: el pago de enero usa la inflación de noviembre, que sale a mediados de diciembre. Se redondea a {$(fijo.redondeo)}, pero el aumento se acumula sobre el número exacto. Los meses estimados usan la última inflación conocida y se corrigen solos cuando sale el dato.</div>
        </div>

        {r && conFijo != null && (
          <div style={S.card}>
            <div style={S.tit}>Cuánto cobra cada uno por {nombreMes(mes)}</div>
            <div style={S.lineaTop}><span>{fijo.hermanos} hermanos: Esquina + Mitad de cuadra</span><b>{$(r.porHermano + conFijo)}</b></div>
            <div style={S.ayuda}>{$(r.porHermano)} de la Esquina + {$(conFijo)} de Mitad de cuadra</div>
            <div style={S.lineaTop}><span>Los otros {regla.hermanos - fijo.hermanos}: solo Esquina</span><b>{$(r.porHermano)}</b></div>
          </div>
        )}

        <div style={S.card}>
          <div style={S.tit}>Mes a mes</div>
          <div style={S.tablaWrap}><table style={S.tabla} aria-label="Regalías mes a mes">
            <thead><tr><th style={S.thI}>Mes</th><th style={S.th}>Ventas</th><th style={S.th}>Resultado</th><th style={S.th}>Cada hermano</th><th style={S.th}>Los {regla.hermanos}</th><th style={S.th}>Queda al local</th></tr></thead>
            <tbody>{[...meses].reverse().map(x => (
              <tr key={x.mes} style={x.mes === mes ? { background: 'var(--surface2)' } : undefined}>
                <td style={S.tdI}><button style={S.link} onClick={() => setMes(x.mes)}>{corto(x.mes)}</button>{(x.enCurso || x.faltan.length > 0) && <div style={S.chico}>{x.enCurso ? 'en curso' : 'provisorio'}</div>}</td>
                <td style={S.td}>{$(x.venta)}</td><td style={{ ...S.td, color: x.resultado < 0 ? 'var(--mal)' : 'inherit' }}>{$(x.resultado)}</td>
                <td style={{ ...S.td, fontWeight: 700 }}>{$(x.porHermano)}</td><td style={S.td}>{$(x.total)}</td><td style={S.td}>{$(x.quedaLocal)}</td>
              </tr>
            ))}</tbody>
          </table></div>
          <div style={S.ayuda}>Esta regla vale desde las regalías de {nombreMes(regla.desde)}. Si se corrige un gasto o un costo de un mes viejo, su número también cambia. Lo ven solo los Admin.</div>
        </div>
      </div>
    </div>
  )
}

const BC = 'Barlow Condensed, sans-serif', BA = 'Barlow, sans-serif'
const TH = { fontFamily: BC, fontWeight: 700, fontSize: 13, color: 'var(--muted)', padding: 8, borderBottom: '1px solid var(--border)', textAlign: 'right', verticalAlign: 'bottom' }
const TD = { fontSize: 14, padding: 8, borderBottom: '1px solid var(--border)', textAlign: 'right', whiteSpace: 'nowrap', verticalAlign: 'top' }
const S = {
  page: { flex: 1, overflowY: 'auto', padding: 16, fontFamily: BA, color: 'var(--text)' },
  wrap: { maxWidth: 760, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 },
  cab: { flexWrap:'wrap', rowGap:10, columnGap:10, display: 'flex', alignItems: 'center', gap: 8 },
  mesTit: { flex: 1, textAlign: 'center', fontFamily: BC, fontWeight:700, fontSize: 22, lineHeight: 1.1 },
  flecha: { width: 44, height: 44, flexShrink: 0, borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontSize: 22, cursor: 'pointer' },
  btn: { minHeight: 44, padding: '0 14px', borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: BC, fontWeight: 700, fontSize: 16, cursor: 'pointer', flexShrink: 0 },
  card: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: 16 },
  tit: { fontFamily: BC, fontWeight:700, fontSize: 20, color: 'var(--accent-text)', marginBottom: 6 },
  sub: { fontSize: 15 },
  grande: { fontFamily: BC, fontWeight:700, fontSize: 44, lineHeight: 1.1, color: 'var(--accent-text)' },
  txt: { fontSize: 15, lineHeight: 1.45, marginTop: 4 },
  linea: { padding: '8px 0', borderBottom: '1px solid var(--border)' },
  lineaTop: { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 16, padding: '3px 0' },
  ayuda: { fontSize: 13, color: 'var(--muted)', lineHeight: 1.45, marginTop: 2 },
  item: { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 14, padding: '4px 0 0 14px' },
  est: { color: 'var(--aviso)', fontSize:13 },
  estFila: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid var(--border)', fontSize: 15 },
  total: { display: 'flex', justifyContent: 'space-between', gap: 12, marginTop: 10, fontFamily: BC, fontWeight:700, fontSize: 22 },
  link: { background: 'none', border: 'none', padding: '4px 0', color: 'var(--accent-text)', fontFamily: BA, fontSize: 'inherit', textDecoration: 'underline', cursor: 'pointer' },
  aviso: { marginTop: 8, fontSize: 14, lineHeight: 1.45, color: 'var(--aviso)' },
  error: { color: 'var(--mal)', fontSize: 15, marginBottom: 8 },
  muted: { color: 'var(--muted)', fontSize: 15 },
  chico: { fontSize:13, color: 'var(--muted)', fontWeight: 400 },
  tablaWrap: { overflowX: 'auto', margin: '8px 0' },
  tabla: { width: '100%', borderCollapse: 'collapse' },
  th: TH, thI: { ...TH, textAlign: 'left' }, td: TD, tdI: { ...TD, textAlign: 'left' },
}
