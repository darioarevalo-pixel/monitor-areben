// Zattia y Stunned en un solo cobro (`d59f1f3e`; Bruno, 25-dic: «Lo simple»): arma las DOS ventas de un pedido.
//
//   POST ?recurso=caja { action: 'confirmar-dos-marcas', id, ventas: [{ linea, items, pagos, total }], total, email?, nota?, pagaCon?, encargada? }
//        → { ventas: [zattia, stunned], espera? }   (`espera`: por transferencia, las dos como UN cobro)
//
// 🔑 Cada marca hace SU cuenta con el mismo núcleo que «confirmar» (promos, % de la forma de pago, redondeo): si mañana una marca
// tiene otro descuento, cambian su ticket y el total. Las dos entran en el mismo insert: las dos o ninguna.
// 🔑 La llave es `caja_dos_marcas()` (`sql/migrate-caja-dos-marcas.sql`): sin la migración la Caja ⛔ lo ofrece y esto contesta 409.
//
// ⛔ Archivo `_`: NO es una ruta, entra por `api/_caja.js`.
import { randomUUID } from 'node:crypto'
import { armarVentaGN, aPagarDe, cobro, exigirCuentas, exigirFeria, idsDeFeria, medioDeCuenta, montoAEsperar, nombreParaTicket, renglones } from '../lib/caja/core.core.js'
import { aplicarPromos } from '../lib/caja/promos.core.js'
import { exigirConjuntos, marcaDe as marcaDeConjunto } from '../lib/caja/conjuntos.core.js'
import { destinoPorCorte } from '../lib/caja/corte-caja.core.js'
import { errorDelPuesto } from '../lib/caja/puesto.core.js'
import { pidePinDeVenta } from '../lib/caja/pin-venta.core.js'
import { fechaLocal } from '../lib/caja/gn.core.js'
import { aTexto, rebajasAMano, renglonGuardado } from '../lib/caja/guardar.core.js'
import { repartirPagaCon } from '../lib/caja/dos-marcas.core.js'

const LINEAS = ['zattia', 'stunned']
const centavos = (n) => Math.round(n * 100) / 100

/** ¿Está la migración, y prendido? Cualquier error = no: la Caja sigue cobrando de a una marca. */
export async function dosMarcasPrendido(sb, store) {
  if (store !== 'zattia') return false
  try {
    const { data, error } = await sb.rpc('caja_dos_marcas')
    return !error && data === true
  } catch { return false }
}

/** El pedido con la forma que manda la pantalla, o `{ error }`. Una venta de cada marca, primero la de Zattia. */
export function leerPedido(b) {
  const ventas = Array.isArray(b.ventas) ? b.ventas : []
  if (ventas.length !== 2 || ventas.some((v, i) => !v || v.linea !== LINEAS[i] || !Array.isArray(v.items) || !v.items.length || !Array.isArray(v.pagos) || !v.pagos.length)) {
    return { error: 'Recargá la Caja: la venta mixta (Zattia - Stunned) llegó incompleta.' }
  }
  // Lo que ⛔ se reparte entre dos ventas se cobra por separado (Bruno, 25-dic).
  if (ventas.some((v) => v.items.some((it) => it && it.gift)) || b.giftPagos != null || b.saldoPago != null || b.publicidad != null || b.descuentoVenta != null || b.cero != null) {
    return { error: 'Forma de pago no válida para venta mixta (Zattia - Stunned): cobralas por separado.' }
  }
  return { ventas }
}

/**
 * Las dos filas de `caja_venta`, listas para el insert, o `{ status, error, … }`. ⛔ Guarda nada.
 * @param {any} o `b` el pedido ya leído (`leerPedido`), y lo que la Caja sabe leer (`deps`)
 */
