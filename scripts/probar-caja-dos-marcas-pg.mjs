#!/usr/bin/env node
// Zattia y Stunned en un solo cobro (sql/migrate-caja-dos-marcas.sql) contra un Postgres LOCAL (⛔ producción).
//   CAJA_TEST_PG=postgres://postgres@127.0.0.1:54334/postgres node scripts/probar-caja-dos-marcas-pg.mjs
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
const URL = process.env.CAJA_TEST_PG
if (!URL || !/@(127\.0\.0\.1|localhost)[:/]/.test(URL)) { console.error('Falta CAJA_TEST_PG (un Postgres LOCAL)'); process.exit(2) }
const abrir = async () => { const c = new pg.Client(URL); await c.connect(); return c }
const db = await abrir()
const q = async (s, p, c = db) => (await c.query(s, p)).rows
await q('drop schema public cascade; create schema public')
for (const f of ['', '-transferencia', '-turno', '-auditoria', '-cobros', '-transferencia-pin', '-erp', '-gift-card', '-gift-uso', '-dos-marcas', '-dos-marcas']) await q(readFileSync(`sql/migrate-caja${f}.sql`, 'utf8'))
const falla = (p, re) => assert.rejects(p, re)
const fila = (id, otra, primera, estado) => [id, estado, estado === 'esperando_pago' && primera ? 65300 : null, primera ? 31400 : 33900, JSON.stringify([{ cuenta: 13015, monto: primera ? 31400 : 33900 }]), JSON.stringify({ venta: 0, junta: { id: otra, primera, total: 65300 } })]
const dos = async (estado = 'esperando_pago') => {
  const a = randomUUID(), b = randomUUID()
  await q(`insert into caja_venta (id, store, estado, espera_monto, renglones, pagos, subtotal, total, payload, usuario, destino, a_mano)
    select id::uuid, 'zattia', estado, espera::numeric, '[]', pagos::jsonb, total::numeric, total::numeric, '{}', 'caja', 'erp', am::jsonb
    from (values ($1,$2,$3,$4,$5,$6), ($7,$8,$9,$10,$11,$12)) t(id, estado, espera, total, pagos, am)`, [...fila(a, b, true, estado), ...fila(b, a, false, estado)].map((x) => (x == null ? null : String(x))))
  return [a, b]
}
const ver = async (id) => (await q('select estado, mp_pago_id, mp_cruce, confirmacion, pagos, a_mano, cancelada_motivo from caja_venta where id = $1', [id]))[0]

