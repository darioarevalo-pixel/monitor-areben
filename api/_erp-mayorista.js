/**
 * El MAYORISTA de Stunned (Ventas › Mayorista, Bruno 28-dic: «armar todo como si fuese un punto de venta»). El núcleo es del motor
 * (`motor/pedido/`, sql/136 en la base de Zattia): el pedido entra como una venta que RESERVA, todo a cuenta, y sale de las DOS
 * ubicaciones. Acá sólo la puerta. ⛔ Archivo `_`: NO es una ruta; lo monta `api/_erp.js`, que ya pidió el permiso (`mayorista`).
 *
 * 🔑 Va APARTE de `api/_erp-pedido.js` (el de BDI): aquél vive detrás de la llave del panel de WhatsApp y cobra con los packs, ofertas y
 * escala de la tienda de BDI. Stunned ⛔ tiene nada de eso: el precio es el de su lista `mayorista` y lo pone el SERVIDOR.
 * 🔑 Stunned es una línea de Zattia: la base es `zattia` y la marca del motor, `stunned`.
 */
import { claveVariante, conDescuento, cuentaDelPedido, descuentoDe, ENTREGAS, codigoPedido, leerDescuento } from '../lib/erp/mayorista.core.js'
import { cortesDeCaja } from './_caja-corte.js'
import { paramsBuscar, SQL_BUSCAR, waParaMotor } from './_erp-clientes.js'
import { LINEA_MAYORISTA, resumenDelLocal } from '../lib/reposicion/mayorista-local.core.js'
import { nombresDe, whatsappDesdeElPedido } from './_erp-pedido.js'
import { destinosDeCobro } from './_erp-ventas.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const BASE = 'zattia'
const MARCA = 'stunned'
/** Los pedidos que trae la lista: los más nuevos. */
export const TOPE_PEDIDOS = 500

export const ACCIONES_MAYORISTA = ['mayorista-guardar', 'mayorista-cambiar', 'mayorista-cliente', 'mayorista-cliente-nuevo', 'mayorista-paso', 'mayorista-anular']

const STATUS = { NO_ENCONTRADO: 404, ENTRADA_INVALIDA: 400, FALTA_CLIENTE: 400, FALTA_MOTIVO: 400 }
/** El «no» del motor, en palabras de pantalla (el de stock habla de «el depósito» y Stunned sale de las dos ubicaciones). */
function falla(r) {
  const error = String(r?.error?.mensaje ?? 'No se pudo: volvé a intentar.').replace(/^Sin stock en el depósito — /, 'Sin stock: ')
  return { status: STATUS[r?.error?.codigo] ?? 409, error, codigo: r?.error?.codigo ?? null }
}

/** ¿La venta mayorista de Stunned es real? (su corte del 28-oct). Sin poder leerlo ⇒ no: ⛔ se escribe. */
async function escribir(deps) {
  if (deps.escribir != null) return deps.escribir
  try {
    const { ventaMayoristaReal } = await import('../motor/llave-corte.mjs')
    return ventaMayoristaReal(MARCA, await cortesDeCaja(BASE), process.env)
  } catch (e) {
    console.error('[erp-mayorista] el corte de Stunned:', e?.message)
    return false
  }
}

/** En qué quedó la facturación de la venta del pedido. @returns {Promise<any>} */
export async function facturacionDe(deps, ventaId, total) {
  if (deps.facturacion) return deps.facturacion(ventaId, total)
  const [{ facturacionDeVenta }, { ambienteSeguro }, { baseFacturacion }] = await Promise.all([import('./_erp-factura-mayorista.js'), import('./_erp.js'), import('./_facturacion.js')])
  const { ambiente, error } = ambienteSeguro()
  if (!ambiente) throw new Error(`facturación: ${error}`) // ⛔ `null`: «no sé» ⛔ es «no tiene»
  return facturacionDeVenta(baseFacturacion(), { ambiente, ventaId, total })
}

