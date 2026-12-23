/**
 * RECIBIR ESCANEANDO (Bruno 23-dic-2026; maqueta v6 https://claude.ai/artifact/RhE5QPUjgGuvmYgu7tTMyc). ⛔ Archivo `_`: NO es una ruta; lo monta `api/_erp.js`.
 *
 *   GET  ?recurso=erp&vista=posventa-recibir&marca=…&origen=devolucion|cambio|incidencia&id=…   los productos que faltan, con sus códigos
 *   GET  ?recurso=erp&vista=posventa-productos&marca=…&pedido=…        los productos de un pedido, para «Productos a recibir»
 *   POST { accion: 'posventa-recibir', marca, origen, id, ref, donde, renglones: [{ n, cantidad, estado }], decision?, monto?, nota? }
 *
 * UNA puerta para los cuatro casos (el redespacho es un cambio con envío). ⛔ Escribe reglas: despacha a la de cada caso (`devolucion-recibir`,
 * `cambio-envio-recibir`) y a `recibirIncidencia` del motor. Recibe quien recibe lo que vuelve (`desarmar`: Local y Depósito) y Administración
 * (`posventa`). ⛔ Costos en la respuesta.
 */
import { avisarStock, accionDelCambio, LINEAS_DE } from './_erp-cambio-envio-plata.js'
import { accionDevolucion } from './_erp-devolucion.js'
import { leerOnline } from './_erp-retiro-local.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const ORIGENES_RECIBIR = ['devolucion', 'cambio', 'incidencia']
const mal = (error, status = 400, codigo) => ({ status, error, ...(codigo ? { codigo } : {}) })
const delMotor = (r) => mal(`${String(r.error.mensaje).replace(/\.$/, '')}.`, r.error.codigo === 'NO_ENCONTRADA' ? 404 : r.error.codigo === 'ENTRADA_INVALIDA' ? 400 : 409, r.error.codigo)

/** El caso y sus líneas, por origen. Los códigos: los de la línea, los de la venta y los de hoy en el catálogo (una etiqueta vieja también sirve). */
const CASO = {
  devolucion: { sql: `select d.venta_id::text, d.marca, d.nota as motivo, d.via, (d.estado = 'vuelve') as abierto, to_jsonb(d)->'numeros'->>'pagado' as pagado, false as falla, null::text as pedido from devolucion_compra d where d.id = $1`,
    lineas: `select n, nombre, cantidad, venta_linea_id, product_id, size_id, sku, null::text as barcode from devolucion_compra_linea where devolucion_id = $1` },
  cambio: { sql: `select c.venta_id::text, c.marca, c.motivo, null::text as via, (c.estado = 'en_curso' and c.camino in ('inversa', 'primero') and to_jsonb(c)->>'recibido_en' is null and to_jsonb(c)->>'no_volvio_en' is null) as abierto,
      null::text as pagado, (c.motivo = 'Falla' and to_jsonb(c)->'detalle'->'falla'->>'id' is not null) as falla, null::text as pedido from cambio_envio c where c.id = $1`,
    lineas: `select n, nombre, cantidad, venta_linea_id, product_id, size_id, sku, barcode from cambio_envio_linea where cambio_id = $1 and lado = 'sale'` },
  incidencia: { sql: `select i.venta_id::text, i.marca, i.motivo, null::text as via, (i.estado = 'abierta' and i.envio = 'recibir') as abierto, null::text as pagado, (i.tipo = 'falla') as falla, i.pedido from incidencia i where i.id = $1`,
    lineas: `select n, nombre, cantidad, venta_linea_id, product_id, size_id, sku, barcode from incidencia_linea where incidencia_id = $1` },
}
const SQL_VENTA = `select v.numero::int as numero, o.numero::text as pedido from venta v
  left join tn_orden o on v.origen = 'tn' and o.tienda = split_part(v.origen_ref, ':', 1) and o.tn_id::text = split_part(v.origen_ref, ':', 2) where v.id = $1`

