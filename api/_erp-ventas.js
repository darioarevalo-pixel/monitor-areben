/**
 * ERP › Ventas (el PILOTO del diseño, `~/Documents/erp-monitor/diseno.md` §8): la LISTA con todas las ventas del motor
 * del período y lo que la base del motor ⛔ tiene todavía, leído de donde está (el cliente y la factura de GN del espejo,
 * el estado del pedido de `tn_orden`). Sólo LEE; las acciones (anular, NC, cambio) siguen por `api/_erp.js`.
 * Lo arma `lib/erp/ventas-lista.core.js`; lo llama `api/_erp.js` (`vista=ventas-lista` y `vista=venta-extra`).
 */

import { cambiosEnvioEnCurso } from './_erp-cambio-envio.js'
import { devolucionesPendientes } from './_erp-cancelar.js'
import { pagoDeCorreccion, diferenciaParaLaFicha } from './_erp-diferencia.js'
import { pagosConPrecios } from './_erp-descuento.js'
import { autorizarConPin } from './_erp-pin.js'
import { createClient } from '@supabase/supabase-js'
import { cfgDeMarca } from './_recepciones-base.js'
import { leerTodo } from '../lib/supabase/paginar.core.js'
import { baseFacturacion } from './_facturacion.js'
import { cuentasParaElegir, rangoDeDias } from '../lib/erp/venta.core.js'
import { chequeDelCobro } from './_erp-cheques.js'
import { armarFila, busquedaDelServidor, cruzaConGn, etapaDePedido, ventasDeTnSinNombre } from '../lib/erp/ventas-lista.core.js'
import { cortesDeCaja } from './_caja-corte.js'
import { ADMIN } from '../lib/erp/pedidos-tn.core.js'
import { configPg } from '../lib/pg.core.js'
import { TIPO_STOCK, alertasDelPedido } from '../lib/alertas/stock-cambio.core.js'
import { NOMBRE_DEPOSITO } from '../lib/erp/stock.core.js'

const MARCAS = ['bdi', 'zattia']
const TANDA = 300
const DIA = /^\d{4}-\d{2}-\d{2}$/

/**
 * De a tandas (un `in` largo ⛔ entra en la URL de PostgREST), TODAS A LA VEZ: la base de BDI está lejos de la función
 * (Oregón ↔ Virginia, ~70 ms por viaje) y en serie 962 ids eran 4 viajes uno detrás de otro (16-nov). Mismo orden de salida.
 */
async function enTandas(ids, fn) {
  const unicos = [...new Set(ids.filter((x) => x != null && x !== ''))]
  const tandas = []
  for (let i = 0; i < unicos.length; i += TANDA) tandas.push(unicos.slice(i, i + TANDA))
  return (await Promise.all(tandas.map(fn))).flat()
}

const gnIdDe = (v) => {
  const x = v.gn_sale_id ?? v.detalle?.gn_sale_id
  return x == null || x === '' ? null : String(x)
}
const tnIdDe = (v) => (v.origen === 'tn' ? String(v.origen_ref || '').split(':')[1] || null : null)

/** «B 0005-00012351» como lo imprime ARCA; la de homologación dice «(prueba)». */
export function numeroDeFactura(f) {
  const letra = { 1: 'A', 6: 'B', 3: 'Nota de crédito A', 8: 'Nota de crédito B' }[f.tipo] ?? String(f.tipo)
  const n = `${letra} ${String(f.pto_vta).padStart(4, '0')}-${String(f.numero ?? '').padStart(8, '0')}`
  return f.ambiente === 'produccion' ? n : `${n} (prueba)`
}

/** Las facturas del ERP (`facturas`, base de BDI) de esas ventas, autorizadas: id → { numero, tipo, cuando }. */
async function facturasDelErp(ids) {
  const filas = await enTandas(ids, async (t) => {
    const { data, error } = await baseFacturacion().from('facturas').select('id, ambiente, tipo, pto_vta, numero, creado_en, estado').in('id', t).eq('estado', 'autorizada')
    if (error) throw new Error(`facturas: ${error.message}`)
    return data
  })
  return new Map(filas.map((f) => [f.id, { numero: numeroDeFactura(f), nc: f.tipo === 3 || f.tipo === 8, cuando: f.creado_en }]))
}

/**
 * Lo que la venta trae de AFUERA del motor, para un lote de filas de `venta_ficha`: el espejo de GN (cliente, número,
 * estado del mayorista, factura) y el pedido de TN (estado, envío). Devuelve Maps por id.
 */
async function deAfuera(sb, ventas, cortes = null) {
  const tnIds = ventas.map(tnIdDe).filter(Boolean)
  // La copia de GN sólo para las de antes del corte (`cruzaConGn`): las nacidas en el ERP ⛔ están ahí.
  const deGn = ventas.filter((v) => cruzaConGn(v, cortes))
  const tnNumeros = deGn.map((v) => v.detalle?.tn?.numero).filter((x) => x != null).map(String)
  // Todo lo que ⛔ depende de otra lectura va A LA PAR (16-nov: en serie eran ~12 viajes, +2,3 s en BDI). Sólo la factura
  // de GN espera: necesita el id del espejo.
  const [gnPorId, gnPorTn, ordenes, erp, filasPedido, filasMl] = await Promise.all([
    enTandas(deGn.map(gnIdDe), async (t) => {
      const { data, error } = await sb.from('ventas').select('id, number, client_name, sale_state').in('id', t)
      if (error) throw new Error(`ventas: ${error.message}`)
      return data
    }),
    enTandas(tnNumeros, async (t) => {
      const { data, error } = await sb.from('ventas').select('id, number, client_name, tn_order').in('tn_order', t)
      if (error) throw new Error(`ventas de Tienda Nube: ${error.message}`)
      return data
    }),
    enTandas(tnIds, async (t) => {
      const { data, error } = await sb.from('tn_orden').select('tienda, tn_id, numero, estado, envio_tipo, creada_en, actualizada_en').in('tn_id', t)
      if (error) throw new Error(`tn_orden: ${error.message}`)
      return data
    }),
    facturasDelErp(ventas.flatMap((v) => (v.facturas || []).map((f) => f.factura_id))),
    // La etapa del pedido mayorista. Si la tabla ⛔ responde (Zattia ⛔ vende mayorista), la lista sigue sin ella.
    enTandas(ventas.filter((v) => v.origen === 'mayorista' && !v.prueba).map((v) => String(v.id)), async (t) => {
      const { data, error } = await sb.from('pedido_mayorista').select('venta_id, a_preparar_en, preparacion_en, preparado_en, despachado_en, anulado_en').in('venta_id', t)
      return error ? [] : data
    }),
    // Mercado Libre: el estado lo publica Logística (`GET /orders`, canal `mercadolibre`) y el motor lo guarda en `logistica_pedido`;
    // su `external_id` es el PACK (medido 14-nov: venta 2038 ⇔ pack 2000016018734109). Si la tabla ⛔ responde, la lista sigue sin él.
    enTandas([...new Set(ventas.filter((v) => v.origen === 'ml').flatMap(clavesMl))], async (t) => {
      const { data, error } = await sb.from('logistica_pedido').select('negocio, external_id, estado').eq('canal', 'mercadolibre').in('external_id', t)
      return error ? [] : data
    }),
  ])
  const gn = new Map(gnPorId.map((g) => [String(g.id), g]))
  const porTn = new Map(gnPorTn.map((g) => [String(g.tn_order), g]))
  const orden = new Map(ordenes.map((o) => [String(o.tn_id), o]))
  const deVenta = (v) => gn.get(gnIdDe(v)) || (v.detalle?.tn?.numero != null ? porTn.get(String(v.detalle.tn.numero)) : null) || null
  const idsGn = ventas.map((v) => deVenta(v)?.id).filter((x) => x != null)
  const facturasGn = await enTandas(idsGn.map(String), async (t) => {
    const { data, error } = await sb.from('ventas_factura_gn').select('venta_id, numero, fecha').in('venta_id', t)
    if (error) throw new Error(`ventas_factura_gn: ${error.message}`)
    return data
  })
  const facGn = new Map(facturasGn.map((f) => [String(f.venta_id), f]))
  const pedidos = new Map(filasPedido.map((p) => [String(p.venta_id), p]))
  const ml = new Map(filasMl.map((l) => [`${l.negocio}:${l.external_id}`, l.estado]))
  const deMl = (v) => clavesMl(v).map((k) => ml.get(`${v.marca}:${k}`)).find(Boolean) ?? null
  return { pedido: (v) => etapaDePedido(pedidos.get(String(v.id))), ml: deMl, deVenta, orden: (v) => orden.get(tnIdDe(v)) || null, facGn: (g) => (g ? facGn.get(String(g.id)) || null : null), erp }
}

/** `pendienteDeVentas` del motor (§16) → { venta_id: $ }. Si falla, la lista sigue con lo que dejó a cuenta (dicho en la ficha). */
async function leerPendientes(marca, ids) {
  const m = await moduloDelMotor('cuenta')
  const r = await conPg(marca, async (db) => m.pendienteDeVentas(db, { venta_ids: ids })).catch(() => null)
  return r?.ok ? r.pendientes : {}
}

/**
 * Las cuentas con las que se puede COBRAR una venta de esa línea (`cuenta_cobro`): ⛔ «Saldo a favor» ni «Cuenta corriente»
 * (`registrarPagoACuenta` las rechaza: ⛔ es plata que entra).
 */
async function cuentasDeCobro(sb, linea) {
  const { data, error } = await sb.from('cuenta_cobro').select('id, nombre, medio').eq('marca', linea).eq('activa', true).not('medio', 'in', '(saldo,cuenta)').order('nombre')
  if (error) return []
  return data
}

/**
 * Adónde va la plata de cada medio en el canal de la venta (ERP › Cuentas, sql/019): las rutas y las cuentas REALES activas.
 * «Corregir medio» muestra la de la ruta y deja elegir otra como excepción. Sin la 019 ⇒ vacías.
 */
