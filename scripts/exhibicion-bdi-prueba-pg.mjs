#!/usr/bin/env node
/**
 * Exhibición de BDI contra un Postgres LOCAL y vacío (⛔ producción): los verbos de `api/_exhibicion-bdi.js` con el esquema y los verbos
 * REALES del motor. El oráculo es la base (el libro de stock, los lugares), ⛔ lo que contesta el verbo.
 *
 *   VENTA_TEST_PG=postgres://t:x@127.0.0.1:54331/postgres node scripts/exhibicion-bdi-prueba-pg.mjs <ruta de areben-motor>
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'
import { ajuste, configurar, deshacer, elegir, enviar, escanear, guardarDisenos, transferirRetiradas, verPared } from '../api/_exhibicion-bdi.js'
import { enReposicion, sacarDeReposicion, soltarPreparadas, tomarPreparadas } from '../api/_exhibicion-preparar.js'
import { transferirEnErp } from '../api/_repo-documento.js'

const URL = process.env.VENTA_TEST_PG, MOTOR = process.argv[2]
if (!URL || !/127\.0\.0\.1|localhost/.test(URL) || !MOTOR) { console.error('Falta VENTA_TEST_PG (un Postgres LOCAL) o la ruta del motor'); process.exit(2) }
const db = new pg.Client(URL), otra = new pg.Client(URL)
await db.connect(); await otra.connect()
const q = async (s, p = []) => (await db.query(s, p)).rows
const correr = (f) => db.query(readFileSync(f, 'utf8'))

await db.query('drop schema if exists espejo_motor cascade; drop schema public cascade; create schema public')
await correr(join(MOTOR, 'test/esquema-monitor.sql'))
await db.query(`drop table inventario; create table inventario (id bigserial primary key, product_id integer not null, product_name text, size_id integer not null,
  size_name text, store_name text not null, available_quantity integer, sku text, barcode text, observation text, unique (product_id, size_id, store_name));
  create table stock_cambios (id bigserial primary key, product_id bigint not null, size_id bigint not null, store_name text not null, antes integer, despues integer not null, visto_en timestamptz not null default now(), origen text not null);`)
for (const f of ['001-libro', '005-venta', '006a-semilla-bdi', '009-precio-costo', '012-catalogo', '026-ajuste', '047-ajuste-motivos', '050-ajuste-ref', '034-transferencia',
  '063-erp-corte', '058-deposito-evento', '066-ubicacion', '094-espejo-al-instante', '135-deposito-exhibicion']) {
  if (f === '066-ubicacion') await db.query('create schema if not exists espejo_motor')
  await correr(join(MOTOR, `sql/${f}.sql`))
}
// 🔑 Los verbos corren con el rol `motor` y SUS permisos, como en producción (como superusuario ⛔ se ve un permiso que falta).
await db.query((await import(join(MOTOR, 'lib/rol.mjs'))).sqlPermisos())
await correr('sql/migrate-exhibicion-bdi.sql'); await correr('sql/migrate-exhibicion-bdi.sql')   // idempotente
await db.query('grant usage on schema public to motor')
assert.equal((await q('select count(*)::int n from exhibicion_lugar'))[0].n, 151)

// Cuatro diseños: 1 se termina (40), 2 y 3 sanos, 4 sano en 18 Pro Max sin 17.
await db.query(`insert into erp_corte (linea, instante, creado_por) values ('bdi', now() - interval '40 days', 't');
  insert into producto (empresa_id, id, marca, nombre, categoria, fuente, usuario) select 'areben', i, 'bdi', 'DIS' || i || ' CASE', 'FUNDAS', 'gn', 't' from generate_series(1, 4) i;
  insert into variante (empresa_id, product_id, size_id, talle, sku, barcode, fuente, usuario)
    select 'areben', i, i * 10 + k, case k when 1 then 'iPhone 18 Pro Max' else 'iPhone 17 Pro Max' end, 'F-' || i || '-' || k, 'F' || i || k, 'gn', 't' from generate_series(1, 4) i, generate_series(1, 2) k;
  insert into stock_movimiento (linea, product_id, size_id, sku, deposito, cantidad, tipo, origen, clave, origen_ref, ocurrido_en)
    select 'bdi', product_id, size_id, sku, 'deposito_minorista', case product_id when 1 then 20 else 80 end, 'apertura', 'apertura', 'a' || size_id, 'a' || size_id, now() from variante`)
const nivel = async (p, t, d) => (await q('select coalesce(sum(cantidad), 0)::int n from stock_movimiento where product_id = $1 and size_id = $2 and deposito = $3', [p, t, d]))[0].n
const enLugar = async (l) => { const [r] = await q('select product_id::int p, size_id::int t from exhibicion_lugar where lugar = $1', [l]); return r.p == null ? null : [r.p, r.t] }
const estado = async (l) => (await q(`select estado from exhibicion_cambio where lugar = $1 order by creado_en desc limit 1`, [l]))[0]?.estado
process.env.DATABASE_URL_BDI = URL.replace(/\/\/[^@]*@/, '//motor:x@')
await db.query('set role motor'); await otra.query('set role motor')
let armados = 0
/** Lo que hace Reposición al transferir (`api/_repo-armado.js`), con su código: marca los cambios y mueve Depósito → Exhibición. */
async function preparar() {
  const r = await enReposicion(db)
  assert.equal(r.activa, true)
  const fundas = r.cambios.map((c) => ({ ref: c.id, lugar: c.lugar, p: Number(c.pid), t: Number(c.sid) }))
  assert.equal((await tomarPreparadas(db, fundas, 'dep')).ok, true)
  const m = await mover(`ra${++armados}`, 1, fundas)
  assert.equal(m.ok, true, m.error)
}
const mover = (armadoId, tanda, fundas) => transferirEnErp({ store: 'bdi', linea: 'bdi', armadoId, tanda, prendas: Object.fromEntries(fundas.map((x) => [`${x.p}_${x.t}_${x.ref}`, 1])),
  desde: 'deposito_minorista', hacia: 'exhibicion', recibir: 'al_armar', usuario: 'dep' })
