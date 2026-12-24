/**
 * LA CUENTA DEL CIERRE DE UNA CAJA, leída de donde está, y su AJUSTE cuando una corrección mueve una caja ya CERRADA (Bruno 24-dic-2026).
 * ⛔ Archivo `_`: NO es una ruta. Salió de `api/_caja.js` para que `api/_erp.js` (las correcciones de la ficha) use LA MISMA cuenta.
 * La regla pura vive en `lib/caja/cierre.core.js`.
 *
 * Bruno 24-dic: se ajusta solo al guardar la corrección · lo ajusta todo el que corrige · lo contado y el arqueo ⛔ cambian · si el ajuste
 * falla, la corrección queda y la caja figura «Sin ajustar» en ERP › Ventas › Cajas.
 */
import { GN_BASE, dormir, gnFetch } from './_gn.js'
import { cortesDeCaja } from './_caja-corte.js'
import { lineasErpDeStore, todoEnErp } from '../lib/caja/corte-caja.core.js'
import { diaArgentino } from '../lib/envios/portal.core.js'
import { fechaLocal } from '../lib/caja/gn.core.js'
import { codigoArqueo } from '../lib/caja/arqueo.core.js'
import { faltaColumnaDeposito } from '../lib/caja/puesto.core.js'
import { anuladasEnGN, cobrosDeERP, cobrosDeGN, conCobrosVigentes, diferenciasEnEfectivo, recalcularCierre, resumenTurno, ventasSinAjustar } from '../lib/caja/cierre.core.js'

