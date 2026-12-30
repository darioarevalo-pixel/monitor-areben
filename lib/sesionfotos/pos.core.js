/**
 * Sesión de fotos con la forma del POS (Bruno, 12-dic-2026): lo que comparten la pantalla y el servidor. Puro y `.js` plano
 * porque lo importa `api/_salida-documento.js`. Las reglas de la pantalla (escaneo, botones, quién ve qué) están en `pos.ts`.
 *
 * El ciclo: cada LADO (Depósito / Local) prepara lo suyo y «Cierra la preparación»: sale SU salida en Areben Gestión, sólo con
 * lo escaneado; lo que no se escaneó queda «No encontrado». Si después se agregan productos a un lado cerrado, se reabre y la
 * próxima vez que cierra sale una SEGUNDA salida (otra «tanda»), sólo con lo nuevo. Lo que vuelve se recibe en el Destino que
 * se elige (Administración) o en el Local (el Local), y entra al stock de ahí.
 *
 * Lo que se guarda en la solicitud (todo opcional: las de antes del 13-dic ⛔ lo tienen y se leen igual, ver `ladoDe`):
 *   · `lados[origen] = { cerrada, por, ts, salidas: [{ tanda, por, ts, items: { vid: n }, docs: [{ linea, numero, ref }] }] }`
 *     `items` es TODO lo que salió en esa tanda (también lo sin código, que ⛔ va al ERP); `docs` son las salidas del ERP
 *     (una por línea: una solicitud de Zattia puede llevar productos de Stunned, y cada línea numera sus salidas).
 *   · `noEncontrado[vid]` = unidades que no se encontraron al cerrar.
 *   · `devuelto[vid]` (el de siempre) = unidades recibidas; `destinos[vid]` = a dónde entró cada una, en orden.
 */

import { DEPOSITO_DE, refSalida } from '../erp/salida-solicitud.core.js'

export { refSalida }

export const ORIGENES = ['deposito', 'local']

const num = (x) => Number(x) || 0

/**
 * El lado de una solicitud, normalizado. Una de antes del 13-dic ⛔ tiene `lados`: si tiene la venta / salida de ese origen
 * (`ventas[o]`), es un lado cerrado con UNA tanda que se llevó todo lo preparado (`min(verif, qty)`, lo mismo que vendía).
 * @returns {{ cerrada: boolean, por?: string, ts?: number, salidas: Array<{ tanda: number, por?: string, ts?: number, items: Record<string, number>, docs: Array<{ linea: string, numero?: number, ref: string }>, gn?: string|number }> }}
 */
export function ladoDe(s, o) {
  const l = s && s.lados && s.lados[o]
  if (l) return { cerrada: !!l.cerrada, por: l.por, ts: l.ts, salidas: Array.isArray(l.salidas) ? l.salidas : [] }
  const v = s && s.ventas && s.ventas[o]
  if (!v) return { cerrada: false, salidas: [] }
  const items = {}
  for (const it of (s && s.items) || []) {
    if (!it || it.origen !== o) continue
    const c = Math.min(num((s.verif || {})[it.vid]), num(it.qty))
    if (c > 0) items[it.vid] = c
  }
  const linea = v.erp ? v.linea || 'stunned' : null
  const dep = linea && DEPOSITO_DE[linea] ? DEPOSITO_DE[linea][o] : null
  const docs = v.erp && dep ? [{ linea, numero: Number(String(v.erp).replace(/\D/g, '')) || undefined, ref: refSalida(s.id, dep, 1) }] : []
  return { cerrada: true, salidas: [{ tanda: 1, items, docs, ...(v.erp ? {} : { gn: v.id }) }] }
}

/** Los orígenes que tienen productos en la solicitud. */
export function ladosConItems(s) {
  return ORIGENES.filter((o) => ((s && s.items) || []).some((i) => i && i.origen === o))
}

/** Cuánto de este producto SALIÓ (en todas las tandas de su lado). */
export function enSalida(s, it) {
  if (!it) return 0
  return ladoDe(s, it.origen).salidas.reduce((a, t) => a + num((t.items || {})[it.vid]), 0)
}

/** Lo que falta recibir de un producto: salió y ⛔ volvió. */
export function faltaRecibir(s, it) {
  return Math.max(0, enSalida(s, it) - num((s.devuelto || {})[it.vid]))
}

/** Unidades que faltan recibir (de los lados `vis`, o de todos). */
export function porRecibir(s, vis) {
  return (s.items || []).filter((i) => !vis || vis.includes(i.origen)).reduce((a, i) => a + faltaRecibir(s, i), 0)
}

/**
 * El estado de la solicitud, para Marketing y Administración. Las de antes: `devuelta` (volvió todo) es Cerrada, y `cargada`
 * (con salida) es Preparada si salieron todos los lados.
 * @returns {'pendiente' | 'preparada' | 'cerrada'}
 */
