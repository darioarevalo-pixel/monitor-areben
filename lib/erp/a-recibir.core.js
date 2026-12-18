/**
 * Areben Gestión › Stock › Pedidos cancelados › «A recibir» (Bruno 12-dic, punto 6 del doc de Darío; maqueta aprobada
 * https://claude.ai/artifact/4bYrJohww4B1hmuZt4UG9z). Puro: la pantalla es `components/erp/stock/ARecibir.tsx`, la lista
 * la lee `lib/erp/a-recibir.db.js` y el verbo es `resolver-vuelta` (motor `resolverVuelta`).
 *
 * Las ventas anuladas DESPUÉS de que el pedido salió («a recibir»): el producto vuelve al stock recién cuando se recibe.
 *   · Recibir = se ESCANEA cada producto; lo escaneado vuelve a la ubicación de «Vuelve a»; lo que no, pasa a No volvió.
 *   · No volvió = ⛔ vuelve; queda un gasto de post-venta al costo de la venta, con el motivo (Bruno 12-dic: «es una decisión»).
 * 🏁 Bruno 12-dic: aviso a MÁS de 7 días desde que se anuló (Alertas y mail diario).
 * 🏁 Bruno 12-dic: 33727 y 33799 de BDI se ven con los botones APAGADOS hasta el Día de arreglos (jue 17/12; «luego lo vemos»).
 * 🗣️ Palabras de la maqueta, a confirmar con Darío: «Empaquetados» · «A recibir» · «Recibir» · «No volvió» · «Gasto de post-venta».
 */
import { codigoNormal } from './desarme.core.js'
import { DIAS_VUELTA } from '../../motor/venta/cambio-envio.core.mjs'
const normal = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

export const DIAS_AVISO_VUELTA = 7

/** Las que se arreglan el Día de arreglos (jue 17/12): se rehacen como venta nueva ⇒ ⛔ se reciben ni se dan por perdidas acá. */
export const EN_ARREGLO = { bdi: ['33727', '33799'], zattia: [] }
export const enArreglo = (marca, numero) => (EN_ARREGLO[marca] ?? []).includes(String(numero))

const DIA = 864e5
/** Días enteros desde que se anuló. */
export const diasDesde = (iso, ahora = Date.now()) => (iso ? Math.max(0, Math.floor((ahora - new Date(iso).getTime()) / DIA)) : null)
export const atrasada = (dias) => dias != null && dias > DIAS_AVISO_VUELTA

export const nombreDeVenta = (v) => (v.pedido ? `Tienda Nube ${v.pedido}` : `Venta #${v.numero}`)

export function haceDias(dias) {
  if (dias == null) return ''
  if (dias <= 0) return 'hoy'
  return dias === 1 ? 'hace 1 día' : `hace ${dias} días`
}

/** El motivo de la anulación como se lee: el de Tienda Nube (`Tienda Nube: pedido #N closed/refunded`) es «Pago devuelto en Tienda Nube». */
export function motivoLegible(m) {
  const t = String(m ?? '').trim()
  if (/^Tienda Nube: pedido/i.test(t)) return /refund|voided/i.test(t) ? 'Pago devuelto en Tienda Nube' : 'Cancelado en Tienda Nube'
  return t || '—'
}

/** El buscador: pedido, venta, cliente o producto. `linea` = la tienda del menú (vacía: todas). */
export function filtrarVentas(ventas, { q = '', linea = '' } = {}) {
  const t = normal(q)
  return (ventas || []).filter((v) => (!linea || v.marca === linea)
    && (!t || normal(`${nombreDeVenta(v)} ${v.numero} ${v.cliente ?? ''} ${v.lineas.map((l) => `${l.nombre} ${l.talleNombre} ${l.sku ?? ''}`).join(' ')}`).includes(t)))
}

const plural = (n, uno, varios) => `${n.toLocaleString('es-AR')} ${n === 1 ? uno : varios}`
export const unidades = (v) => v.lineas.reduce((a, l) => a + l.cantidad, 0)

export function textoPie(ventas) {
  return `${plural(ventas.length, 'venta', 'ventas')} · ${plural(ventas.reduce((a, v) => a + unidades(v), 0), 'producto', 'productos')}`
}

