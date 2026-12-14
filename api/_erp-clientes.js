/**
 * ERP › Clientes y proveedores › Clientes (el molde del diseño, `~/Documents/erp-monitor/diseno.md` §3 y §7; tablero 4 del
 * v8): la LISTA de clientes y la FICHA de uno. Sólo LEE. Lo arma `lib/erp/clientes-lista.core.js`; lo llama `api/_erp.js`.
 *
 *   GET ?recurso=erp&vista=clientes-lista&marca=bdi|zattia&linea=…       una fila por cliente (de esa línea)
 *   GET ?recurso=erp&vista=cliente-ficha&marca=bdi|zattia&linea=…&clave=<clave>  sus compras, contacto y cuenta corriente
 *
 * 🔑 Medido 19-oct: el motor todavía ⛔ tiene clientes (`cliente` vacía, 0 ventas con `cliente_id`) ⇒ la lista sale del
 *    espejo de GN (`ventas`), sumada EN LA BASE por pg (`conMotor`; supabase-js ⛔ agrupa y son 30.000 ventas). BDI va por
 *    `client_id` (y el contacto de `clientes`, el CRM); Zattia sólo por NOMBRE: su espejo ⛔ trae el id. La cuenta
 *    corriente del motor (contrato §15, `motor/cuenta/cuenta.mjs`) se suma encima; hoy ⛔ hay movimientos.
 */
import { lineaEnErp } from '../lib/erp/corte.core.js'
import { cortesDeCaja } from './_caja-corte.js'
import { destinosDeCobro } from './_erp-ventas.js'
import { createClient } from '@supabase/supabase-js'
import { cfgDeMarca } from './_recepciones-base.js'
import { aTupla } from '../lib/erp/clientes-lista.core.js'
import { numeroWhatsapp as waDelMonitor } from '../lib/erp/resumen-cuenta.core.js'
/** El número ya armado (549 + 10) antes de pasarlo al motor: el monitor entiende «9 261 …» (el 9 sin el 54, pedido M-0198 14-dic)
 * y la copia del motor todavía no. Lo que no se entiende pasa como vino (el motor lo rechaza con su mensaje). */
export const waParaMotor = (crudo) => waDelMonitor(crudo) ?? crudo
import { nombresDeVentas } from '../lib/erp/cuenta-corriente.core.js'
import { SQL_CTE_LINEA_GN, sqlVentaDeLinea } from '../lib/erp/linea-gn.core.js'
import { BCRA_URL, cuitParaBcra, leerRespuestaBcra, resumirBcra } from '../lib/erp/bcra.core.js'
import { cuitValido } from '../motor/arca/arca.core.js'

const MARCAS = ['bdi', 'zattia']
/** Las líneas de cada base: Stunned vive en la de Zattia. */
const LINEAS = { bdi: ['bdi'], zattia: ['zattia', 'stunned'] }
const CLAVE = { bdi: `coalesce(client_id::text, 'n:' || lower(trim(client_name)))`, zattia: `'n:' || lower(trim(client_name))` }
const NO_ES_CLIENTE = `client_name is not null and lower(trim(client_name)) <> 'consumidor final'`

/**
 * 🔑 Cada pantalla es de UNA línea (Bruno, 30-oct): en Zattia la línea es obligatoria y las compras de GN salen sólo de las
 * ventas con algún renglón de ella (`linea-gn.core.js`, criterio «lista»). BDI ⛔ tiene líneas.
 */
const lineaValida = (marca, linea) => (marca === 'bdi' ? linea === 'bdi' || !linea : LINEAS[marca]?.includes(linea))
const conLinea = (marca, linea) => (marca === 'bdi' ? { cte: '', join: '', donde: 'true' } : {
  cte: `with ${SQL_CTE_LINEA_GN} `, join: 'left join linea_gn lg on lg.sale_id = v.id', donde: sqlVentaDeLinea(linea, 'lista'),
})

/**
 * 🔑 Una ficha del motor (`cliente`) es de la EMPRESA, ⛔ de una línea: es de la línea `$n` si tiene alguna venta, algún
 * movimiento de cuenta o alguna orden de la Tienda Nube de ella (Bruno, 30-oct: «los clientes van en cada marca, sí o sí»).
 * La usan Clientes y el ⌘K; los buscadores que ELIGEN una clienta para escribir (factura A, Cargar venta) ⛔: ahí, sin
 * verla, se cargaría repetida.
 * Medido 30-oct en Zattia (`scripts/medir-lineas-clientes-proveedores.mjs`): 5.634 fichas, 4.971 con venta o cuenta, 47 sólo
 * con orden de TN y 616 clientas de GN sin nada en el motor ⇒ ésas las suma el ⌘K por NOMBRE con sus ventas de GN
 * (`sqlClienteDeGn`); la lista de Clientes ya las cruza así.
 * @param {string} id la columna del id de la ficha @param {number} n el parámetro de la línea
 */
export const sqlClienteDeLinea = (id, n) => `(exists (select 1 from venta v where v.cliente_id = ${id} and v.marca = $${n})
  or exists (select 1 from cuenta_movimiento m where m.cliente_id = ${id} and m.marca = $${n})
  or exists (select 1 from tn_orden o where o.cliente_id = ${id} and o.tienda = $${n}))`

/**
 * La ficha tiene alguna compra de la línea en el espejo de GN, por NOMBRE (el espejo de Zattia ⛔ trae el id de la clienta).
 * Va con `with ${SQL_CTE_LINEA_GN}` al principio de la consulta. @param {string} nombre la columna @param {'zattia'|'stunned'} linea
 */
