// src/lib/horasFichadas.js
// Horas trabajadas por persona y día, a partir de las fichadas.
// - Si el día tiene ENTRADA → SALIDA, se cuentan las horas reales entre las dos.
// - Si solo fichó la ENTRADA (no fichó al irse), se cuenta su turno de ese día según HORARIOS
//   (ej. 9:30-14:30 = 5 h); si no tiene horario cargado para ese día, HORAS_SIN_SALIDA.
export const HORAS_SIN_SALIDA = 5

const partes = f => String(f || '').replace(/^'/, '').split('/').map(Number)
const mesDe = f => { const [d, m, a] = partes(f); return a && m && d ? `${a}-${String(m).padStart(2, '0')}` : null }
// 0 = domingo … 6 = sábado
const diaSemana = f => { const [d, m, a] = partes(f); return a ? new Date(Date.UTC(a, m - 1, d)).getUTCDay() : null }
const minutos = h => { const [a, b, c] = String(h).split(':').map(Number); return a * 60 + (b || 0) + (c || 0) / 60 }

// '9:30-14:30' → 5
export function horasTurno(turno) {
  const m = String(turno || '').replace(/\s/g, '').match(/^(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/)
  if (!m) return null
  const h = (minutos(m[2]) - minutos(m[1])) / 60
  return h > 0 && h < 16 ? h : null
}

// [{ idUsuario, fecha, mes, diaSemana, horas, estimada }]
export function jornadas(fichadas = [], empleadas = []) {
  const turnos = Object.fromEntries((empleadas || []).map(e => [String(e.idUsuario), e.dias || {}]))
  const porDia = {}
  for (const f of fichadas) {
    if (f.valido === false || !f.fecha || !f.hora) continue
    ;(porDia[`${f.idUsuario}|${f.fecha}`] ||= []).push(f)
  }
  const out = []
  for (const [k, lista] of Object.entries(porDia)) {
    const [idUsuario, fecha] = k.split('|')
    const mes = mesDe(fecha); if (!mes) continue
    const ds = diaSemana(fecha)
    lista.sort((a, b) => minutos(a.hora) - minutos(b.hora))
    let entrada = null, horas = 0, pares = 0, huboEntrada = false
    for (const f of lista) {
      if (f.tipo === 'ENTRADA') { entrada = minutos(f.hora); huboEntrada = true }
      else if (f.tipo === 'SALIDA' && entrada != null) {
        const h = (minutos(f.hora) - entrada) / 60
        if (h > 0 && h < 16) { horas += h; pares++ }
        entrada = null
      }
    }
    let estimada = false
    if (!pares && huboEntrada) {
      // HORARIOS usa 1 = lunes … 7 = domingo
      const turno = turnos[idUsuario]?.[ds === 0 ? 7 : ds]
      horas = horasTurno(turno) ?? HORAS_SIN_SALIDA
      estimada = true
    }
    if (horas > 0) out.push({ idUsuario, fecha, mes, diaSemana: ds, horas, estimada })
  }
  return out
}

// { 'AAAA-MM': { horas, dias, estimados } }
export function horasPorMes(fichadas = [], empleadas = []) {
  const out = {}
  for (const j of jornadas(fichadas, empleadas)) {
    const x = (out[j.mes] ||= { horas: 0, dias: 0, estimados: 0 })
    x.horas += j.horas; x.dias++; if (j.estimada) x.estimados++
  }
  return out
}

// Horas por día de la semana (0 = domingo) en un mes
export function horasPorDiaSemana(fichadas = [], mes, empleadas = []) {
  const horas = Array(7).fill(0)
  for (const j of jornadas(fichadas, empleadas)) if (j.mes === mes && j.diaSemana != null) horas[j.diaSemana] += j.horas
  return horas
}
