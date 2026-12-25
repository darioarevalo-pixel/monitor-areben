'use client'

/**
 * «Compras en Flores» (key `compras-flores`, área Compras, sólo Zattia). Lo que se compró en cada viaje, cuánto factura el
 * proveedor y las facturas pendientes, desde el celular y con la señal cortándose.
 *
 * ⛔ No es Recorridas (a quién ir a ver) ni Ingresos: los artículos y las unidades siguen entrando por Ingresos.
 * El diseño aprobado por Bruno el 25-dic-2026 y las reglas, en `docs/secciones/compras-flores.md`.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSesion } from '@/components/SesionProvider'
import { Button, Esqueleto, Notice, useConfirmar, useToast } from '@/components/ui'
import { almacenActivo } from '@/lib/almacen'
import { errorDeCompra, esDelProveedor, facturasPendientes, hoyEnArgentina, prepararCompra } from '@/lib/compras-flores/core'
import type { Compra, ProductoDeProveedor, ProveedorDeCompra } from '@/lib/compras-flores/tipos'
import { nuevoId } from '@/lib/prm/core'
import { DetalleDeCompra, Pendientes, Reclamar, Viaje } from './Compras'
import { Formulario } from './Formulario'
import { FichaDeProducto, FichaDeProveedor, ListaDeProveedores, NuevoProveedor } from './Proveedores'
import { useComprasFlores } from './useComprasFlores'
import './compras-flores.css'

type Solapa = 'viaje' | 'pendientes' | 'proveedores'
type Pantalla =
  | { v: 'elegir' | 'form' }
  | { v: 'nuevo-proveedor'; nombre: string }
  | { v: 'proveedor'; clave: string }
  | { v: 'producto'; clave: string; id: string }
  | { v: 'compra' | 'reclamar'; id: string }
type EnCurso = { f: Compra; editando: boolean }

const EN_CURSO = 'compras-flores:en-curso'

/** Lo que se desliza es el contenido del shell, ⛔ la página. */
const lista = () => document.querySelector('.shell-content')
const subirA = (y: number) => requestAnimationFrame(() => lista()?.scrollTo(0, y))

const nueva = (p: ProveedorDeCompra): Compra => ({
  id: nuevoId('cf'), marca: 'zattia', proveedor: p.nombre, proveedor_erp_id: p.erp_id, proveedor_local_id: p.local_id, fecha: hoyEnArgentina(),
  total: 0, pagos: [{ medio: 'Efectivo', monto: 0 }], factura_modo: 'porcentaje', factura_valor: null, factura_estado: null, factura_para: null,
  fotos: [], facturas: [], capturas: [], productos: [],
})

export function ComprasFlores() {
  const { perfil } = useSesion()
  const persona = perfil?.name ?? ''
  // Los datos van aparte por persona: al cambiar de sesión se arranca de cero.
  return persona ? <Seccion key={persona} persona={persona} /> : null
}

