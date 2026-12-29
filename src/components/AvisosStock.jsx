// src/components/AvisosStock.jsx
// Lista de productos por agotarse (amarillo / rojo, como "Alcanza" en Rotación) para los admin.
// Cada uno sigue apareciendo hasta que se elige qué pasa con él (ver src/lib/alertasStock.js).
import { urlLiviana } from '../lib/comprimirImagen.js'
import { Fragment, useState } from 'react'
import { DECISIONES, DIAS_AMARILLO, DIAS_ROJO } from '../lib/alertasStock.js'

const COLOR = { rojo: 'var(--mal)', amarillo: 'var(--aviso)' }
const n0 = n => Math.round(n).toLocaleString('es-AR')
const n1 = n => n.toLocaleString('es-AR', { maximumFractionDigits: 1 })

export default function AvisosStock({ avisos, onDecidir, onCerrar }) {
  const [ocupado, setOcupado] = useState('')       // id del artículo que se está guardando
  const [confirmar, setConfirmar] = useState('')   // id con "No vamos a comprar más" a confirmar
  const [error, setError] = useState('')

  async function decidir(item, decision) {
    setOcupado(item.id); setError('')
    try { await onDecidir(item, decision); setConfirmar('') }
    catch (e) { console.error(e); setError('No se pudo guardar. Probá de nuevo.') }
    finally { setOcupado('') }
  }

  return (
    <div style={S.overlay} onClick={onCerrar}>
      <div style={S.modal} onClick={e => e.stopPropagation()} role="dialog" aria-label="Productos por agotarse">
        <div style={S.head}>
          <div style={S.titulo}>📦 Productos por agotarse</div>
          <button style={S.x} onClick={onCerrar} aria-label="Cerrar">✕</button>
        </div>
        <div style={S.nota}>
          Al ritmo de venta de los últimos 30 a 90 días (como "Alcanza" en Rotación): <b style={{ color: COLOR.rojo }}>rojo</b> si el stock dura menos de {DIAS_ROJO} días,{' '}
          <b style={{ color: COLOR.amarillo }}>amarillo</b> si dura menos de {DIAS_AMARILLO}. Cada uno sigue acá hasta que elijan qué pasa con él, o hasta que entre mercadería y ya no esté corto.
        </div>
        {error && <div style={S.error} role="alert">{error}</div>}
        {!avisos.length && <div style={S.vacio}>No hay productos por agotarse. 👌</div>}
        {avisos.map((it, i) => (<Fragment key={it.id}>
          {(i === 0 || avisos[i - 1].masVendido !== it.masVendido) && avisos.some(a => a.masVendido) && <div style={{ fontWeight:600, fontSize:18, margin:'14px 0 8px' }}>{it.masVendido ? 'De los más vendidos' : 'Los demás'}</div>}
          <div style={{ ...S.item, borderColor: COLOR[it.nivel] }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              {it.foto ? <img src={urlLiviana(it.foto, 300)} alt="" style={S.foto} /> : <div style={S.foto} />}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={S.nombre}>{it.nombre}</div>
                <div style={S.sub}>{it.id} · vende ~{n1(it.porSemana)} por semana</div>
                {it.decisionPrevia && <div style={{ ...S.sub, color: COLOR.rojo }}>Estaba marcado "{DECISIONES[it.decisionPrevia.decision]}" ({it.decisionPrevia.fecha}, {it.decisionPrevia.usuario}) y pasó a rojo.</div>}
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ ...S.dias, color: COLOR[it.nivel] }}>{it.dias < 1 ? (it.stock <= 0 ? 'Sin stock' : '< 1 día') : `${n0(it.dias)} ${Math.round(it.dias) === 1 ? 'día' : 'días'}`}</div>
                <div style={S.sub}>quedan {n0(Math.max(0, it.stock))} u</div>
              </div>
            </div>
            {confirmar === it.id ? (
              <div style={S.confirmar}>
                <span>{it.stock > 0
                  ? <>Se sigue vendiendo hasta terminar {it.stock === 1 ? 'la última unidad' : `las ${n0(it.stock)} unidades que quedan`}; cuando llegue a 0 pasa solo a <b>Inactivo</b>.</>
                  : <>Pasa a <b>Inactivo</b>: deja de aparecer para vender hasta que lo activen o entre mercadería.</>}</span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button style={S.btn} onClick={() => setConfirmar('')} disabled={!!ocupado}>Cancelar</button>
                  <button style={{ ...S.btn, ...S.btnRojo }} onClick={() => decidir(it, 'NO_COMPRAR')} disabled={!!ocupado}>{ocupado === it.id ? 'Guardando…' : 'Sí, no compramos más'}</button>
                </div>
              </div>
            ) : (
              <div style={S.botones}>
                <button style={S.btn} onClick={() => decidir(it, 'PEDIDO')} disabled={!!ocupado}>{ocupado === it.id ? '…' : DECISIONES.PEDIDO}</button>
                <button style={S.btn} onClick={() => decidir(it, 'SIN_PROVEEDOR')} disabled={!!ocupado}>{DECISIONES.SIN_PROVEEDOR}</button>
                <button style={{ ...S.btn, color: COLOR.rojo }} onClick={() => setConfirmar(it.id)} disabled={!!ocupado}>{DECISIONES.NO_COMPRAR}</button>
              </div>
            )}
          </div>
        </Fragment>))}
      </div>
    </div>
  )
}

const BC = 'Barlow Condensed, sans-serif', BA = 'Barlow, sans-serif'
const S = {
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 400, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 },
  modal: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, padding: 16, width: '100%', maxWidth: 620, maxHeight: '90vh', overflowY: 'auto', fontFamily: BA, color: 'var(--text)' },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  titulo: { fontFamily: BC, fontWeight:700, fontSize: 22, color: 'var(--accent-text)' },
  x: { background: 'none', border: 'none', color: 'var(--muted)', fontSize: 20, cursor: 'pointer' },
  nota: { fontSize: 13, color: 'var(--muted)', margin: '6px 0 12px', lineHeight: 1.45 },
  vacio: { padding: 24, textAlign: 'center', color: 'var(--muted)' },
  error: { padding: '8px 10px', borderRadius: 6, background: 'color-mix(in srgb, var(--mal) 12%, transparent)', color: 'var(--mal)', marginBottom: 10 },
  item: { border: '1px solid', borderRadius: 6, padding: 10, marginBottom: 10, background: 'var(--bg)' },
  foto: { width: 48, height: 48, borderRadius: 6, objectFit: 'cover', background: 'var(--surface)', flexShrink: 0 },
  nombre: { fontWeight: 700, fontSize: 15 },
  sub: { fontSize:13, color: 'var(--muted)' },
  dias: { fontFamily: BC, fontWeight:700, fontSize: 20, whiteSpace: 'nowrap' },
  botones: { display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 },
  btn: { flex: '1 1 150px', padding: '8px 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontFamily: BC, fontWeight: 700, fontSize: 15, cursor: 'pointer' },
  btnRojo: { background: 'var(--mal)', borderColor: 'var(--mal)', color:'var(--on-accent)' },
  confirmar: { display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10, fontSize: 13 },
}
