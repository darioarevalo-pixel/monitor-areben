/**
 * EL AJUSTE DE STOCK CON MOTIVO (paso 7, sesión B; Bruno 18-oct: «el conteo va al libro, ⛔ Excel; admin aprueba»). Lo usa
 * la pestaña `erp › Ajustes` del monitor (copia del motor, `scripts/traer-motor.mjs`). Las tablas son sql/026.
 *
 * 🔑 Hasta el corte GN sirve y el ERP es la PRUEBA ⇒ el ajuste mueve SÓLO el libro (⛔ GN, ⛔ TN). La lista de trabajo es lo
 * que la conciliación marca «El ERP dice otro stock» (TN = GN y el libro aparte) y las ventas con PIN (`detalle.contar`):
 * se cuenta la prenda y el libro pasa a lo contado.
 *
 * Dos pasos: `crearAjuste` lo deja `para_aprobar` con la foto del libro (`antes`) de cada renglón; `aprobarAjuste` escribe
 * un movimiento `ajuste` por renglón con la `diferencia` de ese momento (una venta entre el conteo y la aprobación ⛔ la
 * cambia: el libro ya la descontó, y la estantería también). `rechazarAjuste` lo cierra sin mover nada.
 *
 * Motivos (DECISIONES 8 + sesión A 25-oct): `conteo` da lo CONTADO (diferencia = contado − libro); los demás dan la cantidad
 * que SALE o la que se mueve, con signo (`otro`, con texto obligatorio). ⛔ ingreso ni cambio. Cada motivo tiene su categoría de
 * gasto (`CATEGORIAS`) y cada renglón guarda el COSTO real de la prenda (tabla de costos; sin costo ⇒ 0 y `sin_costo`).
 * `canje` y `consumible` nacen `aplicado` (INSTANTANEOS); los demás esperan al admin.
 */

import { costosDe } from '../venta/costo.mjs'

export const MOTIVOS = {
  conteo: 'Conteo',
  fallado: 'Fallado',
  canje: 'Influencer / canje',
  regalo: 'Regalo / sorteo / donación',
  otro: 'Otro',
  consumible: 'Consumible (se gastó en la sesión de fotos)',
  muestra_cliente: 'Muestra a cliente',
  faltante_robo: 'Faltante o robo',
  uso_interno: 'Uso interno',
  devolucion_proveedor: 'Devolución a proveedor',
  no_volvio: 'No volvió',
}
/** Los que sacan prendas del stock: la cantidad va en negativo. */
const SOLO_SALEN = new Set(['fallado', 'canje', 'regalo', 'consumible', 'muestra_cliente', 'faltante_robo', 'uso_interno', 'devolucion_proveedor', 'no_volvio'])
/** Los que arma SÓLO un flujo del motor, ⛔ una pantalla de ajustes: `no_volvio` lo arma `resolverVuelta` (Bruno 12-dic). */
const DEL_FLUJO = { no_volvio: 'vuelta' }
/**
 * A qué gasto va cada motivo (Bruno 25-oct). `conteo` y `otro` ⇒ pérdida / sin categoría. Se guarda en el ajuste el día
 * que se arma (sql/047): cambiar esta tabla ⛔ reescribe el pasado.
 */
export const CATEGORIAS = {
  canje: 'marketing', consumible: 'marketing', muestra_cliente: 'marketing', regalo: 'marketing',
  fallado: 'perdida', faltante_robo: 'perdida', conteo: 'perdida',
  uso_interno: 'operativo', devolucion_proveedor: 'sin_gasto',
  no_volvio: 'postventa',   // Bruno 12-dic: «otro que seria gasto seria este de postventa»
  otro: null,
}
/** Los que ⛔ esperan a un admin: los hace el flujo operativo (canje, cierre de una sesión de fotos). El resto, como siempre. */
export const INSTANTANEOS = new Set(['canje', 'consumible'])
export const FUENTES = ['mano', 'conciliacion', 'contar', 'salida', 'vuelta']
export const MAX_RENGLONES = 500
/** Un conteo del módulo de Depósito (el del Excel para GN) más nuevo que esto sobre la misma prenda ⇒ aviso. */
const CONTEO_RECIENTE_MS = 3 * 864e5

