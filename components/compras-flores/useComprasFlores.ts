'use client'

/**
 * Los datos de Compras en Flores: lo del servidor, lo que está en el celular sin subir, y las dos cosas juntas.
 *
 * 🔑 Se arranca con la última copia guardada en el celular: adentro de una galería la lista de proveedores tiene que abrir
 * igual. La copia es por persona, porque lleva el costo sólo de quien lo ve.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { almacenActivo } from '@/lib/almacen'
import { crearProveedor, eliminarCompra, leerCompras, leerProveedores, subirCompra } from '@/lib/compras-flores/cliente'
import { conLoDelCelular, encolar, leerCola, sacarDeCola, vaciarCola, type EnCola, type ProveedorNuevo, type Subidores } from '@/lib/compras-flores/cola'
import type { Compra, ProveedorDeCompra } from '@/lib/compras-flores/tipos'
import { borrarDeBlob } from '@/lib/imagenes'

const MARCA = 'zattia' as const
const REINTENTO_MS = 30_000
type Copia = { compras: Compra[]; proveedores: ProveedorDeCompra[] }

/** `fetch` sin señal tira TypeError; cualquier otra cosa la contestó el servidor. */
const esRechazo = (e: unknown) => !(e instanceof TypeError)
const mensaje = (e: unknown) => (esRechazo(e) && e instanceof Error ? e.message : 'Sin señal.')

export function useComprasFlores(persona: string) {
  const [compras, setCompras] = useState<Compra[] | null>(null)
  const [proveedores, setProveedores] = useState<ProveedorDeCompra[] | null>(null)
  const [cola, setCola] = useState<EnCola[]>([])
  const [error, setError] = useState<string | null>(null)
  const clave = `compras-flores:copia:${persona}`
  const copia = useRef<Copia>({ compras: [], proveedores: [] })

  const anotar = useCallback((x: Partial<Copia>) => {
    copia.current = { ...copia.current, ...x }
    if (x.compras) setCompras(x.compras)
    if (x.proveedores) setProveedores(x.proveedores)
    // Es sólo una copia: si ⛔ entra en el celular, la pantalla sigue andando con lo del servidor.
    void almacenActivo().guardar(clave, copia.current).catch(() => {})
  }, [clave])

  const recargar = useCallback(async () => {
    const [c, p] = await Promise.allSettled([leerCompras(MARCA), leerProveedores(MARCA)])
    if (c.status === 'fulfilled') anotar({ compras: c.value })
    if (p.status === 'fulfilled') anotar({ proveedores: p.value })
    const falla = [c, p].find((x) => x.status === 'rejected')
    setError(falla ? mensaje(falla.reason) : null)
  }, [anotar])

  const subidores = useMemo<Subidores>(() => ({
    esRechazo,
    proveedor: (marca, p) => crearProveedor(marca, p),
    compra: async (c, alSubir) => {
      const subida = await subirCompra(c, alSubir)
      // Pasa a la lista antes de salir de la cola: así ⛔ desaparece un instante de la pantalla.
      anotar({ compras: [subida, ...copia.current.compras.filter((x) => x.id !== subida.id)] })
      return subida
    },
  }), [anotar])

  const subir = useCallback(async () => {
    const habiaProveedor = (await leerCola()).some((x) => x.tipo === 'proveedor')
    const n = await vaciarCola(subidores)
    setCola(await leerCola())
    if (n && habiaProveedor) await leerProveedores(MARCA).then((p) => anotar({ proveedores: p }), () => {})
    return n
  }, [subidores, anotar])

  useEffect(() => {
    let vivo = true
    void (async () => {
      const guardada = await almacenActivo().leer<Copia>(clave).catch(() => null)
      const pendiente = await leerCola().catch(() => [])
      if (!vivo) return
      if (guardada) {
        copia.current = guardada
        setCompras(guardada.compras)
        setProveedores(guardada.proveedores)
      }
      setCola(pendiente)
      await recargar()
      if (vivo) await subir()
    })()
    return () => { vivo = false }
  }, [clave, recargar, subir])

  const quedan = cola.length > 0
  useEffect(() => {
    const volver = () => { if (document.visibilityState === 'visible') void subir() }
    window.addEventListener('online', volver)
    document.addEventListener('visibilitychange', volver)
    const reloj = quedan ? setInterval(volver, REINTENTO_MS) : null
    return () => {
      window.removeEventListener('online', volver)
      document.removeEventListener('visibilitychange', volver)
      if (reloj) clearInterval(reloj)
    }
  }, [quedan, subir])

  /** Queda en el celular y empieza a subir. Tira si ⛔ entró en el celular. */
  const guardar = useCallback(async (c: Compra) => {
    await encolar({ tipo: 'compra', marca: MARCA, compra: c })
    setCola(await leerCola())
    void subir()
  }, [subir])

  const guardarProveedor = useCallback(async (p: ProveedorNuevo) => {
    await encolar({ tipo: 'proveedor', marca: MARCA, proveedor: p })
    setCola(await leerCola())
    void subir()
  }, [subir])

  const eliminar = useCallback(async (c: Compra) => {
    // Primero termina lo que se esté subiendo: si no, la compra volvería a aparecer.
    await vaciarCola(subidores)
    if (copia.current.compras.some((x) => x.id === c.id)) {
      try { await eliminarCompra(MARCA, c.id) } catch (e) { throw new Error(mensaje(e)) }
    }
    await sacarDeCola(c.id)
    anotar({ compras: copia.current.compras.filter((x) => x.id !== c.id) })
    setCola(await leerCola())
    for (const f of [...c.fotos, ...c.facturas, ...c.capturas]) void borrarDeBlob(f)
  }, [subidores, anotar])

  const todas = useMemo(() => conLoDelCelular(compras ?? [], cola, MARCA), [compras, cola])
  const lista = useMemo<ProveedorDeCompra[]>(() => {
    const ya = new Set((proveedores ?? []).map((p) => p.local_id))
    const nuevos = cola.flatMap((x) => (x.tipo === 'proveedor' && !ya.has(x.proveedor.id)
      ? [{ clave: `prm:${x.proveedor.id}`, nombre: x.proveedor.nombre, erp_id: null, local_id: x.proveedor.id, whatsapp: x.proveedor.whatsapp || null, v30: 0, stock: 0, productos: [] }] : []))
    return [...nuevos, ...(proveedores ?? [])]
  }, [proveedores, cola])
  /** Por compra sin subir: `''` si espera señal, o por qué la rechazó el servidor. */
  const sinSubir = useMemo(() => new Map(cola.flatMap((x) => (x.tipo === 'compra' ? [[x.compra.id, x.error ?? ''] as const] : []))), [cola])

  return { compras: todas, proveedores: lista, sinSubir, cargando: compras === null && !error, sinProveedores: proveedores === null, error, recargar, guardar, guardarProveedor, eliminar }
}

export type DatosDeFlores = ReturnType<typeof useComprasFlores>