/** Con qué se cobra: Efectivo y Transferencia de Stunned, adónde va cada una y las cuentas reales para elegir. */
async function cobroDe(pg) {
  const { rows } = await pg.query(`select id::text, nombre, medio from cuenta_cobro where marca = $1 and activa and medio in ('efectivo', 'transferencia') order by nombre`, [MARCA])
  const de = (medio, nombre) => rows.find((c) => c.medio === medio && c.nombre.trim().toLowerCase() === nombre) ?? rows.find((c) => c.medio === medio) ?? null
  const destinos = await destinosDeCobro(BASE, MARCA, 'mayorista', { db: pg })
  return { cuentas: { efectivo: de('efectivo', 'efectivo'), transferencia: de('transferencia', 'transferencia') }, ...destinos }
}

const redondeoVigente = async (pg) => {
  const r = await (await import('../motor/venta/redondeo-db.mjs')).redondeoDe(pg, { marca: MARCA, canal: 'mayorista' })
  return r ? { paso: Number(r.paso), modo: r.modo } : null
}

/**
 * Lo que se puede vender de cada talle, por ubicación: la MISMA cuenta que hace el motor al repartir el pedido (`nivelesPorUbicacion`,
 * que ⛔ exporta): el libro menos lo apartado, y lo que falta en una descontado de la otra. Que den igual lo mira `scripts/mayorista-stunned-pg.mjs`.
 * @returns {Promise<Map<string, Record<string, number>>>}
 */
export async function disponiblePorUbicacion(pg) {
  const [{ compensar, DEPOSITOS_REPARTO }, { reservadoOnlineDe }] = await Promise.all([import('../motor/pedido/reparto.mjs'), import('../motor/tn/armado.mjs')])
  const depositos = DEPOSITOS_REPARTO[MARCA]
  const { rows } = await pg.query(`select product_id, size_id, deposito, sum(cantidad)::int as n from stock_movimiento where linea = $1 and deposito = any($2) group by 1, 2, 3`, [MARCA, depositos])
  const crudos = new Map()
  const de = (k) => { if (!crudos.has(k)) crudos.set(k, {}); return crudos.get(k) }
  for (const f of rows) de(claveVariante(f))[f.deposito] = f.n
  for (const d of depositos) for (const [k, n] of await reservadoOnlineDe(pg, MARCA, d)) de(k)[d] = (de(k)[d] ?? 0) - n
  return new Map([...crudos].map(([k, n]) => [k, compensar(n, depositos)]))
}

/** El punto de venta: los productos activos con su foto, su precio mayorista y lo disponible por talle y ubicación. Sólo lee. */
export async function catalogoMayorista(deps) {
  const puede = await escribir(deps)
  return deps.conMotor(BASE, 'El mayorista de Stunned', async (pg) => {
    const { rows } = await pg.query(`select p.id::text as product_id, p.nombre, v.size_id::text, v.talle, v.sku, v.barcode
      from producto p join variante v on v.empresa_id = p.empresa_id and v.product_id = p.id and v.activa
      where p.marca = $1 and p.activo order by p.id desc, v.size_id`, [MARCA])
    const ids = [...new Set(rows.map((r) => Number(r.product_id)))]
    const { preciosMayoristas } = await import('../motor/pedido/venta.mjs')
    const precios = await preciosMayoristas(pg, MARCA, ids)
    const fotos = new Map((await pg.query(`select distinct on (product_id) product_id::text, url from producto_foto where product_id = any($1::bigint[]) and url is not null order by product_id, size_id nulls first`, [ids])
      .then((x) => x.rows).catch((e) => { console.warn('[erp-mayorista] fotos:', e?.message); return [] })).map((f) => [f.product_id, f.url]))
    const niveles = await disponiblePorUbicacion(pg)
    const productos = new Map()
    for (const r of rows) {
      if (!productos.has(r.product_id)) {
        const precio = precios.get(Number(r.product_id))
        productos.set(r.product_id, { id: Number(r.product_id), nombre: r.nombre, foto: fotos.get(r.product_id) ?? null, precio: precio > 0 ? precio : null, variantes: [] })
      }
      const n = niveles.get(claveVariante(r)) ?? {}
      productos.get(r.product_id).variantes.push({ sizeId: Number(r.size_id), talle: r.talle, sku: r.sku, barcode: r.barcode, local: n.local ?? 0, deposito: n.deposito ?? 0 })
    }
    return { escribir: puede, productos: [...productos.values()], redondeo: await redondeoVigente(pg), cobro: await cobroDe(pg) }
  })
}

