/**
 * ERP, del lado del navegador (`/api/datos?recurso=erp`). Qué ventas se pueden facturar, el techo y
 * el monto de cada factura los decide el SERVIDOR (`api/_erp.js`): de acá sólo viajan los ids.
 */

import { apiFetch } from '@/lib/api-fetch'
import type { FacturaEmitida } from '@/lib/arca/factura-pdf'
import { armarFilasClientes, deTupla } from '@/lib/erp/clientes-lista.core.js'
import { diaArgentino } from '@/lib/envios/portal.core.js'

export type MarcaErp = 'bdi' | 'zattia'

/** `numero`/`cliente`: los de la venta en GN, sólo para mostrar (null si ⛔ se encontró). */
/** `linea`: la de la venta (Zattia/Stunned por sus renglones; en BDI, bdi). */
export type VentaParaFacturar = { marca: MarcaErp; linea?: string; ventaId: string; fecha: string; monto: number; cuentas: string[]; numero?: string | null; cliente?: string | null }
/** Una factura de GN del mes (`ventas_factura_gn`: la fecha es el día de la VENTA, GN ⛔ da el de la factura). */
export type FacturaGN = {
  marca: MarcaErp; linea?: string; ventaId: string; numero: string; tipo: string | null; cae: string | null; estado: string | null; fecha: string | null; monto: number
  venta: { numero: string | null; cliente: string | null }
}

export type MesFacturacion = {
  mes: string
  /** null = la facturación está mal configurada (ver `errorAmbiente`). */
  ambiente: 'homologacion' | 'produccion' | null
  errorAmbiente: string | null
  estado: 'abierto' | 'cerrado'
  cerradoPor: string | null
  cerradoEn: string | null
  techo: number
  techoCalculado: number
  facturadoGN: number
  facturadoMonitor: number
  facturado: number
  pendiente: number
  sinClasificar: Array<{ cuenta: string; monto: number; n: number }>
  ventas: VentaParaFacturar[]
  facturasGN?: FacturaGN[]
  porPedido: number
  /** Mes ya terminado y a ⛔ más de 10 días: se puede facturar con la fecha de su último día, como servicios. */
  cierre?: { fecha: string; dias: number } | null
  puntosDeVenta: Partial<Record<MarcaErp | 'stunned', number | null>>
}

export type ResultadoLote = {
  ambiente: string
  ptoVta: number
  autorizadas: Array<{ ventaId: string; numero: number; cae: string; total: number }>
  rechazadas: Array<{ ventaId: string; motivos: string[] }>
  noSalen: Array<{ ventaId: string; motivos: string[] }>
  /** Con CAE, pero sin atar a su venta del ERP: la ficha todavía ⛔ la muestra. */
  sinAtar?: string[]
}

/**
 * Cuándo se guardó algo por última vez desde el panel (pago, enviar a preparación, entrar un pedido…). Las listas de
 * «Pedidos» la miran para no mostrar lo leído ANTES de ese cambio (Darío 17-nov: Ana y Lucila pagas seguían en «Sin pago»).
 */
export const PEDIDOS_CAMBIARON = 'panel:pedidos-cambiaron'
export const escrituras = { ultima: 0 }

async function pedir<T>(init: RequestInit | null, query: string, fallo: string): Promise<T> {
  const r = await apiFetch(`/api/datos?recurso=erp${query}`, init || undefined)
  const j = await r.json().catch(() => null)
  if (!r.ok) throw Object.assign(new Error((j && j.error) || fallo), { codigo: (j && j.codigo) as string | undefined, datos: j })
  if (init && typeof window !== 'undefined') {
    escrituras.ultima = Date.now()
    try { window.dispatchEvent(new Event(PEDIDOS_CAMBIARON)) } catch {}
  }
  return j as T
}

/**
 * Las listas pesadas (ventas, stock, productos) que piden a la vez Inicio, el menú y la sección: con `reusar`, si ya hay
 * UNA EN VUELO con la misma consulta se espera esa, ⛔ se pide otra (16-nov: de Inicio a Ventas se pedía la lista de BDI
 * entera de nuevo, ~10 s, compitiendo con la primera). Sólo la que está en vuelo: lo ya leído ⛔ se reusa, así una lectura
 * después de guardar algo nunca trae lo de antes. Sin `reusar` (la relectura tras una acción) siempre pide una nueva.
 */
const enVuelo = new Map<string, Promise<unknown>>()
function compartida<T>(consulta: string, reusar: boolean, leer: () => Promise<T>): Promise<T> {
  const ya = reusar ? enVuelo.get(consulta) : undefined
  if (ya) return ya as Promise<T>
  const p: Promise<T> = leer().finally(() => { if (enVuelo.get(consulta) === p) enVuelo.delete(consulta) })
  enVuelo.set(consulta, p)
  return p
}

const post = (body: Record<string, unknown>) => ({
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recurso: 'erp', ...body }),
})

export const leerMes = (mes: string) =>
  pedir<MesFacturacion>(null, `&vista=facturacion&mes=${mes}&nc=${Date.now()}`, 'No se pudo leer la facturación del mes.')

export const leerFacturas = (mes: string) =>
  pedir<{ ambiente: string; facturas: FacturaEmitida[] }>(null, `&vista=facturas&mes=${mes}&nc=${Date.now()}`, 'No se pudieron leer las facturas del mes.')

/** Un lote es de UNA línea: el servidor rechaza las ventas de la otra y factura con el punto de venta de ésta. */
export const facturar = (mes: string, marca: MarcaErp, linea: string, ventaIds: string[], alCierre = false) =>
  pedir<ResultadoLote>(post({ accion: 'facturar', mes, marca, linea, ventaIds, alCierre }), '', 'No se pudo facturar.')

export const notaDeCredito = (facturaId: string, alCierre = false) =>
  pedir<{ ambiente: string; autorizada: { numero: number; cae: string; total: number } }>(post({ accion: 'nota-credito', facturaId, alCierre }), '', 'No se pudo hacer la nota de crédito.')

export const notaDeDebito = (facturaId: string, monto: number) =>
  pedir<{ ambiente: string; autorizada: { numero: number; cae: string; total: number } }>(post({ accion: 'nota-debito', facturaId, monto }), '', 'No se pudo hacer la nota de débito.')

export const cerrarMes = (mes: string) =>
  pedir<{ ok: true; techo: number }>(post({ accion: 'cerrar', mes }), '', 'No se pudo cerrar el mes.')

export type PrendaEncontrada = { producto: string; talle: string; nombre: string | null; talleNombre: string | null; sku: string | null; barcode: string | null; gn: number; /** Stock por depósito del espejo (Nueva venta). */ porDeposito?: Record<string, number> }

export type MovimientoLibro = {
  id: string; deposito: string; cantidad: number; saldo: number; tipo: string; origen: string
  origen_ref: string; ocurrido_en: string; linea: string; detalle: Record<string, unknown> | null
}

export type StockDePrenda = {
  prenda: Omit<PrendaEncontrada, 'gn'>
  depositos: Array<{ deposito: string; libro: number; gn: number | null; diferencia: number | null }>
  historial: MovimientoLibro[]
  sinDeposito: string[]
}

/** Precio por lista y costo de un producto (`erp › Precios`). */
export type FilaPrecio = { lista: string; nombre: string; precio: number | null; fuente: string | null; desde: string | null; usuario: string | null; motivo: string | null; deLista: string | null; sigue: string | null; puedeSoltar: boolean }
export type PrecioDeProducto = {
  producto: string; nombre: string | null; skus: number; tnLeidaEn: string | null
  listas: FilaPrecio[]
  /** El precio de su campaña de Liquidación si la prenda es de feria: lo que cobra el local (⛔ el de la lista). */
  feria: number | null
  costo: { costo: number | null; proveedor: string | null; proveedorId: string | null; fuente: string; desde: string; usuario: string; motivo: string | null } | null
  /** El proveedor del PRODUCTO: el de su última OC de Ingresos o, si ⛔ entró por ninguna, el texto de GN. */
  proveedor: { id: string; nombre: string; origen: 'ingresos' | 'gn'; oc: { label: string | null; /** AAAA-MM-DD */ fecha: string } | null } | null
  gn: { precio: number | null; mayorista: number | null; costo?: number | null } | null
  tn: { tienda: string; variantes: number; precio: number | null; promocional: number | null; cobra: number | null; costo?: number | null; distintos: boolean } | null
  avisos: string[]
  /** ¿Vino el costo? Sin `costos` (todos menos Admin y Administración) el servidor ⛔ lo manda: ni el del ERP, ni GN, ni TN, ni su historial. */
  costos: boolean
  historial: Array<{ que: 'precio' | 'costo'; lista: string | null; valor: number | null; fuente: string; desde: string; usuario: string; motivo: string | null; proveedor?: string | null }>
}
export const leerPrecioDeProducto = (marca: MarcaErp, producto: string) =>
  pedir<PrecioDeProducto>(null, `&vista=precio&marca=${marca}&producto=${producto}&nc=${Date.now()}`, 'No se pudo leer el precio.')

/** Cargar un precio (de una lista) o el costo en el ERP: una fila nueva, ⛔ toca GN ni TN. */
export type CargaPrecio = { que: 'precio' | 'costo'; producto: string; monto: number; lista?: string; desde?: string; motivo?: string; proveedor?: string; proveedorId?: string }
export const cargarPrecioCosto = (marca: MarcaErp, c: CargaPrecio) =>
  pedir<{ ok: true; futuro: boolean; aviso: string | null }>(post({ accion: c.que === 'precio' ? 'cargar-precio' : 'cargar-costo', marca, ...c }), '', 'No se pudo cargar.')

/** El precio cargado de una lista vuelve a seguir a la suya (motor sql/018): una fila nueva, la carga queda en el historial. */
export const soltarPrecio = (marca: MarcaErp, s: { producto: string; lista: string; motivo?: string }) =>
  pedir<{ ok: true; precio: number | null; deLista: string | null }>(post({ accion: 'soltar-precio', marca, ...s }), '', 'No se pudo volver a seguir.')

/** Editar el producto en el ERP (motor sql/037; `api/_erp-catalogo.js`, sólo Admin). Cada cambio deja antes → después en `catalogo_edicion`. */
export type CambioCatalogo = { campo: string; antes: string | null; despues: string | null }
export type ResultadoEdicion = { ok: true; cambios: CambioCatalogo[]; desde_gn: boolean; variante: unknown; avisos: { codigo: string; texto: string }[] }
export const editarProductoErp = (marca: MarcaErp, productId: string, cambios: { nombre?: string; categoria?: string | null; activo?: boolean }) =>
  pedir<ResultadoEdicion>(post({ accion: 'producto-editar', marca, productId, cambios }), '', 'No se pudo editar el producto.')
export const editarVarianteErp = (marca: MarcaErp, productId: string, sizeId: string, cambios: { talle?: string; sku?: string | null; barcode?: string | null }) =>
  pedir<ResultadoEdicion>(post({ accion: 'variante-editar', marca, productId, sizeId, cambios }), '', 'No se pudo editar la variante.')
export const agregarVarianteErp = (marca: MarcaErp, productId: string, v: { talle: string; sku?: string; barcode?: string }) =>
  pedir<ResultadoEdicion>(post({ accion: 'variante-agregar', marca, productId, ...v }), '', 'No se pudo agregar la variante.')
export type HechoEdicion = { entidad: string; size_id: string | null; campo: string; antes: string | null; despues: string | null; usuario: string; creada_en: string; desde_gn: boolean }
export const leerHistorialDeEdicion = (marca: MarcaErp, productId: string) =>
  pedir<{ historial: HechoEdicion[] }>(null, `&vista=producto-historial&marca=${marca}&productId=${productId}&nc=${Date.now()}`, 'No se pudo leer el historial de ediciones.')

/** Los proveedores del ERP (sql/013) para elegir en el costo. Sin la tabla, el API contesta 409 y se escribe el texto. */
export type ProveedorErp = { id: string; nombre: string; cuit: string | null; nombreGn: string | null; productos: number; activo: boolean }
/** De UNA línea (30-oct): en Zattia, sin `linea`, el servidor contesta 400. `elegir` («Cargar costo») suma los que todavía ⛔ tienen productos. */
export const leerProveedores = (marca: MarcaErp, linea: LineaErp, elegir = false) =>
  pedir<{ proveedores: ProveedorErp[] }>(null, `&vista=proveedores&marca=${marca}&linea=${linea}${elegir ? '&elegir=1' : ''}&nc=${Date.now()}`, 'No se pudieron leer los proveedores.')
export const guardarProveedor = (marca: MarcaErp, p: { nombre: string; cuit?: string }) =>
  pedir<{ ok: true; yaExistia: boolean; proveedor: { id: string; nombre: string; cuit: string | null } }>(post({ accion: 'guardar-proveedor', marca, ...p }), '', 'No se pudo guardar el proveedor.')

export const buscarPrendas = (marca: MarcaErp, q: string) =>
  pedir<{ variantes: PrendaEncontrada[]; cortado: boolean }>(null, `&vista=stock&marca=${marca}&q=${encodeURIComponent(q)}`, 'No se pudo buscar.')

export const leerStockDePrenda = (marca: MarcaErp, producto: string, talle: string) =>
  pedir<StockDePrenda>(null, `&vista=stock&marca=${marca}&producto=${producto}&talle=${talle}&nc=${Date.now()}`, 'No se pudo leer el stock del producto.')

export type FilaHistorial = {
  id: string; cuando: string; horaExacta: boolean; deposito: string; depositoNombre: string
  tipo: string; tipoNombre: string; grupo: string; ref: string; cantidad: number; saldo: number; saldoTotal: number; desc: string; quien: string | null
}
export type HistorialDePrenda = { filas: FilaHistorial[]; depositos: Array<{ deposito: string; nombre: string; saldo: number; movimientos: number }>; total: number; prenda?: { nombre: string | null; talleNombre: string | null; sku: string | null; barcode: string | null } }
export const leerHistorialDePrenda = (marca: MarcaErp, producto: string, talle: string) =>
  pedir<HistorialDePrenda>(null, `&vista=historial-prenda&marca=${marca}&producto=${producto}&talle=${talle}&nc=${Date.now()}`, 'No se pudieron leer los movimientos del producto.')

export type TiendaErp = 'bdi' | 'zattia' | 'stunned'
export type FilaConciliacion = {
  tipo: string; clase: string; clave: string; dias: number
  producto: string | null; talle: string | null; nombre: string | null; talleNombre: string | null; sku: string | null
  tn: number | null; erp: number | null; gn: number | null; reservado: number
  numero: string | null; estado: string | null; medio: string | null; total: number | null; totalErp: number | null; motivo: string | null; link: string | null
}
export type ConciliacionDelDia = {
  sinTablas: boolean; fecha: string | null; dias: string[]; calculadoEn: string | null
  grupos: Array<{ tipo: string; clase: string; nombre: string; mirar: string; filas: FilaConciliacion[]; deAntes: number }>
  tarjetas: Array<{ tipo: string; nombre: string; unidad: string; calculado: boolean; total: number | null; cierran?: number | null; aparte?: number; noCierran?: number }>
  gn: { calculado: boolean; sinExplicar: number | null; /** La tienda ya cortó: Gestión Nube ⛔ se compara. */ sinGn?: boolean }
  enVuelo: number; desconocidas: number; noCierran: number
}

export const leerConciliacion = (tienda: TiendaErp, fecha: string | null) =>
  pedir<ConciliacionDelDia>(null, `&vista=conciliacion&tienda=${tienda}${fecha ? `&fecha=${fecha}` : ''}&nc=${Date.now()}`, 'No se pudo leer la conciliación del día.')

export type LineaErp = TiendaErp
export type AvisoAjuste = { codigo: string; texto: string }
export type FilaAContar = {
  clave: string; producto: string; talle: string; nombre: string | null; talleNombre: string | null; sku: string | null
  fuente: 'conciliacion' | 'contar'; donde: string[]; tienda: number | null; erp: number | null; gn: number | null; dias: number | null
  venta: { numero: number; autoriza: string | null; ocurridaEn: string } | null; deposito: string
  ajuste: { numero: number; estado: string; deposito: string } | null
}
export type RenglonAjuste = {
  n: number; producto: string; talle: string; sku: string | null; nombre: string | null; talleNombre: string | null
  antes: number; contado: number | null; diferencia: number; despues: number; ahora: number | null
}
export type AjusteStock = {
  id: string; numero: number; linea: string; deposito: string; motivo: string; motivoNombre: string; detalle: string | null
  fuente: string; estado: 'para_aprobar' | 'aplicado' | 'rechazado' | 'eliminado'; creadoPor: string; creadoEn: string
  resueltoPor: string | null; resueltoEn: string | null; rechazo: string | null; neto: number; renglones: RenglonAjuste[]; seMovio: number
  /** Aplicado y hecho a mano (o por Conteo de depósito) después del corte: Admin lo puede «Eliminar» (motor `porQueNoSeElimina`). */
  eliminable: boolean; eliminadoPor: string | null; eliminadoEn: string | null
}
export type AjustesDeLinea = { fecha: string | null; sinConciliacion: boolean; pendientes: FilaAContar[]; enAjuste: FilaAContar[]; ajustes: AjusteStock[] }
export type RenglonNuevo = { producto: string; talle: string; sku?: string | null; barcode?: string | null; contado?: number; cantidad?: number }

export const leerAjustes = (linea: LineaErp) =>
  pedir<AjustesDeLinea>(null, `&vista=ajustes&linea=${linea}&nc=${Date.now()}`, 'No se pudieron leer los ajustes.')
export const crearAjuste = (a: { linea: LineaErp; deposito: string; motivo: string; detalle: string; fuente: string; renglones: RenglonNuevo[] }) =>
  pedir<{ ok: true; numero: number; id: string; renglones: number; avisos: AvisoAjuste[] }>(post({ accion: 'crear-ajuste', ...a }), '', 'No se pudo preparar el ajuste.')
export const aprobarAjuste = (linea: LineaErp, ajusteId: string) =>
  pedir<{ ok: true; numero: number; movimientos: number; avisos: AvisoAjuste[] }>(post({ accion: 'aprobar-ajuste', linea, ajusteId }), '', 'No se pudo aprobar el ajuste.')
export const descartarAjuste = (linea: LineaErp, ajusteId: string, motivo: string) =>
  pedir<{ ok: true; numero: number }>(post({ accion: 'descartar-ajuste', linea, ajusteId, motivo }), '', 'No se pudo descartar el ajuste.')
export const eliminarAjuste = (linea: LineaErp, ajusteId: string) =>
  pedir<{ ok: true; numero: number; movimientos: number }>(post({ accion: 'eliminar-ajuste', linea, ajusteId }), '', 'No se pudo eliminar el ajuste.')


export type VentaPropia = {
  /** El id de su copia en las tablas del sistema anterior. */
  copia?: string
  /** La orden de Tienda Nube de la que salió; sólo con `orden` en la búsqueda (el cambio). */
  ordenTn?: string
  id: string; numero: number; marca: 'bdi' | 'zattia' | 'stunned'; tipo: 'venta' | 'cambio'; estado: 'confirmada' | 'anulada'
  origen: string; canal: string; deposito: string; total: number; prueba: boolean; ocurridaEn: string; cliente: string | null
  /** El CB que se retira en el local y ya llegó (Bruno 22-dic); lo pone sólo el buscador (`vista=ventas`). */
  retira?: import('@/components/caja/useCambio').CambioARetirar | null
  /** El CB que se retira en el local y todavía ⛔ llegó (Bruno 24-dic). */
  enCamino?: import('@/components/caja/useCambio').CambioEnCamino | null
}

/** 🩱 Una bikini de la venta (motor `detalle.tn.conjuntos` / `detalle.conjuntos`): qué partes, en qué talle, van juntas. */
export type ConjuntoDeVenta = { variant_id: number | null; nombre: string | null; cantidad: number; piezas: Array<{ product_id: number; size_id: number; cantidad: number }> }
export type FichaDeVenta = {
  /** Las bikinis de la venta (el cambio sabe qué renglones van juntos). Vacío en el servidor viejo. */
  conjuntos?: ConjuntoDeVenta[]
  /** La compra a cuenta la cargó GN a un cliente sin crédito (`detalle.cuenta_autoriza.motivo = 'gn'`). */
  sinCreditoGN?: boolean
  /** El envío que pagó el cliente (TN, GN, mayorista): va aparte de los productos. 0 = sin envío. */
  envio?: number
  venta: VentaPropia & { totalOriginal?: number | null; subtotal: number; usuario: string; registradaEn: string; origenRef: string; gnSaleId: string | null; ventaOriginalId: string | null }
  cliente: { nombre: string | null; doc: string | null; email: string | null; whatsapp: string | null } | null
  lineas: Array<{
    id: string; n: number; producto: string; talle: string; nombre: string | null; talleNombre: string | null; sku: string | null
    cantidad: number; precio: number; descuento: number; rebaja: number; importe: number; devuelta: boolean; lineaOrigenId: string | null
    /** Unidades de esta línea que ya volvieron en cambios confirmados. */
    cambiado: number
    /** Lo que vale en un cambio: la LISTA de la Caja si la venta es historia de GN con el redondeo adentro (Bruno 22-nov). */
    importeCambio?: number
    /** El código de barras de la prenda (espejo `inventario`): lo que se escanea en el desarme. */
    codigo: string | null
    /** Corregida (motor sql/088): nació de una corrección / la cantidad vendida si después se sacó algo. */
    agregada?: boolean; cantidadOriginal?: number | null
  }>
  pagos: Array<{ id?: string; cuenta: string | null; medio: string | null; monto: number; base: number | null; porcentaje: number | null }>
  anulacion: { motivo: string; usuario: string; anuladaEn: string; devolucion: unknown; vuelta: Vuelta } | null
  /** §17: lo que se devuelve al anular y si la prenda ya volvió (null = el servidor viejo ⛔ lo manda). */
  devolucion: DevolucionDeVenta | null
  facturas: Array<{ facturaId: string; tipo: 'factura' | 'nc' | 'nd' }>
  facturada: boolean
  /** La factura ya se anuló con nota de crédito. */
  conNotaDeCredito: boolean
  /** Las NC atadas ya acreditan la factura entera (⇒ ⛔ se ofrece otra). */
  acreditadaEntera: boolean
  cambios: VentaPropia[]
  original: VentaPropia | null
  /** null = se puede anular; si no, por qué no. */
  puedeAnular: string | null
}

/** `propias`: sin la historia importada de GN (`origen = 'gn'`), que repite números del ERP. */
export const buscarVentas = (marca: MarcaErp, f: { q: string; desde: string; hasta: string; propias?: boolean; orden?: boolean }) =>
  pedir<{ ventas: VentaPropia[]; cortado: boolean }>(null, `&vista=ventas&marca=${marca}&q=${encodeURIComponent(f.q)}&desde=${f.desde}&hasta=${f.hasta}${f.propias ? '&propias=1' : ''}${f.orden ? '&orden=1' : ''}&nc=${Date.now()}`, 'No se pudo buscar.')

/** `deCaja`: `id` es el de la venta de la Caja (`caja_venta.id`), ⛔ el de Areben Gestión. */
export const leerFichaDeVenta = (marca: MarcaErp, id: string, { deCaja = false }: { deCaja?: boolean } = {}) =>
  pedir<FichaDeVenta>(null, `&vista=venta&marca=${marca}&id=${id}${deCaja ? '&caja=1' : ''}&nc=${Date.now()}`, 'No se pudo leer la venta.')
/** Para REIMPRIMIR desde ERP › Ventas (29-oct): la fila de la Caja si la venta es de ahí, y de qué venta salió un cambio. */
export type TicketDeVentaErp = { cajaVenta: import('@/lib/caja/cliente').Venta | null; cambioDe: { sin_ticket?: boolean; numero?: string | number; gn_venta?: string | number; venta_id?: string; /** Varias ventas del ERP en un cambio. */ ventas?: Array<{ id: string; numero: number | null }> } | null }
export const leerTicketDeVenta = (marca: MarcaErp, id: string) =>
  pedir<TicketDeVentaErp>(null, `&vista=ticket&marca=${marca}&id=${id}&nc=${Date.now()}`, 'No se pudo leer el ticket de la venta.')
