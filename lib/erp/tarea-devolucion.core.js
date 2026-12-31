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

/** El de la diferencia de un «Cambiar producto» (Bruno 15-dic, Tablero 2556): puede haber más de una por venta, en distintos cambios. */
export const CAMPO_DIFERENCIA = 'devolucionDiferencia'

/** El de un cambio con envío (Bruno 17-dic, Tablero 2557): la diferencia a favor, o todo lo pagado de uno cancelado. */
export const CAMPO_CAMBIO_ENVIO = 'devolucionCambioEnvio'

/** El de la DEVOLUCIÓN de una compra ya recibida (Bruno 21-dic): «Pendiente de devolución de dinero». */
export const CAMPO_DEVOLUCION_COMPRA = 'devolucionCompra'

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

/**
 * La tarea de devolver la DIFERENCIA de un «Cambiar producto» a favor de la clienta (Bruno 15-dic: la registra Administración). La venta
 * sigue en pie: ⛔ se cancela nada en Tienda Nube.
 * @param {{ marca: string, linea?: string|null, ventaId: string, numero: string|number, pedido: string|number|null, monto: number, por: string[], usuario: string|null, hoy: string }} x
 */
export function tareaDeDiferencia({ marca, linea, ventaId, numero, pedido, monto, por, usuario, hoy }) {
  const marcaTxt = LINEA[linea] || LINEA[marca] || ''
  const cual = pedido ? `Tienda Nube #${pedido}` : `venta #${numero}`
  return {
    clase: 'pendiente',
    titulo: `Devolver la diferencia: ${cual} · ${pesos(monto)}${marcaTxt ? ` · ${marcaTxt}` : ''}`,
    cuerpo:
      `Cambio de producto de la venta #${numero}${usuario ? `, lo pidió ${usuario}` : ''}.\n\n`
      + `Devolvé ${pesos(monto)}${por.length ? ` por ${por.join(' o ')}` : ''}. El pedido no se cancela.`
      + ` Después, en Ventas, abrí la venta #${numero} y tocá «Registrar devolución»: eso cierra esta tarea.`,
    regla: { tipo: 'unica', fecha: hoy },
    destino: DESTINO_DEVOLUCION,
    marcas: [],
    manual_id: null,
    activo: true,
    autor: 'Cambiar producto',
    datos: { arrastra: true, [CAMPO_DIFERENCIA]: { marca, ventaId } },
  }
}

/**
 * La plata de un producto cancelado en Mercado Libre (Darío 21-dic; Bruno 22-dic: Administración la revisa ANTES de darla por devuelta).
 * Mismo campo que la diferencia: la cierra «Registrar devolución» en la ficha de la venta.
 * @param {{ marca: string, ventaId: string, numero: string|number, monto: number, hoy: string }} x
 */
export function tareaDePlataML(x) {
  const t = tareaDeDiferencia({ ...x, linea: null, pedido: null, por: [], usuario: null })
  return {
    ...t,
    titulo: `Revisar la devolución de Mercado Libre: venta #${x.numero} · ${pesos(x.monto)}${LINEA[x.marca] ? ` · ${LINEA[x.marca]}` : ''}`,
    cuerpo: `Se canceló un producto de la venta #${x.numero}. El resto sigue.\n\nMirá en Mercado Libre si se devolvieron ${pesos(x.monto)}. Después, en Ventas, abrí la venta #${x.numero} y tocá «Registrar devolución»: eso cierra esta tarea.`,
    autor: 'Mercado Libre',
  }
}

/**
 * La de un CAMBIO CON ENVÍO. `cancelado`: se devuelve todo lo que pagó del cambio (envío + diferencia); si no, la diferencia a su favor.
 * @param {{ marca: string, linea?: string|null, ventaId: string, numero: string|number, pedido: string|number|null, monto: number, por: string[], cancelado: boolean, usuario: string|null, hoy: string }} x
 */
export function tareaDeCambioEnvio({ cancelado, ...x }) {
  const t = tareaDeDiferencia(x)
  return {
    ...t,
    titulo: cancelado ? t.titulo.replace('Devolver la diferencia', 'Devolver el cambio cancelado') : t.titulo,
    cuerpo: cancelado ? t.cuerpo.replace(/^.*\n/, `Cambio con envío de la venta #${x.numero}, cancelado${x.usuario ? ` por ${x.usuario}` : ''}.\n`) : t.cuerpo,
    datos: { arrastra: true, [CAMPO_CAMBIO_ENVIO]: { marca: x.marca, ventaId: x.ventaId } },
  }
}

/**
 * La de una DEVOLUCIÓN de una compra ya recibida (Bruno 21-dic: «Agenda, ⛔ Tablero»): la plata de los productos, por la misma forma de pago.
 * La venta sigue en pie. La cierra «Completar devolución» en la ficha de la venta (o la cancelación).
 * `conEnvio`: «No la recibió» (Bruno 31-dic), se devuelve el total con el envío.
 * @param {{ conEnvio?: boolean, marca: string, linea?: string|null, ventaId: string, numero: string|number, pedido: string|number|null, monto: number, medio: string|null, usuario: string|null, motivo?: string|null, hoy: string }} x
 */
export function tareaDeDevolucionCompra({ marca, linea, ventaId, numero, pedido, monto, medio, usuario, motivo, hoy, conEnvio = false }) {
  const marcaTxt = LINEA[linea] || LINEA[marca] || ''
  const cual = pedido ? `Tienda Nube #${pedido}` : `venta #${numero}`
  return {
    clase: 'pendiente',
    titulo: `Devolver la plata de una devolución: ${cual} · ${pesos(monto)}${marcaTxt ? ` · ${marcaTxt}` : ''}`,
    cuerpo:
      `Devolución de la venta #${numero}${usuario ? `, la cargó ${usuario}` : ''}${motivo ? ` · ${motivo}` : ''}.\n\n`
      + `Devolvé ${pesos(monto)}${medio ? ` por ${medio}` : ''}${conEnvio ? ', el total con el envío' : ', sólo lo de los productos (el envío no)'}. El pedido no se cancela.`
      + ` Después, en Ventas, abrí la venta #${numero} y tocá «Completar devolución»: eso cierra esta tarea.`,
    regla: { tipo: 'unica', fecha: hoy },
    destino: DESTINO_DEVOLUCION,
    marcas: [],
    manual_id: null,
    activo: true,
    autor: 'Devolución',
    datos: { arrastra: true, [CAMPO_DEVOLUCION_COMPRA]: { marca, ventaId } },
  }
}
