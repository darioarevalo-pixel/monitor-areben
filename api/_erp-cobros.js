/**
 * ERP › Ventas › Cobros: lo que se cobró en un período, todo junto (`cobrosDe` del motor, contrato §18: los cobros de
 * las ventas, los pagos a cuenta y las devoluciones en plata). SÓLO LEE. Núcleo de la pantalla: `lib/erp/cobros.core.js`.
 *
 *   GET ?recurso=erp&vista=cobros&marca=bdi|zattia&desde&hasta&prueba=0|1
 *
 * + `contraentregas`: las ventas «Contraentrega» que todavía ⛔ se cerraron (`contraentregasAbiertas`, contrato §20) — lo
 *   que está en la calle HOY, ⛔ depende del período. Una base sin la `sql/032` ⛔ tiene la cuenta ⇒ lista vacía.
 *
 * + `entregasPendientes`: las entregas de Logística que quedaron SIN cobro en el ERP (`entregasSinCobro`, ⛔ depende del período).
 *
 * + `devolucionesParciales`: las ventas de Tienda Nube con una DEVOLUCIÓN PARCIAL en TN (`devolucionesParcialesTN`, ⛔ depende del
 *   período). Bruno 12-dic (punto 3 del doc de Darío): la venta queda ENTERA y sale en «Para revisar».
 *
 *   POST {recurso:'erp', accion:'reintentar-entregas', marca}   vuelve a intentar el cobro de esas entregas (`reintentarEntregas`
 *   del motor, sólo admin: lo chequea `api/_erp.js`). 🔴 Cada cobro que ahora sí se puede anotar CREA una venta (fila inmutable).
 *
 * 🔴 Hasta el corte, todo lo del ERP es de PRUEBA (corre en paralelo con GN) ⇒ la pantalla abre en `prueba=1`. Los dos
 *    libros ⛔ se suman: se cuenta cuántos hay en el otro para que la pantalla lo diga.
 * Los totales salen del MOTOR (por línea): una venta anulada sin devolución propia ⛔ suma, y eso la fila ⛔ lo trae.
 */
const MARCAS = ['bdi', 'zattia']
const LINEAS = { bdi: ['bdi'], zattia: ['zattia', 'stunned'] }
const FECHA = /^\d{4}-\d{2}-\d{2}$/

/**
 * Las entregas de Logística cuyo ÚLTIMO intento de cobro quedó `pendiente` (sql/039 del motor; contrato `ENTREGA.md`): ⛔ depende
 * del período (se queda hasta que se arregle lo que faltaba y `reintentarEntregas` la cobre). Una base sin la tabla ⇒ lista vacía.
 * @param {any} pg @param {string[]} lineas
 */
export async function entregasSinCobro(pg, lineas) {
  const [{ hay }] = (await pg.query(`select to_regclass('public.entrega_cobro') is not null as hay`)).rows
  if (!hay) return []
  return (await pg.query(
    `select e.id, e.marca as linea, e.numero::text, e.forma_pago, e.monto::float as monto, e.entrego, e.entregada_en, e.avisos,
            u.motivo, u.creada_en as intento_en,
            (select count(*) from entrega_cobro c where c.empresa_id = e.empresa_id and c.entrega_id = e.id) as intentos
       from entrega e
       join lateral (select resultado, motivo, creada_en from entrega_cobro c
                      where c.empresa_id = e.empresa_id and c.entrega_id = e.id order by creada_en desc limit 1) u on true
      where e.marca = any($1) and e.forma_pago <> 'ya_pagado' and u.resultado = 'pendiente'
      order by e.entregada_en desc limit 500`, [lineas])).rows
}

/**
 * Las ventas VIVAS (⛔ anuladas) de pedidos de TN que TN marca `partially_refunded` (Bruno 12-dic, punto 3 del doc de Darío
 * «Pedidos BDI»): el motor ya ⛔ las anula y quedan para que alguien diga qué volvió. TN ⛔ dice el monto ni el producto ⇒ la
 * fila lleva el TOTAL de la venta. `actualizada_en` es el último cambio del pedido en TN (lo más cerca de la devolución).
 * @param {any} pg @param {string[]} lineas @param {boolean} prueba
 */
export async function devolucionesParcialesTN(pg, lineas, prueba) {
  const [{ hay }] = (await pg.query(`select to_regclass('public.tn_orden') is not null as hay`)).rows
  if (!hay) return []
  return (await pg.query(
    `select v.id::text as venta_id, v.numero::int as venta_numero, v.marca as linea, v.total::float as total, v.ocurrida_en,
            o.numero::text as pedido, o.actualizada_en, o.gateway, o.medio, v.cliente_id::text, cl.nombre as cliente,
            (select coalesce(sum(l.cantidad), 0)::int from venta_linea l where l.venta_id = v.id) as unidades
       from venta v
       join tn_orden o on v.origen_ref = o.tienda || ':' || o.tn_id
       left join cliente cl on cl.id = v.cliente_id
      where v.origen = 'tn' and v.marca = any($1) and v.prueba = $2 and v.estado <> 'anulada'
        and o.payment_status = 'partially_refunded' and o.status <> 'cancelled'
      order by o.actualizada_en desc limit 500`, [lineas, prueba])).rows
}

