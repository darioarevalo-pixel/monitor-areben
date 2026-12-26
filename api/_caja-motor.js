// La venta de la Caja, anotada TAMBIÉN en el motor (opción (a), Bruno 14-oct). La regla y la forma de la
// entrada viven en `lib/caja/motor.core.js`; acá está la conexión pg (⛔ supabase-js: el motor escribe en
// UNA transacción) y el repaso de las que quedaron afuera — y de las que se ANULARON en GN (`anulada_en_gn`,
// la anotan el cierre y el sync): el repaso las anula también en el motor (`anularVenta`).
//
// 🔴 NADA de acá frena a la cajera ni lanza: si el motor falla, la venta en GN ya salió. Se devuelve qué
// pasó y el handler lo anota en el log. Sin `DATABASE_URL_<MARCA>` en Vercel ⛔ está conectado todavía:
// cargarla (la URL del rol `motor`, puerto 6543) ES prenderlo, igual que el anular de `erp › Ventas`.
//
// ⛔ Archivo `_`: NO es una ruta.
import { COLUMNAS_MOTOR, DIAS_REPASO, REPASO_POR_VUELTA, anularEnMotor, entradaDelMotor, entradaDelMotorErp, faltanEnMotor } from '../lib/caja/motor.core.js'
import { configPg } from '../lib/pg.core.js'
import { SQL_STOCK_VARIANTE_LIBRO, stockDeVarianteLibro } from '../lib/stunned/inventario-erp.core.js'
import { marcaDeVentaErp } from '../lib/caja/corte-caja.core.js'
import { prendasQueFaltan } from '../lib/caja/pin-venta.core.js'
import { CUENTA_SALDO } from '../lib/caja/core.core.js'

const PG_DE_STORE = { bdi: 'DATABASE_URL_BDI', zattia: 'DATABASE_URL_ZATTIA' }
/** El motor tiene que contestar rápido: la cajera está esperando el ticket. Lo que no entra, lo sube el repaso. */
const TECHO_MS = 4000

async function conMotor(store, fn) {
  const conexion = process.env[PG_DE_STORE[store]]
  if (!conexion) return { sinConexion: true }
  const [{ default: pg }, motor] = await Promise.all([import('pg'), import('../motor/venta/registrar.mjs')])
  const db = new pg.Client({ ...configPg(conexion), connectionTimeoutMillis: TECHO_MS, statement_timeout: TECHO_MS, query_timeout: TECHO_MS })
  try {
    await db.connect()
    return await fn(db, motor.registrarVenta, motor)
  } catch (e) {
    return { error: String((e && e.message) || e).slice(0, 200) }
  } finally {
    await db.end().catch(() => {})
  }
}

/**
 * La nota que la cajera escribió en la venta (Bruno 7-dic: «Notas en la venta») ⇒ nota de la venta en el ERP (`agregarNota`, la
 * misma de la ficha), con quién la escribió y «Caja» de detalle. Va DESPUÉS de registrar: si falla, la venta ya entró ⇒ se avisa
 * en el log y ⛔ frena a la cajera.
 */
export async function notaDeLaCaja(db, ventaId, venta, deps = {}) {
  const texto = venta && venta.a_mano && typeof venta.a_mano.nota === 'string' ? venta.a_mano.nota.trim() : '';
  if (!texto || !ventaId) return null;
  try {
    const { agregarNota } = deps.ficha || (await import('../motor/venta/ficha.mjs'));
    const r = await agregarNota(db, { venta_id: String(ventaId), texto, origen: 'usuario', detalle: 'Caja', usuario: venta.usuario || 'Caja' });
    if (!r.ok) console.warn('[caja] nota de la venta:', r.error && r.error.mensaje);
    return r;
  } catch (e) {
    console.warn('[caja] nota de la venta:', e && e.message);
    return null;
  }
}