const falla = (codigo, mensaje, campo) => ({ ok: false, error: campo ? { codigo, mensaje, campo } : { codigo, mensaje } })
const entero = (x) => (typeof x === 'number' || (typeof x === 'string' && x.trim() !== '')) && Number.isInteger(Number(x))
const claveDe = (r) => `${r.product_id}:${r.size_id}`

/**
 * El ajuste listo para escribir: `{ ok, ajuste, renglones }` o `{ ok: false, error }`. Puro.
 * @param {any} e `{ linea, deposito, motivo, detalle?, fuente?, usuario, renglones: [{ product_id, size_id, sku?, barcode?, contado? | cantidad? }] }`
 * @param {{ empresa_id: string, depositos: string[], niveles: Map<string, number>, costos?: Map<number, { costo: number, fuente: string }> }} ctx
 *   el libro de ese depósito, por variante, y el costo por producto (`costosDe`)
 */
export function armarAjuste(e, { empresa_id, depositos, niveles, costos = new Map(), devuelveCanje = false, instantaneo = false }) {
  if (!e || typeof e !== 'object') return falla('ENTRADA_INVALIDA', 'Falta el ajuste')
  const usuario = String(e.usuario ?? '').trim()
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién hace el ajuste', 'usuario')
  if (!MOTIVOS[e.motivo]) return falla('ENTRADA_INVALIDA', `Motivo desconocido: ${e.motivo}`, 'motivo')
  const detalle = String(e.detalle ?? '').trim() || null
  if (e.motivo === 'otro' && (!detalle || detalle.length < 3)) return falla('ENTRADA_INVALIDA', 'Con motivo «Otro» hay que escribir por qué', 'detalle')
  const fuente = e.fuente ?? 'mano'
  if (!FUENTES.includes(fuente)) return falla('ENTRADA_INVALIDA', `Fuente desconocida: ${fuente}`, 'fuente')
  if (DEL_FLUJO[e.motivo] && fuente !== DEL_FLUJO[e.motivo]) return falla('ENTRADA_INVALIDA', `«${MOTIVOS[e.motivo]}» lo arma otro trámite, ⛔ un ajuste a mano`, 'motivo')
  if (!depositos.includes(e.deposito)) return falla('ENTRADA_INVALIDA', `Depósito desconocido para ${e.linea}: ${e.deposito}`, 'deposito')
  const entrada = Array.isArray(e.renglones) ? e.renglones : []
  if (!entrada.length) return falla('ENTRADA_INVALIDA', 'El ajuste no tiene prendas', 'renglones')
  if (entrada.length > MAX_RENGLONES) return falla('ENTRADA_INVALIDA', `Más de ${MAX_RENGLONES} prendas en un ajuste: partilo`, 'renglones')

  const vistas = new Set()
  const renglones = []
  for (const r of entrada) {
    if (!entero(r?.product_id) || !entero(r?.size_id)) return falla('ENTRADA_INVALIDA', 'Una prenda sin variante', 'renglones')
    const k = claveDe(r)
    if (vistas.has(k)) return falla('ENTRADA_INVALIDA', `La prenda ${r.sku || k} está dos veces`, 'renglones')
    vistas.add(k)
    const antes = niveles.get(k) ?? 0
    let contado = null
    let diferencia
    if (e.motivo === 'conteo') {
      if (!entero(r.contado) || Number(r.contado) < 0) return falla('ENTRADA_INVALIDA', `Lo contado de ${r.sku || k} tiene que ser un número entero, 0 o más`, 'renglones')
      contado = Number(r.contado)
      diferencia = contado - antes
    } else {
      if (!entero(r.cantidad) || Number(r.cantidad) === 0) return falla('ENTRADA_INVALIDA', `Falta la cantidad de ${r.sku || k}`, 'renglones')
      diferencia = Number(r.cantidad)
      if (SOLO_SALEN.has(e.motivo) && diferencia > 0 && !(devuelveCanje && e.motivo === 'canje')) return falla('ENTRADA_INVALIDA', `«${MOTIVOS[e.motivo]}» saca prendas: la cantidad va en negativo (${r.sku || k})`, 'renglones')
      // Un ajuste de CIERRE de una salida (`sin_movimiento`) ⛔ toca el libro: la prenda ya salió con la salida ⇒ el nivel no importa.
      if (!e.sin_movimiento && antes + diferencia < 0) return falla('QUEDA_NEGATIVO', `${r.sku || k}: el libro tiene ${antes} en ${e.deposito} y el ajuste saca ${-diferencia}. Si la prenda está, primero hay que contarla`, 'renglones')
    }
    if (diferencia === 0) continue   // el conteo coincide con el libro: ⛔ hay nada que mover
    const c = costos.get(Number(r.product_id))
    renglones.push({
      n: renglones.length + 1, empresa_id, product_id: Number(r.product_id), size_id: Number(r.size_id),
      sku: r.sku ?? null, barcode: r.barcode ?? null, antes, contado, diferencia,
      costo_unitario: c ? c.costo : 0, costo_fuente: c ? c.fuente : 'sin_costo',
    })
  }
  if (!renglones.length) return falla('SIN_DIFERENCIAS', 'Lo contado coincide con el libro: no hay nada que ajustar')
  return {
    ok: true,
    ajuste: {
      empresa_id, linea: e.linea, deposito: e.deposito, motivo: e.motivo, detalle, fuente, creado_por: usuario, sin_movimiento: e.sin_movimiento === true,
      ref: e.ref == null || e.ref === '' ? null : String(e.ref).slice(0, 120),
      categoria_gasto: CATEGORIAS[e.motivo] ?? null, estado: INSTANTANEOS.has(e.motivo) || instantaneo ? 'aplicado' : 'para_aprobar',
    },
    renglones,
  }
}

