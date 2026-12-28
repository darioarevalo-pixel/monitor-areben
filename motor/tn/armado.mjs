/**
 * EL CONCILIADOR DEL ARMADO — la funda de un pedido web DESPUÉS del corte se mueve en el libro por el ARMADO, ⛔ por el pago.
 *
 * 🔑 Bruno, 16-nov (escrito): «pedido armado descuenta el físico; pedido que entra aumenta reservado, pero si no está armado no
 * descuenta el físico; pedido que se cancela no aumenta el físico hasta que se desarme» (el disponible sí: la unidad está en una
 * bolsa — «principalmente para favorecer el conteo»). El desarme lo marca LOGÍSTICA (evento `disassembled` de `GET /orders`,
 * acordado con Ger 13-nov) o TN vuelve el pedido a sin armar.
 *
 * Cómo: por pedido y por variante, lo que el libro TIENE que tener fuera del estante (`fueraDelEstanteTN`, la regla de
 * `lib/venta/pago-tn.mjs`) MENOS lo que ya tiene (la suma de los movimientos del pedido: los de sus ventas —las de antes de esta
 * regla bajaban al pagar— y los de este conciliador, `grupo = tn:<tienda>:<tn_id>`). La diferencia se escribe: `armado` (−) o
 * `desarme` (+). Idempotente: correrlo dos veces ⛔ duplica (`origen_ref` lleva el número de corrección, `#n`, y la base rechaza
 * el repetido). Por eso ⛔ importa por qué camino llegó el pedido ni si la venta de antes ya bajó el libro: converge.
 * 🔴 Sólo DESPUÉS del corte de la tienda (`erp_corte`): lo de antes va por ajuste (Bruno 15-nov).
 */
import { LOGISTICA_ARMADO, grupoTN, despuesDelCorteTN, enPaqueteTN, esEnBolsasTN, fueraDelEstanteTN, reservaSinLoArmado, salioDelEstanteTN } from '../venta/pago-tn.mjs'
import { piezasDeLineaTN } from './cruce.mjs'
import { DEPOSITO_ONLINE } from './venta.mjs'
import { leerCortes } from '../llave-corte.mjs'
import { cargarIndice } from '../cargar.mjs'
import { existe } from '../db.mjs'
import { cargarAbiertas } from './guardar.mjs'
import { HORAS_RESERVA, reservasTN } from './reserva.mjs'
import { apartadoFueraDeTN, apartadoMayoristaDe, sumarApartado } from '../pedido/apartado.mjs'
import { DEPOSITOS_REPARTO } from '../pedido/reparto.mjs'

export { grupoTN }

/** Las ubicaciones de donde sale el mayorista de la marca, además de la de la tienda online (vacío si ⛔ reparte: BDI y Zattia). */
export const otrasDelReparto = (marca) => (DEPOSITOS_REPARTO[marca] ?? []).filter((d) => d !== DEPOSITO_ONLINE[marca])

/** Cuándo y quién desarmó, de `events` de Logística (el último `disassembled`) o de su estado. null si no se desarmó. Puro. */
export function desarmeDe({ estado, eventos, actualizado_en }) {
  const ev = (Array.isArray(eventos) ? eventos : []).filter((e) => e?.status === 'disassembled' && Number.isFinite(Date.parse(e?.at)))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]
  if (ev) return { en: new Date(ev.at), usuario: ev.user?.name ? `logística: ${ev.user.name}` : 'logística' }
  if (estado === 'disassembled') return { en: actualizado_en ? new Date(actualizado_en) : null, usuario: 'logística' }
  return null
}

/**
 * Lo que Logística ya sacó del estante (Bruno 9-dic): `completo` si el pedido llegó a listo o despachado (ahora o antes: un
 * cancelado después de listo sigue en la bolsa), y si no, sus renglones con `quantity_scanned`. null si ⛔ se escaneó nada. Puro.
 */
export function escaneadoDe({ estado, eventos, lineas }) {
  const completo = LOGISTICA_ARMADO.has(estado) || (Array.isArray(eventos) ? eventos : []).some((e) => LOGISTICA_ARMADO.has(e?.status))
  const escaneadas = (Array.isArray(lineas) ? lineas : []).filter((l) => Number(l?.quantity_scanned) > 0)
  if (!completo && !escaneadas.length) return null
  return { completo, lineas: escaneadas }
}

