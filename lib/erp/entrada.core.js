import { z } from 'zod'
import { TIENDAS } from './conciliacion.core.js'

/**
 * La puerta de ENTRADA de `api/_erp.js` (Bases, hito 5): antes de despachar, la forma del pedido.
 * 🔑 Sólo la FORMA (tipo, formato, largo); lo que una acción necesita adentro lo sigue leyendo su
 * `leer*()`. Una vista o acción que ⛔ está acá contesta 400: una nueva nace cerrada hasta nombrarla.
 * Los parámetros que ⛔ se nombran pasan (el ruteo agrega `recurso`), pero ⛔ como lista ni sin tope.
 */

const linea = z.enum(['bdi', 'zattia', 'stunned'])
const dia = z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha va AAAA-MM-DD')])
const mes = z.string().regex(/^\d{4}-\d{2}$/, 'Mes inválido')
const texto = (max) => z.string().max(max, `Hasta ${max} caracteres`)
const id = texto(100)
const prueba = z.enum(['0', '1'])

const conMarca = { marca: linea.optional() }
const periodo = { ...conMarca, desde: dia.optional(), hasta: dia.optional() }

const VISTAS = {
  permisos: {},
  interruptores: {},
  pines: conMarca,
  // Los tokens de la API externa ⛔ llevan marca: viven en la base de BDI (`api/_erp-tokens.js`).
  tokens: {},
  'token-actividad': { id: id.optional() },
  encargadas: conMarca,
  roles: {},
  configuracion: {},
  facturas: {},
  facturacion: {},
  'pedidos-tn': conMarca,
  diferencias: { ...conMarca, fecha: dia.optional() },
  conciliacion: { tienda: z.enum(TIENDAS).optional(), fecha: dia.optional() },
  reglas: conMarca,
  'reglas-libro': conMarca,
  ajustes: { linea: linea.optional() },
  rutas: conMarca,
  redondeo: conMarca,
  vinculos: { ...conMarca, tienda: linea.optional() },
  'vinculos-buscar': { ...conMarca, tienda: linea.optional(), q: texto(100).optional() },
  // «Cambiar producto» de un pedido de TN (Bruno 13-dic): el pedido en vivo, el catálogo con su stock y la venta.
  'cambio-tn': { ...conMarca, tienda: linea, tn_id: z.string().regex(/^\d{1,18}$/), venta_id: id.optional() },
  // El cambio con envío (Bruno 17-dic): los productos de la venta, el plazo y el catálogo.
  'cambio-envio': { ...conMarca, id },
  'falla-envio': { ...conMarca, id },
  redespacho: { ...conMarca, id },
  // La devolución de una compra ya recibida (Bruno 21-dic): `lineas`, las elegidas (ids separados por coma) para recalcular las opciones.
  devolucion: { ...conMarca, id, lineas: z.string().regex(/^[0-9a-f-]{36}(,[0-9a-f-]{36}){0,19}$/i).optional() },
  // El mayorista de Stunned (Bruno 28-dic): el punto de venta, la lista, un pedido, buscar el cliente y sus datos para facturar.
  'mayorista-catalogo': conMarca,
  'mayorista-pedidos': conMarca,
  'mayorista-pedido': { ...conMarca, id },
  'mayorista-clientes': { ...conMarca, q: texto(80) },
  'mayorista-fiscal': { ...conMarca, cliente: id },
  // Posventa (Bruno 21-dic): las incidencias abiertas; `leer=1` le pregunta antes al Correo.
  posventa: { ...conMarca, leer: prueba.optional(), prueba: prueba.optional(), cerradas: prueba.optional() },
  'posventa-correo': { ...conMarca, codigo: texto(60) },
  'posventa-recibir': { ...conMarca, origen: z.enum(['devolucion', 'cambio', 'incidencia']), id },
  'posventa-productos': { ...conMarca, linea: linea.optional(), pedido: texto(20) },
  // Su plata (parte 3): los pagos para cobrar ESE cambio de ESA venta.
  'cambio-envio-pagos': { ...conMarca, id, ventaId: id, monto: z.string().regex(/^\d{1,9}(\.\d{1,2})?$/).optional() },
  'ingresos-productos': { ...conMarca },
  'ingresos-excepcional': { ...conMarca },
  estructura: conMarca,
  proveedores: { ...conMarca, q: texto(200).optional() },
  precio: { ...conMarca, producto: id.optional() },
  stock: { ...conMarca, q: texto(200).optional(), producto: id.optional(), talle: id.optional() },
  'historial-prenda': { ...conMarca, producto: id, talle: id },
  movimientos: periodo,
  transferencias: conMarca,
  'transferencias-doc': { marca: linea.optional(), estado: texto(100).optional() },
  corte: { marca: linea },
  salidas: { marca: linea.optional(), estado: texto(100).optional(), ref: id.optional() },
  depositos: { marca: linea.optional() },
  'producto-historial': { ...conMarca, productId: id.optional() },
  comparacion: conMarca,
  'cargar-venta': conMarca,
  cobros: { ...periodo, prueba: prueba.optional() },
  // La cartera de cheques recibidos (sql/079 del motor): de UNA línea, como Cobros.
  cheques: { ...conMarca, linea: linea.optional(), prueba: prueba.optional() },
  gastos: { ...periodo, prueba: prueba.optional() },
  'empujes-stock': conMarca,
  'ventas-producto': periodo,
  'productos-lista': conMarca,
  'inicio-resultado': conMarca,
  'clientes-lista': conMarca,
  'cliente-ficha': { ...conMarca, clave: id.optional() },
  'cuentas-corrientes': { ...conMarca, prueba: prueba.optional() },
  'cuenta-cliente': { ...periodo, cliente: id.optional(), linea: linea.optional(), prueba: prueba.optional() },
  // La cuenta del cliente del chat en el panel de WhatsApp (BDI): por su id de GN o por el teléfono del chat.
  'cuenta-panel': { ...conMarca, gnId: z.string().regex(/^\d{0,12}$/).optional(), tel: z.string().regex(/^\d{0,20}$/).optional(), prueba: prueba.optional() },
  // El pedido mayorista en el panel (paso 3 del plan «BDI directo al ERP»).
  'pedidos-panel': { ...conMarca, cliente: id.optional(), tel: z.string().regex(/^\d{0,20}$/).optional() },
  'pedido-panel': { ...conMarca, id: id.optional() },
  'pedido-productos': { ...conMarca, id: id.optional(), q: texto(80).optional() },
  'clientes-panel': { ...conMarca, q: texto(80).optional() },
  // La situación crediticia del cliente (BCRA): el CUIT lo lee el servidor de la ficha.
  'bcra-panel': { ...conMarca, cliente: id.optional(), cuit: z.string().regex(/^\d{0,11}$/).optional() },
  // El padrón de ARCA: CUIT ⇒ razón social, condición y domicilio, para completar los datos fiscales al facturar.
  'padron-panel': { ...conMarca, cuit: z.string().regex(/^\d{0,11}$/).optional() },
  // La factura de la Caja con un CUIT sin ficha (Bruno 7-dic): razón social, domicilio y condición desde ARCA.
  'padron-caja': { ...conMarca, cuit: z.string().regex(/^\d{0,11}$/).optional() },
  // Las facturas de la ficha del cliente (facturación de mayoristas, Darío §5).
  'facturas-cliente-panel': { ...conMarca, cliente: id.optional() },
  'preparados-sin-pagar': conMarca,
  'pedidos-sin-cliente': conMarca,
  // La solapa «Pedidos» entera: todos los pedidos abiertos del ERP con su etapa y su pago (Darío 30-nov).
  'pedidos-abiertos-panel': conMarca,
  // El estado (pago, anulado, sin cliente) de los pedidos de «Sin pago», por número del ERP.
  'estado-pedidos-panel': { ...conMarca, numeros: z.string().regex(/^[\d,]{0,2400}$/).optional() },
  // Las fechas de pago de un pedido (Darío 30-nov): las de uno (`numero`) o lo que vence hoy (sin número).
  'pagos-agendados': { ...conMarca, numero: z.string().regex(/^\d{0,12}$/).optional() },
  'stock-lista': conMarca,
  'ventas-lista': periodo,
  // El buscador de Ventas en todas las fechas (Bruno 9-dic): el período elegido separa las de adentro de las de otras fechas.
  'ventas-buscar': { ...periodo, q: texto(200).optional() },
  // «Todas las fechas» (Bruno 9-dic): las anteriores a un momento (ISO), de a tandas.
  'ventas-anteriores': { ...conMarca, antes: texto(40).optional(), limite: z.string().regex(/^\d{1,3}$/).optional() },
  'venta-extra': { ...conMarca, id: id.optional() },
  // Posventa › el panel abre la ficha de UNA venta (Bruno 21-dic): su fila de la lista, ⛔ la lista del día (~7-10 s).
  'venta-una': { ...conMarca, id: id.optional() },
  'pedido-historial': { ...conMarca, id: id.optional() },
  // La diferencia de un «Cambiar producto» (Bruno 14-dic): los pagos para cobrarla y las ventas con un «Pago posible».
  'correccion-pagos': { ...conMarca, id: id.optional(), monto: z.string().regex(/^\d{1,9}(\.\d{1,2})?$/).optional() },
  'diferencia-pagos': { ...conMarca, id: id.optional(), monto: z.string().regex(/^\d{1,9}(\.\d{1,2})?$/).optional() },
  'diferencia-posibles': { ...conMarca },
  // El modal «Cobros» de la fila (Bruno 2-dic): una venta (uuid) o un pedido de TN sin pagar (`tn:<tienda>:<tn_id>`).
  'cobros-venta': { ...conMarca, id: id.optional() },
  ventas: { ...periodo, q: texto(200).optional() },
  venta: { ...conMarca, id: id.optional() },
  // Reimprimir el ticket desde ERP › Ventas (29-oct).
  ticket: { ...conMarca, id: id.optional() },
  'venta-gn-cambio': { ...conMarca, id: id.optional() },
  clientas: { ...conMarca, q: texto(200).optional() },
  saldo: { ...conMarca, doc: texto(30).optional() },
}

