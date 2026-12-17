// «Verificar stock» de la Agenda: cerrar el «No encontrado» con lo contado (Bruno 17-dic-2026, Tablero 1134). Lo llama
// `api/_agenda.js` (POST action 'contar-stock'), que ya vio que la tarea es de quien la hace. La regla, en
// `lib/alertas/verificar-stock.core.js`; la ficha, `docs/secciones/alertas.md`.
//
//   { id, contado: { deposito: n } }                 coincide ⇒ cierra · no coincide ⇒ devuelve `diferencias`, ⛔ escribe
//   { id, contado, confirmadas: [{deposito,…}] }     hace el ajuste (motivo «conteo») y cierra
//
// 🔑 La tarea ES el permiso: quien la tiene asignada ajusta ESE producto en ESA ubicación, aunque su rol ⛔ tenga `ajustar`.
// 🔴 Con la aprobación de conteos prendida el ajuste queda pendiente y la alerta sigue abierta hasta que se apruebe.
import { CAMPO_NO_ENCONTRADO } from '../lib/alertas/agenda-no-encontrado.core.js'
import { VIVAS, accionSobre, vivaDesde } from '../lib/alertas/core.core.js'
import { diferenciasDe, estaConfirmada, leerConteo, lugaresDe, notaDeConteo } from '../lib/alertas/verificar-stock.core.js'
import { aprobacionesDeMarca, esAdmin } from '../lib/permisos.core.js'
import { interruptoresDeMarcas } from './_erp-interruptores.js'
import { conMotor } from './_motor-pg.js'

const CAMPOS = 'id, clave, tipo, store, linea, titulo, datos, estado, abierta_en, historial'
const motorDeAjustes = () => import('../motor/stock/ajuste.mjs')
const NO_SE_PUDO = 'No se pudo: volvé a intentar.'

/** Un ajuste por ubicación. Con `ref` propio, reintentar ⛔ ajusta dos veces; si el anterior se descartó, va uno nuevo. */
async function ajustar(pg, m, { alerta, usuario, dif, aprobar }) {
  const prefijo = `conteo:verificar:${alerta.id}:${vivaDesde(alerta)}:${dif.deposito}`
  const { rows: [{ n }] } = await pg.query(
    `select count(*)::int as n from stock_ajuste where linea = $1 and starts_with(ref, $2) and estado not in ('para_aprobar', 'aplicado')`, [alerta.linea, prefijo])
  const c = await m.crearAjuste(pg, {
    linea: alerta.linea, deposito: dif.deposito, motivo: 'conteo', fuente: 'contar', usuario, ref: `${prefijo}#${n + 1}`, detalle: 'Verificar stock (Agenda)',
    renglones: [{ product_id: Number(alerta.datos.pid), size_id: Number(alerta.datos.sid), sku: alerta.datos.sku || null, contado: dif.contado }],
  })
  if (!c.ok) return c
  if (c.ajuste.estado !== 'para_aprobar' || !aprobar) return { ok: true, numero: c.ajuste.numero, aplicado: c.ajuste.estado === 'aplicado' }
  const a = await m.aprobarAjuste(pg, { ajuste_id: c.ajuste.id, usuario })
  return a.ok ? { ok: true, numero: c.ajuste.numero, aplicado: true } : a
}

/**
 * @param {{ sb: any, item: any, perfil: any, body: any }} e `item` = la fila de `agenda_items` (con `datos`)
 * @param {{ conMotor?: any, motor?: any, interruptores?: any }} [deps] los tests las cambian
 * @returns {Promise<{ status?: number, error?: string, ok?: true, mensaje?: string, diferencias?: any[] }>}
 */
export async function contarStock({ sb, item, perfil, body }, deps = {}) {
  const conectar = deps.conMotor || conMotor
  const vinculo = item.datos[CAMPO_NO_ENCONTRADO]
  const usuario = perfil.name
  const { data: alerta, error } = await sb.from('alertas').select(CAMPOS).eq('clave', vinculo.clave).maybeSingle()
  if (error) throw new Error(error.message)
  if (!alerta || !VIVAS.includes(alerta.estado) || vivaDesde(alerta) !== vinculo.desde || !item.activo) return { status: 409, error: 'Esta tarea ya se cerró: actualizá.' }
  if (!alerta.datos?.pid || !alerta.datos?.sid) return { status: 409, error: NO_SE_PUDO }
  const lugares = lugaresDe(alerta)
  const conteo = leerConteo(body.contado, lugares)
  if (conteo.error) return { status: 400, error: conteo.error }

  let aprobar = esAdmin(perfil)
  if (!aprobar) {
    const ap = await (deps.interruptores || interruptoresDeMarcas)([alerta.store], { conMotor: conectar })
    aprobar = !aprobacionesDeMarca(ap, alerta.store).conteo
  }
  const m = await (deps.motor || motorDeAjustes)()
  const r = await conectar(alerta.store, 'Agenda › Verificar stock', async (pg) => {
    const variante = { product_id: Number(alerta.datos.pid), size_id: Number(alerta.datos.sid) }
    const stock = {}
    for (const l of lugares) stock[l.deposito] = [...(await m.nivelesDe(pg, l.deposito, [variante])).values()][0] ?? 0
    const diferencias = diferenciasDe(conteo.filas, stock)
    if (!diferencias.length) return { hechos: [] }
    if (!estaConfirmada(diferencias, body.confirmadas)) return { diferencias }
    const hechos = []
    for (const dif of diferencias) {
      const a = await ajustar(pg, m, { alerta, usuario, dif, aprobar })
      if (!a.ok) {
        console.error('[verificar-stock]', a.error)
        return { status: 409, error: NO_SE_PUDO }
      }
      hechos.push({ ...a, ...dif })
    }
    return { hechos }
  })
  if (r.status) return r
  if (r.diferencias) return { ok: true, mensaje: '', diferencias: r.diferencias }
  const pendientes = r.hechos.filter((h) => !h.aplicado)
  if (pendientes.length) return { ok: true, mensaje: `Ajuste N° ${pendientes.map((h) => h.numero).join(', ')} pendiente de aprobación.` }

  // Cerrar la alerta y apagar la tarea. Si esto fallara tras un ajuste, la alerta se cierra sola en la próxima lectura.
  const ahora = new Date().toISOString()
  const nota = notaDeConteo(conteo.filas, r.hechos.map((h) => h.numero))
  const cierre = accionSobre(alerta, 'resolver', { quien: usuario, nota, ahora })
  const cambios = r.hechos.length ? { ...cierre.cambios, como: 'se_corrigio' } : cierre.cambios
  const { error: e1 } = await sb.from('alertas').update(cambios).eq('id', alerta.id).eq('estado', alerta.estado)
  if (e1) throw new Error(e1.message)
  // El tilde, a nombre de quien contó y con lo contado (pisa el que se hubiera puesto sin contar).
  const { error: e2 } = await sb.from('agenda_hechos').upsert([{ item_id: item.id, fecha: item.regla.fecha, usuario, nota, hecho_at: ahora }], { onConflict: 'item_id,fecha' })
  if (e2) console.error('[verificar-stock] tilde', e2.message)
  const { error: e3 } = await sb.from('agenda_items').update({ activo: false }).eq('id', item.id)
  if (e3) throw new Error(e3.message)
  return { ok: true, mensaje: r.hechos.length ? `Stock ajustado: ${r.hechos.map((h) => `${h.sistema} → ${h.contado}`).join(' · ')}` : 'Coincide con el stock.' }
}
