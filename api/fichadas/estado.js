// POST /api/fichadas/estado  { idDispositivo, soloHoy? } → { activo, hoy: [{ hora, tipo }] }
// El celular consulta si sigue vinculado y si su fichada de hoy quedó guardada (el id es aleatorio y solo
// devuelve lo de ese celular). Con soloHoy no se lee DISPOSITIVOS: es lo que repite mientras muestra el QR.
import { leerBody, responder, getDispositivos, getFichadas, fechaHoraAR } from '../_lib/fichadas.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return responder(res, 405, { error: 'Método no permitido' })
  try {
    const { idDispositivo, soloHoy } = leerBody(req)
    const [disp, fichadas] = await Promise.all([soloHoy ? null : getDispositivos(), getFichadas()])
    const { fecha } = fechaHoraAR()
    const hoy = idDispositivo ? fichadas.filter(f => f.valido && f.idDispositivo === idDispositivo && f.fecha === fecha).map(f => ({ hora: f.hora, tipo: f.tipo })) : []
    const d = disp?.find(x => x.idDispositivo === idDispositivo && x.idUsuario !== 'TERMINAL')
    responder(res, 200, { ...(disp ? { activo: !!d?.activo } : {}), hoy })
  } catch (e) { console.error(e); responder(res, 500, { error: e.message }) }
}
