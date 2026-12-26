// `api/_caja.js`: quién cobra, qué se le manda a GN y qué queda en `caja_venta`.
//
// La base (`createClient`) y GN (`fetch`) son falsos y ANOTAN lo que se les pide: el oráculo es el
// cuerpo que viajó a GN y la fila que quedó, ⛔ lo que contestó el handler.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { REGLAS_INICIALES } from '@/lib/caja/core.core.js'

type Fila = Record<string, unknown>

const base = {
  ventas: new Map<string, Fila>(),
  // Stunned (29-oct): las ventas de Areben Gestión que lee el turno (pedidos web cobrados en efectivo).
  erpVentas: [] as Fila[],
  erpPagos: [] as Fila[],
  erpCuentas: [] as Fila[],
  // El espejo de productos (la línea del renglón sale de acá: `lineasDelTicket`).
  productos: [] as Fila[],
  config: null as Fila | null,
  inventario: [] as Fila[],
  // F5: la cuenta de MP de Pagos recibidos y lo que «entró».
  usos: [] as Fila[],
  llaves: [] as Fila[],
  mpPagos: [] as Fila[],
  // W3: el turno propio.
  turnos: [] as Fila[],
  movs: [] as Fila[],
  // A6: las promos bancarias de la Agenda (base de BDI).
  agenda: [] as Fila[],
  // La feria de Liquidación (Bruno, 11-oct).
  liqItems: [] as Fila[],
  liqCampanias: [] as Fila[],
  // W6: las gift cards (`null` = falta la migración).
  giftLotes: [] as Fila[] | null,
  giftCards: [] as Fila[],
  giftMovs: [] as Fila[],
  /** Lo que contesta el trigger del saldo (sql/migrate-caja-gift-uso.sql; probado contra Postgres en scripts/probar-gift-pg.mjs). */
  giftError: null as string | null,
  // `caja_venta_mp` (sql/migrate-caja-cobros.sql): los pagos de una venta completada sumando cobros.
  ventaMp: [] as Fila[],
  giftChoques: 0,
  alCerrar: null as null | (() => void),
  // El arqueo (sql/migrate-caja-arqueo.sql): true = la base todavía ⛔ tiene `numero` ni `arqueo`.
  sinArqueo: false,
  // Sin sql/migrate-caja-gasto.sql: la columna `categoria` ⛔ existe.
  sinGasto: false,
  // Tanda 2 (sql/migrate-gasto-revision.sql): los gastos de la oficina; `sinRevision` = la migración ⛔ corrió.
  oficina: [] as Fila[],
  sinRevision: false,
  antesDeInsertar: null as null | (() => void),
  // sql/migrate-caja-dos-marcas.sql: Zattia y Stunned en un solo cobro. false = la migración ⛔ corrió.
  dosMarcas: false,
  // sql/migrate-caja-exhibicion.sql (`null` = la migración ⛔ corrió).
  exhibicion: null as Fila[] | null,
}
const gn = {
  posts: [] as Fila[],
  gets: [] as string[],
  authInventario: [] as string[],
  authPosts: [] as string[],
  respuestaPost: { status: 201, body: { data: { id: 1600001, number: 30100 } } as unknown },
  delDia: { data: [] as Fila[] },
  // Las que GN CREÓ (POST 2xx): aparecen en `ventas/obtener` como en el real (A12 las busca ahí).
  creadas: [] as Fila[],
  // W3b: `GET /ventas?account_id=…&include_payments=1` (los cobros de GN del turno).
  lista: { status: 200, body: { data: [] as Fila[], meta: { has_more_pages: false } } as unknown },
  // Cuántas `/ventas?` rebotan con 429 antes de contestar (el corte de 2 por segundo, 13-oct).
  rebotes: 0,
  // Cuántos POST de venta rebotan con 429 antes de contestar `respuestaPost` (19-oct).
  rebotesPost: 0,
}
const mp = { busquedas: 0 }
// El dashboard (`/api/puente/gastos`): lo que le llegó y lo que contesta.
const dash = { posts: [] as Array<{ body: Fila; sobre?: string }>, respuesta: { status: 200, body: { gasto_id: 'g-dash-1' } as unknown } }
// W1: el audit de TN (bdi-catalogo). `tramos` = la respuesta de cada pedido, en orden; anota la URL y el sobre.
const tn = { pedidos: [] as Array<{ url: string; sobre?: string }>, tramos: [] as Array<{ status: number; body: unknown }> }
const mailer = { posts: [] as Array<{ body: Fila; key?: string; url: string }> }

function consulta(tabla: string) {
  const filtros: Array<(f: Fila) => boolean> = []
  let accion: { tipo: 'select' } | { tipo: 'delete' } | { tipo: 'update'; cambios: Fila } | { tipo: 'insert'; fila: Fila } = { tipo: 'select' }
  let columnas = ''
  const filas = (): Fila[] => {
    const todas = tabla === 'caja_venta' ? [...base.ventas.values()] : tabla === 'caja_config' ? (base.config ? [base.config] : [])
      : tabla === 'mp_cuenta_uso' ? base.usos : tabla === 'mp_cuentas' ? base.llaves
      // `caja_turno.deposito` tiene default 'local' en la base (sql/migrate-caja-turno-deposito.sql): el mock lo pone igual.
      : tabla === 'caja_turno' ? (base.turnos.forEach((t) => { t.deposito ??= 'local' }), base.turnos) : tabla === 'caja_turno_mov' ? base.movs
      : tabla === 'agenda_promos' ? base.agenda : tabla === 'liquidacion_items' ? base.liqItems : tabla === 'liquidaciones' ? base.liqCampanias
      : tabla === 'caja_gift_lote' ? base.giftLotes ?? [] : tabla === 'caja_venta_mp' ? base.ventaMp : tabla === 'caja_gift_card' ? base.giftCards : tabla === 'caja_gift_mov' ? base.giftMovs : tabla === 'venta' ? base.erpVentas ?? [] : tabla === 'venta_pago_vigente' ? base.erpPagos ?? [] : tabla === 'cuenta_cobro' ? base.erpCuentas ?? [] : tabla === 'gasto_oficina' ? base.oficina : tabla === 'productos' ? base.productos
      // `venta:caja_venta(estado, anulada)`: la fila embebida por la clave foránea.
      : tabla === 'caja_exhibicion' ? (base.exhibicion ?? []).map((f) => Object.assign(f, { venta: base.ventas.get(String(f.venta_id)) ?? null })) : base.inventario
    return todas.filter((f) => filtros.every((p) => p(f)))
  }
  const ejecutar = () => {
    // Sin la migración del arqueo, Postgres rechaza leer o escribir sus columnas.
    if (tabla === 'caja_turno' && base.sinArqueo && (/\b(numero|arqueo)\b/.test(columnas) || (accion.tipo === 'update' && 'arqueo' in accion.cambios))) {
      return { data: null, error: { code: '42703', message: 'column caja_turno.numero does not exist' } }
    }
    if (tabla === 'caja_turno_mov' && base.sinGasto && (/\bcategoria\b/.test(columnas) || (accion.tipo === 'insert' && 'categoria' in accion.fila))) {
      return { data: null, error: { code: '42703', message: 'column caja_turno_mov.categoria does not exist' } }
    }
    if (base.sinRevision && (tabla === 'gasto_oficina' || /\brevision\b/.test(columnas) || (accion.tipo === 'update' && 'revision' in accion.cambios))) {
      return tabla === 'gasto_oficina'
        ? { data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.gasto_oficina' in the schema cache" } }
        : { data: null, error: { code: '42703', message: 'column caja_turno_mov.revision does not exist' } }
    }
    if (accion.tipo === 'insert' && tabla === 'gasto_oficina') {
      const g = { id: `0000000${base.oficina.length + 1}-aaaa-4000-8000-000000000000`.slice(-36), creado_en: new Date().toISOString(), revision: null, ...accion.fila }
      base.oficina.push(g)
      return { data: [g], error: null }
    }
    if (tabla === 'caja_exhibicion' && base.exhibicion === null) return { data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.caja_exhibicion' in the schema cache" } }
    if (accion.tipo === 'insert' && tabla === 'caja_exhibicion') {
      const nuevas = (accion.fila as unknown as Fila[]).map((n, i) => ({ id: `ex${base.exhibicion!.length + i + 1}`, creado_en: new Date().toISOString(), cerrado_en: null, venta_id: null, ...n }))
      base.exhibicion!.push(...nuevas)
      return { data: nuevas, error: null }
    }
    if (tabla.startsWith('caja_gift') && base.giftLotes === null) return { data: null, error: { code: 'PGRST205', message: `Could not find the table 'public.${tabla}' in the schema cache` } }
    if (accion.tipo === 'delete') {
      const fuera = new Set(filas())
      if (tabla === 'caja_gift_lote') base.giftLotes = (base.giftLotes ?? []).filter((f) => !fuera.has(f))
      if (tabla === 'caja_venta_mp') base.ventaMp = base.ventaMp.filter((f) => !fuera.has(f))
      return { data: [...fuera], error: null }
    }
    if (accion.tipo === 'insert' && tabla === 'caja_gift_lote') {
      const l = { id: (base.giftLotes ?? []).length + 1, creado_en: new Date().toISOString(), ...accion.fila }
      base.giftLotes!.push(l)
      return { data: [l], error: null }
    }
    if (accion.tipo === 'insert' && tabla === 'caja_venta_mp') {
      // La PK de `mp_pago_id`: un pago repetido tira el insert ENTERO.
      const nuevas = accion.fila as unknown as Fila[]
      if (nuevas.some((n) => base.ventaMp.some((c) => c.mp_pago_id === n.mp_pago_id))) return { data: null, error: { code: '23505', message: 'duplicate key' } }
      for (const n of nuevas) base.ventaMp.push({ creado_en: new Date().toISOString(), ...n })
      return { data: nuevas, error: null }
    }
    if (accion.tipo === 'insert' && tabla === 'caja_gift_card') {
      // La clave primaria: un código repetido tira el insert ENTERO (todo o nada, como Postgres).
      const nuevas = accion.fila as unknown as Fila[]
      if (base.giftChoques > 0) { base.giftChoques--; return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "caja_gift_card_pkey"' } } }
      if (nuevas.some((n) => base.giftCards.some((c) => c.codigo === n.codigo))) return { data: null, error: { code: '23505', message: 'duplicate key' } }
      for (const n of nuevas) base.giftCards.push({ estado: 'inactiva', monto: null, saldo: null, vence_en: null, creada_en: new Date().toISOString(), ...n })
      return { data: nuevas, error: null }
    }
    // El trigger de sql/migrate-caja-auditoria.sql (A7): ⛔ entra una venta ni un movimiento a un turno cerrado.
    if (accion.tipo === 'insert' && base.antesDeInsertar) { const h = base.antesDeInsertar; base.antesDeInsertar = null; h() }
    if (accion.tipo === 'insert' && (tabla === 'caja_venta' || tabla === 'caja_turno_mov') && accion.fila.turno_id != null) {
      const turnoId = accion.fila.turno_id
      const t = base.turnos.find((x) => x.id === turnoId)
      if (t && t.cerrado_en != null) return { data: null, error: { code: 'P0001', message: 'caja_turno_cerrado: el turno ya está cerrado' } }
    }
    if (accion.tipo === 'insert' && tabla === 'caja_turno') {
      const nuevo = accion.fila
      // El índice único parcial: un solo turno abierto por marca Y PUESTO (local / evento).
      if (base.turnos.some((t) => t.store === nuevo.store && (t.deposito ?? 'local') === (nuevo.deposito ?? 'local') && t.cerrado_en == null)) return { data: null, error: { code: '23505', message: 'duplicate key' } }
      const t = { id: `0000000${base.turnos.length + 1}-0000-4000-8000-000000000000`.slice(-36), abierto_en: new Date().toISOString(), cerrado_en: null, ...accion.fila }
      base.turnos.push(t)
      return { data: [t], error: null }
    }
    if (accion.tipo === 'insert' && tabla === 'mp_cuenta_uso') {
      const u = { desde: new Date().toISOString(), ...accion.fila }
      base.usos.push(u)
      return { data: [u], error: null }
    }
    if (accion.tipo === 'insert' && tabla === 'caja_turno_mov') {
      const m = { id: `m${base.movs.length + 1}`, creado_en: new Date().toISOString(), ...accion.fila }
      base.movs.push(m)
      return { data: [m], error: null }
    }
    // Zattia y Stunned juntas: un insert de DOS filas, todo o nada, y ⛔ entra en un turno cerrado.
    if (accion.tipo === 'insert' && tabla === 'caja_venta' && Array.isArray(accion.fila)) {
      const nuevas = accion.fila as Fila[]
      if (nuevas.some((n) => base.turnos.find((t) => t.id === n.turno_id)?.cerrado_en != null)) return { data: null, error: { code: 'P0001', message: 'caja_turno_cerrado: el turno ya está cerrado' } }
      if (nuevas.some((n) => base.ventas.has(String(n.id)))) return { data: null, error: { code: '23505', message: 'duplicate key' } }
      for (const n of nuevas) base.ventas.set(String(n.id), { intentos: 0, creada_en: new Date().toISOString(), ...n })
      return { data: nuevas.map((n) => base.ventas.get(String(n.id))!), error: null }
    }
    if (accion.tipo === 'insert') {
      const f = accion.fila
      if (f.gift && base.giftError) return { data: null, error: { code: 'P0001', message: base.giftError } }
      if (base.ventas.has(String(f.id))) return { data: null, error: { code: '23505', message: 'duplicate key' } }
      base.ventas.set(String(f.id), { intentos: 0, creada_en: new Date().toISOString(), ...f })
      return { data: [base.ventas.get(String(f.id))], error: null }
    }
    if (accion.tipo === 'update') {
      // El índice único de `mp_pago_id` (sql/migrate-caja-transferencia.sql).
      const pid = accion.cambios.mp_pago_id
      if (pid != null && [...base.ventas.values()].some((f) => f.mp_pago_id === pid)) return { data: null, error: { code: '23505', message: 'duplicate key' } }
      const cambios = accion.cambios
      const out = filas().map((f) => {
        const antes = f.estado
        Object.assign(f, cambios)
        // El trigger `caja_junta_sigue` (sql/migrate-caja-dos-marcas.sql; probado contra Postgres en scripts/probar-caja-dos-marcas-pg.mjs).
        const j = (f.a_mano as { junta?: { id: string; primera: boolean } } | null)?.junta
        if (tabla === 'caja_venta' && j?.primera && antes === 'esperando_pago' && f.estado !== antes) {
          const otra = base.ventas.get(j.id)!
          const { pagos_junta, ...conf } = (f.confirmacion ?? {}) as Fila
          Object.assign(otra, { estado: f.estado, mp_cruce: f.mp_cruce, confirmacion: f.confirmacion ? conf : null, ...(pagos_junta ? { pagos: pagos_junta } : {}), a_mano: { ...(otra.a_mano as Fila), junta: { ...((otra.a_mano as Fila).junta as Fila), ...(f.mp_pago_id ? { mp_pago_id: f.mp_pago_id } : {}) } }, cancelada_motivo: f.cancelada_motivo })
        }
        return f
      })
      // A7: lo que pasa «mientras se cierra» (una venta que se guardó justo antes del cierre).
      if (tabla === 'caja_turno' && accion.cambios.cerrado_en && out.length && base.alCerrar) { const h = base.alCerrar; base.alCerrar = null; h() }
      return { data: out, error: null }
    }
    return { data: filas(), error: null }
  }
  const q: Record<string, unknown> = {}
  q.select = (c?: string) => { columnas = String(c ?? ''); return q }
  // El filtro por la tabla embebida (`caja_turno!inner(store)`): el turno de la fila.
  q.eq = (c: string, v: unknown) => { filtros.push((f) => String(c === 'caja_turno.store' ? base.turnos.find((t) => t.id === f.turno_id)?.store : f[c]) === String(v)); return q }
  q.neq = (c: string, v: unknown) => { filtros.push((f) => f[c] !== v); return q }
  // Como Postgres: `%` es comodín, `\%` y `\_` son literales; ⛔ ignora tildes.
  q.ilike = (c: string, v: string) => {
    const re = new RegExp('^' + v.split(/(\\.|%)/).map((t) => (t === '%' ? '.*' : t.replace(/^\\/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('') + '$', 'is')
    filtros.push((f) => re.test(String(f[c] || '')))
    return q
  }
  q.is = (c: string, v: unknown) => { filtros.push((f) => (v === null ? f[c] == null : f[c] === v)); return q }
  q.in = (c: string, v: unknown[]) => { filtros.push((f) => v.map(String).includes(String(f[c]))); return q }
  q.not = (c: string, op: string, v: unknown) => { filtros.push((f) => (op === 'is' && v === null ? f[c] != null : true)); return q }
  // Números como números (`espera_monto`), fechas como texto ISO.
  const comparar = (a: unknown, b: unknown) => (typeof b === 'number' ? Number(a) - b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0)
  q.gte = (c: string, v: string | number) => { filtros.push((f) => f[c] != null && comparar(f[c], v) >= 0); return q }
  q.lte = (c: string, v: string | number) => { filtros.push((f) => f[c] != null && comparar(f[c], v) <= 0); return q }
  q.lt = (c: string, v: string) => { filtros.push((f) => String(f[c]) < v); return q }
  // `.or('revision.is.null,revision.eq.rechazado')`: sólo lo que usa el handler (is.null / eq.<valor>).
  // También `and(a.eq.x,b.eq.y)` adentro (los cambios del cierre, 7-dic): se parte por las comas de AFUERA de los paréntesis.
  q.or = (expr: string) => {
    const partir = (t: string) => { const out: string[] = []; let n = 0, ini = 0; for (let i = 0; i < t.length; i++) { if (t[i] === '(') n++; else if (t[i] === ')') n--; else if (t[i] === ',' && n === 0) { out.push(t.slice(ini, i)); ini = i + 1 } } out.push(t.slice(ini)); return out }
    const cumple = (f: Fila, x: string): boolean => {
      if (x.startsWith('and(')) return partir(x.slice(4, -1)).every((y) => cumple(f, y))
      const [c, op, v] = x.split('.')
      return op === 'is' && v === 'null' ? f[c] == null : op === 'eq' ? String(f[c]) === v : false
    }
    const partes = partir(expr)
    filtros.push((f) => partes.some((x) => cumple(f, x)))
    return q
  }
  q.order = () => q
  q.limit = () => q
  q.range = () => q
  q.insert = (f: Fila) => { accion = { tipo: 'insert', fila: f }; return q }
  q.update = (c: Fila) => { accion = { tipo: 'update', cambios: c }; return q }
  q.delete = () => { accion = { tipo: 'delete' }; return q }
  q.upsert = async (f: Fila) => { if (!base.config) base.config = f; return { error: null } }
  q.maybeSingle = async () => { const r = ejecutar(); return { data: r.data ? r.data[0] ?? null : null, error: r.error } }
  q.single = async () => { const r = ejecutar(); return { data: r.data ? r.data[0] ?? null : null, error: r.error } }
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve(ejecutar()).then(ok)
  return q
}

// 🪙 El aviso de «falta cambio» (Bruno, 22-oct): ⛔ sale a ningún celular, se mira a quién y qué.
const avisar = vi.fn(async () => ({ enviados: 1, fallas: 0, telefonos: 1 }))
vi.mock('../api/_push.js', () => ({ avisar }))
// El stock de Stunned del LIBRO (prueba del corte, 28-oct): ⛔ hay base en los tests.
// El stock del LOCAL de muchas variantes («Pendiente de exhibición»); un error = Areben Gestión ⛔ contesta.
const stockLocalDelLibro = vi.fn(async (..._a: unknown[]) => new Map<string, number>() as Map<string, number> | { error: string })
const stockDelLibro = vi.fn(async (..._a: unknown[]) => ({ local: 0, deposito: 14 }) as { local: number; deposito: number } | { error: string })
// La venta de una línea cortada, al motor: ⛔ hay base en los tests.
const registrarEnErp = vi.fn(async (_s: string, _v: Fila) => ({ ok: true, numero: 41 }) as { ok: true; numero: number } | { ok: false; error: string; reintentable: boolean })
// Los cortes (`erp_corte`) que ve la Caja. `falla` = la base ⛔ contesta y no hay lectura vieja.
const corte = { cortes: {} as Record<string, string>, falla: false }
vi.mock('../api/_caja-corte.js', () => ({ cortesDeCaja: async () => { if (corte.falla) throw new Error('sin base'); return corte.cortes } }))
// El depósito Evento de Areben Gestión (motor sql/058): prendido o apagado, sin base.
const eventoActivo = vi.fn(async () => ({ activo: false }) as { activo: boolean } | { error: string })
// El PIN de vender sin stock (`lib/caja/pin-venta.core.js`), sin base.
const faltanEnElLibro = vi.fn(async (..._a: unknown[]) => [] as Fila[] | { error: string })
const autorizarPinDeVenta = vi.fn(async (..._a: unknown[]) => ({ autoriza: { usuario: 'encargada', motivo: 'pin_encargada' } }) as { autoriza: Fila } | { status: number; error: string })
// Las bikinis de Areben Gestión (`conjuntosDeCaja`): sin motor, la lista que pone el test.
const kits = { conjuntos: [] as Fila[] }
const conjuntosDeCaja = vi.fn(async () => ({ conjuntos: kits.conjuntos }))
// Las cuentas reales del ERP («Cambiar cuenta», 13-dic): las de Areben y Darío en Mercado Pago, y la «Terceros».
const cuentasRealesDeCaja = vi.fn(async (..._a: unknown[]) => ({ cuentas: [
  { id: 'real-areben', titular: 'areben', nombre: 'Cuenta Corriente', banco: 'Mercado Pago', activa: true },
  { id: 'real-dario', titular: 'dario', nombre: 'Caja de Ahorro', banco: 'Mercado Pago', activa: true },
  { id: 'real-terceros', titular: 'tercero', nombre: 'Terceros', banco: null, activa: true },
] }) as { cuentas: Fila[] } | { error: string })
vi.mock('../api/_caja-motor.js', async (orig) => ({ ...(await orig<object>()), stockDelLibro, stockLocalDelLibro, registrarEnErp, eventoActivo, faltanEnElLibro, autorizarPinDeVenta, conjuntosDeCaja, cuentasRealesDeCaja, productoGift: async () => ({ product_id: 900, size_id: 901 }) }))
// El canje de bikinis (2-dic): Canjes vive en la base maestra; acá, el canje que pone el test y quién lo entregó.
const canjePos = { canje: null as null | { persona: string; bikinis: number } | { error: string } }
const canjeParaCobrar = vi.fn(async (..._a: unknown[]) => canjePos.canje)
const entregarCanjeEnPos = vi.fn(async (_a: Fila) => true)
const { fueraDelEstante } = vi.hoisted(() => ({ fueraDelEstante: vi.fn(async (..._a: unknown[]) => new Map<number, Record<string, number>>()) }))
vi.mock('../api/_pedidos-fuera.js', () => ({ fueraDelEstante }))
vi.mock('../api/_caja-canje.js', () => ({ canjeParaCobrar, entregarCanjeEnPos, canjesParaElPos: async () => [] }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: (t: string) => consulta(t), rpc: async () => (base.dosMarcas ? { data: true, error: null } : { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }) }) }))

function resFalso() {
  const r = {
    code: 0 as number,
    body: null as Record<string, unknown> | null,
    setHeader() {},
    status(c: number) { r.code = c; return r },
    json(b: unknown) { r.body = b as Record<string, unknown>; return r },
    end() { return r },
  }
  return r
}

const sobre = (d: unknown) => Buffer.from(JSON.stringify(d), 'utf8').toString('base64')
const CAJERA = { name: 'cajera', admin: false, cuenta: null, acceso: { zattia: { caja: true } }, funcion: [] }
const OTRA = { name: 'otra', admin: false, cuenta: null, acceso: { zattia: { exhib: true } }, funcion: [] }

const respuesta = (status: number, body: unknown) => ({
  ok: status >= 200 && status < 300, status, headers: { get: () => null },
  text: async () => JSON.stringify(body), json: async () => body,
})

function conSesion(perfil: unknown) {
  vi.stubGlobal('fetch', vi.fn(async (url: string, opts?: { method?: string; body?: string; headers?: Record<string, string> }) => {
    if (String(url).includes('gestionnube.com')) {
      if (opts?.method === 'POST') {
        const cuerpo = JSON.parse(String(opts.body))
        gn.posts.push(cuerpo)
        gn.authPosts.push(String(opts?.headers?.Authorization))
        if (gn.rebotesPost > 0) { gn.rebotesPost--; return respuesta(429, { message: 'Too Many Attempts.' }) }
        const d = (gn.respuestaPost.body as { data?: Fila } | null)?.data
        if (gn.respuestaPost.status < 300 && d) gn.creadas.push({ ...d, integration_id: cuerpo.integration_id })
        return respuesta(gn.respuestaPost.status, gn.respuestaPost.body)
      }
      gn.gets.push(String(url))
      if (String(url).includes('/ventas/obtener')) return respuesta(200, { ...gn.delDia, data: [...gn.delDia.data, ...gn.creadas] })
      if (String(url).includes('/ventas?') && gn.rebotes > 0) { gn.rebotes--; return respuesta(429, { message: 'Too Many Attempts.' }) }
      if (String(url).includes('/ventas?')) return respuesta(gn.lista.status, gn.lista.body)
      if (String(url).includes('/ventas/referencias')) return respuesta(200, { cuentas: [{ id: 12921, name: 'Efectivo', balance: 114084283.83 }, { id: 99, name: 'Mercado Pago', balance: 5 }] })
      if (String(url).includes('/inventario/')) gn.authInventario.push(String(opts?.headers?.Authorization))
      if (String(url).includes('/inventario/')) return respuesta(200, { product_id: 7, variantes: [{ size_id: 8, stock_por_tienda: [{ store_id: 11780, available_quantity: 1 }, { store_id: 18210, available_quantity: 4 }] }] })
      return respuesta(404, {})
    }
    if (String(url).includes('/api/puente/gastos')) {
      dash.posts.push({ body: JSON.parse(String(opts?.body)), sobre: opts?.headers?.['x-puente-auth'] })
      return respuesta(dash.respuesta.status, dash.respuesta.body)
    }
    if (String(url).includes('tiendanube-audit')) {
      tn.pedidos.push({ url: String(url), sobre: opts?.headers?.['x-monitor-auth'] })
      const t = tn.tramos[tn.pedidos.length - 1] || { status: 200, body: { ok: true, ordenes: [], total_en_rango: 0 } }
      return respuesta(t.status, t.body)
    }
    if (String(url).startsWith('https://api.mercadopago.com/v1/payments/search')) {
      mp.busquedas++
      return respuesta(200, { results: base.mpPagos })
    }
    if (String(url).startsWith('https://mailer.test')) {
      mailer.posts.push({ url: String(url), body: JSON.parse(String(opts?.body)), key: opts?.headers?.['x-ticket-key'] })
      // El aviso interno (lib/mailer/aviso.core.js) contesta a quién salió.
      if (String(url).endsWith('/api/externo/aviso')) return respuesta(200, { ok: true, enviados: (JSON.parse(String(opts?.body)).para as string[]).map((para) => ({ para })) })
      return respuesta(200, { encolado: true, runId: 'r1' })
    }
    return { ok: true, json: async () => ({ ok: true, perfil }) }
  }))
}

async function correr(req: Record<string, unknown>) {
  const { default: handler } = await import('../api/_caja.js')
  const res = resFalso()
  await (handler as (q: unknown, s: unknown) => Promise<void>)(req, res)
  return res
}
const req = (method: 'GET' | 'POST', query: Record<string, unknown>, body?: Record<string, unknown>) => ({
  method, headers: { 'x-monitor-auth': sobre({ user: 'x', pass: 'p' }) }, query, body,
})

const CUENTA_MP = 136578181
/** A6: una promo bancaria de crédito con descuento que corre TODOS los días en el mostrador. */
const PROMO_CREDITO_HOY = { banco: 'Galicia', medio: 'credito', beneficio: { tipo: 'descuento', pct: 10 }, regla: { tipo: 'diaria' }, desde: '2026-01-01', hasta: null, canales: ['mostrador'], marcas: [], activa: true }
const TURNO_ID = '11111111-2222-4333-8444-555555555555'
const ID = '3f1c2b9e-6a4d-4c1e-9b7a-2d5e8f0a1b3c'
// $25.490 en efectivo ⇒ $21.700 (la venta #30021 del POS de GN).
const VENTA = { action: 'confirmar', id: ID, items: [{ product_id: 7, size_id: 8, cantidad: 1, precio: 25490 }], pagos: [{ cuenta: 12921 }], total: 21700, pagaCon: 22000 }

beforeEach(async () => {
  base.exhibicion = null; stockLocalDelLibro.mockReset(); stockLocalDelLibro.mockImplementation(async () => new Map())
  base.dosMarcas = false; base.ventas = new Map(); base.config = null; base.inventario = []; base.productos = []
  corte.cortes = {}; corte.falla = false; kits.conjuntos = []; canjePos.canje = null; registrarEnErp.mockClear(); stockDelLibro.mockClear(); faltanEnElLibro.mockClear(); autorizarPinDeVenta.mockClear()
  base.usos = [{ store: 'zattia', cuenta_id: CUENTA_MP, desde: '2026-10-01T12:00:00.000Z' }]
  base.llaves = [{ store: 'zattia', cuenta_id: CUENTA_MP, nombre: 'BDIACCESORIOS', token: 'APP_USR-llave' }]
  base.mpPagos = []; mp.busquedas = 0
  // Hay un turno abierto: las ventas de los tests de antes de W3 se cobran adentro de él.
  base.liqCampanias = []
  base.turnos = [{ id: TURNO_ID, store: 'zattia', fondo: 50000, abierto_en: '2026-10-04T12:00:00.000Z', cerrado_en: null, abierto_por: 'cajera', abierto_por_usuario: 'cajera' }]; base.movs = []
  mailer.posts = []; delete process.env.MAILER_URL; delete process.env.MAILER_TICKET_KEY
  gn.posts = []; gn.gets = []; gn.authInventario = []; gn.authPosts = []; gn.respuestaPost = { status: 201, body: { data: { id: 1600001, number: 30100 } } }; gn.delDia = { data: [] }; gn.creadas = []; base.agenda = [];
  base.giftLotes = []; base.giftCards = []; base.giftChoques = 0; base.giftMovs = []; base.giftError = null; base.ventaMp = []
  // Bruno, 11-oct: la cuenta de MP del test asienta en Transferencia (13015, Areben Comercial).
  base.config = { store: 'zattia', reglas: { ...REGLAS_INICIALES, transferenciaPorMp: { [CUENTA_MP]: 13015 } }, politica_cambio: null }; base.alCerrar = null; base.antesDeInsertar = null; base.sinArqueo = false; base.sinGasto = false
  base.oficina = []; base.sinRevision = false; dash.posts = []; dash.respuesta = { status: 200, body: { gasto_id: 'g-dash-1' } }
  process.env.DASHBOARD_PUENTE_SECRET = 's'.repeat(40)
  gn.lista = { status: 200, body: { data: [], meta: { has_more_pages: false } } }
  gn.rebotes = 0; gn.rebotesPost = 0
  process.env.ZATTIA_SUPABASE_URL = 'https://x.supabase.co'
  process.env.ZATTIA_SUPABASE_SERVICE_KEY = 'k'
  process.env.GN_TOKEN_VENTAS = 'tok-ventas'
  process.env.GN_TOKEN_ZATTIA = 'tok-zattia'
  // Después de las variables: `_gn.js` lee los tokens al cargarse.
  ;(await import('../api/_caja.js')).olvidarCobrosGN()
})
afterEach(() => { vi.unstubAllGlobals() })

describe('caja · permiso', () => {
  it('sin el permiso `caja` ⇒ 403 y ⛔ sale nada a GN', async () => {
    conSesion(OTRA)
    const r = await correr(req('POST', {}, VENTA))
    expect(r.code).toBe(403)
    expect(gn.posts).toHaveLength(0)
    expect(base.ventas.size).toBe(0)
  })
  it('una marca sin Caja ⇒ 400; BDI sin el permiso de BDI ⇒ 403 (V4)', async () => {
    conSesion(CAJERA)
    expect((await correr(req('GET', { action: 'config', store: 'mayorista' }))).code).toBe(400)
    expect((await correr(req('GET', { action: 'config', store: 'bdi' }))).code).toBe(403)
  })
  // Rediseño fase 5: la marca es configuración (`lib/caja/marcas.core.js`). Zattia tiene que quedar IDÉNTICA.
  it('la venta sale al modo Local de Zattia: local 11780, Consumidor Final 137131, canal 3', async () => {
    conSesion(CAJERA)
    const r = await correr(req('POST', {}, VENTA))
    expect(r.code).toBe(200)
    expect(gn.posts[0]).toMatchObject({ store_id: 11780, client_id: 137131, channel_id: 3 })
  })
})

describe('caja · formas de pago y descuentos a mano (Bruno, 4-oct)', () => {
  const ADMIN_ = { name: 'admin', admin: true, cuenta: null, acceso: {}, funcion: [] }

  it('una cuenta que ⛔ está detrás de ninguna forma de pago ⇒ 400 y ⛔ sale a GN', async () => {
    conSesion(CAJERA)
    const r = await correr(req('POST', {}, { ...VENTA, pagos: [{ cuenta: 13014 }], total: 25500 }))
    expect(r.code).toBe(400)
    expect(String(r.body?.error)).toMatch(/forma de pago/)
    expect(gn.posts).toHaveLength(0)
  })

  it('la fila guarda el MEDIO, ⛔ el nombre de la cuenta de GN', async () => {
    conSesion(CAJERA)
    base.agenda = [PROMO_CREDITO_HOY]
    const r = await correr(req('POST', {}, { ...VENTA, pagos: [{ cuenta: 25172 }], total: 22900, pagaCon: null }))
    expect(r.code).toBe(200)
    expect((base.ventas.get(ID)!.pagos as Fila[])[0]).toMatchObject({ cuenta: 25172, nombre: 'Tarjeta de crédito' })
  })

  it('el descuento a la venta se rearma en el servidor: el total de la pantalla tiene que coincidir', async () => {
    conSesion(CAJERA)
    const items = [{ product_id: 7, size_id: 8, cantidad: 1, precio: 10000, rebaja: { tipo: 'pct', valor: 20 } }]
    const mal = await correr(req('POST', {}, { ...VENTA, items, total: 6800, descuentoVenta: { tipo: 'pct', valor: 10 } }))
    expect(mal.code).toBe(409)
    expect(gn.posts).toHaveLength(0)
    const r = await correr(req('POST', {}, { ...VENTA, items, total: 6100, pagaCon: 6100, descuentoVenta: { tipo: 'pct', valor: 10 } }))
    expect(r.code).toBe(200)
    const p = gn.posts[0] as { items: Fila[]; payments: Fila[]; discount_amount: number }
    expect(p.items[0]).toMatchObject({ unit_price: 10000, discount: 0 })
    expect(p.discount_amount).toBe(3900)
    expect(base.ventas.get(ID)).toMatchObject({ subtotal: 8000, total: 6100 })
    expect((base.ventas.get(ID)!.pagos as Fila[])[0]).toMatchObject({ rebaja: 800, descuento: 1080 })
  })

  it('🔑 bajadas (Bruno, 12-oct): cómo se cobra la oferta, sólo un admin y validado', async () => {
    const oferta = { efectivo: 'final', transferencia: 'final', debito: 'recargo', credito: 'recargo', recargo: 10 }
    conSesion(CAJERA)
    expect((await correr(req('POST', {}, { action: 'bajadas', oferta }))).code).toBe(403)
    conSesion(ADMIN_)
    expect((await correr(req('POST', {}, { action: 'bajadas', oferta: { ...oferta, efectivo: 'recargo' } }))).code).toBe(400)
    expect((await correr(req('POST', {}, { action: 'bajadas', oferta: { ...oferta, recargo: 90 } }))).code).toBe(400)
    const r = await correr(req('POST', {}, { action: 'bajadas', oferta }))
    expect(r.code).toBe(200)
    expect((base.config as { reglas: Fila }).reglas).toMatchObject({ oferta })
    expect((r.body?.reglas as Fila).oferta).toEqual(oferta)
  })

  it('🔑 bajadas (Bruno, 11-oct): la cuenta de GN de la transferencia es la de la cuenta de MP en uso', async () => {
    conSesion(CAJERA)
    expect((await correr(req('POST', {}, { action: 'bajadas', transferenciaPorMp: { mp: CUENTA_MP, gn: 20595 } }))).code).toBe(403)
    conSesion(ADMIN_)
    expect((await correr(req('POST', {}, { action: 'bajadas', transferenciaPorMp: { mp: CUENTA_MP, gn: 12921 } }))).code).toBe(400)
    expect((await correr(req('POST', {}, { action: 'bajadas', transferenciaPorMp: { mp: 999, gn: 20595 } }))).code).toBe(404)
    const r = await correr(req('POST', {}, { action: 'bajadas', transferenciaPorMp: { mp: CUENTA_MP, gn: 20595 } }))
    expect(r.code).toBe(200)
    expect((base.config as { reglas: Fila }).reglas).toMatchObject({ transferenciaPorMp: { [CUENTA_MP]: 20595 } })
    // La pantalla recibe la cuenta ya resuelta, y la venta por transferencia va a esa.
    expect((r.body?.reglas as Fila).transferenciaA).toBe(20595)
    conSesion(CAJERA)
    expect(((await correr(req('GET', { action: 'config' }))).body?.reglas as Fila).transferenciaA).toBe(20595)
    expect((await correr(req('POST', {}, { ...VENTA, pagos: [{ cuenta: 13015 }], total: 22900, pagaCon: null }))).code).toBe(400)
    expect((await correr(req('POST', {}, { ...VENTA, pagos: [{ cuenta: 20595 }], total: 22900, pagaCon: null }))).code).toBe(200)
  })

  it('sin mapeo para la cuenta de MP en uso, la transferencia ⛔ se cobra', async () => {
    conSesion(CAJERA)
    await correr(req('GET', { action: 'config' }))
    ;(base.config as { reglas: Fila }).reglas = { ...((base.config as { reglas: Fila }).reglas), transferenciaPorMp: {} }
    expect(((await correr(req('GET', { action: 'config' }))).body?.reglas as Fila).transferenciaA).toBeNull()
    expect((await correr(req('POST', {}, TRANSF))).code).toBe(400)
  })

  it('cuenta de MP donde se detectan las transferencias: la MISMA de Pagos recibidos; cambiarla, sólo admin', async () => {
    base.llaves = [{ cuenta_id: CUENTA_MP, token: 'APP_USR-llave', nombre: 'BDIACCESORIOS', store: 'zattia' }, { cuenta_id: 999, token: 'APP_USR-otra', nombre: 'AREBEN', store: 'zattia' }]
    conSesion(CAJERA)
    const c = await correr(req('GET', { action: 'cuentas-mp' }))
    expect(c.body).toEqual({ enUso: { cuenta_id: CUENTA_MP, nombre: 'BDIACCESORIOS' } })
    expect(JSON.stringify(c.body)).not.toContain('APP_USR')
    expect((await correr(req('POST', {}, { action: 'usar-mp', cuenta_id: 999 }))).code).toBe(403)
    conSesion(ADMIN_)
    expect((await correr(req('GET', { action: 'cuentas-mp' }))).body).toMatchObject({ cuentas: [{ cuenta_id: CUENTA_MP }, { cuenta_id: 999, nombre: 'AREBEN' }] })
    expect((await correr(req('POST', {}, { action: 'usar-mp', cuenta_id: 12345 }))).code).toBe(404)
    const r = await correr(req('POST', {}, { action: 'usar-mp', cuenta_id: 999 }))
    expect(r.body).toEqual({ enUso: { cuenta_id: 999, nombre: 'AREBEN' } })
    expect(base.usos.at(-1)).toMatchObject({ store: 'zattia', cuenta_id: 999 })
  })

  it('logo del ticket: sólo admin, PNG o JPG, y vuelve en la configuración', async () => {
    const logo = { src: 'data:image/png;base64,iVBORw0KGgo=', ancho: 400, alto: 120 }
    conSesion(CAJERA)
    expect((await correr(req('POST', {}, { action: 'logo', logo }))).code).toBe(403)
    conSesion(ADMIN_)
    expect((await correr(req('POST', {}, { action: 'logo', logo: { ...logo, src: 'data:text/html;base64,PHNjcmlwdD4=' } }))).code).toBe(400)
    expect((await correr(req('POST', {}, { action: 'logo', logo: { ...logo, ancho: 0 } }))).code).toBe(400)
    expect((await correr(req('POST', {}, { action: 'logo', logo }))).code).toBe(200)
    expect((await correr(req('GET', { action: 'config' }))).body).toMatchObject({ ticket_logo: logo })
    expect((await correr(req('POST', {}, { action: 'logo', logo: null }))).code).toBe(200)
    expect((await correr(req('GET', { action: 'config' }))).body).toMatchObject({ ticket_logo: null })
  })

  it('🔑 logo por marca (Bruno, 12-oct): el de Stunned ⛔ pisa el de Zattia, y al revés', async () => {
    const z = { src: 'data:image/png;base64,WkFUVElB', ancho: 400, alto: 120 }
    const st = { src: 'data:image/png;base64,U1RVTk5FRA==', ancho: 300, alto: 300 }
    conSesion(ADMIN_)
    expect((await correr(req('POST', {}, { action: 'logo', logo: st, marca: 'otra' }))).code).toBe(400)
    expect((await correr(req('POST', {}, { action: 'logo', logo: z }))).code).toBe(200)
    const r = await correr(req('POST', {}, { action: 'logo', logo: st, marca: 'stunned' }))
    expect(r.body).toEqual({ ticket_logo: z, ticket_logo_stunned: st })
    expect((await correr(req('GET', { action: 'config' }))).body).toMatchObject({ ticket_logo: z, ticket_logo_stunned: st })
    // Eliminar el de Zattia deja el de Stunned.
    expect((await correr(req('POST', {}, { action: 'logo', logo: null }))).body).toEqual({ ticket_logo: null, ticket_logo_stunned: st })
    expect((await correr(req('GET', { action: 'config' }))).body).toMatchObject({ ticket_logo: null, ticket_logo_stunned: st })
  })

  it('🔴 productos de feria trabados: un admin los marca y el servidor EXIGE la cuenta de feria', async () => {
    conSesion(CAJERA)
    expect((await correr(req('POST', {}, { action: 'bajadas', feriaProductos: [{ id: 7, nombre: 'CORSET' }] }))).code).toBe(403)
    conSesion(ADMIN_)
    expect((await correr(req('POST', {}, { action: 'bajadas', feriaProductos: [{ id: 'x' }] }))).code).toBe(400)
    const r = await correr(req('POST', {}, { action: 'bajadas', feriaProductos: [{ id: 7, nombre: 'CORSET' }, { id: 7, nombre: 'CORSET' }] }))
    expect(r.code).toBe(200)
    expect((base.config as { reglas: Fila }).reglas).toMatchObject({ feriaProductos: [{ id: 7, nombre: 'CORSET' }] })
    conSesion(CAJERA)
    // A la cuenta de efectivo normal, con su −15 %: ⛔.
    const mal = await correr(req('POST', {}, VENTA))
    expect(mal.code).toBe(400)
    expect(mal.body).toMatchObject({ error: expect.stringMatching(/oferta/) })
    expect(gn.posts).toHaveLength(0)
    // A la de feria, precio final: $25.490 ⇒ $25.500 redondeado.
    const bien = await correr(req('POST', {}, { ...VENTA, pagos: [{ cuenta: 25867 }], total: 25500, pagaCon: 25500 }))
    expect(bien.code).toBe(200)
    expect((gn.posts[0] as { payments: Fila[] }).payments).toEqual([expect.objectContaining({ amount: 25500, account_id: 25867 })])
  })
})

describe('caja · promos (W5)', () => {
  const ADMIN_ = { name: 'admin', admin: true, cuenta: null, acceso: {}, funcion: [] }
  const pct = { id: 'p1', nombre: '20% corset', tipo: 'pct', pct: 20, desde: '2026-01-01', alcance: { tipo: 'productos', productos: [{ id: 7, nombre: 'CORSET' }] } }
  const minimo = { id: 'p2', nombre: '$2.000 desde $20.000', tipo: 'monto_minimo', minimo: 20000, pesos: 2000, desde: '2026-01-01', alcance: { tipo: 'todo' } }

  it('sólo un admin las carga, y el servidor las valida', async () => {
    conSesion(CAJERA)
    expect((await correr(req('POST', {}, { action: 'promos', promos: [pct] }))).code).toBe(403)
    conSesion(ADMIN_)
    expect((await correr(req('POST', {}, { action: 'promos', promos: [{ ...pct, pct: 0 }] }))).code).toBe(400)
    expect((await correr(req('POST', {}, { action: 'promos', promos: [pct] }))).code).toBe(200)
    expect((base.config as { reglas: Fila }).reglas).toMatchObject({ promos: [{ id: 'p1', pct: 20, activa: true, hasta: null }] })
  })

  it('🔑 el SERVIDOR aplica la promo: $25.490 −20 % = $20.392, en efectivo −15 % ⇒ $17.300', async () => {
    conSesion(ADMIN_)
    await correr(req('POST', {}, { action: 'promos', promos: [pct] }))
    conSesion(CAJERA)
    // El total de antes (sin promo) ya ⛔ coincide: 409 y ⛔ sale nada.
    expect((await correr(req('POST', {}, VENTA))).code).toBe(409)
    expect(gn.posts).toHaveLength(0)
    const r = await correr(req('POST', {}, { ...VENTA, total: 17300, pagaCon: 17300 }))
    expect(r.code).toBe(200)
    const p = gn.posts[0] as { items: Fila[]; payments: Fila[]; discount_amount: number }
    expect(p.payments).toEqual([expect.objectContaining({ amount: 17300, account_id: 12921 })])
    expect(p.items).toEqual([expect.objectContaining({ unit_price: 25490, discount: 0 })])
    expect(p.discount_amount).toBe(8190)
    expect((base.ventas.get(ID) as { renglones: Fila[] }).renglones[0]).toMatchObject({ promos: ['20% corset'], rebaja: 5098 })
  })

  it('la de compra va como descuento a la venta, y el descuento a mano la REEMPLAZA', async () => {
    conSesion(ADMIN_)
    await correr(req('POST', {}, { action: 'promos', promos: [minimo] }))
    conSesion(CAJERA)
    // $25.490 − $2.000 = $23.490 × 0,85 = $19.966,50 ⇒ $20.000
    expect((await correr(req('POST', {}, { ...VENTA, total: 20000, pagaCon: 20000 }))).code).toBe(200)
    // Con $1.000 a mano: $24.490 × 0,85 = $20.816,50 ⇒ $20.800
    const otra = { ...VENTA, id: '4f1c2b9e-6a4d-4c1e-9b7a-2d5e8f0a1b3c', descuentoVenta: { tipo: 'pesos', valor: 1000 }, total: 20800, pagaCon: 20800 }
    expect((await correr(req('POST', {}, otra))).code).toBe(200)
  })
})

describe('caja · confirmar', () => {
  it('guarda, manda a GN el descuento en pesos y queda en_gn con su número', async () => {
    conSesion(CAJERA)
    const r = await correr(req('POST', {}, VENTA))
    expect(r.code).toBe(200)
    expect(gn.posts).toHaveLength(1)
    const p = gn.posts[0] as { items: Fila[]; payments: Fila[]; integration_id: string; discount_amount: number }
    expect(p.integration_id).toBe(ID)
    expect(p.items[0]).toMatchObject({ unit_price: 25490, discount: 0, quantity: 1 })
    expect(p.discount_amount).toBe(3790)
    expect(p.payments).toEqual([expect.objectContaining({ amount: 21700, account_id: 12921 })])
    const fila = base.ventas.get(ID)!
    expect(fila).toMatchObject({ estado: 'en_gn', gn_sale_id: 1600001, gn_number: 30100, total: 21700, paga_con: 22000, usuario: 'cajera', intentos: 1 })
    // la configuración se sembró con la del POS de GN
    expect(base.config).toBeTruthy()
  })

  it('F4: con mail, ya en GN, pide el ticket al mailer (llave en el header) y el nombre ⛔ viaja a GN', async () => {
    conSesion(CAJERA)
    process.env.MAILER_URL = 'https://mailer.test'
    process.env.MAILER_TICKET_KEY = 'llave'
    const items = [{ ...VENTA.items[0], nombre: 'CORSET FRANK', talle: 'S', foto: 'https://cdn.test/f.jpg' }]
    const r = await correr(req('POST', {}, { ...VENTA, items, email: 'Clienta@Ejemplo.com' }))
    expect(r.code).toBe(200)
    expect(JSON.stringify(gn.posts[0])).not.toContain('CORSET FRANK')
    expect(mailer.posts).toHaveLength(1)
    expect(mailer.posts[0]).toMatchObject({ url: 'https://mailer.test/api/externo/ticket', key: 'llave' })
    const t = mailer.posts[0].body as { email: string; ticket: { numero: number; total: number; vuelto: number; renglones: Fila[]; pagos: Fila[] } }
    expect(t.email).toBe('clienta@ejemplo.com')
    expect(t.ticket).toMatchObject({ numero: 30100, total: 21700, vuelto: 300 })
    expect(t.ticket.renglones[0]).toMatchObject({ nombre: 'CORSET FRANK', talle: 'S', foto: 'https://cdn.test/f.jpg', importe: 25490 })
    expect(t.ticket.pagos[0]).toMatchObject({ cuenta: 'Efectivo', monto: 21700 })
    expect(base.ventas.get(ID)).toMatchObject({ ticket_mail: 'encolado' })
  })

  it('F4: sin mail ⛔ se llama al mailer', async () => {
    conSesion(CAJERA)
    process.env.MAILER_URL = 'https://mailer.test'
    process.env.MAILER_TICKET_KEY = 'llave'
    expect((await correr(req('POST', {}, VENTA))).code).toBe(200)
    expect(mailer.posts).toHaveLength(0)
  })

  it('🔑 el total de la pantalla ⛔ coincide ⇒ 409 y ⛔ sale nada a GN', async () => {
    conSesion(CAJERA)
    const r = await correr(req('POST', {}, { ...VENTA, total: 21666.5 }))
    expect(r.code).toBe(409)
    expect(r.body?.total).toBe(21700)
    expect(gn.posts).toHaveLength(0)
    expect(base.ventas.size).toBe(0)
  })

  it('🔑 GN contesta 409 ⇒ «ya está»: la busca entre las del día y guarda su número', async () => {
    conSesion(CAJERA)
    gn.respuestaPost = { status: 409, body: { message: 'Ya existe una venta con esa referencia de integracion' } }
    gn.delDia = { data: [{ id: 1, number: 2, integration_id: 'otra' }, { id: 1600002, number: 30101, integration_id: ID }] }
    const r = await correr(req('POST', {}, VENTA))
    expect(r.code).toBe(200)
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'en_gn', gn_number: 30101 })
    expect(gn.gets.some((u) => /ventas\/obtener\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}/.test(u))).toBe(true)
  })

  it('GN corta (429) ⇒ queda en error reintentable, guardada', async () => {
    conSesion(CAJERA)
    gn.respuestaPost = { status: 429, body: { message: 'Too Many Attempts.' } }
    const r = await correr(req('POST', {}, VENTA))
    expect(r.code).toBe(200)
    expect(r.body?.reintentable).toBe(true)
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'error' })
    expect(String(base.ventas.get(ID)!.ultimo_error)).toMatch(/429/)
  })

  it('🔴 un 429 suelto se espera adentro del cobro: la venta llega con su número, ⛔ provisoria (19-oct)', async () => {
    conSesion(CAJERA)
    gn.rebotesPost = 1
    const r = await correr(req('POST', {}, VENTA))
    expect(r.code).toBe(200)
    expect(gn.posts).toHaveLength(2)
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'en_gn', gn_number: 30100, intentos: 1, ultimo_error: null })
  })

  it('🔴 el error guardado ⛔ lleva el token', async () => {
    conSesion(CAJERA)
    gn.respuestaPost = { status: 500, body: { message: 'Unauthenticated: Bearer tok-ventas' } }
    await correr(req('POST', {}, VENTA))
    expect(String(base.ventas.get(ID)!.ultimo_error)).not.toContain('tok-ventas')
  })

  it('confirmar dos veces la MISMA venta ⇒ un solo POST si ya está en GN', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, VENTA))
    const r = await correr(req('POST', {}, VENTA))
    expect(r.code).toBe(200)
    expect(gn.posts).toHaveLength(1)
  })

  it('Feria TC (recargo) ⇒ 400, ⛔ se manda', async () => {
    conSesion(CAJERA)
    const r = await correr(req('POST', {}, { ...VENTA, pagos: [{ cuenta: 25869 }] }))
    expect(r.code).toBe(400)
    expect(gn.posts).toHaveLength(0)
  })
})

