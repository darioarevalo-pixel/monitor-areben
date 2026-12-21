/**
 * LA FALLA DE UNA CLIENTA, CON ENVÍO (Bruno 18/19/20-dic-2026, Tablero 2557 parte 6). ⛔ Archivo `_`: NO es una ruta; lo monta `api/_erp.js`,
 * que deja pasar sólo a quien la ve (`veFallaEnvio`: abierta al equipo desde el 21-dic).
 *
 *   GET  ?recurso=erp&vista=falla-envio&marca=…&id=<venta>          lo que abre «Registrar falla»: productos, plazo y entrega
 *   POST { accion: 'falla-registrar', marca, ventaId, ref, fotos: [url], nota?, lineas: [{ lineaId, cantidad }] }
 *   POST { accion: 'falla-revisar', marca, id, ref, decision: 'aceptar' | 'rechazar', uso?, motivoFalla?, motivoTexto?, motivo?, vuelve? }   (permiso `revisar-falla`)
 *   POST { accion: 'falla-ofrecer', marca, id, ref, cupon?, plata? }   los montos que se le ofrecen (cambiarlos: Administración)
 *   POST { accion: 'falla-responder', marca, id, ref, respuesta, monto?, nota? }   el cupón lo crea Resorty (RESORTY_FALLA_TOKEN)
 *   POST { accion: 'falla-foto', marca, id, ref, fotos }   la foto que llega después
 *   POST { accion: 'falla-cancelar', marca, id, ref, nota? }
 *   POST { accion: 'falla-devolver', marca, id, ref, tipo: 'completa' | 'parcial', monto, forma, nota? }   la plata devuelta por afuera (permiso `revisar-falla`; sql/125)
 *
 * Guarda el MOTOR (`motor/venta/falla-envio.mjs`, sql/122). Del navegador llegan IDs: el nombre, lo pagado, el costo y la entrega los lee el
 * servidor. ⛔ Mueve stock ni plata. Los COSTOS (costo, ganancia, techo, regla) salen sólo para los ADMINS (`fallaSinCostos`; Bruno 20-dic:
 * «solo admin los numeros»: ⛔ el rol Administración, que sí acepta, rechaza y autoriza más dinero).
 */
import { fechasDe } from './_erp-cambio-envio.js'
import { LINEAS_DE } from './_erp-cambio-envio-plata.js'
import { ENTREGADAS_FALLA, fallaSinCostos, plazoDeFalla } from '../lib/erp/falla-envio.core.js'
import { entregaDe } from '../motor/venta/falla-envio.core.mjs'
import { cuponResorty } from '../motor/venta/falla-cupon.mjs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const mal = (error, status = 400, codigo) => ({ status, error, ...(codigo ? { codigo } : {}) })
const delMotor = (r) => mal(`${String(r.error.mensaje).replace(/\.$/, '')}.`, r.error.codigo === 'NO_ENCONTRADA' ? 404 : r.error.codigo === 'ENTRADA_INVALIDA' ? 400 : 409, r.error.codigo)
export const ACCIONES_FALLA = ['falla-registrar', 'falla-foto', 'falla-revisar', 'falla-ofrecer', 'falla-responder', 'falla-cancelar', 'falla-devolver']

const SQL_VENTA = `select v.id::text, v.marca, v.numero::int, v.estado, v.tipo, v.origen, v.prueba, o.tienda, o.tn_id::text, o.numero::text as numero_tn, o.estado as estado_tn,
    o.envio_tipo, o.envio::float, o.envio_costo::float, o.envio_provincia,
    (select min(m.ocurrido_en) from stock_movimiento m where m.tipo = 'armado' and m.clave like 'tn:' || o.tienda || ':' || o.tn_id::text || ':%') as empaquetada_en
  from venta v left join tn_orden o on v.origen = 'tn' and v.origen_ref = o.tienda || ':' || o.tn_id::text where v.id = $1 and v.marca = any($2)`
