/**
 * LA DEVOLUCIÓN DE UNA COMPRA YA RECIBIDA (Bruno 21-dic-2026). ⛔ Archivo `_`: NO es una ruta; lo monta `api/_erp.js`, que deja pasar sólo a quien
 * la ve (`veDevolucion`: todo el equipo desde el 22-dic). Las reglas viven en el motor (`motor/venta/devolucion-compra.core.mjs`).
 *
 *   GET  ?recurso=erp&vista=devolucion&marca=…&id=<venta>[&lineas=<id>,<id>]   lo que abre «Devolución»: productos, plazo, forma de pago y
 *        las opciones calculadas para lo elegido (`numeros`; sin `lineas`, todo)
 *        `sinRecibir` ({ via, seguimiento, situacion, retira, productos, envio, total } o null): se puede cargar «No la recibió»
 * El permiso de cada paso lo pide la puerta (`PERMISO_DE_ACCION` de `lib/permisos.core.js`): cambiar · desarmar (recibir) · revisar-falla.
 *   POST { accion: 'devolucion-crear', marca, ventaId, ref, lineas: [<id de línea>], nota?, recibida?, no_recibida? }   (permiso `cambiar`)
 *        `no_recibida: true` (Bruno 31-dic): el paquete que salió vuelve entero ⇒ «A recibir», por el total con el envío; ⛔ pide `recibida`
 *        `recibida` (AAAA-MM-DD): sólo si la lectura pidió `confirmar`: Tienda Nube ⛔ la da por entregada y quien la carga dice que ya la tiene
 *   POST { accion: 'devolucion-propuesta', marca, id, ref, cupon? }       el monto lo cambia Administración       (`cambiar`)
 *   POST { accion: 'devolucion-responder', marca, id, ref, respuesta, monto?, vuelve? }   el cupón lo crea Resorty (`cambiar`)
 *   POST { accion: 'devolucion-etiqueta', marca, id, ref, via, codigo?, costo? }                                  (`cambiar`)
 *   POST { accion: 'devolucion-recibir', marca, id, ref, donde, como, decision?, monto?, nota? }   entra al stock (`desarmar`)
 *   POST { accion: 'devolucion-revisar', marca, id, ref, decision, monto? }    la que llegó con falla               (`revisar-falla`)
 *   POST { accion: 'devolucion-reenviar', marca, id, ref, via, codigo?, costo? }   «Reenviar sin devolver»: salió o la retira (`desarmar`)
 *   POST { accion: 'devolucion-devuelta', marca, id, ref, monto, forma, nota? }   la plata ya devuelta (completa o parcial sale del monto) (`revisar-falla`)
 *   POST { accion: 'devolucion-cancelar', marca, id, ref, nota? }                                                (`cambiar`)
 *
 * Del navegador llegan IDs: el nombre, lo pagado, la lista, el costo y la entrega los lee el servidor. Los COSTOS salen sólo para los ADMINS
 * (`devolucionSinCostos`). «Pendiente de devolución de dinero» abre la TAREA de Administración en la Agenda (Bruno 21-dic: «Agenda, ⛔ Tablero»);
 * la cierra «Completar devolución» o la cancelación.
 */
