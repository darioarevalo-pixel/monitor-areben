/** Compras en Flores, del lado del navegador (`/api/datos?recurso=compras-flores`). */
import { apiFetch } from '@/lib/api-fetch'
import { subirBlob } from '@/lib/imagenes'
import { imagenesDe } from '@/lib/tn'
import { asegurarIndices } from '@/lib/tn-audit'
import type { DatosSugerida, Reglas, RespuestaNueva } from '@/lib/compra-sugerida/tipos'
import type { Compra, ProveedorDeCompra } from './tipos'

const API = '/api/datos?recurso=compras-flores'

/** El servidor contestó que no. `sinSenal: false` ⇒ reintentar solo ⛔ lo arregla: hay que decirlo. */
export class ErrorDeServidor extends Error {}

async function pedir<T>(marca: string, resto: string, init?: RequestInit): Promise<T> {
  const r = await apiFetch(`${API}&store=${encodeURIComponent(marca)}${resto}`, init)
  const d = await r.json().catch(() => null)
  if (!r.ok || !d?.ok) throw new ErrorDeServidor((d && d.error) || 'No se pudo: volvé a intentar.')
  return d as T
}

const escribir = <T,>(marca: string, action: string, datos: object) =>
  pedir<T>(marca, '', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, store: marca, ...datos }) })

export const leerCompras = async (marca: string) => (await pedir<{ compras: Compra[] }>(marca, `&action=compras&nc=${Date.now()}`)).compras

/** Los proveedores, con las fotos de Tienda Nube (hasta tres por producto). Sin Tienda Nube la lista sale igual. */
export async function leerProveedores(marca: 'zattia'): Promise<ProveedorDeCompra[]> {
  const [{ proveedores }, { fotos }] = await Promise.all([
    pedir<{ proveedores: ProveedorDeCompra[] }>(marca, `&action=proveedores&nc=${Date.now()}`),
    asegurarIndices(marca),
  ])
  return proveedores.map((p) => ({
    ...p,
    productos: p.productos.map((x) => ({ ...x, fotos: imagenesDe({ name: x.nombre, sku: x.sku }, fotos).slice(0, 3) })),
  }))
}

/** Compra sugerida, con la foto de Tienda Nube. */
export async function leerSugerida(marca: 'zattia'): Promise<DatosSugerida> {
  const [{ ritmos, respuestas, reglas }, { fotos }] = await Promise.all([
    pedir<DatosSugerida>(marca, `&action=sugerida&nc=${Date.now()}`),
    asegurarIndices(marca),
  ])
  const conFoto = Object.entries(ritmos).map(([p, l]) => [p, l.map((g) => ({ ...g, foto: imagenesDe({ name: g.nombre, sku: g.sku }, fotos)[0] ?? null }))] as const)
  return { ritmos: Object.fromEntries(conFoto), respuestas, reglas }
}

export const guardarRespuesta = (marca: string, respuesta: RespuestaNueva) => escribir<{ id: string }>(marca, 'respuesta.guardar', { respuesta })

export const guardarReglas = (marca: string, x: { id: string; proveedor_erp_id: string; proveedor: string; reglas: Reglas }) => escribir<{ id: string }>(marca, 'reglas.guardar', x)

const esLocal = (foto: string) => foto.startsWith('data:')

/**
 * Sube las fotos que siguen en el celular y después la compra. `alSubir` recibe la compra con cada foto ya reemplazada por su
 * dirección: si la señal se corta a la mitad, el próximo intento ⛔ vuelve a subir las que ya están.
 */
export async function subirCompra(compra: Compra, alSubir: (c: Compra) => Promise<void>): Promise<Compra> {
  let c = compra
  for (const campo of ['fotos', 'facturas', 'capturas'] as const) {
    for (let i = 0; i < c[campo].length; i++) {
      if (!esLocal(c[campo][i])) continue
      const url = await subirBlob(c[campo][i], 'compras')
      c = { ...c, [campo]: c[campo].map((f, j) => (j === i ? url : f)) }
      await alSubir(c)
    }
  }
  await escribir(c.marca, 'compra.guardar', { compra: c })
  return c
}

export const eliminarCompra = (marca: string, id: string) => escribir<{ id: string }>(marca, 'compra.eliminar', { id })

export const crearProveedor = (marca: string, proveedor: { id: string; nombre: string; whatsapp: string }) =>
  escribir<{ id: string; yaExistia?: boolean }>(marca, 'proveedor.crear', { proveedor })
