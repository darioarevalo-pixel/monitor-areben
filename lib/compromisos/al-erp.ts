/**
 * Confirmar un compromiso también le baja la deuda al CLIENTE en el ERP (Darío 30-nov: «eso digo que hay que conectar»).
 * El cliente le transfirió a un tercero —un adelanto de sueldo, un acreedor, una cuenta manual— y esa misma plata es su
 * pago: antes se confirmaba en Pagos y después se cargaba otra vez a mano en «$ Cargar pago» (o se olvidaba).
 *
 * 🔑 La clave del cobro es el id del COMPROMISO: el motor deduplica por ella, así que reintentar ⛔ cobra dos veces.
 * 🔑 Sin cuenta real: la plata ⛔ entró a ninguna cuenta nuestra (fue directo al tercero); la cuenta de cobro es
 * «Transferencia Mayorista».
 * Se llama DESPUÉS de confirmar: si el ERP falla, el compromiso ya quedó y el aviso dice que falta cargar el pago.
 */
import { cobrarCuentaErp, leerCuentaPanel } from '@/lib/erp/cliente'
import type { Compromiso } from '@/lib/compromisos/core'

const esMayorista = (n: string) => n.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim() === 'transferencia mayorista'

/** Devuelve el texto para sumar al aviso: '' si se cargó, o qué falta hacer a mano. ⛔ Tira error. */
export async function cobrarCompromisoEnErp(c: Pick<Compromiso, 'id' | 'cliente_id' | 'cliente_telefono'>, monto: number, fecha: string): Promise<string> {
  const manual = ' Falta cargar el pago del cliente con «$ Cargar pago».'
  try {
    const gnId = Number(c.cliente_id)
    const r = await leerCuentaPanel({ gnId: Number.isFinite(gnId) && gnId > 0 ? gnId : null, tel: c.cliente_telefono, prueba: true })
    if (!r.prendido || !r.cliente) return manual
    const cuenta = r.cuentas.find((x) => esMayorista(x.nombre))
    if (!cuenta) return manual
    const hecho = await cobrarCuentaErp('bdi', { clienteId: r.cliente.id, linea: 'bdi', monto, cuenta: String(cuenta.id), fecha, ref: c.id, prueba: r.prueba })
    return hecho.yaExistia ? '' : ' Pago del cliente cargado.'
  } catch (e) {
    return ` El pago del cliente no se cargó (${e instanceof Error ? e.message : 'error'}).${manual}`
  }
}
