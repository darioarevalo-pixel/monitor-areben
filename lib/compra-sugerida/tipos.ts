export type Nivel = 'super' | 'ganador'
export type Respuesta = 'sin_stock' | 'discontinuado' | 'repone'
export type Lista = 'sin' | 'poco' | 'proveedor' | 'no'

export type VarianteConRitmo = {
  n: string; st: number; v7: number; v30: number; v90: number; tot: number; u: number
  /** Vendidas por semana normal. */
  r: number
  nivel: Nivel | null
  /** Se agotó en 7 días o menos desde que entró. */
  volo?: { unidades: number; dias: number }
}

/** Un producto con su ritmo, como lo arma el servidor (`armarRitmos`). */
export type ProductoConRitmo = {
  id: string; nombre: string; codigo: string | null; sku: string | null
  jean: boolean
  /** De dónde sale el ritmo: los últimos 30 días, toda la historia, o de cuando había. */
  base: '30' | 'historia' | 'agotado'
  evento: boolean; oferta: number; reciente: boolean; fuera: string | null
  v7: number; v30: number; v90: number; sem: number; gana: boolean; ganador: boolean
  lanzamiento: string | null; ultimaVenta: string | null
  reingreso: { dia: string; unidades: number; vendidas: number } | null
  ingresos: { dia: string; variantes: Record<string, number> }[]
  variantes: VarianteConRitmo[]
  /** Viaja sólo si la persona ve costos. */
  costo?: number | null
  /** Las de Tienda Nube: las pone la pantalla. */
  foto?: string | null
}

export type VarianteSugerida = VarianteConRitmo & {
  camino: number; dias: number; necesita: number
  /** Lo que se sugiere, y lo que se pediría si el proveedor tuviera. */
  pedir: number; falta: number
  respuesta: { respuesta: Respuesta; fecha: string } | null
  /** Todavía ⛔ tiene ventas para la curva. */
  nueva?: boolean
}

export type Sugerido = Omit<ProductoConRitmo, 'variantes'> & {
  variantes: VarianteSugerida[]
  st: number; motivo: string; unidades: number; falta: number; nivel: Nivel | null; lista: Lista
  opciones: { largo: boolean; dias: number; unidades: number }[] | null
}

export type RespuestaDeProveedor = {
  id: string; producto_id: string; variante: string | null; respuesta: Respuesta; fecha: string; compra_id?: string | null; creado_en?: string
}
/** Con lo que hace falta para guardarla. */
export type RespuestaNueva = RespuestaDeProveedor & { proveedor: string; proveedor_erp_id: string | null; proveedor_local_id: string | null; producto: string }

/** Las de un proveedor: se editan en su ficha. Qué es cada una, en `reglas.core.js`. */
export type Reglas = {
  cantidad: 'con' | 'sin' | 'no'
  reponeSiempre: boolean
  curva: Record<string, number> | null
  minimo: number
  nuevas: { nombre: string; minimo: number; modelo: string }[]
  noSePide: string[]
}
/** Las guardadas, por nombre de proveedor normalizado. */
export type ReglasGuardadas = Record<string, Reglas>

export type DatosSugerida = { reglas?: ReglasGuardadas; ritmos: Record<string, ProductoConRitmo[]>; respuestas: RespuestaDeProveedor[] }

/** Lo que se va eligiendo en la calle, por proveedor. Queda en el celular. */
export type PlanDeCompra = {
  dias: number
  /** Los que se llevan. */
  llevar: string[]
  /** Las cantidades que se cambiaron a mano. */
  cantidades: Record<string, Record<string, number>>
  /** Los súper ganadores con la segunda cantidad. */
  largos: string[]
}