/**
 * «Cambiar cuenta» (Bruno 13-dic): adónde fue la plata lo dice la cuenta REAL. La ruta del local ya la fija (Darío en Zattia,
 * Areben en BDI) y `registrarVenta` ⛔ acepta otra ⇒ va DESPUÉS, como la corrección de forma de pago (`corregirMedioCobro`:
 * la excepción `FUERA_DE_RUTA`, con quién y por qué; así se corrigió el 131). Un pago de transferencia por cada `cuenta_real`.
 * Si falla, la venta ya entró ⇒ se avisa en el log y ⛔ frena a la cajera (el mail ya dice adónde fue).
 */
export async function cuentaRealDeLaCaja(db, ventaId, venta, deps = {}) {
  const conReal = ((venta && venta.pagos) || []).filter((p) => p && p.cuenta_real);
  if (!conReal.length || !ventaId) return [];
  const out = [];
  try {
    const m = deps.correccion || (await import('../motor/venta/correccion-medio.mjs'));
    const pagos = (await m.pagosVigentes(db, String(ventaId))).filter((p) => (p.medio ?? p.cuenta_medio) === 'transferencia');
    const usados = new Set();
    for (const c of conReal) {
      const p = pagos.find((x) => !usados.has(x.id) && Math.abs(Number(x.monto) - Number(c.monto)) < 0.01) || pagos.find((x) => !usados.has(x.id));
      if (!p) { console.warn('[caja] cambiar cuenta: la venta no tiene el pago de transferencia'); continue; }
      usados.add(p.id);
      const conf = venta.confirmacion || {};
      const r = await m.corregirMedioCobro(db, {
        venta_id: String(ventaId), pago_id: p.id, medio: 'transferencia', cuenta: p.cuenta_cobro_id, cuenta_real: String(c.cuenta_real),
        motivo: `Cambiar cuenta (Caja): ${conf.titular || 'otra cuenta'}${conf.banco ? ` · ${conf.banco}` : ''}${conf.autoriza ? ` · autorizó ${conf.autoriza}` : ''}`,
        usuario: venta.usuario || 'Caja',
      });
      if (!r.ok) console.warn('[caja] cambiar cuenta:', r.error && r.error.mensaje);
      out.push(r);
    }
  } catch (e) {
    console.warn('[caja] cambiar cuenta:', e && e.message);
  }
  return out;
}

/** Las cuentas REALES del ERP (para «Cambiar cuenta», `cuentaRealDe`). `{ cuentas }` o `{ error }`; ⛔ lanza. */
export async function cuentasRealesDeCaja(store) {
  const r = await conMotor(store, async (db) => ({ cuentas: (await db.query('select id::text, titular, nombre, banco, activa from cuenta_real')).rows }));
  if (r.sinConexion) return { error: 'Areben Gestión no está conectado.' };
  return r;
}

/** El producto «Gift card» del ERP (motor sql/120: `producto.clase = 'gift_card'`), para el renglón de la que se vende. ⛔ Lanza. */
export async function productoGift(store) {
  const r = await conMotor(store, async (db) => {
    const { rows } = await db.query(`select p.id::text as product_id, v.size_id::text from producto p join variante v on v.product_id = p.id
      where p.marca = $1 and to_jsonb(p) ->> 'clase' = 'gift_card' order by p.id limit 1`, [store])
    return rows[0] ? { product_id: Number(rows[0].product_id), size_id: Number(rows[0].size_id) } : { error: 'Las gift cards todavía no están habilitadas.' }
  })
  return r.sinConexion ? { error: 'Areben Gestión no está conectado.' } : r
}

async function anotarCada(db, registrarVenta, ventas) {
  const r = { anotadas: 0, yaEstaban: 0, fallidas: [] }
  for (const v of ventas) {
    const out = await registrarVenta(db, entradaDelMotor(v))
    if (!out.ok) r.fallidas.push({ id: v.id, codigo: out.error.codigo, mensaje: out.error.mensaje })
    else if (out.ya_existia) r.yaEstaban++
    else r.anotadas++
  }
  return r
}

