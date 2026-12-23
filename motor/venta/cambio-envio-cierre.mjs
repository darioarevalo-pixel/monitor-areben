/**
 * EL CAMBIO CON ENVÍO: etiquetas, «Enviar a preparar», SALIDA, RECIBIR y CIERRE (sql/108 y sql/121; Bruno 14/18-dic-2026, Tablero 2557 partes 4 y 5).
 *
 *   guardarEtiqueta      transporte, código de seguimiento y PDF. Se corrige hasta enviar a preparar; primero, el cobro. «Vuelve primero» lleva
 *                        dos, la de vuelta y la de ida, juntas o separadas
 *   enviarAPreparar      ⛔ vuelve atrás: le pone el número (`CB-1001`) y desde ahí Logística lo ve (`listarCambiosExternos`)
 *   marcarPreparado · cerrarCambioEnvio     ⛔ de una pantalla: los trae la lectura de Logística (`lib/logistica/lectura.mjs`)
 *   recibirCambio        el viejo llegó: entra al stock de DONDE llegó, para vender o con falla
 *   noVolvioCambio       ⛔ llegó nunca (logística inversa): gasto de post-venta y se cierra. Lo hace Administración
 *
 * Cuándo se CIERRA (Bruno 18-dic: «se cierra cuando vuelve el producto y lo recibimos»): No vuelve y Vuelve primero, cuando sale el nuevo; la
 * logística inversa, al recibir el viejo (o «No volvió»).
 * SALIR, en una transacción: la venta tipo `cambio` (lo que tenía en negativo, lo nuevo a precio de lista) · baja el Físico de lo nuevo (hasta
 * ahí seguía APARTADO) · la plata del cambio pasa a esa venta con la fecha en que entró (la vista `cambio_envio_plata` deja afuera al que ya
 * tiene venta ⇒ ⛔ se cuenta dos veces) · lo que ⛔ vuelve, a gasto de post-venta al costo de la venta original.
 * 🔑 El renglón de lo que tenía la clienta va SIN movimiento, siempre: `detalle.no_vuelve` / `detalle.vuelta_aparte` se lo dice a
 * `invariantes.mjs`. Lo que vuelve entra con su propio movimiento (grupo `cambio-envio:<id>`): puede llegar antes que exista la venta, o a otro lado.
 */
import { armarCambioEnviado, mueveStock } from './armar.mjs'
import { enTransaccion, hayVuelta, TRANSPORTES, unCambio } from './cambio-envio.mjs'
import { anotar, sobre } from './cambio-envio-plata.mjs'
import { cambiosEnLogistica, envioNuestro, esFalla, esRedespacho, frenoEnviar, frenoEtiqueta, esperaVuelta, frenoRecibir, frenoRetorno, leerSeguimiento, RECIBE_EN, VENTA_DE_CAMBIO } from './cambio-envio.core.mjs'
import { escribir, insertar, insertarMovimientos, leerConf, leerParaCambiar, ponerCosto } from './registrar.mjs'
import { guardarAjuste } from '../stock/ajuste.mjs'
import { registrarGasto } from '../gasto/gasto.mjs'
import { faltaRecibir, leerRenglones, peorEstado, unidades } from '../posventa/recepcion.core.mjs'
import { entraRecibido, guardarRecepcion, hayRecepcion, vezDe } from '../posventa/recepcion.mjs'

const q = async (db, sql, p = []) => (db.q ? db.q(sql, p) : (await db.query(sql, p)).rows)
const falla = (codigo, mensaje, campo) => ({ ok: false, error: campo ? { codigo, mensaje, campo } : { codigo, mensaje } })
const pesos = (x) => Math.round(Number(x) * 100) / 100

/** ¿La base tiene la 108? Sin ella el cambio se carga y se cobra como hasta ahora. */
export const hayCierre = async (db) => (await q(db, `select exists (select 1 from information_schema.columns
  where table_schema = current_schema() and table_name = 'cambio_envio' and column_name = 'enviado_en') as hay`))[0].hay