export const sqlClienteDeGn = (nombre, linea) => `exists (select 1 from ventas gv left join linea_gn lg on lg.sale_id = gv.id
  where lower(trim(gv.client_name)) = lower(trim(${nombre})) and ${sqlVentaDeLinea(linea, 'lista')})`

/** Los clientes del motor y su cuenta corriente. Sin las tablas (motor viejo) ⇒ vacío y se dice. */
async function delMotor(pg, marca, linea) {
  try {
    // `de_la_linea`: la ficha sin compras de GN de la línea entra a la lista sólo si es de ella (`armarFilasClientes`).
    const erp = (await (marca === 'bdi'
      ? pg.query('select id::text, empresa_id, nombre, doc, gn_client_id, true as de_la_linea from cliente')
      : pg.query(`select id::text, empresa_id, nombre, doc, gn_client_id, ${sqlClienteDeLinea('cliente.id', 1)} as de_la_linea from cliente`, [linea]))).rows
    if (!erp.length) return { erp, cuentas: [], cuentaLista: true }
    const { cuentasCorrientes } = await import('../motor/cuenta/cuenta.mjs')
    const cuentas = []
    for (const empresa_id of new Set(erp.map((c) => c.empresa_id))) {
      const r = await cuentasCorrientes(pg, { empresa_id, marca: linea })
      if (r.ok) cuentas.push(...r.cuentas)
    }
    return { erp, cuentas, cuentaLista: true }
  } catch {
    return { erp: [], cuentas: [], cuentaLista: false }
  }
}

/**
 * @param {{ marca: string, linea?: string }} p
 * Devuelve los de GN como TUPLAS (`aTupla`) y la cuenta del motor aparte: las arma el navegador con `armarFilasClientes`.
 * @param {{ conMotor: Function }} deps
 */
export async function listaDeClientes({ marca, linea = marca === 'bdi' ? 'bdi' : '' }, deps) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Todavía no disponible.' }
  if (!lineaValida(marca, linea)) return { status: 400, error: 'Todavía no disponible.' }
  const l = marca === 'bdi' ? 'bdi' : linea
  const k = conLinea(marca, l)
  return deps.conMotor(marca, 'Los clientes de Areben Gestión', async (pg) => {
    const gn = (await pg.query(`${k.cte}select ${CLAVE[marca]} as clave, max(client_name) as nombre, count(*)::int as compras,
        sum(total_price)::float as total, min(date_sale)::date::text as primera, max(date_sale)::date::text as ultima,
        count(*) filter (where channel = 'Mayorista')::int as mayorista, array_agg(distinct channel) as canales
      from ventas v ${k.join} where ${NO_ES_CLIENTE} and ${k.donde} group by 1`)).rows
    const [{ hasta } = {}] = (await pg.query('select max(date_sale)::date::text as hasta from ventas')).rows
    const m = await delMotor(pg, marca, l)
    return {
      gn: gn.map(aTupla),
      erp: m.erp.map((c) => ({ id: c.id, nombre: c.nombre, doc: c.doc, gn_client_id: c.gn_client_id == null ? null : String(c.gn_client_id), deLaLinea: !!c.de_la_linea })),
      cuentas: m.cuentas.map((c) => ({ cliente_id: c.cliente_id, saldo: c.saldo, a_favor: c.a_favor, vencido: c.vencido })),
      gnHasta: hasta ?? null,
      clientesErp: m.erp.length,
      cuentaLista: m.cuentaLista,
      porNombre: marca === 'zattia',
    }
  })
}

/**
 * El contacto de un cliente de BDI, del CRM (`clientes`). 🔴 Por supabase-js, ⛔ por pg: el rol del motor ⛔ tiene permiso
 * sobre `clientes` (en prod daba 500 «permission denied», 19-oct). Si falla, la ficha sale sin contacto.
 */
async function contactoDeBdi(id) {
  const { url, key } = cfgDeMarca('bdi')
  const { data, error } = await createClient(url, key).from('clientes').select('name, email, phone, city, province, address').eq('id', Number(id)).maybeSingle()
  return error ? null : data ?? null
}

/**
 * La ficha: el contacto (BDI, del CRM), sus compras en GN (las últimas 200) y, si el motor lo tiene, su cuenta corriente —
 * todo de UNA línea (antes la cuenta salía SIEMPRE de Zattia: `LINEAS[marca][0]`, mirando Stunned).
 * @param {{ marca: string, linea?: string, clave: string }} p
 * @param {{ conMotor: Function, leerContacto?: Function }} deps
 */
