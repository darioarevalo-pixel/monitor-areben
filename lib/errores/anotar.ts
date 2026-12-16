/**
 * **Los errores se guardan solos** (Bruno, 16-dic-2026). La pantalla llama a `anotarError` y sigue: se juntan en el navegador y se
 * mandan de a varios a `/api/datos?recurso=errores`. Si ⛔ hay conexión quedan guardados en el equipo y salen después.
 *
 * ⛔ Nunca falla hacia afuera ni frena un cobro: todo va en un try, y el envío es aparte. ⛔ Lleva el pedido ni el cuerpo de lo que se
 * mandó: sólo el texto, limpio (`limpiarTexto`).
 */
import { apiFetch } from '@/lib/api-fetch'
import { huellaDe, limpiarTexto, MAX_POR_ENVIO } from './core.core.js'

export type TipoError = 'rechazo' | 'caida' | 'cartel' | 'rota'
export type ErrorAnotado = { tipo: TipoError; pantalla: string; marca?: string | null; accion?: string | null; estado?: number | null; texto: string; normal?: boolean }
type EnCola = ErrorAnotado & { id: string; ocurrio_en: string }

const CLAVE = 'errores:cola'
/** El mismo error dentro de este rato cuenta una vez: un reintento automático ⛔ lo infla. */
const REPETIDO_MS = 30_000
const TOPE_POR_CARGA = 60
const ESPERA_MS = 2000

let cola: EnCola[] | null = null
let anotados = 0
let enviando = false
let reloj: ReturnType<typeof setTimeout> | null = null
const vistos = new Map<string, number>()

function leerCola(): EnCola[] {
  if (cola) return cola
  try {
    const x = JSON.parse(localStorage.getItem(CLAVE) || '[]')
    cola = Array.isArray(x) ? x : []
  } catch {
    cola = []
  }
  return cola
}
function guardarCola(c: EnCola[]) {
  cola = c.slice(-TOPE_POR_CARGA)
  try {
    if (cola.length) localStorage.setItem(CLAVE, JSON.stringify(cola))
    else localStorage.removeItem(CLAVE)
  } catch {
    /* sin almacenamiento: queda en memoria */
  }
}

export function anotarError(e: ErrorAnotado): void {
  try {
    if (typeof window === 'undefined' || anotados >= TOPE_POR_CARGA) return
    const texto = limpiarTexto(e.texto)
    if (!texto) return
    // El rechazo del servidor suele salir también como cartel: con el mismo texto, en el mismo rato, es UNO.
    const k = e.tipo === 'cartel' || e.tipo === 'rechazo' || e.tipo === 'caida' ? `${e.pantalla}|${texto}` : huellaDe({ ...e, texto })
    const ya = vistos.get(k)
    const t = Date.now()
    if (ya != null && t - ya < REPETIDO_MS) return
    vistos.set(k, t)
    anotados++
    guardarCola([...leerCola(), { ...e, texto, id: crypto.randomUUID(), ocurrio_en: new Date(t).toISOString() }])
    programar()
  } catch {
    /* anotar ⛔ puede romper la pantalla */
  }
}

function programar() {
  reloj ??= setTimeout(() => {
    reloj = null
    void enviarErrores()
  }, ESPERA_MS)
}

/** Manda lo que haya en la cola. Lo que ⛔ entró por falta de conexión queda para la próxima. */
export async function enviarErrores(): Promise<void> {
  if (enviando || typeof window === 'undefined') return
  const tanda = leerCola().slice(0, MAX_POR_ENVIO)
  if (!tanda.length) return
  enviando = true
  let sacar = false
  try {
    const r = await apiFetch('/api/datos?recurso=errores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recurso: 'errores', action: 'guardar', errores: tanda }) })
    // Un 400 ⛔ va a entrar nunca: se descarta para que ⛔ trabe a los de atrás.
    sacar = r.ok || r.status === 400
  } catch {
    /* sin conexión */
  } finally {
    enviando = false
  }
  if (!sacar) return
  const ids = new Set(tanda.map((x) => x.id))
  guardarCola(leerCola().filter((x) => !ids.has(x.id)))
  if (leerCola().length) programar()
}

let escuchando = false
/**
 * Los errores de programa (lo que deja la pantalla en blanco o un botón sin hacer nada) y lo que quedó sin mandar de la vez pasada.
 * Se engancha una sola vez y ⛔ se suelta: si la pantalla se rompe, quien lo habría soltado ya ⛔ está. `donde` dice si es de acá.
 */
export function escucharErrores(donde: () => Pick<ErrorAnotado, 'pantalla' | 'marca'> | null): void {
  if (escuchando || typeof window === 'undefined') return
  escuchando = true
  const rota = (x: unknown) => {
    const d = donde()
    const e = x as { name?: string; message?: string } | null
    // Un pedido cortado al cambiar de pantalla ⛔ es una falla.
    if (d && e?.name !== 'AbortError') anotarError({ ...d, tipo: 'rota', texto: e?.message || String(x) })
  }
  window.addEventListener('error', (ev) => { if (ev.error) rota(ev.error) })
  window.addEventListener('unhandledrejection', (ev) => rota(ev.reason))
  window.addEventListener('online', programar)
  programar()
}

/** Para los tests. */
export function olvidarErrores() {
  cola = null
  anotados = 0
  enviando = false
  if (reloj) clearTimeout(reloj)
  reloj = null
  vistos.clear()
}
