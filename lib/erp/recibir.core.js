/**
 * RECIBIR ESCANEANDO (Bruno 21-dic «al momento de recibir, escanear la prenda»; maqueta v6 aprobada el 23-dic): las reglas de la ventana única que
 * usan la devolución, el cambio con envío, el redespacho y la incidencia cargada a mano. Sin base ni React. Lo que vale lo vuelve a mirar el motor
 * (`motor/posventa/recepcion.core.mjs`).
 *   · Una fila por UNIDAD: el mismo producto dos veces se escanea dos veces, y una puede venir con falla.
 *   · Escaneado entra «Para vender» y se cambia a mano; en un caso de falla ⛔ hay valor puesto: se elige.
 *   · Lo que ⛔ se escaneó sigue «A recibir».
 */
import { codigoNormal, escanear } from './desarme.core.js'
import { AVISO_ESCANEO } from './pedidos-cancelados.core.js'

export const LLEGO_A = { local: 'Local', deposito: 'Depósito' }
/** «Usado o dañado» sólo en la devolución: con eso quien recibe decide qué se hace (regla del 21-dic). */
export const ESTADO_RECIBIDO = { vender: 'Para vender', usado: 'Usado o dañado', falla: 'Con falla' }
export const estadosDe = (origen) => (origen === 'devolucion' ? ['vender', 'usado', 'falla'] : ['vender', 'falla'])

/**
 * Las unidades que faltan, una fila cada una.
 * @param {Array<{ n: number, nombre: string, quedan: number, codigos?: string[], online?: boolean }> | undefined | null} productos
 * @returns {Array<{ id: string, n: number, nombre: string, online: boolean, cantidad: number, codigos: string[] }>}
 */
export const unidadesDe = (productos) => (productos ?? []).flatMap((p) => Array.from({ length: Math.max(0, p.quedan) }, (_, k) => ({ id: `${p.n}:${k}`, n: p.n, nombre: p.nombre, online: !!p.online, cantidad: 1, codigos: (p.codigos ?? []).map(codigoNormal).filter(Boolean) })))

/** Un escaneo. `estados`: `{ [id]: 'vender' | 'usado' | 'falla' | '' }` (la llave = ya escaneado). Devuelve los estados nuevos y el aviso. */
export function escaneo(unidades, estados, codigo, conFalla) {
  if (!codigoNormal(codigo)) return { estados, aviso: null }
  const r = escanear(unidades, Object.fromEntries(Object.keys(estados).map((id) => [id, 1])), codigo)
  if (r.resultado !== 'ok') return { estados, aviso: AVISO_ESCANEO[r.resultado] }
  return { estados: { ...estados, [r.id]: conFalla ? '' : 'vender' }, aviso: null }
}

const cuantos = (estados, k) => Object.values(estados).filter((x) => x === k).length
export const contar = (estados) => ({ escaneados: Object.keys(estados).length, vender: cuantos(estados, 'vender'), usado: cuantos(estados, 'usado'), falla: cuantos(estados, 'falla') })

/** Lo que pide la devolución de más: qué tiene (si algo ⛔ está para vender) y qué se hace (si algo está usado y nada con falla). */
export function pideDeMas(origen, estados) {
  const c = contar(estados)
  return origen !== 'devolucion' ? { nota: false, decision: false } : { nota: c.usado + c.falla > 0, decision: c.usado > 0 && !c.falla }
}

/**
 * ¿Se puede tocar «Recibir»? `yaConFalla`: en una recepción anterior de este caso ya apareció el de la falla.
 * @param {{ origen: string, unidades: any[], estados: Record<string, string>, donde: string | null, conFalla?: boolean, yaConFalla?: boolean, decision?: string | null, monto?: number | null, nota?: string, pagado?: number | null }} x
 */
export function sePuedeRecibir({ origen, unidades, estados, donde, conFalla = false, yaConFalla = false, decision = null, monto = null, nota = '', pagado = null }) {
  const c = contar(estados), mas = pideDeMas(origen, estados)
  if (!donde || !c.escaneados || Object.values(estados).some((x) => !x)) return false
  if (conFalla && !yaConFalla && c.escaneados === unidades.length && !c.falla) return false
  if (mas.nota && !String(nota).trim()) return false
  if (mas.decision && (!decision || (decision === 'parte' && !(Number(monto) > 0 && (pagado == null || Number(monto) < Number(pagado)))))) return false
  return true
}

/** Lo que se le manda al motor: un renglón por producto y estado. */
export function renglonesDe(unidades, estados) {
  const m = new Map()
  for (const u of unidades) {
    const estado = estados[u.id]
    if (!estado) continue
    const k = `${u.n}:${estado}`, r = m.get(k)
    if (r) r.cantidad++
    else m.set(k, { n: u.n, cantidad: 1, estado })
  }
  return [...m.values()]
}

/** Los nombres de lo que falta escanear, para la pregunta. */
export const sinEscanear = (unidades, estados) => unidades.filter((u) => !(u.id in estados)).map((u) => u.nombre)

/** «Pedido #7632: recibido en Local · 1 para vender · 1 con falla · 1 sigue en A recibir.» */
export function avisoRecibido({ titulo, donde, estados, quedan }) {
  const c = contar(estados)
  const partes = [`recibido en ${LLEGO_A[donde]}`, c.vender && `${c.vender} para vender`, c.usado && `${c.usado} ${c.usado === 1 ? 'usado o dañado' : 'usados o dañados'}`, c.falla && `${c.falla} con falla`,
    sigueEnRecibir(quedan)]
  return `${titulo}: ${partes.filter(Boolean).join(' · ')}.`
}

/** El historial: «CORPIÑO · M: Para vender · BOMBACHA · M: Con falla». `productos`, lo que anota el motor al recibir por renglones; sin eso, null. */
export function recibidoTexto(productos) {
  if (!productos?.length) return null
  const nombre = (p) => (p.cantidad > 1 ? `${p.nombre} × ${p.cantidad}` : p.nombre)
  if (new Set(productos.map((p) => p.estado)).size === 1) return productos.map(nombre).join(' · ')
  return productos.map((p) => `${nombre(p)}: ${ESTADO_RECIBIDO[p.estado] ?? p.estado}`).join(' · ')
}
/**
 * Lo que falta recibir de unas líneas, ya descontado lo recibido (`recepciones` del motor): para mostrar sólo lo que se espera.
 * @param {Array<{ n?: number, nombre: string, cantidad?: number }> | undefined | null} lineas
 * @param {Array<{ n: number, cantidad: number }> | undefined | null} recepciones
 * @returns {Array<{ n?: number, nombre: string, cantidad: number }>}
 */
export const pendientesDe = (lineas, recepciones) => (lineas ?? []).map((l) => ({ ...l, cantidad: (l.cantidad ?? 1) - (recepciones ?? []).filter((r) => Number(r.n) === Number(l.n)).reduce((s, r) => s + Number(r.cantidad), 0) })).filter((l) => l.cantidad > 0)
/** «1 sigue en A recibir», o null. */
export const sigueEnRecibir = (n) => (n > 0 ? `${n} ${n === 1 ? 'sigue' : 'siguen'} en A recibir` : null)
