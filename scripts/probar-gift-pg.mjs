#!/usr/bin/env node
// El saldo de la gift card (sql/migrate-caja-gift-uso.sql) contra un Postgres LOCAL (⛔ producción).
//   GIFT_TEST_PG=postgres://postgres:x@127.0.0.1:54333/gift node scripts/probar-gift-pg.mjs
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
const URL = process.env.GIFT_TEST_PG
if (!URL || !/127\.0\.0\.1|localhost/.test(URL)) { console.error('Falta GIFT_TEST_PG (un Postgres LOCAL)'); process.exit(2) }
const abrir = async () => { const c = new pg.Client(URL); await c.connect(); return c }
const db = await abrir()
const q = async (s, p, c = db) => (await c.query(s, p)).rows
await q('drop schema public cascade; create schema public')
for (const f of ['', '-transferencia', '-turno', '-auditoria', '-erp', '-gift-card', '-gift-uso', '-gift-uso']) await q(readFileSync(`sql/migrate-caja${f}.sql`, 'utf8'))
const A = 'GC000000000A1', B = 'GC000000000B2', C = 'GC000000000C3'
await q(`insert into caja_gift_card (codigo, store) values ($1, 'zattia'), ($2, 'zattia'), ($3, 'bdi')`, [A, B, C])
const venta = async (gift, estado = 'borrador', c = db) => {
  const id = randomUUID()
  await q(`insert into caja_venta (id, store, estado, renglones, pagos, subtotal, total, payload, usuario, gift) values ($1, 'zattia', $2, '[]', '[]', 1, 1, '{}', 'caja', $3)`, [id, estado, gift], c)
  return id
}
const estado = (id, e) => q(`update caja_venta set estado = $2 where id = $1`, [id, e])
const anular = (id) => q(`update caja_venta set anulada = '{"por":"admin"}' where id = $1`, [id])
const ver = async (k) => { const [r] = await q(`select estado, saldo::float, vence_en::text from caja_gift_card where codigo = $1`, [k]); return [r.estado, r.saldo] }
const v = (codigo, monto) => ({ ventas: [{ codigo, monto }] }), u = (codigo, monto) => ({ canjes: [{ codigo, monto }] })
const falla = (p, re) => assert.rejects(p, re)

await falla(venta(u(A, 100)), /todavía no se vendió/)
await falla(venta(v(C, 30000)), /no existe/)                       // de otra marca
await falla(venta(v('GC0', 30000)), /no existe/)
const v1 = await venta(v(A, 50000)); assert.deepEqual(await ver(A), ['activa', 50000])
for (const e of ['enviando', 'error', 'enviando', 'en_erp']) await estado(v1, e)
assert.deepEqual(await ver(A), ['activa', 50000])                   // los reintentos ⛔ cargan de nuevo
const [f] = await q(`select vence_en = (caja_gift_hoy() + interval '12 months')::date as ok from caja_gift_card where codigo = $1`, [A]); assert.ok(f.ok)
// Transferencia: pendiente hasta que llega; cancelada, vuelve a estar sin vender.
const v2 = await venta(v(B, 30000), 'esperando_pago'); assert.deepEqual(await ver(B), ['pendiente', 0])
await falla(venta(u(B, 1)), /espera que se confirme/); await falla(venta(v(B, 30000)), /espera que se confirme/)
await estado(v2, 'cancelada'); assert.deepEqual(await ver(B), ['inactiva', null])
const v3 = await venta(v(B, 30000), 'esperando_pago'); await estado(v3, 'borrador'); assert.deepEqual(await ver(B), ['activa', 30000])
// Usar: exacto, ⛔ de más, dos tarjetas, y el rechazo ⛔ deja nada a medias.
const n = async () => (await q('select count(*)::int as n from caja_venta'))[0].n
const antes = await n()
await falla(venta({ canjes: [{ codigo: A, monto: 10000 }, { codigo: B, monto: 30001 }] }), /tiene \$30000/)
assert.equal(await n(), antes); assert.deepEqual(await ver(A), ['activa', 50000])
await falla(venta({ canjes: [{ codigo: A, monto: 1 }, { codigo: A, monto: 1 }] }), /dos veces/)
await falla(venta({ ...v(A, 30000), ...u(A, 1) }), /dos veces/)
const v4 = await venta({ canjes: [{ codigo: A, monto: 20000 }, { codigo: B, monto: 30000 }] }); assert.deepEqual([await ver(A), await ver(B)], [['activa', 30000], ['activa', 0]])
// Con lo vendido ya gastado ⛔ se anula la venta de la tarjeta.
await falla(anular(v1), /ya se usó: le quedan \$30000/)
await anular(v4); await anular(v4); assert.deepEqual([await ver(A), await ver(B)], [['activa', 50000], ['activa', 30000]])
// Usada esperando el resto por transferencia: descuenta ya; cancelada, vuelve.
const v5 = await venta(u(A, 50000), 'esperando_pago'); assert.deepEqual(await ver(A), ['activa', 0])
await falla(venta(u(A, 1)), /tiene \$0/); await estado(v5, 'cancelada'); assert.deepEqual(await ver(A), ['activa', 50000])
// Recarga: suma y renueva; anulada, vuelve el vencimiento. Vencida ⛔ se usa ni se recarga.
const vence = async (k) => (await q('select vence_en::text as d from caja_gift_card where codigo = $1', [k]))[0].d
await q(`update caja_gift_card set vence_en = caja_gift_hoy() + 5 where codigo = $1`, [A]); const d0 = await vence(A)
const v6 = await venta(v(A, 30000), 'esperando_pago'); assert.deepEqual(await ver(A), ['activa', 50000])
await estado(v6, 'borrador'); assert.deepEqual(await ver(A), ['activa', 80000]); assert.notEqual(await vence(A), d0)
await anular(v6); assert.deepEqual(await ver(A), ['activa', 50000]); assert.equal(await vence(A), d0)
await q(`update caja_gift_card set vence_en = caja_gift_hoy() where codigo = $1`, [A]); const v7 = await venta(u(A, 1000)); await estado(v7, 'descartada') // hasta hoy inclusive
await q(`update caja_gift_card set vence_en = caja_gift_hoy() - 1 where codigo = $1`, [A])
await falla(venta(u(A, 1)), /venció el/); await falla(venta(v(A, 30000)), /venció el/)
await q(`update caja_gift_card set vence_en = caja_gift_hoy() + 5 where codigo = $1`, [A])
// Anular la venta de una tarjeta sin usar: queda para volver a venderse.
await anular(v1); assert.deepEqual(await ver(A), ['inactiva', null]); await venta(v(A, 40000)); assert.deepEqual(await ver(A), ['activa', 40000])
// Dos cajas a la vez con la misma tarjeta: pasa UNA.
const [c1, c2] = [await abrir(), await abrir()]
const r = await Promise.allSettled([venta(u(A, 40000), 'borrador', c1), venta(u(A, 40000), 'borrador', c2)])
assert.deepEqual(r.map((x) => x.status).sort(), ['fulfilled', 'rejected']); assert.deepEqual(await ver(A), ['activa', 0])
// El historial explica el saldo.
for (const k of [A, B]) { const [m] = await q('select coalesce(sum(monto), 0)::float as s from caja_gift_mov where codigo = $1', [k]); assert.equal(m.s, (await ver(k))[1]) }
// Una venta sin gift card ⛔ se entera.
await estado(await venta(null), 'cancelada')
await Promise.all([db, c1, c2].map((c) => c.end()))
console.log('gift-uso: ok')
