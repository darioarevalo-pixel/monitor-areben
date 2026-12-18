/**
 * LA PLATA DEL CAMBIO CON ENVÍO — la cuenta, sin base (sql/107; Bruno 14/17-dic-2026, maqueta v13). La usan el motor
 * (`cambio-envio-plata.mjs`, lo que se cobra) y el monitor (la ficha, la lista y sus ventanas).
 *
 *   · El ENVÍO, sólo por transferencia, a lo que sale. Pagado, sólo sube: se cobra lo que falta.
 *   · La DIFERENCIA a cobrar (lista contra lista): por Transferencia −10% y va en el MISMO pago que el envío; por Mercado Pago, a lista y
 *     aparte. La forma ⛔ viene elegida y se corrige hasta el primer cobro.
 *   · A FAVOR: en plata vuelve lo que pagó (−10% si la compra fue por transferencia); en saldo queda a lista. ⛔ se descuenta del envío y
 *     ⛔ lo frena.
 *   · CANCELADO con plata adentro: se debe TODO lo cobrado, hasta que Administración lo devuelve.
 */
import { pesos, PORCENTAJE } from './diferencia.core.mjs'

export const FORMAS_CAMBIO = ['Transferencia', 'Mercado Pago']
const num = (v) => (v == null || v === '' ? 0 : Number(v) || 0)
const suma = (l, k) => pesos(l.reduce((s, x) => s + num(x[k]), 0))
/** El % con que se pagó la COMPRA: en Tienda Nube sólo la transferencia lo lleva. */
export const pctDeLaCompra = (medioTn) => (medioTn === 'wire_transfer' ? PORCENTAJE.Transferencia : 0)

/** Lo que se cobra de una diferencia de lista con esa forma de pago. */
export function diferenciaConForma(lista, forma) {
  const porcentaje = forma === 'Transferencia' ? PORCENTAJE.Transferencia : 0
  const descuento = pesos((num(lista) * porcentaje) / 100)
  return { porcentaje, descuento, monto: pesos(num(lista) - descuento) }
}

/** El `origen_ref` (origen `postventa`) de la venta en que termina un cambio con envío. */
export const VENTA_DE_CAMBIO = 'cambio-envio:'
/**
 * 🔒 ¿Los cambios con envío SALEN a Logística? Apagado hasta el sí de Bruno y que Logística avise cuándo salen (mail a Ger, 18-dic): con esto en
 * `false`, «Enviar a preparar» ⛔ envía y `GET /internal-orders` ⛔ los muestra. `CAMBIOS_A_LOGISTICA=si` es sólo para las pruebas.
 */
export const CAMBIOS_EN_LOGISTICA = false
export const cambiosEnLogistica = (env = globalThis.process?.env) => CAMBIOS_EN_LOGISTICA || env?.CAMBIOS_A_LOGISTICA === 'si'

/** El código de la etiqueta, sin espacios y en mayúsculas; null si ⛔ parece uno. */
export function leerSeguimiento(v) {
  const t = String(v ?? '').replace(/\s+/g, '').toUpperCase()
  return /^[A-Z0-9-]{6,40}$/.test(t) && /\d/.test(t) ? t : null
}
/** Por qué todavía ⛔ va la etiqueta, o null. Lo que quedó a favor ⛔ la frena (Bruno 14-dic). */
export function frenoEtiqueta(c) {
  const p = c.plata
  return c.envio == null || p.falta_forma || p.transferencia.monto > 0 || p.mercado_pago > 0 ? 'Primero el cobro.' : null
}
/** Por qué todavía ⛔ se envía a preparar, o null. */
export const frenoEnviar = (c) => frenoEtiqueta(c) ?? (!c.seguimiento ? 'Primero la etiqueta.' : c.direccion && !c.destino ? 'Falta la dirección.' : null)

/** Los campos de la dirección a la que se manda, sólo si retiró en el local. */
const CAMPOS_DESTINO = ['calle', 'numero', 'piso', 'depto', 'cp', 'localidad', 'provincia']
const PEDIDOS_DESTINO = { calle: 'la calle', numero: 'el número', cp: 'el código postal', localidad: 'la localidad', provincia: 'la provincia' }
/** @returns {{ ok: true, destino: Record<string, string>, texto: string } | { ok: false, falta: string, campo: string }} */
export function leerDestino(d) {
  const destino = {}
  for (const k of CAMPOS_DESTINO) { const t = String(d?.[k] ?? '').trim().replace(/\s+/g, ' ').slice(0, 80); if (t) destino[k] = t }
  for (const [campo, falta] of Object.entries(PEDIDOS_DESTINO)) if (!destino[campo]) return { ok: false, falta, campo }
  const { calle, numero, piso, depto, cp, localidad, provincia } = destino
  return { ok: true, destino, texto: [`${calle} ${numero}`, piso && `piso ${piso}`, depto && `depto ${depto}`, `${localidad} (${cp})`, provincia].filter(Boolean).join(', ') }
}

