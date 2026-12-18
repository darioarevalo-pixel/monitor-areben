/**
 * EL CAMBIO CON ENVÍO: etiqueta, «Enviar a preparar» y CIERRE (sql/108; Bruno 14/18-dic-2026, Tablero 2557 parte 4).
 *
 *   guardarEtiqueta      transporte, retorno y código de seguimiento. Se corrige hasta enviar a preparar; primero, el cobro
 *   enviarAPreparar      ⛔ vuelve atrás: le pone el número (`CB-1001`) y desde ahí Logística lo ve (`listarCambiosExternos`)
 *   marcarPreparado · cerrarCambioEnvio     ⛔ de una pantalla: los trae la lectura de Logística (`lib/logistica/lectura.mjs`)
 *
 * CERRAR, en una transacción: la venta tipo `cambio` (lo que tenía en negativo, lo nuevo a precio de lista) · baja el Físico de lo nuevo (hasta
 * ahí seguía APARTADO) · la plata del cambio pasa a esa venta con la fecha en que entró (la vista `cambio_envio_plata` deja afuera al
 * `cerrado` ⇒ ⛔ se cuenta dos veces) · lo que ⛔ vuelve, a gasto de post-venta al costo de la venta original.
 * 🔑 Lo que ⛔ vuelve ⛔ entra al libro: su renglón va sin movimiento y `detalle.no_vuelve` se lo dice a `invariantes.mjs`.
 */
import { armarCambioEnviado } from './armar.mjs'
import { CAMINOS_DE, enTransaccion, TRANSPORTES, unCambio } from './cambio-envio.mjs'
import { anotar, sobre } from './cambio-envio-plata.mjs'
import { cambiosEnLogistica, frenoEnviar, frenoEtiqueta, leerSeguimiento, VENTA_DE_CAMBIO } from './cambio-envio.core.mjs'
import { escribir, insertar, leerConf, leerParaCambiar, ponerCosto } from './registrar.mjs'
import { guardarAjuste } from '../stock/ajuste.mjs'

const q = async (db, sql, p = []) => (db.q ? db.q(sql, p) : (await db.query(sql, p)).rows)
const falla = (codigo, mensaje, campo) => ({ ok: false, error: campo ? { codigo, mensaje, campo } : { codigo, mensaje } })
const pesos = (x) => Math.round(Number(x) * 100) / 100

/** ¿La base tiene la 108? Sin ella el cambio se carga y se cobra como hasta ahora. */
export const hayCierre = async (db) => (await q(db, `select exists (select 1 from information_schema.columns
  where table_schema = current_schema() and table_name = 'cambio_envio' and column_name = 'enviado_en') as hay`))[0].hay
const conCierre = async (db, fn) => ((await hayCierre(db)) ? fn() : falla('FALTA_LA_TABLA', 'Todavía no disponible.'))

/** La etiqueta: `{ id, marca, usuario, ref, transporte, camino?, seguimiento }`. */
export const guardarEtiqueta = (db, e) => conCierre(db, () => sobre(db, e, {}, async (l, x) => {
  const freno = frenoEtiqueta(l.c)
  if (freno) return falla('FALTA_COBRO', freno)
  if (!TRANSPORTES.includes(e.transporte)) return falla('ENTRADA_INVALIDA', 'Falta el transporte', 'transporte')
  const camino = e.camino ?? l.c.camino, seguimiento = leerSeguimiento(e.seguimiento)
  if (!CAMINOS_DE[l.c.marca]?.includes(camino)) return falla('ENTRADA_INVALIDA', 'Ese retorno no corresponde', 'camino')
  if (!seguimiento) return falla('ENTRADA_INVALIDA', 'El código de seguimiento no es válido', 'seguimiento')
  const antes = { transporte: l.c.transporte, camino: l.c.camino, seguimiento: l.c.seguimiento }, despues = { transporte: e.transporte, camino, seguimiento }
  if (JSON.stringify(antes) === JSON.stringify(despues)) return falla('SIN_CAMBIO', 'Ya está así')
  const [otro] = await q(db, `select v.numero::int from cambio_envio c join venta v on v.id = c.venta_id where c.seguimiento = $1 and c.id <> $2 and c.estado <> 'cancelado' limit 1`, [seguimiento, l.c.id])
  if (otro) return falla('ETIQUETA_REPETIDA', `Ese código ya está en el cambio de la venta ${otro.numero}`, 'seguimiento')
  await q(db, 'update cambio_envio set transporte = $2, camino = $3, seguimiento = $4 where id = $1', [l.c.id, e.transporte, camino, seguimiento])
  await anotar(db, l, x, { que: 'etiqueta', detalle: { antes, despues } })
  return { ok: true }
}))