describe('caja · vender lo que Areben Gestión da sin stock pide el PIN de la encargada, ANTES de guardar', () => {
  const STU = { id: 7, sku: 'STU-REM-0001', proveedor: null }
  const ZAT = { id: 7, sku: 'RFA-0022', proveedor: null }
  const FALTA = { product_id: 7, size_id: 1, nombre: 'Remera', talle: 'M', hay: 0, pide: 1 }
  const conStunnedCortada = () => { conSesion(CAJERA); base.productos = [STU]; corte.cortes = { stunned: '2026-10-28T23:40:27Z' } }

  it('sin stock y sin PIN ⇒ 409 con las prendas, ⛔ guarda la venta ni la registra', async () => {
    conStunnedCortada()
    faltanEnElLibro.mockResolvedValueOnce([FALTA])
    const r = await correr(req('POST', {}, VENTA))
    expect(r.code).toBe(409)
    expect(r.body).toMatchObject({ sinStock: true, faltan: [FALTA] })
    expect(base.ventas.has(ID)).toBe(false)
    expect(registrarEnErp).not.toHaveBeenCalled()
  })

  it('con el PIN bien ⇒ la venta sale y el `autoriza` lo arma el servidor', async () => {
    conStunnedCortada()
    faltanEnElLibro.mockResolvedValueOnce([FALTA])
    const r = await correr(req('POST', {}, { ...VENTA, encargada: { persona: 'encargada', pin: '1234' } }))
    expect(r.code).toBe(200)
    expect(autorizarPinDeVenta).toHaveBeenCalledWith(expect.anything(), 'encargada', '1234')
    expect((registrarEnErp.mock.calls[0][1].payload as Fila).autoriza).toEqual({ usuario: 'encargada', motivo: 'pin_encargada' })
  })

  it('con el PIN mal ⇒ el error del PIN, ⛔ guarda la venta', async () => {
    conStunnedCortada()
    faltanEnElLibro.mockResolvedValueOnce([FALTA])
    autorizarPinDeVenta.mockResolvedValueOnce({ status: 403, error: 'PIN incorrecto' })
    const r = await correr(req('POST', {}, { ...VENTA, encargada: { persona: 'encargada', pin: '0000' } }))
    expect(r.code).toBe(403)
    expect(r.body).toMatchObject({ sinStock: true, error: 'PIN incorrecto' })
    expect(base.ventas.has(ID)).toBe(false)
  })

  it('🔴 con stock, un `autoriza` o una encargada que vengan del navegador ⛔ llegan al motor', async () => {
    conStunnedCortada()
    const r = await correr(req('POST', {}, { ...VENTA, autoriza: { usuario: 'yo', motivo: 'pin_encargada' }, encargada: { persona: 'yo', pin: '1' } }))
    expect(r.code).toBe(200)
    expect(autorizarPinDeVenta).not.toHaveBeenCalled()
    expect((registrarEnErp.mock.calls[0][1].payload as Fila).autoriza).toBeUndefined()
  })

  it('sin poder leer el libro ⇒ ⛔ frena al local: la venta sigue', async () => {
    conStunnedCortada()
    faltanEnElLibro.mockResolvedValueOnce({ error: 'sin base' })
    const r = await correr(req('POST', {}, VENTA))
    expect(r.code).toBe(200)
    expect(registrarEnErp).toHaveBeenCalledTimes(1)
  })

  it('una línea sin cortar sigue a GN: ⛔ mira el libro', async () => {
    conSesion(CAJERA); base.productos = [ZAT]; corte.cortes = { stunned: '2026-10-28T23:40:27Z' }
    const r = await correr(req('POST', {}, VENTA))
    expect(r.code).toBe(200)
    expect(faltanEnElLibro).not.toHaveBeenCalled()
  })
})

describe('caja · sin el token de GN: se frena sólo lo que VA a GN (el día de revocarlo)', () => {
  const STU = { id: 7, sku: 'STU-REM-0001', proveedor: null }
  const ZAT = { id: 7, sku: 'RFA-0022', proveedor: null }
  const sinTokens = () => { delete process.env.GN_TOKEN_VENTAS; delete process.env.GN_TOKEN_ZATTIA }
  const CORTES_TODO = { stunned: '2026-10-28T23:40:27Z', zattia: '2026-10-29T03:00:00Z' }
  const gnApagado = () => {
    const antes = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url: string, o?: unknown) => {
      if (String(url).includes('/ventas/referencias')) throw new Error('GN apagado')
      return (antes as (u: string, x?: unknown) => Promise<unknown>)(url, o)
    }))
  }

  it('la línea cortada cobra sin token', async () => {
    conSesion(CAJERA); sinTokens()
    base.productos = [STU]
    corte.cortes = { stunned: '2026-10-28T23:40:27Z' }
    const r = await correr(req('POST', {}, VENTA))
    expect(r.code).toBe(200)
    expect(base.ventas.get(ID)).toMatchObject({ destino: 'erp', estado: 'en_erp' })
    expect(gn.posts).toHaveLength(0)
  })

  it('🔴 lo que va a GN sin token ⇒ 500 y la venta ⛔ se guarda', async () => {
    conSesion(CAJERA); sinTokens()
    base.productos = [ZAT]
    corte.cortes = { stunned: '2026-10-28T23:40:27Z' }
    const r = await correr(req('POST', {}, VENTA))
    expect(r.code).toBe(500)
    expect(String(r.body?.error)).toMatch(/token de Gestión Nube/)
    expect(base.ventas.size).toBe(0)
    expect(gn.posts).toHaveLength(0)
  })

  it('🔴 sin token ⛔ se le pega a GN con «Bearer undefined» al reintentar una de GN', async () => {
    conSesion(CAJERA); sinTokens()
    base.ventas.set(ID, { id: ID, store: 'zattia', estado: 'error', reintentable: true, total: 100, renglones: [], pagos: [], payload: {}, intentos: 1, creada_en: new Date().toISOString() })
    const r = await correr(req('POST', {}, { action: 'reintentar', id: ID }))
    expect(r.code).toBe(500)
    expect(gn.posts).toHaveLength(0)
  })

  it('🔴 reintentar pendientes sin token: la de GN ⛔ traba a la de Areben Gestión que viene atrás', async () => {
    conSesion(CAJERA); sinTokens()
    const viejo = new Date(Date.now() - 10 * 60 * 1000).toISOString()
    const comun = { store: 'zattia', estado: 'error', reintentable: true, total: 100, pagos: [], payload: {}, intentos: 1, creada_en: viejo, actualizada_en: viejo, turno_id: TURNO_ID }
    base.ventas.set('11111111-1111-4111-8111-111111111111', { ...comun, id: '11111111-1111-4111-8111-111111111111', renglones: [] })
    base.ventas.set('22222222-2222-4222-8222-222222222222', { ...comun, id: '22222222-2222-4222-8222-222222222222', destino: 'erp', renglones: [{ linea: 'stunned' }] })
    const r = await correr(req('POST', {}, { action: 'reintentar-pendientes' }))
    expect(r.code).toBe(200)
    expect(gn.posts).toHaveLength(0)
    expect(registrarEnErp).toHaveBeenCalledTimes(1)
  })

  it('formas de pago, con TODO cortado y GN sin contestar: valen las cuentas de las reglas', async () => {
    conSesion(CAJERA); sinTokens()
    corte.cortes = CORTES_TODO
    gnApagado()
    const r = await correr(req('GET', { action: 'referencias' }))
    expect(r.code).toBe(200)
    const cuentas = (r.body as { cuentas: Array<{ id: number; balance?: unknown }> }).cuentas
    expect(cuentas.length).toBeGreaterThan(0)
    expect(cuentas.some((c) => c.id === 12921)).toBe(true)
  })

  it('formas de pago, antes del corte y GN sin contestar: el 502 de siempre', async () => {
    conSesion(CAJERA); sinTokens()
    corte.cortes = { stunned: '2026-10-28T23:40:27Z' }
    gnApagado()
    const r = await correr(req('GET', { action: 'referencias' }))
    expect(r.code).toBe(502)
  })
})

