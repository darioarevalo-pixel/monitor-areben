#!/usr/bin/env node
/**
 * Reposición › «Pedir» contra un Postgres LOCAL y vacío (⛔ producción): la migración y los verbos de `api/_repo-pide-local.js`, con el
 * rol `motor`. El oráculo es la tabla, ⛔ lo que contesta el verbo.
 *   VENTA_TEST_PG=postgres://postgres@127.0.0.1:54331/postgres node scripts/pide-local-prueba-pg.mjs
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { atar, leerPedidos, pedir, sacar, SIN_TABLA } from '../api/_repo-pide-local.js'

const URL = process.env.VENTA_TEST_PG
if (!URL || !/127\.0\.0\.1|localhost/.test(URL)) { console.error('Falta VENTA_TEST_PG (un Postgres LOCAL)'); process.exit(2) }
const admin = new pg.Client(URL), db = new pg.Client(URL), otra = new pg.Client(URL)
await Promise.all([admin.connect(), db.connect(), otra.connect()])
const q = async (s, p = []) => (await admin.query(s, p)).rows
const correr = (f) => admin.query(readFileSync(f, 'utf8'))
await q('drop schema public cascade'); await q('create schema public')
await q(`do $$ begin if not exists (select 1 from pg_roles where rolname = 'motor') then create role motor bypassrls; end if; end $$`)
await q('grant usage on schema public to motor')
await correr('sql/migrate-repo-armado.sql'); await correr('sql/migrate-repo-armado-para-preparar.sql')
await db.query('set role motor'); await otra.query('set role motor')

const armados = async (ids) => q('select * from repo_armado where id = any($1)', [ids])
const ver = () => leerPedidos(db, 'zattia', armados)
// Sin la migración lo dice, ⛔ explota.
assert.deepEqual(await ver(), { status: 500, error: SIN_TABLA })
await correr('sql/migrate-repo-pide-local.sql'); await correr('sql/migrate-repo-pide-local.sql')   // idempotente

const prod = (vid, nro, x = {}) => ({ tipo: 'producto', vid, name: `P${vid}`, size: 'S', sku: vid, cant: 1, nro, texto: nro ? '' : 'vidriera', ...x })
const insumo = (vid, name) => ({ tipo: 'insumo', vid, name, size: 'rollo', sku: '', cant: 2, nro: null, texto: '' })
const pide = (rs, c = db) => pedir(c, 'zattia', rs, 'local', armados)
const estado = async (vid) => (await ver()).pedidos.filter((p) => p.vid === vid).map((p) => `${p.estado}:${p.cant}`).join(' ')
const idDe = async (vid) => (await q('select id from repo_pide_local where vid = $1 order by creado_en desc limit 1', [vid]))[0].id
const L = (vid, cant, nros) => ({ vid, cant, ...(nros ? { paraPedido: nros.length, nros } : {}) })
const enviar = async (id, pedido, ids) => {
  const r = await atar(db, 'zattia', ids, id, pedido, armados)
  await q(`update repo_armado set estado = 'cancelado' where estado = 'para_preparar'`)
  await q(`insert into repo_armado (id, store, linea, sentido, fecha, estado, pedido, insumos) values ($1, 'zattia', 'zattia', 'llevar', current_date, 'para_preparar', $2, $3)`, [id, JSON.stringify(pedido), JSON.stringify(r.insumos)])
  return r
}

// 1. Se pide todo o nada, y la misma orden ⛔ se repite.
assert.equal((await pide([prod('1_1', 8001), prod('2_1', null, { texto: ' ' })])).status, 400)
assert.equal((await q('select count(*)::int n from repo_pide_local'))[0].n, 0)
assert.equal((await pide([prod('1_1', 8001), prod('2_1', null, { cant: 3 }), prod('3_1', 8003), insumo('i1', 'Rollo'), insumo('', 'Cinta')])).pedidos.length, 5)
assert.equal((await pide([prod('1_1', 8001)])).status, 409)
assert.equal((await pide([insumo('', ' cinta')])).status, 409)
assert.equal((await pide([prod('1_1', 8009), prod('1_1', 8009)])).status, 409)
// Dos compus a la vez: entra una.
const dos = await Promise.all([pide([prod('9_1', 9000)]), pide([prod('9_1', 9000)], otra)])
assert.deepEqual(dos.map((r) => r.status ?? 200).sort(), [200, 409])

// 2. Se envía: va lo que la lista lleva; lo que espera stock (3_1), ⛔ aunque se mande su id.
const ids = (await ver()).pedidos.map((p) => p.id)
const r1 = await enviar('ra1', [L('1_1', 1, [8001]), L('2_1', 1)], ids)
assert.deepEqual(r1.insumos.map((i) => [i.nombre, i.cant]), [['Rollo', 2], ['Cinta', 2]])
assert.deepEqual([await estado('1_1'), await estado('2_1'), await estado('3_1'), await estado('i1')], ['para_preparar:1', 'para_preparar:3', 'pendiente:1', 'para_preparar:2'])
assert.equal((await sacar(db, 'zattia', await idDe('1_1'), 'lorena', false, armados)).status, 409)

// 3. «Enviar de nuevo» reemplaza a la que ⛔ se empezó: lo mismo pasa a la nueva.
await enviar('ra2', [L('1_1', 1, [8001]), L('2_1', 1)], ids)
assert.deepEqual((await q('select distinct armado_id from repo_pide_local where armado_id is not null')).map((x) => x.armado_id), ['ra2'])
// Descartar la preparación la deja «Para preparar»: ⛔ se suelta. Reemplazarla sin lo del Local, sí.
await q(`update repo_armado set estado = 'en_curso' where id = 'ra2'`)
assert.equal(await estado('1_1'), 'para_preparar:1')

// 4. Se transfiere: 1_1 ⛔ apareció, de 2_1 salió 1 de 3, un insumo marcado y el otro no.
const [{ insumos }] = await armados(['ra2'])
insumos.find((i) => i.nombre === 'Rollo').listo = true
await q(`update repo_armado set estado = 'transferido', cerrado_en = now(), transfer = '{"transferido":{"2_1":1}}', faltantes = '{"1_1":"no-estaba"}', insumos = $1 where id = 'ra2'`, [JSON.stringify(insumos)])
await Promise.all([ver(), leerPedidos(otra, 'zattia', armados)])   // dos pantallas a la vez: ⛔ cuenta dos veces
assert.deepEqual([await estado('1_1'), await estado('2_1'), await estado('i1')], ['no_encontrado:1', 'pendiente:2', 'preparado:2'])
assert.equal((await ver()).pedidos.find((p) => p.name === 'Cinta').estado, 'pendiente')
// Lo no encontrado se puede volver a pedir.
assert.ok((await pide([prod('1_1', 8001)])).pedidos)

// 5. Lo que falta va en la próxima, y ahí se cierra.
await enviar('ra3', [L('2_1', 2)], ids)
await q(`update repo_armado set estado = 'transferido', cerrado_en = now(), transfer = '{"transferido":{"2_1":2}}' where id = 'ra3'`)
assert.equal(await estado('2_1'), 'preparado:3')

// 6. El alta de la reposición falló: vuelve sola a pendiente, ⛔ antes de la gracia.
await atar(db, 'zattia', [await idDe('9_1')], 'ra-caida', [L('9_1', 1)], armados)
assert.equal(await estado('9_1'), 'para_preparar:1')
await q(`update repo_pide_local set enviado_en = now() - interval '5 minutes' where armado_id = 'ra-caida'`)
assert.equal(await estado('9_1'), 'pendiente:1')

// 7. Sacar: lo que saca Lorena, el Local lo ve; lo que saca el Local, ⛔.
assert.ok((await sacar(db, 'zattia', await idDe('9_1'), 'lorena', false, armados)).pedidos)
assert.ok((await sacar(db, 'zattia', await idDe('3_1'), 'local', true, armados)).pedidos)
assert.deepEqual([await estado('9_1'), await estado('3_1')], ['sacado:1', ''])
assert.deepEqual((await q(`select sacado_por from repo_pide_local where estado = 'sacado' order by 1`)).map((x) => x.sacado_por), ['local', 'lorena'])

await Promise.all([admin.end(), db.end(), otra.end()])
console.log('✓ «Pedir» en la base: todo bien')