export async function datosRecibir({ marca, origen, id }, deps) {
  if (!LINEAS_DE[marca] || !ORIGENES_RECIBIR.includes(origen) || !UUID.test(String(id || ''))) return mal('Caso inválido.')
  const [r, online] = await Promise.all([
    deps.conMotor(marca, 'Posventa · recibir', async (pg) => {
      const { hayRecepcion, recepcionesDe } = await import('../motor/posventa/recepcion.mjs')
      const { faltaRecibir } = await import('../motor/posventa/recepcion.core.mjs')
      if (!(await hayRecepcion(pg))) return mal('Todavía no disponible.', 409, 'FALTA_LA_TABLA')
      const [c] = (await pg.query(CASO[origen].sql, [id])).rows
      if (!c || !LINEAS_DE[marca].includes(c.marca)) return mal('Ese caso no existe.', 404, 'NO_ENCONTRADA')
      if (!c.abierto) return mal('Ese caso ya no espera productos.', 409, 'CERRADA')
      const lineas = (await pg.query(`select l.n, l.nombre, l.cantidad, l.product_id::text, array_remove(array[nullif(l.barcode, ''), nullif(l.sku, ''), nullif(vl.barcode, ''), nullif(vl.sku, ''), nullif(va.barcode, ''), nullif(va.sku, '')], null) as codigos
        from (${CASO[origen].lineas}) l left join venta_linea vl on vl.id = l.venta_linea_id left join venta v on v.id = vl.venta_id
        left join variante va on va.empresa_id = v.empresa_id and va.product_id = l.product_id and va.size_id = l.size_id order by l.n`, [id])).rows
      const antes = (await recepcionesDe(pg, origen, [id])).get(id) ?? []
      const [v] = c.venta_id ? (await pg.query(SQL_VENTA, [c.venta_id])).rows : []
      return { c, v, antes, lineas: faltaRecibir(lineas, antes) }
    }),
    // El Exclusivo online es un aviso: si Reposición ⛔ contesta, ninguno.
    marca === 'zattia' ? (deps.leerOnline ?? leerOnline)().catch(() => null) : null,
  ])
  if (r.status) return r
  const pedido = r.v?.pedido ?? (r.c.pedido ? String(r.c.pedido).replace(/^#/, '') : null)
  return {
    origen, id, venta_id: r.c.venta_id ?? null, titulo: pedido ? `Pedido #${pedido}` : `Venta #${r.v?.numero ?? ''}`, motivo: r.c.motivo ?? null, conFalla: !!r.c.falla,
    yaConFalla: r.antes.some((x) => x.estado === 'falla'), pagado: r.c.pagado == null ? null : Number(r.c.pagado), donde: r.c.via === 'local' ? 'local' : null,
    productos: r.lineas.filter((l) => l.quedan > 0).map((l) => ({ n: Number(l.n), nombre: l.nombre, quedan: l.quedan, codigos: [...new Set(l.codigos)], online: !!online?.has(String(l.product_id)) })),
  }
}

/** Los productos de un pedido: primero el número de Tienda Nube; si no, el de la venta. En Zattia, con las dos líneas, la elegida va primero. */
export async function productosDelPedido({ marca, linea, pedido }, deps) {
  const numero = String(pedido ?? '').replace(/\D/g, '').slice(0, 9)
  if (!LINEAS_DE[marca]) return mal('Todavía no disponible.')
  if (!numero) return { venta: null, productos: [] }
  return deps.conMotor(marca, 'Posventa · productos del pedido', async (pg) => {
    const { productosDeVenta } = await import('../motor/posventa/incidencia.mjs')
    const [v] = (await pg.query(`select v.id::text, v.numero::int as numero, v.marca, c.nombre as cliente from venta v left join cliente c on c.id = v.cliente_id
      left join tn_orden o on v.origen = 'tn' and o.tienda = split_part(v.origen_ref, ':', 1) and o.tn_id::text = split_part(v.origen_ref, ':', 2)
      where v.marca = any($1) and v.estado = 'confirmada' and not v.prueba and (o.numero::text = $2 or v.numero::text = $2)
      order by (o.numero::text = $2) desc nulls last, (v.marca = $3) desc, v.ocurrida_en desc limit 1`, [LINEAS_DE[marca], numero, linea || marca])).rows
    if (!v) return { venta: null, productos: [] }
    const ps = await productosDeVenta(pg, v.id)
    return { venta: v, productos: ps.filter((p) => p.quedan > 0).map((p) => ({ linea_id: p.linea_id, nombre: p.nombre, quedan: p.quedan })) }
  })
}

export async function accionRecibir({ body, usuario, puede, numeros = false }, deps) {
  const marca = String(body?.marca || ''), origen = String(body?.origen || ''), id = String(body?.id || '').toLowerCase()
  if (!puede('desarmar') && !puede('posventa')) return mal('Sin permiso.', 403)
  if (!LINEAS_DE[marca] || !ORIGENES_RECIBIR.includes(origen) || !UUID.test(id)) return mal('Caso inválido.')
  if (typeof body.ref !== 'string' || !/^[\w:-]{8,80}$/.test(body.ref)) return mal('Falta la referencia.')
  if (!['local', 'deposito'].includes(body.donde)) return mal('Falta a dónde llegó.')
  const renglones = (Array.isArray(body.renglones) ? body.renglones : []).slice(0, 60).map((r) => ({ n: Number(r?.n), cantidad: Number(r?.cantidad ?? 1), estado: String(r?.estado || '') }))
  if (!renglones.length) return mal('Falta escanear los productos.')
  const base = { marca, id, ref: body.ref }
  if (origen === 'devolucion') {
    const r = await accionDevolucion({ accion: 'devolucion-recibir', body: { ...base, donde: body.donde, renglones, decision: body.decision, monto: body.monto, nota: body.nota }, usuario, puede, numeros }, deps)
    if (r.status) return r
    if (renglones.some((x) => x.estado === 'vender')) await avisarStock(r.devolucion.marca, deps)
    return { ok: true, devolucion: r.devolucion }
  }
  if (origen === 'cambio') {
    const c = await deps.conMotor(marca, 'Posventa · recibir', async (pg) => (await pg.query(`select venta_id::text, marca from cambio_envio where id = $1 and marca = any($2)`, [id, LINEAS_DE[marca]])).rows[0] ?? mal('Ese cambio no existe.', 404, 'NO_ENCONTRADA'))
    if (c.status) return c
    const { depositoDe } = await import('../motor/venta/devolucion-compra.core.mjs')
    const r = await accionDelCambio({ accion: 'cambio-envio-recibir', body: { ...base, ventaId: c.venta_id, deposito: depositoDe(c.marca, body.donde), renglones }, usuario }, deps)
    return r.status ? r : { ok: true, cambio: r.cambio }
  }
  const r = await deps.conMotor(marca, 'Posventa · recibir', async (pg) => (await import('../motor/posventa/incidencia.mjs')).recibirIncidencia(pg, { id, marca, ref: body.ref, usuario, donde: body.donde, renglones }))
  if (r.status) return r
  if (!r.ok) return delMotor(r)
  if (!r.ya_existia && renglones.some((x) => x.estado === 'vender')) await avisarStock(r.incidencia.marca, deps)
  return { ok: true, incidencia: { ...r.incidencia, andreani: null } }
}