describe('caja · a dónde va el ticket: por el CORTE de su línea (`erp_corte`), ⛔ por una llave (Bruno 31-oct)', () => {
  const STU = { id: 7, sku: 'STU-REM-0001', proveedor: null }
  const ZAT = { id: 7, sku: 'RFA-0022', proveedor: null }

  it('sin corte de la línea ⇒ GN como siempre, y la fila anota la línea del renglón', async () => {
    conSesion(CAJERA)
    base.productos = [ZAT]
    corte.cortes = { stunned: '2026-10-28T23:40:27Z' }
    const r = await correr(req('POST', {}, VENTA))
    expect(r.code).toBe(200)
    expect(gn.posts).toHaveLength(1)
    expect(registrarEnErp).not.toHaveBeenCalled()
    const fila = base.ventas.get(ID) as Fila
    expect(fila.destino).toBeUndefined()
    expect((fila.renglones as Fila[])[0].linea).toBe('zattia')
  })

  it('la línea ya cortó ⇒ a Areben Gestión, REAL y de la marca de su línea; ⛔ sale a GN', async () => {
    conSesion(CAJERA)
    base.productos = [STU]
    corte.cortes = { stunned: '2026-10-28T23:40:27Z' }
    const r = await correr(req('POST', {}, VENTA))
    expect(r.code).toBe(200)
    expect(gn.posts).toHaveLength(0)
    expect(base.ventas.get(ID)).toMatchObject({ destino: 'erp', estado: 'en_erp', erp_numero: 41 })
    const [, enviada] = registrarEnErp.mock.calls[0]
    expect((enviada.renglones as Fila[])[0].linea).toBe('stunned')
  })

  // 🔑 «Publicidad» (Bruno, 25-nov, `lib/caja/publicidad.core.js`): lo a favor es el descuento a la venta, ⛔ descuento a mano.
  it('🔑 publicidad: lo a favor se descuenta, la diferencia se cobra como venta y queda guardado aparte del descuento a mano', async () => {
    conSesion(CAJERA)
    base.productos = [ZAT]
    corte.cortes = { stunned: '2026-10-28T23:40:27Z' }
    const publicidad = { persona: '  @sofi  ', aFavor: 10000, motivo: 'Sesión de fotos' }
    const mal = await correr(req('POST', {}, { ...VENTA, publicidad }))
    expect(mal.code).toBe(409)
    const total = (mal.body as { total: number }).total
    expect(total).toBeLessThan(21700)
    const r = await correr(req('POST', {}, { ...VENTA, publicidad, total, pagaCon: null, encargada: { persona: 'encargada', pin: '1234' } }))
    expect(r.code).toBe(200)
    const fila = base.ventas.get(ID) as Fila
    expect(fila).toMatchObject({ subtotal: 25490, total })
    expect(fila.a_mano).toMatchObject({ venta: 0, publicidad: { persona: '@sofi', a_favor: 10000, usado: 10000, sobra: 0 } })
    expect((fila.pagos as Fila[])[0]).toMatchObject({ cuenta: 12921, rebaja: 10000 })
  })

  it('🔑 publicidad que cubre TODA la compra: total $0, sin forma de pago, al ERP, y lo que sobra queda a favor', async () => {
    conSesion(CAJERA)
    base.productos = [STU]
    corte.cortes = { stunned: '2026-10-28T23:40:27Z' }
    const r = await correr(req('POST', {}, { ...VENTA, pagos: [], total: 0, pagaCon: null, publicidad: { persona: 'Sesión de fotos Mica', aFavor: 30000, motivo: 'Fotos de verano' }, encargada: { persona: 'encargada', pin: '1234' } }))
    expect(r.code).toBe(200)
    const fila = base.ventas.get(ID) as Fila
    expect(fila).toMatchObject({ destino: 'erp', estado: 'en_erp', subtotal: 25490, total: 0, pagos: [] })
    expect(fila.a_mano).toMatchObject({ venta: 0, publicidad: { persona: 'Sesión de fotos Mica', a_favor: 30000, usado: 25490, sobra: 4510 } })
    expect(registrarEnErp).toHaveBeenCalled()
    expect(gn.posts).toHaveLength(0)
  })

  it('🔴 publicidad a mano: sin PIN, sin motivo o con el PIN mal ⛔ se guarda nada; con PIN queda quién autorizó (Bruno, 22-dic)', async () => {
    conSesion(CAJERA)
    base.productos = [STU]
    corte.cortes = { stunned: '2026-10-28T23:40:27Z' }
    const v = { ...VENTA, pagos: [], total: 0, pagaCon: null, publicidad: { persona: 'Mica', aFavor: 30000 } }
    const encargada = { persona: 'encargada', pin: '1234' }
    expect((await correr(req('POST', {}, v))).code).toBe(400)
    expect((await correr(req('POST', {}, { ...v, encargada }))).code).toBe(400)
    autorizarPinDeVenta.mockResolvedValueOnce({ status: 403, error: 'PIN incorrecto' })
    expect((await correr(req('POST', {}, { ...v, encargada, publicidad: { ...v.publicidad, motivo: 'Fotos' } }))).code).toBe(403)
    expect(base.ventas.has(ID)).toBe(false)
    expect((await correr(req('POST', {}, { ...v, encargada, publicidad: { ...v.publicidad, motivo: 'Fotos' } }))).code).toBe(200)
    expect((base.ventas.get(ID) as Fila).a_mano).toMatchObject({ publicidad: { autoriza: 'encargada', motivo: 'Fotos' }, nota: 'Publicidad · Motivo: Fotos · Autorizó: encargada' })
  })

  // 🎁 La venta en $0 (Bruno 21-dic, `lib/caja/cero.core.js`): el descuento a mano al 100 % daba «Pago 1: queda en $0».
  it('🎁 venta en $0: descuento a mano al 100 %, sin forma de pago, con PIN de la encargada y motivo; al ERP con el motivo en la nota', async () => {
    conSesion(CAJERA)
    base.productos = [STU]
    corte.cortes = { stunned: '2026-10-28T23:40:27Z' }
    const cero = { ...VENTA, pagos: [], total: 0, pagaCon: null, descuentoVenta: { tipo: 'pct', valor: 100 } }
    // Sin motivo o sin encargada ⛔ se guarda.
    expect((await correr(req('POST', {}, cero))).code).toBe(400)
    expect((await correr(req('POST', {}, { ...cero, cero: { motivo: 'Regalo de cumpleaños' } }))).code).toBe(400)
    autorizarPinDeVenta.mockResolvedValueOnce({ status: 403, error: 'PIN incorrecto' })
    expect((await correr(req('POST', {}, { ...cero, cero: { motivo: 'Regalo de cumpleaños' }, encargada: { persona: 'encargada', pin: '9999' } }))).code).toBe(403)
    expect(base.ventas.has(ID)).toBe(false)
    const r = await correr(req('POST', {}, { ...cero, cero: { motivo: ' Regalo de cumpleaños ' }, encargada: { persona: 'encargada', pin: '1234' } }))
    expect(r.code).toBe(200)
    const fila = base.ventas.get(ID) as Fila
    expect(fila).toMatchObject({ destino: 'erp', estado: 'en_erp', subtotal: 25490, total: 0, pagos: [] })
    expect(fila.a_mano).toMatchObject({ venta: 25490, cero: { motivo: 'Regalo de cumpleaños', autoriza: 'encargada' }, nota: 'Venta en $0 · Motivo: Regalo de cumpleaños · Autorizó: encargada' })
    expect(registrarEnErp).toHaveBeenCalled()
    expect(gn.posts).toHaveLength(0)
  })

  it('🔴 venta en $0: ⛔ con forma de pago, ⛔ a GN, y ⛔ si queda algo a pagar', async () => {
    conSesion(CAJERA)
    corte.cortes = { stunned: '2026-10-28T23:40:27Z' }
    base.productos = [STU]
    const pin = { cero: { motivo: 'Regalo' }, encargada: { persona: 'encargada', pin: '1234' } }
    expect((await correr(req('POST', {}, { ...VENTA, ...pin, total: 0, pagaCon: null, descuentoVenta: { tipo: 'pct', valor: 100 } }))).code).toBe(400)
    expect((await correr(req('POST', {}, { ...VENTA, ...pin, descuentoVenta: { tipo: 'pct', valor: 50 } }))).code).toBe(400)
    base.productos = [ZAT]
    expect((await correr(req('POST', {}, { ...VENTA, ...pin, pagos: [], total: 0, pagaCon: null, descuentoVenta: { tipo: 'pct', valor: 100 } }))).code).toBe(400)
    expect(base.ventas.has(ID)).toBe(false)
    expect(gn.posts).toHaveLength(0)
  })

  it('🔴 publicidad: con todo a favor ⛔ se cobra con una forma de pago, ⛔ va a GN, y ⛔ se suma un descuento a mano', async () => {
    conSesion(CAJERA)
    corte.cortes = { stunned: '2026-10-28T23:40:27Z' }
    base.productos = [STU]
    const conPago = await correr(req('POST', {}, { ...VENTA, total: 0, pagaCon: null, publicidad: { persona: 'Mica', aFavor: 30000 } }))
    expect(conPago.code).toBe(400)
    base.productos = [ZAT]
    const aGN = await correr(req('POST', {}, { ...VENTA, pagos: [], total: 0, pagaCon: null, publicidad: { persona: 'Mica', aFavor: 30000 } }))
    expect(aGN.code).toBe(400)
    const doble = await correr(req('POST', {}, { ...VENTA, publicidad: { persona: 'Mica', aFavor: 1000 }, descuentoVenta: { tipo: 'pct', valor: 10 } }))
    expect(doble.code).toBe(400)
    const sinPersona = await correr(req('POST', {}, { ...VENTA, publicidad: { persona: ' ', aFavor: 1000 } }))
    expect(sinPersona.code).toBe(400)
    expect(base.ventas.has(ID)).toBe(false)
    expect(gn.posts).toHaveLength(0)
  })

  // 🔑 El canje de bikinis (Bruno, 1/2-dic): la persona y lo acordado salen del canje, ⛔ de la pantalla; la bikini sale $0.
  it('🔑 canje de bikinis: lo a favor = la bikini del ticket, la persona sale del canje y el canje queda entregado', async () => {
    conSesion(CAJERA)
    base.productos = [STU]
    corte.cortes = { stunned: '2026-10-28T23:40:27Z' }
    // Una bikini de dos partes (7/8 corpiño, 7/9 bombacha) a 30.000 en TN.
    kits.conjuntos = [{ variant_id: 500, nombre: 'BIKINI', precio: 30000, piezas: [{ n: 1, product_id: 7, size_id: 8, cantidad: 1, precio: 18000 }, { n: 2, product_id: 7, size_id: 9, cantidad: 1, precio: 12000 }] }]
    canjePos.canje = { persona: 'Mica Pérez (@micap) · CJ-0120', bikinis: 1 }
    const items = [{ product_id: 7, size_id: 8, cantidad: 1, precio: 18000, conjunto: { variant_id: 500, n: 1 } }, { product_id: 7, size_id: 9, cantidad: 1, precio: 12000, conjunto: { variant_id: 500, n: 2 } }]
    // La pantalla miente la persona y el monto: ⛔ cuentan.
    const r = await correr(req('POST', {}, { ...VENTA, items, pagos: [], total: 0, pagaCon: null, publicidad: { canjeId: 120, persona: 'otra', aFavor: 999999 } }))
    expect(r.code).toBe(200)
    expect(canjeParaCobrar).toHaveBeenCalledWith('zattia', 120)
    const fila = base.ventas.get(ID) as Fila
    expect(fila).toMatchObject({ subtotal: 30000, total: 0, pagos: [] })
    expect(fila.a_mano).toMatchObject({ venta: 0, publicidad: { persona: 'Mica Pérez (@micap) · CJ-0120', a_favor: 30000, usado: 30000, sobra: 0, canje_id: 120, bikinis: 1, lleva: 1 } })
    expect(entregarCanjeEnPos).toHaveBeenCalledWith(expect.objectContaining({ store: 'zattia', canjeId: 120, lleva: 1, bikinis: 1, numero: 41 }))
  })

  it('🔴 canje de bikinis: sin bikini en la venta, o con el canje ya entregado, ⛔ se guarda nada', async () => {
    conSesion(CAJERA)
    base.productos = [ZAT]
    kits.conjuntos = []
    entregarCanjeEnPos.mockClear()
    canjePos.canje = { persona: 'Mica · CJ-0120', bikinis: 1 }
    const sinBikini = await correr(req('POST', {}, { ...VENTA, publicidad: { canjeId: 120 } }))
    expect(sinBikini.code).toBe(400)
    expect(String((sinBikini.body as Fila).error)).toMatch(/no hay ninguna/)
    canjePos.canje = { error: 'Lo acordado ya figura entregado en Canjes.' }
    const entregado = await correr(req('POST', {}, { ...VENTA, publicidad: { canjeId: 120 } }))
    expect(entregado.code).toBe(400)
    expect(base.ventas.has(ID)).toBe(false)
    expect(entregarCanjeEnPos).not.toHaveBeenCalled()
  })

  it('🔴 la línea sale del PRODUCTO, ⛔ de la pantalla: el renglón que dice `zattia` con un producto de Stunned va a Areben Gestión', async () => {
    conSesion(CAJERA)
    base.productos = [{ id: 7, sku: null, proveedor: 'STUNNED' }]
    corte.cortes = { stunned: '2026-10-28T23:40:27Z' }
    const r = await correr(req('POST', {}, { ...VENTA, items: VENTA.items.map((i) => ({ ...i, linea: 'zattia' })) }))
    expect(r.code).toBe(200)
    expect(base.ventas.get(ID)).toMatchObject({ destino: 'erp' })
  })

  it('el corte de ZATTIA (23-nov) se respeta: antes del instante GN, después Areben Gestión con marca zattia', async () => {
    conSesion(CAJERA)
    base.productos = [ZAT]
    corte.cortes = { stunned: '2026-10-28T23:40:27Z', zattia: '2099-11-23T03:00:00Z' }
    await correr(req('POST', {}, VENTA))
    expect(gn.posts).toHaveLength(1)
    base.ventas = new Map(); gn.posts = []
    corte.cortes = { stunned: '2026-10-28T23:40:27Z', zattia: '2026-10-01T03:00:00Z' }
    await correr(req('POST', {}, VENTA))
    expect(gn.posts).toHaveLength(0)
    expect(base.ventas.get(ID)).toMatchObject({ destino: 'erp', estado: 'en_erp' })
    expect(((registrarEnErp.mock.calls[0][1]).renglones as Fila[])[0].linea).toBe('zattia')
  })

  it('el ticket que mezcla líneas con alguna en Areben Gestión se frena (un ticket es de UNA marca), y ⛔ se guarda', async () => {
    conSesion(CAJERA)
    base.productos = [STU, { id: 9, sku: 'RFA-0022', proveedor: null }]
    corte.cortes = { stunned: '2026-10-28T23:40:27Z' }
    const items = [VENTA.items[0], { product_id: 9, size_id: 8, cantidad: 1, precio: 25490 }]
    // El total de dos prendas lo dice el servidor (el mismo núcleo que la pantalla).
    const total = (await correr(req('POST', {}, { ...VENTA, items }))).body?.total
    const r = await correr(req('POST', {}, { ...VENTA, items, total }))
    expect(r.code).toBe(400)
    expect(r.body).toMatchObject({ mixto: true })
    expect(String(r.body?.error)).toMatch(/Zattia y de Stunned|Stunned y de Zattia/)
    expect(base.ventas.size).toBe(0)
  })

  it('🔴 sin poder leer los cortes ⇒ 503 y ⛔ se guarda ni sale a ningún lado (⛔ se elige camino a ciegas)', async () => {
    conSesion(CAJERA)
    corte.falla = true
    const r = await correr(req('POST', {}, VENTA))
    expect(r.code).toBe(503)
    expect(base.ventas.size).toBe(0)
    expect(gn.posts).toHaveLength(0)
    expect(registrarEnErp).not.toHaveBeenCalled()
  })

  it('el cierre: con TODAS las líneas de la Caja cortadas antes de abrir ⛔ se le pregunta a GN, y los pedidos web salen de Areben Gestión', async () => {
    conSesion(CAJERA)
    corte.cortes = { stunned: '2026-10-01T00:00:00Z', zattia: '2026-10-02T00:00:00Z' }
    base.erpVentas = [
      { id: 'v1', numero: 1, marca: 'zattia', origen: 'tn', estado: 'confirmada', prueba: false, ocurrida_en: '2026-10-04T15:10:00.000Z', detalle: {} },
      { id: 'v2', numero: 2, marca: 'stunned', origen: 'tn', estado: 'confirmada', prueba: false, ocurrida_en: '2026-10-04T15:20:00.000Z', detalle: {} },
    ]
    base.erpCuentas = [{ id: 'c-ef', medio: 'efectivo' }]
    base.erpPagos = [{ venta_id: 'v1', monto: '1000', cuenta_cobro_id: 'c-ef' }, { venta_id: 'v2', monto: '500', cuenta_cobro_id: 'c-ef' }]
    try {
      const t = await correr(req('GET', { action: 'turno' }))
      const r = (t.body?.turno as { resumen: { efectivo: Fila } }).resumen
      expect(gn.gets.filter((u) => u.includes('/ventas?'))).toEqual([])
      expect(r.efectivo).toMatchObject({ cobradoGN: 0, cobradoERP: 1500 })
      // Sólo Stunned cortada: GN se sigue leyendo y de Areben Gestión sólo lo de Stunned.
      gn.gets = []
      corte.cortes = { stunned: '2026-10-01T00:00:00Z' }
      const t2 = await correr(req('GET', { action: 'turno', fresco: '1' }))
      expect(gn.gets.some((u) => u.includes('/ventas?'))).toBe(true)
      expect((t2.body?.turno as { resumen: { efectivo: Fila } }).resumen.efectivo).toMatchObject({ cobradoERP: 500 })
      // Sin poder leer los cortes: lo de Areben Gestión ⛔ se sabe (null, el cierre lo dice) y GN se lee como siempre.
      corte.falla = true
      const t3 = await correr(req('GET', { action: 'turno', fresco: '1' }))
      expect((t3.body?.turno as { resumen: { cobrosERP: unknown } }).resumen.cobrosERP).toBeNull()
    } finally { base.erpVentas = []; base.erpPagos = []; base.erpCuentas = [] }
  })
})

describe('caja · reintentar', () => {
  it('manda el payload GUARDADO tal cual, aunque la configuración haya cambiado', async () => {
    conSesion(CAJERA)
    gn.respuestaPost = { status: 503, body: null }
    await correr(req('POST', {}, VENTA))
    const primero = JSON.stringify(gn.posts[0])
    // Alguien cambió el efectivo a 20 % en el medio.
    base.config = { store: 'zattia', reglas: { redondeo: 100, cuentas: { 12921: { nombre: 'Efectivo', descuento: 20 } } } }
    gn.respuestaPost = { status: 201, body: { data: { id: 1600003, number: 30102 } } }
    const r = await correr(req('POST', {}, { action: 'reintentar', id: ID }))
    expect(r.code).toBe(200)
    expect(JSON.stringify(gn.posts[1])).toBe(primero)
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'en_gn', gn_number: 30102, intentos: 2 })
  })
})

describe('caja · lecturas', () => {
  it('🔴 referencias ⛔ manda el saldo de las cuentas, y marca cuáles se cobran', async () => {
    conSesion(CAJERA)
    const r = await correr(req('GET', { action: 'referencias' }))
    expect(JSON.stringify(r.body)).not.toContain('balance')
    expect(JSON.stringify(r.body)).not.toContain('114084283')
    const cuentas = r.body?.cuentas as Array<{ id: number; regla: unknown }>
    expect(cuentas.find((c) => c.id === 12921)?.regla).toMatchObject({ descuento: 15 })
    expect(cuentas.find((c) => c.id === 99)?.regla).toBeNull()
  })

  it('producto: del código a la variante, con stock en vivo de Local y Depósito', async () => {
    conSesion(CAJERA)
    base.inventario = [{ product_id: 7, size_id: 8, product_name: 'CORSET FRANK', size_name: 'S', sku: 'CF-S', barcode: '692479', available_quantity: 3, store_name: 'Local' }]
    const r = await correr(req('GET', { action: 'producto', codigo: '692479' }))
    expect(r.code).toBe(200)
    expect(r.body).toMatchObject({ variante: { product_id: 7, size_id: 8 }, stock: { local: 1, deposito: 4, fuente: 'vivo' } })
    // 🔴 el stock se lee con el token de Zattia: con el de ventas, en producción caía siempre al espejo
    expect(gn.authInventario).toEqual(['Bearer tok-zattia'])
  })

  it('🔑 una línea que ya cortó (`erp_corte`): el stock sale del LIBRO, ⛔ de GN (tras la venta #25 decía «ÚLTIMA» con el local en 0)', async () => {
    conSesion(CAJERA)
    corte.cortes = { stunned: '2026-10-28T23:40:27Z' }
    base.inventario = [{ product_id: 70, size_id: 80, product_name: 'REMERA OFICIAL', size_name: 'M', sku: 'STU-REM-0010-M', barcode: '777001', available_quantity: 1, store_name: 'Local' }]
    const r = await correr(req('GET', { action: 'producto', codigo: '777001' }))
    expect(r.body).toMatchObject({ stock: { local: 0, deposito: 14, fuente: 'erp' } })
    expect(stockDelLibro).toHaveBeenCalledWith('zattia', 'stunned', 70, 80)
    expect(gn.authInventario).toEqual([])
    // Areben Gestión ⛔ contesta: el espejo (sus filas también salen del libro), y se dice por qué.
    stockDelLibro.mockResolvedValueOnce({ error: 'Areben Gestión no está conectado' })
    const r2 = await correr(req('GET', { action: 'producto', codigo: '777001' }))
    expect(r2.body).toMatchObject({ stock: { fuente: 'espejo', motivo: 'Areben Gestión no está conectado' } })
    // Sin corte de la línea, GN en vivo.
    corte.cortes = {}
    const r3 = await correr(req('GET', { action: 'producto', codigo: '777001' }))
    expect(r3.body).toMatchObject({ stock: { fuente: 'vivo' } })
    // Zattia ANTES de su corte sigue en GN aunque Stunned cortó; DESPUÉS, el libro de la línea zattia.
    base.inventario = [{ product_id: 7, size_id: 8, product_name: 'CORSET FRANK', size_name: 'S', sku: 'CF-S', barcode: '692479', available_quantity: 3, store_name: 'Local' }]
    corte.cortes = { stunned: '2026-10-28T23:40:27Z', zattia: '2099-11-23T03:00:00Z' }
    expect((await correr(req('GET', { action: 'producto', codigo: '692479' }))).body).toMatchObject({ stock: { fuente: 'vivo' } })
    corte.cortes = { stunned: '2026-10-28T23:40:27Z', zattia: '2026-10-30T03:00:00Z' }
    expect((await correr(req('GET', { action: 'producto', codigo: '692479' }))).body).toMatchObject({ stock: { fuente: 'erp' } })
    expect(stockDelLibro).toHaveBeenLastCalledWith('zattia', 'zattia', 7, 8)
  })

  describe('producto por nombre y talle (Bruno, 4-oct)', () => {
    const fila = (pid: number, sid: number, nombre: string, talle: string, local: number, barcode = `${pid}${sid}`) =>
      [{ product_id: pid, size_id: sid, product_name: nombre, size_name: talle, sku: null, barcode, available_quantity: local, store_name: 'Local' },
        { product_id: pid, size_id: sid, product_name: nombre, size_name: talle, sku: null, barcode, available_quantity: 9, store_name: 'Deposito' }]

    it('varias que coinciden ⇒ la lista, primero las que hay en el local, con su stock del LOCAL', async () => {
      conSesion(CAJERA)
      base.inventario = [...fila(1, 1, 'CORSET FRANK Verde', 'M', 0), ...fila(1, 2, 'CORSET FRANK Verde', 'S', 2), ...fila(2, 1, 'TOP EVA', 'S', 5)]
      const r = await correr(req('GET', { action: 'producto', codigo: 'corset frank' }))
      expect(r.code).toBe(200)
      const candidatos = r.body?.candidatos as Array<{ size_name: string; local: number }>
      expect(candidatos.map((c) => `${c.size_name}:${c.local}`)).toEqual(['S:2', 'M:0'])
    })

    it('una sola ⇒ entra derecho con el stock en vivo; el orden de las palabras ⛔ importa', async () => {
      conSesion(CAJERA)
      base.inventario = [...fila(7, 8, 'CORSET FRANK Verde', 'S', 3), ...fila(7, 9, 'CORSET FRANK Verde', 'M', 3)]
      const r = await correr(req('GET', { action: 'producto', codigo: 's verde corset' }))
      expect(r.body).toMatchObject({ variante: { product_id: 7, size_id: 8 }, stock: { fuente: 'vivo' } })
    })

    it('elegir de la lista trae la variante EXACTA aunque el barcode lo compartan dos', async () => {
      conSesion(CAJERA)
      base.inventario = [...fila(7, 8, 'CORSET FRANK', 'S', 3, '000001'), ...fila(5, 5, 'TOP EVA', 'S', 3, '000001')]
      expect((await correr(req('GET', { action: 'producto', codigo: '000001' }))).body?.candidatos).toHaveLength(2)
      const r = await correr(req('GET', { action: 'producto', product_id: '7', size_id: '8' }))
      expect(r.body).toMatchObject({ variante: { product_id: 7, size_id: 8 } })
    })

    it('buscar (mientras se escribe): POR PRODUCTO, con y sin stock en el LOCAL, ⛔ pega a GN', async () => {
      conSesion(CAJERA)
      base.inventario = [...fila(1, 1, 'CORSET FRANK Verde', 'M', 0), ...fila(1, 2, 'CORSET FRANK Verde', 'S', 2), ...fila(2, 1, 'TOP EVA', 'S', 5)]
      const llamadas = gn.gets.length
      const r = await correr(req('GET', { action: 'buscar', q: 'frank' }))
      expect(r.code).toBe(200)
      // Un producto, con la variante del local primero y la que ⛔ hay después (el modal la muestra aparte).
      expect(r.body).toMatchObject({ conStock: [{ product_id: 1, local: 2, variantes: [{ size_name: 'S', local: 2 }, { size_name: 'M', local: 0 }] }], sinStock: [], masCon: 0, masSin: 0 })
      expect(gn.gets.length).toBe(llamadas)
      expect((await correr(req('GET', { action: 'buscar', q: '000001' }))).body).toMatchObject({ conStock: [], sinStock: [] })
      expect((await correr(req('GET', { action: 'buscar', q: 'zzz' }))).body).toMatchObject({ conStock: [], sinStock: [] })
    })

    it('un número que ⛔ es código ⇒ 404, ⛔ se busca por nombre', async () => {
      conSesion(CAJERA)
      base.inventario = fila(1, 1, 'BABY TEE 38', 'U', 1)
      expect((await correr(req('GET', { action: 'producto', codigo: '38' }))).code).toBe(404)
    })
  })

  it('producto que ⛔ está ⇒ 404', async () => {
    conSesion(CAJERA)
    expect((await correr(req('GET', { action: 'producto', codigo: 'nada' }))).code).toBe(404)
  })
})

describe('caja · política de cambio del ticket', () => {
  const ADMIN = { name: 'bruno', admin: true, cuenta: null, acceso: {}, funcion: [] }
  it('🔴 la cajera ⛔ la cambia: 403 y la fila queda igual', async () => {
    conSesion(CAJERA)
    const r = await correr(req('POST', {}, { action: 'politica', texto: 'Sin cambios' }))
    expect(r.code).toBe(403)
    expect(base.config?.politica_cambio ?? null).toBeNull()
  })
  it('un admin la guarda (sembrando la fila si ⛔ estaba) y config la devuelve', async () => {
    conSesion(ADMIN)
    const r = await correr(req('POST', {}, { action: 'politica', texto: '  Cambios dentro de los 30 días con ticket.  ' }))
    expect(r.code).toBe(200)
    expect(base.config).toMatchObject({ politica_cambio: 'Cambios dentro de los 30 días con ticket.' })
    const c = await correr(req('GET', { action: 'config' }))
    expect(c.body).toMatchObject({ politica_cambio: 'Cambios dentro de los 30 días con ticket.' })
  })
  it('vacía ⇒ null (el ticket sale sin política, ⛔ con un renglón en blanco)', async () => {
    conSesion(ADMIN)
    await correr(req('POST', {}, { action: 'politica', texto: '   ' }))
    expect(base.config).toMatchObject({ politica_cambio: null })
  })
})

// ─── F5: la transferencia que se confirma sola ───────────────────────────────────────────────────
// $25.490 por Transferencia (−10 %) ⇒ $22.941 ⇒ redondeo ⇒ $22.900.
const ID2 = '7a2d4c6e-1b3f-4a5c-8d7e-9f0a1b2c3d4e'
const TRANSF = { ...VENTA, pagos: [{ cuenta: 13015 }], total: 22900, pagaCon: null }
/** Un pago de MP como lo devuelve `/v1/payments/search`, aprobado `dentroDe` ms desde ahora. */
const pagoMP = (id: number, monto: number, dentroDe = 60_000, extra: Fila = {}) => {
  const t = new Date(Date.now() + dentroDe).toISOString()
  return { id, status: 'approved', collector_id: CUENTA_MP, transaction_amount: monto, operation_type: 'money_transfer', payment_method_id: 'account_money', payment_type_id: 'account_money', date_created: t, date_approved: t, ...extra }
}