/**
 * El stock de una variante de una línea que ya está en el ERP (`erp_corte`), en el LIBRO: GN ⛔ lo mueve desde el corte.
 * @returns {Promise<{ local: number, deposito: number, evento: number } | { error: string }>} ⛔ Lanza.
 */
export async function stockDelLibro(store, linea, productId, sizeId) {
  const r = await conMotor(store, async (db) => stockDeVarianteLibro((await db.query(SQL_STOCK_VARIANTE_LIBRO, [String(productId), String(sizeId), String(linea)])).rows))
  if (r.sinConexion) return { error: 'Areben Gestión no está conectado (falta DATABASE_URL en Vercel)' }
  return r
}

/**
 * El precio de lista del LOCAL de un producto, del ERP (`precio_vigente`, lista `local` = el `retailer_price` de antes). Para la prenda
 * que la Caja ⛔ tiene en su lista (reporte #cd9acd08, Darío 17-dic: el producto importado hoy salía sin precio hasta que la lista de la
 * computadora se renovaba; la bermuda de la venta #33169 se cobró a mano $9.000 de más). ⛔ Stunned: su precio es el de SU tienda
 * (`lib/caja/precio.ts`) y la prenda nueva ya se resuelve con `precioSinEspejo`. Sin precio o sin conexión ⇒ null. ⛔ Lanza.
 * @returns {Promise<number | null>}
 */
export async function precioLocalDelErp(store, linea, productId) {
  if (linea === 'stunned' || !(Number(productId) > 0)) return null
  const marca = store === 'bdi' ? 'bdi' : store === 'zattia' ? 'zattia' : null
  if (!marca) return null
  try {
    const r = await conMotor(store, async (db) => {
      const { rows } = await db.query(`select precio from precio_vigente where marca = $1 and product_id = $2 and lista = 'local' and precio > 0 limit 1`, [marca, String(productId)])
      return { precio: rows.length ? Number(rows[0].precio) : null }
    })
    return r && r.precio > 0 ? r.precio : null
  } catch (e) {
    console.error('[caja] precio local del ERP:', e && e.message)
    return null
  }
}

/**
 * El stock del libro de varias variantes de un producto, con UNA conexión: `{ por: { [sizeId]: { local, deposito, evento } } }`.
 * Sin poder leerlo devuelve `{ error }`. ⛔ Lanza.
 */
export async function stockDelProductoLibro(store, linea, productId, sizeIds) {
  const r = await conMotor(store, async (db) => {
    const por = {}
    for (const sizeId of sizeIds) por[sizeId] = stockDeVarianteLibro((await db.query(SQL_STOCK_VARIANTE_LIBRO, [String(productId), String(sizeId), String(linea)])).rows)
    return { por }
  })
  if (r.sinConexion) return { error: 'Areben Gestión no está conectado (falta DATABASE_URL en Vercel)' }
  return r
}

/**
 * El stock del LOCAL en el libro de muchas variantes de una línea, en UNA consulta: Map `product_id_size_id` → unidades. ⛔ Lanza: `{ error }`.
 * @returns {Promise<Map<string, number> | { error: string }>}
 */
export async function stockLocalDelLibro(store, linea, variantes) {
  const r = await conMotor(store, async (db) => ({ filas: (await db.query(
    `select product_id::text as p, size_id::text as s, sum(cantidad)::integer as n from stock_movimiento
      where linea = $1 and deposito = 'local' and (product_id, size_id) in (select * from unnest($2::bigint[], $3::bigint[])) group by 1, 2`,
    [String(linea), variantes.map((v) => String(v.product_id)), variantes.map((v) => String(v.size_id))])).rows }))
  if (r.sinConexion) return { error: 'Areben Gestión no está conectado (falta DATABASE_URL en Vercel)' }
  return r.filas ? new Map(r.filas.map((f) => [`${f.p}_${f.s}`, Number(f.n)])) : { error: String(r.error || 'sin respuesta') }
}