export async function fichaDeCliente({ marca, linea = marca === 'bdi' ? 'bdi' : '', clave }, deps) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Todavía no disponible.' }
  if (!lineaValida(marca, linea)) return { status: 400, error: 'Todavía no disponible.' }
  const l = marca === 'bdi' ? 'bdi' : linea
  const lk = conLinea(marca, l)
  const k = String(clave ?? '')
  if (!k || k.length > 200) return { status: 400, error: 'No se pudo: volvé a intentar.' }
  return deps.conMotor(marca, 'La ficha del cliente', async (pg) => {
    const erpId = k.startsWith('erp:') ? k.slice(4) : null
    const porId = marca === 'bdi' && /^\d+$/.test(k)
    const donde = erpId ? 'false' : porId ? 'client_id = $1::bigint' : `lower(trim(client_name)) = $1 and ${NO_ES_CLIENTE}`
    const valor = porId ? k : k.replace(/^n:/, '')
    const compras = erpId ? [] : (await pg.query(`${lk.cte}select v.id::text, number, date_sale::date::text as fecha, channel, total_price::float as total,
        sale_state, payment_method, tn_order::text from ventas v ${lk.join} where ${donde} and ${lk.donde} order by date_sale desc, v.id desc limit 200`, [valor])).rows
    const contacto = porId ? await (deps.leerContacto ?? contactoDeBdi)(k).catch(() => null) : null
    let cuenta = null
    try {
      const [c] = (await pg.query(`select id::text from cliente where ${erpId ? 'id::text = $1' : porId ? 'gn_client_id = $1::bigint' : 'lower(trim(nombre)) = $1'} limit 1`, [erpId ?? valor])).rows
      if (c) {
        const { cuentaDe } = await import('../motor/cuenta/cuenta.mjs')
        const r = await cuentaDe(pg, { cliente_id: c.id, marca: l })
        if (r.ok) cuenta = { cliente: r.cliente, credito: r.credito, estado: r.estado, ventas: Object.fromEntries(nombresDeVentas(r.mayor)) }
      }
    } catch { /* motor sin cuenta corriente: la ficha lo dice */ }
    return { compras, contacto, cuenta, cortado: compras.length === 200 }
  })
}

// ── Cuenta corriente (🎨 20-oct, Diseño 8 · 7; contrato §15): la pestaña propia, por cliente × línea ──

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const FECHA = /^\d{4}-\d{2}-\d{2}$/

/**
 * Las cuentas de la marca (`cuentasCorrientes` del motor, por cada empresa × línea). `prueba`: las del libro de PRUEBA
 * (las ventas del ERP en paralelo con GN), que es aparte: ⛔ se suman con las reales. Se cuentan las del otro libro para
 * que la pantalla lo diga.
 * 🔑 De UNA línea (Bruno, 30-oct): mirando Stunned, ⛔ los saldos de Zattia —ni en la lista ni en el resumen ni en «el otro libro»—.
 * @param {{ marca: string, linea?: string, prueba?: boolean }} p
 * @param {{ conMotor: Function }} deps
 */
export async function cuentasDeLaMarca({ marca, linea = marca === 'bdi' ? 'bdi' : '', prueba = false }, deps) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Todavía no disponible.' }
  if (!lineaValida(marca, linea)) return { status: 400, error: 'Todavía no disponible.' }
  const lineas = [marca === 'bdi' ? 'bdi' : linea]
  return deps.conMotor(marca, 'La cuenta corriente', async (pg) => {
    let empresas, otroLibro
    try {
      empresas = (await pg.query('select distinct empresa_id from cliente')).rows.map((r) => r.empresa_id)
      ;[{ n: otroLibro }] = (await pg.query('select count(distinct cliente_id)::int as n from cuenta_movimiento where prueba = $1 and marca = any($2)', [!prueba, lineas])).rows
    } catch {
      return { status: 409, error: 'Todavía no disponible.' }
    }
    const { cuentasCorrientes } = await import('../motor/cuenta/cuenta.mjs')
    const cuentas = []
    let hoy = null
    for (const empresa_id of empresas) {
      for (const linea of lineas) {
        const r = await cuentasCorrientes(pg, { empresa_id, marca: linea, prueba })
        if (!r.ok) return { status: 409, error: r.error?.mensaje ?? 'No se pudo: volvé a intentar.' }
        hoy = r.hoy
        cuentas.push(...r.cuentas.map((c) => ({ ...c, linea })))
      }
    }
    // El WhatsApp para el botón de la fila: una lectura aparte (el motor ⛔ lo trae en `cuentasCorrientes`). Si falla, la lista sale sin botón.
    try {
      const ids = [...new Set(cuentas.map((c) => c.cliente_id))]
      // Y el id de GN: tocar el nombre en el panel de WhatsApp (Pagos › Cuentas) abre la ficha de ese cliente.
      const wa = new Map((ids.length ? (await pg.query('select id::text, whatsapp, gn_client_id::text from cliente where id = any($1::uuid[])', [ids])).rows : []).map((r) => [r.id, r]))
      for (const c of cuentas) { c.whatsapp = wa.get(c.cliente_id)?.whatsapp ?? null; c.gn_client_id = wa.get(c.cliente_id)?.gn_client_id ?? null }
    } catch { /* sin WhatsApp: el botón queda apagado */ }
    return { hoy, prueba, cuentas, clientesErp: empresas.length ? (await pg.query('select count(*)::int as n from cliente')).rows[0].n : 0, otroLibro }
  })
}

/**
 * La cuenta de UN cliente en UNA línea: estado (con lo que debe compra por compra) y el MAYOR entre `desde` y `hasta`,
 * con su CSV para Excel (`mayorCSV` del motor: el «Exportar» de Darío).
 * @param {{ marca: string, clienteId: string, linea: string, prueba?: boolean, desde?: string, hasta?: string }} p
 * @param {{ conMotor: Function }} deps
 */