describe('caja · F5 transferencia', () => {
  it('🔑 por Transferencia la venta ESPERA: ⛔ sale a GN, ⛔ mail, y guarda el monto a esperar', async () => {
    conSesion(CAJERA)
    process.env.MAILER_URL = 'https://mailer.test'
    process.env.MAILER_TICKET_KEY = 'llave'
    const r = await correr(req('POST', {}, { ...TRANSF, email: 'a@b.com' }))
    expect(r.code).toBe(200)
    expect(gn.posts).toHaveLength(0)
    expect(mailer.posts).toHaveLength(0)
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'esperando_pago', espera_monto: 22900, total: 22900 })
    expect((r.body?.venta as Fila).estado).toBe('esperando_pago')
    expect(r.body?.venta).not.toHaveProperty('payload')
  })

  it('🔴 confirmar otra vez, reintentar ⇒ ⛔ la mandan a GN sin el pago', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    expect((await correr(req('POST', {}, TRANSF))).code).toBe(200)
    expect((await correr(req('POST', {}, { action: 'reintentar', id: ID }))).code).toBe(409)
    expect(gn.posts).toHaveLength(0)
    expect(base.ventas.get(ID)!.estado).toBe('esperando_pago')
  })

  it('🔴 el respaldo de la cola ⛔ la manda: `enviarVenta` se niega', async () => {
    const { enviarVenta } = await import('../lib/caja/enviar.core.js')
    const nada = { from: () => { throw new Error('⛔ debería tocar la base') } }
    await expect(enviarVenta({ id: ID, estado: 'esperando_pago', payload: {} }, { sb: nada, gnFetch: async () => { throw new Error('⛔ GN') }, base: 'x', token: 't' })).rejects.toThrow(/esperando la transferencia/)
  })

  it('sin la transferencia en MP ⇒ sigue esperando y ⛔ sale a GN', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    base.mpPagos = [pagoMP(1, 22700), pagoMP(2, 22900, 60_000, { status: 'pending' })]
    const r = await correr(req('POST', {}, { action: 'cruzar', id: ID }))
    expect(r.code).toBe(200)
    expect(r.body?.cruce).toEqual({ estado: 'esperando' })
    // Paso «Confirmar transferencia» (Bruno, 12-oct): los últimos pagos, sólo para mirar; el pendiente ⛔.
    expect(r.body?.recientes).toEqual([expect.objectContaining({ id: '1', monto: 22700, coincide: false })])
    expect(mp.busquedas).toBe(1)
    expect(gn.posts).toHaveLength(0)
  })

  it('🔑 llega el monto exacto ⇒ toma el pago, la manda a GN y queda en_gn', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    base.mpPagos = [pagoMP(77, 22900)]
    const r = await correr(req('POST', {}, { action: 'cruzar', id: ID }))
    expect(r.code).toBe(200)
    expect(r.body?.cruce).toMatchObject({ estado: 'llego', por: 'solo', pago: { id: '77' } })
    expect(gn.posts).toHaveLength(1)
    expect((gn.posts[0] as { payments: Fila[] }).payments).toEqual([expect.objectContaining({ amount: 22900, account_id: 13015 })])
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'en_gn', gn_number: 30100, mp_pago_id: '77', mp_cruce: 'solo' })
    // Preguntar otra vez ⇒ «ya», ⛔ otro POST (la otra pantalla ⛔ imprime de nuevo).
    const otra = await correr(req('POST', {}, { action: 'cruzar', id: ID }))
    expect(otra.body?.cruce).toEqual({ estado: 'ya' })
    expect(gn.posts).toHaveLength(1)
  })

  it('🔴 un pago confirma UNA venta: la segunda del mismo monto sigue esperando', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    base.mpPagos = [pagoMP(77, 22900)]
    await correr(req('POST', {}, { action: 'cruzar', id: ID }))
    await correr(req('POST', {}, { ...TRANSF, id: ID2 }))
    const r = await correr(req('POST', {}, { action: 'cruzar', id: ID2 }))
    expect(r.body?.cruce).toEqual({ estado: 'esperando' })
    // ...ni eligiéndolo a mano.
    const a = await correr(req('POST', {}, { action: 'cruzar', id: ID2, pago: '77' }))
    expect(a.body?.cruce).toMatchObject({ estado: 'invalido' })
    expect(base.ventas.get(ID2)!.estado).toBe('esperando_pago')
    expect(gn.posts).toHaveLength(1)
  })

  it('🔑 dos ventas esperando el mismo monto ⇒ elige la cajera, y recién ahí sale', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    await correr(req('POST', {}, { ...TRANSF, id: ID2 }))
    base.mpPagos = [pagoMP(77, 22900)]
    const r = await correr(req('POST', {}, { action: 'cruzar', id: ID }))
    expect(r.body?.cruce).toMatchObject({ estado: 'elegir', candidatos: [{ id: '77', monto: 22900 }] })
    expect(gn.posts).toHaveLength(0)
    const e = await correr(req('POST', {}, { action: 'cruzar', id: ID2, pago: '77' }))
    expect(e.body?.cruce).toMatchObject({ estado: 'llego', por: 'cajera' })
    expect(base.ventas.get(ID2)).toMatchObject({ estado: 'en_gn', mp_pago_id: '77', mp_cruce: 'cajera' })
    expect(base.ventas.get(ID)!.estado).toBe('esperando_pago')
  })

  it('el candidato ⛔ trae datos de quien pagó', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    await correr(req('POST', {}, { ...TRANSF, id: ID2 }))
    base.mpPagos = [pagoMP(77, 22900, 60_000, { payer: { email: 'quien@paga.com', identification: { number: '27123456789' } } })]
    const r = await correr(req('POST', {}, { action: 'cruzar', id: ID }))
    expect(JSON.stringify(r.body)).not.toMatch(/quien@paga|27123456789|APP_USR/)
  })

  it('pago y Efectivo juntos: espera SÓLO la parte de la transferencia', async () => {
    conSesion(CAJERA)
    // $25.490: $10.000 en efectivo (−15 % ⇒ $8.500) y $15.490 por transferencia (−10 % ⇒ $13.941 ⇒ $13.900).
    const r = await correr(req('POST', {}, { ...VENTA, pagos: [{ cuenta: 12921, base: 10000 }, { cuenta: 13015 }], total: 22400, pagaCon: 8500 }))
    expect(r.code).toBe(200)
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'esperando_pago', espera_monto: 13900, total: 22400 })
  })

  it('dos pagos por transferencia en una venta ⇒ se espera UNA por la suma (Bruno, 5-oct)', async () => {
    conSesion(CAJERA)
    // $10.000 −10 % = $9.000; $15.490 −10 % = $13.941 ⇒ $13.900. Una transferencia de $22.900.
    const r = await correr(req('POST', {}, { ...VENTA, pagos: [{ cuenta: 13015, base: 10000 }, { cuenta: 13015 }], total: 22900 }))
    expect(r.code).toBe(200)
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'esperando_pago', espera_monto: 22900 })
    expect(gn.posts).toHaveLength(0)
  })

  it('🔴 la de feria (25868) también espera: ⛔ va directo a GN', async () => {
    conSesion(CAJERA)
    // Una prenda de feria (A6: sin prendas de feria, la cuenta de feria ⛔ se acepta).
    await correr(req('GET', { action: 'config' }))
    ;(base.config as { reglas: Fila }).reglas = { ...((base.config as { reglas: Fila }).reglas), feriaProductos: [{ id: 7, nombre: 'FERIA' }] }
    const r = await correr(req('POST', {}, { ...VENTA, pagos: [{ cuenta: 25868 }], total: 25500, pagaCon: null }))
    expect(r.code).toBe(200)
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'esperando_pago', espera_monto: 25500 })
    expect(gn.posts).toHaveLength(0)
  })

  it('sin cuenta de MP conectada ⇒ lo dice y sigue esperando', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    base.usos = []
    const r = await correr(req('POST', {}, { action: 'cruzar', id: ID }))
    expect(r.body?.cruce).toMatchObject({ estado: 'sin_cuenta' })
    expect(mp.busquedas).toBe(0)
  })

  it('cancelar ⇒ cancelada, ⛔ sale nunca, y ⛔ aparece en pendientes', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    const c = await correr(req('POST', {}, { action: 'cancelar', id: ID }))
    expect(c.code).toBe(200)
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'cancelada', cancelada_por: 'cajera' })
    base.mpPagos = [pagoMP(77, 22900)]
    expect((await correr(req('POST', {}, { action: 'cruzar', id: ID }))).body?.cruce).toEqual({ estado: 'cancelada' })
    expect((await correr(req('POST', {}, { action: 'reintentar', id: ID }))).code).toBe(409)
    expect(gn.posts).toHaveLength(0)
    expect((await correr(req('GET', { action: 'pendientes' }))).body?.ventas).toEqual([])
  })

  it('🔴 ⛔ se cancela una venta cuyo pago ya llegó', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    base.mpPagos = [pagoMP(77, 22900)]
    await correr(req('POST', {}, { action: 'cruzar', id: ID }))
    const c = await correr(req('POST', {}, { action: 'cancelar', id: ID }))
    expect(c.code).toBe(409)
    expect(base.ventas.get(ID)!.estado).toBe('en_gn')
  })

  it('pendientes trae la que espera (para el cartel ámbar)', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    const r = await correr(req('GET', { action: 'pendientes' }))
    expect((r.body?.ventas as Fila[]).map((v) => v.estado)).toEqual(['esperando_pago'])
  })
})

describe('caja · pedidos web sin armar (W1)', () => {
  const orden = (number: number, envio_estado: string, sku: string, extra: Fila = {}) => ({
    number, estado_pago: 'paid', estado_orden: 'open', envio_estado, cancelada: false,
    fecha: '2026-10-03T21:05:48+0000', pagado_en: '2026-10-03T21:05:48+0000', products: [{ sku, name: 'X', quantity: 1 }], ...extra,
  })
  beforeEach(async () => {
    tn.pedidos = []; tn.tramos = []
    const { olvidarPedidosWeb } = await import('../api/_caja.js')
    olvidarPedidosWeb()
  })

  it('lee TRES tramos de 3 días, reenviando la sesión, y devuelve sólo los por empaquetar', async () => {
    conSesion(CAJERA)
    tn.tramos = [
      { status: 200, body: { ok: true, ordenes: [orden(7153, 'unpacked', 'RVE-0022-RO'), orden(7140, 'unshipped', 'RTO-1'), orden(7152, 'unpacked', 'RTO-2', { estado_pago: 'pending', estado_orden: 'cancelled', cancelada: true })], total_en_rango: 3 } },
      { status: 200, body: { ok: true, ordenes: [orden(6984, 'unpacked', 'RTO-0149-BL', { pagado_en: '2026-09-28T02:45:00+0000' })], total_en_rango: 1 } },
      { status: 200, body: { ok: true, ordenes: [], total_en_rango: 0 } },
    ]
    const r = await correr(req('GET', { action: 'pedidos-web' }))
    expect(r.code).toBe(200)
    expect(tn.pedidos).toHaveLength(3)
    expect(tn.pedidos.every((p) => p.sobre === sobre({ user: 'x', pass: 'p' }))).toBe(true)
    expect(tn.pedidos.every((p) => p.url.includes('store=zattia') && p.url.includes('limite=200'))).toBe(true)
    expect((r.body?.pedidos as Fila[]).map((p) => p.numero)).toEqual([6984, 7153])
    expect(Object.keys(r.body?.porSku as Fila).sort()).toEqual(['RTO-0149-BL', 'RVE-0022-RO'])
    expect(r.body?.noLeidas).toBe(0)
  })

  it('🔴 lo ya escaneado viaja en `fuera` (#bc81d6b2); si ⛔ se puede leer, los pedidos salen igual', async () => {
    conSesion(CAJERA)
    const tramos = () => [{ status: 200, body: { ok: true, ordenes: [orden(7824, 'unpacked', 'A', { estado_pago: 'pending' })], total_en_rango: 1 } }, { status: 200, body: { ok: true, ordenes: [], total_en_rango: 0 } }, { status: 200, body: { ok: true, ordenes: [], total_en_rango: 0 } }]
    tn.tramos = tramos()
    fueraDelEstante.mockResolvedValueOnce(new Map([[7824, { '1_2': 1 }]]))
    const r = await correr(req('GET', { action: 'pedidos-web' }))
    expect(fueraDelEstante).toHaveBeenLastCalledWith('Caja', 'zattia', 'zattia', [7824])
    expect(r.body?.fuera).toEqual({ 7824: { '1_2': 1 } })
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    fueraDelEstante.mockRejectedValueOnce(new Error('sin base'))
    const r2 = await correr(req('GET', { action: 'pedidos-web' }))
    expect([r2.code, r2.body?.fuera, (r2.body?.pedidos as Fila[]).length]).toEqual([200, {}, 1])
  })

  it('🔴 el corte del audit (240 en el rango, 200 leídas) se CUENTA: ⛔ callado', async () => {
    conSesion(CAJERA)
    tn.tramos = [{ status: 200, body: { ok: true, ordenes: [orden(1, 'unpacked', 'A')], total_en_rango: 41 } }]
    const r = await correr(req('GET', { action: 'pedidos-web' }))
    expect(r.body?.noLeidas).toBe(40)
  })

  it('TN caído ⇒ 502 con el motivo, ⛔ una lista vacía que diga «no hay pedidos»', async () => {
    conSesion(CAJERA)
    tn.tramos = [{ status: 200, body: { ok: false, error: 'rate limit' } }]
    const r = await correr(req('GET', { action: 'pedidos-web' }))
    expect(r.code).toBe(502)
    expect(String(r.body?.error)).toMatch(/rate limit/)
  })

  it('dos pantallas en el mismo minuto ⇒ UNA lectura a TN', async () => {
    conSesion(CAJERA)
    await correr(req('GET', { action: 'pedidos-web' }))
    await correr(req('GET', { action: 'pedidos-web' }))
    expect(tn.pedidos).toHaveLength(3)
  })

  it('sin el permiso de la Caja ⛔ lee pedidos', async () => {
    conSesion(OTRA)
    const r = await correr(req('GET', { action: 'pedidos-web' }))
    expect(r.code).toBe(403)
    expect(tn.pedidos).toHaveLength(0)
  })
})

describe('caja · turno propio (v2, W3)', () => {
  it('sin turno abierto ⛔ se cobra: 409 y ⛔ sale nada a GN ni a la base', async () => {
    conSesion(CAJERA)
    base.turnos = []
    const r = await correr(req('POST', {}, VENTA))
    expect(r.code).toBe(409)
    expect(r.body?.sinTurno).toBe(true)
    expect(gn.posts).toHaveLength(0)
    expect(base.ventas.size).toBe(0)
  })

  it('la venta queda en el turno abierto', async () => {
    conSesion(CAJERA)
    expect((await correr(req('POST', {}, VENTA))).code).toBe(200)
    expect(base.ventas.get(ID)!.turno_id).toBe(TURNO_ID)
  })

  it('abrir con un turno ya abierto ⇒ 409 (el índice único); sin fondo válido ⇒ 400', async () => {
    conSesion(CAJERA)
    expect((await correr(req('POST', {}, { action: 'abrir-turno', fondo: 1000 }))).code).toBe(409)
    base.turnos = []
    expect((await correr(req('POST', {}, { action: 'abrir-turno', fondo: -1 }))).code).toBe(400)
    expect((await correr(req('POST', {}, { action: 'abrir-turno', fondo: 'x' }))).code).toBe(400)
    const r = await correr(req('POST', {}, { action: 'abrir-turno', fondo: 51900 }))
    expect(r.code).toBe(200)
    expect(base.turnos).toHaveLength(1)
    expect(base.turnos[0]).toMatchObject({ fondo: 51900, abierto_por: 'cajera', cerrado_en: null })
  })

  it('la CAJA DEL EVENTO (29-oct): con el Evento apagado ⛔ abre; prendido abre su caja aparte del local; ⛔ cobra Zattia', async () => {
    conSesion(CAJERA)
    eventoActivo.mockResolvedValueOnce({ activo: false })
    const apagado = await correr(req('POST', {}, { action: 'abrir-turno', fondo: 0, deposito: 'evento' }))
    expect(apagado.code).toBe(409)
    expect(apagado.body?.error).toMatch(/apagado/)
    expect(base.turnos).toHaveLength(1)
    eventoActivo.mockResolvedValueOnce({ activo: true })
    const r = await correr(req('POST', {}, { action: 'abrir-turno', fondo: 0, deposito: 'evento' }))
    expect(r.code).toBe(200)
    expect(base.turnos).toHaveLength(2)
    expect(base.turnos[1]).toMatchObject({ deposito: 'evento', cerrado_en: null })
    eventoActivo.mockResolvedValueOnce({ activo: true })
    expect((await correr(req('POST', {}, { action: 'abrir-turno', fondo: 0, deposito: 'evento' }))).code).toBe(409)
    // La venta de Zattia (GN) en la caja del evento ⛔ entra; en la del local, sí.
    const mal = await correr(req('POST', {}, { ...VENTA, deposito: 'evento' }))
    expect(mal.code).toBe(400)
    expect(mal.body?.error).toMatch(/sólo se cobra Stunned/)
    expect(base.ventas.size).toBe(0)
    expect((await correr(req('POST', {}, VENTA))).code).toBe(200)
    expect(base.ventas.get(ID)!.turno_id).toBe(TURNO_ID)
    // Un puesto que no existe, o el evento en BDI ⇒ 400.
    expect((await correr(req('POST', {}, { action: 'abrir-turno', fondo: 0, deposito: 'feria' }))).code).toBe(400)
  })

  it('el ciclo: venta en efectivo + salida ⇒ el cierre guarda esperado, contado, la foto y la diferencia', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, VENTA)) // $21.700 en efectivo
    expect((await correr(req('POST', {}, { action: 'salida', monto: 5000, motivo: '' }))).code).toBe(400)
    expect((await correr(req('POST', {}, { action: 'salida', monto: 0, motivo: 'x' }))).code).toBe(400)
    expect((await correr(req('POST', {}, { action: 'salida', monto: 5000, motivo: 'Retiro para gerencia' }))).code).toBe(200)
    const t = await correr(req('GET', { action: 'turno' }))
    const turno = t.body?.turno as { resumen: { efectivo: Fila } }
    expect(turno.resumen.efectivo).toEqual({ fondo: 50000, cobrado: 21700, deEspera: 0, cobradoGN: 0, cobradoERP: 0, cobradoCambios: 0, aportes: 0, salidas: 5000, esperado: 66700 })
    expect(JSON.stringify(t.body)).not.toMatch(/balance|114084283/)

    expect((await correr(req('POST', {}, { action: 'cerrar-turno', id: TURNO_ID }))).code).toBe(400)
    const c = await correr(req('POST', {}, { action: 'cerrar-turno', id: TURNO_ID, contado: 66500, nota: 'faltan 200' }))
    expect(c.code).toBe(200)
    expect(base.turnos[0]).toMatchObject({ contado: 66500, esperado: 66700, cerrado_por: 'cajera', nota: 'faltan 200' })
    expect((base.turnos[0].resumen as Fila).diferencia).toBe(-200)
    expect(base.turnos[0].cerrado_en).toBeTruthy()
    // Cerrado: ⛔ se cierra dos veces, ⛔ se saca efectivo y ⛔ se cobra.
    expect((await correr(req('POST', {}, { action: 'cerrar-turno', id: TURNO_ID, contado: 1 }))).code).toBe(409)
    expect((await correr(req('POST', {}, { action: 'salida', monto: 1, motivo: 'x' }))).code).toBe(409)
    expect((await correr(req('POST', {}, { ...VENTA, id: '9f1c2b9e-6a4d-4c1e-9b7a-2d5e8f0a1b3c' }))).code).toBe(409)
    // Y queda en los últimos cerrados.
    const u = await correr(req('GET', { action: 'turno' }))
    expect(u.body?.turno).toBeNull()
    expect((u.body?.ultimos as Fila[]).map((x) => x.id)).toEqual([TURNO_ID])
  })

  it('W3b: el efectivo cobrado EN GN durante el turno suma al esperado y entra en la foto del cierre', async () => {
    conSesion(CAJERA)
    // El turno abrió el 4-oct a las 9:00 (Argentina). Un pedido web cobrado a las 10:15 entra; uno de la
    // víspera ⛔; una venta del POS de GN (canal 3) SÍ desde el 13-oct (las dos cajas en paralelo).
    const pago = (id: number, created_at: string) => ({ id, amount: 38241, account_id: 12921, created_at })
    gn.lista = { status: 200, body: { data: [
      { number: 29981, channel_id: 16, tn_order: '7144', client_name: 'Melania', payments: [pago(1, '2026-10-04 10:15:00')] },
      { number: 29900, channel_id: 16, payments: [pago(2, '2026-10-03 18:00:00')] },
      { number: 29990, channel_id: 3, payments: [pago(3, '2026-10-04 10:30:00')] },
    ], meta: { has_more_pages: false } } }
    const t = await correr(req('GET', { action: 'turno' }))
    const turno = t.body?.turno as { resumen: { efectivo: Fila; cobrosGN: Fila[] } }
    expect(turno.resumen.efectivo).toEqual({ fondo: 50000, cobrado: 0, deEspera: 0, cobradoGN: 76482, cobradoERP: 0, cobradoCambios: 0, aportes: 0, salidas: 0, esperado: 126482 })
    expect(turno.resumen.cobrosGN.map((c) => [c.venta, c.pos])).toEqual([[29981, false], [29990, true]])
    // Se pide por cada cuenta de efectivo, con los cobros, 45 días de ventas para atrás (19-oct: con 10 se escapó un pedido de 11).
    const pedidas = gn.gets.filter((u) => u.includes('/ventas?'))
    expect(pedidas.some((u) => u.includes('account_id=12921') && u.includes('include_payments=1') && u.includes('dateFrom=2026-08-20'))).toBe(true)

    const c = await correr(req('POST', {}, { action: 'cerrar-turno', id: TURNO_ID, contado: 126482 }))
    expect(c.code).toBe(200)
    expect(base.turnos[0]).toMatchObject({ esperado: 126482, contado: 126482 })
    expect((base.turnos[0].resumen as Fila).diferencia).toBe(0)
  })

  it('Stunned (29-oct): el pedido web cobrado en efectivo nace en Areben Gestión ⇒ suma al esperado y entra en la foto del cierre', async () => {
    conSesion(CAJERA)
    corte.cortes = { stunned: '2026-10-01T00:00:00Z' }
    const v = (numero: number, x: Fila = {}) => ({ id: `v${numero}`, numero, marca: 'stunned', origen: 'tn', estado: 'confirmada', prueba: false,
      ocurrida_en: '2026-10-04T15:10:00.000Z', detalle: { tn: { numero: 135 } }, ...x })
    base.erpVentas = [v(34), v(35, { prueba: true }), v(36, { ocurrida_en: '2026-10-03T15:00:00.000Z' }), v(37, { marca: 'zattia' }), v(38)]
    base.erpCuentas = [{ id: 'c-ef', medio: 'efectivo' }, { id: 'c-deb', medio: 'debito' }]
    // La #38 eligió Efectivo en TN y pagó con débito: su pago VIGENTE (corregido) es de débito ⇒ ⛔ suma.
    base.erpPagos = [34, 35, 36, 37].map((n) => ({ venta_id: `v${n}`, monto: '43795.00', cuenta_cobro_id: 'c-ef' })).concat([{ venta_id: 'v38', monto: '9000', cuenta_cobro_id: 'c-deb' }])
    try {
      const t = await correr(req('GET', { action: 'turno' }))
      const r = (t.body?.turno as { resumen: { efectivo: Fila; cobrosERP: Fila[] } }).resumen
      expect(r.efectivo).toMatchObject({ cobradoERP: 43795, esperado: 93795 })
      expect(r.cobrosERP.map((c) => [c.venta, c.tn])).toEqual([[34, '135']])
      const c = await correr(req('POST', {}, { action: 'cerrar-turno', id: TURNO_ID, contado: 93795 }))
      expect(c.code).toBe(200)
      expect(base.turnos[0]).toMatchObject({ esperado: 93795, contado: 93795 })
    } finally { base.erpVentas = []; base.erpPagos = []; base.erpCuentas = [] }
  })

  it('🔴 el CAMBIO cobrado en efectivo (vive sólo en Areben Gestión) suma al esperado; la venta de la Caja ⛔ (ya suma por caja_venta) — 7-dic', async () => {
    conSesion(CAJERA)
    corte.cortes = { zattia: '2026-10-01T00:00:00Z' }
    const v = (numero: number, x: Fila = {}) => ({ id: `v${numero}`, numero, marca: 'zattia', origen: 'caja', tipo: 'cambio', estado: 'confirmada', prueba: false,
      ocurrida_en: '2026-10-04T15:10:00.000Z', detalle: {}, ...x })
    base.erpVentas = [v(32165), v(32171), v(40, { tipo: 'venta' })]
    base.erpCuentas = [{ id: 'c-ef', medio: 'efectivo' }]
    base.erpPagos = [{ venta_id: 'v32165', monto: '20100', cuenta_cobro_id: 'c-ef' }, { venta_id: 'v32171', monto: '9700', cuenta_cobro_id: 'c-ef' }, { venta_id: 'v40', monto: '5000', cuenta_cobro_id: 'c-ef' }]
    try {
      const t = await correr(req('GET', { action: 'turno' }))
      const r = (t.body?.turno as { resumen: { efectivo: Fila; cobrosERP: Fila[] } }).resumen
      expect(r.efectivo).toMatchObject({ cobradoCambios: 29800, cobradoERP: 0, esperado: 79800 })
      expect(r.cobrosERP.map((c) => [c.venta, c.cambio])).toEqual([[32165, true], [32171, true]])
    } finally { base.erpVentas = []; base.erpPagos = []; base.erpCuentas = [] }
  })

  it('sin corte de ninguna línea ⛔ se leen ventas de Areben Gestión (BDI y Zattia antes de su corte)', async () => {
    conSesion(CAJERA)
    base.erpVentas = [{ id: 'v34', numero: 34, marca: 'stunned', origen: 'tn', estado: 'confirmada', prueba: false, ocurrida_en: '2026-10-04T15:10:00.000Z' }]
    try {
      const t = await correr(req('GET', { action: 'turno' }))
      const r = (t.body?.turno as { resumen: { efectivo: Fila; cobrosERP: Fila[] } }).resumen
      expect(r.cobrosERP).toEqual([])
      expect(r.efectivo.esperado).toBe(50000)
    } finally { base.erpVentas = [] }
  })

  it('🔴 un 429 de GN (2 consultas por segundo) se espera y se reintenta: ⛔ es «GN no contestó» (13-oct)', async () => {
    conSesion(CAJERA)
    gn.lista = { status: 200, body: { data: [
      { number: 29981, channel_id: 16, payments: [{ id: 1, amount: 1000, account_id: 12921, created_at: '2026-10-04 10:15:00' }] },
    ], meta: { has_more_pages: false } } }
    gn.rebotes = 1
    const t = await correr(req('GET', { action: 'turno' }))
    const r = (t.body?.turno as { resumen: { efectivo: Fila; cobrosGN: Fila[] | null } }).resumen
    expect(r.cobrosGN?.map((c) => c.venta)).toEqual([29981])
    expect(r.efectivo.cobradoGN).toBe(1000)
  })

  it('W3b: GN ⛔ contesta ⇒ el turno se ve igual, sin los cobros de GN, y lo dice', async () => {
    conSesion(CAJERA)
    gn.lista = { status: 500, body: { message: 'x' } }
    const t = await correr(req('GET', { action: 'turno' }))
    expect(t.code).toBe(200)
    const r = (t.body?.turno as { resumen: { efectivo: Fila; cobrosGN: unknown } }).resumen
    expect(r.cobrosGN).toBeNull()
    expect(r.efectivo.esperado).toBe(50000)
  })

  it('sin el permiso `caja` ⇒ 403', async () => {
    conSesion(OTRA)
    expect((await correr(req('POST', {}, { action: 'contar', id: TURNO_ID, conteo: { 1000: 1 } }))).code).toBe(403)
    expect((await correr(req('POST', {}, { action: 'abrir-turno', fondo: 1 }))).code).toBe(403)
    expect((await correr(req('GET', { action: 'turno' }))).code).toBe(403)
  })
})

describe('caja · calculadora de billetes (fase B)', () => {
  // El oráculo, a mano: 3 × $20.000 + 4 × $1.000 + 1 × $500 = $64.500.
  const CONTEO = { 20000: 3, 1000: 4, 500: 1 }
  const CON_MAIL = { ...CAJERA, email: 'cajera@zattia.test' }

  it('🔑 abrir con el conteo: el servidor lo rearma, ⛔ coincide con el fondo ⇒ 400 y ⛔ se abre nada', async () => {
    conSesion(CON_MAIL)
    base.turnos = []
    const mal = await correr(req('POST', {}, { action: 'abrir-turno', fondo: 64000, conteo: CONTEO }))
    expect(mal.code).toBe(400)
    expect(String(mal.body?.error)).toMatch(/64\.500.*64\.000/)
    expect(base.turnos).toHaveLength(0)
    expect((await correr(req('POST', {}, { action: 'abrir-turno', fondo: 1000, conteo: { 1000: -1 } }))).code).toBe(400)
    expect(base.turnos).toHaveLength(0)

    const r = await correr(req('POST', {}, { action: 'abrir-turno', fondo: 64500, conteo: { ...CONTEO, 50: 9 } }))
    expect(r.code).toBe(200)
    const t = base.turnos[0]
    expect(t).toMatchObject({ fondo: 64500, abierto_por: 'cajera', abierto_por_usuario: 'cajera@zattia.test' })
    // El billete de $50 ⛔ está en la lista: ⛔ se guarda ni suma.
    expect((t.conteos as { apertura: Fila }).apertura).toMatchObject({ total: 64500, por: 'cajera', billetes: { 20000: 3, 10000: 0, 2000: 0, 1000: 4, 500: 1, 200: 0, 100: 0 } })
  })

  it('abrir sin conteo sigue andando (el input a mano); sin mail en el padrón queda el nombre', async () => {
    conSesion(CAJERA)
    base.turnos = []
    expect((await correr(req('POST', {}, { action: 'abrir-turno', fondo: 51900 }))).code).toBe(200)
    expect(base.turnos[0].conteos).toBeUndefined()
    expect(base.turnos[0].abierto_por_usuario).toBe('cajera')
    base.turnos = []
    // Antes, `Number('')` = 0 abría un turno con fondo cero.
    expect((await correr(req('POST', {}, { action: 'abrir-turno', fondo: '' }))).code).toBe(400)
  })

  it('🔑 contar: guarda el conteo con lo que tenía que haber y la diferencia; ⛔ cierra ni mueve plata', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, VENTA)) // $21.700 en efectivo ⇒ tiene que haber $71.700
    const r = await correr(req('POST', {}, { action: 'contar', id: TURNO_ID, conteo: { 20000: 3, 10000: 1, 1000: 1, 500: 1 } }))
    expect(r.code).toBe(200)
    const t = base.turnos[0]
    expect(t.cerrado_en).toBeNull()
    expect(t.contado).toBeUndefined()
    expect(base.movs).toHaveLength(0)
    const [i] = (t.conteos as { intermedios: Fila[] }).intermedios
    expect(i).toMatchObject({ total: 71500, esperado: 71700, diferencia: -200 })
    expect(((r.body?.turno as Fila).conteos as { intermedios: Fila[] }).intermedios).toHaveLength(1)
    // El segundo se suma, ⛔ pisa al primero.
    await correr(req('POST', {}, { action: 'contar', id: TURNO_ID, conteo: { 20000: 3, 10000: 1, 1000: 1, 500: 1, 200: 1 } }))
    expect((base.turnos[0].conteos as { intermedios: Fila[] }).intermedios.map((x) => x.diferencia)).toEqual([-200, 0])
  })

  it('contar: sin conteo o con una cantidad mal ⇒ 400; turno cerrado u otro id ⇒ 409', async () => {
    conSesion(CAJERA)
    expect((await correr(req('POST', {}, { action: 'contar', id: TURNO_ID }))).code).toBe(400)
    expect((await correr(req('POST', {}, { action: 'contar', id: TURNO_ID, conteo: { 1000: 1.5 } }))).code).toBe(400)
    expect((await correr(req('POST', {}, { action: 'contar', id: 'x', conteo: { 1000: 1 } }))).code).toBe(400)
    expect((await correr(req('POST', {}, { action: 'contar', id: ID, conteo: { 1000: 1 } }))).code).toBe(409)
    base.turnos[0].cerrado_en = '2026-10-04T20:00:00.000Z'
    expect((await correr(req('POST', {}, { action: 'contar', id: TURNO_ID, conteo: { 1000: 1 } }))).code).toBe(409)
    expect(base.turnos[0].conteos).toBeUndefined()
  })

  it('🔑 cerrar con el conteo: ⛔ coincide con el contado ⇒ 400 y el turno sigue abierto; si coincide, queda junto a los intermedios', async () => {
    conSesion(CAJERA)
    base.turnos[0].conteos = { apertura: { total: 50000 }, intermedios: [{ total: 1 }] }
    const mal = await correr(req('POST', {}, { action: 'cerrar-turno', id: TURNO_ID, contado: 50000, conteo: CONTEO }))
    expect(mal.code).toBe(400)
    expect(base.turnos[0].cerrado_en).toBeNull()
    const r = await correr(req('POST', {}, { action: 'cerrar-turno', id: TURNO_ID, contado: 64500, conteo: CONTEO }))
    expect(r.code).toBe(200)
    expect(base.turnos[0]).toMatchObject({ contado: 64500, esperado: 50000 })
    const conteos = base.turnos[0].conteos as Record<string, Fila>
    expect(conteos.cierre).toMatchObject({ total: 64500, esperado: 50000, diferencia: 14500 })
    expect(conteos.apertura).toEqual({ total: 50000 })
    expect(conteos.intermedios).toEqual([{ total: 1 }])
  })

  it('🧾 cada cierre les avisa a los admins cómo fue el turno (Bruno, 30-oct): lo vendido y si cuadró el efectivo', async () => {
    conSesion(CAJERA)
    avisar.mockClear()
    expect((await correr(req('POST', {}, { action: 'cerrar-turno', id: TURNO_ID, contado: 64500, conteo: CONTEO }))).code).toBe(200)
    expect(avisar).toHaveBeenCalledTimes(1)
    expect(avisar).toHaveBeenCalledWith(['Bruno Arevalo', 'Dario Arevalo'], expect.objectContaining({
      titulo: expect.stringContaining('🧾 Zattia'), url: '/caja', tag: `cierre-${TURNO_ID}`,
      cuerpo: expect.stringContaining('Sobran $14.500 de efectivo'),
    }))
  })

  it('🧾 con la caja justa y con cambio, también avisa (⛔ hay aviso de «falta cambio»)', async () => {
    conSesion(CAJERA)
    avisar.mockClear()
    expect((await correr(req('POST', {}, { action: 'cerrar-turno', id: TURNO_ID, contado: 50000, conteo: { 20000: 1, 1000: 25, 500: 10 } }))).code).toBe(200)
    expect(avisar).toHaveBeenCalledTimes(1)
    expect(avisar).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ cuerpo: expect.stringContaining('El efectivo cuadró ✓') }))
    expect(JSON.stringify(avisar.mock.calls)).not.toContain('falta cambio')
  })

  it('🔑 los billetes ⛔ se configuran: una lista vieja en la config ⛔ cuenta, el conteo usa los de Argentina (Bruno, 12-oct)', async () => {
    conSesion(CAJERA)
    base.config = { store: 'zattia', reglas: { cuentas: {}, medios: { transferencia: { opciones: [13015] } }, billetes: [1000, 20000] } }
    base.turnos = []
    // 3 × 20.000 + 4 × 1.000 + 1 × 500 = $64.500: el $500 vale aunque la lista vieja ⛔ lo tenga.
    expect((await correr(req('POST', {}, { action: 'abrir-turno', fondo: 64500, conteo: CONTEO }))).code).toBe(200)
  })
})

