'use client'

/**
 * Post-venta por roles. Un mismo motor con dos modos (como SolicitudesInner + preset):
 *  - **modo 'local'** (sección `postventa-local`, grupo Local): el local RECIBE el producto del cliente
 *    y CARGA la falla (elige el artículo de GN, pone el motivo). Ve las fallas, sin acciones de motor.
 *  - **modo 'admin'** (sección `postventa`, grupo Administración): el motor — recibir (mover ubicación
 *    a depósito), CONFIRMAR (genera la venta en GN que descuenta la unidad) y estados; totales
 *    valorizados; etiqueta con código de barras. Cambios (pestaña propia). Devoluciones/Canjes: stub.
 *
 * Marca-scoped por useSesion().marca (bdi | zattia). La confirmación toca stock REAL de GN.
 * Presentación sobre el kit `components/ui` (design-system); la lógica no cambió.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSesion } from '@/components/SesionProvider'
import { credencialConPrompt } from '@/lib/sesion'
import { BuscarArticuloGN, type ArticuloGN } from '@/components/ui/BuscarArticuloGN'
import {
  Button, SectionCard, Card, StatusPill, Field, Input, Select, NumberField, Toolbar, Tabs, EmptyState, KpiCard,
  TableWrap, THead, TBody, Tr, Th, Td, MoneyText, Notice, color, font, weight, space, type Tone,
  Instructivo, useFiltroUrl,
} from '@/components/ui'
import { cambiarEstadoFalla, confirmarFalla, crearFalla, eliminarFalla, leerFallas, recibirFalla, registrarVentaGN } from '@/lib/postventa/fallas/cliente'
import { ESTADO_LABEL, UBICACION_LABEL, type FallaEstado, type FallaRow, type FallaUbicacion } from '@/lib/postventa/fallas/tipos'
import { frasePorQue, ubicacionDeFalla } from '@/lib/postventa/fallas/core'
import { EtiquetaFalla, type DeEtiqueta } from './EtiquetaFalla'
import { EditarFalla } from './EditarFalla'
import { Devoluciones } from '@/components/reclamos/Reclamos'
import { ArmarCambio } from '@/components/reclamos/ArmarCambio'
import { DondeVa } from './GuiaPostventa'
import { Redespacho } from './Redespacho'

/**
 * **Cambios vuelve a ser una pestaña, pero no vuelve a ser un registro aparte.**
 *
 * Un cambio es un reclamo cuya salida es otro producto (`compensacion='otro_producto'`): comparte
 * la tabla `devoluciones`, el número `R-00XX` y los pendientes. Lo que es propio —y lo que se había
 * perdido al absorberlo— es la **operación de mostrador**: la grilla ±, el ticket, el cobro en dos
 * tiempos y la venta real en Gestión Nube. Esa pantalla es `ArmarCambio`, y la lista que muestra es
 * una **vista filtrada** sobre la misma tabla, no otra tabla.
 *
 * La diferencia se calcula con `calcularCambio`, que además corrige el hueco del motor viejo:
 * valuaba lo devuelto a precio de lista en vez de a lo que la persona pagó.
 */
type Tab = 'fallas' | 'reclamos' | 'cambios' | 'canjes'
/**
 * ⚠️ **El orden es un pedido, y el PRIMERO es el que abre.** Hasta el 27-ago-2026 iban
 * Fallas → Reclamos → Cambios y `/postventa` caía en Fallas. La revisión con Administración pidió
 * Reclamos primero: es el circuito en el que hay alguien esperando del otro lado, y el único con
 * relojes que se prenden solos. Fallas es un ledger — se mira cuando se lo va a mirar.
 *
 * 🔑 **`ABRE_POR_DEFECTO` sale de acá y ⛔ no está escrito aparte**: tenerlo suelto era cómo el
 * orden y el aterrizaje podían quedar diciendo cosas distintas.
 */
const TABS: { key: Tab; label: string; listo: boolean }[] = [
  { key: 'reclamos', label: 'Reclamos', listo: true },
  { key: 'fallas', label: 'Fallas', listo: true },
  { key: 'cambios', label: 'Cambios', listo: true },
  { key: 'canjes', label: 'Canjes', listo: false },
]
const ABRE_POR_DEFECTO: Tab = TABS[0].key

