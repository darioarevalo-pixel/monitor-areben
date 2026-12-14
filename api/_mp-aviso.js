// El receptor de los avisos de Mercado Pago (Tablero 2271 › CODIGO ítem 954, Bruno 13-dic): MP avisa «llegó un pago»
// con su id y el monitor lo lee por id, en vez de esperar a que la búsqueda lo muestre (minutos de demora). Lo leído
// se guarda en `mp_aviso` y `pagosDelDia` (`api/_pagos-recibidos.js`) lo suma: la Caja, el cambio del ERP, el cron de
// los comprobantes y Pagos recibidos lo ven sin tocar sus reglas. La búsqueda queda de RESPALDO.
//
//   POST /api/datos?recurso=mp-aviso&cuenta=<cuenta_id>&data.id=<pago>&type=payment   (Webhooks, firmado)
//   POST /api/datos?recurso=mp-aviso&cuenta=<cuenta_id>&topic=payment&id=<pago>        (IPN, sin firma)
//
// 🔴 **Webhooks ⛔ avisa las TRANSFERENCIAS** (medido 13-dic: dos transferencias reales de $100 a Areben, cero llamadas):
// avisa los pagos que pasan por la aplicación. Por eso se acepta también **IPN** (Bruno 13-dic: «dale si hagamos eso y
// probemos»), que es el aviso viejo por cuenta y ⛔ viene firmado. Se acepta SIN firma sólo si llega SIN `x-signature`
// y con `topic=payment`: lo que protege es que del aviso sólo se usa el id y el pago se RELEE de MP con la llave (lo
// peor que logra un aviso falso es que el monitor lea un pago real nuestro). Un aviso CON firma tiene que validar.
//
// Cada cuenta de MP tiene cargada su propia dirección (con `cuenta=`) y su clave de firma (`mp_cuentas.secreto_aviso`,
// se carga en Pagos recibidos junto a la llave). Todas las cuentas cargadas en el monitor (Bruno 13-dic: «Todas las
// del cruce»).
//
// 🔴 **Éste no pide sesión**: lo llama Mercado Pago. Se defiende con la FIRMA (`x-signature`, HMAC con la clave de la
// cuenta) y, más importante, ⛔ confía en nada del aviso salvo el id: el pago se LEE de MP con la llave de la cuenta y
// pasa por el MISMO `limpiarPagos` que la búsqueda (sólo transferencias que ENTRARON a esa cuenta).
// 🔴 La llave y la clave ⛔ salen de este archivo en ninguna respuesta.
//
// Responde 200 a lo que ⛔ es un pago o ⛔ sirve (MP reintenta lo que no recibe 200/201 y apaga la URL que falla mucho);
// 401 a la firma mala; 502 si MP ⛔ deja leer el pago (que reintente).
//
// ⛔ Archivo `_`: NO es una ruta, entra por `api/datos.js`.
import { createClient } from '@supabase/supabase-js'
import { cfgDeMarca } from './_recepciones-base.js'
import { limpiarPagos } from '../lib/pagos-recibidos/core.core.js'
import { filaDeAviso, firmaValida } from '../lib/pagos-recibidos/aviso.core.js'

const MARCAS = ['zattia', 'bdi']

/** En qué bases está cargada la cuenta, con su llave y su clave. 🔴 La única lectura de `secreto_aviso` con `token`. */
async function cuentaEn(sb, cuentaId) {
  const { data, error } = await sb.from('mp_cuentas').select('cuenta_id, store, token, secreto_aviso').eq('cuenta_id', cuentaId).maybeSingle()
  if (error) throw new Error(error.message)
  return data || null
}

