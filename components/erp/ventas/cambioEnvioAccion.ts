'use client'
/** Lo que comparten las ventanas del cambio con envío (`CambioEnvioPlata.tsx`, `CambioEnvioVuelta.tsx`). */
import { accionCambioEnvio, type AccionCambioEnvio, type CambioEnvio, type MarcaErp, type PagoParaElegir, type PlataCambioEnvio } from '@/lib/erp/cliente'
import { plataDe } from '@/lib/erp/cambio-envio.core.js'
import { NOMBRE_DEPOSITO } from '@/lib/erp/stock.core.js'
import { useGuardar } from './DiferenciaVenta'

export type QuePlata = 'envio' | 'forma' | 'cobro' | 'cobromp' | 'favor' | 'plata' | 'saldo' | 'desestimar' | 'devuelta' | 'etiqueta' | 'enviar' | 'recibir' | 'novolvio' | 'agregar' | { conectar: PagoParaElegir } | { sacar: number }
/** `marca` es la base (bdi | zattia); `linea`, la tienda de la venta (Stunned vive en la base de Zattia). */
export type PropsPlata = { marca: MarcaErp; linea: string; c: CambioEnvio; ventaRef: string; cliente: string; autoriza: boolean; onCerrar: () => void; onHecho: (aviso: string, c: CambioEnvio) => void }

export const nombreDeposito = (d: string) => NOMBRE_DEPOSITO[d as keyof typeof NOMBRE_DEPOSITO] ?? d
export const ubicacionDe = (c: CambioEnvio) => nombreDeposito(c.deposito)
export const de = (c: CambioEnvio) => plataDe(c) as PlataCambioEnvio
export const conCantidad = (x: { nombre: string; cantidad: number }) => (x.cantidad > 1 ? `${x.nombre} × ${x.cantidad}` : x.nombre)

/** Guarda y deja la ficha con el cambio como quedó (⛔ espera a releer la venta entera). */
export function useAccion({ marca, c, onHecho }: PropsPlata) {
  const g = useGuardar()
  return { ...g, hacer: (a: AccionCambioEnvio, aviso: (r: Awaited<ReturnType<typeof accionCambioEnvio>>) => string) => void g.guardar(async (ref) => { const r = await accionCambioEnvio(marca, c, ref, a); onHecho(aviso(r), r.cambio) }) }
}