export async function cuentaDeCliente({ marca, clienteId, linea, prueba = false, desde = '', hasta = '' }, deps) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Todavía no disponible.' }
  if (!LINEAS[marca].includes(linea)) return { status: 400, error: 'Todavía no disponible.' }
  if (!UUID.test(String(clienteId || ''))) return { status: 400, error: 'No se pudo: volvé a intentar.' }
  for (const f of [desde, hasta]) if (f && !FECHA.test(f)) return { status: 400, error: 'No se pudo: volvé a intentar.' }
  return deps.conMotor(marca, 'La cuenta corriente', async (pg) => {
    const [{ cuentaDe }, { mayorCSV }] = await Promise.all([import('../motor/cuenta/cuenta.mjs'), import('../motor/cuenta/cuenta.core.mjs')])
    const r = await cuentaDe(pg, { cliente_id: clienteId, marca: linea, prueba, desde: desde || null, hasta: hasta || null })
    if (!r.ok) return { status: r.error?.codigo === 'NO_ENCONTRADO' ? 404 : 409, error: r.error?.mensaje ?? 'No se pudo leer la cuenta.' }
    const csv = mayorCSV(r.mayor, { cliente: r.cliente.nombre, marca: linea, desde: desde || undefined, hasta: hasta || undefined })
    // Con qué cuentas se puede COBRAR (las mismas que la venta: ⛔ «Saldo a favor» ni «Cuenta corriente», que no son plata que entra).
    const cuentas = await pg.query(`select id, nombre, medio from cuenta_cobro where marca = $1 and activa and medio not in ('saldo', 'cuenta') order by nombre`, [linea])
      .then((x) => x.rows).catch(() => [])
    const destinos = await destinosDeCobro(marca, linea, 'mayorista', { db: pg })
    return { hoy: r.hoy, cliente: r.cliente, credito: r.credito, estado: r.estado, mayor: r.mayor, csv, cuentas, ...destinos }
  })
}

/**
 * El libro que muestra y carga el panel: el de PRUEBA hasta el corte de BDI y el REAL desde entonces. Lo decide el servidor, y la
 * pantalla manda el cobro con el `prueba` que recibió. Si el corte no se puede leer, queda en prueba: un pago nunca entra al libro
 * real sin saber que BDI cortó (y en ese caso `panelAbierto` tampoco le abre el panel a Darío).
 * @param {{ cortes?: () => Promise<Record<string, string>> }} [o]
 * @returns {Promise<boolean>} true = libro de prueba
 */
export async function libroDePruebaDelPanel({ cortes = () => cortesDeCaja('bdi') } = {}) {
  try {
    return !lineaEnErp(await cortes(), 'bdi')
  } catch (e) {
    console.error(`[panel] erp_corte, libro de prueba: ${e && e.message}`)
    return true
  }
}

/**
 * Marcar o sacar el crédito (sólo admin: lo chequea el handler). Cada cambio es una fila nueva del motor con quién fue.
 * @param {{ marca: string, body: any, usuario: string|null }} p
 * @param {{ conMotor: Function }} deps
 */
export async function ponerCreditoCliente({ marca, body, usuario }, deps) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Todavía no disponible.' }
  if (!UUID.test(String(body?.clienteId || ''))) return { status: 400, error: 'No se pudo: volvé a intentar.' }
  if (!usuario) return { status: 400, error: 'No se pudo: volvé a intentar.' }
  return deps.conMotor(marca, 'El crédito', async (pg) => {
    const [c] = (await pg.query('select empresa_id from cliente where id = $1', [body.clienteId])).rows
    if (!c) return { status: 404, error: 'No se pudo: volvé a intentar.' }
    const { ponerCredito } = await import('../motor/cuenta/cuenta.mjs')
    const r = await ponerCredito(pg, { empresa_id: c.empresa_id, cliente_id: body.clienteId, credito: body.credito === true, tope: body.tope ?? null, dias: body.dias ?? null, usuario })
    return r.ok ? { ok: true, credito: r.credito } : { status: 400, error: r.error?.mensaje ?? 'No se pudo marcar el crédito.' }
  })
}

/**
 * Cargar o corregir el WhatsApp / mail de UN cliente por su id (sólo admin: lo chequea el handler). El motor normaliza el
 * WhatsApp a 549 + 10 dígitos o lo rechaza (⛔ adivina: un número mal armado le escribe a otra persona) y ⛔ borra nada.
 * @param {{ marca: string, body: any, usuario: string|null }} p
 * @param {{ conMotor: Function }} deps
 */
export async function ponerContactoCliente({ marca, body, usuario }, deps) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Todavía no disponible.' }
  if (!UUID.test(String(body?.clienteId || ''))) return { status: 400, error: 'No se pudo: volvé a intentar.' }
  if (!usuario) return { status: 400, error: 'No se pudo: volvé a intentar.' }
  return deps.conMotor(marca, 'El contacto', async (pg) => {
    const [c] = (await pg.query('select empresa_id from cliente where id = $1', [body.clienteId])).rows
    if (!c) return { status: 404, error: 'No se pudo: volvé a intentar.' }
    const { ponerContactoCliente: poner } = await import('../motor/venta/cliente.mjs')
    const r = await poner(pg, { empresa_id: c.empresa_id, cliente_id: body.clienteId, whatsapp: body.whatsapp == null ? body.whatsapp : waParaMotor(body.whatsapp), email: body.email })
    return r.ok ? { ok: true, contacto: { whatsapp: r.cliente.whatsapp, email: r.cliente.email } } : { status: r.error?.codigo === 'FALTA_CLIENTE' ? 404 : 400, error: r.error?.mensaje ?? 'No se pudo guardar el contacto.' }
  })
}

// ── La cuenta corriente en el panel de WhatsApp (plan «BDI directo al ERP», Bruno 30-oct, fases 2 y 3) ──