import { fechasDe } from './_erp-cambio-envio.js'
import { LINEAS_DE } from './_erp-cambio-envio-plata.js'
import { SITUACION } from './_erp-redespacho.js'
import { abrirTareaDevolucionCompra, cerrarTareaDevolucionCompra } from './_erp-tarea-devolucion.js'
import { devolucionSinCostos, numerosSinCostos, recibidaCargada, tipoPorMonto } from '../lib/erp/devolucion.core.js'
import { conjuntosDe } from '../motor/venta/conjuntos.mjs'
import { CERRADAS, conPromocional, opcionesDe, pagadoDeLineas, plazoDeDevolucion, totalSinRecibir } from '../motor/venta/devolucion-compra.core.mjs'
import { cuponResorty } from '../motor/venta/falla-cupon.mjs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const mal = (error, status = 400, codigo) => ({ status, error, ...(codigo ? { codigo } : {}) })
const delMotor = (r) => mal(`${String(r.error.mensaje).replace(/\.$/, '')}.`, r.error.codigo === 'NO_ENCONTRADA' ? 404 : r.error.codigo === 'ENTRADA_INVALIDA' ? 400 : 409, r.error.codigo)
export const ACCIONES_DEVOLUCION = ['devolucion-crear', 'devolucion-propuesta', 'devolucion-responder', 'devolucion-etiqueta', 'devolucion-recibir', 'devolucion-revisar', 'devolucion-reenviar', 'devolucion-devuelta', 'devolucion-cancelar']
const ENTREGADAS = ['entregado', 'retirado']
/** Ya salió de nuestras manos (o estaba por salir): la clienta puede tenerla aunque nadie la marcó entregada (Bruno 22-dic). */
const PUEDE_TENERLA = ['listo', 'despachado']

const SQL_VENTA = `select v.id::text, v.marca, v.numero::int, v.estado, v.tipo, v.origen, v.prueba, v.ocurrida_en, v.subtotal::float, v.total::float, v.detalle, o.tienda, o.tn_id::text,
    o.numero::text as numero_tn, o.estado as estado_tn, o.envio_tipo, o.envio::float, o.envio_costo::float,
    (select string_agg(distinct c.nombre, ', ') from venta_pago p join cuenta_cobro c on c.id = p.cuenta_cobro_id where p.venta_id = v.id and p.monto > 0) as medio
  from venta v left join tn_orden o on v.origen = 'tn' and v.origen_ref = o.tienda || ':' || o.tn_id::text where v.id = $1 and v.marca = any($2)`
/** Cada línea con lo que queda (lo vendido menos lo cambiado), su costo y los precios vigentes cuando se vendió: el de lista (`online`) y el promocional (`oferta`). */
const SQL_LINEAS = `select l.id::text, l.n, l.product_id::text, l.size_id::text, coalesce(p.nombre, 'Sin nombre') as nombre, va.talle, l.cantidad, l.precio::float, l.importe::float, l.costo_unitario::float as costo,
    (select pp.precio::float from producto_precio pp where pp.marca = v.marca and pp.product_id = l.product_id and pp.lista = 'online' and pp.vigente_desde <= v.ocurrida_en
      order by pp.vigente_desde desc, pp.creada_en desc limit 1) as online,
    (select pp.precio::float from producto_precio pp where pp.marca = v.marca and pp.product_id = l.product_id and pp.lista = 'oferta' and pp.vigente_desde <= v.ocurrida_en
      order by pp.vigente_desde desc, pp.creada_en desc limit 1) as promocional,
    l.cantidad + coalesce((select sum(d.cantidad) from venta_linea d join venta c on c.id = d.venta_id where d.linea_origen_id = l.id and c.estado = 'confirmada'), 0)::int as quedan
  from venta_linea l join venta v on v.id = l.venta_id left join producto p on p.empresa_id = v.empresa_id and p.id = l.product_id
    left join variante va on va.empresa_id = v.empresa_id and va.product_id = l.product_id and va.size_id = l.size_id
  where l.venta_id = $1 and l.cantidad > 0 order by l.n`

const nombreDe = (l) => [l.nombre, l.talle].filter(Boolean).join(' · ')

/** Por qué en esta venta ⛔ se pide una devolución, o null. */
function frenoDe(v, plazo, abierta) {
  if (v.estado !== 'confirmada') return 'La venta está anulada.'
  if (v.origen !== 'tn' || v.tipo !== 'venta' || !v.tienda) return 'La venta no es de Tienda Nube.'
  if (![...ENTREGADAS, ...PUEDE_TENERLA].includes(v.estado_tn)) return 'El pedido todavía no está entregado.'
  if (abierta) return 'Ya tiene una devolución abierta.'
  return plazo.freno
}

