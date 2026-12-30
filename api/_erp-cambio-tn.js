/**
 * «CAMBIAR PRODUCTO» de un pedido de Tienda Nube desde Areben Gestión (Bruno 12/13-dic-2026: «es el cambio mas grande e importante
 * que tenemos»; maqueta v6.6 cerrada). ⛔ Archivo `_`: NO es una ruta; lo monta `api/_erp.js`.
 *
 *   GET  ?recurso=erp&vista=cambio-tn&marca=…&tienda=…&tn_id=…[&venta_id=…]   el pedido EN VIVO (desglose, productos), el catálogo de
 *                                                                              la tienda con el DISPONIBLE del ERP por ubicación, y el progresivo
 *   POST { accion: 'cotizar-cambio-tn', marca, tienda, lineas }                 el progresivo del carrito nuevo (Resorty)
 *   POST { accion: 'cambiar-tn', marca, tienda, tn_id, venta_id?, … }           APLICA: Tienda Nube, la venta, el ajuste y la alerta
 *
 * El pedido de TN se lee y se escribe por el MOTOR (`erp.arebensrl.com/api/tn-pedido-editar`, con `ERP_LLAVE_MONITOR`): el monitor ⛔
 * tiene token de TN. El stock que se muestra es el de ERP › Stock (`listaDeStock`, el disponible), ⛔ el espejo de GN.
 *
 * Orden al aplicar (lo primero que falla frena lo que sigue):
 *   0. El ENSAYO de 2 en seco: si la venta o el stock ⛔ lo permiten, Tienda Nube ⛔ se toca.
 *   1. Tienda Nube: la edición con UN cupón hasta el total de Areben Gestión (Bruno 13-dic: «lo que no vaya como descuento que vaya
 *      como cupon»). Si TN ⛔ lo acepta, NADA se escribe.
 *   2. La venta (si hay: un pedido sin pagar ⛔ tiene): `corregirProductos` con `tn`, MISMO número, total del «Ahora»; con «Sin stock»
 *      el ajuste en la ubicación de la venta. Sin venta y con «Sin stock», el ajuste solo. El producto que falta queda en 0 (motor `stock/sin-stock.mjs`).
 *   ⚠️ Pedido DEVUELTO EN PARTE (Bruno 29-dic, #7914): TN ⛔ lo deja editar ⇒ el paso 1 ⛔ corre: sólo «Eliminar», en la venta y el stock.
 *   3. La «Alerta de stock» (Bruno 13-dic): si después del ajuste quedan unidades en CUALQUIER ubicación ⇒ Alertas + tarea de Lorena.
 * La cuenta se rehace acá con el MISMO núcleo que la ventana (`lib/erp/cambio-tn.core.js`): ⛔ se confía en el total del navegador.
 */
import { deTN, indiceDe, listaPublicada } from './_erp-catalogo-tn.js'
import { listaDeStock } from './_erp-stock.js'
import { conDesglose, cuentasCambio, devueltoEnParte, MOTIVOS, sinSacadas } from '../lib/erp/cambio-tn.core.js'
import { ajustarNoEncontrado, incidenciaParaStock } from './_erp-no-encontrado.js'
import { separarNoEncontrados } from '../lib/erp/no-encontrado.core.js'
import { alertasSinStock } from './_erp-alerta-sin-stock.js'
import { NOMBRE_DEPOSITO, vendeDesde } from '../lib/erp/stock.core.js'

const MOTOR = 'https://erp.arebensrl.com/api/tn-pedido-editar'
const TIENDAS_DE = { bdi: ['bdi'], zattia: ['zattia', 'stunned'] }
/** La ubicación de las ventas de la tienda online (motor `DEPOSITO_ONLINE`, `lib/tn/venta.mjs`): ahí resta el ajuste de un pedido sin venta. */
const DEPOSITO_ONLINE = { bdi: 'deposito_minorista', zattia: 'local', stunned: 'local' }
const UUID = /^[0-9a-f-]{36}$/i
const entero = (x) => /^\d{1,18}$/.test(String(x ?? ''))
const num = (v) => (v == null || v === '' ? 0 : Number(v) || 0)

