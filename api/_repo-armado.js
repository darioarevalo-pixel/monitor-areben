// Reposición — el ARMADO con el lector y la transferencia en Gestión Nube (sql/migrate-repo-armado.sql).
//
//   GET  ?recurso=repo-armado&store=zattia&action=hoy&linea=zattia&sentido=llevar → el armado de hoy (o null)
//   GET  ?recurso=repo-armado&store=zattia&action=historial&linea=zattia&limit=60   → los últimos armados, del más nuevo
//   GET  ?recurso=repo-armado&store=zattia&action=para-preparar                      → los pedidos de las líneas de la base (12-dic-2026)
//   GET  ?recurso=repo-armado&store=bdi&action=exhibicion                             → las fundas que Exhibición mandó a preparar
//   GET  ?recurso=repo-armado&store=zattia&action=pide-local&linea=zattia              → lo que pidió el Local y los insumos que puede pedir
//   POST ?recurso=repo-armado  { action: 'abrir'|'guardar'|'cantidades'|'de-mas'|'cancelar'|'transferir'|'resolver', store, … }
//        'enviar' { id, linea, sentido, pedido }: Administración manda la lista a preparar (reemplaza al que no se empezó)
//                 `delLocal`: los ids de lo pedido por el Local que va con esa lista
//        'pide-local-pedir' { renglones }: SÓLO el Local · 'pide-local-sacar' { id }: el Local o Administración (`_repo-pide-local.js`)
//        'exhibicion-sacar' { cambio }: BDI, la funda pedida para la pared vuelve a Pendientes de Exhibición
//        'preparar' { id }: quien prepara toma el pedido y empieza la preparación (la misma fila pasa a `en_curso`)
//        'de-mas' { id, prenda, persona, pin }: suma una prenda que sobra o no estaba pedida con el PIN de la encargada (Bruno 30-nov)
//
// ⛔ Archivo `_`: NO es una ruta, entra por `api/datos.js` (12 funciones en Hobby).
// Zattia (con su línea Stunned) desde el 11-oct-2026 y BDI desde el 12-oct: cada uno en su base.
//
// 🔑 La ficha es `docs/secciones/reposicion.md`. Lo que no se adivina:
// - **La transferencia sale al final y sólo con lo escaneado** (`armado.core.js`). Lo que no se
//   encontró no se mueve, y GN es atómico: si un renglón falla, no mueve ninguno (422).
// - 🔑 **La devolución es una SOLICITUD** (Darío, 15-oct-2026): Darío o Bruno confirman qué vuelve
//   (`borrador`) y la envían (`enviar`); recién ahí el local la ve y la arma. El borrador vive en esta
//   misma tabla con estado `borrador`: ⛔ no cuenta como armado en ningún lado.
// - 🔴 **Nunca dos transferencias del mismo armado.** Antes de llamar a GN la fila pasa de
//   `en_curso` a `transfiriendo` con un update condicionado: el segundo clic (o la segunda compu)
//   no encuentra la fila en `en_curso` y no llama. Y ⛔ **el POST a GN no se reintenta** salvo en
//   429 (ahí GN no hizo nada): un 500 o un corte de red pueden haberla hecho igual. En esos casos la
//   fila queda en `revisar` y la pantalla dice que hay que mirarla en GN antes de tocar nada.
import { createClient } from '@supabase/supabase-js'
import { exigirUsuario } from './_auth.js'
import { pideDelLocal, puedeVerAlguna, soloParaPreparar } from '../lib/permisos.core.js'
import { documentarTanda, transferirEnErp, transferenciaEnErp } from './_repo-documento.js'
import { leerPedidosWeb } from './_caja.js'
import { recibirDe } from '../lib/erp/transferencia-doc.core.js'
import { cfgDeMarca } from './_recepciones-base.js'
import { GN_BASE, GN_TOKENS, dormir } from './_gn.js'
import { autorizarConPin } from './_erp-pin.js'
import { conMotor } from './_motor-pg.js'
import { fueraDelEstante } from './_pedidos-fuera.js'
import { marcarLlegados } from './_erp-retiro-local.js'
import { listaAlDia, llevadoAntes } from './_repo-al-dia.js'
import { enReposicion, sacarDeReposicion, soltarPreparadas, tomarPreparadas } from './_exhibicion-preparar.js'
import { atar, leerPedidos, pedir, sacar, SIN_TABLA } from './_repo-pide-local.js'
import { conInsumos } from '../lib/reposicion/pide-local.core.js'
import { avisarAlLocal, leerDelLocal } from './_mayorista-local.js'
import { frenoDeEnvio, LINEA_MAYORISTA, paraPrepararMayorista } from '../lib/reposicion/mayorista-local.core.js'
import { codigoPedido } from '../lib/erp/mayorista.core.js'
import { cambiosEnLogistica, MARCAS_RETIRO } from '../motor/venta/cambio-envio.core.mjs'

import {
  cierraSinEscanear,
  PARA_PREPARAR,
  SIN_ENVIAR,
  SENTIDOS,
  numeroMayorista,
  codigoArmado,
  trabado,
  fechaAR,
  itemsTransferencia,
  sanearEscaneos,
  sanearFaltantes,
  sanearPedido,
  cambiarCantidades,
  sumarDeMas,
  conExhib,
  conTransferido,
  faltaExhib,
  porDestino,
  depositosDelArmado,
  depositosEnMotor,
  pendienteDeTransferir,
  sumar,
  transferidoDe,
  vaAlDeposito,
} from '../lib/reposicion/armado.core.js'

/**
 * Los depósitos de Gestión Nube, por id (`GET /inventario` los trae como `store_id`). Medidos el
 * 11-oct-2026 con la transferencia de prueba (7741/7742). ⚠️ En Zattia el depósito se llama
 * `Deposito ` con un espacio al final: por eso va por id y no por nombre.
 */
const DEPOSITOS_GN = {
  zattia: { deposito: 18210, local: 11780 },
  // BDI: «Deposito Minorista» → «Local». El «Deposito Mayorista» no entra en la reposición.
  bdi: { deposito: 13307, local: 18393 },
}

/** Las líneas de cada base: Stunned vive en la de Zattia (`docs/lineas.md`). */
const LINEAS_DE = { zattia: ['zattia', 'stunned'], bdi: ['bdi'] }

/**
 * 🔴 Lo máximo que se le espera a Gestión Nube, con reintentos de 429 incluidos. El servidor entero
 * se corta a los 30 s (`maxDuration` de `api/datos.js`): si GN se lo comiera todo, el armado quedaba
 * en `transfiriendo` sin que nadie lo marcara (revisión del 12-oct-2026). Con 20 s queda tiempo para
 * anotar `revisar` en la base.
 */
const PLAZO_GN_MS = 20_000
const ABIERTOS = ['en_curso', 'transfiriendo', 'revisar']

/**
 * Lo que la pantalla necesita de una fila: todas. 🔑 `*` y ⛔ la lista de columnas: `enviado` (el pedido «Para preparar»,
 * `sql/migrate-repo-armado-para-preparar.sql`) puede no estar todavía en una base, y nombrarla haría fallar TODAS las lecturas.
 */