/** Los movimientos del libro de un ajuste aprobado: uno por renglón, tipo `ajuste` (sql/026). Puro. */
export function movimientosDe(ajuste, renglones, ahora) {
  return renglones.map((r) => ({
    linea: ajuste.linea, product_id: r.product_id, size_id: r.size_id, sku: r.sku, barcode: r.barcode,
    deposito: ajuste.deposito, cantidad: r.diferencia, tipo: 'ajuste', origen: 'ajuste',
    clave: `${ajuste.id}:${r.n}`, origen_ref: `${ajuste.id}:${r.n}`,
    ocurrido_en: ahora.toISOString(), hora_exacta: true, grupo: `ajuste:${ajuste.id}`,
    detalle: { ajuste: ajuste.numero, motivo: ajuste.motivo },
  }))
}

// ── Con la base ─────────────────────────────────────────────────────────────────────────────────

const q = async (db, sql, params = []) => (await db.query(sql, params)).rows

async function enTransaccion(db, fn) {
  await db.query('begin')
  try {
    const r = await fn()
    await db.query(r && r.ok ? 'commit' : 'rollback')
    return r
  } catch (e) {
    await db.query('rollback').catch(() => {})
    throw e
  }
}

/**
 * El depósito canónico del `ubicacion` de un conteo («Deposito Minorista» ⇒ `deposito_minorista`). El monitor copia esta
 * carpeta sola (⛔ `lib/depositos.mjs`) ⇒ la regla va acá: en las dos bases el canónico es el nombre de GN en minúscula, con
 * `_` (ver POR_NOMBRE allá; Zattia trae `Deposito ` con espacio al final).
 */
const canonico = (ubicacion) => String(ubicacion ?? '').trim().toLowerCase().replace(/\s+/g, '_')

/** El libro de un depósito, por variante: lo que hay en la estantería según el ERP. */
export async function nivelesDe(db, deposito, variantes) {
  if (!variantes.length) return new Map()
  const filas = await q(db, `select product_id, size_id, coalesce(sum(cantidad), 0)::int as nivel from stock_movimiento
    where deposito = $1 and (product_id, size_id) in (select * from unnest($2::bigint[], $3::bigint[])) group by 1, 2`,
  [deposito, variantes.map((v) => Number(v.product_id)), variantes.map((v) => Number(v.size_id))])
  return new Map(filas.map((r) => [claveDe(r), r.nivel]))
}

/**
 * Los conteos del módulo de Depósito (`conteos_deposito`, el del Excel para GN) de los últimos días que tocan estas
 * prendas en este depósito. Ese conteo ENTRA SOLO al libro (`ajuste_conteo`, lib/fuentes/conteos.mjs) con la vuelta del
 * proyector ⇒ si todavía ⛔ entró, ajustar acá encima lo cuenta dos veces. Se avisa, ⛔ se frena. Una base sin la tabla ⇒ [].
 */