export async function destinosDeCobro(marca, linea, canal, deps) {
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conPg(marca, fn)
  const r = await correr(async (db) => {
    const [{ hay }] = (await db.query(`select to_regclass('public.ruta_cobro') is not null as hay`)).rows
    if (!hay) return { rutas: [], cuentasReales: [] }
    const [rutas, cuentasReales] = await Promise.all([
      db.query('select marca, canal, medio, cuenta_real_id::text, desde from ruta_cobro where marca = $1 and canal = $2', [linea, canal]),
      db.query('select id::text, titular, nombre, banco from cuenta_real where activa order by titular, banco, nombre'),
    ])
    return { rutas: rutas.rows, cuentasReales: cuentasReales.rows }
  }).catch(() => null)
  return r && !r.status && Array.isArray(r.rutas) ? r : { rutas: [], cuentasReales: [] }
}

/** La última nota vigente de la vista (`notas`, por fecha) como la lee la lista: texto y de dónde vino. */
function notaVigente(notas) {
  const n = Array.isArray(notas) && notas.length ? notas[notas.length - 1] : null
  return n ? { id: n.id, texto: n.texto, de: deDondeNota(n) } : null
}

/** Con qué número la conoce Logística: el pack y, si la orden vino suelta, la orden. */
const clavesMl = (v) => [v.detalle?.ml?.pack, ...(v.detalle?.ml?.ordenes ?? [])].filter((x) => x != null).map(String)

/** La fila cruda que entiende `armarFila`. */
export function filaCruda(v, a, numeros) {
  const g = a.deVenta(v)
  const o = a.orden(v)
  const fg = a.facGn(g)
  const fe = (v.facturas || []).map((f) => a.erp.get(f.factura_id)).filter((f) => f && !f.nc)[0]
  return {
    kind: 'venta', id: v.id, numero: v.numero, linea: v.marca, tipo: v.tipo, estado: v.estado, origen: v.origen,
    canal: v.canal, deposito: v.deposito, total: v.total, prueba: v.prueba, usuario: v.vendedor || v.usuario, ocurridaEn: v.ocurrida_en, tnCreadaEn: o?.creada_en ?? null,
    nota: notaVigente(v.notas), entrega: v.entrega ?? null, clienteId: v.cliente_id ?? null, vueltaPendiente: a.vueltas.get(v.id) ?? null,
    cliente: v.cliente, clienteGn: g?.client_name ?? null, gnNumero: g?.number ?? null, gnEstado: v.detalle?.sale_state ?? g?.sale_state ?? null,
    tnNumero: v.detalle?.tn?.numero ?? o?.numero ?? null, tnEstado: o?.estado ?? null, pedidoEtapa: a.pedido(v), mlEstado: a.ml ? a.ml(v) : null, envioTipo: v.detalle?.cobro_erp?.retira_local ? 'pickup' : o?.envio_tipo ?? null, // cobrado en el local sin envío (Bruno 2-dic, #168) ⇒ retira
    pagos: (v.pagos || []).map((p) => ({ medio: p.medio, cuenta: p.cuenta, monto: Number(p.monto) })),
    facturaErp: fe?.numero ?? null, facturaGn: fg?.numero ?? null, tieneCambio: v.tiene_cambio,
    pendiente: v.pendiente ?? null,
    originalNumero: v.venta_original_id ? numeros.get(v.venta_original_id) ?? null : null,
    link: o && ADMIN[o.tienda] ? `${ADMIN[o.tienda]}/orders/${o.tn_id}` : null,
  }
}

/** Lo que suma la 027 (§16) a `venta_ficha`: lo editable y `notas` (las vigentes, jsonb por fecha). */
const COLUMNAS_027 = 'vendedor, entrega, facturar, notas'
const COLUMNAS_LISTA = 'id, numero, cliente_id, marca, tipo, estado, origen, origen_ref, canal, deposito, total, prueba, usuario, ocurrida_en, gn_sale_id, detalle, pagos, facturas, cliente, tiene_cambio, venta_original_id'

/** Las ventas con la diferencia de un «Cambiar producto» sin cerrar: id → `{ pendiente, forma, pide_plata_en }`. Sin la sql/105, ninguna. */
async function diferenciasPendientes(sb, ids = null) {
  // Con `ids` (una venta: la ficha de Posventa) se filtra: la vista entera tarda 1,3-2,5 s y filtrada ~0,3 s (medido 21-dic).
  const q = sb.from('venta_diferencia_vigente').select('venta_id, pendiente, forma, pide_plata_en').eq('prueba', false).or('pendiente.gt.0.01,pendiente.lt.-0.01')
  const r = await (ids ? q.in('venta_id', ids) : q).limit(1000)
  if (r.error) {
    if (r.error.code !== '42P01' && r.error.code !== 'PGRST205') console.error('[erp] ventas: diferencias', r.error.message)
    return new Map()
  }
  return new Map(r.data.map((d) => [d.venta_id, { ...d, pendiente: Number(d.pendiente) }]))
}

/**
 * Las ventas propias del período (días argentinos, `desde`..`hasta` inclusive) + los pedidos de TN sin pagar (los
 * abiertos HOY, de cualquier fecha: `pedidos` ya leídos por `pedidosSinPagar`), armadas para la lista.
 */
export async function listaDeVentas({ marca, desde, hasta, pedidos = [], tnLeidaEn = null, linea = '', ids = null }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  // La línea (Stunned / Zattia) se corta ACÁ: en Stunned se bajaban las ~1.250 ventas del mes de Zattia para mostrar 34 (29-oct, 6,3 s).
  if (linea && !(marca === 'zattia' && ['zattia', 'stunned'].includes(linea))) return { status: 400, error: 'Línea inválida' }
  // Con `ids` (lo que encontró el buscador fuera del período, `buscarEnVentas`) se arman ESAS, sin período ni pedidos.
  if (!ids && (!DIA.test(String(desde || '')) || !DIA.test(String(hasta || '')) || desde > hasta)) return { status: 400, error: 'Período inválido' }
  const sb = deps.sb || (() => { const { url, key } = cfgDeMarca(marca); return createClient(url, key) })()
  const r = rangoDeDias(desde, hasta)
  const t0 = Date.now(), tiempos = {}
  // Los cortes (cacheados 5 min, `_caja-corte.js`) a la par de las ventas: sin ellos se cruza todo con la copia de GN.
  const cortesP = deps.cortes !== undefined ? Promise.resolve(deps.cortes) : deps.sb ? Promise.resolve(null) : cortesDeCaja(marca).catch(() => null)
  const marcar = (k) => { tiempos[k] = Date.now() - t0 }
  // 🔑 Las de PRUEBA ⛔ entran nunca, ni con filtro (Bruno, 23-nov: «que queden ocultos y sin filtro, no tiene sentido verlos
  // dos veces»): cada venta del paralelo ya está como la real traída de GN (Zattia 2→21-nov: 672 de prueba junto a 722 `gn`).
  const deLinea = (q) => (linea ? q.eq('marca', linea) : q).eq('prueba', false)
  const leer = (cols) => leerTodo(sb, 'venta_ficha', (q) => deLinea(ids ? q.select(cols).in('id', ids) : q.select(cols).gte('ocurrida_en', r.desde).lt('ocurrida_en', r.hasta)).order('ocurrida_en', { ascending: false }).order('id'))
  // Lo que ⛔ mira el mes (vueltas, devoluciones, diferencias, cambios con envío) se lee A LA PAR de las ventas (21-dic): eran cuatro
  // lecturas en fila (~2,5 s en caliente) que ⛔ dependen entre sí ni de las ventas. Con `ids` (el buscador, la ficha de Posventa) se
  // leen las de ESAS ventas donde se puede: la fila tiene que salir igual que en la lista.
  const extras = Promise.all([
    deps.sb ? { data: [] } : ids ? sb.from('venta_vuelta_pendiente').select('venta_id, vuelta').in('venta_id', ids) : sb.from('venta_vuelta_pendiente').select('venta_id, vuelta'),
    // «Pendiente de devolución» (Bruno 14-dic, motor sql/104): también de cualquier mes, hasta que Administración la registra.
    deps.sb ? new Map() : devolucionesPendientes(sb),
    // La DIFERENCIA de un «Cambiar producto» sin cerrar (Bruno 14-dic, motor sql/105): tampoco mira el mes («Pendientes»).
    deps.sb && !deps.diferencias ? new Map() : (deps.diferencias ?? diferenciasPendientes)(sb, ids),
    // Los cambios con envío en curso (sql/106): sólo para quien los ve (`deps.conCambiosEnvio`), tampoco miran el mes.
    deps.conCambiosEnvio ? cambiosEnvioEnCurso(sb) : new Map(),
  ])
  extras.catch(() => {}) // si las ventas tiran antes, el rechazo ⛔ queda suelto; el await de abajo lo sigue tirando
  // Con la 027 la vista trae lo editable y las notas vigentes; sin ella (otra base, antes de aplicarla) sigue con lo de antes.
  const ventas = await leer(`${COLUMNAS_LISTA}, ${COLUMNAS_027}`).catch(() => leer(COLUMNAS_LISTA))
  marcar('ventas')
  // §17: las anuladas que esperan el desarme (o volver) entran SIEMPRE, sean del mes que sean: hasta escanearlas, alguien
  // tiene que hacer algo. Sin la 028 (otra base) la vista ⛔ está y ⛔ hay ninguna.
  const [pendientes028, aDevolver, diferencias, cambiosEnvio] = await extras
  marcar('pendientes')
  const vueltas = new Map((pendientes028.error ? [] : pendientes028.data).map((x) => [x.venta_id, x.vuelta]))
  const delPeriodo = new Set(ventas.map((v) => v.id))
  const fuera = [...new Set([...vueltas.keys(), ...(ids ? [] : aDevolver.keys()), ...(ids ? [] : diferencias.keys()), ...(ids ? [] : cambiosEnvio.keys())])].filter((id) => !ventas.some((v) => v.id === id))
  if (fuera.length) ventas.push(...await enTandas(fuera, (t) => leerTodo(sb, 'venta_ficha', (q) => deLinea(q.select(COLUMNAS_LISTA).in('id', t)).order('id'))))
  const numeros = new Map(ventas.map((v) => [v.id, v.numero]))
  const faltan = ventas.map((v) => v.venta_original_id).filter((id) => id && !numeros.has(id))
  for (const o of await enTandas(faltan, async (t) => (await sb.from('venta').select('id, numero').in('id', t)).data || [])) numeros.set(o.id, o.numero)
  // Lo de afuera y el saldo van A LA PAR (16-nov): uno lee PostgREST y el otro la base directa, ⛔ dependen entre sí.
  // `afuera` y `saldos` quedan marcados cuando termina CADA uno (desde el principio, como los demás tramos).
  // El saldo REAL (§16): sólo de las que dejaron algo a cuenta (las demás ⛔ deben nada: Σ pagos = total).
  const aCuenta = ventas.filter((v) => (v.pagos || []).some((p) => p.medio === 'cuenta')).map((v) => v.id)
  const queSabe = queSabeElMotor()
  const [afuera, puede, pendientes] = await Promise.all([
    cortesP.then((cortes) => deAfuera(sb, ventas, cortes)).then((x) => { marcar('afuera'); return x }),
    queSabe,
    queSabe.then((p) => (p.cobrar && aCuenta.length && !deps.sb ? leerPendientes(marca, aCuenta) : {})).then((x) => { marcar('saldos'); return x }),
  ])
  const a = { ...afuera, vueltas }
  for (const v of ventas) if (v.id in pendientes) v.pendiente = pendientes[v.id]
  // Una venta de TN sin nombre ni del ERP ni de GN (Stunned no tiene GN detrás) ⛔ queda «sin nombre» para siempre: se lee de TN EN VIVO,
  // como el pedido sin pagar (Bruno, 26-oct). Desde la sql/059 del motor la venta `tn` nace con la ficha del comprador ⇒ esto
  // queda para las que todavía ⛔ la tienen.
  const crudas = ventas.map((v) => ({ ...filaCruda(v, a, numeros), origen_ref: v.origen_ref, aDevolver: aDevolver.get(v.id) ?? 0, diferencia: diferencias.get(v.id) ?? null, cambioEnvio: cambiosEnvio.get(v.id) ?? null, fueraDelPeriodo: !delPeriodo.has(v.id) }))
  const sinNombre = deps.compradores ? ventasDeTnSinNombre(crudas) : []
  if (sinNombre.length) {
    const nombres = await deps.compradores(sinNombre.map(({ tienda, tnId }) => ({ tienda, tnId })))
    for (const { i, tienda, tnId } of sinNombre) crudas[i].clienteTn = nombres.get(`${tienda}/${tnId}`) ?? null
  }
  marcar('nombres_tn')
  // Los pedidos pueden llegar como promesa (el handler los lee a la par de las ventas).
  ;[pedidos, tnLeidaEn] = await Promise.all([pedidos, tnLeidaEn])
  marcar('espera_pedidos')
  const filas = [
    ...crudas.map((c) => armarFila(c)),
    ...pedidos.filter((p) => !linea || p.tienda === linea).map((p) => armarFila({
      kind: 'pedido', tienda: p.tienda, tnId: p.tnId, tnNumero: p.numero, creadaEn: p.creadaEn, total: p.total, link: p.link, unidades: p.unidades,
      dias: p.dias, medio: p.medio, gateway: p.gateway, prendas: p.prendas, entregadoSinCobrar: !!p.entregadoSinCobrar, paraCancelar: !!p.paraCancelar, paraDesarmar: !!p.paraDesarmar, estado: p.estado ?? null, clienteGn: null, clienteTn: p.comprador ?? null,
    })),
  ]
  return { filas, desde, hasta, puede, tnLeidaEn, tiempos }
}