const COLUMNAS = '*'
/** Lo que ⛔ es un armado para el historial ni para «el de hoy»: lo descartado, la solicitud vieja sin enviar y el pedido sin empezar. */
const NO_ARMADOS = `(cancelado,${SIN_ENVIAR},${PARA_PREPARAR})`
/** Sin la columna `enviado` (falta la migración): Postgres 42703 · PostgREST PGRST204. */
const sinColumna = (e) => !!e && (e.code === '42703' || e.code === 'PGRST204' || /enviado/.test(String(e.message || '')))

/**
 * Los cambios con envío ENVIADOS A PREPARAR y todavía sin preparar (Bruno 18-dic): «genera una orden … descuenta de local, pero si falta para
 * cumplir repone». Con su número («CB-1001»). Apartan la unidad igual que un pedido: `reserva`. Con la salida a Logística de la marca apagada ⛔ hay ninguno.
 * Los que se RETIRAN EN EL LOCAL (Bruno 22-dic) entran desde que se piden y reservan hasta que los retiran o se cancelan: si dejaran de reservar al
 * llegar, Devolución los mandaría de vuelta. ⛔ dependen de Logística.
 */
async function prendasDeCambios(marca) {
  if (!cambiosEnLogistica(marca) && !MARCAS_RETIRO.includes(marca)) return { prendas: [], noLeidas: 0 }
  // Antes de decidir qué se lleva: lo que quedó libre en el local (otra solicitud cancelada, algo que volvió) ya es de la que espera.
  await marcarLlegados({ linea: marca }, { conMotor })
  try {
    const r = await conMotor('zattia', 'Reposición › cambios con envío', async (pg) => ({ filas: (await pg.query(`select c.numero::int, c.camino, l.sku, l.nombre, l.cantidad::int from cambio_envio c join venta v on v.id = c.venta_id join cambio_envio_linea l on l.cambio_id = c.id and l.lado = 'entra'
      where c.marca = $1 and c.estado = 'en_curso' and ((c.camino = 'retira' and not c.prueba and v.estado = 'confirmada')
        or ($2 and c.enviado_en is not null and c.preparado_en is null and to_jsonb(c)->>'salio_en' is null)) order by c.numero, l.n`, [marca, cambiosEnLogistica(marca)])).rows }))
    if (!r.filas) throw new Error(r.error)
    return { prendas: r.filas.map((x) => ({ numero: `CB-${x.numero}${x.camino === 'retira' ? ' · Retira en el local' : ''}`, sku: x.sku ?? '', nombre: x.nombre ?? '', cantidad: x.cantidad, reserva: true })), noLeidas: 0 }
  } catch (e) {
    console.error(`[repo-armado] cambios con envío: ${e?.message ?? e}`)
    return { prendas: [], noLeidas: 1 }
  }
}

/** Lo que el Depósito marcó de los insumos. ⛔ nombra la columna si la preparación ⛔ los lleva (puede faltar en la base). */
const insumosMarcados = (armado, b) => (Array.isArray(armado.insumos) && armado.insumos.length && b.insumos ? { insumos: conInsumos(armado.insumos, b.insumos) } : {})

/** Lo que ya salió apaga su tarea en la Agenda del Local. Mejor esfuerzo: el reloj lo repite. */
async function avisarAlLocalAhora() {
  try {
    const c = cfgDeMarca('bdi')
    if (c.url && c.key) await avisarAlLocal(createClient(c.url, c.key), await leerDelLocal({ conMotor }))
  } catch (e) {
    console.error(`[repo-armado] la tarea del Local: ${e?.message ?? e}`)
  }
}

/** «Pedir» arranca sólo con Zattia (Bruno 30-dic-2026). */
const LINEA_PIDE = 'zattia'
const leerArmadosDe = (sb) => async (ids) => {
  const { data, error } = await sb.from('repo_armado').select(COLUMNAS).in('id', ids)
  if (error) throw new Error(error.message)
  return data || []
}
/** Los insumos que el Local puede pedir: el catálogo de la sección Insumos (vive en la base de BDI), los de Zattia y los de las dos marcas. */
async function insumosPedibles() {
  const c = cfgDeMarca('bdi')
  if (!c.url || !c.key) throw new Error('falta la base de Insumos')
  const { data, error } = await createClient(c.url, c.key).from('insumo').select('id, nombre, unidad, marcas').eq('activo', true).order('nombre')
  if (error) throw new Error(error.message)
  return (data || []).filter((i) => !Array.isArray(i.marcas) || !i.marcas.length || i.marcas.includes(LINEA_PIDE)).map(({ id, nombre, unidad }) => ({ id, nombre, unidad }))
}

/** Lo que pide el Local: leer, pedir y sacar. 🔴 Pedir es SÓLO del Local; el Depósito ⛔ ve ni toca nada. */
async function pideLocal(sb, req, res, store, accion, b, perfil) {
  const linea = String(req.query.linea || b.linea || '')
  if (store !== 'zattia' || linea !== LINEA_PIDE) return res.status(400).json({ error: '«Pedir» es sólo de Zattia.' })
  const local = pideDelLocal(perfil, store)
  if (!local && (accion === 'pide-local-pedir' || soloParaPreparar(perfil, store))) return res.status(403).json({ error: 'Pide sólo el Local.' })
  const armados = leerArmadosDe(sb), quien = perfil.name || null
  const que = 'Reposición › Pedir'
  if (accion === 'pide-local') {
    const [r, insumos] = await Promise.all([
      conMotor('zattia', que, (pg) => leerPedidos(pg, linea, armados)),
      // Sin el catálogo se puede pedir igual, escribiéndolo.
      local ? insumosPedibles().catch((e) => { console.error(`[repo-armado] insumos: ${e?.message ?? e}`); return [] }) : [],
    ])
    return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json({ ok: true, pedidos: r.pedidos, insumos })
  }
  const r = await conMotor('zattia', que, (pg) => (accion === 'pide-local-pedir' ? pedir(pg, linea, b.renglones, quien, armados) : sacar(pg, linea, b.id, quien, local, armados)))
  return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json({ ok: true, pedidos: r.pedidos })
}