const conCierre = async (db, fn) => ((await hayCierre(db)) ? fn() : falla('FALTA_LA_TABLA', 'Todavía no disponible.'))

/** El PDF que se sube al monitor: una URL, ⛔ el archivo. */
const leerArchivo = (v) => (typeof v === 'string' && /^https:\/\/[^\s"<>]{8,600}$/.test(v) ? v : null)
/** Las dos etiquetas: qué columnas lleva cada una y cómo llega en la entrada. */
const ETIQUETAS = [{ col: 'seguimiento', url: 'etiqueta_url', archivo: 'archivo' }, { col: 'seguimiento_vuelta', url: 'etiqueta_vuelta_url', archivo: 'archivo_vuelta' }]

/**
 * La etiqueta: `{ id, marca, usuario, ref, transporte, seguimiento?, archivo?, seguimiento_vuelta?, archivo_vuelta? }`. Lo que ⛔ viene queda como
 * estaba. `*_vuelta`: sólo en «Vuelve primero», hasta que se recibe. `archivo`: la URL del PDF (null = sin PDF).
 */
export const guardarEtiqueta = (db, e) => conCierre(db, () => sobre(db, e, {}, async (l, x) => {
  const freno = frenoEtiqueta(l.c)
  if (freno) return falla('FALTA_COBRO', freno)
  if (!TRANSPORTES.includes(e.transporte)) return falla('ENTRADA_INVALIDA', 'Falta el transporte', 'transporte')
  const noVa = frenoRetorno({ ...l.c, transporte: e.transporte })
  if (noVa) return falla('RETORNO', noVa, 'transporte')
  const antes = { transporte: l.c.transporte }, despues = { transporte: e.transporte }, poner = { transporte: e.transporte }
  for (const k of ETIQUETAS) {
    const vuelta = k.col === 'seguimiento_vuelta'
    if (e[k.col] === undefined && e[k.archivo] === undefined) continue
    if (vuelta && l.c.camino !== 'primero') return falla('ENTRADA_INVALIDA', 'Este cambio lleva una sola etiqueta', k.col)
    if (vuelta && l.c.recibido_en) return falla('YA_VOLVIO', 'El producto ya volvió')
    const codigo = e[k.col] === undefined ? l.c[k.col] : leerSeguimiento(e[k.col])
    if (!codigo) return falla('ENTRADA_INVALIDA', 'El código de seguimiento no es válido', k.col)
    if (codigo !== l.c[k.col]) {
      const [otro] = await q(db, `select v.numero::int from cambio_envio c join venta v on v.id = c.venta_id
        where $1 in (c.seguimiento, to_jsonb(c)->>'seguimiento_vuelta') and (c.id <> $2 or $3) and c.estado <> 'cancelado' limit 1`, [codigo, l.c.id, l.c[vuelta ? 'seguimiento' : 'seguimiento_vuelta'] === codigo])
      if (otro || (vuelta && codigo === poner.seguimiento)) return falla('ETIQUETA_REPETIDA', otro ? `Ese código ya está en el cambio de la venta ${otro.numero}` : 'Las dos etiquetas tienen el mismo código', k.col)
    }
    antes[k.col] = l.c[k.col]; despues[k.col] = poner[k.col] = codigo
    if (e[k.archivo] !== undefined) {
      const url = e[k.archivo] == null ? null : leerArchivo(e[k.archivo])
      if (e[k.archivo] != null && !url) return falla('ENTRADA_INVALIDA', 'El archivo de la etiqueta no es válido', k.archivo)
      // ⛔ la dirección del archivo en el historial: lleva los datos de la clienta. Sólo si hay.
      if (url !== l.c[k.url]) { antes[k.archivo] = !!l.c[k.url]; despues[k.archivo] = !!url; poner[k.url] = url; despues.archivo_nuevo = true }
    }
  }
  if (Object.keys(poner).length === 1 && !l.c.seguimiento && !l.c.seguimiento_vuelta) return falla('ENTRADA_INVALIDA', 'El código de seguimiento no es válido', 'seguimiento')
  if (Object.entries(poner).every(([k, v]) => v === l.c[k])) return falla('SIN_CAMBIO', 'Ya está así')
  if (Object.keys(poner).some((k) => k !== 'transporte' && k !== 'seguimiento') && !(await hayVuelta(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  for (const [k, v] of Object.entries(poner)) await q(db, `update cambio_envio set ${k} = $2 where id = $1`, [l.c.id, v])
  // Desde que tiene con qué mandarlo, se espera el viejo (la alerta de los 20 días).
  if (poner.seguimiento_vuelta && !l.c.vuelta_desde) await q(db, 'update cambio_envio set vuelta_desde = now() where id = $1', [l.c.id])
  await anotar(db, l, x, { que: 'etiqueta', detalle: { antes, despues } })
  return { ok: true }
}))

/**
 * Enviar a preparar. `seguimiento`: el que vio quien confirma (si lo corrigieron en el medio ⇒ `CAMBIO_LA_ETIQUETA`).
 * 🔒 Con la salida a Logística de esa marca apagada (`cambiosEnLogistica`) ⛔ envía nada: diría «enviado» de algo que el depósito ⛔ ve.
 */
export const enviarAPreparar = (db, e, { abierto = cambiosEnLogistica(e?.marca) } = {}) => conCierre(db, () => (!abierto ? falla('TODAVIA_NO', 'Todavía no disponible.') : sobre(db, e, {}, async (l, x) => {
  if (l.v.estado !== 'confirmada') return falla('ANULADA', `La venta ${l.v.numero} está anulada`)
  const freno = frenoEnviar(l.c)
  if (freno) return falla(frenoEtiqueta(l.c) ? 'FALTA_COBRO' : !l.c.seguimiento ? 'FALTA_ETIQUETA' : l.c.camino === 'primero' && !l.c.recibido_en ? 'FALTA_RECIBIR' : 'FALTA_DIRECCION', freno)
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
  if (c.preparado_en || c.estado !== 'en_curso') return { ok: true, ya_existia: true }
  return sobre(db, { id: c.id, marca, usuario, ref: `preparado:${numero}` }, { enviado: true }, async (l, x) => {
    await q(db, 'update cambio_envio set preparado_en = $2 where id = $1', [l.c.id, en])
    await anotar(db, l, x, { que: 'preparado', detalle: { en: new Date(en).toISOString() } })
    return { ok: true }
  })
}

/** Salió: el cambio pasa a ser una venta, y se cierra salvo que falte recibir el viejo (la inversa). Repetible: devuelve lo que quedó. */
export async function cerrarCambioEnvio(db, { marca, numero, en, usuario }) {
  if (!(await hayCierre(db)) || !(await hayVuelta(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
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
    if (c.estado === 'cerrado' || c.salio_en) return { ok: true, ya_existia: true, cambio: c }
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
    let gasto = null, envioFalla = null
    if (c.camino === 'novuelve') {
      const r = await gastoDePostventa(db, c, original, { usuario: quien, porque: 'no vuelve' })
      if (!r.ok) return r
      gasto = r.gasto
    }
    // Una FALLA (parte 6c): el envío va a cargo nuestro, como gasto de la venta original (Bruno 14-dic: «el envío de una falla va como gasto»).
    // El REDESPACHO, igual: el envío es nuestro.
    if (envioNuestro(c) && Number(c.envio) > 0) {
      const g = await registrarGasto(db, { empresa_id: original.venta.empresa_id, marca: original.venta.marca, fecha: diaAR(cuandoDe(en)), tipo: 'otro', monto: Number(c.envio),
        detalle: `Envío ${esRedespacho(c) ? 'del redespacho' : 'de la falla'}: ${codigoDe(c)}, venta ${original.venta.numero}`, venta_id: original.venta.id, origen: 'automatico', prueba: original.venta.prueba, usuario: quien })
      if (!g.ok) return g
      envioFalla = g.gasto.id
    }
    const espera = esperaVuelta(c), cuando = new Date(en).toISOString()
    await q(db, `update cambio_envio set salio_en = $2, venta_cambio_id = $3, actualizado_en = now(), ${espera ? 'vuelta_desde = $2' : `estado = 'cerrado', cerrado_en = $2`} where id = $1`, [c.id, cuando, venta.id])
    // ⛔ el monto del gasto: es el COSTO y el historial lo ve todo el equipo. Está en el ajuste.
    await anotar(db, { v: original.venta, c }, { usuario: quien, ref: `cerrado:${numero}` }, { que: espera ? 'salio' : 'cerrado', detalle: { en: cuando, venta: venta.numero, ...(gasto ? { gasto_ajuste: gasto.ajuste } : {}), ...(envioFalla ? { gasto_envio: envioFalla } : {}) } })
    return { ok: true, venta: { id: venta.id, numero: venta.numero }, movimientos: armada.movimientos.length, gasto, avisos, cambio: await unCambio(db, c.id) }
  })
}

/** Una salida de plata del cambio como `venta_devolucion` de su venta. */
export const devolucionDe = (venta, p) => ({
  id: p.id, empresa_id: venta.empresa_id, marca: venta.marca, venta_id: venta.id, forma: 'plata', cuenta_cobro_id: p.cuenta_cobro_id, medio: p.medio, cuenta_real_id: p.cuenta_real_id,
  monto: Number(p.monto), prueba: venta.prueba, usuario: p.usuario, ocurrida_en: p.cobrado_en, creado_en: new Date().toISOString(),
})

/**
 * Lo que tenía la clienta, una fila por variante, con el costo con que se VENDIÓ (⛔ el de hoy). `signo`: +1 entra, −1 sale. `solo`: esos
 * renglones y cantidades (`[{ n, cantidad }]`); sin él, todo.
 */
function loQueTenia(c, original, signo, solo = null) {
  const porVariante = new Map(), costos = new Map()
  const sale = solo ? c.sale.map((s) => ({ ...s, cantidad: unidades(solo.filter((x) => Number(x.n) === Number(s.n))) })).filter((s) => s.cantidad > 0) : c.sale
  for (const s of sale) {
    const o = original.lineas.find((l) => l.id === s.linea_id), k = `${s.product_id}:${s.size_id}`, p = porVariante.get(k)
    if (p) p.cantidad += signo * Number(s.cantidad)
    else porVariante.set(k, { product_id: Number(s.product_id), size_id: Number(s.size_id), sku: s.sku, barcode: o?.barcode ?? null, cantidad: signo * Number(s.cantidad) })
    if (o?.costo_unitario != null) costos.set(Number(s.product_id), { costo: o.costo_unitario, fuente: o.costo_fuente || 'costo' })
  }
  return { renglones: [...porVariante.values()], costos }
}
const codigoDe = (c) => (c.numero ? `cambio CB-${c.numero}` : 'cambio')

/**
 * Lo que la clienta se queda (o ⛔ devolvió): un `no_volvio` (gasto de post-venta) al costo con que se VENDIÓ, sin tocar el libro.
 * En una FALLA es un «Fallado» (Bruno 21-dic, a «la funda que no vuelve, ¿Fallado o post-venta?»: «a fallado»).
 */
async function gastoDePostventa(db, c, original, { usuario, porque }) {
  // Si algo ya volvió (sql/133), el gasto es sólo lo que falta.
  const falta = faltaRecibir(c.sale, c.recepciones).map((x) => ({ n: x.n, cantidad: x.quedan }))
  const { renglones, costos } = loQueTenia(c, original, -1, c.recepciones?.length ? falta : null)
  const r = await guardarAjuste(db, {
    linea: c.marca, deposito: c.deposito, motivo: esFalla(c) ? 'fallado' : 'no_volvio', fuente: 'vuelta', sin_movimiento: true, usuario,
    detalle: `Venta ${original.venta.numero}: ${codigoDe(c)}, ${porque}`, ref: `cambio-envio:${c.id}`, renglones,
  }, { instantaneo: true, costos })
  if (!r.ok) return r
  return { ok: true, gasto: { ajuste: Number(r.ajuste.numero), monto: pesos(renglones.reduce((s, l) => s - l.cantidad * Number(costos.get(l.product_id)?.costo ?? 0), 0)) } }
}

const conVuelta = async (db, fn) => ((await hayVuelta(db)) ? fn() : falla('FALTA_LA_TABLA', 'Todavía no disponible.'))

/**
 * RECIBIR lo que vuelve (Bruno 18-dic): `{ id, marca, usuario, ref, deposito, estado: 'vender' | 'falla' }`. Entra al stock de donde llegó. Con
 * falla ⛔ queda para vender: va a un ajuste «Fallado», al costo, sin pasar por el stock (la pérdida queda igual que en cualquier fallado).
 * La inversa se cierra acá; en «Vuelve primero» habilita «Enviar a preparar».
 * Con `renglones` (`[{ n, cantidad?, estado }]`, Bruno 23-dic: «al momento de recibir, escanear la prenda») se recibe lo escaneado: `recibirEscaneado`.
 */
export const recibirCambio = (db, e) => conVuelta(db, () => sobre(db, e, { enviado: true }, async (l, x) => {
  const freno = frenoRecibir(l.c)
  if (freno) return falla(l.c.recibido_en ? 'YA_VOLVIO' : 'TODAVIA_NO', freno)
  if (!RECIBE_EN[l.c.marca]?.includes(e.deposito)) return falla('ENTRADA_INVALIDA', 'Falta a dónde llegó', 'deposito')
  // Empezado por renglones, el resto también: ⛔ entra dos veces lo que ya se recibió.
  if (e.renglones || l.c.recepciones?.length) return recibirEscaneado(db, l, x, e)
  if (!['vender', 'falla'].includes(e.estado)) return falla('ENTRADA_INVALIDA', 'Falta el estado del producto', 'estado')
  // Lo que vuelve de una FALLA ⛔ queda para vender: va a «Fallado», aunque se marque otra cosa.
  if (esFalla(l.c) && e.estado !== 'falla') return falla('ENTRADA_INVALIDA', 'Es una falla: vuelve como «Con falla».', 'estado')
  const original = await leerParaCambiar(db, l.v.id), en = new Date().toISOString()
  let ajuste = null
  if (e.estado === 'falla') {
    const { renglones, costos } = loQueTenia(l.c, original, -1)
    const r = await guardarAjuste(db, { linea: l.c.marca, deposito: e.deposito, motivo: 'fallado', fuente: 'vuelta', sin_movimiento: true, usuario: x.usuario,
      detalle: `Venta ${l.v.numero}: ${codigoDe(l.c)}, volvió con falla`, ref: `cambio-envio-falla:${l.c.id}`, renglones }, { instantaneo: true, costos })
    if (!r.ok) return r
    ajuste = Number(r.ajuste.numero)
  } else if (mueveStock({ prueba: l.v.prueba, origen: 'postventa', detalle: {} })) {
    const grupo = VENTA_DE_CAMBIO + l.c.id
    await insertarMovimientos(db, loQueTenia(l.c, original, 1).renglones.map((r, i) => ({
      linea: l.c.marca, product_id: r.product_id, size_id: r.size_id, sku: r.sku, barcode: r.barcode, deposito: e.deposito, cantidad: r.cantidad, tipo: 'cambio_entra', origen: 'motor',
      clave: `${grupo}:${i + 1}`, origen_ref: `${grupo}:${i + 1}`, ocurrido_en: en, hora_exacta: true, grupo, detalle: { venta_numero: Number(l.v.numero), ...(l.c.numero ? { cambio_envio: l.c.numero } : {}) },
    })))
  }
  await q(db, `update cambio_envio set recibido_en = $2, recibido_por = $3, recibido_deposito = $4, recibido_estado = $5, actualizado_en = now()${l.c.salio_en ? `, estado = 'cerrado', cerrado_en = $2` : ''} where id = $1`,
    [l.c.id, en, x.usuario, e.deposito, e.estado])
  await anotar(db, l, x, { que: 'recibido', detalle: { en, deposito: e.deposito, estado: e.estado, ...(l.c.salio_en ? { cierra: true } : {}), ...(ajuste ? { ajuste } : {}) } })
  return { ok: true }
}))

/**
 * Lo escaneado, producto por producto (sql/133): lo que está para vender entra al stock de donde llegó y lo que tiene falla va a «Fallado». Lo
 * que ⛔ se escaneó sigue «A recibir»; con todo recibido, el cambio sigue como siempre. En una FALLA alguno tiene que ser el de la falla.
 */
async function recibirEscaneado(db, l, x, e) {
  if (!(await hayRecepcion(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  const antes = l.c.recepciones ?? []
  const pide = e.renglones ?? faltaRecibir(l.c.sale, antes).filter((p) => p.quedan).map((p) => ({ n: p.n, cantidad: p.quedan, estado: e.estado }))
  const r = leerRenglones(pide, l.c.sale, antes, { conFalla: esFalla(l.c) })
  if (!r.ok) return falla('ENTRADA_INVALIDA', r.mensaje, r.campo)
  const original = await leerParaCambiar(db, l.v.id), en = new Date().toISOString(), vez = vezDe(antes)
  const conFalla = r.nuevas.filter((n) => n.estado === 'falla'), bien = r.nuevas.filter((n) => n.estado === 'vender')
  let ajuste = null
  if (conFalla.length) {
    const { renglones, costos } = loQueTenia(l.c, original, -1, conFalla)
    const a = await guardarAjuste(db, { linea: l.c.marca, deposito: e.deposito, motivo: 'fallado', fuente: 'vuelta', sin_movimiento: true, usuario: x.usuario,
      detalle: `Venta ${l.v.numero}: ${codigoDe(l.c)}, volvió con falla`, ref: `cambio-envio-falla:${l.c.id}${vez > 1 ? `:${vez}` : ''}`, renglones }, { instantaneo: true, costos })
    if (!a.ok) return a
    ajuste = Number(a.ajuste.numero)
  }
  if (bien.length && mueveStock({ prueba: l.v.prueba, origen: 'postventa', detalle: {} })) {
    await entraRecibido(db, { linea: l.c.marca, grupo: VENTA_DE_CAMBIO + l.c.id, vez, deposito: e.deposito, en, renglones: loQueTenia(l.c, original, 1, bien).renglones,
      detalle: { venta_numero: Number(l.v.numero), ...(l.c.numero ? { cambio_envio: l.c.numero } : {}) } })
  }
  await guardarRecepcion(db, { origen: 'cambio', caso_id: l.c.id, vez, deposito: e.deposito, nuevas: r.nuevas, usuario: x.usuario, prueba: l.v.prueba })
  const estado = peorEstado([...antes, ...r.nuevas]), cierra = r.completa && !!l.c.salio_en
  if (r.completa) {
    await q(db, `update cambio_envio set recibido_en = $2, recibido_por = $3, recibido_deposito = $4, recibido_estado = $5, actualizado_en = now()${cierra ? `, estado = 'cerrado', cerrado_en = $2` : ''} where id = $1`,
      [l.c.id, en, x.usuario, e.deposito, estado])
  } else await q(db, 'update cambio_envio set actualizado_en = now() where id = $1', [l.c.id])
  const productos = r.nuevas.map((n) => ({ nombre: l.c.sale.find((s) => Number(s.n) === n.n)?.nombre, cantidad: n.cantidad, estado: n.estado }))
  const quedan = unidades(l.c.sale) - unidades(antes) - unidades(r.nuevas)
  await anotar(db, l, x, { que: 'recibido', detalle: { en, deposito: e.deposito, estado: peorEstado(r.nuevas), productos, ...(quedan ? { quedan } : {}), ...(cierra ? { cierra: true } : {}), ...(ajuste ? { ajuste } : {}) } })
  return { ok: true, quedan }
}

/** «No volvió» (la inversa): gasto de post-venta al costo, y se cierra. Lo hace Administración; el sistema ⛔ lo cierra solo. */
export const noVolvioCambio = (db, e) => conVuelta(db, () => sobre(db, e, { enviado: true }, async (l, x) => {
  const freno = frenoRecibir(l.c)
  if (freno) return falla(l.c.recibido_en ? 'YA_VOLVIO' : 'TODAVIA_NO', freno)
  if (l.c.camino !== 'inversa') return falla('ENTRADA_INVALIDA', 'Si no vuelve, se cancela el cambio')
  const r = await gastoDePostventa(db, l.c, await leerParaCambiar(db, l.v.id), { usuario: x.usuario, porque: 'no volvió' })
  if (!r.ok) return r
  const en = new Date().toISOString()
  await q(db, `update cambio_envio set no_volvio_en = $2, no_volvio_por = $3, estado = 'cerrado', cerrado_en = $2, actualizado_en = now() where id = $1`, [l.c.id, en, x.usuario])
  await anotar(db, l, x, { que: 'no_volvio', detalle: { en, gasto_ajuste: r.gasto.ajuste } })
  return { ok: true }
}))

/** Los cambios enviados a preparar, para `GET /internal-orders` (`lib/ext/rutas.mjs`), el más nuevo primero. */
export async function cambiosParaLogistica(db, { marca, desde = null, limit, offset }) {
  if (!(await hayCierre(db))) return { total: 0, filas: [] }
  const p = [marca, desde]
  const DONDE = `c.marca = $1 and c.enviado_en is not null and ($2::timestamptz is null or c.enviado_en >= $2)`
  const [{ total }] = await q(db, `select count(*)::int as total from cambio_envio c where ${DONDE}`, p)
  if (!total || offset >= total || limit < 1) return { total, filas: [] }
  const filas = await q(db, `select c.id::text, c.numero, c.prueba, c.transporte, c.deposito, c.destino, c.enviado_en, c.camino, c.seguimiento, to_jsonb(c)->>'etiqueta_url' as etiqueta_url, cl.nombre as cliente, cl.doc, cl.whatsapp, v.numero::int as venta, o.numero::text as orden_tn,
      (select jsonb_agg(jsonb_build_object('product_id', l.product_id, 'size_id', l.size_id, 'sku', coalesce(nullif(l.sku, ''), va.sku), 'barcode', coalesce(nullif(l.barcode, ''), va.barcode), 'diferencia', -l.cantidad,
          'nombre', p.nombre, 'talle', va.talle, 'ubicacion', u.texto) order by l.n)
        from cambio_envio_linea l left join variante va on va.empresa_id = c.empresa_id and va.product_id = l.product_id and va.size_id = l.size_id
          left join producto p on p.empresa_id = c.empresa_id and p.id = l.product_id
          left join ubicacion u on u.linea = c.marca and u.deposito = c.deposito and u.product_id = l.product_id and u.size_id = l.size_id
        where l.cambio_id = c.id and l.lado = 'entra') as renglones,
      case when c.camino = 'inversa' then (select jsonb_agg(jsonb_build_object('product_id', l.product_id, 'size_id', l.size_id, 'sku', coalesce(nullif(l.sku, ''), va.sku), 'barcode', coalesce(nullif(l.barcode, ''), va.barcode),
          'producto', coalesce(p.nombre, l.nombre), 'variante', va.talle, 'cantidad', l.cantidad) order by l.n)
        from cambio_envio_linea l left join variante va on va.empresa_id = c.empresa_id and va.product_id = l.product_id and va.size_id = l.size_id
          left join producto p on p.empresa_id = c.empresa_id and p.id = l.product_id
        where l.cambio_id = c.id and l.lado = 'sale') end as vuelve
    from cambio_envio c join venta v on v.id = c.venta_id left join cliente cl on cl.id = v.cliente_id left join tn_orden o on v.origen_ref = o.tienda || ':' || o.tn_id
    where ${DONDE} order by c.numero desc limit $3 offset $4`, [...p, limit, offset])
  return { total, filas }
}

/** El día en la Argentina (AAAA-MM-DD) de una fecha. */
const diaAR = (iso) => new Date(Date.parse(iso) - 3 * 3_600_000).toISOString().slice(0, 10)
const cuandoDe = (en) => new Date(en).toISOString()