export const ACCIONES = [
  'poner-interruptor', 'poner-roles', 'restablecer-roles', 'poner-pin', 'quitar-pin', 'verificar-pin', 'token-crear', 'token-editar', 'token-regenerar', 'token-revocar', 'token-probar', 'cerrar', 'facturar', 'nota-credito', 'nota-debito', 'soltar-precio', 'cargar-precio', 'cargar-costo', 'guardar-proveedor',
  'editar-venta', 'nota-venta', 'cobrar-venta', 'cobrar-pedido', 'cobrar-cuenta', 'anular-pago-cuenta', 'corregir-saldo-inicial', 'precio-a-cuenta', 'cheque-depositar', 'cheque-acreditar', 'cheque-rechazar', 'cargar-venta', 'anular', 'cancelar', 'registrar-devolucion', 'corregir-precio', 'corregir-productos', 'corregir-descuento', 'corregir-medio', 'corregir-medio-pago', 'corregir-monto', 'corregir-cobro-cambio', 'confirmar-vuelta', 'resolver-vuelta', 'cambiar',
  'nota-credito-venta', 'facturar-cambio', 'facturar-venta', 'refacturar-venta', 'guardar-regla', 'sembrar-reglas', 'simular-reglas',
  'prender-caja-reglas', 'crear-ajuste', 'ajustar-local', 'aprobar-ajuste', 'descartar-ajuste', 'eliminar-ajuste', 'poner-ruta', 'poner-redondeo', 'poner-vinculo', 'importar-ingresos', 'importar-ingresos-excepcional', 'reintentar-entregas', 'poner-credito', 'poner-contacto', 'anotar-whatsapp', 'sacar-whatsapp', 'cliente-nuevo-panel', 'factura-libre-panel', 'facturar-pedido-panel', 'parte-pedido-panel', 'factura-enviar-panel', 'ticket-enviar', 'registrar-gasto', 'mandar-stock', 'resolver-paquete', 'cotizar-cambio-tn', 'cambiar-tn',
  'cambio-envio-crear', 'cambio-envio-cancelar', 'cambio-envio-envio', 'cambio-envio-forma', 'cambio-envio-cobrar', 'cambio-envio-descartar', 'cambio-envio-devolver', 'cambio-envio-saldo', 'cambio-envio-devuelta', 'cambio-envio-etiqueta', 'cambio-envio-enviar', 'cambio-envio-agregar', 'cambio-envio-sacar', 'cambio-envio-recibir', 'cambio-envio-no-volvio', 'cambio-envio-desestimar', 'cambio-envio-gift',
  'falla-registrar', 'falla-foto', 'falla-revisar', 'falla-ofrecer', 'falla-responder', 'falla-cancelar', 'falla-devolver',
  'no-encontrado-encontrado', 'no-encontrado-avisada',
  'posventa-cargar', 'posventa-codigo', 'posventa-cerrar', 'posventa-productos', 'posventa-recibir',
  'redespacho-crear', 'redespacho-reclamo',
  'devolucion-crear', 'devolucion-propuesta', 'devolucion-responder', 'devolucion-etiqueta', 'devolucion-recibir', 'devolucion-revisar', 'devolucion-reenviar', 'devolucion-devuelta', 'devolucion-cancelar',
  'diferencia-cobrar', 'diferencia-descartar', 'diferencia-editar', 'diferencia-motivo', 'diferencia-devolver', 'diferencia-saldo', 'diferencia-devuelta',
  'mayorista-guardar', 'mayorista-cambiar', 'mayorista-cliente', 'mayorista-cliente-nuevo', 'mayorista-paso', 'mayorista-anular', 'mayorista-facturar',
  'pedido-entrar', 'pedido-cambiar', 'pedido-a-preparar', 'pedido-anular', 'pedido-envio', 'agendar-pagos',
  'transferencia-crear', 'transferencia-armar', 'transferencia-enviar', 'transferencia-recibir', 'transferencia-cancelar',
  'salida-crear', 'salida-devolver', 'salida-cerrar', 'salida-cancelar',
  'deposito-activar', 'deposito-desactivar',
  'producto-editar', 'variante-editar', 'variante-agregar',
]

