'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSesion } from '@/components/SesionProvider'
import { esAdmin, puedeSub } from '@/lib/permisos'
import { leerInventarioVivo } from '@/lib/inventario-vivo/cliente'
import { realMap } from '@/lib/inventario-vivo/core'
import { descargarXlsx } from '@/lib/excel'
import {
  abrirProducto,
  ANCHOS_AJUSTE,
  aoaAjuste,
  calcularAjuste,
  cargarContado,
  estadoDe,
  ordenarModelo,
  pendientesDeGrupo,
  separarYaAjustados,
  setCount,
  stockSistema,
  terminarProducto,
  terminarVarios,
  ultimoMs,
  volverSinTerminar,
  conParteErp,
  filasExcel,
  lineasDeParteErp,
  textoAjustesErp,
} from '@/lib/conteo-deposito/core'
import { guardarConteo, leerHistorial } from '@/lib/conteo-deposito/cliente'
import { fotosPorProducto } from '@/lib/conteo-deposito/fotos'
import { FotoConteo } from './Foto'
import { useTnImages } from '@/components/productos/useTnImages'
import type { AjustesErp, CdepProducto, CdepState, ConteoHistorial, Preview } from '@/lib/conteo-deposito/tipos'
import { useConteoDeposito } from './useConteoDeposito'
import { Estante } from './Estante'
import { ConteosEnviados, EnviarConteo } from './ConteosEnviados'
import { leerUbicacionesErp } from '@/lib/ubicaciones/erp-cliente'
import { depositoDeLoc } from '@/lib/erp/conteo-erp.core.js'
import { ordenarPosicion, posicionesPorProducto } from '@/lib/conteo-deposito/posicion'
import { cancelarConteo, enviarConteo, leerConteoPedidos, type ConteoPedido } from '@/lib/conteo-pedidos/cliente'
import { HeaderAcciones } from '@/components/layout/acciones'
import { InfoPopover } from '@/components/ui/InfoPopover'
import { AvisoErp, ChipEstado, HistorialConteos, InstructivoConteo, ResumenConteo, fechaLabel, stockLabel } from '@/components/conteos/comunes'
import {
  BuscarInput,
  Button,
  Chips,
  ConfirmDetalle,
  EmptyState,
  Esqueleto,
  FilterBar,
  Notice,
  TBody,
  THead,
  TableWrap,
  Td,
  Th,
  Tr,
  color,
  font,
  space,
  useConfirmar,
  useToast,
} from '@/components/ui'

type Vista = 'lista' | 'foco' | 'preview' | 'historial'
type ModoLista = 'estante' | 'nombre'
type Filtro = 'todos' | 'sin_previo' | 'sin_previo_stock' | 'contados' | 'en_progreso' | 'terminado'

/**
 * Conteo del Depósito Minorista.
 *
 * Se abre cada producto y se carga la cantidad física por variante; al aplicar, relee el
 * stock vivo de GN y genera el Excel de ajuste. La lógica vive en
 * `lib/conteo-deposito/core.ts` y no se toca.
 *
 * Rediseño jul-2026 (patrón Flujo operativo, mobile-first): las acciones de cada vista
 * van al header, los siete `confirm/alert` nativos pasan a diálogos del kit —incluido el
 * más importante, el que avisa que el Excel es de UNA marca y subirlo a la otra hace que
 * GN rechace los IDs—, y el chip de estado, el instructivo y el historial ahora son los
 * compartidos con los otros dos conteos (`components/conteos/comunes.tsx`), que estaban
 * copiados casi textual en los tres archivos.
 */