async function conteosRecientes(db, deposito, renglones, ahora) {
  const [{ hay }] = await q(db, `select to_regclass('conteos_deposito') is not null as hay`)
  if (!hay) return []
  const codigos = new Set(renglones.flatMap((r) => [r.barcode, r.sku].filter(Boolean).map(String)))
  if (!codigos.size) return []
  const desde = new Date(ahora.getTime() - CONTEO_RECIENTE_MS).toISOString()
  const conteos = await q(db, `select id, ubicacion, coalesce(fecha_aplicado, created_at) as cuando, detalle from conteos_deposito
    where coalesce(fecha_aplicado, created_at) >= $1`, [desde])
  const avisos = []
  for (const c of conteos) {
    if (canonico(c.ubicacion) !== deposito) continue
    for (const d of Array.isArray(c.detalle) ? c.detalle : []) {
      if (!Number(d.diferencia ?? 0)) continue
      const cod = [d.barcode, d.sku].filter(Boolean).map(String).find((x) => codigos.has(x))
      if (cod) avisos.push({ codigo: 'CONTEO_DE_DEPOSITO_RECIENTE', conteo: Number(c.id), cuando: new Date(c.cuando).toISOString(), codigo_prenda: cod })
    }
  }
  return avisos
}

async function contexto(db, linea) {
  const [m] = await q(db, 'select empresa_id from marca where id = $1', [linea])
  if (!m) return null
  // Sólo los ACTIVOS (sql/058): al Evento apagado ⛔ entra ni sale nada. Sin la 058, todos.
  const todos = await q(db, `select id, coalesce((to_jsonb(d) ->> 'activo')::boolean, true) as activo from deposito d where marca = $1`, [linea])
  return { empresa_id: m.empresa_id, depositos: todos.filter((d) => d.activo).map((d) => d.id), apagados: todos.filter((d) => !d.activo).map((d) => d.id) }
}

/**
 * Arma el ajuste y lo deja `para_aprobar` (⛔ mueve el libro todavía). Devuelve `{ ok, ajuste: { id, numero, … }, renglones, avisos }`.
 * @param {import('pg').ClientBase} db @param {any} e la entrada de `armarAjuste` @param {{ ahora?: Date }} [op]
 */
export async function crearAjuste(db, e, op = {}) {
  const yaGuardado = async () => {
    const [previo] = await q(db, 'select * from stock_ajuste where linea = $1 and ref = $2', [e.linea, String(e.ref).slice(0, 120)])
    return previo ? { ok: true, ya: true, ajuste: previo, renglones: [], avisos: [], movimientos: 0 } : null
  }
  let r
  try {
    r = await enTransaccion(db, () => guardarAjuste(db, e, op))
  } catch (err) {
    // Dos pedidos con el mismo `ref` a la vez: el segundo pierde contra el índice único y devuelve el que ganó.
    if (err?.code !== '23505' || !e?.ref) throw err
    const ganador = await yaGuardado()
    if (!ganador) throw err
    return ganador
  }
  // 🔴 También puede perder ANTES del índice: con la última unidad, el que ganó ya la sacó y a éste le da QUEDA_NEGATIVO.
  if (!r.ok && e?.ref) return (await yaGuardado()) ?? r
  return r
}

/**
 * Un canje cancelado con la prenda todavía acá (Bruno 9-nov): vuelve al libro lo que sacó su ajuste, al mismo depósito y con el
 * mismo costo, así el gasto de marketing se compensa. Sólo los ajustes de DESPUÉS del corte: los de antes (la baja la hizo la
 * venta de GN; A-13 y A-14 movieron el libro de más y el alineo ya lo pisó) ⛔ tienen qué devolver. Se puede repetir (`ref`).
 * @param {import('pg').ClientBase} db @param {{ canje_id: number|string, usuario: string }} e @param {{ ahora?: Date }} [op]
 * @returns {Promise<{ ok: true, ajustes: number[] } | { ok: false, error: { codigo: string, mensaje: string } }>}
 */
