/**
 * La solapa «Pedidos» por ETAPA del pedido (Darío 30-nov: «hay un momento en el estado del pedido que no lo veo; un pedido
 * enviado a preparar no aparece»). Cada pedido abierto del ERP cae en UN paso, siempre:
 *
 *   Sin cliente → Sin pago → Para enviar a preparar → En el depósito → Retenidos → (Entregas, de Logística)
 *
 * Antes «Sin pago» eran los pedidos del CATÁLOGO de hoy y ayer: el pagado sin enviar, el enviado que Logística todavía ⛔
 * tomaba y el sin pagar de anteayer no estaban en ningún lado.
 */
import type { PedidoAbierto, PedidoSinCliente, PreparadoSinPagar } from '@/lib/erp/cliente'
import type { PedidoCatalogo } from '@/lib/crm/pedidos-catalogo'

export type PasoErp = 'sinCliente' | 'sinPago' | 'paraPreparar' | 'deposito' | 'retenidos' | 'entregas'

/** El paso de un pedido abierto. Con cuenta corriente ⛔ espera el pago: sale a preparar igual. */
export function pasoDePedido(p: PedidoAbierto): PasoErp {
  if (p.sinCliente) return 'sinCliente'
  if (p.etapa === 'pedido') return p.pago === 'pagado' || p.cuenta ? 'paraPreparar' : 'sinPago'
  if (p.etapa === 'a_preparar' || p.etapa === 'en_preparacion') return 'deposito'
  return p.zona === 'pendiente_pago' ? 'retenidos' : 'entregas'
}

export type PedidosPorPaso = Record<PasoErp, PedidoAbierto[]>

/** Los pedidos repartidos por paso; adentro, el más viejo primero (lo que más espera, arriba). */
export function repartirPedidos(pedidos: PedidoAbierto[]): PedidosPorPaso {
  const g: PedidosPorPaso = { sinCliente: [], sinPago: [], paraPreparar: [], deposito: [], retenidos: [], entregas: [] }
  for (const p of pedidos) g[pasoDePedido(p)].push(p)
  const viejo = (a: PedidoAbierto, b: PedidoAbierto) => String(a.recibido_en).localeCompare(String(b.recibido_en))
  for (const k of Object.keys(g) as PasoErp[]) g[k].sort(viejo)
  g.retenidos.sort((a, b) => String(a.preparado_en ?? '').localeCompare(String(b.preparado_en ?? '')))
  return g
}

/** Un pedido de «Sin pago» con la forma del renglón de siempre: el monto es lo que FALTA (un pago a medias muestra el resto). */
export const comoCatalogo = (p: PedidoAbierto): PedidoCatalogo => ({
  id: p.numero, fecha: p.recibido_en, cliente: p.cliente ?? '', telefono: p.telefono ?? '', total: p.falta, unidades: p.unidades,
})

/** La marca ✓ «Contactado» de un pedido del ERP: por número, que ⛔ cambia (la vieja era teléfono + hora del catálogo). */
export const claveContactoErp = (numero: number) => `pedido:${numero}`

export const comoSinCliente = (p: PedidoAbierto): PedidoSinCliente => ({
  id: p.id, numero: p.numero, recibido_en: p.recibido_en, total: p.total, unidades: p.unidades, nombre: p.cliente, telefono: p.telefono,
})

export const comoRetenido = (p: PedidoAbierto): PreparadoSinPagar => ({
  id: p.id, numero: p.numero, cliente_id: p.cliente_id ?? '', cliente: p.cliente ?? 'Sin nombre', preparado_en: p.preparado_en ?? p.recibido_en, total: p.total, debe: p.falta,
})

/**
 * 💾 Lo último que se vio, guardado en la compu (Darío 30-nov): al abrir la solapa se ve al instante y después se actualiza en
 * el lugar. Adentro del panel el `localStorage` es el particionado del iframe (`docs/secciones/crm.md`): igual sirve, es
 * siempre el mismo. Un error (lleno, bloqueado) ⇒ ⛔ se guarda y listo.
 */
export function leerCopia<T>(clave: string, maxHoras = 48): T | null {
  try {
    const x = JSON.parse(localStorage.getItem(clave) || 'null') as { t: number; v: T } | null
    return x && Date.now() - x.t < maxHoras * 3_600_000 ? x.v : null
  } catch {
    return null
  }
}
export function guardarCopia<T>(clave: string, v: T): void {
  try {
    localStorage.setItem(clave, JSON.stringify({ t: Date.now(), v }))
  } catch {}
}