async function leer(marca, id, deps) {
  const r = await deps.conMotor(marca, 'Devolución · venta', async (pg) => {
    const v = (await pg.query(SQL_VENTA, [id, LINEAS_DE[marca]])).rows[0]
    if (!v) return mal('La venta no existe.', 404)
    const lineas = (await pg.query(SQL_LINEAS, [id])).rows
    const { hayDevolucionCompra } = await import('../motor/venta/devolucion-compra.mjs')
    const hay = await hayDevolucionCompra(pg)
    const usadas = hay ? (await pg.query(`select l.venta_linea_id::text as id, sum(l.cantidad)::int as n from devolucion_compra_linea l join devolucion_compra d on d.id = l.devolucion_id
      where d.venta_id = $1 and d.estado <> 'cancelada' group by 1`, [id])).rows : []
    const abierta = hay ? (await pg.query(`select 1 from devolucion_compra where venta_id = $1 and estado <> all($2) limit 1`, [id, CERRADAS])).rows.length > 0 : false
    const [c] = (await pg.query(`select coalesce(sum(monto), 0)::float as total, coalesce(sum(comision), 0)::float as comision from venta_pago where venta_id = $1`, [id])).rows
    const { hayCambioEnvio } = await import('../motor/pedido/apartado.mjs')
    const enCambio = (await hayCambioEnvio(pg)) && (await pg.query(`select 1 from cambio_envio where venta_id = $1 and estado = 'en_curso' limit 1`, [id])).rows.length > 0
    return { v, lineas, enCambio, usadas: new Map(usadas.map((x) => [x.id, x.n])), abierta, cobro: c }
  })
  if (r.status) return r
  return { ...r, f: await fechasDe(r.v, deps) }
}

/** El conjunto (la bikini) de una línea: `{ k, nombre }` o null. Se devuelve ENTERO (Bruno 22-dic): la ventana lo elige junto y el motor lo exige. */
function conjuntoDe(l, conjuntos) {
  const i = conjuntos.findIndex((c) => (c.piezas || []).some((p) => Number(p.product_id) === Number(l.product_id) && Number(p.size_id) === Number(l.size_id)))
  return i < 0 ? null : { k: i + 1, nombre: conjuntos[i].nombre || 'Conjunto' }
}

/** Los productos que se pueden devolver, con lo pagado sin el envío, el precio con que se vendió, la lista y si tenía precio promocional. */
function productosDe(r) {
  const pag = pagadoDeLineas(r.lineas, { subtotal: r.v.subtotal, total: r.v.total, envio: Number(r.v.envio) || 0 })
  const conjuntos = conjuntosDe(r.v)
  return r.lineas.map((l, i) => {
    const unidad = Number(l.precio) || Number(l.importe) / l.cantidad, lista = Number(l.online) > 0 ? Number(l.online) : unidad
    return { linea_id: l.id, nombre: nombreDe(l), pagado: Math.round((pag[i] / l.cantidad) * 100) / 100, precio: Math.round(unidad * 100) / 100, lista: Math.round(lista * 100) / 100, costo: l.costo == null ? null : Number(l.costo),
      sale: conPromocional({ lista: l.online, promocional: l.promocional }), conjunto: conjuntoDe(l, conjuntos), quedan: Math.max(0, Math.min(Number(l.quedan), Number(l.cantidad)) - (r.usadas.get(l.id) ?? 0)) }
  }).filter((p) => p.quedan > 0)
}

/**
 * «No la recibió» (Bruno 31-dic, #7866): salió, ⛔ figura entregado y vuelve ENTERO ⇒ por dónde fue y cuánto se devuelve; si no, null. Un pedido
 * sin código ni transporte conocido (cadetería, o Tienda Nube ⛔ contestó) tampoco: ⛔ se sabe qué paquete esperar.
 */
