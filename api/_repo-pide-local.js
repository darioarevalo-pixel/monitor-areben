/**
 * Reposición › «Pedir» (Bruno 30-dic-2026): lo que el Local pide a mano, en la base de Zattia (`sql/migrate-repo-pide-local.sql`).
 * Las reglas, puras, en `lib/reposicion/pide-local.core.js`. Entra por `api/_repo-armado.js`. ⛔ Archivo `_`: NO es una ruta.
 *
 * 🔑 «Para preparar» ⛔ se guarda: es un pendiente con `armado_id`. Lo que pasó se LEE del armado (`asentar`), cada vez que alguien mira:
 *    la transferencia ⛔ depende de esto, y si algo se corta la próxima lectura lo levanta.
 * 🔴 Todo lo que escribe va en una transacción con candado: dos compus del Local, o Lorena enviando mientras el Local pide.
 */
import { comoQuedo, sanearRenglon, yaPedido } from '../lib/reposicion/pide-local.core.js'

const no = (status, error) => ({ status, error })
/** Cuánto se le muestra al Local lo ya cerrado. */
const DIAS_A_LA_VISTA = 7
/** Un armado que ⛔ está puede ser uno que se está enviando AHORA: recién pasado esto se da por caído. */
const GRACIA_MS = 120_000
export const SIN_TABLA = 'Falta preparar la base para «Pedir»: hay que correr sql/migrate-repo-pide-local.sql.'

async function enTransaccion(pg, fn) {
  await pg.query('begin')
  try {
    await pg.query(`select pg_advisory_xact_lock(hashtextextended('repo-pide-local', 0))`)
    const r = await fn()
    await pg.query(r?.status ? 'rollback' : 'commit')
    return r
  } catch (e) {
    await pg.query('rollback').catch(() => {})
    if (e?.code === '42P01') return no(500, SIN_TABLA)
    throw e
  }
}
const vivos = async (pg, linea) => (await pg.query(`select * from repo_pide_local where linea = $1 and estado = 'pendiente' order by creado_en, id`, [linea])).rows

/**
 * Pone al día lo que iba con una reposición. Transferida: lo que salió, salió. Reemplazada o descartada: vuelve a esperar.
 * `leerArmados(ids)` lee `repo_armado`. ⛔ Es idempotente por el candado: el segundo ya no lo encuentra con `armado_id`.
 */
async function asentar(pg, linea, leerArmados) {
  const van = (await vivos(pg, linea)).filter((p) => p.armado_id)
  if (!van.length) return
  const armados = new Map((await leerArmados([...new Set(van.map((p) => p.armado_id))])).map((a) => [a.id, a]))
  for (const id of new Set(van.map((p) => p.armado_id))) {
    const a = armados.get(id), suyos = van.filter((p) => p.armado_id === id)
    if (a?.estado === 'transferido') {
      for (const [pid, r] of Object.entries(comoQuedo(suyos, a)))
        await pg.query(`update repo_pide_local set entregada = $2, estado = $3::text, armado_id = case when $3::text = 'pendiente' then null else armado_id end,
          cerrado_en = case when $3::text = 'pendiente' then null else coalesce($4::timestamptz, now()) end where id = $1`, [pid, r.entregada, r.estado, a.cerrado_en ?? null])
    } else if (a ? a.estado === 'cancelado' : suyos.every((p) => Date.now() - new Date(p.enviado_en).getTime() > GRACIA_MS)) {
      await pg.query('update repo_pide_local set armado_id = null, enviado_en = null where id = any($1::uuid[])', [suyos.map((p) => p.id)])
    }
  }
}

