#!/usr/bin/env node
/**
 * El MAYORISTA de Stunned (`api/_erp-mayorista.js`) de punta a punta contra un Postgres LOCAL vacío (⛔ producción), con las migraciones del
 * motor como están en la base de Zattia: punto de venta → guardar con descuento y envío → cobrar una parte → editar → preparar → despachar
 * → anular; reintentos, precio que cambió, stock que falta, cliente nuevo y pedido con factura.
 *
 *   MOTOR=~/Projects/areben-libro-stock VENTA_TEST_PG=postgres://t@127.0.0.1:55471/postgres node scripts/probar-mayorista-stunned-pg.mjs
 */
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { accionMayorista, catalogoMayorista, clientesMayorista, pedidoMayorista, pedidosMayorista } from '../api/_erp-mayorista.js'
import { cobrarCuentaErp } from '../api/_erp-ventas.js'
import * as cuentaMotor from '../motor/cuenta/cuenta.mjs'
import { REGLAS } from '../motor/invariantes.mjs'

const { VENTA_TEST_PG: URL, MOTOR } = process.env
if (!URL || !/127\.0\.0\.1|localhost/.test(URL) || !MOTOR) { console.error('Faltan VENTA_TEST_PG (un Postgres LOCAL) y MOTOR (la carpeta de areben-motor)'); process.exit(2) }
const db = new pg.Client(URL); await db.connect()
const q = async (sql, p) => (await db.query(sql, p)).rows
const correr = async (...fs) => { for (const f of fs) await db.query(readFileSync(`${MOTOR}/sql/${f}.sql`, 'utf8')) }

await db.query('drop schema public cascade; create schema public; drop schema if exists espejo_motor cascade; create schema espejo_motor')
await correr('001-libro', '063-erp-corte', '002-tn', '004-tn-catalogo', '005-venta')
await db.query(`
  create table productos (id bigint primary key, unit_cost numeric);
  create table inventario (product_id integer, size_id integer, size_name text, store_name text, sku text, barcode text);
  insert into empresa values ('areben', 'Areben SRL', '30718508181');
  insert into marca values ('zattia', 'areben', 'Zattia', 'zattia.com.ar'), ('stunned', 'areben', 'Stunned', 'stunned.com.ar');
  insert into deposito values ('stunned', 'deposito', 'areben', 'Deposito', null, true), ('stunned', 'local', 'areben', 'Local', null, true),
    ('zattia', 'deposito', 'areben', 'Deposito', 18210, true), ('zattia', 'local', 'areben', 'Local', 11780, true);
  insert into canal values ('mayorista', 'Mayorista'), ('online', 'Online');
  insert into cuenta_cobro (empresa_id, marca, nombre, medio, gn_cuenta_id) values ('areben', 'stunned', 'Transferencia', 'transferencia', 777), ('areben', 'stunned', 'Efectivo', 'efectivo', 778), ('areben', 'stunned', 'Feria efectivo', 'efectivo', 779);
`)
await correr('007-saldo', '009-precio-costo', '010-cliente', '011-precio-tn', '012-catalogo', '015b-pedido-estado', '019-cuentas-reales', '020-cobro-cuenta', '025-cuenta-corriente',
  '017-pedido-mayorista', '029-mayorista-sigue-gn', '033-pedido-propio', '066-ubicacion', '039-entrega', '096-entrega-partida', '022-alerta', '023-evento', '073-logistica-lectura',
  '026-ajuste', '047-ajuste-motivos', '050-ajuste-ref', '028-devolucion', '032-contraentrega', '027-venta-ficha', '036-correccion-precio', '042-pago-correccion', '081-cuenta-apertura',
  '088-correccion-productos', '090-correccion-pedido', '086-armado-tn', '078-producto-foto', '136-mayorista-stunned', '137-mayorista-camino')
