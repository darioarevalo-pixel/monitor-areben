export type Medio = 'Efectivo' | 'Transferencia' | 'Cheque'
export type Pago = { medio: Medio; monto: number }
export type ModoFactura = 'pesos' | 'porcentaje'
export type EstadoFactura = 'entregada' | 'pendiente' | 'sin'

/** Lo que se marcó como comprado, con su nombre y su foto de ese día: el producto puede salir del catálogo. */
export type ProductoMarcado = {
  id: string; nombre: string; foto: string | null
  /** Cuántas de cada variante: sólo si salió de Compra sugerida o de Repartir por variante. */
  cantidades?: Record<string, number>
  /** Un modelo que todavía ⛔ está en el ERP. */
  nuevo?: boolean
  /** El de un modelo nuevo, escrito en el celular. ⛔ Se guarda en el servidor. */
  costo?: number | null
}

export type Compra = {
  id: string
  marca: string
  proveedor: string
  proveedor_erp_id: string | null
  proveedor_local_id: string | null
  fecha: string
  total: number
  pagos: Pago[]
  factura_modo: ModoFactura
  /** `null` = todavía no se cargó; `0` = sin factura. */
  factura_valor: number | null
  factura_estado: EstadoFactura | null
  factura_para: string | null
  fotos: string[]
  facturas: string[]
  capturas: string[]
  productos: ProductoMarcado[]
}

export type VarianteVendida = { nombre: string; v7: number; v30: number; stock: number }

export type ProductoDeProveedor = {
  id: string
  nombre: string
  codigo: string | null
  sku: string | null
  v30: number
  stock: number
  /** Viaja sólo si la persona ve costos. */
  costo?: number | null
  variantes: VarianteVendida[]
  /** Las de Tienda Nube: las pone la pantalla. */
  fotos?: string[]
}

export type ProveedorDeCompra = {
  clave: string
  nombre: string
  erp_id: string | null
  local_id: string | null
  whatsapp: string | null
  v30: number
  stock: number
  productos: ProductoDeProveedor[]
}