/**
 * El interruptor del panel, `PANEL_CUENTA_CORRIENTE`: `1` = para todos los que tengan el permiso; una lista de usuarios
 * (`bruno,otro`) = sólo para ellos. 🔴 Mientras GN siga vivo un pago cargado acá ⛔ baja en GN ⇒ se prende primero sólo para
 * probar (Bruno/admin), ⛔ para Darío, hasta que Bruno lo acuerde. Apagado ⇒ el panel queda IDÉNTICO a hoy (la vista
 * contesta sin leer la base).
 * Cada persona se nombra por su usuario o su MAIL (quien entra con Google tiene mail).
 * @param {Record<string, string|undefined>} [env] @param {string|null|Array<string|null|undefined>} [usuario] usuario y/o mail
 */
export function panelCuentaPrendido(env = process.env, usuario = null) {
  const v = String(env.PANEL_CUENTA_CORRIENTE ?? '').trim()
  if (v === '1') return true
  const quienes = (Array.isArray(usuario) ? usuario : [usuario]).filter(Boolean).map((x) => String(x).trim().toLowerCase())
  if (!v || !quienes.length) return false
  const lista = v.toLowerCase().split(',').map((x) => x.trim()).filter(Boolean)
  return quienes.some((q) => lista.includes(q))
}

/**
 * ¿Se le abre el panel a este usuario? 🔑 Desde el CORTE de BDI (`erp_corte`), a todos los que tengan el permiso: se prende solo
 * (Bruno 31-oct: aparece «cuando pasemos BDI al ERP»; 1-nov: «todo con interruptor»). Antes, sólo con la variable (para probar).
 * Sin poder leer el corte ⇒ lo que diga la variable: ⛔ se abre a ciegas ni rompe el panel.
 * @param {string|null|Array<string|null|undefined>} [usuario]
 * @param {{ env?: Record<string, string|undefined>, cortes?: () => Promise<Record<string, string>> }} [o]
 * @returns {Promise<boolean>}
 */
export async function panelAbierto(usuario = null, { env = process.env, cortes = () => cortesDeCaja('bdi') } = {}) {
  if (panelCuentaPrendido(env, usuario)) return true
  try {
    return lineaEnErp(await cortes(), 'bdi')
  } catch (e) {
    console.error(`[panel] erp_corte: ${e && e.message}`)
    return false
  }
}

/**
 * La cuenta del cliente del CHAT, para el panel de WhatsApp de Darío (`components/panel/PanelWhatsApp.tsx`): sólo BDI (la
 * cuenta corriente es de BDI, Bruno 14-oct). Resuelve la ficha del motor por `gn_client_id` —el panel ya conoce el id de GN
 * del cliente— y, si ⛔ hay, por el WhatsApp del chat (`clientePorWhatsapp` del motor, sql/061); con más de una ficha por ese
 * número ⛔ elige: contesta `ambiguo`. Devuelve saldo, compras con saldo, últimos pagos y las cuentas con que se cobra (lo
 * mismo que `cuentaDeCliente`). 🔴 Lee el libro que diga `prueba` (⛔ el real fijo de `fichaDeCliente`): hoy BDI sólo tiene
 * el de PRUEBA. Cargar el pago va por `cobrar-cuenta` (`cobrarCuentaErp`), el mismo de ERP › Clientes.
 * Sin cliente (la solapa Pagos, sin chat) contesta sólo si está prendido.
 * @param {{ gnId?: string, tel?: string, prueba?: boolean, usuario?: string|null|Array<string|null|undefined> }} p
 * @param {{ conMotor: Function, prendido?: boolean, cortes?: () => Promise<Record<string, string>> }} deps
 */
export async function cuentaDelPanel({ gnId = '', tel = '', prueba: pedida = false, usuario = null }, deps) {
  if (!(deps.prendido ?? await panelAbierto(usuario))) return { prendido: false }
  const prueba = pedida && await libroDePruebaDelPanel({ cortes: deps.cortes })
  const gn = /^\d{1,12}$/.test(String(gnId)) ? String(gnId) : null
  const wa = String(waParaMotor(String(tel || '')) || '').replace(/\D/g, '').slice(0, 20)
  if (!gn && !wa) return { prendido: true, prueba, cliente: null }
  return deps.conMotor('bdi', 'La cuenta corriente', async (pg) => {
    // 🔴 Darío 25-nov: el cliente que nace en el ERP (creado al elegir cliente de un pedido) ⛔ tiene número de GN: el panel lo
    // conoce por su `id_espejo` (704.xxx, el mismo `coalesce` de `motor/crm/lectura.mjs`). Sin esto, desde otro número del chat
    // ⛔ aparecían ni el saldo ni el pedido, y tampoco se anotaba en «Quién compra».
    let clienteId = gn ? (await pg.query('select id::text from cliente where gn_client_id = $1::bigint or (gn_client_id is null and id_espejo = $1::bigint) order by (gn_client_id is null) limit 1', [gn])).rows[0]?.id ?? null : null
    const motorCliente = await import('../motor/venta/cliente.mjs')
    if (!clienteId && wa) {
      const { clientePorWhatsapp } = motorCliente
      if (typeof clientePorWhatsapp === 'function') {
        const encontrados = []
        for (const { empresa_id } of (await pg.query('select distinct empresa_id from cliente')).rows) {
          const r = await clientePorWhatsapp(pg, { empresa_id, whatsapp: wa })
          if (r.ok) encontrados.push(...r.clientes)
        }
        if (encontrados.length > 1) return { prendido: true, prueba, cliente: null, ambiguo: encontrados.length }
        clienteId = encontrados[0]?.id ?? null
      }
    }
    if (!clienteId) return { prendido: true, prueba, cliente: null }
    const { cuentaDe } = await import('../motor/cuenta/cuenta.mjs')
    const r = await cuentaDe(pg, { cliente_id: clienteId, marca: 'bdi', prueba })
    if (!r.ok) return { status: 409, error: r.error?.mensaje ?? 'No se pudo leer la cuenta.' }
    const ventas = nombresDeVentas(r.mayor)
    const pagos = r.mayor.renglones.filter((x) => x.tipo === 'pago').slice(-4).reverse()
      .map((x) => ({ fecha: x.fecha, monto: x.haber, detalle: x.detalle }))
    const cuentas = await pg.query(`select id, nombre, medio from cuenta_cobro where marca = 'bdi' and activa and medio not in ('saldo', 'cuenta') order by nombre`)
      .then((x) => x.rows).catch(() => [])
    // Las personas que compran por esta empresa (pedido de Darío §1, motor sql/061) y cuál es la del chat. Sin la 061 todavía
    // en la base (o sin el motor nuevo), la ficha sale igual, sin la lista.
    let personas = null
    if (typeof motorCliente.whatsappsDe === 'function') personas = await motorCliente.whatsappsDe(pg, { cliente_id: clienteId }).catch(() => null)
    const delChat = personas && wa ? personas.find((x) => x.whatsapp === motorCliente.numeroWhatsapp(wa)) ?? null : null
    return {
      prendido: true, prueba, hoy: r.hoy, cliente: r.cliente, linea: 'bdi', credito: r.credito,
      estado: { ...r.estado, pendientes: r.estado.pendientes.map((v) => ({ ...v, nombre: ventas.get(v.ref) ?? null })) },
      pagos, cuentas, ...(await destinosDeCobro('bdi', 'bdi', 'mayorista', { db: pg })),
      personas: personas?.map((x) => ({ id: x.id, whatsapp: x.whatsapp, nombre: x.nombre })) ?? null,
      delChat: delChat ? { id: delChat.id, nombre: delChat.nombre } : null,
    }
  })
}