await db.query(`
  insert into producto (empresa_id, id, marca, nombre, activo, fuente, usuario) values ('areben', 1, 'stunned', 'REMERA BOX', true, 'gn', 't'), ('areben', 2, 'stunned', 'BUZO VIEJO', true, 'gn', 't'),
    ('areben', 3, 'stunned', 'REMERA DOS', true, 'gn', 't'), ('areben', 4, 'stunned', 'SIN PRECIO', true, 'gn', 't'), ('areben', 9, 'zattia', 'VESTIDO', true, 'gn', 't');
  insert into variante (empresa_id, product_id, size_id, talle, sku, barcode, activa, fuente, usuario)
    select 'areben', p, p * 10, 'M', case when p = 9 then 'VES-9' else 'STU-' || p end, 'B' || p, true, 'gn', 't' from unnest(array[1, 2, 3, 4, 9]) p;
  insert into producto_precio (empresa_id, marca, product_id, lista, precio, usuario, fuente) values ('areben', 'stunned', 1, 'mayorista', 10000, 't', 'carga'),
    ('areben', 'stunned', 2, 'mayorista', 20000, 't', 'carga'), ('areben', 'stunned', 3, 'mayorista', 4995, 't', 'carga');
  insert into erp_corte (linea, instante, creado_por) values ('stunned', '2026-10-28T23:40:27Z', 't');
`)
const poner = (p, dep, n) => q(`insert into stock_movimiento (linea, product_id, size_id, sku, deposito, cantidad, tipo, origen, clave, origen_ref, ocurrido_en, hora_exacta)
  values ($1, $2, $3, $4, $5, $6, 'apertura', 't', $7, $7, '2026-10-29', true)`, [p === 9 ? 'zattia' : 'stunned', p, p * 10, `S${p}`, dep, n, `ini${p}${dep}`])
await poner(1, 'local', 4); await poner(2, 'deposito', 6); await poner(3, 'deposito', 1); await poner(3, 'local', 3); await poner(4, 'local', 5); await poner(9, 'local', 7)

let factura = null
const deps = { conMotor: async (marca, _que, fn) => { assert.equal(marca, 'zattia'); return fn(db) }, escribir: true, facturacion: async () => factura }
const hacer = (accion, body) => accionMayorista({ accion: `mayorista-${accion}`, body, usuario: 'bruno' }, deps)
const bien = async (accion, body) => { const r = await hacer(accion, body); assert.equal(r.ok, true, JSON.stringify(r)); return r }
const mal = async (accion, body, re) => { const r = await hacer(accion, body); assert.match(String(r.error), re, JSON.stringify(r).slice(0, 300)); return r }
const L = (p, cantidad) => ({ productId: p, sizeId: p * 10, cantidad })
const hay = async (p) => { const v = (await catalogoMayorista(deps)).productos.find((x) => x.id === p).variantes[0]; return [v.local, v.deposito] }
const reglas = async (cuando) => { for (const id of ['mayorista_reparto', 'mayorista_mal_bajado']) { const r = REGLAS.find((x) => x.id === id); assert.ok(r, id); assert.deepEqual(await q(r.sql), [], `${id}: ${cuando}`) } }

// ── El punto de venta ──
const cat = await catalogoMayorista(deps)
assert.deepEqual(cat.productos.map((p) => [p.id, p.precio]), [[4, null], [3, 4995], [2, 20000], [1, 10000]], 'sólo Stunned; sin precio = null')
assert.equal(cat.cobro.cuentas.efectivo.nombre, 'Efectivo'); assert.equal(cat.cobro.cuentas.transferencia.nombre, 'Transferencia')
assert.deepEqual(await hay(3), [3, 1])

// ── El cliente ──
const nuevo = await bien('cliente-nuevo', { nombre: 'Local de Rosario', telefono: '341 555-1234' })
const CLI = nuevo.cliente.id
await mal('cliente-nuevo', { nombre: 'Otro', telefono: '3415551234' }, /ya es de Local de Rosario/)
await mal('cliente-nuevo', { nombre: 'Otro', telefono: '12' }, /código de área/)
const otro = (await bien('cliente-nuevo', { nombre: 'Sin teléfono' })).cliente.id
assert.deepEqual((await clientesMayorista({ q: 'rosario' }, deps)).clientes.map((c) => [c.id, c.cuenta]), [[CLI, false]])
assert.equal((await clientesMayorista({ q: '3415551234' }, deps)).clientes[0].id, CLI)

