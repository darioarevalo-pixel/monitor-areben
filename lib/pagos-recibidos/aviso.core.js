/**
 * Los avisos de Mercado Pago (notificaciones, «webhooks»): MP avisa «llegó un pago» con su id apenas
 * entra, y el monitor lo lee por id (Tablero 2271 › CODIGO ítem 954, Bruno 13-dic: «hagamos la 954»).
 *
 * ## Por qué
 *
 * La búsqueda de MP (`/v1/payments/search`) muestra un pago con MINUTOS de demora (4-dic: el de $99.400
 * de las 14:14 apareció a las ~14:25) y la cajera espera con la clienta delante. El aviso trae el id y
 * `GET /v1/payments/{id}` lo devuelve en el momento. 🔑 **La búsqueda sigue siendo la fuente y el
 * respaldo**: el aviso SUMA a `pagosDelDia` lo que la búsqueda todavía ⛔ muestra, y nada más. Si MP ⛔
 * avisa, todo anda como antes.
 *
 * ## Qué se confía
 *
 * 🔴 **Del aviso, sólo el id.** El monto, el estado y la cuenta salen de leer el pago en MP con la llave
 * de la cuenta (y pasan por el MISMO `limpiarPagos` que la búsqueda). Igual se exige la FIRMA: cada cuenta
 * tiene su clave secreta (`mp_cuentas.secreto_aviso`, Bruno 13-dic: junto a la llave, ⛔ Vercel).
 *
 * JS plano: lo importan los handlers de `api/`, que corren en Node sin pasar por Next.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Lo que firma MP: `id:{data.id};request-id:{x-request-id};ts:{ts};`. El `data.id` sale de la dirección
 * (⛔ del cuerpo) y va en minúsculas si es alfanumérico; la parte que ⛔ viene se omite. Así lo arma MP
 * («Validar origen de la notificación», developers.mercadopago).
 */
export function manifiestoDe({ dataId, requestId, ts }) {
  let m = ''
  if (dataId) m += `id:${/[a-z]/i.test(String(dataId)) ? String(dataId).toLowerCase() : String(dataId)};`
  if (requestId) m += `request-id:${requestId};`
  if (ts) m += `ts:${ts};`
  return m
}

/** `ts=…,v1=…` → `{ ts, v1 }`. */
export function leerFirma(cabecera) {
  const r = {}
  for (const parte of String(cabecera || '').split(',')) {
    const i = parte.indexOf('=')
    if (i < 0) continue
    const k = parte.slice(0, i).trim()
    const v = parte.slice(i + 1).trim()
    if (k === 'ts' || k === 'v1') r[k] = v
  }
  return r
}

/** ¿La firma del aviso es de MP con ESTA clave? Comparación de tiempo constante. */
export function firmaValida({ secreto, cabecera, requestId, dataId }) {
  if (!secreto) return false
  const { ts, v1 } = leerFirma(cabecera)
  if (!ts || !v1 || !/^[0-9a-f]{64}$/i.test(v1)) return false
  const esperada = createHmac('sha256', String(secreto)).update(manifiestoDe({ dataId, requestId, ts })).digest('hex')
  return timingSafeEqual(Buffer.from(esperada, 'hex'), Buffer.from(v1.toLowerCase(), 'hex'))
}

/**
 * La fila de `mp_aviso` de un pago ya leído de MP y limpio (`limpiarPagos`). `estado`: `aprobado` o
 * `devuelto`: un devuelto deja de sumar (MP vuelve a avisar cuando cambia el pago).
 */
export function filaDeAviso({ fila, estado, cuentaId, store, ahora }) {
  return {
    pago_id: String(fila.id),
    cuenta_id: Number(cuentaId),
    store,
    monto: Number(fila.monto),
    cuando: fila.cuando,
    origen: fila.origen,
    estado,
    recibido_en: new Date(ahora).toISOString(),
  }
}

/**
 * Los pagos de la búsqueda más los avisados que la búsqueda ⛔ trae todavía, más nuevo primero.
 * 🔑 La búsqueda manda: un pago que está en las dos se queda con lo de la búsqueda, y uno devuelto en la
 * búsqueda ⛔ vuelve a entrar por el aviso. `avisos`: filas de `mp_aviso` ya filtradas por cuenta y día.
 */
export function sumarAvisados({ pagos, devueltos, avisos }) {
  const vistos = new Set([...(pagos || []), ...(devueltos || [])].map((p) => String(p.id)))
  const extra = (avisos || [])
    .filter((a) => a.estado === 'aprobado' && !vistos.has(String(a.pago_id)))
    .map((a) => ({ id: String(a.pago_id), monto: Number(a.monto), cuando: new Date(a.cuando).toISOString(), origen: a.origen || 'otro', porAviso: true }))
  const todos = [...(pagos || []), ...extra]
  todos.sort((a, b) => Date.parse(b.cuando) - Date.parse(a.cuando))
  return todos
}

/** Los avisados que la búsqueda YA muestra y todavía ⛔ tienen anotado desde cuándo (para medir la demora). */
export function aparecidosEnBusqueda({ pagos, devueltos, avisos }) {
  const enBusqueda = new Set([...(pagos || []), ...(devueltos || [])].map((p) => String(p.id)))
  return (avisos || []).filter((a) => !a.en_busqueda_en && enBusqueda.has(String(a.pago_id))).map((a) => String(a.pago_id))
}
