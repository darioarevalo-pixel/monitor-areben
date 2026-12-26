/** Las reglas de Compra sugerida, tipadas para la pantalla. Viven en `core.core.js` y `reglas.core.js`, que también usa el servidor. */
import type { Compra, ProductoMarcado } from '@/lib/compras-flores/tipos'
import * as nucleo from './core.core.js'
import * as reglas from './reglas.core.js'
import type { ProductoConRitmo, Reglas, ReglasGuardadas, RespuestaDeProveedor, Sugerido } from './tipos'

type Opciones = { camino?: Record<string, number>; respuestas?: Record<string, unknown>; largo?: boolean }

export const DIAS_A_CUBRIR: number[] = reglas.DIAS_A_CUBRIR
export const DIAS_POR_DEFECTO: number = reglas.DIAS_POR_DEFECTO
export const DIAS_SI_REPONE: number = reglas.DIAS_SI_REPONE
export const NO_SE_PIDE: string[] = reglas.NO_SE_PIDE
export const CURVA_GENERAL: Record<string, number> = reglas.CURVA_GENERAL
export const reglasDe = nucleo.reglasDe as unknown as (guardadas: ReglasGuardadas | null | undefined, proveedor: string) => Reglas
export const errorDeReglas: (r: Reglas) => string = nucleo.errorDeReglas
export const curvaDe: (r: Reglas) => Record<string, number> = nucleo.curvaDe
export const variantesDe = nucleo.variantesDe as unknown as (r: Reglas) => string[]
export const repartir = nucleo.repartir as unknown as (total: number, r: Reglas, hay: string[]) => Record<string, number>
export const sugerir = nucleo.sugerir as unknown as (g: ProductoConRitmo, r: Reglas, dias: number, o?: Opciones) => Sugerido
export const respuestasDe = nucleo.respuestasDe as unknown as (g: ProductoConRitmo, r: RespuestaDeProveedor[]) => Record<string, unknown>
export const enCaminoDe: (g: ProductoConRitmo, compras: Compra[], hoy: string) => Record<string, number> = nucleo.enCaminoDe
export const ingresoDe = nucleo.ingresoDe as unknown as (c: Compra, buscar: (id: string) => ProductoConRitmo | undefined, hoy: string) => { estado: 'camino' | 'faltan' | 'ingresada'; faltan: number } | null
export const pasarACompra: (productos: ProductoMarcado[], elegidos: ProductoMarcado[], pasados?: string[]) => ProductoMarcado[] = nucleo.pasarACompra
export const ingresadoDe = nucleo.ingresadoDe as unknown as (c: Compra, p: ProductoMarcado, g?: ProductoConRitmo) => Record<string, number> | null