/** La lista de pedidos, del más nuevo al más viejo, con su etapa y su pago (tres idas a la base, ⛔ una por pedido). */
export async function pedidosMayorista(deps) {
  return deps.conMotor(BASE, 'Los pedidos mayoristas', async (pg) => {
    const [{ estadoDePago, zonaDeDespacho, etapaDe }, { pendienteDeVentas }, { creditosDeClientes }, { esFichaSinCliente }] = await Promise.all([
      import('../motor/pedido/venta.mjs'), import('../motor/cuenta/cuenta.mjs'), import('../motor/cuenta/libro.mjs'), import('../motor/venta/cliente.mjs'),
    ])
    const { rows } = await pg.query(`select p.id::text, p.numero, p.origen, p.recibido_en, p.total, p.unidades, p.cliente_id::text, p.venta_id::text, p.contacto,
        p.a_preparar_en, p.preparacion_en, p.preparado_en, p.despachado_en, p.anulado_en, c.nombre as cliente
      from pedido_mayorista p left join cliente c on c.id = p.cliente_id where p.marca = $1 order by p.numero desc limit $2`, [MARCA, TOPE_PEDIDOS])
    const con = rows.filter((p) => p.venta_id && !p.anulado_en && p.cliente_id && !esFichaSinCliente(p.cliente_id))
    const { pendientes } = con.length ? await pendienteDeVentas(pg, { venta_ids: con.map((p) => p.venta_id) }) : { pendientes: {} }
    const creditos = con.length ? await creditosDeClientes(pg, [...new Set(con.map((p) => p.cliente_id))]) : new Map()
    return {
      tope: rows.length === TOPE_PEDIDOS,
      pedidos: rows.map((p) => {
        const sinCliente = !p.cliente_id || esFichaSinCliente(p.cliente_id)
        const total = Number(p.total), etapa = etapaDe(p)
        const pago = sinCliente || !p.venta_id || p.anulado_en ? null : estadoDePago({ total, pendiente: pendientes[p.venta_id] ?? 0 })
        const cuenta = !sinCliente && creditos.get(p.cliente_id)?.credito === true
        return {
          id: p.id, numero: Number(p.numero), origen: p.origen, recibido_en: p.recibido_en, total, unidades: Number(p.unidades), etapa, sinCliente,
          cliente: sinCliente ? [p.contacto?.nombre, p.contacto?.telefono].filter(Boolean).join(', ') || null : p.cliente,
          pago: pago?.estado ?? null, falta: etapa === 'anulado' ? 0 : pago ? pago.falta : total, cuenta, zona: pago ? zonaDeDespacho({ pago, cuentaHabilitada: cuenta }) : null,
        }
      }),
    }
  })
}

/** Los pagos que entraron a la venta del pedido (sin los anulados). */
async function pagosDelPedido(pg, ventaId) {
  if (!ventaId) return []
  const { rows } = await pg.query(`select m.ref, m.monto, m.ocurrida_en, m.usuario, m.detalle, c.nombre as cuenta from cuenta_movimiento m left join cuenta_cobro c on c.id = m.cuenta_cobro_id
    where m.tipo = 'pago' and m.detalle @> $1::jsonb and not exists (select 1 from cuenta_movimiento a where a.empresa_id = m.empresa_id and a.ref = m.ref || ':anulacion') order by m.ocurrida_en`,
  [JSON.stringify({ imputar: [{ venta_id: ventaId }] })])
  return rows.map((f) => ({ ref: f.ref, fecha: f.ocurrida_en, cuenta: f.cuenta ?? null, usuario: f.usuario ?? null, monto: Number((f.detalle?.imputar || []).find((x) => x.venta_id === ventaId)?.monto ?? -f.monto) }))
}