/**
 * Las prendas del ticket que el libro ⛔ cubre en `deposito` (`lib/caja/pin-venta.core.js`). Sin poder leerlo devuelve `{ error }`.
 * @returns {Promise<any[] | { error: string }>} ⛔ Lanza.
 */
export async function faltanEnElLibro(store, linea, deposito, renglones) {
  const r = await conMotor(store, async (db) => {
    const niveles = new Map()
    for (const v of renglones) {
      const clave = `${Number(v.product_id)}:${Number(v.size_id)}`
      if (niveles.has(clave)) continue
      const { rows } = await db.query(SQL_STOCK_VARIANTE_LIBRO, [String(v.product_id), String(v.size_id), String(linea)])
      niveles.set(clave, stockDeVarianteLibro(rows)[deposito] ?? 0)
    }
    return { faltan: prendasQueFaltan(renglones, (p, s) => niveles.get(`${p}:${s}`) ?? 0) }
  })
  if (r.sinConexion) return { error: 'Areben Gestión no está conectado (falta DATABASE_URL en Vercel)' }
  return r.error ? { error: r.error } : r.faltan
}

/**
 * El PIN de la encargada para vender sin stock: `{ autoriza }` armado ACÁ (⛔ se acepta uno que venga del navegador) o `{ status, error }`.
 * @returns {Promise<{ autoriza: { usuario: string, motivo: 'pin_encargada' } } | { status: number, error: string }>} ⛔ Lanza.
 */
export async function autorizarPinDeVenta(store, persona, pin) {
  const quien = String(persona ?? '').trim().toLowerCase()
  if (!quien || quien.length > 100 || typeof pin !== 'string') return { status: 400, error: 'Elegí a la encargada y escribí su PIN.' }
  const r = await conMotor(store, async (db) => {
    const { verificarPin } = await import('../motor/stock/pin.mjs')
    return verificarPin(db, { usuario: quien, pin })
  })
  if (r.sinConexion || (r.error && typeof r.error === 'string')) return { status: 503, error: 'No se pudo probar el PIN: la venta NO se guardó. Probá de nuevo en un momento.' }
  if (r.error) return { status: 403, error: r.error.mensaje }
  return { autoriza: { usuario: r.usuario, motivo: 'pin_encargada' } }
}

/**
 * ¿Está PRENDIDO el depósito Evento de Stunned en el ERP (motor sql/058)? Sin la 058 ⛔ hay fila ⇒ apagado.
 * @returns {Promise<{ activo: boolean } | { error: string }>} ⛔ Lanza.
 */
export async function eventoActivo(store) {
  const r = await conMotor(store, async (db) => {
    const { rows } = await db.query(`select coalesce((to_jsonb(d) ->> 'activo')::boolean, false) as activo from deposito d where marca = 'stunned' and id = 'evento'`);
    return { activo: rows[0]?.activo === true };
  });
  if (r.sinConexion) return { error: 'Areben Gestión no está conectado (falta DATABASE_URL en Vercel)' };
  if (r.error) return { error: `No se pudo leer Areben Gestión (${r.error}).` };
  return r;
}

/**
 * La venta de una línea que ya está en el ERP (`erp_corte`): el motor ES la venta (⛔ copia de GN), REAL (`prueba: false`) y de
 * la marca de su línea (`marcaDeVentaErp`). A diferencia de `anotarEnMotor`, sin conexión o con error DEVUELVE el fallo (la
 * cajera lo ve y se reintenta). ⛔ Lanza.
 * 🔑 `reglas` (las de `caja_config`, null si ⛔ se pudieron leer): el pago a «Transferencia CG» entra como «Transferencia» (Bruno 10-nov).
 * @param {string} store @param {any} venta la fila de `caja_venta` @param {{ reglas: any }} o
 * @returns {Promise<{ ok: true, numero: number | null } | { ok: false, error: string, reintentable?: boolean }>}
 */
