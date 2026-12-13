/**
 * «No encontrado» → una TAREA en la Agenda de Administración (Bruno 12-dic-2026: «los productos no encontrados tienen
 * que generar una tarea en agenda de administracion para verificar si realmente no esta el producto en stock, y si es
 * asi, generar el ajuste del stock»). Tablero 2271 › CODIGO, ítem 997.
 *
 * Puro: lo llama `api/_alertas.js` en cada sincronización (al abrir Reposición, el contador del menú de un admin y el
 * reloj de las 16 h). Es una CONCILIACIÓN, no un disparo: compara las alertas vivas con las tareas que ya hay, así correrlo
 * dos veces ⛔ duplica nada, y una alerta que se cierra (por un ajuste en el Depósito o porque una preparación posterior
 * la encontró) APAGA su tarea: «Un ítem apagado no arrastra» (`lib/agenda/index.ts`).
 *
 * 🔑 Una tarea por cada VEZ que la alerta se abre o se reabre (`vivaDesde`): si se reabre, la tarea vieja se apaga y
 * nace una nueva con la fecha de hoy. Si alguien la tilda y la alerta sigue viva, ⛔ se vuelve a crear: tildarla es
 * «ya lo busqué».
 */

import { VIVAS, vivaDesde } from './core.core.js'

/** El campo de `agenda_items.datos` donde vive el vínculo con la alerta. */
export const CAMPO_NO_ENCONTRADO = 'noEncontrado'

/** A quién le llega: por ROL, como la pregunta de Ingresos (`lib/agenda/pregunta-ingreso.core.js`). */
export const DESTINO_NO_ENCONTRADO = { tipo: 'roles', roles: ['administracion'] }

const LINEA = { zattia: 'Zattia', stunned: 'Stunned', bdi: 'BDI' }

/** `2026-12-12` → `12/12`. */
const dm = (f) => (/^\d{4}-\d{2}-\d{2}/.test(String(f || '')) ? `${String(f).slice(8, 10)}/${String(f).slice(5, 7)}` : '')

/** La fila de `agenda_items` (sin `id`) para una alerta viva. `hoy` = fecha de Argentina, ISO corto. */
export function tareaDe(alerta, hoy) {
  const d = alerta.datos || {}
  const linea = LINEA[alerta.linea] || LINEA[alerta.store] || ''
  if (alerta.tipo === 'alerta-stock') return tareaDeStock(alerta, d, linea, hoy)
  const cuando = dm(d.ultima)
  const quien = d.persona ? ` (${d.persona})` : ''
  // 🆕 13-dic: también la abre la sesión de fotos, y ahí el lado puede ser el Local («Verificar stock · producto · lado»).
  const lugar = d.lado === 'local' ? 'Local' : 'Depósito'
  const deFotos = d.fuente === 'fotos'
  return {
    clase: 'pendiente',
    titulo: `Verificar stock: ${alerta.titulo}${linea ? ` · ${linea}` : ''}${deFotos ? ` · ${lugar}` : ''}`,
    cuerpo:
      `No se encontró en la preparación de ${deFotos ? 'la sesión de fotos' : 'la reposición'}${cuando ? ` del ${cuando}` : ''}${quien}${d.sku ? `. SKU ${d.sku}` : ''}.\n\n`
      + `Buscalo en el ${lugar}. Si no está, hacé el ajuste de stock en el ${lugar}: el ajuste cierra la alerta y esta tarea. `
      + 'Si está, tildá esta tarea.',
    regla: { tipo: 'unica', fecha: hoy },
    destino: DESTINO_NO_ENCONTRADO,
    // Vacío = todas las marcas: Administración la ve esté parada en Zattia o en BDI.
    marcas: [],
    manual_id: null,
    activo: true,
    autor: 'Reposición',
    datos: { arrastra: true, [CAMPO_NO_ENCONTRADO]: { clave: alerta.clave, desde: vivaDesde(alerta) } },
  }
}

/** Los nombres de las ubicaciones, para el texto de la tarea (los del motor: `NOMBRE_DEPOSITO`). */
const UBICACION = { deposito_minorista: 'Depósito minorista', deposito_mayorista: 'Depósito mayorista', deposito: 'Depósito', local: 'Local', evento: 'Evento' }

/**
 * 🆕 13-dic: la «Alerta de stock» del cambio de productos (`stock-cambio.core.js`). Bruno: «por atras esa alerta le llega a lorena»
 * ⇒ «Igual que No encontrado»: la misma tarea de Administración, con lo que quedó en cada ubicación.
 */
function tareaDeStock(alerta, d, linea, hoy) {
  const quedan = Object.entries(d.quedan || {}).map(([k, n]) => `${UBICACION[k] || k} ${n}`).join(' · ')
  return {
    clase: 'pendiente',
    titulo: `Verificar stock: ${alerta.titulo}${linea ? ` · ${linea}` : ''}`,
    cuerpo:
      `Faltó en el cambio${d.pedido ? ` del pedido ${d.pedido}` : ''}${d.persona ? ` (${d.persona})` : ''}${d.sku ? `. SKU ${d.sku}` : ''}.\n\n`
      + `El sistema todavía tiene: ${quedan}.\n\n`
      + 'Buscalo. Si no está, hacé el ajuste de stock: el ajuste cierra la alerta y esta tarea. Si está, tildá esta tarea.',
    regla: { tipo: 'unica', fecha: hoy },
    destino: DESTINO_NO_ENCONTRADO,
    marcas: [],
    manual_id: null,
    activo: true,
    autor: 'Cambio de producto',
    datos: { arrastra: true, [CAMPO_NO_ENCONTRADO]: { clave: alerta.clave, desde: vivaDesde(alerta) } },
  }
}

/**
 * Qué hacer en la Agenda. `alertas` = las «No encontrado» (vivas o no); `items` = las filas de `agenda_items` con
 * `datos.noEncontrado` (activas o no).
 *
 * @returns {{ crear: any[], apagar: string[] }}
 */
export function conciliarTareas(alertas, items, hoy) {
  const vivas = (alertas || []).filter((a) => a && (a.tipo === 'no-encontrado' || a.tipo === 'alerta-stock') && VIVAS.includes(a.estado))
  const clave = (c, d) => `${c}|${d}`
  const vigentes = new Set(vivas.map((a) => clave(a.clave, vivaDesde(a))))
  const yaTienen = new Set()
  const apagar = []
  for (const it of items || []) {
    const v = it?.datos?.[CAMPO_NO_ENCONTRADO]
    if (!v) continue
    const k = clave(v.clave, v.desde)
    // ⛔ Se vuelve a crear la que existe aunque esté apagada o tildada: apagarla o borrarla es una decisión.
    yaTienen.add(k)
    if (it.activo && !vigentes.has(k)) apagar.push(it.id)
  }
  const crear = vivas.filter((a) => !yaTienen.has(clave(a.clave, vivaDesde(a)))).map((a) => tareaDe(a, hoy))
  return { crear, apagar }
}