/** Lo que queda de cada línea (lo vendido menos lo ya cambiado), con lo que ya está en una falla abierta. */
const SQL_LINEAS = `select l.id::text, l.n, coalesce(p.nombre, 'Sin nombre') as nombre, va.talle, (l.importe / l.cantidad)::float as precio,
    l.cantidad + coalesce((select sum(d.cantidad) from venta_linea d join venta c on c.id = d.venta_id where d.linea_origen_id = l.id and c.estado = 'confirmada'), 0)::int as quedan
  from venta_linea l join venta v on v.id = l.venta_id left join producto p on p.empresa_id = v.empresa_id and p.id = l.product_id
    left join variante va on va.empresa_id = v.empresa_id and va.product_id = l.product_id and va.size_id = l.size_id
  where l.venta_id = $1 and l.cantidad > 0 order by l.n`

const nombreDe = (l) => [l.nombre, l.talle].filter(Boolean).join(' · ')

/** Por qué en esta venta ⛔ se registra una falla, o null. */
function frenoDe(v, plazo) {
  if (v.estado !== 'confirmada') return 'La venta está anulada.'
  if (v.origen !== 'tn' || v.tipo !== 'venta' || !v.tienda) return 'La venta no es de Tienda Nube.'
  if (!ENTREGADAS_FALLA.includes(v.estado_tn)) return 'El pedido todavía no está entregado.'
  return plazo.freno
}

async function leer(marca, id, deps) {
  const r = await deps.conMotor(marca, 'Falla · venta', async (pg) => {
    const v = (await pg.query(SQL_VENTA, [id, LINEAS_DE[marca]])).rows[0]
    if (!v) return mal('La venta no existe.', 404)
    const lineas = (await pg.query(SQL_LINEAS, [id])).rows
    const { hayFallaEnvio } = await import('../motor/venta/falla-envio.mjs')
    const abiertas = (await hayFallaEnvio(pg)) ? (await pg.query(`select l.venta_linea_id::text as id, sum(l.cantidad)::int as n from falla_envio_linea l join falla_envio f on f.id = l.falla_id
      where f.venta_id = $1 and f.estado in ('revisar', 'aceptada') group by 1`, [id])).rows : []
    return { v, lineas, abiertas: new Map(abiertas.map((x) => [x.id, x.n])) }
  })
  if (r.status) return r
  return { ...r, f: await fechasDe(r.v, deps) }
}

export async function datosFallaEnvio({ marca, id }, deps) {
  if (!UUID.test(String(id || ''))) return mal('Venta inválida')
  const r = await leer(marca, id, deps)
  if (r.status) return r
  const plazo = plazoDeFalla({ entregada: r.f.entregada ?? r.f.salio }, deps.ahora?.() ?? Date.now())
  const productos = r.lineas.map((l) => ({ linea_id: l.id, nombre: nombreDe(l), precio: Number(l.precio), quedan: Math.max(0, Number(l.quedan) - (r.abiertas.get(l.id) ?? 0)) })).filter((p) => p.quedan > 0)
  return {
    venta: { id: r.v.id, numero: r.v.numero, pedido: r.v.numero_tn, marca: r.v.marca }, entregada: r.f.entregada, vence: plazo.vence, aviso: plazo.aviso, freno: frenoDe(r.v, plazo),
    entrega: entregaDe({ envio_tipo: r.v.envio_tipo, envio: r.v.envio, envio_costo: r.v.envio_costo, envio_nombre: r.f.envio, provincia: r.v.envio_provincia }), envio_nombre: r.f.envio ?? null, provincia: r.v.envio_provincia ?? null, productos,
  }
}

const ref = (b) => (typeof b?.ref === 'string' && b.ref.trim() ? b.ref.trim().slice(0, 120) : null)