/**
 * Enviar a preparar. `seguimiento`: el que vio quien confirma (si lo corrigieron en el medio ⇒ `CAMBIO_LA_ETIQUETA`).
 * 🔒 Con la salida a Logística apagada (`cambiosEnLogistica`) ⛔ envía nada: diría «enviado» de algo que el depósito ⛔ ve.
 */
export const enviarAPreparar = (db, e, { abierto = cambiosEnLogistica() } = {}) => conCierre(db, () => (!abierto ? falla('TODAVIA_NO', 'Todavía no disponible.') : sobre(db, e, {}, async (l, x) => {
  if (l.v.estado !== 'confirmada') return falla('ANULADA', `La venta ${l.v.numero} está anulada`)
  const freno = frenoEnviar(l.c)
  if (freno) return falla(frenoEtiqueta(l.c) ? 'FALTA_COBRO' : l.c.seguimiento ? 'FALTA_DIRECCION' : 'FALTA_ETIQUETA', freno)
  if (e.seguimiento != null && leerSeguimiento(e.seguimiento) !== l.c.seguimiento) return falla('CAMBIO_LA_ETIQUETA', 'La etiqueta cambió: volvé a abrir la ventana', 'seguimiento')
  const [{ n }] = await q(db, `select nextval('cambio_envio_numero_seq')::int as n`)
  await q(db, 'update cambio_envio set numero = $2, enviado_por = $3, enviado_en = now() where id = $1', [l.c.id, n, x.usuario])
  await anotar(db, l, x, { que: 'enviado', detalle: { numero: n, deposito: l.c.deposito } })
  return { ok: true, numero: n }
})))

const porNumero = async (db, marca, numero) => (await q(db, 'select id::text, estado, preparado_en from cambio_envio where marca = $1 and numero = $2', [marca, numero]))[0]