/**
 * Qué pestaña abre `/postventa?tab=…`.
 *
 * Vive suelta y exportada porque **lo que viene por la URL lo escribe cualquiera**: antes de que
 * la pestaña viviera ahí no había nada que validar, y un `?tab=cualquiera` cae en la rama de
 * "próximamente" y titula «undefined llega más adelante». ⚠️ `canjes` **sí** es una pestaña
 * —todavía no lista— y sigue mostrando su cartel: la que no existe es la que vuelve a Fallas.
 */
export function tabDeLaUrl(v: string | null | undefined): Tab {
  return TABS.some((t) => t.key === v) ? (v as Tab) : ABRE_POR_DEFECTO
}

const ESTADO_TONE: Record<FallaEstado, Tone> = {
  cargada: 'warning',
  recibida: 'action',
  confirmada: 'success',
  en_deposito: 'brand',
  vendida_feria: 'success',
  descartada: 'neutral',
}
// Estados que siguen siendo tenencia (para los totales valorizados).
const ACTIVOS: FallaEstado[] = ['cargada', 'recibida', 'confirmada', 'en_deposito']
const FILTROS: ('todas' | FallaEstado)[] = ['todas', 'cargada', 'recibida', 'confirmada', 'vendida_feria', 'descartada']

/**
 * La credencial del Monitor para escribir la venta técnica en GN.
 *
 * 🔴 Era un `obtenerPass()` propio, o sea **la contraseña y nada más**: con el SSO, quien entra con
 * Google no tiene ninguna que mandar y la falla quedaba cargada sin descontar el stock.
 * `credencialConPrompt` sirve las dos formas y es la que ya usa Sesión de fotos.
 */
const obtenerCred = () => credencialConPrompt('del Monitor')

/**
 * ⚠️ `stockLoc`/`stockDep` viajan en el form **porque son la respuesta**, ⛔ no un adorno: desde el
 * 21-sep-2026 de dónde se descuenta lo decide el stock (`ubicacionDeFalla`), y `null` significa
 * «⛔ no se sabe» —falla libre, o un artículo que se tipeó sin pasar por el buscador—, que ⛔ no es
 * lo mismo que cero.
 */
const FORM0 = { producto: '', sku: '', variante: '', cantidad: '1', motivo: '', valuacion_costo: '', valuacion_pvp_feria: '', precio_lista: '', ubicacion: 'local', product_id: '', size_id: '', stockLoc: null as number | null, stockDep: null as number | null }