export async function devolverCanje(db, e, { ahora = new Date() } = {}) {
  if (!entero(e?.canje_id)) return falla('ENTRADA_INVALIDA', 'Falta el canje', 'canje_id')
  const id = Number(e.canje_id)
  const originales = await q(db, `select a.* from stock_ajuste a join erp_corte k on k.linea = a.linea
    where a.motivo = 'canje' and a.estado = 'aplicado' and a.sin_movimiento is not true and a.creado_en >= k.instante and a.ref like $1
    order by a.numero`, [`canje-${id}:%`])
  const ajustes = []
  for (const o of originales) {
    const renglones = await q(db, 'select * from stock_ajuste_renglon where ajuste_id = $1 order by n', [o.id])
    const r = await crearAjuste(db, {
      linea: o.linea, deposito: o.deposito, motivo: 'canje', usuario: e.usuario, ref: `canje-${id}-anulado:${o.deposito}`,
      detalle: `Canje cancelado: vuelve lo de A-${o.numero}`,
      renglones: renglones.map((x) => ({ product_id: x.product_id, size_id: x.size_id, sku: x.sku, barcode: x.barcode, cantidad: -x.diferencia })),
    }, { ahora, devolucionCanje: { costos: new Map(renglones.map((x) => [Number(x.product_id), { costo: Number(x.costo_unitario), fuente: x.costo_fuente }])) } })
    if (!r.ok) return r
    ajustes.push(Number(r.ajuste.numero))
  }
  return { ok: true, ajustes }
}

/** `crearAjuste` SIN transacción propia: la abre quien llama (el cierre de una salida arma varios juntos). */
/**
 * `instantaneo` (sólo desde el MOTOR, ⛔ de una pantalla): nace `aplicado` aunque el motivo espere a un admin. Lo usa el pedido
 * mayorista al que le FALTA una prenda mientras se arma (Bruno 18-nov): ya se sabe que ⛔ está, y esperar la aprobación dejaría el
 * libro con una unidad que la tienda podría vender.
 */
export async function guardarAjuste(db, e, { ahora = new Date(), devolucionCanje = null, instantaneo = false, costos: costosDados = null } = {}) {
  const ctx = await contexto(db, e?.linea)
  if (!ctx) return falla('ENTRADA_INVALIDA', `Línea desconocida: ${e?.linea}`, 'linea')
  // Con `ref` el ajuste es idempotente (sql/050): repetir el pedido devuelve el que ya está. ⛔ se nombra la columna sin `ref`.
  const ref = e.ref == null || e.ref === '' ? null : String(e.ref).slice(0, 120)
  if (ref) {
    const [previo] = await q(db, 'select * from stock_ajuste where linea = $1 and ref = $2', [e.linea, ref])
    if (previo) return { ok: true, ya: true, ajuste: previo, renglones: [], avisos: [], movimientos: 0 }
  }
  const variantes = Array.isArray(e.renglones) ? e.renglones.filter((r) => entero(r?.product_id) && entero(r?.size_id)) : []
  const niveles = await nivelesDe(db, e.deposito, variantes)
  const costos = devolucionCanje?.costos ?? costosDados ?? await costosDe(db, [...new Set(variantes.map((v) => Number(v.product_id)))])
  const armado = armarAjuste(e, { ...ctx, niveles, costos, devuelveCanje: Boolean(devolucionCanje), instantaneo: instantaneo === true })
  if (!armado.ok) return armado
  const [n] = await q(db, `insert into stock_ajuste_numero (linea, ultimo) values ($1, 1)
    on conflict (linea) do update set ultimo = stock_ajuste_numero.ultimo + 1 returning ultimo`, [e.linea])
  // `sin_movimiento` es de sql/048: sólo se nombra la columna cuando hace falta ⇒ un ajuste común ⛔ depende de esa migración.
  const sin = armado.ajuste.sin_movimiento === true
  const [a] = await q(db, `insert into stock_ajuste (empresa_id, linea, numero, deposito, motivo, detalle, fuente, estado, creado_por, creado_en, categoria_gasto${sin ? ', sin_movimiento' : ''}${ref ? ', ref' : ''})
    values ($1, $2, $3, $4, $5, $6, $7, 'para_aprobar', $8, $9, $10${sin ? ', true' : ''}${ref ? ', $11' : ''}) returning *`,
  [ctx.empresa_id, e.linea, Number(n.ultimo), armado.ajuste.deposito, armado.ajuste.motivo, armado.ajuste.detalle, armado.ajuste.fuente, armado.ajuste.creado_por, ahora.toISOString(), armado.ajuste.categoria_gasto, ...(ref ? [ref] : [])])
  await db.query(`insert into stock_ajuste_renglon (ajuste_id, n, empresa_id, product_id, size_id, sku, barcode, antes, contado, diferencia, costo_unitario, costo_fuente)
    select $1, n, empresa_id, product_id, size_id, sku, barcode, antes, contado, diferencia, costo_unitario, costo_fuente
    from jsonb_to_recordset($2::jsonb) as x(n int, empresa_id text, product_id bigint, size_id bigint, sku text, barcode text, antes int, contado int, diferencia int, costo_unitario numeric, costo_fuente text)`,
  [a.id, JSON.stringify(armado.renglones)])
  const avisos = await conteosRecientes(db, armado.ajuste.deposito, armado.renglones, ahora)
  for (const r of armado.renglones) if (r.costo_fuente === 'sin_costo' && r.diferencia < 0 && armado.ajuste.categoria_gasto !== 'sin_gasto') avisos.push({ codigo: 'SIN_COSTO', product_id: r.product_id, size_id: r.size_id, sku: r.sku })
  // Los que hace el flujo operativo (canje, consumible) ⛔ esperan: el libro se mueve en la misma transacción, a nombre de quien lo cargó.
  if (armado.ajuste.estado === 'aplicado') {
    const aplicado = await aplicar(db, a, armado.renglones.map((r) => ({ ...r, ajuste_id: a.id })), a.creado_por, ahora)
    return { ok: true, ajuste: { ...a, estado: 'aplicado', resuelto_por: a.creado_por, resuelto_en: ahora.toISOString() }, renglones: armado.renglones, avisos: [...avisos, ...aplicado.avisos], movimientos: aplicado.movimientos }
  }
  return { ok: true, ajuste: a, renglones: armado.renglones, avisos }
}