const DIA_MS = 86_400_000
export const cabeceras = (token) => ({ Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' })
export const COLS_MOV = 'id, tipo, monto, motivo, usuario, usuario_cuenta, creado_en, anulado_en, anulado_por, anulado_motivo'
export const COLS_TURNO = 'id, abierto_en, abierto_por, abierto_por_usuario, fondo, cerrado_en, cerrado_por, contado, esperado, resumen, nota, conteos'

// Los cobros de GN del turno (W3b): el filtro de fechas de `GET /ventas` es por el día de la VENTA,
// ⛔ del cobro, y el pedido web se paga al retirar: 16 de 22 cobros en efectivo de pedidos web se
// cargaron OTRO día que la venta, hasta 5 después (medido el 4-oct sobre 60 días) ⇒ 10 días atrás.
// 🔴 19-oct: ⛔ alcanzaba. El pedido web #7170 (venta del 5-oct) se cobró en efectivo el 16-oct, 11 días
// después: quedó afuera del esperado y el cierre de la tarde dio SOBRA $24.976 (con él, −$116). Hay
// pedidos de retiro sin pagar desde el 1-oct ⇒ 45 días: 1 página de Efectivo y 3 de Feria, ~4,5 s (medido 19-oct).
const DIAS_COBROS_GN = 45
/** 60 s por instancia y por turno: la pantalla del turno ⛔ le gasta el cupo a GN. El cierre lee fresco. */
let cacheCobrosGN = null
/** Lo mismo para las anuladas en GN (A12): una lectura de `ventas/obtener` por día del turno. */
let cacheAnuladas = null
export const olvidarLecturasDelCierre = () => { cacheCobrosGN = null; cacheAnuladas = null }

/**
 * Una lectura de GN para el turno. 🔴 GN corta a **2 consultas por segundo, COMPARTIDAS con la casa** (el
 * POS, los syncs): un 429 con `retry-after: 1` (medido el 13-oct) ⛔ es «GN no contestó». Con un solo
 * intento, el cierre frenaba en las dos cajas con GN contestando bien. Se espera lo que dice (1 a 5 s) y
 * se reintenta, hasta 4 veces: ⛔ más, que el techo de la función es 30 s.
 */
async function gnLeerTurno(url, tok) {
  for (let intento = 1; ; intento++) {
    const r = await gnFetch(url, { headers: cabeceras(tok) }, 1)
    if (r.status !== 429 || intento >= 4) return r
    await dormir(Math.min(Math.max(Number(r.headers?.get?.('retry-after')) || 1, 1), 5) * 1000)
  }
}

export async function leerJson(r) {
  const t = await r.text()
  try { return JSON.parse(t) } catch { return t.slice(0, 300) }
}

/**
 * @param {{ sb: any, store: string, token?: string|null, tokenLectura?: string|null, leerConfig: () => Promise<{ reglas: any }>, cuentasGN?: () => Promise<Array<{ id: number, nombre: string }>> }} x
 */
export function lecturaDelCierre({ sb, store, token = null, tokenLectura = null, leerConfig, cuentasGN = async () => [] }) {
  /**
   * El efectivo cobrado en GN dentro del turno que ⛔ es venta presencial (W3b). `null` si GN ⛔ contesta:
   * el turno se muestra igual y dice que faltan.
   */
  async function cobrosGNDelTurno(turno, reglas, fresco, cortes) {
    if (turno.deposito === 'evento') return []   // el evento cobra sólo Stunned, en el ERP: ⛔ hay GN que mirar
    // 🔑 Todas las líneas de esta Caja ya estaban en el ERP al abrirla (`erp_corte`): GN ⛔ tiene ventas de este local, y
    // el día que se apague leerlo frenaría el cierre. Sin saber los cortes (`null`), GN como siempre.
    if (cortes && todoEnErp(cortes, store, new Date(turno.abierto_en))) return []
    const ahora = Date.now()
    if (!fresco && cacheCobrosGN && cacheCobrosGN.turno === turno.id && ahora - cacheCobrosGN.en < 60_000) return cacheCobrosGN.datos
    const cuentas = Object.entries(reglas.cuentas || {}).filter(([, r]) => r && r.efectivo).map(([id]) => Number(id))
    const tok = tokenLectura || token
    try {
      const ventas = []
      for (const cuenta of cuentas) {
        for (let pag = 1; pag <= 5; pag++) {
          const qs = new URLSearchParams({
            account_id: String(cuenta), include_payments: '1', per_page: '200', page: String(pag),
            dateFrom: diaArgentino(Date.parse(turno.abierto_en) - DIAS_COBROS_GN * DIA_MS), dateTo: diaArgentino(ahora),
          })
          const r = await gnLeerTurno(`${GN_BASE}/ventas?${qs}`, tok)
          if (!r.ok) throw new Error(`GN ${r.status}`)
          const d = await leerJson(r)
          ventas.push(...(d && Array.isArray(d.data) ? d.data : []))
          if (!(d && d.meta && d.meta.has_more_pages)) break
          // Auditoría (11-oct): cortaba en 5 páginas CALLADO. Leído a medias es ⛔ leído: el cierre frena.
          if (pag === 5) throw new Error('más de 5 páginas de cobros')
        }
      }
      // Las de la Caja entre las que cobraron en el turno (cualquier turno: una reintentada lleva la hora del
      // reintento). Por NÚMERO de GN y ⛔ por ventana de fechas: 45 días de la Caja pasan las 1.000 filas
      // que PostgREST corta callado.
      const hasta = turno.cerrado_en || new Date(ahora).toISOString()
      const candidatas = [...new Set(cobrosDeGN({ ventas, desde: turno.abierto_en, hasta, cuentas, deCaja: [] }).map((c) => c.venta).filter((n) => n != null))]
      let deCaja = []
      if (candidatas.length) {
        const propias = await sb.from('caja_venta').select('gn_sale_id').in('gn_number', candidatas).not('gn_sale_id', 'is', null)
        if (propias.error) throw new Error(propias.error.message)
        deCaja = (propias.data || []).map((v) => Number(v.gn_sale_id))
      }
      const datos = cobrosDeGN({ ventas, desde: turno.abierto_en, hasta, cuentas, deCaja })
      cacheCobrosGN = { turno: turno.id, en: ahora, datos }
      return datos
    } catch {
      return null
    }
  }

  /**
   * El efectivo de los pedidos web que se cobraron en el turno y nacen en el ERP, ⛔ en GN (Stunned desde el 29-oct): los de
   * cada línea de esta Caja que ya cortó (`erp_corte`: BDI 15/16-nov, Zattia 23-nov). Ninguna ⇒ `[]`. `null` si la base o
   * los cortes ⛔ contestan: ⛔ suman y el cierre frena, como con GN. Las ventas del ERP viven en la base de la marca, la misma
   * de `caja_venta`.
   */
  async function cobrosERPDelTurno(turno, cortes) {
    // Los pedidos de TN cobrados van al cierre del LOCAL, ⛔ al del evento.
    if (turno.deposito === 'evento') return []
    if (!cortes) return null
    const lineas = lineasErpDeStore(cortes, store)
    if (!lineas.length) return []
    const hasta = turno.cerrado_en || new Date().toISOString()
    const { data, error } = await sb.from('venta')
      .select('id, numero, estado, origen, tipo, prueba, ocurrida_en, detalle')
      // Los pedidos de TN y los CAMBIOS de la Caja (7-dic: su efectivo está en el cajón y ⛔ tienen `caja_venta`).
      .in('marca', lineas).or('origen.eq.tn,and(origen.eq.caja,tipo.eq.cambio)').eq('estado', 'confirmada').eq('prueba', false)
      .gte('ocurrida_en', turno.abierto_en).lt('ocurrida_en', hasta).limit(500)
    if (error) return null
    // La DIFERENCIA de un «Cambiar producto» cobrada (o devuelta) en efectivo está en el cajón del día en que se cobró, ⛔ el de la
    // venta (Bruno 14-dic: si retira, la paga al retirar).
    const deDif = await diferenciasDelTurno(lineas, turno.abierto_en, hasta)
    if (!deDif) return null
    if (!(data || []).length) return deDif
    const aparte = await sb.from('venta_diferencia').select('venta_pago_id').in('que', ['cobro', 'devolucion']).in('venta_id', data.map((v) => v.id))
    if (aparte.error && !sinTabla(aparte.error)) return null
    const deLaDiferencia = new Set((aparte.data || []).map((x) => x.venta_pago_id))
    // 🔴 El pago como VALE HOY (`venta_pago_vigente`, ⛔ `venta_pago`): «Corregir medio» ⛔ edita el pago, agrega una corrección.
    // Eligió «Efectivo» en TN y pagó con tarjeta ⇒ corregido, ⛔ suma al cajón.
    const pagos = await sb.from('venta_pago_vigente').select('id, venta_id, monto, cuenta_cobro_id').in('venta_id', data.map((v) => v.id))
    if (pagos.error) return null
    pagos.data = (pagos.data || []).filter((p) => !deLaDiferencia.has(p.id))
    const ids = [...new Set((pagos.data || []).map((p) => p.cuenta_cobro_id))]
    const cuentas = ids.length ? await sb.from('cuenta_cobro').select('id, medio').in('id', ids) : { data: [] }
    if (cuentas.error) return null
    const medio = new Map((cuentas.data || []).map((c) => [c.id, c.medio]))
    const ventas = data.map((v) => ({ ...v, venta_pago: (pagos.data || []).filter((p) => p.venta_id === v.id).map((p) => ({ monto: p.monto, cuenta: { medio: medio.get(p.cuenta_cobro_id) ?? null } })) }))
    return [...cobrosDeERP({ ventas, desde: turno.abierto_en, hasta }), ...deDif]
  }
  /** La tabla de las diferencias todavía ⛔ está (antes de la migración del motor). */
  const sinTabla = (e) => e.code === '42P01' || e.code === 'PGRST205'
  /** Las diferencias cobradas o devueltas EN EFECTIVO en el turno. `null` si la base ⛔ contesta (el cierre frena). */
  async function diferenciasDelTurno(lineas, desde, hasta) {
    const d = await sb.from('venta_diferencia').select('venta_pago_id, en, detalle, venta:venta_id(numero, detalle)').in('marca', lineas).in('que', ['cobro', 'devolucion']).eq('prueba', false)
      .gte('en', desde).lt('en', hasta).limit(500)
    if (d.error) return sinTabla(d.error) ? [] : null
    if (!(d.data || []).length) return []
    const p = await sb.from('venta_pago_vigente').select('id, monto, cuenta_cobro_id').in('id', d.data.map((x) => x.venta_pago_id))
    if (p.error) return null
    const c = await sb.from('cuenta_cobro').select('id, medio').in('id', [...new Set(p.data.map((x) => x.cuenta_cobro_id))])
    if (c.error) return null
    return diferenciasEnEfectivo({ diferencias: d.data, pagos: p.data, cuentas: c.data })
  }

  /**
   * Las ventas del turno con sus cobros como valen HOY (`venta_pago_vigente`), sólo las que tienen una corrección. `sin`: las que ⛔ se
   * pudieron poner al día (o `['?']` si la base ⛔ contesta): con algo ahí, el cierre ⛔ se rehace.
   */
  async function cobrosCorregidos(turno, ventas, reglas) {
    const enErp = new Map(ventas.filter((v) => v.estado === 'en_erp').map((v) => [String(v.id), v]))
    if (!enErp.size) return { ventas, sin: [] }
    const k = await sb.from('venta_pago_correccion').select('venta_id').gte('creada_en', turno.abierto_en).limit(1000)
    if (k.error) return { ventas, sin: sinTabla(k.error) ? [] : ['?'] }
    if (!(k.data || []).length) return { ventas, sin: [] }
    const w = await sb.from('venta').select('id, origen_ref').in('id', [...new Set(k.data.map((x) => x.venta_id))]).eq('origen', 'caja').eq('tipo', 'venta')
    if (w.error) return { ventas, sin: ['?'] }
    const deCaja = new Map(w.data.filter((x) => enErp.has(String(x.origen_ref))).map((x) => [x.id, String(x.origen_ref)]))
    if (!deCaja.size) return { ventas, sin: [] }
    const ids = [...deCaja.keys()]
    const [antes, ahora] = await Promise.all(['venta_pago', 'venta_pago_vigente'].map((t) => sb.from(t).select('id, venta_id, monto, cuenta_cobro_id').in('venta_id', ids)))
    if (antes.error || ahora.error) return { ventas, sin: ['?'] }
    const c = await sb.from('cuenta_cobro').select('id, medio, nombre, gn_cuenta_id').in('id', [...new Set([...antes.data, ...ahora.data].map((p) => p.cuenta_cobro_id))])
    if (c.error) return { ventas, sin: ['?'] }
    const cuenta = new Map(c.data.map((x) => [x.id, x]))
    const con = (p) => p && { monto: Number(p.monto), medio: cuenta.get(p.cuenta_cobro_id)?.medio ?? null, nombre: cuenta.get(p.cuenta_cobro_id)?.nombre ?? null, gn: Number(cuenta.get(p.cuenta_cobro_id)?.gn_cuenta_id) || null }
    const cambios = antes.data.map((p) => ({ ventaCaja: deCaja.get(p.venta_id), antes: con(p), ahora: con(ahora.data.find((x) => x.id === p.id)) }))
      .filter((x) => x.ahora && (x.antes.monto !== x.ahora.monto || x.antes.medio !== x.ahora.medio || x.antes.gn !== x.ahora.gn))
    return conCobrosVigentes({ ventas, cambios, reglas })
  }

  /**
   * Las ventas del turno que GN ya ⛔ tiene (A12): una anulada a mano en GN desaparece de `ventas/obtener`.
   * Se leen ENTEROS los días de las ventas `en_gn` del turno; ⛔ se pudo ⇒ `null` (el cierre frena).
   */
  async function anuladasDelTurno(turno, ventas, fresco) {
    const ahora = Date.now()
    if (!fresco && cacheAnuladas && cacheAnuladas.turno === turno.id && ahora - cacheAnuladas.en < 60_000) return cacheAnuladas.datos
    const enGN = ventas.filter((v) => v.estado === 'en_gn' && Number(v.gn_sale_id) > 0)
    const dias = [...new Set(enGN.map((v) => fechaLocal(new Date(v.creada_en))))]
    const tok = tokenLectura || token
    try {
      const ids = []
      for (const dia of dias) {
        for (let pag = 1; ; pag++) {
          if (pag > 5) throw new Error('más de 5 páginas de ventas en un día')
          const r = await gnLeerTurno(`${GN_BASE}/ventas/obtener?from=${dia}&to=${dia}&per_page=200&page=${pag}`, tok)
          if (!r.ok) throw new Error(`GN ${r.status}`)
          const d = await leerJson(r)
          if (!d || !Array.isArray(d.data)) throw new Error('GN contestó otra cosa')
          ids.push(...d.data.map((x) => Number(x && x.id)))
          if (!(d.meta && d.meta.has_more_pages)) break
        }
      }
      const datos = anuladasEnGN({ ventas: enGN, idsGN: ids })
      cacheAnuladas = { turno: turno.id, en: ahora, datos }
      return datos
    } catch {
      return null
    }
  }

  /** El turno con lo que cobró, por cuenta, y sus movimientos. Los nombres de las cuentas, los de GN si contesta. */
  async function conResumen(turno, fresco = false) {
    const [ventas, movs, { reglas }] = await Promise.all([
      sb.from('caja_venta').select('id, estado, renglones, pagos, total, creada_en, gn_sale_id, gn_number, erp_numero, a_mano, anulada').eq('turno_id', turno.id).limit(2000),
      sb.from('caja_turno_mov').select(COLS_MOV).eq('turno_id', turno.id).order('creado_en', { ascending: true }),
      leerConfig(),
    ])
    if (ventas.error) throw new Error(ventas.error.message)
    if (movs.error) throw new Error(movs.error.message)
    const nombres = {}
    try {
      for (const c of await cuentasGN()) if (c.nombre) nombres[c.id] = c.nombre
    } catch { /* caen los nombres de las reglas */ }
    // De a una, ⛔ en paralelo: las dos juntas ya pasaban las 2 consultas por segundo de GN.
    const cortes = await cortesDeCaja(store).catch((e) => { console.error('[caja] erp_corte:', e && e.message); return null })
    const cobrosGN = await cobrosGNDelTurno(turno, reglas, fresco, cortes)
    const anuladasGN = await anuladasDelTurno(turno, ventas.data || [], fresco)
    const cobrosERP = await cobrosERPDelTurno(turno, cortes)
    // 🔴 24-dic: una venta corregida (forma de pago o monto) ⛔ cambia `caja_venta.pagos` ⇒ se le ponen los cobros como valen HOY.
    const vigentes = await cobrosCorregidos(turno, ventas.data || [], reglas)
    const resumen = resumenTurno({ turno, ventas: vigentes.ventas, movs: movs.data || [], reglas, nombres, cobrosGN, cobrosERP, anuladasGN })
    // 🔑 Todas las líneas de esta Caja ya estaban en el ERP al abrirla (BDI desde su corte): GN ⛔ cuenta nada y la pantalla
    // ⛔ lo nombra. Sin saber los cortes (`null`), como siempre.
    resumen.soloErp = !!cortes && todoEnErp(cortes, store, new Date(turno.abierto_en))
    resumen.vigentes = true // esta foto cuenta los cobros como valen hoy (`ventasSinAjustar`)
    if (vigentes.sin.length) resumen.sinCorregir = vigentes.sin
    // `salidas` sigue siendo el nombre de la lista (la pantalla la lee así): son TODOS los movimientos.
    return { ...turno, resumen, salidas: movs.data || [] }
  }

  const codigoDe = (t) => codigoArqueo(store, t.numero) ?? 'cerrada'

  /** La caja del LOCAL abierta a esa hora (como la busca el cierre), o la abierta ahora si ⛔ se dice hora. null si ninguna. */
  async function turnoDe(en = null) {
    let q = sb.from('caja_turno').select('id, numero, deposito, abierto_en, cerrado_en, contado, esperado').eq('store', store)
    q = en ? q.lte('abierto_en', en).or(`cerrado_en.is.null,cerrado_en.gt.${en}`) : q.is('cerrado_en', null)
    const { data, error } = await q.order('abierto_en', { ascending: false }).limit(5)
    if (error) throw new Error(error.message)
    return (data || []).find((t) => t.deposito !== 'evento') ?? null
  }

  /**
   * El EFECTIVO que esta venta pone en cada caja, como lo cuenta el cierre: una venta de la Caja, en su turno; un pedido web o un cambio,
   * en la caja abierta a esa hora; la diferencia de un «Cambiar producto», en la del día en que se cobró.
   * @returns {Promise<Array<{ turno: any, efectivo: number, principal: boolean, deCaja: boolean, numero: number }>>}
   */
  async function aportesDeVenta(ventaId) {
    const { data: v, error } = await sb.from('venta').select('id, numero, origen, tipo, origen_ref, estado, prueba, ocurrida_en, detalle').eq('id', ventaId).maybeSingle()
    if (error) throw new Error(error.message)
    if (!v || v.prueba) return []
    const deCaja = v.origen === 'caja' && v.tipo === 'venta'
    if (!deCaja && v.origen !== 'tn' && !(v.origen === 'caja' && v.tipo === 'cambio')) return []
    const [p, d, cv] = await Promise.all([
      sb.from('venta_pago_vigente').select('id, monto, cuenta_cobro_id').eq('venta_id', v.id),
      sb.from('venta_diferencia').select('venta_pago_id, en, detalle').eq('venta_id', v.id).in('que', ['cobro', 'devolucion']),
      deCaja ? sb.from('caja_venta').select('turno_id, anulada').eq('id', String(v.origen_ref)).maybeSingle() : { data: null, error: null },
    ])
    if (p.error || cv.error || (d.error && !sinTabla(d.error))) throw new Error((p.error || cv.error || d.error).message)
    const ids = [...new Set((p.data || []).map((x) => x.cuenta_cobro_id))]
    const c = ids.length ? await sb.from('cuenta_cobro').select('id, medio').in('id', ids) : { data: [] }
    if (c.error) throw new Error(c.error.message)
    const efectivo = new Set(c.data.filter((x) => x.medio === 'efectivo').map((x) => x.id))
    const suma = (l) => Math.round(l.filter((x) => efectivo.has(x.cuenta_cobro_id)).reduce((s, x) => s + Number(x.monto), 0) * 100) / 100
    const difs = new Map((d.data || []).map((x) => [x.venta_pago_id, x]))
    const out = []
    const sumar = (turno, monto, principal) => {
      if (!turno) return
      const ya = out.find((x) => x.turno.id === turno.id)
      if (ya) { ya.efectivo = Math.round((ya.efectivo + monto) * 100) / 100; ya.principal ||= principal } else out.push({ turno, efectivo: monto, principal, deCaja, numero: Number(v.numero) })
    }
    const propios = (p.data || []).filter((x) => !difs.has(x.id))
    if (deCaja) {
      if (cv.data?.turno_id) {
        const t = await sb.from('caja_turno').select('id, numero, abierto_en, cerrado_en, contado, esperado').eq('id', cv.data.turno_id).maybeSingle()
        if (t.error) throw new Error(t.error.message)
        sumar(t.data, cv.data.anulada && !cv.data.anulada.en_caja ? 0 : suma(propios), true)
      }
    } else if (v.detalle?.tn?.cobro_en !== 'envios') sumar(await turnoDe(new Date(v.ocurrida_en).toISOString()), v.estado === 'confirmada' ? suma(propios) : 0, true)
    for (const x of p.data || []) if (difs.has(x.id) && !difs.get(x.id).detalle?.entrega) sumar(await turnoDe(new Date(difs.get(x.id).en).toISOString()), suma([x]), false)
    return out
  }

  /** Lo que la ficha necesita para mostrar cómo queda la caja (`CierreDeVenta`, `lib/erp/ajuste-cierre.core.js`). null si ⛔ entró en ninguna o si falla. */
  async function cierreParaLaFicha(ventaId) {
    try {
      const [aportes, hoy] = await Promise.all([aportesDeVenta(ventaId), turnoDe()])
      const a = aportes.find((x) => x.principal)
      if (!a || (a.turno.cerrado_en && a.turno.contado == null)) return null
      const abierta = !a.turno.cerrado_en
      return { codigo: codigoDe(a.turno), abierta, esperado: abierta ? null : Number(a.turno.esperado), contado: abierta ? null : Number(a.turno.contado), efectivo: a.efectivo, hoy: hoy ? codigoDe(hoy) : null, deCaja: a.deCaja }
    } catch (e) {
      console.error('[caja] cierre para la ficha:', e && e.message)
      return null
    }
  }

  /**
   * Rehace un cierre con lo de HOY (`recalcularCierre`). Sin `guardar`, sólo qué cambiaría. Con `delta` (el ajuste solo, al corregir una
   * venta), se guarda ÚNICAMENTE si el esperado se mueve en eso: si la caja traía otra diferencia sin ajustar ⛔ se arrastra callada.
   */
  async function rehacerCierre(id, { guardar = false, por = null, porUsuario = null, delta = null } = {}) {
    let r = await sb.from('caja_turno').select(`${COLS_TURNO}, deposito`).eq('id', id).eq('store', store).maybeSingle()
    if (r.error && faltaColumnaDeposito(r.error)) r = await sb.from('caja_turno').select(COLS_TURNO).eq('id', id).eq('store', store).maybeSingle()
    if (r.error) throw new Error(r.error.message)
    const t = r.data
    if (!t) return { status: 404, error: 'Esa caja no existe.' }
    if (!t.cerrado_en || t.contado == null) return { status: 409, error: 'Esa caja todavía está abierta: se recalcula al cerrarla.' }
    const con = await conResumen(t, true)
    // Con algo sin leer, el esperado nuevo saldría MAL: ⛔ se guarda a medias.
    if (con.resumen.cobrosGN === null || con.resumen.anuladasGN === null || con.resumen.cobrosERP === null) {
      return { status: 409, error: 'Gestión Nube o Areben Gestión no contestaron: sin eso el cierre saldría mal. Reintentar en un minuto.' }
    }
    if (con.resumen.sinCorregir) return { status: 409, error: 'No se pudo leer el cobro de una venta corregida: sin eso el cierre saldría mal.' }
    const rc = recalcularCierre({ turno: t, con, por, porUsuario, en: new Date().toISOString() })
    const vista = { antes: rc.antes, despues: rc.despues, cambia: rc.cambia, efectivoAntes: (t.resumen && t.resumen.efectivo) || null, efectivoDespues: rc.foto.resumen.efectivo }
    if (!guardar) return vista
    if (delta != null && Math.abs(rc.despues.esperado - rc.antes.esperado - delta) > 0.01) return { status: 409, error: 'La caja tiene otra diferencia sin ajustar.', ...vista }
    if (!rc.cambia) return delta != null ? vista : { status: 409, error: 'El cierre ya está al día: no hay nada que recalcular.', ...vista }
    // Si otro lo recalculó en el medio, ⛔ se pisa: se vuelve a mirar.
    const up = await sb.from('caja_turno').update(rc.foto).eq('id', id).eq('esperado', t.esperado).not('cerrado_en', 'is', null).select(COLS_TURNO).maybeSingle()
    if (up.error) throw new Error(up.error.message)
    if (!up.data) return { status: 409, error: 'Otra persona acaba de cambiar ese cierre. Recargá la lista.' }
    return { ...vista, turno: up.data }
  }

  /**
   * EL AJUSTE SOLO: después de corregir la venta, rehace las cajas CERRADAS donde puso plata. `antes` = `aportesDeVenta` de antes de
   * corregir. ⛔ Tira nunca: la corrección ya está hecha. Devuelve las cajas que se tocaron y si quedaron al día.
   */
  async function ajustarPorVenta({ ventaId, antes, por, porUsuario }) {
    const out = []
    try {
      const ahora = await aportesDeVenta(ventaId)
      const cajas = new Map([...antes, ...ahora].map((x) => [x.turno.id, x.turno]))
      const de = (l, id) => l.find((x) => x.turno.id === id)?.efectivo ?? 0
      for (const [id, turno] of cajas) {
        if (!turno.cerrado_en) continue
        const delta = Math.round((de(ahora, id) - de(antes, id)) * 100) / 100
        const r = await rehacerCierre(id, { guardar: true, por, porUsuario, delta }).catch((e) => ({ status: 500, error: e.message }))
        if (r.status) console.error(`[caja] ${codigoDe(turno)} sin ajustar (venta ${ventaId}): ${r.error}`)
        if (delta || !r.status) out.push({ codigo: codigoDe(turno), ajustada: !r.status })
      }
    } catch (e) {
      console.error(`[caja] ajuste del cierre (venta ${ventaId}):`, e && e.message)
      for (const x of antes) if (x.turno.cerrado_en && x.efectivo) out.push({ codigo: codigoDe(x.turno), ajustada: false })
    }
    return out
  }

  /**
   * Las filas con `sin_ajustar: { ventas }` en las cajas cerradas donde una corrección o una cancelación POSTERIOR al cierre (o a su último
   * recálculo) movió efectivo y el cierre ⛔ la tomó. Se DEDUCE, ⛔ se guarda. Si la base ⛔ contesta, la lista sale igual sin eso.
   */
  async function conSinAjustar(filas) {
    try {
      const cerradas = filas.filter((t) => t && t.cerrado_en && t.contado != null)
      if (!cerradas.length) return filas
      const desde = cerradas.map((t) => t.abierto_en).sort((a, b) => Date.parse(a) - Date.parse(b))[0]
      const [k, a, dep] = await Promise.all([
        sb.from('venta_pago_correccion').select('venta_id, venta_pago_id, creada_en, medio_antes, monto_antes').gte('creada_en', desde).limit(1000),
        sb.from('venta_anulacion').select('venta_id, anulada_en').gte('anulada_en', desde).limit(1000),
        sb.from('caja_turno').select('id, deposito').in('id', cerradas.map((t) => t.id)),
      ])
      if (k.error || a.error) throw new Error((k.error || a.error).message)
      const evento = new Set((dep.data || []).filter((t) => t.deposito === 'evento').map((t) => t.id))
      const tocadas = [...new Set([...k.data, ...a.data].map((x) => x.venta_id))]
      if (!tocadas.length) return filas
      // ⛔ `venta:venta_id(…)` acá: `venta_anulacion` tiene más de una relación con `venta` y PostgREST la rechaza (medido 24-dic, BDI).
      const w = await sb.from('venta').select('id, numero, origen, tipo, origen_ref, ocurrida_en, prueba, detalle').in('id', tocadas).in('origen', ['caja', 'tn'])
      if (w.error) throw new Error(w.error.message)
      const ventas = new Map(w.data.filter((v) => !v.prueba && v.detalle?.tn?.cobro_en !== 'envios').map((v) => [v.id, v]))
      if (!ventas.size) return filas
      const ids = [...ventas.keys()], refs = [...ventas.values()].filter((v) => v.origen === 'caja' && v.tipo === 'venta').map((v) => String(v.origen_ref))
      const [p, d, cv] = await Promise.all([
        sb.from('venta_pago_vigente').select('id, venta_id, monto, cuenta_cobro_id').in('venta_id', ids),
        sb.from('venta_diferencia').select('venta_pago_id, en, detalle').in('venta_id', ids).in('que', ['cobro', 'devolucion']),
        refs.length ? sb.from('caja_venta').select('id, turno_id, anulada').in('id', refs) : { data: [] },
      ])
      if (p.error || cv.error || (d.error && !sinTabla(d.error))) throw new Error((p.error || cv.error || d.error).message)
      const c = await sb.from('cuenta_cobro').select('id, medio').in('id', [...new Set(p.data.map((x) => x.cuenta_cobro_id))])
      if (c.error) throw new Error(c.error.message)
      const medio = new Map(c.data.map((x) => [x.id, x.medio])), difs = new Map((d.data || []).map((x) => [x.venta_pago_id, x])), deLaCaja = new Map(cv.data.map((x) => [String(x.id), x]))
      const anulada = new Map(a.data.map((x) => [x.venta_id, x.anulada_en]))
      const aLas = (en) => cerradas.find((t) => !evento.has(t.id) && Date.parse(t.abierto_en) <= Date.parse(en) && Date.parse(en) < Date.parse(t.cerrado_en))?.id ?? null
      const cobros = p.data.filter((x) => !difs.get(x.id)?.detalle?.entrega).map((x) => {
        const v = ventas.get(x.venta_id), fila = v.origen === 'caja' && v.tipo === 'venta' ? deLaCaja.get(String(v.origen_ref)) : null
        return { turno: difs.has(x.id) ? aLas(difs.get(x.id).en) : v.origen === 'caja' && v.tipo === 'venta' ? fila?.turno_id ?? null : aLas(v.ocurrida_en), venta: Number(v.numero), deCaja: !!fila, medio: medio.get(x.cuenta_cobro_id) ?? null, monto: Number(x.monto),
          anulada: fila?.anulada?.en_caja ? null : anulada.get(x.venta_id) ?? null, correcciones: k.data.filter((y) => y.venta_pago_id === x.id).map((y) => ({ en: y.creada_en, medio_antes: y.medio_antes, monto_antes: y.monto_antes })) }
      })
      const sin = ventasSinAjustar({ turnos: cerradas, cobros })
      return filas.map((t) => (t && sin.has(t.id) ? { ...t, sin_ajustar: { ventas: sin.get(t.id) } } : t))
    } catch (e) {
      console.error('[caja] cajas sin ajustar:', e && e.message)
      return filas
    }
  }

  return { conResumen, rehacerCierre, conSinAjustar, aportesDeVenta, ajustarPorVenta, cierreParaLaFicha, turnoDe }
}
