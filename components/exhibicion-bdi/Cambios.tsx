'use client'

import { useRef, useState } from 'react'
import { Badge, Button, Card, EmptyState, Input, TableWrap, TBody, Td, Th, THead, Tr, color, font, space, weight } from '@/components/ui'
import type { ParedBdi } from '@/lib/exhibicion-bdi/cliente'
import { espera } from '@/lib/exhibicion-bdi/reglas.core.js'
import { cuentasDeCambios, siguienteCambio, type FilaCambio } from '@/lib/exhibicion-bdi/vista'
import { usePantallaAngosta } from '@/lib/movil'
import { prepararSonido } from '@/lib/sonido'
import { CeldaFunda, EtiquetaEstado, EtiquetaMotivo, FotoFunda, type Buscador } from './partes'

export type Voz = { texto: string; bien: boolean } | null

export function Cambios({ pared, filas, b, voz, ocupado, onEscanear, onEnviar, onTransferir, onElegir }: {
  pared: ParedBdi; filas: FilaCambio[]; b: Buscador; voz: Voz; ocupado: boolean
  onEscanear: (codigo: string) => void; onEnviar: () => void; onTransferir: () => void; onElegir: (lugar: string) => void
}) {
  const angosta = usePantallaAngosta()
  const n = cuentasDeCambios(filas)
  const sig = siguienteCambio(pared)
  const retirar = !!sig && espera(sig) === 'retirar'
  const funda = sig ? (retirar ? sig.sale : sig.entra) : null
  const editar = pared.puede.editar
  const pasos: [string, number][] = [['Pendientes', n.pendientes], ['Sin reemplazo', n.sinReemplazo], ['En Reposición', n.enReposicion], ['Preparadas', n.preparadas], ['Exhibidas · 7 días', n.exhibidas]]
  const titulo = n.enReposicion ? `${n.enReposicion} en Reposición` : n.pendientes ? `${n.pendientes} para enviar` : n.sinReemplazo ? `${n.sinReemplazo} sin reemplazo` : 'Sin cambios pendientes'
  const elegir = (c: FilaCambio) => (editar && c.estado === 'pendiente'
    ? <Button size="sm" style={{ marginBottom: space[1] }} disabled={ocupado} {...(c.entra ? {} : { variant: 'solid' as const, tone: 'brand' as const })} onClick={() => onElegir(c.lugar)}>{c.entra ? 'Cambiar funda' : 'Elegir reemplazo'}</Button>
    : null)

  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: space[2], marginBottom: space[3] }}>
        {pasos.map(([t, q]) => <Badge key={t} tone={q ? 'brand' : 'neutral'} subtle>{t} · {q}</Badge>)}
      </div>
      <Card style={{ padding: space[4], marginBottom: space[4], display: 'grid', gridTemplateColumns: angosta ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))', gap: space[4], alignItems: 'center' }}>
        {sig && funda ? (
          <div style={{ display: 'flex', gap: space[3], alignItems: 'center' }}>
            <strong style={{ fontSize: 26, lineHeight: 1 }}>{sig.lugar}</strong>
            <FotoFunda src={b.foto(funda)} nombre={b.diseno(funda)?.nombre ?? ''} ancho={60} />
            <div style={{ minWidth: 0 }}>
              <Badge tone={retirar ? 'danger' : 'brand'} subtle>{retirar ? 'Retirar' : 'Exhibir'}</Badge>
              <h2 style={{ margin: `${space[1]}px 0 0`, fontSize: font.xl, lineHeight: 1.25 }}>{b.diseno(funda)?.nombre ?? 'Sin stock'}</h2>
              <div>{b.variante(funda)?.celular} <span style={{ color: color.mut }}>{b.variante(funda)?.sku ?? 'Sin SKU'}</span></div>
            </div>
          </div>
        ) : <h2 style={{ margin: 0, fontSize: font.xl }}>{titulo}</h2>}
        <div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: space[2] }}>
            {editar && n.pendientes > 0 && <Button variant="solid" tone="brand" disabled={ocupado || !pared.activa} onClick={onEnviar}>Enviar a Reposición ({n.pendientes})</Button>}
            {pared.retiradas.length > 0 && <Button disabled={ocupado} onClick={onTransferir}>Transferir retiradas ({pared.retiradas.length})</Button>}
          </div>
          {sig && <Lector onEscanear={onEscanear} />}
          <p role="status" style={{ minHeight: 21, margin: `${space[2]}px 0 0`, fontWeight: weight.semibold, color: voz ? (voz.bien ? color.successInk : color.danger) : color.mut }}>{voz?.texto}</p>
        </div>
      </Card>
      {filas.length === 0 ? <EmptyState title="Sin cambios" /> : angosta ? (
        <div style={{ display: 'grid', gap: space[2] }}>
          {filas.map((c) => (
            <Card key={c.id ?? c.lugar} style={{ padding: space[3] }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: space[2], alignItems: 'center' }}>
                <strong style={{ fontSize: font.xl }}>{c.lugar}</strong><EtiquetaMotivo c={c} /><EtiquetaEstado c={c} />
              </div>
              {c.sale && <><div style={{ fontSize: font.sm, color: color.mut, marginTop: space[2] }}>Se retira</div><CeldaFunda f={c.sale} b={b} /></>}
              {c.entra && <><div style={{ fontSize: font.sm, color: color.mut, marginTop: space[2] }}>Se exhibe</div><CeldaFunda f={c.entra} b={b} /></>}
              {elegir(c)}
            </Card>
          ))}
        </div>
      ) : (
        <TableWrap>
          <THead><Tr><Th>Lugar</Th><Th>Se retira</Th><Th>Se exhibe</Th><Th>Motivo</Th><Th>Estado</Th></Tr></THead>
          <TBody>
            {filas.map((c) => (
              <Tr key={c.id ?? c.lugar}>
                <Td><strong style={{ fontSize: font.xl }}>{c.lugar}</strong></Td>
                <Td>{c.sale ? <CeldaFunda f={c.sale} b={b} /> : '—'}</Td>
                <Td>{c.entra && <CeldaFunda f={c.entra} b={b} />}{elegir(c)}</Td>
                <Td><EtiquetaMotivo c={c} /></Td>
                <Td><EtiquetaEstado c={c} /></Td>
              </Tr>
            ))}
          </TBody>
        </TableWrap>
      )}
    </>
  )
}

/** La caja del lector: escribe el código y manda Enter. ⛔ se traba mientras el anterior viaja (se encolan en la pantalla). */
function Lector({ onEscanear }: { onEscanear: (codigo: string) => void }) {
  const [texto, setTexto] = useState('')
  const caja = useRef<HTMLInputElement>(null)
  return (
    <form style={{ marginTop: space[3] }} onSubmit={(e) => {
      e.preventDefault()
      prepararSonido()
      const codigo = texto.trim()
      setTexto('')
      caja.current?.focus()
      if (codigo) onEscanear(codigo)
    }}>
      <Input ref={caja} autoFocus value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escaneá la funda" aria-label="Escaneá la funda" autoComplete="off" style={{ height: 44, fontSize: 16, width: '100%' }} />
    </form>
  )
}