/** ✉️ Enviar o reenviar por mail el ticket de una venta de la Caja (`id`: el de Areben Gestión). */
export const enviarTicketErp = (marca: MarcaErp, id: string, email: string, reenvio: string) =>
  pedir<import('@/lib/caja/cliente').TicketEnviado>(post({ accion: 'ticket-enviar', marca, id, email, reenvio }), '', 'No se pudo enviar: volvé a intentar.')

/** Adónde va la prenda de una anulación (37a): al instante, «a desarmar» (empaquetado) o «a recibir» (ya salió). */
export type Vuelta = 'ya' | 'a_desarmar' | 'a_recibir'

export type DevolucionDeVenta = {
  /** La base tiene la 028 (devoluciones propias). */
  conDevolucion: boolean
  /** La llave `DEVOLUCION_CON_PIN` de la marca (apagada). */
  pin: boolean
  vueltaSiAnula: Vuelta
  /** Lo pagado en plata (⛔ saldo ni cuenta corriente): lo que vuelve con «la plata». */
  pagadoEnPlata: number
  /** Lo mismo a precio de lista: lo que queda con «saldo a favor». */
  aLista: number
  devoluciones: Array<{ forma: 'plata' | 'saldo'; cuenta: string | null; medio: string | null; monto: number; usuario: string; en: string }>
  volvio: { usuario: string; en: string } | null
  /** «Pendiente de devolución» (motor sql/104): la plata de TN que devuelve Administración. `registradaEn` = ya la devolvió. */
  pendiente?: { monto: number; medio: string | null; usuario: string; en: string; registradaPor: string | null; registradaEn: string | null } | null
}

/** Lo que devuelve «Cancelar venta» (`api/_erp-cancelar.js`). */
/** La caja cerrada que movió una corrección (Bruno 24-dic): `ajustada: false` = quedó «Sin ajustar». */
export type CajaAjustada = { codigo: string; ajustada: boolean }
export type CancelacionHecha = {
  ok: true
  cajas?: CajaAjustada[]
  /** La plata salió de la caja de hoy: la salida cargada, o la que ⛔ se pudo cargar. */
  salida?: number; salidaSinCargar?: number
  vuelta: Vuelta
  devolucion: { forma: string; monto: number; pagos: Array<{ medio: string | null; monto: number }> } | null
  saldo: number | null
  ncPendiente: boolean
  /** El ajuste «Sin stock», o null. `error` = la venta se canceló pero el ajuste ⛔ se hizo. */
  ajuste: { numero: number } | { error: string } | null
  /** El de un «Producto no encontrado», en el Depósito. */ ajusteDeposito?: { numero: number } | { error: string } | null
  alertas: Array<{ titulo: string; quedan: Record<string, number> } | { error: string }>
  /** La plata quedó «Pendiente de devolución» (venta de Tienda Nube con «Devolver la plata»). */
  pendiente: { monto: number; tarea?: { error: string } } | null
  /** La venta es de Tienda Nube: el pedido se cancela a mano en Tienda Nube. */
  tiendaNube: boolean
}

export const cancelarVenta = (marca: MarcaErp, x: { ventaId: string; motivo: string; porque?: string; sinStock: string[]; /** Viene de un «Producto no encontrado»: eso se ajusta en el Depósito. */ noEncontrado?: boolean; devolucion: { forma: 'plata' | 'saldo' }; /** Una venta en efectivo de una caja ya cerrada: ¿salió plata de la caja de hoy? (Bruno 24-dic) */ cajaDeHoy?: boolean; cliente?: { doc: string; nombre: string } }) =>
  pedir<CancelacionHecha>(post({ accion: 'cancelar', marca, ...x }), '', 'No se pudo cancelar.')

export const registrarDevolucion = (marca: MarcaErp, ventaId: string) =>
  pedir<{ ok: true; monto: number }>(post({ accion: 'registrar-devolucion', marca, ventaId }), '', 'No se pudo registrar la devolución.')

export const anularVenta = (marca: MarcaErp, ventaId: string, motivo: string, devolucion: { forma: 'plata' | 'saldo' }, cliente?: { doc: string; nombre: string }) =>
  pedir<{ ok: true; movimientos: number; ncPendiente: boolean; vuelta: Vuelta; devolucion: { forma: string; monto: number; pagos: Array<{ medio: string | null; monto: number }> } | null; saldo: number | null }>(
    post({ accion: 'anular', marca, ventaId, motivo, devolucion, ...(cliente ? { cliente } : {}) }), '', 'No se pudo anular.')

/** §17 Las prendas de la anulada volvieron (se escaneó el desarme): el libro las suma. */
export const confirmarVuelta = (marca: MarcaErp, ventaId: string) =>
  pedir<{ ok: true; movimientos: number; vuelta: Vuelta }>(post({ accion: 'confirmar-vuelta', marca, ventaId }), '', 'No se pudo confirmar el desarme.')

/** Lo que se lleva en un cambio: la forma de `ItemCaja` de la Caja (el servidor lo arma con `renglones`). */
export type PrendaNueva = { product_id: number; size_id: number; cantidad: number; precio: number; sku?: string | null }

/** Una ficha de clienta (contrato §11) para la factura A: lo que la Caja completa sola. */
export type Clienta = { doc: string | null; nombre: string; razonSocial: string | null; domicilio: string | null; condicion: 'ri' | 'monotributo' | null }
/** Sin `linea`, las fichas de la empresa (factura A, Cargar venta: ELIGEN una); con ella, sólo las de esa línea (el ⌘K). */
export const buscarClientas = (marca: MarcaErp, q: string, linea?: 'zattia' | 'stunned') =>
  pedir<{ clientas: Clienta[] }>(null, `&vista=clientas&marca=${marca}&q=${encodeURIComponent(q)}${linea ? `&linea=${linea}` : ''}`, 'No se pudo buscar la clienta.')

/** El padrón de ARCA para un CUIT SIN ficha (Bruno 7-dic): razón social, condición y domicilio. Sólo lee. */
export type PadronDeCaja = { cuit: string; razonSocial: string | null; condicion: 'ri' | 'monotributo' | null; domicilio: string | null; avisos: string[] }
export const leerPadronCaja = (marca: MarcaErp, cuit: string) =>
  pedir<PadronDeCaja>(null, `&vista=padron-caja&marca=${marca}&cuit=${encodeURIComponent(cuit.replace(/\D/g, ''))}`, 'No se pudo: volvé a intentar.')

/** El saldo a favor de una clienta en el libro de la venta que se cambia (`prueba` de esa venta). */
export const leerSaldo = (marca: MarcaErp, doc: string, prueba = true, linea?: string) =>
  pedir<{ cliente: { nombre: string } | null; saldo: number }>(null, `&vista=saldo&marca=${marca}&doc=${encodeURIComponent(doc)}&prueba=${prueba ? 1 : 0}${linea ? `&linea=${linea}` : ''}&nc=${Date.now()}`, 'No se pudo leer el saldo.')

/**
 * Una venta de Gestión Nube para el cambio SUELTO (`vista=venta-gn-cambio`): sólo los productos de las líneas de esa base que ya
 * cortaron (`erp_corte`), cada uno con su `linea`, lo que se pagó por unidad (el servidor lo pone desde el espejo) y cuántos ya se
 * cambiaron. `id` = el id o el número de la venta.
 */
export type VentaGnCambio = {
  venta: { id: string; numero: string | number; fecha: string | null; cliente: string | null; prueba: boolean }
  lineas: Array<{ product_id: number; size_id: number; sku: string | null; nombre: string | null; talle: string | null; cantidad: number; precio: number; cambiado: number; linea: string }>
}
export const leerVentaGnCambio = (id: string, marca: MarcaErp) =>
  pedir<VentaGnCambio>(null, `&vista=venta-gn-cambio&marca=${marca}&id=${encodeURIComponent(id)}&nc=${Date.now()}`, 'No se pudo leer la venta del sistema anterior.')

/** El PIN de la encargada, probado antes de seguir (el cambio sin ticket); el servidor lo vuelve a verificar al confirmar. */
export const verificarPin = (persona: string, pin: string, marca: MarcaErp) =>
  pedir<{ ok: true; persona: string }>(post({ accion: 'verificar-pin', marca, persona, pin }), '', 'No se pudo probar el PIN.')

export type ClienteCambio = { doc: string; nombre: string; whatsapp?: string | null; email?: string | null }
export type CruceCambio = { estado: string; motivo?: string }
export type PagoMp = { id: string; monto: number; cuando: string; origen?: string; coincide: boolean; diferencia: number }
export type RespuestaCambio =
  | { ok: true; esperando?: false; venta: { id: string; numero: number; diferencia?: number }; total: number; aFavor: number; desestimado?: number; saldo: number | null; ncPendiente: boolean; yaExistia: boolean; mail?: { error?: string }; /** «Exclusivo online»: lo que quedó en el local y vuelve al depósito (al retirar un CB). */ alDeposito?: string[] }
  | { ok: true; esperando: true; espera: number; total: number; desde: string; cruce: CruceCambio; recientes?: PagoMp[]; cuentaMp?: string | null }

/**
 * Las salidas de «Validar transferencia» en el cambio (ventana nueva, Bruno 10/13-dic, Tablero 2529): las mismas de la venta. El
 * servidor las valida y registra el cambio (`leerSalidaCambio`).
 */
export type SalidaCambio =
  | { tipo: 'comprobante'; encargada: { persona: string; pin: string }; nota?: string; operacion?: string; pago?: string | null }
  | { tipo: 'cuenta'; encargada: { persona: string; pin: string }; nota?: string; titular: string; banco?: string }
  | { tipo: 'varios'; pagos: string[] }
  | { tipo: 'sin_cuenta'; operacion?: string }

/**
 * El cambio. Con transferencia contesta `esperando` hasta que llega el pago: la pantalla repite el MISMO
 * pedido (mismo `id` y `desde`), y con `pago` (el que eligió) o `comprobante` (sin cuenta de MP).
 */
/** `volvio`: el talle (id) que volvió de verdad cuando ⛔ es el del ticket: entra ése al stock (las bikinis, Bruno 19-dic). */
export type DevueltaSuelta = { productId: number; sizeId: number; cantidad: number; sku?: string | null; precio?: number; volvio?: number }
export const cambiarVenta = (marca: MarcaErp, c: {
  id: string
  /** Una venta del ERP (con `lineaId` en cada devuelta), o ⛔ ninguna: el cambio SUELTO de Stunned. */
  ventaId?: string
  /** «Cambiar en el local» de una falla (parte 6c): lo que vuelve va a «Fallado». */
  fallaId?: string
  /** El CB que se retira en el local: este cambio lo cierra. */
  cambioId?: string
  /** El CB que este cambio común reemplaza: se cancela en la misma transacción (Bruno 24-dic). */
  cancelaCambioId?: string
  /** El cambio SUELTO: una venta de Gestión Nube (el servidor pone el precio pagado) o, con `sinTicket`, ninguna (precio de la cajera + PIN). */
  gnVentaId?: string; sinTicket?: boolean; pin?: string; pinPersona?: string
  /** Varias ventas del ERP en un cambio (Bruno 7-dic): cada devuelta con la `lineaId` de SU venta, ⛔ `ventaId`. */
  varias?: boolean
  /** Bruno (14-nov): lo que queda a favor ⛔ se guarda (la clienta lo deja). Va con `pin` y `pinPersona` de la encargada. */
  desestimar?: boolean
  devueltas: Array<{ lineaId: string; cantidad: number; volvio?: number } | DevueltaSuelta>; items: PrendaNueva[]
  pagos: Array<{ cuenta: number; base?: number }>; total: number; desde?: string | null; pago?: string | null; comprobante?: string | null; cliente?: ClienteCambio | null; saldo?: number
  /** Una salida de la ventana de la transferencia; `todos`: la lista de pagos larga (comprobante, varios pagos). */
  salida?: SalidaCambio; todos?: boolean
}) =>
  pedir<RespuestaCambio>(post({ accion: 'cambiar', marca, ...c }), '', 'No se pudo registrar el cambio.')

/** La factura a pedido de una venta propia (`erp › Caja`). B sin documento = consumidor final sin identificar. */
export type PedidoFactura = {
  ventaId: string; clase: 'A' | 'B'; doc?: string; /** B con documento: guarda la clienta y la venta a su nombre. */ nombre?: string; condicion?: 'ri' | 'monotributo'; razonSocial?: string; domicilio?: string; reimprimir?: boolean
}
export const facturarVenta = (marca: MarcaErp, p: PedidoFactura) =>
  pedir<{ ok: true; yaEstaba: boolean; sinAtar: string | null; sinFicha?: string | null; factura: FacturaEmitida }>(post({ accion: 'facturar-venta', marca, ...p }), '', 'No se pudo facturar.')

/** «Facturar a otra empresa»: la NC de la factura vigente y una factura nueva por el mismo importe al receptor nuevo. */
export type FacturaActual = { tipo: number; ptoVta: number; numero: number; total: number; docNro: number; vigente: boolean } | null
export const simularRefactura = (marca: MarcaErp, ventaId: string) =>
  pedir<{ ok: true; simulado: true; actual: FacturaActual }>(post({ accion: 'refacturar-venta', marca, ventaId, simular: true }), '', 'No se pudo leer la factura.')
export const refacturarVenta = (marca: MarcaErp, p: PedidoFactura) =>
  pedir<{ ok: true; nc: FacturaEmitida | null; factura: FacturaEmitida; avisos: string[] }>(post({ accion: 'refacturar-venta', marca, ...p }), '', 'No se pudo facturar a otra empresa.')

/** Facturar un CAMBIO: NC por lo devuelto + factura por lo nuevo, con el receptor de la factura original. */
export type CambioFacturado =
  | { ok: true; simulado: true; clase: 'A' | 'B'; nc: number; factura: number; ncYa: boolean; facturaYa: boolean; sinFacturaOriginal?: boolean }
  | { ok: true; simulado?: false; yaEstaban: boolean; nc: FacturaEmitida | null; factura: FacturaEmitida | null; avisos: string[] }
export const facturarCambio = (marca: MarcaErp, ventaId: string, simular = false) =>
  pedir<CambioFacturado>(post({ accion: 'facturar-cambio', marca, ventaId, simular }), '', 'No se pudo facturar el cambio.')

/** La nota de crédito de una venta propia ANULADA que tenía factura (desde su ficha). */
export const notaDeCreditoDeVenta = (marca: MarcaErp, ventaId: string) =>
  pedir<{ ok: true; ambiente: string; sinAtar: string | null; autorizada: { id: string; numero: number; cae: string; total: number } }>(post({ accion: 'nota-credito-venta', marca, ventaId }), '', 'No se pudo hacer la nota de crédito.')

/** Las REGLAS COMERCIALES por forma de pago (motor sql/016, `api/_erp-reglas.js`). La cuenta la hace el núcleo del motor. */
export type MedioRegla = 'efectivo' | 'transferencia' | 'debito' | 'credito'
export type ReglaComercial = {
  id?: string; nombre: string; fin: string | null; marca?: string; canal: 'local' | 'online'; campania: string | null
  alcance: 'todo' | 'categorias' | 'productos' | 'variantes'; alcance_ids: string[]; medios: MedioRegla[]
  banco: string | null; cuotas: number | null; monto_minimo: number | null
  efecto: 'descuento' | 'recargo' | 'final' | 'no'; pct: number | null
  desde: string | null; hasta: string | null; dias: number[] | null; activa: boolean; origen?: 'carga' | 'caja' | 'agenda'
  usuario?: string; actualizada_por?: string | null; actualizada_en?: string | null
}
export type ReglasDeMarca = {
  reglas: ReglaComercial[]; agenda: ReglaComercial[]
  caja: { reglas: ReglaComercial[]; avisos: string[]; feriaCampanias: string[]; diferencias: { sinTraer: boolean; faltan: string[]; sobran: string[] } }
  campanias: Array<{ id: string; nombre: string; estado: string; feria: boolean }>
  /** Parte 3: si la Caja cobra con las reglas (con qué copia, si está al día, y lo que la Caja no puede cobrar). */
  cobraConReglas: { prendida: boolean; copiadasEn: string | null; por: string | null; alDia: boolean; noCobra: Array<{ id: string; nombre: string; porque: string }> }
}
/** Lo que pasó con la copia de la Caja al guardar una regla (null: la Caja no cobra con las reglas). */
export type CopiaEnCaja = { copiadas: number } | { error: string } | null
export type PagoSimulado = {
  medio: MedioRegla; renglones: number[]; base: number; rebaja: number; pct: number; descuento: number; redondeo: number; monto: number
  regla: { id: string | null; nombre: string } | null; juego: string; perdieron: Array<{ id: string | null; nombre: string; efecto: string }>
}
export type FormaSimulada = { medio: MedioRegla; ok: true; subtotal: number; aVenta: number; total: number; pagos: PagoSimulado[] } | { medio: MedioRegla; ok: false; error: string }
export type Simulacion = {
  renglones: Array<{ product_id: number; nombre: string; cantidad: number; precio: number; precioCargado: number; precioDeCampania: number | null; campanias: string[]; categorias: string[] }>
  formas: FormaSimulada[]; fecha: string; canal: string; redondeo: number
}
export type PrendaASimular = { producto: string | null; nombre: string; precio: string; cantidad: number; campanias?: string[]; categorias?: string[]; linea?: 'stunned' }
export type PedidoSimulacion = { renglones: PrendaASimular[]; fecha?: string; canal: 'local' | 'online'; banco?: string; cuotas?: number; rebaja?: { tipo: 'pct' | 'pesos'; valor: string } | null; borrador?: ReglaComercial | null }

export const leerReglas = (marca: MarcaErp) =>
  pedir<ReglasDeMarca>(null, `&vista=reglas&marca=${marca}&nc=${Date.now()}`, 'No se pudieron leer las reglas.')
export const guardarRegla = (marca: MarcaErp, regla: ReglaComercial) =>
  pedir<{ ok: true; regla: ReglaComercial; nueva: boolean; caja: CopiaEnCaja }>(post({ accion: 'guardar-regla', marca, regla }), '', 'No se pudo guardar la regla.')
export const traerReglasDeCaja = (marca: MarcaErp, escribir: boolean) =>
  pedir<{ ok: true; sembradas: number; yaEstaban: number; seco: boolean; reglas: ReglaComercial[]; avisos: string[]; caja: CopiaEnCaja }>(post({ accion: 'sembrar-reglas', marca, escribir }), '', 'No se pudieron traer las reglas de la Caja.')
export const prenderCajaReglas = (marca: MarcaErp, prender: boolean) =>
  pedir<{ ok: true; prendida: boolean; copiadas?: number }>(post({ accion: 'prender-caja-reglas', marca, prender }), '', 'No se pudo cambiar con qué cobra la Caja.')
export const simularReglas = (marca: MarcaErp, p: PedidoSimulacion) =>
  pedir<Simulacion>(post({ accion: 'simular-reglas', marca, ...p }), '', 'No se pudo simular.')

/** ERP › Cuentas de cobro (motor sql/019-020): qué cuenta REAL recibe cada medio, por línea × canal, desde un momento. */
export type MedioRuta = 'efectivo' | 'transferencia' | 'debito' | 'credito' | 'mp' | 'pagonube'
export type CanalRuta = 'local' | 'online' | 'mayorista' | 'ml'
export type CuentaReal = { id: string; titular: 'areben' | 'bruno' | 'dario' | 'tercero'; nombre: string; banco: string | null; tipo: string }
export type RutaCobro = {
  id: string; marca: string; canal: CanalRuta; medio: MedioRuta; cuenta_real_id: string | null; tasa: number | null; dias_acreditacion: number | null
  desde: string; puesta_por: string; puesta_en: string; cuenta_titular?: CuentaReal['titular'] | null; cuenta_nombre?: string | null; cuenta_banco?: string | null
}
export type FilaDeRuta = {
  canal: CanalRuta; medio: MedioRuta; vigente: RutaCobro | null; proxima: RutaCobro | null
  cuenta: { id: string; titular: CuentaReal['titular']; nombre: string; banco: string | null } | null
  /** null: sin ruta, o «se elige en cada cobro». */
  factura: boolean | null
  aviso: string | null
}
export type RutasDeMarca = {
  lineas: Array<{ linea: string; filas: FilaDeRuta[] }>
  cuentas: CuentaReal[]; reglas: ReglaComercial[]; historial: RutaCobro[]; cuentasCopiadasEn: string | null
}
export type RutaAPoner = { linea: string; canal: CanalRuta; medio: MedioRuta; cuenta_real_id: string | null; tasa: string; dias_acreditacion: string; desde?: string }

// ── ERP › Configuración › Cuentas y Marcas, depósitos y puntos de venta (sólo lectura; `api/_erp-estructura.js`) ──
export type EstructuraDeMarca = {
  empresas: Array<{ id: string; razon_social: string | null; cuit: string | null; condicion_iva: string | null; ingresos_brutos: string | null }>
  marcas: Array<{ id: string; empresa_id: string; nombre: string | null; tienda: string | null; nombre_fiscal: string | null; punto_venta: number | null; domicilio_fiscal: string | null; inicio_actividades: string | null }>
  depositos: Array<{ marca: string; id: string; nombre: string; vende: boolean; gn_store_id: string | null }>
  cuentas: Array<{ id: string; titular: string | null; nombre: string; banco: string | null; tipo: string | null; activa: boolean; copiada_en: string | null }>
  rutas: Array<{ marca: string; canal: string; medio: string; cuenta_real_id: string | null }>
  cuentasCopiadasEn: string | null
}
export const leerEstructura = (marca: MarcaErp) =>
  pedir<EstructuraDeMarca>(null, `&vista=estructura&marca=${marca}&nc=${Date.now()}`, 'No se pudo leer la configuración.')

export const leerRutas = (marca: MarcaErp) =>
  pedir<RutasDeMarca>(null, `&vista=rutas&marca=${marca}&nc=${Date.now()}`, 'No se pudieron leer las cuentas de cobro.')
export const ponerRuta = (marca: MarcaErp, ruta: RutaAPoner) =>
  pedir<{ ok: true; ruta: { id: string; desde: string }; aviso: string | null }>(post({ accion: 'poner-ruta', marca, ...ruta }), '', 'No se pudo cambiar la cuenta.')

/** Lo que el perfil puede en el ERP, por marca (`permisosErp`): ocultar el botón que el servidor va a rechazar. */
export type PermisosErp = Record<MarcaErp, Record<string, boolean>>
export const leerPermisos = () =>
  pedir<{ permisos: PermisosErp }>(null, `&vista=permisos&nc=${Date.now()}`, 'No se pudieron leer los permisos.')

/** ERP › Configuración › Redondeo (motor sql/029): a cuánto se redondea el precio de cada canal, por línea, desde un momento. */
export type ModoRedondeo = 'cercano' | 'abajo' | 'arriba'
export type RedondeoPuesto = { paso: number; modo: ModoRedondeo; desde: string }
export type FilaDeRedondeo = { canal: CanalRuta; vigente: RedondeoPuesto | null; proximo: RedondeoPuesto | null }
export type CambioDeRedondeo = { id: string; marca: string; canal: CanalRuta; paso: number; modo: ModoRedondeo; desde: string; puesto_por: string; puesto_en: string }
export type RedondeoDeMarca = { lineas: Array<{ linea: string; filas: FilaDeRedondeo[] }>; historial: CambioDeRedondeo[] }
export type RedondeoAPoner = { linea: string; canal: CanalRuta; paso: number; modo: ModoRedondeo; desde?: string }
export const leerRedondeo = (marca: MarcaErp) =>
  pedir<RedondeoDeMarca>(null, `&vista=redondeo&marca=${marca}&nc=${Date.now()}`, 'No se pudo leer el redondeo.')
export const ponerRedondeo = (marca: MarcaErp, redondeo: RedondeoAPoner) =>
  pedir<{ ok: true; id: string }>(post({ accion: 'poner-redondeo', marca, ...redondeo }), '', 'No se pudo cambiar el redondeo.')