/** Lo que llega de la ventana, controlado de nuevo. `admin`: el permiso `revisar-falla` en esa marca; `numeros`: es admin (lo calcula `api/_erp.js`). */
export async function accionFalla({ accion, body, usuario, admin = false, numeros = false }, deps) {
  const marca = String(body?.marca || '')
  if (!ref(body)) return mal('Falta la referencia.')
  const m = await import('../motor/venta/falla-envio.mjs')
  if (accion === 'falla-registrar') {
    const id = String(body.ventaId || '')
    if (!UUID.test(id)) return mal('Venta inválida')
    // El plazo y la entrega se leen otra vez: la ventana pudo quedar abierta.
    const d = await datosFallaEnvio({ marca, id }, deps)
    if (d.status) return d
    if (d.freno) return mal(d.freno, 409, 'FRENO')
    const pide = Array.isArray(body.lineas) ? body.lineas : []
    const lineas = []
    for (const p of pide) {
      const prod = d.productos.find((x) => x.linea_id === String(p?.lineaId ?? '').toLowerCase())
      if (!prod) return mal('Ese producto no se puede registrar.', 409, 'NO_ENCONTRADA')
      lineas.push({ linea_id: prod.linea_id, cantidad: Number(p.cantidad) || 1, nombre: prod.nombre })
    }
    const r = await deps.conMotor(marca, 'Falla · registrar', (pg) => m.registrarFalla(pg, { ref: ref(body), marca, venta_id: id, usuario, fotos: body.fotos, nota: body.nota,
      envio_nombre: d.envio_nombre, detalle: { entregada: d.entregada, vence: d.vence }, lineas }))
    return r.ok ? { falla: numeros ? r.falla : fallaSinCostos(r.falla) } : r.status ? r : delMotor(r)
  }
  const id = String(body.id || '')
  if (!UUID.test(id)) return mal('Falla inválida')
  const e = { id, marca, usuario, ref: ref(body) }
  const r = await deps.conMotor(marca, `Falla · ${accion}`, (pg) => accion === 'falla-revisar' ? m.revisarFalla(pg, { ...e, decision: body.decision, uso: body.uso, motivo_falla: body.motivoFalla, motivo_texto: body.motivoTexto, motivo: body.motivo, ...(typeof body.vuelve === 'boolean' ? { vuelve: body.vuelve } : {}) })
    // El CUPÓN lo crea Resorty (parte 6d, Bruno 21-dic): ⛔ código escrito; si Resorty falla, se reintenta.
    : accion === 'falla-responder' ? m.responderFalla(pg, { ...e, respuesta: body.respuesta, monto: body.monto, nota: body.nota, admin }, { crearCupon: deps.cuponFalla ?? cuponResorty(process.env) })
      : accion === 'falla-foto' ? m.fotoDeFalla(pg, { ...e, fotos: body.fotos })
      // Los montos los cambia Administración (Bruno 21-dic: «caso por caso»); el motor vuelve a controlar topes y permiso.
      : accion === 'falla-ofrecer' ? m.ofrecerFalla(pg, { ...e, cupon: body.cupon ?? null, plata: body.plata ?? null, admin })
      // La DEVOLUCIÓN de la plata (Bruno 21-dic): la completa Administración; ⛔ mueve plata, deja asentado que ya se devolvió.
      : accion === 'falla-devolver' ? m.devolverFalla(pg, { ...e, tipo: body.tipo, monto: body.monto, forma: body.forma, nota: body.nota })
        : m.cancelarFalla(pg, { ...e, nota: body.nota }))
  return r.ok ? { falla: numeros ? r.falla : fallaSinCostos(r.falla) } : r.status ? r : delMotor(r)
}

/** Para la ficha: las fallas de la venta; los costos, sólo para los admins. Si ⛔ se pueden leer, ninguna (la ficha ⛔ se rompe). */
export async function fallasEnvioDe({ marca, id, numeros = false }, deps) {
  try {
    const r = await deps.conMotor(marca, 'Falla · ficha', async (pg) => ({ fallas: await (await import('../motor/venta/falla-envio.mjs')).fallasDeVenta(pg, id) }))
    return (r.fallas ?? []).map((f) => (numeros ? f : fallaSinCostos(f)))
  } catch (e) {
    console.error('[erp] falla-envio: ficha', e?.message ?? e)
    return []
  }
}
