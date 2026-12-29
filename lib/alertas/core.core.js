/**
 * ALERTAS — la bandeja de administración del monitor (Bruno 28-nov y 30-nov-2026). Puro: lo usan el handler
 * (`api/_alertas.js`) y la pantalla (`components/alertas/`). JS plano porque lo importa el servidor.
 *
 * Una alerta es una fila GUARDADA de la tabla `alertas` (base de BDI, `sql/migrate-alertas.sql`), con una `clave`
 * estable por caso: si el problema vuelve, se reabre la MISMA. Estados: abierta · reabierta · resuelta · sin_aviso.
 *
 * 1ª alerta: **No encontrado** — el armado de la reposición marcó «No encontrada» una prenda que el sistema dice que
 * está en el Depósito. Bruno: «eso seria una alerta de administracion. mientras una revision este abierta, le aparece
 * una etiqueta de producto no encontrado».
 */

import { REF_AJUSTE_NO_ENCONTRADO } from '../erp/no-encontrado.core.js'

export const TIPOS = { 'no-encontrado': 'No encontrado' }
export const ESTADOS = { abierta: 'Abierta', reabierta: 'Reabierta', resuelta: 'Resuelta', sin_aviso: 'Sin aviso' }
export const COMO = { a_mano: 'A mano', se_corrigio: 'Se corrigió' }
/** Las que piden que alguien haga algo (y ponen la etiqueta en Reposiciones). */
export const VIVAS = ['abierta', 'reabierta']

/**
 * 🔑 Desde cuándo un armado abre alertas. Bruno todavía no dijo si se abren para los «No encontrados» de antes
 * (30-nov: los 6 que siguen fallando) ⇒ arranca con lo que se transfiera desde el 1-dic. Abrir los viejos = correr
 * esta fecha para atrás.
 */
export const DESDE_NO_ENCONTRADO = '2026-12-01T03:00:00.000Z'

export const claveNoEncontrado = (store, vid) => `no-encontrado:${store}:${vid}`

const historial = (a) => (Array.isArray(a?.historial) ? a.historial : [])

/**
 * 🆕 13-dic: la sesión de fotos también abre «No encontrado» (Bruno 12-dic: «lo no escaneado queda No encontrado y crea
 * Verificar stock · producto · lado en la Agenda de Administración»). Lo del DEPÓSITO comparte la clave de Reposición —es el
 * mismo producto que falta en el mismo lugar—; lo del LOCAL lleva `:local`, porque se busca en otro lado y lo cierra un ajuste
 * de otro depósito.
 */
export const claveNoEncontradoLado = (store, vid, lado) => (lado === 'local' ? `${claveNoEncontrado(store, vid)}:local` : claveNoEncontrado(store, vid))

/** El depósito del motor donde se busca (y donde el ajuste la cierra). */
export const depositoDeAlerta = (a) => (a?.datos?.lado === 'local' ? 'local' : a?.store === 'bdi' ? 'deposito_minorista' : 'deposito')

const BASE_DE_LINEA = { bdi: 'bdi', zattia: 'zattia', stunned: 'zattia' }
const dmy = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(String(iso || '')) ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : '')

/**
 * Lo que los «No encontrado» de las sesiones de fotos (`noEncontradosDe`, `lib/sesionfotos/pos.core.js`) le hacen a las
 * alertas. Idempotente como `alertasDeArmados`: cada solicitud cuenta una vez por producto (`datos.solicitudes`).
 * @param {any[]} noEncontrados `[{ solicitud, store (la línea), lado, vid, pid, sid, sku, name, size, cuando, persona }]`
 * @param {any[]} existentes @param {string} ahora ISO
 * @returns {any[]} las filas a guardar (upsert por `clave`)
 */