/** El cuerpo de una acción: lo de arriba con forma; lo de adentro, con TOPE (largo, cantidad y hondura). */
// `linea` vacía o null es «la de la marca» (`lib/erp/rutas.core.js`).
const cuerpo = z.looseObject({ accion: z.enum(ACCIONES), marca: linea.optional(), linea: z.union([linea, z.literal(''), z.null()]).optional(), mes: mes.optional() })
const TOPE = { texto: 5000, lista: 1000, hondura: 8 }

/**
 * 🔑 El ÚNICO texto largo que entra: el PDF de la factura que se manda por mail (`factura-enviar-panel`, Darío §5). Lo arma
 * el navegador (el dibujo es TS y el servidor ⛔ lo importa) y pesa ~80 KB en base64. Sale del tope general SÓLO ese campo
 * de ESA acción, con su propio techo y la forma de base64; el resto del cuerpo sigue con los 5.000.
 */
export const TEXTO_LARGO = { 'factura-enviar-panel': { pdf: 2_000_000 } }
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/

function sinTope(v, camino = [], hondura = 0) {
  if (hondura > TOPE.hondura) return { camino, error: 'El pedido viene demasiado anidado' }
  if (typeof v === 'string') return v.length > TOPE.texto ? { camino, error: `Hasta ${TOPE.texto} caracteres` } : null
  if (Array.isArray(v)) {
    if (v.length > TOPE.lista) return { camino, error: `Hasta ${TOPE.lista} elementos` }
    for (let i = 0; i < v.length; i++) { const e = sinTope(v[i], [...camino, i], hondura + 1); if (e) return e }
    return null
  }
  if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) { const e = sinTope(x, [...camino, k], hondura + 1); if (e) return e }
  }
  return null
}

