// src/lib/vencimientos.js
// Recordatorio de impuestos que vencen todos los meses, solo para quien se configura en
// LOCAL.vencimientosPara (en la Esquina: Adrián). Aparece desde unos días antes del vencimiento y sigue
// (en rojo, "vencido") hasta que en Pagos esté cargado y pagado el gasto con esa etiqueta y ese mes.
//   · 931 de empleadores: corresponde al mes anterior (sueldos de noviembre → diciembre). El día depende
//     de la terminación del CUIT del empleador: 0-3 → 9, 4-6 → 10, 7-9 → 11. La Esquina (termina en 6): 10.
//   · Monotributo: vence el 20; corresponde al mes en curso.
//   Si el día cae sábado o domingo, vence el lunes siguiente (los feriados no se tienen en cuenta).
// El mes de cada gasto es su "corresponde a"; si no lo tiene, el que sugiere etiquetasGastos.js.
import { sugerirEtiqueta, sugerirMes, nombreMesGasto } from './etiquetasGastos.js'

export const VENCIMIENTOS = [
  { etiqueta: 'Impuesto 931 empleadores', nombre: '931 de empleadores', dia: 10, mesAnterior: true },
  { etiqueta: 'Monotributo', nombre: 'Monotributo', dia: 20, mesAnterior: false },
]
const DIAS_ANTES = 5
// Los vencimientos de antes de que exista este aviso no se reclaman (no estaban cargados en la app)
const DESDE = '2026-12'

const mesTxt = (a, m) => `${a}-${String(m).padStart(2, '0')}`
const mesesAtras = (a, m, n) => { const t = a * 12 + (m - 1) - n; return [Math.floor(t / 12), t % 12 + 1] }

function hoyAR() {
  const [d, m, a] = new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }).split('/').map(Number)
  return { d, m, a }
}

const pagado = p => p.pagado || (Number(p.montoPagado) || 0) > 0

// Devuelve [{ nombre, etiqueta, mes (AAAA-MM al que corresponde), vence ('10/12/2026'), dias (hasta el
// vencimiento; negativo = vencido), cargado (hay renglón pero sin pagar) }]
export function vencimientosPendientes(pagos, hoy = hoyAR()) {
  const out = []
  for (const v of VENCIMIENTOS) {
    // El de este mes y, por si quedó sin pagar, el del mes pasado
    for (const atras of [1, 0]) {
      const [av, mv] = mesesAtras(hoy.a, hoy.m, atras)               // mes en que vence
      if (mesTxt(av, mv) < DESDE) continue
      const [ac, mc] = v.mesAnterior ? mesesAtras(av, mv, 1) : [av, mv] // mes al que corresponde
      const mes = mesTxt(ac, mc)
      let vence = Date.UTC(av, mv - 1, v.dia)
      const dow = new Date(vence).getUTCDay()
      if (dow === 6) vence += 2 * 86400000; else if (dow === 0) vence += 86400000
      const fv = new Date(vence), hoyMs = Date.UTC(hoy.a, hoy.m - 1, hoy.d)
      const dias = Math.round((vence - hoyMs) / 86400000)
      if (dias > DIAS_ANTES) continue
      const renglones = (pagos || []).filter(p => {
        if (p.anulado || p.tipo !== 'GASTO') return false
        const etq = p.etiqueta || sugerirEtiqueta(p.descripcion)
        if (etq !== v.etiqueta) return false
        return (p.correspondeA || sugerirMes(p.descripcion, p.fechaPago || p.fechaIngreso, etq)) === mes
      })
      if (renglones.some(pagado)) continue
      out.push({ nombre: v.nombre, etiqueta: v.etiqueta, mes, nombreMes: nombreMesGasto(mes), vence: `${fv.getUTCDate()}/${fv.getUTCMonth() + 1}/${fv.getUTCFullYear()}`, dias, cargado: renglones.length > 0 })
    }
  }
  return out.sort((a, b) => a.dias - b.dias)
}

export const textoVencimiento = x => x.dias < 0 ? `venció hace ${-x.dias} ${x.dias === -1 ? 'día' : 'días'}` : x.dias === 0 ? 'vence hoy' : x.dias === 1 ? 'vence mañana' : `vence en ${x.dias} días`

// ¿Este perfil recibe los recordatorios? (por nombre, sin importar tildes ni mayúsculas)
const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()
export const recibeVencimientos = (nombre, para) => !!para && norm(nombre) === norm(para)