export function alertasDeSolicitudes(noEncontrados, existentes, ahora) {
  const porClave = new Map((existentes || []).map((a) => [a.clave, a]))
  const cambiadas = new Map()
  const orden = [...(noEncontrados || [])].filter((x) => x && x.vid && BASE_DE_LINEA[x.store]).sort((a, b) => String(a.cuando || '').localeCompare(String(b.cuando || '')))
  for (const x of orden) {
    const cuando = x.cuando || ahora
    if (String(cuando) < DESDE_NO_ENCONTRADO) continue
    const store = BASE_DE_LINEA[x.store]
    const clave = claveNoEncontradoLado(store, x.vid, x.lado)
    const previa = cambiadas.get(clave) || porClave.get(clave)
    const yaContadas = previa?.datos?.solicitudes || []
    if (yaContadas.includes(x.solicitud)) continue
    const dia = dmy(cuando)
    const datos = {
      ...(previa?.datos || {}),
      vid: x.vid, pid: x.pid, sid: x.sid, sku: x.sku || '', name: x.name, size: x.size,
      veces: (previa?.datos?.veces || 0) + 1,
      primera: previa?.datos?.primera || String(cuando).slice(0, 10),
      ultima: String(cuando).slice(0, 10),
      solicitudes: [...yaContadas, x.solicitud].slice(-50),
      persona: x.persona || null,
      fuente: 'fotos',
      lado: x.lado === 'local' ? 'local' : 'deposito',
    }
    const titulo = `${x.name}${x.size ? ` · ${x.size}` : ''}`
    const nota = `No encontrada en la sesión de fotos${dia ? ` del ${dia}` : ''}`
    if (!previa) {
      cambiadas.set(clave, { clave, tipo: 'no-encontrado', store, linea: x.store, titulo, datos, estado: 'abierta', abierta_en: cuando, actualizada_en: ahora, historial: [{ cuando, que: 'abierta', nota }] })
      continue
    }
    const reabre = previa.estado === 'resuelta'
    cambiadas.set(clave, {
      ...previa, titulo, datos, actualizada_en: ahora,
      ...(reabre ? { estado: 'reabierta', resuelta_en: null, resuelta_por: null, como: null } : {}),
      historial: [...historial(previa), { cuando, que: reabre ? 'reabierta' : 'otra vez', nota }],
    })
  }
  return [...cambiadas.values()]
}

/** La variante de un renglón: una funda para la pared de BDI lleva además su lugar en el `vid`, y la alerta es de la variante. */
const varianteDeRenglon = (l) => (l.exhib ? `${l.pid}_${l.sid}` : l.vid)

/**
 * Lo que los armados transferidos le hacen a las alertas «No encontrado». Idempotente: un armado ya contado
 * (`datos.armados`) ⛔ vuelve a sumar, así se puede correr en cada lectura.
 *
 * @param {{ id: string, store: string, linea: string, sentido: string, fecha: string, cerrado_en: string, pedido: any[], faltantes: Record<string, string>, escaneos?: Record<string, number>, persona?: string|null }[]} armados
 * @param {any[]} existentes las alertas «No encontrado» que ya hay (por clave)
 * @param {string} ahora ISO
 * @returns {any[]} las filas a guardar (upsert por `clave`): nuevas o cambiadas
 */
export function alertasDeArmados(armados, existentes, ahora) {
  const porClave = new Map((existentes || []).map((a) => [a.clave, a]))
  const cambiadas = new Map()
  const ordenados = [...(armados || [])].filter((a) => a && a.sentido === 'llevar').sort((a, b) => String(a.cerrado_en || a.fecha).localeCompare(String(b.cerrado_en || b.fecha)))
  for (const ar of ordenados) {
    // 🔑 Se ENCONTRÓ (Bruno 12-dic-2026: «una vez encontrado el producto, desaparece de productos no encontrados»): una
    // preparación POSTERIOR que la escanea completa cierra la alerta viva. «Posterior» a la última vez que no se encontró
    // (`vivaDesde`): así correrlo de nuevo sobre los mismos armados no cierra una que se reabrió después.
    for (const l of ar.pedido || []) {
      if ((ar.escaneos?.[l.vid] || 0) < l.cant || !(l.cant > 0)) continue
      const clave = claveNoEncontrado(ar.store, varianteDeRenglon(l))
      const previa = cambiadas.get(clave) || porClave.get(clave)
      if (!previa || !VIVAS.includes(previa.estado)) continue
      const cuando = ar.cerrado_en || ahora
      if (String(cuando) <= vivaDesde(previa)) continue
      const nota = `Se encontró en la preparación del ${ar.fecha}`
      cambiadas.set(clave, { ...previa, estado: 'resuelta', como: 'se_corrigio', resuelta_en: cuando, resuelta_por: ar.persona || null, nota, actualizada_en: ahora, historial: [...historial(previa), { cuando, que: 'resuelta', quien: ar.persona || null, nota }] })
    }
    for (const [vid, motivo] of Object.entries(ar.faltantes || {})) {
      if (motivo !== 'no-estaba') continue
      const l = (ar.pedido || []).find((x) => x.vid === vid)
      if (!l) continue
      const clave = claveNoEncontrado(ar.store, varianteDeRenglon(l))
      const previa = cambiadas.get(clave) || porClave.get(clave)
      const yaContados = previa?.datos?.armados || []
      if (yaContados.includes(ar.id)) continue
      const cuando = ar.cerrado_en || ahora
      const datos = {
        vid: varianteDeRenglon(l), pid: l.pid, sid: l.sid, sku: l.sku || '', name: l.name, size: l.size,
        veces: (previa?.datos?.veces || 0) + 1,
        primera: previa?.datos?.primera || ar.fecha,
        ultima: ar.fecha,
        armados: [...yaContados, ar.id].slice(-50),
        persona: ar.persona || null,
      }
      const titulo = `${l.name}${l.size ? ` · ${l.size}` : ''}`
      if (!previa) {
        cambiadas.set(clave, { clave, tipo: 'no-encontrado', store: ar.store, linea: ar.linea, titulo, datos, estado: 'abierta', abierta_en: cuando, actualizada_en: ahora, historial: [{ cuando, que: 'abierta', nota: `No encontrada en el armado del ${ar.fecha}` }] })
        continue
      }
      // Volvió: la resuelta se REABRE (la misma fila). La «Sin aviso» suma la vez pero ⛔ avisa.
      const reabre = previa.estado === 'resuelta'
      cambiadas.set(clave, {
        ...previa,
        titulo,
        datos,
        actualizada_en: ahora,
        ...(reabre ? { estado: 'reabierta', resuelta_en: null, resuelta_por: null, como: null } : {}),
        historial: [...historial(previa), { cuando, que: reabre ? 'reabierta' : 'otra vez', nota: `No encontrada en el armado del ${ar.fecha}` }],
      })
    }
  }
  return [...cambiadas.values()]
}