// ── Guardar ──
const clave = randomUUID()
const pedido = { clave, clienteId: CLI, lineas: [L(1, 2), L(3, 3)], descuento: 10, entrega: 'Envío', envio: 5000, total: 2 * 9000 + 3 * 4495.5 + 5000 }
await mal('guardar', { ...pedido, lineas: [L(4, 1)] }, /precio mayorista/)
await mal('guardar', { ...pedido, lineas: [L(9, 1)] }, /ya no está/)
await mal('guardar', { ...pedido, lineas: [L(1, 5)] }, /^Sin stock: REMERA BOX M: quedan 4/)
await mal('guardar', { ...pedido, total: 1 }, /Un precio cambió/)
assert.equal((await q('select count(*)::int n from pedido_mayorista'))[0].n, 0, 'lo rechazado ⛔ queda guardado')
const g = await bien('guardar', pedido)
assert.equal(g.numero, 1); assert.equal(g.ficha.pedido.total, pedido.total); assert.equal(g.ficha.pedido.envio, 5000); assert.equal(g.ficha.pedido.descuento, 10)
assert.equal(g.ficha.pedido.prueba, false); assert.deepEqual(g.ficha.lineas.map((l) => l.precio), [10000, 4995], 'la ficha muestra el precio sin descuento')
assert.deepEqual(g.ficha.lineas[1].saleDe, [{ deposito: 'deposito', cantidad: 1 }, { deposito: 'local', cantidad: 2 }])
assert.deepEqual([await hay(1), await hay(3)], [[2, 0], [1, 0]], 'reserva en las dos ubicaciones')
const PED = g.ficha.pedido.id, VENTA = g.ficha.pedido.ventaId
const rep = await bien('guardar', pedido)
assert.equal(rep.numero, 1); assert.deepEqual(await hay(1), [2, 0], 'repetir ⛔ reserva dos veces')
await mal('guardar', { ...pedido, lineas: [L(1, 1)] }, /ya se guardó \(M-0001\)/)
await reglas('al guardar')

// Se cortó después de guardar y antes de entrar: el mismo botón lo termina.
const corte = randomUUID()
await q(`insert into pedido_mayorista (empresa_id, marca, clave, numero, origen, total, unidades, lineas, contacto) values ('areben', 'stunned', $1, 900, 'admin', 20000, 1, $2::jsonb, '{"entrega":"Retira en el local"}')`, [corte, JSON.stringify([{ product_id: 2, size_id: 20, cantidad: 1, precio: 20000 }])])
const lista0 = (await pedidosMayorista(deps)).pedidos.find((p) => p.numero === 900)
assert.equal(lista0.sinCliente, true, 'sin entrar se ve en «Falta el cliente», ⛔ desaparece')
const term = await bien('guardar', { clave: corte, clienteId: otro, lineas: [L(2, 1)], descuento: 0, entrega: 'Retira en el local', envio: 9999, total: 20000 })
assert.equal(term.ficha.pedido.sinCliente, false); assert.equal(term.ficha.pedido.envio, 0, 'retira ⇒ sin envío')

// ── Cobrar ──
const cobrar = (monto, imputado, ref = randomUUID()) => cobrarCuentaErp({ marca: 'zattia', usuario: 'bruno', body: { clienteId: CLI, linea: 'stunned', monto, cuenta: cat.cobro.cuentas.efectivo.id, ref, prueba: false, canal: 'mayorista', ...(imputado ? { imputar: [{ ventaId: VENTA, monto: imputado }] } : {}) } }, { db, cuenta: cuentaMotor })
assert.equal((await cobrar(10000, 10000)).ok, true)
let f = await pedidoMayorista({ id: PED }, deps)
assert.equal(f.pedido.pago, 'parcial'); assert.equal(f.pedido.falta, pedido.total - 10000); assert.deepEqual(f.pagos.map((p) => [p.cuenta, p.monto]), [['Efectivo', 10000]])