export function ConteoDeposito() {
  const { marca, perfil } = useSesion()
  const { confirmar, avisar } = useConfirmar()
  const toast = useToast()
  const usuario = perfil?.name || ''
  const puedeAplicar = esAdmin(perfil) || puedeSub(perfil, marca, 'conteo-deposito', 'aplicar')
  const cd = useConteoDeposito(marca)
  const { products, state, inicio, stockTime, lastCount } = cd
  // La foto de cada producto, del catálogo de Tienda Nube (reporte de Lorena #42386f50).
  // Stunned tiene su propia tienda y se cuenta en el depósito de Zattia: se mira también ahí.
  const tnPropia = useTnImages(marca)
  const tnHermana = useTnImages(marca === 'zattia' ? 'stunned' : marca)
  const fotos = useMemo(() => fotosPorProducto(products, marca, tnPropia, tnHermana), [products, marca, tnPropia, tnHermana])

  const [vista, setVista] = useState<Vista>('lista')
  const [focusPid, setFocusPid] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [orderAsc, setOrderAsc] = useState(true)
  // «Por estante» (ordenado por SKU) es solo de Zattia: sus SKUs dicen la categoría y el orden
  // del estante. BDI sigue con la lista por nombre.
  const esZattia = marca === 'zattia'
  const [modoLista, setModoLista] = useState<ModoLista>('estante')
  // «Por estante» › Con stock | Todos: vive acá para que siga al volver de un producto.
  const [verTodos, setVerTodos] = useState(false)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [aplicando, setAplicando] = useState(false)
  // El Excel de ESTE preview ya se bajó: no se vuelve a generar (reintentar sólo guarda).
  const [excelHecho, setExcelHecho] = useState(false)
  // El registro del historial falló: se muestra en rojo con «Reintentar» (antes se tragaba).
  const [errorGuardado, setErrorGuardado] = useState<string | null>(null)
  const [hist, setHist] = useState<{ cargando: boolean; conteos: ConteoHistorial[]; error: string | null }>({ cargando: false, conteos: [], error: null })

  // Conteos enviados (Darío 1-dic): lo que un admin eligió contar. «Contar» deja la lista con SOLO esos productos.
  const admin = esAdmin(perfil)
  const [pedidos, setPedidos] = useState<ConteoPedido[]>([])
  const [pedidoActivo, setPedidoActivo] = useState<number | null>(null)
  const [enviarAbierto, setEnviarAbierto] = useState(false)
  const recargarPedidos = useCallback(async () => {
    try {
      const ps = await leerConteoPedidos(marca)
      setPedidos(ps)
      setPedidoActivo((a) => (a != null && ps.some((p) => p.id === a) ? a : null))
    } catch {
      /* sin la tabla o sin red: el conteo sigue como siempre */
    }
  }, [marca])
  useEffect(() => {
    void (async () => {
      await recargarPedidos()
    })()
  }, [recargarPedidos])
  // La posición de cada producto en este depósito (Darío 1-dic), del ERP. Si ⛔ contesta, la lista sigue sin la columna.
  const [posiciones, setPosiciones] = useState<Record<string, string[]> | null>(null)
  useEffect(() => {
    let vivo = true
    void (async () => {
      try {
        const u = await leerUbicacionesErp(marca)
        if (vivo) setPosiciones(posicionesPorProducto(u.filas, depositoDeLoc(marca, 'deposito')))
      } catch {
        if (vivo) setPosiciones(null)
      }
    })()
    return () => {
      vivo = false
    }
  }, [marca])
  const pedido = pedidos.find((p) => p.id === pedidoActivo) || null
  // Un conteo enviado se recorre en el orden del estante: por posición, y sin posición al final.
  const productosVista = useMemo(() => {
    if (!pedido) return products
    const pids = new Set(pedido.productos.map((x) => String(x.pid)))
    const pos = (p: CdepProducto) => posiciones?.[String(p.pid)]?.[0] ?? null
    return products.filter((p) => pids.has(String(p.pid))).sort((a, b) => ordenarPosicion(pos(a), pos(b)) || a.name.localeCompare(b.name, 'es'))
  }, [products, pedido, posiciones])
  const onEnviar = async (productos: { pid: string; name: string }[], titulo: string) => {
    try {
      await enviarConteo(marca, productos, { titulo })
      toast.ok('Conteo enviado: ya les aparece en el Conteo de depósito.')
      await recargarPedidos()
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    }
  }
  const onDescartarPedido = async (p: ConteoPedido) => {
    const ok = await confirmar({ titulo: 'Descartar el conteo', tono: 'danger', ok: 'Descartar', mensaje: `«${p.titulo}» deja de aparecer en el depósito. Lo que ya se contó queda en el Historial.` })
    if (!ok) return
    try {
      await cancelarConteo(p.id)
      await recargarPedidos()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const prodDe = (pid: string) => products.find((p) => String(p.pid) === String(pid)) || null

  // ── Acciones ──
  const onOpen = (pid: string) => {
    const prod = prodDe(pid)
    if (!prod) return
    cd.aplicar(abrirProducto(state, prod))
    if (!inicio) cd.setInicio(Date.now())
    setFocusPid(pid)
    setVista('foco')
  }
  const onBack = (pid: string) => {
    cd.aplicar(volverSinTerminar(state, pid))
    setFocusPid(null)
    setVista('lista')
  }
  const onSet = (pid: string, vid: string, val: string) => cd.aplicar(setCount(state, pid, vid, val))
  const onSetEstante = (prod: CdepProducto, vid: string, val: string) => {
    cd.aplicar(cargarContado(state, prod, vid, val))
    if (!inicio) cd.setInicio(Date.now())
  }
  // Devuelve el primer talle en blanco (para llevar el foco ahí) o null si se terminó.
  const onTerminarGrupo = async (productos: CdepProducto[], grupo: string): Promise<string | null> => {
    const abiertos = productos.filter((p) => estadoDe(state, p.pid) !== 'terminado')
    if (!abiertos.length) {
      await avisar(`${grupo} ya está terminada.`)
      return null
    }
    const pend = pendientesDeGrupo(state, abiertos)
    if (pend.length) {
      await avisar({
        titulo: `Faltan talles en ${grupo}`,
        tono: 'warning',
        ok: 'Ir al primero',
        mensaje: (
          <>
            <p>
              {pend.length === 1 ? 'Queda 1 talle' : `Quedan ${pend.length} talles`} en blanco que el sistema dice que tienen stock. Si no está, anotá <b>0</b>.
            </p>
            <ul style={{ marginTop: space[2], paddingLeft: 18, fontSize: font.sm }}>
              {pend.slice(0, 15).map((x) => (
                <li key={x.vid}>
                  {x.producto} · <b>{x.talle}</b> — el sistema dice {x.sistema}
                </li>
              ))}
              {pend.length > 15 && <li>y {pend.length - 15} más</li>}
            </ul>
          </>
        ),
      })
      return pend[0].vid
    }
    cd.aplicar(terminarVarios(state, abiertos, Date.now()))
    if (!inicio) cd.setInicio(Date.now())
    toast.ok(`${grupo} terminada (${abiertos.length} ${abiertos.length === 1 ? 'producto' : 'productos'})`)
    return null
  }
  const onFinish = async (prod: CdepProducto) => {
    const st = state[prod.pid]
    const sinCargar = prod.variants.filter((v) => (st?.contado[v.vid] ?? null) == null).length
    if (sinCargar) {
      const ok = await confirmar({
        titulo: 'Hay variantes sin cargar',
        tono: 'warning',
        ok: 'Terminar igual',
        mensaje: `Quedan ${sinCargar} ${sinCargar === 1 ? 'variante' : 'variantes'} sin cargar. Al terminar se toman como 0, o sea faltante total contra el sistema.`,
      })
      if (!ok) return
    }
    cd.aplicar(terminarProducto(state, prod, Date.now()))
    setFocusPid(null)
    setVista('lista')
  }
  const onReset = async () => {
    const ok = await confirmar({
      titulo: 'Reiniciar el conteo',
      tono: 'danger',
      ok: 'Eliminar todo',
      mensaje: 'Se elimina todo lo cargado. Los ajustes ya aplicados quedan en el Historial.',
    })
    if (!ok) return
    cd.reset()
    setFocusPid(null)
    setVista('lista')
  }
  const onActualizarGN = async () => {
    const hayContado = Object.values(state).some((s) => Object.keys(s.contado).length)
    if (hayContado) {
      const ok = await confirmar({
        titulo: 'Actualizar stock',
        ok: 'Actualizar',
        mensaje: 'Lo que ya contaste se mantiene: la diferencia de cada producto queda congelada con el stock de ahora.',
      })
      if (!ok) return
    }
    await cd.traerStock(true)
    setVista('lista')
  }
  const onAplicar = async () => {
    const terminados = products.filter((p) => estadoDe(state, p.pid) === 'terminado')
    if (!terminados.length) {
      await avisar('No hay productos terminados para aplicar.')
      return
    }
    setAplicando(true)
    try {
      const d = await leerInventarioVivo(marca)
      const vivo = realMap(d.rows || [])
      // Las prendas de una línea que ya está en el ERP van ahí, ⛔ al Excel (erp-stunned §8.4): el vivo ya trae su libro.
      const pv = conParteErp(separarYaAjustados(calcularAjuste(terminados, state, vivo, d.store_name || 'Deposito Minorista', d.store || marca, stockTime)), vivo, crypto.randomUUID())
      setPreview(pv)
      setExcelHecho(false)
      setErrorGuardado(null)
      setVista('preview')
    } catch (e) {
      toast.error('No se pudo leer el stock de Areben Gestión: ' + (e as Error).message)
    } finally {
      setAplicando(false)
    }
  }

  const limpiarTerminados = () => {
    const next: CdepState = { ...state }
    products.forEach((p) => {
      if (estadoDe(state, p.pid) === 'terminado') delete next[p.pid]
    })
    cd.aplicar(next)
    if (!Object.values(next).some((s) => Object.keys(s.contado).length)) cd.setInicio(null)
  }

  /**
   * Guarda el registro en el historial. 🔴 Si falla NO se da por guardado (30-sep-2026: el
   * registro de Agustina se perdió en silencio y la pantalla decía «conteo guardado»): queda el
   * preview abierto con el error en rojo y «Reintentar», que guarda sin volver a bajar el Excel.
   */
  const guardarRegistro = async (pv: Preview) => {
    let erp: AjustesErp | undefined
    try {
      const r = await guardarConteo({ store: pv.store || marca, ubicacion: pv.ubicacion, usuario, fecha_inicio: inicio ? new Date(inicio).toISOString() : null, resumen: pv.resumen, detalle: pv.registro, ...(pv.erp ? { erp: { ref: pv.erp.ref, renglones: pv.erp.renglones } } : {}) })
      erp = r.erp
    } catch (e) {
      const msg = (e as Error).message
      setErrorGuardado(msg)
      toast.error('El conteo NO quedó guardado en el historial: ' + msg)
      return
    }
    setErrorGuardado(null)
    await cd.refrescarUltimos()
    void recargarPedidos()
    const excel = filasExcel(pv)
    const enErp = textoAjustesErp(erp)
    toast.ok(excel.length ? `Conteo guardado.${enErp} Subí el Excel (${excel.length} ${excel.length === 1 ? 'línea' : 'líneas'}) a GN → "Importar y Ajustar".` : pv.rows.length ? `Conteo guardado.${enErp}` : 'Conteo guardado en el historial (sin ajuste)')
    const limpiar = await confirmar({
      titulo: 'Conteo guardado',
      ok: 'Limpiar terminados',
      cancelar: 'Dejarlos',
      mensaje: '¿Limpiamos los productos terminados, para dejar la lista lista para el próximo conteo?',
    })
    if (limpiar) limpiarTerminados()
    setPreview(null)
    setExcelHecho(false)
    setVista('lista')
  }

  const onConfirmar = async () => {
    if (!preview || !preview.rows.length) return
    const marcaU = (preview.store || marca).toUpperCase()
    const excel = filasExcel(preview)
    // Todo es de líneas que ya están en el ERP: ⛔ hay Excel. Las diferencias se ajustan en el ERP al guardar.
    if (!excel.length) {
      const n = preview.erp?.renglones.length || 0
      const okErp = await confirmar({
        titulo: `Ajustar ${lineasDeParteErp(preview.erp)} en Areben Gestión`,
        tono: 'warning',
        ok: 'Ajustar y guardar',
        mensaje: `Se ajustan ${n} ${n === 1 ? 'variante' : 'variantes'} de ${lineasDeParteErp(preview.erp)} en Areben Gestión, en el acto: el stock pasa a lo contado.`,
      })
      if (okErp) await guardarRegistro(preview)
      return
    }
    const ok = await confirmar({
      titulo: 'Generar el Excel del ajuste',
      tono: 'warning',
      ok: `Generar el de ${marcaU}`,
      mensaje: (
        <>
          <p>
            Este Excel es de <b>{marcaU}</b>. Subilo <b>solo</b> al Gestión Nube de {marcaU}: si lo subís a la otra marca, GN rechaza los IDs
            (&quot;Inventario no encontrado&quot;).
          </p>
          <div style={{ marginTop: space[3] }}>
            <ConfirmDetalle label="Líneas a ajustar" valor={excel.length} />
            <ConfirmDetalle label="Ubicación" valor={preview.ubicacion || '—'} />
            {preview.erp && <ConfirmDetalle label={`De ${lineasDeParteErp(preview.erp)}, a Areben Gestión (sin Excel)`} valor={preview.erp.renglones.length} />}
          </div>
        </>
      ),
    })
    if (!ok) return
    try {
      const fecha = new Date().toISOString().slice(0, 10)
      await descargarXlsx(aoaAjuste(excel), {
        archivo: `ajuste_deposito_${preview.store || marca}_${fecha}.xlsx`,
        hoja: 'Worksheet',
        anchos: ANCHOS_AJUSTE,
      })
    } catch (e) {
      toast.error('Error al generar el Excel: ' + (e as Error).message)
      return
    }
    // 🔴 Si el historial falla, el Excel ya se generó igual: lo que ajusta stock es el archivo.
    setExcelHecho(true)
    await guardarRegistro(preview)
  }

  const onGuardarSinDif = async () => {
    if (!preview) return
    const productos = preview.resumen.productos || []
    if (!productos.length) {
      await avisar('No hay productos para guardar.')
      return
    }
    const marcaU = (preview.store || marca).toUpperCase()
    const ya = preview.yaAjustados?.length || 0
    const ok = await confirmar({
      titulo: 'Guardar el conteo sin ajuste',
      ok: `Guardar ${productos.length}`,
      mensaje: ya
        ? `Se registra el conteo de ${productos.length} ${productos.length === 1 ? 'producto' : 'productos'} de ${marcaU}. El stock ya es lo contado: no hay nada para ajustar.`
        : `Se registra el conteo de ${productos.length} ${productos.length === 1 ? 'producto' : 'productos'} de ${marcaU}. Coincidieron con el sistema: no hay nada para ajustar.`,
    })
    if (!ok) return
    await guardarRegistro(preview)
  }

  const onVolverPreview = async () => {
    if (excelHecho && errorGuardado) {
      const ok = await confirmar({
        titulo: 'El conteo no quedó guardado',
        tono: 'danger',
        ok: 'Salir igual',
        cancelar: 'Quedarme',
        mensaje: 'El Excel ya se generó, pero el conteo no está en el historial. Si salís, no queda registro de qué se contó. Probá «Reintentar» antes.',
      })
      if (!ok) return
    }
    setPreview(null)
    setExcelHecho(false)
    setErrorGuardado(null)
    setVista('lista')
  }

  const onHistorial = async () => {
    setVista('historial')
    setHist({ cargando: true, conteos: [], error: null })
    try {
      // Solo conteos de depósito: se filtran los de otras secciones (estándar del Local,
      // fundas de BDI) que comparten la tabla por `store` con su propio `modo`.
      const conteos = (await leerHistorial(marca)).filter((c) => {
        const modo = ((c.resumen || {}) as { modo?: string }).modo
        return !modo || modo === 'deposito'
      })
      setHist({ cargando: false, conteos, error: null })
    } catch (e) {
      setHist({ cargando: false, conteos: [], error: (e as Error).message })
    }
  }

  const solViendo = focusPid ? prodDe(focusPid) : null

  return (
    <>
      <HeaderAcciones>
        <InfoPopover titulo="Conteo de depósito">
          Conteo físico del depósito <b>producto por producto</b>: buscás el producto, cargás a mano cuánto
          hay de cada variante y lo terminás. No es por escaneo.
          <br /><br />
          Al aplicar, el ajuste se calcula con el stock <b>actual</b> de Areben Gestión más la diferencia que
          contaste, así que las ventas que pasaron durante el conteo no lo ensucian. Queda el historial de
          cada conteo aplicado.
          <br /><br />
          ⚠️ <b>El conteo en curso se guarda en este dispositivo.</b> El que aplique tiene que hacerlo en la
          misma compu o celular donde se contó.
        </InfoPopover>
        {vista === 'lista' && (
          <>
            <Button variant="ghost" tone="danger" onClick={() => void onReset()}>
              Reiniciar
            </Button>
            <Button variant="outline" onClick={() => void onHistorial()}>
              Historial
            </Button>
            {admin && products.length > 0 && (
              <Button variant="outline" onClick={() => setEnviarAbierto(true)}>
                Enviar a contar
              </Button>
            )}
            <Button variant="outline" onClick={() => void onActualizarGN()} loading={cd.cargando}>
              Actualizar stock
            </Button>
          </>
        )}
        {vista === 'foco' && solViendo && (
          <>
            <Button variant="outline" onClick={() => setOrderAsc((v) => !v)} title="Ordenar los modelos">
              {orderAsc ? 'Modelo ↓' : 'Modelo ↑'}
            </Button>
            <Button variant="outline" onClick={() => onBack(solViendo.pid)}>
              ← Volver
            </Button>
            <Button variant="solid" tone="brand" onClick={() => void onFinish(solViendo)}>
              ✓ Terminar producto
            </Button>
          </>
        )}
        {vista === 'preview' && preview && (
          <>
            <Button variant="outline" onClick={() => void onVolverPreview()}>
              ← Volver
            </Button>
            {errorGuardado ? (
              <Button variant="solid" tone="danger" onClick={() => void guardarRegistro(preview)}>
                Reintentar guardar
              </Button>
            ) : preview.rows.length && !excelHecho ? (
              <Button variant="solid" tone="brand" onClick={() => void onConfirmar()}>
                {filasExcel(preview).length ? 'Generar Excel y guardar' : 'Ajustar en Areben Gestión y guardar'}
              </Button>
            ) : (
              <Button variant="solid" tone="brand" onClick={() => void onGuardarSinDif()}>
                {preview.yaAjustados?.length ? 'Guardar solo en el historial' : 'Guardar el conteo igual'}
              </Button>
            )}
          </>
        )}
        {vista === 'historial' && (
          <Button variant="outline" onClick={() => setVista('lista')}>
            ← Volver al conteo
          </Button>
        )}
      </HeaderAcciones>

      {cd.cargando && !products.length ? (
        <>
          <Notice tone="neutral" icon="⏳" style={{ marginBottom: space[3] }}>
            Cargando el stock del Depósito desde Areben Gestión…
          </Notice>
          <Esqueleto forma="tabla" filas={8} />
        </>
      ) : cd.error ? (
        <Notice tone="danger" icon="⚠">
          <div style={{ display: 'flex', alignItems: 'center', gap: space[3], flexWrap: 'wrap' }}>
            <span>No pude cargar el stock en vivo: {cd.error}</span>
            <Button size="sm" variant="outline" tone="danger" onClick={() => void cd.traerStock()}>
              Reintentar
            </Button>
          </div>
        </Notice>
      ) : vista === 'historial' ? (
        <HistorialConteos hist={hist} titulo="Historial de conteos" conVivo />
      ) : vista === 'preview' && preview ? (
        <PreviewView preview={preview} errorGuardado={errorGuardado} excelHecho={excelHecho} />
      ) : vista === 'foco' && solViendo ? (
        <Foco prod={solViendo} foto={fotos[solViendo.pid]} st={state[solViendo.pid]} orderAsc={orderAsc} onSet={onSet} />
      ) : (
        <>
        <ConteosEnviados pedidos={pedidos} lastCount={lastCount} activo={pedidoActivo} admin={admin} onContar={(id) => { setPedidoActivo(id); setSearch(''); setFiltro('todos') }} onDescartar={(p) => void onDescartarPedido(p)} />
        <Lista
          products={productosVista}
          state={state}
          lastCount={lastCount}
          stockTime={stockTime}
          search={search}
          setSearch={setSearch}
          filtro={filtro}
          setFiltro={setFiltro}
          puedeAplicar={puedeAplicar}
          aplicando={aplicando}
          onOpen={onOpen}
          onAplicar={onAplicar}
          modoLista={esZattia && !pedido ? modoLista : 'nombre'}
          setModoLista={esZattia && !pedido ? setModoLista : null}
          verTodos={verTodos}
          setVerTodos={setVerTodos}
          onSetEstante={onSetEstante}
          onTerminarGrupo={onTerminarGrupo}
          posiciones={posiciones}
          fotos={fotos}
        />
        </>
      )}
      {admin && <EnviarConteo abierto={enviarAbierto} products={products} onCerrar={() => setEnviarAbierto(false)} onEnviar={onEnviar} />}
    </>
  )
}

// ── Vista LISTA ──
function Lista({
  products,
  state,
  lastCount,
  stockTime,
  search,
  setSearch,
  filtro,
  setFiltro,
  puedeAplicar,
  aplicando,
  onOpen,
  onAplicar,
  modoLista,
  setModoLista,
  verTodos,
  setVerTodos,
  onSetEstante,
  onTerminarGrupo,
  posiciones,
  fotos,
}: {
  products: CdepProducto[]
  state: CdepState
  lastCount: Record<string, number>
  stockTime: number | null
  search: string
  setSearch: (v: string) => void
  filtro: Filtro
  setFiltro: (f: Filtro) => void
  puedeAplicar: boolean
  aplicando: boolean
  onOpen: (pid: string) => void
  onAplicar: () => void
  modoLista: ModoLista
  /** null = sin selector (BDI: solo la lista por nombre). */
  setModoLista: ((m: ModoLista) => void) | null
  verTodos: boolean
  setVerTodos: (v: boolean) => void
  onSetEstante: (prod: CdepProducto, vid: string, val: string) => void
  onTerminarGrupo: (productos: CdepProducto[], grupo: string) => Promise<string | null>
  /** pid → posiciones en este depósito (del ERP); null = ⛔ se pudieron leer (sin columna). */
  posiciones: Record<string, string[]> | null
  fotos: Record<string, string | null>
}) {
  const [ordenarStock, setOrdenarStock] = useState(false)
  const term = products.filter((p) => estadoDe(state, p.pid) === 'terminado').length
  const prog = products.filter((p) => estadoDe(state, p.pid) === 'en_progreso').length
  const sinPrev = products.filter((p) => ultimoMs(state, lastCount, p.pid) === 0).length
  const sinPrevStock = products.filter((p) => ultimoMs(state, lastCount, p.pid) === 0 && stockSistema(p, state[p.pid]) > 0).length
  const conteados = products.length - sinPrev

  const pasa = (p: CdepProducto) => {
    if (filtro === 'sin_previo') return ultimoMs(state, lastCount, p.pid) === 0
    if (filtro === 'sin_previo_stock') return ultimoMs(state, lastCount, p.pid) === 0 && stockSistema(p, state[p.pid]) > 0
    if (filtro === 'contados') return ultimoMs(state, lastCount, p.pid) > 0
    if (filtro === 'en_progreso') return estadoDe(state, p.pid) === 'en_progreso'
    if (filtro === 'terminado') return estadoDe(state, p.pid) === 'terminado'
    return true
  }
  const q = search.trim().toLowerCase()
  const lista = useMemo(() => {
    const arr = products.filter((p) => (!q || p.name.toLowerCase().includes(q)) && pasa(p))
    if (ordenarStock) arr.sort((a, b) => stockSistema(a, state[a.pid]) - stockSistema(b, state[b.pid]))
    return arr
  }, [products, q, filtro, state, lastCount, ordenarStock]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!products.length) {
    return <EmptyState icon="📦" title="Sin productos en el depósito" hint='Tocá "Actualizar stock" para traerlo.' dashed />
  }

  return (
    <div>
      <InstructivoConteo
        pasoCarga={
          <>
            Abrí cada producto y cargá <b>lo contado</b> por variante.
          </>
        }
        queAplica="vuelve a leer el stock y muestra qué se va a ajustar"
      />

      {stockTime && (
        <Notice tone="warning" icon="📸" style={{ marginBottom: space[3] }}>
          <b>Stock actualizado: {stockLabel(stockTime)}</b> — <b>desde esa hora no despaches nada</b> hasta terminar el conteo. Si tocás &quot;Actualizar stock&quot;, esta hora cambia.
        </Notice>
      )}

      <ResumenConteo total={products.length} terminados={term} enProgreso={prog} />

      {puedeAplicar && term > 0 && (
        <Notice tone="success" icon="✔" style={{ marginBottom: space[3] }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: space[3], flexWrap: 'wrap' }}>
            <span>
              Tenés <b>{term}</b> {term === 1 ? 'producto terminado' : 'productos terminados'}. Al generar el ajuste se vuelve a leer el stock; cuando lo guardás, se corrige en Areben Gestión.
            </span>
            <Button size="sm" variant="solid" tone="success" onClick={onAplicar} loading={aplicando}>{aplicando ? 'Leyendo el stock…' : 'Generar el ajuste'}</Button>
          </div>
        </Notice>
      )}

      {setModoLista && (
        <div style={{ marginBottom: space[3] }}>
          <Chips<ModoLista>
            value={modoLista}
            onChange={setModoLista}
            opciones={[
              { key: 'estante', label: 'Por estante (SKU)', title: 'Una categoría por vez, en el orden del estante' },
              { key: 'nombre', label: 'Lista por nombre', title: 'Todos los productos, abriendo uno por uno' },
            ]}
          />
        </div>
      )}

      {modoLista === 'estante' ? (
        <Estante products={products} state={state} todos={verTodos} onTodos={setVerTodos} onSet={onSetEstante} onTerminarGrupo={onTerminarGrupo} onAbrir={onOpen} fotos={fotos} />
      ) : (
        <>
      <FilterBar>
        <BuscarInput value={search} onChange={setSearch} placeholder="Buscá un producto (ej: Cover Case)…" />
        <Chips<Filtro>
          value={filtro}
          onChange={setFiltro}
          opciones={[
            { key: 'todos', label: 'Todos', n: products.length },
            { key: 'sin_previo', label: 'Sin conteo previo', n: sinPrev },
            { key: 'sin_previo_stock', label: 'Falta contar (con stock)', n: sinPrevStock, title: 'Los que nunca se contaron y además tienen stock en el sistema' },
            { key: 'contados', label: 'Ya contados', n: conteados },
            { key: 'en_progreso', label: 'En progreso', n: prog },
            { key: 'terminado', label: 'Terminados', n: term },
          ]}
        />
        <Button
          size="sm"
          variant={ordenarStock ? 'soft' : 'ghost'}
          tone={ordenarStock ? 'brand' : 'neutral'}
          onClick={() => setOrdenarStock((v) => !v)}
 title="Ordena por stock del sistema, de menor a mayor: los de poco stock son rápidos de contar"
 >
 {ordenarStock ? '✓ Poco stock primero' : 'Ordenar por stock'}</Button>
      </FilterBar>

      {!lista.length ? (
        <EmptyState icon="🔍" title="No hay productos que coincidan" dashed />
      ) : (
        <>
          <TableWrap maxHeight={620}>
            <THead>
              <Tr>
                <Th>Producto</Th>
                {posiciones && <Th width={110}>Posición</Th>}
                <Th align="center" width={84}>
                  Variantes
                </Th>
                <Th align="center" width={84}>
                  Stock sist.
                </Th>
                <Th align="center" width={150}>
                  Estado
                </Th>
                <Th width={110} />
              </Tr>
            </THead>
            <TBody>
              {lista.slice(0, 400).map((p) => {
                const e = estadoDe(state, p.pid)
                const ult = ultimoMs(state, lastCount, p.pid)
                const stk = stockSistema(p, state[p.pid])
                return (
                  <Tr key={p.pid}>
                    <Td wrap strong>
                      <span style={{ display: 'flex', alignItems: 'center', gap: space[2] }}>
                        <FotoConteo src={fotos[p.pid]} nombre={p.name} />
                        {p.name}
                      </span>
                    </Td>
                    {posiciones && (
                      <Td wrap style={{ color: posiciones[String(p.pid)] ? color.ink : color.mut2, fontSize: font.sm }}>
                        {posiciones[String(p.pid)]?.join(' · ') || '—'}
                      </Td>
                    )}
                    <Td align="center" style={{ color: color.mut2 }}>
                      {p.variants.length}
                    </Td>
                    <Td align="center" style={{ fontWeight: 700, color: stk > 0 ? color.ink : color.mut2 }}>
                      {stk}
                    </Td>
                    <Td align="center" tall>
                      <ChipEstado e={e} />
                      <div style={{ fontSize: font.xs, color: ult ? color.mut : color.mut2, marginTop: 3 }}>{ult ? `Último: ${fechaLabel(ult)}` : 'Sin conteo previo'}</div>
                    </Td>
                    <Td align="right">
                      <Button size="sm" variant={e === 'sin_iniciar' ? 'solid' : 'outline'} tone="brand" onClick={() => onOpen(p.pid)}>
                        {e === 'terminado' ? 'Ver / editar' : e === 'en_progreso' ? 'Seguir' : 'Contar'}
                      </Button>
                    </Td>
                  </Tr>
                )
              })}
            </TBody>
          </TableWrap>
          {lista.length > 400 && (
            <p style={{ fontSize: font.sm, color: color.mut, marginTop: space[2] }}>
              Mostrando 400 de {lista.length}. Afiná la búsqueda.
            </p>
          )}
        </>
      )}
        </>
      )}
    </div>
  )
}

// ── Vista FOCO ──
function Foco({ prod, foto, st, orderAsc, onSet }: { prod: CdepProducto; foto: string | null | undefined; st: CdepState[string] | undefined; orderAsc: boolean; onSet: (pid: string, vid: string, val: string) => void }) {
  const vars = useMemo(() => {
    const v = prod.variants.slice().sort((a, b) => ordenarModelo(a.size, b.size))
    return orderAsc ? v : v.reverse()
  }, [prod, orderAsc])
  const contado = st?.contado || {}
  const snap = st?.snap || {}
  const sinCargar = vars.filter((v) => contado[v.vid] == null).length

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: space[3], marginBottom: space[2] }}>
        <FotoConteo src={foto} nombre={prod.name} ancho={88} />
        <h2 style={{ fontSize: font.lg, fontWeight: 700, color: color.ink }}>{prod.name}</h2>
      </div>
      <p style={{ fontSize: font.sm, color: color.mut, marginBottom: space[3] }}>
        Cargá la cantidad física de cada variante. Las que dejes en blanco cuentan como <b>0</b> al terminar.
        {sinCargar ? <b style={{ color: color.warningInk }}> {sinCargar} sin cargar.</b> : null}
      </p>

      <TableWrap>
        <THead>
          <Tr>
            <Th>Variante</Th>
            <Th align="center" width={80}>
              Sistema
            </Th>
            <Th align="center" width={96}>
              Físico
            </Th>
            <Th align="center" width={64}>
              Dif
            </Th>
          </Tr>
        </THead>
        <TBody>
          {vars.map((v) => {
            const sis = snap[v.vid] != null ? snap[v.vid] : v.esperado
            const con = contado[v.vid]
            const dif = con == null ? null : con - sis
            const difCol = dif == null ? color.mut2 : dif === 0 ? color.successInk : dif < 0 ? color.dangerInk : color.warningInk
            return (
              <Tr key={v.vid}>
                <Td strong>{v.size}</Td>
                <Td align="center" style={{ color: color.mut2 }}>
                  {sis}
                </Td>
                <Td align="center" tall>
                  <input
                    className="mo-input mo-input--num"
                    type="number"
                    min={0}
                    inputMode="numeric"
                    defaultValue={con != null ? con : ''}
                    placeholder="—"
                    aria-label={`Contado de ${v.size}`}
                    onChange={(e) => onSet(prod.pid, v.vid, e.target.value)}
                    style={{ width: 72, textAlign: 'center', padding: '0 6px', fontWeight: 700 }}
                  />
                </Td>
                <Td align="center" style={{ fontWeight: 700, color: difCol }}>
                  {dif == null ? '—' : (dif > 0 ? '+' : '') + dif}
                </Td>
              </Tr>
            )
          })}
        </TBody>
      </TableWrap>
    </div>
  )
}