/**
 * Lo que hace una persona con una alerta: `resolver` (A mano, con nota opcional), `no-avisar` o `volver-a-avisar`.
 * @returns {{ cambios: any } | { error: string }}
 */
export function accionSobre(alerta, accion, { quien, nota, ahora }) {
  const n = typeof nota === 'string' && nota.trim() ? nota.trim().slice(0, 500) : null
  const h = (que) => [...historial(alerta), { cuando: ahora, que, quien, ...(n ? { nota: n } : {}) }]
  if (accion === 'resolver') {
    if (!VIVAS.includes(alerta.estado)) return { error: 'Esta alerta no está abierta.' }
    return { cambios: { estado: 'resuelta', como: 'a_mano', resuelta_en: ahora, resuelta_por: quien, nota: n, actualizada_en: ahora, historial: h('resuelta') } }
  }
  if (accion === 'no-avisar') {
    if (alerta.estado === 'sin_aviso') return { error: 'Ya está sin aviso.' }
    return { cambios: { estado: 'sin_aviso', actualizada_en: ahora, historial: h('sin aviso') } }
  }
  if (accion === 'volver-a-avisar') {
    if (alerta.estado !== 'sin_aviso') return { error: 'Esta alerta ya avisa.' }
    return { cambios: { estado: 'abierta', actualizada_en: ahora, historial: h('vuelve a avisar') } }
  }
  return { error: 'Acción inválida.' }
}

/**
 * 🔑 La revisión se CIERRA SOLA con el ajuste de stock (Bruno 30-nov: «sí, se cierra sola con el ajuste»): un ajuste
 * APLICADO de esa prenda en el Depósito, posterior a la última vez que no se encontró. ⛔ cierran `canje` ni `consumible`:
 * los hace un flujo operativo (nacen aplicados), no alguien que fue a revisar.
 *
 * 🆕 17-dic: también cierra el ajuste que la DEJÓ EN 0 ahí (`dejo_en_cero`, `SQL_AJUSTE_QUE_DEJO_EN_CERO`), aunque sea
 * ANTERIOR: el 10-dic se ajustó con la preparación todavía abierta, y esas alertas ⛔ se cerraban nunca (con stock 0 ninguna
 * preparación las vuelve a pedir). 🔴 Siempre tiene que haber un AJUSTE (Bruno 17-dic: «si el no encontrado viene de pedido,
 * pide ajuste de stock»): un 0 que dejó un pedido, una venta o una transferencia ⛔ cierra nada.
 */