/** La ficha con una conexión ya abierta. */
async function ficha(pg, pedidoId, deps) {
  const [{ fichaDePedidoMayorista }, { esFichaSinCliente }] = await Promise.all([import('../motor/pedido/venta.mjs'), import('../motor/venta/cliente.mjs')])
  const r = await fichaDePedidoMayorista(pg, { pedido_id: pedidoId })
  if (!r.ok) return falla(r)
  const p = r.pedido
  if (p.marca !== MARCA) return { status: 404, error: 'No está ese pedido.' }
  const sinCliente = !p.cliente_id || esFichaSinCliente(p.cliente_id)
  const [c] = sinCliente ? [] : (await pg.query('select id::text, nombre, whatsapp, doc from cliente where id = $1', [p.cliente_id])).rows
  const n = await nombresDe(pg, r.lineas)
  const d = descuentoDe(p.contacto, r.lineas)
  const [motivo] = p.anulado_en ? (await pg.query(`select despues->>'motivo' as motivo from pedido_mayorista_cambio where pedido_id = $1 and motivo = 'anulado' order by cuando desc limit 1`, [p.id])).rows : []
  const [venta] = p.venta_id ? (await pg.query('select prueba from venta where id = $1', [p.venta_id])).rows : []
  let facturacion = null
  if (p.venta_id) {
    // Si la base de facturas ⛔ contesta, la ficha sale igual, sin el dato: es para trabajar el pedido.
    try { facturacion = await facturacionDe(deps, String(p.venta_id), p.total) } catch (e) { console.error('[erp-mayorista] facturación del pedido:', String(e?.message).slice(0, 120)) }
  }
  return {
    pedido: {
      id: p.id, numero: p.numero, origen: p.origen, recibido_en: p.recibido_en, etapa: p.etapa, total: p.total, unidades: p.unidades, ventaId: p.venta_id ? String(p.venta_id) : null, prueba: venta?.prueba === true,
      sinCliente, cliente: c ? { id: c.id, nombre: c.nombre, telefono: c.whatsapp ?? null, cuenta: p.cuenta_habilitada === true } : null,
      quien: [p.contacto?.nombre, p.contacto?.telefono].filter(Boolean).join(', ') || null,
      entrega: ENTREGAS.includes(p.contacto?.entrega) ? p.contacto.entrega : p.contacto?.entrega ? String(p.contacto.entrega) : null, envio: p.envio ?? 0, descuento: d.pct,
      pago: sinCliente ? null : p.pago?.estado ?? null, falta: p.anulado_en ? 0 : p.pago?.falta ?? p.total, pagado: p.pago?.pagado ?? 0, cuenta: p.cuenta_habilitada === true, zona: sinCliente ? null : p.zona ?? null,
      motivo: motivo?.motivo ?? null,
    },
    lineas: r.lineas.map((l) => ({
      productId: Number(l.product_id), sizeId: Number(l.size_id), nombre: n.producto.get(String(l.product_id)) ?? `Producto ${l.product_id}`, talle: n.talle.get(`${l.product_id}:${l.size_id}`) ?? null,
      cantidad: Number(l.cantidad), precio: d.precios[claveVariante(l)], saleDe: l.sale_de ?? [],
    })),
    pagos: await pagosDelPedido(pg, p.venta_id ? String(p.venta_id) : null),
    cobro: await cobroDe(pg), facturacion, delLocal: await delLocalDe(pg, Number(p.numero)),
  }
}

/** Qué falta para que el pedido esté entero en el Depósito, o null. */
async function delLocalDe(pg, numero) {
  const { loDelLocal } = await import('../motor/pedido/pase.mjs')
  const p = (await loDelLocal(pg, LINEA_MAYORISTA)).find((x) => x.numero === numero)
  return p ? resumenDelLocal(p) : null
}

/** @param {{ id: string }} p */
export async function pedidoMayorista({ id }, deps) {
  if (!UUID.test(String(id ?? ''))) return { status: 400, error: 'Falta el pedido.' }
  return deps.conMotor(BASE, 'El pedido mayorista', (pg) => ficha(pg, String(id), deps))
}

const empresaDe = async (pg) => (await pg.query('select empresa_id from marca where id = $1', [MARCA])).rows[0]?.empresa_id