assert.equal((await q('select caja_dos_marcas() as x'))[0].x, true)
// Llega el pago: pasan las dos; el pago lo tiene la primera y la segunda sabe cuál fue.
const [a, b] = await dos()
await falla(q(`update caja_venta set estado = 'borrador' where id = $1`, [b]), /espera la misma transferencia/)
await falla(q(`update caja_venta set estado = 'cancelada' where id = $1`, [b]), /espera la misma transferencia/)
await q(`update caja_venta set estado = 'borrador', mp_pago_id = '77', mp_cruce = 'solo' where id = $1 and estado = 'esperando_pago'`, [a])
let va = await ver(a), vb = await ver(b)
assert.deepEqual([va.estado, vb.estado, vb.mp_cruce, va.mp_pago_id, vb.mp_pago_id, vb.a_mano.junta.mp_pago_id], ['borrador', 'borrador', 'solo', '77', null, '77'])
// Después cada una sigue sola, y ⛔ se tocan.
for (const e of ['enviando', 'en_erp']) await q('update caja_venta set estado = $2 where id = $1', [b, e])
assert.deepEqual([(await ver(a)).estado, (await ver(b)).estado], ['borrador', 'en_erp'])
await q(`update caja_venta set estado = 'error' where id = $1`, [a]); assert.equal((await ver(b)).estado, 'en_erp')
// El mismo pago ⛔ confirma otro cobro, y si ⛔ pasa la primera ⛔ pasa la segunda.
const [c, d] = await dos()
await falla(q(`update caja_venta set estado = 'borrador', mp_pago_id = '77' where id = $1`, [c]), /uq_caja_venta_mp_pago/)
assert.deepEqual([(await ver(c)).estado, (await ver(d)).estado], ['esperando_pago', 'esperando_pago'])
// Dos pantallas a la vez: una sola la toma.
const [c1, c2] = [await abrir(), await abrir()]
const tomar = (cx, pago) => q(`update caja_venta set estado = 'borrador', mp_pago_id = $2 where id = $1 and estado = 'esperando_pago' returning id`, [c, pago], cx)
const r = await Promise.all([tomar(c1, '88'), tomar(c2, '89')])
assert.deepEqual(r.map((x) => x.length).sort(), [0, 1]); assert.equal((await ver(d)).estado, 'borrador')
assert.equal((await ver(d)).a_mano.junta.mp_pago_id, (await ver(c)).mp_pago_id)
// Cancelar.
const [e, f] = await dos()
await q(`update caja_venta set estado = 'cancelada', cancelada_motivo = 'cambio_pago' where id = $1`, [e])
vb = await ver(f); assert.deepEqual([vb.estado, vb.cancelada_motivo], ['cancelada', 'cambio_pago'])
// «Cambiar cuenta»: los pagos de la segunda van con la cuenta real; `pagos_junta` ⛔ queda en ella.
const [g, h] = await dos()
await q(`update caja_venta set estado = 'borrador', mp_cruce = 'otra_cuenta', confirmacion = $2 where id = $1`, [g, { por: 'x', pagos_junta: [{ cuenta: 13015, monto: 33900, cuenta_real: 'r1' }] }])
vb = await ver(h); assert.deepEqual([vb.estado, vb.pagos[0].cuenta_real, vb.confirmacion], ['borrador', 'r1', { por: 'x' }])
// Comprobante: pasa sin pago; el pago aparece después y lo saben las dos.
const [i, j] = await dos()
await q(`update caja_venta set estado = 'borrador', mp_cruce = 'comprobante', confirmacion = '{"por":"x"}' where id = $1`, [i])
assert.deepEqual([(await ver(j)).mp_cruce, (await ver(j)).confirmacion], ['comprobante', { por: 'x' }])
await q(`update caja_venta set mp_pago_id = '99', confirmacion = '{"por":"x","atado":{"id":"99"}}' where id = $1`, [i])
vb = await ver(j); assert.deepEqual([vb.confirmacion.atado.id, vb.a_mano.junta.mp_pago_id, vb.mp_pago_id], ['99', '99', null])
// En efectivo ⛔ hay espera, y una venta común ⛔ se entera.
const [k, l] = await dos('borrador'); await q(`update caja_venta set estado = 'enviando' where id = $1`, [k]); assert.equal((await ver(l)).estado, 'borrador')
const sola = randomUUID()
await q(`insert into caja_venta (id, store, estado, renglones, pagos, subtotal, total, payload, usuario) values ($1, 'zattia', 'esperando_pago', '[]', '[]', 1, 1, '{}', 'caja')`, [sola])
await q(`update caja_venta set estado = 'cancelada' where id = $1`, [sola]); assert.equal((await ver(sola)).estado, 'cancelada')
// Las dos o ninguna: si la segunda ⛔ entra, la primera tampoco.
const n = async () => (await q('select count(*)::int as n from caja_venta'))[0].n, antes = await n()
await falla(q(`insert into caja_venta (id, store, estado, renglones, pagos, subtotal, total, payload) values ($1, 'zattia', 'borrador', '[]', '[]', 1, 1, '{}'), ($2, 'zattia', 'borrador', '[]', '[]', 1, 1, '{}')`, [randomUUID(), a]), /caja_venta_pkey/)
assert.equal(await n(), antes)
await Promise.all([db, c1, c2].map((x) => x.end()))
console.log('caja dos marcas: ok')