export const SQL_AJUSTE_QUE_DEJO_EN_CERO = `
  with ultimo as (
    select distinct on (product_id, size_id, deposito) product_id, size_id, deposito, tipo, clave,
           sum(cantidad) over (partition by product_id, size_id, deposito) as saldo
      from stock_movimiento
     where (product_id, size_id) in (select * from unnest($1::bigint[], $2::bigint[]))
     order by product_id, size_id, deposito, ocurrido_en desc, id desc)
  select a.numero, a.motivo, a.resuelto_en, a.resuelto_por, u.deposito, a.ref, u.product_id, u.size_id, true as dejo_en_cero
    from ultimo u join stock_ajuste a on a.id::text = split_part(u.clave, ':', 1)
   where u.tipo = 'ajuste' and u.saldo <= 0 and a.estado = 'aplicado'`

export const NO_CIERRAN = ['canje', 'consumible']

/** Desde cuándo está viva: la última vez que se abrió, se reabrió o no se encontró otra vez. */
export function vivaDesde(alerta) {
  const marcas = historial(alerta).filter((h) => ['abierta', 'reabierta', 'otra vez'].includes(h.que)).map((h) => String(h.cuando || ''))
  return [String(alerta?.abierta_en || ''), ...marcas].sort().pop() || ''
}

/**
 * Las alertas «No encontrado» vivas que un ajuste ya resolvió.
 * @param {any[]} alertas
 * @param {{ store: string, product_id: string|number, size_id: string|number, numero: number, motivo: string, resuelto_en: string, resuelto_por: string|null, deposito?: string, ref?: string|null, dejo_en_cero?: boolean }[]} ajustes
 * @param {string} ahora ISO
 * @returns {{ id: string, estado: string, cambios: any }[]}
 */
export function cierresPorAjuste(alertas, ajustes, ahora) {
  const out = []
  for (const a of alertas || []) {
    if ((a.tipo !== 'no-encontrado' && a.tipo !== 'alerta-stock') || !VIVAS.includes(a.estado)) continue
    const desde = vivaDesde(a)
    const deStock = a.tipo === 'alerta-stock'
    const aj = (ajustes || [])
      .filter((x) => x.store === a.store && String(x.product_id) === String(a.datos?.pid) && String(x.size_id) === String(a.datos?.sid))
      // Lo que no se encontró en el Local lo cierra un ajuste en el Local (las de antes ⛔ traen `deposito`: eran del Depósito).
      // 🆕 13-dic, «Alerta de stock»: la cierra un ajuste en CUALQUIER ubicación (Bruno: mira todas), ⛔ el del propio cambio.
      .filter((x) => (deStock ? !String(x.ref || '').startsWith('cambio-sin-stock:') : !x.deposito || x.deposito === depositoDeAlerta(a)))
      // 29-dic: el automático de un pedido («Producto no encontrado») ⛔ es alguien que contó: «Verificar stock» sigue abierta.
      .filter((x) => !String(x.ref || '').startsWith(REF_AJUSTE_NO_ENCONTRADO))
      .filter((x) => !NO_CIERRAN.includes(x.motivo) && ((x.dejo_en_cero && !deStock) || new Date(x.resuelto_en).toISOString() > desde))
      .sort((x, y) => String(x.resuelto_en).localeCompare(String(y.resuelto_en)))[0]
    if (!aj) continue
    // Un ajuste anterior a la alerta (el que la dejó en 0) la cierra con la fecha de la alerta: ⛔ puede cerrarse antes de abrirse.
    const cuando = [new Date(aj.resuelto_en).toISOString(), desde].sort()[1]
    const nota = `Ajuste de stock N° ${aj.numero}`
    out.push({
      id: a.id,
      estado: a.estado,
      cambios: { estado: 'resuelta', como: 'se_corrigio', resuelta_en: cuando, resuelta_por: aj.resuelto_por || null, nota, actualizada_en: ahora, historial: [...historial(a), { cuando, que: 'resuelta', quien: aj.resuelto_por || null, nota }] },
    })
  }
  return out
}

/** Los productos con una revisión abierta, para la etiqueta «No encontrado» de Reposiciones: vid → alerta. */
export function noEncontradosVivos(alertas, linea) {
  const out = {}
  for (const a of alertas || []) {
    if (a.tipo !== 'no-encontrado' || !VIVAS.includes(a.estado)) continue
    if (linea && a.linea !== linea) continue
    // La etiqueta es de Reposición, que saca del Depósito: lo que faltó en el Local (sesión de fotos) ⛔ la pone.
    if (a.datos?.lado === 'local') continue
    out[a.datos?.vid] = { veces: a.datos?.veces || 1, desde: a.datos?.primera || null }
  }
  return out
}