/** Buscar el cliente por nombre, teléfono o documento, con su cuenta corriente. */
export async function clientesMayorista({ q = '' }, deps) {
  const texto = String(q ?? '').trim().slice(0, 80)
  if (texto.length < 2) return { clientes: [] }
  return deps.conMotor(BASE, 'Buscar el cliente', async (pg) => {
    const filas = (await pg.query(SQL_BUSCAR, paramsBuscar(await empresaDe(pg), texto))).rows
    const ids = filas.map((c) => c.id)
    if (!ids.length) return { clientes: [] }
    const { creditosDeClientes } = await import('../motor/cuenta/libro.mjs')
    const creditos = await creditosDeClientes(pg, ids)
    const wa = new Map((await pg.query('select id::text, whatsapp from cliente where id = any($1::uuid[])', [ids])).rows.map((r) => [r.id, r.whatsapp]))
    return { clientes: filas.map((c) => ({ id: c.id, nombre: c.nombre, telefono: wa.get(c.id) ?? null, cuenta: creditos.get(c.id)?.credito === true })) }
  })
}

/** «Crear cliente»: la ficha con el nombre y, si está, el teléfono (de una sola ficha: si ya es de otra, se dice de quién). */
async function clienteNuevo(pg, { body, usuario }) {
  const nombre = String(body?.nombre ?? '').trim().slice(0, 120)
  const crudo = String(body?.telefono ?? '').trim()
  if (!nombre) return { status: 400, error: 'Falta el nombre del cliente.' }
  const { anotarWhatsapp, clientePorWhatsapp, crearClienteSinDoc, numeroWhatsapp, ponerContactoCliente } = await import('../motor/venta/cliente.mjs')
  const whatsapp = crudo ? waParaMotor(crudo) : null
  if (crudo && !numeroWhatsapp(whatsapp)) return { status: 400, error: 'El teléfono va con código de área y sin el 15.' }
  const empresa_id = await empresaDe(pg)
  if (whatsapp) {
    const ya = await clientePorWhatsapp(pg, { empresa_id, whatsapp })
    if (ya.ok && ya.clientes.length) return { status: 409, error: `Ese teléfono ya es de ${ya.clientes[0].nombre}: buscalo y elegilo.` }
  }
  await pg.query('begin')
  try {
    const c = await crearClienteSinDoc(pg, { empresa_id, nombre })
    const id = c.ok ? String(c.cliente.id) : null
    const w = c.ok && whatsapp ? await anotarWhatsapp(pg, { empresa_id, cliente_id: id, whatsapp, usuario }) : { ok: true }
    const k = c.ok && w.ok && whatsapp ? await ponerContactoCliente(pg, { empresa_id, cliente_id: id, whatsapp }) : { ok: true }
    const mal = [c, w, k].find((x) => !x.ok)
    await pg.query(mal ? 'rollback' : 'commit')
    return mal ? falla(mal) : { ok: true, cliente: { id, nombre, telefono: whatsapp, cuenta: false } }
  } catch (e) {
    await pg.query('rollback').catch(() => {})
    throw e
  }
}

/** Lo que manda la pantalla: productos, descuento, entrega y envío. `{ error }` si viene roto. */
export function leerPedido(body) {
  if (!Array.isArray(body?.lineas) || !body.lineas.length) return { error: 'El pedido no tiene productos.' }
  if (body.lineas.length > 500) return { error: 'El pedido tiene demasiados productos.' }
  const lineas = [], vistas = new Set()
  for (const l of body.lineas) {
    const product_id = Number(l?.productId), size_id = Number(l?.sizeId), cantidad = Number(l?.cantidad)
    if (![product_id, size_id, cantidad].every((x) => Number.isSafeInteger(x) && x > 0)) return { error: 'Un producto del pedido no es válido.' }
    if (vistas.has(claveVariante({ product_id, size_id }))) return { error: 'Un talle aparece dos veces.' }
    vistas.add(claveVariante({ product_id, size_id }))
    lineas.push({ product_id, size_id, cantidad })
  }
  const descuento = leerDescuento(body.descuento)
  if (descuento == null) return { error: 'El descuento va de 0 a 99 %.' }
  if (!ENTREGAS.includes(body.entrega)) return { error: 'Elegí la entrega.' }
  const monto = body.envio == null || body.envio === '' ? 0 : Number(body.envio)
  if (!Number.isFinite(monto) || monto < 0) return { error: 'El envío es un monto en pesos.' }
  return { lineas, descuento, entrega: body.entrega, envio: body.entrega === 'Envío' ? Math.round(monto * 100) / 100 : 0, visto: body.total == null ? null : Number(body.total) }
}

