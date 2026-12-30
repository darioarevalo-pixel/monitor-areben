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
import { errorDeCompra, esDelProveedor, facturasPendientes, hoyEnArgentina, pesos, prepararCompra } from '@/lib/compras-flores/core'
import type { Compra, ProductoDeProveedor, ProductoMarcado, ProveedorDeCompra } from '@/lib/compras-flores/tipos'
import { pasarACompra, reglasDe, respuestasDe } from '@/lib/compra-sugerida/core'
import { armarLista, conCostos, conProductos, costoDe, paraLaCompra, planVacio, productosDe, type EnLista } from '@/lib/compra-sugerida/lista'
import type { PlanDeCompra, ProductoConRitmo, Respuesta } from '@/lib/compra-sugerida/tipos'
import { nuevoId } from '@/lib/prm/core'
import { DetalleDeCompra, Pendientes, Reclamar, Viaje } from './Compras'
import { Formulario } from './Formulario'
import { FichaDeProducto, FichaDeProveedor, ListaDeProveedores, NuevoProveedor } from './Proveedores'
import { ReglasDeProveedor } from './Reglas'
import { Repartir, TarjetaCurva } from './Repartir'
import { Sugerida, TarjetaSugerida, type Acciones } from './Sugerida'
import { useComprasFlores } from './useComprasFlores'
import './compras-flores.css'

type Solapa = 'viaje' | 'pendientes' | 'proveedores'
type Pantalla =
  | { v: 'elegir' | 'form' }
  | { v: 'nuevo-proveedor'; nombre: string }
  | { v: 'proveedor' | 'sugerida' | 'repartir' | 'reglas'; clave: string }
  | { v: 'producto'; clave: string; id: string }
  | { v: 'compra' | 'reclamar'; id: string }
/** `pasados`: los productos que vinieron de Compra sugerida. Si ahí se dejan de llevar, salen de la compra. */
type EnCurso = { f: Compra; editando: boolean; pasados?: string[] }
type Planes = Record<string, PlanDeCompra>

const EN_CURSO = 'compras-flores:en-curso'
const PLANES = 'compras-flores:planes'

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
  return persona ? <Seccion key={persona} persona={persona} admin={!!perfil?.admin} /> : null
}