function Seccion({ persona }: { persona: string }) {
  const d = useComprasFlores(persona)
  const toast = useToast()
  const { confirmar } = useConfirmar()
  const [solapa, setSolapa] = useState<Solapa>('viaje')
  const [pila, setPila] = useState<Pantalla[]>([])
  const [dia, setDia] = useState(hoyEnArgentina)
  const [enCurso, setEnCurso] = useState<EnCurso | null>(null)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const arriba = pila[pila.length - 1]
  const enForm = pila.some((p) => p.v === 'form')

  // ── La compra en curso: si el celular cierra la pestaña a mitad de una carga, ⛔ se pierde lo escrito ──
  const claveEnCurso = `${EN_CURSO}:${persona}`
  useEffect(() => {
    let vivo = true
    void almacenActivo().leer<EnCurso>(claveEnCurso).then((b) => { if (vivo && b) setEnCurso((x) => x ?? b) }, () => {})
    return () => { vivo = false }
  }, [claveEnCurso])
  const cambiarEnCurso = useCallback((b: EnCurso | null) => {
    setEnCurso(b)
    void (b ? almacenActivo().guardar(claveEnCurso, b) : almacenActivo().borrar(claveEnCurso)).catch(() => {})
  }, [claveEnCurso])

  // ── Ir y volver ──
  // Cada pantalla es un paso en el historial del teléfono: su botón de volver la cierra, ⛔ sale de la sección. El paso
  // guarda cuántas pantallas hay abiertas (`cfN`) y dónde estaba la lista (`cfY`).
  const ir = (p: Pantalla) => {
    window.history.replaceState({ ...window.history.state, cfY: lista()?.scrollTop ?? 0 }, '')
    window.history.pushState({ ...window.history.state, cfN: pila.length + 1, cfY: 0 }, '')
    setPila((x) => [...x, p])
    setError('')
    subirA(0)
  }
  const volver = (cuantas = 1) => { if (cuantas) window.history.go(-cuantas) }
  /** Cambiar la de arriba por otra: ⛔ suma un paso para volver. */
  const reemplazar = (p: Pantalla) => { setPila((x) => [...x.slice(0, -1), p]); setError(''); subirA(0) }
  useEffect(() => {
    // Al recargar la página el paso viejo sigue en el historial y la pila arranca vacía.
    window.history.replaceState({ ...window.history.state, cfN: 0, cfY: 0 }, '')
    const alVolver = (e: PopStateEvent) => {
      setPila((x) => x.slice(0, Number(e.state?.cfN) || 0))
      setError('')
      subirA(Number(e.state?.cfY) || 0)
    }
    window.addEventListener('popstate', alVolver)
    return () => window.removeEventListener('popstate', alVolver)
  }, [])
  const cerrarTodo = () => volver(pila.length)

  const proveedorDe = (c: Compra) => d.proveedores.find((p) => esDelProveedor(c, p)) ?? null
  const porClave = (clave: string) => d.proveedores.find((p) => p.clave === clave) ?? null
  const marcados = useMemo(() => new Set(enCurso?.f.productos.map((p) => p.id)), [enCurso])
  const pendientes = facturasPendientes(d.compras)

  function marcar(x: ProductoDeProveedor) {
    if (!enCurso) return
    const { f } = enCurso
    const productos = marcados.has(x.id) ? f.productos.filter((p) => p.id !== x.id) : [...f.productos, { id: x.id, nombre: x.nombre, foto: x.fotos?.[0] ?? null }]
    cambiarEnCurso({ ...enCurso, f: { ...f, productos } })
  }

  /** Se eligió un proveedor: para una compra nueva, o para cambiar el de la que se está cargando. */
  function elegir(p: ProveedorDeCompra) {
    if (enForm && enCurso) {
      const mismo = esDelProveedor(enCurso.f, p)
      cambiarEnCurso({ ...enCurso, f: { ...enCurso.f, proveedor: p.nombre, proveedor_erp_id: p.erp_id, proveedor_local_id: p.local_id, productos: mismo ? enCurso.f.productos : [] } })
      // Hasta el formulario, que quedó abajo.
      return volver(pila.length - 1 - pila.findIndex((x) => x.v === 'form'))
    }
    cambiarEnCurso({ f: nueva(p), editando: false })
    reemplazar({ v: 'form' })
  }

  async function empezar(p?: ProveedorDeCompra) {
    if (enCurso && !(await confirmar({ titulo: `¿Descartar la compra sin guardar a ${enCurso.f.proveedor}?`, mensaje: 'Se empieza una nueva.', ok: 'Descartar', tono: 'danger' }))) return
    cambiarEnCurso(null)
    if (!p) return ir({ v: 'elegir' })
    cambiarEnCurso({ f: nueva(p), editando: false })
    ir({ v: 'form' })
  }

  async function guardarEnCurso() {
    if (!enCurso || guardando) return
    const motivo = errorDeCompra(enCurso.f)
    if (motivo) { setError(motivo); subirA(0); return }
    setGuardando(true)
    try {
      const c = prepararCompra(enCurso.f)
      await d.guardar(c)
      cambiarEnCurso(null)
      setDia(c.fecha)
      setSolapa('viaje')
      cerrarTodo()
      toast.ok(navigator.onLine ? 'Compra guardada' : 'Guardada en el celular')
    } catch {
      setError('No se pudo guardar en el celular. Liberá espacio y volvé a intentar.')
      subirA(0)
    } finally { setGuardando(false) }
  }

  async function cargarFactura(c: Compra, fotos: string[]) {
    try {
      await d.guardar(prepararCompra({ ...c, facturas: [...c.facturas, ...fotos], factura_estado: 'entregada' }))
      toast.ok('Factura cargada')
    } catch { toast.error('No se pudo guardar en el celular. Liberá espacio y volvé a intentar.') }
  }

  async function editar(c: Compra) {
    if (enCurso && enCurso.f.id !== c.id && !(await confirmar({ titulo: `¿Descartar la compra sin guardar a ${enCurso.f.proveedor}?`, mensaje: `Se abre la de ${c.proveedor}.`, ok: 'Descartar', tono: 'danger' }))) return
    cambiarEnCurso({ f: c, editando: true })
    ir({ v: 'form' })
  }

  async function eliminar(c: Compra) {
    if (!(await confirmar({ titulo: `¿Eliminar la compra a ${c.proveedor}?`, mensaje: 'Se eliminan también sus fotos y su factura.', ok: 'Eliminar', tono: 'danger' }))) return
    try {
      await d.eliminar(c)
      cerrarTodo()
      toast.ok('Compra eliminada')
    } catch (e) { toast.error(`No se pudo eliminar la compra. ${e instanceof Error ? e.message : ''}`) }
  }

  const cabecera = (titulo: string) => <div className="cf-cab"><button type="button" className="cf-volver" style={{ height: 44 }} aria-label="Volver" onClick={() => volver()}>‹</button><h1>{titulo}</h1></div>
  const pie = (texto: string, hacer: () => void) => <div className="cf-pie"><Button variant="solid" tone="brand" fullWidth onClick={hacer}>{texto}</Button></div>
  const irAProducto = (p: ProveedorDeCompra | null, x: ProductoDeProveedor) => { if (p) ir({ v: 'producto', clave: p.clave, id: x.id }) }

  function pantalla(): React.ReactNode {
    if (!arriba) return null
    if (arriba.v === 'elegir') {
      return <>{cabecera('Proveedor')}<ListaDeProveedores proveedores={d.proveedores} compras={d.compras} sinDatos={d.sinProveedores && !d.error} onElegir={elegir} onNuevo={(nombre) => ir({ v: 'nuevo-proveedor', nombre })} /></>
    }
    if (arriba.v === 'nuevo-proveedor') {
      return (
        <>{cabecera('Nuevo proveedor')}
          <NuevoProveedor inicial={arriba.nombre} proveedores={d.proveedores} onGuardar={async ({ nombre, whatsapp }) => {
            const id = nuevoId('pl')
            await d.guardarProveedor({ id, nombre, whatsapp })
            toast.ok('Proveedor guardado')
            const p: ProveedorDeCompra = { clave: `prm:${id}`, nombre, erp_id: null, local_id: id, whatsapp: whatsapp || null, v30: 0, stock: 0, productos: [] }
            if (pila.some((x) => x.v === 'elegir')) elegir(p)
            else reemplazar({ v: 'proveedor', clave: p.clave })
          }} />
        </>
      )
    }
    if (arriba.v === 'form' && enCurso) {
      const p = proveedorDe(enCurso.f)
      return (
        <>{cabecera(enCurso.editando ? 'Editar compra' : 'Nueva compra')}
          <Formulario f={enCurso.f} proveedor={p} error={error} guardando={guardando} onCambiar={(f) => cambiarEnCurso({ ...enCurso, f })} onMarcar={marcar}
            onAbrirProducto={(x) => irAProducto(p, x)} onVerProductos={() => p && ir({ v: 'proveedor', clave: p.clave })}
            onCambiarProveedor={() => ir({ v: 'elegir' })} onGuardar={() => void guardarEnCurso()} />
        </>
      )
    }
    if (arriba.v === 'proveedor') {
      const p = porClave(arriba.clave)
      const cargando = !!p && enForm && !!enCurso && esDelProveedor(enCurso.f, p)
      if (p) {
        return (
          <>{cabecera(p.nombre)}
            <FichaDeProveedor p={p} compras={d.compras} sinSubir={d.sinSubir} marcados={cargando ? marcados : null} onMarcar={marcar} onProducto={(x) => irAProducto(p, x)} onCompra={(c) => ir({ v: 'compra', id: c.id })} />
            {cargando ? pie(`Volver a la compra${marcados.size ? ` · ${marcados.size}` : ''}`, () => volver()) : !enForm && pie('+ Nueva compra', () => void empezar(p))}
          </>
        )
      }
    }
    if (arriba.v === 'producto') {
      const p = porClave(arriba.clave)
      const x = p?.productos.find((y) => y.id === arriba.id)
      if (p && x) return <>{cabecera(x.nombre)}<FichaDeProducto x={x} proveedor={p.nombre} /></>
    }
    if (arriba.v === 'compra' || arriba.v === 'reclamar') {
      const c = d.compras.find((x) => x.id === arriba.id)
      const p = c ? proveedorDe(c) : null
      if (c && arriba.v === 'reclamar') return <>{cabecera('Reclamar factura')}<Reclamar c={c} whatsapp={p?.whatsapp ?? null} /></>
      if (c) {
        return (
          <>{cabecera(c.proveedor)}
            <DetalleDeCompra c={c} proveedor={p} sinSubir={d.sinSubir.get(c.id)} onReclamar={() => ir({ v: 'reclamar', id: c.id })} onFactura={(f) => void cargarFactura(c, f)}
              onEditar={() => void editar(c)} onEliminar={() => void eliminar(c)} onProducto={(x) => irAProducto(p, x)} />
          </>
        )
      }
    }
    // Lo que se estaba mirando ya ⛔ está (se eliminó desde otro lado).
    return <>{cabecera('Compras en Flores')}<div className="mo-card cf-mut">Sin datos.</div></>
  }

  return (
    <div className="cf">
      {arriba ? pantalla() : (
        <>
          <div className="cf-solapas" role="group" aria-label="Compras en Flores">
            {([['viaje', 'Viaje'], ['pendientes', `Facturas pendientes${pendientes.length ? ` ${pendientes.length}` : ''}`], ['proveedores', 'Proveedores']] as const).map(([k, t]) => (
              <button key={k} type="button" className="cf-solapa" style={{ height: 46 }} aria-current={solapa === k} onClick={() => { setSolapa(k); subirA(0) }}>{t}</button>
            ))}
          </div>
          {d.error && <Notice tone="warning">{d.error} <Button variant="ghost" onClick={() => void d.recargar()}>Actualizar</Button></Notice>}
          {enCurso && (
            <Notice tone="brand">Compra a {enCurso.f.proveedor} sin guardar. <Button variant="ghost" onClick={() => ir({ v: 'form' })}>Seguir</Button></Notice>
          )}
          {d.cargando ? <Esqueleto /> : (
            <>
              {solapa === 'viaje' && <Viaje compras={d.compras} dia={dia} sinSubir={d.sinSubir} onDia={setDia} onAbrir={(c) => ir({ v: 'compra', id: c.id })} />}
              {solapa === 'pendientes' && <Pendientes compras={d.compras} onReclamar={(c) => ir({ v: 'reclamar', id: c.id })} onFactura={(c, f) => void cargarFactura(c, f)} onAbrir={(c) => ir({ v: 'compra', id: c.id })} />}
              {solapa === 'proveedores' && <ListaDeProveedores proveedores={d.proveedores} compras={d.compras} sinDatos={d.sinProveedores && !d.error} onElegir={(p) => ir({ v: 'proveedor', clave: p.clave })} onNuevo={(nombre) => ir({ v: 'nuevo-proveedor', nombre })} />}
            </>
          )}
          {pie('+ Nueva compra', () => void empezar())}
        </>
      )}
    </div>
  )
}