// ── Editar: lo que estaba conserva su precio aunque la lista cambie; lo nuevo, el de hoy ──
await q(`insert into producto_precio (empresa_id, marca, product_id, lista, precio, usuario, fuente) values ('areben', 'stunned', 1, 'mayorista', 12000, 't', 'carga')`)
await mal('cambiar', { pedidoId: PED, lineas: [L(1, 99)], descuento: 10, entrega: 'Envío', envio: 0 }, /^Sin stock: /)
let e = await bien('cambiar', { pedidoId: PED, lineas: [L(1, 1), L(2, 2)], descuento: 20, entrega: 'Envío', envio: 3000, total: 8000 + 2 * 16000 + 3000 })
assert.equal(e.ficha.pedido.total, 43000); assert.equal(e.ficha.pedido.descuento, 20); assert.deepEqual(e.ficha.lineas.map((l) => l.precio), [10000, 20000])
assert.equal(e.ficha.pedido.falta, 33000); assert.deepEqual([await hay(1), await hay(3)], [[3, 0], [3, 1]])
await reglas('al editar')

// ── Con factura ⛔ se toca ──
factura = { entera: { numero: 1 }, partes: 0 }
await mal('cambiar', { pedidoId: PED, lineas: [L(1, 1)], descuento: 0, entrega: 'Envío', envio: 0 }, /ya tiene factura/)
await mal('anular', { pedidoId: PED, motivo: 'x' }, /ya tiene factura/)
factura = null

// ── Preparar y despachar ──
await mal('paso', { pedidoId: PED, paso: 'despachado' }, /todavía no está preparado/)
await bien('paso', { pedidoId: PED, paso: 'preparar' })
const pre = await bien('paso', { pedidoId: PED, paso: 'preparado' })
assert.equal(pre.ficha.pedido.zona, 'pendiente_pago')
assert.equal((await q(`select sum(cantidad)::int n from stock_movimiento where product_id = 2`))[0].n, 4, 'al preparar baja el Físico')
await mal('paso', { pedidoId: PED, paso: 'despachado' }, /sin pagar/)
await reglas('al preparar')
// Editar ya preparado: lo que se saca vuelve al estante, ⛔ es un faltante.
e = await bien('cambiar', { pedidoId: PED, lineas: [L(1, 1), L(2, 1)], descuento: 20, entrega: 'Envío', envio: 3000 })
assert.equal((await q(`select sum(cantidad)::int n from stock_movimiento where product_id = 2`))[0].n, 5); assert.equal((await q('select count(*)::int n from stock_ajuste'))[0].n, 0)
assert.equal((await cobrar(20000, e.ficha.pedido.falta)).ok, true) // debe 17.000: quedan 3.000 a favor
f = await pedidoMayorista({ id: PED }, deps)
assert.equal(f.pedido.pago, 'pagado'); assert.equal(f.pedido.falta, 0)
await bien('paso', { pedidoId: PED, paso: 'despachado' })
await mal('cambiar', { pedidoId: PED, lineas: [L(1, 2)], descuento: 0, entrega: 'Envío', envio: 0 }, /ya se despachó/)
await mal('anular', { pedidoId: PED, motivo: 'x' }, /ya empezó/)

// ── Anular ──
await mal('anular', { pedidoId: term.ficha.pedido.id, motivo: ' ' }, /motivo/)
const an = await bien('anular', { pedidoId: term.ficha.pedido.id, motivo: 'Se arrepintió' })
assert.equal(an.ficha.pedido.etapa, 'anulado'); assert.equal(an.ficha.pedido.motivo, 'Se arrepintió'); assert.deepEqual(await hay(2), [0, 5])
await reglas('al final')