/**
 * Los movimientos que faltan. Puro.
 * 🔑 Bruno 9-dic (propuesta de Ger, mail «ERP Stock»): lo ESCANEADO en Logística también salió del estante, renglón por
 * renglón, aunque TN todavía ⛔ lo marque empaquetado. `escaneados`: tn_id → `escaneadoDe` (el pedido entero si Logística ya lo
 * dio por listo; si no, las unidades escaneadas). Sale del estante lo MAYOR entre TN y Logística, hasta lo que lleva el pedido.
 * @param {{ tienda: string, ordenes: any[], netos: Map<string, Map<string, number>>, previos: Map<string, number>,
 *   desarmados: Map<string, { en: Date | null, usuario: string }>, escaneados?: Map<string, { completo: boolean, lineas: any[] }>,
 *   indice: any, corte: string | null, ahora: Date }} p
 *   `netos`: tn_id → ('pid:sid' → suma de los movimientos del pedido). `previos`: 'tn_id:pid:sid' → cuántos escribió ya este
 *   conciliador (para el `#n`). `desarmados`: tn_id → el desarme (Logística o la vuelta confirmada).
 *   `resueltos`: tn_id → ('pid:sid' → lo resuelto en ERP › Stock › «Pedidos cancelados», `tn_paquete_resuelto` sql/098).
 * 🔑 Bruno 11-dic: por producto de un pedido cancelado empaquetado, **desempaquetado** = vuelve al Físico del depósito elegido
 * (`desarme` +, ahí); **no encontrado** = queda FUERA del estante para siempre (⛔ vuelve aunque TN lo pase a sin empaquetar).
 * El desarme de Logística del pedido entero gana: la bolsa apareció y se guardó.
 * @returns {{ movimientos: any[], sin_variante: number[] }}
 */