// ── ERP › Stock › Ingresos de mercadería › Actualizar Ingresos (`api/_erp-ingresos-productos.js`, motor `catalogo-ingresos.mjs`) ──

export type VarianteDeIngresos = { ingresos_id: number | null; sku: string; barcode: string | null; talle: string }
export type ProductoDeIngresos = { ingresos_id: number; nombre: string | null; status: string | null; updated_at: string | null; variantes: VarianteDeIngresos[]; ocs: string[]; product_id?: string; categoria?: string | null }
export type ListaDeIngresos = {
  manda: boolean
  corte: string | null
  motivo?: 'sin_corte' | 'frenada'
  crear?: ProductoDeIngresos[]
  agregar?: ProductoDeIngresos[]
  listos?: Array<{ ingresos_id: number; nombre: string | null; status: string | null; updated_at: string | null; variantes: number }>
  a_vincular?: Array<{ ingresos_id: number; nombre: string | null; motivo: string; talle?: string; ocs: string[] }>
  oc_sin_producto?: Array<{ sku: string; oc: string | null }>
  /** Antes del corte, con `PRODUCTO_INGRESOS_PRUEBA`: se ve todo lo que falta. */
  prueba?: boolean
  oc_error?: string
}
export type ImportadoDeIngresos = { manda: boolean; motivo?: string; productos_nuevos?: number; productos_con_agregadas?: number; variantes_nuevas?: number; no_disponibles?: number[]; stock?: { corrio: boolean; libro?: boolean | null; filas?: number; unidades?: number } }
export type ModoDeIngresos = 'habitual' | 'excepcional'
export const leerProductosDeIngresos = (marca: MarcaErp, modo: ModoDeIngresos = 'habitual') =>
  pedir<ListaDeIngresos>(null, `&vista=${modo === 'excepcional' ? 'ingresos-excepcional' : 'ingresos-productos'}&marca=${marca}&nc=${Date.now()}`, 'No se pudo leer Ingresos.')
export const importarProductosDeIngresos = (marca: MarcaErp, elegidos: number[], modo: ModoDeIngresos = 'habitual') =>
  pedir<ImportadoDeIngresos>(post({ accion: modo === 'excepcional' ? 'importar-ingresos-excepcional' : 'importar-ingresos', marca, elegidos }), '', 'No se pudo importar.')

// ── ERP › Productos › Vincular (`api/_erp-vincular.js`, motor sql/076) ──

export type FilaVinculo = { variant_id: number; producto: string; publicado: boolean; valores: string[]; sku: string | null; barcode: string | null; stock: number | null }
export type VariantesDeVinculo = {
  sin_par: FilaVinculo[]
  trabados: Array<{ product_id: number; size_id: number; nombre: string | null; variantes: FilaVinculo[] }>
  elegidas: Array<FilaVinculo & { product_id: number; size_id: number; nombre: string | null; usuario: string | null; actualizado_en: string }>
}
export type VariantePorVincular = { product_id: number; size_id: number; producto: string; talle: string; sku: string | null; barcode: string | null }
export const leerVinculos = (marca: MarcaErp, tienda: string) =>
  pedir<VariantesDeVinculo>(null, `&vista=vinculos&marca=${marca}&tienda=${tienda}&nc=${Date.now()}`, 'No se pudieron leer los vínculos.')
export const buscarVariantesVinculo = (marca: MarcaErp, tienda: string, q: string) =>
  pedir<{ variantes: VariantePorVincular[] }>(null, `&vista=vinculos-buscar&marca=${marca}&tienda=${tienda}&q=${encodeURIComponent(q)}`, 'No se pudo buscar.')
export const ponerVinculo = (v: { marca: MarcaErp; tienda: string; variant_id: number; product_id: number; size_id: number }) =>
  pedir<{ ok: true; vinculadas: number }>(post({ accion: 'poner-vinculo', ...v }), '', 'No se pudo guardar el vínculo.')

// ── ERP › Ventas, el PILOTO del diseño (lista + ficha; `api/_erp-ventas.js`, núcleo `lib/erp/ventas-lista.core.js`) ──

export type FilaVentaLista = {
  kind: 'venta' | 'pedido'; id: string; numero: number | null; ref: string; linea: string; origen: string; canal?: string | null; tipo: 'venta' | 'cambio'
  ocurridaEn: string
  /** La fecha que se MUESTRA: la del pedido (en TN, cuando entró; si no, la de la venta). Bruno, 19-oct. */
  pedidoEn: string
  cliente: string; clienteDe: 'erp' | 'gn' | 'tn' | 'falta' | null; clienteId: string | null; total: number; saldo: number
  estadoKey: string; cobroKey: string; origenTexto: string; vendio: string
  /** El estado que se muestra: con la diferencia de un «Cambiar producto» sin cobrar, «Espera el cobro» / «Se cobra al retirar». */
  estadoVisto?: string
  /** La diferencia sin cerrar de un «Cambiar producto» (> 0 falta cobrar · < 0 sobró). */
  diferencia?: { pendiente: number; forma: string | null; pidePlata: boolean } | null
  /** El cambio con envío en curso (motor sql/106): lo ve quien lo ve. */
  cambioEnvio?: { envio: number | null; diferencia: number } | null
  /** De otro período: está en la lista por su diferencia (⛔ suma a lo vendido). */
  fueraDelPeriodo?: boolean
  factura: { numero: string; de: 'erp' | 'gn' } | null; facturada: boolean
  nota: { id: string; texto: string; de: string } | null; entrega: { tipo: string; direccion?: string } | null
  prueba: boolean; anulada: boolean; tieneCambio?: boolean; link: string | null; unidades: number | null; busca: string
  /** Los números con que se busca (venta, Tienda Nube, Gestión Nube, factura), sin ceros adelante: `numerosDe`. */
  numeros?: string[]
  /** La encontró el buscador fuera del período elegido (`sumarDelServidor`). */
  deOtraFecha?: boolean
  /** Sólo los pedidos sin pagar: hace cuántos días entró, el medio que eligió y las prendas que retiene. */
  dias?: number | null; medio?: string | null; prendas?: Array<{ nombre: string | null; sku: string | null; cantidad: number }>
  /** Cerrado en TN sin pago: ⛔ retiene stock, se muestra «entregado sin cobrar». */
  entregadoSinCobrar?: boolean
  /** Sin pagar y pasado el plazo: hay que cancelarlo en Tienda Nube. Sigue reteniendo hasta que se cancele. */
  paraCancelar?: boolean
  /** Abierto, con el pago anulado y ya preparado (después del corte): está en una bolsa, hay que desarmarlo o cancelarlo. */
  paraDesarmar?: boolean
}
export type QueSabeElMotor = { editar: boolean; notas: boolean; cobrar: boolean; corregir?: boolean; corregirProductos?: boolean; corregirMedio?: boolean }
type ListaDeVentas = { filas: FilaVentaLista[]; desde: string; hasta: string; puede: QueSabeElMotor; tnLeidaEn?: string | null }
const consultaDeLista = (marca: MarcaErp, desde: string, hasta: string, linea: '' | 'zattia' | 'stunned') =>
  `&vista=ventas-lista&marca=${marca}&desde=${desde}&hasta=${hasta}${linea ? `&linea=${linea}` : ''}`
/** ⚡ 23-nov (Bruno: «que se vea lo más rápido posible»): la última lista leída de cada período, SÓLO en memoria (se va al
 *  recargar): al volver a ERP › Ventas se muestra al instante mientras se lee la nueva. ⛔ reemplaza la lectura. */
const ultimaLista = new Map<string, ListaDeVentas>()
export const ultimaListaDeVentas = (marca: MarcaErp, desde: string, hasta: string, linea: '' | 'zattia' | 'stunned' = '') =>
  ultimaLista.get(consultaDeLista(marca, desde, hasta, linea)) ?? null
export const leerListaDeVentas = (marca: MarcaErp, desde: string, hasta: string, linea: '' | 'zattia' | 'stunned' = '', { reusar = false } = {}) => {
  const consulta = consultaDeLista(marca, desde, hasta, linea)
  return compartida(consulta, reusar, () => pedir<ListaDeVentas>(null, `${consulta}&nc=${Date.now()}`, 'No se pudieron leer las ventas.')
    .then((d) => { ultimaLista.set(consulta, d); return d }))
}

/** Posventa › el panel: la fila de UNA venta (`venta-una`), armada como en la lista. */
export const leerVentaDeLista = (marca: MarcaErp, id: string) =>
  pedir<ListaDeVentas>(null, `&vista=venta-una&marca=${marca}&id=${id}&nc=${Date.now()}`, 'No se pudo leer la venta.')

/** El buscador en TODAS las fechas (`buscarEnVentas`): ids de las del período y las filas de otras fechas (las 100 más nuevas). */
export type BusquedaDeVentas = { ids: string[]; filas: FilaVentaLista[]; cortado: boolean }
export const buscarEnVentas = (marca: MarcaErp, q: string, desde: string, hasta: string, linea: '' | 'zattia' | 'stunned' = '') =>
  pedir<BusquedaDeVentas>(null, `&vista=ventas-buscar&marca=${marca}&desde=${desde}&hasta=${hasta}${linea ? `&linea=${linea}` : ''}&q=${encodeURIComponent(q)}`, 'No se pudo buscar.')

/** «Todas las fechas»: las `limite` ventas anteriores a `antes` (ISO), armadas como las de la lista (`ventasAnteriores`). */
export const leerVentasAnteriores = (marca: MarcaErp, antes: string, limite: number, linea: '' | 'zattia' | 'stunned' = '') =>
  pedir<{ filas: FilaVentaLista[]; hayMas: boolean }>(null, `&vista=ventas-anteriores&marca=${marca}&antes=${encodeURIComponent(antes)}&limite=${limite}${linea ? `&linea=${linea}` : ''}`, 'No se pudieron leer las ventas.')

// ── Cobrar o devolver la diferencia de «Cambiar producto» (Bruno 14/16-dic; `api/_erp-diferencia.js`) ──
export type DiferenciaDeVenta = {
  estado: 'a_cobrar' | 'a_devolver' | 'pendiente_devolucion' | 'cobrada' | 'devuelta' | 'saldo' | 'sin_diferencia'
  pendiente: number; bruto: number; bonificacion: number; resto: number; descuento: number; forma: string | null; porcentaje: number
  favor: { plata: number; lista: number; medio_pct: number } | null
  motivo: string; cambio: { id: string; en: string; pedido: number | null }; editable: boolean
  cobros: Array<{ id: string; que: 'cobro' | 'devolucion' | 'saldo'; en: string; monto: number; monto_lista: number | null; venta_pago_id: string | null; mp_pago_id: string | null; comprobante: boolean; encargada: string | null; forma: string | null }>
  total: number; cobrado: number; retira: boolean; formas: string[]; estado_pedido: string | null
  eventos: Array<{ que: string; en: string; venta_pago_id: string | null; monto: number | null; cuenta: string | null }>
  /** Por dónde se puede devolver lo que sobró. */
  devolverPor: Array<{ id: string; nombre: string }>
}
export type PagoDeCobro = { pagoId: string; mp: { id: string; cuando: string | null; origen: string | null } | null }
export type PagoParaElegir = { id: string; monto: number; cuando: string; origen: string; antes: boolean; mismo: boolean; tomado: boolean; tomadoPor: string | null; descartado: boolean }
export const leerPagosDeDiferencia = (marca: MarcaErp, id: string, monto?: number) =>
  pedir<{ pagos: PagoParaElegir[]; posibles: PagoParaElegir[]; sinCuenta?: boolean }>(null, `&vista=diferencia-pagos&marca=${marca}&id=${id}${monto ? `&monto=${monto}` : ''}&nc=${Date.now()}`, 'No se pudieron leer los pagos.')
/** Los pagos para «Corregir forma de pago» a Transferencia: los mismos que los de la diferencia, alrededor de la venta o del cambio. */
export const leerPagosDeCorreccion = (marca: MarcaErp, id: string, monto: number) =>
  pedir<{ pagos: PagoParaElegir[]; sinCuenta?: boolean }>(null, `&vista=correccion-pagos&marca=${marca}&id=${id}&monto=${monto}&nc=${Date.now()}`, 'No se pudieron leer los pagos.')
/** Un cobro corregido «Sin pago»: el pago apareció después (Bruno 23-dic). ⛔ Cambia la forma de pago ni el monto. */
export const conectarPagoDeCorreccion = (marca: MarcaErp, ventaId: string, pagoMp: string) =>
  pedir<{ ok: true }>(post({ accion: 'corregir-medio-pago', marca, ventaId, pagoMp }), '', 'No se pudo conectar el pago.')
/** Qué ventas de la lista tienen un «Pago posible». */
export const leerPagosPosibles = (marca: MarcaErp) =>
  pedir<{ ventas: string[] }>(null, `&vista=diferencia-posibles&marca=${marca}&nc=${Date.now()}`, 'No se pudieron leer los pagos.')
type HechoDiferencia = { ok: true; ya_existia?: boolean; diferencia: DiferenciaDeVenta; ajuste?: { numero: number; deshecho?: boolean } | null; alertas?: unknown[]; monto?: number; tarea?: { error: string } }
export type PinEncargada = { persona: string; pin: string }
/** Cada guardado lleva su `ref`: el reintento devuelve lo mismo. */
const diferencia = (accion: string, fallo: string) => (marca: MarcaErp, ventaId: string, b: Record<string, unknown> & { ref: string }) =>
  pedir<HechoDiferencia>(post({ accion, marca, ventaId, ...b }), '', fallo)
export const cobrarDiferencia: (m: MarcaErp, v: string, b: { ref: string; forma: string; monto: number; pago?: string; encargada?: PinEncargada; nota?: string }) => Promise<HechoDiferencia> = diferencia('diferencia-cobrar', 'No se pudo registrar el cobro.')
export const descartarPagoDeDiferencia: (m: MarcaErp, v: string, b: { ref: string; pago: string }) => Promise<HechoDiferencia> = diferencia('diferencia-descartar', 'No se pudo guardar.')
export const editarDiferencia: (m: MarcaErp, v: string, b: { ref: string; bonificacion?: number; forma?: string; encargada?: PinEncargada }) => Promise<HechoDiferencia> = diferencia('diferencia-editar', 'No se pudo guardar.')
export const editarMotivoDelCambio: (m: MarcaErp, v: string, b: { ref: string; motivo: string }) => Promise<HechoDiferencia> = diferencia('diferencia-motivo', 'No se pudo guardar el motivo.')
export const devolverDiferencia: (m: MarcaErp, v: string, b: { ref: string }) => Promise<HechoDiferencia> = diferencia('diferencia-devolver', 'No se pudo guardar.')
export const dejarSaldoDeDiferencia: (m: MarcaErp, v: string, b: { ref: string }) => Promise<HechoDiferencia> = diferencia('diferencia-saldo', 'No se pudo dejar el saldo a favor.')
export const registrarDevolucionDeDiferencia: (m: MarcaErp, v: string, b: { ref: string; cuenta: string; monto: number }) => Promise<HechoDiferencia> = diferencia('diferencia-devuelta', 'No se pudo registrar la devolución.')

export type ExtraDeVenta = {
  /** La diferencia del último «Cambiar producto» (motor sql/105); null si no tuvo. */
  diferencia?: DiferenciaDeVenta | null
  /** Los cambios con envío de la venta (motor sql/106); ⛔ viene = este usuario todavía ⛔ los ve. */
  cambiosEnvio?: CambioEnvio[]
  /** Las fallas con envío de la venta (motor sql/122); ⛔ viene = este usuario todavía ⛔ las ve. */
  /** Los productos del pedido que la preparación no encontró (Bruno 29-dic). Una por pedido; ⛔ viene = no hay. */
  noEncontrado?: IncidenciaNoEncontrado | null
  fallasEnvio?: FallaEnvio[]
  /** Los redespachos de la venta (Bruno 21-dic, punto 1010); 🔴 todavía ⛔ los manda el servidor: sólo la maqueta. */
  redespachos?: Redespacho[]
  /** Las devoluciones de la venta (Bruno 21-dic, motor sql/127); sólo a quien la ve (`veDevolucion`). */
  devoluciones?: Devolucion[]
  /** Las «Alerta de stock» que abrió un cambio «Sin stock» del pedido (vacío en el servidor viejo). */
  alertasStock?: Array<{ cuando: string; titulo: string; quedan: string }>
  /** Lo que se cambió cuando era pedido (motor sql/103). */
  cambiosPedido?: CambioDePedido[]
  clienteGn: string | null; gnNumero: string | null; gnEstado: string | null; clienteId: string | null
  vendedor: string | null; entrega: { tipo: 'retira' | 'envio' | 'cadete'; direccion?: string } | null; facturar: { doc: string; condicion_iva: number } | null
  tn: { numero: number; estado: string | null; envioTipo: string | null; creadaEn: string; actualizadaEn: string | null; link: string | null } | null
  /** Logística cobró al entregar (sql/039): quién, cuándo, con qué medio; la transferencia queda por verificar. */
  cobroEnEntrega?: { entrego: string | null; fecha: string | null; formaPago: 'efectivo' | 'transferencia' | 'ya_pagado' | 'partido' | null; porVerificar: boolean } | null
  facturas: Array<{ numero: string; tipo: 'factura' | 'nc'; de: 'erp' | 'gn'; cuando: string | null }>
  cuentas: Array<{ id: string; nombre: string; medio: string }>
  /** ERP › Cuentas para el canal de la venta: adónde va cada medio (la vigente es la de `desde` más nuevo ≤ hoy) y las cuentas reales. */
  rutas?: RutaDeCobroLeida[]
  cuentasReales?: CuentaRealDeCobro[]
  /** Los cobros en plata como VALEN hoy, con la cuenta donde entró cada uno. ⛔ viene = servidor viejo. */
  cobros?: CobroACorregir[]
  /** La plata de un cambio de la Caja (Bruno 21-dic); ⛔ viene = no es un cambio de la Caja o el servidor todavía ⛔ la manda. */
  cobroCambio?: CobroDeCambio | null
  /** La caja donde entró la plata de la venta, para ajustar su cierre (Bruno 24-dic); ⛔ viene = no es de una caja. */
  cierre?: CierreDeVenta | null
  /** Los cobros corregidos a Transferencia (sql/134): su pago de Mercado Pago, o `null` si se corrigió «Sin pago». */
  pagosMp?: PagoDeCobro[]
  /** ¿Es una venta de la Caja? (con `descuentos`). */
  ventaDeCaja?: boolean
  /** Los descuentos de una venta de la Caja (motor sql/129): cómo están (`estado`, la cuenta la hace `lib/erp/descuento-venta.core.js`)
   * o por qué ⛔ se corrigen (`motivo`). ⛔ viene = no es de la Caja, o el servidor o el motor todavía ⛔ lo tienen. */
  descuentos?: { estado?: EstadoDescuentos; motivo?: string } | null
  ediciones: Array<{ campo: string; antes: string; despues: string; usuario: string; cuando: string }>
  notas: Array<{ cuando: string; texto: string; de: string; reemplaza: string | null }>
  nota: { id: string; texto: string; de: string } | null
  /** Correcciones de precio (motor sql/036): la diferencia contra lo cobrado queda a la vista, ⛔ se mueve plata sola. */
  correcciones?: {
    correcciones: Array<{ id: string; tipo?: 'precio' | 'productos' | 'pedido' | 'diferencia'; motivo: string; usuario: string; creada_en: string; total_antes: number; total_despues: number; cobrado: number; diferencia: number
      lineas: Array<{ n: number; precio_antes: number; precio_despues: number }>
      /** De productos (motor sql/088): los renglones que agregó (negativo = lo que se sacó). */
      renglones?: Array<{ linea_id: string; n: number; product_id: string; size_id: string; sku: string | null; cantidad: number; precio: number; importe: number; linea_origen_id: string | null }>
      /** «Cambiar producto» de Tienda Nube (motor sql/090 `detalle`). */
      detalle?: { cambio_tn?: boolean; ml?: { pack: string; orden: string; vuelta: string }; pedido?: number | null; sin_stock?: boolean; bonificacion?: number | null; forma?: string | null; porcentaje?: number | null; descuento_forma?: number | null; cupon?: number | null; notificar?: boolean } | null }>
    total: number | null; cobrado: number | null; diferencia: number
    /** Venta a cuenta: la diferencia la tiene la cuenta corriente (25-nov). */
    aCuenta?: boolean
  }
  /** null = el motor contestó; si no, por qué el historial ⛔ trae ediciones ni notas. */
  motor: string | null
}
/** Un «Cambiar producto» hecho sobre un PEDIDO de TN (motor `pedido_cambio`, sql/103). */
export type CambioDePedido = { en: string; numero: number | string; motivo: string; usuario: string; sale: Array<{ nombre: string; cantidad: number }>; entra: Array<{ nombre: string; cantidad: number; precio?: number }>; total_antes: number | string | null; total_despues: number | string | null; detalle: Record<string, unknown> | null }
export type HistorialDePedido = { tn: { numero: number; creadaEn: string } | null; cambiosPedido: CambioDePedido[]; alertasStock: Array<{ cuando: string; titulo: string; quedan: string | null }> }
/** El historial de un pedido de TN sin pagar (`id` = `tn:<tienda>:<tn_id>`). */
export const leerHistorialDePedido = (marca: MarcaErp, id: string) =>
  pedir<HistorialDePedido>(null, `&vista=pedido-historial&marca=${marca}&id=${encodeURIComponent(id)}&nc=${Date.now()}`, 'No se pudo leer el historial.')
export const leerExtraDeVenta = (marca: MarcaErp, id: string) =>
  pedir<ExtraDeVenta>(null, `&vista=venta-extra&marca=${marca}&id=${id}&nc=${Date.now()}`, 'No se pudo leer el historial.')


export type CambiosDeVenta = {
  cliente_id?: string | null; vendedor?: string | null
  entrega?: { tipo: 'retira' | 'envio' | 'cadete'; direccion?: string } | null
  facturar?: { doc: string; condicion_iva: 1 | 4 | 5 | 6 } | null
}
export const editarVentaErp = (marca: MarcaErp, ventaId: string, cambios: CambiosDeVenta, clienteDoc?: string | null) =>
  pedir<{ ok: true; ediciones: unknown[] }>(post({ accion: 'editar-venta', marca, ventaId, cambios, clienteDoc: clienteDoc ?? null }), '', 'No se pudo guardar.')
export type CorreccionHecha = { total_antes: number; total_despues: number; cobrado: number; diferencia: number; /** Lo que se cargó en la cuenta corriente (venta a cuenta). */ cuenta?: Array<{ correccion: string; monto: number }> }
export const corregirPrecioDeVenta = (marca: MarcaErp, ventaId: string, motivo: string, lineas: Array<{ n: number; precio: number }>) =>
  pedir<{ ok: true; correccion: CorreccionHecha }>(post({ accion: 'corregir-precio', marca, ventaId, motivo, lineas }), '', 'No se pudo corregir el precio.')
/** Corregir los PRODUCTOS (motor sql/088): `ref` es el del guardado (el reintento devuelve lo mismo). */
export type ProductosACorregir = { motivo: string; ref: string; encargada?: { persona: string; pin: string }; sacar: Array<{ lineaId: string; cantidad: number }>; agregar: Array<{ producto: string; talle: string; cantidad: number; precio: number }> }
export const corregirProductosDeVenta = (marca: MarcaErp, ventaId: string, c: ProductosACorregir) =>
  pedir<{ ok: true; correccion: CorreccionHecha; avisos: Array<{ codigo: string; sku: string | null; nivel: number }>; yaExistia: boolean }>(
    post({ accion: 'corregir-productos', marca, ventaId, ...c }), '', 'No se pudieron corregir los productos.')