const fallo = (camino, error) => ({ status: 400, error: `Pedido inválido${camino.length ? ` (${camino.join('.')})` : ''}: ${error}`, campo: camino.join('.') || null })
const primero = (r) => fallo(r.error.issues[0].path, r.error.issues[0].message)

/**
 * ¿El pedido tiene la forma que el handler sabe atender? `null` si pasa; si no, `{ status: 400, error, campo }`.
 * GET sin `vista` (o `vista=facturacion`) es la facturación del mes: sólo `mes`.
 * @param {{ method: string, query?: Record<string, unknown>, body?: unknown }} req
 */
export function entradaInvalida({ method, query = {}, body }) {
  const q = z.looseObject({ vista: z.string().optional(), mes: mes.optional() }).safeParse(query)
  if (!q.success) return primero(q)
  if (method === 'GET') {
    const forma = q.data.vista === undefined ? {} : VISTAS[q.data.vista]
    if (!forma) return fallo(['vista'], 'Vista desconocida')
    const r = z.looseObject(forma).safeParse(query)
    if (!r.success) return primero(r)
    // Los parámetros que ⛔ se nombran tampoco vienen repetidos (`?x=a&x=b` llega como lista) ni largos.
    for (const [k, v] of Object.entries(query)) {
      if (typeof v !== 'string') return fallo([k], 'Va un solo valor')
      if (v.length > 500) return fallo([k], 'Hasta 500 caracteres')
    }
    return null
  }
  const b = cuerpo.safeParse(body ?? {})
  if (!b.success) return primero(b)
  const largos = TEXTO_LARGO[b.data.accion] || {}
  for (const [k, max] of Object.entries(largos)) {
    const x = body[k]
    if (x === undefined) continue
    if (typeof x !== 'string' || x.length > max || !BASE64.test(x)) return fallo([k], `Va en base64, hasta ${max} caracteres`)
  }
  const resto = Object.keys(largos).length ? Object.fromEntries(Object.entries(body).filter(([k]) => !(k in largos))) : body
  const t = sinTope(resto)
  return t ? fallo(t.camino, t.error) : null
}