export function planArmadoTN({ tienda, ordenes, netos, previos, desarmados, escaneados = new Map(), resueltos = new Map(), indice, corte, ahora }) {
  if (corte === undefined) throw new Error('planArmadoTN: falta el corte de la tienda')
  const deposito = DEPOSITO_ONLINE[tienda]
  if (!deposito) throw new Error(`tienda desconocida: ${tienda}`)
  const piezas = piezasDeLineaTN(indice)
  const movimientos = []
  const sinVariante = []
  for (const o of ordenes) {
    if (!despuesDelCorteTN(o, corte)) continue
    const id = String(o.tn_id)
    const desarme = desarmados.get(id) ?? null
    const objetivo = new Map()
    if (!desarme) {
      const esc = escaneados.get(id) ?? null
      const entero = fueraDelEstanteTN(o, { corte, desarmado: false }) || !!esc?.completo
      // Lo que lleva el pedido, por variante. Un conjunto (la bikini) arma CADA pieza: el renglón de TN es uno, las prendas son dos.
      const lleva = new Map()
      let falta = false
      for (const l of o.lineas || []) {
        const ps = piezas({ ...l, cantidad: Number(l.cantidad || 0) })
        if (!ps) { falta = true; break }
        for (const v of ps) {
          const k = `${v.product_id}:${v.size_id}`
          const x = lleva.get(k) ?? { v, n: 0 }
          x.n += v.cantidad
          lleva.set(k, x)
        }
      }
      if (entero) {
        // ⛔ a medias: un renglón sin variante deja el pedido entero como está (se dice).
        if (falta) { sinVariante.push(Number(o.numero)); continue }
        for (const [k, x] of lleva) objetivo.set(k, { v: x.v, n: -x.n })
      } else if (esc) {
        // Escaneado a medias: sale lo escaneado de cada renglón de Logística, ⛔ más de lo que lleva el pedido.
        for (const l of esc.lineas) {
          // Un conjunto que Logística manda en UN renglón (`BKC-0024-S+BKB-0024-S`, ⛔ partido): cada pieza por su SKU.
          const skus = String(l.sku ?? '').includes('+') ? String(l.sku).split('+').map((x) => x.trim()).filter(Boolean) : null
          const ps = skus ? skus.map((sku) => piezas({ sku, cantidad: Number(l.quantity_scanned || 0) })).flatMap((x) => x ?? [])
            : piezas({ sku: l.sku, barcode: l.barcode, cantidad: Number(l.quantity_scanned || 0) })
          if (!ps?.length) continue
          for (const v of ps) {
            const k = `${v.product_id}:${v.size_id}`
            const tope = lleva.get(k)?.n ?? 0
            const x = objetivo.get(k) ?? { v, n: 0 }
            x.n = -Math.min(tope, -x.n + v.cantidad)
            if (x.n) objetivo.set(k, x)
          }
        }
      }
    }
    const resuelto = desarme ? null : resueltos.get(id) ?? null
    for (const [k, x] of resuelto ?? []) {
      const actual = objetivo.get(k)?.n ?? 0
      // Las desempaquetadas vuelven; las no encontradas quedan FUERA del estante (las dos, en el mismo producto: 099).
      const vuelven = Number(x.desempaquetado ?? (x.accion === 'desempaquetado' ? x.cantidad : 0))
      const fuera = Number(x.no_encontrado ?? (x.accion === 'no_encontrado' ? x.cantidad : 0))
      const n = Math.min(0, actual + vuelven, -fuera)
      if (n) objetivo.set(k, { v: objetivo.get(k)?.v ?? indice.variante?.(...k.split(':').map(Number)) ?? {}, n })
      else objetivo.delete(k)
    }
    const neto = netos.get(id) ?? new Map()
    const grupo = grupoTN(tienda, id)
    for (const k of new Set([...objetivo.keys(), ...neto.keys()])) {
      const diff = (objetivo.get(k)?.n ?? 0) - (neto.get(k) ?? 0)
      if (!diff) continue
      const [pid, sid] = k.split(':').map(Number)
      const v = objetivo.get(k)?.v ?? indice.variante?.(pid, sid) ?? {}
      const n = (previos.get(`${id}:${k}`) ?? 0) + 1
      const res = resuelto?.get(k) ?? null
      const desempaquetado = diff > 0 && Number(res?.desempaquetado ?? (res?.accion === 'desempaquetado' ? 1 : 0)) > 0
      const motivo = diff < 0 ? (salioDelEstanteTN(o) ? 'armado' : 'escaneado') : desarme ? 'desarmado' : desempaquetado ? 'desempaquetado' : salioDelEstanteTN(o) ? 'volvió' : 'sin armar'
      movimientos.push({
        linea: tienda, product_id: pid, size_id: sid, sku: v.sku ?? null, barcode: v.barcode ?? null, deposito: desempaquetado ? res.deposito : deposito, cantidad: diff,
        tipo: diff < 0 ? 'armado' : 'desarme', origen: 'motor', clave: `${grupo}:${k}`, origen_ref: `${grupo}:${k}#${n}`,
        ocurrido_en: new Date(ahora).toISOString(), hora_exacta: true, grupo,
        detalle: { tn: { numero: Number(o.numero), tn_id: Number(o.tn_id) }, motivo, envio_estado: o.envio_estado ?? null, status: o.status, pago: o.payment_status,
          ...(desarme ? { desarmo: desarme.usuario } : desempaquetado ? { desarmo: res.usuario } : {}) },
      })
    }
  }
  return { movimientos, sin_variante: sinVariante }
}

/**
 * Las unidades EN BOLSAS por variante: pedidos cancelados después del corte, todavía armados, con la funda fuera del libro.
 * Suman al DISPONIBLE (⛔ al físico). Puro. @returns {Map<string, number>} 'pid:sid' → unidades
 */
export function enBolsasDe({ ordenes, netos, corte, resueltos = new Map() }) {
  const m = new Map()
  for (const o of ordenes) {
    if (!esEnBolsasTN(o, { corte })) continue
    const res = resueltos.get(String(o.tn_id))
    for (const [k, n] of netos.get(String(o.tn_id)) ?? []) {
      const u = enPaqueteTN(n, res?.get(k))
      if (u > 0) m.set(k, (m.get(k) ?? 0) + u)
    }
  }
  return m
}

/**
 * Una fila de `tn_paquete_resuelto` sumada a lo que ya había de esa variante en el pedido. Desde la 099 (Bruno 11-dic: se
 * desempaqueta ESCANEANDO) una variante puede tener DOS filas: las unidades escaneadas (`desempaquetado`) y las que faltaron
 * (`no_encontrado`). Puro. @returns {{ cantidad: number, desempaquetado: number, no_encontrado: number, accion: string, deposito: string | null, usuario: string, en: any }}
 */