export type MedioCorregido = { medio_antes: string; medio_despues: string; cuenta_antes: string; cuenta_despues: string; monto: number; comision_despues: number | null }
export const corregirMedioDeVenta = (marca: MarcaErp, ventaId: string, c: { medio: string; motivo: string; pagoId?: string; cuenta?: string | number; cuentaReal?: string; pagoMp?: string; sinPago?: boolean; encargada?: { persona: string; pin: string } }) =>
  pedir<{ ok: true; correccion: MedioCorregido; avisos: string[]; cajas?: CajaAjustada[] }>(post({ accion: 'corregir-medio', marca, ventaId, ...c }), '', 'No se pudo corregir la forma de pago.')
export type MontoCorregido = { monto_antes: number; monto_despues: number; cuenta: string | null }
/** Corregir el MONTO de un cobro (Bruno 13-dic, Tablero 2529): el precio se corrige aparte. */
export const corregirMontoDeVenta = (marca: MarcaErp, ventaId: string, c: { monto: number; motivo: string; pagoId?: string }) =>
  pedir<{ ok: true; correccion: MontoCorregido; cajas?: CajaAjustada[] }>(post({ accion: 'corregir-monto', marca, ventaId, ...c }), '', 'No se pudo corregir el monto.')
export const guardarNotaDeVenta = (marca: MarcaErp, ventaId: string, texto: string, reemplazaId: string | null) =>
  pedir<{ ok: true }>(post({ accion: 'nota-venta', marca, ventaId, texto, reemplazaId }), '', 'No se pudo guardar la nota.')
export const cobrarVentaErp = (marca: MarcaErp, c: { ventaId: string; clienteId: string; linea: string; monto: number; saldo: number; cuenta: string; cuentaReal?: string; canal: string | null; fecha: string; ref: string; prueba: boolean; cheque?: ChequeACobrar }) =>
  pedir<{ ok: true; cuenta: unknown }>(post({ accion: 'cobrar-venta', marca, ...c }), '', 'No se pudo registrar el cobro.')

// ── ERP › Stock › Stock, con el molde (lista + ficha; `api/_erp-stock.js`, núcleo `lib/erp/stock-lista.core.js`) ──
export type FilaStock = {
  id: string; producto: string; talle: string; nombre: string; talleNombre: string; sku: string | null; barcode: string | null
  linea: string
  /** Lo que dice el libro en cada depósito de la base. */
  deps: Record<string, number>
  estanteria: number; enPedidos: number; enBolsas: number; disponible: number; gn: number | null; negativo: boolean
  ultimo: { tipo: string; origen: string; ref: string | null; cuando: string } | null
}
/** «Pedidos cancelados» (Bruno 11-dic): un pedido de TN cancelado después de empaquetarse, con lo que sigue en el paquete (motor `lib/tn/paquete.mjs`). */
export type PedidoCancelado = {
  tienda: 'bdi' | 'zattia' | 'stunned'; tn_id: string; numero: number; cliente: string | null; cancelado_en: string | null
  /** Días enteros desde que se canceló; `atrasado` = más de 1 día (Bruno 11-dic). */
  dias: number | null; atrasado: boolean
  empaquetado_en: 'logistica' | 'tienda_nube'
  /** De dónde salió al empaquetarse (`DEPOSITO_ONLINE`): el «Vuelve a» de entrada. */
  deposito: string
  /** `online`: es Exclusivo online (Zattia), no se exhibe. */
  lineas: Array<{ id: string; product_id: number; size_id: number; sku: string | null; nombre: string; talleNombre: string; unidades: number; online?: boolean }>
}
/** `cantidad` (opcional): cuántas unidades; sin ella, todas las que quedan. Un producto partido va en dos filas (motor sql/099). */
export type ResolucionPaquete = { product_id: number; size_id: number; accion: 'desempaquetado' | 'no_encontrado'; deposito: string | null; cantidad?: number }
export const resolverPaquete = (a: { marca: MarcaErp; tienda: string; tnId: string; lineas: ResolucionPaquete[] }) =>
  pedir<{ ok: true; numero: number; desempaquetadas: number; no_encontradas: number; movimientos: number }>(post({ accion: 'resolver-paquete', ...a }), '', 'No se pudo guardar.')
/** «A recibir» (Bruno 12-dic): la venta anulada que espera que el producto vuelva. `costo` = el de la venta (el gasto si ⛔ vuelve). */
export type VentaARecibir = {
  id: string; numero: number; marca: 'bdi' | 'zattia' | 'stunned'; deposito: string; motivo: string | null; anulada_en: string | null
  cliente: string | null; pedido: number | null; dias: number | null; atrasada: boolean
  /** Un producto sacado de un carrito de Mercado Libre (la venta sigue): se resuelve por su corrección. `empaquetado`: no salió. */ correccionId?: string; empaquetado?: boolean
  lineas: Array<{ id: string; variante: string; product_id: string; size_id: string; sku: string | null; barcode: string | null; cantidad: number; costo: number; nombre: string; talleNombre: string }>
}
export const resolverVuelta = (a: { marca: MarcaErp; ventaId: string; correccionId?: string; recibidas: Record<string, number>; deposito: string; motivo: string }) =>
  pedir<{ ok: true; recibidas: number; no_volvieron: number; movimientos: number; ajuste: { id: string; numero: number } | null }>(post({ accion: 'resolver-vuelta', ...a }), '', 'No se pudo guardar.')
export type ListaDeStock = { filas: FilaStock[]; /** «Pedidos cancelados»: por pedido (vacía en una base sin la 098). */ pedidosCancelados?: PedidoCancelado[]; aRecibir?: VentaARecibir[]; /** Las ubicaciones ACTIVAS de la base, en orden (`depositosALaVista`): una desactivada ⛔ es columna. */ depositos: string[]; libroHasta: string | null; pedidosLeidosEn: string | null; pedidos: number; sinVariante: number; sinVariantePorTienda?: Record<string, number> }
export const leerListaDeStock = (marca: MarcaErp, { reusar = false } = {}) =>
  compartida(`&vista=stock-lista&marca=${marca}`, reusar, () => pedir<ListaDeStock>(null, `&vista=stock-lista&marca=${marca}&nc=${Date.now()}`, 'No se pudo leer el stock.'))

// ── ERP › Stock › Comparación con TN y ML (`api/_erp-stock.js`, núcleo `lib/erp/comparacion.core.js`) ──
export type FilaComparacion = {
  id: string; tienda: 'bdi' | 'zattia' | 'stunned'; producto: string | null; talle: string | null
  nombre: string; talleNombre: string; sku: string | null; barcode: string | null
  /** Lo que la tienda tendría que mostrar según el ERP (libro de sus depósitos − pedidos sin pagar); null = sin producto en el ERP. */
  paraTienda: number | null; enPedidos: number; tn: number | null; gn: number | null; diferencia: number | null
  clase: string; oculta: boolean; repetidas: number
}
export type ComparacionTiendas = {
  filas: FilaComparacion[]; sinLimite: number; tnLeidas: Record<string, string>; ml: { fecha: string; noCierran: number } | null
  libroHasta: string | null; pedidosLeidosEn: string | null
}
export const leerComparacion = (marca: MarcaErp) =>
  pedir<ComparacionTiendas>(null, `&vista=comparacion&marca=${marca}&nc=${Date.now()}`, 'No se pudo leer la comparación con Tienda Nube.')

// ── ERP › Productos y precios › Productos (lista de TRABAJO; `api/_erp-productos.js`, núcleo `lib/erp/productos-lista.core.js`) ──
export type VarianteProducto = {
  talle: string; talleNombre: string; sku: string | null; barcode: string | null
  deps: Record<string, number>; estanteria: number; enPedidos: number; disponible: number
}
export type FilaProducto = {
  id: string; producto: string; nombre: string; linea: string; categoria: string | null; proveedor: string | null; codigoProveedor: string | null
  variantes: VarianteProducto[]; disponible: number; enPedidos: number; negativas: number
  /** El precio vigente de cada lista en el ERP (`precio_lista`): local · online · mayorista · oferta. */
  precios: Record<string, number | null>
  /** ⛔ viene si el perfil ⛔ ve costos (sólo Admin y Administración): lo corta el servidor. */
  costo?: number | null
  tn: 'publicado' | 'oculto' | 'no'
  sinBarra: boolean
  /** El último renglón del historial de precios (`copia` = lo trajo la copia de GN o TN, ⛔ una persona). */
  ultimoCambio: { lista: string; precio: number | null; cuando: string; quien: string | null; copia: boolean } | null
  /** Cambios de precio de verdad este mes (la copia inicial ⛔ cuenta). */
  cambiosMes: number
  /** La liquidación EN CURSO del monitor que lo tiene, con su precio. */
  liquidacion: { nombre: string; hasta: string | null; precio: number | null } | null
  /** Desactivado en Areben Gestión (`producto.activo = false`): sin stock ⛔ aparece salvo en la vista «Inactivos». */
  inactivo: boolean
}
export type ListaDeProductos = {
  filas: FilaProducto[]; libroHasta: string | null; pedidosLeidosEn: string | null; tnLeidaEn: string | null
  /** El rol del motor ⛔ pudo leer las liquidaciones del monitor: la pantalla lo dice. */
  liquidacionesError?: string | null
  /** ¿Vino el costo? (`puedeErp(…, 'costos')`): sin él, la pantalla ⛔ muestra columna ni vista «Sin costo». */
  costos: boolean
}
export const leerListaDeProductos = (marca: MarcaErp, { reusar = false } = {}) =>
  compartida(`&vista=productos-lista&marca=${marca}`, reusar, () => pedir<ListaDeProductos>(null, `&vista=productos-lista&marca=${marca}&nc=${Date.now()}`, 'No se pudieron leer los productos.'))

// ── ERP › Stock › Movimientos (lista de REGISTRO del libro; `api/_erp-stock.js`, núcleo `lib/erp/movimientos.core.js`) ──
export type FilaMovimiento = {
  id: string; producto: string; talle: string; linea: string; nombre: string; talleNombre: string; sku: string | null; barcode: string | null
  cuando: string; horaExacta: boolean; tipo: string; tipoTexto: string; origen: string; deposito: string; depositoTexto: string
  /** Lo que movió (+ entra, − sale) y lo que quedó de la prenda en ese depósito después. */
  cantidad: number; queda: number; documento: string
  /** Quién, si el libro lo sabe por la venta o el ajuste; si ⛔ (`sistema`), de dónde vino. */
  quien: string; quienDe: 'persona' | 'sistema'; busca: string
}
export type ListaDeMovimientos = { filas: FilaMovimiento[]; desde: string; hasta: string; cortado: boolean; libroHasta: string | null }
export const leerMovimientos = (marca: MarcaErp, desde: string, hasta: string) =>
  pedir<ListaDeMovimientos>(null, `&vista=movimientos&marca=${marca}&desde=${desde}&hasta=${hasta}&nc=${Date.now()}`, 'No se pudieron leer los movimientos.')

// ── ERP › Ventas › Cobros (`api/_erp-cobros.js`, núcleo `lib/erp/cobros.core.js`; `cobrosDe` del motor, contrato §18) ──
export type CobroDelMotor = {
  id: string; origen: 'venta' | 'pago_a_cuenta' | 'devolucion' | 'cambio'; fecha: string; en: string; clase: 'plata' | 'a_cuenta' | 'saldo' | 'gift'
  monto: number; medio: string | null; cuenta: { id: string; nombre: string }; cuenta_real: { id: string; nombre: string } | null
  venta: { id: string; numero: number; canal: string | null; origen: string } | null; cliente: { id: string; nombre: string } | null
  usuario: string | null; comision: number | null; acredita_el: string | null; anulado: boolean; ref: string | null; linea: string
}
export type TotalesCobros = { plata: number; entro: number; salio: number; por_medio: Record<string, number> }
export type ContraentregaAbierta = { venta_id: string; numero: number | null; canal: string | null; origen: string | null; en: string; monto: number; cliente: { id: string; nombre: string | null } | null; linea: string }
export type EntregaSinCobro = { id: string; linea: string; numero: string; forma_pago: 'efectivo' | 'transferencia'; monto: number | null; entrego: string; entregada_en: string; avisos: string[]; motivo: string | null; intento_en: string; intentos: number | string }
/** Una venta de TN con devolución parcial en Tienda Nube (`devolucionesParcialesTN`, `api/_erp-cobros.js`; Bruno 12-dic). */
export type DevolucionParcialTN = {
  venta_id: string; venta_numero: number; linea: string; total: number; ocurrida_en: string; pedido: string; actualizada_en: string
  gateway: string | null; medio: string | null; cliente_id: string | null; cliente: string | null; unidades: number
}
export type CobrosDelPeriodo = { desde: string; hasta: string; prueba: boolean; cobros: CobroDelMotor[]; totales: Record<string, TotalesCobros>; contraentregas?: ContraentregaAbierta[]; entregasPendientes?: EntregaSinCobro[]; devolucionesParciales?: DevolucionParcialTN[]; otroLibro: number }
export type ReintentoDeEntregas = { ok: true; revisadas: number; registradas: number; siguen: { id: string; linea: string; motivo: string | null }[] }
/** De UNA línea (la tienda del menú), como la lista que lo muestra. */
export const reintentarEntregas = (marca: MarcaErp, linea: string) =>
  pedir<ReintentoDeEntregas>(post({ accion: 'reintentar-entregas', marca, linea }), '', 'No se pudo reintentar el cobro de las entregas.')
/** De UNA línea (`linea` = la tienda del menú): en Zattia el servidor ⛔ suma las dos (Bruno, 30-oct). */
// ── ERP › Ventas › Cobros › Cheques (sólo admin; `api/_erp-cheques.js`, núcleo `lib/erp/cheque.core.js`) ──
export type ChequeACobrar = { tipo: 'fisico' | 'echeq'; numero: string; banco: string; librador: string; vence_el: string; librador_cuit?: string }
export type EstadoCheque = 'en_cartera' | 'depositado' | 'acreditado' | 'rechazado' | 'anulado'
export type Cheque = {
  id: string; cliente_id: string; cliente: string | null; tipo: 'fisico' | 'echeq'; numero: string; banco: string; librador: string; librador_cuit: string | null
  emitido_el: string | null; vence_el: string; monto: number; estado: EstadoCheque; pago_ref: string; usuario: string; creado_en: string
  cuenta_real_id: string | null; cuenta_real: string | null; cuenta_real_banco: string | null; cuenta_real_titular: string | null
  depositado_en: string | null; acreditado_en: string | null; rechazado_en: string | null; motivo_rechazo: string | null
}
export type CarteraDeCheques = {
  hoy: string; prueba: boolean; cheques: Cheque[]; totales: Record<EstadoCheque, { cantidad: number; monto: number }>
  cuentasDeposito: CuentaRealDeCobro[]
}
export const leerCheques = (marca: MarcaErp, linea: string, prueba: boolean) =>
  pedir<CarteraDeCheques>(null, `&vista=cheques&marca=${marca}&linea=${linea}&prueba=${prueba ? 1 : 0}&nc=${Date.now()}`, 'No se pudieron leer los cheques.')
export const accionDeCheque = (marca: MarcaErp, a: { accion: 'cheque-depositar' | 'cheque-acreditar' | 'cheque-rechazar'; linea: string; chequeId: string; cuentaReal?: string; motivo?: string; fecha?: string }) =>
  pedir<{ ok: true; cheque: { id: string; estado: EstadoCheque } }>(post({ marca, ...a }), '', 'No se pudo registrar el cheque.')

export const leerCobros = (marca: MarcaErp, linea: string, desde: string, hasta: string, prueba: boolean) =>
  pedir<CobrosDelPeriodo>(null, `&vista=cobros&marca=${marca}&linea=${linea}&desde=${desde}&hasta=${hasta}&prueba=${prueba ? 1 : 0}&nc=${Date.now()}`, 'No se pudieron leer los cobros.')

// ── ERP › Stock › Transferencias (sólo lectura; `api/_erp-stock.js`, núcleo `lib/erp/transferencias.core.js`) ──
export type RenglonTransferencia = { vid: string; nombre: string | null; talle: string | null; sku: string | null; pedida: number; armada: number; enviada: number }
export type FilaTransferencia = {
  id: string; linea: string | null; numero: string | null; creada: string; cerrada: string | null; desde: string | null; hacia: string | null
  desdeTexto: string; haciaTexto: string; origen: 'reposicion' | 'devolucion' | 'gn'; origenTexto: string; persona: string | null
  estado: string; estadoTexto: string; tono: string; paso: number; fin: 'curso' | 'rayado' | 'rojo' | 'gris'
  pedidas: number; armadas: number; enviadas: number; faltan: number; enLibro: number | null
  renglones: RenglonTransferencia[]; tandas: Array<{ hora: string; numero: string | null; unidades: number }>; error: string | null; busca: string
}
export type ListaDeTransferencias = { filas: FilaTransferencia[]; cortado: boolean; libroDesde: string | null }
export const leerTransferencias = (marca: MarcaErp) =>
  pedir<ListaDeTransferencias>(null, `&vista=transferencias&marca=${marca}&nc=${Date.now()}`, 'No se pudieron leer las transferencias.')

// ── ERP › Clientes y proveedores › Clientes (lista de TRABAJO; `api/_erp-clientes.js`, núcleo `lib/erp/clientes-lista.core.js`) ──
export type FilaCliente = {
  id: string; nombre: string; doc: string | null; compras: number; total: number; primera: string | null; ultima: string | null
  mayorista: boolean; canales: string[]; esteMes: boolean; dormido: boolean
  /** El cliente del motor (si lo tiene) y su cuenta: saldo = lo que debe − lo que tiene a favor. ⛔ cuenta ⇒ `saldo` null. */
  clienteId: string | null; saldo: number | null; aFavor: number; vencido: boolean; soloErp: boolean
}
export type ListaDeClientes = { filas: FilaCliente[]; gnHasta: string | null; clientesErp: number; cuentaLista: boolean; porNombre: boolean }
/** Los de GN llegan como tuplas (BDI son 13.000) y se arman acá, con el día argentino de hoy. */
/** De UNA línea (`linea` = la tienda del menú): mirando Stunned, sólo quienes le compraron a Stunned (Bruno, 30-oct). */
export const leerListaDeClientes = async (marca: MarcaErp, linea: string): Promise<ListaDeClientes> => {
  const r = await pedir<{ gn: unknown[][]; erp: never[]; cuentas: never[]; gnHasta: string | null; clientesErp: number; cuentaLista: boolean; porNombre: boolean }>(null, `&vista=clientes-lista&marca=${marca}&linea=${linea}&nc=${Date.now()}`, 'No se pudieron leer los clientes.')
  const filas = armarFilasClientes({ gn: r.gn.map(deTupla), erp: r.erp, cuentas: r.cuentas, hoy: diaArgentino(Date.now()) }) as FilaCliente[]
  return { filas, gnHasta: r.gnHasta, clientesErp: r.clientesErp, cuentaLista: r.cuentaLista, porNombre: r.porNombre }
}

export type CompraCliente = { id: string; number: number | null; fecha: string; channel: string | null; total: number; sale_state: string | null; payment_method: string | null; tn_order: string | null }
export type PendienteCuenta = { ref: string; fecha: string; monto: number; pendiente: number; dias: number }
export type FichaDeCliente = {
  compras: CompraCliente[]; cortado: boolean
  contacto: { name: string | null; email: string | null; phone: string | null; city: string | null; province: string | null; address: string | null } | null
  cuenta: { cliente: { id: string; nombre: string; doc: string | null }; credito: unknown; estado: { saldo: number; a_favor: number; debe: number; pendientes?: PendienteCuenta[] }; ventas?: Record<string, string> } | null
}
export const leerFichaDeCliente = (marca: MarcaErp, linea: string, clave: string) =>
  pedir<FichaDeCliente>(null, `&vista=cliente-ficha&marca=${marca}&linea=${linea}&clave=${encodeURIComponent(clave)}&nc=${Date.now()}`, 'No se pudo leer el cliente.')

// ── ERP › Clientes › Cuenta corriente (`api/_erp-clientes.js`, núcleo `lib/erp/cuenta-corriente.core.js`; contrato §15) ──
export type CreditoCliente = { credito: boolean; tope: number | null; dias: number | null; puesto_por: string | null; puesto_en: string | null } | null
export type CuentaDelMotor = {
  cliente_id: string; linea: string; nombre: string; doc: string | null; whatsapp?: string | null; gn_client_id?: string | null; credito: CreditoCliente
  saldo: number; debe: number; a_favor: number; vencido: number; dias_mayor: number; atrasado: boolean; sin_credito: boolean; tramos: Record<string, number>
  ventas_con_saldo?: number; ultimo_cobro?: { fecha: string; monto: number } | null
}
export type CuentasDeLaMarca = { hoy: string | null; prueba: boolean; cuentas: CuentaDelMotor[]; clientesErp: number; otroLibro: number }
export const leerCuentasCorrientes = (marca: MarcaErp, linea: string, prueba: boolean, o?: { panel?: boolean }) =>
  pedir<CuentasDeLaMarca>(null, `&vista=cuentas-corrientes&marca=${marca}&linea=${linea}&prueba=${prueba ? 1 : 0}${o?.panel ? '&panel=1' : ''}&nc=${Date.now()}`, 'No se pudo leer la cuenta corriente.')

export type RenglonMayor = { fecha: string; tipo: 'compra' | 'pago'; ref: string; detalle: string; debe: number; haber: number; saldo: number }
export type RutaDeCobroLeida = { marca: string; canal: string; medio: string; cuenta_real_id: string | null; desde: string }
/**
 * La plata de un CAMBIO DE LA CAJA, para «Corregir el cobro» (Bruno 21-dic, la #33381): la diferencia de LISTA, lo bonificado, los
 * cobros vigentes, lo que se lleva (el % de la forma de pago depende de la prenda) y las reglas de la Caja (el MISMO cálculo que cobró).
 * `caja`: la caja (turno) del cambio; si ya cerró, se recalcula.
 */
export type CierreDeVenta = import('./ajuste-cierre.core.js').CierreDeVenta
export type CobroDeCambio = {
  diferencia: number
  bonificacion: number
  cobrado: number
  pagos: Array<{ id: string; medio: string; cuenta: string; monto: number; cuentaGn: number | null }>
  nuevas: Array<{ product_id: number; importe: number }>
  reglas: Record<string, unknown>
  caja: { codigo: string | null; abierta: boolean } | null
}
export const corregirCobroDeCambio = (marca: MarcaErp, ventaId: string, c: { ref: string; medio: string | null; bonificacion: number; motivo: string; encargada?: { persona: string; pin: string } }) =>
  pedir<{ ok: true; monto: number; cajas?: CajaAjustada[] }>(post({ accion: 'corregir-cobro-cambio', marca, ventaId, ...c }), '', 'No se pudo corregir el cobro.')
/** Un descuento a mano, como el de la Caja (`CampoRebaja`): en % o en $. */
export type DescuentoAMano = { tipo: 'pct' | 'pesos'; valor: number }
/** Un producto con sus descuentos, como lo arma `estadoDeDescuentos`. */
export type LineaDescuento = { n: number; sku: string | null; cantidad: number; precio: number; importe: number; descuento: number; rebaja: number; fija: boolean
  /** La promo de la Caja en este producto ($) y sus nombres. */ promo: number; promos: string[]; mano: DescuentoAMano | null }
/** Cómo están los descuentos de una venta de la Caja (`lib/erp/descuento-venta.core.js`). */
export type EstadoDescuentos = {
  lineas: LineaDescuento[]; promos: Array<{ id: string; nombre: string; lineas: number[] }>
  compra: { id: string; nombre: string; valor: number } | null; pagos: Array<{ base: number; pct: number; cuenta: number }>; paso: number
  forma: boolean; venta: DescuentoAMano | null; promosApagadas: string[]
}
/** Los DESCUENTOS de una venta de la Caja ya hecha (Bruno 21-dic: «el descuento puede tener la venta completa o el producto… fijate las
 * opciones que tiene el pos de la caja, pq eso tiene que tener todo poderse editar»): el de cada producto, el de la venta, las promos y el
 * de la forma de pago (se deja o se saca). Se manda lo ELEGIDO; la cuenta la hace el servidor (motor sql/129). */
