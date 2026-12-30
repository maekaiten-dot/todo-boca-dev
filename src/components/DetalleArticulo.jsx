// src/components/DetalleArticulo.jsx
// Al tocar un artículo en Arts.: todo lo que se ve en "Editar artículo", pero solo para mirar.
// Las empleadas ven foto, precio, stock, tipo, grupo e info; costo, margen, códigos de proveedor y el
// desglose del stock son solo para Admin. Desde acá un Admin puede pasar a Editar.
import FotoArticulo from './FotoArticulo.jsx'
import { urlLiviana } from '../lib/comprimirImagen.js'
import { useEffect, useMemo, useState } from 'react'
import { parseMonto as numArs } from '../lib/montos.js'
import { getHistoricoVentas, codigosDeArticulo, esCostoEstimado } from '../api/sheets.js'
import { NOMBRE_TIPO, cortesDePrecio, tipoAutomatico } from '../lib/tiposProducto.js'
import { LOCAL } from '../config/local.js'
import { variantesPorPadre, esVariante, padreDe, talleDe } from '../lib/talles.js'

const fmt$ = n => '$' + Math.round(n || 0).toLocaleString('es-AR')
const G = LOCAL.barraGrande ? 1.2 : 1   // Mitad de cuadra: letra más grande
const px = n => Math.round(n * G)
const MAX_GRUPO = 8   // modelos del grupo que se ven sin tocar "Ver los que faltan"