/** El total que vio quien guarda contra el que da el servidor: si un precio cambió en el medio, ⛔ se guarda otro monto callado. */
const cambioElPrecio = (visto, total) => visto != null && Math.abs(visto - total) > 0.01
const PRECIOS = { status: 409, codigo: 'PRECIOS', error: 'Un precio cambió mientras armabas el pedido. Revisá el total y volvé a guardar.' }
const guardadoDescuento = (pct, bases) => (pct ? { pct, precios: Object.fromEntries(bases) } : null)

/**
 * «Guardar pedido»: precio de lista y stock controlados por el servidor, el pedido guardado y ENTRADO (reserva). Idempotente por `clave`
 * (una por pedido en pantalla): si se cortó a la mitad, el mismo botón lo termina.
 */
async function guardar(pg, { body, usuario }, deps) {
  const p = leerPedido(body)
  if (p.error) return { status: 400, error: p.error }
  if (!UUID.test(String(body?.clave ?? ''))) return { status: 400, error: 'No se pudo: volvé a intentar.' }
  if (!UUID.test(String(body?.clienteId ?? ''))) return { status: 400, error: 'Falta el cliente.' }
  const [pv, { pedidoMayoristaDe }, { guardarPedidoMayorista }] = await Promise.all([import('../motor/pedido/venta.mjs'), import('../motor/pedido/mayorista.mjs'), import('../motor/pedido/guardar.mjs')])
  const buscar = async () => (await pg.query('select id::text, numero, venta_id::text, cliente_id::text, lineas, contacto from pedido_mayorista where marca = $1 and clave = $2', [MARCA, body.clave])).rows[0]
  let ya = await buscar()
  const estaba = !!ya
  if (!ya) {
    const armado = pedidoMayoristaDe({ base: MARCA, origen: 'admin', clave: String(body.clave), contacto: { entrega: p.entrega }, pedido: { items: p.lineas.map((l) => ({ product_id: l.product_id, size_id: l.size_id, quantity: l.cantidad, unit_price: 0 })) } })
    if (armado.error) return { status: 400, error: 'No se pudo: volvé a intentar.' }
    const fila = armado.fila
    const control = await pv.controlarPedidoCatalogo(pg, fila) // pisa el precio con el de la lista y mira el stock
    if (!control.ok) return falla(control)
    const bases = fila.lineas.map((l) => [claveVariante(l), l.precio])
    const redondeo = await redondeoVigente(pg)
    const { total } = cuentaDelPedido({ lineas: fila.lineas, descuento: p.descuento, redondeo })
    if (cambioElPrecio(p.visto, Math.round((total + p.envio) * 100) / 100)) return PRECIOS
    fila.lineas = fila.lineas.map((l) => ({ ...l, precio: conDescuento(l.precio, p.descuento) }))
    fila.total_catalogo = cuentaDelPedido({ lineas: fila.lineas }).total
    fila.total = total
    const d = guardadoDescuento(p.descuento, bases)
    if (d) fila.contacto = { ...fila.contacto, descuento: d }
    const g = await guardarPedidoMayorista(pg, fila)
    if (!g.ok) return { status: 409, error: 'Ese pedido ya se guardó con otros productos. Miralo en la lista de pedidos.' }
    ya = await buscar()
  } else {
    const cant = (ls) => ls.map((l) => `${claveVariante(l)}:${Number(l.cantidad)}`).sort().join('|')
    if (cant(ya.lineas) !== cant(p.lineas) || descuentoDe(ya.contacto, ya.lineas).pct !== p.descuento || ya.contacto?.entrega !== p.entrega || (ya.cliente_id && ya.cliente_id !== String(body.clienteId))) return { status: 409, error: `Ese pedido ya se guardó (${codigoPedido(ya.numero)}). Para cambiarlo, abrilo y tocá «Editar pedido».` }
  }
  const entro = await pv.entrarPedidoMayorista(pg, { pedido_id: ya.id, cliente_id: String(body.clienteId), usuario })
  if (!entro.ok) return falla(entro)
  if (p.envio || estaba) {
    const e = await pv.ponerEnvioPedido(pg, { pedido_id: ya.id, envio: p.envio, transporte: null, usuario })
    if (!e.ok) return falla(e)
  }
  const sinStock = (entro.avisos ?? []).filter((a) => a.codigo === 'SIN_STOCK_EN_LIBRO').length
  return { ok: true, numero: Number(ya.numero), ...(sinStock ? { avisos: ['Otra venta se llevó uno de los productos mientras guardabas: falta stock para este pedido.'] } : {}), ficha: await ficha(pg, ya.id, deps) }
}