export const corregirDescuentoDeVenta = (marca: MarcaErp, ventaId: string, c: { ref: string; motivo: string; forma: boolean; venta: DescuentoAMano | null; lineas: Array<{ n: number; descuento: DescuentoAMano | null }>; promosApagadas: string[] }) =>
  pedir<{ ok: true; total: number }>(post({ accion: 'corregir-descuento', marca, ventaId, ...c }), '', 'No se pudo corregir el descuento.')
export type CobroACorregir = { id: string; monto: number; medio: string; /** La cuenta de cobro. */ cuenta: string; cuentaReal: string | null }
export type CuentaRealDeCobro = { id: string; titular: string | null; nombre: string; banco: string | null }
export type CuentaDeCliente = {
  hoy: string; cliente: { id: string; nombre: string; doc: string | null }; credito: CreditoCliente
  estado: { saldo: number; debe: number; a_favor: number; vencido: number; dias_mayor: number; atrasado: boolean; sin_credito: boolean; tramos: Record<string, number>; pendientes: PendienteCuenta[] }
  mayor: { anterior: number; renglones: RenglonMayor[]; final: number }
  csv: string
  /** Adónde va cada medio en el canal mayorista y las cuentas reales: la ruta «se elige en cada cobro» pide una (`pideCuentaReal`). */
  rutas?: RutaDeCobroLeida[]; cuentasReales?: CuentaRealDeCobro[]
  /** Las cuentas con las que se puede cobrar (`cuenta_cobro`). */
  cuentas?: Array<{ id: string | number; nombre: string; medio: string }>
}
export const leerCuentaDeCliente = (marca: MarcaErp, p: { clienteId: string; linea: string; prueba: boolean; desde?: string; hasta?: string }) =>
  pedir<CuentaDeCliente>(null, `&vista=cuenta-cliente&marca=${marca}&cliente=${p.clienteId}&linea=${p.linea}&prueba=${p.prueba ? 1 : 0}&desde=${p.desde ?? ''}&hasta=${p.hasta ?? ''}&nc=${Date.now()}`, 'No se pudo leer la cuenta del cliente.')
/** El botón «Cobrar» de la cuenta: sin elegir venta, el motor paga la más vieja primero (FIFO). `ref` = una clave por ventana (⛔ duplica). */
export const cobrarCuentaErp = (marca: MarcaErp, c: {
  clienteId: string; linea: string; monto: number; cuenta: string; fecha: string; ref: string; prueba: boolean
  /** A qué cuenta entró la plata, cuando la ruta la deja abierta (`pideCuentaReal`). */
  cuentaReal?: string
  /** Darío §4: el número de operación del comprobante; repetido ⇒ el motor contesta OPERACION_REPETIDA salvo `operacionRepetida`. */
  operacion?: string; operacionRepetida?: boolean
  /** Cargado DESDE un pedido: esa parte va a esa venta; lo que sobra, a lo más viejo (regla del 18-oct). */
  imputar?: Array<{ ventaId: string; monto: number }>
  /** Con la cuenta «Cheque» (sólo admin): sus datos; baja la deuda y queda en cartera (motor sql/079). */
  cheque?: ChequeACobrar
}) =>
  pedir<{ ok: true; cuenta: unknown; yaExistia?: boolean }>(post({ accion: 'cobrar-cuenta', marca, ...c }), '', 'No se pudo registrar el cobro.')
/** Anular un pago a cuenta cargado mal, con el motivo (sólo Admin): la deuda vuelve. */
export const anularPagoCuentaErp = (marca: MarcaErp, a: { clienteId: string; linea: string; ref: string; motivo: string }) =>
  pedir<{ ok: true; cuenta: unknown }>(post({ accion: 'anular-pago-cuenta', marca, ...a }), '', 'No se pudo anular el pago.')
/** «Corregir saldo inicial» (sólo Admin), con motivo: 0 = lo anula; otro monto (+ debe, − a favor) = lo reemplaza. */
export const corregirSaldoInicialErp = (marca: MarcaErp, a: { clienteId: string; linea: string; prueba: boolean; monto: number; motivo: string }) =>
  pedir<{ ok: true; cuenta: number; apertura: { ref: string; monto: number; fecha: string } | null }>(post({ accion: 'corregir-saldo-inicial', marca, ...a }), '', 'No se pudo corregir el saldo inicial.')
/**
 * La cuenta del cliente del chat en el panel de WhatsApp (BDI). `prendido: false` = el interruptor `PANEL_CUENTA_CORRIENTE`
 * está apagado para este usuario ⇒ el panel ⛔ dibuja nada. Sin `gnId` ni `tel` sólo dice si está prendido.
 */
export type CuentaPanel =
  | { prendido: false }
  | { prendido: true; prueba: boolean; cliente: null; ambiguo?: number }
  | {
    prendido: true; prueba: boolean; hoy: string; cliente: { id: string; nombre: string; doc: string | null }; linea: 'bdi'; credito: CreditoCliente
    estado: Omit<CuentaDeCliente['estado'], 'pendientes'> & { pendientes: Array<PendienteCuenta & { nombre: string | null }> }
    pagos: Array<{ fecha: string; monto: number; detalle: string }>
    cuentas: Array<{ id: string | number; nombre: string; medio: string }>
    /** Adónde va cada medio en el canal mayorista y las cuentas reales: la ruta «se elige en cada cobro» pide una (`pideCuentaReal`). */
    rutas?: RutaDeCobroLeida[]; cuentasReales?: CuentaRealDeCobro[]
    /** Las personas que compran por la empresa; null = todavía sin la lista (motor sin la 061). */
    personas: Array<{ id: string; whatsapp: string; nombre: string | null }> | null
    delChat: { id: string; nombre: string | null } | null
  }
export const anotarWhatsappPanel = (p: { clienteId: string; whatsapp: string; nombre?: string }) =>
  pedir<{ ok: true; persona: { id: string; whatsapp: string; nombre: string | null }; yaEstaba: boolean }>(post({ accion: 'anotar-whatsapp', marca: 'bdi', ...p }), '', 'No se pudo anotar el número.')
/** «¿Es de un cliente que ya tenés?»: las fichas del motor con su id (para anotarle el número del chat). */
export type ClienteDelPanel = { id: string; nombre: string; doc: string | null }
export const buscarClientesPanel = (q: string) =>
  pedir<{ prendido: false } | { prendido: true; clientes: ClienteDelPanel[] }>(null, `&vista=clientes-panel&marca=bdi&q=${encodeURIComponent(q.slice(0, 80))}&nc=${Date.now()}`, 'No se pudo buscar el cliente.')
/** La situación crediticia del cliente en el BCRA (Central de Deudores; `lib/erp/bcra.core.js`). Montos en PESOS. */
export type BcraDelPanel =
  | { prendido: false }
  | { prendido: true; sinCuit: true }
  | { prendido: true; cuit: string; ok: false; error: string }
  | {
    prendido: true; cuit: string; ok: true; denominacion: string | null; periodo: string | null; peor: number; deuda: number
    bancos: Array<{ entidad: string; situacion: number; monto: number; diasAtraso: number; juicio: boolean }>
    historia: Array<{ periodo: string; peor: number }> | null; peor12: number | null
    cheques: { total: number; sinPagar: number; monto: number } | null
  }
export const leerBcraPanel = (clienteId: string) =>
  pedir<BcraDelPanel>(null, `&vista=bcra-panel&marca=bdi&cliente=${encodeURIComponent(clienteId)}&nc=${Date.now()}`, 'No se pudo consultar el BCRA.')
/** El BCRA por un CUIT SUELTO (sin ficha): «Consultar un CUIT» y el recién traído del padrón de ARCA. */
export const leerBcraCuit = (cuit: string) =>
  pedir<BcraDelPanel>(null, `&vista=bcra-panel&marca=bdi&cuit=${encodeURIComponent(cuit.replace(/\D/g, ''))}&nc=${Date.now()}`, 'No se pudo consultar el BCRA.')

/** El padrón de ARCA: CUIT ⇒ razón social, condición (la opción del panel) y domicilio fiscal. Corregibles. */
export type PadronDelPanel =
  | { prendido: false }
  | { prendido: true; cuit: string; razonSocial: string | null; condicion: string | null; domicilio: string | null; estadoClave: string | null; avisos: string[] }
export const leerPadronPanel = (cuit: string) =>
  pedir<PadronDelPanel>(null, `&vista=padron-panel&marca=bdi&cuit=${encodeURIComponent(cuit.replace(/\D/g, ''))}&nc=${Date.now()}`, 'No se pudo consultar ARCA.')
/** Las facturas de la ficha del cliente (facturación de mayoristas, Darío §5) y sus datos fiscales, para saber qué pedir. */
export type FiscalDelPanel = { doc: string | null; razonSocial: string | null; domicilio: string | null; email?: string | null; condicion: 'ri' | 'monotributo' | 'exento' | 'consumidor' | null }
export type FacturaDelPanel = import('@/lib/arca/factura-pdf').FacturaEmitida & { clase: 'venta' | 'parte' | 'libre'; venta_ref?: string | null }
export const leerFacturasClientePanel = (clienteId: string) =>
  pedir<{ prendido: false } | { prendido: true; ambiente: string; fiscal: FiscalDelPanel; facturas: FacturaDelPanel[]; sinMigrar?: string }>(null, `&vista=facturas-cliente-panel&marca=bdi&cliente=${encodeURIComponent(clienteId)}&nc=${Date.now()}`, 'No se pudieron leer las facturas.')
/** «Enviar por mail» una factura ya hecha (el PDF en base64, armado en el navegador). Sale por Mailer con el remitente de la marca. */
export const enviarFacturaPanel = (p: { clienteId: string; facturaId: string; para: string; pdf: string }) =>
  pedir<{ ok: true; para: string; de: string; comprobante: string }>(post({ accion: 'factura-enviar-panel', marca: 'bdi', ...p }), '', 'No se pudo mandar la factura.')
/** La factura LIBRE (sin venta: ⛔ mueve stock ni la cuenta corriente). 409 con `falta` ⇒ pedir los datos fiscales en el mismo paso. */
export const facturaLibrePanel = (p: { clienteId: string; renglones: Array<{ descripcion: string; cantidad: number; unitario: number }>; doc?: string; condicion?: string; razonSocial?: string; domicilio?: string }) =>
  pedir<{ ok: true; factura: FacturaDelPanel }>(post({ accion: 'factura-libre-panel', marca: 'bdi', ...p }), '', 'No se pudo hacer la factura.')
/** «Facturar» desde la hoja del pedido: la factura ENTERA de su venta, a la ficha del pedido. 409 con `falta` ⇒ pedir los datos fiscales. */
export const facturarPedidoPanel = (p: { pedidoId: string; /** «Incluir el envío» (Bruno 15-nov): `false` factura sin él. */ incluirEnvio?: boolean; doc?: string; condicion?: string; razonSocial?: string; domicilio?: string }) =>
  pedir<{ ok: true; yaEstaba: boolean; factura: FacturaDelPanel }>(post({ accion: 'facturar-pedido-panel', marca: 'bdi', ...p }), '', 'No se pudo hacer la factura.')
/** Un renglón de una PARTE: `clave` = la variante de la venta (con ella se descuenta de lo que queda); sin clave, escrito a mano. */
export type RenglonParte = { clave?: string | null; descripcion: string; cantidad: number; unitario: number; importe?: number }
export type EstadoParte = { ok: true; total: number; facturado: number; queda: number; partes: number; pendientes: RenglonParte[] }
/** «Facturar una parte» — proponer (⛔ factura; sin monto, sólo lo que queda) y emitir (los renglones corregidos). 409 con `falta` ⇒ datos fiscales. */
export const proponerPartePanel = (p: { pedidoId: string; monto?: number; precios?: 'ajustados' | 'reales' }) =>
  pedir<EstadoParte & { precios?: 'ajustados' | 'reales'; propuesta?: { renglones: RenglonParte[]; total: number } }>(post({ accion: 'parte-pedido-panel', marca: 'bdi', paso: 'proponer', ...p }), '', 'No se pudo proponer la parte.')
export const emitirPartePanel = (p: { pedidoId: string; renglones: RenglonParte[]; doc?: string; condicion?: string; razonSocial?: string; domicilio?: string }) =>
  pedir<{ ok: true; total: number; facturado: number; queda: number; factura: FacturaDelPanel }>(post({ accion: 'parte-pedido-panel', marca: 'bdi', paso: 'emitir', ...p }), '', 'No se pudo hacer la factura.')
/** «Es nuevo»: la ficha (nombre + CUIT/DNI) y el número del chat anotado en ella. 409 con `existe` si el documento ya tiene ficha. */
export const clienteNuevoPanel = (p: { nombre: string; doc?: string; whatsapp: string; persona?: string }) =>
  pedir<{ ok: true; cliente: ClienteDelPanel }>(post({ accion: 'cliente-nuevo-panel', marca: 'bdi', ...p }), '', 'No se pudo cargar el cliente.')
export const sacarWhatsappPanel = (id: string) =>
  pedir<{ ok: true; sacado: boolean }>(post({ accion: 'sacar-whatsapp', marca: 'bdi', id }), '', 'No se pudo sacar el número.')
export const leerCuentaPanel = (p: { gnId?: number | null; tel?: string | null; prueba: boolean }) =>
  pedir<CuentaPanel>(null, `&vista=cuenta-panel&marca=bdi&gnId=${p.gnId && p.gnId > 0 ? p.gnId : ''}&tel=${String(p.tel ?? '').replace(/\D/g, '').slice(0, 20)}&prueba=${p.prueba ? 1 : 0}&nc=${Date.now()}`, 'No se pudo leer la cuenta corriente.')
// ── El pedido mayorista en el panel (`api/_erp-pedido.js`, plan «BDI directo al ERP» paso 3): escondido como la cuenta ──
export type PagoPedido = { estado: 'pagado' | 'parcial' | 'sin_pagar'; falta: number; pagado: number; /** Faltan $1.000 o menos: se ve «Pagado», lo que falta sigue en la cuenta (Darío §4). */ tolerado?: boolean }
export type EtapaPedido = 'sin_entrar' | 'pedido' | 'a_preparar' | 'en_preparacion' | 'preparado' | 'despachado' | 'anulado'
export type PedidoDelCliente = {
  id: string; numero: number; recibido_en: string; etapa: EtapaPedido; total: number; unidades: number; persona: string | null; venta_id: string | null
  pago?: PagoPedido; cuenta_habilitada?: boolean; zona?: 'despacho' | 'pendiente_pago'
}
/** `apartado`: ya entró a la ficha general «Pedido mayorista» (aparta el stock) y falta pasarlo a su cliente (Darío 15-nov). */
export type PedidoSinEntrar = { id: string; numero: number; recibido_en: string; total: number; unidades: number; nombre: string | null; apartado?: boolean }
/** Un pedido del catálogo que ya se VENDIÓ POR GN antes del corte (Darío 16-nov): ⛔ se entra, sólo se ve con su número de GN. */
export type PedidoDeGn = { id: string; numero: number; recibido_en: string; total: number; unidades: number; gn_number: string }
export type PedidosPanel =
  | { prendido: false }
  | { prendido: true; escribir: boolean; pedidos: PedidoDelCliente[]; sinEntrar: PedidoSinEntrar[]; deGn?: PedidoDeGn[]; falta064?: boolean }
/** Qué es el precio de un renglón para la tienda (Darío 18-nov): lista y modelo llevan el descuento por monto; oferta, pack y fijo, no. */
export type TipoPrecio = 'lista' | 'modelo' | 'oferta' | 'pack' | 'fijo'
export type RenglonPedido = { product_id: number; size_id: number | null; cantidad: number; precio: number; stock: number | null; nombre: string | null; talle: string | null; tipo?: TipoPrecio; /** El precio sin el descuento por monto. */ base?: number; /** La promo por cantidad que lo incluye. */ promo?: string | null }
/** El pack de un diseño (Marketing › Lotes): precio por funda, qué lleva de cada modelo y cuántos quedan a la venta (null = sin tope). */
export type PackTienda = { precio: number; fundas: number; modelos: Array<{ size_id: number; talle: string; cantidad: number; stock: number | null }>; quedan: number | null; alcanza: number | null; soloPack: boolean; sinSueltas: boolean }
export type TiendaDeLaHoja = { escala: Array<{ desde: number; pct: number }>; promos?: Array<{ id: string; pct: number; desde: number }>; packs: Record<string, PackTienda & { enPedido: number }> }
export type CambioPedido = { motivo: string; antes: unknown; despues: unknown; usuario: string | null; cuando: string }
export type FichaPedido = {
  prendido: true; escribir: boolean
  /** El redondeo del total mayorista (el mismo del motor al guardar), para mostrar el total en el momento. */ redondeo?: { paso: number; modo: string } | null
  pedido: PedidoDelCliente & { editable: boolean; cliente_id: string | null; /** El envío que paga el cliente en origen (sql/084): va dentro de `total`. */ envio?: number | null; transporte?: string | null; /** En la ficha general «Pedido mayorista»: ⛔ va a preparar. */ falta_cliente?: boolean; contacto?: { nombre?: string | null; telefono?: string | null } | null; persona: { id: string; nombre: string | null; whatsapp: string; activo: boolean } | null; a_preparar_por: string | null }
  lineas: RenglonPedido[]; cambios: CambioPedido[]
  /** Las reglas de la tienda para el total en el momento (null = la tienda ⛔ contestó). */ tienda?: TiendaDeLaHoja | null
  /** Darío: puede poner precio a mano en lo que agrega. */ precioManual?: boolean
  /** En qué quedó la facturación de su venta (sin venta, `undefined`; si la base de facturas ⛔ contestó, `null`). */
  facturacion?: FacturacionPedido | null
}
export type FacturacionPedido = {
  entera: { id: string; tipo: number; pto_vta: number; numero: number; fecha: string | null; total: number } | null
  partes: number; total: number; facturado: number; queda: number
}
export const leerPedidosPanel = (p: { clienteId?: string | null; tel?: string | null }) =>
  pedir<PedidosPanel>(null, `&vista=pedidos-panel&marca=bdi&cliente=${p.clienteId ?? ''}&tel=${String(p.tel ?? '').replace(/\D/g, '').slice(0, 20)}&nc=${Date.now()}`, 'No se pudieron leer los pedidos.')
export const leerPedidoPanel = (id: string) =>
  pedir<FichaPedido | { prendido: false }>(null, `&vista=pedido-panel&marca=bdi&id=${encodeURIComponent(id)}&nc=${Date.now()}`, 'No se pudo leer el pedido.')

/** «Agregar producto» en la hoja: cada producto con el precio mayorista (null = sin cargar ⇒ ⛔ se agrega) y sus variantes. */
export type ProductoParaPedido = {
  product_id: number; nombre: string; precio: number | null
  variantes: Array<{ size_id: number; talle: string | null; sku: string | null; stock: number; en_pedido: boolean; /** El de la tienda (Darío 18-nov). */ precio?: number | null; tipo?: TipoPrecio }>
  pack?: PackTienda | null; soloPack?: boolean; promo?: string | null
}
export const buscarProductosPedido = (pedidoId: string, q: string) =>
  pedir<{ prendido: false } | { prendido: true; productos: ProductoParaPedido[]; tienda?: boolean }>(null, `&vista=pedido-productos&marca=bdi&id=${encodeURIComponent(pedidoId)}&q=${encodeURIComponent(q.slice(0, 80))}&nc=${Date.now()}`, 'No se pudo buscar el producto.')
export type PreparadoSinPagar = { id: string; numero: number; cliente_id: string; cliente: string; preparado_en: string; total: number; debe: number }
export type PedidoSinCliente = { id: string; numero: number; recibido_en: string; total: number; unidades: number; nombre: string | null; telefono: string | null }
export const leerPedidosSinCliente = () =>
  pedir<{ prendido: false } | { prendido: true; pedidos: PedidoSinCliente[]; falta064?: boolean }>(null, `&vista=pedidos-sin-cliente&marca=bdi&nc=${Date.now()}`, 'No se pudo leer «Falta el cliente».')
/** El estado de un pedido de «Sin pago», por número del ERP (Darío 17-nov): pago, anulado o todavía sin cliente. */
export type EstadoPedidoPanel = { pago: 'pagado' | 'parcial' | 'sin_pagar' | null; cuenta: boolean; anulado: boolean; sinCliente: boolean; /** El del pedido, para el WhatsApp de Entregas cuando Logística no lo trae. */ telefono?: string | null }
export const leerEstadoPedidos = (numeros: number[]) =>
  pedir<{ prendido: false } | { prendido: true; estados: Record<string, EstadoPedidoPanel>; falta064?: boolean }>(null, `&vista=estado-pedidos-panel&marca=bdi&numeros=${numeros.slice(0, 200).join(',')}&nc=${Date.now()}`, 'No se pudo leer el estado de los pedidos.')
/** Un pedido abierto del ERP para la solapa «Pedidos» (Darío 30-nov): su etapa y su pago, para que caiga siempre en algún paso. */
export type PedidoAbierto = {
  id: string; numero: number; origen: string | null; recibido_en: string; total: number; unidades: number
  etapa: 'pedido' | 'a_preparar' | 'en_preparacion' | 'preparado'; a_preparar_en: string | null; preparado_en: string | null
  sinCliente: boolean; cliente_id: string | null; cliente: string | null; telefono: string | null
  pago: 'pagado' | 'parcial' | 'sin_pagar' | null; falta: number; cuenta: boolean; zona: 'despacho' | 'pendiente_pago'
}
export const leerPedidosAbiertos = () =>
  pedir<{ prendido: false } | { prendido: true; pedidos: PedidoAbierto[]; falta064?: boolean }>(null, `&vista=pedidos-abiertos-panel&marca=bdi&nc=${Date.now()}`, 'No se pudieron leer los pedidos.')
/** 📅 Fechas de pago de un pedido (Darío 30-nov, `api/_pagos-agendados.js`). */
export type CuotaAgendada = { fecha: string; monto: number }
export type AgendaDePagos = { numero: number; cuotas: CuotaAgendada[]; /** Lo pagado al anotarlas: las fechas reparten lo que faltaba. */ base: number; por: string | null; en: string }
/** Lo que vence hoy o está atrasado, un renglón por pedido (`monto` = lo vencido que falta). */
export type CobroAgendado = { numero: number; cliente: string; telefono: string | null; fecha: string; dias: number; monto: number }
export const leerAgendaDePagos = (numero: number) =>
  pedir<{ nota: AgendaDePagos | null }>(null, `&vista=pagos-agendados&marca=bdi&numero=${numero}&nc=${Date.now()}`, 'No se pudieron leer las fechas de pago.')
export const leerCobrosAgendados = () =>
  pedir<{ prendido: false } | { prendido: true; hoy: string; cobros: CobroAgendado[] }>(null, `&vista=pagos-agendados&marca=bdi&nc=${Date.now()}`, 'No se pudieron leer los cobros de hoy.')
export const agendarPagos = (numero: number, cuotas: CuotaAgendada[], base: number) =>
  pedir<{ nota: AgendaDePagos | null }>(post({ accion: 'agendar-pagos', marca: 'bdi', numero, cuotas, base }), '', 'No se pudieron guardar las fechas de pago.')
export const leerPreparadosSinPagar = () =>
  pedir<{ prendido: false } | { prendido: true; pedidos: PreparadoSinPagar[]; falta064?: boolean }>(null, `&vista=preparados-sin-pagar&marca=bdi&nc=${Date.now()}`, 'No se pudo leer «Preparados sin pagar».')
type RespuestaPedido = { ok: true; ya: boolean; sinCambios: boolean; avisarDeposito: boolean; ventaId: string | null; avisos?: string[]; /** Cambio y envío: la hoja ya actualizada (⛔ volver a pedirla). */ ficha?: FichaPedido; /** El número del pedido si YA estaba mandado a preparar: Logística lo tiene que releer. */ logistica?: number }
/**
 * Guardado un pedido que Logística ya tiene, se le avisa que lo relea (Ger 19-nov): SIN esperar, así ⛔ frena la pantalla. El
 * M-0120 del 18-nov no se avisó porque el aviso dependía de tener abierta la lista de Logística: ahora sale de cada guardado.
 */
