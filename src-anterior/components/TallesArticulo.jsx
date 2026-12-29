// src/components/TallesArticulo.jsx
// (Solo Admin, desde el detalle de un artículo en Arts.) Separar un modelo por talle, contar cuántas
// hay de cada talle e imprimir las etiquetas con QR para abrochar a cada prenda.
// - Cada talle es un artículo nuevo (TB01143-L) con el precio, el costo, la foto y el grupo del modelo.
// - Contar acá pone el stock de cada talle; si el modelo tenía stock sin talle, pasa a 0 ("Pasado a talles").
// - Las etiquetas salen en hojas A4 de 25 (ver src/lib/etiquetasTalle.js).
import { useEffect, useMemo, useState } from 'react'
import { crearTalles, contarTalles } from '../api/sheets.js'
import { CURVAS, TALLES_SUELTOS, variantesPorPadre, talleDe, idVariante, ordenarTalles } from '../lib/talles.js'
import { imprimirEtiquetas } from '../lib/etiquetasTalle.js'
import { LOCAL } from '../config/local.js'

const G = LOCAL.barraGrande ? 1.2 : 1
const px = n => Math.round(n * G)

// sinConteo: abierto desde Pagos (cargando mercadería): no se puede contar acá, para que lo que llega no se cuente dos veces
export default function TallesArticulo({ padre, articulos = [], stockMap = {}, empleado = '', onCerrar, onListo, sinConteo = false }) {
  const existentes = useMemo(() => variantesPorPadre(articulos)[padre.id] || [], [articulos, padre.id])
  const tallesExist = existentes.map(v => talleDe(v.id))
  const [elegidos, setElegidos] = useState(() => tallesExist)
  const [contadas, setContadas] = useState({})      // talle → texto
  const [etiquetas, setEtiquetas] = useState({})    // talle → texto (vacío = automático)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [hecho, setHecho] = useState('')
  useEffect(() => {
    const esc = e => { if (e.key === 'Escape' && !guardando) onCerrar() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onCerrar, guardando])

  const talles = ordenarTalles([...new Set(elegidos)])
  const nuevos = talles.filter(t => !tallesExist.includes(t))
  const stockPadre = stockMap[padre.id]
  const varDe = t => existentes.find(v => talleDe(v.id) === t)
  const stockDe = t => { const v = varDe(t); return v ? stockMap[v.id] : null }
  const numero = x => x === '' || x == null ? null : Math.max(0, Math.round(Number(x) || 0))
  const cantEtiquetas = t => numero(etiquetas[t]) ?? numero(contadas[t]) ?? Math.max(0, stockDe(t) || 0)
  const totalEtiquetas = talles.filter(t => !nuevos.includes(t)).reduce((s, t) => s + cantEtiquetas(t), 0)
  const hayConteo = talles.some(t => numero(contadas[t]) != null)
  const sumaContadas = talles.reduce((s, t) => s + (numero(contadas[t]) || 0), 0)

  const alternar = t => {
    if (tallesExist.includes(t)) return   // un talle ya creado no se saca desde acá
    setElegidos(e => e.includes(t) ? e.filter(x => x !== t) : [...e, t])
  }

  async function guardar() {
    setGuardando(true); setError(''); setHecho('')
    try {
      const creados = nuevos.length ? await crearTalles(padre, nuevos, empleado) : []
      const todos = [...existentes, ...creados]
      const conteos = talles.filter(t => numero(contadas[t]) != null).map(t => ({ art: todos.find(v => talleDe(v.id) === t), cantidad: numero(contadas[t]) }))
      const r = conteos.length ? await contarTalles(padre, conteos, empleado) : { guardados: 0 }
      const partes = []
      if (creados.length) partes.push(`${creados.length} talles creados (${creados.map(v => talleDe(v.id)).join(', ')})`)
      if (r.guardados) partes.push(`${r.guardados} talles contados`)
      if (r.padreEnCero) partes.push(`las ${r.padreEnCero} u. sin talle pasaron a los talles`)
      setContadas({})
      setHecho(partes.join(' · ') || 'Nada para guardar')
      await onListo?.(partes.join(' · '))
    } catch (e) {
      console.error(e)
      setError(e.message || 'No se pudo guardar. Probá de nuevo.')
    } finally {
      setGuardando(false)
    }
  }

  function imprimir() {
    const items = talles.filter(t => !nuevos.includes(t)).map(t => ({ id: idVariante(padre.id, t), nombre: padre.nombre, cantidad: cantEtiquetas(t) })).filter(i => i.cantidad > 0)
    imprimirEtiquetas(items, `Etiquetas ${padre.id}`)
  }

  return (
    <div style={S.overlay} onClick={() => !guardando && onCerrar()}>
      <div style={S.modal} onClick={e => e.stopPropagation()} role="dialog" aria-label={`Talles de ${padre.nombre}`}>
        <div style={S.header}>
          <div style={{ minWidth: 0 }}>
            <div style={S.id}>{padre.id} · TALLES</div>
            <div style={S.nombre}>{padre.nombre}</div>
          </div>
          <button style={S.cerrar} onClick={onCerrar} disabled={guardando} aria-label="Cerrar">✕</button>
        </div>

        <div style={S.body}>
          <div style={S.ayuda}>
            Cada talle queda como un artículo aparte ({padre.id}-L, {padre.id}-10…) con el precio, el costo y la foto de este modelo.
            En Vender se toca el modelo y se elige el talle; con la etiqueta QR entra directo el talle.
          </div>

          <div style={S.tit}>TALLES</div>
          <div style={S.chips}>
            {CURVAS.map(c => (
              <button key={c.nombre} style={S.curva} onClick={() => setElegidos(e => [...new Set([...e, ...c.talles])])}>+ {c.nombre}</button>
            ))}
          </div>
          <div style={S.chips}>
            {TALLES_SUELTOS.map(t => {
              const on = talles.includes(t), fijo = tallesExist.includes(t)
              return <button key={t} style={{ ...S.chip, ...(on ? S.chipOn : {}), ...(fijo ? { cursor: 'default' } : {}) }} onClick={() => alternar(t)} aria-pressed={on}>{t}</button>
            })}
          </div>

          {talles.length > 0 && (
            <div style={S.tablaWrap}>
              <table style={S.tabla}>
                <thead>
                  <tr><th style={{ ...S.th, textAlign: 'left' }}>Talle</th><th style={S.th}>Stock</th>{!sinConteo && <th style={S.th}>Contadas ahora</th>}<th style={S.th}>Etiquetas</th></tr>
                </thead>
                <tbody>
                  {talles.map(t => {
                    const nuevo = nuevos.includes(t), st = stockDe(t)
                    return (
                      <tr key={t}>
                        <td style={{ ...S.td, textAlign: 'left' }}><b style={S.talle}>{t}</b>{nuevo && <span style={S.nuevo}> nuevo</span>}</td>
                        <td style={S.td}>{nuevo ? '–' : st ?? '…'}</td>
                        {!sinConteo && <td style={S.td}><input style={S.input} inputMode="numeric" value={contadas[t] ?? ''} onChange={e => setContadas(c => ({ ...c, [t]: e.target.value.replace(/\D/g, '') }))} placeholder="–" aria-label={`Contadas talle ${t}`} /></td>}
                        <td style={S.td}>{nuevo
                          ? <span style={S.muted}>al guardar</span>
                          : <input style={S.input} inputMode="numeric" value={etiquetas[t] ?? ''} onChange={e => setEtiquetas(c => ({ ...c, [t]: e.target.value.replace(/\D/g, '') }))} placeholder={String(cantEtiquetas(t))} aria-label={`Etiquetas talle ${t}`} />}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {stockPadre != null && stockPadre !== 0 && (
            <div style={S.aviso}>
              El modelo tiene <b>{stockPadre} u. sin talle</b>. Al guardar un conteo por talle, esas unidades pasan a los talles (el modelo queda en 0, sin anotarse como pérdida).
              {hayConteo && <> Contaste {sumaContadas} en total.</>}
            </div>
          )}
          {sinConteo
            ? <div style={S.ayuda}>Desde Pagos solo se crean los talles: la cantidad de cada uno se carga en el pago. Para contar el stock que ya había en el local, usá 👕 Talles en Arts. o el Conteo.</div>
            : <div style={S.ayuda}>"Contadas ahora" es opcional: dejalo vacío en los talles que no contaste. Las etiquetas salen por defecto una por cada prenda contada (o por el stock).</div>}

          {error && <div style={S.error}>{error}</div>}
          {hecho && <div style={S.ok}>✓ {hecho}</div>}
        </div>

        <div style={S.footer}>
          <button style={S.btnSec} onClick={imprimir} disabled={guardando || totalEtiquetas === 0}>🖨 Imprimir {totalEtiquetas || ''} etiquetas</button>
          <button style={S.btnPri} onClick={guardar} disabled={guardando || (!nuevos.length && !hayConteo)}>{guardando ? 'Guardando…' : nuevos.length ? `Crear ${nuevos.length} talles${hayConteo ? ' y guardar conteo' : ''}` : 'Guardar conteo'}</button>
        </div>
      </div>
    </div>
  )
}

const S = {
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,10,0.75)', zIndex: 320, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 },
  modal: { background: 'var(--surface)', border: '1.5px solid var(--border)', borderRadius: 16, width: '100%', maxWidth: 600, maxHeight: '94vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, padding: '16px 20px', borderBottom: '1px solid var(--border)' },
  id: { fontFamily: 'Barlow Condensed, sans-serif', fontSize: px(14), letterSpacing: 1, color: 'var(--muted)' },
  nombre: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 800, fontSize: px(22), color: 'var(--accent-text)', lineHeight: 1.15 },
  cerrar: { background: 'none', border: 'none', color: 'var(--muted)', fontSize: px(22), cursor: 'pointer', padding: 4 },
  body: { padding: '14px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 },
  tit: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: px(13), letterSpacing: 1, color: 'var(--accent-text)' },
  ayuda: { fontFamily: 'Barlow, sans-serif', fontSize: px(13), color: 'var(--muted)' },
  chips: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  curva: { padding: '6px 10px', background: 'none', border: '1.5px dashed var(--border)', borderRadius: 8, color: 'var(--text)', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: px(14), cursor: 'pointer' },
  chip: { minWidth: 44, padding: '6px 10px', background: 'none', border: '1.5px solid var(--border)', borderRadius: 8, color: 'var(--muted)', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: px(15), cursor: 'pointer' },
  chipOn: { background: 'var(--accent)', borderColor: 'var(--accent)', color: '#000' },
  tablaWrap: { overflowX: 'auto' },
  tabla: { width: '100%', borderCollapse: 'collapse', fontFamily: 'Barlow, sans-serif', fontSize: px(15), color: 'var(--text)' },
  th: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: px(12), letterSpacing: 1, color: 'var(--muted)', textAlign: 'right', padding: '4px 6px', borderBottom: '1px solid var(--border)' },
  td: { textAlign: 'right', padding: '5px 6px', borderBottom: '1px solid var(--border)' },
  talle: { fontFamily: 'Barlow Condensed, sans-serif', fontSize: px(20) },
  nuevo: { fontSize: px(11), color: '#22c55e' },
  muted: { fontSize: px(12), color: 'var(--muted)' },
  input: { width: 72, padding: '6px 8px', textAlign: 'right', background: 'var(--bg)', border: '1.5px solid var(--border)', borderRadius: 8, color: 'var(--text)', fontFamily: 'Barlow, sans-serif', fontSize: 16 },
  aviso: { fontFamily: 'Barlow, sans-serif', fontSize: px(13), color: 'var(--text)', background: 'rgba(245,158,11,0.1)', border: '1px solid #f59e0b', borderRadius: 8, padding: '8px 10px' },
  error: { fontFamily: 'Barlow, sans-serif', fontSize: px(14), color: '#ef4444' },
  ok: { fontFamily: 'Barlow, sans-serif', fontSize: px(14), color: '#22c55e' },
  footer: { display: 'flex', gap: 10, padding: '12px 20px 16px', borderTop: '1px solid var(--border)', flexWrap: 'wrap' },
  btnSec: { flex: 1, minWidth: 160, padding: px(12), background: 'none', border: '1.5px solid var(--border)', borderRadius: 10, color: 'var(--text)', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: px(16), cursor: 'pointer' },
  btnPri: { flex: 1.4, minWidth: 180, padding: px(12), background: 'var(--accent)', border: 'none', borderRadius: 10, color: '#000', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 800, fontSize: px(16), cursor: 'pointer' },
}