function sinRecibirDe(r, recibida) {
  const { v, f } = r
  if (v.estado_tn !== 'despachado' || recibida || r.enCambio) return null
  const via = /andreani/i.test(String(f.envio ?? '')) ? 'andreani' : f.tracking || /correo/i.test(String(f.envio ?? '')) ? 'correo' : null
  if (!via || !r.lineas.length || r.lineas.some((l) => Number(l.quedan) !== Number(l.cantidad) || r.usadas.get(l.id))) return null
  const t = totalSinRecibir({ total: v.total, cobrado: r.cobro?.total, envio: v.envio })
  return t.total > 0 ? { via, seguimiento: f.tracking ?? null, situacion: SITUACION[f.correo] ?? null, retira: v.envio_tipo === 'pickup', ...t } : null
}

export async function datosDevolucion({ marca, id, lineas = null, numeros = false }, deps) {
  if (!UUID.test(String(id || ''))) return mal('Venta inválida')
  const r = await leer(marca, id, deps)
  if (r.status) return r
  const recibida = r.f.entregada ?? null
  // Sin entrega en Tienda Nube (o sin su fecha), lo confirma quien la carga: la fecha del Correo, si está, va propuesta.
  const confirmar = !recibida || !ENTREGADAS.includes(r.v.estado_tn)
  const plazo = plazoDeDevolucion({ recibida }, deps.ahora?.() ?? Date.now())
  const productos = productosDe(r)
  const elegidos = lineas ? productos.filter((p) => lineas.includes(p.linea_id)) : productos
  const local = r.v.envio_tipo === 'pickup' && !(Number(r.v.envio) > 0)
  // La comisión real de la venta (como la falla); sin ella, la cuenta vieja del 2,5%.
  const cobro = Number(r.cobro?.total) > 0 ? { total: Number(r.cobro.total), comision: Number(r.cobro.comision) || 0, plataforma: 0, sin_comision: 0 } : null
  const n = elegidos.length ? opcionesDe({ marca: r.v.marca, lineas: elegidos.map((p) => ({ ...p, cantidad: p.quedan })), envio: Number(r.v.envio) || 0, envioCosto: Number(r.v.envio_costo) || 0, local, cobro }) : null
  return {
    venta: { id: r.v.id, numero: r.v.numero, pedido: r.v.numero_tn, marca: r.v.marca }, recibida, vence: plazo.vence, freno: frenoDe(r.v, confirmar ? { freno: null } : plazo, r.abierta), confirmar, comprada: r.v.ocurrida_en, sinRecibir: sinRecibirDe(r, recibida),
    medio: r.v.medio ?? '', envio: Number(r.v.envio) || 0, envioCosto: numeros ? Number(r.v.envio_costo) || 0 : 0, local, cobro: numeros ? cobro : null,
    productos: numeros ? productos : productos.map((p) => ({ ...p, costo: null })), numeros: numeros ? n : numerosSinCostos(n),
  }
}

const ref = (b) => (typeof b?.ref === 'string' && b.ref.trim() ? b.ref.trim().slice(0, 120) : null)

/**
 * Lo que llega de la ventana, controlado de nuevo. `puede(verbo)`: el permiso en esa marca (lo calcula `api/_erp.js`; acá sólo para saber si es Administración y cambia montos); `numeros`: es admin.
 * Lo que abre o cierra la tarea de la Agenda es MEJOR ESFUERZO: lo hecho en la devolución ya quedó (como la diferencia).
 */