describe('caja · el POS es de la cuenta que abrió la caja (fase C)', () => {
  const OTRA_CAJERA = { ...CAJERA, name: 'otra cajera', email: 'otra@zattia.test' }

  it('🔑 otra cuenta con permiso de Caja ⛔ cobra: 403, ⛔ se guarda ni sale a GN', async () => {
    conSesion(OTRA_CAJERA)
    const r = await correr(req('POST', {}, VENTA))
    expect(r.code).toBe(403)
    expect(String(r.body?.error)).toContain('cajera')
    expect(base.ventas.size).toBe(0)
    expect(gn.posts).toHaveLength(0)
  })

  it('🔴 ni un admin', async () => {
    conSesion({ ...OTRA_CAJERA, admin: true })
    expect((await correr(req('POST', {}, VENTA))).code).toBe(403)
  })

  it('otra cuenta ⛔ cuenta billetes, pero SÍ cierra la caja (Bruno: «desde los dos lados»)', async () => {
    conSesion(OTRA_CAJERA)
    expect((await correr(req('POST', {}, { action: 'contar', id: TURNO_ID, conteo: { 1000: 1 } }))).code).toBe(403)
    expect(base.turnos[0].conteos).toBeUndefined()
    const c = await correr(req('POST', {}, { action: 'cerrar-turno', id: TURNO_ID, contado: 50000 }))
    expect(c.code).toBe(200)
    expect(base.turnos[0].cerrado_por).toBe('otra cajera')
  })

  it('el mismo mail con otra capitalización es la misma cuenta; quien abre queda dueño', async () => {
    conSesion(OTRA_CAJERA)
    base.turnos = []
    await correr(req('POST', {}, { action: 'abrir-turno', fondo: 1000 }))
    expect(base.turnos[0].abierto_por_usuario).toBe('otra@zattia.test')
    conSesion({ ...OTRA_CAJERA, email: 'Otra@Zattia.test' })
    expect((await correr(req('POST', {}, VENTA))).code).toBe(200)
  })
})

describe('caja · auditoría 11-oct (A1, A3, A4, E, B1)', () => {
  it('🔴 A1: el MISMO id con OTRO pedido ⇒ 409 con la venta guardada, ⛔ POST a GN y la fila intacta', async () => {
    conSesion(CAJERA)
    gn.respuestaPost = { status: 503, body: null } // la primera queda pendiente, como con la respuesta perdida
    await correr(req('POST', {}, VENTA))
    const antes = JSON.stringify(base.ventas.get(ID))
    const otro = { ...VENTA, items: [...VENTA.items, { product_id: 9, size_id: 1, cantidad: 1, precio: 4990 }], total: 25900 }
    const r = await correr(req('POST', {}, otro))
    expect(r.code).toBe(409)
    expect(r.body?.yaCobrada).toBe(true)
    expect((r.body?.venta as Fila).total).toBe(21700)
    expect(r.body?.venta).not.toHaveProperty('payload')
    expect(gn.posts).toHaveLength(1)
    expect(JSON.stringify(base.ventas.get(ID))).toBe(antes)
    // El MISMO pedido sigue siendo un reintento: se manda la guardada.
    gn.respuestaPost = { status: 201, body: { data: { id: 1600002, number: 30101 } } }
    const igual = await correr(req('POST', {}, VENTA))
    expect(igual.code).toBe(200)
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'en_gn', gn_number: 30101 })
  })

  it('🔴 A3: GN ⛔ contesta los cobros al cerrar ⇒ 409 y el turno sigue abierto; cerrar igual pide nota', async () => {
    conSesion(CAJERA)
    gn.lista = { status: 429, body: { message: 'x' } }
    const r = await correr(req('POST', {}, { action: 'cerrar-turno', id: TURNO_ID, contado: 50000 }))
    expect(r.code).toBe(409)
    expect(r.body?.sinCobrosGN).toBe(true)
    expect(base.turnos[0].cerrado_en).toBeNull()
    const sinNota = await correr(req('POST', {}, { action: 'cerrar-turno', id: TURNO_ID, contado: 50000, sinCobrosGN: true }))
    expect(sinNota.code).toBe(400)
    expect(base.turnos[0].cerrado_en).toBeNull()
    const ok = await correr(req('POST', {}, { action: 'cerrar-turno', id: TURNO_ID, contado: 50000, sinCobrosGN: true, nota: 'GN caído' }))
    expect(ok.code).toBe(200)
    expect(base.turnos[0]).toMatchObject({ nota: 'GN caído', esperado: 50000 })
    expect((base.turnos[0].resumen as Fila).cobrosGN).toBeNull()
  })

  it('🔴 A3: más de 5 páginas de cobros ⇒ ⛔ se lee a medias callado: el cierre frena', async () => {
    conSesion(CAJERA)
    gn.lista = { status: 200, body: { data: [], meta: { has_more_pages: true } } }
    const r = await correr(req('POST', {}, { action: 'cerrar-turno', id: TURNO_ID, contado: 50000 }))
    expect(r.code).toBe(409)
    expect(r.body?.sinCobrosGN).toBe(true)
  })

  it('🔑 A4: la venta de AYER cruza con el pago de HOY (se leen los dos días)', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    // AYER al mediodía de Argentina, ⛔ «hace 26 h»: entre las 00 y las 02 (AR) eso cae ANTEAYER y el cruce lee, bien, 3 días
    // (el CI de main quedó rojo el 31-oct a las 00:01 por eso).
    const ayerAR = new Date(Date.now() - 3 * 3600_000 - 86400_000).toISOString().slice(0, 10)
    base.ventas.get(ID)!.creada_en = `${ayerAR}T15:00:00.000Z`
    base.mpPagos = [pagoMP(77, 22900)]
    const r = await correr(req('POST', {}, { action: 'cruzar', id: ID }))
    // Se leen los DOS días (A4), y como el pago llegó horas después, lo elige la cajera (A5).
    expect(mp.busquedas).toBe(2)
    expect(r.body?.cruce).toMatchObject({ estado: 'elegir', candidatos: [{ id: '77' }] })
    const e = await correr(req('POST', {}, { action: 'cruzar', id: ID, pago: '77' }))
    expect(e.body?.cruce).toMatchObject({ estado: 'llego', por: 'cajera' })
  })

  it('🔑 A4: el pago de 2 h ANTES (venta re-escaneada) se ofrece, ⛔ entra solo', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    base.mpPagos = [pagoMP(77, 22900, -2 * 3600_000)]
    const r = await correr(req('POST', {}, { action: 'cruzar', id: ID }))
    expect(r.body?.cruce).toMatchObject({ estado: 'elegir' })
    expect(gn.posts).toHaveLength(0)
  })

  it('🔑 E: reintentar-pendientes manda las viejas reintentables; ⛔ las rechazadas, ⛔ las recién tocadas, ⛔ las que esperan', async () => {
    conSesion(CAJERA)
    const vieja = new Date(Date.now() - 10 * 60_000).toISOString()
    const fila = (id: string, extra: Fila) => ({ id, store: 'zattia', estado: 'error', intentos: 1, total: 100, pagos: [], renglones: [], payload: { date_sale: '2026-10-11', id }, creada_en: vieja, actualizada_en: vieja, ...extra })
    const ids = ['a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000004']
    base.ventas.set(ids[0], fila(ids[0], { reintentable: true }))
    base.ventas.set(ids[1], fila(ids[1], { reintentable: false }))
    base.ventas.set(ids[2], fila(ids[2], { reintentable: true, actualizada_en: new Date().toISOString() }))
    base.ventas.set(ids[3], fila(ids[3], { estado: 'esperando_pago' }))
    const r = await correr(req('POST', {}, { action: 'reintentar-pendientes' }))
    expect(r.code).toBe(200)
    expect(r.body).toEqual({ intentadas: 1, llegaron: 1 })
    expect(gn.posts.map((p) => p.id)).toEqual([ids[0]])
    expect(base.ventas.get(ids[0])).toMatchObject({ estado: 'en_gn' })
  })

  it('🔴 E: una venta que ya llegó a GN ⛔ vuelve a mandarse ni a quedar en error', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, VENTA))
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'en_gn' })
    const { enviarVenta } = await import('../lib/caja/enviar.core.js')
    const { createClient } = await import('@supabase/supabase-js')
    // El envío viejo que tenía la fila en la mano (estado `error`) llega tarde.
    const vieja = { ...base.ventas.get(ID)!, estado: 'error' }
    const out = await enviarVenta(vieja, { sb: (createClient as (a: string, b: string) => unknown)('x', 'y'), gnFetch: fetch as never, base: 'https://api.gestionnube.com', token: 't' })
    expect(out.venta).toMatchObject({ estado: 'en_gn' })
    expect(gn.posts).toHaveLength(1)
  })

  it('B1: ventas devuelve las del turno abierto, sin payload, y ⛔ las de otro turno', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, VENTA))
    base.ventas.set('otra', { id: 'otra', store: 'zattia', estado: 'en_gn', turno_id: 'otro-turno', total: 1 })
    const r = await correr(req('GET', { action: 'ventas' }))
    expect(r.code).toBe(200)
    const ventas = r.body?.ventas as Fila[]
    expect(ventas.map((v) => v.id)).toEqual([ID])
    expect(ventas[0]).not.toHaveProperty('payload')
    expect((await correr(req('GET', { action: 'ventas', turno: 'x' }))).code).toBe(400)
  })
})

describe('caja · auditoría 11-oct, fase 2 (A5–A12, B2–B5, robustez)', () => {
  const ADMIN = { name: 'bruno', admin: true, cuenta: null, acceso: {}, funcion: [] }
  const OTRA_CAJERA = { name: 'otra', admin: false, cuenta: null, acceso: { zattia: { caja: true } }, funcion: [] }
  const conConfig = async (extra: Fila) => {
    await correr(req('GET', { action: 'config' }))
    ;(base.config as { reglas: Fila }).reglas = { ...((base.config as { reglas: Fila }).reglas), ...extra }
  }

  it('🔴 A6: el −10 % de crédito sin promo HOY en la Agenda ⇒ 400 y ⛔ sale a GN', async () => {
    conSesion(CAJERA)
    const r = await correr(req('POST', {}, { ...VENTA, pagos: [{ cuenta: 25172 }], total: 22900, pagaCon: null }))
    expect(r.code).toBe(400)
    expect(String(r.body?.error)).toMatch(/promo bancaria/)
    expect(gn.posts).toHaveLength(0)
    // Una promo de OTRO medio (débito) ⛔ habilita la de crédito.
    base.agenda = [{ ...PROMO_CREDITO_HOY, medio: 'debito' }]
    expect((await correr(req('POST', {}, { ...VENTA, pagos: [{ cuenta: 25172 }], total: 22900, pagaCon: null }))).code).toBe(400)
  })

  it('🔴 A6: una pantalla vieja que manda la transferencia a la cuenta de antes ⇒ 400', async () => {
    conSesion(CAJERA)
    const r = await correr(req('POST', {}, { ...TRANSF, pagos: [{ cuenta: 20595 }] }))
    expect(r.code).toBe(400)
    expect(String(r.body?.error)).toMatch(/otra cuenta/)
    expect(base.ventas.size).toBe(0)
  })

  it('🔴 A6: 6 cuotas debajo del mínimo ⇒ 400', async () => {
    conSesion(CAJERA)
    const r = await correr(req('POST', {}, { ...VENTA, pagos: [{ cuenta: 25173 }], total: 25500, pagaCon: null }))
    expect(r.code).toBe(400)
    expect(String(r.body?.error)).toMatch(/6 cuotas/)
  })

  it('🔑 A9: la promo de monto mínimo ⛔ descuenta la prenda de feria (servidor)', async () => {
    conSesion(CAJERA)
    await conConfig({
      feriaProductos: [{ id: 1, nombre: 'TOP FERIA' }],
      promos: [{ id: 'p1', nombre: '$2000 desde 15000', tipo: 'monto_minimo', minimo: 15000, pesos: 2000, alcance: { tipo: 'todo' }, desde: '2026-01-01', hasta: null, activa: true }],
    })
    const items = [{ product_id: 1, size_id: 1, cantidad: 1, precio: 10000 }, { product_id: 7, size_id: 8, cantidad: 1, precio: 20000 }]
    // Feria $10.000 entera + (20.000 − 2.000) × 0,85 = 15.300 ⇒ $25.300.
    const r = await correr(req('POST', {}, { ...VENTA, items, pagos: [{ cuenta: 25867, base: 10000 }, { cuenta: 12921 }], total: 25300, pagaCon: null }))
    expect(r.code).toBe(200)
    const pagos = base.ventas.get(ID)!.pagos as Fila[]
    expect(pagos.map((p) => [p.cuenta, p.rebaja, p.monto])).toEqual([[25867, 0, 10000], [12921, 2000, 15300]])
  })

  it('🎁 el regalo por compra mayor a (la tote, 8-dic): el SERVIDOR la deja en $0 sólo si la compra llega, y ⛔ es descuento a mano', async () => {
    conSesion(CAJERA)
    await conConfig({ promos: [{ id: 'tote', nombre: 'Tote de regalo', tipo: 'regalo', minimo: 15000, alcance: { tipo: 'productos', productos: [{ id: 9, nombre: 'TOTE' }] }, desde: '2026-01-01', hasta: null, activa: true }] })
    // Llega: $20.000 en efectivo (−15 %) = $17.000; la tote de $5.000 va a $0.
    const items = [{ product_id: 7, size_id: 8, cantidad: 1, precio: 20000 }, { product_id: 9, size_id: 10, cantidad: 1, precio: 5000 }]
    const r = await correr(req('POST', {}, { ...VENTA, items, total: 17000, pagaCon: null }))
    expect(r.code).toBe(200)
    const v = base.ventas.get(ID)!
    expect((v.renglones as Fila[])[1]).toMatchObject({ importe: 0, promos: ['Tote de regalo'] })
    expect(v.a_mano).toEqual({ venta: 0, prendas: 0, precios: 0 })
    // ⛔ Llega ($10.000 + la tote, que ⛔ suma): la pantalla que mande la tote gratis ⇒ 409, ⛔ se guarda.
    base.ventas.clear()
    const corta = [{ product_id: 7, size_id: 8, cantidad: 1, precio: 10000 }, { product_id: 9, size_id: 10, cantidad: 1, precio: 5000 }]
    expect((await correr(req('POST', {}, { ...VENTA, items: corta, total: 8500, pagaCon: null }))).code).toBe(409)
    expect(base.ventas.size).toBe(0)
  })

  it('🔴 robustez: precio 0 por `curl` ⇒ 400; pagaCon absurdo ⇒ 400', async () => {
    conSesion(CAJERA)
    expect((await correr(req('POST', {}, { ...VENTA, items: [{ product_id: 7, size_id: 8, cantidad: 1, precio: 0 }], total: 0 }))).code).toBe(400)
    expect((await correr(req('POST', {}, { ...VENTA, pagaCon: -5 }))).code).toBe(400)
    expect(base.ventas.size).toBe(0)
  })

  it('🔑 B5: el precio cambiado y el descuento a mano quedan A LA VISTA en la fila y en el turno', async () => {
    conSesion(CAJERA)
    // Etiqueta $25.490, la cajera cobra $20.000 y le hace 10 % a la venta ⇒ (20.000 − 2.000) × 0,85 = 15.300.
    const items = [{ product_id: 7, size_id: 8, cantidad: 1, precio: 20000, precioLista: 25490 }]
    const r = await correr(req('POST', {}, { ...VENTA, items, total: 15300, pagaCon: null, descuentoVenta: { tipo: 'pct', valor: 10 } }))
    expect(r.code).toBe(200)
    const v = base.ventas.get(ID)!
    expect((v.renglones as Fila[])[0]).toMatchObject({ precio: 20000, precio_lista: 25490 })
    expect(v.a_mano).toEqual({ venta: 2000, prendas: 0, precios: 5490 })
    const t = await correr(req('GET', { action: 'turno' }))
    expect((t.body?.turno as { resumen: { aMano: Fila } }).resumen.aMano).toEqual({ ventas: 1, venta: 2000, prendas: 0, precios: 5490 })
  })

  it('🔑 `liviano=1` (13-oct): la fila del turno SOLA, sin resumen y ⛔ sin una sola consulta a GN', async () => {
    conSesion(CAJERA)
    const t = await correr(req('GET', { action: 'turno', liviano: '1' }))
    expect(t.code).toBe(200)
    expect((t.body?.turno as Fila).id).toBe(TURNO_ID)
    expect((t.body?.turno as Fila).resumen).toBeUndefined()
    expect(gn.gets).toHaveLength(0)
    // La entera sigue trayendo el resumen.
    const u = await correr(req('GET', { action: 'turno' }))
    expect((u.body?.turno as Fila).resumen).toBeDefined()
  })

  it('🔴 A7: el turno se cerró entre la lectura y el insert ⇒ 409 y la venta ⛔ queda guardada', async () => {
    conSesion(CAJERA)
    // Otra pantalla cierra el turno justo antes de que la venta se inserte: el trigger lo frena.
    base.antesDeInsertar = () => { base.turnos[0].cerrado_en = new Date().toISOString() }
    const r = await correr(req('POST', {}, VENTA))
    expect(r.code).toBe(409)
    expect(r.body?.sinTurno).toBe(true)
    expect(base.ventas.size).toBe(0)
    expect(gn.posts).toHaveLength(0)
  })

  it('🔴 A7: una venta que entró mientras se cerraba ⇒ la foto se REHACE con ella', async () => {
    conSesion(CAJERA)
    base.alCerrar = () => {
      base.ventas.set('tarde', { id: 'tarde', store: 'zattia', estado: 'borrador', turno_id: TURNO_ID, total: 4200, pagos: [{ cuenta: 12921, monto: 4200 }], creada_en: new Date().toISOString() })
    }
    const c = await correr(req('POST', {}, { action: 'cerrar-turno', id: TURNO_ID, contado: 54200 }))
    expect(c.code).toBe(200)
    expect(c.body?.cambioAlCerrar).toBe(true)
    expect(base.turnos[0]).toMatchObject({ esperado: 54200 })
    expect((base.turnos[0].resumen as Fila).diferencia).toBe(0)
  })

  it('🔑 A8: la salida la carga la dueña del turno o un admin; OTRA cajera con permiso de Caja ⛔', async () => {
    conSesion(OTRA_CAJERA)
    const r = await correr(req('POST', {}, { action: 'salida', monto: 1000, motivo: 'tapar' }))
    expect(r.code).toBe(403)
    expect(base.movs).toHaveLength(0)
    conSesion(ADMIN)
    expect((await correr(req('POST', {}, { action: 'salida', monto: 1000, motivo: 'retiro' }))).code).toBe(200)
    conSesion(CAJERA)
    expect((await correr(req('POST', {}, { action: 'salida', monto: 500, motivo: 'bolsas' }))).code).toBe(200)
    expect(base.movs.map((m) => [m.usuario, m.usuario_cuenta])).toEqual([['bruno', 'bruno'], ['cajera', 'cajera']])
  })

  it('🔑 B4: el aporte suma; anular deja la fila tachada y deja de contar; la dueña ⛔ anula lo del admin', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, { action: 'salida', tipo: 'aporte', monto: 10000, motivo: 'cambio que trajo Darío' }))
    await correr(req('POST', {}, { action: 'salida', monto: 3000, motivo: 'bolsas' }))
    let t = await correr(req('GET', { action: 'turno' }))
    expect((t.body?.turno as { resumen: { efectivo: Fila } }).resumen.efectivo).toMatchObject({ aportes: 10000, salidas: 3000, esperado: 57000 })
    conSesion(ADMIN)
    await correr(req('POST', {}, { action: 'salida', monto: 2000, motivo: 'retiro' }))
    conSesion(CAJERA)
    const deAdmin = base.movs.find((m) => m.usuario === 'bruno')!
    expect((await correr(req('POST', {}, { action: 'anular-mov', id: deAdmin.id, motivo: 'no' }))).code).toBe(403)
    expect((await correr(req('POST', {}, { action: 'anular-mov', id: base.movs[1].id, motivo: '' }))).code).toBe(400)
    expect((await correr(req('POST', {}, { action: 'anular-mov', id: base.movs[1].id, motivo: 'eran 300, no 3000' }))).code).toBe(200)
    expect(base.movs[1]).toMatchObject({ anulado_por: 'cajera', anulado_motivo: 'eran 300, no 3000' })
    t = await correr(req('GET', { action: 'turno' }))
    expect((t.body?.turno as { resumen: { efectivo: Fila } }).resumen.efectivo).toMatchObject({ aportes: 10000, salidas: 2000, esperado: 58000 })
    expect(base.movs).toHaveLength(3) // ⛔ se borra
  })

  it('🔴 A12: la venta anulada a mano en GN deja de sumar; GN ⛔ contesta ⇒ el cierre frena', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, VENTA)) // $21.700 efectivo, en GN como 1600001
    let t = await correr(req('GET', { action: 'turno' }))
    expect((t.body?.turno as { resumen: { efectivo: Fila } }).resumen.efectivo).toMatchObject({ cobrado: 21700 })
    // La anulan en GN: deja de venir en `ventas/obtener`.
    gn.creadas = []
    ;(await import('../api/_caja.js')).olvidarCobrosGN()
    t = await correr(req('GET', { action: 'turno' }))
    const r = (t.body?.turno as { resumen: { efectivo: Fila; anuladasGN: Fila[] } }).resumen
    expect(r.efectivo).toMatchObject({ cobrado: 0, esperado: 50000 })
    expect(r.anuladasGN.map((x) => x.gn_number)).toEqual([30100])
  })

  it('🔑 B2: la RECHAZADA por GN se carga a mano (sigue sumando) o se descarta (sólo admin, deja de sumar)', async () => {
    conSesion(CAJERA)
    gn.respuestaPost = { status: 422, body: { message: 'Sin stock' } }
    await correr(req('POST', {}, VENTA))
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'error', reintentable: false })
    expect((await correr(req('POST', {}, { action: 'resolver', id: ID, como: 'descartar', nota: 'se fue' }))).code).toBe(403)
    expect((await correr(req('POST', {}, { action: 'resolver', id: ID, como: 'a_mano', nota: 'cargada' }))).code).toBe(400) // sin número
    const r = await correr(req('POST', {}, { action: 'resolver', id: ID, como: 'a_mano', gn_number: 30777, nota: 'la cargué en GN' }))
    expect(r.code).toBe(200)
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'en_gn', gn_number: 30777, resolucion: { tipo: 'a_mano', por: 'cajera', gn_number: 30777 } })
    // Ya resuelta ⇒ ⛔ se resuelve otra vez.
    conSesion(ADMIN)
    expect((await correr(req('POST', {}, { action: 'resolver', id: ID, como: 'descartar', nota: 'otra vez' }))).code).toBe(409)
  })

  it('🔴 B2: la RECHAZADA que iba a Areben Gestión ⛔ se «carga a mano en GN» (quedaría en_gn y Areben Gestión ⛔ la tendría)', async () => {
    conSesion(CAJERA)
    gn.respuestaPost = { status: 422, body: { message: 'Sin stock' } }
    await correr(req('POST', {}, VENTA))
    base.ventas.set(ID, { ...base.ventas.get(ID), destino: 'erp' })
    const r = await correr(req('POST', {}, { action: 'resolver', id: ID, como: 'a_mano', gn_number: 30777, nota: 'la cargué en GN' }))
    expect(r.code).toBe(409)
    expect(r.body?.error).toMatch(/iba a Areben Gestión/)
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'error', reintentable: false })
    // Descartarla sigue siendo del admin.
    conSesion(ADMIN)
    expect((await correr(req('POST', {}, { action: 'resolver', id: ID, como: 'descartar', nota: 'se carga por Areben Gestión › Ventas' }))).code).toBe(200)
  })

  it('🔑 el resumen dice si la Caja ya está ENTERA en Areben Gestión (`soloErp`): la pantalla deja de nombrar a GN', async () => {
    conSesion(CAJERA)
    corte.cortes = { stunned: '2026-10-28T23:40:27Z' }
    let t = await correr(req('GET', { action: 'turno' }))
    expect((t.body?.turno as { resumen: { soloErp: boolean } }).resumen.soloErp).toBe(false)
    // Cortadas las dos, pero el turno se abrió ANTES (4-oct): todavía cuenta GN.
    corte.cortes = { stunned: '2026-10-28T23:40:27Z', zattia: '2026-10-29T03:00:00Z' }
    t = await correr(req('GET', { action: 'turno' }))
    expect((t.body?.turno as { resumen: { soloErp: boolean } }).resumen.soloErp).toBe(false)
    base.turnos[0].abierto_en = '2026-11-01T12:00:00.000Z'
    ;(await import('../api/_caja.js')).olvidarCobrosGN()
    t = await correr(req('GET', { action: 'turno' }))
    expect((t.body?.turno as { resumen: { soloErp: boolean } }).resumen.soloErp).toBe(true)
    // Sin poder leer los cortes: como siempre (nombra a GN).
    corte.falla = true
    t = await correr(req('GET', { action: 'turno' }))
    expect((t.body?.turno as { resumen: { soloErp: boolean } }).resumen.soloErp).toBe(false)
  })

  it('🔴 B2: la que tiene error REINTENTABLE ⛔ se resuelve a mano (puede estar en GN: duplicaría)', async () => {
    conSesion(ADMIN)
    base.turnos[0].abierto_por_usuario = 'bruno'; base.turnos[0].abierto_por = 'bruno'
    gn.respuestaPost = { status: 429, body: {} }
    await correr(req('POST', {}, VENTA))
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'error', reintentable: true })
    expect((await correr(req('POST', {}, { action: 'resolver', id: ID, como: 'descartar', nota: 'probando' }))).code).toBe(409)
  })

  it('🔑 B2: descartada (admin) ⇒ deja de sumar al turno y sale de Pendientes', async () => {
    conSesion(CAJERA)
    gn.respuestaPost = { status: 422, body: { message: 'Sin stock' } }
    await correr(req('POST', {}, VENTA))
    conSesion(ADMIN)
    expect((await correr(req('POST', {}, { action: 'resolver', id: ID, como: 'descartar', nota: 'la clienta se llevó la plata' }))).code).toBe(200)
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'descartada', resolucion: { tipo: 'descartada', por: 'bruno' } })
    const t = await correr(req('GET', { action: 'turno' }))
    expect((t.body?.turno as { resumen: { efectivo: Fila } }).resumen.efectivo).toMatchObject({ cobrado: 0 })
    const p = await correr(req('GET', { action: 'pendientes' }))
    expect(p.body?.ventas).toEqual([])
  })

  it('🔑 B3: un admin confirma a mano la transferencia con el comprobante ⇒ sale a GN; la cajera ⛔', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    expect((await correr(req('POST', {}, { action: 'confirmar-transferencia', id: ID, comprobante: '123456789' }))).code).toBe(403)
    conSesion(ADMIN)
    expect((await correr(req('POST', {}, { action: 'confirmar-transferencia', id: ID, comprobante: 'x' }))).code).toBe(400)
    const r = await correr(req('POST', {}, { action: 'confirmar-transferencia', id: ID, comprobante: 'op 123456789' }))
    expect(r.code).toBe(200)
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'en_gn', mp_cruce: 'admin', confirmacion: { por: 'bruno', comprobante: 'op 123456789' } })
    expect(gn.posts).toHaveLength(1)
    // Otra vez ⇒ 409, ⛔ se manda dos veces.
    expect((await correr(req('POST', {}, { action: 'confirmar-transferencia', id: ID, comprobante: 'op 123456789' }))).code).toBe(409)
    expect(gn.posts).toHaveLength(1)
  })

  it('robustez: una venta VIEJA esperando el mismo monto ⛔ traba el cruce automático', async () => {
    conSesion(CAJERA)
    base.ventas.set('vieja', { id: 'vieja', store: 'zattia', estado: 'esperando_pago', espera_monto: 22900, creada_en: new Date(Date.now() - 3 * 86400_000).toISOString() })
    await correr(req('POST', {}, TRANSF))
    base.mpPagos = [pagoMP(77, 22900)]
    const r = await correr(req('POST', {}, { action: 'cruzar', id: ID }))
    expect(r.body?.cruce).toMatchObject({ estado: 'llego', por: 'solo' })
  })

  it('robustez: el SKU con guiones se encuentra tal cual', async () => {
    conSesion(CAJERA)
    base.inventario = [{ product_id: 7, product_name: 'TOP', size_id: 8, size_name: 'S', sku: 'RVE-0047-NG', barcode: '779', available_quantity: 1, store_name: 'Local' }]
    const r = await correr(req('GET', { action: 'producto', codigo: 'RVE-0047-NG' }))
    expect(r.code).toBe(200)
    expect((r.body?.variante as Fila).sku).toBe('RVE-0047-NG')
  })

  it('robustez: dos admins con las promos ⇒ el segundo, con la versión vieja, 409', async () => {
    conSesion(ADMIN)
    const c = await correr(req('GET', { action: 'config' }))
    const v0 = (c.body?.versiones as Fila).promos
    const promo = { id: 'p1', nombre: '3x2', tipo: 'nxm', lleva: 3, paga: 2, alcance: { tipo: 'todo' }, desde: '2026-01-01', hasta: null, activa: true }
    expect((await correr(req('POST', {}, { action: 'promos', promos: [promo], version: v0 }))).code).toBe(200)
    const r = await correr(req('POST', {}, { action: 'promos', promos: [], version: v0 }))
    expect(r.code).toBe(409)
    expect(((base.config as { reglas: { promos: Fila[] } }).reglas.promos)).toHaveLength(1)
  })
})