/** El aviso de arriba: sólo lo raro (más de 7 días). */
export function textoAviso(ventas) {
  const n = ventas.filter((v) => v.atrasada).length
  return n ? `${n} ${n === 1 ? 'venta espera' : 'ventas esperan'} hace más de ${DIAS_AVISO_VUELTA} días.` : null
}

/** Las prendas a escanear de una venta (la regla del escaneo de `desarme.core.js`). */
export const prendasDeVenta = (v) => v.lineas.map((l) => ({ id: l.id, cantidad: l.cantidad, codigos: [l.barcode, l.sku].map(codigoNormal).filter(Boolean) }))

/** Lo que viaja al servidor: unidades recibidas por línea. */
export function recibidasDe(v, contados) {
  const r = {}
  for (const l of v.lineas) { const n = Math.min(l.cantidad, Number(contados[l.id] || 0)); if (n > 0) r[l.id] = n }
  return r
}

/** Lo que ⛔ se escaneó: [{ linea, cantidad }] y su gasto al costo de la venta. */
export function sinRecibir(v, contados = {}) {
  const lineas = v.lineas.map((l) => ({ linea: l, cantidad: l.cantidad - Math.min(l.cantidad, Number(contados[l.id] || 0)) })).filter((x) => x.cantidad > 0)
  return { lineas, gasto: lineas.reduce((a, x) => a + x.cantidad * Number(x.linea.costo || 0), 0) }
}

export const pesos = (n) => `$ ${Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** La pregunta de «Recibir» con productos sin escanear (como en Desempaquetar): pregunta + el cambio. */
export function preguntaSinEscanear(v, contados) {
  const { lineas, gasto } = sinRecibir(v, contados)
  const n = lineas.reduce((a, x) => a + x.cantidad, 0)
  return {
    titulo: `¿Recibir con ${n} sin escanear?`,
    mensaje: `${lineas.map((x) => `${x.linea.nombre} · ${x.linea.talleNombre}${x.cantidad > 1 ? ` × ${x.cantidad}` : ''}`).join(', ')} → No volvió · gasto de post-venta ${pesos(gasto)}`,
    confirmar: 'Recibir', cancelar: 'Seguir escaneando',
  }
}

/** El mensaje verde: «Tienda Nube 22542: 1 producto recibido en Depósito y 1 no volvió · gasto de post-venta $ 2.148,12.» */
export function mensajeResuelto(v, r, nombreUbicacion, gasto) {
  const partes = []
  if (r.recibidas) partes.push(`${plural(r.recibidas, 'producto recibido', 'productos recibidos')} en ${nombreUbicacion}`)
  if (r.no_volvieron) partes.push(`${r.no_volvieron === 1 ? '1 no volvió' : `${r.no_volvieron} no volvieron`} · gasto de post-venta ${pesos(gasto)}`)
  return `${nombreDeVenta(v)}: ${partes.join(' y ')}.`
}

/** El motivo que va cuando se recibe con productos sin escanear (el motor lo pide para lo que ⛔ volvió). */
export const MOTIVO_SIN_ESCANEAR = 'Sin escanear al recibir'

// ── Alertas (`api/_alertas.js`) ─────────────────────────────────────────────────────────────────

export const TIPOS_VUELTA = { 'venta-a-recibir': 'Venta a recibir' }
export const claveVuelta = (store, ventaId) => `venta-a-recibir:${store}:${ventaId}`
const historial = (a) => (Array.isArray(a?.historial) ? a.historial : [])
const VIVAS = ['abierta', 'reabierta']
const NOTA_CIERRE = 'Ya no está en A recibir (se recibió o se marcó No volvió)'

/** El producto de un cambio con envío que ⛔ volvió (Bruno 18-dic): a los 20 días le avisa a Administración. ⛔ se cierra solo. */
export const TIPOS_CAMBIO_A_RECIBIR = { 'cambio-a-recibir': 'Cambio a recibir' }

/** Las dos alertas se llevan igual: una por caso, se reabre si vuelve a estar y se cierra sola cuando ya ⛔ está (sólo en una base leída bien). */
function conciliar({ tipo, casos, leidas, existentes, ahora, reabre, cierra }) {
  const porClave = new Map((existentes || []).map((a) => [a.clave, a])), enLista = new Set(), nuevas = [], cambios = []
  for (const { clave, store, linea, avisa, titulo, datos, nota } of casos) {
    if (!leidas.includes(store)) continue
    enLista.add(clave)
    if (!avisa) continue
    const previa = porClave.get(clave)
    if (!previa) nuevas.push({ clave, tipo, store, linea, titulo, datos, estado: 'abierta', abierta_en: ahora, actualizada_en: ahora, historial: [{ cuando: ahora, que: 'abierta', nota }] })
    else if (previa.estado === 'resuelta') {
      cambios.push({ id: previa.id, estado: previa.estado, cambios: { estado: 'reabierta', resuelta_en: null, resuelta_por: null, como: null, nota: null, titulo, datos, actualizada_en: ahora,
        historial: [...historial(previa), { cuando: ahora, que: 'reabierta', nota: reabre }] } })
    }
  }
  for (const a of existentes || []) {
    if (a.tipo !== tipo || !VIVAS.includes(a.estado) || enLista.has(a.clave) || !leidas.includes(a.store)) continue
    cambios.push({ id: a.id, estado: a.estado, cambios: { estado: 'resuelta', como: 'se_corrigio', resuelta_en: ahora, resuelta_por: null, nota: cierra, actualizada_en: ahora,
      historial: [...historial(a), { cuando: ahora, que: 'resuelta', nota: cierra }] } })
  }
  return { nuevas, cambios }
}

/** @param {{ cambios: Array<{ id: string, store: string, marca: string, numero: number, pedido: number|string|null, cliente: string|null, desde: string|Date, productos: number }>, leidas: string[], existentes: any[], ahora: string }} p */
export const alertasDeCambios = ({ cambios, leidas, existentes, ahora }) => conciliar({
  tipo: 'cambio-a-recibir', leidas, existentes, ahora, reabre: 'Sigue sin volver', cierra: 'Ya no está en A recibir (se recibió, se marcó No volvió o se canceló)',
  casos: cambios.map((c) => ({ clave: `cambio-a-recibir:${c.store}:${c.id}`, store: c.store, linea: c.marca, avisa: Date.parse(ahora) - new Date(c.desde).getTime() >= DIAS_VUELTA * 86_400_000,
    titulo: `Cambio de la venta #${c.numero}${c.cliente ? ` · ${c.cliente}` : ''}`, datos: { numero: c.numero, pedido: c.pedido, desde: new Date(c.desde).toISOString(), productos: c.productos },
    nota: `${DIAS_VUELTA} días sin volver · ${c.productos} ${c.productos === 1 ? 'producto' : 'productos'} sin recibir` })),
})