async function leerParaResolver(db, id) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id ?? ''))) return falla('ENTRADA_INVALIDA', 'Falta el ajuste', 'ajuste_id')
  const [a] = await q(db, 'select * from stock_ajuste where id = $1 for update', [id])
  if (!a) return falla('NO_ENCONTRADO', 'No está ese ajuste')
  if (a.estado !== 'para_aprobar') return falla('YA_RESUELTO', `El ajuste A-${a.numero} ya está ${a.estado}`)
  return { ok: true, ajuste: a }
}

/**
 * Aprueba: escribe en el libro un movimiento `ajuste` por renglón (en UNA transacción) y lo marca `aplicado`.
 * `avisos` trae los renglones cuyo libro se movió desde que se armó (ventas en el medio): la diferencia ⛔ cambia.
 * @param {import('pg').ClientBase} db @param {{ ajuste_id: string, usuario: string }} e @param {{ ahora?: Date }} [op]
 */
export async function aprobarAjuste(db, e, { ahora = new Date() } = {}) {
  return enTransaccion(db, async () => {
    const usuario = String(e?.usuario ?? '').trim()
    if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién aprueba', 'usuario')
    const l = await leerParaResolver(db, e?.ajuste_id)
    if (!l.ok) return l
    const a = l.ajuste
    const renglones = (await q(db, 'select * from stock_ajuste_renglon where ajuste_id = $1 order by n', [a.id]))
      .map((r) => ({ ...r, product_id: Number(r.product_id), size_id: Number(r.size_id) }))
    const r = await aplicar(db, a, renglones, usuario, ahora)
    return { ok: true, ajuste: { id: a.id, numero: a.numero, estado: 'aplicado' }, movimientos: r.movimientos, avisos: r.avisos }
  })
}

/**
 * Escribe en el libro un movimiento por renglón y marca el ajuste `aplicado`. SIN transacción propia: la abre quien llama
 * (`aprobarAjuste`, o `crearAjuste` para los INSTANTANEOS). `avisos` = renglones cuyo libro se movió desde que se armó.
 */