const invalido = (marca, tienda) => (!TIENDAS_DE[marca] ? 'Marca inválida' : !TIENDAS_DE[marca].includes(tienda) ? 'Esa tienda no es de esta marca' : null)

/** Al motor, con la llave. `{ status, cuerpo }`; si ⛔ contesta, `{ status: 503 }`. */
async function alMotor(cuerpo, { env = process.env, fetchFn = fetch, espera = 25_000 } = {}) {
  if (!env.ERP_LLAVE_MONITOR) { console.error('[erp] cambio-tn: falta ERP_LLAVE_MONITOR'); return { status: 503, cuerpo: { error: 'Todavía no disponible.' } } }
  try {
    const r = await fetchFn(MOTOR, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(espera),
      headers: { 'content-type': 'application/json', 'x-erp-llave': env.ERP_LLAVE_MONITOR }, body: JSON.stringify(cuerpo) })
    return { status: r.status, cuerpo: await r.json().catch(() => null) }
  } catch (e) {
    console.error(`[erp] cambio-tn: el motor no contestó (${e?.name ?? 'error'})`)
    return { status: 503, cuerpo: { error: 'Tienda Nube no respondió: mirá el pedido en Tienda Nube antes de volver a intentar.' } }
  }
}
/** Lo que Tienda Nube rechazó llega con su JSON: queda en el log, ⛔ en la pantalla. */
const errorDelMotor = (r) => {
  if (r.cuerpo?.error?.codigo === 'RECHAZADO') {
    console.error(`[erp] cambio-tn: ${r.cuerpo.error.mensaje}`)
    return { status: 409, error: 'Tienda Nube no aceptó el cambio del pedido.', codigo: 'RECHAZADO' }
  }
  return otroError(r)
}
const otroError = (r) => ({ status: r.status === 409 ? 409 : r.status === 400 ? 400 : 503, error: r.cuerpo?.error?.mensaje ?? r.cuerpo?.error ?? 'No se pudo: volvé a intentar.', codigo: r.cuerpo?.error?.codigo })

/** El desglose del último cambio de esta venta (motor `detalle.regla`), o null. */
const SQL_REGLA = `select detalle->'regla' as regla from venta_correccion where venta_id = $1 and detalle->'regla' is not null and detalle->'regla' <> 'null'::jsonb order by creada_en desc limit 1`

/**
 * El total de la venta en Areben Gestión, si después de un cambio se le editó la DIFERENCIA (bonificación o forma de pago, motor sql/105):
 * Tienda Nube ⛔ se entera ⇒ un segundo cambio tiene que partir de ÉSTE, ⛔ del del pedido (se perdía la bonificación).
 */
const SQL_TOTAL = `select total_despues::float as total from venta_correccion where venta_id = $1 and exists (select 1 from venta_correccion d where d.venta_id = $1 and to_jsonb(d)->>'tipo' = 'diferencia') order by creada_en desc, id desc limit 1`
/** Lo que salió del pedido sólo en Areben Gestión (motor `lib/tn/sacadas.mjs`) y el total que quedó, o null. */
const SQL_SACADAS = `select (select jsonb_agg(x) from venta_correccion k cross join lateral jsonb_array_elements(k.detalle->'tn_lineas') x
    where k.venta_id = $1 and jsonb_typeof(k.detalle->'tn_lineas') = 'array') as lineas,
  (select total_despues::float from venta_correccion where venta_id = $1 order by creada_en desc, id desc limit 1) as total`