/**
 * Una alerta por venta «a recibir» de más de 7 días; se cierra sola cuando ya ⛔ está en la lista (sólo en una base leída bien).
 * Las del Día de arreglos ⛔ avisan (se arreglan ese día). Misma forma que `alertasDePaquetes`.
 * @param {{ ventas: Array<{ id: string, numero: number, marca: string, store: string, pedido: number | null, cliente: string | null,
 *   anulada_en: string, dias: number | null, atrasada: boolean, lineas: Array<{ cantidad: number }> }>, leidas: string[], existentes: any[], ahora: string }} p
 */
export const alertasDeVueltas = ({ ventas, leidas, existentes, ahora }) => conciliar({
  tipo: 'venta-a-recibir', leidas, existentes, ahora, reabre: 'Sigue en A recibir', cierra: NOTA_CIERRE,
  casos: (ventas || []).map((v) => {
    const productos = unidades(v)
    return { clave: claveVuelta(v.store, v.id), store: v.store, linea: v.marca, avisa: v.atrasada && !enArreglo(v.store, v.numero), titulo: `${nombreDeVenta(v)}${v.cliente ? ` · ${v.cliente}` : ''}`,
      datos: { ventaId: v.id, numero: v.numero, pedido: v.pedido, anuladaEn: v.anulada_en, productos },
      nota: `Anulada hace más de ${DIAS_AVISO_VUELTA} días · ${productos} ${productos === 1 ? 'producto' : 'productos'} sin recibir` }
  }),
})
