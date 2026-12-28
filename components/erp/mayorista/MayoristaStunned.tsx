'use client'
/**
 * Ventas › Mayorista, sólo en Stunned (Bruno 28-dic: «armar todo como si fuese un punto de venta»; maqueta aprobada ese día): cargar y
 * cobrar un pedido, y la lista con sus pasos. La puerta: `api/_erp-mayorista.js`. ⛔ Es la mayorista de BDI: ésa vive en el panel.
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, Esqueleto, Notice, Tabs, useToast } from '@/components/ui'
import { codigoPedido } from '@/lib/erp/mayorista.core.js'
import {
  cambiarPedidoMayorista, cobrarPedidoMayorista, guardarPedidoMayorista, leerCatalogoMayorista, leerPedidoMayorista, leerPedidosMayorista,
  type CatalogoMayorista, type FichaMayorista, type PedidoMayoristaLista, type PedidoParaGuardar,
} from '@/lib/erp/cliente'
import { Cobro, type PagoElegido } from './Cobro'
import { FichaPedido } from './FichaPedido'
import { ListaPedidos } from './ListaPedidos'
import { armadoDe, armadoVacio, PuntoDeVenta, type Armado } from './PuntoDeVenta'
import './mayorista.css'

const mensaje = (e: unknown) => (e instanceof Error ? e.message : 'No se pudo: volvé a intentar.')

export function MayoristaStunned({ puede }: { puede: (permiso: string) => boolean }) {
  const toast = useToast()
  const [seccion, setSeccion] = useState('nuevo')
  const [catalogo, setCatalogo] = useState<CatalogoMayorista | null>(null)
  const [lista, setLista] = useState<{ pedidos: PedidoMayoristaLista[]; tope: boolean } | null>(null)
  const [fallo, setFallo] = useState('')
  const [vuelta, setVuelta] = useState(0)
  const [nuevo, setNuevo] = useState<Armado>(armadoVacio)
  const [edicion, setEdicion] = useState<Armado | null>(null)
  const [abierta, setAbierta] = useState<{ ficha: FichaMayorista; aviso?: string } | null>(null)
  const [cobrando, setCobrando] = useState<PedidoParaGuardar | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  const releer = useCallback(() => setVuelta((v) => v + 1), [])
  useEffect(() => {
    let vivo = true
    Promise.all([leerCatalogoMayorista(), leerPedidosMayorista()])
      .then(([c, l]) => { if (vivo) { setCatalogo(c); setLista(l); setFallo('') } })
      .catch((e) => { if (vivo) setFallo(mensaje(e)) })
    return () => { vivo = false }
  }, [vuelta])

  const armado = edicion ?? nuevo

  /** Guarda el pedido y, si hay plata, la carga después: si el pago falla el pedido YA está, y se abre su ficha con el porqué. */
  async function guardar(p: PedidoParaGuardar, pago: PagoElegido | null) {
    setGuardando(true); setError('')
    try {
      const r = armado.edita ? await cambiarPedidoMayorista({ ...p, pedidoId: armado.edita.pedido.id })
        : await guardarPedidoMayorista({ ...p, clave: armado.clave, clienteId: armado.cliente!.id })
      let ficha = r.ficha, aviso = (r.avisos ?? []).join(' ')
      if (pago) {
        try { ficha = await cobrarPedidoMayorista(ficha, pago) } catch (e) { aviso = `${aviso} El pedido se guardó, pero el pago no: ${mensaje(e)}`.trim() }
      }
      if (edicion) setEdicion(null)
      else setNuevo(armadoVacio())
      setCobrando(null); setSeccion('pedidos'); setAbierta({ ficha, aviso })
      toast.ok(edicion ? `Cambios guardados en ${codigoPedido(r.numero)}.` : `Pedido ${codigoPedido(r.numero)} guardado.`)
      releer()
    } catch (e) {
      setError(mensaje(e))
      // El total de la ventana quedó viejo: se cierra, se releen los precios y el stock, y se mira de nuevo.
      setCobrando(null); releer()
    } finally { setGuardando(false) }
  }
  async function abrir(id: string) {
    try { setAbierta({ ficha: await leerPedidoMayorista(id) }) } catch (e) { toast.error(mensaje(e)) }
  }

  if (!catalogo || !lista) {
    return fallo ? <Notice tone="danger">{fallo} <Button size="sm" onClick={releer}>Reintentar</Button></Notice> : <Esqueleto />
  }
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <Tabs value={seccion} onChange={setSeccion} items={[{ key: 'nuevo', label: edicion?.edita ? `Editar ${codigoPedido(edicion.edita.pedido.numero)}` : 'Nuevo pedido' }, { key: 'pedidos', label: 'Pedidos', badge: lista.pedidos.length || undefined }]} />
      {fallo && <Notice tone="danger">{fallo} <Button size="sm" onClick={releer}>Reintentar</Button></Notice>}
      {seccion === 'nuevo' ? (
        <PuntoDeVenta key={armado.clave} catalogo={catalogo} armado={armado} guardando={guardando} error={error} onArmado={(b) => { setError(''); (edicion ? setEdicion : setNuevo)(b) }}
          onCobrar={(p) => { if (puede('cobrar')) { setError(''); setCobrando(p) } else guardar(p, null) }} onGuardar={(p) => guardar(p, null)}
          onDescartar={() => { setError(''); if (edicion) { setEdicion(null); setSeccion('pedidos') } else setNuevo(armadoVacio()) }} />
      ) : <ListaPedidos pedidos={lista.pedidos} tope={lista.tope} onAbrir={abrir} />}
      {cobrando && armado.cliente && (
        <Cobro titulo="Cobro" boton="Guardar pedido" debe={cobrando.total} cobro={catalogo.cobro} cuentaCorriente={armado.cliente.cuenta} error={error} guardando={guardando}
          onCerrar={() => setCobrando(null)} onConfirmar={(pago) => guardar(cobrando, pago)} />
      )}
      {abierta && (
        <FichaPedido key={abierta.ficha.pedido.id} ficha={abierta.ficha} aviso={abierta.aviso} puede={puede} onCerrar={() => setAbierta(null)}
          onFicha={(ficha) => { setAbierta({ ficha }); releer() }}
          onEditar={() => { setEdicion(armadoDe(abierta.ficha)); setAbierta(null); setError(''); setSeccion('nuevo') }} />
      )}
    </div>
  )
}