const sacadasDe = async (pg, ventaId) => { const r = (await pg.query(SQL_SACADAS, [ventaId])).rows[0]; return r?.lineas?.length ? r : null }
const conTotal = (pedido, total) => (total == null ? pedido : { ...pedido, total })
/**
 * Lo que abre la ventana. El catálogo: las variantes PUBLICADAS de la tienda (el espejo `tn_variante`), cada una con su variante del ERP y
 * su stock por ubicación y disponible (ERP › Stock). Una variante sin cruce ⛔ se puede elegir (va sin stock).
 */
export async function datosCambioTN({ marca, tienda, tn_id, venta_id }, deps) {
  const mal = invalido(marca, tienda)
  if (mal) return { status: 400, error: mal }
  if (!entero(tn_id)) return { status: 400, error: 'Falta el pedido.' }
  const [leido, catalogo, stock] = await Promise.all([
    alMotor({ accion: 'cotizar', tienda, tn_id: Number(tn_id) }, deps),
    deps.conMotor(marca, 'Cambiar producto · catálogo', async (pg) => {
      const indice = await indiceDe(pg)
      const filas = await listaPublicada(pg, tienda, indice)
      const venta = venta_id && UUID.test(venta_id) ? (await pg.query(`select numero, estado, deposito from venta where id = $1`, [venta_id])).rows[0] ?? null : null
      const regla = venta ? (await pg.query(SQL_REGLA, [venta_id])).rows[0]?.regla ?? null : null
      const total = venta ? (await pg.query(SQL_TOTAL, [venta_id])).rows[0]?.total ?? null : null
      const sacadas = venta ? await sacadasDe(pg, venta_id) : null
      return { filas, venta, regla, total, sacadas, indice }
    }),
    listaDeStock({ marca }, deps),
  ])
  if (leido.status !== 200) return errorDelMotor(leido)
  if (catalogo?.status) return catalogo
  const porVariante = new Map((stock?.filas || []).map((f) => [`${f.producto}/${f.talle}`, f]))
  const deps2 = (stock?.depositos || []).filter((d) => d !== 'deposito_mayorista' && vendeDesde(d))
  const stockDe = (erp) => {
    const f = erp ? porVariante.get(`${erp.product_id}/${erp.size_id}`) : null
    return f ? { porUbicacion: Object.fromEntries(deps2.map((d) => [d, num(f.deps?.[d])])), disponible: num(f.disponible) } : { porUbicacion: {}, disponible: 0 }
  }
  const items = catalogo.filas.map((f) => ({ ...f, ...stockDe(f.erp) }))
  const porId = new Map(items.map((i) => [i.variant_id, i]))
  const pedido = conTotal(conDesglose(sinSacadas(leido.cuerpo.pedido, catalogo.sacadas), catalogo.regla), catalogo.total)
  return {
    pedido: { ...pedido, productos: pedido.productos.map((p) => { const i = porId.get(p.variant_id); return { ...p, erp: i?.erp ?? null, valores: i?.valores ?? [], nombreProducto: i?.nombre ?? p.nombre, porUbicacion: i?.porUbicacion ?? {}, disponible: i?.disponible ?? 0 } }) },
    progresivo: leido.cuerpo.progresivo,
    venta: catalogo.venta ? { numero: Number(catalogo.venta.numero), estado: catalogo.venta.estado, deposito: catalogo.venta.deposito } : null,
    catalogo: items,
    ubicaciones: deps2.map((d) => ({ id: d, nombre: NOMBRE_DEPOSITO[d] ?? d })),
  }
}

/** El progresivo del carrito nuevo (Resorty, por el motor). */
export async function cotizarCambioTN({ body }, deps) {
  const mal = invalido(body?.marca, body?.tienda)
  if (mal) return { status: 400, error: mal }
  const lineas = Array.isArray(body?.lineas) ? body.lineas.slice(0, 60) : []
  if (!lineas.every((l) => entero(l?.product_id) && entero(l?.variant_id) && Number.isInteger(l?.cantidad) && l.cantidad > 0)) return { status: 400, error: 'Faltan los productos.' }
  const r = await alMotor({ accion: 'cotizar', tienda: body.tienda, lineas: lineas.map((l) => ({ product_id: Number(l.product_id), variant_id: Number(l.variant_id), cantidad: l.cantidad, ...(l.precio != null ? { precio: num(l.precio) } : {}) })) }, deps)
  return r.status === 200 ? { progresivo: r.cuerpo.progresivo } : errorDelMotor(r)
}