async function conAvisoALogistica(r: Promise<RespuestaPedido>): Promise<RespuestaPedido> {
  const x = await r
  if (x.logistica && !x.sinCambios) void import('@/lib/crm/logistica').then((m) => m.avisarALogistica(x.logistica as number)).catch(() => {})
  return x
}
export const entrarPedidoPanel = (p: { pedidoId: string; clienteId: string; personaId?: string | null }) =>
  pedir<RespuestaPedido>(post({ accion: 'pedido-entrar', marca: 'bdi', ...p }), '', 'No se pudo entrar el pedido.')
export const cambiarPedidoPanel = (pedidoId: string, lineas: Array<{ productId: number; sizeId: number; cantidad: number; /** A mano (sólo Darío, sólo lo nuevo). */ precio?: number }>, packs: Array<{ productId: number; packs: number }> = [],
  /** Con el depósito armando, lo que baja y VUELVE al estante (lo demás es faltante: ajuste negativo). Darío 1-dic. */ vuelven: Array<{ productId: number; sizeId: number; cantidad: number }> = []) =>
  conAvisoALogistica(pedir<RespuestaPedido>(post({ accion: 'pedido-cambiar', marca: 'bdi', pedidoId, lineas, packs, ...(vuelven.length ? { vuelven } : {}) }), '', 'No se pudo guardar el cambio.'))
export const mandarAPrepararPanel = (pedidoId: string) =>
  conAvisoALogistica(pedir<RespuestaPedido>(post({ accion: 'pedido-a-preparar', marca: 'bdi', pedidoId }), '', 'No se pudo mandar a preparar.'))
/** El envío del pedido (Darío 15-nov): lo que paga el cliente en origen (EM) se suma al total. `envio` null o 0 lo saca. */
export const ponerEnvioPedidoPanel = (pedidoId: string, envio: number | null, transporte?: string | null) =>
  conAvisoALogistica(pedir<RespuestaPedido>(post({ accion: 'pedido-envio', marca: 'bdi', pedidoId, envio, transporte: transporte ?? null }), '', 'No se pudo guardar el envío.'))
export const anularPedidoPanel = (pedidoId: string, motivo: string) =>
  conAvisoALogistica(pedir<RespuestaPedido>(post({ accion: 'pedido-anular', marca: 'bdi', pedidoId, motivo }), '', 'No se pudo anular el pedido.'))
/** Cargar o corregir el WhatsApp / mail de un cliente (sólo admin). El motor valida el número; ⛔ borra un dato que no mandás. */
export const ponerContactoCliente = (marca: MarcaErp, p: { clienteId: string; whatsapp?: string; email?: string }) =>
  pedir<{ ok: true; contacto: { whatsapp: string | null; email: string | null } }>(post({ accion: 'poner-contacto', marca, ...p }), '', 'No se pudo guardar el contacto.')
export const ponerCreditoCliente = (marca: MarcaErp, p: { clienteId: string; credito: boolean; tope: number | null; dias: number | null }) =>
  pedir<{ ok: true; credito: CreditoCliente }>(post({ accion: 'poner-credito', marca, ...p }), '', 'No se pudo marcar el crédito.')

// ── ERP › Inicio (`api/_erp-inicio.js`): el resultado comercial del mes, del espejo de GN ──
export type TramoResultado = { desde: string; hasta: string; ventas: number; vendido: number; costo: number; sinCosto: number; margen: number }
/** Para los gráficos del Inicio (tanda 2): la MISMA cuenta que `mes`, agrupada por día, por mes (12) y por canal. */
export type GrupoResultado = { ventas: number; vendido: number; costo: number }
export type ResultadoDelMes = {
  mes: TramoResultado; anterior: TramoResultado; gnHasta: string | null
  dias?: Array<GrupoResultado & { dia: string }>; meses?: Array<GrupoResultado & { mes: string }>; canales?: Array<GrupoResultado & { canal: string }>
}
/** De UNA línea (la tienda del menú): en Zattia, cada venta pesa en cada línea según sus renglones (Bruno, 30-oct). */
/** `mes` (AAAA-MM): un mes de ANTES, entero; sin él, el de hoy. */
export const leerResultadoDelMes = (marca: MarcaErp, linea: string, mes?: string | null) =>
  pedir<ResultadoDelMes>(null, `&vista=inicio-resultado&marca=${marca}&linea=${linea}${mes ? `&mes=${mes}` : ''}&nc=${Date.now()}`, 'No se pudo leer el resultado del mes.')

// ── ERP › Ventas › Por producto (`api/_erp-por-producto.js`, núcleo `lib/erp/ventas-producto.core.js`) ──

export type RenglonProducto = {
  id: string; ventaId: string; numero: string | null; cuando: string; canal: string; cliente: string | null
  /** El número del pedido de TN, si vino de ahí (se busca por él). */
  tn: string | null
  producto: string; nombre: string; talle: string; sku: string | null; cantidad: number; precio: number; total: number; linea: string
  /** El envío de SU venta (aparte de lo vendido; el resumen lo suma una vez por venta). */
  envio: number
  /** Costo vigente × cantidad; null = sin costo, o el perfil ⛔ ve costos. */
  costo: number | null
}

export const leerVentasPorProducto = (marca: MarcaErp, desde: string, hasta: string) =>
  pedir<{ renglones: RenglonProducto[]; desde: string; hasta: string; costos: boolean }>(null, `&vista=ventas-producto&marca=${marca}&desde=${desde}&hasta=${hasta}&nc=${Date.now()}`, 'No se pudieron leer las ventas por producto.')

// ── ERP › Ventas › Cargar venta (`api/_erp-cargar.js`, `origen: 'manual'` del motor, contrato §19) ──
export type CuentaParaCargar = { id: string; nombre: string; medio: string; marca: string }
/** Una forma de pago como la del POS: su cuenta de cobro, sus variantes (crédito: 6 cuotas, promo del banco) y la ruta de cada canal. */
export type FormaDePagoCargar = {
  clave: string; nombre: string; cuenta: string | null
  /** El % de descuento de la cuenta en el POS (Nueva venta lo deja editar). */
  pct?: number
  opciones?: Array<{ clave: string; nombre: string; cuenta: string; pct?: number }>
  rutas: Record<string, { cuenta: string | null; cuentaId?: string | null; tasa: number | null; dias: number | null } | null>
}
export type DatosParaCargar = {
  lineas: string[]; cuentas: CuentaParaCargar[]; canales: string[]; depositos: string[]; manualHabilitado: boolean
  /** Por línea: las formas de pago del POS (+ «Queda debiendo» y «Contraentrega»), y las cuentas que ⛔ son de ninguna (`Otra cuenta`). */
  formas?: Record<string, FormaDePagoCargar[]>; sueltas?: Record<string, CuentaParaCargar[]>
  /** Las líneas cuya Caja ⛔ tiene reglas: ahí sólo se ve «Otra cuenta». */
  sinReglas?: string[]
  /** «Entra a»: las cuentas reales activas. */
  cuentasReales?: Array<{ id: string; nombre: string }>
  /** ¿La línea ya vende por el ERP? (sin cortar, la venta es de prueba). */
  enErp?: Record<string, boolean>
  /** El paso de redondeo de la Caja de cada línea (0 = sin redondeo). */
  redondeo?: Record<string, number>
}
export const leerParaCargar = (marca: MarcaErp) =>
  pedir<DatosParaCargar>(null, `&vista=cargar-venta&marca=${marca}&nc=${Date.now()}`, 'No se pudo abrir «Nueva venta».')
export type VentaACargar = {
  linea: string; origen_ref: string; ocurrida_en?: string; canal: string; deposito: string; cliente?: { doc: string; nombre: string }
  /** «corregir» = una venta pasada: fecha y motivo obligatorios. */
  modo?: 'local' | 'corregir'; motivo?: string; paso?: number
  lineas: Array<{ producto: string; talle: string; cantidad: number; precio: number; descuento_pct?: number; sku?: string | null; barcode?: string | null }>
  pagos: Array<{ cuenta: string; monto?: number; base?: number | null; porcentaje?: number; redondear?: boolean; cuenta_real?: string }>; nota?: string
  /** El PIN de un admin: sólo cuando la venta a cuenta quedó frenada (`SIN_CREDITO`, `ATRASADO`, `SUPERA_TOPE`). */
  pin?: string
}
export const cargarVenta = (marca: MarcaErp, venta: VentaACargar) =>
  pedir<{ ok: true; venta: { id: string; numero: number; total: number; prueba: boolean }; yaExistia: boolean; avisos: Array<{ codigo: string; texto?: string }> }>(
    post({ accion: 'cargar-venta', marca, ...venta }), '', 'No se pudo guardar la venta.')

// ── ERP › Ventas › Cajas (lectura + el arqueo del sobre; los turnos de la Caja por `?recurso=caja`, núcleo `lib/erp/cajas.core.js`) ──
const deCaja = async <T>(marca: MarcaErp, query: string, fallo: string): Promise<T> => {
  const r = await apiFetch(`/api/datos?recurso=caja&store=${marca}&${query}&nc=${Date.now()}`)
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new Error((j && j.error) || fallo)
  return j as T
}
/** Los turnos ABIERTOS en esos días argentinos (`caja_turno` tal cual) + si el arqueo de caja está disponible en la base. */
export const leerTurnosCaja = (marca: MarcaErp, desde: string, hasta: string) =>
  deCaja<{ turnos: Array<Record<string, unknown>>; arqueo?: { disponible: boolean; error?: string } }>(marca, `action=turnos&desde=${desde}&hasta=${hasta}`, 'No se pudieron leer las cajas.')
/** La caja de un sobre por su código (`Z-0142`), aunque sea de otro período. */
export const leerCajaDelSobre = (marca: MarcaErp, codigo: string) =>
  deCaja<{ turno: Record<string, unknown>; sobre: number | null }>(marca, `action=arqueo&codigo=${encodeURIComponent(codigo)}`, 'No se encontró la caja de ese sobre.')
/** El ARQUEO del sobre (sólo admin): los billetes verificados (o el monto, sin conteo); con diferencia, la nota. El servidor rearma lo esperado. */
export async function arquearSobre(marca: MarcaErp, p: { id: string; contado?: number; verificados?: Record<string, number>; nota?: string | null; corregir?: boolean }) {
  const r = await apiFetch('/api/datos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recurso: 'caja', store: marca, action: 'arqueo', ...p }),
  })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new Error((j && j.error) || 'No se pudo guardar el arqueo.')
  return j as { turno: Record<string, unknown> }
}
/** Lo que tiene el efectivo de un cierre (`resumen.efectivo`). */
export type EfectivoCierre = { fondo: number; cobrado: number; deEspera: number; cobradoGN: number; cobradoERP?: number; aportes: number; salidas: number; esperado: number }
/**
 * 🔄 RECALCULAR UN CIERRE (sólo admin): el esperado rearmado con lo de hoy (una venta corregida después de cerrar). Sin
 * `guardar`, sólo qué cambiaría; con `guardar`, lo escribe y vuelve la caja. ⛔ Toca lo contado ni el sobre.
 */
export async function recalcularCierre(marca: MarcaErp, p: { id: string; guardar?: boolean }) {
  const r = await apiFetch('/api/datos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recurso: 'caja', store: marca, action: 'recalcular-cierre', ...p }),
  })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new Error((j && j.error) || 'No se pudo recalcular el cierre.')
  return j as { antes: { esperado: number; diferencia: number }; despues: { esperado: number; diferencia: number }; cambia: boolean
    efectivoAntes: EfectivoCierre | null; efectivoDespues: EfectivoCierre; turno?: Record<string, unknown> }
}
/** El turno abierto con su resumen EN VIVO (el esperado lo calcula la Caja: lee GN, 1 a 10 s). */
export const leerCajaAbierta = (marca: MarcaErp) =>
  deCaja<{ turno: (Record<string, unknown> & { resumen?: { ventas?: number; efectivo?: { esperado?: number } } }) | null }>(marca, 'action=turno', 'No se pudo leer la caja abierta.')

// ── ERP › Ventas › Cargar un gasto (30-oct): la CAJA CHICA = una salida de la caja abierta con categoría (`lib/caja/gasto.core.js`) ──
export type EstadoGasto = 'revisar' | 'aprobado' | 'rechazado' | 'anulado'
export type NegocioGasto = 'BDI' | 'ZATTIA' | 'STUNNED' | 'GENERAL'
/** Un gasto de la caja chica (`origen: 'caja'`, con `motivo`) o de la oficina (`origen: 'oficina'`, con `fecha`), con su revisión (tanda 2). */
export type GastoCaja = {
  id: string; origen: 'caja' | 'oficina'; monto: number; motivo?: string; detalle: string; categoria: string; fecha?: string
  usuario: string | null; usuario_cuenta?: string | null; creado_en: string; anulado_en?: string | null; anulado_por?: string | null; anulado_motivo?: string | null
  estado: EstadoGasto; negocio: NegocioGasto; revisado_por?: string | null; revisado_en?: string | null; revision_motivo?: string | null
}
/** Lo que cargó ESTA cuenta (admin: todo) en los últimos `dias` días. El corte lo hace el servidor. */
export const leerMisGastos = (marca: MarcaErp) => deCaja<{ gastos: GastoCaja[]; dias: number }>(marca, 'action=mis-gastos', 'No se pudieron leer tus gastos.')
/** La caja abierta, sin el resumen (no lee GN): para saber si hay caja y quién la abrió. */
export const leerCajaAbiertaLiviana = (marca: MarcaErp) =>
  deCaja<{ turno: { id: string; abierto_por: string | null; abierto_por_usuario?: string | null } | null }>(marca, 'action=turno&liviano=1', 'No se pudo leer la caja abierta.')
/** Tanda 2: un gasto de la OFICINA (⛔ sale de la caja). Queda para revisar. */
export async function cargarGastoOficina(marca: MarcaErp, p: { monto: number; categoria: string; detalle: string; fecha: string }) {
  const r = await apiFetch('/api/datos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recurso: 'caja', store: marca, action: 'gasto-oficina', ...p }),
  })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new Error((j && j.error) || 'No se pudo cargar el gasto.')
  return j as { gasto: GastoCaja }
}
/** Tanda 2, sólo admin: aprobar (⇒ se escribe en el dashboard) o rechazar un gasto. */
export async function revisarGasto(marca: MarcaErp, p: { origen: GastoCaja['origen']; id: string; decision: 'aprobar' | 'rechazar'; categoria?: string; negocio?: NegocioGasto; motivo?: string }) {
  const r = await apiFetch('/api/datos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recurso: 'caja', store: marca, action: 'revisar-gasto', ...p }),
  })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new Error((j && j.error) || 'No se pudo revisar el gasto.')
  return j as { gasto: GastoCaja }
}
/** Cargar un gasto de caja chica: sale del efectivo de la caja abierta (resta del cierre). */
export async function cargarGastoCaja(marca: MarcaErp, p: { monto: number; categoria: string; detalle: string }) {
  const r = await apiFetch('/api/datos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recurso: 'caja', store: marca, action: 'salida', tipo: 'salida', monto: p.monto, categoria: p.categoria, motivo: p.detalle }),
  })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new Error((j && j.error) || 'No se pudo cargar el gasto.')
  return j as { turno: Record<string, unknown> }
}

export type ClaveInterruptor = 'anular' | 'conteo' | 'precio'
export type Interruptores = Record<ClaveInterruptor, boolean>

/** Los interruptores de Aprobaciones de cada marca (sólo Admin). Prendido = esa acción la hace sólo Admin. */
export const leerInterruptores = () =>
  pedir<{ interruptores: Record<MarcaErp, Interruptores> }>(null, `&vista=interruptores&nc=${Date.now()}`, 'No se pudieron leer las aprobaciones.')

export const ponerInterruptor = (marca: MarcaErp, clave: ClaveInterruptor, valor: boolean) =>
  pedir<{ ok: true; marca: MarcaErp; interruptores: Interruptores }>(post({ accion: 'poner-interruptor', marca, clave, valor }), '', 'No se pudo guardar el cambio.')

export type RolErp = 'local' | 'mayorista' | 'deposito' | 'administracion' | 'consulta'
export type RolesPorMarca = Record<MarcaErp, Record<string, RolErp[]> & { __error?: boolean }>
export type VistaRoles = { roles: RolErp[]; editables: string[]; defecto: Record<MarcaErp, Record<string, RolErp[]>>; guardados: RolesPorMarca }

/** Los roles de cada permiso del ERP, por marca (sólo Admin): el valor del código y lo que se guardó para pisarlo. */
export const leerRoles = () => pedir<VistaRoles>(null, `&vista=roles&nc=${Date.now()}`, 'No se pudieron leer los roles de cada permiso.')

export const ponerRoles = (marca: MarcaErp, permiso: string, roles: RolErp[]) =>
  pedir<{ ok: true; marca: MarcaErp; guardados: Record<string, RolErp[]> }>(post({ accion: 'poner-roles', marca, permiso, roles }), '', 'No se pudo guardar el cambio.')

export const restablecerRoles = (marca: MarcaErp, permiso: string) =>
  pedir<{ ok: true; marca: MarcaErp; guardados: Record<string, RolErp[]> }>(post({ accion: 'restablecer-roles', marca, permiso }), '', 'No se pudo restablecer.')

export type PinPersona = { usuario: string; cambiado_por: string; cambiado_en: string; bloqueado: boolean; bloqueado_hasta: string | null }

/** Quién tiene PIN de encargada en una marca (sólo Admin). ⛔ El PIN: el servidor ⛔ lo devuelve (Bruno 23-nov: «que no se vean»). */
export const leerPines = (marca: MarcaErp) =>
  pedir<{ marca: MarcaErp; pines: PinPersona[] }>(null, `&vista=pines&marca=${marca}&nc=${Date.now()}`, 'No se pudieron leer los PINs.')

/** «Autoriza la encargada» del POS: quien cobra en la caja de esa marca y tiene PIN (sólo nombres). `null` = no se pudo leer el padrón. */
export const leerEncargadas = (marca: MarcaErp) =>
  pedir<{ marca: MarcaErp; encargadas: { usuario: string; nombre: string }[] | null }>(null, `&vista=encargadas&marca=${marca}&nc=${Date.now()}`, 'No se pudo leer quién autoriza.')

/** Fija el PIN de una persona en las DOS marcas (es uno solo por persona). */
export const ponerPin = async (persona: string, pin: string) => {
  for (const marca of ['bdi', 'zattia'] as const) await pedir(post({ accion: 'poner-pin', marca, persona, pin }), '', 'No se pudo guardar el PIN.')
}

export const sacarPin = async (persona: string) => {
  for (const marca of ['bdi', 'zattia'] as const) await pedir(post({ accion: 'quitar-pin', marca, persona }), '', 'No se pudo quitar el PIN.')
}

/** Cuatro dígitos al azar, sin sesgo (rechaza lo que cae fuera del múltiplo de 10 000). */
export function pinAlAzar(): string {
  const a = new Uint32Array(1)
  const tope = Math.floor(0x100000000 / 10000) * 10000
  do crypto.getRandomValues(a); while (a[0] >= tope)
  return String(a[0] % 10000).padStart(4, '0')
}

/** ERP › Stock › Mover y recibir: la transferencia como DOCUMENTO del motor (`api/_erp-transferencia.js`, contrato en `areben-motor/TRANSFERENCIA.md`). */
export type RenglonDoc = { n: number; product_id: number | string; size_id: number | string; sku: string | null; barcode: string | null; pedida: number; armada: number; enviada: number; recibida: number | null }
export type TransferenciaDoc = {
  id: string; numero: number; linea: string; desde: string; hacia: string; origen: string; estado: 'borrador' | 'armada' | 'en_transito' | 'recibida' | 'cancelada'
  nota: string | null; creada_por: string; creada_en: string; enviada_por: string | null; enviada_en: string | null; recibida_por: string | null; recibida_en: string | null
  renglones: RenglonDoc[]; diferencias: Array<{ sku: string | null; enviada: number; recibida: number; diferencia: number }>
  /** Sólo en la lista: de una de Reposición, lo pedido que ⛔ salió (lo pega `api/_erp-transferencia.js`). */
  origen_ref?: string | null; faltoArmar?: number
}
export type AvisoDoc = { codigo: string; texto: string }
export type RenglonAlMotor = { product_id: string; size_id: string; sku: string | null; barcode: string | null; cantidad: number }
export type ResultadoDoc = { ok: true; transferencia: TransferenciaDoc; ya: boolean; movimientos: number; unidades: number; diferencias: TransferenciaDoc['diferencias']; avisos: AvisoDoc[] }

export const leerTransferenciasDoc = (linea: TiendaErp) =>
  pedir<{ transferencias: TransferenciaDoc[]; enTransito: Array<{ product_id: number; size_id: number; desde: string; hacia: string; unidades: number }> }>(null, `&vista=transferencias-doc&marca=${linea}&nc=${Date.now()}`, 'No se pudieron leer las transferencias.')
export const crearTransferenciaDoc = (linea: TiendaErp, desde: string, hacia: string, renglones: RenglonAlMotor[], nota?: string) =>
  pedir<ResultadoDoc>(post({ accion: 'transferencia-crear', linea, desde, hacia, origen: 'libre', nota, renglones }), '', 'No se pudo crear la transferencia.')
export const armarTransferenciaDoc = (linea: TiendaErp, transferenciaId: string, renglones: RenglonAlMotor[]) =>
  pedir<ResultadoDoc>(post({ accion: 'transferencia-armar', linea, transferenciaId, renglones }), '', 'No se pudo preparar la transferencia.')
export const enviarTransferenciaDoc = (linea: TiendaErp, transferenciaId: string) =>
  pedir<ResultadoDoc>(post({ accion: 'transferencia-enviar', linea, transferenciaId }), '', 'No se pudo enviar la transferencia.')
export const recibirTransferenciaDoc = (linea: TiendaErp, transferenciaId: string, renglones: RenglonAlMotor[]) =>
  pedir<ResultadoDoc>(post({ accion: 'transferencia-recibir', linea, transferenciaId, renglones }), '', 'No se pudo recibir la transferencia.')
export const cancelarTransferenciaDoc = (linea: TiendaErp, transferenciaId: string, motivo: string) =>
  pedir<ResultadoDoc>(post({ accion: 'transferencia-cancelar', linea, transferenciaId, motivo }), '', 'No se pudo cancelar la transferencia.')

// ── ERP › Depósito Evento (`api/_erp-depositos.js`; motor sql/058): se activa para un evento y se apaga sólo en 0 ──
export type DepositoErp = { id: string; nombre: string; activo: boolean; vende?: boolean; deGN: boolean; unidades: number }
export type QuedaEnDeposito = { product_id: number; size_id: number; sku: string | null; cantidad: number }
/** ¿La línea ya pasó al ERP? (`erp_corte`, lo decide el servidor). */
export const leerCorteDeLinea = (linea: TiendaErp) =>
  pedir<{ en_erp: boolean }>(null, `&vista=corte&marca=${linea}&nc=${Date.now()}`, 'No se pudo leer el corte de la línea.')
export const leerDepositos = (linea: TiendaErp) =>
  pedir<{ depositos: DepositoErp[] }>(null, `&vista=depositos&marca=${linea}&nc=${Date.now()}`, 'No se pudieron leer las ubicaciones.')
export const activarDeposito = (linea: TiendaErp, deposito: string, activar: boolean) =>
  pedir<{ ok: true; ya?: boolean; depositos: DepositoErp[] }>(post({ accion: activar ? 'deposito-activar' : 'deposito-desactivar', linea, deposito }), '', activar ? 'No se pudo activar la ubicación.' : 'No se pudo desactivar la ubicación.')