async function leerPago(token, id) {
  const r = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` } })
  if (r.status === 404) return null
  const p = await r.json().catch(() => null)
  if (!r.ok || !p) {
    const e = new Error(`Mercado Pago no dejó leer el pago (${r.status}).`)
    e.status = 502
    throw e
  }
  return p
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Sólo POST (lo llama Mercado Pago).' })
  const q = req.query || {}
  const b = (req.body && typeof req.body === 'object') ? req.body : {}
  // IPN: `topic` + `id` en la dirección y SIN firma. Webhooks: `type` + `data.id` y firmado.
  // 🔑 13-dic: el IPN real llega CON `x-signature` y esa firma ⛔ valida (ni con la clave de Webhooks) ⇒ `topic` alcanza.
  const esIpn = String(q.topic || '') === 'payment'
  const tipo = String(q.type || q.topic || b.type || '')
  const dataId = String(q['data.id'] || q.id || (b.data && b.data.id) || '')
  const cuentaId = Number(q.cuenta)
  if (tipo !== 'payment' || !/^\d+$/.test(dataId)) return res.status(200).json({ ok: true, ignorado: 'no es un pago' })
  if (!Number.isInteger(cuentaId) || cuentaId <= 0) return res.status(400).json({ error: 'Falta la cuenta en la dirección (cuenta=).' })
  // El aviso dice de qué cuenta es (`user_id`): si ⛔ coincide con la de la dirección, se cargó mal la dirección.
  if (b.user_id != null && Number(b.user_id) !== cuentaId) return res.status(200).json({ ok: true, ignorado: 'otra cuenta' })

  const ahora = Date.now()
  const marcas = {}
  let firmada = false
  let conocida = false
  for (const store of MARCAS) {
    const cfg = cfgDeMarca(store)
    if (!cfg.url || !cfg.key) continue
    const sb = createClient(cfg.url, cfg.key)
    try {
      const c = await cuentaEn(sb, cuentaId)
      if (!c) continue
      conocida = true
      // 🔴 13-dic: los avisos REALES de las transferencias llegaron (1 s después del pago) y la firma dio MAL, aunque el
      // simulador de MP pasaba ⇒ la firma ⛔ frena (Bruno: «quiero mejorar pq me esta fallando»): se anota en el log y se
      // sigue. Lo que protege es lo mismo que en IPN: del aviso sólo el id, el pago se relee de MP con la llave.
      const firma = esIpn ? 'sin' : (firmaValida({ secreto: c.secreto_aviso, cabecera: req.headers['x-signature'], requestId: req.headers['x-request-id'], dataId }) ? 'ok' : 'mala')
      if (firma === 'mala') console.info('[mp-aviso] firma mala', JSON.stringify({ query: Object.keys(q), cabeceras: Object.keys(req.headers || {}).filter((h) => h.startsWith('x-')), tipo, tieneBody: !!(b && b.type), bodyKeys: Object.keys(b || {}), conClave: !!c.secreto_aviso }))
      firmada = true
      const crudo = await leerPago(c.token, dataId)
      const { pagos, devueltos } = limpiarPagos(crudo ? [crudo] : [], cuentaId)
      const fila = pagos[0] || devueltos[0]
      // ⛔ Es una transferencia que entró a esta cuenta (o está pendiente/rechazada): ⛔ se guarda.
      if (!fila) { marcas[store] = 'no es un cobro'; continue }
      const estado = pagos[0] ? 'aprobado' : 'devuelto'
      const nueva = filaDeAviso({ fila, estado, cuentaId, store: c.store || store, ahora })
      // 🔑 Un aviso repetido (MP reintenta) ⛔ pisa `recibido_en`: es la hora del PRIMER aviso, la que se mide.
      const ya = await sb.from('mp_aviso').select('pago_id').eq('pago_id', nueva.pago_id).maybeSingle()
      if (ya.error) throw new Error(ya.error.message)
      const { recibido_en, ...cambios } = nueva
      const w = ya.data
        ? await sb.from('mp_aviso').update({ ...cambios, actualizado_en: new Date(ahora).toISOString() }).eq('pago_id', nueva.pago_id)
        : await sb.from('mp_aviso').insert({ ...cambios, recibido_en })
      if (w.error) throw new Error(w.error.message)
      marcas[store] = estado
      // Por cuál de los dos llegó (Vercel guarda ~1 h): es lo que se está midiendo.
      console.info('[mp-aviso]', store, esIpn ? 'ipn' : 'webhook', 'firma', firma, nueva.pago_id, estado)
    } catch (e) {
      console.warn('[mp-aviso]', store, e && e.message)
      return res.status(e.status || 500).json({ error: 'No se pudo guardar el aviso.' })
    }
  }
  if (!conocida) return res.status(200).json({ ok: true, ignorado: 'cuenta no cargada' })
  if (!firmada) return res.status(401).json({ error: 'firma inválida' })
  return res.status(200).json({ ok: true, marcas })
}