describe('caja · la feria es la de Liquidación (Bruno, 11-oct)', () => {
  const ADMIN = { name: 'bruno', admin: true, cuenta: null, acceso: {}, funcion: [] }
  it('🔑 un producto con el precio de la campaña de feria APLICADO va a precio final; uno descartado ⛔', async () => {
    base.liqItems = [
      { liq_id: 'feria', store: 'zattia', pid: '7', estado: 'aplicado', datos: { aplicacion: { precioEscrito: 4990, aplicadoEn: 1 } } },
      { liq_id: 'feria', store: 'zattia', pid: '8', estado: 'descartado' },
      { liq_id: 'otra', store: 'zattia', pid: '9', estado: 'aplicado' },
    ]
    conSesion(CAJERA)
    expect((await correr(req('POST', {}, { action: 'bajadas', feriaCampanias: ['feria'] }))).code).toBe(403)
    conSesion(ADMIN)
    const g = await correr(req('POST', {}, { action: 'bajadas', feriaCampanias: ['feria'] }))
    expect(g.code).toBe(200)
    expect((g.body?.reglas as Fila).feriaIdsCampania).toEqual([7])
    // 13-oct: el precio de la campaña viaja con la feria (manda sobre el de Tienda Nube).
    expect((g.body?.reglas as Fila).feriaPrecios).toEqual({ 7: 4990 })
    // Lo derivado ⛔ se guarda: se resuelve cada vez.
    expect((base.config as { reglas: Fila }).reglas.feriaIdsCampania).toBeUndefined()
    expect((base.config as { reglas: Fila }).reglas.feriaPrecios).toBeUndefined()
    conSesion(CAJERA)
    // $25.490 de feria en efectivo ⇒ a la de feria, sin el 15 %: $25.500 (redondeo). Con la cuenta común, 400.
    expect((await correr(req('POST', {}, VENTA))).code).toBe(400)
    const r = await correr(req('POST', {}, { ...VENTA, pagos: [{ cuenta: 25867 }], total: 25500, pagaCon: null }))
    expect(r.code).toBe(200)
  })
})

describe('caja · el % por campaña (Bruno, 1-nov, Cyber Monday)', () => {
  const ADMIN = { name: 'bruno', admin: true, cuenta: null, acceso: {}, funcion: [] }
  const CYBER = { campania: 'cyber', nombre: 'Cyber', efectivo: 10, transferencia: 10 }
  const cargar = () => {
    base.liqCampanias = [{ id: 'cyber', store: 'zattia' }]
    base.liqItems = [
      { liq_id: 'cyber', store: 'zattia', pid: '7', estado: 'confirmado' },
      { liq_id: 'cyber', store: 'zattia', pid: '8', estado: 'aplicado' },
      { liq_id: 'cyber', store: 'zattia', pid: '9', estado: 'descartado' },
      { liq_id: 'otra', store: 'zattia', pid: '10', estado: 'confirmado' },
    ]
  }
  it('🔑 confirmados y aplicados pagan el %, descartados ⛔; sólo un admin lo carga; lo derivado ⛔ se guarda', async () => {
    cargar()
    conSesion(CAJERA)
    expect((await correr(req('POST', {}, { action: 'bajadas', pctCampanias: [CYBER] }))).code).toBe(403)
    conSesion(ADMIN)
    const g = await correr(req('POST', {}, { action: 'bajadas', pctCampanias: [CYBER] }))
    expect(g.code).toBe(200)
    expect(Object.keys((g.body?.reglas as Fila).pctDePrendas as Fila)).toEqual(['7', '8'])
    const conDebito = await correr(req('POST', {}, { action: 'bajadas', pctCampanias: [{ ...CYBER, debito: 0 }] }))
    expect(((conDebito.body?.reglas as Fila).pctDePrendas as Record<string, Fila>)['7'].debito).toBe(0)
    await correr(req('POST', {}, { action: 'bajadas', pctCampanias: [CYBER] }))
    const guardadas = (base.config as { reglas: Fila }).reglas
    expect(guardadas.pctCampanias).toEqual([CYBER])
    expect(guardadas.pctDePrendas).toBeUndefined()
  })
  it('🔴 una campaña que ⛔ existe o un % sin cargar ⛔ se guardan', async () => {
    conSesion(ADMIN)
    expect((await correr(req('POST', {}, { action: 'bajadas', pctCampanias: [CYBER] }))).code).toBe(404)
    expect((await correr(req('POST', {}, { action: 'bajadas', pctCampanias: [{ campania: 'cyber', nombre: 'x' }] }))).code).toBe(400)
    expect((base.config as { reglas: Fila }).reglas.pctCampanias).toBeUndefined()
  })
  it('🔴 el servidor cobra el 10 % aunque la pantalla crea en el 15 %: 409, y con el total bueno entra a la cuenta normal', async () => {
    cargar()
    conSesion(ADMIN)
    await correr(req('POST', {}, { action: 'bajadas', pctCampanias: [CYBER] }))
    conSesion(CAJERA)
    // Pantalla vieja: $25.490 −15 % = $21.700. El servidor: −10 % = $22.941 ⇒ $22.900.
    const vieja = await correr(req('POST', {}, VENTA))
    expect(vieja.code).toBe(409)
    expect(vieja.body?.total).toBe(22900)
    expect((await correr(req('POST', {}, { ...VENTA, total: 22900, pagaCon: 23000 }))).code).toBe(200)
    expect(base.ventas.get(ID)?.pagos).toEqual([expect.objectContaining({ cuenta: 12921, monto: 22900, porcentaje: 10 })])
  })
  it('🔑 la campaña que manda el precio: sólo sus `aplicado`, y lo derivado ⛔ se guarda', async () => {
    base.liqCampanias = [{ id: 'online', store: 'zattia' }]
    base.liqItems = [
      { liq_id: 'online', store: 'zattia', pid: '7', estado: 'aplicado', datos: { aplicacion: { precioEscrito: 5390, aplicadoEn: 1 } } },
      { liq_id: 'online', store: 'zattia', pid: '8', estado: 'confirmado', datos: { decision: { precioSale: 1 } } },
    ]
    conSesion(ADMIN)
    expect((await correr(req('POST', {}, { action: 'bajadas', precioCampanias: ['nada'] }))).code).toBe(404)
    const g = await correr(req('POST', {}, { action: 'bajadas', precioCampanias: ['online'] }))
    expect(g.code).toBe(200)
    expect((g.body?.reglas as Fila).preciosDeCampania).toEqual({ 7: 5390 })
    const guardadas = (base.config as { reglas: Fila }).reglas
    expect(guardadas.precioCampanias).toEqual(['online'])
    expect(guardadas.preciosDeCampania).toBeUndefined()
    // ⛔ es feria: la venta sigue yendo a la cuenta normal con su %.
    expect((g.body?.reglas as Fila).feriaIdsCampania).toEqual([])
  })
  it('🔑 los precios fijos: sólo un admin, validados, ganan a la campaña y `{}` los saca', async () => {
    base.liqCampanias = [{ id: 'online', store: 'zattia' }]
    base.liqItems = [
      { liq_id: 'online', store: 'zattia', pid: '7', estado: 'aplicado', datos: { aplicacion: { precioEscrito: 5390, aplicadoEn: 1 } } },
      { liq_id: 'online', store: 'zattia', pid: '8', estado: 'aplicado', datos: { aplicacion: { precioEscrito: 100, aplicadoEn: 1 } } },
    ]
    conSesion(CAJERA)
    expect((await correr(req('POST', {}, { action: 'bajadas', preciosFijos: { 7: 3390 } }))).code).toBe(403)
    conSesion(ADMIN)
    expect((await correr(req('POST', {}, { action: 'bajadas', preciosFijos: { 7: 0 } }))).code).toBe(400)
    const g = await correr(req('POST', {}, { action: 'bajadas', precioCampanias: ['online'], preciosFijos: { 7: 3390, 20: 1990 } }))
    expect((g.body?.reglas as Fila).preciosDeCampania).toEqual({ 7: 3390, 8: 100, 20: 1990 })
    expect((base.config as { reglas: Fila }).reglas.preciosDeCampania).toBeUndefined()
    const sin = await correr(req('POST', {}, { action: 'bajadas', preciosFijos: {} }))
    expect((sin.body?.reglas as Fila).preciosDeCampania).toEqual({ 7: 5390, 8: 100 })
  })
  it('🔴 si Liquidación ⛔ se puede leer, LANZA: la Caja ⛔ cobra con el % de la cuenta', async () => {
    const { pctDeCampanias } = await import('@/api/_caja-reglas.js')
    const q: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'in', 'order']) q[m] = () => q
    q.range = async () => ({ data: null, error: { message: 'caída' } })
    await expect(pctDeCampanias({ from: () => q }, 'zattia', [CYBER])).rejects.toThrow(/Liquidación/)
    expect(await pctDeCampanias({ from: () => q }, 'zattia', [])).toEqual({})
  })
})

describe('caja · gift card, el lote (W6, Bruno 11-oct: tarjeta física)', () => {
  const ADMIN = { name: 'bruno', admin: true, cuenta: null, acceso: {}, funcion: [] }
  it('🔴 la cajera ⛔ genera ni descarga: 403 y ⛔ queda nada', async () => {
    conSesion(CAJERA)
    expect((await correr(req('POST', {}, { action: 'gift-lote', cantidad: 10 }))).code).toBe(403)
    expect((await correr(req('GET', { action: 'gift-lotes' }))).code).toBe(403)
    expect((await correr(req('GET', { action: 'gift-lote', lote: 1 }))).code).toBe(403)
    expect(base.giftLotes).toEqual([])
    expect(base.giftCards).toEqual([])
  })
  it('un admin genera N tarjetas INACTIVAS, sin monto, con códigos válidos y distintos; el CSV las trae todas', async () => {
    const { esCodigo } = await import('@/lib/caja/gift.core.js')
    conSesion(ADMIN)
    const r = await correr(req('POST', {}, { action: 'gift-lote', cantidad: 300, nota: '  Imprenta X  ' }))
    expect(r.code).toBe(200)
    expect(base.giftLotes).toEqual([expect.objectContaining({ id: 1, store: 'zattia', cantidad: 300, nota: 'Imprenta X', creado_por: 'bruno' })])
    expect(base.giftCards).toHaveLength(300)
    expect(base.giftCards.every((c) => c.estado === 'inactiva' && c.monto == null && c.saldo == null && c.lote_id === 1 && esCodigo(c.codigo))).toBe(true)
    expect(new Set(base.giftCards.map((c) => c.codigo)).size).toBe(300)
    const l = await correr(req('GET', { action: 'gift-lotes' }))
    expect(l.body).toMatchObject({ lotes: [{ id: 1, cantidad: 300 }] })
    const c = await correr(req('GET', { action: 'gift-lote', lote: '1' }))
    expect(c.code).toBe(200)
    const renglones = String(c.body?.csv).trim().split('\n')
    expect(renglones[0]).toBe('n,codigo,numero')
    expect(renglones.slice(1).map((x) => x.split(',')[1]).sort()).toEqual(base.giftCards.map((x) => String(x.codigo)).sort())
    expect(c.body?.nombre).toBe('gift-cards-zattia-lote-1.csv')
  })
  it('un choque de código se vuelve a sortear; tres seguidos ⇒ 500 y el lote ⛔ queda', async () => {
    conSesion(ADMIN)
    base.giftChoques = 1
    expect((await correr(req('POST', {}, { action: 'gift-lote', cantidad: 5 }))).code).toBe(200)
    expect(base.giftCards).toHaveLength(5)
    base.giftChoques = 3
    expect((await correr(req('POST', {}, { action: 'gift-lote', cantidad: 5 }))).code).toBe(500)
    expect(base.giftLotes).toHaveLength(1)
    expect(base.giftCards).toHaveLength(5)
  })
  it('cantidades fuera de rango ⇒ 400; sin la migración ⇒ 409 que lo dice', async () => {
    conSesion(ADMIN)
    for (const cantidad of [0, -1, 2.5, 2001, 'diez', null]) expect((await correr(req('POST', {}, { action: 'gift-lote', cantidad }))).code).toBe(400)
    expect((await correr(req('GET', { action: 'gift-lote', lote: 'x' }))).code).toBe(400)
    expect((await correr(req('GET', { action: 'gift-lote', lote: 9 }))).code).toBe(404)
    base.giftLotes = null
    const r = await correr(req('POST', {}, { action: 'gift-lote', cantidad: 5 }))
    expect(r.code).toBe(409)
    expect(r.body?.error).toMatch(/migrate-caja-gift-card\.sql/)
  })
})

// ─── La transferencia que ⛔ llega justa (Bruno, 12-oct, segunda tanda del POS) ─────────────────────
describe('caja · cobros sumados, otra cuenta y cambio de forma de pago (12-oct)', () => {
  it('🔑 la tolerancia: llegan $22.850 por una de $22.900 ⇒ sale sola a GN por el TOTAL, con la diferencia', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    base.mpPagos = [pagoMP(5, 22850)]
    const r = await correr(req('POST', {}, { action: 'cruzar', id: ID }))
    expect(r.body?.cruce).toMatchObject({ estado: 'llego', por: 'solo' })
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'en_gn', mp_pago_id: '5', mp_diferencia: -50 })
    expect((gn.posts[0] as { payments: Fila[] }).payments).toEqual([expect.objectContaining({ amount: 22900, account_id: 13015 })])
  })

  it('🔑 «13.300 + 100»: dos pagos que suman el total confirman la venta y quedan TOMADOS', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    base.mpPagos = [pagoMP(1, 22000), pagoMP(2, 900, 120_000)]
    const r = await correr(req('POST', {}, { action: 'cruzar', id: ID, todos: true }))
    expect(r.body?.cruce).toEqual({ estado: 'esperando' })
    expect((r.body?.recientes as Fila[]).map((p) => p.id)).toEqual(['2', '1'])
    const ok = await correr(req('POST', {}, { action: 'confirmar-varios', id: ID, pagos: ['1', '2'] }))
    expect(ok.code).toBe(200)
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'en_gn', mp_cruce: 'varios', mp_pago_id: '1', mp_diferencia: 0 })
    expect((base.ventas.get(ID)!.confirmacion as { cobros: Fila[] }).cobros.map((c) => c.id)).toEqual(['1', '2'])
    expect(base.ventaMp.map((f) => f.mp_pago_id)).toEqual(['1', '2'])
    expect((gn.posts[0] as { payments: Fila[] }).payments).toEqual([expect.objectContaining({ amount: 22900, account_id: 13015 })])
  })

  it('🔴 la suma corta ⇒ 409 diciendo cuánto falta, y ⛔ toma nada', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    base.mpPagos = [pagoMP(1, 22000), pagoMP(2, 500, 120_000)]
    const r = await correr(req('POST', {}, { action: 'confirmar-varios', id: ID, pagos: ['1', '2'] }))
    expect(r.code).toBe(409)
    expect(r.body?.error).toMatch(/Faltan \$400/)
    expect(base.ventaMp).toHaveLength(0)
    expect(base.ventas.get(ID)!.estado).toBe('esperando_pago')
    expect(gn.posts).toHaveLength(0)
  })

  it('🔴 un pago sumado a una venta ⛔ cruza otra venta', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    base.mpPagos = [pagoMP(1, 22000), pagoMP(2, 900, 120_000)]
    await correr(req('POST', {}, { action: 'confirmar-varios', id: ID, pagos: ['1', '2'] }))
    await correr(req('POST', {}, { ...TRANSF, id: ID2, items: [{ ...VENTA.items[0] }] }))
    base.mpPagos = [pagoMP(2, 900, 120_000)]
    base.ventas.get(ID2)!.espera_monto = 900
    const r = await correr(req('POST', {}, { action: 'cruzar', id: ID2 }))
    expect(r.body?.cruce).toEqual({ estado: 'esperando' })
    expect((await correr(req('POST', {}, { action: 'confirmar-varios', id: ID2, pagos: ['2'] }))).code).toBe(409)
  })

  /** La venta guardada hace 11 s: «Comprobante verificado» y «Cambiar cuenta» se habilitan a los 10 s (Bruno 10/13-dic). */
  const pasaron10s = (id = ID) => { base.ventas.get(id)!.creada_en = new Date(Date.now() - 11_000).toISOString() }

  it('🔑 «Cambiar cuenta» (13-dic): Darío ⇒ su cuenta REAL de MP y la de GN CG (20595); PIN, mail en el momento', async () => {
    conSesion(CAJERA)
    process.env.MAILER_URL = 'https://mailer.test'
    process.env.MAILER_TICKET_KEY = 'llave'
    await correr(req('POST', {}, TRANSF))
    // 🔴 antes de los 10 s ⛔ (también el servidor).
    const apurada = await correr(req('POST', {}, { action: 'confirmar-otra-cuenta', id: ID, titular: 'dario', encargada: { persona: 'encargada', pin: '1234' } }))
    expect(apurada.code).toBe(409)
    expect(apurada.body?.error).toMatch(/Esperá/)
    pasaron10s()
    expect((await correr(req('POST', {}, { action: 'confirmar-otra-cuenta', id: ID, titular: 'dario' }))).code).toBe(400)
    expect((await correr(req('POST', {}, { action: 'confirmar-otra-cuenta', id: ID, titular: 'bruno', encargada: { persona: 'encargada', pin: '1234' } }))).code).toBe(400)
    // Banco opcional: sin banco sale igual.
    const r = await correr(req('POST', {}, { action: 'confirmar-otra-cuenta', id: ID, titular: 'dario', nota: 'pagó al alias viejo', encargada: { persona: 'encargada', pin: '1234' } }))
    expect(r.code).toBe(200)
    expect(autorizarPinDeVenta).toHaveBeenCalledWith(expect.anything(), 'encargada', '1234')
    expect((gn.posts[0] as { payments: Fila[] }).payments).toEqual([expect.objectContaining({ amount: 22900, account_id: 20595 })])
    const v = base.ventas.get(ID)!
    expect(v).toMatchObject({ estado: 'en_gn', mp_cruce: 'otra_cuenta' })
    expect((v.pagos as Fila[])[0]).toMatchObject({ cuenta: 20595, cuenta_real: 'real-dario' })
    expect(v.confirmacion).toMatchObject({ titular: 'Darío Arévalo', cuenta_real: 'real-dario', autoriza: 'encargada', nota: 'pagó al alias viejo', por: 'cajera', mail: { a: ['brunoarevalo@arebensrl.com', 'darioarevalo@arebensrl.com'] } })
    const aviso = mailer.posts.find((p) => p.url.endsWith('/api/externo/aviso'))!
    expect(aviso.body).toMatchObject({ para: ['brunoarevalo@arebensrl.com', 'darioarevalo@arebensrl.com'], asunto: expect.stringMatching(/Cambiar cuenta/) })
    expect(String(aviso.body.texto)).toMatch(/Cuenta: Darío Arévalo/)
    expect(String(aviso.body.texto)).toMatch(/Nota: pagó al alias viejo/)
  })

  it('«Cambiar cuenta»: Terceros ⇒ la cuenta real «Terceros», la de GN igual; sin Mailer sale igual y queda anotado', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    pasaron10s()
    const r = await correr(req('POST', {}, { action: 'confirmar-otra-cuenta', id: ID, titular: 'terceros', banco: 'Santander', encargada: { persona: 'encargada', pin: '1234' } }))
    expect(r.code).toBe(200)
    expect((gn.posts[0] as { payments: Fila[] }).payments).toEqual([expect.objectContaining({ account_id: 13015 })])
    expect((base.ventas.get(ID)!.pagos as Fila[])[0]).toMatchObject({ cuenta: 13015, cuenta_real: 'real-terceros' })
    expect(base.ventas.get(ID)!.confirmacion).toMatchObject({ titular: 'Terceros', banco: 'Santander', mail: { error: expect.any(String) } })
  })

  it('🔴 «Cambiar cuenta» sin la cuenta «Terceros» en Areben Gestión ⇒ 409 y la venta sigue esperando; PIN mal ⇒ ⛔ sale', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    pasaron10s()
    cuentasRealesDeCaja.mockResolvedValueOnce({ cuentas: [{ id: 'real-dario', titular: 'dario', nombre: 'Caja de Ahorro', banco: 'Mercado Pago', activa: true }] })
    const sin = await correr(req('POST', {}, { action: 'confirmar-otra-cuenta', id: ID, titular: 'terceros', encargada: { persona: 'encargada', pin: '1234' } }))
    expect(sin.code).toBe(409)
    expect(sin.body?.error).toMatch(/Todavía no disponible/)
    autorizarPinDeVenta.mockResolvedValueOnce({ status: 403, error: 'PIN incorrecto' })
    expect((await correr(req('POST', {}, { action: 'confirmar-otra-cuenta', id: ID, titular: 'dario', encargada: { persona: 'encargada', pin: '0000' } }))).code).toBe(403)
    expect(base.ventas.get(ID)!.estado).toBe('esperando_pago')
    expect(gn.posts).toHaveLength(0)
  })

  it('🔴 tanda del 769 (Bruno, 3-dic): «otra cuenta» con el pago del monto SÍ en MP ⇒ 409, ⛔ lo deja suelto', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    pasaron10s()
    // Un pago del monto que el cruce ofrece para elegir (hay otro igual): la cajera tocó «otra cuenta» igual (#32343).
    base.mpPagos = [pagoMP(1, 22900, -10_000), pagoMP(2, 22900, 30_000)]
    const r = await correr(req('POST', {}, { action: 'confirmar-otra-cuenta', id: ID, titular: 'dario', banco: 'Brubank', encargada: { persona: 'encargada', pin: '1234' } }))
    expect(r.code).toBe(409)
    expect(r.body).toMatchObject({ yaEntro: true, error: expect.stringMatching(/entró en Mercado Pago/) })
    expect(base.ventas.get(ID)!.estado).toBe('esperando_pago')
    expect(gn.posts).toHaveLength(0)
  })

  it('🔑 ítem 769: con el PIN de la encargada la venta sale con la cuenta de siempre, `pin`, y ATA el único pago del monto', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    base.mpPagos = [pagoMP(7, 22850, -400_000)] // 6,7 min antes: el cruce ⛔ lo toma solo
    expect((await correr(req('POST', {}, { action: 'cruzar', id: ID }))).body?.cruce).toMatchObject({ estado: 'elegir' })
    expect((await correr(req('POST', {}, { action: 'confirmar-con-pin', id: ID, encargada: { persona: 'encargada', pin: '1234' }, motivo: '' }))).code).toBe(400)
    const r = await correr(req('POST', {}, { action: 'confirmar-con-pin', id: ID, encargada: { persona: 'encargada', pin: '1234' }, motivo: 'El sistema no la vio', operacion: '123' }))
    expect(r.code).toBe(200)
    expect(autorizarPinDeVenta).toHaveBeenCalledWith(expect.anything(), 'encargada', '1234')
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'en_gn', mp_cruce: 'pin', mp_pago_id: '7', mp_diferencia: -50 })
    expect(base.ventas.get(ID)!.confirmacion).toMatchObject({ por: 'cajera', autoriza: 'encargada', motivo: 'El sistema no la vio', operacion: '123', atado: { id: '7' } })
    expect((gn.posts[0] as { payments: Fila[] }).payments).toEqual([expect.objectContaining({ amount: 22900, account_id: 13015 })])
  })

  it('ítem 769: monto erróneo ⇒ ata el pago que eligió la cajera; sin pago en MP ⇒ sale igual, sin atar', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    base.mpPagos = [pagoMP(8, 20000, 30_000)]
    const r = await correr(req('POST', {}, { action: 'confirmar-con-pin', id: ID, encargada: { persona: 'encargada', pin: '1234' }, motivo: 'Monto erróneo', pago: '8' }))
    expect(r.code).toBe(200)
    expect(base.ventas.get(ID)).toMatchObject({ mp_cruce: 'pin', mp_pago_id: '8', mp_diferencia: -2900 })
    await correr(req('POST', {}, { ...TRANSF, id: ID2 }))
    base.mpPagos = []
    expect((await correr(req('POST', {}, { action: 'confirmar-con-pin', id: ID2, encargada: { persona: 'encargada', pin: '1234' }, motivo: 'Transferencia mal hecha' }))).code).toBe(200)
    expect(base.ventas.get(ID2)).toMatchObject({ mp_cruce: 'pin' })
    expect(base.ventas.get(ID2)!.mp_pago_id ?? null).toBeNull()
  })

  it('🔴 ítem 769: PIN incorrecto ⇒ ⛔ sale; dos pagos del monto ⇒ que elija, y el PIN ⛔ se gasta', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    autorizarPinDeVenta.mockResolvedValueOnce({ status: 403, error: 'PIN incorrecto' })
    const mal = await correr(req('POST', {}, { action: 'confirmar-con-pin', id: ID, encargada: { persona: 'encargada', pin: '0000' }, motivo: 'Otro motivo' }))
    expect(mal.code).toBe(403)
    expect(base.ventas.get(ID)!.estado).toBe('esperando_pago')
    autorizarPinDeVenta.mockClear()
    base.mpPagos = [pagoMP(1, 22900, -10_000), pagoMP(2, 22900, 30_000)]
    const dos = await correr(req('POST', {}, { action: 'confirmar-con-pin', id: ID, encargada: { persona: 'encargada', pin: '1234' }, motivo: 'Otro motivo' }))
    expect(dos.code).toBe(409)
    expect(autorizarPinDeVenta).not.toHaveBeenCalled()
    expect(gn.posts).toHaveLength(0)
  })

  it('🔑 cada intento de cruce queda en la venta (`mp_intentos`), sin repetir lo mismo cada 5 s', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    base.mpPagos = [pagoMP(1, 5000)]
    await correr(req('POST', {}, { action: 'cruzar', id: ID }))
    await correr(req('POST', {}, { action: 'cruzar', id: ID }))
    expect(base.ventas.get(ID)!.mp_intentos).toEqual([expect.objectContaining({ leidos: 1, delMonto: [], estado: 'esperando' })])
    base.mpPagos = [pagoMP(1, 5000), pagoMP(2, 22900, 11_000)]
    await correr(req('POST', {}, { action: 'cruzar', id: ID }))
    const l = base.ventas.get(ID)!.mp_intentos as Fila[]
    expect(l).toHaveLength(2)
    expect(l[1]).toMatchObject({ leidos: 2, delMonto: [{ id: '2', monto: 22900 }], estado: 'llego', por: 'solo', pago: '2' })
  })

  it('🔑 «Comprobante verificado» (Bruno, 4-dic): sale YA sin el pago, y el cron lo ATA cuando aparece en MP', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    // 🔴 Ventana nueva (Bruno 10/13-dic): antes de los 10 s ⛔, y sin la encargada ⛔.
    expect((await correr(req('POST', {}, { action: 'confirmar-comprobante', id: ID, operacion: '555', encargada: { persona: 'encargada', pin: '1234' } }))).code).toBe(409)
    pasaron10s()
    expect((await correr(req('POST', {}, { action: 'confirmar-comprobante', id: ID, operacion: '555' }))).code).toBe(400)
    // MP todavía ⛔ lo muestra (la demora del 4-dic): la venta sale igual, con la cuenta de siempre.
    const r = await correr(req('POST', {}, { action: 'confirmar-comprobante', id: ID, operacion: '555', nota: 'lo vi', encargada: { persona: 'encargada', pin: '1234' } }))
    expect(r.code).toBe(200)
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'en_gn', mp_cruce: 'comprobante' })
    expect(base.ventas.get(ID)!.mp_pago_id ?? null).toBeNull()
    expect(base.ventas.get(ID)!.confirmacion).toMatchObject({ por: 'cajera', operacion: '555', autoriza: 'encargada', nota: 'lo vi' })
    expect((gn.posts[0] as { payments: Fila[] }).payments).toEqual([expect.objectContaining({ amount: 22900, account_id: 13015 })])
    // Aparece el pago (5 s después de la venta): una venta NUEVA del mismo monto ⛔ se lo lleva sola…
    base.mpPagos = [pagoMP(9, 22900, 5_000)]
    await correr(req('POST', {}, { ...TRANSF, id: ID2 }))
    expect((await correr(req('POST', {}, { action: 'cruzar', id: ID2 }))).body?.cruce).toMatchObject({ estado: 'elegir' })
    // …y el cron lo ata a la del comprobante.
    process.env.CRON_SECRET = 'cron'
    const { default: atar } = await import('../api/_caja-atar.js')
    const res = resFalso()
    await (atar as (q: unknown, s: unknown) => Promise<void>)({ method: 'GET', headers: { authorization: 'Bearer cron' }, query: { tarea: 'atar' } }, res)
    expect((res.body as { marcas: Record<string, Fila> }).marcas.zattia).toMatchObject({ pendientes: 1, atadas: 1, avisadas: 0 })
    expect(base.ventas.get(ID)).toMatchObject({ mp_cruce: 'comprobante', mp_pago_id: '9' })
    expect(base.ventas.get(ID)!.confirmacion).toMatchObject({ operacion: '555', atado: { id: '9', monto: 22900 } })
    expect(base.ventas.get(ID2)!.mp_pago_id ?? null).toBeNull()
  })

  it('«Comprobante verificado»: si el pago YA está lo ata en el momento; con dos del monto, que elija', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    pasaron10s()
    base.mpPagos = [pagoMP(1, 22900, -10_000), pagoMP(2, 22900, 30_000)]
    const dos = await correr(req('POST', {}, { action: 'confirmar-comprobante', id: ID, encargada: { persona: 'encargada', pin: '1234' } }))
    expect(dos.code).toBe(409)
    expect(dos.body).toMatchObject({ yaEntro: true })
    expect(base.ventas.get(ID)!.estado).toBe('esperando_pago')
    base.mpPagos = [pagoMP(2, 22900, 30_000)]
    expect((await correr(req('POST', {}, { action: 'confirmar-comprobante', id: ID, encargada: { persona: 'encargada', pin: '1234' } }))).code).toBe(200)
    expect(base.ventas.get(ID)).toMatchObject({ mp_cruce: 'comprobante', mp_pago_id: '2' })
  })

  it('🔑 «Comprobante verificado» con el pago que ELIGIÓ la cajera (era «Autoriza la encargada» + «Es éste»): se ata aunque ⛔ sea del monto', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    pasaron10s()
    base.mpPagos = [pagoMP(8, 20000, 30_000)]
    const r = await correr(req('POST', {}, { action: 'confirmar-comprobante', id: ID, pago: '8', encargada: { persona: 'encargada', pin: '1234' } }))
    expect(r.code).toBe(200)
    expect(base.ventas.get(ID)).toMatchObject({ mp_cruce: 'comprobante', mp_pago_id: '8', mp_diferencia: -2900 })
    expect(base.ventas.get(ID)!.confirmacion).toMatchObject({ autoriza: 'encargada', atado: { id: '8', monto: 20000 } })
  })

  it('🔴 comprobante sin pago en una hora ⇒ mail a Dirección UNA vez, y se sigue buscando', async () => {
    conSesion(CAJERA)
    process.env.MAILER_URL = 'https://mailer.test'
    process.env.MAILER_TICKET_KEY = 'llave'
    process.env.CRON_SECRET = 'cron'
    await correr(req('POST', {}, TRANSF))
    pasaron10s()
    await correr(req('POST', {}, { action: 'confirmar-comprobante', id: ID, encargada: { persona: 'encargada', pin: '1234' } }))
    // El mail EN EL MOMENTO (Bruno 10-dic) sale al cobrar; el de la hora es otro.
    expect(mailer.posts.filter((p) => p.url.endsWith('/api/externo/aviso')).map((p) => String(p.body.asunto))).toEqual([expect.stringMatching(/Comprobante verificado/)])
    mailer.posts.length = 0
    const v = base.ventas.get(ID)!
    v.creada_en = new Date(Date.now() - 61 * 60_000).toISOString()
    const { default: atar } = await import('../api/_caja-atar.js')
    const correrCron = async () => { const res = resFalso(); await (atar as (q: unknown, s: unknown) => Promise<void>)({ method: 'GET', headers: { authorization: 'Bearer cron' }, query: { tarea: 'atar' } }, res); return res }
    const sinLlave = resFalso()
    await (atar as (q: unknown, s: unknown) => Promise<void>)({ method: 'GET', headers: {}, query: { tarea: 'atar' } }, sinLlave)
    expect(sinLlave.code).toBe(401)
    expect(((await correrCron()).body as { marcas: Record<string, Fila> }).marcas.zattia).toMatchObject({ avisadas: 1 })
    await correrCron()
    const avisos = mailer.posts.filter((p) => p.url.endsWith('/api/externo/aviso'))
    expect(avisos).toHaveLength(1)
    expect(avisos[0].body).toMatchObject({ para: ['brunoarevalo@arebensrl.com', 'darioarevalo@arebensrl.com'], asunto: expect.stringMatching(/no apareció en Mercado Pago/) })
    expect(base.ventas.get(ID)!.confirmacion).toMatchObject({ aviso: { a: expect.any(Array) } })
    // Aparece tarde: igual se ata.
    base.mpPagos = [pagoMP(4, 22900, -60 * 60_000)]
    await correrCron()
    expect(base.ventas.get(ID)).toMatchObject({ mp_pago_id: '4' })
  })

  it('cambiar forma de pago: cancela con motivo «cambio_pago»', async () => {
    conSesion(CAJERA)
    await correr(req('POST', {}, TRANSF))
    const r = await correr(req('POST', {}, { action: 'cancelar', id: ID, motivo: 'cambio_pago' }))
    expect(r.code).toBe(200)
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'cancelada', cancelada_motivo: 'cambio_pago' })
  })
})