export default async function handler(req, res) {
  const perfil = await exigirUsuario(req, res)
  if (!perfil) return

  const b = req.body || {}
  const store = String(req.query.store || b.store || '').toLowerCase()
  const accion = String(req.query.action || b.action || '')
  if (!LINEAS_DE[store]) return res.status(400).json({ error: 'store inválida (bdi o zattia)' })
  const LINEAS = LINEAS_DE[store]
  // 🔴 `puedeVerAlguna` y ⛔ nunca `puedeVer` pelado: la `store` la elige el request.
  if (!puedeVerAlguna(perfil, store, ['reposicion'])) return res.status(403).json({ error: 'No tenés acceso a Reposición.' })

  const cfg = cfgDeMarca(store)
  if (!cfg.url || !cfg.key) return res.status(500).json({ error: `Faltan credenciales de Supabase para ${store}.` })
  const sb = createClient(cfg.url, cfg.key)

  const leer = async (id) => {
    if (!id) return null
    const { data, error } = await sb.from('repo_armado').select(COLUMNAS).eq('id', id).eq('store', store).maybeSingle()
    if (error) throw new Error(error.message)
    return data || null
  }

  try {
    if (req.method === 'GET') {
      if (accion === 'historial') {
        // El historial (Darío, 12-oct-2026): un renglón por armado, sin los descartados.
        const linea = LINEAS.includes(req.query.linea) ? req.query.linea : LINEAS[0]
        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 60, 1), 200)
        const { data, error } = await sb
          .from('repo_armado')
          .select(COLUMNAS)
          .eq('store', store)
          .eq('linea', linea)
          .not('estado', 'in', NO_ARMADOS)
          .order('creado_en', { ascending: false })
          .limit(limit)
        if (error) throw new Error(error.message)
        return res.status(200).json({ ok: true, armados: data || [] })
      }
      if (accion === 'pedidos-web') {
        // Lo que necesita la alerta «Pedido» del armado: la prenda y el número de pedido (la etiqueta de la bolsa), ni clienta ni plata. Va por acá porque
        // quien arma puede no tener la Caja. La lectura y su caché son las de la Caja.
        // 🔑 De la Tienda Nube DE LA LÍNEA (12-nov-2026): Stunned tiene la suya (`docs/lineas.md`), con la base de Zattia.
        const tienda = store === 'zattia' && req.query.linea === 'stunned' ? 'stunned' : store
        try {
          const d = await leerPedidosWeb(req.headers && req.headers['x-monitor-auth'], Date.now(), tienda)
          const fuera = await fueraDelEstante('Reposición', store, tienda, d.pedidos.filter((p) => p.reserva).map((p) => p.numero))
          const prendas = d.pedidos.flatMap((p) => p.prendas.map((x) => ({ numero: p.numero, sku: x.sku, nombre: x.nombre, cantidad: x.cantidad, reserva: !!p.reserva, ...(fuera.has(p.numero) ? { fuera: fuera.get(p.numero) } : {}) })))
          const c = store === 'zattia' ? await prendasDeCambios(tienda) : { prendas: [], noLeidas: 0 }
          const todas = [...prendas, ...c.prendas]
          // Lo que esos pedidos ya tienen en el Local (30-dic-2026, #7939). Sin poder leerlo pide de más, ⛔ de menos.
          const llevado = store === 'zattia' ? await llevadoAntes({ sb, conMotor }, tienda, [...new Set(todas.map((p) => p.numero))]).catch((e) => {
            console.error(`[repo-armado] lo ya llevado: ${e?.message ?? e}`)
            return []
          }) : []
          return res.status(200).json({ ok: true, prendas: todas, llevado, noLeidas: d.noLeidas + c.noLeidas })
        } catch (e) {
          console.error(`[repo-armado] pedidos web: ${e?.message ?? e}`)
          return res.status(502).json({ error: 'No se pudieron leer los pedidos de Tienda Nube.' })
        }
      }
      if (accion === 'para-preparar') {
        // «Para preparar» (Bruno 12-dic-2026): el espacio de todos. Los pedidos sin empezar, las preparaciones abiertas y lo
        // preparado HOY que salió de un pedido, de todas las líneas de esta base.
        const [pend, hoy] = await Promise.all([
          sb.from('repo_armado').select(COLUMNAS).eq('store', store).in('estado', [PARA_PREPARAR, ...ABIERTOS]).order('creado_en', { ascending: false }).limit(20),
          sb.from('repo_armado').select(COLUMNAS).eq('store', store).eq('estado', 'transferido').eq('fecha', fechaAR()).order('cerrado_en', { ascending: false }).limit(20),
        ])
        if (pend.error) throw new Error(pend.error.message)
        if (hoy.error) throw new Error(hoy.error.message)
        // El que todavía no se empezó se muestra (y se imprime) con lo de ahora: puede ser de ayer. Si ya no queda nada, no se muestra.
        const alDia = await Promise.all((pend.data || []).map(async (a) => {
          if (a.estado !== PARA_PREPARAR) return a
          const d = await listaAlDia({ conMotor }, a)
          return d.menos ? { ...d.armado, menos: d.menos } : a
        }))
        const pedidos = [...alDia.filter((a) => a.pedido.length), ...(hoy.data || []).filter((a) => a.enviado || numeroMayorista(a.sentido))]
        // Lo que el Local le manda al Depósito por los mayoristas de Stunned, arriba de todo. En vivo: ⛔ hay fila hasta que se empieza.
        let sinMayorista = false
        if (store === 'zattia') {
          try {
            pedidos.unshift(...paraPrepararMayorista(await leerDelLocal({ conMotor }), pedidos.filter((a) => a.estado !== 'transferido').map((a) => a.sentido)))
          } catch (e) {
            console.error(`[repo-armado] lo del Local para mayoristas: ${e?.message ?? e}`)
            sinMayorista = true
          }
        }
        return res.status(200).json({ ok: true, pedidos, ...(sinMayorista ? { sinMayorista } : {}) })
      }
      if (accion === 'pide-local') return await pideLocal(sb, req, res, store, accion, b, perfil)
      if (accion === 'exhibicion') {
        // El grupo Exhibición de BDI: lo que la pantalla Exhibición mandó y el Depósito todavía ⛔ preparó.
        if (store !== 'bdi') return res.status(400).json({ error: 'Exhibición es sólo de BDI.' })
        const r = await conMotor('bdi', 'Reposición › Exhibición', enReposicion)
        if (r.status) return res.status(r.status).json({ error: r.error })
        return res.status(200).json({ ok: true, ...r })
      }
      if (accion !== 'hoy') return res.status(400).json({ error: 'action inválida (usá hoy, historial, para-preparar, pedidos-web, pide-local o exhibicion)' })
      const linea = LINEAS.includes(req.query.linea) ? req.query.linea : LINEAS[0]
      const sentido = SENTIDOS.includes(req.query.sentido) || numeroMayorista(req.query.sentido) ? req.query.sentido : 'llevar'
      // Primero uno abierto (de cualquier día: uno que quedó de ayer sin cerrar tiene que verse), y
      // si no hay, el último de hoy que no se canceló.
      const base = () => sb.from('repo_armado').select(COLUMNAS).eq('store', store).eq('linea', linea).eq('sentido', sentido)
      const abierto = await base().in('estado', ABIERTOS).order('creado_en', { ascending: false }).limit(1)
      if (abierto.error) throw new Error(abierto.error.message)
      // `en_erp` es sólo para el texto de la pantalla: sin poder leer el corte, el texto prudente (⛔ frena la lectura). Transferir sí frena.
      const conCorte = async (a) => ({ ...a, en_erp: await transferenciaEnErp(a.linea).catch((e) => { console.error(`[repo-armado] erp_corte: ${e && e.message}`); return false }) })
      if (abierto.data && abierto.data[0]) return res.status(200).json({ ok: true, armado: await conCorte(abierto.data[0]) })
      const hoy = await base().eq('fecha', fechaAR()).not('estado', 'in', NO_ARMADOS).order('creado_en', { ascending: false }).limit(1)
      if (hoy.error) throw new Error(hoy.error.message)
      // El pedido sin empezar viaja aparte: Administración ve «Para preparar · enviado a las …» y el botón dice «Enviar de nuevo».
      const pedido = await base().eq('estado', PARA_PREPARAR).order('creado_en', { ascending: false }).limit(1)
      if (pedido.error) throw new Error(pedido.error.message)
      return res.status(200).json({ ok: true, armado: hoy.data && hoy.data[0] ? await conCorte(hoy.data[0]) : null, pedido: (pedido.data && pedido.data[0]) || null })
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'método no permitido' })

    if (accion === 'pide-local-pedir' || accion === 'pide-local-sacar') return await pideLocal(sb, req, res, store, accion, b, perfil)
    if (accion === 'enviar') return await enviarAPreparar(sb, res, store, LINEAS, b, perfil)
    if (accion === 'preparar') return await tomarPedido(sb, res, store, b, perfil)

    if (accion === 'exhibicion-sacar') {
      if (store !== 'bdi') return res.status(400).json({ error: 'Exhibición es sólo de BDI.' })
      if (soloParaPreparar(perfil, store)) return res.status(403).json({ error: 'Los pedidos los manda Administración.' })
      const r = await conMotor('bdi', 'Reposición › Exhibición', (pg) => sacarDeReposicion(pg, b.cambio))
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json({ ok: true })
    }

    if (accion === 'abrir') {
      // Depósito y Local preparan lo que les mandan («Para preparar»): ⛔ arman una lista propia.
      if (soloParaPreparar(perfil, store)) return res.status(403).json({ error: 'Se prepara desde «Para preparar».' })
      const id = String(b.id || '').trim()
      const linea = LINEAS.includes(b.linea) ? b.linea : null
      const sentido = SENTIDOS.includes(b.sentido) ? b.sentido : null
      if (!id || !linea || !sentido) return res.status(400).json({ error: 'faltan id, línea o sentido' })
      // Devolución = Reposición al revés (Darío y Bruno, 12-dic-2026): la lista sale sola y se abre igual que la de llevar.
      // Antes salía sólo de una solicitud enviada (`enviar`, 15-oct-2026), que queda para lo que ya estaba en curso.
      const pedido = sanearPedido(b.pedido)
      if (!pedido.length) return res.status(400).json({ error: 'La lista está vacía.' })
      const row = { id, store, linea, sentido, fecha: fechaAR(), persona: perfil.name || null, estado: 'en_curso', pedido }
      const { error } = await sb.from('repo_armado').insert(row)
      if (error) {
        // El índice de «uno abierto por lista»: ya hay uno. Se devuelve ése, para seguirlo.
        if (error.code === '23505') {
          const { data } = await sb.from('repo_armado').select(COLUMNAS).eq('store', store).eq('linea', linea).eq('sentido', sentido).in('estado', ABIERTOS).limit(1)
          if (data && data[0]) return res.status(200).json({ ok: true, armado: data[0], yaHabia: true })
        }
        throw new Error(error.message)
      }
      return res.status(200).json({ ok: true, armado: await leer(id) })
    }

    const armado = await leer(String(b.id || ''))
    if (!armado) return res.status(404).json({ error: 'Esa preparación no está.' })

    if (accion === 'guardar') {
      if (armado.estado !== 'en_curso') return res.status(409).json({ error: 'Esta preparación ya se cerró.', armado })
      const pedido = conExhib(armado.pedido, b.exhib)
      const conLugares = JSON.stringify(pedido) === JSON.stringify(armado.pedido) ? null : pedido
      const cambios = {
        // Lo ya transferido en una tanda anterior no puede volver atrás (ya está en el otro depósito).
        escaneos: conTransferido(sanearEscaneos(b.escaneos, armado.pedido), transferidoDe(armado.transfer)),
        faltantes: sanearFaltantes(b.faltantes, armado.pedido),
        // Sólo si algo cambió: el pedido también lo toca Administración, y ⛔ se le pisa con cada escaneo.
        ...(conLugares ? { pedido: conLugares } : {}),
        ...insumosMarcados(armado, b),
        actualizado_en: new Date().toISOString(),
        // Una solicitud enviada nace sin persona: es quien la arma en el local.
        ...(armado.persona ? {} : { persona: perfil.name || null }),
      }
      const { error } = await sb.from('repo_armado').update(cambios).eq('id', armado.id).eq('estado', 'en_curso')
      if (error) throw new Error(error.message)
      return res.status(200).json({ ok: true })
    }

    if (accion === 'cantidades') {
      // Cambiar cantidades con el armado empezado (Darío, 17-oct-2026): se guarda en el armado para
      // que lo vea cualquier compu, no sólo la pantalla donde se cambió. Desde el 12-dic-2026 también la Devolución (sin
      // solicitud, es la Reposición al revés): la cantidad, «Agregar productos» y Empaquetado / Libre.
      if (armado.estado !== 'en_curso') return res.status(409).json({ error: 'Esta preparación ya se cerró.', armado })
      if (numeroMayorista(armado.sentido)) return res.status(400).json({ error: 'Las cantidades salen del pedido mayorista: se cambian en el pedido.' })
      const { pedido, topes } = cambiarCantidades(armado.pedido, b.cambios, armado.escaneos, transferidoDe(armado.transfer))
      if (!pedido.length) return res.status(400).json({ error: 'La lista no puede quedar vacía: si no va nada, descartá la preparación.' })
      // 🔴 Sólo si nadie lo cerró en el medio (el lector puede estar transfiriendo en la otra compu).
      const { data, error } = await sb.from('repo_armado').update({ pedido, actualizado_en: new Date().toISOString() }).eq('id', armado.id).eq('estado', 'en_curso').select('id')
      if (error) throw new Error(error.message)
      if (!data || !data.length) return res.status(409).json({ error: 'Esta preparación ya se cerró.', armado: await leer(armado.id) })
      return res.status(200).json({ ok: true, armado: await leer(armado.id), topes })
    }

    if (accion === 'de-mas') {
      // 🔑 Una prenda DE MÁS (sobra o no estaba pedida) con el PIN de la encargada (Bruno 30-nov). El PIN se verifica ACÁ:
      // la pantalla sólo lo pide. Sólo la reposición: lo que vuelve se decide en la solicitud.
      if (armado.estado !== 'en_curso') return res.status(409).json({ error: 'Esta preparación ya se cerró.', armado })
      if (armado.sentido !== 'llevar') return res.status(400).json({ error: 'En la devolución no se lleva nada de más: lo que vuelve sale de la lista.' })
      const a = await autorizarConPin({ marca: armado.store, persona: b.persona, pin: b.pin }, { conMotor })
      if (!a.autoriza) return res.status(a.status || 409).json({ error: a.error || 'No se pudo verificar el PIN.' })
      const pedido = sumarDeMas(armado.pedido, b.prenda, a.autoriza.usuario)
      if (!pedido) return res.status(400).json({ error: 'No se pudo agregar ese producto.' })
      const { data, error } = await sb.from('repo_armado').update({ pedido, actualizado_en: new Date().toISOString() }).eq('id', armado.id).eq('estado', 'en_curso').select('id')
      if (error) throw new Error(error.message)
      if (!data || !data.length) return res.status(409).json({ error: 'Esta preparación ya se cerró.', armado: await leer(armado.id) })
      return res.status(200).json({ ok: true, armado: await leer(armado.id), autorizo: a.autoriza.usuario })
    }

    if (accion === 'cancelar') {
      if (armado.estado !== 'en_curso') return res.status(409).json({ error: 'Sólo se puede descartar una preparación en curso.', armado })
      // Con tandas ya transferidas, esas prendas cambiaron de depósito: descartarlo las escondería del historial.
      if (Object.keys(transferidoDe(armado.transfer)).length) return res.status(409).json({ error: 'Ya hay productos transferidos: finalizá la preparación.' })
      // 🔑 Si salió de un pedido, vuelve a «Para preparar» con la lista como se mandó (Bruno 12-dic-2026). Si ya hay otro pedido
      // sin empezar (el índice de uno por línea), se descarta como siempre.
      const env = armado.enviado
      if (env && Array.isArray(env.pedido) && env.pedido.length) {
        const vuelve = { estado: PARA_PREPARAR, persona: null, pedido: env.pedido, escaneos: {}, faltantes: {}, ...insumosMarcados(armado, { insumos: {} }), transfer: null, error: null, creado_en: env.en || armado.creado_en, actualizado_en: new Date().toISOString() }
        const r = await sb.from('repo_armado').update(vuelve).eq('id', armado.id).eq('estado', 'en_curso').select('id')
        if (!r.error) return res.status(200).json({ ok: true, vuelve: true })
        if (r.error.code !== '23505') throw new Error(r.error.message)
      }
      const { error } = await sb.from('repo_armado').update({ estado: 'cancelado', cerrado_en: new Date().toISOString() }).eq('id', armado.id).eq('estado', 'en_curso')
      if (error) throw new Error(error.message)
      return res.status(200).json({ ok: true })
    }

    if (accion === 'transferir') return await transferir(sb, res, armado, b, perfil)

    if (accion === 'resolver') {
      // Después de un `revisar`: alguien miró en GN y dice si la transferencia está o no. Si está,
      // la tanda que quedó en el aire (`enCurso`) se da por hecha; si no, vuelve a `en_curso` para
      // transferir de nuevo. Si esa tanda era un «Transferir y continuar», el armado sigue abierto.
      // 🔑 Uno TRABADO en `transfiriendo` (el servidor se cortó o no pudo anotar la respuesta de GN) se
      // resuelve igual: nadie lo está transfiriendo y no se sabe si salió.
      if (armado.estado !== 'revisar' && !trabado(armado)) return res.status(409).json({ error: 'Esta preparación no está para revisar.', armado })
      // 🔑 Línea con la transferencia en el ERP: ⛔ hay «¿está en GN?» que contestar. Siempre vuelve a `en_curso` y el próximo
      // «Transferir» retoma el MISMO documento (`origen_ref` = armado + tanda), sin duplicarlo ni anotar depósitos de GN.
      const hecha = b.hecha === true && !(await transferenciaEnErp(armado.linea))
      const t = armado.transfer || {}
      const enCurso = t.enCurso || {}
      // 🔑 La tanda guarda QUÉ prendas movió y de dónde a dónde: el libro de stock la lee prenda por prenda.
      const [desdeR, haciaR] = DEPOSITOS_GN[armado.store] ? depositosDelArmado(armado.sentido, DEPOSITOS_GN[armado.store]) : [null, null]
      const tandaRevisada = { transfer_id: String(b.transfer_id || '').trim() || null, unidades: Object.values(enCurso).reduce((x, n) => x + n, 0), hora: new Date().toISOString(), revisadaPor: perfil.name || null, prendas: enCurso, desde: desdeR, hacia: haciaR }
      const transferHecha = { ...t, enCurso: null, seguir: null, descripcion: null, unidadesEnCurso: null, transferido: sumar(transferidoDe(t), enCurso), tandas: [...(t.tandas || []), tandaRevisada] }
      transferHecha.unidades = Object.values(transferHecha.transferido).reduce((x, n) => x + n, 0)
      const cambios = hecha
        ? t.seguir
          ? { estado: 'en_curso', error: null, transfer: transferHecha }
          : { estado: 'transferido', cerrado_en: new Date().toISOString(), error: null, transfer: transferHecha }
        : { estado: 'en_curso', error: null, transfer: { ...t, enCurso: null, seguir: null, descripcion: null, unidadesEnCurso: null } }
      const { error } = await sb.from('repo_armado').update({ ...cambios, actualizado_en: new Date().toISOString() }).eq('id', armado.id).eq('estado', armado.estado)
      if (error) throw new Error(error.message)
      return res.status(200).json({ ok: true })
    }

    return res.status(400).json({ error: 'action inválida (usá enviar, preparar, abrir, guardar, cantidades, cancelar, transferir o resolver)' })
  } catch (e) {
    return res.status(500).json({ error: e instanceof Error ? e.message : String(e) })
  }
}

