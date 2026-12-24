'use client'

import { useState } from 'react'
import { Button, Field, Input, Modal, Select, space } from '@/components/ui'
import type { DestinoRetiradas, Funda, ParedBdi } from '@/lib/exhibicion-bdi/cliente'
import { cambioDeLugar, disenosParaElegir, variantesParaElegir, type FilaCambio } from '@/lib/exhibicion-bdi/vista'

/** Los cuatro diálogos comparten el pie. Se montan sólo abiertos: cada apertura arranca de cero. */
function Dialogo({ titulo, boton, puede = true, ocupado, onCerrar, onGuardar, children }: {
  titulo: string; boton: string; puede?: boolean; ocupado: boolean; onCerrar: () => void; onGuardar: () => void; children: React.ReactNode
}) {
  return (
    <Modal abierto onCerrar={onCerrar} titulo={titulo} pie={<>
      <Button onClick={onCerrar}>Cancelar</Button>
      <Button variant="solid" tone="brand" loading={ocupado} disabled={!puede || ocupado} onClick={onGuardar}>{boton}</Button>
    </>}>
      <div style={{ display: 'grid', gap: space[3] }}>{children}</div>
    </Modal>
  )
}
type Base = { ocupado: boolean; onCerrar: () => void }

export function ElegirFunda({ pared, filas, lugar, onGuardar, ...base }: Base & { pared: ParedBdi; filas: FilaCambio[]; lugar: string; onGuardar: (f: Funda) => void }) {
  const actual = pared.lugares.find((l) => l.lugar === lugar)?.funda ?? null
  const pedido = cambioDeLugar(filas, lugar)?.entra ?? null
  const disenos = disenosParaElegir(pared, filas, lugar)
  const [p, setP] = useState(() => (disenos.some((d) => d.id === pedido?.p) ? pedido!.p : disenos[0]?.id ?? 0))
  const [t, setT] = useState<number | null>(pedido?.t ?? null)
  const d = disenos.find((x) => x.id === p)
  const variantes = d ? variantesParaElegir(d, actual) : []
  const elegida = variantes.find((v) => v.t === t) ?? variantes[0]
  return (
    <Dialogo {...base} titulo={`${actual ? 'Cambiar funda' : 'Elegir funda'} · ${lugar}`} boton="Guardar" puede={!!elegida} onGuardar={() => elegida && onGuardar({ p, t: elegida.t })}>
      <Field label="Diseño">
        <Select value={p} onChange={(e) => { setP(Number(e.target.value)); setT(null) }}>
          {disenos.map((x) => <option key={x.id} value={x.id}>{[x.nombre, x.color, `${x.total} en Depósito`].filter(Boolean).join(' · ')}</option>)}
        </Select>
      </Field>
      <Field label="Celular">
        <Select value={elegida?.t ?? ''} onChange={(e) => setT(Number(e.target.value))}>
          {variantes.map((v) => <option key={v.t} value={v.t}>{v.celular} · {v.dep} en Depósito</option>)}
        </Select>
      </Field>
    </Dialogo>
  )
}

export function NuevoAjuste({ lugar, nombre, onGuardar, ...base }: Base & { lugar: string; nombre: string; onGuardar: (m: 'fallado' | 'faltante') => void }) {
  const [motivo, setMotivo] = useState<'fallado' | 'faltante'>('fallado')
  return (
    <Dialogo {...base} titulo={`Nuevo ajuste · ${lugar}`} boton="Guardar" onGuardar={() => onGuardar(motivo)}>
      <div>{nombre}<br />Exhibición − 1</div>
      <Field label="Motivo">
        <Select value={motivo} onChange={(e) => setMotivo(e.target.value as typeof motivo)}><option value="fallado">Fallado</option><option value="faltante">Faltante</option></Select>
      </Field>
    </Dialogo>
  )
}

export function TransferirRetiradas({ unidades, onGuardar, ...base }: Base & { unidades: number; onGuardar: (d: DestinoRetiradas) => void }) {
  const [destino, setDestino] = useState<DestinoRetiradas | ''>('')
  return (
    <Dialogo {...base} titulo={`Transferir retiradas (${unidades})`} boton="Transferir" puede={!!destino} onGuardar={() => destino && onGuardar(destino)}>
      <Field label="Destino">
        <Select value={destino} onChange={(e) => setDestino(e.target.value as typeof destino)}><option value="" disabled>Elegí el destino</option><option value="deposito_minorista">Depósito</option><option value="local">Local</option></Select>
      </Field>
    </Dialogo>
  )
}

export function Configurar({ stockMinimo, onGuardar, ...base }: Base & { stockMinimo: number; onGuardar: (n: number) => void }) {
  const [n, setN] = useState(String(stockMinimo))
  const vale = /^\d{1,3}$/.test(n)
  return (
    <Dialogo {...base} titulo="Configurar" boton="Guardar" puede={vale} onGuardar={() => onGuardar(Number(n))}>
      <Field label="Diseño: se cambia con este stock o menos en Depósito"><Input type="number" min={0} max={999} value={n} invalid={!vale} onChange={(e) => setN(e.target.value)} /></Field>
    </Dialogo>
  )
}