export default function DetalleArticulo({ art, articulos = [], stockMap = {}, stockContado = {}, esAdmin = false, puedeEditar = false, onCerrar, onEditar, onDesglose, onTalles }) {
  const [fotoMal, setFotoMal] = useState(false)
  const [verTodoGrupo, setVerTodoGrupo] = useState(false)
  // Tipo de producto automático (mismas cuentas que en Editar; las ventas ya están en memoria)
  const [ventas, setVentas] = useState([])
  useEffect(() => { getHistoricoVentas({ unificar: true }).then(setVentas).catch(() => {}) }, [])
  const cortes = useMemo(() => cortesDePrecio(articulos, ventas), [articulos, ventas])
  useEffect(() => {
    const esc = e => { if (e.key === 'Escape' && document.querySelectorAll('[role="dialog"]').length <= 1) onCerrar() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onCerrar])

  const precio = numArs(art.precioUnitario), costo = numArs(art.costoUnitario)
  const margen = precio > 0 && costo > 0 ? (precio - costo) / precio : null
  const activo = String(art.disponibilidad || '').toUpperCase() === 'ACTIVO'
  const tipoAuto = tipoAutomatico(precio, cortes)
  const tipo = art.tipoManual || tipoAuto
  const stock = stockMap[art.id]
  const grupoNorm = String(art.grupo || '').trim().toLowerCase()
  const otrosDelGrupo = grupoNorm ? articulos.filter(a => a.id !== art.id && !a.unificadoEn && String(a.grupo || '').trim().toLowerCase() === grupoNorm) : []
  const unificados = articulos.filter(a => a.unificadoEn === art.id)
  const destino = art.unificadoEn ? articulos.find(a => a.id === art.unificadoEn) : null
  const codigos = esAdmin ? codigosDeArticulo(art.id) : []
  const talles = useMemo(() => variantesPorPadre(articulos)[art.id] || [], [articulos, art.id])
  const esTalle = esVariante(art.id)
  const colorStock = n => (n ?? 0) <= 0 ? 'var(--mal)' : n <= 3 ? 'var(--aviso)' : 'var(--success)'
  const colorMargen = m => m < 0 ? 'var(--mal)' : m < 0.3 ? 'var(--aviso)' : 'var(--success)'

  return (
    <div style={S.overlay} onClick={onCerrar}>
      <div style={S.modal} onClick={e => e.stopPropagation()} role="dialog" aria-label={`Detalle de ${art.nombre}`}>
        <div style={S.header}>
          <div style={{ minWidth: 0 }}>
            <div style={S.id}>{art.id}</div>
            <div style={S.nombre}>{art.nombre}</div>
          </div>
          <button style={S.cerrar} onClick={onCerrar} aria-label="Cerrar">✕</button>
        </div>

        <div style={S.body}>
          <div style={S.fotoWrap}>
            {art.foto && !fotoMal
              ? <img src={urlLiviana(art.foto, 800)} alt={art.nombre} style={S.foto} onError={() => setFotoMal(true)} />
              : <span style={{ fontSize: 56 }} aria-hidden="true">📦</span>}
          </div>

          <div style={S.chips}>
            <span style={{ ...S.chip, ...(activo ? S.chipActivo : S.chipInactivo) }}>{activo ? 'Activo' : 'Inactivo'}</span>
            {tipo && <span style={S.chip} title={art.tipoManual ? 'Elegido a mano' : 'Automático por precio'}>{NOMBRE_TIPO[tipo] || tipo}{art.tipoManual ? '' : ' · automático'}</span>}
          </div>

          {destino || art.unificadoEn ? (
            <div style={S.aviso}>⇢ Unificado en <b>{art.unificadoEn}</b>{destino ? ` · ${destino.nombre}` : ''}. Se vende y se cuenta con ese código.</div>
          ) : null}

          <div style={S.grilla}>
            <Dato label="Precio" valor={precio > 0 ? fmt$(precio) : '–'} grande />
            <Dato label="Stock" valor={art.unificadoEn ? `→ ${art.unificadoEn}` : stock ?? '—'} color={art.unificadoEn ? undefined : colorStock(stock)} grande
              nota={!art.unificadoEn && stockContado[art.id] === false ? 'sin contar: el número no es confiable' : ''}
              accion={esAdmin && stock != null && !art.unificadoEn ? { texto: '¿De dónde sale?', fn: () => onDesglose?.(art) } : null} />
            {esAdmin && <Dato label="Costo" valor={costo > 0 ? fmt$(costo) : 'Sin costo'} color={costo > 0 ? undefined : 'var(--aviso)'}
              nota={esCostoEstimado(art.origenCosto) ? 'estimado' : art.origenCosto || ''} />}
            {esAdmin && <Dato label="Margen" valor={margen == null ? '–' : `${Math.round(margen * 100)}%`} color={margen == null ? undefined : colorMargen(margen)}
              nota={margen == null ? (precio > 0 ? 'falta el costo' : 'falta el precio') : `ganancia ${fmt$(precio - costo)} por unidad`} />}
          </div>

          {talles.length > 0 && (
            <Seccion titulo="Stock por talle">
              <div style={S.talles}>
                {talles.map(v => (
                  <div key={v.id} style={S.talleCaja}>
                    <div style={S.talleTxt}>{talleDe(v.id)}</div>
                    <div style={{ ...S.filaStock, color: colorStock(stockMap[v.id]) }}>{stockMap[v.id] ?? '—'}</div>
                  </div>
                ))}
              </div>
            </Seccion>
          )}
          {esTalle && <div style={S.aviso}>Talle {talleDe(art.id)} del modelo <b>{padreDe(art.id)}</b>. El precio, el costo y la foto se cambian desde el modelo.</div>}

          {art.info && <Seccion titulo="Info"><div style={S.texto}>{art.info}</div></Seccion>}

          {art.grupo && (
            <Seccion titulo={`Grupo · ${art.grupo}`}>
              {otrosDelGrupo.length
                ? <>
                    <div style={S.ayuda}>Se suma en Rotación con {otrosDelGrupo.length} {otrosDelGrupo.length === 1 ? 'modelo más' : 'modelos más'}:</div>
                    {(verTodoGrupo ? otrosDelGrupo : otrosDelGrupo.slice(0, MAX_GRUPO)).map(a => (
                      <div key={a.id} style={S.fila}>
                        <FotoArticulo src={a.foto} id={a.id} tam={44} />
                        <span style={S.filaId}>{a.id}</span>
                        <span style={{ flex: 1, minWidth: 0 }}>{a.nombre}</span>
                        <span style={{ ...S.filaStock, color: colorStock(stockMap[a.id]) }}>{stockMap[a.id] ?? '—'}</span>
                      </div>
                    ))}
                    {otrosDelGrupo.length > MAX_GRUPO && (
                      <button style={S.link} onClick={() => setVerTodoGrupo(v => !v)}>{verTodoGrupo ? 'Ver menos' : `Ver los ${otrosDelGrupo.length - MAX_GRUPO} que faltan`}</button>
                    )}
                  </>
                : <div style={S.ayuda}>Es el único modelo con este grupo.</div>}
            </Seccion>
          )}

          {unificados.length > 0 && (
            <Seccion titulo="Códigos viejos unificados en este">
              {unificados.map(a => <div key={a.id} style={S.fila}><FotoArticulo src={a.foto} id={a.id} tam={44} /><span style={S.filaId}>{a.id}</span><span style={{ flex: 1 }}>{a.nombre}</span></div>)}
              <div style={S.ayuda}>Escanear o escribir cualquiera de estos códigos encuentra este artículo.</div>
            </Seccion>
          )}

          {esAdmin && (
            <Seccion titulo="Códigos del proveedor">
              {codigos.length
                ? codigos.map(c => <div key={`${c.proveedor}|${c.codigo}`} style={S.fila}><span style={S.filaId}>{c.codigo}</span><span style={{ flex: 1, color: 'var(--muted)' }}>{c.proveedor}</span></div>)
                : <div style={S.ayuda}>Todavía no tiene. Se agregan desde Editar.</div>}
            </Seccion>
          )}
        </div>

        <div style={S.footer}>
          <button style={S.btnCerrar} onClick={onCerrar}>Cerrar</button>
          {esAdmin && onTalles && !esTalle && !art.unificadoEn && <button style={S.btnTalles} onClick={() => onTalles(art)}>👕 Talles</button>}
          {puedeEditar && <button style={S.btnEditar} onClick={() => onEditar?.(art)}>✏️ Editar</button>}
        </div>
      </div>
    </div>
  )
}

function Dato({ label, valor, color, nota, grande, accion }) {
  return (
    <div style={S.dato}>
      <div style={S.datoLabel}>{label}</div>
      <div style={{ ...S.datoValor, fontSize: px(grande ? 26 : 22), ...(color ? { color } : {}) }}>{valor}</div>
      {nota && <div style={S.datoNota}>{nota}</div>}
      {accion && <button style={S.link} onClick={accion.fn}>{accion.texto}</button>}
    </div>
  )
}

function Seccion({ titulo, children }) {
  return (
    <div style={S.seccion}>
      <div style={S.seccionTit}>{titulo}</div>
      {children}
    </div>
  )
}

const S = {
  overlay: { position: 'fixed', inset: 0, background: 'var(--overlay)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 },
  modal: { background: 'var(--surface)', border:'1px solid transparent', borderRadius: 6, width: '100%', maxWidth: 560, maxHeight: '92vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, padding: '16px 20px', borderBottom: 'none' },
  id: { fontFamily: 'Barlow Condensed, sans-serif', fontSize: px(14), color: 'var(--muted)' },
  nombre: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight:700, fontSize: px(24), color: 'var(--accent-text)', lineHeight: 1.15 },
  cerrar: { background: 'none', border: 'none', color: 'var(--muted)', fontSize: px(22), cursor: 'pointer', padding: 4 },
  body: { padding: '16px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14, minHeight: 0 },
  fotoWrap: { width: '100%', height: 240, flexShrink: 0, background: 'var(--surface2, var(--bg))', borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  foto: { width: '100%', height: '100%', objectFit: 'contain' },
  chips: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  chip: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: px(13), padding: '4px 10px', borderRadius: 6, border: '1px solid var(--border)', color: 'var(--text)' },
  chipActivo: { color: 'var(--success)', border: '1px solid var(--success)' },
  chipInactivo: { color: 'var(--mal)', borderColor: 'var(--mal)' },
  aviso: { fontFamily: 'Barlow, sans-serif', fontSize: px(14), color: 'var(--text)', background: 'var(--surface2, var(--bg))', borderRadius: 6, padding: '8px 12px' },
  grilla: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10 },
  dato: { background: 'var(--surface2, var(--bg))', borderRadius: 6, padding: '10px 12px' },
  datoLabel: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: px(12), color: 'var(--muted)' },
  datoValor: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight:700, color: 'var(--text)', lineHeight: 1.2 },
  datoNota: { fontFamily: 'Barlow, sans-serif', fontSize: px(12), color: 'var(--muted)' },
  link: { background: 'none', border: 'none', padding: 0, marginTop: 2, color: 'var(--accent-text)', textDecoration: 'underline', fontFamily: 'Barlow, sans-serif', fontSize: px(12), cursor: 'pointer' },
  seccion: { display: 'flex', flexDirection: 'column', gap: 6 },
  seccionTit: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: px(13), color: 'var(--accent-text)' },
  texto: { fontFamily: 'Barlow, sans-serif', fontSize: px(15), color: 'var(--text)', whiteSpace: 'pre-wrap' },
  ayuda: { fontFamily: 'Barlow, sans-serif', fontSize: px(13), color: 'var(--muted)' },
  fila: { display: 'flex', alignItems: 'center', gap: 10, fontFamily: 'Barlow, sans-serif', fontSize: px(14), color: 'var(--text)', background: 'var(--surface2, var(--bg))', borderRadius: 6, padding: '6px 10px' },
  filaId: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, color: 'var(--muted)', minWidth: 64 },
  filaStock: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: px(16) },
  footer: { display: 'flex', gap: 10, padding: '12px 20px 16px', borderTop: '1px solid var(--border)' },
  btnCerrar: { flex: 1, padding: px(12), background: 'none', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--muted)', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: px(17), cursor: 'pointer' },
  talles: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(64px, 1fr))', gap: 6 },
  talleCaja: { background: 'var(--surface2, var(--bg))', borderRadius: 6, padding: '6px 8px', textAlign: 'center' },
  talleTxt: { fontFamily: 'Barlow Condensed, sans-serif', fontWeight:700, fontSize: px(18), color: 'var(--text)' },
  btnTalles: { flex: 1, padding: px(12), background: 'none', border: '1px solid var(--accent)', borderRadius: 6, color: 'var(--accent-text)', fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: px(17), cursor: 'pointer' },
  btnEditar: { flex: 2, padding: px(12), background: 'var(--accent)', border: 'none', borderRadius: 6, color:'var(--on-accent)', fontFamily: 'Barlow Condensed, sans-serif', fontWeight:700, fontSize: px(17), cursor: 'pointer' },
}