export function sumarResuelto(antes, r) {
  const x = antes ?? { cantidad: 0, desempaquetado: 0, no_encontrado: 0, accion: r.accion, deposito: null, usuario: r.usuario, en: r.en }
  const n = Number(r.cantidad)
  const y = { ...x, cantidad: x.cantidad + n, [r.accion]: x[r.accion] + n }
  if (r.accion === 'desempaquetado') Object.assign(y, { deposito: r.deposito, usuario: r.usuario, en: r.en })
  // `accion` = la de TODAS sus unidades; partido ⇒ 'partido' (el plan mira `desempaquetado` y `no_encontrado`).
  y.accion = y.desempaquetado && y.no_encontrado ? 'partido' : y.desempaquetado ? 'desempaquetado' : 'no_encontrado'
  return y
}

/**
 * Lo resuelto en ERP › Stock › «Pedidos cancelados» (`tn_paquete_resuelto`, sql/098 y 099) de esos pedidos: tn_id → ('pid:sid' →
 * `sumarResuelto`). Sin la tabla (base sin la 098), vacío: todo sigue como antes.
 */
export async function cargarResueltos(db, tienda, ids) {
  const q = comoMotor(db).q
  const m = new Map()
  if (!ids.length) return m
  // 🔴 Se PREGUNTA si está (⛔ try/catch): dentro de una transacción el error de tabla inexistente la aborta entera (11-dic).
  const [{ hay }] = await q(`select to_regclass('public.tn_paquete_resuelto') is not null as hay`)
  if (!hay) return m
  for (const r of await q(`select tn_id::text as tn_id, product_id, size_id, cantidad, accion, deposito, usuario, en from tn_paquete_resuelto
      where tienda = $1 and tn_id = any($2::bigint[])`, [tienda, ids])) {
    if (!m.has(r.tn_id)) m.set(r.tn_id, new Map())
    const k = `${r.product_id}:${r.size_id}`
    m.get(r.tn_id).set(k, sumarResuelto(m.get(r.tn_id).get(k), r))
  }
  return m
}

/** El `{ q }` del motor, de él o de un cliente pg (Logística y el aviso usan el cliente). */
export const comoMotor = (db) => (db.q ? db : { q: async (s, p = []) => (await db.query(s, p)).rows })

/** Los pedidos de la tienda creados después del corte (o esos `tnIds`), con sus renglones. */
export async function cargarPost(q, tienda, corte, tnIds, soloCancelados = false) {
  const ordenes = await q(`select * from tn_orden where tienda = $1 and creada_en > $2 ${tnIds ? 'and tn_id = any($3::bigint[])' : ''}
    ${soloCancelados ? "and status = 'cancelled'" : ''} order by numero`, tnIds ? [tienda, corte, tnIds] : [tienda, corte])
  if (!ordenes.length) return []
  const lineas = await q('select * from tn_orden_linea where tienda = $1 and tn_id = any($2::bigint[]) order by linea_id', [tienda, ordenes.map((o) => o.tn_id)])
  const por = new Map()
  for (const l of lineas) por.set(String(l.tn_id), [...(por.get(String(l.tn_id)) ?? []), l])
  for (const o of ordenes) o.lineas = por.get(String(o.tn_id)) ?? []
  return ordenes
}

/** Lo que el libro ya tiene de cada pedido: sus ventas y este conciliador (la vista `tn_pedido_libro`, sql/086: UNA definición con el monitor). */
export async function cargarNetos(q, tienda, ids) {
  const netos = new Map()
  const previos = new Map()
  if (!ids.length) return { netos, previos }
  const filas = await q('select tn_id, product_id, size_id, neto, previos from tn_pedido_libro where tienda = $1 and tn_id = any($2::text[])', [tienda, ids])
  for (const f of filas) {
    const k = `${f.product_id}:${f.size_id}`
    if (!netos.has(f.tn_id)) netos.set(f.tn_id, new Map())
    if (f.neto) netos.get(f.tn_id).set(k, f.neto)
    if (f.previos) previos.set(`${f.tn_id}:${k}`, f.previos)
  }
  return { netos, previos }
}