/**
 * Anotar el número del chat a la empresa, con quién es (pedido de Darío §1): desde ahí ese número entra solo a ese cliente.
 * Un número de OTRA ficha ⛔ se pisa (409, lo dice el motor). Sólo BDI, detrás del mismo interruptor que la vista.
 * @param {{ body: any, usuario: string|null, quien?: any }} p @param {{ conMotor: Function, prendido?: boolean }} deps
 */
export async function anotarWhatsappPanel({ body, usuario, quien = usuario }, deps) {
  if (!(deps.prendido ?? await panelAbierto(quien))) return { status: 409, error: 'La cuenta corriente del panel está inactiva.' }
  if (!UUID.test(String(body?.clienteId || ''))) return { status: 400, error: 'No se pudo: volvé a intentar.' }
  if (!usuario) return { status: 400, error: 'Falta quién lo anota' }
  return deps.conMotor('bdi', 'Anotar el número', async (pg) => {
    const { anotarWhatsapp } = await import('../motor/venta/cliente.mjs')
    if (typeof anotarWhatsapp !== 'function') return { status: 409, error: 'Todavía no se pueden anotar números.' }
    const [c] = (await pg.query('select empresa_id from cliente where id = $1', [body.clienteId])).rows
    if (!c) return { status: 404, error: 'No se pudo: volvé a intentar.' }
    const r = await anotarWhatsapp(pg, { empresa_id: c.empresa_id, cliente_id: body.clienteId, whatsapp: waParaMotor(String(body.whatsapp ?? '')), nombre: body.nombre, usuario })
    if (r.ok) return { ok: true, persona: r.persona, yaEstaba: r.ya_estaba }
    return { status: r.error?.codigo === 'YA_ANOTADO' ? 409 : r.error?.codigo === 'FALTA_CLIENTE' ? 404 : 400, error: r.error?.mensaje ?? 'No se pudo anotar el número.' }
  })
}

/**
 * «¿Es de un cliente que ya tenés?» (pedido de Darío §1): las fichas del motor por nombre o CUIT/DNI, CON su id (para anotarle
 * el número del chat). La misma llave que la cuenta del panel.
 * @param {{ q?: string, usuario?: any }} p @param {{ conMotor: Function, prendido?: boolean }} deps
 */
const SIN_TILDE = (x) => `translate(lower(${x}), 'áéíóúüñàèìòù', 'aeiouunaeiou')`
/** Cada palabra tiene que estar en el nombre (sin tildes); un número largo busca en el WhatsApp o el documento. */
export const SQL_BUSCAR = `select id::text, nombre, doc from cliente
  where empresa_id = $1 and id <> '00000000-0000-4000-8000-00000000a001'
    and ((cardinality($2::text[]) > 0 and not exists (select 1 from unnest($2::text[]) w where ${SIN_TILDE('nombre')} not like '%' || w || '%'))
      or ($3::text <> '' and (regexp_replace(coalesce(whatsapp, ''), '\\D', '', 'g') like '%' || $3 || '%' or regexp_replace(coalesce(doc, ''), '\\D', '', 'g') like $3 || '%')))
  order by nombre limit 15`
/** @param {string} empresa @param {string} texto */
export function paramsBuscar(empresa, texto) {
  const plano = texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const palabras = plano.split(/\s+/).map((w) => w.replace(/[\\%_]/g, '')).filter((w) => /[a-z]/.test(w))
  const digitos = texto.replace(/\D/g, '')
  return [empresa, palabras, digitos.length >= 6 ? digitos.slice(-10) : '']
}