// ── ERP › Configuración › Tokens de la API (`api/_erp-tokens.js`, motor sql/071) — sólo admin ──
export type TokenApi = {
  id: number | string; negocio: string; app: string; key_prefix: string; permisos: string[]; vence_en: string | null; revocado_en: string | null
  ultimo_uso_en: string | null; ultimo_uso_ip: string | null; dueno: string; dueno_activo: boolean
}
export type CatalogoTokens = { tokens: TokenApi[]; permisos: Record<string, { explica: string; datos: string }>; nunca: string[]; negocios: Record<string, string> }
export type ConsultaToken = { en: string; metodo: string; molde: string; status: number; code: string | null; ms: number; cantidad: number | null; ip: string | null }
export type TokenEntregado = { ok: true; id: number; key_prefix: string; token: string }
export type PruebaToken = { ok: boolean; code?: string; detalle?: string; token: { id: number; app: string; negocio: string; key_prefix: string; permisos: string[]; vence_en: string | null; dueno: string } | null }
export const leerTokens = () => pedir<CatalogoTokens>(null, `&vista=tokens&nc=${Date.now()}`, 'No se pudieron leer los tokens.')
export const leerActividadToken = (id: number | string) => pedir<{ consultas: ConsultaToken[] }>(null, `&vista=token-actividad&id=${id}&nc=${Date.now()}`, 'No se pudo leer la actividad.')
export const crearTokenApi = (d: { negocio: string; app: string; dueno: string; permisos: string[]; vence: string }) => pedir<TokenEntregado>(post({ accion: 'token-crear', ...d }), '', 'No se pudo crear el token.')
export const editarTokenApi = (id: number | string, d: { permisos: string[]; vence: string }) => pedir<{ ok: true }>(post({ accion: 'token-editar', id, ...d }), '', 'No se pudo guardar.')
export const regenerarTokenApi = (id: number | string) => pedir<TokenEntregado>(post({ accion: 'token-regenerar', id }), '', 'No se pudo regenerar.')
export const revocarTokenApi = (id: number | string) => pedir<{ ok: true }>(post({ accion: 'token-revocar', id }), '', 'No se pudo revocar.')
export const probarTokenApi = (token: string) => pedir<PruebaToken>(post({ accion: 'token-probar', token }), '', 'No se pudo probar.')

// ── ERP › Gastos comerciales (`api/_erp-gastos.js`; `gastosComerciales` / `registrarGasto` del motor, sql/055) — sólo admin ──
export type TipoGasto = 'comision' | 'impuesto' | 'otro'
/** Los renglones del total: los tipos + el costo de la plataforma y el del envío (⛔ se cargan a mano: salen solos de los cobros y de los pedidos). */
export type RenglonGasto = TipoGasto | 'plataforma' | 'envio'
export type GastoCargado = { id: string; linea: string; fecha: string; tipo: TipoGasto; monto: number; detalle: string; cuenta: string | null; origen: 'manual' | 'automatico'; venta_id: string | null; usuario: string; creado_en: string }
export type GastosDelPeriodo = {
  desde: string; hasta: string; prueba: boolean; total: number; por_tipo: Record<RenglonGasto, number>
  meses: Array<{ mes: string; total: number; por_tipo: Record<RenglonGasto, number> }>
  /** La parte de «comisión» que salió sola de los cobros (el resto de los gastos se cargó a mano). */
  comisionAutomatica: number
  /** Lo que se queda la plataforma (Tienda Nube) por los cobros (motor sql/061): su renglón, dentro del total. */
  plataformaAutomatica: number
  /** Lo que le cuesta el envío a la tienda (motor sql/067): su renglón, dentro del total. */
  envioAutomatico?: number
  /** Ventas de Tienda Nube cuyo pedido todavía ⛔ tiene ese costo: ⛔ está en el total. */
  enviosSinCosto?: number
  /** Órdenes de Mercado Libre de una venta sin lo que ML se queda (motor sql/068): ⛔ está en el total. */
  ordenesMlSinComision?: number
  /** Cobros con tarjeta/MP cuya ruta ⛔ tiene tasa: la comisión de esos NO está en el total. */
  cobrosSinComision: number
  gastos: GastoCargado[]
}
/** De UNA línea (`linea` = la tienda del menú: bdi · zattia · stunned): en Zattia el servidor ⛔ suma las dos (Bruno, 30-oct). */
export const leerGastos = (marca: MarcaErp, linea: string, desde: string, hasta: string, prueba: boolean) =>
  pedir<GastosDelPeriodo>(null, `&vista=gastos&marca=${marca}&linea=${linea}&desde=${desde}&hasta=${hasta}&prueba=${prueba ? 1 : 0}&nc=${Date.now()}`, 'No se pudieron leer los gastos.')
/** Un gasto a mano. Corregir uno cargado de más es cargar otro con el monto en NEGATIVO (el gasto es inmutable). */
export const registrarGastoErp = (marca: MarcaErp, g: { linea?: string; fecha: string; tipo: TipoGasto; monto: number; detalle: string; cuenta?: string; prueba: boolean }) =>
  pedir<{ ok: true; gasto: GastoCargado }>(post({ accion: 'registrar-gasto', marca, ...g }), '', 'No se pudo cargar el gasto.')

// ── ERP › Stock › Diferencias: mandar el stock del ERP a Tienda Nube (`api/_erp-empuje-stock.js`; motor `lib/tn/pedido-stock.mjs`) — sólo admin ──
/** Un envío de stock de la tienda ENTERA. `seco: true` = calculó lo que mandaría y ⛔ escribió (hasta el corte de esa tienda); `null` = todavía no corrió. */
export type EmpujeStock = {
  id: number; estado: 'pendiente' | 'corriendo' | 'hecho' | 'fallado' | 'abandonado'; pedidoPor: string | null; avisos: number
  pedidoEn: string | null; terminadoEn: string | null; error: string | null
  seco: boolean | null; cambios: number | null; unidades: number | null; escritos: number | null; quedan: number | null
}
export const leerEmpujesStock = (tienda: TiendaErp) =>
  pedir<{ tienda: TiendaErp; empujes: EmpujeStock[] }>(null, `&vista=empujes-stock&marca=${tienda}&nc=${Date.now()}`, 'No se pudieron leer los envíos de stock.')
/** Pide el envío (lo corre la cola del motor en el minuto). `yaEsperaba` = había uno esperando y se sumó a ése. */
export const mandarStockATN = (tienda: TiendaErp) =>
  pedir<{ ok: true; id: number; yaEsperaba: boolean }>(post({ accion: 'mandar-stock', marca: tienda }), '', 'No se pudo pedir el envío de stock.')

/** «Chequeo de movimientos»: las reglas de los movimientos de stock (las nocturnas del motor), corridas en vivo para la base de la marca. */
export type EstadoReglaLibro = 'falla' | 'aviso' | 'omitida' | 'ok'
export type ReglaDelLibro = { id: string; titulo: string; estado: EstadoReglaLibro; total: number; ejemplos: Array<{ ref: string; detalle: string }>; porque: string | null }
export type ChequeoDelLibro = { marca: MarcaErp; revisadoEn: string; reglas: ReglaDelLibro[]; cuenta: Record<EstadoReglaLibro, number> }
export const leerChequeoDelLibro = (marca: MarcaErp) =>
  pedir<ChequeoDelLibro>(null, `&vista=reglas-libro&marca=${marca}&nc=${Date.now()}`, 'No se pudieron revisar los movimientos de stock.')

// ── Ventas › el modal «Cobros» de la fila (Bruno 2-dic; `cobrosDeVentaErp` / `cobrarPedidoErp` de `api/_erp-ventas.js`) ──
export type CobroDeVenta = { fecha: string; cuenta: string | null; monto: number; usuario: string | null }
export type PedidoACobrar = { numero: number; subtotal: number; descuento: number; envio: number; total: number; retira: boolean }
export type CobrosDeVenta = { cobros?: CobroDeVenta[]; pedido?: PedidoACobrar; cuentas?: Array<{ id: string; nombre: string; medio: string }> }
/** Lo que se le cobró DESPUÉS a una venta (pagos imputados) o, para un pedido sin pagar (`tn:<tienda>:<tn_id>`), sus montos y las cuentas. */
export const leerCobrosDeVenta = (marca: MarcaErp, id: string) =>
  pedir<CobrosDeVenta>(null, `&vista=cobros-venta&marca=${marca}&id=${encodeURIComponent(id)}&nc=${Date.now()}`, 'No se pudieron leer los cobros.')
/** Cobrar un pedido de TN sin pagar: la venta nace ahora, en la cuenta elegida; `sinEnvio` = retira en el local. */
export const cobrarPedidoTn = (marca: MarcaErp, b: { pedido: string; cuenta: string; sinEnvio: boolean; ref: string }) =>
  pedir<{ ok: true; ventaId: string; numero: number | null; total: number; yaExistia: boolean }>(post({ accion: 'cobrar-pedido', marca, ...b }), '', 'No se pudo cobrar el pedido.')

/** Ajustar el Local con el usuario y el PIN de quien lo hace (Bruno 2-dic; `ajustarLocalErp`). */
export const ajustarDesdeElLocal = (b: { linea: TiendaErp; motivo: string; detalle: string; renglones: Array<{ producto: string; talle: string; sku: string | null; barcode: string | null; cantidad: number }>; persona: string; pin: string }) =>
  pedir<{ ok: true; numero: number; id: string; pendiente: boolean; responsable: string }>(post({ accion: 'ajustar-local', deposito: 'local', fuente: 'mano', ...b }), '', 'No se pudo guardar el ajuste.')

// ── El cambio CON ENVÍO (Bruno 17-dic, Tablero 2557; `api/_erp-cambio-envio.js`) ──
type LineaCambioEnvio = { product_id: string; size_id: string; sku: string | null; nombre: string; cantidad: number; precio: number; linea_id?: string | null; /** Su renglón, y si es de más (Bruno 18-dic). */ n?: number; agregado?: boolean }
/** A dónde va, si retiró en el local. */
export type DestinoCambioEnvio = { calle: string; numero: string; piso?: string; depto?: string; cp: string; localidad: string; provincia: string }
export type CambioEnvio = {
  id: string; venta_id: string; estado: 'en_curso' | 'cancelado' | 'cerrado'; motivo: string; camino: 'novuelve' | 'inversa' | 'primero' | 'retira'; en_local_en?: string | null; /** null: se retira en el local. */ transporte: string | null
  envio: number | null; direccion: string | null; deposito: string; usuario: string; creado_en: string; cancelado_por: string | null; cancelado_en: string | null
  sale: LineaCambioEnvio[]; entra: LineaCambioEnvio[]; diferencia: number
  /** Sólo el REDESPACHO: su reclamo a terceros (sql/124), o null sin la tabla. */
  reclamo?: { id: string; a: string | null; codigo: string | null; monto: number; estado: 'pendiente' | 'presentado' | 'recuperado' | 'perdido'; usuario: string; creado_en: string; actualizado_en: string } | null
  /** La etiqueta, «Enviar a preparar» y la salida (motor sql/108). ⛔ vienen sin la migración. */
  seguimiento?: string | null; numero?: number | null; destino?: DestinoCambioEnvio | null; enviado_en?: string | null; preparado_en?: string | null; cerrado_en?: string | null
  /** Su plata (motor sql/107; `plataDelCambio`). ⛔ vienen de un servidor viejo. */
  forma?: FormaCambio | null; medio_pct?: number; plata?: PlataCambioEnvio; eventos?: EventoCambioEnvio[]
  /** Lo que vuelve, las precargas y los PDF (motor sql/121). ⛔ vienen sin la migración. */
  salio_en?: string | null; recibido_en?: string | null; recibido_deposito?: string | null; no_volvio_en?: string | null; vuelta_desde?: string | null
  seguimiento_vuelta?: string | null; etiqueta_url?: string | null; etiqueta_vuelta_url?: string | null; precarga?: string | null; precarga_vuelta?: string | null
  /** El saldo a favor de la clienta, si hay diferencia que cubrir. */
  saldoFavor?: number
  /** Por dónde se puede devolver la diferencia a favor (sólo «Pendiente de devolución»). */
  devolverPor?: Array<{ id: string; nombre: string }>
}
export type FormaCambio = 'Transferencia' | 'Mercado Pago'
export type EventoCambioEnvio = { id: string; que: string; en: string; monto: number | null; monto_envio: number | null; monto_diferencia: number | null; monto_lista: number | null; cobro_id: string | null; mp_pago_id: string | null; pago: { monto: number; cuando: string; origen: string } | null; encargada: string | null; nota: string | null; detalle: Record<string, unknown> | null; usuario: string }
export type PlataCambioEnvio = {
  pagado: { total: number; envio: number; diferencia: number }; devuelto: number
  diferencia: { lista: number; forma: FormaCambio | null; porcentaje: number; descuento: number; monto: number } | null
  /** Pagado con saldo a favor o gift card, y lo que todavía pueden cubrir: a precio de lista. */
  cubierto: number; por_cubrir: number
  falta_forma: boolean; transferencia: { envio: number; diferencia: number; monto: number }; mercado_pago: number
  favor: { lista: number; plata: number; medio_pct: number; estado: 'a_decidir' | 'pendiente_devolucion' | 'devuelta' | 'saldo' | 'desestimada' } | null
  a_devolver: number; pendiente_devolucion: number; forma_editable: boolean
  cobros: Array<{ id: string; que: 'cobro' | 'devolucion' | 'saldo'; en: string; monto: number; monto_envio: number; monto_diferencia: number; monto_lista: number | null; forma: FormaCambio | 'Saldo a favor' | 'Gift card' | null; mp_pago_id: string | null; comprobante: boolean; encargada: string | null }>
  descartados: string[]
}
export type ItemCambioEnvio = { variant_id: number; product_id: number; nombre: string; valores: string[]; sku: string | null; precio: number; erp: { product_id: number; size_id: number } | null; disponible: number }
export type DatosCambioEnvio = {
  venta: { id: string; numero: number; pedido: string; marca: string }; entregada: string | null; salio: string | null; vence: string | null
  /** Por qué ⛔ se puede (pasaron los 30 días, en camino…); null = se puede. */
  freno: string | null
  pideDireccion: boolean
  /** Un renglón por UNIDAD que todavía se puede cambiar. */
  productos: Array<{ linea_id: string; sku: string | null; precio: number; nombre: string; valores: string[]; variant_id: number | null }>
  catalogo: ItemCambioEnvio[]
}
export const leerCambioEnvio = (marca: MarcaErp, ventaId: string, fallaId?: string | null) => pedir<DatosCambioEnvio>(null, `&vista=cambio-envio&marca=${marca}&id=${ventaId}${fallaId ? `&falla=${fallaId}` : ''}`, 'No se pudo leer la venta.')
export const crearCambioEnvio = (c: {
  marca: MarcaErp; ventaId: string; motivo: string; camino: string; transporte: string; envio: number | null; destino?: DestinoCambioEnvio; ref: string; cambios: { lineaId: string; variantId: number }[]; agregados?: number[]; precarga?: string; precarga_vuelta?: string
  /** El «Enviar otro» de una falla (parte 6c). */
  fallaId?: string; bonifica?: boolean
}) => pedir<{ cambio: CambioEnvio }>({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ accion: 'cambio-envio-crear', ...c }) }, '', 'No se pudo cambiar el producto.')
export const cancelarCambioEnvio = (marca: MarcaErp, id: string) =>
  pedir<{ cambio: CambioEnvio }>({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ accion: 'cambio-envio-cancelar', marca, id }) }, '', 'No se pudo cancelar el cambio.')

// Su plata (parte 3; `api/_erp-cambio-envio-plata.js`). Cada guardado lleva su `ref` y devuelve el cambio como quedó.
export const leerPagosDeCambioEnvio = (marca: MarcaErp, c: { id: string; venta_id: string }, monto?: number) =>
  pedir<{ pagos: PagoParaElegir[]; posibles: PagoParaElegir[]; sinCuenta?: boolean }>(null, `&vista=cambio-envio-pagos&marca=${marca}&ventaId=${c.venta_id}&id=${c.id}${monto ? `&monto=${monto}` : ''}&nc=${Date.now()}`, 'No se pudieron leer los pagos.')
export type AccionCambioEnvio = { accion: 'envio'; envio: number; precarga?: string; precarga_vuelta?: string } | { accion: 'forma'; forma: FormaCambio } | { accion: 'descartar'; pago: string } | { accion: 'devolver' } | { accion: 'saldo' } | { accion: 'desestimar'; encargada: PinEncargada }
  | { accion: 'cobrar'; por: FormaCambio; forma?: FormaCambio; monto: number; saldo?: number; gift?: { codigo: string; monto: number }; pago?: string; encargada?: PinEncargada; nota?: string } | { accion: 'devuelta'; monto: number; cuenta?: string }
  | { accion: 'etiqueta'; transporte: string; seguimiento?: string; archivo?: string | null; seguimiento_vuelta?: string; archivo_vuelta?: string | null } | { accion: 'enviar'; seguimiento: string }
  | { accion: 'recibir'; deposito: string; estado: 'vender' | 'falla' } | { accion: 'no-volvio' } | { accion: 'agregar'; variantes: string[] } | { accion: 'sacar'; n: number }
export const accionCambioEnvio = (marca: MarcaErp, c: { id: string; venta_id: string }, ref: string, { accion, ...b }: AccionCambioEnvio) =>
  pedir<{ ok: true; ya_existia?: boolean; cambio: CambioEnvio; tarea?: { error: string } }>(post({ accion: `cambio-envio-${accion}`, marca, ventaId: c.venta_id, id: c.id, ref, ...b }), '', 'No se pudo guardar.')
/** Lo que tiene esa gift card, para mostrarlo antes de cobrar. ⛔ escribe. */
export const giftDeCambioEnvio = (marca: MarcaErp, c: { id: string; venta_id: string }, codigo: string) =>
  pedir<{ ok: true; saldo: number }>(post({ accion: 'cambio-envio-gift', marca, ventaId: c.venta_id, id: c.id, ref: `gift-${crypto.randomUUID()}`, codigo }), '', 'No se pudo leer la gift card.')

// ── «Cambiar producto» de un pedido de Tienda Nube (Bruno 13-dic; `api/_erp-cambio-tn.js`) ──
export type ItemCatalogoTN = {
  variant_id: number; product_id: number; nombre: string; valores: string[]; sku: string | null; precio: number
  erp: { product_id: number; size_id: number } | null; porUbicacion: Record<string, number>; disponible: number
}
export type ProductoPedidoTN = {
  linea_id: number; product_id: number; variant_id: number; sku: string | null; nombre: string | null; cantidad: number; precio: number
  erp: { product_id: number; size_id: number } | null; valores: string[]; nombreProducto: string | null; porUbicacion: Record<string, number>; disponible: number
}
export type PedidoTN = {
  tn_id: number; numero: number; status: string; pago: string | null; estado_envio: string | null; editable: boolean; retira: boolean
  subtotal: number; envio: number; total: number; promo: number
  medio: { monto: number; nombre: string | null; pct: number }
  cupon: { monto: number; codigo: string | null; tipo: string | null; valor: number | null }
  productos: ProductoPedidoTN[]
  /** Un pedido ya cambiado: la base de las reglas del cambio anterior; sin ella, `sinDesglose` (⛔ se puede cambiar). */
  baseReglas?: number; sinDesglose?: boolean; /** Ya salió algo sólo en Areben Gestión (devuelto en parte). */ sacadas?: boolean
}
export type DatosCambioTN = {
  pedido: PedidoTN; progresivo: { monto: number; texto: string | null }
  venta: { numero: number; estado: string; deposito: string } | null
  catalogo: ItemCatalogoTN[]; ubicaciones: { id: string; nombre: string }[]
}
export type ResultadoCambioTN = {
  ya?: boolean; pedido?: { numero: number; total: number }; aviso?: string | null
  correccion?: { numero: number; total_despues: number; diferencia: number } | null
  ajuste?: { numero: number; deposito: string } | null
  alertas?: { titulo?: string; quedan?: Record<string, number>; error?: string }[]
  cuentas?: { antes: number; ahora: number; dif: number; forma: string | null; bonificacion: number }
}
export const leerCambioTN = (p: { marca: MarcaErp; tienda: string; tnId: number; ventaId?: string | null }) =>
  pedir<DatosCambioTN>(null, `&vista=cambio-tn&marca=${p.marca}&tienda=${p.tienda}&tn_id=${p.tnId}${p.ventaId ? `&venta_id=${p.ventaId}` : ''}`, 'No se pudo leer el pedido.')
export const cotizarCambioTN = (marca: MarcaErp, tienda: string, lineas: { product_id: number; variant_id: number; cantidad: number; precio?: number }[]) =>
  pedir<{ progresivo: { monto: number; texto: string | null } }>(
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ accion: 'cotizar-cambio-tn', marca, tienda, lineas }) }, '', 'No se pudo calcular el progresivo.')
export const cambiarTN = (c: {
  marca: MarcaErp; tienda: string; tn_id: number; venta_id?: string | null; motivo: string; ref: string
  cambiar: { linea_id: number; cantidad: number }[]; agregar: { product_id: number; variant_id: number; cantidad: number }[]
  tildes: { prog?: boolean; cupon?: boolean; medio?: boolean }; bonificacion: number | null; forma: string | null; notificar: boolean
  /** Viene de un «Producto no encontrado»: eso se ajusta en el Depósito. */ no_encontrado?: boolean
}) => pedir<ResultadoCambioTN>({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ accion: 'cambiar-tn', ...c }) }, '', 'No se pudo cambiar el producto.')

// ── LA FALLA DE UNA CLIENTA, CON ENVÍO (Bruno 18/19/20-dic-2026, Tablero 2557 parte 6; `api/_erp-falla-envio.js`) ──
export type EntregaFalla = 'local' | 'santa_fe' | 'otra_provincia' | 'sin_provincia'
/** La oferta guardada al aceptar. Los costos (`costo`, `gana`, `cuesta`, `techo`) llegan sólo a Administración (`fallaSinCostos`). */
export type OfertaFalla = {
  pagado: number; lista?: number; unidades?: number; costo?: number; envio: number; envio_referencia?: number; gana?: number; sin_costo?: boolean
  local: { cuesta?: number } | null; cupon: { monto: number; cuesta?: number }; dinero: { primera: number; techo?: number } | null
  enviar?: { cuesta: number }; todo: { monto: number }
}
export type IncidenciaNoEncontrado = {
  id: string; pedido: number; estado: 'abierta' | 'cerrada'; creada_en: string; avisada_en: string | null
  /** `fuera`: ya no está en el pedido (cambiado o eliminado). `linea_id` es la variante (`producto_talle`). */
  productos: { linea_id: string; product_id: number; size_id: number; nombre: string; sku: string | null; cantidad: number; estado: 'falta' | 'encontrado' | 'fuera'; /** Lo que dice el sistema; null = ya se contó. */ en_deposito?: number | null }[]
  /** De dónde faltó (el Depósito de la marca). */ deposito?: string
  cierre: 'Encontrado' | 'Producto cambiado' | 'Producto eliminado' | 'Venta cancelada' | null; cerrada_en: string | null; cerrada_por: string | null
}
export const accionNoEncontrado = (accion: 'no-encontrado-encontrado' | 'no-encontrado-avisada', marca: MarcaErp, body: { ventaId: string; variante?: string }) =>
  pedir<{ incidencia: IncidenciaNoEncontrado | null }>(post({ accion, marca, ...body }), '', 'No se pudo guardar.')
