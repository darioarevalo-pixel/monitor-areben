/**
 * Packs de ML ya guardados ⇒ ventas del motor (registrar / sacar un producto / anular). La regla es `planVentasML` (venta.mjs); acá sólo
 * lo que lee y escribe. Copia `lib/tn/aplicar.mjs`.
 */
import { cargarIndice } from '../cargar.mjs'
import { anularVenta, registrarVenta } from '../venta/registrar.mjs'
import { sacarOrdenML } from './carrito.mjs'
import { claveGN } from './orden.mjs'
import { origenRefML, planVentasML } from './venta.mjs'
import { tieneColumna } from '../db.mjs'
import { leerCortes, ventaMlReal } from '../llave-corte.mjs'

export async function planDeML(db, ordenes) {
  const indice = await cargarIndice(db)
  const cuentas = await db.q(`select id, nombre, medio, activa from cuenta_cobro where marca = 'bdi'`)
  const refs = [...new Set(ordenes.map((o) => origenRefML(claveGN(o))))]
  const con088 = await tieneColumna(db, 'venta_correccion', 'ref')
  const ya = new Map((refs.length ? await db.q(`select v.origen_ref, v.id, v.estado, v.detalle${con088 ? `, array(select k.ref from venta_correccion k where k.venta_id = v.id and k.ref is not null) as refs` : ''} from venta v where v.origen = 'ml' and v.origen_ref = any($1)`, [refs]) : []).map((v) => [v.origen_ref, v]))
  // Real según el instante del pack, ⛔ la hora de esta corrida (ver `planVentasML`).
  const cortes = await leerCortes(db)
  return planVentasML({ ordenes, indice, cuentas, ya, real: (instante) => ventaMlReal(cortes, process.env, new Date(instante)) })
}

/** @param {import('pg').Client} conexion  sin transacción abierta: `registrarVenta` maneja la suya */
export async function aplicarPlanML(conexion, plan, { usuario = 'mercado-libre' } = {}) {
  const mal = []
  let registradas = 0, sacadas = 0, anuladas = 0
  for (const e of plan.registrar) {
    const r = await registrarVenta(conexion, e)
    if (r.ok) registradas += r.ya_existia ? 0 : 1
    else mal.push(`pack ${e.detalle.ml.pack} ${r.error.codigo}: ${r.error.mensaje}`)
  }
  for (const s of plan.sacar ?? []) {
    const r = await sacarOrdenML(conexion, s, { usuario })
    if (r.ok) sacadas += r.ya_existia ? 0 : 1
    else mal.push(`pack ${s.pack}, sacar la orden ${s.orden} ${r.error.codigo}: ${r.error.mensaje}`)
  }
  for (const a of plan.anular) {
    const r = await anularVenta(conexion, { venta_id: a.venta_id, motivo: a.motivo, usuario })
    if (r.ok) anuladas++
    else mal.push(`pack ${a.numero} anular ${r.error.codigo}: ${r.error.mensaje}`)
  }
  return { registradas, sacadas, anuladas, mal }
}