async function aplicar(db, a, renglones, usuario, ahora) {
  const ahoraNivel = await nivelesDe(db, a.deposito, renglones)
  const avisos = []
  for (const r of renglones) {
    const hoy = ahoraNivel.get(claveDe(r)) ?? 0
    if (hoy !== r.antes) avisos.push({ codigo: 'LIBRO_SE_MOVIO', product_id: r.product_id, size_id: r.size_id, sku: r.sku, antes: r.antes, ahora: hoy })
  }
  const movimientos = a.sin_movimiento ? [] : movimientosDe(a, renglones, ahora)
  if (movimientos.length) await db.query(`insert into stock_movimiento (linea, product_id, size_id, sku, barcode, deposito, cantidad, tipo, origen, clave, origen_ref, ocurrido_en, hora_exacta, grupo, detalle)
    select linea, product_id, size_id, sku, barcode, deposito, cantidad, tipo, origen, clave, origen_ref, ocurrido_en, hora_exacta, grupo, detalle
    from jsonb_populate_recordset(null::stock_movimiento, $1::jsonb)`, [JSON.stringify(movimientos)])
  await db.query(`update stock_ajuste set estado = 'aplicado', resuelto_por = $2, resuelto_en = $3 where id = $1`, [a.id, usuario, ahora.toISOString()])
  return { movimientos: movimientos.length, avisos }
}

/** Rechaza sin mover nada; el motivo es obligatorio (queda a la vista de quien lo armó). */
export async function rechazarAjuste(db, e, { ahora = new Date() } = {}) {
  return enTransaccion(db, async () => {
    const usuario = String(e?.usuario ?? '').trim()
    const motivo = String(e?.motivo ?? '').trim()
    if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién rechaza', 'usuario')
    if (motivo.length < 3) return falla('ENTRADA_INVALIDA', 'Falta por qué se rechaza', 'motivo')
    const l = await leerParaResolver(db, e?.ajuste_id)
    if (!l.ok) return l
    await db.query(`update stock_ajuste set estado = 'rechazado', resuelto_por = $2, resuelto_en = $3, rechazo = $4 where id = $1`, [l.ajuste.id, usuario, ahora.toISOString(), motivo])
    return { ok: true, ajuste: { id: l.ajuste.id, numero: l.ajuste.numero, estado: 'rechazado' } }
  })
}

/**
 * ¿Este ajuste aplicado se puede ELIMINAR? Puro. Sólo los que se hacen a mano (pantalla de Ajustes, sin `ref`) y los del Conteo de
 * depósito (`ref` `conteo:…`). Los que arma OTRO flujo se deshacen desde ese flujo, ⛔ acá: el canje (`canje-…`, se cancela el
 * canje y `devolverCanje` devuelve la prenda), el reemplazo de un reclamo (`devolucion-…`), el faltante del pedido mayorista
 * (`pedido-faltante:…`) y el cierre de una salida (`sin_movimiento`: ⛔ movió el libro, lo movió la salida).
 * Los de ANTES del corte de la línea tampoco: el corte alineó el libro con GN encima de ellos ⇒ deshacerlos lo descuadra.
 * @returns {null | { codigo: string, mensaje: string }} null = se puede
 */
export function porQueNoSeElimina(a, corte) {
  if (a.estado === 'eliminado') return { codigo: 'YA_RESUELTO', mensaje: `El ajuste A-${a.numero} ya está eliminado` }
  if (a.estado !== 'aplicado') return { codigo: 'NO_APLICADO', mensaje: `El ajuste A-${a.numero} no está aplicado (${a.estado}): no movió el stock` }
  if (a.sin_movimiento || (a.ref && !String(a.ref).startsWith('conteo:'))) return { codigo: 'DE_OTRO_FLUJO', mensaje: `El ajuste A-${a.numero} lo armó otro trámite (${a.ref || 'una salida'}): se deshace desde ahí` }
  if (!corte || new Date(a.resuelto_en ?? a.creado_en) < new Date(corte)) return { codigo: 'ANTES_DEL_CORTE', mensaje: `El ajuste A-${a.numero} es de antes del corte: el corte ya igualó el stock con GN` }
  return null
}

/** Los movimientos CONTRARIOS de un ajuste que se elimina: misma clave + `#2` (la clave suma 0), uno por renglón. Puro. */
export function contrariosDe(ajuste, renglones, ahora) {
  return movimientosDe(ajuste, renglones, ahora).map((m, i) => ({
    ...m, cantidad: -m.cantidad, clave: `${m.clave}#2`, origen_ref: `${ajuste.id}:${renglones[i].n}:eliminado`,
    detalle: { ...m.detalle, eliminado: true },
  }))
}