/**
 * APLICA el cambio. `body`: `{ marca, tienda, tn_id, venta_id?, motivo, cambiar: [{ linea_id, cantidad }], agregar: [{ product_id, variant_id, cantidad }],
 * tildes?, bonificacion?, forma?, notificar?, ref }` (ids de TN; la variante del ERP la pone el servidor con el mismo cruce).
 */
export async function aplicarCambioTN({ body, usuario }, deps) {
  const b = body ?? {}
  const mal = invalido(b.marca, b.tienda)
  if (mal) return { status: 400, error: mal }
  if (!entero(b.tn_id)) return { status: 400, error: 'Falta el pedido.' }
  if (!MOTIVOS.includes(b.motivo)) return { status: 400, error: 'Falta el motivo.' }
  if (b.venta_id != null && !UUID.test(String(b.venta_id))) return { status: 400, error: 'Venta inválida.' }
  const ref = typeof b.ref === 'string' && /^[\w:-]{8,80}$/.test(b.ref) ? b.ref : null
  if (!ref) return { status: 400, error: 'Falta la referencia del cambio.' }
  const cambiar = (Array.isArray(b.cambiar) ? b.cambiar : []).filter((c) => entero(c?.linea_id) && Number.isInteger(c?.cantidad) && c.cantidad >= 0)
  const agregar = (Array.isArray(b.agregar) ? b.agregar : []).filter((a) => entero(a?.product_id) && entero(a?.variant_id) && Number.isInteger(a?.cantidad) && a.cantidad > 0)
  if (!cambiar.length && !agregar.length) return { status: 400, error: 'No hay nada que cambiar.' }
  const sinStock = b.motivo === 'Sin stock'
  // «Producto no encontrado» (Bruno 29-dic): lo que faltó en la preparación se ajusta en el DEPÓSITO, ⛔ en la ubicación de la venta (`seAjustan`).
  // Sólo se pregunta si la ficha lo dice; si ⛔ se puede confirmar, ⛔ se toca nada (ni Tienda Nube).
  let incidencia = null
  if (sinStock && b.no_encontrado === true && b.venta_id) {
    try { incidencia = await incidenciaParaStock({ marca: b.marca, id: b.venta_id }, deps) } catch (e) {
      console.error(`[erp] cambio-tn: no encontrado ${b.venta_id}`, e?.message ?? e)
      return { status: 503, error: 'No se pudo: volvé a intentar.' }
    }
  }

  // La venta ya tomó este cambio (el «Cambiar producto» dos veces, la red que se cortó): ⛔ se vuelve a editar TN.
  if (b.venta_id) {
    const ya = await deps.conMotor(b.marca, 'Cambiar producto · ya hecho', async (pg) => (await pg.query('select 1 from venta_correccion where venta_id = $1 and ref = $2', [b.venta_id, ref])).rows[0])
    if (ya && !ya.status) return { status: 200, ya: true }
  }

  // El pedido EN VIVO y el progresivo del carrito nuevo ⇒ la cuenta, con el mismo núcleo que la ventana.
  const leido = await alMotor({ accion: 'cotizar', tienda: b.tienda, tn_id: Number(b.tn_id) }, deps)
  if (leido.status !== 200) return errorDelMotor(leido)
  const previo = b.venta_id ? await deps.conMotor(b.marca, 'Cambiar producto · desglose', async (pg) => ({
    regla: (await pg.query(SQL_REGLA, [b.venta_id])).rows[0]?.regla ?? null, total: (await pg.query(SQL_TOTAL, [b.venta_id])).rows[0]?.total ?? null,
    sacadas: await sacadasDe(pg, b.venta_id) })) : {}
  if (previo.status) return previo
  const pedido = conTotal(conDesglose(sinSacadas(leido.cuerpo.pedido, previo.sacadas ?? null), previo.regla ?? null), previo.total)
  if (!pedido.editable) return { status: 409, error: `El pedido ${pedido.numero} ya está empaquetado.`, codigo: 'EMPAQUETADO' }
  const soloVenta = devueltoEnParte(pedido)
  if (soloVenta && !b.venta_id) return { status: 409, error: `El pedido ${pedido.numero} está devuelto en parte y no tiene venta.` }
  if (soloVenta && agregar.length) return { status: 409, error: 'Tienda Nube no deja cambiar un pedido devuelto en parte: sólo se puede eliminar un producto.' }
  const cantidad = new Map(pedido.productos.map((p) => [p.linea_id, p.cantidad]))
  for (const c of cambiar) {
    if (!cantidad.has(Number(c.linea_id))) return { status: 409, error: 'Ese producto ya no está en el pedido de Tienda Nube: volvé a abrir la ventana.' }
    cantidad.set(Number(c.linea_id), c.cantidad)
  }
  const quedan = pedido.productos.map((p) => ({ product_id: p.product_id, variant_id: p.variant_id, cantidad: cantidad.get(p.linea_id), precio: p.precio })).filter((l) => l.cantidad > 0)
  const cot = await alMotor({ accion: 'cotizar', tienda: b.tienda, lineas: [...quedan, ...agregar.map((a) => ({ product_id: Number(a.product_id), variant_id: Number(a.variant_id), cantidad: a.cantidad }))] }, deps)
  if (cot.status !== 200) return errorDelMotor(cot)
  const precioNuevo = (vid) => num(cot.cuerpo.precios?.[String(vid)])
  const lineas = [...quedan.map((l) => ({ precio: l.precio, cantidad: l.cantidad })), ...agregar.map((a) => ({ precio: precioNuevo(a.variant_id), cantidad: a.cantidad }))]
  if (!lineas.length) return { status: 400, error: 'El pedido no puede quedar sin productos.' }
  const pagado = !!b.venta_id
  const c = cuentasCambio({ pedido, lineas, progresivo: num(cot.cuerpo.progresivo?.monto), progresivoTexto: cot.cuerpo.progresivo?.texto, tildes: b.tildes, bonificacion: b.bonificacion, forma: b.forma, pagado })
  if (c.noCierra) return { status: 409, error: `Los descuentos del pedido ${pedido.numero} no cierran en Tienda Nube.`, codigo: 'NO_CIERRA' }
  if (c.pideForma && !c.forma) return { status: 400, error: 'Falta la forma de pago.' }

  // Los productos en el ERP: lo que sale y lo que entra, con el mismo cruce que la venta de TN.
  /** Los valores de cada variante (modelo de funda, color): van en el ajuste y en la «Alerta de stock». */
  let valoresTN = new Map()
  /** El nombre del producto de cada variante (lo que entra va así al historial del pedido). */
  let nombreTN = new Map()
  const cruce = await deps.conMotor(b.marca, 'Cambiar producto · cruce', async (pg) => {
    const indice = await indiceDe(pg)
    const ids = [...pedido.productos.map((p) => p.variant_id), ...agregar.map((a) => Number(a.variant_id))]
    const tvs = (await pg.query('select v.variant_id::text, v.sku, v.barcode, v.valores, p.nombre from tn_variante v left join tn_producto p on p.tienda = v.tienda and p.tn_id = v.tn_product_id where v.tienda = $1 and v.variant_id = any($2::bigint[])', [b.tienda, ids])).rows
    valoresTN = new Map(tvs.map((tv) => [Number(tv.variant_id), Array.isArray(tv.valores) ? tv.valores : []]))
    nombreTN = new Map(tvs.map((tv) => [Number(tv.variant_id), tv.nombre ?? null]))
    return new Map(tvs.map((tv) => [Number(tv.variant_id), deTN(indice, tv)]))
  })
  if (cruce?.status) return cruce
  const sale = []
  for (const cc of cambiar) {
    const p = pedido.productos.find((x) => x.linea_id === Number(cc.linea_id))
    const n = p.cantidad - cc.cantidad
    if (n <= 0) continue
    const erp = cruce.get(p.variant_id)
    if (!erp) return { status: 409, error: `${p.nombre ?? 'Ese producto'} no está vinculado en Areben Gestión.` }
    // «STAR CASE · iPhone 16 Pro Max · Gris»: el nombre de TN sin su «(…)» y la variante (Bruno 13-dic: «tambien poner la variante de modelo de funda»).
    const valores = valoresTN.get(p.variant_id) ?? []
    const nombre = valores.length ? [String(p.nombre ?? '').replace(/\s*\(.*\)\s*$/, ''), ...valores].filter(Boolean).join(' · ') : p.nombre
    sale.push({ product_id: Number(erp.product_id), size_id: Number(erp.size_id), cantidad: n, nombre })
  }
  const { sinAjuste, conAjuste } = separarNoEncontrados(sale, incidencia)
  // El ajuste del motor va por el cambio ENTERO, en la ubicación de la venta: mezclados, lo que faltó en el Depósito saldría de ahí.
  if (sinAjuste.length && conAjuste.length) return { status: 409, error: 'Cambiá primero el producto no encontrado y después los demás.' }
  const ajusta = sinStock && !sinAjuste.length
  const entra = []
  for (const a of agregar) {
    const erp = cruce.get(Number(a.variant_id))
    if (!erp) return { status: 409, error: 'Ese producto no está vinculado en Areben Gestión.' }
    entra.push({ product_id: Number(erp.product_id), size_id: Number(erp.size_id), cantidad: a.cantidad, precio: precioNuevo(a.variant_id) })
  }

  // LA VENTA (o el ajuste solo, sin venta). Con `seco` hace todo igual y ⛔ guarda nada.
  const deposito = DEPOSITO_ONLINE[b.tienda]
  /** Lo que el pedido SIGUE llevando de una variante del ERP (de dos, sale una). */
  const quedanDe = (s) => quedan.reduce((n, l) => { const e = cruce.get(l.variant_id); return n + (e && Number(e.product_id) === s.product_id && Number(e.size_id) === s.size_id ? l.cantidad : 0) }, 0)
  const enLaVenta = (cupon, seco) => deps.conMotor(b.marca, `Cambiar producto · venta${seco ? ' (ensayo)' : ''}`, async (pg) => {
    if (b.venta_id) {
      const { corregirProductos } = await import('../motor/venta/correccion.mjs')
      // Lo que sale, contra las líneas VIGENTES de la venta (lo ya sacado por otra corrección ⛔ se vuelve a sacar).
      const lineasVenta = (await pg.query(`select l.id::text, l.product_id::text, l.size_id::text, l.cantidad,
          l.cantidad + coalesce((select sum(d.cantidad) from venta_linea d where d.linea_origen_id = l.id), 0) as quedan
        from venta_linea l where l.venta_id = $1 and l.cantidad > 0 order by l.n`, [b.venta_id])).rows
      const sacar = []
      for (const s of sale) {
        let falta = s.cantidad
        for (const l of lineasVenta) {
          if (!falta || String(l.product_id) !== String(s.product_id) || String(l.size_id) !== String(s.size_id)) continue
          const n = Math.min(falta, Number(l.quedan))
          if (n > 0) { sacar.push({ linea_id: l.id, cantidad: n }); l.quedan -= n; falta -= n }
        }
      }
      const r = await corregirProductos(pg, { venta_id: b.venta_id, motivo: b.motivo, usuario, ref, sacar, agregar: entra,
        tn: { total: c.ahora, sin_stock: ajusta, pedido: pedido.numero, bonificacion: c.bonificacion || null, forma: c.forma, porcentaje: c.porcentaje,
          ...(soloVenta ? { tn_lineas: cambiar.map((x) => ({ linea_id: Number(x.linea_id), cantidad: x.cantidad })) } : {}),
          descuento_forma: c.descForma || null, cupon, notificar: !soloVenta && b.notificar === true, regla: c.regla } }, { seco })
      if (!r.ok) return { status: 409, error: r.error?.mensaje ?? 'No se pudo cambiar la venta.' }
      return { correccion: r.correccion, ajuste: r.ajuste ?? null }
    }
    if (sinStock && sale.length) {
      const { descontarSinStock } = await import('../motor/stock/sin-stock.mjs')
      const r = await descontarSinStock(pg, { linea: b.tienda, deposito, usuario, ref: `cambio-sin-stock:pedido:${b.tienda}:${b.tn_id}:${ref}`.slice(0, 120),
        detalle: `Sin stock: cambio del pedido ${pedido.numero}`, pedido: { tienda: b.tienda, tn_id: String(b.tn_id), numero: Number(pedido.numero) },
        faltan: sale.map((s) => ({ product_id: s.product_id, size_id: s.size_id, cantidad: s.cantidad, quedan: quedanDe(s) })) }, { seco })
      if (!r.ok) return { status: 409, error: r.error?.mensaje ?? 'No se pudo hacer el ajuste.' }
      return { correccion: null, ajuste: r.ajuste }
    }
    return { correccion: null, ajuste: null }
  })

  // 0. EL ENSAYO (16-dic, pedido 7773 de Zattia: TN cambió y la venta ⛔). Si acá ⛔ se puede, Tienda Nube ⛔ se toca.
  const ensayo = await enLaVenta(null, true)
  if (ensayo?.status) return ensayo

  // 1. TIENDA NUBE. Si ⛔ lo acepta, ⛔ se escribe nada.
  // Devuelto en parte: TN ⛔ se toca.
  const ed = soloVenta ? { status: 200, cuerpo: { pedido: { numero: pedido.numero, total: c.ahora } } } : await alMotor({ tienda: b.tienda, tn_id: Number(b.tn_id), cambiar: cambiar.map((x) => ({ linea_id: Number(x.linea_id), cantidad: x.cantidad })),
    agregar: agregar.map((a) => ({ product_id: Number(a.product_id), variant_id: Number(a.variant_id), cantidad: a.cantidad })),
    total: c.ahora, notificar: b.notificar === true, motivo: `Cambio de producto (${b.motivo}) desde Areben Gestión` }, { ...deps, espera: 40_000 })
  if (ed.status !== 200) return errorDelMotor(ed)
  const tn = ed.cuerpo

  // 2. LA VENTA, de verdad. Si igual falla (algo cambió en el medio), TN YA cambió: se dice.
  let correccion = null, ajuste = null
  const escrito = await enLaVenta(tn.cupon ?? null, false).catch((e) => {
    console.error(`[erp] cambio-tn ${b.tienda} ${pedido.numero}`, e)
    return { status: 500, error: 'no se pudo guardar.' }
  })
  if (escrito?.status) {
    if (soloVenta) return { status: escrito.status, error: `No se pudo cambiar la venta: ${escrito.error}` }
    console.error(`[erp] cambio-tn ${b.tienda} ${pedido.numero}: TN cambió pero Areben Gestión no: ${escrito.error}`)
    return { status: 409, error: `El pedido ${pedido.numero} de Tienda Nube ya cambió, pero la venta no: ${escrito.error}`, parcial: true }
  }
  correccion = escrito.correccion
  ajuste = escrito.ajuste
  let aviso = tn.aviso ?? null
  if (soloVenta) {
    // El libro y el stock de la tienda, al instante; si ⛔ contesta, lo cubre la lectura de cada 2 h.
    const rl = await alMotor({ accion: 'releer', tienda: b.tienda, tn_id: Number(b.tn_id) }, deps)
    if (rl.status !== 200) console.error(`[erp] cambio-tn ${b.tienda} ${pedido.numero}: no se pudo releer (${rl.status})`)
    if (c.dif < -0.01) aviso = 'Ya se devolvió plata en Tienda Nube: mirá cuánto antes de devolver.'
  }
  if (sinAjuste.length) {
    const a = await ajustarNoEncontrado({ marca: b.marca, linea: b.tienda, incidencia, salen: sinAjuste, usuario, ref: `cambio:${b.venta_id}:${ref}`, detalle: `Producto no encontrado: cambio del pedido ${pedido.numero}` }, deps)
    if (a && 'error' in a) aviso = [aviso, `El ajuste de stock no se hizo: ${a.error}`].filter(Boolean).join(' ')
    else ajuste = a
  }

  // 3. EL HISTORIAL DEL PEDIDO (motor sql/103; Bruno 13-dic: «aunque sea pedido, se pueda ver el historial»). Sobre una venta ya queda en
  // `venta_correccion`; sobre un pedido ⛔ quedaba nada. Si falla, ⛔ se rompe el cambio (TN y el stock ya están): se avisa en el log.
  if (!b.venta_id) {
    try {
      const nombreCon = (vid) => [nombreTN.get(Number(vid)), ...(valoresTN.get(Number(vid)) ?? [])].filter(Boolean).join(' · ') || `Producto ${vid}`
      await deps.conMotor(b.marca, 'Cambiar producto · historial del pedido', async (pg) => {
        const [{ hay }] = (await pg.query("select to_regclass('public.pedido_cambio') is not null as hay")).rows
        if (!hay) return null
        await pg.query(`insert into pedido_cambio (empresa_id, tienda, tn_id, numero, motivo, usuario, sale, entra, total_antes, total_despues, detalle)
          select empresa_id, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11::jsonb from marca where id = $1`,
        [b.tienda, b.tienda, Number(b.tn_id), Number(pedido.numero), b.motivo, usuario,
          JSON.stringify(sale.map((x) => ({ nombre: x.nombre, cantidad: x.cantidad }))),
          JSON.stringify(agregar.map((a) => ({ nombre: nombreCon(a.variant_id), cantidad: a.cantidad, precio: precioNuevo(a.variant_id) }))),
          num(pedido.total), c.ahora,
          JSON.stringify({ bonificacion: c.bonificacion || null, cupon: tn.cupon ?? null, notificar: b.notificar === true, ajuste: ajuste ? { numero: ajuste.numero, deposito: ajuste.deposito } : null })])
        return null
      })
    } catch (e) {
      console.error(`[erp] cambio-tn ${b.tienda} ${pedido.numero}: el historial del pedido no se guardó: ${e?.message ?? e}`)
    }
  }

  // 3. LA ALERTA DE STOCK: con «Sin stock», si después del ajuste quedan unidades en CUALQUIER ubicación (Bruno 13-dic). La misma que
  // la de «Cancelar» con «Sin stock» (`api/_erp-alerta-sin-stock.js`).
  const alertas = ajusta && sale.length
    ? await alertasSinStock({ marca: b.marca, linea: b.tienda, deposito, items: sale, pedido: pedido.numero, venta: correccion?.numero ?? null, usuario, que: `cambio-tn ${b.tienda} ${pedido.numero}` }, deps)
    : []

  return { status: 200, pedido: tn.pedido, aviso, correccion, ajuste, alertas, cuentas: { antes: c.antes, ahora: c.ahora, dif: c.dif, forma: c.forma, bonificacion: c.bonificacion } }
}
