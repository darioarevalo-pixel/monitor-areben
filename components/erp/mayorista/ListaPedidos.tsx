'use client'
/** La lista de pedidos: las vistas son los pasos que faltan, con su número. */
import { useState } from 'react'
import { EmptyState, StatusPill, TableWrap, TBody, Td, Th, THead, Tr, formatMoney, type Tone } from '@/components/ui'
import { BuscadorLista, VistasLista, cuandoCorto } from '@/components/ui/PiezasLista'
import { codigoPedido, estadoDelPedido, pagoDelPedido, VISTAS_PEDIDOS } from '@/lib/erp/mayorista.core.js'
import type { PedidoMayoristaLista } from '@/lib/erp/cliente'

const plano = (x: string) => x.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

export function ListaPedidos({ pedidos, tope, onAbrir }: { pedidos: PedidoMayoristaLista[]; tope: boolean; onAbrir: (id: string) => void }) {
  const [vista, setVista] = useState('todos')
  const [q, setQ] = useState('')
  const conteo = Object.fromEntries(VISTAS_PEDIDOS.map((v) => [v.key, pedidos.filter(v.de).length]))
  const t = plano(q.trim())
  const filas = pedidos.filter(VISTAS_PEDIDOS.find((v) => v.key === vista)!.de).filter((p) => !t || plano(`${codigoPedido(p.numero)} ${p.cliente ?? ''}`).includes(t))
  return (
    <section className="may-card" style={{ overflow: 'hidden' }}>
      <VistasLista vistas={VISTAS_PEDIDOS.map((v) => [v.key, v.label] as const)} valor={vista} conteo={conteo} onCambio={setVista} />
      <div style={{ padding: '10px 16px' }}><BuscadorLista valor={q} onCambio={setQ} etiqueta="Buscar pedidos" placeholder="Pedido o cliente" /></div>
      {!filas.length ? <EmptyState title={pedidos.length ? 'No hay pedidos acá.' : 'Todavía no hay pedidos.'} /> : (
        <TableWrap>
          <THead><tr><Th>Fecha</Th><Th>Pedido</Th><Th>Cliente</Th><Th>Origen</Th><Th align="right">Unidades</Th><Th align="right">Total</Th><Th align="right">Pendiente</Th><Th>Pago</Th><Th>Estado</Th></tr></THead>
          <TBody>
            {filas.map((p) => {
              const pago = pagoDelPedido(p), estado = estadoDelPedido(p)
              return (
                <Tr key={p.id} onClick={() => onAbrir(p.id)}>
                  <Td>{cuandoCorto(p.recibido_en)}</Td>
                  <Td strong>{codigoPedido(p.numero)}</Td>
                  <Td>{p.sinCliente ? <>{p.cliente && <span style={{ marginRight: 8 }}>{p.cliente}</span>}{p.etapa !== 'anulado' && <StatusPill tone="warning" label="Falta el cliente" />}</> : p.cliente}</Td>
                  <Td>{p.origen === 'admin' ? 'Punto de venta' : 'Catálogo'}</Td>
                  <Td align="right">{p.unidades}</Td>
                  <Td align="right">{formatMoney(p.total)}</Td>
                  <Td align="right">{p.falta > 0 ? formatMoney(p.falta) : '—'}</Td>
                  <Td>{pago && <StatusPill tone={pago.tono as Tone} label={pago.texto} />}</Td>
                  <Td><StatusPill tone={estado.tono} label={estado.texto} /></Td>
                </Tr>
              )
            })}
          </TBody>
        </TableWrap>
      )}
      {tope && <div className="may-mut" style={{ padding: '10px 16px' }}>Se muestran los {pedidos.length} pedidos más nuevos.</div>}
    </section>
  )
}
