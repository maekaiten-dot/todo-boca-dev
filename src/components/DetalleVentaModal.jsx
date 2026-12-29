// src/components/DetalleVentaModal.jsx
import { urlLiviana } from '../lib/comprimirImagen.js'
import { useState } from 'react'
import { MarcaDtoExcepcional } from './DescuentoExcepcional.jsx'
import { anularItemVenta, registrarLog, metodosDe, repartoPago } from '../api/sheets.js'
import EditarVentaModal from './EditarVentaModal.jsx'

const m$ = n => (n < 0 ? '−$' : '$') + Math.abs(Math.round(n || 0)).toLocaleString('es-AR')  // monto con signo (los cambios tienen renglones en negativo)

export default function DetalleVentaModal({ venta, onClose, onActualizar, esAdmin = false, soloLectura = false, articulos = [], usuarios = [], editor = '' }) {
  const [confirmItem, setConfirmItem] = useState(null)
  const [editando, setEditando] = useState(false)
  // Historial de ediciones (columna EDICIONES): "fecha hora Quién: qué cambió | …"
  const ediciones = String(venta.items.find(i => i.ediciones)?.ediciones || '').split(' | ').filter(Boolean)
  const [anulando, setAnulando] = useState(false)
  const [toast, setToast] = useState(null)

  const METODO_ICONS = {
    'Efectivo Pesos':'💵','Efectivo ARS':'💵',
    'Tarjeta de Crédito':'💳','Tarjeta de Débito':'💳','Tarjeta':'💳',
    'QR':'📱','Transferencia':'🏦','Pix':'💠','Cambio':'🔄',
    'Efectivo Dólares':'🇺🇸','Efectivo USD':'🇺🇸',
    'Efectivo Reales':'🇧🇷','Efectivo BRL':'🇧🇷',
    'Efectivo Euros':'🇪🇺','Efectivo EUR':'🇪🇺',
  }

  const itemsActivos = venta.items.filter(i => !i.anulado)
  // Monto cobrado en moneda extranjera o por Pix (queda en NOTAS: "USD 20", "PIX BRL 150")
  // (con 2 medios puede haber dos: "USD 20 · PIX BRL 150")
  const montoDivisa = [...String(venta.items.find(i => i.notas)?.notas || '').matchAll(/(?:PIX\s+)?(USD|BRL|EUR)\s*([\d.,]+)/g)]
    .map(m => `${{ USD: 'US$', BRL: 'R$', EUR: '€' }[m[1]]} ${m[2]}`).join(' · ')
  // Cobro con 2 medios: cuánto con cada uno (de lo que sigue vigente, si se anuló algún artículo)
  const pagos = venta.items.some(i => i.pagos) ? Object.entries(
    (itemsActivos.length ? itemsActivos : venta.items).flatMap(repartoPago).reduce((acc, p) => ({ ...acc, [p.metodo]: (acc[p.metodo] || 0) + p.monto }), {})
  ) : null
  const totalActivo = itemsActivos.reduce((s, i) => s + (i.precioTotalFinal || i.precioTotal || 0), 0)
  const totalOriginal = venta.items.reduce((s, i) => s + (i.precioTotalFinal || i.precioTotal || 0), 0)
  const tieneParcial = !venta.anulado && venta.items.some(i => i.anulado)

  async function confirmarAnulacionItem() {
    setAnulando(true)
    try {
      await registrarLog({ accion: 'ITEM_ANULACION_INICIADA', detalle: `Anulando item ${confirmItem} de venta ${venta.idVenta}`, idReferencia: confirmItem, empleado: venta.items?.[0]?.empleado || '', resultado: 'OK' })
      await anularItemVenta(confirmItem, venta.items)
      showToast('Producto anulado', 'success')
      setConfirmItem(null)
      await onActualizar()
    } catch (e) {
      showToast('Error al anular', 'error')
    } finally {
      setAnulando(false)
    }
  }

  function showToast(msg, type) {
    setToast({ msg, type })
    setTimeout(() => setToast(null), 2500)
  }

  return (
    <div style={S.overlay} onClick={onClose}>
      <div style={S.modal} onClick={e => e.stopPropagation()}>

        {toast && (
          <div style={{...S.toast, ...(toast.type==='error' ? S.toastError : S.toastSuccess)}}>
            {toast.msg}
          </div>
        )}

        {/* Header */}
        <div style={S.header}>
          <div>
            <div style={S.ventaId}>{venta.idVenta}</div>
            <div style={S.ventaMeta}>
              {metodosDe(venta.metodoPago).map(m => METODO_ICONS[m] || (/^Transferencia/.test(m) ? '🏦' : '💰')).join('') || '💰'}{' '}
              {pagos ? pagos.map(([m, monto]) => `${m} $${Math.round(monto).toLocaleString('es-AR')}`).join(' + ') : venta.metodoPago}
              {montoDivisa ? ` (${montoDivisa})` : ''}
              {venta.empleado ? ` · ${venta.empleado}` : ''}
              {' · '}{venta.hora}
            </div>
          </div>
          <button style={S.closeBtn} onClick={onClose}>✕</button>
        </div>

        {esAdmin && !soloLectura && !venta.anulado && (
          <button style={S.editarBtn} onClick={() => setEditando(true)}>✏️ Editar o anular venta</button>
        )}
        {(!esAdmin || soloLectura) && !venta.anulado && (
          <div style={{ fontFamily: 'Barlow, sans-serif', fontSize: 13, color: 'var(--muted)', margin: '4px 0 8px' }}>¿Hay que corregir o anular esta venta? Avisale a un admin.</div>
        )}
        {esAdmin && venta.items?.some(i => i.dtoExcepcional > 0) && (
          <div style={{ margin: '10px 0', padding: '8px 10px', border: '1px solid #f472b6', borderRadius: 6, fontFamily: 'Barlow, sans-serif' }}>
            <MarcaDtoExcepcional items={venta.items} />
          </div>
        )}
        {ediciones.length > 0 && (
          <div style={S.edicionesBox} aria-label="Ediciones de la venta">
            <div style={S.edicionesTitulo}>✎ Editada {ediciones.length === 1 ? 'Una vez' : `${ediciones.length} Veces`}</div>
            {ediciones.map((e, k) => <div key={k} style={S.edicionLinea}>{e}</div>)}
          </div>
        )}
        {venta.anulado && <div style={S.anuladoBanner}>⚠ Venta completamente anulada</div>}
        {tieneParcial && <div style={S.parcialBanner}>⚠ Venta con productos anulados</div>}

        {/* Total */}
        <div style={S.totalSection}>
          <div>
            <div style={S.totalLabel}>Total</div>
          </div>
          <div style={S.totalWrap}>
            {(venta.anulado || tieneParcial) && (
              <span style={S.totalOriginal}>
                ${Math.round(totalOriginal).toLocaleString('es-AR')}
              </span>
            )}
            <span style={{...S.totalValue, ...(venta.anulado ? {color:'var(--muted)', opacity:0.5} : {})}}>
              ${Math.round(totalActivo).toLocaleString('es-AR')}
            </span>
          </div>
        </div>

        {/* Items */}
        <div style={S.itemsSection}>
          {venta.items.map((item, idx) => (
            <div key={item.idDetalle || idx} style={{...S.itemRow, ...(item.anulado ? S.itemRowAnulado : {})}}>
              <div style={S.itemLeft}>
                {/* Foto siempre visible, overlay ✕ si anulado */}
                <div style={S.thumbWrap}>
                  {item.foto
                    ? <img src={urlLiviana(item.foto, 300)} alt="" style={{...S.thumb, ...(item.anulado ? S.thumbAnulado : {})}} onError={e => e.target.style.display='none'} />
                    : <div style={S.thumbPH}>📦</div>
                  }
                  {item.anulado && <div style={S.thumbOverlay}>✕</div>}
                </div>
                <div style={S.itemInfo}>
                  <div style={{...S.itemNombre, ...(item.anulado ? S.strikethrough : {})}}>{item.nombre}</div>
                  <div style={S.itemSku}>{item.articulo}</div>
                  <div style={S.itemDetalle}>
                    {item.cantidad < 0 ? `↩ Devuelve ${-item.cantidad}` : item.cantidad} × ${(item.precioUnitario || 0).toLocaleString('es-AR')}
                    {item.descuento > 0 && <span style={S.descTag}> -{item.descuento}%</span>}
                    {item.descCarrito && item.descCarrito !== '0' && item.descCarrito !== '' &&
                      <span style={S.descTag}> carrito {item.descCarrito}</span>
                    }
                  </div>
                </div>
              </div>
              <div style={S.itemRight}>
                <div style={{...S.itemTotal, ...(item.anulado ? S.strikethrough : {})}}>
                  {m$(item.precioTotalFinal || item.precioTotal || 0)}
                </div>
                {item.anulado && <div style={S.anuladoTag}>Anulado</div>}
              </div>
            </div>
          ))}
        </div>
      </div>

      {editando && (<div onClick={e => e.stopPropagation()}>
        <EditarVentaModal venta={venta} articulos={articulos} usuarios={usuarios} editor={editor}
          onCerrar={() => setEditando(false)}
          onGuardado={async msg => { setEditando(false); showToast(msg, 'success'); await onActualizar(msg) }} />
      </div>)}

      {/* Confirm anular item */}
      {confirmItem && (
        <div style={S.confirmOverlay} onClick={() => !anulando && setConfirmItem(null)}>
          <div style={S.confirmBox} onClick={e => e.stopPropagation()}>
            <div style={S.confirmTitle}>¿Anular producto?</div>
            <div style={S.confirmSub}>
              Se marcará como anulado en el sheet.
              {itemsActivos.length === 1 && <strong style={{color:'var(--mal)'}}> Esto anulará toda la venta.</strong>}
            </div>
            <div style={{display:'flex', gap:10, marginTop:20}}>
              <button style={S.confirmCancel} onClick={() => setConfirmItem(null)} disabled={anulando}>Cancelar</button>
              <button style={S.confirmOk} onClick={confirmarAnulacionItem} disabled={anulando}>
                {anulando ? 'Anulando...' : 'Sí, anular'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const S = {
  editarBtn: { margin:'0 20px 10px', padding:'10px', background:'color-mix(in srgb, var(--accent) 6%, transparent)', border:'1px solid var(--accent)', borderRadius:6, color:'var(--accent-text)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:16, cursor:'pointer' },
  edicionesBox: { margin:'0 20px 10px', padding:'8px 12px', border:'1px dashed var(--info)', borderRadius:6, display:'flex', flexDirection:'column', gap:4 },
  edicionesTitulo: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, color:'var(--info)' },
  edicionLinea: { fontFamily:'Barlow, sans-serif', fontSize:13, color:'var(--text)', lineHeight:1.4 },
  overlay: { position:'fixed', inset:0, background:'var(--overlay)', display:'flex', alignItems:'flex-end', justifyContent:'center', zIndex:300 },
  modal: { background:'var(--surface)', borderRadius:'6px 6px 0 0', width:'100%', maxWidth:700, maxHeight:'85vh', display:'flex', flexDirection:'column', overflow:'hidden', position:'relative', animation:'slideUp 0.25s ease' },
  toast: { position:'absolute', top:12, left:'50%', transform:'translateX(-50%)', zIndex:10, padding:'8px 20px', borderRadius:6, fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:15, whiteSpace:'nowrap' },
  toastSuccess: { background:'var(--success)', color:'var(--on-accent)' },
  toastError: { background:'var(--mal)', color:'var(--on-accent)' },
  header: { display:'flex', justifyContent:'space-between', alignItems:'flex-start', padding:'20px 20px 12px', borderBottom:'none' },
  ventaId: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:22, color:'var(--accent-text)' },
  ventaMeta: { fontFamily:'Barlow, sans-serif', fontSize:14, color:'var(--muted)', marginTop:4 },
  closeBtn: { background:'none', border:'none', color:'var(--muted)', fontSize:20, cursor:'pointer', padding:4 },
  anuladoBanner: { background:'color-mix(in srgb, var(--mal) 15%, transparent)', borderBottom:'1px solid color-mix(in srgb, var(--mal) 30%, transparent)', padding:'8px 20px', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:14, color:'var(--mal)' },
  parcialBanner: { background:'color-mix(in srgb, var(--aviso) 10%, transparent)', borderBottom:'1px solid color-mix(in srgb, var(--aviso) 30%, transparent)', padding:'6px 20px', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, color:'var(--aviso)' },
  totalSection: { display:'flex', justifyContent:'space-between', alignItems:'center', padding:'12px 20px', borderBottom:'1px solid var(--border)', background:'var(--surface2)' },
  totalLabel: { fontFamily:'Barlow Condensed, sans-serif', fontSize:14, color:'var(--muted)' },
  totalWrap: { display:'flex', alignItems:'center', gap:10 },
  totalOriginal: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:18, color:'var(--muted)', textDecoration:'line-through', opacity:0.5 },
  totalValue: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:32, color:'var(--accent-text)' },
  itemsSection: { flex:1, overflowY:'auto', padding:'8px 0' },
  itemRow: { display:'flex', alignItems:'center', justifyContent:'space-between', padding:'12px 20px', borderBottom:'1px solid var(--border)' },
  itemRowAnulado: { background:'color-mix(in srgb, var(--mal) 4%, transparent)' },
  itemLeft: { display:'flex', alignItems:'center', gap:12, flex:1, minWidth:0 },
  thumbWrap: { position:'relative', flexShrink:0 },
  thumb: { width:56, height:56, objectFit:'cover', borderRadius:6, border:'1px solid var(--border)', display:'block' },
  thumbAnulado: { opacity:0.35 },
  thumbPH: { width:56, height:56, display:'flex', alignItems:'center', justifyContent:'center', background:'var(--surface2)', borderRadius:6, fontSize:20, border:'1px solid transparent', color:'var(--muted)' },
  thumbOverlay: { position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center', background:'color-mix(in srgb, var(--mal) 55%, transparent)', borderRadius:6, fontSize:22, fontWeight:900, color:'#fff' },
  itemInfo: { flex:1, minWidth:0 },
  itemNombre: { fontFamily:'Barlow, sans-serif', fontWeight:600, fontSize:15, color:'var(--text)', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' },
  itemSku: { fontFamily:'Barlow Condensed, sans-serif', fontSize:13, color:'var(--muted)', marginTop:2 },
  itemDetalle: { fontFamily:'Barlow Condensed, sans-serif', fontSize:13, color:'var(--muted)', marginTop:2 },
  descTag: { color:'var(--accent-text)', fontWeight:700 },
  strikethrough: { textDecoration:'line-through', opacity:0.5 },
  itemRight: { display:'flex', flexDirection:'column', alignItems:'flex-end', gap:6, flexShrink:0, marginLeft:12 },
  itemTotal: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:18, color:'var(--accent-text)' },
  anuladoTag: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, color:'var(--mal)' },
  anularItemBtn: { background:'none', border:'1px solid color-mix(in srgb, var(--mal) 40%, transparent)', borderRadius:6, color:'color-mix(in srgb, var(--mal) 80%, transparent)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:13, padding:'3px 10px', cursor:'pointer' },
  confirmOverlay: { position:'fixed', inset:0, background:'var(--overlay)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:400 },
  confirmBox: { background:'var(--surface)', border:'1px solid var(--mal)', borderRadius:6, padding:28, width:300, textAlign:'center' },
  confirmTitle: { fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:22, color:'var(--mal)', marginBottom:10 },
  confirmSub: { fontFamily:'Barlow, sans-serif', fontSize:13, color:'var(--muted)', lineHeight:1.5 },
  confirmCancel: { flex:1, padding:'11px', background:'none', border:'1px solid var(--border)', borderRadius:6, color:'var(--muted)', fontFamily:'Barlow, sans-serif', fontSize:14, cursor:'pointer' },
  confirmOk: { flex:1, padding:'11px', background:'var(--mal)', border:'none', borderRadius:6, color:'var(--on-accent)', fontFamily:'Barlow Condensed, sans-serif', fontWeight:700, fontSize:15, cursor:'pointer' },
}
