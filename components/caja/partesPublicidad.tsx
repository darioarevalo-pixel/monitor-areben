'use client'

/**
 * El estado «Publicidad» del POS (Bruno, 25-nov): la MISMA venta, con la persona y lo que tiene a favor, que se descuenta del total.
 * Si se lleva más, se cobra la diferencia como en una venta; si se lleva menos, lo que sobra le queda a favor. Las cuentas viven en
 * `lib/caja/publicidad.core.js` (las mismas del servidor). ⛔ «Canje»: «una sesion de fotos que te pago en ropa no es canje».
 */

import { useEffect, useState } from 'react'
import { Badge, Button, Input, Notice, Plegable, TBody, THead, TableWrap, Td, Th, Tr, color, font, space, weight } from '@/components/ui'
import { leerCanjesPos, leerPublicidadConSaldo, type CanjePos, type VentaConPublicidad } from '@/lib/caja/cliente'
import { plata } from '@/lib/caja/ticket'

/** `canje` (2-dic): el canje de bikinis tomado de Canjes; con él, la persona y lo a favor salen solos. */
export type PublicidadUI = { persona: string; aFavor: string; canje?: CanjePos | null }

const sinTildes = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^@/, '').trim()
/** Los canjes que coinciden con lo escrito (nombre, @ o CJ-): todas las palabras tienen que estar. */
function coinciden(canjes: CanjePos[], texto: string) {
  const palabras = sinTildes(texto).split(/\s+/).filter(Boolean)
  if (!palabras.length) return []
  return canjes.filter((k) => {
    const donde = sinTildes(`${k.nombre} ${k.instagram ?? ''} ${k.numero}`)
    return palabras.every((w) => donde.includes(w))
  }).slice(0, 6)
}

/** «4 fundas» en BDI, «2 bikinis» en Zattia. */
const cuantas = (k: CanjePos, n: number) => (k.fundas != null ? `${n} ${n === 1 ? 'funda' : 'fundas'}` : `${n} ${n === 1 ? 'bikini' : 'bikinis'}`)