// ── Falta el cliente (el que llega del catálogo) y la lista ──
const { fichaSinCliente } = await import('../motor/venta/cliente.mjs')
const { entrarPedidoMayorista } = await import('../motor/pedido/venta.mjs')
const [{ id: DEL_CAT }] = await q(`insert into pedido_mayorista (empresa_id, marca, clave, numero, origen, total, unidades, lineas, contacto) values ('areben', 'stunned', 'catalogo-0001', 901, 'catalogo', 20000, 1, $1::jsonb, '{"nombre":"Ana","telefono":"3415559999"}') returning id::text`, [JSON.stringify([{ product_id: 2, size_id: 20, cantidad: 1, precio: 20000 }])])
assert.equal((await entrarPedidoMayorista(db, { pedido_id: DEL_CAT, cliente_id: await fichaSinCliente(db, 'areben'), usuario: 'catálogo' }, { sinCliente: true })).ok, true)
await mal('paso', { pedidoId: DEL_CAT, paso: 'preparar' }, /Falta el cliente/)
let lista = (await pedidosMayorista(deps)).pedidos
assert.deepEqual(lista.map((p) => [p.numero, p.etapa, p.sinCliente, p.cliente, p.falta]), [[901, 'pedido', true, 'Ana, 3415559999', 20000], [900, 'anulado', false, 'Sin teléfono', 0], [1, 'despachado', false, 'Local de Rosario', 0]])
const pasa = await bien('cliente', { pedidoId: DEL_CAT, clienteId: otro })
assert.equal(pasa.ficha.pedido.cliente.nombre, 'Sin teléfono')