/**
 * V4 (Bruno, 12-oct): BDI en la Caja. Es OTRA empresa en GN ⇒ su modo Local, su token y sus cuentas; y
 * ⛔ verifica la transferencia en Mercado Pago ⇒ la venta va directo a GN. Oráculo: el cuerpo que viajó a
 * GN y con qué token, contra los ids leídos de su `GET /ventas/referencias` el 12-oct.
 */
describe('caja · BDI (V4)', () => {
  const CAJERA_BDI = { name: 'cajera', admin: false, cuenta: null, acceso: { bdi: { caja: true } }, funcion: [] }
  const ID_BDI = '7a1c2b9e-6a4d-4c1e-9b7a-2d5e8f0a1b3d'
  beforeEach(() => {
    process.env.SUPABASE_SERVICE_KEY = 'k-bdi'
    process.env.GN_TOKEN_VENTAS_BDI = 'tok-ventas-bdi'
    process.env.GN_TOKEN = 'tok-bdi'
    base.config = null
    base.turnos = [{ id: TURNO_ID, store: 'bdi', fondo: 0, abierto_en: '2026-10-04T12:00:00.000Z', cerrado_en: null, abierto_por: 'cajera', abierto_por_usuario: 'cajera' }]
  })
  afterEach(() => { delete process.env.GN_TOKEN_VENTAS_BDI; delete process.env.GN_TOKEN; delete process.env.SUPABASE_SERVICE_KEY })

  it('la config nace con las formas de pago de BDI: SUS cuentas; sin cuenta de MP, la transferencia va a la CG', async () => {
    conSesion(CAJERA_BDI)
    const r = await correr(req('GET', { action: 'config', store: 'bdi' }))
    expect(r.code).toBe(200)
    const reglas = r.body!.reglas as { medios: { efectivo: { normal: number } }; transferenciaA: number; verificarTransferencia: boolean }
    expect(reglas.medios.efectivo.normal).toBe(14685)
    expect(reglas.verificarTransferencia).toBe(true)
    expect(reglas.transferenciaA).toBe(20597)
    expect(r.body!.marca).toEqual({ store: 'bdi', nombre: 'BDI', tienda: 'bdiaccesorios.com.ar' })
  })

  it('🔑 efectivo: la venta sale al modo Local de BDI (18393, Consumidor Final 158744) con el token de BDI', async () => {
    conSesion(CAJERA_BDI)
    const r = await correr(req('POST', { store: 'bdi' }, { ...VENTA, id: ID_BDI, pagos: [{ cuenta: 14685 }] }))
    expect(r.code).toBe(200)
    expect(gn.posts[0]).toMatchObject({ store_id: 18393, client_id: 158744, channel_id: 3, sale_state_id: 6 })
    expect((gn.posts[0].payments as Fila[])[0]).toMatchObject({ account_id: 14685, amount: 21700 })
    expect(gn.authPosts[0]).toBe('Bearer tok-ventas-bdi')
    expect(base.ventas.get(ID_BDI)).toMatchObject({ store: 'bdi', estado: 'en_gn' })
  })

  it('🔑 transferencia SIN cuenta de MP: espera igual, y la cajera la confirma («Transferencia confirmada»)', async () => {
    conSesion(CAJERA_BDI)
    // $25.490 − 10 % = $22.941 ⇒ $22.900.
    const r = await correr(req('POST', { store: 'bdi' }, { ...VENTA, id: ID_BDI, pagos: [{ cuenta: 20597 }], total: 22900, pagaCon: null }))
    expect(r.code).toBe(200)
    expect(base.ventas.get(ID_BDI)).toMatchObject({ estado: 'esperando_pago', espera_monto: 22900 })
    expect(gn.posts).toHaveLength(0)
    const c = await correr(req('POST', { store: 'bdi' }, { action: 'cruzar', id: ID_BDI }))
    expect((c.body!.cruce as { estado: string }).estado).toBe('sin_cuenta')
    const ok = await correr(req('POST', { store: 'bdi' }, { action: 'confirmar-transferencia', id: ID_BDI, comprobante: '' }))
    expect(ok.code).toBe(200)
    expect(base.ventas.get(ID_BDI)).toMatchObject({ estado: 'en_gn', mp_cruce: 'cajera', confirmacion: expect.objectContaining({ sinCuentaMp: true }) })
    expect((gn.posts[0].payments as Fila[])[0]).toMatchObject({ account_id: 20597 })
    expect(mp.busquedas).toBe(0)
  })

  it('🔴 con cuenta de MP conectada, la cajera ⛔ confirma a mano: la confirma el cruce', async () => {
    conSesion(CAJERA)
    base.turnos = [{ id: TURNO_ID, store: 'zattia', fondo: 0, abierto_en: '2026-10-04T12:00:00.000Z', cerrado_en: null, abierto_por: 'cajera', abierto_por_usuario: 'cajera' }]
    base.config = { store: 'zattia', reglas: { ...REGLAS_INICIALES, transferenciaPorMp: { [CUENTA_MP]: 13015 } }, politica_cambio: null }
    await correr(req('POST', {}, { ...VENTA, pagos: [{ cuenta: 13015 }], total: 22900, pagaCon: null }))
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'esperando_pago' })
    const r = await correr(req('POST', {}, { action: 'confirmar-transferencia', id: ID, comprobante: '1234' }))
    expect(r.code).toBe(403)
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'esperando_pago' })
  })

  it('sin cuenta de MP, otra cuenta (⛔ la de la caja abierta) ⛔ confirma', async () => {
    conSesion({ ...CAJERA_BDI, name: 'otra' })
    base.ventas.set(ID_BDI, { id: ID_BDI, store: 'bdi', estado: 'esperando_pago', espera_monto: 22900, total: 22900, pagos: [], renglones: [], creada_en: new Date().toISOString() })
    const r = await correr(req('POST', { store: 'bdi' }, { action: 'confirmar-transferencia', id: ID_BDI }))
    expect(r.code).toBe(403)
    expect(base.ventas.get(ID_BDI)).toMatchObject({ estado: 'esperando_pago' })
  })

  it('una cuenta de Zattia en la Caja de BDI ⇒ 400 y ⛔ sale nada', async () => {
    conSesion(CAJERA_BDI)
    const r = await correr(req('POST', { store: 'bdi' }, { ...VENTA, id: ID_BDI, pagos: [{ cuenta: 12921 }] }))
    expect(r.code).toBe(400)
    expect(gn.posts).toHaveLength(0)
  })

  it('el stock vivo se lee con el token de LECTURA de BDI y de SUS depósitos', async () => {
    conSesion(CAJERA_BDI)
    base.inventario = [
      { product_id: 7, size_id: 8, product_name: 'FUNDA', size_name: 'U', sku: 'F-1', barcode: '779', available_quantity: 2, store_name: 'Local' },
      { product_id: 7, size_id: 8, product_name: 'FUNDA', size_name: 'U', sku: 'F-1', barcode: '779', available_quantity: 900, store_name: 'Deposito Mayorista' },
    ]
    const r = await correr(req('GET', { action: 'producto', codigo: '779', store: 'bdi' }))
    expect(r.code).toBe(200)
    expect(gn.authInventario[0]).toBe('Bearer tok-bdi')
  })
})

// 🧾 El ARQUEO DE CAJA (Bruno, 30-oct): el sobre de una caja cerrada llegó bien o con diferencia. Sólo admin.
describe('caja · arqueo del sobre', () => {
  const ADMIN_ = { name: 'admin', admin: true, cuenta: null, acceso: {}, funcion: [] }
  const CERRADA = '22222222-2222-4333-8444-555555555555'
  beforeEach(() => {
    // Una cerrada con $60.000 contados sobre $50.000 de fondo y sin billetes ⇒ el sobre trae $10.000.
    base.turnos.push({ id: CERRADA, store: 'zattia', numero: 142, arqueo: null, fondo: 50000, contado: 60000, esperado: 60000,
      abierto_en: '2026-10-29T12:00:00.000Z', cerrado_en: '2026-10-29T22:00:00.000Z', abierto_por: 'cajera', cerrado_por: 'cajera' })
  })
  const turnoDe = (id: string) => base.turnos.find((t) => t.id === id)!

  it('una cajera ⇒ 403 y el sobre queda sin recibir', async () => {
    conSesion(CAJERA)
    const r = await correr(req('POST', {}, { action: 'arqueo', id: CERRADA, contado: 10000 }))
    expect(r.code).toBe(403)
    expect(turnoDe(CERRADA).arqueo).toBeNull()
  })
  it('la caja ABIERTA ⇒ 409: el sobre sale al cerrarla', async () => {
    conSesion(ADMIN_)
    const r = await correr(req('POST', {}, { action: 'arqueo', id: TURNO_ID, contado: 0 }))
    expect(r.code).toBe(409)
    expect(String(r.body?.error)).toMatch(/abierta/)
    expect(turnoDe(TURNO_ID).arqueo).toBeUndefined()
  })
  it('llegó bien ⇒ Lista, con quién; ⛔ toca el cierre; la segunda vez ⇒ 409 salvo «corregir»', async () => {
    conSesion(ADMIN_)
    const r = await correr(req('POST', {}, { action: 'arqueo', id: CERRADA, contado: 10000 }))
    expect(r.code).toBe(200)
    expect(turnoDe(CERRADA).arqueo).toMatchObject({ estado: 'bien', esperado: 10000, contado: 10000, diferencia: 0, por: 'admin' })
    expect(turnoDe(CERRADA)).toMatchObject({ contado: 60000, esperado: 60000 })
    const otra = await correr(req('POST', {}, { action: 'arqueo', id: CERRADA, contado: 9000, nota: 'x' }))
    expect(otra.code).toBe(409)
    expect((turnoDe(CERRADA).arqueo as Fila).contado).toBe(10000)
    const corr = await correr(req('POST', {}, { action: 'arqueo', id: CERRADA, contado: 9000, nota: 'faltaban $1.000', corregir: true }))
    expect(corr.code).toBe(200)
    expect(turnoDe(CERRADA).arqueo).toMatchObject({ estado: 'diferencia', diferencia: -1000, nota: 'faltaban $1.000', anterior: { estado: 'bien' } })
  })
  it('billete por billete: lo esperado de cada uno lo rearma el SERVIDOR; mismo total con otros billetes ⇒ diferencia', async () => {
    // Fondo $5.000 y 3×20.000 + 5×1.000 contados ⇒ el fondo se arma con los de 1.000 y el sobre trae 3×20.000.
    const CON = '33333333-3333-4333-8444-555555555555'
    base.turnos.push({ id: CON, store: 'zattia', numero: 143, arqueo: null, fondo: 5000, contado: 65000, esperado: 65000, conteos: { cierre: { billetes: { 20000: 3, 1000: 5 } } },
      abierto_en: '2026-10-29T12:00:00.000Z', cerrado_en: '2026-10-29T22:00:00.000Z', abierto_por: 'cajera', cerrado_por: 'cajera' })
    conSesion(ADMIN_)
    const g = await correr(req('GET', { action: 'arqueo', codigo: 'Z-0143' }))
    expect(g.body).toMatchObject({ sobre: 60000, billetes: [{ valor: 20000, esperado: 3 }] })
    // Seis de 10.000 = $ 60.000, pero ⛔ son los billetes esperados ⇒ pide nota.
    const sinNota = await correr(req('POST', {}, { action: 'arqueo', id: CON, verificados: { 20000: 0, 10000: 6 } }))
    expect(sinNota.code).toBe(400)
    const bien = await correr(req('POST', {}, { action: 'arqueo', id: CON, verificados: { 20000: 3 }, contado: 1 }))
    expect(bien.code).toBe(200)
    expect(turnoDe(CON).arqueo).toMatchObject({ estado: 'bien', contado: 60000, diferencia: 0, billetes: { 20000: 3 }, esperados: { 20000: 3 } })
    const raro = await correr(req('POST', {}, { action: 'arqueo', id: CON, verificados: { 20000: 2.5 }, corregir: true }))
    expect(raro.code).toBe(400)
    expect(turnoDe(CON).arqueo).toMatchObject({ estado: 'bien' })
  })
  it('con diferencia y sin nota ⇒ 400', async () => {
    conSesion(ADMIN_)
    const r = await correr(req('POST', {}, { action: 'arqueo', id: CERRADA, contado: 9500 }))
    expect(r.code).toBe(400)
    expect(turnoDe(CERRADA).arqueo).toBeNull()
  })
  it('por el código del sobre: la caja y lo que tiene que traer; el de BDI ⛔ abre una de Zattia', async () => {
    conSesion(CAJERA)
    const r = await correr(req('GET', { action: 'arqueo', codigo: 'z-0142' }))
    expect(r.code).toBe(200)
    expect(r.body).toMatchObject({ turno: { id: CERRADA }, sobre: 10000 })
    expect((await correr(req('GET', { action: 'arqueo', codigo: 'B-0142' }))).code).toBe(400)
    expect((await correr(req('GET', { action: 'arqueo', codigo: 'Z-0999' }))).code).toBe(404)
  })
  it('sin la migración: la lista sale igual y AVISA; el arqueo ⇒ 409; la caja cierra igual', async () => {
    base.sinArqueo = true
    conSesion(ADMIN_)
    const l = await correr(req('GET', { action: 'turnos', desde: '2026-10-01', hasta: '2026-10-31' }))
    expect(l.code).toBe(200)
    expect((l.body?.turnos as Fila[]).length).toBeGreaterThan(0)
    expect(l.body?.arqueo).toMatchObject({ disponible: false })
    expect((await correr(req('POST', {}, { action: 'arqueo', id: CERRADA, contado: 10000 }))).code).toBe(409)
    conSesion(CAJERA)
    const c = await correr(req('POST', {}, { action: 'cerrar-turno', id: TURNO_ID, contado: 50000 }))
    expect(c.code).toBe(200)
    expect(turnoDe(TURNO_ID).cerrado_en).toBeTruthy()
  })
  it('con la migración: la lista trae el número y el cierre devuelve el número para el ticket', async () => {
    conSesion(ADMIN_)
    const l = await correr(req('GET', { action: 'turnos', desde: '2026-10-01', hasta: '2026-10-31' }))
    expect(l.body?.arqueo).toMatchObject({ disponible: true })
    expect((l.body?.turnos as Fila[]).find((t) => t.id === CERRADA)).toMatchObject({ numero: 142, arqueo: null })
    turnoDe(TURNO_ID).numero = 143
    conSesion(CAJERA)
    const c = await correr(req('POST', {}, { action: 'cerrar-turno', id: TURNO_ID, contado: 50000 }))
    expect(c.code).toBe(200)
    expect((c.body?.turno as Fila).numero).toBe(143)
  })
})

// La CAJA CHICA (Bruno 30-oct, erp-stunned.md §7): un gasto es una SALIDA con categoría; lo cargan Local y Administración
// (`cargar-gasto`) y cada uno ve SÓLO lo suyo — lo corta el servidor.
describe('caja · cargar un gasto (caja chica)', () => {
  // La del local abrió la caja (`abierto_por_usuario: 'cajera'`) y tiene el rol Local en Areben Gestión.
  const LOCAL = { name: 'cajera', admin: false, cuenta: null, acceso: { zattia: { caja: true, erp: true } }, funcion: ['local'] }
  const OFICINA = { name: 'lorena', admin: false, cuenta: null, acceso: { zattia: { caja: true, erp: true } }, funcion: ['administracion'] }
  const ADMIN_ = { name: 'bruno', admin: true, cuenta: null, acceso: {}, funcion: [] }
  const gasto = (x: Fila = {}) => ({ action: 'salida', monto: 4500, categoria: 'limpieza', motivo: 'lavandina y trapos', ...x })

  it('el local carga: queda la salida con su categoría y resta del esperado', async () => {
    conSesion(LOCAL)
    const r = await correr(req('POST', {}, gasto()))
    expect(r.code).toBe(200)
    expect(base.movs).toEqual([expect.objectContaining({ tipo: 'salida', monto: 4500, categoria: 'limpieza', motivo: 'Gasto · Limpieza: lavandina y trapos', usuario_cuenta: 'cajera' })])
    const t = await correr(req('GET', { action: 'turno' }))
    expect((t.body?.turno as { resumen: { efectivo: Fila } }).resumen.efectivo).toMatchObject({ salidas: 4500, esperado: 45500 })
  })

  it('🔴 sin `cargar-gasto` (cajera sin rol de Areben Gestión) ⇒ 403 y ⛔ se guarda; su salida común sigue andando', async () => {
    conSesion(CAJERA)
    expect((await correr(req('POST', {}, gasto()))).code).toBe(403)
    expect(base.movs).toHaveLength(0)
    expect((await correr(req('GET', { action: 'mis-gastos' }))).code).toBe(403)
    expect((await correr(req('POST', {}, { action: 'salida', monto: 500, motivo: 'bolsas' }))).code).toBe(200)
    expect(base.movs[0]).not.toHaveProperty('categoria')
  })

  it('categoría que ⛔ existe o sin detalle ⇒ 400; un ingreso ⛔ lleva categoría', async () => {
    conSesion(LOCAL)
    expect((await correr(req('POST', {}, gasto({ categoria: 'sueldos' })))).code).toBe(400)
    expect((await correr(req('POST', {}, gasto({ motivo: '  ' })))).code).toBe(400)
    expect(base.movs).toHaveLength(0)
    expect((await correr(req('POST', {}, gasto({ tipo: 'aporte', motivo: 'cambio' })))).code).toBe(200)
    expect(base.movs[0]).toMatchObject({ tipo: 'aporte', motivo: 'cambio' })
    expect(base.movs[0]).not.toHaveProperty('categoria')
  })

  it('A8 vale igual: la oficina con `cargar-gasto` ⛔ carga en una caja que abrió otra cuenta', async () => {
    conSesion(OFICINA)
    expect((await correr(req('POST', {}, gasto()))).code).toBe(403)
    expect(base.movs).toHaveLength(0)
  })

  it('🔑 «mis gastos»: cada uno ve SÓLO lo que cargó (⛔ las salidas comunes ni lo de otra marca); admin, todo', async () => {
    const BDI = '99999999-2222-4333-8444-555555555555'
    base.turnos.push({ id: BDI, store: 'bdi', fondo: 0, abierto_en: '2026-10-04T12:00:00.000Z', cerrado_en: null })
    const ahora = new Date().toISOString()
    base.movs.push(
      { id: 'a', turno_id: TURNO_ID, tipo: 'salida', monto: 4500, motivo: 'Gasto · Limpieza: x', categoria: 'limpieza', usuario: 'cajera', usuario_cuenta: 'cajera', creado_en: ahora },
      { id: 'b', turno_id: TURNO_ID, tipo: 'salida', monto: 900, motivo: 'Gasto · Otro: y', categoria: 'otro', usuario: 'lorena', usuario_cuenta: 'lorena', creado_en: ahora },
      { id: 'c', turno_id: TURNO_ID, tipo: 'salida', monto: 2000, motivo: 'retiro', usuario: 'cajera', usuario_cuenta: 'cajera', creado_en: ahora },
      { id: 'd', turno_id: BDI, tipo: 'salida', monto: 100, motivo: 'Gasto · Otro: z', categoria: 'otro', usuario: 'cajera', usuario_cuenta: 'cajera', creado_en: ahora },
      { id: 'e', turno_id: TURNO_ID, tipo: 'salida', monto: 300, motivo: 'Gasto · Otro: viejo', categoria: 'otro', usuario: 'cajera', usuario_cuenta: 'cajera', creado_en: '2026-01-01T12:00:00.000Z' },
    )
    conSesion(LOCAL)
    let r = await correr(req('GET', { action: 'mis-gastos' }))
    expect(r.code).toBe(200)
    expect((r.body?.gastos as Fila[]).map((g) => g.id)).toEqual(['a'])
    expect(r.body?.gastos as Fila[]).not.toContainEqual(expect.objectContaining({ caja_turno: expect.anything() }))
    conSesion(OFICINA)
    r = await correr(req('GET', { action: 'mis-gastos' }))
    expect((r.body?.gastos as Fila[]).map((g) => g.id)).toEqual(['b'])
    conSesion(ADMIN_)
    r = await correr(req('GET', { action: 'mis-gastos' }))
    // Tanda 2: el admin ve además lo PARA REVISAR de cuando sea ('e', de enero): un gasto sin revisar ⛔ se cae de la bandeja.
    expect((r.body?.gastos as Fila[]).map((g) => g.id).sort()).toEqual(['a', 'b', 'e'])
  })

  it('sin la migración ⇒ 409 que lo dice (⛔ un 500), al cargar y al leer', async () => {
    base.sinGasto = true
    conSesion(LOCAL)
    const r = await correr(req('POST', {}, gasto()))
    expect(r.code).toBe(409)
    expect(String(r.body?.error)).toBe('Cargar un gasto todavía no está disponible en esta marca.')
    expect((await correr(req('GET', { action: 'mis-gastos' }))).code).toBe(409)
  })
})

// LA OFICINA y LA REVISIÓN (Bruno 30-oct, tanda 2, erp-stunned.md §7): la oficina carga lo que ⛔ sale de la caja; TODO gasto —caja
// chica incluida— queda PARA REVISAR y lo aprueba Bruno o Darío (admin) ⇒ el servidor lo escribe en el dashboard.
describe('caja · gastos de la oficina y la revisión', () => {
  const LOCAL = { name: 'cajera', admin: false, cuenta: null, acceso: { zattia: { caja: true, erp: true } }, funcion: ['local'] }
  const OFICINA = { name: 'lorena', admin: false, cuenta: null, acceso: { zattia: { caja: true, erp: true } }, funcion: ['administracion'] }
  const ADMIN_ = { name: 'bruno', admin: true, cuenta: null, acceso: {}, funcion: [] }
  const MOV = '22222222-3333-4444-8555-666666666666'
  const oficina = (x: Fila = {}) => ({ action: 'gasto-oficina', monto: 18000, categoria: 'servicios', detalle: 'internet de la oficina', ...x })
  const cajaChica = (x: Fila = {}) => ({ id: MOV, turno_id: TURNO_ID, tipo: 'salida', monto: 4500, motivo: 'Gasto · Limpieza: lavandina', categoria: 'limpieza', usuario: 'cajera', usuario_cuenta: 'cajera', creado_en: '2026-10-30T15:00:00.000Z', ...x })
  const revisar = (x: Fila) => req('POST', {}, { action: 'revisar-gasto', ...x })

  it('la oficina carga: queda PARA REVISAR, ⛔ toca la caja y la ve sólo ella (admin, todo)', async () => {
    conSesion(OFICINA)
    const r = await correr(req('POST', {}, oficina()))
    expect(r.code).toBe(200)
    expect(base.oficina).toEqual([expect.objectContaining({ store: 'zattia', categoria: 'servicios', detalle: 'internet de la oficina', monto: 18000, usuario_cuenta: 'lorena', revision: null })])
    expect(base.movs).toHaveLength(0)
    expect(String((base.oficina[0] as Fila).fecha)).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    let l = await correr(req('GET', { action: 'mis-gastos' }))
    expect(l.body?.gastos).toEqual([expect.objectContaining({ origen: 'oficina', estado: 'revisar', negocio: 'GENERAL' })])
    conSesion(LOCAL)
    l = await correr(req('GET', { action: 'mis-gastos' }))
    expect(l.body?.gastos).toEqual([])
    conSesion(ADMIN_)
    l = await correr(req('GET', { action: 'mis-gastos' }))
    expect((l.body?.gastos as Fila[]).map((g) => g.origen)).toEqual(['oficina'])
  })

  it('🔴 la oficina: sin `gasto-oficina` (cajera, local) 403; categoría del bot, sin detalle o fecha futura 400', async () => {
    conSesion(CAJERA)
    expect((await correr(req('POST', {}, oficina()))).code).toBe(403)
    // El LOCAL carga caja chica, ⛔ gastos de la oficina (`gasto-oficina`: sólo Administración).
    conSesion(LOCAL)
    expect((await correr(req('POST', {}, oficina()))).code).toBe(403)
    conSesion(OFICINA)
    expect((await correr(req('POST', {}, oficina({ categoria: 'sueldos' })))).code).toBe(400)
    expect((await correr(req('POST', {}, oficina({ detalle: ' ' })))).code).toBe(400)
    expect((await correr(req('POST', {}, oficina({ fecha: '2099-01-01' })))).code).toBe(400)
    expect((await correr(req('POST', {}, oficina({ monto: 0 })))).code).toBe(400)
    expect(base.oficina).toHaveLength(0)
  })

  it('🔑 aprobar la caja chica: viaja al dashboard con la categoría DEL DASHBOARD y queda aprobada', async () => {
    base.movs.push(cajaChica())
    conSesion(ADMIN_)
    const r = await correr(revisar({ origen: 'caja', id: MOV, decision: 'aprobar' }))
    expect(r.code).toBe(200)
    expect(dash.posts).toEqual([{ sobre: 's'.repeat(40), body: { operacion_id: MOV, origen: 'caja', categoria: 'Mantenimiento', concepto: 'Limpieza: lavandina', monto: 4500, fecha: '2026-10-30', negocio: 'ZATTIA', cargado_por: 'cajera', aprobado_por: 'bruno' } }])
    expect(base.movs[0]).toMatchObject({ revision: 'aprobado', revisado_por: 'bruno', dashboard_gasto_id: 'g-dash-1' })
    // Aprobar otra vez ⛔ vuelve a mandarlo; anularlo en la caja ⛔ se puede (está en el dashboard).
    expect((await correr(revisar({ origen: 'caja', id: MOV, decision: 'aprobar' }))).code).toBe(200)
    expect(dash.posts).toHaveLength(1)
    const a = await correr(req('POST', {}, { action: 'anular-mov', id: MOV, motivo: 'error' }))
    expect(a.code).toBe(409)
    expect(base.movs[0].anulado_en).toBeUndefined()
  })

  it('aprobar lo de la oficina con OTRA categoría y marca: viaja lo que eligió el admin', async () => {
    conSesion(OFICINA)
    await correr(req('POST', {}, oficina({ categoria: 'otro', detalle: 'regalo cliente' })))
    const id = String(base.oficina[0].id)
    conSesion(ADMIN_)
    const r = await correr(revisar({ origen: 'oficina', id, decision: 'aprobar', categoria: 'consumo', negocio: 'BDI' }))
    expect(r.code).toBe(200)
    expect(dash.posts[0].body).toMatchObject({ operacion_id: id, origen: 'oficina', categoria: 'Comidas', concepto: 'Agua, café y comida: regalo cliente', negocio: 'BDI', cargado_por: 'lorena' })
    expect(base.oficina[0]).toMatchObject({ revision: 'aprobado', categoria: 'consumo' })
  })

  it('🔴 si el dashboard ⛔ lo toma (mes cerrado), sigue PARA REVISAR y se dice por qué', async () => {
    base.movs.push(cajaChica())
    dash.respuesta = { status: 409, body: { error: 'El mes 2026-10 ya está cerrado en el dashboard' } }
    conSesion(ADMIN_)
    const r = await correr(revisar({ origen: 'caja', id: MOV, decision: 'aprobar' }))
    expect(r.code).toBe(409)
    expect(String(r.body?.error)).toMatch(/mes 2026-10 ya está cerrado.*sigue para revisar/)
    expect(base.movs[0].revision).toBeUndefined()
  })

  it('🔴 sin el secreto del dashboard ⇒ 503 y ⛔ queda aprobado', async () => {
    delete process.env.DASHBOARD_PUENTE_SECRET
    base.movs.push(cajaChica())
    conSesion(ADMIN_)
    expect((await correr(revisar({ origen: 'caja', id: MOV, decision: 'aprobar' }))).code).toBe(503)
    expect(base.movs[0].revision).toBeUndefined()
  })

  it('rechazar pide motivo, ⛔ va al dashboard, y lo rechazado se puede aprobar después', async () => {
    base.movs.push(cajaChica())
    conSesion(ADMIN_)
    expect((await correr(revisar({ origen: 'caja', id: MOV, decision: 'rechazar' }))).code).toBe(400)
    expect((await correr(revisar({ origen: 'caja', id: MOV, decision: 'rechazar', motivo: 'es personal' }))).code).toBe(200)
    expect(base.movs[0]).toMatchObject({ revision: 'rechazado', revision_motivo: 'es personal' })
    expect(dash.posts).toHaveLength(0)
    expect((await correr(revisar({ origen: 'caja', id: MOV, decision: 'aprobar' }))).code).toBe(200)
    expect(base.movs[0]).toMatchObject({ revision: 'aprobado', revision_motivo: null })
  })

  it('🔴 sólo un admin revisa; una salida anulada ⛔ se aprueba; un id de otra marca ⇒ 404', async () => {
    base.movs.push(cajaChica())
    conSesion(OFICINA)
    expect((await correr(revisar({ origen: 'caja', id: MOV, decision: 'aprobar' }))).code).toBe(403)
    conSesion(LOCAL)
    expect((await correr(revisar({ origen: 'caja', id: MOV, decision: 'aprobar' }))).code).toBe(403)
    base.movs[0].anulado_en = '2026-10-30T16:00:00.000Z'
    conSesion(ADMIN_)
    expect((await correr(revisar({ origen: 'caja', id: MOV, decision: 'aprobar' }))).code).toBe(409)
    expect((await correr(req('POST', { store: 'bdi' }, { action: 'revisar-gasto', origen: 'caja', id: MOV, decision: 'aprobar' }))).code).not.toBe(200)
    expect(dash.posts).toHaveLength(0)
  })

  it('sin la migración ⇒ 409 que lo dice, al cargar, leer y revisar', async () => {
    base.sinRevision = true
    base.movs.push(cajaChica())
    conSesion(OFICINA)
    const r = await correr(req('POST', {}, oficina()))
    expect(r.code).toBe(409)
    expect(String(r.body?.error)).toBe('La revisión de gastos todavía no está disponible en esta marca.')
    expect((await correr(req('GET', { action: 'mis-gastos' }))).code).toBe(409)
    conSesion(ADMIN_)
    expect((await correr(revisar({ origen: 'caja', id: MOV, decision: 'aprobar' }))).code).toBe(409)
    // La caja sigue: cargar un gasto de caja chica y anular una salida ⛔ dependen de la revisión.
    conSesion(LOCAL)
    expect((await correr(req('POST', {}, { action: 'salida', monto: 100, categoria: 'otro', motivo: 'x' }))).code).toBe(200)
    expect((await correr(req('POST', {}, { action: 'anular-mov', id: MOV, motivo: 'error' }))).code).toBe(200)
  })
})