/**
 * «Enviar a preparar» (Bruno 12-dic-2026): Administración deja la lista fija en un pedido «Para preparar». Uno nuevo
 * REEMPLAZA al que no se empezó («se pide sobre el stock no sobre lo pendiente a transferir»); con la preparación abierta,
 * ⛔ se manda (hay que esperar a que la cierren). Depósito y Local ⛔ mandan: lo suyo es preparar.
 */
async function enviarAPreparar(sb, res, store, LINEAS, b, perfil) {
  if (soloParaPreparar(perfil, store)) return res.status(403).json({ error: 'Los pedidos los manda Administración.' })
  const id = String(b.id || '').trim()
  const linea = LINEAS.includes(b.linea) ? b.linea : null
  const sentido = SENTIDOS.includes(b.sentido) ? b.sentido : null
  if (!id || !linea || !sentido) return res.status(400).json({ error: 'faltan id, línea o sentido' })
  const pedido = sanearPedido(b.pedido)
  if (!pedido.length) return res.status(400).json({ error: 'La lista está vacía.' })
  const base = () => sb.from('repo_armado').select(COLUMNAS).eq('store', store).eq('linea', linea).eq('sentido', sentido)
  const abierto = await base().in('estado', ABIERTOS).limit(1)
  if (abierto.error) throw new Error(abierto.error.message)
  const a = abierto.data && abierto.data[0]
  if (a) return res.status(409).json({ error: a.estado === 'en_curso' ? `${a.persona || 'Alguien'} la está preparando: esperá a que la cierre.` : 'Hay una transferencia sin confirmar: resolvela antes de mandar otra.', armado: a })
  const ahora = new Date().toISOString()
  // Lo que pidió el Local y va con esta lista (30-dic-2026). 🔴 Antes de tocar la lista anterior: si esto falla, aquélla sigue en pie.
  let insumos = []
  const delLocal = Array.isArray(b.delLocal) && linea === LINEA_PIDE && sentido === 'llevar' ? b.delLocal.slice(0, 500) : []
  if (delLocal.length) {
    const r = await conMotor('zattia', 'Reposición › Pedir', (pg) => atar(pg, linea, delLocal, id, pedido, leerArmadosDe(sb)))
    if (r.status) return res.status(r.status).json({ error: r.error })
    insumos = r.insumos
  }
  // El que no se empezó queda reemplazado. Condicionado al estado: si justo lo tomaron, ese ya no se toca.
  const viejo = await sb.from('repo_armado').update({ estado: 'cancelado', cerrado_en: ahora, actualizado_en: ahora }).eq('store', store).eq('linea', linea).eq('sentido', sentido).eq('estado', PARA_PREPARAR).select('id')
  if (viejo.error) throw new Error(viejo.error.message)
  const enviado = { por: perfil.name || null, en: ahora, pedido }
  const row = { id, store, linea, sentido, fecha: fechaAR(), persona: null, estado: PARA_PREPARAR, pedido, enviado, ...(insumos.length ? { insumos } : {}), creado_en: ahora, actualizado_en: ahora }
  const { error } = await sb.from('repo_armado').insert(row)
  if (error) {
    if (insumos.length && /insumos/.test(String(error.message || ''))) return res.status(500).json({ error: SIN_TABLA })
    if (sinColumna(error)) return res.status(500).json({ error: 'Falta preparar la base para los pedidos: hay que correr sql/migrate-repo-armado-para-preparar.sql.' })
    // El índice de uno por línea (otro «Enviar» al mismo tiempo): queda el que llegó primero.
    if (error.code === '23505') return res.status(409).json({ error: 'Se mandó otro pedido recién: actualizá la pantalla.' })
    throw new Error(error.message)
  }
  return res.status(200).json({ ok: true, pedido: row, reemplazo: (viejo.data || []).length > 0 })
}