// ── El redondeo es configuración: el total de la pantalla y el del motor son el mismo ──
await q(`insert into redondeo (empresa_id, marca, canal, paso, modo, desde, puesto_por) values ('areben', 'stunned', 'mayorista', 100, 'cercano', '2026-01-01', 't')`)
const red = await bien('guardar', { clave: randomUUID(), clienteId: CLI, lineas: [L(3, 1)], descuento: 0, entrega: 'Envío', envio: 50, total: 5050 })
assert.equal(red.ficha.pedido.total, 5050)
assert.equal((await bien('cambiar', { pedidoId: red.ficha.pedido.id, lineas: [L(3, 2)], descuento: 0, entrega: 'Envío', envio: 50, total: 10050 })).ficha.pedido.total, 10050)
await reglas('con redondeo')
// ── La reserva del catálogo que nadie paga: avisa, y al otro día anula (`api/_erp-mayorista-vencer.js`) ──
const { vencerReservas } = await import('../api/_erp-mayorista-vencer.js')
const { sumarHorasHabiles } = await import('../lib/erp/reserva-mayorista.core.js')
await q(`insert into stock_movimiento (linea, product_id, size_id, sku, deposito, cantidad, tipo, origen, clave, origen_ref, ocurrido_en, hora_exacta) values ('stunned', 3, 30, 'S3', 'deposito', 20, 'apertura', 't', 'mas3', 'mas3', '2026-10-29', true)`)
const RECIBIDO = new Date('2026-12-28T13:00:00Z') // lunes 10 h
const delCatalogo = async (numero, cliente = null) => {
  const [{ id }] = await q(`insert into pedido_mayorista (empresa_id, marca, clave, numero, origen, total, unidades, lineas, contacto, recibido_en) values ('areben', 'stunned', $1, $2, 'catalogo', 4995, 1, $3::jsonb, '{"nombre":"Ana","telefono":"341"}', $4) returning id::text`,
    [randomUUID(), numero, JSON.stringify([{ product_id: 3, size_id: 30, cantidad: 1, precio: 4995 }]), RECIBIDO])
  const r = await entrarPedidoMayorista(db, { pedido_id: id, cliente_id: cliente ?? await fichaSinCliente(db, 'areben'), usuario: 'catálogo' }, cliente ? undefined : { sinCliente: true })
  assert.equal(r.ok, true, JSON.stringify(r)); return id
}
await q(`update pedido_mayorista set anulado_en = now() where numero = 901`) // fuera de esta parte
const antesDe = await hay(3)
const SOLO = await delCatalogo(910), PAGA = await delCatalogo(911, otro), PREPARA = await delCatalogo(912, otro), CON_FACTURA = await delCatalogo(913)
const ventaDe = async (id) => (await q('select venta_id::text v from pedido_mayorista where id = $1', [id]))[0].v
const VF = await ventaDe(CON_FACTURA)
let mails = [], mailAnda = true, reloj = 0
const dv = { ...deps, ahora: () => reloj, facturacion: async (v) => (v === VF ? { entera: { numero: 1 }, partes: 0 } : null), avisar: async (m) => { mails.push(m); return mailAnda ? { ok: true } : { ok: false, motivo: 'caído' } } }
const a = (h) => { reloj = sumarHorasHabiles(RECIBIDO, h).getTime() }
const etapa = async (id) => (await pedidoMayorista({ id }, dv)).pedido.etapa
a(23); assert.deepEqual(await vencerReservas(dv), { avisados: [], anulados: [], errores: [] }); assert.equal(mails.length, 0)
mailAnda = false; a(24); assert.deepEqual(await vencerReservas(dv), { avisados: [], anulados: [], errores: ['mail'] })
a(60); assert.deepEqual((await vencerReservas(dv)).anulados, [], '🔴 sin mail ⛔ se anula, por tarde que sea')
mailAnda = true; mails = []; a(25); assert.deepEqual(await vencerReservas(dv), { avisados: [910, 911, 912], anulados: [], errores: [] })
assert.equal(mails.length, 1); assert.match(mails[0].texto, /M-0910[\s\S]*M-0911[\s\S]*M-0912/); assert.doesNotMatch(mails[0].texto, /M-0913/, 'con factura ⛔ se avisa')
a(26); assert.deepEqual((await vencerReservas(dv)).avisados, []); assert.equal(mails.length, 1, 'un solo mail por pedido')
// Uno paga una seña y otro pasa a preparación antes de vencer.
const sena = await cobrarCuentaErp({ marca: 'zattia', usuario: 'bruno', body: { clienteId: otro, linea: 'stunned', monto: 1000, cuenta: cat.cobro.cuentas.efectivo.id, ref: randomUUID(), prueba: false, canal: 'mayorista', imputar: [{ ventaId: await ventaDe(PAGA), monto: 1000 }] } }, { db, cuenta: cuentaMotor })
assert.equal(sena.ok, true, JSON.stringify(sena))
await bien('paso', { pedidoId: PREPARA, paso: 'preparar' })
a(47); assert.deepEqual((await vencerReservas(dv)).anulados, [])
a(48); assert.deepEqual(await vencerReservas(dv), { avisados: [], anulados: [910], errores: [] })
assert.deepEqual([await etapa(SOLO), await etapa(PAGA), await etapa(PREPARA), await etapa(CON_FACTURA)], ['anulado', 'pedido', 'a_preparar', 'pedido'])
const f910 = await pedidoMayorista({ id: SOLO }, dv); assert.equal(f910.pedido.motivo, 'Venció la reserva de 48 horas')
assert.equal((await q(`select usuario from pedido_mayorista_cambio where pedido_id = $1 and motivo = 'anulado'`, [SOLO]))[0].usuario, 'Vencimiento automático')
assert.equal((await hay(3)).reduce((x, y) => x + y), antesDe.reduce((x, y) => x + y) - 3, 'vuelve sólo lo del vencido')
assert.deepEqual((await q(`select contacto ? 'vencimiento' as v from pedido_mayorista where id = any($1)`, [[PAGA, PREPARA]])).map((x) => x.v), [false, false], 'al que pagó se le olvida lo fijado')
a(200); assert.deepEqual(await vencerReservas(dv), { avisados: [], anulados: [], errores: [] })
await reglas('al vencer')
console.log('✓ mayorista de Stunned, la pantalla y el vencimiento')
await db.end()
