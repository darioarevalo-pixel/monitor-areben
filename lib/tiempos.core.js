/**
 * **Dónde se van los segundos de cada pedido al servidor** (Bruno 21-dic: «tiene que ser integral la bajada en segundos, o
 * sea todas las pantallas tienen que bajar el tiempo»).
 *
 * # Para qué
 *
 * Las funciones corren en Virginia (`iad1`); la base de Zattia está al lado (`us-east-1`) y la de BDI en Oregón
 * (`us-west-2`). Medido el 21-dic: abrir un pedido del panel hace 28-29 idas a la base en fila, y cada acción abre una
 * conexión nueva. Para decidir qué cambiar (mudar la base, reusar la conexión, juntar consultas) hace falta saber, en TODAS
 * las pantallas de las dos marcas, cuánto de cada pedido es red a la base, cuánto es otra red y cuánto es arranque en frío.
 * Vercel ⛔ lo separa por pantalla (todo entra por `/api/datos`) y sus métricas por ruta piden Observability Plus.
 *
 * # Qué hace
 *
 * Por cada pedido a `/api/datos` deja UNA línea en el log de Vercel, `[tiempos] {...}`: el recurso y la acción, cuánto
 * tardó, si la instancia arrancó en frío, y por cada base (por región) las conexiones abiertas, cuánto tardó abrirlas, las
 * idas y su tiempo; por cada servidor de afuera (Supabase REST, la tienda, Tienda Nube…) las llamadas y su tiempo.
 * Se leen con `vercel logs --environment production --no-branch -j -q "[tiempos]"`.
 *
 * - Sólo nombres de recursos, acciones, servidores y milisegundos: ⛔ datos de clientes, ⛔ consultas, ⛔ parámetros.
 * - ⛔ cambia lo que contesta nada: si medir falla, el pedido sigue igual (todo va en try/catch).
 * - Las idas en paralelo se suman: `ms` de una base puede pasar el total del pedido. El total es `ms` de afuera.
 */
import { AsyncLocalStorage } from 'node:async_hooks'

const als = new AsyncLocalStorage()
let instanciaNueva = true
let parcheado = false

/** La región de un host de Supabase (`aws-1-us-west-2.pooler.supabase.com` → `us-west-2`), o el host. */
export function regionDeHost(host) {
  const h = String(host || '')
  const m = h.match(/(us|eu|sa|ap|ca|me|af)-[a-z]+-\d/)
  return m ? m[0] : h || '¿?'
}

/** El servidor de una URL de `fetch`, sin camino ni parámetros. */
export function servidorDe(entrada) {
  try {
    const u = typeof entrada === 'string' ? entrada : entrada?.url ?? String(entrada)
    return new URL(u).host
  } catch {
    return '¿?'
  }
}

function cuenta(mapa, clave) {
  if (!mapa[clave]) mapa[clave] = { n: 0, ms: 0 }
  return mapa[clave]
}

/** Envuelve `connect` y `query` del Client de `pg` (una sola vez por instancia). */
export function parchearPg(pg) {
  const Client = pg?.Client ?? pg?.default?.Client
  if (!Client || Client.prototype.__tiempos) return
  Client.prototype.__tiempos = true
  const connect = Client.prototype.connect
  Client.prototype.connect = function (...a) {
    const m = als.getStore()
    const t = performance.now()
    const r = connect.apply(this, a)
    if (m && r && typeof r.then === 'function') {
      const b = cuenta(m.con, regionDeHost(this.host))
      r.then(() => { b.n++; b.ms += performance.now() - t }, () => {})
    }
    return r
  }
  const query = Client.prototype.query
  Client.prototype.query = function (...a) {
    const m = als.getStore()
    const r = query.apply(this, a)
    if (m && r && typeof r.then === 'function') {
      const t = performance.now()
      const b = cuenta(m.idas, regionDeHost(this.host))
      const fin = () => { b.n++; b.ms += performance.now() - t }
      r.then(fin, fin)
    }
    return r
  }
}

function parchearFetch() {
  const original = globalThis.fetch
  if (typeof original !== 'function' || original.__tiempos) return
  const envuelto = function (entrada, ...resto) {
    const m = als.getStore()
    const r = original.call(this, entrada, ...resto)
    if (m && r && typeof r.then === 'function') {
      const t = performance.now()
      const b = cuenta(m.afuera, servidorDe(entrada))
      const fin = () => { b.n++; b.ms += performance.now() - t }
      r.then(fin, fin)
    }
    return r
  }
  envuelto.__tiempos = true
  globalThis.fetch = envuelto
}

async function parchear() {
  if (parcheado) return
  parcheado = true
  try {
    parchearFetch()
    parchearPg(await import('pg'))
  } catch (e) {
    console.warn('[tiempos] no se pudo medir:', e?.message)
  }
}

const redondo = (mapa) => Object.fromEntries(Object.entries(mapa).map(([k, v]) => [k, { n: v.n, ms: Math.round(v.ms) }]))

/** La acción del pedido, si la trae (sólo el NOMBRE de la acción). */
export function accionDe(req) {
  const b = req?.body && typeof req.body === 'object' ? req.body : {}
  const q = req?.query || {}
  const a = b.action ?? b.accion ?? q.action ?? q.accion ?? q.tarea ?? ''
  return String(a).slice(0, 40)
}

/**
 * Corre `fn` midiendo. Al terminar la respuesta deja la línea `[tiempos]`.
 * @param {string} recurso @param {any} req @param {any} res @param {() => any} fn
 */
export async function medirPedido(recurso, req, res, fn) {
  await parchear()
  const m = { con: {}, idas: {}, afuera: {} }
  const frio = instanciaNueva
  instanciaNueva = false
  const t0 = performance.now()
  try {
    res?.once?.('finish', () => {
      try {
        console.log('[tiempos] ' + JSON.stringify({
          recurso, accion: accionDe(req), metodo: req?.method, status: res.statusCode, ms: Math.round(performance.now() - t0), frio,
          conexiones: redondo(m.con), idas: redondo(m.idas), afuera: redondo(m.afuera),
        }))
      } catch { /* medir ⛔ rompe el pedido */ }
    })
  } catch { /* ídem */ }
  return als.run(m, fn)
}