/**
 * Lo de LOGÍSTICA de esos pedidos: los desarmados (el evento `disassembled`, o la vuelta de una venta anulada ya confirmada por
 * escaneo o recepción) y lo escaneado (`escaneadoDe`).
 */
export async function cargarLogistica(q, tienda, ids) {
  const desarmados = new Map()
  const escaneados = new Map()
  if (!ids.length) return { desarmados, escaneados }
  try {
    for (const p of await q(`select external_id, estado, eventos, lineas, actualizado_en from logistica_pedido
        where negocio = $1 and canal = 'tiendanube' and external_id = any($2::text[])`, [tienda, ids])) {
      const x = desarmeDe(p)
      if (x) desarmados.set(String(p.external_id), x)
      const e = escaneadoDe(p)
      if (e) escaneados.set(String(p.external_id), e)
    }
  } catch (e) {
    if (e?.code !== '42P01') throw e // sin la 073, nadie desarmó ni escaneó por Logística
  }
  for (const v of await q(`select split_part(v.origen_ref, ':', 2) as tn_id, w.usuario, w.vuelta_en from venta v join venta_vuelta w on w.venta_id = v.id
      where v.origen = 'tn' and v.origen_ref = any($1::text[])`, [ids.map((i) => `${tienda}:${i}`)])) {
    if (!desarmados.has(v.tn_id)) desarmados.set(v.tn_id, { en: v.vuelta_en, usuario: v.usuario })
  }
  return { desarmados, escaneados }
}

/**
 * Concilia los pedidos de la tienda (todos los de después del corte, o esos `tnIds`) y ESCRIBE lo que falta (`escribir`).
 * `db`: el `{ q }` del motor o un cliente pg. Antes del corte ⛔ hace nada.
 * @returns {Promise<{ sin_corte?: true, pedidos: number, movimientos: any[], escritos: number, sin_variante: number[] }>}
 */
export async function conciliarArmadoTN(db, tienda, { tnIds = null, escribir = true, ahora = new Date(), indice = null } = {}) {
  db = comoMotor(db)
  const q = db.q
  const corte = (await leerCortes(db))[tienda] ?? null
  if (!corte) return { sin_corte: true, pedidos: 0, movimientos: [], escritos: 0, sin_variante: [] }
  const ordenes = await cargarPost(q, tienda, corte, tnIds ? tnIds.map(String) : null)
  const ids = ordenes.map((o) => String(o.tn_id))
  const { netos, previos } = await cargarNetos(q, tienda, ids)
  const { desarmados, escaneados } = await cargarLogistica(q, tienda, ids)
  const resueltos = await cargarResueltos(db, tienda, ids)
  const plan = planArmadoTN({ tienda, ordenes, netos, previos, desarmados, escaneados, resueltos, indice: indice ?? await cargarIndice(db), corte, ahora })
  let escritos = 0
  if (escribir && plan.movimientos.length) {
    const r = await q(`insert into stock_movimiento (linea, product_id, size_id, sku, barcode, deposito, cantidad, tipo, origen, clave, origen_ref, ocurrido_en, hora_exacta, grupo, detalle)
      select linea, product_id, size_id, sku, barcode, deposito, cantidad, tipo, origen, clave, origen_ref, ocurrido_en, hora_exacta, grupo, detalle
      from jsonb_populate_recordset(null::stock_movimiento, $1::jsonb)
      on conflict (origen, origen_ref) do nothing returning id`, [JSON.stringify(plan.movimientos)])
    escritos = r.length
  }
  return { pedidos: ordenes.length, movimientos: plan.movimientos, escritos, sin_variante: plan.sin_variante }
}

/** Las unidades EN BOLSAS de la tienda (para el empuje y la pantalla). Sin corte, vacío. */
export async function cargarEnBolsas(db, tienda) {
  db = comoMotor(db)
  const q = db.q
  const corte = (await leerCortes(db))[tienda] ?? null
  if (!corte) return new Map()
  const ordenes = await cargarPost(q, tienda, corte, null, true)
  const ids = ordenes.map((o) => String(o.tn_id))
  const { netos } = await cargarNetos(q, tienda, ids)
  return enBolsasDe({ ordenes, netos, corte, resueltos: await cargarResueltos(db, tienda, ids) })
}