export function BandaPublicidad({ p, onCambio, onSalir, trabajando, canjeLleva, fundas }: { p: PublicidadUI; onCambio: (p: PublicidadUI) => void; onSalir: () => void; trabajando: boolean; /** Con un canje: lo a favor que sale de las bikinis del ticket. */ canjeLleva?: { aFavor: number; lleva: number } | null; /** Un canje de fundas de BDI (22-dic). */ fundas?: { lleva: number; deMas: number } | null }) {
  // El canje de bikinis (Bruno, 2-dic): «al poner el nombre, que traiga solo lo acordado». Los canjes salen de Cupones › Canjes.
  const [canjes, setCanjes] = useState<CanjePos[] | null>(null)
  const [errorCanjes, setErrorCanjes] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    leerCanjesPos()
      .then((d) => vivo && setCanjes(d.canjes))
      .catch((e) => vivo && setErrorCanjes((e as Error).message))
    return () => {
      vivo = false
    }
  }, [])
  const k = p.canje ?? null
  const sugeridos = !k && canjes ? coinciden(canjes, p.persona) : []
  if (k) {
    const bk = (n: number) => cuantas(k, n)
    return (
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: `${space[2]}px ${space[4]}px`, padding: `${space[2]}px ${space[4]}px`, background: color.brandBg, borderBottom: `1px solid ${color.brandBorder}`, color: color.brand }}>
        <b style={{ fontSize: font.md, fontWeight: weight.bold }}>Publicidad</b>
        <div style={{ flex: '1 1 260px', minWidth: 0, display: 'grid', gap: 2 }}>
          <span style={{ fontSize: font.md, fontWeight: weight.bold, color: color.ink }}>{k.persona}</span>
          <span style={{ fontSize: font.sm, color: color.ink2 }}>
            {`Acordado: ${bk(k.fundas ?? k.bikinis)}. `}
            {k.fundas != null ? (!fundas || fundas.lleva === 0 ? 'Escaneá las fundas que se lleva: salen en $0.' : `Se lleva ${bk(fundas.lleva)}.`) : canjeLleva == null || canjeLleva.lleva === 0 ? 'Escaneá las bikinis que se lleva: salen sin cargo.' : `Se lleva ${bk(canjeLleva.lleva)} sin cargo (${plata(canjeLleva.aFavor)}); lo demás se cobra.`}
          </span>
        </div>
        {!!fundas?.deMas && <Badge tone="warning">{`${fundas.deMas} de más: autoriza la encargada`}</Badge>}
        <Button variant="outline" onClick={() => onCambio({ persona: '', aFavor: '', canje: null })} disabled={trabajando} style={{ height: 40 }}>
          Cambiar persona
        </Button>
        <Button variant="outline" onClick={onSalir} disabled={trabajando} style={{ height: 40 }}>
          Salir de publicidad
        </Button>
      </div>
    )
  }
  // En UN renglón (Bruno, 16-dic: «achicaria lo mas que se pueda el de publicidad»): así se ven más productos del pedido.
  const rotulo = { display: 'flex', alignItems: 'center', gap: space[2], fontSize: font.sm, color: color.ink2, whiteSpace: 'nowrap' } as const
  return (
    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: `${space[1]}px ${space[3]}px`, padding: `${space[1]}px ${space[4]}px`, background: color.brandBg, borderBottom: `1px solid ${color.brandBorder}`, color: color.brand }}>
      <b style={{ fontSize: font.md, fontWeight: weight.bold }}>Publicidad</b>
      <label style={{ ...rotulo, flex: '1 1 260px', minWidth: 0 }}>
        Persona
        <Input value={p.persona} placeholder="Nombre, DNI o @instagram" maxLength={80} disabled={trabajando} onChange={(e) => onCambio({ ...p, persona: e.target.value })} style={{ height: 32, flex: 1, minWidth: 0 }} />
      </label>
      <label style={rotulo}>
        Tiene a favor
        <Input value={p.aFavor} inputMode="decimal" placeholder="$ 0" disabled={trabajando} onChange={(e) => onCambio({ ...p, aFavor: e.target.value })} style={{ height: 32, width: 110, textAlign: 'right' }} />
      </label>
      <Button size="sm" variant="outline" onClick={onSalir} disabled={trabajando} style={{ height: 32 }}>
        Salir de publicidad
      </Button>
      {errorCanjes && <span style={{ flexBasis: '100%', fontSize: font.sm, color: color.mut }}>{`No se pudo leer lo acordado de Canjes: ${errorCanjes}`}</span>}
      {sugeridos.length > 0 && (
        <div style={{ flexBasis: '100%', display: 'flex', flexWrap: 'wrap', gap: space[1] }}>
          {sugeridos.map((c) => (
            <Button key={c.id} size="sm" variant="outline" disabled={trabajando} onClick={() => onCambio({ persona: c.persona, aFavor: '', canje: c })}>
              {`${c.persona} · ${cuantas(c, c.fundas ?? c.bikinis)}`}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}

/** En el pie del pedido: lo a favor que se usó (en lugar del descuento a mano) y lo que le queda. */
export function LineasPublicidad({ persona, usado, sobra }: { persona: string; usado: number | null; sobra: number | null }) {
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: space[2], fontSize: font.md, color: color.brand }}>
        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{persona.trim() ? `A favor de ${persona.trim()}` : 'A favor'}</span>
        <b style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{usado == null ? '—' : `−${plata(usado)}`}</b>
      </div>
      {sobra != null && sobra > 0 && (
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: space[2], fontSize: font.sm }}>
          <Badge tone="info">Le queda a favor</Badge>
          <b style={{ fontVariantNumeric: 'tabular-nums', color: color.ink2 }}>{plata(sobra)}</b>
        </div>
      )}
    </>
  )
}

