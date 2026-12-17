'use client'

import { useEffect, useMemo, useState } from 'react'
import { useSesion } from '@/components/SesionProvider'
import { useCaducadosData } from '@/components/caducados/useCaducadosData'
import { generarReporteCaducados } from '@/components/caducados/reporteCaducados'
import { eliminarDeTn, motivoLegible, puedeEliminarTn, traerEliminados, type Eliminado } from '@/components/caducados/eliminarTn'
import { candidatos, coincide, depositosOrdenados, diasDesde, pendientesTn, type TnProductoCad } from '@/lib/caducados'
import { invalidarAudit, traerAudit } from '@/lib/tn-audit'
import { bustAudit } from '@/lib/tncat/cliente'
import { dispararSyncStock } from '@/lib/sync-gn'
import { HeaderAcciones } from '@/components/layout/acciones'
import {
  Badge,
  BuscarInput,
  Button,
  EmptyState,
  Esqueleto,
  NumberField,
  Notice,
  Tabs,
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

/**
 * "🗑️ Productos caducados" (key `caducados`, BDI + Zattia).
 *
 * Candidatos a depurar: sin stock en ningún depósito y última venta hace más de N días.
 * En la pestaña de TN, Darío y Bruno pueden marcar y Eliminar de la tienda (`eliminarTn.ts`; los
 * frenos de verdad están en `bdi-catalogo/api/_tn-eliminar.js`). La baja en Areben Gestión se
 * hace en Productos › «Eliminar» (desactiva); el botón de acá sólo actualiza el stock. La lógica pura vive en `lib/caducados.ts`.
 *
 * 🔑 **Dos pestañas, una por sistema** (5-oct-2026): «Tienda Nube» lista los caducados que siguen
 * en la tienda —activos o no— y «Areben Gestión» los que siguen activos ahí. Cada una mira
 * sólo lo suyo para que el orden de la limpieza no importe. Los 30 días por defecto son el plazo
 * máximo de cambio: antes de eso un producto puede volver.
 *
 * Rediseño jul-2026 (patrón Listado): la advertencia de "verificá físicamente antes de
 * eliminar" era gris de 11px abajo del contador, cuando es lo más importante de la
 * pantalla —acá se decide dar de baja un producto—; ahora es un aviso con tono. El
 * criterio (días sin venta) y las dos acciones van al header, y el stock por depósito se
 * lee como una lista de etiquetas en vez de un renglón corrido.
 */
type Pestana = 'tn' | 'gn' | 'eliminados'

export function Caducados() {
  const { marca, perfil } = useSesion()
  const { confirmar, avisar } = useConfirmar()
  const puede = puedeEliminarTn(perfil)
  const { datos: cad, cargando, recargar } = useCaducadosData(marca)
  const toast = useToast()

  const [tab, setTab] = useState<Pestana>('tn')
  const [dias, setDias] = useState(30)
  const [buscar, setBuscar] = useState('')
  const [syncLabel, setSyncLabel] = useState<string | null>(null)
  const [tn, setTn] = useState<{ marca: string; filas: TnProductoCad[] } | null>(null)
  const [tnError, setTnError] = useState<string | null>(null)
  const [tnVersion, setTnVersion] = useState(0)
  const [marcados, setMarcados] = useState<Set<string>>(new Set())
  const [eliminando, setEliminando] = useState<string | null>(null)
  const [hist, setHist] = useState<{ marca: string; filas: Eliminado[] } | null>(null)
  const [histError, setHistError] = useState<string | null>(null)

  // La tienda entera con variantes (para el stock en TN y los códigos). Comparte caché con Tienda Nube.
  // `tnVersion` sube después de eliminar: la lista se vuelve a pedir a la tienda (no al caché).
  useEffect(() => {
    let vivo = true
    traerAudit<TnProductoCad>(marca, { variantes: true, refrescar: tnVersion > 0 })
      .then((filas) => vivo && setTn({ marca, filas }))
      .catch((e) => vivo && setTnError((e as Error).message))
    return () => {
      vivo = false
    }
  }, [marca, tnVersion])

  // El historial se pide al abrir la pestaña y de nuevo después de cada eliminación.
  useEffect(() => {
    if (tab !== 'eliminados') return
    let vivo = true
    traerEliminados(marca)
      .then((filas) => vivo && setHist({ marca, filas }))
      .catch((e) => vivo && setHistError((e as Error).message))
    return () => {
      vivo = false
    }
  }, [tab, marca, tnVersion])
  const histFilas = useMemo(
    () => (hist && hist.marca === marca ? hist.filas.filter((h) => coincide(buscar, h.nombre, h.quien)) : null),
    [hist, marca, buscar],
  )

  const corte = Math.max(1, dias)
  // Caducados sobre TODOS los productos de GN, activos o no. Cada pestaña recorta lo suyo.
  const todos = useMemo(
    () => (cad ? candidatos(cad.productosGn, cad.stock, cad.ultimaVenta, corte, new Date()) : []),
    [cad, corte],
  )
  const activos = useMemo(() => new Set((cad?.productosGn ?? []).filter((p) => p.active).map((p) => p.id)), [cad])
  const gn = useMemo(() => todos.filter((c) => activos.has(c.id) && coincide(buscar, c.name, c.cat)), [todos, activos, buscar])
  const tnRes = useMemo(
    () => (cad && tn && tn.marca === marca ? pendientesTn(tn.filas, cad.productosGn, todos, cad.skus, cad.stock, cad.ultimaVenta) : null),
    [cad, tn, marca, todos],
  )
  const tnFilas = useMemo(() => (tnRes?.filas ?? []).filter((f) => coincide(buscar, f.nombre, f.cat)), [tnRes, buscar])
  const depositos = useMemo(() => (cad ? depositosOrdenados(cad.stock) : []), [cad])

  async function traerStock() {
    if (syncLabel) return
    setSyncLabel('Actualizando…')
    try {
      const done = await dispararSyncStock(marca, setSyncLabel)
      setSyncLabel('Recargando…')
      await recargar()
      if (!done) toast.aviso('La actualización tardó más de lo normal. Te muestro lo último disponible.')
      else toast.ok('Stock actualizado')
    } catch (e) {
      toast.error('No se pudo actualizar: ' + (e as Error).message)
    } finally {
      setSyncLabel(null)
    }
  }

  const conStockTn = tnFilas.filter((f) => (f.stockTn ?? 0) > 0).length
  // Lo que tiene stock en la tienda no se puede marcar (el servidor tampoco lo eliminaría).
  const marcables = tnFilas.filter((f) => !((f.stockTn ?? 0) > 0))
  const elegidos = marcables.filter((f) => marcados.has(f.tnId))
  const todosMarcados = marcables.length > 0 && elegidos.length === marcables.length

  function alternar(id: string) {
    setMarcados((prev) => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }

  async function eliminar() {
    if (!elegidos.length || eliminando) return
    const ok = await confirmar({
      titulo: `¿Eliminar ${elegidos.length} ${elegidos.length === 1 ? 'producto' : 'productos'} de Tienda Nube?`,
      tono: 'danger',
      ok: `Eliminar ${elegidos.length} de la tienda`,
      mensaje: (
        <>
          Dejan de existir en la tienda y <b>no se pueden recuperar desde Tienda Nube</b>. Antes de eliminar cada uno se
          guarda una copia (nombre, fotos, descripción y precio) y queda anotado que lo eliminaste vos.
          <br />
          <br />
          Si alguno tiene stock en la tienda o cambió de nombre, se saltea solo.
        </>
      ),
    })
    if (!ok) return
    setEliminando(`Eliminando 0 de ${elegidos.length}…`)
    try {
      const res = await eliminarDeTn(
        marca,
        elegidos.map((f) => ({ id: f.tnId, nombre: f.nombre })),
        (n) => setEliminando(`Eliminando ${n} de ${elegidos.length}…`),
      )
      const hechos = res.filter((r) => r.resultado === 'eliminado' || r.resultado === 'ya-no-estaba').length
      const otros = res.filter((r) => r.resultado === 'salteado' || r.resultado === 'error')
      setMarcados(new Set())
      invalidarAudit(marca)
      void bustAudit(marca)
      setTnVersion((v) => v + 1)
      if (!otros.length) toast.ok(`${hechos} ${hechos === 1 ? 'producto eliminado' : 'productos eliminados'} de Tienda Nube`)
      else
        await avisar({
          titulo: `${hechos} eliminados, ${otros.length} sin eliminar`,
          tono: 'warning',
          mensaje: (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {otros.map((r) => (
                <li key={r.id}>
                  <b>{r.nombre}</b>: {motivoLegible(r)}
                </li>
              ))}
            </ul>
          ),
        })
    } catch (e) {
      toast.error('No se pudo eliminar: ' + (e as Error).message)
    } finally {
      setEliminando(null)
    }
  }

  return (
    <>
      <HeaderAcciones>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: font.sm, color: color.mut }}>
          Días sin venta
          <NumberField value={dias} onChange={(n) => setDias(n || 30)} min={1} width={80} />
        </label>
        <Button variant="outline" onClick={() => void traerStock()} loading={!!syncLabel} title="Trae el stock más nuevo de Areben Gestión, para verificar que estos productos están en 0">
          {syncLabel || 'Actualizar inventario'}
        </Button>
        {tab === 'tn' && puede && (
          <Button variant="solid" tone="danger" onClick={() => void eliminar()} loading={!!eliminando} disabled={!elegidos.length}>
            {eliminando || (elegidos.length ? `Eliminar ${elegidos.length} de Tienda Nube` : 'Eliminar de Tienda Nube')}
          </Button>
        )}
        {tab === 'gn' && (
          <Button variant="solid" tone="brand" onClick={() => void generarReporteCaducados(gn, marca, corte, new Date())} disabled={!gn.length}>
            Exportar lista
          </Button>
        )}
      </HeaderAcciones>

      <Tabs
        style={{ marginBottom: space[3] }}
        value={tab}
        onChange={(k) => setTab(k as Pestana)}
        items={[
          { key: 'tn', label: 'Tienda Nube', badge: tnRes ? tnFilas.length || undefined : undefined, hint: 'Caducados que siguen cargados en la tienda' },
          { key: 'gn', label: 'Areben Gestión', badge: cad ? gn.length || undefined : undefined, hint: 'Caducados que siguen activos en Areben Gestión' },
          { key: 'eliminados', label: 'Eliminados', hint: 'Lo que se eliminó de Tienda Nube con el botón: qué, quién y cuándo' },
        ]}
      />

      <div style={{ maxWidth: 360, marginBottom: space[3] }}>
        <BuscarInput value={buscar} onChange={setBuscar} placeholder="Filtrar por palabra o categoría (ej: top)" />
      </div>

      {tab === 'eliminados' ? (
        histError ? (
          <Notice tone="danger" icon="⚠">No se pudo leer el historial: {histError}</Notice>
        ) : !histFilas ? (
          <Esqueleto forma="tabla" filas={6} />
        ) : histFilas.length === 0 ? (
          <EmptyState icon="🗂️" title="Todavía no se eliminó nada con el botón" hint={buscar ? 'Con este filtro no hay ninguno.' : 'Lo que se elimine de Tienda Nube desde esta sección queda anotado acá.'} dashed />
        ) : (
          <>
            <p style={{ fontSize: font.base, color: color.ink2, marginBottom: space[3] }}>
              <b>{histFilas.length}</b> {histFilas.length === 1 ? 'producto eliminado' : 'productos eliminados'} de Tienda Nube. De cada uno hay una copia guardada.
            </p>
            <TableWrap maxHeight={620}>
              <THead>
                <Tr>
                  <Th>Producto</Th>
                  <Th>Quién</Th>
                  <Th>Cuándo</Th>
                </Tr>
              </THead>
              <TBody>
                {histFilas.map((h) => (
                  <Tr key={h.id + h.cuando}>
                    <Td strong>{h.nombre}</Td>
                    <Td style={{ color: color.mut }}>{h.quien}</Td>
                    <Td style={{ color: color.mut }}>
                      {new Date(h.cuando).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </TableWrap>
          </>
        )
      ) : cargando ? (
        <Esqueleto forma="tabla" filas={8} />
      ) : tab === 'tn' ? (
        tnError ? (
          <Notice tone="danger" icon="⚠">No se pudo leer la tienda: {tnError}</Notice>
        ) : !tnRes ? (
          <Esqueleto forma="tabla" filas={8} />
        ) : tnFilas.length === 0 ? (
          <EmptyState icon="🎉" title="No queda ningún caducado en la tienda" hint={buscar ? 'Con este filtro no hay pendientes.' : `Nada sin stock y sin vender por más de ${corte} días sigue en Tienda Nube.`} dashed />
        ) : (
          <>
            <p style={{ fontSize: font.base, color: color.ink2, marginBottom: space[3] }}>
              <b>{tnFilas.length}</b> {tnFilas.length === 1 ? 'producto sigue' : 'productos siguen'} en Tienda Nube sin stock y sin vender hace más de <b>{corte}</b> días.
            </p>
            <Notice tone="warning" icon="⚠" style={{ marginBottom: space[3] }}>
              Eliminar en Tienda Nube no tiene vuelta atrás.{' '}
              {puede ? 'Marcá los que quieras eliminar y usá el botón de arriba.' : 'Lo pueden hacer Darío y Bruno.'}
              {conStockTn > 0 && (
                <>
                  {' '}<b>{conStockTn}</b> {conStockTn === 1 ? 'tiene' : 'tienen'} stock en la tienda: revisalos antes.
                </>
              )}
              {tnRes.gemelos > 0 && (
                <>
                  {' '}No se muestran <b>{tnRes.gemelos}</b> que comparten nombre con un producto vigente de Areben Gestión: esa publicación es del vigente.
                </>
              )}
            </Notice>
            <TableWrap maxHeight={620}>
              <THead>
                <Tr>
                  {puede && (
                    <Th style={{ width: 36 }}>
                      <input
                        type="checkbox"
                        aria-label="Marcar todos"
                        checked={todosMarcados}
                        onChange={() => setMarcados(todosMarcados ? new Set() : new Set(marcables.map((f) => f.tnId)))}
                      />
                    </Th>
                  )}
                  <Th>Producto</Th>
                  <Th>En la tienda</Th>
                  <Th>Última venta</Th>
                  <Th>En Areben Gestión</Th>
                </Tr>
              </THead>
              <TBody>
                {tnFilas.map((f) => (
                  <Tr key={f.tnId}>
                    {puede && (
                      <Td>
                        <input
                          type="checkbox"
                          aria-label={`Marcar ${f.nombre}`}
                          checked={marcados.has(f.tnId)}
                          disabled={(f.stockTn ?? 0) > 0}
                          title={(f.stockTn ?? 0) > 0 ? 'Tiene stock en la tienda: no se puede eliminar' : undefined}
                          onChange={() => alternar(f.tnId)}
                        />
                      </Td>
                    )}
                    <Td strong style={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {f.nombre}
                      <div style={{ fontSize: font.xs, color: color.mut2, fontWeight: 400 }}>{f.cat}</div>
                    </Td>
                    <Td tall>
                      <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
                        {f.visible ? <Badge tone="danger">Visible</Badge> : <Badge>Oculto</Badge>}
                        {(f.stockTn ?? 0) > 0 && <Badge tone="warning">Stock {f.stockTn}</Badge>}
                      </span>
                    </Td>
                    <Td>
                      <span style={{ color: color.warningInk, fontWeight: 600 }}>{f.last}</span>{' '}
                      <span style={{ color: color.mut2 }}>({diasDesde(f.last, new Date())}d)</span>
                    </Td>
                    <Td style={{ color: color.mut }}>
                      {f.gn.some((g) => g.active) ? 'Activo' : 'Desactivado'}
                      {f.gn.length > 1 && <span style={{ color: color.mut2 }}> · {f.gn.length} productos</span>}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </TableWrap>
          </>
        )
      ) : gn.length === 0 ? (
        <EmptyState icon="🎉" title="No queda ningún caducado activo en Areben Gestión" hint={buscar ? 'Con este filtro no hay pendientes.' : `Nada quedó sin stock y sin vender por más de ${corte} días.`} dashed />
      ) : (
        <>
          <p style={{ fontSize: font.base, color: color.ink2, marginBottom: space[3] }}>
            <b>{gn.length}</b> {gn.length === 1 ? 'producto sigue activo' : 'productos siguen activos'} en Areben Gestión sin stock y sin vender hace más de{' '}
            <b>{corte}</b> días.
          </p>

          <Notice tone="warning" icon="⚠" style={{ marginBottom: space[3] }}>
            Verificá físicamente que no quede ninguna unidad antes de darlo de baja. Se hace en <b>Areben Gestión › Productos</b>: abrí el producto y tocá «Eliminar». Queda en «Inactivos» y se puede recuperar.
          </Notice>

          <TableWrap maxHeight={620}>
            <THead>
              <Tr>
                <Th>Producto</Th>
                <Th>Categoría</Th>
                <Th>Última venta</Th>
                <Th>Stock por depósito</Th>
              </Tr>
            </THead>
            <TBody>
              {gn.map((c) => (
                <Tr key={c.id}>
                  <Td strong style={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {c.name}
                  </Td>
                  <Td style={{ color: color.mut }}>{c.cat}</Td>
                  <Td>
                    <span style={{ color: color.warningInk, fontWeight: 600 }}>{c.last}</span>{' '}
                    <span style={{ color: color.mut2 }}>({diasDesde(c.last, new Date())}d)</span>
                  </Td>
                  <Td tall>
                    <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
                      {depositos.map((s) => (
                        <span
                          key={s}
                          style={{ fontSize: font.xs, color: color.mut, background: color.bg2, borderRadius: 6, padding: '2px 7px', whiteSpace: 'nowrap' }}
                        >
                          {s} <b style={{ color: color.ink2 }}>{c.stores[s] || 0}</b>
                        </span>
                      ))}
                    </span>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </TableWrap>
        </>
      )}
    </>
  )
}