export async function accionDevolucion({ accion, body, usuario, puede, numeros = false }, deps) {
  const marca = String(body?.marca || '')
  if (!ACCIONES_DEVOLUCION.includes(accion)) return mal('Acción inválida')
  if (!ref(body)) return mal('Falta la referencia.')
  const admin = puede('revisar-falla')
  const m = await import('../motor/venta/devolucion-compra.mjs')
  const salida = (r) => (r.ok ? { devolucion: numeros ? r.devolucion : devolucionSinCostos(r.devolucion) } : r.status ? r : delMotor(r))
  if (accion === 'devolucion-crear') {
    const id = String(body.ventaId || '')
    if (!UUID.test(id)) return mal('Venta inválida')
    // El plazo y los productos se leen otra vez: la ventana pudo quedar abierta.
    const d = await datosDevolucion({ marca, id, numeros: true }, deps)
    if (d.status) return d
    // Lo cargado a mano manda sobre la fecha propuesta: el plazo se mira con ésa.
    if (d.freno) return mal(d.freno, 409, 'FRENO')
    let { recibida, vence } = d
    const sin = body.no_recibida === true
    if (sin && !d.sinRecibir) return mal('Este pedido no se puede cargar como «No la recibió».', 409, 'FRENO')
    if (sin) recibida = vence = null
    else if (d.confirmar) {
      const c = recibidaCargada(body.recibida, { venta: d.comprada, ahora: deps.ahora?.() ?? Date.now() })
      if (c.error) return mal(c.error)
      const p = plazoDeDevolucion({ recibida: c.recibida }, deps.ahora?.() ?? Date.now())
      if (p.freno) return mal(p.freno, 409, 'FRENO')
      recibida = c.recibida; vence = p.vence
    }
    // «No la recibió»: van todos los productos, ⛔ los que diga la ventana.
    const pide = sin ? d.productos.map((p) => p.linea_id) : Array.isArray(body.lineas) ? body.lineas.map((x) => String(x).toLowerCase()) : []
    const lineas = []
    for (const lid of pide) {
      const p = d.productos.find((x) => x.linea_id === lid)
      if (!p) return mal('Ese producto no se puede devolver.', 409, 'NO_ENCONTRADA')
      lineas.push({ linea_id: p.linea_id, cantidad: p.quedan, nombre: p.nombre })
    }
    if (!lineas.length) return mal('Falta qué devuelve.')
    return salida(await deps.conMotor(marca, 'Devolución · crear', (pg) => m.crearDevolucion(pg, { ref: ref(body), marca, venta_id: id, usuario, nota: body.nota, medio: d.medio,
      detalle: { recibida, vence }, lineas, ...(sin ? { no_recibida: { via: d.sinRecibir.via, seguimiento: d.sinRecibir.seguimiento } } : {}) })))
  }
  const id = String(body.id || '')
  if (!UUID.test(id)) return mal('Devolución inválida')
  const e = { id, marca, usuario, ref: ref(body) }
  const r = await deps.conMotor(marca, `Devolución · ${accion}`, async (pg) => (
    accion === 'devolucion-propuesta' ? m.propuestaDevolucion(pg, { ...e, cupon: body.cupon ?? null, admin })
      // El CUPÓN lo crea Resorty por la MISMA puerta de la falla (llave: el id de la devolución). ⛔ código escrito; si falla, se reintenta.
      : accion === 'devolucion-responder' ? m.responderDevolucion(pg, { ...e, respuesta: body.respuesta, monto: body.monto, ...(typeof body.vuelve === 'boolean' ? { vuelve: body.vuelve } : {}), admin },
        { crearCupon: deps.cuponFalla ?? cuponResorty(process.env) })
      : accion === 'devolucion-etiqueta' ? m.etiquetaDevolucion(pg, { ...e, via: body.via, codigo: body.codigo, costo: body.costo })
      : accion === 'devolucion-recibir' ? m.recibirDevolucion(pg, { ...e, donde: body.donde, ...(Array.isArray(body.renglones) ? { renglones: body.renglones } : { como: body.como }), decision: body.decision, monto: body.monto, nota: body.nota })
      : accion === 'devolucion-revisar' ? m.revisarDevolucion(pg, { ...e, decision: body.decision, monto: body.monto })
      : accion === 'devolucion-reenviar' ? m.reenviarDevolucion(pg, { ...e, via: body.via, codigo: body.codigo, costo: body.costo })
      : accion === 'devolucion-devuelta' ? m.devueltaDevolucion(pg, { ...e, tipo: tipoPorMonto(await m.unaDevolucion(pg, id), body.monto), monto: body.monto, forma: body.forma, nota: body.nota })
        : m.cancelarDevolucion(pg, { ...e, nota: body.nota })))
  if (r.ok && !r.ya_existia) await tareaDe(accion, r, deps)
  return salida(r)
}