/** Lo que ven las pantallas. Lo que el Local sacó solo ⛔ se muestra; lo que le sacó Administración, sí. */
async function lista(pg, linea) {
  const r = await pg.query(`select * from repo_pide_local where linea = $1 and (estado = 'pendiente' or cerrado_en > now() - make_interval(days => $2)) and sacado_por_local is not true
    order by creado_en desc, id limit 300`, [linea, DIAS_A_LA_VISTA])
  return r.rows.map((p) => ({
    id: p.id, tipo: p.tipo, vid: p.vid, name: p.name, size: p.size, sku: p.sku, nro: p.nro == null ? null : Number(p.nro), texto: p.texto,
    // Lo que ⛔ salió todavía; de lo preparado, todo.
    cant: p.estado === 'preparado' ? p.cant : p.cant - p.entregada,
    estado: p.estado === 'pendiente' && p.armado_id ? 'para_preparar' : p.estado,
    creado_en: new Date(p.creado_en).toISOString(),
  }))
}

export const leerPedidos = (pg, linea, leerArmados) => enTransaccion(pg, async () => {
  await asentar(pg, linea, leerArmados)
  return { pedidos: await lista(pg, linea) }
})

/** El Local pide. Todo o nada: un renglón mal ⛔ deja medio pedido. */
export const pedir = (pg, linea, renglones, quien, leerArmados) => enTransaccion(pg, async () => {
  if (!Array.isArray(renglones) || !renglones.length || renglones.length > 100) return no(400, 'El pedido está vacío.')
  await asentar(pg, linea, leerArmados)
  const hay = await vivos(pg, linea)
  for (const x of renglones) {
    const { renglon: r, error } = sanearRenglon(x)
    if (error) return no(400, `${String(x?.name ?? '').slice(0, 120)}: ${error}.`)
    const repetido = yaPedido(hay, r)
    if (repetido) return no(409, `${r.name}: ${repetido}.`)
    await pg.query('insert into repo_pide_local (linea, tipo, vid, name, size, sku, cant, nro, texto, pedido_por) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)',
      [linea, r.tipo, r.vid, r.name, r.size, r.sku, r.cant, r.nro, r.texto, quien])
    hay.push({ ...r, estado: 'pendiente' })
  }
  return { pedidos: await lista(pg, linea) }
})

/** Sacar lo que todavía ⛔ se envió a preparar. `delLocal`: lo sacó el mismo Local. */
export const sacar = (pg, linea, id, quien, delLocal, leerArmados) => enTransaccion(pg, async () => {
  await asentar(pg, linea, leerArmados)
  const r = await pg.query(`update repo_pide_local set estado = 'sacado', cerrado_en = now(), sacado_por = $3, sacado_por_local = $4
    where linea = $1 and id::text = $2 and estado = 'pendiente' and armado_id is null returning id`, [linea, String(id ?? ''), quien, delLocal])
  if (!r.rows.length) return no(409, 'Ya se envió a preparar o ya no está en el pedido: actualizá la pantalla.')
  return { pedidos: await lista(pg, linea) }
})

/**
 * Ata lo del Local a la reposición que se está enviando, ANTES de crearla: si el alta falla, `asentar` lo suelta solo.
 * La lista que todavía ⛔ se empezó a preparar está por reemplazarse: lo suyo pasa a ésta.
 * ⛔ Frena por uno que el Local sacó recién: ése ⛔ se ata. Devuelve los insumos que van con la reposición.
 */
export const atar = (pg, linea, ids, armadoId, pedido, leerArmados) => enTransaccion(pg, async () => {
  await asentar(pg, linea, async (x) => (await leerArmados(x)).map((a) => (a.estado === 'para_preparar' ? { ...a, estado: 'cancelado' } : a)))
  const quiere = new Set(ids.map(String)), enLista = new Set(pedido.map((l) => l.vid))
  const van = (await vivos(pg, linea)).filter((p) => quiere.has(p.id) && !p.armado_id && (p.tipo === 'insumo' || enLista.has(p.vid)))
  if (van.length) await pg.query('update repo_pide_local set armado_id = $2, enviado_en = now() where id = any($1::uuid[])', [van.map((p) => p.id), armadoId])
  return { insumos: van.filter((p) => p.tipo === 'insumo').map((p) => ({ id: p.id, nombre: p.name, unidad: p.size, cant: p.cant - p.entregada })) }
})