export async function registrarEnErp(store, venta, { reglas }) {
  let marca;
  try {
    marca = marcaDeVentaErp({ ...venta, store: venta.store || store });
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e), reintentable: false };
  }
  const r = await conMotor(store, async (db, registrarVenta) => {
    const entrada = entradaDelMotorErp(venta, { marca, reglas });
    // 💳 El saldo a favor: en el motor su cuenta ⛔ tiene número, va por uuid (como el cambio en `cambiarVentaPropia`).
    if (entrada.pagos.some((p) => p.cuenta === CUENTA_SALDO)) {
      const [cs] = (await db.query(`select id from cuenta_cobro where marca = $1 and medio = 'saldo'`, [String(marca)])).rows;
      if (!cs) return { ok: false, error: `Falta la cuenta «Saldo a favor» de ${marca} en Areben Gestión.`, reintentable: false };
      entrada.pagos = entrada.pagos.map((p) => (p.cuenta === CUENTA_SALDO ? { ...p, cuenta: cs.id } : p));
    }
    const out = await registrarVenta(db, entrada);
    if (out.ok && !out.ya_existia) await notaDeLaCaja(db, out.venta?.id, venta);
    if (out.ok && !out.ya_existia) await cuentaRealDeLaCaja(db, out.venta?.id, venta);
    return out.ok ? { ok: true, numero: Number(out.venta?.numero) || null } : { ok: false, error: `${out.error.codigo}: ${out.error.mensaje}`, reintentable: out.error.codigo !== 'CONFLICTO_IDEMPOTENCIA' };
  });
  if (r.sinConexion) return { ok: false, error: 'Areben Gestión no está conectado (falta DATABASE_URL en Vercel).', reintentable: true };
  if (r.error) return { ok: false, error: `No se pudo hablar con Areben Gestión (${r.error}).`, reintentable: true };
  return r;
}

/**
 * Anota en el motor UNA venta que acaba de llegar a GN. ⛔ Lanza.
 * @param {string} store @param {any} venta la fila de `caja_venta` (con `renglones` y `pagos`)
 */
export async function anotarEnMotor(store, venta) {
  if (!venta || venta.estado !== 'en_gn') return { salteada: true }
  return conMotor(store, (db, registrarVenta) => anotarCada(db, registrarVenta, [venta]))
}

/**
 * El repaso: las ventas en GN de los últimos días que el motor ⛔ tiene (falló, o se resolvieron a mano).
 * Va en la vuelta de `reintentar-pendientes` del POS. ⛔ Lanza.
 * @param {any} sb supabase de la marca @param {string} store
 */