const f = (lugar, p, t) => ({ lugar, p, t })

// 1. Vacía y apagada: se elige, ⛔ se manda.
assert.equal((await guardarDisenos(db, { disenos: [1, 2, 3, 4].map((p) => ({ p, color: 'Rosas', estilo: `e${p}`, nueva: true, importada: true })) })).ok, true)
assert.equal((await elegir(db, { cambios: [f('A1', 1, 11), f('H1', 1, 11), f('H2', 2, 21)] }, 'bruno')).ok, true)
assert.equal((await enviar(db, { cambios: [f('A1', 1, 11)] }, 'bruno')).status, 409)
await q(`update deposito set activo = true where id = 'exhibicion'`)

// 2. Lo que se manda es lo que se vio; una tanda con un error ⛔ deja nada a medias.
assert.equal((await enviar(db, { cambios: [f('A1', 1, 11), f('H1', 1, 12)] }, 'bruno')).status, 409)
assert.equal(await estado('A1'), 'pendiente')
assert.equal((await enviar(db, { cambios: [f('A1', 1, 11), f('H1', 1, 11), f('H2', 2, 21)] }, 'bruno')).ok, true)
assert.equal((await elegir(db, { cambios: [f('A1', 2, 21)] }, 'bruno')).status, 409)

// 3. El armado: lugares vacíos ⇒ se exhibe directo, de abajo a arriba. Exhibir ⛔ mueve stock.
await preparar()
assert.deepEqual([await nivel(1, 11, 'deposito_minorista'), await nivel(1, 11, 'exhibicion')], [18, 2])
assert.deepEqual([(await escanear(db, { codigo: 'F11' }, 'loc')).lugar, (await escanear(db, { codigo: 'f-1-1' }, 'loc')).lugar], ['H1', 'A1'])
assert.equal((await escanear(db, { codigo: 'F11' }, 'loc')).status, 409)
assert.equal((await escanear(db, { codigo: 'F21' }, 'loc')).lugar, 'H2')
assert.deepEqual([await enLugar('A1'), await enLugar('H1'), await enLugar('H2')], [[1, 11], [1, 11], [2, 21]])
assert.equal(await nivel(1, 11, 'exhibicion'), 2)

// 4. El diseño 1 quedó en 38 ⇒ se proponen A1 y H1; el 2 ⛔. Se manda lo propuesto tal cual.
let p = await verPared(db)
assert.deepEqual(p.propuestas.map((x) => [x.lugar, x.motivo]), [['H1', 'diseno'], ['A1', 'diseno']])
assert.ok(p.propuestas.every((x) => x.entra && x.entra.p !== 1))
assert.equal((await enviar(db, { cambios: p.propuestas.map((x) => ({ lugar: x.lugar, ...x.entra })) }, 'bruno')).ok, true)
p = await verPared(db)
assert.deepEqual([p.propuestas.length, p.cambios.length], [0, 2])
await preparar()

// 5. Retirar y exhibir. Dos pedidos con el mismo código a la vez ⛔ retiran lo mismo dos veces.
const [a, b] = await Promise.all([escanear(db, { codigo: 'F11' }, 'loc'), escanear(otra, { codigo: 'F11' }, 'loc')])
assert.deepEqual([a, b].map((r) => r.ok === true).sort(), [false, true])
assert.equal(await enLugar('H1'), null)
const cod = async (l) => (await q(`select v.barcode from exhibicion_cambio c join variante v on v.product_id = c.entra_product_id and v.size_id = c.entra_size_id where c.lugar = $1 order by c.creado_en desc limit 1`, [l]))[0].barcode
assert.equal((await escanear(db, { codigo: await cod('H1') }, 'loc')).lugar, 'H1')
assert.equal(await estado('H1'), 'exhibida')

