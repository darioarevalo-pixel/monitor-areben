/**
 * La TAREA de Administración de una venta cancelada con la plata «Pendiente de devolución» (Bruno 14-dic: «esperemos que local pueda
 * cancelar el pedido y le llegue una tarea a administracion para que haga eso, obvio si alguien cancela y devuelve, se le termina la
 * tarea»). Puro: la abre `cancelar` y la apaga `registrar-devolucion` (`api/_erp-tarea-devolucion.js`).
 *
 * Va a la Agenda como la de «No encontrado» (`lib/alertas/agenda-no-encontrado.core.js`): por ROL, todas las marcas, y ARRASTRA
 * (sigue apareciendo cada día hasta que se registra). Tildarla ⛔ la cierra: la cierra «Registrar devolución».
 */

/** El campo de `agenda_items.datos` que la ata a la venta. */
export const CAMPO_DEVOLUCION = 'devolucionPendiente'

export const DESTINO_DEVOLUCION = { tipo: 'roles', roles: ['administracion'] }

import { NOMBRE_MEDIO } from './cobros.core.js'

const LINEA = { zattia: 'Zattia', stunned: 'Stunned', bdi: 'BDI' }
const nombreMedio = (m) => String(m).split(', ').map((x) => NOMBRE_MEDIO[x] ?? x).join(', ')
const pesos = (n) => `$ ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`

/**
 * @param {{ marca: string, linea?: string|null, ventaId: string, numero: string|number, pedido: string|number|null, monto: number,
 *   medio: string|null, usuario: string|null, motivo?: string|null, hoy: string }} x  `hoy` = fecha de Argentina, ISO corto
 */
export function tareaDeDevolucion({ marca, linea, ventaId, numero, pedido, monto, medio, usuario, motivo, hoy }) {
  const marcaTxt = LINEA[linea] || LINEA[marca] || ''
  const cual = pedido ? `Tienda Nube #${pedido}` : `venta #${numero}`
  const plata = `${pesos(monto)}${medio ? ` (${nombreMedio(medio)})` : ''}`
  return {
    clase: 'pendiente',
    titulo: `Devolver la plata: ${cual} · ${pesos(monto)}${marcaTxt ? ` · ${marcaTxt}` : ''}`,
    cuerpo:
      `Venta #${numero} cancelada${usuario ? ` por ${usuario}` : ''}${motivo ? ` · ${motivo}` : ''}.\n\n`
      + (pedido ? `Cancelá el pedido #${pedido} en Tienda Nube y devolvé ${plata} ahí.` : `Devolvé ${plata}.`)
      + ` Después, en Ventas, abrí la venta #${numero} y tocá «Registrar devolución»: eso cierra esta tarea.`,
    regla: { tipo: 'unica', fecha: hoy },
    destino: DESTINO_DEVOLUCION,
    marcas: [],
    manual_id: null,
    activo: true,
    autor: 'Cancelar venta',
    datos: { arrastra: true, [CAMPO_DEVOLUCION]: { marca, ventaId } },
  }
}