/** La tarea de Administración: se abre al quedar «Pendiente de devolución de dinero» y se cierra con la plata devuelta o la cancelación. */
async function tareaDe(accion, r, deps) {
  const d = r.devolucion
  if (r.pasa === 'pendiente') {
    const monto = d.respuesta === 'plata' ? (await import('../motor/venta/devolucion-compra.core.mjs')).montoADevolver(d) : 0
    if (monto > 0) await (deps.abrirTarea ?? abrirTareaDevolucionCompra)({ marca: d.marca, ventaId: d.venta_id, numero: d.venta_numero, pedido: d.pedido, monto, medio: d.medio, usuario: d.usuario, motivo: d.nota, conEnvio: d.no_recibida === true }, deps)
  }
  if (accion === 'devolucion-devuelta' || accion === 'devolucion-cancelar') await (deps.cerrarTarea ?? cerrarTareaDevolucionCompra)({ ventaId: d.venta_id }, deps)
}

/** Para la ficha: las devoluciones de la venta; los costos, sólo para los admins. Si ⛔ se pueden leer, ninguna (la ficha ⛔ se rompe). */
export async function devolucionesDe({ marca, id, numeros = false }, deps) {
  try {
    const r = await deps.conMotor(marca, 'Devolución · ficha', async (pg) => ({ lista: await (await import('../motor/venta/devolucion-compra.mjs')).devolucionesDeVenta(pg, id) }))
    return (r.lista ?? []).map((d) => (numeros ? d : devolucionSinCostos(d)))
  } catch (e) {
    console.error('[erp] devolución: ficha', e?.message ?? e)
    return []
  }
}

/**
 * Las que esperan el producto hace más de 20 días desde la etiqueta, canceladas (Bruno 21-dic). Lo corre el reloj diario de la Agenda; mejor
 * esfuerzo por marca: una que ⛔ se pudo leer ⛔ frena a la otra.
 */
export async function cancelarDevolucionesVencidas(deps) {
  const hechas = []
  for (const marca of Object.keys(LINEAS_DE)) {
    try {
      const r = await deps.conMotor(marca, 'Devolución · vencidas', async (pg) => ({ lista: await (await import('../motor/venta/devolucion-compra.mjs')).cancelarVencidas(pg, LINEAS_DE[marca]) }))
      hechas.push(...(r.lista ?? []).map((d) => ({ marca, venta: d.venta_numero })))
    } catch (e) {
      console.error('[erp] devolución: vencidas', marca, e?.message ?? e)
    }
  }
  return hechas
}

/**
 * El RELOJ de la devolución: `GET ?recurso=erp-devolucion&tarea=vencidas` (cron de `vercel.json`, una vez por día). ⛔ Archivo `_`: entra por
 * `api/datos.js`. Sin sesión: lo llama el cron de Vercel y se defiende con `CRON_SECRET`, como `caja-atar`.
 */
export default async function relojDevolucion(req, res) {
  if (req.method !== 'GET' || String((req.query || {}).tarea || '') !== 'vencidas') return res.status(400).json({ error: 'Sólo GET con tarea=vencidas (lo llama el cron).' })
  const esperado = process.env.CRON_SECRET || ''
  if (!esperado) return res.status(503).json({ error: 'No está configurado (CRON_SECRET).' })
  if (String(req.headers.authorization || '') !== `Bearer ${esperado}`) return res.status(401).json({ error: 'no autorizado' })
  const { conMotor } = await import('./_caja-atar.js')
  const canceladas = await cancelarDevolucionesVencidas({ conMotor })
  return res.status(200).json({ ok: true, canceladas })
}