// 🎁 Gift card, parte 2 (Darío y Bruno, 12/14-dic): vender, usar y que el saldo lo cuide la base.
describe('caja · gift card', () => {
  const A = 'GC1111111111H', B = 'GC22222222222' // inventados, con su verificador
  const cortada = () => { conSesion(CAJERA); corte.cortes = { zattia: '2026-11-23T03:00:00Z' } }
  const tarjeta = (precio: number, gift = A) => ({ product_id: 900, size_id: 901, cantidad: 1, precio, gift })
  const ropa = (precio: number) => ({ product_id: 7, size_id: 8, cantidad: 1, precio, sku: 'ZA-1' })
  const cobrar = (x: Fila) => correr(req('POST', {}, { action: 'confirmar', id: ID, pagaCon: null, ...x }))

  it('VENDERLA: $100.000 en efectivo con 15 % se pagan $85.000 y se cargan $100.000; el código ⛔ vuelve al navegador', async () => {
    cortada()
    base.giftMovs = [{ codigo: A, venta_id: ID, tipo: 'activacion', monto: 100000, saldo_despues: 100000 }]
    base.giftCards = [{ codigo: A, store: 'zattia', vence_en: '2027-12-18' }]
    const r = await cobrar({ items: [tarjeta(100000)], pagos: [{ cuenta: 12921 }], total: 85000 })
    expect(r.body?.error).toBeUndefined()
    const f = base.ventas.get(ID)!
    expect(f).toMatchObject({ destino: 'erp', total: 85000, gift: { ventas: [{ codigo: A, monto: 100000 }], canjes: [] } })
    expect((f.renglones as Fila[])[0]).toMatchObject({ nombre: 'Gift card', talle: '····111H', gift: '····111H' })
    expect(JSON.stringify(r.body)).not.toContain(A)
    expect((r.body?.venta as Fila).gift_tarjetas).toEqual([{ fin: '····111H', que: 'cargada', monto: 100000, saldo: 100000, vence: '2027-12-18' }])
    expect(faltanEnElLibro.mock.calls.every((c) => (c[3] as Fila[]).length === 0)).toBe(true) // ⛔ pide PIN por «sin stock»
    expect(gn.posts).toHaveLength(0)
  })

  it('USARLA: $20.000 de $30.000 a lista, y el 15 % de efectivo sólo sobre los $10.000 que faltan', async () => {
    cortada()
    const x = { items: [ropa(30000)], giftPagos: [{ codigo: A, monto: 20000 }], pagos: [{ cuenta: 12921 }], total: 28500 }
    const r = await cobrar(x)
    expect(r.body?.error).toBeUndefined()
    const pagos = base.ventas.get(ID)!.pagos as Fila[]
    expect(pagos.map((p) => [p.cuenta, p.base, p.descuento, p.monto])).toEqual([[99000001, 20000, 0, 20000], [12921, 10000, 1500, 8500]])
    expect(pagos[0]).toMatchObject({ nombre: 'Gift card', gift: '····111H' })
    // Reintento de la pantalla: la misma venta. Con OTRA tarjeta ⛔ es un reintento.
    expect((await cobrar(x)).code).toBe(200)
    expect((await cobrar({ ...x, giftPagos: [{ codigo: B, monto: 20000 }] })).body?.yaCobrada).toBe(true)
  })

  it('cubre todo: sin otra forma de pago; el resto por transferencia espera sólo la diferencia', async () => {
    cortada()
    expect((await cobrar({ items: [ropa(25490)], giftPagos: [{ codigo: A, monto: 25490 }], pagos: [], total: 25490 })).code).toBe(200)
    expect(base.ventas.get(ID)).toMatchObject({ espera_monto: null, total: 25490 })
    base.ventas = new Map()
    const r = await cobrar({ items: [ropa(30000)], giftPagos: [{ codigo: A, monto: 20000 }], pagos: [{ cuenta: 13015 }], total: 29000 })
    expect(r.body?.error).toBeUndefined()
    expect(base.ventas.get(ID)).toMatchObject({ estado: 'esperando_pago', espera_monto: 9000 })
  })

  it('la base dice que no (saldo, vencida): 409 con sus palabras y ⛔ queda nada', async () => {
    cortada()
    base.giftError = 'caja_gift: La gift card ····111H tiene $5000.'
    const r = await cobrar({ items: [ropa(30000)], giftPagos: [{ codigo: A, monto: 30000 }], pagos: [], total: 30000 })
    expect([r.code, r.body?.error]).toEqual([409, 'La gift card ····111H tiene $5.000.'])
    expect(base.ventas.size).toBe(0)
    expect(registrarEnErp).not.toHaveBeenCalled()
  })

  it.each<[string, Fila, RegExp]>([
    ['menos del mínimo', { items: [tarjeta(29999)], pagos: [{ cuenta: 12921 }], total: 25500 }, /mínimo es \$30\.000/],
    ['pagada con otra gift card', { items: [tarjeta(30000)], giftPagos: [{ codigo: B, monto: 30000 }], pagos: [], total: 30000 }, /no se paga con otra/],
    ['con descuento a mano', { items: [tarjeta(30000)], descuentoVenta: { tipo: 'pct', valor: 10 }, pagos: [{ cuenta: 12921 }], total: 23000 }, /descuento a mano/],
    ['un código mal leído', { items: [ropa(30000)], giftPagos: [{ codigo: 'GC11111111119', monto: 30000 }], pagos: [], total: 30000 }, /mal leído/],
    ['usa más de lo que hay que pagar', { items: [ropa(30000)], giftPagos: [{ codigo: A, monto: 30001 }], pagos: [], total: 30001 }, /pasa lo que hay que pagar/],
    ['la tarjeta con precio de otra cosa', { items: [{ ...tarjeta(30000), product_id: 7 }], pagos: [{ cuenta: 12921 }], total: 25500 }, /Recargá la Caja/],
  ])('⛔ %s', async (_n, x, error) => {
    cortada()
    const r = await cobrar(x)
    expect(r.code).toBe(400)
    expect(String(r.body?.error)).toMatch(error)
    expect(base.ventas.size).toBe(0)
  })

  it('leer la tarjeta: saldo y estado, ⛔ el código; una que ⛔ existe, 404', async () => {
    cortada()
    base.giftCards = [{ codigo: A, store: 'zattia', estado: 'activa', saldo: 12000, vence_en: '2999-01-01' }]
    const r = await correr(req('GET', { action: 'gift', codigo: 'gc 1111 1111 11h' }))
    expect(r.body).toEqual({ gift: { fin: '····111H', estado: 'activa', saldo: 12000, vence: '2999-01-01' }, producto: { product_id: 900, size_id: 901 } })
    expect((await correr(req('GET', { action: 'gift', codigo: B }))).code).toBe(404)
    // Tipeada: con el PIN de la encargada; sin él ⛔ se dice nada de la tarjeta.
    const tipeada = { action: 'gift', codigo: A, encargada: { persona: 'lorena', pin: '1234' } }
    expect((await correr(req('POST', {}, tipeada))).body?.gift).toMatchObject({ saldo: 12000 })
    autorizarPinDeVenta.mockResolvedValueOnce({ status: 403, error: 'PIN incorrecto.' })
    expect((await correr(req('POST', {}, tipeada))).body).toEqual({ error: 'PIN incorrecto.' })
  })
})

describe('caja · Zattia y Stunned en un solo cobro (`d59f1f3e`, Bruno 25-dic)', () => {
  const ADMIN_ = { name: 'admin', admin: true, cuenta: null, acceso: {}, funcion: [] }
  // Zattia $25.490 y Stunned $22.090 ⇒ efectivo (−15 %) $21.700 + $18.800; transferencia (−10 %) $22.900 + $19.900.
  const parte = (linea: string, product_id: number, precio: number, cuenta: number, total: number) => ({ linea, items: [{ product_id, size_id: 8, cantidad: 1, precio, nombre: `PRENDA ${linea}`, talle: 'M' }], pagos: [{ cuenta }], total })
  const DOS = { action: 'confirmar-dos-marcas', id: ID, ventas: [parte('zattia', 7, 25490, 12921, 21700), parte('stunned', 9, 22090, 12921, 18800)], total: 40500, email: null, nota: null, pagaCon: 50000 }
  const DOS_TRANSF = { ...DOS, ventas: [parte('zattia', 7, 25490, 13015, 22900), parte('stunned', 9, 22090, 13015, 19900)], total: 42800, pagaCon: null }
  const guardadas = () => { const a = base.ventas.get(ID)!; return [a, base.ventas.get(((a.a_mano as Fila).junta as Fila).id as string)!] }
  const registradas = () => registrarEnErp.mock.calls.map((c) => ((c[1].renglones as Fila[])[0].linea))
  beforeEach(() => {
    conSesion(CAJERA); base.dosMarcas = true
    base.productos = [{ id: 7, sku: 'RFA-0022', proveedor: null }, { id: 9, sku: 'STU-REM-0001', proveedor: null }]
    corte.cortes = { stunned: '2026-10-28T23:40:27Z', zattia: '2026-11-22T18:10:00Z' }
  })
  const promoStunned = async () => {
    conSesion(ADMIN_)
    await correr(req('POST', {}, { action: 'promos', promos: [{ id: 'p1', nombre: '20% Stunned', tipo: 'pct', pct: 20, desde: '2026-01-01', alcance: { tipo: 'productos', productos: [{ id: 9, nombre: 'REMERA' }] } }] }))
    conSesion(CAJERA)
  }

  it('se ofrece sólo con la migración corrida y las dos en Areben Gestión', async () => {
    expect((await correr(req('GET', { action: 'config' }))).body?.dos_marcas).toBe(true)
    corte.cortes = { stunned: '2026-10-28T23:40:27Z' }
    expect((await correr(req('GET', { action: 'config' }))).body?.dos_marcas).toBe(false)
    corte.cortes = { stunned: '2026-10-28T23:40:27Z', zattia: '2026-11-22T18:10:00Z' }; base.dosMarcas = false
    expect((await correr(req('GET', { action: 'config' }))).body?.dos_marcas).toBe(false)
    expect((await correr(req('POST', {}, DOS))).code).toBe(409)
    expect(base.ventas.size).toBe(0)
  })

  it('🔑 efectivo: un cobro, DOS ventas en Areben Gestión, cada una con lo suyo; el vuelto sale una vez', async () => {
    const r = await correr(req('POST', {}, DOS))
    expect(r.code).toBe(200)
    expect((r.body?.ventas as Fila[]).map((v) => [v.estado, v.total])).toEqual([['en_erp', 21700], ['en_erp', 18800]])
    expect(r.body).not.toHaveProperty('espera')
    expect(JSON.stringify(r.body)).not.toContain('payload')
    const [a, b] = guardadas()
    expect([a, b].map((v) => [v.destino, v.total, v.paga_con, (v.renglones as Fila[]).map((x) => x.linea)])).toEqual([['erp', 21700, 21700, ['zattia']], ['erp', 18800, 28300, ['stunned']]])
    expect(registradas().sort()).toEqual(['stunned', 'zattia'])
    expect(gn.posts).toHaveLength(0)
  })

  it('🔑 si una marca tiene otro descuento, cambian SU ticket y el total; el de la otra ⛔', async () => {
    await promoStunned()
    expect((await correr(req('POST', {}, DOS))).body).toMatchObject({ total: 36700 })
    expect(base.ventas.size).toBe(0)
    // Stunned: $22.090 − 20 % = $17.672 × 0,85 ⇒ $15.000.
    const r = await correr(req('POST', {}, { ...DOS, ventas: [DOS.ventas[0], { ...DOS.ventas[1], total: 15000 }], total: 36700 }))
    expect(r.code).toBe(200)
    const [a, b] = guardadas()
    expect([a.total, b.total]).toEqual([21700, 15000])
    expect((b.renglones as Fila[])[0]).toMatchObject({ promos: ['20% Stunned'], rebaja: 4418 })
    expect((a.renglones as Fila[])[0]).not.toHaveProperty('promos')
  })

  it('el mismo cobro dos veces (doble click, respuesta perdida) ⛔ vende de nuevo; con otro pedido, 409', async () => {
    await correr(req('POST', {}, DOS))
    const r = await correr(req('POST', {}, DOS))
    expect(r.code).toBe(200)
    expect((r.body?.ventas as Fila[]).map((v) => v.total)).toEqual([21700, 18800])
    expect(base.ventas.size).toBe(2); expect(registrarEnErp).toHaveBeenCalledTimes(2)
    const otro = await correr(req('POST', {}, { ...DOS, ventas: [DOS.ventas[0], { ...DOS.ventas[1], items: [{ ...DOS.ventas[1].items[0], cantidad: 2 }] }] }))
    expect(otro.code).toBe(409); expect(otro.body).toMatchObject({ yaCobrada: true })
  })

  it('una que ⛔ llega a Areben Gestión ⛔ frena a la otra: queda pendiente', async () => {
    registrarEnErp.mockImplementationOnce(async () => ({ ok: false, error: 'sin conexión', reintentable: true }))
    const r = await correr(req('POST', {}, DOS))
    expect(r.code).toBe(200)
    expect((r.body?.ventas as Fila[]).map((v) => v.estado).sort()).toEqual(['en_erp', 'error'])
    expect((await correr(req('GET', { action: 'pendientes' }))).body?.ventas).toHaveLength(1)
  })

  it('⛔ guarda nada: dos formas de pago, una marca mal puesta, un monto que ⛔ cierra, gift card o caja cerrada', async () => {
    const mal = async (b: Fila) => { const r = await correr(req('POST', {}, b)); expect(base.ventas.size).toBe(0); return r.code }
    expect(await mal({ ...DOS, ventas: [DOS.ventas[0], DOS_TRANSF.ventas[1]], total: 41600 })).toBe(400)
    expect(await mal({ ...DOS, ventas: [parte('zattia', 9, 22090, 12921, 18800), DOS.ventas[1]], total: 37600 })).toBe(400)
    expect(await mal({ ...DOS, total: 40000 })).toBe(409)
    expect(await mal({ ...DOS, giftPagos: [{ codigo: 'x', monto: 1 }] })).toBe(400)
    expect(await mal({ ...DOS, ventas: [DOS.ventas[0]] })).toBe(400)
    base.antesDeInsertar = () => { base.turnos[0].cerrado_en = new Date().toISOString() }
    expect(await mal(DOS)).toBe(409)
  })

  it('sin stock en las dos: UN PIN, y queda en cada venta', async () => {
    const falta = (product_id: number) => [{ product_id, size_id: 8, nombre: 'x', talle: 'M', hay: 0, pide: 1 }]
    faltanEnElLibro.mockResolvedValueOnce(falta(7)).mockResolvedValueOnce(falta(9))
    const r = await correr(req('POST', {}, DOS))
    expect(r.code).toBe(409); expect(r.body?.faltan).toHaveLength(2); expect(base.ventas.size).toBe(0)
    faltanEnElLibro.mockResolvedValueOnce(falta(7)).mockResolvedValueOnce(falta(9))
    expect((await correr(req('POST', {}, { ...DOS, encargada: { persona: 'encargada', pin: '1234' } }))).code).toBe(200)
    expect(autorizarPinDeVenta).toHaveBeenCalledTimes(1)
    expect(guardadas().map((v) => ((v.payload as Fila).autoriza as Fila).usuario)).toEqual(['encargada', 'encargada'])
  })

  describe('por transferencia: UNA, por el total', () => {
    it('🔑 se ve un solo cartel, ⛔ sale nada hasta que llega, y el pago cierra las dos', async () => {
      const r = await correr(req('POST', {}, DOS_TRANSF))
      expect(r.body?.espera).toMatchObject({ id: ID, total: 42800, espera_monto: 42800 })
      expect(registrarEnErp).not.toHaveBeenCalled()
      const p = (await correr(req('GET', { action: 'pendientes' }))).body?.ventas as Fila[]
      expect(p).toHaveLength(1); expect(p[0].juntas).toHaveLength(2)
      // Un pago por el monto de UNA ⛔ alcanza.
      base.mpPagos = [pagoMP(1, 22900), pagoMP(2, 19900)]
      expect((await correr(req('POST', {}, { action: 'cruzar', id: ID }))).body?.cruce).toEqual({ estado: 'esperando' })
      base.mpPagos = [pagoMP(77, 42800)]
      const c = await correr(req('POST', {}, { action: 'cruzar', id: ID }))
      expect(c.body?.cruce).toMatchObject({ estado: 'llego', por: 'solo' })
      expect(((c.body?.venta as Fila).juntas as Fila[]).map((v) => [v.estado, v.total])).toEqual([['en_erp', 22900], ['en_erp', 19900]])
      expect(JSON.stringify(c.body)).not.toContain('payload')
      expect(registradas().sort()).toEqual(['stunned', 'zattia'])
      expect((await correr(req('GET', { action: 'pendientes' }))).body?.ventas).toEqual([])
    })
    it('dos clientas con el mismo total: ⛔ se cruza solo', async () => {
      await correr(req('POST', {}, DOS_TRANSF))
      await correr(req('POST', {}, { ...DOS_TRANSF, id: '4f1c2b9e-6a4d-4c1e-9b7a-2d5e8f0a1b3c' }))
      base.mpPagos = [pagoMP(77, 42800)]
      expect((await correr(req('POST', {}, { action: 'cruzar', id: ID }))).body?.cruce).not.toMatchObject({ estado: 'llego' })
      expect(registrarEnErp).not.toHaveBeenCalled()
    })
    it('«Cambiar cuenta»: las dos quedan con la cuenta a la que fue la plata, y sale un mail por el total', async () => {
      process.env.MAILER_URL = 'https://mailer.test'; process.env.MAILER_TICKET_KEY = 'llave'
      await correr(req('POST', {}, DOS_TRANSF))
      for (const v of guardadas()) v.creada_en = new Date(Date.now() - 60_000).toISOString()
      const r = await correr(req('POST', {}, { action: 'confirmar-otra-cuenta', id: ID, titular: 'terceros', encargada: { persona: 'encargada', pin: '1234' } }))
      expect(r.code).toBe(200)
      expect((r.body?.venta as Fila).juntas).toHaveLength(2)
      expect(guardadas().map((v) => (v.pagos as Fila[])[0].cuenta_real)).toEqual(['real-terceros', 'real-terceros'])
      expect(mailer.posts.filter((m) => m.url.endsWith('/aviso'))).toHaveLength(1)
      expect(JSON.stringify(mailer.posts.map((m) => m.body))).toContain('42.800')
    })
    it('«Comprobante verificado» y cancelar: también son las dos', async () => {
      await correr(req('POST', {}, DOS_TRANSF))
      for (const v of guardadas()) v.creada_en = new Date(Date.now() - 60_000).toISOString()
      const r = await correr(req('POST', {}, { action: 'confirmar-comprobante', id: ID, encargada: { persona: 'encargada', pin: '1234' } }))
      expect(r.code).toBe(200)
      expect(guardadas().map((v) => v.estado)).toEqual(['en_erp', 'en_erp'])
      const otro = '4f1c2b9e-6a4d-4c1e-9b7a-2d5e8f0a1b3c'
      await correr(req('POST', {}, { ...DOS_TRANSF, id: otro }))
      expect((await correr(req('POST', {}, { action: 'cancelar', id: otro, motivo: 'cambio_pago' }))).code).toBe(200)
      expect([...base.ventas.values()].map((v) => v.estado).sort()).toEqual(['cancelada', 'cancelada', 'en_erp', 'en_erp'])
    })
  })
})

describe('caja · «Exhibido» y «Pendiente de exhibición» (Bruno, 26-dic)', () => {
  const inv = (product_id: number, sku: string, barcode: string, n: number, store_name = 'Local') => ({ product_id, product_name: `PRENDA ${product_id}`, size_id: 8, size_name: 'M', sku, barcode, available_quantity: n, store_name })
  const item = { ...VENTA.items[0], nombre: 'PRENDA 7', talle: 'M', sku: 'RFA-0022', linea: 'zattia', exhibido: true }
  const lista = async () => (await correr(req('GET', { action: 'exhibicion' }))).body as { habilitado: boolean; pendientes: Fila[] }
  const cerrar = (b: Fila) => correr(req('POST', {}, { action: 'exhibicion-cerrar', ...b }))
  const agregar = (product_id: number) => correr(req('POST', {}, { action: 'exhibicion-agregar', product_id, size_id: 8 }))
  beforeEach(() => {
    conSesion(CAJERA); base.exhibicion = []
    base.inventario = [inv(7, 'RFA-0022', '779007', 5), inv(9, 'STU-REM-0001', '779009', 5), inv(11, 'RFA-0050', '779011', 5)]
    base.productos = [{ id: 7, sku: 'RFA-0022', proveedor: null }, { id: 9, sku: 'STU-REM-0001', proveedor: null }]
    corte.cortes = { stunned: '2026-10-28T23:40:27Z', zattia: '2026-11-22T18:10:00Z' }
    stockLocalDelLibro.mockImplementation(async () => new Map([['7_8', 2], ['9_8', 3], ['11_8', 1]]))
  })

  it('🔑 la venta con el exhibido queda pendiente, con el stock de AHORA (⛔ el de anoche) y el código de barras', async () => {
    expect((await correr(req('POST', {}, { ...VENTA, items: [item] }))).code).toBe(200)
    expect((base.ventas.get(ID)!.renglones as Fila[])[0]).toMatchObject({ exhibido: true })
    expect(base.exhibicion).toMatchObject([{ origen: 'venta', venta_id: ID, product_id: 7, size_id: 8, store: 'zattia', creado_por: 'cajera' }])
    expect(await lista()).toEqual({ habilitado: true, pendientes: [{ product_id: 7, size_id: 8, sku: 'RFA-0022', barcode: '779007', nombre: 'PRENDA 7', talle: 'M', local: 2 }] })
  })
  it('sin marcar ⛔ queda nada', async () => {
    await correr(req('POST', {}, { ...VENTA, items: [{ ...item, exhibido: undefined }] }))
    expect(base.exhibicion).toEqual([])
    expect((base.ventas.get(ID)!.renglones as Fila[])[0]).not.toHaveProperty('exhibido')
  })
  it('🔴 sin la migración la venta se cobra igual, y la Caja ⛔ lo ofrece', async () => {
    base.exhibicion = null
    expect((await correr(req('POST', {}, { ...VENTA, items: [item] }))).code).toBe(200)
    expect(await lista()).toEqual({ habilitado: false, pendientes: [] })
  })
  it('🔴 esperando la transferencia, cancelada o anulada ⛔ se muestra; cobrada, sí', async () => {
    await correr(req('POST', {}, { ...VENTA, items: [item] }))
    const v = base.ventas.get(ID)!, cuantas = async (x: Fila) => { Object.assign(v, x); return (await lista()).pendientes.length }
    expect(await cuantas({ estado: 'esperando_pago' })).toBe(0)
    expect(await cuantas({ estado: 'cancelada' })).toBe(0)
    expect(await cuantas({ estado: 'error' })).toBe(1)
    expect(await cuantas({ estado: 'en_erp', anulada: { por: 'x' } })).toBe(0)
    expect(await cuantas({ anulada: null })).toBe(1)
  })
  it('si no queda otro en el local ⛔ se muestra, y aparece cuando llega', async () => {
    await correr(req('POST', {}, { ...VENTA, items: [item] }))
    stockLocalDelLibro.mockImplementation(async () => new Map([['7_8', 0]]))
    expect((await lista()).pendientes).toEqual([])
    stockLocalDelLibro.mockImplementation(async () => new Map([['7_8', 1]]))
    expect((await lista()).pendientes).toHaveLength(1)
    // Areben Gestión ⛔ contesta: el stock de anoche, ⛔ una lista vacía.
    stockLocalDelLibro.mockImplementation(async () => ({ error: 'sin conexión' }))
    expect((await lista()).pendientes).toMatchObject([{ local: 5 }])
  })
  it('🔑 el lector y la tilde lo cierran, y queda guardado cuál fue', async () => {
    await agregar(7); await agregar(11)
    expect((await cerrar({ codigo: '0000' })).code).toBe(404)
    expect((await cerrar({ codigo: '779007' })).body).toMatchObject({ exhibido: { nombre: 'PRENDA 7', talle: 'M' }, pendientes: [{ product_id: 11 }] })
    expect((await cerrar({ product_id: 11, size_id: 8 })).body).toMatchObject({ pendientes: [] })
    expect(base.exhibicion!.map((f) => [f.product_id, f.cierre, f.cerrado_por])).toEqual([[7, 'lector', 'cajera'], [11, 'tilde', 'cajera']])
    // Ya cerrado desde otra computadora: la lista al día, ⛔ un error.
    expect((await cerrar({ product_id: 11, size_id: 8 })).code).toBe(200)
  })
  it('dos ventas del mismo son una línea y se cierran juntas; la que espera la transferencia sigue abierta', async () => {
    await correr(req('POST', {}, { ...VENTA, items: [item] }))
    await correr(req('POST', {}, { ...VENTA, id: ID.replace('3f', '4f'), items: [item] }))
    await correr(req('POST', {}, { ...VENTA, id: ID.replace('3f', '5f'), items: [item] }))
    base.ventas.get(ID.replace('3f', '5f'))!.estado = 'esperando_pago'
    expect((await lista()).pendientes).toHaveLength(1)
    await cerrar({ product_id: 7, size_id: 8 })
    expect(base.exhibicion!.map((f) => f.cerrado_en != null)).toEqual([true, true, false])
  })
  it('agregar a mano: una vez, con stock en el local y ⛔ Stunned', async () => {
    expect((await agregar(7)).body).toMatchObject({ pendientes: [{ product_id: 7 }] })
    await agregar(7)
    expect(base.exhibicion).toHaveLength(1)
    expect((await agregar(9)).code).toBe(400)
    expect((await agregar(99)).code).toBe(404)
    stockLocalDelLibro.mockImplementation(async () => new Map())
    expect((await agregar(11)).body).toMatchObject({ error: 'Sin stock en el local.' })
  })
  it('buscar: por código es exacto; por nombre, ⛔ trae Stunned', async () => {
    const buscar = async (q: string) => (await correr(req('GET', { action: 'exhibicion-buscar', q }))).body as { exacto: boolean; productos: Fila[] }
    expect(await buscar('779007')).toMatchObject({ exacto: true, productos: [{ product_id: 7, local: 2 }] })
    const r = await buscar('prenda')
    expect([r.exacto, r.productos.map((p) => p.product_id)]).toEqual([false, [11, 7]])
  })
  it('el evento y BDI ⛔ lo tienen', async () => {
    expect((await correr(req('GET', { action: 'exhibicion', deposito: 'evento' }))).body).toEqual({ habilitado: false, pendientes: [] })
  })
  it('🔑 Zattia y Stunned en un solo cobro: queda el de Zattia, ⛔ el de Stunned', async () => {
    base.dosMarcas = true
    const parte = (linea: string, product_id: number, precio: number, total: number) => ({ linea, items: [{ product_id, size_id: 8, cantidad: 1, precio, nombre: `PRENDA ${product_id}`, talle: 'M', exhibido: true }], pagos: [{ cuenta: 12921 }], total })
    const r = await correr(req('POST', {}, { action: 'confirmar-dos-marcas', id: ID, ventas: [parte('zattia', 7, 25490, 21700), parte('stunned', 9, 22090, 18800)], total: 40500, email: null, nota: null, pagaCon: 50000 }))
    expect(r.code).toBe(200)
    expect(base.exhibicion).toMatchObject([{ product_id: 7, venta_id: ID }])
  })
})
