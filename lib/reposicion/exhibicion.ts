/**
 * El grupo **Exhibición** de la Reposición de BDI (Bruno, 23-dic-2026; maqueta aprobada por Darío:
 * https://claude.ai/artifact/At5PiVonU5wBjcN8T5ZgCg): las fundas que van a la pared del local, un renglón por lugar. Puro.
 *
 * Salen de tres lados, en este orden: lo que mandó la pantalla Exhibición (`cambios`), lo cargado acá que ya se envió a preparar y
 * todavía ⛔ se empezó (`enviadas`), y lo cargado ahora (`nuevas`). Todas se nombran por su `ref`, el id de su cambio.
 */
import { indiceDe, porRecorrido, sirve } from '@/lib/exhibicion-bdi/reglas.core.js'
import type { CambioEnReposicion, LineaPedido } from './armado'
import { tipoBdi } from './tipo-bdi.core.js'
import type { RepoItem } from './tipos'

export type LineaExhib = LineaPedido & { exhib: NonNullable<LineaPedido['exhib']> }
export const esExhib = (l: LineaPedido): l is LineaExhib => !!l.exhib
export const esLugar = (l: string) => indiceDe(l) >= 0

const linea = (it: Pick<RepoItem, 'pid' | 'sid' | 'name' | 'size'> & { sku?: string | null; barcode?: string | null; ubic?: string }, ref: string, lugar: string): LineaExhib => ({
  vid: `${it.pid}_${it.sid}_${ref}`, pid: it.pid, sid: it.sid, sku: it.sku || '', barcode: it.barcode || '', name: it.name, size: it.size, cant: 1, exhibir: false,
  ...(it.ubic ? { ubic: it.ubic } : {}), exhib: { ref, lugar, etiqueta: '' },
})

/** Una funda recién elegida en el buscador: sin lugar todavía. */
export const lineaNuevaExhib = (it: RepoItem, ref: string): LineaExhib => linea(it, ref, '')

/** Lo que muestra el grupo. `lugares`: lo escrito en la pantalla (por `ref`); `sacadas`: las que se sacaron de lo ya enviado. */
export function lineasDelGrupo({ cambios, enviadas, nuevas, lugares, sacadas, ubicDe }: {
  cambios: CambioEnReposicion[]; enviadas: LineaPedido[]; nuevas: LineaExhib[]; lugares: Record<string, string>; sacadas: string[]; ubicDe: Record<string, string>
}): LineaExhib[] {
  const yaEnviada = new Map(enviadas.filter(esExhib).map((l) => [l.exhib.ref, l]))
  const deCambios = cambios.map((c) => linea({ ...c, ubic: ubicDe[`${c.pid}_${c.sid}`] }, c.id, yaEnviada.get(c.id)?.exhib.lugar || c.lugar))
  const vistas = new Set(cambios.map((c) => c.id))
  // Una sacada que Exhibición volvió a mandar está en `cambios`: esa sí se ve.
  return [...deCambios, ...[...yaEnviada.values(), ...nuevas].filter((l) => !vistas.has(l.exhib.ref) && !sacadas.includes(l.exhib.ref))]
    .map((l) => ({ ...l, exhib: { ref: l.exhib.ref, lugar: lugares[l.exhib.ref] ?? l.exhib.lugar, etiqueta: '' } }))
}

/** En el recorrido de la pared (Bruno: «de abajo a arriba, de izquierda a derecha»); las que ⛔ tienen lugar, al final. */
export const enRecorridoDePared = (ls: LineaExhib[]): LineaExhib[] => [
  ...ls.filter((l) => esLugar(l.exhib.lugar)).sort((a, b) => porRecorrido(a.exhib, b.exhib)),
  ...ls.filter((l) => !esLugar(l.exhib.lugar)),
]

/** Por qué ⛔ se puede enviar a preparar (`null` = se puede). Sin lugar SÍ se envía: lo pone el Depósito. */
export function lugarMal(ls: LineaExhib[]): string | null {
  const con = ls.map((l) => l.exhib.lugar).filter(Boolean)
  const no = con.find((l) => !esLugar(l))
  if (no) return `El lugar ${no} no existe.`
  const dos = con.find((l, i) => con.indexOf(l) < i)
  return dos ? `El lugar ${dos} está en dos fundas.` : null
}

/** El buscador: las fundas de 17 y 18 Pro Max con stock en Depósito, por producto. `usadas`: cuántas de cada variante ya están en el grupo. */
export function buscarFundas(inv: RepoItem[], q: string, usadas: Record<string, number>, tope = 20): { pid: string; name: string; sku: string; celulares: { it: RepoItem; hay: number }[] }[] {
  const palabras = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (q.trim().length < 2) return []
  const out = new Map<string, { pid: string; name: string; sku: string; celulares: { it: RepoItem; hay: number }[] }>()
  for (const it of inv) {
    const hay = it.deposito - (usadas[it.vid] || 0)
    if (hay < 1 || !sirve(it.size) || tipoBdi(it) !== 'funda') continue
    const texto = `${it.name} ${it.sku}`.toLowerCase()
    if (!palabras.every((p) => texto.includes(p))) continue
    const x = out.get(it.pid) ?? { pid: it.pid, name: it.name, sku: it.sku, celulares: [] }
    x.celulares.push({ it, hay })
    out.set(it.pid, x)
  }
  // 18 Pro Max primero, como en la pared.
  for (const x of out.values()) x.celulares.sort((a, b) => b.it.size.localeCompare(a.it.size, 'es', { numeric: true }))
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, 'es')).slice(0, tope)
}