/**
 * «Todas las fechas» (Bruno 9-dic-2026: «directamente el listado que sea sin este mes, la vista general de ventas sin filtro»):
 * las `limite` ventas anteriores a `antes` (ISO), la más nueva primero, armadas como las de la lista. La pantalla pide primero
 * el mes (la MISMA lectura de siempre: el resumen sale de ahí) y, detrás, éstas; «Ver más» pide las siguientes.
 * 🔴 ⛔ se lee todo junto: BDI tiene 34.148 ventas y el mes solo ya tarda ~4 s.
 */
export async function ventasAnteriores({ marca, linea = '', antes, limite = 300 }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (linea && !(marca === 'zattia' && ['zattia', 'stunned'].includes(linea))) return { status: 400, error: 'Línea inválida' }
  if (!antes || Number.isNaN(Date.parse(String(antes)))) return { status: 400, error: 'Fecha inválida' }
  const n = Math.min(Math.max(Number(limite) || 300, 1), 500)
  const sb = deps.sb || (() => { const { url, key } = cfgDeMarca(marca); return createClient(url, key) })()
  let q = sb.from('venta').select('id').eq('prueba', false).lt('ocurrida_en', new Date(String(antes)).toISOString())
  if (linea) q = q.eq('marca', linea)
  const { data, error } = await q.order('ocurrida_en', { ascending: false }).order('id').limit(n)
  if (error) throw new Error(`venta: ${error.message}`)
  if (!data.length) return { filas: [], hayMas: false }
  const l = await listaDeVentas({ marca, linea, ids: data.map((x) => x.id) }, { ...deps, sb })
  if (l.status) return l
  return { filas: l.filas, hayMas: data.length === n }
}

/** Sin tildes, del lado de la base (sin `unaccent`): las mismas que saca `normal` de lo escrito. */
const SIN_TILDES = (x) => `translate(lower(${x}), 'áéíóúüàèìòùâêîôû', 'aeiouuaeiouaeiou')`

/**
 * El buscador de Ventas en TODAS las fechas (Bruno 9-dic-2026, «el buscador quedó raro»). Cada palabra tiene que estar en
 * la venta, en cualquier orden. Un NÚMERO va entero: el de la venta, el del pedido de Tienda Nube o el final de la factura
 * de Gestión Nube; con 7 cifras o más, también el DNI / CUIT del cliente. Con letras: el cliente, el producto (nombre,
 * talle o color, SKU). Si lo escrito lleva letras, un número también puede ser del producto («maple 17» ⇒ iPhone 17). Lo del
 * producto se lee en un MISMO renglón: «maple 17 pro» ⛔ trae un mayorista con MAPLE 18 Pro y otra funda 17 (9-dic).
 * ⛔ busca en la nota ni en la factura del ERP: ésas las encuentra la lista del período.
 * 📏 9-dic, en producción (sólo lectura): 0,2 a 0,4 s en BDI (34.148 ventas) y en Zattia (30.902).
 */
const SQL_BUSCAR = `
with p as (select w, w ~ '^[0-9]+$' as num, '%' || w || '%' as l from unnest($1::text[]) w),
prod as (
  select p.w, pr.id as product_id, null::bigint as size_id from p join producto pr on (not p.num or $2) and ${SIN_TILDES('pr.nombre')} like p.l
  union select p.w, va.product_id, va.size_id from p join variante va on (not p.num or $2) and (${SIN_TILDES('va.talle')} like p.l or lower(va.sku) like p.l)
),
porw as (
  select p.w, v.id from p join venta v on p.num and length(p.w) <= 12 and v.numero = p.w::bigint
  union select p.w, v.id from p join venta v on p.num and v.detalle->'tn'->>'numero' = p.w
  union select p.w, v.id from p join ventas_factura_gn f on p.num and f.numero ~ ('[-\\s]0*' || p.w || '$') join venta v on v.gn_sale_id = f.venta_id
  union select p.w, v.id from p join cliente c on (not p.num and ${SIN_TILDES('c.nombre')} like p.l) or (p.num and length(p.w) >= 7 and regexp_replace(c.doc, '\\D', '', 'g') like p.l) join venta v on v.cliente_id = c.id
),
lw as (select prod.w, l.id as lid, l.venta_id from prod join venta_linea l on l.product_id = prod.product_id and (prod.size_id is null or l.size_id = prod.size_id)),
ok as (
  select id from porw group by id having count(distinct w) = (select count(*) from p)
  union
  select x.venta_id from (
    select lid, venta_id, w from lw
    union select r.lid, r.venta_id, porw.w from (select distinct lid, venta_id from lw) r join porw on porw.id = r.venta_id
  ) x group by x.lid, x.venta_id having count(distinct x.w) = (select count(*) from p)
)
select v.id, v.ocurrida_en from ok join venta v on v.id = ok.id
where not v.prueba and ($3::text is null or v.marca = $3)
order by v.ocurrida_en desc limit 2001`

/**
 * Lo que encontró el buscador: los ids de las del período (la pantalla ya las tiene: las suma aunque su fila ⛔ lea el
 * texto) y las 100 más nuevas de OTRAS fechas, armadas como las de la lista.
 * @returns {Promise<{ ids: string[], filas: any[], cortado: boolean } | { status: number, error: string }>}
 */