/**
 * El libro de los pedidos ABIERTOS de después del corte (para que la reserva ⛔ cuente lo que ya salió del estante, Bruno 9-dic).
 * `db` es el `{ q }` del motor. Sin la vista (sql/086), vacío: la reserva queda como antes.
 */
export async function netosDeAbiertas(db, ordenes, tienda, corte) {
  db = comoMotor(db)
  const ids = ordenes.filter((o) => despuesDelCorteTN(o, corte)).map((o) => String(o.tn_id))
  if (!ids.length) return new Map()
  try {
    return (await cargarNetos(db.q, tienda, ids)).netos
  } catch (e) {
    if (e?.code === '42P01') return new Map()
    throw e
  }
}

/**
 * Lo que el empuje de stock le resta y le suma al libro: la RESERVA (`reservasTN`, con el corte de la tienda) y lo EN BOLSAS.
 * UN camino para los que empujan (entero, puntual y los de `bin/tn.mjs`).
 */
export async function reservaParaEmpuje(db, tienda, { indice, ahora, horas = HORAS_RESERVA }) {
  db = comoMotor(db)
  const corte = (await leerCortes(db))[tienda] ?? null
  const ordenes = await cargarAbiertas(db, tienda)
  const tn = reservasTN({ ordenes, indice, ahora, horas, corte, netos: await netosDeAbiertas(db, ordenes, tienda, corte) })
  // 🔑 Darío/Bruno 9-dic (ítem 847): el pedido mayorista APARTA hasta que sale del estante (escaneado o listo; ⛔ baja el libro al entrar)
  // 17-dic (2557): y la unidad separada por un cambio con envío.
  // ⇒ se resta igual que lo de la tienda: sin esto TN y Logística verían de más lo que el mayorista ya tiene pedido.
  let mayorista = DEPOSITO_ONLINE[tienda] ? await apartadoFueraDeTN(db, tienda, DEPOSITO_ONLINE[tienda]) : new Map()
  // 28-dic (Stunned): Tienda Nube ofrece Local + Depósito ⇒ se resta también lo que el mayorista aparta en las otras ubicaciones.
  for (const d of otrasDelReparto(tienda)) mayorista = sumarApartado(mayorista, await apartadoMayoristaDe(db, tienda, d))
  const reservas = mayorista.size ? { ...tn, reservado: sumarApartado(tn.reservado, mayorista), mayorista } : { ...tn, mayorista }
  return { reservas, enBolsas: await cargarEnBolsas(db, tienda) }
}

/**
 * Lo APARTADO por los pedidos de TN que salen de ESE depósito (pagados o no, ⛔ armados: la misma `reservasTN` del empuje), por
 * 'pid:sid'. Es lo que el mayorista ⛔ puede vender: sin restarlo, el catálogo y el panel vendían la funda que TN ya tenía
 * vendida y el armado la dejaba en −1 (Darío 1-dic, M-138: Gum Cherry 15 Pro con #22704 y Weave Cherry 13 Pro con #22722).
 * 🔑 9-dic: más lo apartado por los pedidos MAYORISTAS sin preparar (`lib/pedido/apartado.mjs`). Otro depósito: sólo eso.
 */
export async function reservadoOnlineDe(db, tienda, deposito, { ahora = Date.now(), horas = HORAS_RESERVA } = {}) {
  if (!tienda || !deposito) return new Map()
  db = comoMotor(db)
  // 🔑 9-dic (ítem 847): también lo apartado por los pedidos MAYORISTAS sin preparar de ese depósito (`lib/pedido/apartado.mjs`).
  const mayorista = await apartadoFueraDeTN(db, tienda, deposito)
  if (DEPOSITO_ONLINE[tienda] == null || DEPOSITO_ONLINE[tienda] !== deposito) return mayorista
  // Una base sin los pedidos de TN (sql/015: las de prueba) ⛔ tiene nada apartado online.
  if (!(await existe(db, 'tn_orden'))) return mayorista
  const corte = (await leerCortes(db))[tienda] ?? null
  const ordenes = await cargarAbiertas(db, tienda)
  return sumarApartado(reservasTN({ ordenes, indice: await cargarIndice(db), ahora, horas, corte, netos: await netosDeAbiertas(db, ordenes, tienda, corte) }).reservado, mayorista)
}