// ── Vista PREVIEW ──
function PreviewView({ preview, errorGuardado, excelHecho }: { preview: Preview; errorGuardado: string | null; excelHecho: boolean }) {
  const { rows, resumen, missing } = preview
  const ya = preview.yaAjustados || []
  const marcaU = (preview.store || '').toUpperCase()
  // Sólo si quedara una línea sin pasar a Areben Gestión: hoy ⛔ hay ninguna (BDI, Zattia y Stunned ya pasaron).
  const hayExcel = filasExcel(preview).length > 0
  return (
    <div>
      <h2 style={{ fontSize: font.lg, fontWeight: 700, color: color.ink, marginBottom: space[3] }}>Revisión del ajuste</h2>

      <Notice tone="brand" icon="🏷️" style={{ marginBottom: space[3] }}>
        Ajuste de <b>{marcaU}</b> · <b>Depósito</b>.{' '}
        {hayExcel ? (
          <>
            El Excel se sube <b>solo</b> al GN de {marcaU}: no mezclar marcas.
          </>
        ) : rows.length ? (
          'Al guardar, el stock se corrige en Areben Gestión.'
        ) : null}
      </Notice>

      <p style={{ fontSize: font.base, color: color.ink2, marginBottom: space[3] }}>
        Se ajustan <b>{resumen.lineas}</b> {resumen.lineas === 1 ? 'variante' : 'variantes'}: <b style={{ color: color.warningInk }}>{resumen.mas}</b> con sobrante (+) y{' '}
        <b style={{ color: color.dangerInk }}>{resumen.menos}</b> con faltante (−) · <b>{resumen.unidades_ajustadas}</b> u. de diferencia. El resto no se toca.
      </p>

      <AvisoErp erp={preview.erp} unidad={['variante', 'variantes']} />

      {errorGuardado && (
        <Notice tone="danger" icon="⚠" style={{ marginBottom: space[3] }}>
          <b>El conteo NO quedó guardado en el historial</b> ({errorGuardado}).{' '}
          {excelHecho ? 'El Excel ya se generó: no lo vuelvas a generar. ' : ''}
          Tocá <b>«Reintentar guardar»</b> antes de salir; si sigue fallando, avisá antes de limpiar el conteo.
        </Notice>
      )}

      {ya.length > 0 && (
        <Notice tone="warning" icon="✋" style={{ marginBottom: space[3] }}>
          {ya.length === 1 ? 'Esta variante ya tiene' : `Estas ${ya.length} variantes ya tienen`} <b>lo que se contó</b>: el ajuste ya está hecho. <b>No se ajustan de nuevo</b>.
          <ul style={{ marginTop: space[1], paddingLeft: 18, fontSize: font.sm }}>
            {ya.slice(0, 15).map((r) => (
              <li key={String(r.inventory_id)}>
                {r.producto} · <b>{r.variante}</b> — contado {r.contado}, stock actual {r.vivo}
              </li>
            ))}
            {ya.length > 15 && <li>y {ya.length - 15} más</li>}
          </ul>
        </Notice>
      )}

      {missing.length > 0 && (
        <Notice tone="danger" icon="⚠" style={{ marginBottom: space[3] }}>
          {missing.length} {missing.length === 1 ? 'variante' : 'variantes'} con diferencia <b>NO se ajustan</b>: no se pudo confirmar su stock en vivo. <b>Revisalas a mano.</b> Son:{' '}
          {missing.slice(0, 5).map((m) => m.prod + ' · ' + m.size).join(' / ')}
          {missing.length > 5 ? '…' : ''}
        </Notice>
      )}

      {!rows.length ? (
        <Notice tone="success" icon="🎉">
          {ya.length
            ? 'No queda nada para ajustar: el stock ya es lo contado. Guardalo en el historial, así queda registrado qué se contó y cuándo.'
            : 'No hay diferencias para ajustar: lo contado coincide con el sistema. Guardalo igual, así queda registrada la fecha del conteo.'}
        </Notice>
      ) : (
        <>
          <TableWrap maxHeight="52vh">
            <THead>
              <Tr>
                <Th>Producto · Variante</Th>
                <Th align="center">Sistema</Th>
                <Th align="center">Contado</Th>
                <Th align="center">Dif</Th>
                <Th align="center">Stock actual</Th>
                <Th align="center">→ Nuevo</Th>
              </Tr>
            </THead>
            <TBody>
              {rows.map((r, i) => (
                <Tr key={i}>
                  <Td wrap>
                    {r.producto} · {r.variante}
                  </Td>
                  <Td align="center" style={{ color: color.mut2 }}>
                    {r.sistema != null ? r.sistema : '—'}
                  </Td>
                  <Td align="center">{r.contado != null ? r.contado : '—'}</Td>
                  <Td align="center" style={{ fontWeight: 700, color: r.dif < 0 ? color.dangerInk : color.warningInk }}>
                    {r.dif > 0 ? '+' : ''}
                    {r.dif}
                  </Td>
                  <Td align="center" style={{ color: color.mut }}>
                    {r.vivo}
                  </Td>
                  <Td align="center" style={{ fontWeight: 700, color: color.brand }}>
                    {r.nuevo}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </TableWrap>
          {hayExcel && <p style={{ fontSize: font.sm, color: color.mut, marginTop: space[2] }}>Después subí el Excel a GN → &quot;Importar y Ajustar&quot;.</p>}
        </>
      )}
    </div>
  )
}