/** Lo que se lleva aparte de las fundas (vidrio, accesorio): se cobra, o se bonifica con el PIN de la encargada (Bruno, 22-dic). */
export function AparteDelCanje({ otros, onBonificar, trabajando }: { otros: { i: number; nombre: string; importe: number; bonificar: boolean }[]; onBonificar: (i: number, si: boolean) => void; trabajando: boolean }) {
  if (!otros.length) return null
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: space[1] }}>
      <span style={{ fontSize: font.sm, color: color.mut }}>Aparte del canje</span>
      {otros.map((o) => (
        <div key={o.i} style={{ display: 'flex', alignItems: 'center', gap: space[2], fontSize: font.sm }}>
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: color.ink2 }}>{o.nombre}</span>
          <b style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', color: o.bonificar ? color.successInk : color.ink }}>{o.bonificar ? 'Bonificado' : `Se cobra ${plata(o.importe)}`}</b>
          <Button size="sm" variant="outline" disabled={trabajando} onClick={() => onBonificar(o.i, !o.bonificar)}>
            {o.bonificar ? 'Cobrar' : 'Bonificar'}
          </Button>
        </div>
      ))}
    </div>
  )
}

/**
 * «Publicidad con saldo» (pestaña Caja; Bruno, 25-nov): a quién le sobró plata a favor en una venta con publicidad, para que lo
 * organice quien acordó el monto. Sólo se mira: ⛔ toca la cuenta de nadie.
 */
export function PublicidadConSaldo() {
  const [abierto, setAbierto] = useState(false)
  const [datos, setDatos] = useState<{ ventas: VentaConPublicidad[]; dias: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    leerPublicidadConSaldo()
      .then((d) => vivo && setDatos(d))
      .catch((e) => vivo && setError((e as Error).message))
    return () => {
      vivo = false
    }
  }, [])
  const n = datos?.ventas.length ?? 0
  const total = Math.round((datos?.ventas.reduce((s, v) => s + v.a_mano.publicidad.sobra, 0) ?? 0) * 100) / 100
  return (
    <Plegable
      variante="tarjeta"
      abierto={abierto}
      onToggle={() => setAbierto((a) => !a)}
      titulo={`Publicidad con saldo${datos ? ` · ${n}` : ''}`}
      ayuda={n > 0 ? `${plata(total)} a favor en total, para organizar con quien acordó el monto.` : 'Lo que le sobró a favor a alguien en una venta con publicidad.'}
    >
      {error && <Notice tone="danger">{error}</Notice>}
      {datos && n === 0 && <span style={{ color: color.mut, fontSize: font.base }}>{`Sin saldos a favor en los últimos ${datos.dias} días.`}</span>}
      {n > 0 && (
        <TableWrap>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <THead>
              <Tr>
                <Th>Fecha</Th>
                <Th>Persona</Th>
                <Th>Venta</Th>
                <Th align="right">Tenía</Th>
                <Th align="right">Usó</Th>
                <Th align="right">Le queda</Th>
              </Tr>
            </THead>
            <TBody>
              {datos!.ventas.map((v) => (
                <Tr key={v.id}>
                  <Td>{new Date(v.creada_en).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit' })}</Td>
                  <Td>{v.a_mano.publicidad.persona}</Td>
                  <Td>{v.erp_numero ? `#${v.erp_numero}` : v.gn_number ? `#${v.gn_number}` : 'pendiente'}</Td>
                  <Td align="right">{plata(v.a_mano.publicidad.a_favor)}</Td>
                  <Td align="right">{plata(v.a_mano.publicidad.usado)}</Td>
                  <Td align="right"><b>{plata(v.a_mano.publicidad.sobra)}</b></Td>
                </Tr>
              ))}
            </TBody>
          </table>
        </TableWrap>
      )}
    </Plegable>
  )
}