// 6. La vuelta: con la retirada todavía en Exhibición; al Depósito sale YA y queda en camino; dos a la vez ⇒ una sola transferencia.
assert.equal(await nivel(1, 11, 'exhibicion'), 2)
const dos = await Promise.all([transferirRetiradas(db, {}, 'loc'), transferirRetiradas(otra, {}, 'loc')])
const una = dos.find((r) => r.ok)
assert.deepEqual([dos.filter((r) => r.ok).length, una.unidades], [1, 1])
assert.deepEqual([await nivel(1, 11, 'exhibicion'), await nivel(1, 11, 'deposito_minorista')], [1, 18])
assert.equal((await verPared(db)).retiradas.length, 0)
// Un destino que venga en el pedido ⛔ cuenta: va al Depósito y queda en camino.
await escanear(db, { codigo: 'F11' }, 'loc'); await escanear(db, { codigo: await cod('A1') }, 'loc')
assert.equal((await transferirRetiradas(db, { destino: 'local' }, 'loc')).ok, true)
assert.deepEqual([await nivel(1, 11, 'exhibicion'), await nivel(1, 11, 'local')], [0, 0])
assert.deepEqual((await q(`select distinct hacia from stock_transferencia where desde = 'exhibicion'`)).map((t) => t.hacia), ['deposito_minorista'])

// 7. El motor dice que no (Exhibición apagada): las retiradas se sueltan y el stock ⛔ se toca.
await elegir(db, { cambios: [f('H2', 4, 41)] }, 'bruno'); await enviar(db, { cambios: [f('H2', 4, 41)] }, 'bruno'); await preparar()
await escanear(db, { codigo: 'F21' }, 'loc')
const antes = await nivel(2, 21, 'exhibicion')
await q(`update deposito set activo = false where id = 'exhibicion'`)
assert.equal((await transferirRetiradas(db, {}, 'loc')).status, 409)
await q(`update deposito set activo = true where id = 'exhibicion'`)
assert.deepEqual([(await verPared(db)).retiradas.length, await nivel(2, 21, 'exhibicion')], [1, antes])
await escanear(db, { codigo: 'F41' }, 'loc'); await transferirRetiradas(db, {}, 'loc')

// 8. El ajuste: baja 1 de Exhibición, el lugar queda vacío con el mismo diseño propuesto, y ⛔ se deshace ni se repite.
const ex = await nivel(4, 41, 'exhibicion')
assert.equal((await ajuste(db, { lugar: 'H2', motivo: 'roto' }, 'bruno')).status, 400)
const aj = await Promise.all([ajuste(db, { lugar: 'H2', motivo: 'fallado' }, 'bruno'), ajuste(otra, { lugar: 'H2', motivo: 'fallado' }, 'bruno')])
assert.equal(aj.filter((r) => r.ok).length, 1)
assert.deepEqual([await nivel(4, 41, 'exhibicion'), await enLugar('H2')], [ex - 1, null])
p = await verPared(db)
const c = p.cambios.find((x) => x.lugar === 'H2')
assert.deepEqual([c.motivo, c.sale, c.entra.p], ['fallado', null, 4])
assert.equal((await deshacer(db, { id: c.id })).status, 409)
assert.equal((await ajuste(db, { lugar: 'H2', motivo: 'fallado' }, 'bruno')).status, 409)
// Sin stock en Exhibición el motor frena: la funda vuelve a su lugar y ⛔ queda un cambio suelto.
const [pa, ta] = await enLugar('A1')
await q(`insert into stock_movimiento (linea, product_id, size_id, deposito, cantidad, tipo, origen, clave, origen_ref, ocurrido_en)
  values ('bdi', $1, $2, 'exhibicion', $3, 'apertura', 'apertura', 'neg', 'neg', now())`, [pa, ta, -(await nivel(pa, ta, 'exhibicion'))])
assert.match((await ajuste(db, { lugar: 'A1', motivo: 'faltante' }, 'bruno')).error, /no tiene stock en Exhibición/)
assert.deepEqual(await enLugar('A1'), [pa, ta])
assert.equal((await verPared(db)).cambios.some((x) => x.lugar === 'A1'), false)

// 9. Un pendiente a mano se deshace; la configuración manda sobre lo propuesto.
const otraFunda = [2, 3, 4].find((x) => x !== pa)
assert.equal((await elegir(db, { cambios: [f('A1', otraFunda, otraFunda * 10 + 1)] }, 'bruno')).ok, true)
assert.equal((await deshacer(db, { id: (await verPared(db)).cambios.find((x) => x.lugar === 'A1').id })).ok, true)
assert.equal((await configurar(db, { stockMinimo: 1000 })).status, 400)
assert.equal((await configurar(db, { stockMinimo: 500 })).ok, true)
assert.ok((await verPared(db)).propuestas.some((x) => x.lugar === 'A1' && x.motivo === 'diseno' && x.entra === null))