export async function repasarMotor(sb, store) {
  if (!process.env[PG_DE_STORE[store]]) return { sinConexion: true }
  const desde = new Date(Date.now() - DIAS_REPASO * 24 * 3600 * 1000).toISOString()
  // Las anuladas en GN se buscan por CUÁNDO se anotaron (el sync mira días para atrás), ⛔ por cuándo se vendieron.
  const [enGN, anuladas] = await Promise.all([
    sb.from('caja_venta').select(COLUMNAS_MOTOR).eq('store', store).eq('estado', 'en_gn').gte('creada_en', desde).order('creada_en').limit(500),
    sb.from('caja_venta').select('id, anulada_en_gn').eq('store', store).not('anulada_en_gn', 'is', null).gte('anulada_en_gn->>en', desde).order('creada_en').limit(500),
  ])
  if (enGN.error) return { error: enGN.error.message }
  // Que fallen las anuladas (p. ej. una base sin `anulada_en_gn`) ⛔ frena anotar las ventas: se dice y se sigue.
  const errorAnuladas = anuladas.error ? anuladas.error.message : null
  const paraAnular = anuladas.error ? [] : anuladas.data
  if (!enGN.data.length && !paraAnular.length) return errorAnuladas ? { anotadas: 0, yaEstaban: 0, fallidas: [], errorAnuladas } : { anotadas: 0, yaEstaban: 0, fallidas: [] }
  return conMotor(store, async (db, registrarVenta, { anularVenta }) => {
    const ya = await db.query(`select origen_ref from venta where origen = 'caja' and origen_ref = any($1::text[])`, [enGN.data.map((v) => String(v.id))])
    const faltan = faltanEnMotor(enGN.data, ya.rows.map((r) => r.origen_ref)).slice(0, REPASO_POR_VUELTA)
    const r = await anotarCada(db, registrarVenta, faltan)
    // Después de anotar: la vendida y anulada en GN entre dos vueltas queda en el motor anulada, ⛔ ausente.
    if (errorAnuladas) r.errorAnuladas = errorAnuladas
    if (!paraAnular.length) return r
    const enMotor = await db.query(`select id, origen_ref, estado from venta where origen = 'caja' and origen_ref = any($1::text[])`, [paraAnular.map((v) => String(v.id))])
    r.anuladas = 0
    r.ncPendientes = []
    for (const a of anularEnMotor(paraAnular, enMotor.rows).slice(0, REPASO_POR_VUELTA)) {
      const out = await anularVenta(db, a)
      if (out.ok) { r.anuladas++; if (out.nc_pendiente) r.ncPendientes.push(a.venta_id) }
      // El id es el de la venta del MOTOR (⛔ el de la Caja): el aviso lo dice como «sin anular».
      else if (out.error.codigo !== 'YA_ANULADA') r.fallidas.push({ id: a.venta_id, codigo: out.error.codigo, mensaje: out.error.mensaje, anular: true })
    }
    return r
  })
}

/** Una línea de log si hubo algo que leer (⛔ ruido cuando todo anduvo o no está conectado). */
export function avisoDelMotor(r, que) {
  if (!r || r.sinConexion || r.salteada) return null
  if (r.error) return `[caja→motor] ${que}: ${r.error}`
  const partes = []
  const sinAnotar = (r.fallidas || []).filter((f) => !f.anular), sinAnular = (r.fallidas || []).filter((f) => f.anular)
  const ids = (xs) => xs.slice(0, 3).map((f) => `${String(f.id).slice(0, 8)} ${f.codigo}`).join(' · ')
  if (sinAnotar.length) partes.push(`${sinAnotar.length} sin anotar — ${ids(sinAnotar)}`)
  if (sinAnular.length) partes.push(`${sinAnular.length} sin anular en el motor — ${ids(sinAnular)}`)
  if (r.ncPendientes && r.ncPendientes.length) partes.push(`${r.ncPendientes.length} anulada(s) con factura: falta la nota de crédito — ${r.ncPendientes.slice(0, 3).map((id) => String(id).slice(0, 8)).join(' · ')}`)
  if (r.errorAnuladas) partes.push(`anuladas en GN sin leer: ${r.errorAnuladas}`)
  return partes.length ? `[caja→motor] ${que}: ${partes.join(' · ')}` : null
}

/**
 * El precio LOCAL de Stunned CARGADO en el ERP (Bruno, 28-oct: el local puede cobrar igual que Tienda Nube o distinto):
 * la lista `local` del motor, sólo las filas CARGADAS (lo que sigue a TN ⛔ viene: para eso la Caja ya lee TN).
 * ⛔ Lanza: `{ precios }` (product_id → precio), `{ sinConexion: true }` o `{ error }`.
 * @returns {Promise<{ precios: Record<string, number> } | { sinConexion: true } | { error: string }>}
 */
export async function preciosLocalStunned() {
  return conMotor('zattia', async (db) => {
    const { rows } = await db.query(`select product_id, precio from precio_lista
      where marca = 'stunned' and lista = 'local' and de_lista = 'local' and fuente = 'carga' and precio > 0`)
    return { precios: Object.fromEntries(rows.map((r) => [String(r.product_id), Number(r.precio)])) }
  })
}