/**
 * Preparar desde «Para preparar»: la MISMA fila pasa a `en_curso` con quien prepara. `creado_en` pasa a ser cuándo se empezó
 * (lo que mide el historial y el correo: abrir → cerrar); cuándo se mandó queda en `enviado.en`.
 */
async function tomarPedido(sb, res, store, b, perfil) {
  const id = String(b.id || '').trim()
  if (!id) return res.status(400).json({ error: 'falta el pedido' })
  if (store === 'zattia' && numeroMayorista(id)) return await tomarMayorista(sb, res, id, perfil)
  const ahora = new Date().toISOString()
  // La lista pudo enviarse ayer: se prepara con lo de ahora (30-dic-2026, #762ebbb7). La que se envió queda en `enviado.pedido`.
  const previo = await sb.from('repo_armado').select(COLUMNAS).eq('id', id).eq('store', store).eq('estado', PARA_PREPARAR).maybeSingle()
  if (previo.error) throw new Error(previo.error.message)
  const d = previo.data ? await listaAlDia({ conMotor }, previo.data) : { menos: 0 }
  if (d.menos && !d.armado.pedido.length) return res.status(409).json({ error: 'Esa lista ya no tiene productos para llevar: actualizá la pantalla.' })
  const r = await sb
    .from('repo_armado')
    .update({ estado: 'en_curso', persona: perfil.name || null, fecha: fechaAR(), creado_en: ahora, actualizado_en: ahora, ...(d.menos ? { pedido: d.armado.pedido } : {}) })
    .eq('id', id)
    .eq('store', store)
    .eq('estado', PARA_PREPARAR)
    .select(COLUMNAS)
  if (r.error) {
    // Ya hay una preparación abierta de esa línea y sentido (el índice de «uno abierto por lista»).
    if (r.error.code === '23505') return res.status(409).json({ error: 'Ya hay una preparación abierta de esa lista: seguí esa o descartala.' })
    throw new Error(r.error.message)
  }
  if (r.data && r.data[0]) return res.status(200).json({ ok: true, armado: r.data[0] })
  // No estaba para preparar: o lo tomó otra compu (se sigue ésa), o lo reemplazaron.
  const { data } = await sb.from('repo_armado').select(COLUMNAS).eq('id', id).eq('store', store).maybeSingle()
  if (data && data.estado === 'en_curso') return res.status(200).json({ ok: true, armado: data, yaHabia: true })
  return res.status(409).json({ error: data && data.estado === 'cancelado' ? 'Ese pedido se reemplazó por uno nuevo: actualizá la pantalla.' : 'Ese pedido ya no está para preparar.' })
}