// 10. Lo de Exhibición ⛔ llegó al espejo que leen los canales.
assert.equal((await q(`select count(*)::int n from inventario where store_name ilike 'exhib%'`))[0].n, 0)
// 11. Reposición: dos lugares intercambiados, una cargada allá con un `ref` nuevo, y el motor que dice que no.
await q(`update exhibicion_cambio set estado = 'descartada' where estado in ('pendiente', 'en_reposicion', 'preparada', 'retirada')`)
const sello = async () => q('select id, lugar, estado, sale_product_id, preparado_en from exhibicion_cambio order by id')
assert.equal((await elegir(db, { cambios: [f('B1', 2, 21), f('B2', 3, 31), f('B3', 3, 31)] }, 'bruno')).ok, true)
assert.equal((await enviar(db, { cambios: [f('B1', 2, 21), f('B2', 3, 31)] }, 'bruno')).ok, true)
const de = Object.fromEntries((await enReposicion(db)).cambios.map((x) => [x.lugar, x.id]))
const nueva = '11111111-2222-4333-8444-555555555555'
const trio = [{ ref: de.B1, lugar: 'B2', p: 2, t: 21 }, { ref: de.B2, lugar: 'B1', p: 3, t: 31 }, { ref: nueva, lugar: 'B4', p: 3, t: 31 }]
const foto = await sello()
assert.match((await tomarPreparadas(db, [{ ...trio[2], lugar: 'B3' }], 'dep')).error, /B3 ya tiene otro cambio/)   // B3 está pendiente en Exhibición
assert.equal((await tomarPreparadas(db, [{ ...trio[0], p: 4 }], 'dep')).status, 409)   // otra funda con ese cambio
assert.equal((await tomarPreparadas(db, [trio[0], { ...trio[1], lugar: 'B2' }], 'dep')).status, 400)
assert.deepEqual(await sello(), foto)
const toma = await tomarPreparadas(db, trio, 'dep')
assert.deepEqual([toma.previas.length, toma.nuevas], [2, [nueva]])
assert.deepEqual((await q(`select lugar, entra_product_id::int p, estado from exhibicion_cambio where id = any($1::uuid[]) order by lugar`, [trio.map((x) => x.ref)])).map((x) => [x.lugar, x.p, x.estado]),
  [['B1', 3, 'preparada'], ['B2', 2, 'preparada'], ['B4', 3, 'preparada']])
await soltarPreparadas(db, toma)
assert.deepEqual(await sello(), foto)
// Ahora sí: 2 de la misma funda van en UN renglón, y reintentar ⛔ mueve ni crea dos veces.
const [n0, e0] = [await nivel(3, 31, 'deposito_minorista'), await nivel(3, 31, 'exhibicion')]
for (const vez of [1, 2]) {
  assert.equal((await tomarPreparadas(db, trio, 'dep')).ok, true, `vez ${vez}`)
  assert.equal((await mover('raX', 2, trio)).ok, true, `vez ${vez}`)
}
assert.deepEqual([await nivel(3, 31, 'deposito_minorista'), await nivel(3, 31, 'exhibicion')], [n0 - 2, e0 + 2])
assert.equal((await q(`select count(*)::int n from exhibicion_cambio where id = $1`, [nueva]))[0].n, 1)
assert.equal((await transferirEnErp({ store: 'bdi', linea: 'bdi', armadoId: 'raX', tanda: 2, prendas: { '3_31': 1 }, desde: 'deposito_minorista', hacia: 'local', recibir: 'al_armar', usuario: 'dep' })).ok, undefined)
// El libro las reconoce por el número de tanda: `motor/` ⛔ las cuenta otra vez.
assert.equal((await q(`select count(*)::int n from stock_transferencia where origen_ref = 'raX:t2' and hacia = 'exhibicion' and estado = 'recibida'`))[0].n, 1)
// Sacar del grupo: vuelve a Pendientes; una ya preparada ⛔.
assert.equal((await enviar(db, { cambios: [f('B3', 3, 31)] }, 'bruno')).ok, true)
const b3 = (await enReposicion(db)).cambios.find((x) => x.lugar === 'B3').id
assert.equal((await sacarDeReposicion(db, b3)).ok, true)
assert.equal(await estado('B3'), 'pendiente')
assert.equal((await sacarDeReposicion(db, nueva)).status, 409)

await db.end(); await otra.end()
console.log('exhibicion-bdi-prueba-pg: OK')