function Seccion({ persona, admin }: { persona: string; admin: boolean }) {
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

  // ── Compra sugerida: lo que se va eligiendo queda en el celular, igual que la compra ──
  const [planes, setPlanes] = useState<Planes>({})
  const clavePlanes = `${PLANES}:${persona}`
  useEffect(() => {
    let vivo = true
    void almacenActivo().leer<Planes>(clavePlanes).then((x) => { if (vivo && x) setPlanes((y) => ({ ...x, ...y })) }, () => {})
    return () => { vivo = false }
  }, [clavePlanes])
  const planDe = (p: ProveedorDeCompra) => planes[p.clave] ?? planVacio()
  const cambiarPlan = (clave: string, x: Partial<PlanDeCompra>) => {
    const nuevos = { ...planes, [clave]: { ...(planes[clave] ?? planVacio()), ...x } }
    setPlanes(nuevos)
    void almacenActivo().guardar(clavePlanes, nuevos).catch(() => {})
  }
  const porId = useMemo(() => new Map(Object.values(d.ritmos ?? {}).flat().map((g) => [g.id, g])), [d.ritmos])
  const buscar = useCallback((id: string): ProductoConRitmo | undefined => porId.get(id), [porId])
  const reglas = (p: ProveedorDeCompra) => reglasDe(d.reglas, p.nombre)
  /** `null` si ese proveedor ⛔ tiene Compra sugerida. */
  const listaDe = (p: ProveedorDeCompra) => {
    const productos = productosDe(d.ritmos, reglas(p), p.nombre)
    // La compra que se está editando ⛔ cuenta como en camino: es la que se está armando.
    return productos && armarLista({ productos, reglas: reglas(p), plan: planDe(p), respuestas: d.respuestas, compras: d.compras.filter((c) => c.id !== enCurso?.f.id) })
  }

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
    if (marcados.has(x.id)) return sacar(x.id)
    const { f } = enCurso
    cambiarEnCurso({ ...enCurso, f: conProductos(f, [...f.productos, { id: x.id, nombre: x.nombre, foto: x.fotos?.[0] ?? null }]) })
  }

  /** Sale de la compra y también de Compra sugerida: si no, al volver de ahí entraría de nuevo. */
  function sacar(id: string) {
    if (!enCurso) return
    const { f } = enCurso
    cambiarEnCurso({ ...enCurso, f: conProductos(f, f.productos.filter((p) => p.id !== id)), pasados: enCurso.pasados?.filter((x) => x !== id) })
    const p = proveedorDe(f)
    const plan = p && planes[p.clave]
    if (p && plan?.llevar.includes(id)) cambiarPlan(p.clave, { llevar: plan.llevar.filter((x) => x !== id), cantidades: Object.fromEntries(Object.entries(plan.cantidades).filter(([k]) => k !== id)) })
  }

  /** Suma productos con cantidades a la compra del proveedor, o empieza una. El total los sigue, salvo que se haya escrito otro. */
  async function pasar(p: ProveedorDeCompra, elegidos: ProductoMarcado[], deSugerida: boolean) {
    const enLaCompra = enForm && enCurso && esDelProveedor(enCurso.f, p) ? enCurso : null
    if (!enLaCompra && enCurso && !(await confirmar({ titulo: `¿Descartar la compra sin guardar a ${enCurso.f.proveedor}?`, mensaje: 'Se empieza una nueva.', ok: 'Descartar', tono: 'danger' }))) return
    const base = enLaCompra ?? { f: nueva(p), editando: false }
    const { f } = base
    const productos = pasarACompra(f.productos, elegidos, deSugerida ? base.pasados : [])
    cambiarEnCurso({ ...base, f: conProductos(f, productos), pasados: deSugerida ? elegidos.map((x) => x.id) : base.pasados })
    if (enLaCompra) return volver(pila.length - 1 - pila.findIndex((x) => x.v === 'form'))
    ir({ v: 'form' })
  }

  async function responder(p: { nombre: string; erp_id: string | null; local_id: string | null }, g: { id: string; nombre: string }, respuesta: Respuesta, variantes: (string | null)[], compra?: string) {
    try {
      await d.responder(variantes.map((variante) => ({
        id: nuevoId('cr'), proveedor: p.nombre, proveedor_erp_id: p.erp_id, proveedor_local_id: p.local_id, producto_id: g.id, producto: g.nombre,
        variante, respuesta, fecha: hoyEnArgentina(), compra_id: compra ?? null, creado_en: new Date().toISOString(),
      })))
      toast.ok(respuesta === 'repone' ? `${g.nombre} se vuelve a sugerir` : `${g.nombre}: ${respuesta === 'sin_stock' ? 'Proveedor sin stock' : 'Discontinuado'}`)
    } catch { toast.error('No se pudo guardar en el celular. Liberá espacio y volvé a intentar.') }
  }

  const accionesDe = (p: ProveedorDeCompra): Acciones => {
    const plan = planDe(p)
    const sinCambios = (id: string) => Object.fromEntries(Object.entries(plan.cantidades).filter(([k]) => k !== id))
    const sinLlevar = (id: string) => plan.llevar.filter((x) => x !== id)
    return {
      // Cambiar una cantidad es elegirlo; dejar todo en cero, sacarlo.
      onCantidad: (g, variante, n) => {
        const cantidades = { ...g.cantidades, [variante]: Math.max(0, n) }
        const hay = Object.values(cantidades).some((x) => x > 0)
        cambiarPlan(p.clave, { cantidades: { ...plan.cantidades, [g.id]: cantidades }, llevar: hay ? [...sinLlevar(g.id), g.id] : sinLlevar(g.id) })
      },
      // «Llevar» siempre lo suma: con la cantidad cambiada ya estaba elegido, y tocarlo lo sacaba (Bruno, 26-dic). Para sacarlo, «Sacar».
      onLlevar: (g: EnLista) => cambiarPlan(p.clave, { llevar: [...sinLlevar(g.id), g.id], cantidades: { ...plan.cantidades, [g.id]: g.cantidades } }),
      onSacar: (g: EnLista) => cambiarPlan(p.clave, { llevar: sinLlevar(g.id), cantidades: sinCambios(g.id) }),
      onLargo: (g, largo) => cambiarPlan(p.clave, { largos: largo ? [...plan.largos.filter((x) => x !== g.id), g.id] : plan.largos.filter((x) => x !== g.id), cantidades: sinCambios(g.id) }),
      onContestar: (g, respuesta, variantes) => {
        // Lo que ⛔ se eligió a mano vuelve a seguir a la sugerencia.
        if (!g.llevar || respuesta === 'repone') cambiarPlan(p.clave, { cantidades: sinCambios(g.id), llevar: respuesta === 'repone' ? sinLlevar(g.id) : plan.llevar })
        void responder(p, g, respuesta, variantes)
      },
    }
  }

  /** Se eligió un proveedor: para una compra nueva, o para cambiar el de la que se está cargando. */
  function elegir(p: ProveedorDeCompra) {
    if (enForm && enCurso) {
      const mismo = esDelProveedor(enCurso.f, p)
      const f = mismo ? enCurso.f : conProductos(enCurso.f, [])
      cambiarEnCurso({ ...enCurso, f: { ...f, proveedor: p.nombre, proveedor_erp_id: p.erp_id, proveedor_local_id: p.local_id }, pasados: mismo ? enCurso.pasados : [] })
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
      const p = proveedorDe(c)
      if (p && planes[p.clave]) cambiarPlan(p.clave, { llevar: [], cantidades: {}, largos: [] })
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
    const suyos = new Map(proveedorDe(c)?.productos.map((x) => [x.id, x.costo]))
    cambiarEnCurso({ f: conCostos(c, (id) => buscar(id)?.costo ?? suyos.get(id)), editando: true })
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
          <Formulario f={enCurso.f} proveedor={p} error={error} guardando={guardando} onCambiar={(f) => cambiarEnCurso({ ...enCurso, f })} onMarcar={marcar} onSacar={sacar}
            onAbrirProducto={(x) => irAProducto(p, x)} onVerProductos={() => p && ir({ v: 'proveedor', clave: p.clave })}
            onCambiarProveedor={() => ir({ v: 'elegir' })} onSugerida={p && productosDe(d.ritmos, reglas(p), p.nombre) ? () => ir({ v: 'sugerida', clave: p.clave }) : undefined}
            onRepartir={p ? () => ir({ v: 'repartir', clave: p.clave }) : undefined} onGuardar={() => void guardarEnCurso()} />
        </>
      )
    }
    if (arriba.v === 'proveedor') {
      const p = porClave(arriba.clave)
      const cargando = !!p && enForm && !!enCurso && esDelProveedor(enCurso.f, p)
      const listaP = p && listaDe(p)
      if (p) {
        return (
          <>{cabecera(p.nombre)}
            <FichaDeProveedor p={p} compras={d.compras} sinSubir={d.sinSubir} marcados={cargando ? marcados : null} onMarcar={marcar} onProducto={(x) => irAProducto(p, x)} onCompra={(c) => ir({ v: 'compra', id: c.id })}>
              {listaP && <TarjetaSugerida lista={listaP} sinCantidad={reglas(p).cantidad === 'sin'} onAbrir={() => ir({ v: 'sugerida', clave: p.clave })} />}
              <TarjetaCurva proveedor={p.nombre} reglas={reglas(p)} onRepartir={() => ir({ v: 'repartir', clave: p.clave })}
                onReglas={admin && p.erp_id && d.ritmos ? () => ir({ v: 'reglas', clave: p.clave }) : undefined} />
            </FichaDeProveedor>
            {cargando ? pie(`Volver a la compra${marcados.size ? ` · ${marcados.size}` : ''}`, () => volver()) : !enForm && pie('+ Nueva compra', () => void empezar(p))}
          </>
        )
      }
    }
    if (arriba.v === 'sugerida') {
      const p = porClave(arriba.clave)
      const l = p && listaDe(p)
      if (p && l) {
        const llevar = paraLaCompra(l)
        const unidades = l.reduce((a, x) => a + (x.llevar ? x.elegidas : 0), 0)
        const costo = costoDe(llevar)
        const enLaCompra = enForm && !!enCurso && esDelProveedor(enCurso.f, p)
        return (
          <>{cabecera('Compra sugerida')}
            <Sugerida proveedor={p.nombre} reglas={reglas(p)} lista={l} plan={planDe(p)} onDias={(dias) => cambiarPlan(p.clave, { dias })} acciones={accionesDe(p)} />
            {reglas(p).cantidad !== 'sin' && (
              <div className="cf-pie">
                {llevar.length > 0 && <div className="cf-fila cf-num" style={{ marginBottom: 8 }}><span className="cf-crece">Para llevar: <b>{llevar.length}</b> {llevar.length === 1 ? 'producto' : 'productos'} · <b>{unidades}</b> u.</span>{costo > 0 && <b>{pesos(costo)}</b>}</div>}
                <Button variant="solid" tone="brand" fullWidth disabled={!llevar.length && !(enLaCompra && enCurso?.pasados?.length)} onClick={() => void pasar(p, llevar, true)}>{enLaCompra ? 'Volver a la compra' : '+ Nueva compra'}</Button>
              </div>
            )}
          </>
        )
      }
    }
    if (arriba.v === 'repartir') {
      const p = porClave(arriba.clave)
      if (p) return <>{cabecera('Repartir por variante')}<Repartir proveedor={p.nombre} reglas={reglas(p)} conCompra={enForm && !!enCurso && esDelProveedor(enCurso.f, p)} onPasar={(x) => void pasar(p, [x], false)} /></>
    }
    if (arriba.v === 'reglas') {
      const p = porClave(arriba.clave)
      const erp_id = p?.erp_id
      if (p && erp_id) {
        return (
          <>{cabecera('Reglas de compra')}
            <ReglasDeProveedor proveedor={p.nombre} iniciales={reglas(p)} onGuardar={async (r) => {
              await d.cambiarReglas({ erp_id, nombre: p.nombre }, r)
              toast.ok('Reglas guardadas')
              volver()
            }} />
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
            <DetalleDeCompra c={c} proveedor={p} sinSubir={d.sinSubir.get(c.id)} buscar={buscar}
              sinStock={(id, n) => { const g = buscar(id); return (g && (respuestasDe(g, d.respuestas)[n] as { fecha: string } | undefined)?.fecha) || null }}
              onSinStock={(id, nombre, n) => void responder({ nombre: c.proveedor, erp_id: c.proveedor_erp_id, local_id: c.proveedor_local_id }, { id, nombre }, 'sin_stock', [n], c.id)}
              onReclamar={() => ir({ v: 'reclamar', id: c.id })} onFactura={(f) => void cargarFactura(c, f)}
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
              {solapa === 'viaje' && <Viaje buscar={buscar} compras={d.compras} dia={dia} sinSubir={d.sinSubir} onDia={setDia} onAbrir={(c) => ir({ v: 'compra', id: c.id })} />}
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
