'use client'
/**
 * Posventa › resolver EN el panel (Bruno 21-dic: «ver y resolver ahi … las opciones tienen que ser casi identicas, asi se puede hacer lo
 * mismo, pero centralizado»). ⛔ Se copia ninguna lógica: se montan las MISMAS pantallas de origen —la ficha de la venta (falla y cambio
 * con envío) y la ventana de Stock › A recibir—, con los mismos permisos. Lo que se hace acá queda igual que hecho desde la ficha.
 */
import { useEffect, useState } from 'react'
import { Button, Modal, Notice, Esqueleto } from '@/components/ui'
import { useSesion } from '@/components/SesionProvider'
import { FichaVenta } from '@/components/erp/ventas/FichaVenta'
import { VentanaARecibir, type AccionVuelta } from '@/components/erp/stock/ARecibir'
import { veDevolucion } from '@/lib/erp/devolucion.core.js'
import { leerVentaDeLista, type AbrirPosventa, type FilaVentaLista, type Incidencia, type MarcaErp, type QueSabeElMotor } from '@/lib/erp/cliente'
import { MARCAS_CAMBIO_ENVIO, veCambioEnvio, veRetiro } from '@/lib/erp/cambio-envio.core.js'
import { MARCAS_FALLA_ENVIO, veFallaEnvio } from '@/lib/erp/falla-envio.core.js'
import { ReclamoEnPanel } from '@/components/reclamos/Reclamos'
import { puedeVer } from '@/lib/permisos'
import { numeroReclamo } from '@/lib/erp/posventa.core.js'
import { veRedespacho } from '@/lib/erp/redespacho.core.js'

type IrACaja = (que: 'cambio' | 'factura', ventaId?: string, falla?: Parameters<React.ComponentProps<typeof FichaVenta>['irACaja']>[2]) => void

/**
 * La fila de la venta se empieza a leer al abrir el DETALLE del caso (`precargarVenta`), ⛔ al tocar «Revisar falla»: mientras se lee
 * el detalle ya viene en camino. Vale 60 s; después se lee de nuevo (lo hecho en la ficha la cambia).
 */
const precargas = new Map<string, { en: number; p: ReturnType<typeof leerVentaDeLista> }>()
export function precargarVenta(marca: MarcaErp, id: string) {
  const k = `${marca}/${id}`, c = precargas.get(k)
  if (c && Date.now() - c.en < 60_000) return c.p
  const p = leerVentaDeLista(marca, id)
  p.catch(() => precargas.delete(k))
  precargas.set(k, { en: Date.now(), p })
  return p
}

/** La ficha de la venta, la MISMA de Ventas, con su fila leída sola (`venta-una`: ⛔ la lista del día, que tardaba ~7-10 s). */
export function FichaEnPanel({ marca, abrir, irACaja, onIr, onCerrar, onCambio }: {
  marca: MarcaErp; abrir: Extract<AbrirPosventa, { a: 'venta' }>; irACaja?: IrACaja; onIr?: (a: AbrirPosventa) => void
  onCerrar: () => void; onCambio: (aviso: string) => void
}) {
  const { perfil } = useSesion()
  const [datos, setDatos] = useState<{ fila: FilaVentaLista | null; puede: QueSabeElMotor } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [hecho, setHecho] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    // La primera vez, lo precargado al abrir el detalle; al releer (algo cambió en la ficha), de nuevo.
    ;(version === 0 ? precargarVenta(marca, abrir.id) : leerVentaDeLista(marca, abrir.id))
      .then((d) => { if (vivo) setDatos({ fila: d.filas.find((f: FilaVentaLista) => f.id === abrir.id) ?? null, puede: d.puede }) })
      .catch((e) => { if (vivo) setError((e as Error).message) })
    return () => { vivo = false }
  }, [marca, abrir.id, version])
  const conEnvio = MARCAS_CAMBIO_ENVIO.includes(marca) && veCambioEnvio(perfil)
  const conFalla = MARCAS_FALLA_ENVIO.includes(marca) && veFallaEnvio(perfil)
  // El REDESPACHO y su reclamo (Bruno 21-dic): Administración lo completa desde acá.
  const conRedespacho = conEnvio && veRedespacho(perfil)
  const conDevolucion = veDevolucion(perfil)
  const enVentas = () => { onCerrar(); onIr?.(abrir) }
  if (error || (datos && !datos.fila)) {
    return (
      <Modal abierto onCerrar={onCerrar} variante="pos" titulo={`Venta ${abrir.numero ?? ''}`} pie={<><Button variant="outline" onClick={onCerrar}>Cerrar</Button>{onIr && <Button variant="solid" tone="brand" onClick={enVentas}>Abrir en Ventas</Button>}</>}>
        <Notice tone="danger">{error ?? 'No se encontró la venta.'}</Notice>
      </Modal>
    )
  }
  if (!datos) return <Modal abierto onCerrar={onCerrar} variante="pos" titulo={`Venta ${abrir.numero ?? ''}`}><Esqueleto forma="tarjetas" filas={3} /></Modal>
  return (
    <FichaVenta marca={marca} fila={datos.fila!} puede={datos.puede} conEnvio={conEnvio} conFalla={conFalla} conRedespacho={conRedespacho} conDevolucion={conDevolucion} conRetiro={conEnvio && veRetiro(perfil)} version={version}
      onCerrar={onCerrar} hecho={hecho} cerrarHecho={() => setHecho(null)} onCambio={(aviso) => { onCambio(aviso); setHecho(aviso); setVersion((v) => v + 1) }}
      // Cobrar y editar viven en la lista de Ventas: se abren allá, con la venta.
      abrirVentana={enVentas} irACaja={(que, id, falla) => { onCerrar(); irACaja?.(que, id, falla) }} />
  )
}

/** Reclamos (Post-venta › Reclamos, Administración) puede abrirse acá: el mismo permiso que esa pestaña (`postventa`). */
export const puedeAbrirReclamo = (perfil: Parameters<typeof puedeVer>[0], marca: MarcaErp) => puedeVer(perfil, marca, 'postventa')

/** Post-venta › Reclamos: la MISMA pantalla de Administración, con el reclamo solo (la fila, sus botones y el detalle abierto). */
export function ReclamoPanel({ id, onCerrar }: { id: number; onCerrar: (cambio: boolean) => void }) {
  const [cambio, setCambio] = useState(false)
  return (
    <Modal abierto ancho="xl" onCerrar={() => onCerrar(cambio)} titulo={`Reclamo ${numeroReclamo(id)}`} pie={<Button variant="outline" onClick={() => onCerrar(cambio)}>Cerrar</Button>}>
      <ReclamoEnPanel id={id} onCambio={() => setCambio(true)} />
    </Modal>
  )
}

/** Stock › A recibir: la MISMA ventana (Recibir / No volvió), con la venta que trajo el panel. */
export function ARecibirEnPanel({ marca, i, accion, onCerrar, onHecho }: { marca: MarcaErp; i: Incidencia; accion: AccionVuelta; onCerrar: () => void; onHecho: (m: string) => void }) {
  const { perfil } = useSesion()
  if (!i.vuelta) return null
  return <VentanaARecibir marca={marca} venta={i.vuelta} accion={accion} depositos={i.depositos ?? []} usuario={perfil?.name ?? null} onCerrar={onCerrar} onHecho={onHecho} />
}