export async function clientesDelPanel({ q = '', usuario = null }, deps) {
  if (!(deps.prendido ?? await panelAbierto(usuario))) return { prendido: false }
  const texto = String(q || '').trim().slice(0, 80)
  if (texto.length < 2) return { prendido: true, clientes: [] }
  return deps.conMotor('bdi', 'Buscar el cliente', async (pg) => {
    const { buscarClientes } = await import('../motor/venta/cliente.mjs')
    const [m] = (await pg.query(`select empresa_id from marca where id = 'bdi'`)).rows
    if (!m) return { status: 409, error: 'La marca no está en Areben Gestión.' }
    // CUIT/DNI: el del motor. Nombre: SIN tildes, cada palabra en cualquier orden, y también por WhatsApp (Darío 18-nov:
    // «martinez meli» ⛔ encontraba a «María de la Paz Martínez Meli» y parecía que sólo se podía crear uno nuevo).
    if (/^[\d.\s-]+$/.test(texto) && texto.replace(/\D/g, '').length < 7) {
      const r = await buscarClientes(pg, { empresa_id: m.empresa_id, texto, limite: 15 })
      if (!r.ok) return { status: 400, error: r.error?.mensaje ?? 'No se pudo buscar.' }
      return { prendido: true, clientes: r.clientes.map((c) => ({ id: String(c.id), nombre: c.nombre, doc: c.doc ?? null })) }
    }
    const filas = await pg.query(SQL_BUSCAR, paramsBuscar(m.empresa_id, texto)).then((x) => x.rows)
    return { prendido: true, clientes: filas.map((c) => ({ id: String(c.id), nombre: c.nombre, doc: c.doc ?? null })) }
  })
}

/**
 * «Es nuevo» (Darío §1): la ficha nueva y el número del chat anotado en ella, juntos (o ninguno). 🔑 El CUIT/DNI es OPCIONAL
 * (Darío/Bruno 15-nov; antes, obligatorio desde el 31-oct): sin documento la ficha nace sólo con el nombre (`crearClienteSinDoc`)
 * y el documento se completa al facturar en la MISMA ficha; lo que evita la repetida es el número, que es de una sola ficha
 * (`anotarWhatsapp` ⇒ YA_ANOTADO, y se deshace todo). Con documento, como siempre: uno que YA tiene ficha ⛔ la renombra
 * (`guardarCliente` pisa el nombre) ⇒ 409 con esa ficha, para elegirla. 🔴 Detrás de la llave de ESCRIBIR (`VENTA_MAYORISTA_REAL`): mientras GN viva, la copia de GN da
 * de alta a sus clientes por su id de GN, sin documento ⇒ una ficha con CUIT hecha acá quedaría repetida.
 * @param {{ body: any, usuario: string|null, quien?: any }} p @param {{ conMotor: Function, prendido?: boolean, escribir?: boolean }} deps
 */
export async function clienteNuevoPanel({ body, usuario, quien = usuario }, deps) {
  if (!(deps.prendido ?? await panelAbierto(quien))) return { status: 409, error: 'La cuenta corriente del panel está inactiva.' }
  const escribir = deps.escribir ?? (await import('./_erp-pedido.js').then((m) => m.escribirPrendido()))
  if (!escribir) return { status: 409, error: 'Todavía no disponible.' }
  if (!usuario) return { status: 400, error: 'No se pudo: volvé a intentar.' }
  const nombre = String(body?.nombre ?? '').trim()
  if (!nombre) return { status: 400, error: 'Falta el nombre del cliente' }
  return deps.conMotor('bdi', 'Cliente nuevo', async (pg) => {
    const { anotarWhatsapp, crearClienteSinDoc, docValido, guardarCliente, numeroWhatsapp } = await import('../motor/venta/cliente.mjs')
    const crudo = String(body?.doc ?? '').trim()
    const doc = crudo ? docValido(crudo) : null
    if (crudo && !doc) return { status: 400, error: 'El documento es un DNI (7 u 8 números) o un CUIT válido (11)' }
    if (!numeroWhatsapp(waParaMotor(String(body?.whatsapp ?? '')))) return { status: 400, error: 'Falta el número del chat' }
    const [m] = (await pg.query(`select empresa_id from marca where id = 'bdi'`)).rows
    if (!m) return { status: 409, error: 'La marca no está en Areben Gestión.' }
    if (doc) {
      const [ya] = (await pg.query('select id::text, nombre from cliente where empresa_id = $1 and doc = $2', [m.empresa_id, doc])).rows
      if (ya) return { status: 409, error: `Ese documento ya es de ${ya.nombre}: buscalo y elegilo.`, existe: ya }
    }
    await pg.query('begin')
    try {
      const c = doc ? await guardarCliente(pg, { empresa_id: m.empresa_id, doc, nombre }) : await crearClienteSinDoc(pg, { empresa_id: m.empresa_id, nombre })
      if (!c.ok) { await pg.query('rollback'); return { status: 400, error: c.error?.mensaje ?? 'No se pudo cargar el cliente.' } }
      const w = await anotarWhatsapp(pg, { empresa_id: m.empresa_id, cliente_id: String(c.cliente.id), whatsapp: waParaMotor(String(body.whatsapp)), nombre: body.persona, usuario })
      if (!w.ok) { await pg.query('rollback'); return { status: w.error?.codigo === 'YA_ANOTADO' ? 409 : 400, error: w.error?.mensaje ?? 'No se pudo anotar el número.' } }
      await pg.query('commit')
      // El número del chat es también el WhatsApp de la ficha: es el que Logística recibe con el pedido (Darío 17-nov,
      // Lucila Reales quedó sin él). Después del commit: si falla, la ficha ya quedó creada igual.
      try {
        const { ponerContactoCliente } = await import('../motor/venta/cliente.mjs')
        await ponerContactoCliente(pg, { empresa_id: m.empresa_id, cliente_id: String(c.cliente.id), whatsapp: waParaMotor(String(body.whatsapp)) })
      } catch (e) { console.warn('[erp-clientes] cliente nuevo sin WhatsApp en la ficha:', e?.message) }
      return { ok: true, cliente: { id: String(c.cliente.id), nombre: c.cliente.nombre, doc: doc ?? null }, persona: w.persona }
    } catch (e) {
      await pg.query('rollback').catch(() => {})
      throw e
    }
  })
}