/** «Guardar cambios»: lo que ya estaba conserva su precio; lo nuevo, el de la lista. El descuento vale para todo el pedido. */
async function cambiar(pg, { body, usuario }, deps) {
  const p = leerPedido(body)
  if (p.error) return { status: 400, error: p.error }
  const pedido_id = String(body.pedidoId)
  const pv = await import('../motor/pedido/venta.mjs')
  const actual = await pv.fichaDePedidoMayorista(pg, { pedido_id })
  if (!actual.ok) return falla(actual)
  if (actual.pedido.etapa === 'en_preparacion') return { status: 409, error: 'El depósito lo está preparando: no se puede editar.' }
  const antes = descuentoDe(actual.pedido.contacto, actual.lineas)
  const lista = await pv.preciosMayoristas(pg, MARCA, [...new Set(p.lineas.map((l) => l.product_id))])
  const bases = p.lineas.map((l) => /** @type {[string, number|undefined]} */ ([claveVariante(l), antes.precios[claveVariante(l)] ?? lista.get(l.product_id)]))
  if (bases.some(([, b]) => !(Number(b) > 0))) return { status: 409, error: 'Un producto del pedido no tiene precio mayorista.' }
  const lineas = p.lineas.map((l, i) => ({ ...l, precio: Number(bases[i][1]) }))
  const { total } = cuentaDelPedido({ lineas, descuento: p.descuento, envio: p.envio, redondeo: await redondeoVigente(pg) })
  if (cambioElPrecio(p.visto, total)) return PRECIOS
  // Ya preparado: lo que se saca vuelve al estante (lo mismo que hace BDI). ⛔ es un faltante: el pedido estaba entero.
  const quedan = new Map(p.lineas.map((l) => [claveVariante(l), l.cantidad]))
  const vuelven = actual.pedido.etapa !== 'preparado' ? [] : actual.lineas.map((l) => ({ product_id: Number(l.product_id), size_id: Number(l.size_id), cantidad: Number(l.cantidad) - (quedan.get(claveVariante(l)) ?? 0) })).filter((x) => x.cantidad > 0)
  const r = await pv.cambiarPedidoMayorista(pg, { pedido_id, lineas: lineas.map((l) => ({ ...l, precio: conDescuento(l.precio, p.descuento) })), usuario, vuelven })
  if (!r.ok) return falla(r)
  // Después del cambio, ⛔ antes: `descuentoDe` lo verifica contra los renglones, así que si esto fallara el precio sigue siendo el bueno.
  await pg.query(`update pedido_mayorista set contacto = (coalesce(contacto, '{}'::jsonb) - 'descuento') || $2::jsonb where id = $1`,
    [pedido_id, JSON.stringify({ entrega: p.entrega, ...(p.descuento ? { descuento: guardadoDescuento(p.descuento, bases) } : {}) })])
  const e = await pv.ponerEnvioPedido(pg, { pedido_id, envio: p.envio, transporte: null, usuario })
  if (!e.ok) return falla(e)
  return { ok: true, numero: actual.pedido.numero, ficha: await ficha(pg, pedido_id, deps) }
}

