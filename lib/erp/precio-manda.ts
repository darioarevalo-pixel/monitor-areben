'use client'

import { useTiendaErp } from '@/lib/erp/linea-erp'
import { usePruebaSegunCorte } from '@/lib/erp/prueba-corte'

/**
 * Qué le pasa a la Caja y a Tienda Nube con un precio cargado en el ERP, según el CORTE de la tienda del menú (`erp_corte`).
 * Antes del corte manda GN y el precio sólo queda en el ERP; desde el corte, el motor lo sube a Tienda Nube al guardarlo (`precio-tn`, 16-dic;
 * `tn.yml` queda de red) y la Caja cobra el nuevo. 🔴 Revisión 10-nov: el cartel decía «no cambia» FIJO, también para Stunned (ya cortada).
 * Sin poder leer el corte (o mientras lee) dice lo de antes, como `usePruebaSegunCorte`.
 */
export function useAvisoPrecio(): { largo: string; corto: string; antes: boolean } {
  const { prueba } = usePruebaSegunCorte(useTiendaErp())
  return prueba
    ? {
        antes: true,
        largo: 'Todavía no cambia lo que cobra la Caja ni lo que muestra Tienda Nube.',
        corto: 'todavía no cambia la Caja ni Tienda Nube',
      }
    : {
        antes: false,
        largo: 'La Caja cobra el precio nuevo y Tienda Nube lo muestra en unos minutos.',
        corto: 'la Caja cobra el precio nuevo y Tienda Nube lo muestra en unos minutos',
      }
}
