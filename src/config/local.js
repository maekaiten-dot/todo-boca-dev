// src/config/local.js
// Configuración por local. Un mismo código sirve a los dos locales: cada publicación en Vercel
// elige el suyo con la variable VITE_LOCAL ("esquina" o "mitad") y usa su propia planilla
// (VITE_SHEET_ID). Sin VITE_LOCAL queda la Esquina, así la app actual no cambia.
//
// Para sumarle una solapa a un local, agregala en su lista de `solapas` (los ids son los de
// TABS_POR_TIPO / TABS_MAS_ADMIN en App.jsx). Las pantallas son las mismas para los dos locales.

import { REGLA_REGALIAS } from '../../api/_lib/cierre.js'

const TEMAS = {
  oscuro: {
    bg: '#061B52', surface: '#0A2467', surface2: '#17388C', border: '#2A4796',
    // El dorado (oro) va una sola vez por pantalla, como la franja de la camiseta. Lo elegido va en blanco.
    text: '#F3F6FF', muted: '#B4C3EC', accent: '#F3F6FF', oro: '#F5C800', success: '#7BE3A4',
    mal: '#FF9A90', aviso: '#FFC78A', info: '#A9C1FF', barra: '#041239', campo: '#0D2A73', posnetAmarillo: '#F0C93A', barras: '#6F8FE0',
    // Texto destacado (precios, títulos). En el oscuro es el mismo dorado del acento.
    accentText: '#F3F6FF',
    // Texto que va arriba de un fondo dorado
    onAccent: '#061B52',
    headerBg: '#061B52', headerText: '#F3F6FF',
    overlay: 'rgba(3, 12, 38, 0.8)',
    metaColor: '#061B52',
  },
  claro: {
    bg: '#FFFFFF', surface: '#F3F5F9', surface2: '#E8EEF8', border: '#C9D2E3',
    text: '#15171C', muted: '#4A5163', accent: '#f5c800', oro: '#f5c800', success: '#15803d',
    mal: '#C62828', aviso: '#A85B00', info: '#0B3B8C', barra: '#F3F5F9', campo: '#F3F5F9', barras: '#0B3B8C',
    // El dorado sobre blanco no se lee: precios y títulos van en azul
    accentText: '#0B3B8C',
    onAccent: '#000000',
    headerBg: '#0B3B8C', headerText: '#FFFFFF',
    overlay: 'rgba(10, 16, 30, 0.55)',
    metaColor: '#0B3B8C',
  },
}