export async function buscarEnVentas({ marca, linea = '', q, desde, hasta }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (linea && !(marca === 'zattia' && ['zattia', 'stunned'].includes(linea))) return { status: 400, error: 'Línea inválida' }
  if (!DIA.test(String(desde || '')) || !DIA.test(String(hasta || '')) || desde > hasta) return { status: 400, error: 'Período inválido' }
  const palabras = busquedaDelServidor(q)
  if (!palabras) return { ids: [], filas: [], cortado: false }
  const conLetras = palabras.some((w) => !/^\d+$/.test(w))
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conPg(marca, fn)
  const r = await correr(async (db) => (await db.query(SQL_BUSCAR, [palabras, conLetras, linea || null])).rows)
  if (r?.status) return r
  const rango = rangoDeDias(desde, hasta)
  const enRango = (x) => { const t = new Date(x.ocurrida_en).toISOString(); return t >= rango.desde && t < rango.hasta }
  const ids = r.filter(enRango).map((x) => x.id)
  const otras = r.filter((x) => !enRango(x)).slice(0, 100).map((x) => x.id)
  const cortado = r.length > 2000 || r.filter((x) => !enRango(x)).length > 100
  if (!otras.length) return { ids, filas: [], cortado }
  const l = await listaDeVentas({ marca, linea, ids: otras }, deps)
  if (l.status) return l
  return { ids, filas: l.filas, cortado }
}

/**
 * Las funciones del §16 en la copia del motor del monitor (`scripts/traer-motor.mjs`). 🔴 Rutas LITERALES: con la ruta
 * en una variable, Vercel ⛔ mete el archivo en la función. Si la copia todavía ⛔ lo trae, null.
 */
async function moduloDelMotor(cual) {
  try {
    if (cual === 'correccion') return await import('../motor/venta/correccion.mjs')
    if (cual === 'correccion-medio') return await import('../motor/venta/correccion-medio.mjs')
    return cual === 'ficha' ? await import('../motor/venta/ficha.mjs') : await import('../motor/cuenta/cuenta.mjs')
  } catch {
    return null
  }
}

/**
 * Lo que las acciones del piloto necesitan del motor (contrato §16, lo arma A) y si ya está en la copia del monitor:
 * sin la función, la pantalla dibuja la ventana y dice que espera al motor (⛔ inventa un camino).
 */
export async function queSabeElMotor() {
  const [ficha, cuenta, correccion, medio] = await Promise.all([moduloDelMotor('ficha'), moduloDelMotor('cuenta'), moduloDelMotor('correccion'), moduloDelMotor('correccion-medio')])
  return {
    corregir: typeof correccion?.corregirPrecio === 'function',
    corregirProductos: typeof correccion?.corregirProductos === 'function',
    corregirMedio: typeof medio?.corregirMedioCobro === 'function',
    editar: typeof ficha?.editarVenta === 'function',
    notas: typeof ficha?.agregarNota === 'function',
    cobrar: typeof cuenta?.pendienteDeVentas === 'function' && typeof cuenta?.registrarPagoACuenta === 'function',
  }
}

export const ESPERA_AL_MOTOR = 'Todavía no disponible.'

const PG_DE_MARCA = { bdi: 'DATABASE_URL_BDI', zattia: 'DATABASE_URL_ZATTIA' }