export type FallaEnvio = {
  id: string; marca: string; venta_id: string; venta_numero: number; estado: 'revisar' | 'aceptada' | 'rechazada' | 'resuelta' | 'cancelada'; entrega: EntregaFalla
  uso: 'se_usa' | 'no_se_usa' | null; fotos: string[]; nota: string | null; motivo_rechazo: string | null
  respuesta: 'cupon' | 'dinero' | 'enviar' | 'todo' | 'local' | 'mal_preparado' | 'no_contesta' | null
  numeros: { regla?: { cupon: number; plata: number; costoLista: number; propuesta: boolean }; oferta: OfertaFalla | null; ofrecido?: { cupon: number; plata: number | null } | null; motivo?: { k: string; texto?: string } | null } | null
  detalle: { entregada?: string | null; vence?: string | null; envio?: number; envio_costo?: number; provincia?: string | null; cobro?: { total: number; comision: number; plataforma: number; sin_comision?: number } | null } | null
  usuario: string; creado_en: string; revisado_por: string | null; revisado_en: string | null; ofrecida_en?: string | null
  lineas: Array<{ n: number; linea_id: string; nombre: string; cantidad: number; pagado: number; lista?: number | null; costo: number | null }>
  eventos: Array<{ que: string; detalle: Record<string, unknown> | null; usuario: string; en: string }>
}
export type DatosFallaEnvio = {
  venta: { id: string; numero: number; pedido: string | null; marca: string }; entregada: string | null; vence: string | null; aviso: string | null; freno: string | null
  entrega: EntregaFalla; provincia?: string | null; productos: Array<{ linea_id: string; nombre: string; precio: number; quedan: number }>
}
export const leerFallaEnvio = (marca: MarcaErp, ventaId: string) => pedir<DatosFallaEnvio>(null, `&vista=falla-envio&marca=${marca}&id=${ventaId}`, 'No se pudo leer la venta.')
export const accionFallaEnvio = (accion: 'falla-registrar' | 'falla-foto' | 'falla-revisar' | 'falla-ofrecer' | 'falla-responder' | 'falla-cancelar' | 'falla-devolver', marca: MarcaErp, body: Record<string, unknown>) =>
  pedir<{ falla: FallaEnvio }>(post({ accion, marca, ...body }), '', 'No se pudo guardar.')

// ── LA DEVOLUCIÓN de una compra ya recibida (Bruno 21-dic-2026; `lib/erp/devolucion.core.js`, motor sql/127, `api/_erp-devolucion.js`). ──
export type OpcionDevolucion = { k: 'cupon' | 'vuelve' | 'queda'; t: string; recibe: string; deja: number; noVa?: boolean }
export type NumerosDevolucion = {
  /** `precio`: con cuánto se vendió, antes de cupón y forma de pago (de ahí sale el cupón). `sale`: alguno tenía precio promocional. */
  pagado: number; lista: number; precio?: number; costo: number | null; gana: number | null; sale: boolean; etiqueta: number; etiquetaMedida: boolean
  /** Los productos sin costo cargado: con alguno, ⛔ se calcula (ganancia, opciones ni si vuelve). */
  sinCosto: string[]
  cupon: { pct: number; monto: number; cuesta: number }; vuelve: boolean | null; por: string; ofrece: string[]; opciones: OpcionDevolucion[]
}
export type Devolucion = {
  id: string; marca: string; venta_id: string; venta_numero: number; venta_cuando?: string; pedido?: string | null; cliente?: string | null
  estado: 'solicitada' | 'propuesta' | 'etiqueta' | 'vuelve' | 'revisar' | 'pendiente' | 'devuelta' | 'cupon' | 'reenviar' | 'reenviada' | 'cancelada'
  lineas: Array<{ linea_id: string; nombre: string; cantidad: number; pagado: number; lista: number; costo: number | null; sale?: boolean }>
  numeros: NumerosDevolucion; nota: string | null; medio: string | null
  respuesta: 'cupon' | 'plata' | null
  /** Sin costo cargado, si vuelve lo dice Administración al cargar la respuesta. */
  vuelve?: boolean | null; via: 'correo' | 'andreani' | 'local' | null; seguimiento: string | null; etiqueta_costo: number | null
  /** Desde cuándo se espera el producto: a los 20 días sin llegar, se cancela sola. */
  etiqueta_en?: string | null
  /** «No la recibió» (Bruno 31-dic): vuelve el mismo paquete que salió; `numeros.pagado` es el total, con el envío. */
  no_recibida?: boolean
  recibido: { donde: 'local' | 'deposito'; deposito?: string; como: 'bien' | 'usado' | 'falla'; decision?: 'reenviar' | 'parte' | 'todo' | null; monto?: number | null; nota?: string | null; en?: string; por?: string; ajuste?: number
    /** «Reenviar sin devolver»: cómo salió (o que la retira en el local). */
    reenvio?: { via: 'correo' | 'andreani' | 'local'; codigo: string | null; costo: number | null; en?: string; por?: string } } | null
  cupon: { codigo: string; monto: number; vence: string | null } | null; devuelto: { tipo: 'completa' | 'parcial'; monto: number; forma: string; en: string } | null
  /** Lo ya recibido, producto por producto (sql/133). */
  recepciones?: Array<{ n: number; cantidad: number; estado: string }>
  usuario: string; creado_en: string; eventos: Array<{ que: string; detalle: Record<string, unknown> | null; usuario: string; en: string }>
}
export type DatosDevolucion = {
  venta: { id: string; numero: number; pedido: string | null; marca: string }; recibida: string | null; vence: string | null; freno: string | null; medio: string
  /** Tienda Nube ⛔ la da por entregada (o sin fecha): quien la carga confirma que la clienta ya la tiene y pone el día (Bruno 22-dic). `comprada`: desde cuándo se acepta. */
  confirmar?: boolean; comprada?: string
  /** Salió y ⛔ figura entregado: se puede elegir «No la recibió». Lo que se devuelve es el total, con el envío. */
  sinRecibir?: { via: 'correo' | 'andreani'; seguimiento: string | null; situacion: string | null; retira: boolean; productos: number; envio: number; total: number } | null
  envio: number; envioCosto: number; local: boolean; cobro: { total: number; comision: number; plataforma: number; sin_comision?: number } | null
  /** Por unidad; `quedan`: las unidades que se pueden devolver. El costo, sólo para los admins. */
  productos: Array<{ linea_id: string; nombre: string; pagado: number; lista: number; costo: number | null; sale?: boolean; quedan: number
    /** Las piezas del mismo conjunto (la bikini) llevan la misma `k`: se devuelven juntas. */
    conjunto?: { k: number; nombre: string } | null }>
  /** Las opciones para lo elegido (sin `lineas`, todo), calculadas en el servidor; sin costos para quien ⛔ es admin. */
  numeros: NumerosDevolucion | null
}
export const leerDevolucion = (marca: MarcaErp, ventaId: string, lineas?: string) =>
  pedir<DatosDevolucion>(null, `&vista=devolucion&marca=${marca}&id=${ventaId}${lineas ? `&lineas=${encodeURIComponent(lineas)}` : ''}`, 'No se pudo leer la venta.')
export const accionDevolucion = (accion: 'devolucion-crear' | 'devolucion-propuesta' | 'devolucion-responder' | 'devolucion-etiqueta' | 'devolucion-recibir' | 'devolucion-revisar' | 'devolucion-reenviar' | 'devolucion-devuelta' | 'devolucion-cancelar', marca: MarcaErp, body: Record<string, unknown>) =>
  pedir<{ devolucion: Devolucion }>(post({ accion, marca, ...body }), '', 'No se pudo guardar.')

// ── POSVENTA (Bruno 21-dic-2026; `api/_erp-posventa.js`, motor sql/123) ──
export type LecturaCorreo = {
  pieza: string | null; situacion: string; entregado: boolean; volvio: boolean
  historia: Array<{ fecha: string; planta: string; historia: string; estado: string }>
}
/** Dónde se abre una fila que viene de otra pantalla (parte 2): la ficha de la venta, Pedidos cancelados › A recibir o Reclamos. */
export type AbrirPosventa = { a: 'venta'; id: string; numero: number | null; cuando: string | null } | { a: 'a-recibir' } | { a: 'reclamos'; id?: number }
export type Incidencia = {
  id: string; marca: 'bdi' | 'zattia' | 'stunned'; tipo: string; envio: 'recibir' | 'despachado' | 'proveedor' | 'revisar'; estado: 'abierta' | 'cerrada'; cierre?: string | null
  venta_id?: string | null; pedido: string | null; cliente: string | null; proveedor: string | null; producto: string | null; motivo: string | null; nota: string | null
  responsable: string | null; transporte: 'correo' | 'andreani' | 'cadete' | 'otro' | null; codigo: string | null; sin_codigo: boolean
  correo: LecturaCorreo | null; correo_leido_en: string | null; ultimo_movimiento_en: string | null; usuario: string | null; creado_en: string; andreani: string | null
  /** Sólo en las filas de otras pantallas: de dónde vienen, su número allá, en qué están allá y dónde se abren. */
  origen?: 'reclamo' | 'cambio_envio' | 'falla_envio' | 'a_recibir' | 'reclamo_tercero' | 'devolucion' | 'no_encontrado' | 'cambio_producto'; ref?: string; etapa?: string; desde?: string; boton?: string | null; abrir?: AbrirPosventa
  /** A recibir: la venta y los depósitos, para la MISMA ventana de Stock (Bruno 21-dic: «lo mismo, pero centralizado»). */
  vuelta?: VentaARecibir; depositos?: string[]
  /** Los productos que se esperan en una cargada a mano (sql/133), y lo ya recibido. */
  lineas?: Array<{ n: number; linea_id: string; nombre: string; cantidad: number }>; recepciones?: Array<{ n: number; cantidad: number; estado: string }>
  /** Lo de otra pantalla que se puede recibir desde el panel. */
  recibir?: { origen: OrigenRecibir; id: string }
  /** La plata que falta devolver (falla o «Cambiar producto»). */
  monto?: number | null
  /** Sólo en «Cerradas»: cuándo terminó. */
  cerrado_en?: string | null
}
export const leerPosventa = (marca: MarcaErp, leer = false) =>
  pedir<{ incidencias: Incidencia[]; faltan?: string[] }>(null, `&vista=posventa&marca=${marca}${leer ? '&leer=1' : ''}&nc=${Date.now()}`, 'No se pudieron leer las incidencias.')
/** La pestaña «Cerradas» (Bruno 21-dic): lo que terminó, para el historial. */
export const leerPosventaCerradas = (marca: MarcaErp) =>
  pedir<{ cerradas: Incidencia[]; faltan?: string[] }>(null, `&vista=posventa&marca=${marca}&cerradas=1&nc=${Date.now()}`, 'No se pudieron leer las cerradas.')
/** Lo que dice el Correo de un código, al tipearlo (sólo lectura; null = no lo encuentra). */
export const leerCodigoCorreo = (marca: MarcaErp, codigo: string) =>
  pedir<{ lectura: LecturaCorreo | null }>(null, `&vista=posventa-correo&marca=${marca}&codigo=${encodeURIComponent(codigo)}&nc=${Date.now()}`, 'No se pudo consultar al Correo.')
/** RECIBIR ESCANEANDO (Bruno 23-dic, `api/_erp-posventa-recibir.js`): la ventana única de lo que vuelve. El redespacho es un `cambio`. */
export type OrigenRecibir = 'devolucion' | 'cambio' | 'incidencia'
export type CasoRecibir = {
  origen: OrigenRecibir; id: string; venta_id: string | null; titulo: string; motivo: string | null
  /** Es por una falla: alguno tiene que quedar «Con falla». `yaConFalla`: ya apareció en una recepción anterior. */
  conFalla: boolean; yaConFalla: boolean; pagado: number | null; donde: 'local' | null
  productos: Array<{ n: number; nombre: string; quedan: number; codigos: string[]; online: boolean }>
}
export type Recibido = { ok: true; devolucion?: Devolucion; cambio?: CambioEnvio; incidencia?: Incidencia }
export const leerRecibir = (marca: MarcaErp, origen: OrigenRecibir, id: string) =>
  pedir<CasoRecibir>(null, `&vista=posventa-recibir&marca=${marca}&origen=${origen}&id=${id}&nc=${Date.now()}`, 'No se pudieron leer los productos.')
export const recibirEscaneado = (marca: MarcaErp, body: Record<string, unknown>) =>
  pedir<Recibido>(post({ accion: 'posventa-recibir', marca, ...body }), '', 'No se pudo guardar.')
/** Los productos de un pedido, para «Productos a recibir». `venta: null` = ese pedido no está. */
export type ProductosDelPedido = { venta: { id: string; numero: number; marca: string; cliente: string | null } | null; productos: Array<{ linea_id: string; nombre: string; quedan: number }> }
export const leerProductosDelPedido = (marca: MarcaErp, linea: string, pedido: string) =>
  pedir<ProductosDelPedido>(null, `&vista=posventa-productos&marca=${marca}${linea ? `&linea=${linea}` : ''}&pedido=${encodeURIComponent(pedido)}`, 'No se pudieron leer los productos.')
export const accionPosventa = (accion: 'posventa-cargar' | 'posventa-codigo' | 'posventa-cerrar' | 'posventa-productos', marca: MarcaErp, body: Record<string, unknown>) =>
  pedir<{ ok: true; incidencia: Incidencia; correo?: 'leido' | 'no-encontrado' }>(post({ accion, marca, ...body }), '', 'No se pudo guardar.')
/** EL REDESPACHO (Bruno 21-dic, `lib/erp/redespacho.core.js`, `api/_erp-redespacho.js`): un cambio con envío motivo «Redespacho» traducido por `aRedespacho`. */
export type Redespacho = {
  id: string; marca: string; venta_id: string; estado: 'en_curso' | 'cerrado' | 'cancelado'
  motivo: 'no_retiro' | 'perdido'; retorno: 'vuelve' | 'no_vuelve'
  /** De dónde sale (`SALE_DE`): Zattia, el Local. */
  deposito: string
  transporte: string; envio: number | null; seguimiento: string | null
  /** El número de precarga que da el correo al cotizar (como el cambio con envío): sirve hasta la etiqueta. */
  precarga: string | null
  transporte_vuelta: string | null; seguimiento_vuelta: string | null
  enviado_en: string | null; preparado_en: string | null; salio_en: string | null
  recibido_en: string | null; recibido_deposito: string | null; recibido_estado: 'vender' | 'falla' | null; no_volvio_en: string | null
  /** Se inicia siempre, al guardar, y lo sigue Administración (Bruno 21-dic). `a`: a quién se reclama (lo elige Administración). */
  reclamo: { id: string; a: string | null; codigo: string | null; monto: number; estado: 'pendiente' | 'presentado' | 'recuperado' | 'perdido' } | null
  usuario: string; creado_en: string
  lineas: Array<{ n: number; linea_id: string; nombre: string; cantidad: number }>
  eventos: Array<{ que: string; detalle: Record<string, unknown> | null; usuario: string; en: string }>
}
export type DatosRedespacho = {
  venta: { id: string; numero: number; pedido: string | null; marca: string }
  /** Lo que se le mandó: el transporte y el código del envío original (el que vuelve, si vuelve). */
  envio: { transporte: string | null; seguimiento: string | null; estado: string | null }
  /** Lo que pagó la clienta (productos + envío): el monto propuesto del reclamo. */
  pagado: number
  /** De dónde sale (Zattia y Stunned, el Local). */
  deposito: string | null
  freno: string | null
  productos: Array<{ linea_id: string; nombre: string; valores: string[]; sku: string | null; cantidad: number; disponible: number }>
}
export const leerRedespacho = (marca: MarcaErp, ventaId: string) => pedir<DatosRedespacho>(null, `&vista=redespacho&marca=${marca}&id=${ventaId}`, 'No se pudo leer la venta.')
export type AccionRedespacho = 'redespacho-crear' | 'redespacho-etiqueta' | 'redespacho-preparar' | 'redespacho-recibir' | 'redespacho-no-volvio' | 'redespacho-reclamo' | 'redespacho-cancelar'
/** Lo propio (crear y el reclamo) va por `redespacho-*`; lo demás, por las acciones del cambio con envío. Devuelve el redespacho como quedó. */
const DEL_CAMBIO: Partial<Record<AccionRedespacho, string>> = {
  'redespacho-etiqueta': 'cambio-envio-etiqueta', 'redespacho-preparar': 'cambio-envio-enviar', 'redespacho-recibir': 'cambio-envio-recibir',
  'redespacho-no-volvio': 'cambio-envio-no-volvio', 'redespacho-cancelar': 'cambio-envio-cancelar',
}
export async function accionRedespacho(accion: AccionRedespacho, marca: MarcaErp, body: Record<string, unknown>) {
  const { aRedespacho } = await import('./redespacho.core.js')
  const r = await pedir<{ cambio: CambioEnvio }>(post({ accion: DEL_CAMBIO[accion] ?? accion, marca, ...body }), '', 'No se pudo guardar.')
  return { redespacho: aRedespacho(r.cambio) as Redespacho, cambio: r.cambio }
}

// ── El MAYORISTA de Stunned (Ventas › Mayorista, Bruno 28-dic): `api/_erp-mayorista.js`. Vive en la base de Zattia. ──
export type VarianteMayorista = { sizeId: number; talle: string | null; sku: string | null; barcode: string | null; local: number; deposito: number }
export type ProductoMayorista = { id: number; nombre: string; foto: string | null; /** Sin precio mayorista cargado ⇒ se ve y ⛔ se vende. */ precio: number | null; variantes: VarianteMayorista[] }
type CuentaMayorista = { id: string; nombre: string; medio: string } | null
export type CobroMayorista = { cuentas: { efectivo: CuentaMayorista; transferencia: CuentaMayorista }; rutas: RutaDeCobroLeida[]; cuentasReales: CuentaRealDeCobro[] }
export type CatalogoMayorista = { escribir: boolean; productos: ProductoMayorista[]; redondeo: { paso: number; modo: string } | null; cobro: CobroMayorista }
export type EtapaMayorista = 'pedido' | 'a_preparar' | 'en_preparacion' | 'preparado' | 'despachado' | 'anulado'
export type PedidoMayoristaLista = {
  id: string; numero: number; origen: string; recibido_en: string; total: number; unidades: number; etapa: EtapaMayorista; sinCliente: boolean
  cliente: string | null; pago: string | null; falta: number; cuenta: boolean; zona: string | null
}
export type ClienteMayorista = { id: string; nombre: string; telefono: string | null; cuenta: boolean }
export type LineaMayorista = { productId: number; sizeId: number; nombre: string; talle: string | null; cantidad: number; precio: number; saleDe: Array<{ deposito: string; cantidad: number }> }
export type FichaMayorista = {
  pedido: {
    id: string; numero: number; origen: string; recibido_en: string; etapa: EtapaMayorista; total: number; unidades: number; ventaId: string | null; prueba: boolean
    sinCliente: boolean; cliente: ClienteMayorista | null; quien: string | null; entrega: string | null; envio: number; descuento: number
    pago: string | null; falta: number; pagado: number; cuenta: boolean; zona: string | null; motivo: string | null
  }
  lineas: LineaMayorista[]
  pagos: Array<{ ref: string; fecha: string; cuenta: string | null; usuario: string | null; monto: number }>
  cobro: CobroMayorista
  facturacion: { entera?: unknown; partes?: number } | null
  /** Lo que todavía ⛔ está en el Depósito, donde se prepara: en el Local, en camino y sin stock. `null` = está todo. */
  delLocal?: { mandar: number; enCamino: number; falta: number } | null
}
/** Lo que se guarda de un pedido. `total` = el que se ve: si el servidor da otro (cambió un precio), contesta 409 `PRECIOS`. */
export type PedidoParaGuardar = { lineas: Array<{ productId: number; sizeId: number; cantidad: number }>; descuento: number; entrega: string; envio: number; total: number }
type PedidoGuardado = { ok: true; numero: number; avisos?: string[]; ficha: FichaMayorista }

const vistaMayorista = <T,>(vista: string, extra: string, fallo: string) => pedir<T>(null, `&vista=mayorista-${vista}&marca=zattia${extra}&nc=${Date.now()}`, fallo)
const accionMayorista = <T,>(accion: string, p: Record<string, unknown>, fallo: string) => pedir<T>(post({ accion: `mayorista-${accion}`, marca: 'zattia', ...p }), '', fallo)

export const leerCatalogoMayorista = () => vistaMayorista<CatalogoMayorista>('catalogo', '', 'No se pudieron leer los productos.')
export const leerPedidosMayorista = () => vistaMayorista<{ pedidos: PedidoMayoristaLista[]; tope: boolean }>('pedidos', '', 'No se pudieron leer los pedidos.')
export const leerPedidoMayorista = (id: string) => vistaMayorista<FichaMayorista>('pedido', `&id=${encodeURIComponent(id)}`, 'No se pudo leer el pedido.')
export const buscarClientesMayorista = (q: string) => vistaMayorista<{ clientes: ClienteMayorista[] }>('clientes', `&q=${encodeURIComponent(q)}`, 'No se pudieron buscar los clientes.')
/** `clave`: una por pedido en pantalla — el doble clic y el reintento ⛔ guardan dos. */
export const guardarPedidoMayorista = (p: PedidoParaGuardar & { clave: string; clienteId: string }) => accionMayorista<PedidoGuardado>('guardar', p, 'No se pudo guardar el pedido.')
export const cambiarPedidoMayorista = (p: PedidoParaGuardar & { pedidoId: string }) => accionMayorista<PedidoGuardado>('cambiar', p, 'No se pudieron guardar los cambios.')
export const clienteDePedidoMayorista = (p: { pedidoId: string; clienteId: string }) => accionMayorista<{ ok: true; ficha: FichaMayorista }>('cliente', p, 'No se pudo poner el cliente.')
export const crearClienteMayorista = (p: { nombre: string; telefono: string }) => accionMayorista<{ ok: true; cliente: ClienteMayorista }>('cliente-nuevo', p, 'No se pudo crear el cliente.')
export const pasoPedidoMayorista = (p: { pedidoId: string; paso: 'preparar' | 'preparado' | 'despachado' }) => accionMayorista<{ ok: true; ficha: FichaMayorista }>('paso', p, 'No se pudo mover el pedido.')
export const anularPedidoMayorista = (p: { pedidoId: string; motivo: string }) => accionMayorista<{ ok: true; ficha: FichaMayorista }>('anular', p, 'No se pudo anular el pedido.')
export const leerFiscalMayorista = (clienteId: string) =>
  vistaMayorista<{ prendido: false } | { prendido: true; fiscal: FiscalDelPanel }>('fiscal', `&cliente=${encodeURIComponent(clienteId)}`, 'No se pudo leer la ficha del cliente.')
export const facturarPedidoMayorista = (p: { pedidoId: string; incluirEnvio?: boolean; doc?: string; condicion?: string; razonSocial?: string; domicilio?: string }) =>
  accionMayorista<{ ok: true; yaEstaba: boolean; factura: FacturaDelPanel }>('facturar', p, 'No se pudo hacer la factura.')

/**
 * Cobrar un pedido mayorista de Stunned: la parte que debe va a ESE pedido; lo que sobra queda en la cuenta del cliente.
 * 🔴 Si la respuesta se pierde, el pago pudo haber entrado: antes de decir «no» se relee el pedido y se busca por su `ref`
 * (reintentar con otra clave lo cobraría dos veces).
 */
export async function cobrarPedidoMayorista(f: FichaMayorista, p: { monto: number; cuenta: string; cuentaReal?: string; ref: string }): Promise<FichaMayorista> {
  const { pedido } = f
  if (!pedido.cliente || !pedido.ventaId) throw new Error('Falta el cliente.')
  let fallo: unknown = null
  try {
    await pedir(post({
      accion: 'cobrar-cuenta', marca: 'zattia', linea: 'stunned', canal: 'mayorista', clienteId: pedido.cliente.id, monto: p.monto, cuenta: p.cuenta, ref: p.ref, prueba: pedido.prueba,
      ...(p.cuentaReal ? { cuentaReal: p.cuentaReal } : {}),
      ...(pedido.falta > 0 ? { imputar: [{ ventaId: pedido.ventaId, monto: Math.min(p.monto, pedido.falta) }] } : {}),
    }), '', 'No se pudo cargar el pago.')
  } catch (e) { fallo = e }
  let ficha: FichaMayorista | null = null
  try { ficha = await leerPedidoMayorista(pedido.id) } catch { /* se decide abajo */ }
  if (ficha?.pagos.some((x) => x.ref === `erp-cobro-cuenta:${p.ref}`)) return ficha
  if (!fallo) return ficha ?? f
  if (!ficha) throw new Error('No se pudo confirmar el pago. Abrí el pedido y mirá si está antes de volver a cargarlo.')
  throw fallo
}
