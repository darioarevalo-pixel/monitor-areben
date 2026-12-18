'use client'

/**
 * Sesión de fotos con la forma del POS (PR 2, 13-dic-2026): pantalla completa como Reposición, «‹ Monitor» vuelve al
 * inicio. Tres vistas: la lista, una solicitud y la nueva solicitud. Las reglas viven en `lib/sesionfotos/pos.ts`.
 *
 * ⛔ Solicitudes internas sigue con `SolicitudesInner` (`../SesionFotos.tsx`), que ⛔ se toca. Las sesiones, la ficha de
 * la modelo y los outfits quedan ocultos acá, con su código entero.
 * ⚠️ Cerrar una preparación crea la salida en Areben Gestión por URL absoluta a PRODUCCIÓN, también desde localhost.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useSesion } from '@/components/SesionProvider'
import { useDatosMonitor } from '@/components/fundas/useDatosMonitor'
import { esAdmin, puedeSub } from '@/lib/permisos'
import { puedePedir } from '@/lib/solicitudes/overview'
import { construirMapaBc } from '@/lib/sesionfotos/escaneo'
import { mapaDeCodigos, vincularSolicitudes } from '@/lib/sesionfotos/vincular'
import { tomarPuenteFotos, tomarVerSolicitud, type SeleccionFotos } from '@/lib/sesionfotos/puente'
import { estadoLado, ladosConItems, PALABRAS, quienPos, type SolicitudPos } from '@/lib/sesionfotos/pos'
import { lineaDe, type Linea } from '@/lib/lineas'
import type { Solicitud } from '@/lib/sesionfotos/tipos'
import type { DatosETL } from '@/lib/etl/tipos'
import { BarraRepo } from '@/components/reposicion/partes'
import { Modal, SelectorLinea, color, font, space, useToast } from '@/components/ui'
import { useSesionFotos } from '../useSesionFotos'
import { useTnImages } from '@/components/productos/useTnImages'
import { imagenDe } from '@/lib/tn'
import { useAccionesPos } from './useAccionesPos'
import { ListaPos } from './ListaPos'
import { SolicitudPos as VistaSolicitud } from './SolicitudPos'
import { NuevaPos } from './NuevaPos'
import { VariasPos } from './VariasPos'
import { ESTILOS, IconoCamara, IconoInfo, LADO } from './partes'

const COMO_DEV: Record<string, { admin: boolean; funciones: string[]; puedePedir: boolean }> = {
  marketing: { admin: false, funciones: ['marketing'], puedePedir: true },
  local: { admin: false, funciones: ['local'], puedePedir: false },
  deposito: { admin: false, funciones: ['deposito'], puedePedir: false },
  administracion: { admin: false, funciones: ['administracion'], puedePedir: true },
}

export function SesionFotosPos() {
  const { datos, linea, setLinea, lineas } = useDatosMonitor({ porLinea: true })
  const [info, setInfo] = useState(false)
  return (
    <div className="sfp-pantalla">
      <style>{ESTILOS}</style>
      <Contenido key={linea} linea={linea} datos={datos} onInfo={() => setInfo(true)} selector={<SelectorLinea oscuro linea={linea} lineas={lineas} onChange={setLinea} />} />
      <Modal abierto={info} onCerrar={() => setInfo(false)} titulo="Cómo se usa" pie={<button type="button" className="sfp-bp" onClick={() => setInfo(false)}>Cerrar</button>}>
        <div style={{ display: 'grid', gap: 10, fontSize: 13.5, color: color.ink2, lineHeight: 1.5 }}>
          <p style={{ margin: 0 }}>
            <b>Marketing</b> pide: «+ Nueva solicitud», busca o escanea los productos y escribe el motivo. Cada producto sale del lado donde hay stock.
          </p>
          <p style={{ margin: 0 }}>
            <b>Depósito y Local</b> preparan su lado: escanean cada producto y aprietan «Cerrar preparación». Ahí sale la salida en Areben Gestión con lo escaneado; lo que no apareció queda como «No encontrado» y Administración verifica el stock.
          </p>
          <p style={{ margin: 0 }}>
            Cuando vuelve de la sesión, se escanea en «Recibir»: cada producto entra al stock del Destino. Administración elige el Destino y cierra la recepción; lo que no volvió queda en «Sin devolver». Si vuelven varias solicitudes juntas: «{PALABRAS.seleccionarVarias}», en Preparadas.
          </p>
        </div>
      </Modal>
    </div>
  )
}

function Contenido({ linea, datos, selector, onInfo }: { linea: Linea; datos: DatosETL | null; selector: React.ReactNode; onInfo: () => void }) {
  const sf = useSesionFotos(linea)
  const { perfil, marca } = useSesion()
  const toast = useToast()
  const admin = esAdmin(perfil)
  // Sólo en desarrollo: `?como=marketing|local|deposito|administracion` para caminar los cuatro roles con un solo ingreso.
  // En producción `COMO_DEV` ⛔ existe y se usa el perfil de verdad.
  const [como] = useState(() => (process.env.NODE_ENV === 'development' && typeof window !== 'undefined' ? COMO_DEV[new URLSearchParams(window.location.search).get('como') ?? ''] : undefined))
  const quien = useMemo(() => quienPos(como ?? { admin, funciones: (perfil?.funcion ?? []) as string[], puedePedir: puedePedir(perfil) }), [admin, perfil, como])
  const usuario = perfil?.name ?? ''
  const variantes = useMemo(() => datos?.allVariantes ?? [], [datos])
  const mapaBc = useMemo(() => construirMapaBc(variantes), [variantes])
  const acciones = useAccionesPos(sf, linea)
  // Las fotos salen de Tienda Nube por SKU (o nombre), como en Reposición. 🔴 Zattia y Stunned tienen cada una su Tienda
  // Nube y una solicitud de Zattia trae productos de Stunned (medido el 13-dic: 32 renglones `STU-…` sin foto en Zattia)
  // ⇒ cada producto se busca primero en la tienda de SU línea (por el SKU) y después en la otra.
  const tnIdx = useTnImages(linea)
  const tnHermana = useTnImages(linea === 'zattia' ? 'stunned' : linea === 'stunned' ? 'zattia' : linea)
  const fotoDe = useCallback(
    (x: { sku?: string | null; nombre: string }) => {
      const clave = { sku: x.sku || null, name: x.nombre }
      const propia = linea === 'bdi' || lineaDe('zattia', x.sku) === linea
      const [primero, segundo] = propia ? [tnIdx, tnHermana] : [tnHermana, tnIdx]
      return (primero && imagenDe(clave, primero)) || (segundo && segundo !== primero ? imagenDe(clave, segundo) : null) || null
    },
    [tnIdx, tnHermana, linea],
  )
  const persistir = sf.persistir as unknown as (m: (l: SolicitudPos[]) => SolicitudPos[], o?: { silencioso?: boolean }) => Promise<boolean>
  const data = (sf.data ?? null) as SolicitudPos[] | null

  // Los ítems que entraron sin producto se vinculan solos cuando el catálogo los alcanza (una vez por carga).
  const mapaCodigos = useMemo(() => mapaDeCodigos(variantes), [variantes])
  const yaVinculo = useRef(false)
  useEffect(() => {
    if (yaVinculo.current || !variantes.length || !sf.data) return
    if (!vincularSolicitudes(sf.data, mapaCodigos).cambios) return
    yaVinculo.current = true
    void sf.persistir((l) => vincularSolicitudes(l, mapaCodigos).sols as Solicitud[])
  }, [sf, variantes, mapaCodigos])

  // Puentes: desde Marketing / la cola de fotos (abre la nueva ya cargada) y desde Inicio (abre una solicitud).
  const [puente] = useState<SeleccionFotos | null>(() => tomarPuenteFotos())
  const [verInicial] = useState<string | null>(() => tomarVerSolicitud())
  const [vista, setVista] = useState<{ v: 'lista'; tab?: 'preparadas' } | { v: 'nueva' } | { v: 'varias'; ids: string[] } | { v: 'sol'; id: string; modo?: 'preparar' | 'recibir' }>(() =>
    puente?.pids.length && quien.pide ? { v: 'nueva' } : verInicial ? { v: 'sol', id: verInicial } : { v: 'lista' },
  )

  const barraLista = (
    <BarraRepo
      izquierda={
        <>
          <Link href="/inicio" className="repo-tbtn" aria-label="Volver al monitor" style={{ textDecoration: 'none' }}>
            ‹ Monitor
          </Link>
          <span aria-hidden="true" style={{ width: 30, height: 30, borderRadius: 8, background: '#4f46e5', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
            <IconoCamara />
          </span>
          <div style={{ fontSize: font.xl, fontWeight: 800, color: color.sideActiveInk }}>Sesión de fotos</div>
          {selector}
        </>
      }
      derecha={
        <>
          {quien.pide && (
            <button type="button" className="repo-tbtn" onClick={() => setVista({ v: 'nueva' })} disabled={!data}>
              + Nueva solicitud
            </button>
          )}
          <button type="button" className="repo-tbtn icono" onClick={onInfo} aria-label="Cómo se usa" title="Cómo se usa">
            <IconoInfo />
          </button>
        </>
      }
    />
  )

  if (!data) {
    return (
      <>
        {barraLista}
        <div style={{ padding: space[4], color: sf.error ? color.dangerInk : color.mut2, fontSize: 13.5 }}>{sf.error ? `No se pudo leer el historial de Sesión de fotos: ${sf.error}` : 'Cargando…'}</div>
      </>
    )
  }

  if (vista.v === 'nueva') {
    return (
      <NuevaPos
        linea={linea}
        usuario={usuario}
        variantes={variantes}
        productos={datos?.allProductos ?? []}
        huerfanas={datos?.allVariantesHuerfanas ?? []}
        mapaBc={mapaBc}
        prioridad={sf.prioridad}
        desdePuente={puente}
        fotoDe={fotoDe}
        onCancelar={() => setVista({ v: 'lista' })}
        onInfo={onInfo}
        onGuardar={async (sol) => {
          const ok = await persistir((l) => [sol, ...l])
          if (!ok) return false
          // Lo que se escaneó al pedirla: el lado que quedó entero se cierra ya, con su salida (como en el prototipo).
          let actual: SolicitudPos = sol
          for (const o of ladosConItems(sol)) {
            const e = estadoLado(actual, o)
            if (e.total > 0 && e.hecho >= e.total) {
              const r = await acciones.cerrarLado(actual, o, usuario)
              if ('error' in r) {
                toast.error(`${LADO[o]}: ${r.error}`)
                break
              }
              actual = r.sol
              toast.ok(`Preparación del ${LADO[o]} cerrada.`)
            }
          }
          setVista({ v: 'sol', id: sol.id })
          return true
        }}
      />
    )
  }

  if (vista.v === 'varias') {
    return (
      <VariasPos
        ids={vista.ids}
        data={data}
        quien={quien}
        usuario={usuario}
        mapaBc={mapaBc}
        catalogoListo={!!datos}
        acciones={acciones}
        fotoDe={fotoDe}
        persistir={persistir}
        onVolver={() => setVista({ v: 'lista', tab: 'preparadas' })}
        onAbrir={(id) => setVista({ v: 'sol', id, modo: 'recibir' })}
        onInfo={onInfo}
      />
    )
  }

  if (vista.v === 'sol') {
    const s = data.find((x) => x.id === vista.id)
    if (!s) {
      return (
        <>
          {barraLista}
          <div style={{ padding: space[4], fontSize: 13.5, color: color.mut }}>
            Esa solicitud ya no está.{' '}
            <button type="button" className="sfp-bg" onClick={() => setVista({ v: 'lista' })}>
              Volver a la lista
            </button>
          </div>
        </>
      )
    }
    return (
      <VistaSolicitud
        key={s.id}
        s0={s}
        quien={quien}
        usuario={usuario}
        linea={linea}
        mapaBc={mapaBc}
        catalogoListo={!!datos}
        variantes={variantes}
        prioridad={sf.prioridad}
        puedeEditarMotivo={admin || puedeSub(perfil, marca, 'sesion-fotos', 'editar-desc')}
        puedeSacar={admin || puedeSub(perfil, marca, 'sesion-fotos', 'sacar-item') || puedeSub(perfil, marca, 'sesion-fotos', 'quitar-item')}
        modoInicial={vista.modo}
        acciones={acciones}
        fotoDe={fotoDe}
        persistir={persistir}
        onVolver={() => setVista({ v: 'lista' })}
        onInfo={onInfo}
      />
    )
  }

  return (
    <>
      {barraLista}
      <ListaPos tabInicial={vista.tab} fotoDe={fotoDe} data={data} quien={quien} linea={linea} usuario={usuario} mapaBc={mapaBc} persistir={persistir} onAbrir={(id, modo) => setVista({ v: 'sol', id, modo })} onRecibirVarias={(ids) => setVista({ v: 'varias', ids })} />
    </>
  )
}