/**
 * @param {{ marca: string, linea: string, desde: string, hasta: string, prueba?: boolean }} p
 * @param {{ conMotor: Function }} deps
 */
export async function cobrosDelPeriodo({ marca, linea, desde, hasta, prueba = false }, deps) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  // 🔑 De UNA línea (Bruno, 30-oct): sin ella, «hay N cobros en el otro libro», los medios y las entregas sumaban las dos.
  if (!LINEAS[marca].includes(linea)) return { status: 400, error: 'Falta la línea (Zattia o Stunned).' }
  const deLinea = [linea]
  if (!FECHA.test(desde) || !FECHA.test(hasta)) return { status: 400, error: 'Período inválido' }
  return deps.conMotor(marca, 'Los cobros', async (pg) => {
    const [{ cobrosDe }, { contraentregasAbiertas }] = await Promise.all([import('../motor/venta/cobros.mjs'), import('../motor/venta/contraentrega.mjs')])
    const [{ con032 }] = (await pg.query(`select exists (select 1 from information_schema.columns where table_schema = current_schema()
      and table_name = 'venta_pago' and column_name = 'cierre_de') as con032`)).rows
    const lineas = (await pg.query('select id, empresa_id::text from marca where id = any($1)', [deLinea])).rows
    const cobros = []
    const contraentregas = []
    /** @type {Record<string, { plata: number, entro: number, salio: number, por_medio: Record<string, number> }>} */
    const totales = {}
    for (const { id: linea, empresa_id } of lineas) {
      const r = await cobrosDe(pg, { empresa_id, marca: linea, desde, hasta, prueba })
      if (!r.ok) return { status: r.error?.codigo === 'ENTRADA_INVALIDA' ? 400 : 409, error: r.error?.mensaje ?? 'Areben Gestión no devolvió los cobros.' }
      cobros.push(...r.cobros.map((c) => ({ ...c, linea })))
      totales[linea] = r.totales
      if (con032) contraentregas.push(...(await contraentregasAbiertas(pg, { empresa_id, marca: linea, prueba })).abiertas.map((a) => ({ ...a, linea })))
    }
    const AR = `at time zone 'America/Argentina/Buenos_Aires'`
    const [{ n: otroLibro }] = (await pg.query(
      `select (select count(*) from venta_pago p join venta v on v.id = p.venta_id
                where v.marca = any($1) and v.prueba = $2 and (v.ocurrida_en ${AR})::date between $3::date and $4::date)
            + (select count(*) from cuenta_movimiento m
                where m.tipo = 'pago' and m.marca = any($1) and m.prueba = $2 and (m.ocurrida_en ${AR})::date between $3::date and $4::date) as n`,
      [deLinea, !prueba, desde, hasta])).rows
    const entregasPendientes = await entregasSinCobro(pg, deLinea)
    const devolucionesParciales = await devolucionesParcialesTN(pg, deLinea, prueba)
    return { desde, hasta, prueba, cobros, totales, contraentregas, entregasPendientes, devolucionesParciales, otroLibro: Number(otroLibro) }
  })
}

/**
 * Vuelve a intentar el cobro de las entregas de Logística que quedaron sin cobrar, línea por línea (el motor reintenta por tienda).
 * Una entrega que sigue sin poder cobrarse ⛔ ensucia: el motor sólo escribe cuando el cobro sale. Devuelve el resumen sumado.
 * @param {{ marca: string, linea: string }} p
 * @param {{ conMotor: Function }} deps
 */
export async function reintentarEntregasErp({ marca, linea }, deps) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  // El botón está en la lista de UNA línea: reintenta las de ésa (⛔ las de la otra tienda, que ⛔ se ven).
  if (!LINEAS[marca].includes(linea)) return { status: 400, error: 'Falta la línea (Zattia o Stunned).' }
  const { reintentarEntregas } = await import('../motor/tn/entrega.mjs')
  return deps.conMotor(marca, 'El reintento de las entregas', async (pg) => {
    const [{ hay }] = (await pg.query(`select to_regclass('public.entrega_cobro') is not null as hay`)).rows
    if (!hay) {
      console.error('[erp] entregas de Logística: falta actualizar la base (039)', marca)
      return { status: 409, error: 'Todavía no disponible.' }
    }
    let revisadas = 0
    let registradas = 0
    /** @type {{ id: string, linea: string, motivo: string | null }[]} */
    const siguen = []
    // Una conexión ⇒ una línea por vez (pg ⛔ las encola en paralelo).
    for (const l of [linea]) {
      const r = await reintentarEntregas({ conexion: pg, tienda: l })
      revisadas += r.revisadas
      registradas += r.registradas
      siguen.push(...r.siguen.map((s) => ({ id: String(s.id), linea: l, motivo: s.motivo ?? null })))
    }
    return { ok: true, revisadas, registradas, siguen }
  })
}