/** Logística lo tiene listo. Repetible. */
export async function marcarPreparado(db, { marca, numero, en, usuario }) {
  if (!(await hayCierre(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  const c = await porNumero(db, marca, numero)
  if (!c) return falla('NO_ENCONTRADA', 'Ese cambio no existe')
  if (c.preparado_en || c.estado === 'cerrado') return { ok: true, ya_existia: true }
  return sobre(db, { id: c.id, marca, usuario, ref: `preparado:${numero}` }, { enviado: true }, async (l, x) => {
    await q(db, 'update cambio_envio set preparado_en = $2 where id = $1', [l.c.id, en])
    await anotar(db, l, x, { que: 'preparado', detalle: { en: new Date(en).toISOString() } })
    return { ok: true }
  })
}

/** Salió: el cambio pasa a ser una venta. Repetible: cerrado devuelve lo que quedó. */
export async function cerrarCambioEnvio(db, { marca, numero, en, usuario }) {
  if (!(await hayCierre(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  const quien = String(usuario ?? '').trim().slice(0, 100)
  if (!quien || Number.isNaN(Date.parse(en))) return falla('ENTRADA_INVALIDA', 'Falta quién o cuándo salió')
  const c0 = await porNumero(db, marca, numero)
  if (!c0) return falla('NO_ENCONTRADA', 'Ese cambio no existe')
  return enTransaccion(db, async () => {
    // Primero la VENTA y después el cambio, como crear, cobrar, cancelar y anular.
    const [{ venta_id }] = await q(db, 'select venta_id::text from cambio_envio where id = $1', [c0.id])
    const original = await leerParaCambiar(db, venta_id)
    await q(db, 'select 1 from cambio_envio where id = $1 for update', [c0.id])
    const c = await unCambio(db, c0.id)
    if (c.estado === 'cerrado') return { ok: true, ya_existia: true, cambio: c }
    if (c.estado !== 'en_curso') return falla('CANCELADO', 'El cambio está cancelado')
    if (original.venta.estado !== 'confirmada') return falla('ANULADA', `La venta ${original.venta.numero} está anulada`)

    const plata = await q(db, `select * from cambio_envio_pago where cambio_id = $1 and que in ('cobro', 'devolucion') order by en, id`, [c.id])
    const armada = armarCambioEnviado(c, await leerConf(db, marca), original, { pagos: plata.filter((p) => p.que === 'cobro'), en, origen_ref: `${VENTA_DE_CAMBIO}${c.id}` })
    if (!armada.ok) return armada
    const avisos = []
    await ponerCosto(db, armada.lineas, avisos)
    const venta = await escribir(db, armada)
    // La diferencia a favor que ya se devolvió: con su fecha, en la venta del cambio.
    await insertar(db, 'venta_devolucion', plata.filter((p) => p.que === 'devolucion').map((p) => devolucionDe(venta, p)))
    let gasto = null
    if (c.camino === 'novuelve') {
      const r = await gastoDePostventa(db, c, armada.lineas.filter((l) => l.cantidad < 0), { venta, original: original.venta, usuario: quien })
      if (!r.ok) return r
      gasto = r.gasto
    }
    await q(db, `update cambio_envio set estado = 'cerrado', cerrado_en = $2, venta_cambio_id = $3, actualizado_en = now() where id = $1`, [c.id, new Date(en).toISOString(), venta.id])
    // ⛔ el monto del gasto: es el COSTO y el historial lo ve todo el equipo. Está en el ajuste.
    await anotar(db, { v: original.venta, c }, { usuario: quien, ref: `cerrado:${numero}` }, { que: 'cerrado', detalle: { en: new Date(en).toISOString(), venta: venta.numero, ...(gasto ? { gasto_ajuste: gasto.ajuste } : {}) } })
    return { ok: true, venta: { id: venta.id, numero: venta.numero }, movimientos: armada.movimientos.length, gasto, avisos, cambio: await unCambio(db, c.id) }
  })
}

/** Una salida de plata del cambio como `venta_devolucion` de su venta. */
export const devolucionDe = (venta, p) => ({
  id: p.id, empresa_id: venta.empresa_id, marca: venta.marca, venta_id: venta.id, forma: 'plata', cuenta_cobro_id: p.cuenta_cobro_id, medio: p.medio, cuenta_real_id: p.cuenta_real_id,
  monto: Number(p.monto), prueba: venta.prueba, usuario: p.usuario, ocurrida_en: p.cobrado_en, creado_en: new Date().toISOString(),
})

/** Lo que la clienta se queda: un `no_volvio` (gasto de post-venta) al costo con que se VENDIÓ, sin tocar el libro. */
async function gastoDePostventa(db, c, devueltas, { original, usuario }) {
  const porVariante = new Map()
  for (const l of devueltas) {
    const k = `${l.product_id}:${l.size_id}`, p = porVariante.get(k)
    if (p) p.cantidad += l.cantidad
    else porVariante.set(k, { product_id: l.product_id, size_id: l.size_id, sku: l.sku, barcode: l.barcode, cantidad: l.cantidad })
  }
  const costos = new Map(devueltas.filter((l) => l.costo_unitario != null).map((l) => [l.product_id, { costo: l.costo_unitario, fuente: l.costo_fuente || 'costo' }]))
  const r = await guardarAjuste(db, {
    linea: c.marca, deposito: c.deposito, motivo: 'no_volvio', fuente: 'vuelta', sin_movimiento: true, usuario,
    detalle: `Venta ${original.numero}: cambio CB-${c.numero}, no vuelve`, ref: `cambio-envio:${c.id}`, renglones: [...porVariante.values()],
  }, { instantaneo: true, costos })
  if (!r.ok) return r
  return { ok: true, gasto: { ajuste: Number(r.ajuste.numero), monto: pesos(devueltas.reduce((s, l) => s - l.cantidad * Number(l.costo_unitario ?? 0), 0)) } }
}

/** Los cambios enviados a preparar, para `GET /internal-orders` (`lib/ext/rutas.mjs`), el más nuevo primero. */
export async function cambiosParaLogistica(db, { marca, desde = null, limit, offset }) {
  if (!(await hayCierre(db))) return { total: 0, filas: [] }
  const p = [marca, desde]
  const DONDE = `c.marca = $1 and c.enviado_en is not null and ($2::timestamptz is null or c.enviado_en >= $2)`
  const [{ total }] = await q(db, `select count(*)::int as total from cambio_envio c where ${DONDE}`, p)
  if (!total || offset >= total || limit < 1) return { total, filas: [] }
  const filas = await q(db, `select c.id::text, c.numero, c.prueba, c.transporte, c.deposito, c.destino, c.enviado_en, cl.nombre as cliente, cl.doc, cl.whatsapp, v.numero::int as venta, o.numero::text as orden_tn,
      (select jsonb_agg(jsonb_build_object('product_id', l.product_id, 'size_id', l.size_id, 'sku', coalesce(nullif(l.sku, ''), va.sku), 'barcode', coalesce(nullif(l.barcode, ''), va.barcode), 'diferencia', -l.cantidad,
          'nombre', p.nombre, 'talle', va.talle, 'ubicacion', u.texto) order by l.n)
        from cambio_envio_linea l left join variante va on va.empresa_id = c.empresa_id and va.product_id = l.product_id and va.size_id = l.size_id
          left join producto p on p.empresa_id = c.empresa_id and p.id = l.product_id
          left join ubicacion u on u.linea = c.marca and u.deposito = c.deposito and u.product_id = l.product_id and u.size_id = l.size_id
        where l.cambio_id = c.id and l.lado = 'entra') as renglones
    from cambio_envio c join venta v on v.id = c.venta_id left join cliente cl on cl.id = v.cliente_id left join tn_orden o on v.origen_ref = o.tienda || ':' || o.tn_id
    where ${DONDE} order by c.numero desc limit $3 offset $4`, [...p, limit, offset])
  return { total, filas }
}