/** La conexión del motor de la marca (como `conMotor` de `api/_erp.js`): sin la variable, 409 dicho. */
async function conPg(marca, fn) {
  const conexion = process.env[PG_DE_MARCA[marca]]
  if (!conexion) {
    console.error(`[erp] ventas: falta ${PG_DE_MARCA[marca]} en este servidor`)
    return { status: 409, error: 'Todavía no disponible.' }
  }
  const { default: pg } = await import('pg')
  const db = new pg.Client({ ...configPg(conexion), connectionTimeoutMillis: 5000, statement_timeout: 15000 })
  try {
    await db.connect()
    return await fn(db)
  } finally {
    await db.end().catch(() => {})
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** El texto de un error del motor para la pantalla (el código va entre paréntesis para quien lo reporte). */
// Lo que el motor rechaza por la ENTRADA (p. ej. «Cheque» sin sus datos) es 400, como lo que frena el handler antes; lo demás, 409.
const errorDe = (e) => ({ status: e.codigo === 'NO_ENCONTRADA' ? 404 : e.codigo === 'ENTRADA_INVALIDA' ? 400 : 409, error: `${e.mensaje || 'Areben Gestión no lo aceptó.'} (${e.codigo})` })

/** Editar lo que ⛔ mueve stock ni plata (contrato §16): cliente, vendedor, entrega, datos para facturar. */
export async function editarVentaErp({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!UUID.test(String(body?.ventaId || ''))) return { status: 400, error: 'Venta inválida' }
  const m = deps.ficha || await moduloDelMotor('ficha')
  if (typeof m?.editarVenta !== 'function') return { status: 409, error: ESPERA_AL_MOTOR }
  const c = body.cambios || {}
  const cambios = {}
  for (const k of ['cliente_id', 'vendedor', 'entrega', 'facturar']) if (k in c) cambios[k] = c[k]
  const doc = body.clienteDoc == null ? null : String(body.clienteDoc).replace(/\D/g, '')
  if (doc != null && !/^\d{7,11}$/.test(doc)) return { status: 400, error: 'El DNI o CUIT del cliente no es válido.' }
  if (!Object.keys(cambios).length && doc == null) return { status: 400, error: 'No hay nada para guardar.' }
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conPg(marca, fn)
  return correr(async (db) => {
    // La pantalla elige al cliente por su documento (la ficha de `cliente`, §11): acá se vuelve su id, de la MISMA empresa.
    if (doc != null) {
      const [c] = (await db.query('select c.id::text from cliente c join venta v on v.empresa_id = c.empresa_id where v.id = $1 and c.doc = $2 limit 1', [body.ventaId, doc])).rows
      if (!c) return { status: 409, error: 'Ese documento no es de ningún cliente.' }
      cambios.cliente_id = c.id
    }
    const r = await m.editarVenta(db, { venta_id: body.ventaId, cambios, usuario })
    return r.ok ? { ok: true, ediciones: r.ediciones } : errorDe(r.error)
  })
}

/**
 * Corregir el precio de una venta hecha, caso 1 (motor sql/036): una corrección inmutable, ⛔ mueve plata. Devuelve el total
 * nuevo, lo cobrado y la diferencia para resolver a mano. Con factura, anulada o con cambio, el motor la rechaza.
 */
export async function corregirPrecioErp({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!UUID.test(String(body?.ventaId || ''))) return { status: 400, error: 'Venta inválida' }
  const motivo = String(body?.motivo ?? '').trim()
  if (!motivo) return { status: 400, error: 'Escribí el motivo.' }
  const lineas = Array.isArray(body?.lineas) ? body.lineas.map((l) => ({ n: Number(l?.n), precio: Number(l?.precio) })) : []
  if (!lineas.length || lineas.some((l) => !Number.isInteger(l.n) || !Number.isFinite(l.precio) || l.precio < 0)) return { status: 400, error: 'Los precios son números desde 0.' }
  const m = deps.correccion || await moduloDelMotor('correccion')
  if (typeof m?.corregirPrecio !== 'function') return { status: 409, error: ESPERA_AL_MOTOR }
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conPg(marca, fn)
  return correr(async (db) => {
    // Una venta de la Caja: la cuenta con los precios nuevos (el % de la forma de pago se rehace; motor sql/129). Si ⛔, como siempre.
    const pagos = await (deps.pagosConPrecios ?? pagosConPrecios)(db, { marca, ventaId: body.ventaId, precios: lineas })
    const r = await m.corregirPrecio(db, { venta_id: body.ventaId, motivo, usuario, lineas, ...(pagos ? { pagos } : {}) })
    return r.ok ? { ok: true, correccion: r.correccion } : errorDe(r.error)
  })
}

/**
 * Corregir los PRODUCTOS de una venta hecha, con el MISMO número (motor sql/088, Bruno 16/18-nov): sacar o bajar renglones y
 * agregar prendas. El motor agrega líneas (⛔ edita) con su movimiento en el depósito de la venta, compara el total nuevo con lo
 * cobrado y frena lo que ⛔ se corrige acá (factura, cambio, TN/ML, mayorista, a cuenta). `ref` = el reintento del mismo guardado.
 */
export async function corregirProductosErp({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!UUID.test(String(body?.ventaId || ''))) return { status: 400, error: 'Venta inválida' }
  const motivo = String(body?.motivo ?? '').trim()
  if (!motivo) return { status: 400, error: 'Escribí el motivo.' }
  const ref = String(body?.ref ?? '').trim()
  if (ref.length < 8 || ref.length > 80) return { status: 400, error: 'Falta el identificador del guardado.' }
  const entero = (x) => Number.isInteger(x) && x > 0
  const sacar = Array.isArray(body?.sacar) ? body.sacar.map((s) => ({ linea_id: String(s?.lineaId ?? ''), cantidad: Number(s?.cantidad) })) : []
  const agregar = Array.isArray(body?.agregar) ? body.agregar.map((a) => ({ product_id: Number(a?.producto), size_id: Number(a?.talle), cantidad: Number(a?.cantidad), precio: Number(a?.precio) })) : []
  if (sacar.some((s) => !UUID.test(s.linea_id) || !entero(s.cantidad))) return { status: 400, error: 'Lo que se saca va con su renglón y una cantidad entera.' }
  if (agregar.some((a) => !entero(a.product_id) || !Number.isInteger(a.size_id) || a.size_id < 0 || !entero(a.cantidad) || !Number.isFinite(a.precio) || a.precio < 0)) {
    return { status: 400, error: 'Lo que se agrega va con su producto, una cantidad entera y un precio desde 0.' }
  }
  if (!sacar.length && !agregar.length) return { status: 400, error: 'No hay nada que sacar ni agregar.' }
  const m = deps.correccion || await moduloDelMotor('correccion')
  if (typeof m?.corregirProductos !== 'function') return { status: 409, error: ESPERA_AL_MOTOR }
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conPg(marca, fn)
  return correr(async (db) => {
    const r = await m.corregirProductos(db, { venta_id: body.ventaId, motivo, usuario, ref, sacar, agregar })
    return r.ok ? { ok: true, correccion: r.correccion, avisos: r.avisos ?? [], yaExistia: r.ya_existia === true } : errorDe(r.error)
  })
}

/**
 * Corregir el MEDIO de un cobro ya hecho (motor sql/042): la red para cuando alguien marca «pagado» en Tienda Nube antes de
 * cargar el cobro en Logística. Una corrección inmutable con el medio anterior y el nuevo; cambia la cuenta, la cuenta real, la
 * comisión y con eso el IVA. Con factura o anulada, el motor la rechaza. `pagoId` sólo si la venta cobró más de una vez.
 *
 * 🔑 Un CAMBIO de la Caja también (Bruno 23-dic, la 33395 de Zattia): la diferencia se cobró en el cambio, ⛔ en la venta original. Sólo a
 * una forma de pago de la Caja, y con lo decidido para corregir un cambio (21-dic): el Local con el PIN de la encargada, Administración sin
 * PIN. A Transferencia va con `pagoMp` (el pago de Mercado Pago elegido, que se relee acá: ⛔ se cree lo que manda el navegador) o `sinPago`
 * (Bruno 23-dic, sql/134). Quién autorizó queda en el motivo (`venta_pago_correccion` ⛔ tiene dónde).
 * @param {{ marca: string, body: any, usuario: string|null, sinPin?: boolean }} x `sinPin`: tiene `corregir-monto`. Sin decirlo, pide PIN.
 */
export const MEDIOS_DEL_CAMBIO = ['efectivo', 'transferencia', 'debito', 'credito']
export async function corregirMedioErp({ marca, body, usuario, sinPin = false }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!UUID.test(String(body?.ventaId || ''))) return { status: 400, error: 'Venta inválida' }
  const motivo = String(body?.motivo ?? '').trim()
  if (!motivo) return { status: 400, error: 'Escribí el motivo.' }
  const medio = String(body?.medio ?? '').trim()
  if (!medio) return { status: 400, error: 'Elegí la forma de pago.' }
  if (body?.pagoId != null && body.pagoId !== '' && !UUID.test(String(body.pagoId))) return { status: 400, error: 'Cobro inválido' }
  const m = deps.correccionMedio || await moduloDelMotor('correccion-medio')
  if (typeof m?.corregirMedioCobro !== 'function') return { status: 409, error: ESPERA_AL_MOTOR }
  const pedido = { venta_id: body.ventaId, medio, motivo, usuario }
  if (body.pagoId) pedido.pago_id = body.pagoId
  if (body.cuenta != null && body.cuenta !== '') pedido.cuenta = body.cuenta
  if (body.cuentaReal) pedido.cuenta_real = String(body.cuentaReal)
  if ((body.pagoMp || body.sinPago === true) && (medio !== 'transferencia' || (body.pagoMp && body.sinPago === true))) return { status: 400, error: 'Pago inválido' }
  if (body.sinPago === true) pedido.sin_pago = true
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conPg(marca, fn)
  return correr(async (db) => {
    // Una transferencia ⛔ termina en «Areben · Efectivo» (Bruno 24-dic: «no hay ningun caso, sacala»).
    if (medio === 'transferencia' && pedido.cuenta_real) {
      const { rows } = await db.query('select banco, nombre from cuenta_real where id = $1', [pedido.cuenta_real])
      if (rows.length && !cuentasParaElegir(rows, medio).length) return { status: 400, error: 'Esa cuenta no recibe transferencias.' }
    }
    // El pago, ANTES del PIN: un pago que ya es de otra venta ⛔ gasta un intento.
    if (body.pagoMp) {
      const p = await pagoDelCobro(db, m, { marca, body }, deps)
      if (p.status) return p
      pedido.mp_pago = p.pago
    }
    const [v] = (await db.query('select tipo from venta where id = $1', [body.ventaId])).rows
    if (v?.tipo === 'cambio') {
      if (!MEDIOS_DEL_CAMBIO.includes(medio)) return { status: 400, error: 'Esa forma de pago no está en la Caja.' }
      if (!sinPin) {
        if (!body?.encargada?.persona || !body?.encargada?.pin) return { status: 400, error: 'Falta el PIN de la encargada.' }
        const a = await (deps.autorizar ?? autorizarConPin)({ marca, persona: body.encargada.persona, pin: body.encargada.pin }, { conMotor: (_m, _que, fn) => fn(db) })
        if (a.status) return a
        pedido.motivo = `${motivo} · Encargada: ${a.autoriza.usuario}`
      }
    }
    const r = await m.corregirMedioCobro(db, pedido)
    if (!r.ok && r.error?.codigo === 'SIN_MIGRACION') return { status: 409, error: ESPERA_AL_MOTOR }
    return r.ok ? { ok: true, correccion: r.correccion, avisos: r.avisos ?? [] } : errorDe(r.error)
  })
}

/** El pago elegido, releído, para el cobro que se corrige (el único en plata, o `pagoId`). */
async function pagoDelCobro(db, m, { marca, body }, deps) {
  const cobros = (await cobrosEnPlata(db, body.ventaId, { correccionMedio: m })).filter((p) => !body.pagoId || p.id === String(body.pagoId).toLowerCase())
  if (cobros.length !== 1) return { status: 409, error: cobros.length ? 'La venta tiene más de un cobro.' : 'La venta no tiene un cobro.' }
  return (deps.pagoDeCorreccion ?? pagoDeCorreccion)(db, { marca, id: body.ventaId, pagoId: body.pagoMp, monto: cobros[0].monto }, deps)
}

/**
 * «Conectar pago» (Bruno 23-dic): el cobro se corrigió a Transferencia «Sin pago» y el pago apareció después. Con el permiso de `corregir-medio`
 * y ⛔ PIN («queda como esta»): ⛔ cambia la forma de pago ni el monto.
 */
export async function conectarPagoErp({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!UUID.test(String(body?.ventaId || ''))) return { status: 400, error: 'Venta inválida' }
  if (!body?.pagoMp) return { status: 400, error: 'Elegí el pago.' }
  const m = deps.correccionMedio || await moduloDelMotor('correccion-medio')
  if (typeof m?.conectarPagoCorreccion !== 'function') return { status: 409, error: ESPERA_AL_MOTOR }
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conPg(marca, fn)
  return correr(async (db) => {
    const p = await pagoDelCobro(db, m, { marca, body }, deps)
    if (p.status) return p
    const r = await m.conectarPagoCorreccion(db, { venta_id: body.ventaId, mp_pago: p.pago, usuario })
    if (!r.ok && r.error?.codigo === 'SIN_MIGRACION') return { status: 409, error: ESPERA_AL_MOTOR }
    return r.ok ? { ok: true } : errorDe(r.error)
  })
}

/**
 * Corregir el MONTO de un cobro ya hecho (motor sql/102; Bruno 13-dic, Tablero 2529: «Bajar y corregir el cobro» de la #32623,
 * que cobró $45.000 con «Comprobante verificado» y entraron $42.500). Una corrección inmutable con el monto antes y después; el
 * medio y la cuenta quedan. El precio se corrige aparte («Corregir precio»): con los dos ⛔ queda diferencia. Lo hace la oficina
 * (`corregir-monto`). Con factura, anulada o con cambio, el motor la rechaza; sin la 102, «Todavía no disponible».
 */
export async function corregirMontoErp({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!UUID.test(String(body?.ventaId || ''))) return { status: 400, error: 'Venta inválida' }
  const motivo = String(body?.motivo ?? '').trim()
  if (!motivo) return { status: 400, error: 'Escribí el motivo.' }
  const monto = Number(body?.monto)
  if (!(Number.isFinite(monto) && monto > 0)) return { status: 400, error: 'Escribí el monto.' }
  if (body?.pagoId != null && body.pagoId !== '' && !UUID.test(String(body.pagoId))) return { status: 400, error: 'Cobro inválido' }
  const m = deps.correccionMedio || await moduloDelMotor('correccion-medio')
  if (typeof m?.corregirMontoCobro !== 'function') return { status: 409, error: ESPERA_AL_MOTOR }
  const pedido = { venta_id: body.ventaId, monto, motivo, usuario }
  if (body.pagoId) pedido.pago_id = body.pagoId
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conPg(marca, fn)
  return correr(async (db) => {
    const r = await m.corregirMontoCobro(db, pedido)
    if (!r.ok && r.error?.codigo === 'SIN_MIGRACION') return { status: 409, error: 'Todavía no disponible.' }
    return r.ok ? { ok: true, correccion: r.correccion } : errorDe(r.error)
  })
}

/** Agregar (o reemplazar) la nota de una venta. Editar = otra nota con `reemplaza_id` de la ÚLTIMA (§16). */
export async function notaDeVentaErp({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!UUID.test(String(body?.ventaId || ''))) return { status: 400, error: 'Venta inválida' }
  const texto = String(body?.texto ?? '').trim()
  if (!texto) return { status: 400, error: 'Escribí la nota.' }
  const reemplaza = body?.reemplazaId ? String(body.reemplazaId) : null
  if (reemplaza && !UUID.test(reemplaza)) return { status: 400, error: 'Nota inválida' }
  const m = deps.ficha || await moduloDelMotor('ficha')
  if (typeof m?.agregarNota !== 'function') return { status: 409, error: ESPERA_AL_MOTOR }
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conPg(marca, fn)
  return correr(async (db) => {
    const r = await m.agregarNota(db, { venta_id: body.ventaId, texto, origen: 'usuario', usuario, ...(reemplaza ? { reemplaza_id: reemplaza } : {}) })
    return r.ok ? { ok: true, nota: r.nota } : errorDe(r.error)
  })
}

/**
 * Registrar un cobro DE UNA VENTA con saldo: `registrarPagoACuenta` imputado a esa venta (§15/§16). Lo que pase el saldo
 * va a la venta más vieja que debe y sólo queda a favor si no debe nada (lo hace el motor; la ventana lo explica).
 * 🔑 El monto llega como texto y pasa por `parsearMonto` del lado del navegador: acá se valida el número.
 */
export async function cobrarVentaErp({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!UUID.test(String(body?.ventaId || ''))) return { status: 400, error: 'Venta inválida' }
  if (!UUID.test(String(body?.clienteId || ''))) return { status: 400, error: 'La venta no tiene cliente.' }
  const monto = Math.round(Number(body?.monto) * 100) / 100
  if (!(monto > 0)) return { status: 400, error: 'Monto inválido' }
  if (!body?.cuenta) return { status: 400, error: 'Elegí la cuenta.' }
  if (!/^[0-9a-f-]{8,}$/i.test(String(body?.ref || ''))) {
    console.error('[erp] cobro sin clave (ref):', body?.ref)
    return { status: 400, error: 'No se pudo: volvé a intentar.' }
  }
  if (body?.cuentaReal != null && !UUID.test(String(body.cuentaReal))) return { status: 400, error: 'La cuenta donde entró la plata no es válida.' }
  // El CHEQUE (sql/079): con la cuenta «Cheque», sus datos; el motor los valida (sólo admin: lo chequea `api/_erp.js`).
  const ch = chequeDelCobro(body)
  if ('error' in ch) return { status: 400, error: ch.error }
  const m = deps.cuenta || await moduloDelMotor('cuenta')
  if (typeof m?.registrarPagoACuenta !== 'function') return { status: 409, error: ESPERA_AL_MOTOR }
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conPg(marca, fn)
  return correr(async (db) => {
    const r = await m.registrarPagoACuenta(db, {
      cliente_id: body.clienteId, marca: body.linea || marca, monto, cuenta: String(body.cuenta), origen_ref: `erp-cobro:${body.ref}`,
      ...(body.cuentaReal ? { cuenta_real: String(body.cuentaReal) } : {}),
      ...(ch.cheque ? { cheque: ch.cheque } : {}),
      usuario, prueba: body.prueba !== false, ...(body.canal ? { canal: String(body.canal) } : {}), imputar: [{ venta_id: body.ventaId, monto: Math.min(monto, Number(body.saldo) || monto) }],
      ...(body.fecha ? { ocurrida_en: `${body.fecha}T15:00:00.000Z` } : {}),
    })
    return r.ok ? { ok: true, pago: r.pago, cuenta: r.cuenta, yaExistia: r.ya_existia } : errorDe(r.error)
  })
}

/**
 * Registrar un cobro A LA CUENTA de un cliente, SIN elegir venta (el botón «Cobrar» de la cuenta corriente): `registrarPagoACuenta`
 * sin `imputar` ⇒ el motor lo aplica a la compra más VIEJA que debe, y lo que sobra a la siguiente (FIFO); sólo queda a favor si el
 * cliente no debe nada (Bruno y Darío, 18-oct). Hermana de `cobrarVentaErp`, que SÍ elige una venta. La clave `ref` evita duplicar.
 * Desde un PEDIDO del panel (Darío §4) lleva `imputar` (esa parte a esa venta) y el número de `operacion` del comprobante.
 */
export async function cobrarCuentaErp({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!UUID.test(String(body?.clienteId || ''))) return { status: 400, error: 'Elegí el cliente.' }
  const monto = Math.round(Number(body?.monto) * 100) / 100
  if (!(monto > 0)) return { status: 400, error: 'Monto inválido' }
  if (!body?.cuenta) return { status: 400, error: 'Elegí la cuenta.' }
  if (!/^[0-9a-f-]{8,}$/i.test(String(body?.ref || ''))) {
    console.error('[erp] cobro sin clave (ref):', body?.ref)
    return { status: 400, error: 'No se pudo: volvé a intentar.' }
  }
  if (body?.cuentaReal != null && !UUID.test(String(body.cuentaReal))) return { status: 400, error: 'La cuenta donde entró la plata no es válida.' }
  const operacion = body?.operacion == null ? '' : String(body.operacion).trim()
  if (operacion.length > 60) return { status: 400, error: 'El número de operación es demasiado largo.' }
  const imputar = body?.imputar == null ? [] : body.imputar
  if (!Array.isArray(imputar) || imputar.length > 20 || imputar.some((x) => !UUID.test(String(x?.ventaId || '')) || !(Number(x?.monto) > 0))) return { status: 400, error: 'Imputación inválida.' }
  const ch = chequeDelCobro(body)
  if ('error' in ch) return { status: 400, error: ch.error }
  const m = deps.cuenta || await moduloDelMotor('cuenta')
  if (typeof m?.registrarPagoACuenta !== 'function') return { status: 409, error: ESPERA_AL_MOTOR }
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conPg(marca, fn)
  return correr(async (db) => {
    const r = await m.registrarPagoACuenta(db, {
      cliente_id: body.clienteId, marca: body.linea || marca, monto, cuenta: String(body.cuenta), origen_ref: `erp-cobro-cuenta:${body.ref}`,
      ...(body.cuentaReal ? { cuenta_real: String(body.cuentaReal) } : {}),
      ...(ch.cheque ? { cheque: ch.cheque } : {}),
      usuario, prueba: body.prueba !== false, ...(body.canal ? { canal: String(body.canal) } : {}),
      ...(body.fecha ? { ocurrida_en: `${body.fecha}T15:00:00.000Z` } : {}),
      ...(operacion ? { operacion, ...(body.operacionRepetida === true ? { operacion_repetida: true } : {}) } : {}),
      ...(imputar.length ? { imputar: imputar.map((x) => ({ venta_id: x.ventaId, monto: Math.round(Number(x.monto) * 100) / 100 })) } : {}),
    })
    return r.ok ? { ok: true, pago: r.pago, cuenta: r.cuenta, yaExistia: r.ya_existia } : errorDe(r.error)
  })
}

/**
 * Anular un pago a cuenta cargado mal (sólo Admin: `configurar`). El motor escribe la fila contraria con el motivo: la deuda vuelve
 * y en Cobros queda marcado como anulado. 🔑 El pago se busca con su cliente y su línea: la ficha ⛔ puede anular el de otra cuenta.
 */
export async function anularPagoCuentaErp({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!UUID.test(String(body?.clienteId || ''))) return { status: 400, error: 'Elegí el cliente.' }
  const ref = String(body?.ref || '').trim()
  if (!ref || ref.startsWith('venta:') || ref.endsWith(':anulacion')) return { status: 400, error: 'Ese movimiento no es un pago a cuenta.' }
  const motivo = String(body?.motivo || '').trim()
  if (!motivo) return { status: 400, error: 'Escribí el motivo.' }
  const m = deps.cuenta || await moduloDelMotor('cuenta')
  if (typeof m?.anularPagoACuenta !== 'function') return { status: 409, error: ESPERA_AL_MOTOR }
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conPg(marca, fn)
  return correr(async (db) => {
    const { rows: [pago] } = await db.query(
      `select empresa_id from cuenta_movimiento where ref = $1 and tipo = 'pago' and cliente_id = $2 and marca = $3`,
      [ref, body.clienteId, body.linea || marca])
    if (!pago) return { status: 404, error: 'Ese pago no está en esta cuenta.' }
    const r = await m.anularPagoACuenta(db, { empresa_id: pago.empresa_id, origen_ref: ref, motivo, usuario })
    return r.ok ? { ok: true, cuenta: r.cuenta } : errorDe(r.error)
  })
}

/**
 * «Corregir saldo inicial» (Darío 24-nov; sólo Admin: `configurar`): el saldo de apertura del corte, con motivo. 0 = lo anula;
 * otro monto (+ debe, − a favor) = lo reemplaza con la misma fecha. El motor frena si el cliente ⛔ tiene saldo inicial.
 * Caso que lo trajo: anular una venta de ANTES del corte ⛔ baja la deuda, porque la deuda vino en la apertura.
 */
export async function corregirSaldoInicialErp({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!UUID.test(String(body?.clienteId || ''))) return { status: 400, error: 'Elegí el cliente.' }
  const monto = Number(body?.monto)
  if (body?.monto == null || body.monto === '' || !Number.isFinite(monto)) return { status: 400, error: 'Escribí el saldo inicial nuevo (0 si no debe nada).' }
  const motivo = String(body?.motivo || '').trim()
  if (motivo.length < 5) return { status: 400, error: 'Escribí el motivo.' }
  const m = deps.cuenta || await moduloDelMotor('cuenta')
  if (typeof m?.corregirApertura !== 'function') return { status: 409, error: ESPERA_AL_MOTOR }
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conPg(marca, fn)
  return correr(async (db) => {
    const r = await m.corregirApertura(db, { cliente_id: body.clienteId, marca: body.linea || marca, monto, motivo, usuario, prueba: body.prueba === true })
    return r.ok ? { ok: true, cuenta: r.cuenta, apertura: r.apertura } : errorDe(r.error)
  })
}

/**
 * «Poner al día la cuenta» de UNA venta a cuenta (Darío 25-nov, M-124; sólo Admin: `configurar`): las correcciones de precio de
 * antes del arreglo ⛔ movieron la cuenta ni el pedido. El motor las carga una vez (⛔ duplica). Sin botón: se llama a mano.
 */
export async function precioACuentaErp({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!UUID.test(String(body?.ventaId || ''))) return { status: 400, error: 'Venta inválida' }
  const m = deps.correccion || await moduloDelMotor('correccion')
  if (typeof m?.precioPendienteACuenta !== 'function') return { status: 409, error: ESPERA_AL_MOTOR }
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conPg(marca, fn)
  return correr(async (db) => {
    const r = await m.precioPendienteACuenta(db, { venta_id: body.ventaId, usuario })
    return r.ok ? { ok: true, cargado: r.cargado } : errorDe(r.error)
  })
}

/**
 * Lo de AFUERA del motor para la ficha de UNA venta: cliente y número de GN, pedido de TN (con su link), facturas con
 * número y fecha (del ERP y de GN) para el historial. Las ediciones y notas, cuando el motor las tenga (§16).
 */
export async function extraDeVenta({ marca, id }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return { status: 400, error: 'Venta inválida' }
  const sb = deps.sb || (() => { const { url, key } = cfgDeMarca(marca); return createClient(url, key) })()
  // ⚡ 23-nov: el historial del motor sólo necesita el id ⇒ arranca YA, a la par de todo lo demás (iba ÚLTIMO, en fila).
  // La base de BDI está en us-west-2 y la función en iad1: cada viaje en fila cuesta. Medido: ficha BDI 2,1 s vs Zattia 0,6 s.
  const motor = delMotorParaLaFicha(marca, id, deps)
  motor.catch(() => {}) // si la venta ⛔ existe se sale antes de esperarlo: que un rechazo ⛔ quede sin atender
  let { data: v, error } = await sb.from('venta_ficha').select(`${COLUMNAS_LISTA}, ${COLUMNAS_027}`).eq('id', id).maybeSingle()
  if (error) ({ data: v, error } = await sb.from('venta_ficha').select(COLUMNAS_LISTA).eq('id', id).maybeSingle())
  if (error) throw new Error(`venta_ficha: ${error.message}`)
  if (!v) return { status: 404, error: 'La venta no existe.' }
  const [a, cuentas, destinos, delMotor] = await Promise.all([deAfuera(sb, [v]), cuentasDeCobro(sb, v.marca), destinosDeCobro(marca, v.marca, v.canal, deps), motor])
  const g = a.deVenta(v)
  const o = a.orden(v)
  const fg = a.facGn(g)
  const facturas = [
    ...(v.facturas || []).map((f) => a.erp.get(f.factura_id)).filter(Boolean).map((f) => ({ numero: f.numero, tipo: f.nc ? 'nc' : 'factura', de: 'erp', cuando: f.cuando })),
    ...(fg ? [{ numero: fg.numero, tipo: 'factura', de: 'gn', cuando: null }] : []),
  ]
  // La «Alerta de stock» de un cambio «Sin stock» de este pedido (Bruno 13-dic): vive en Alertas (base de BDI), se lee sólo si hubo uno.
  // Lo que se cambió cuando era PEDIDO (motor sql/103): sigue en el historial de la venta (Bruno 13-dic).
  const cambiosPedido = o ? await cambiosDelPedido(sb, o.tienda, o.tn_id) : []
  const huboSinStock = o && ((delMotor.correcciones?.correcciones || []).some((k) => k.detalle?.cambio_tn && k.detalle?.sin_stock) || cambiosPedido.some((k) => k.detalle?.ajuste))
  const alertasStock = huboSinStock ? await alertasStockDe(marca, o, deps) : []
  return {
    alertasStock, cambiosPedido,
    clienteGn: g?.client_name ?? null, gnNumero: g?.number ?? null, gnEstado: v.detalle?.sale_state ?? g?.sale_state ?? null,
    vendedor: v.vendedor ?? null, entrega: v.entrega ?? null, facturar: v.facturar ?? null, clienteId: v.cliente_id ?? null,
    // 🔑 La ENTREGA QUE COBRA (motor sql/039): si Logística cobró al entregar, la venta lo lleva en `detalle.entrega` (quién, cuándo, con qué; la transferencia queda «por verificar»).
    cobroEnEntrega: v.detalle?.entrega ? { entrego: v.detalle.entrega.entrego ?? null, fecha: v.detalle.entrega.fecha ?? null, formaPago: v.detalle.entrega.forma_pago ?? null, porVerificar: v.detalle.entrega.por_verificar === true } : null,
    tn: o ? { numero: o.numero, estado: o.estado, envioTipo: v.detalle?.cobro_erp?.retira_local ? 'pickup' : o.envio_tipo, creadaEn: o.creada_en, actualizadaEn: o.actualizada_en, link: ADMIN[o.tienda] ? `${ADMIN[o.tienda]}/orders/${o.tn_id}` : null } : null,
    facturas, cuentas, ...destinos, ...delMotor,
    // ¿Es un cambio de la Caja? (`api/_erp.js` le suma `cobroCambio`, motor sql/128).
    cambioDeCaja: v.tipo === 'cambio' && v.origen === 'caja',
    // ¿Es una venta de la Caja? (`api/_erp.js` le suma `descuentos`, motor sql/129).
    ventaDeCaja: v.tipo === 'venta' && v.origen === 'caja',
  }
}

/** Los «Cambiar producto» de un pedido de TN (motor `pedido_cambio`, sql/103); sin la tabla o si falla, ninguno (la ficha ⛔ se rompe). */
async function cambiosDelPedido(sb, tienda, tnId) {
  try {
    const { data, error } = await sb.from('pedido_cambio').select('en, numero, motivo, usuario, sale, entra, total_antes, total_despues, detalle')
      .eq('tienda', tienda).eq('tn_id', tnId).order('en')
    if (error) throw error
    return data || []
  } catch (e) {
    console.error('[erp] historial: cambios del pedido', e?.message ?? e)
    return []
  }
}

/**
 * EL HISTORIAL DE UN PEDIDO DE TN SIN PAGAR (Bruno 13-dic: «aunque sea pedido, se pueda ver el historial»), `id` = `tn:<tienda>:<tn_id>`:
 * cuándo entró, cada «Cambiar producto» y sus Alertas de stock. Lo arma `historialDePedido` (lib/erp/ventas-lista.core.js) en la ficha.
 */
export async function historialPedidoErp({ marca, id }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const [, tienda, tnId] = String(id || '').split(':')
  if (!['bdi', 'zattia', 'stunned'].includes(tienda) || !/^\d+$/.test(tnId ?? '')) return { status: 400, error: 'Pedido inválido' }
  const sb = deps.sb || (() => { const { url, key } = cfgDeMarca(marca); return createClient(url, key) })()
  const [{ data: o }, cambiosPedido] = await Promise.all([
    sb.from('tn_orden').select('tienda, tn_id, numero, creada_en').eq('tienda', tienda).eq('tn_id', tnId).maybeSingle(),
    cambiosDelPedido(sb, tienda, tnId),
  ])
  const alertasStock = o && cambiosPedido.some((k) => k.detalle?.ajuste) ? await alertasStockDe(marca, o, deps) : []
  return { tn: o ? { numero: o.numero, creadaEn: o.creada_en } : null, cambiosPedido, alertasStock }
}

/** Las «Alerta de stock» del pedido; si ⛔ se pueden leer, ninguna (la ficha ⛔ se rompe por esto). */
async function alertasStockDe(marca, o, deps) {
  try {
    const sb = deps.sbAlertas || (() => { const { url, key } = cfgDeMarca('bdi'); return createClient(url, key) })()
    const { data, error } = await sb.from('alertas').select('titulo, datos, historial').eq('tipo', TIPO_STOCK).eq('store', marca).eq('linea', o.tienda)
    if (error) throw error
    return alertasDelPedido(data, o.numero, NOMBRE_DEPOSITO)
  } catch (e) {
    console.error('[erp] venta-extra: alertas de stock', e)
    return []
  }
}

/**
 * Las ediciones y la nota vigente de la venta (§16: `historialDe`, `notasDe`). Sin la función o sin conexión: vacías y
 * `motor` dice por qué (la ficha lo muestra al pie del historial, ⛔ calla).
 */
async function delMotorParaLaFicha(marca, id, deps) {
  const m = deps.ficha !== undefined ? deps.ficha : await moduloDelMotor('ficha')
  if (typeof m?.historialDe !== 'function') return { ediciones: [], notas: [], nota: null, correcciones: [], motor: ESPERA_AL_MOTOR }
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conPg(marca, fn)
  const r = await correr(async (db) => {
    const [h, n] = await Promise.all([m.historialDe(db, { venta_id: id }), m.notasDe(db, { venta_id: id })])
    // Las correcciones de precio (sql/036): una base sin la 036 ⛔ tiene la tabla ⇒ vacías, ⛔ rompe la ficha.
    const c = await (deps.correccion !== undefined ? deps.correccion : await moduloDelMotor('correccion'))?.correccionesDe?.(db, { venta_id: id }).catch(() => null)
    // La diferencia de un «Cambiar producto» (sql/105): si ⛔ se puede leer, la ficha se abre igual.
    const d = await (deps.diferenciaDe ?? diferenciaParaLaFicha)(db, id).catch((e) => { console.error('[erp] venta-extra: diferencia', e?.message ?? e); return null })
    // Los cobros en plata como valen hoy (sql/042): «Cambiar cuenta» los manda como están y cambia sólo la cuenta real.
    const cobros = await cobrosEnPlata(db, id, deps).catch((e) => { console.error('[erp] venta-extra: cobros', e?.message ?? e); return [] })
    // Las correcciones de la forma de pago, para el historial, y el pago de Mercado Pago de cada cobro corregido (sql/134).
    const medio = deps.correccionMedio !== undefined ? deps.correccionMedio : await moduloDelMotor('correccion-medio')
    const k = await medio?.correccionesDeMedio?.(db, { venta_id: id }).catch((e) => { console.error('[erp] venta-extra: correcciones del cobro', e?.message ?? e); return null })
    const mp = await medio?.pagosMpDe?.(db, id).catch((e) => { console.error('[erp] venta-extra: pago conectado', e?.message ?? e); return [] })
    return { h, n, c, d, cobros, k, mp }
  })
  if (r.status) return { ediciones: [], notas: [], nota: null, correcciones: [], motor: r.error }
  const ediciones = (r.h.ok ? r.h.ediciones : []).map((e) => ({ campo: e.campo, antes: textoDeCampo(e.campo, e.antes), despues: textoDeCampo(e.campo, e.despues), usuario: e.usuario, cuando: e.en })).concat(edicionesDelCobro(r.k?.ok ? r.k.correcciones : []))
  const vigente = (r.n.ok ? r.n.notas : [])[0] || null
  const notas = []
  if (vigente) {
    const versiones = [...(vigente.historial || []), vigente]
    versiones.forEach((x, i) => notas.push({ cuando: x.creada_en, texto: x.texto, de: deDondeNota(x), reemplaza: i ? versiones[i - 1].texto : null }))
  }
  const correcciones = r.c?.ok ? r.c : { correcciones: [], total: null, cobrado: null, diferencia: 0 }
  return { ediciones, notas, nota: vigente ? { id: vigente.id, texto: vigente.texto, de: deDondeNota(vigente) } : null, correcciones, diferencia: r.d ?? null, cobros: r.cobros, pagosMp: (r.mp ?? []).map((x) => ({ pagoId: x.pago_id, mp: x.mp_pago_id ? { id: x.mp_pago_id, cuando: x.mp_pago?.cuando ?? null, origen: x.mp_pago?.origen ?? null } : null })), motor: null }
}

/** Cada corrección de la forma de pago como un renglón del historial. Las de sólo monto o sólo cuenta ⛔ van acá. */
export function edicionesDelCobro(correcciones) {
  const op = (k) => (k.mp_pago_id ? ` · N° de operación ${k.mp_pago_id}` : k.sin_pago ? ' · Sin pago' : '')
  return (correcciones ?? []).flatMap((k) => {
    if (k.medio_antes !== k.medio_despues) return [{ campo: `forma de pago (${k.motivo})`, antes: k.cuenta_antes, despues: `${k.cuenta_despues}${op(k)}`, usuario: k.usuario, cuando: k.creada_en }]
    return k.mp_pago_id ? [{ campo: 'pago', antes: 'Sin pago', despues: `N° de operación ${k.mp_pago_id}`, usuario: k.usuario, cuando: k.creada_en }] : []
  })
}

/** Los pagos vigentes que son plata que entró (`MEDIOS_COBRO` del motor, la misma lista que acepta la corrección). */
export async function cobrosEnPlata(db, id, deps = {}) {
  const m = deps.correccionMedio !== undefined ? deps.correccionMedio : await moduloDelMotor('correccion-medio')
  if (typeof m?.pagosVigentes !== 'function') return []
  const { medioDeCuenta } = await import('../motor/cuentas/cuentas.mjs')
  return (await m.pagosVigentes(db, id))
    .map((p) => ({ id: p.id, monto: p.monto, medio: p.medio ?? medioDeCuenta({ medio: p.cuenta_medio, nombre: p.cuenta }), cuenta: p.cuenta_cobro_id, cuentaReal: p.cuenta_real_id ?? null }))
    .filter((p) => p.monto > 0 && m.MEDIOS_COBRO.includes(p.medio))
}

/** «camila» · «vino con el pedido de Tienda Nube» · «importada del Excel» (diseño §5). */
export function deDondeNota(n) {
  if (n.origen === 'tn') return 'vino con el pedido de Tienda Nube'
  if (n.origen === 'ml') return 'vino con la venta de Mercado Libre'
  if (n.origen === 'catalogo') return 'vino con el pedido del catálogo'
  if (n.origen === 'importacion') return n.detalle ? `importada · ${n.detalle}` : 'importada'
  return n.usuario || 'usuario'
}

/** Un valor de `venta_edicion` (jsonb) como se lee: el cliente por su nombre, la entrega con su dirección. */
export function textoDeCampo(campo, v) {
  if (v == null) return '—'
  if (campo === 'cliente') return v.nombre || v.id || '—'
  if (campo === 'entrega') return [{ retira: 'Retira', envio: 'Envío', cadete: 'Cadete' }[v.tipo] || v.tipo, v.direccion].filter(Boolean).join(' · ')
  if (campo === 'facturar') return [v.doc, v.condicion_iva].filter(Boolean).join(' · ')
  return String(v)
}

/** Las cuentas que cobran un pedido desde Areben Gestión: plata que entra (lo mismo que acepta `cobrarPedidoTN` del motor). */
const MEDIOS_COBRO_PEDIDO = ['efectivo', 'transferencia', 'debito', 'credito', 'otro']
const pesos2 = (x) => Math.round(Number(x || 0) * 100) / 100
const PEDIDO_ID = /^tn:(bdi|zattia|stunned):(\d{1,18})$/

/**
 * El modal «Cobros» de la fila (Bruno 2-dic: el $ abre un modal «que vea si está cobrado o asignar un cobro»).
 *   - Un PEDIDO de TN sin pagar (`tn:<tienda>:<tn_id>`): lo que el pedido suma (productos · descuento · envío · total), si
 *     retira en el local, y las cuentas con que se cobra.
 *   - Una VENTA: los cobros que se le imputaron DESPUÉS (pagos a cuenta, `cuenta_movimiento` con `detalle.imputar`, ⛔ los
 *     anulados). Los de la venta misma ya vienen en la ficha (`venta_pago`).
 */
export async function cobrosDeVentaErp({ marca, id }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const sb = deps.sb || (() => { const { url, key } = cfgDeMarca(marca); return createClient(url, key) })()
  const p = PEDIDO_ID.exec(String(id || ''))
  if (p) {
    const [, tienda, tnId] = p
    const [o, c] = await Promise.all([
      sb.from('tn_orden').select('numero, subtotal, descuento, envio, total, status, payment_status, envio_tipo').eq('tienda', tienda).eq('tn_id', tnId).maybeSingle(),
      sb.from('cuenta_cobro').select('id, nombre, medio, activa').eq('marca', tienda),
    ])
    if (o.error) throw new Error(`tn_orden: ${o.error.message}`)
    if (c.error) throw new Error(`cuenta_cobro: ${c.error.message}`)
    if (!o.data) return { status: 404, error: 'Ese pedido no está en Areben Gestión.' }
    const d = o.data
    return {
      pedido: { numero: Number(d.numero), subtotal: pesos2(d.subtotal), descuento: pesos2(d.descuento), envio: pesos2(d.envio), total: pesos2(d.total), retira: d.envio_tipo === 'pickup' },
      cuentas: (c.data || []).filter((x) => x.activa !== false && MEDIOS_COBRO_PEDIDO.includes(x.medio)).map((x) => ({ id: x.id, nombre: x.nombre, medio: x.medio }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    }
  }
  if (!UUID.test(String(id || ''))) return { status: 400, error: 'Venta inválida' }
  const pagos = await sb.from('cuenta_movimiento').select('ref, monto, cuenta_cobro_id, usuario, ocurrida_en, detalle')
    .eq('tipo', 'pago').contains('detalle', { imputar: [{ venta_id: id }] }).order('ocurrida_en')
  if (pagos.error) throw new Error(`cuenta_movimiento: ${pagos.error.message}`)
  const filas = pagos.data || []
  if (!filas.length) return { cobros: [] }
  const [anul, cuentas] = await Promise.all([
    sb.from('cuenta_movimiento').select('ref').eq('tipo', 'anulacion').in('ref', filas.map((f) => `${f.ref}:anulacion`)),
    sb.from('cuenta_cobro').select('id, nombre').in('id', [...new Set(filas.map((f) => f.cuenta_cobro_id).filter(Boolean))]),
  ])
  if (anul.error) throw new Error(`cuenta_movimiento: ${anul.error.message}`)
  if (cuentas.error) throw new Error(`cuenta_cobro: ${cuentas.error.message}`)
  const anulados = new Set((anul.data || []).map((a) => String(a.ref).replace(/:anulacion$/, '')))
  const nombre = new Map((cuentas.data || []).map((c) => [c.id, c.nombre]))
  return {
    cobros: filas.filter((f) => !anulados.has(f.ref)).map((f) => ({
      fecha: f.ocurrida_en, cuenta: nombre.get(f.cuenta_cobro_id) ?? null, usuario: f.usuario ?? null,
      monto: pesos2((f.detalle?.imputar || []).find((x) => x.venta_id === id)?.monto ?? -Number(f.monto)),
    })),
  }
}

/**
 * COBRAR UN PEDIDO DE TN SIN PAGAR desde el modal (Bruno 2-dic; caso Stunned #168): la venta nace AHORA en la cuenta elegida, por
 * el total del pedido o, con «Retira en el local · sin envío», sin el envío (motor `cobrarPedidoTN`). Como nace al cobro, el
 * efectivo entra al cierre de la caja del local (Bruno 2-dic). La clave `ref` (una por ventana abierta) evita duplicar.
 */
export async function cobrarPedidoErp({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const p = PEDIDO_ID.exec(String(body?.pedido || ''))
  if (!p) return { status: 400, error: 'Pedido inválido' }
  if (!UUID.test(String(body?.cuenta || ''))) return { status: 400, error: 'Elegí la cuenta.' }
  if (!/^[0-9a-f-]{8,}$/i.test(String(body?.ref || ''))) return { status: 400, error: 'No se pudo: volvé a intentar.' }
  if (!usuario) return { status: 400, error: 'Falta quién cobra.' }
  const [, tienda, tnId] = p
  const m = deps.entrega || await import('../motor/tn/entrega.mjs').catch(() => null)
  if (typeof m?.cobrarPedidoTN !== 'function') return { status: 409, error: ESPERA_AL_MOTOR }
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conPg(marca, fn)
  return correr(async (db) => {
    const { rows: [o] } = await db.query('select numero from tn_orden where tienda = $1 and tn_id = $2', [tienda, tnId])
    if (!o) return { status: 404, error: 'Ese pedido no está en Areben Gestión.' }
    const r = await m.cobrarPedidoTN({ conexion: db, tienda, pedido: Number(o.numero), cuenta: String(body.cuenta), sinEnvio: body.sinEnvio === true, usuario: String(usuario), ref: `erp-pedido:${body.ref}` })
    return r.ok ? { ok: true, ventaId: r.venta_id, numero: r.numero, total: r.total, yaExistia: r.ya } : errorDe(r.error)
  })
}
