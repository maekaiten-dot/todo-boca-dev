// src/lib/regalos.js
// Regalos dentro de una venta (Vender → 🎁 Agregar regalo). Se guardan como renglones de la misma venta
// (mismo código) con cantidad, costo real, precio 0 y la nota REGALO: así bajan el stock, su costo entra
// en la rentabilidad y en Hoy aparecen junto al carrito. No cuentan como unidades vendidas (más vendidos,
// rotación por tipo de producto, unidades por ticket).
export const REGALO_HABITUAL = 'TB00062'   // el que más se regala: aparece primero
export const NOTA_REGALO = 'REGALO'

export const esRegalo = v => /(^|·\s*)REGALO\b/.test(String(v?.notas || '')) && !(Number(v?.precioTotalFinal) || 0) && (Number(v?.cantidad) || 0) > 0
