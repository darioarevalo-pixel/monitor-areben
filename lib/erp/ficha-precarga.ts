import { leerExtraDeVenta, leerFichaDeVenta, type ExtraDeVenta, type FichaDeVenta, type MarcaErp } from '@/lib/erp/cliente'

/**
 * Posventa › el panel (Bruno 21-dic: la ficha tardaba): al abrir el DETALLE de un caso se empiezan a leer las dos lecturas de la
 * ficha. La ficha las TOMA una sola vez (se borran al tomarlas) y sólo si tienen menos de 60 s: al releer —algo se guardó— o
 * desde Ventas, que ⛔ precarga, lee como siempre.
 */
const precargaFicha = new Map<string, { en: number; venta: Promise<FichaDeVenta>; extra: Promise<ExtraDeVenta> }>()
export function precargarFichaDeVenta(marca: MarcaErp, id: string) {
  const k = `${marca}/${id}`, c = precargaFicha.get(k)
  if (c && Date.now() - c.en < 60_000) return
  const venta = leerFichaDeVenta(marca, id), extra = leerExtraDeVenta(marca, id)
  venta.catch(() => {}); extra.catch(() => {})
  precargaFicha.set(k, { en: Date.now(), venta, extra })
}
export function tomarPrecargaFicha(marca: MarcaErp, id: string) {
  const k = `${marca}/${id}`, c = precargaFicha.get(k)
  precargaFicha.delete(k)
  return c && Date.now() - c.en < 60_000 ? c : null
}
