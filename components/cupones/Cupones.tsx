'use client'

/**
 * **Cupones**: lo que el mostrador valida con el cliente delante. Lo que una creadora retira en el local se entrega en
 * Caja › Publicidad (Bruno, 22-dic): la pestaña Canjes que vivía acá se sacó, para que haya UNA sola puerta que baje el stock.
 */

import { BandaPromoHoy } from '@/components/agenda/BandaPromoHoy'
import { ListaCupones } from './ListaCupones'

export function Cupones() {
  // La promo bancaria de hoy va arriba: la pregunta "¿qué le aplico?" llega antes que "¿tiene cupón?". Si hoy no hay ninguna, el
  // componente no dibuja nada.
  return (
    <>
      <BandaPromoHoy />
      <ListaCupones />
    </>
  )
}