/**
 * ELIMINA un ajuste aplicado (Bruno 18-nov: «deshacer un ajuste y que no genere registro»; sólo Admin, lo frena el monitor). El libro es
 * inmutable ⇒ escribe el movimiento contrario de cada renglón y marca el ajuste `eliminado` (sql/091): ⛔ nace un ajuste nuevo. Frena si
 * el stock de hoy quedaría negativo (lo que entró ya se vendió). En UNA transacción, con el ajuste bloqueado.
 * @param {import('pg').ClientBase} db @param {{ ajuste_id: string, usuario: string }} e @param {{ ahora?: Date }} [op]
 */
export async function eliminarAjuste(db, e, { ahora = new Date() } = {}) {
  return enTransaccion(db, async () => {
    const usuario = String(e?.usuario ?? '').trim()
    if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién elimina', 'usuario')
    if (!/^[0-9a-f-]{36}$/i.test(String(e?.ajuste_id ?? ''))) return falla('ENTRADA_INVALIDA', 'Falta el ajuste', 'ajuste_id')
    const [a] = await q(db, 'select * from stock_ajuste where id = $1 for update', [e.ajuste_id])
    if (!a) return falla('NO_ENCONTRADO', 'No está ese ajuste')
    const [corte] = await q(db, 'select instante from erp_corte where linea = $1', [a.linea])
    const no = porQueNoSeElimina(a, corte?.instante ?? null)
    if (no) return falla(no.codigo, no.mensaje)
    const renglones = (await q(db, 'select * from stock_ajuste_renglon where ajuste_id = $1 order by n', [a.id]))
      .map((r) => ({ ...r, product_id: Number(r.product_id), size_id: Number(r.size_id) }))
    const hoy = await nivelesDe(db, a.deposito, renglones)
    for (const r of renglones) {
      const queda = (hoy.get(claveDe(r)) ?? 0) - r.diferencia
      if (queda < 0) return falla('QUEDA_NEGATIVO', `${r.sku || claveDe(r)}: el ajuste sumó ${r.diferencia} en ${a.deposito} y hoy hay ${hoy.get(claveDe(r)) ?? 0}; eliminarlo lo deja en ${queda}`)
    }
    const movimientos = contrariosDe(a, renglones, ahora)
    if (movimientos.length) await db.query(`insert into stock_movimiento (linea, product_id, size_id, sku, barcode, deposito, cantidad, tipo, origen, clave, origen_ref, ocurrido_en, hora_exacta, grupo, detalle)
      select linea, product_id, size_id, sku, barcode, deposito, cantidad, tipo, origen, clave, origen_ref, ocurrido_en, hora_exacta, grupo, detalle
      from jsonb_populate_recordset(null::stock_movimiento, $1::jsonb)`, [JSON.stringify(movimientos)])
    await db.query(`update stock_ajuste set estado = 'eliminado', eliminado_por = $2, eliminado_en = $3 where id = $1`, [a.id, usuario, ahora.toISOString()])
    return { ok: true, ajuste: { id: a.id, numero: a.numero, estado: 'eliminado' }, movimientos: movimientos.length }
  })
}

/** Los ajustes de una línea (los más nuevos primero: el número es por línea), con sus renglones. Una base sin la 026 ⇒ `{ sinTablas: true }`. */
export async function ajustesDe(db, { linea, estado = null, limite = 100 }) {
  const [{ hay }] = await q(db, `select to_regclass('stock_ajuste') is not null as hay`)
  if (!hay) return { sinTablas: true, ajustes: [] }
  const ajustes = await q(db, `select a.*, coalesce((select jsonb_agg(to_jsonb(r) order by r.n) from stock_ajuste_renglon r where r.ajuste_id = a.id), '[]') as renglones
    from stock_ajuste a where a.linea = $1 and ($2::text is null or a.estado = $2) order by a.numero desc limit $3`,
  [linea, estado, Math.min(Number(limite) || 100, 500)])
  // Los que esperan aprobación traen el libro de AHORA en cada renglón (`ahora`): si se movió desde que se contó, el admin
  // lo ve ANTES de aprobar (una venta de una prenda que el conteo ⛔ vio).
  for (const a of ajustes.filter((x) => x.estado === 'para_aprobar')) {
    const hoy = await nivelesDe(db, a.deposito, a.renglones)
    for (const r of a.renglones) r.ahora = hoy.get(claveDe(r)) ?? 0
  }
  return { sinTablas: false, ajustes }
}