export function estadoPos(s) {
  if (s.estado === 'cerrada' || s.estado === 'devuelta') return 'cerrada'
  const lados = ladosConItems(s)
  if (!lados.length || !lados.every((o) => ladoDe(s, o).cerrada)) return 'pendiente'
  // Cerraron todos: si no hay nada por recibir (volvió todo, o no salió nada), se cerró sola.
  return porRecibir(s) > 0 ? 'preparada' : 'cerrada'
}

/**
 * A dónde entró la unidad `u` (0, 1, 2…) recibida de un producto. Sin destino anotado (lo de antes, o lo que se recibió sin
 * elegir), entra a donde salió: es lo que hacía siempre.
 */
export function destinoDe(s, it, u) {
  const d = ((s.destinos || {})[it.vid] || [])[u]
  return ORIGENES.includes(d) ? d : it.origen
}

/**
 * 🔑 Lo que hay que anotar como DEVUELTO en cada salida del ERP de la solicitud: `[{ linea, ref, devolver(renglonesDoc) }]`.
 *
 * Lo recibido de un producto se reparte entre sus tandas EN ORDEN (la 1ª se llena primero) y cada unidad lleva su destino: la
 * unidad `u` del producto es la de la tanda que la contiene. Así el reparto ⛔ depende de cuándo se guardó, y correrlo dos
 * veces ⛔ anota dos veces: el motor ya sabe cuántas tiene devueltas cada renglón (`r.devuelta`) y sólo se manda lo que sigue.
 * `devolver(renglonesDoc)` devuelve `[{ n, cantidad, deposito }]` (puede repetir `n` con dos destinos).
 */
export function devolucionesErpDe(s) {
  if (!s || !s.id) return []
  const out = []
  const items = s.items || []
  for (const o of ORIGENES) {
    const { salidas } = ladoDe(s, o)
    let previo = {}
    for (const t of salidas) {
      const desde = previo
      const enTanda = t.items || {}
      for (const doc of t.docs || []) {
        const deps = DEPOSITO_DE[doc.linea]
        if (!deps || !deps[o] || !doc.ref) continue
        out.push({
          origen: o,
          linea: doc.linea,
          ref: doc.ref,
          devolver: (renglonesDoc) => {
            const entradas = []
            for (const r of renglonesDoc || []) {
              const it = items.find((i) => i && i.origen === o && String(i.pid) === String(r.product_id) && String(i.sid) === String(r.size_id))
              if (!it) continue
              const offset = num(desde[it.vid])
              const recibidas = Math.min(num((s.devuelto || {})[it.vid]), enSalida(s, it))
              // Las unidades de ESTA tanda que ya volvieron, topeadas a lo que salió en el renglón.
              const deTanda = Math.max(0, Math.min(recibidas - offset, num(enTanda[it.vid]), num(r.cantidad)))
              const yaAnotadas = num(r.devuelta) + num(r.consumida) + num(r.danada) + num(r.perdida)
              const porDep = new Map()
              for (let u = yaAnotadas; u < deTanda; u++) {
                const dep = deps[destinoDe(s, it, offset + u)]
                porDep.set(dep, (porDep.get(dep) || 0) + 1)
              }
              for (const [deposito, cantidad] of porDep) entradas.push({ n: r.n, cantidad, deposito })
            }
            return entradas
          },
        })
      }
      previo = { ...desde }
      for (const [vid, c] of Object.entries(enTanda)) previo[vid] = num(previo[vid]) + num(c)
    }
  }
  return out
}

/** ¿Con lo anotado + lo que se va a anotar, volvió todo lo de esta salida del ERP? Suma las entradas repetidas por renglón. */
export function salidaCompleta(renglonesDoc, entradas) {
  const extra = new Map()
  for (const e of entradas || []) extra.set(e.n, (extra.get(e.n) || 0) + num(e.cantidad))
  return (renglonesDoc || []).length > 0 && renglonesDoc.every((r) => num(r.devuelta) + (extra.get(r.n) || 0) + num(r.consumida) + num(r.danada) + num(r.perdida) === num(r.cantidad))
}

/**
 * Los «No encontrado» de las solicitudes, para las alertas (y con ellas la tarea «Verificar stock» de la Agenda de
 * Administración, `lib/alertas/agenda-no-encontrado.core.js`). Uno por producto que se marcó al cerrar la preparación de su
 * lado: `[{ solicitud, store, lado, vid, pid, sid, sku, name, size, cuando, persona, cant }]`. Sólo los de productos con
 * variante (lo sin código ⛔ tiene stock que verificar).
 */
export function noEncontradosDe(solicitudes, store) {
  const out = []
  for (const s of solicitudes || []) {
    if (!s || !s.id) continue
    for (const it of s.items || []) {
      const cant = num((s.noEncontrado || {})[it.vid])
      if (!it || cant <= 0 || !it.pid || !it.sid || it.manual || it.nuevo) continue
      const l = ladoDe(s, it.origen)
      out.push({
        solicitud: String(s.id), store, lado: it.origen, vid: it.vid, pid: it.pid, sid: it.sid, sku: it.sku || '',
        name: it.nombre || '', size: it.variante || '', cant, cuando: l.ts ? new Date(l.ts).toISOString() : null, persona: l.por || null,
      })
    }
  }
  return out
}