const LOCALES = {
  esquina: {
    id: 'esquina',
    nombre: 'TODO BOCA',
    logo: ['TODO', 'BOCA'],
    tema: 'oscuro',
    // null = las solapas de siempre (TABS_POR_TIPO y TABS_MAS_ADMIN)
    solapas: null,
    venderSimple: false,
    hoySimple: false,
    // Promos fijas por código (imanes, alfajores, llaveros/remeras/chombas, 2x1 XXXL)
    promosFijas: true,
    modoPartido: true,
    bajaEnGastos: true,     // botón para registrar bajas (consumo del personal, roturas) en Gastos
    fichar: true,
    // Rentabilidad → "Resultado del período" (ganancia y caja) y margen final en el panel del equilibrio
    resultadoPeriodo: true,
    // Estadísticas → "Meta del año": vender `crecimiento` más que el año anterior, descontando la inflación.
    // `desde`: año en que arranca (antes se muestran las metas que vienen).
    metaVentas: { crecimiento: 0.05, desde: 2027 },
    // Estadísticas → "Costos sobre ventas" (solo Admin, nunca Supervisor): sueldos, cargas y gastos fijos
    // de cada mes sobre la venta. `socios`: nombres en las etiquetas de los sueldos de los dueños.
    costosSobreVentas: { socios: ['Adrián', 'Jorge'] },
    // Más → Plata → "Regalías" (solo Admin): % del resultado del mes para los hermanos y el fijo de Mitad de
    // cuadra por inflación. Los números de la regla están en api/_lib/cierre.js (los usa también el servidor).
    regalias: { ...REGLA_REGALIAS, socios: ['Adrián', 'Jorge'] },
    // Rentabilidad → "Precios a revisar": margen mínimo al costo de la última compra, y cuánto puede subir
    // la última compra sobre el costo guardado en el artículo antes de avisar.
    preciosReposicion: { margenMin: 0.45, subaMin: 0.10 },
    // Recordatorio del 931 (día 10) y del monotributo (día 20) hasta que estén pagados en Pagos: solo a este usuario
    vencimientosPara: 'Adrián',
    // Más → "Mis pagos": la cuenta personal con su mamá, en hojas propias (MIS PAGOS…) de la planilla del local. Solo este usuario la ve
    pagosPersonalesPara: 'Adrián',
    // Mis pagos → "Me debe" → Productos 3D: los que tienen "3D" en el nombre, salvo los de excluir, más los de incluir
    productos3d: {
      excluir: ['TB01043', 'TB01044', 'TB01089', 'TB01127', 'TB00847', 'TB01008', 'TB01034', 'TB01064', 'TB01072',
        'TB00824', 'TB01063', 'TB01147', 'TB01148', 'TB01074', 'TB00613', 'TB00356', 'TB01065', 'TB01075'],
      incluir: ['TB00631', 'TB00657'],   // parrillas con gallina (grande y mini)
    },
    // Aviso a los admin de los productos por agotarse (amarillo/rojo de "Alcanza" en Rotación), ver src/lib/alertasStock.js
    alertasStock: true,
    // Si cambia el código de entrada de un usuario con código (USUARIOS · C), se cierra su sesión en todos los
    // dispositivos y tiene que volver a entrar con el código nuevo (ver revisarCodigoSesion en App.jsx)
    cerrarSesionSiCambiaCodigo: true,
    // Códigos de entrada cifrados en la planilla y "Cambiar mi código" en Más (ver src/lib/codigos.js)
    codigosCifrados: true,
    // Unidades viejas a otro precio sin artículo aparte (ver src/lib/variantesPrecio.js).
    // Al venderse todas deja de aparecer; se puede borrar la línea cuando ya no queden.
    // Botón "Exc." en el carrito (solo Admin): descuento excepcional en % o $, con motivo (ver DescuentoExcepcional.jsx)
    descuentoExcepcional: true,
    // Más → "Plata por persona" (Admin): cuánto le entra a cada uno por día (ver src/lib/plataPorPersona.js)
    // En el carrito, "Transferencia" se elige por cuenta (queda así en MÉTODO DE PAGO). cuenta: a quién va
    // la plata, para la solapa Plata ('chicas' = la cuenta que manejan las empleadas). Las ventas viejas con
    // "Transferencia" a secas se siguen repartiendo por horario.
    cuentasTransferencia: [
      { valor: 'Transferencia Naranja X', label: 'Transf. Naranja X', cuenta: 'chicas' },
      { valor: 'Transferencia Galicia', label: 'Transf. Galicia', cuenta: 'Adrián' },
      { valor: 'Transferencia Mercado Pago', label: 'Transf. Mercado Pago', cuenta: 'Jorge' },
    ],
    plataPorPersona: {
      // Quién está a la tarde cada día (0 domingo … 6 sábado) y desde qué hora
      turnos: { 0: 'Adrián', 1: 'Jorge', 2: 'Adrián', 3: 'Adrián', 4: 'Jorge', 5: 'Jorge', 6: 'Jorge' },
      horaLlegada: { 0: '14:00', 1: '14:30', 2: '14:30', 3: '14:30', 4: '14:30', 5: '14:30', 6: '14:00' },
      horaCierre: '19:00',
      horasTurnoEmpleadas: 5,   // las empleadas fichan solo la entrada: la salida se muestra estimada (entrada + 5 h)   // el local abre todos los días (feriados incluidos) y cierra a las 19
      diaRetiroChicas: 3,   // miércoles: Adrián se pasa lo de la cuenta de las chicas
      // Días hábiles hasta que acredita Payway: crédito con cobro anticipado (hasta el 21/11/2026) y sin él
      plazosPayway: { debito: 1, creditoAnticipado: 2, credito: 10 },
    },
    // Más → "Presupuesto" (Admin): plata del mes para mercadería y gastos fijos, y ahorros (src/lib/presupuesto.js).
    // fijos: etiqueta de Pagos y el día del mes hasta el que se paga (desde: desde qué día se suele pagar)
    presupuesto: {
      fijos: [
        { etiqueta: 'Sueldo Stefi', dia: 10 }, { etiqueta: 'Sueldo Brenda', dia: 10 },
        { etiqueta: 'Sueldo Adrián', dia: 10 }, { etiqueta: 'Sueldo Jorge', dia: 10 },
        { etiqueta: 'Bono presentismo Stefi', dia: 10 }, { etiqueta: 'Bono presentismo Brenda', dia: 10 },
        { etiqueta: 'Bono fin de semana Stefi', dia: 10 }, { etiqueta: 'Bono fin de semana Brenda', dia: 10 },
        { etiqueta: 'Alquiler local', dia: 10 }, { etiqueta: 'Servicios local', dia: 10 },
        { etiqueta: 'Internet local', dia: 10 }, { etiqueta: 'Contador', dia: 10 },
        { etiqueta: 'Impuesto 931 empleadores', dia: 10 }, { etiqueta: 'Obra social y sindicato', dia: 10 },
        { etiqueta: 'Monotributo', dia: 20 },
        // Edesur del depto de la abuela vence ~22–27 (la boleta del mes anterior)
        { etiqueta: 'Servicios depto abuela', dia: 22 },
        { etiqueta: 'Regalías hermanos', dia: 25, desde: 20 },
        // Medio aguinaldo: solo en junio y diciembre, hasta el 18 (en Pagos se carga con fecha de julio / enero,
        // con el recibo: para el presupuesto cuenta en el mes de la cuota)
        { etiqueta: 'Aguinaldo Stefi', dia: 18, meses: [6, 12] }, { etiqueta: 'Aguinaldo Brenda', dia: 18, meses: [6, 12] },
        { etiqueta: 'Aguinaldo Adrián', dia: 18, meses: [6, 12] }, { etiqueta: 'Aguinaldo Jorge', dia: 18, meses: [6, 12] },
      ],
      ahorrosPara: 'Adrián',   // solo él carga los montos de ahorro (los dos los ven)
    },
    variantesPrecio: [
      { articulo: 'TB00114', etiqueta: 'COPA 2025', precio: 60000, unidades: 3 },
    ],
    // Más → "Carga histórica": los gastos fijos de cada mes para cargar los que faltan en PAGOS. Solo este usuario
    cargaHistoricaPara: 'Adrián',
    // Desde cuándo están en Pagos TODAS las compras y gastos pagados (d/m/aaaa). La columna "Caja" de
    // un período que empieza antes queda marcada como incompleta.
    pagosCompletosDesde: '1/10/2026',
    // Aviso de novedades en la tablet por empleada (USUARIOS Caja, sin "Tablet"): queda hasta que
    // cada una toca su nombre, aunque otra ya lo haya leído
    avisoPorEmpleada: true,
    // Además de las empleadas, también confirman el aviso en la tablet (nombres de USUARIOS)
    avisoTabletTambien: ['Adrián'],
    // Barra inferior con letra e íconos más grandes
    barraGrande: false,
    // Rol Supervisor (TIPO "Supervisor" en USUARIOS): ve lo mismo que un Admin pero no puede
    // modificar artículos ni editar o anular ventas cerradas
    supervisor: false,
    // Planilla "Jorge Mercado Pago" (cobros del Point amarillo y QR). La app solo la LEE: la
    // reescribe un Apps Script todos los días. Tiene que estar compartida como Lector con la
    // cuenta de servicio de la app. null = no hay solapa Mercado Pago.
    planillaMP: '151MOML6Ez5Evw296QyCfQWV31AdeY1GphMI_0c0DXbc',
    // Pagos → "+ A cobrar" → Servicios: lo que el local paga de servicios de las propiedades de Mamá
    // (Mitad de cuadra). Una casilla por propiedad y servicio; cada importe queda como un "A cobrar".
    serviciosMama: {
      propiedades: ['Brandsen 758', 'Hernandarias', 'Monte Grande', 'Iriarte', 'Casa abuela Kahl'],
      servicios: ['AySA', 'Edesur', 'Metrogas', 'ABL'],
    },
    // Pagos → "+ Nuevo" → Gasto → "🧾 Cargar servicios": servicios que paga el negocio. Cada casilla con
    // importe queda como un gasto pagado con la etiqueta de su fila.
    serviciosGasto: {
      filas: [
        { nombre: 'Local Esquina', etiqueta: 'Servicios local' },
        { nombre: 'Depto Abuela', etiqueta: 'Servicios depto abuela' },
      ],
      servicios: ['AySA', 'Edesur', 'Metrogas', 'ABL'],
    },
  },
  mitad: {
    id: 'mitad',
    nombre: 'Mitad de cuadra',
    logo: ['MITAD', 'DE CUADRA'],
    tema: 'claro',
    solapas: {
      Caja: ['venta', 'hoy'],
      Admin: ['venta', 'hoy', 'log', 'arts'],
      // Menú "Más" del Admin (vacío = no aparece el botón "Más")
      mas: [],
    },
    // Pantallas grandes y simples (las del prototipo)
    venderSimple: true,   // para todos los perfiles
    hoySimple: true,      // solo perfiles Caja; el Admin ve la de siempre (para anular, etc.)
    // Los códigos de la Esquina se repiten en Mitad de cuadra: sin esto se aplicarían
    // las promos de imanes, alfajores, etc. de la Esquina
    promosFijas: false,
    modoPartido: false,
    bajaEnGastos: false,
    // Las fichadas son de la Esquina: por ahora no se muestran acá
    fichar: false,
    resultadoPeriodo: false,   // no tiene cargados gastos fijos ni regalías
    // Listos para cuando se habiliten Estadísticas y Rentabilidad en este local (ver la Esquina)
    metaVentas: { crecimiento: 0.05, desde: 2027 },
    regalias: null,   // las cuentas de las regalías se ven en la Esquina
    costosSobreVentas: null,   // todavía no carga sueldos ni gastos en Pagos
    preciosReposicion: { margenMin: 0.45, subaMin: 0.10 },
    vencimientosPara: '',
    pagosPersonalesPara: '',
    alertasStock: false,
    cerrarSesionSiCambiaCodigo: false,
    codigosCifrados: false,
    variantesPrecio: [],
    descuentoExcepcional: false,
    plataPorPersona: null,
    cuentasTransferencia: null,
    presupuesto: null,
    cargaHistoricaPara: '',
    avisoPorEmpleada: false,
    barraGrande: true,
    supervisor: true,
    planillaMP: null,
    // Vendedores para elegir en la pantalla simple (perfiles Caja de USUARIOS, sin "Tablet")
    pedirVendedor: true,
    serviciosMama: null,
    serviciosGasto: null,
  },
}

const clave = String(import.meta.env.VITE_LOCAL || 'esquina').trim().toLowerCase()
export const LOCAL = LOCALES[clave] || LOCALES.esquina
export const TEMA = TEMAS[LOCAL.tema] || TEMAS.oscuro

// Variables CSS del tema (las usa CSS_GLOBAL en App.jsx)
export function cssVariablesTema(t = TEMA) {
  return [
    `--bg: ${t.bg}`, `--surface: ${t.surface}`, `--surface2: ${t.surface2}`, `--border: ${t.border}`,
    `--text: ${t.text}`, `--muted: ${t.muted}`, `--accent: ${t.accent}`, `--success: ${t.success}`,
    `--accent-text: ${t.accentText}`, `--on-accent: ${t.onAccent}`,
    `--header-bg: ${t.headerBg}`, `--header-text: ${t.headerText}`, `--overlay: ${t.overlay}`,
    `--oro: ${t.oro}`, `--mal: ${t.mal}`, `--aviso: ${t.aviso}`, `--info: ${t.info}`, `--barra: ${t.barra}`, `--posnet-amarillo: ${t.posnetAmarillo || '#C99A00'}`, `--campo: ${t.campo}`, `--barras: ${t.barras}`,
  ].join('; ') + ';'
}
