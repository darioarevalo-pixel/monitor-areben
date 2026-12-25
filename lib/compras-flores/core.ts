/** Las reglas de Compras en Flores, tipadas para la pantalla. Viven en `core.core.js`, que también usa el servidor. */
import * as nucleo from './core.core.js'
import type { Compra, Medio, ModoFactura, Pago, ProveedorDeCompra } from './tipos'

type Parte = { monto: number; pct: number }
type Tono = 'warning' | 'danger'

export const MEDIOS = nucleo.MEDIOS as Medio[]
export const normal: (s: string) => string = nucleo.normal
export const masDias: (dia: string, n: number) => string = nucleo.masDias
export const hoyEnArgentina: (ahora?: Date) => string = nucleo.hoyEnArgentina
export const montoFactura: (c: Compra) => number = nucleo.montoFactura
export const porcentajeFactura: (c: Compra) => number = nucleo.porcentajeFactura
export const repartoDe: (cs: Compra[]) => { total: number; entregada: Parte; pendiente: Parte; sin: Parte } = nucleo.repartoDe
export const repartirPago: (pagos: Pago[], total: number, fijo?: number) => Pago[] = nucleo.repartirPago
export const cambiarModo: (c: Compra, modo: ModoFactura) => Compra = nucleo.cambiarModo
export const errorDeCompra: (c: Compra) => string = nucleo.errorDeCompra
export const prepararCompra: (c: Compra) => Compra = nucleo.prepararCompra
export const facturasPendientes: (cs: Compra[]) => Compra[] = nucleo.facturasPendientes
export const diaCorto: (dia: string) => string = nucleo.diaCorto
export const vencimientoDe: (para: string | null, hoy: string) => { tono: Tono; texto: string } = nucleo.vencimientoDe as never
export const pesos: (n: number) => string = nucleo.pesos
export const mensajeDeReclamo: (c: Compra) => string = nucleo.mensajeDeReclamo
export const linkDeWhatsapp: (numero: string | null, texto: string) => string = nucleo.linkDeWhatsapp
export const esDelProveedor: (c: Compra, p: ProveedorDeCompra) => boolean = nucleo.esDelProveedor