function PostventaInner({ modo }: { modo: 'local' | 'admin' | 'deposito' }) {
  const { marca, perfil } = useSesion()
  const usuario = perfil?.name || ''
  /**
   * 🔴 **La pestaña va en la URL** (`/postventa?tab=reclamos`). Vivía en `useState`, así que
   * `/postventa` abría siempre en Fallas y no había forma de mandar a nadie a Reclamos: el aviso
   * del sidebar de un reclamo durmiendo dejaba a la persona parada en el ledger de fallas, que se
   * lee igual que un aviso que no llevó a ningún lado. Es el mismo arreglo que ya se le hizo a
   * Canjes, que además se llevaba puesto el filtro al recargar.
   */
  const [tabUrl, setTab] = useFiltroUrl<Tab>('tab', ABRE_POR_DEFECTO)
  const tab = tabDeLaUrl(tabUrl)

  const [fallas, setFallas] = useState<FallaRow[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [ocupada, setOcupada] = useState<number | null>(null)
  const [form, setForm] = useState({ ...FORM0 })
  const [fallaLibre, setFallaLibre] = useState(false) // Admin: cargar producto a mano (sin GN, sin descontar stock)
  const [filtro, setFiltro] = useState<'todas' | FallaEstado>('todas')
  const [etiqueta, setEtiqueta] = useState<DeEtiqueta | null>(null)
  const [editando, setEditando] = useState<FallaRow | null>(null)

  const recargar = useCallback(async () => {
    setCargando(true); setError(null)
    try { setFallas(await leerFallas(marca)) } catch (e) { setError((e as Error).message) } finally { setCargando(false) }
  }, [marca])

  useEffect(() => {
    let vivo = true
    ;(async () => {
      try { const data = await leerFallas(marca); if (vivo) setFallas(data) } catch (e) { if (vivo) setError((e as Error).message) } finally { if (vivo) setCargando(false) }
    })()
    return () => { vivo = false }
  }, [marca])

  /**
   * El stock partido del artículo elegido, o **`null` = ⛔ no se sabe** (falla libre, o un artículo
   * que ⛔ no pasó por el buscador). ⚠️ `null` ⛔ no es cero: con cero la regla decide, sin dato la
   * decisión vuelve a ser la preferencia de la sección, que es lo que hacía siempre.
   */
  const stockDelForm = useMemo(
    () => (form.stockLoc == null && form.stockDep == null ? null : { local: form.stockLoc || 0, deposito: form.stockDep || 0 }),
    [form.stockLoc, form.stockDep],
  )
  /** De dónde sale la unidad, y por qué. Una sola vez: lo usan el aviso y el guardado. */
  const decision = useMemo(
    () => ubicacionDeFalla(stockDelForm, Math.max(1, parseInt(form.cantidad, 10) || 1), modo, form.ubicacion === 'deposito' ? 'deposito' : 'local'),
    [stockDelForm, form.cantidad, modo, form.ubicacion],
  )

  const elegirArticulo = useCallback((a: ArticuloGN) => {
    setForm((s) => ({ ...s, producto: a.product_name || s.producto, sku: a.sku || '', variante: a.size_name || '', product_id: a.product_id, size_id: a.size_id, valuacion_costo: a.unit_cost != null ? String(a.unit_cost) : '', precio_lista: a.retailer_price != null ? String(a.retailer_price) : '', stockLoc: a.stock_local, stockDep: a.stock_deposito }))
  }, [])

  const agregar = useCallback(async () => {
    if (!form.producto.trim()) { setError('Elegí un artículo del buscador.'); return }
    // Producto solo por buscador (Local/Depósito y Admin normal). Solo la "falla libre" de Admin permite a mano.
    if (!(modo === 'admin' && fallaLibre) && !form.product_id) { setError('Elegí un artículo del buscador. Para cargar a mano usá "Falla libre" (Administración).'); return }
    /**
     * Ubicación (de dónde descuenta). 🔴 **Ya ⛔ no la fija la sección**: manda el stock cuando ubica
     * la prenda de un solo lado, y la sección (o el selector de Admin) decide sólo cuando alcanza
     * en los dos o en ninguno. La regla vive en `ubicacionDeFalla` — ver el porqué ahí.
     */
    const ubic: FallaUbicacion = decision.origen
    const snap = {
      cantidad: Math.max(1, parseInt(form.cantidad, 10) || 1),
      product_id: form.product_id || null, size_id: form.size_id || null,
      sku: form.sku.trim() || null, variante: form.variante.trim() || null, motivo: form.motivo.trim() || null,
      precio_lista: form.precio_lista === '' ? null : Number(form.precio_lista),
      ubicacion: ubic,
    }
    setGuardando(true); setError(null); setMsg(null)
    try {
      const { id, barcode } = await crearFalla(marca, {
        producto: form.producto.trim(), sku: snap.sku, variante: snap.variante, cantidad: snap.cantidad, motivo: snap.motivo,
        valuacion_costo: form.valuacion_costo === '' ? null : Number(form.valuacion_costo),
        valuacion_pvp_feria: form.valuacion_pvp_feria === '' ? null : Number(form.valuacion_pvp_feria),
        precio_lista: snap.precio_lista,
        product_id: snap.product_id, size_id: snap.size_id, ubicacion: snap.ubicacion,
      }, usuario)
      setForm({ ...FORM0 })
      const etiq = barcode ? ` (etiqueta ${barcode})` : ''
      let sinDescontar: string | null = null
      if (snap.product_id && snap.size_id && id) {
        const cred = await obtenerCred()
        if (!cred) {
          setMsg(`Falla cargada${etiq}. Falta tu credencial del Monitor para descontar el stock en GN — se puede rehacer desde Administración.`)
        } else {
          try {
            const { erpAjuste } = await registrarVentaGN(marca, { id, product_id: snap.product_id, size_id: snap.size_id, cantidad: snap.cantidad, sku: snap.sku, motivo: snap.motivo, barcode: barcode ?? null, ubicacion: snap.ubicacion, precio_lista: snap.precio_lista }, { usuario, cred })
            setMsg(erpAjuste ? `Falla cargada${etiq} — ajuste A-${erpAjuste} en Areben Gestión, stock −1.` : `Falla cargada${etiq} — venta $0 en GN, stock −1.`)
          } catch (ve) { sinDescontar = `Falla cargada${etiq}, pero la venta en GN falló: ${(ve as Error).message}` }
        }
      } else { setMsg(`Falla cargada${etiq}.`) }
      // La etiqueta se abre sola para imprimirla ahí mismo (reporte del Local, 30-dic).
      if (barcode) setEtiqueta({ barcode, motivo: snap.motivo, producto: form.producto.trim(), variante: snap.variante, sku: snap.sku })
      await recargar()
      // Después de `recargar`, que limpia el error: si ⛔ descontó el stock, se tiene que ver.
      if (sinDescontar) setError(sinDescontar)
    } catch (e) { setError((e as Error).message) } finally { setGuardando(false) }
  }, [form, modo, fallaLibre, marca, usuario, recargar, decision])

  const recibir = useCallback(async (f: FallaRow) => {
    setOcupada(f.id); setError(null)
    try { await recibirFalla(marca, f.id, usuario); await recargar() } catch (e) { setError((e as Error).message) } finally { setOcupada(null) }
  }, [marca, usuario, recargar])

  const confirmar = useCallback(async (f: FallaRow) => {
    setOcupada(f.id); setError(null); setMsg(null)
    try { await confirmarFalla(marca, f.id, usuario); setMsg('Datos de la falla confirmados.'); await recargar() } catch (e) { setError((e as Error).message) } finally { setOcupada(null) }
  }, [marca, usuario, recargar])

  const cambiarEstado = useCallback(async (f: FallaRow, estado: FallaEstado) => {
    setError(null)
    try { await cambiarEstadoFalla(marca, f.id, estado, usuario); setFallas((fs) => fs.map((x) => (x.id === f.id ? { ...x, estado } : x))) } catch (e) { setError((e as Error).message) }
  }, [marca, usuario])

  const eliminar = useCallback(async (f: FallaRow) => {
    const aviso = f.erp_ajuste
      ? `Eliminar la falla de "${f.producto}" elimina el registro del Monitor, pero el ajuste A-${f.erp_ajuste} de Areben Gestión sigue aplicado: el producto NO vuelve al stock (se devuelve con otro ajuste en Areben Gestión › Ajustes). ¿Eliminar?`
      : f.gn_venta_id
      ? `Eliminar la falla de "${f.producto}" elimina el registro del Monitor pero NO anula la venta ya hecha en GN (eso se anula a mano en GN si corresponde). ¿Eliminar?`
      : `Eliminar la falla de "${f.producto}"? Esta acción no se puede deshacer.`
    if (typeof window !== 'undefined' && !window.confirm(aviso)) return
    setOcupada(f.id); setError(null)
    try { await eliminarFalla(marca, f.id); setFallas((fs) => fs.filter((x) => x.id !== f.id)); setMsg('Falla eliminada.') } catch (e) { setError((e as Error).message) } finally { setOcupada(null) }
  }, [marca])

  const visibles = useMemo(() => {
    if (modo === 'local') return fallas.filter((f) => f.estado === 'cargada' && (f.ubicacion === 'local' || !f.ubicacion))
    if (modo === 'deposito') return fallas.filter((f) => f.estado === 'cargada' && f.ubicacion === 'deposito')
    return filtro === 'todas' ? fallas : fallas.filter((f) => f.estado === filtro)
  }, [fallas, filtro, modo])

  const totales = useMemo(() => {
    const act = fallas.filter((f) => ACTIVOS.includes(f.estado))
    let unidades = 0, costo = 0, pvp = 0
    for (const f of act) {
      const c = f.cantidad || 1
      unidades += c; costo += (Number(f.valuacion_costo) || 0) * c; pvp += (Number(f.valuacion_pvp_feria) || 0) * c
    }
    return { unidades, costo, pvp, items: act.length }
  }, [fallas])

  const esAdmin = modo === 'admin'
  // `''` es "vacío", no cero: el form guarda strings y un campo en blanco tiene que quedar en blanco.
  const setNum = (k: 'cantidad' | 'valuacion_costo' | 'valuacion_pvp_feria' | 'precio_lista') => (n: number | '') => setForm((s) => ({ ...s, [k]: n === '' ? '' : String(n) }))

  const avisos = (
    <>
      {msg && <Notice tone="success" icon="✓" onClose={() => setMsg(null)}>{msg}</Notice>}
      {error && <Notice tone="danger" icon="⚠" onClose={() => setError(null)}>{error}</Notice>}
    </>
  )

  // Formulario de carga (Local y Admin).
  const formCarga = (
    <SectionCard title="Cargar falla" style={{ marginBottom: space[4] }}>
      <div style={{ marginBottom: space[3] }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <span style={{ fontSize: font.xs, color: color.mut }}>Artículo de Gestión Nube (para descontar stock)</span>
          {esAdmin && <Button size="sm" variant={fallaLibre ? 'solid' : 'ghost'} tone="brand" onClick={() => setFallaLibre((v) => !v)} style={{ marginLeft: 'auto' }}>{fallaLibre ? '↩ Usar buscador' : ' Falla libre'}</Button>}
        </div>
        {!(esAdmin && fallaLibre) ? (
          <BuscarArticuloGN marca={marca} onSelect={elegirArticulo} mostrarCosto={esAdmin} />
        ) : (
          <div style={{ fontSize: font.xs, color: color.warning }}>Falla libre: cargá el producto a mano abajo. No pasa por el sistema (no descuenta stock de GN).</div>
        )}
        {form.product_id && (
          <div style={{ fontSize: font.xs, color: color.success, marginTop: 4 }}>
            ✓ Artículo linkeado ({form.sku || form.product_id}). {frasePorQue(decision, stockDelForm)}
          </div>
        )}
      </div>
      <div style={{ display: 'flex', gap: space[3], flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <Field label="Producto" required width={220} style={{ flex: '2 1 220px' }}>
          <Input value={form.producto} readOnly={!(esAdmin && fallaLibre)} onChange={(e) => setForm((s) => ({ ...s, producto: e.target.value }))} placeholder={esAdmin && fallaLibre ? 'Producto (a mano)' : 'Elegí un artículo del buscador'} style={!(esAdmin && fallaLibre) ? { background: color.bg2 } : undefined} />
        </Field>
        <Field label="Cantidad"><NumberField value={form.cantidad === '' ? '' : Number(form.cantidad)} onChange={setNum('cantidad')} min={1} width={90} /></Field>
        {esAdmin && (
          <>
            <Field label="Descuenta de" hint="ubicación de stock">
              <Select value={form.ubicacion} onChange={(e) => setForm((s) => ({ ...s, ubicacion: e.target.value }))} style={{ width: 130 }}>
                <option value="local">Local</option>
                <option value="deposito">Depósito</option>
              </Select>
            </Field>
            <Field label="Precio lista" hint="para la venta técnica"><NumberField value={form.precio_lista === '' ? '' : Number(form.precio_lista)} onChange={setNum('precio_lista')} min={0} prefix="$" width={120} /></Field>
            <Field label="Costo unit."><NumberField value={form.valuacion_costo === '' ? '' : Number(form.valuacion_costo)} onChange={setNum('valuacion_costo')} min={0} prefix="$" width={120} /></Field>
            <Field label="PVP feria unit."><NumberField value={form.valuacion_pvp_feria === '' ? '' : Number(form.valuacion_pvp_feria)} onChange={setNum('valuacion_pvp_feria')} min={0} prefix="$" width={120} /></Field>
          </>
        )}
        <Field label="Motivo" width={200} style={{ flex: '2 1 200px' }}>
          <Input value={form.motivo} onChange={(e) => setForm((s) => ({ ...s, motivo: e.target.value }))} placeholder="Mancha, costura, etc." />
        </Field>
        <Button variant="solid" tone="brand" iconLeft="＋" onClick={() => void agregar()} disabled={guardando}>{guardando ? 'Guardando…' : 'Cargar'}</Button>
      </div>
    </SectionCard>
  )

  const tablaFallas = cargando ? (
    <Card><div style={{ fontSize: font.sm, color: color.mut, padding: space[4] }}>Cargando fallas…</div></Card>
  ) : visibles.length === 0 ? (
    <Card padding={4}><EmptyState icon="📦" title={fallas.length === 0 ? 'No hay fallas cargadas' : 'No hay fallas con ese estado'} /></Card>
  ) : (
    <TableWrap>
      <THead><Tr>
        <Th>Producto</Th><Th>SKU</Th><Th align="right">Cant.</Th><Th>Motivo</Th><Th>Ubicación</Th>
        {esAdmin && <Th align="right">Costo</Th>}<Th>Estado</Th><Th>Etiqueta</Th>{esAdmin && <Th>Acciones</Th>}
      </Tr></THead>
      <TBody>
        {visibles.map((f) => {
          const ocup = ocupada === f.id
          return (
            <Tr key={f.id}>
              <Td strong wrap>
                {f.producto}
                {f.variante ? <div style={{ fontWeight: 400, fontSize: 11, color: color.mut }}>{f.variante}</div> : null}
              </Td>
              <Td mono style={{ color: color.mut }}>{f.sku || '—'}</Td>
              <Td align="right">{f.cantidad}</Td>
              <Td wrap style={{ color: color.mut }}>{f.motivo || '—'}</Td>
              <Td>{f.ubicacion ? UBICACION_LABEL[f.ubicacion] : '—'}</Td>
              {esAdmin && <Td align="right"><MoneyText value={f.valuacion_costo} /></Td>}
              <Td>
                <StatusPill tone={ESTADO_TONE[f.estado]} label={ESTADO_LABEL[f.estado]} />
                {f.erp_ajuste ? <div style={{ fontSize: 10, color: color.mut }}>ajuste Areben Gestión A-{f.erp_ajuste}</div>
                  : f.gn_venta_number ? <div style={{ fontSize: 10, color: color.mut }}>venta GN #{f.gn_venta_number}</div> : null}
              </Td>
              <Td>{f.barcode ? <Button size="sm" variant="ghost" onClick={() => setEtiqueta(f)}> {f.barcode}</Button> : '—'}</Td>
              {esAdmin && (
                <Td>
                  <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                    {f.estado === 'cargada' && <Button size="sm" variant="outline" tone="action" onClick={() => void recibir(f)} disabled={ocup}>{ocup ? '…' : 'Recibir'}</Button>}
                    {(f.estado === 'cargada' || f.estado === 'recibida') && <Button size="sm" variant="outline" tone="success" onClick={() => void confirmar(f)} disabled={ocup} title="Valida el motivo y los datos de la carga. NO toca GN: el stock ya se descontó al cargarla.">{ocup ? '…' : 'Confirmar motivo'}</Button>}
                    <Button size="sm" onClick={() => setEditando(f)}>Editar</Button>
                      <Button size="sm" variant="outline" tone="danger" onClick={() => void eliminar(f)} disabled={ocup}>Eliminar
                    </Button>
                    {(f.estado === 'confirmada' || f.estado === 'en_deposito') && (
                      <>
                        <Button size="sm" variant="outline" tone="success" onClick={() => void cambiarEstado(f, 'vendida_feria')}>Marcar vendida</Button>
                          <Button size="sm" variant="ghost" onClick={() => void cambiarEstado(f, 'descartada')}>Descartar
                        </Button>
                      </>
                    )}
                    {(f.estado === 'vendida_feria' || f.estado === 'descartada') && <Button size="sm" variant="outline" tone="brand" onClick={() => void cambiarEstado(f, 'confirmada')}>Reactivar</Button>}
                  </div>
                </Td>
              )}
            </Tr>
          )
        })}
      </TBody>
    </TableWrap>
  )

  return (
    <div style={{ maxWidth: 1100 }}>
      {etiqueta && <EtiquetaFalla falla={etiqueta} onClose={() => setEtiqueta(null)} />}
      {editando && <EditarFalla marca={marca} falla={editando} onClose={() => setEditando(null)} onSaved={() => { setEditando(null); setMsg('Falla actualizada.'); void recargar() }} />}

      {esAdmin && (
        <Tabs
          variant="pill" value={tab} onChange={(k) => setTab(k as Tab)} style={{ marginBottom: space[4] }}
          items={TABS.map((t) => ({ key: t.key, label: t.label, disabled: !t.listo, hint: t.listo ? undefined : 'Próximamente' }))}
        />
      )}

      {esAdmin && tab === 'reclamos' ? (
        <Devoluciones />
      ) : esAdmin && tab === 'cambios' ? (
        <ArmarCambio />
      ) : esAdmin && tab !== 'fallas' ? (
        <Card padding={4}><EmptyState icon="🚧" title={`${TABS.find((t) => t.key === tab)?.label} llega más adelante`} hint="Post-venta suma esta pestaña más adelante." /></Card>
      ) : (
        <>
          {esAdmin && (
            <div style={{ display: 'flex', gap: space[3], flexWrap: 'wrap', marginBottom: space[4] }}>
              <KpiCard label="En tenencia" value={`${totales.unidades} u`} sub={`${totales.items} ítems`} />
              <KpiCard label="Valuado a costo" value={<MoneyText value={totales.costo} />} tone="brand" />
              <KpiCard label="Valuado a PVP feria" value={<MoneyText value={totales.pvp} />} tone="success" />
            </div>
          )}

          <DondeVa activa="fallas" />
          <Instructivo
            titulo={esAdmin ? '¿Cómo se procesa una falla?' : '¿Cómo cargo una falla?'}
            pasos={esAdmin ? [
              <>El local o el depósito carga la falla; te llega como <b>Pendiente de envío</b>.</>,
              <>Cuando el producto llega físicamente, <b>Recibir</b>: pasa a depósito.</>,
              <><b>Confirmar</b> genera la venta en Gestión Nube que <b>descuenta la unidad del stock</b> y le da su etiqueta con código de barras.</>,
              <>Después la unidad sigue su vida: <b>vendida en feria</b> o <b>descartada</b>. Nunca vuelve al stock que se vende online.</>,
            ] : [
              <>Buscá el artículo <b>en el buscador</b> (no lo escribas a mano): así queda linkeado a Gestión Nube y puede descontar stock.</>,
              <>Poné la <b>cantidad</b> y el <b>motivo</b> — el motivo es lo que después sirve para reclamarle al proveedor.</>,
              <>Guardá. La falla queda como <b>Pendiente de envío</b> hasta que Administración la reciba en depósito.</>,
            ]}
            ojo={esAdmin
              ? <>Confirmar <b>toca el stock real</b> de Gestión Nube. Si el producto todavía no está en depósito, no confirmes la falla.</>
              : <>Si el producto te llegó por correo de un cliente que compró online, no va acá: va en <b>Reclamos</b>.</>}
          />

          {!esAdmin && <div style={{ fontSize: font.sm, color: color.mut, marginBottom: space[3] }}>Cargá acá el producto con falla; descuenta de <b>{modo === 'deposito' ? 'Depósito' : 'Local'}</b> cuando la prenda está en los dos lados · si el sistema la tiene de un solo lado, se descuenta de ahí. Administración recibe y confirma la falla.</div>}

          {/* 🚚 Lo aprietan Local y Depósito (Bruno 24-nov): ⛔ Administración, que tiene Reclamos entero. */}
          {!esAdmin && <Redespacho marca={marca} />}
          {formCarga}
          {avisos}

          <Toolbar justify="between" style={{ margin: `${space[3]}px 0` }}>
            {esAdmin ? (
              <Tabs variant="underline" value={filtro} onChange={(k) => setFiltro(k as 'todas' | FallaEstado)} items={FILTROS.map((f) => ({ key: f, label: f === 'todas' ? 'Todas' : ESTADO_LABEL[f] }))} />
            ) : (
              <div style={{ fontSize: font.md, fontWeight: weight.bold, color: color.ink2 }}>📦 {modo === 'deposito' ? 'Fallas cargadas (depósito)' : 'Pendientes de enviar a depósito'}{visibles.length ? ` (${visibles.length})` : ''}</div>
            )}
            <Button variant="outline" iconLeft="↻" onClick={() => void recargar()} disabled={cargando}>Recargar</Button>
          </Toolbar>

          {tablaFallas}
        </>
      )}
    </div>
  )
}

export function Postventa() { return <PostventaInner modo="admin" /> }
export function PostventaLocal() { return <PostventaInner modo="local" /> }
export function PostventaDeposito() { return <PostventaInner modo="deposito" /> }