/**
 * Cómo está la plata de un cambio. Puro.
 * @param {{ estado: string, envio?: number|null, forma?: string|null, diferencia: number, medio_pct?: number, eventos?: any[] }} c
 *   `diferencia`: a lista (> 0 la clienta debe, < 0 le queda a favor). `eventos`: las filas de `cambio_envio_pago`, la más vieja primero.
 */
export function plataDelCambio({ estado, envio = null, forma = null, diferencia, medio_pct = 0, eventos = [] }) {
  const de = (que) => eventos.filter((x) => x.que === que)
  const cobros = de('cobro')
  const pagado = { total: suma(cobros, 'monto'), envio: suma(cobros, 'monto_envio'), diferencia: suma(cobros, 'monto_diferencia') }
  const devuelto = suma(de('devolucion'), 'monto')
  const enCurso = estado === 'en_curso'
  const debe = num(diferencia) > 0

  const d = diferenciaConForma(Math.max(num(diferencia), 0), forma)
  const faltaEnvio = enCurso && envio != null ? pesos(Math.max(num(envio) - pagado.envio, 0)) : 0
  const faltaDif = enCurso && debe && forma ? pesos(Math.max(d.monto - pagado.diferencia, 0)) : 0
  const transferencia = { envio: faltaEnvio, diferencia: forma === 'Transferencia' ? faltaDif : 0 }

  const ultimo = (que) => eventos.findLast((x) => x.que === que)
  const lista = pesos(Math.max(-num(diferencia), 0))
  const plata = pesos(lista * (1 - num(medio_pct) / 100))
  const favor = !lista || estado === 'cancelado' ? null : {
    lista, plata, medio_pct: num(medio_pct),
    estado: ultimo('devolucion') ? 'devuelta' : ultimo('saldo') ? 'saldo' : ultimo('pide_plata') ? 'pendiente_devolucion' : 'a_decidir',
  }
  const aDevolver = estado === 'cancelado' ? pesos(Math.max(pagado.total - devuelto, 0)) : 0
  return {
    pagado, devuelto,
    diferencia: debe ? { lista: pesos(diferencia), forma, ...d } : null,
    /** La forma de pago pendiente de elegir. */
    falta_forma: enCurso && debe && !forma,
    /** Lo que falta cobrar, por cada camino: la transferencia es UN pago (envío + diferencia). */
    transferencia: { ...transferencia, monto: pesos(transferencia.envio + transferencia.diferencia) },
    mercado_pago: forma === 'Mercado Pago' ? faltaDif : 0,
    favor,
    /** Cancelado con plata adentro: lo que falta devolverle. */
    a_devolver: aDevolver,
    /** Lo que Administración tiene para devolver ahora: la diferencia a favor pedida, o todo lo del cancelado. */
    pendiente_devolucion: aDevolver || (favor?.estado === 'pendiente_devolucion' ? plata : 0),
    forma_editable: enCurso && debe && !cobros.length,
    cobros: eventos.filter((x) => ['cobro', 'devolucion', 'saldo'].includes(x.que)).map((x) => {
      const con = x.que === 'cobro' && !x.mp_pago_id ? eventos.find((y) => y.que === 'pago_conectado' && y.cobro_id === x.id) : null
      return { id: x.id, que: x.que, en: new Date(x.en).toISOString(), monto: num(x.monto), monto_envio: num(x.monto_envio), monto_diferencia: num(x.monto_diferencia),
        monto_lista: x.monto_lista == null ? null : num(x.monto_lista), forma: x.detalle?.forma ?? null, mp_pago_id: x.mp_pago_id ?? con?.mp_pago_id ?? null, pago: x.pago ?? con?.pago ?? null,
        comprobante: x.que === 'cobro' && !!x.encargada, encargada: x.encargada ?? null, nota: x.nota ?? null, usuario: x.usuario ?? null }
    }),
    descartados: de('descarte').map((x) => String(x.mp_pago_id)),
  }
}