/** Preparar lo que el Local manda por un pedido mayorista: la fila nace acá, con lo que falta en ESTE momento. `sentido` = `mayorista:<número>`. */
async function tomarMayorista(sb, res, sentido, perfil) {
  const abierta = async () => {
    const { data, error } = await sb.from('repo_armado').select(COLUMNAS).eq('store', 'zattia').eq('linea', LINEA_MAYORISTA).eq('sentido', sentido).in('estado', ABIERTOS).limit(1)
    if (error) throw new Error(error.message)
    return data && data[0]
  }
  const ya = await abierta()
  if (ya) return res.status(200).json({ ok: true, armado: ya, yaHabia: true })
  const [a] = paraPrepararMayorista(await leerDelLocal({ conMotor })).filter((x) => x.sentido === sentido)
  if (!a) return res.status(409).json({ error: `El pedido ${codigoPedido(numeroMayorista(sentido))} ya no necesita productos del Local: actualizá la pantalla.` })
  // 🔑 El id empieza con `mayorista:<número>:`: es el `origen_ref` del documento, y con eso el motor sabe de qué pedido es.
  const id = `${sentido}:ra${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const { error } = await sb.from('repo_armado').insert({ id, store: 'zattia', linea: LINEA_MAYORISTA, sentido, fecha: fechaAR(), persona: perfil.name || null, estado: 'en_curso', pedido: sanearPedido(a.pedido) })
  if (error && error.code !== '23505') throw new Error(error.message)
  const armado = await abierta()
  if (!armado) throw new Error('no se pudo abrir la preparación')
  return res.status(200).json({ ok: true, armado, ...(armado.id === id ? {} : { yaHabia: true }) })
}

/** ¿El documento de esta tanda ya se creó? (un intento que quedó a medias): entonces se retoma y ⛔ se vuelve a mirar el pedido. */
const documentoEmpezado = async (origenRef) => {
  const r = await conMotor('zattia', 'Reposición › mayorista', async (pg) => ({ hay: (await pg.query(`select 1 from stock_transferencia where linea = $1 and origen_ref = $2 and estado <> 'borrador'`, [LINEA_MAYORISTA, origenRef])).rows.length > 0 }))
  if (r.hay == null) throw new Error(r.error)
  return r.hay
}

/**
 * Transfiere lo escaneado que todavía no pasó. Con `seguir` («Transferir y continuar», la limpieza
 * grande: Darío, 12-oct-2026) el armado queda abierto para la próxima tanda del carro; sin `seguir`,
 * se cierra. Lo ya transferido vive en `transfer.transferido` y cada tanda en `transfer.tandas`:
 * 🔴 una prenda nunca viaja dos veces, porque cada tanda manda sólo la diferencia.
 */
async function transferir(sb, res, armado, b, perfil) {
  if (armado.estado !== 'en_curso') return res.status(409).json({ error: 'Esta preparación ya se cerró.', armado })
  const enErp = await transferenciaEnErp(armado.linea)
  const token = GN_TOKENS[armado.store]
  const dep = DEPOSITOS_GN[armado.store]
  if (!enErp && (!token || !dep)) return res.status(500).json({ error: `Falta la clave de Gestión Nube de ${armado.store === 'bdi' ? 'BDI' : 'Zattia'} en el servidor.` })

  const seguir = b.seguir === true
  const previo = armado.transfer || {}
  const transferido = transferidoDe(previo)
  const escaneos = conTransferido(sanearEscaneos(b.escaneos, armado.pedido), transferido)
  const faltantes = sanearFaltantes(b.faltantes, armado.pedido)
  const pendiente = pendienteDeTransferir(escaneos, transferido)
  const items = itemsTransferencia(armado.pedido, pendiente)
  const ahora = new Date().toISOString()
  const ins = insumosMarcados(armado, b)

  if (!items.length) {
    // Todo lo escaneado ya pasó en tandas anteriores: cerrar no llama a GN.
    // «Transferir y continuar» sin nada nuevo, con tandas hechas: la respuesta de la tanda anterior se
    // perdió (internet) y la pantalla reintenta. No hay nada que mandar: se le devuelve cómo está.
    if (seguir && (previo.tandas || []).length) return res.status(200).json({ ok: true, transfer: previo, tanda: null })
    if (!seguir && (previo.tandas || []).length) {
      const { error } = await sb.from('repo_armado').update({ estado: 'transferido', escaneos, faltantes, ...ins, cerrado_en: ahora, actualizado_en: ahora }).eq('id', armado.id).eq('estado', 'en_curso')
      if (error) throw new Error(error.message)
      return res.status(200).json({ ok: true, transfer: previo, tanda: null })
    }
    // Nada escaneado y todo contestado, con algo «No encontrada»: se cierra sin transferencia (Bruno 29-dic-2026).
    if (!seguir && cierraSinEscanear(armado.sentido, armado.pedido, faltantes)) {
      const cerrado = await sb.from('repo_armado').update({ estado: 'transferido', escaneos, faltantes, ...ins, cerrado_en: ahora, actualizado_en: ahora }).eq('id', armado.id).eq('estado', 'en_curso').select('id')
      if (cerrado.error) throw new Error(cerrado.error.message)
      if (!cerrado.data || !cerrado.data.length) return res.status(409).json({ error: 'Esta preparación ya se cerró.' })
      return res.status(200).json({ ok: true, transfer: { ...previo, unidades: 0 }, tanda: null })
    }
    return res.status(400).json({ error: 'No hay nada escaneado para transferir.' })
  }
  const unidades = Object.values(pendiente).reduce((x, n) => x + n, 0)

  // Las fundas para la pared (BDI) van a Exhibición, en su propia transferencia: con lugar y con su etiqueta, o ⛔ sale nada.
  const pedido = conExhib(armado.pedido, b.exhib)
  const destinos = porDestino(pedido, pendiente)
  const fundas = pedido.filter((l) => destinos.exhibicion[l.vid]).map((l) => ({ ref: l.exhib.ref, lugar: l.exhib.lugar, p: Number(l.pid), t: Number(l.sid) }))
  if (fundas.length) {
    if (!enErp) return res.status(409).json({ error: 'Exhibición se transfiere sólo en Areben Gestión.' })
    const falta = faltaExhib(pedido, escaneos)
    if (falta) return res.status(400).json({ error: falta })
  }

  const mayorista = numeroMayorista(armado.sentido)
  if (mayorista) {
    if (!enErp) return res.status(409).json({ error: 'Lo de un pedido mayorista se transfiere sólo en Areben Gestión.' })
    if (!(await documentoEmpezado(`${armado.id}:t${(previo.tandas || []).length + 1}`))) {
      const freno = frenoDeEnvio(await leerDelLocal({ conMotor }), armado.sentido, pendiente)
      if (freno) return res.status(409).json({ error: freno })
    }
  }
  const devolucion = vaAlDeposito(armado.sentido)
  const [desde, hacia] = depositosDelArmado(armado.sentido, dep)
  // Lo que va al documento EN SOMBRA, mientras sirve GN (`documentarTanda`). 🔴 En BDI el motor ⛔ conoce `deposito` y ese documento
  // sale con error, callado (0 documentos de BDI, medido 1-nov): el libro la cuenta por el armado. Por eso ⛔ se corrige acá; la línea
  // ya cortada usa `depositosEnMotor`.
  const [desdeMotor, haciaMotor] = devolucion ? ['local', 'deposito'] : ['deposito', 'local']
  // 🔑 El código del armado (#K3X9AB) va en la descripción: es lo que se busca en GN cuando la
  // transferencia queda sin confirmar, y lo que muestra el cartel de la pantalla.
  const description = `${devolucion ? 'Devolución' : 'Reposición'} ${armado.linea === 'stunned' ? 'Stunned ' : ''}${armado.fecha} · ${perfil.name || armado.persona || ''} · Monitor #${codigoArmado(armado.id)} (${unidades} u)`.slice(0, 250)
  const body = { from_store_id: desde, to_store_id: hacia, date: fechaAR(), description, items: items.map((x) => x.item) }

  // 🔴 El candado: de `en_curso` a `transfiriendo` en UN update condicionado. Si otro clic llegó
  // primero, acá no vuelve ninguna fila y no se llama a GN. Lo que va en esta tanda queda anotado
  // (`enCurso`) por si GN no contesta y hay que resolverlo a mano.
  const tomado = await sb
    .from('repo_armado')
    .update({ estado: 'transfiriendo', escaneos, faltantes, ...ins, ...(fundas.length ? { pedido } : {}), transfer: { ...previo, enCurso: pendiente, seguir, descripcion: description, unidadesEnCurso: unidades }, actualizado_en: ahora })
    .eq('id', armado.id)
    .eq('estado', 'en_curso')
    .select('id')
  if (tomado.error) throw new Error(tomado.error.message)
  if (!tomado.data || !tomado.data.length) return res.status(409).json({ error: 'Esta preparación ya se está transfiriendo.' })

  // 🔴 Anotar cómo salió, con dos reintentos: si la base no contesta, el armado queda en
  // `transfiriendo` y a los 90 s se puede resolver desde la pantalla (`trabado`). Nunca tira: la
  // respuesta de GN tiene que llegar a la pantalla igual.
  const marcar = async (cambios) => {
    for (let intento = 1; intento <= 3; intento++) {
      try {
        const { error } = await sb.from('repo_armado').update({ ...cambios, actualizado_en: new Date().toISOString() }).eq('id', armado.id)
        if (!error) return true
      } catch {
        /* reintenta */
      }
      if (intento < 3) await dormir(500)
    }
    return false
  }
  const sinTanda = { ...previo, enCurso: null, seguir: null, descripcion: null, unidadesEnCurso: null }
  const limite = Date.now() + PLAZO_GN_MS

  if (enErp) {
    // 🔑 Línea cortada (`erp_corte`), sin GN: el documento del motor ES la transferencia. Si falla, ⛔ quedó nada
    // movido que GN no sepa: el armado vuelve a `en_curso` y la pantalla lo dice; con `origen_ref` el reintento retoma el documento.
    const enMotor = depositosEnMotor(armado.store, armado.sentido)
    const quien = perfil.name || armado.persona || 'reposicion'
    // 🔴 Los cambios de Exhibición se marcan ANTES de mover: un lugar ocupado frena acá, sin nada movido.
    let tomadas = null
    if (fundas.length) {
      const r = await conMotor('bdi', 'Reposición › Exhibición', (pg) => tomarPreparadas(pg, fundas, quien)).catch((e) => {
        console.error(`[repo-exhibicion] ${armado.id}: ${e?.message ?? e}`)
        return { status: 502, error: 'No se pudo leer Exhibición (no se movió nada): volvé a intentar.' }
      })
      if (r.status) {
        await marcar({ estado: 'en_curso', error: null, transfer: sinTanda })
        return res.status(r.status).json({ error: r.error })
      }
      tomadas = r
    }
    // Una transferencia por destino. 🔑 Cada una es una tanda, y su `origen_ref` el número de esa tanda: así el libro la reconoce.
    const envios = [{ prendas: destinos.local, hacia: enMotor[1] }, { prendas: destinos.exhibicion, hacia: 'exhibicion' }].filter((x) => Object.keys(x.prendas).length)
    let transfer = { ...sinTanda }
    let tanda = null
    for (const envio of envios) {
      const tandaN = (transfer.tandas || []).length + 1
      const doc = await transferirEnErp({ store: armado.store, linea: armado.linea, armadoId: armado.id, tanda: tandaN, prendas: envio.prendas, desde: enMotor[0], hacia: envio.hacia, // Lo de un mayorista queda «En camino» hasta que el Depósito toca Recibir (Bruno 28-dic).
        recibir: mayorista ? 'en_destino' : recibirDe(armado.linea), usuario: quien })
      if (!doc.ok) {
        // Exhibición va última: si algo falla, sus cambios vuelven a esperar al Depósito.
        if (tomadas) await conMotor('bdi', 'Reposición › Exhibición', (pg) => soltarPreparadas(pg, tomadas)).catch((e) => console.error(`[repo-exhibicion] soltar ${armado.id}: ${e?.message ?? e}`))
        await marcar({ estado: 'en_curso', error: null, transfer })
        console.error(`[repo-erp] ${armado.id} t${tandaN}: ${doc.error}`)
        return res.status(502).json({ error: tanda ? `Lo del Local ya se transfirió (T-${tanda.erp}). Falta Exhibición: volvé a transferir. ${doc.error}` : `No se pudo registrar la transferencia en Areben Gestión (no se movió nada): ${doc.error}` })
      }
      const n = Object.values(envio.prendas).reduce((x, y) => x + y, 0)
      tanda = { transfer_id: null, movement_id: null, erp: doc.numero, unidades: n, hora: new Date().toISOString(), prendas: envio.prendas, desde: enMotor[0], hacia: envio.hacia }
      const nuevoTransferido = sumar(transferidoDe(transfer), envio.prendas)
      transfer = { tandas: [...(transfer.tandas || []), tanda], transferido: nuevoTransferido, transfer_id: null, erp: doc.numero, unidades: Object.values(nuevoTransferido).reduce((x, y) => x + y, 0), enCurso: null, seguir: null, descripcion: null, unidadesEnCurso: null }
    }
    await marcar(seguir ? { estado: 'en_curso', transfer, error: null } : { estado: 'transferido', transfer, error: null, cerrado_en: new Date().toISOString() })
    if (mayorista) await avisarAlLocalAhora()
    if (enMotor[1] === 'local' && Object.keys(destinos.local).length) await marcarLlegados({ linea: armado.linea, llegaron: destinos.local, usuario: perfil.name || armado.persona }, { conMotor })
    return res.status(200).json({ ok: true, transfer, tanda })
  }

  let resp
  let datos = null
  try {
    // Sólo el 429 se reintenta: GN avisa que no hizo nada. Cualquier otra cosa puede haberla hecho.
    // Cada intento tiene su tope (`AbortSignal.timeout`) y entre todos no pasan de `PLAZO_GN_MS`.
    for (let intento = 1; intento <= 3; intento++) {
      resp = await fetch(`${GN_BASE}/inventario/transferencia`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Math.max(1000, limite - Date.now())),
      })
      if (resp.status !== 429 || intento === 3) break
      const espera = Math.min(Math.max(Number(resp.headers.get('retry-after')) || 5, 2), 10) * 1000
      // Sin tiempo para esperar y reintentar: se contesta el 429 (GN no hizo nada).
      if (Date.now() + espera + 3000 > limite) break
      await dormir(espera)
    }
    datos = await resp.json().catch(() => null)
  } catch (e) {
    const tardo = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')
    await marcar({ estado: 'revisar', error: tardo ? `Gestión Nube no contestó en ${PLAZO_GN_MS / 1000} s` : `Se cortó la conexión con Gestión Nube: ${e instanceof Error ? e.message : e}` })
    return res.status(502).json({ error: 'Sin respuesta de Gestión Nube. Verificá si la transferencia figura antes de seguir.', estado: 'revisar' })
  }

  if (resp.ok && datos && (datos.executed === true || datos.transfer_id)) {
    // 🔑 `prendas`, `desde` y `hacia`: el libro de stock lee cada tanda prenda por prenda (con varias
    // tandas, `transferido` sólo da el acumulado y ya no se sabe qué viajó en cuál).
    const tanda = { transfer_id: datos.transfer_id ?? null, movement_id: datos.movement_id ?? null, unidades, hora: new Date().toISOString(), prendas: pendiente, desde, hacia }
    const nuevoTransferido = sumar(transferido, pendiente)
    const transfer = {
      tandas: [...(previo.tandas || []), tanda],
      transferido: nuevoTransferido,
      // Lo que lee la pantalla de un vistazo: la última transferencia y el total.
      transfer_id: tanda.transfer_id,
      unidades: Object.values(nuevoTransferido).reduce((x, n) => x + n, 0),
      enCurso: null,
      seguir: null,
      descripcion: null,
      unidadesEnCurso: null,
    }
    await marcar(seguir ? { estado: 'en_curso', transfer, error: null } : { estado: 'transferido', transfer, error: null, cerrado_en: new Date().toISOString() })
    // El documento del motor, en sombra (api/_repo-documento.js): ⛔ lanza ni frena la respuesta; si falla, la tanda sigue contando por el armado.
    const doc = await documentarTanda({ store: armado.store, linea: armado.linea, armadoId: armado.id, tanda: transfer.tandas.length, prendas: pendiente, desde: desdeMotor, hacia: haciaMotor, gnTransferId: tanda.transfer_id, usuario: perfil.name || armado.persona || 'reposicion' })
    if (doc.error) console.error(`[repo-documento] ${armado.id} t${transfer.tandas.length}: ${doc.error}`)
    return res.status(200).json({ ok: true, transfer, tanda })
  }

  if (resp.status === 422 && datos && Array.isArray(datos.items)) {
    // Atómica: no movió nada. Se vuelve a `en_curso` con los renglones rechazados, para sacarlos.
    const rechazados = []
    datos.items.forEach((it, i) => {
      if (it && it.status === 'error' && items[i]) rechazados.push({ vid: items[i].vid, reason: it.reason || null })
    })
    await marcar({ estado: 'en_curso', error: null, transfer: sinTanda })
    return res.status(422).json({ error: 'Gestión Nube rechazó estos productos. No se transfirió nada.', rechazados })
  }

  if (resp.status === 429) {
    await marcar({ estado: 'en_curso', error: null, transfer: sinTanda })
    return res.status(429).json({ error: 'Gestión Nube está ocupado. No se transfirió nada: reintentá en un minuto.' })
  }

  if (resp.status === 401 || resp.status === 403) {
    await marcar({ estado: 'en_curso', error: null, transfer: sinTanda })
    return res.status(502).json({ error: 'Sin permiso para transferir en Gestión Nube. No se transfirió nada.' })
  }

  const msg = (datos && (datos.message || datos.error)) || `HTTP ${resp.status}`
  await marcar({ estado: 'revisar', error: `Respuesta inesperada de Gestión Nube: ${String(msg).slice(0, 300)}` })
  return res.status(502).json({ error: 'Respuesta inesperada de Gestión Nube. Verificá si la transferencia figura antes de seguir.', estado: 'revisar' })
}