export async function armarDosMarcas({ id, ventas, b, email, store, marca, reglas, turno, perfil, deps }) {
  const kits = await deps.conjuntos().catch((e) => ({ error: e && e.message }))
  if (!kits.conjuntos && ventas.some((v) => v.items.some((it) => marcaDeConjunto(it)))) {
    console.error('[caja] conjuntos al cobrar:', kits.error || 'sin conexión al motor')
    return { status: 503, error: 'No se pudieron leer las bikinis de Areben Gestión: la venta NO se guardó. Probá de nuevo en un momento.' }
  }
  let partes
  try {
    const medios = new Set()
    partes = ventas.map((v) => {
      // La línea la pone el servidor (abajo se comprueba contra el producto): con reglas comerciales, cada prenda cobra con las de SU marca.
      const crudos = v.items.map((it) => ({ ...it, linea: v.linea, categorias: Array.isArray(it && it.categorias) ? it.categorias.slice(0, 30).map((x) => String(x).slice(0, 80)) : [] }))
      if (kits.conjuntos) exigirConjuntos(crudos, kits.conjuntos)
      const conPromo = aplicarPromos({ items: crudos, promos: reglas.promos, feriaIds: idsDeFeria(reglas), hoy: fechaLocal(new Date()) })
      const filas = renglones(conPromo.items)
      const descuentoVenta = conPromo.venta ? { tipo: 'pesos', valor: conPromo.venta.pesos, sinFeria: true } : null
      for (const p of v.pagos) {
        const medio = medioDeCuenta(p && p.cuenta, reglas)
        if (!medio) throw new Error(`La cuenta ${p && p.cuenta} no es una forma de pago de la Caja.`)
        medios.add(medio)
      }
      return { linea: v.linea, items: v.items, pagos: v.pagos, pide: Number(v.total), conPromo, filas, descuentoVenta, aPagar: aPagarDe(filas, reglas, descuentoVenta) }
    })
    if (medios.size !== 1) throw new Error('La venta mixta (Zattia - Stunned) va con una sola forma de pago.')
    if (partes.some((p) => !(p.aPagar > 0))) throw new Error('Una marca queda en $0 en la venta mixta (Zattia - Stunned): cobralas por separado.')
    const aPagar = centavos(partes.reduce((s, p) => s + p.aPagar, 0))
    const usaPromo = partes.some((p) => p.pagos.some((x) => Number(x.cuenta) === reglas.medios.credito.promo))
    const promoCreditoHoy = usaPromo ? await deps.promoCreditoHoy() : false
    for (const p of partes) {
      exigirFeria({ filas: p.filas, pagos: p.pagos, reglas })
      exigirCuentas({ filas: p.filas, pagos: p.pagos, reglas, descuentoVenta: p.descuentoVenta, promoCreditoHoy, aPagar })
      p.c = cobro({ filas: p.filas, pagos: p.pagos, reglas, descuentoVenta: p.descuentoVenta })
    }
  } catch (e) {
    return { status: 400, error: e.message }
  }
  const total = centavos(partes.reduce((s, p) => s + p.c.total, 0))
  if (Number(b.total) !== total || partes.some((p) => p.pide !== p.c.total)) {
    return { status: 409, error: `El total de la pantalla ($${b.total}) no coincide con el del servidor ($${total}). Recargá la Caja: puede haber cambiado un descuento.`, total }
  }

  // La marca de cada renglón sale del PRODUCTO, ⛔ de la pantalla, y las dos tienen que vender ya por Areben Gestión.
  try {
    const cortes = await deps.cortes()
    for (const p of partes) {
      p.guardados = p.filas.map((f, i) => renglonGuardado(f, p.items[i], p.conPromo.items[i].promos))
      p.lineas = await deps.lineasDelTicket(p.guardados)
      p.aDonde = destinoPorCorte({ cortes, lineas: p.lineas })
    }
  } catch (e) {
    console.error('[caja] destino del ticket:', e && e.message)
    return { status: 503, error: 'No se pudo saber si estas marcas ya venden por Areben Gestión: la venta NO se guardó. Probá de nuevo en un momento.' }
  }
  for (const p of partes) {
    if (p.aDonde.error || p.lineas.some((l) => l !== p.linea)) return { status: 400, error: 'Recargá la Caja: un producto quedó en la otra marca.' }
    if (p.aDonde.destino !== 'erp') return { status: 400, error: 'La venta mixta (Zattia - Stunned) todavía no está disponible: cobralas por separado.' }
    const malPuesto = errorDelPuesto(turno, p.aDonde.destino)
    if (malPuesto) return { status: 400, error: malPuesto }
  }

  // 🔑 Sin stock: UN PIN por el cobro, con lo que falta de las dos.
  const deposito = await deps.deposito()
  for (const p of partes) {
    p.faltan = []
    if (!pidePinDeVenta(p.aDonde.destino, p.aDonde.marca)) continue
    const f = await deps.faltan(p.aDonde.marca, deposito, p.guardados).catch((e) => ({ error: e && e.message }))
    if ('error' in f) console.warn('[caja] no se pudo leer el stock de Areben Gestión:', f.error)
    else p.faltan = f
  }
  const faltan = partes.flatMap((p) => p.faltan)
  let autoriza = null
  if (faltan.length) {
    if (!b.encargada) return { status: 409, error: 'El sistema dice que no hay stock: autoriza la encargada.', sinStock: true, faltan }
    const a = await deps.autorizar(b.encargada.persona, b.encargada.pin)
    if (!('autoriza' in a)) return { status: a.status, error: a.error, sinStock: true, faltan }
    autoriza = a.autoriza
  }

  const espera = centavos(partes.reduce((s, p) => s + montoAEsperar(p.c.pagos, reglas), 0))
  const nota = aTexto(b.nota, 300)
  const pagaCon = b.pagaCon == null || b.pagaCon === '' ? null : Number(b.pagaCon)
  const conCuanto = repartirPagaCon(pagaCon, partes.map((p) => p.c.total))
  const ids = [id, randomUUID()]
  const filas = partes.map((p, i) => {
    const payload = armarVentaGN({ filas: p.filas, pagos: p.c.pagos, modoLocal: marca.modoLocal, integrationId: ids[i], fecha: fechaLocal(new Date()), email, cajera: perfil.name || null })
    return {
      id: ids[i], store, estado: espera > 0 ? 'esperando_pago' : 'borrador',
      // La clienta manda UNA transferencia por el total: la espera la primera (`sql/migrate-caja-dos-marcas.sql`).
      espera_monto: espera > 0 && i === 0 ? espera : null,
      renglones: p.guardados.map((f, j) => ({ ...f, linea: p.lineas[j] })), pagos: p.c.pagos.map((x) => ({ ...x, nombre: nombreParaTicket(x.cuenta, reglas) })),
      subtotal: p.c.subtotal, total: p.c.total, paga_con: conCuanto[i], email, payload: p.faltan.length ? { ...payload, autoriza } : payload,
      usuario: perfil.name || null, turno_id: turno.id, destino: 'erp',
      a_mano: { venta: 0, ...rebajasAMano(p.filas, p.conPromo.items, p.guardados), ...(nota ? { nota } : {}), junta: { id: ids[1 - i], primera: i === 0, total } },
    }
  })
  return { filas }
}