/**
 * Sacar a una persona de la empresa (dejó de estar): ⛔ se borra, sus pedidos viejos la siguen nombrando.
 * @param {{ body: any, usuario: string|null, quien?: any }} p @param {{ conMotor: Function, prendido?: boolean }} deps
 */
export async function sacarWhatsappPanel({ body, usuario, quien = usuario }, deps) {
  if (!(deps.prendido ?? await panelAbierto(quien))) return { status: 409, error: 'La cuenta corriente del panel está inactiva.' }
  if (!UUID.test(String(body?.id || ''))) return { status: 400, error: 'Falta el número' }
  if (!usuario) return { status: 400, error: 'Falta quién lo saca' }
  return deps.conMotor('bdi', 'Sacar el número', async (pg) => {
    const { sacarWhatsapp } = await import('../motor/venta/cliente.mjs')
    if (typeof sacarWhatsapp !== 'function') return { status: 409, error: 'Todavía no se pueden sacar números.' }
    const [w] = (await pg.query('select empresa_id from cliente_whatsapp where id = $1', [body.id])).rows
    if (!w) return { status: 404, error: 'No está ese número.' }
    const r = await sacarWhatsapp(pg, { empresa_id: w.empresa_id, id: body.id, usuario })
    return r.ok ? { ok: true, sacado: r.sacado } : { status: 400, error: r.error?.mensaje ?? 'No se pudo sacar el número.' }
  })
}

// ── La situación crediticia del cliente (BCRA, Central de Deudores; Bruno 31-oct) ──

/**
 * Las tres consultas PÚBLICAS del BCRA para un CUIT (`lib/erp/bcra.core.js`), en paralelo y con 12 s cada una. Sólo LEE y ⛔
 * guarda nada. Si la de deudas falla, contesta `{ ok: false, error }`; si fallan las otras dos, sale sin historia o sin cheques.
 * @param {string} cuit 11 dígitos @param {{ fetch?: typeof fetch }} [deps]
 */
export async function situacionBcra(cuit, { fetch: f = globalThis.fetch } = {}) {
  const pedir = async (ruta) => {
    try {
      const r = await f(`${BCRA_URL}/${ruta}${cuit}`, { signal: AbortSignal.timeout(12_000), headers: { Accept: 'application/json' } })
      return leerRespuestaBcra(r.status, await r.json().catch(() => null))
    } catch (e) {
      return { estado: 'error', mensaje: e?.name === 'TimeoutError' ? 'El BCRA no contestó.' : 'No se pudo hablar con el BCRA.' }
    }
  }
  const [deudas, historicas, cheques] = await Promise.all([pedir(''), pedir('Historicas/'), pedir('ChequesRechazados/')])
  return resumirBcra({ deudas, historicas: historicas.estado === 'error' ? null : historicas, cheques: cheques.estado === 'error' ? null : cheques })
}

/**
 * La línea del BCRA de la tarjeta de cuenta del panel: el CUIT sale de la FICHA del motor (⛔ del navegador). Sin CUIT de 11
 * dígitos (un DNI, o sin documento) contesta `sinCuit`. Detrás del mismo interruptor que la cuenta del panel.
 * @param {{ clienteId?: string, cuit?: string, usuario?: any }} p @param {{ conMotor: Function, prendido?: boolean, fetch?: typeof fetch }} deps
 */
export async function bcraDelPanel({ clienteId = '', cuit: cuitSuelto = '', usuario = null }, deps) {
  if (!(deps.prendido ?? await panelAbierto(usuario))) return { prendido: false }
  // Un CUIT SUELTO («Consultar un CUIT», o el recién traído del padrón de ARCA): sin ficha. Se valida el dígito ANTES de salir.
  if (cuitSuelto) {
    const c = String(cuitSuelto).replace(/\D/g, '')
    if (!cuitValido(c)) return { status: 400, error: 'Ese CUIT no es válido: revisá los números.' }
    return { prendido: true, cuit: c, ...(await situacionBcra(c, { fetch: deps.fetch })) }
  }
  if (!UUID.test(String(clienteId))) return { status: 400, error: 'No se pudo: volvé a intentar.' }
  const doc = await deps.conMotor('bdi', 'El documento del cliente', async (pg) =>
    (await pg.query('select doc from cliente where id = $1', [clienteId])).rows[0]?.doc ?? null)
  if (doc && typeof doc === 'object' && doc.status) return doc
  const cuit = cuitParaBcra(doc)
  if (!cuit) return { prendido: true, sinCuit: true }
  return { prendido: true, cuit, ...(await situacionBcra(cuit, { fetch: deps.fetch })) }
}