/** «Enviar a preparación», «Marcar preparado» (baja el stock) y «Despachar» (frena sin pagar y sin cuenta corriente). */
async function paso(pg, { body, usuario }, deps) {
  const pv = await import('../motor/pedido/venta.mjs')
  const pedido_id = String(body.pedidoId)
  const [p] = (await pg.query('select numero, preparado_en from pedido_mayorista where id = $1', [pedido_id])).rows
  let r
  if (body.paso === 'preparar') r = await pv.mandarAPreparar(pg, { pedido_id, usuario })
  else if (body.paso === 'preparado') r = await pv.marcarLogistica(pg, { marca: MARCA, numero: Number(p.numero), evento: 'terminado', usuario })
  else if (body.paso === 'despachado') {
    if (!p.preparado_en) return { status: 409, error: 'El pedido todavía no está preparado.' }
    r = await pv.marcarLogistica(pg, { marca: MARCA, numero: Number(p.numero), evento: 'despachado', usuario })
  } else return { status: 400, error: 'No se pudo: volvé a intentar.' }
  return r.ok ? { ok: true, ficha: await ficha(pg, pedido_id, deps) } : falla(r)
}

/**
 * Las acciones de la pantalla.
 * @param {{ accion: string, body: any, usuario: string|null }} p
 * @param {{ conMotor: Function, escribir?: boolean, facturacion?: (ventaId: string, total: number) => Promise<any> }} deps
 */
export async function accionMayorista({ accion, body, usuario }, deps) {
  if (!ACCIONES_MAYORISTA.includes(accion)) return { status: 400, error: 'Acción desconocida' }
  if (!usuario) return { status: 400, error: 'No se pudo: volvé a intentar.' }
  if (!(await escribir(deps))) return { status: 409, error: 'Todavía no disponible.' }
  const dePedido = !['mayorista-guardar', 'mayorista-cliente-nuevo'].includes(accion)
  if (dePedido && !UUID.test(String(body?.pedidoId ?? ''))) return { status: 400, error: 'Falta el pedido.' }
  if (accion === 'mayorista-anular' && !String(body?.motivo ?? '').trim()) return { status: 400, error: 'Falta el motivo.' }
  return deps.conMotor(BASE, 'El pedido mayorista', async (pg) => {
    if (dePedido) {
      // El pedido tiene que ser de Stunned: el motor ⛔ mira la marca.
      const [p] = (await pg.query('select marca, venta_id::text, total from pedido_mayorista where id = $1', [String(body.pedidoId)])).rows
      if (!p || p.marca !== MARCA) return { status: 404, error: 'No está ese pedido.' }
      // Con la factura hecha, cambiar el monto o anular la dejaría mal: primero la nota de crédito. Sin poder saberlo, ⛔ se toca.
      if ((accion === 'mayorista-cambiar' || accion === 'mayorista-anular') && p.venta_id) {
        let f
        try { f = await facturacionDe(deps, p.venta_id, Number(p.total)) } catch (e) {
          console.error('[erp-mayorista] facturación antes de cambiar:', String(e?.message).slice(0, 120))
          return { status: 503, error: 'No se pudo ver si el pedido tiene factura. Probá de nuevo.' }
        }
        if (f?.entera || f?.partes > 0) return { status: 409, error: 'El pedido ya tiene factura: primero hay que hacer la nota de crédito.' }
      }
    }
    const e = { body, usuario }
    if (accion === 'mayorista-guardar') return guardar(pg, e, deps)
    if (accion === 'mayorista-cambiar') return cambiar(pg, e, deps)
    if (accion === 'mayorista-paso') return paso(pg, e, deps)
    if (accion === 'mayorista-cliente-nuevo') return clienteNuevo(pg, e)
    const pv = await import('../motor/pedido/venta.mjs')
    const pedido_id = String(body.pedidoId)
    if (accion === 'mayorista-anular') {
      const r = await pv.anularPedidoDelErp(pg, { pedido_id, motivo: String(body.motivo).trim().slice(0, 300), usuario })
      return r.ok ? { ok: true, ficha: await ficha(pg, pedido_id, deps) } : falla(r)
    }
    if (!UUID.test(String(body?.clienteId ?? ''))) return { status: 400, error: 'Falta el cliente.' }
    const r = await pv.entrarPedidoMayorista(pg, { pedido_id, cliente_id: String(body.clienteId), usuario })
    if (!r.ok) return falla(r)
    await whatsappDesdeElPedido(pg, pedido_id)
    return { ok: true, ficha: await ficha(pg, pedido_id, deps) }
  })
}