/**
 * LAS BIKINIS que vende la Caja (`tn_kit_pieza`, sql/092 del motor; Bruno 21/22-nov): cada variante de TN de una bikini con sus
 * partes y lo que vale cada una. El precio es el de Tienda Nube (con la oferta vigente: el mismo de lista online y local) y se
 * reparte entre las partes por COSTO de producción con la regla del motor (`repartirPrecio`; sin costo, en partes iguales). El costo
 * ⛔ sale de acá: sólo lo que vale cada parte.
 * Sin la tabla (motor sin migrar) ⇒ `{ conjuntos: [] }`. Sin poder leer ⇒ `{ error }` / `{ sinConexion }`. ⛔ Lanza.
 * @returns {Promise<{ conjuntos: import('../lib/caja/conjuntos.core.js').ConjuntoCaja[] } | { error: string } | { sinConexion: true }>}
 */
export async function conjuntosDeCaja(store) {
  const tienda = store === 'zattia' ? 'zattia' : store === 'bdi' ? 'bdi' : null
  if (!tienda) return { conjuntos: [] }
  return conMotor(store, async (db) => {
    const [{ hay }] = (await db.query(`select to_regclass('public.tn_kit_pieza') is not null as hay`)).rows
    if (!hay) return { conjuntos: [] }
    const { rows } = await db.query(`
      select k.variant_id, k.n, k.product_id, k.size_id, k.cantidad, v.precio, v.precio_promocional, v.valores, p.nombre as producto,
             i.product_name, i.size_name
        from tn_kit_pieza k
        join tn_variante v on v.tienda = k.tienda and v.variant_id = k.variant_id
        left join tn_producto p on p.tienda = v.tienda and p.tn_id = v.tn_product_id
        left join lateral (select product_name, size_name from inventario where product_id = k.product_id and size_id = k.size_id limit 1) i on true
       where k.tienda = $1
       order by k.variant_id, k.n`, [tienda])
    if (!rows.length) return { conjuntos: [] }
    const [{ repartirPrecio }, { costosDe }] = await Promise.all([import('../motor/tn/kit.mjs'), import('../motor/venta/costo.mjs')])
    const costos = await costosDe(db, [...new Set(rows.map((r) => Number(r.product_id)))])
    const porVariante = new Map()
    for (const r of rows) porVariante.set(Number(r.variant_id), [...(porVariante.get(Number(r.variant_id)) || []), r])
    const conjuntos = []
    for (const [variant_id, ps] of porVariante) {
      const lista = Number(ps[0].precio), promo = Number(ps[0].precio_promocional)
      const precio = promo > 0 && promo < lista ? promo : lista
      if (!(precio > 0) || ps.length < 2) continue // sin precio en TN ⛔ se cobra: la pantalla la muestra sin precio
      const piezas = ps.map((r) => ({ product_id: Number(r.product_id), cantidad: Number(r.cantidad) || 1 }))
      const { partes } = repartirPrecio(precio, piezas, (pid) => costos.get(Number(pid))?.costo ?? null)
      conjuntos.push({
        variant_id, nombre: ps[0].producto || 'Bikini', valores: ps[0].valores || [], precio,
        // El de lista, para que Etiquetas tache cuando hay promo (la Caja usa sólo `precio`).
        lista: lista > precio ? lista : null,
        piezas: ps.map((r, i) => ({
          n: Number(r.n), product_id: Number(r.product_id), size_id: Number(r.size_id), cantidad: Number(r.cantidad) || 1,
          // Lo que vale UNA unidad de la parte (las bikinis 2027 llevan 1 de cada una).
          precio: Math.round((partes[i] / (Number(r.cantidad) || 1)) * 100) / 100,
          nombre: r.product_name ? `${r.product_name}${r.size_name ? ` · ${r.size_name}` : ''}` : null,
          producto: r.product_name ?? null, talle: r.size_name ?? null,
        })),
      })
    }
    return { conjuntos }
  })
}
