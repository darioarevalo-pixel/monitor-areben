/**
 * EL CIERRE SE AJUSTA SOLO al corregir una venta de una caja ya cerrada (Bruno 24-dic-2026). Envuelve las correcciones de `api/_erp.js`:
 * mira cuánto efectivo ponía la venta en cada caja, corrige, y rehace las cerradas (`api/_caja-cierre.js`, la cuenta del cierre).
 * ⛔ Archivo `_`: NO es una ruta.
 *
 * 🔑 La corrección manda: si el ajuste falla, queda hecha igual, la respuesta dice `cajas: [{ codigo, ajustada: false }]` y ERP › Cajas
 * muestra «Sin ajustar».
 *
 * CANCELAR una venta de la Caja cobrada en efectivo, con esa caja ya cerrada:
 *   · «Devolver la plata» y SÍ salió de la caja de hoy ⇒ la cerrada ⛔ cambia; en la de hoy se carga la salida.
 *   · «Devolver la plata» y NO ⇒ se ajusta la cerrada.
 *   · «Dejar saldo a favor» ⇒ la plata quedó en el cajón: la cerrada ⛔ cambia.
 * Un pedido web o un cambio cancelado ⛔ tiene dónde anotar eso (⛔ hay `caja_venta`): ⛔ se ajusta solo, la caja queda «Sin ajustar».
 */
import { createClient } from '@supabase/supabase-js'
import { cfgDeMarca } from './_recepciones-base.js'
import { lecturaDelCierre } from './_caja-cierre.js'
import { reglasGuardadas } from './_caja-reglas.js'
import { marcaDeCaja, tokenDe } from '../lib/caja/marcas.core.js'
import { usuarioDe } from '../lib/caja/cierre.core.js'

const MARCAS = ['bdi', 'zattia']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** La lectura del cierre de esa marca, con sus reglas guardadas. */
function lecturaDe(marca, deps = {}) {
  if (deps.lectura) return deps.lectura
  const { url, key } = cfgDeMarca(marca)
  const sb = deps.sb || createClient(url, key)
  const caja = marcaDeCaja(marca)
  return { sb, ...lecturaDelCierre({ sb, store: marca, token: tokenDe(caja.tokenVentas, process.env), tokenLectura: tokenDe(caja.tokenLectura, process.env), leerConfig: async () => ({ reglas: await reglasGuardadas(sb, marca, caja) }) }) }
}

/** La caja de la venta, para la ficha. null si ⛔ aplica o si falla. */
export async function cierreDeLaVenta({ marca, id }, deps) {
  if (!MARCAS.includes(marca) || !UUID.test(id)) return null
  try { return await lecturaDe(marca, deps).cierreParaLaFicha(id) } catch (e) { console.error('[erp] cierre de la venta', e?.message ?? e); return null }
}

/** @param {{ marca: string, ventaId: string, perfil: any }} x @param {() => Promise<any>} corregir la corrección, que devuelve `{ status, error }` o lo hecho */
export async function conAjusteDeCaja({ marca, ventaId, perfil }, corregir, deps) {
  if (!MARCAS.includes(marca) || !UUID.test(String(ventaId || ''))) return corregir()
  let l = null, antes = null
  try { l = lecturaDe(marca, deps); antes = await l.aportesDeVenta(ventaId) } catch (e) { console.error('[erp] caja de la venta', e?.message ?? e) }
  const r = await corregir()
  if (!r || r.status || !antes) return r
  const cajas = await l.ajustarPorVenta({ ventaId, antes, por: perfil?.name || null, porUsuario: usuarioDe(perfil) })
  return cajas.length ? { ...r, cajas } : r
}

/**
 * @param {{ marca: string, body: any, perfil: any }} x
 * @param {(enCaja: boolean) => Promise<any>} cancelar la cancelación; `enCaja` = la plata ⛔ salió del cajón de esa venta
 */
export async function cancelarConCaja({ marca, body, perfil }, cancelar, deps) {
  const ventaId = String(body?.ventaId || '')
  if (!MARCAS.includes(marca) || !UUID.test(ventaId)) return cancelar(false)
  let l, antes, hoy = null
  try {
    l = lecturaDe(marca, deps)
    antes = await l.aportesDeVenta(ventaId)
  } catch (e) {
    console.error('[erp] caja de la venta', e?.message ?? e)
    return { status: 503, error: 'No se pudo leer la caja de la venta: volvé a intentar.' }
  }
  const cerrada = antes.find((x) => x.principal && x.turno.cerrado_en && x.efectivo > 0)
  if (!cerrada?.deCaja) return cancelar(false)
  const plata = body?.devolucion?.forma === 'plata'
  if (plata && typeof body.cajaDeHoy !== 'boolean') return { status: 400, error: 'Falta decir si salió plata de la caja de hoy.' }
  if (plata && body.cajaDeHoy) {
    hoy = await l.turnoDe()
    if (!hoy) return { status: 409, error: 'No hay una caja abierta.' }
  }
  const enCaja = !plata || !!hoy
  const r = await cancelar(enCaja)
  if (!r || r.status) return r
  if (hoy) {
    const m = await l.sb.from('caja_turno_mov').insert({ turno_id: hoy.id, tipo: 'salida', monto: cerrada.efectivo, motivo: `Venta #${cerrada.numero} cancelada`, usuario: perfil?.name || null, usuario_cuenta: usuarioDe(perfil) })
    if (m.error) { console.error(`[erp] salida de la venta ${cerrada.numero}:`, m.error.message); return { ...r, salidaSinCargar: cerrada.efectivo } }
    return { ...r, salida: cerrada.efectivo }
  }
  if (enCaja) return r
  const cajas = await l.ajustarPorVenta({ ventaId, antes, por: perfil?.name || null, porUsuario: usuarioDe(perfil) })
  return cajas.length ? { ...r, cajas } : r
}
