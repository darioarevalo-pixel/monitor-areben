'use client'

/**
 * Caja · «Gift card o DNI» (Bruno, 18-dic): USAR la gift card y el saldo a favor de una clienta es una FORMA DE PAGO del cobro. Un buscador
 * por número de tarjeta o por DNI muestra el saldo (y el vencimiento de la tarjeta) y «Usar». El buscador de productos sólo VENDE, recarga y
 * muestra el saldo de la tarjeta (`ModalGiftCard`).
 * - Número de tarjeta TIPEADO (⛔ escaneado) ⇒ encargada y PIN, como en el buscador (`useLector`).
 * - Al terminar la venta, `AvisoTarjeta`: sin saldo ⇒ «Recibile la tarjeta»; con saldo ⇒ «Saldo restante $X · Devolvele la tarjeta».
 * La plata la calcula `gift-cobro.core.js` y los saldos los cuidan la base (tarjeta) y el motor (saldo a favor): acá ⛔ se decide nada.
 */

import { useEffect, useRef, useState } from 'react'
import { Button, Icono, Input, Modal, Notice, color, font, radius, space, weight } from '@/components/ui'
import { ModalPinEncargada } from '@/components/caja/ModalSinStock'
import { leerGiftCard, leerSaldoCaja, type GiftLeida } from '@/lib/caja/cliente'
import { normalizarCodigo, pareceGift } from '@/lib/caja/gift.core.js'
import { useLector } from '@/lib/caja/lector'
import { plata } from '@/lib/caja/ticket'

/** Una tarjeta o un saldo a favor con que se paga. El saldo lleva `doc` (y su clave es `DNI<doc>`, sólo para la pantalla). */
export type UsoDeSaldo = { codigo: string; fin: string; saldo: number; vence: string | null; doc?: string; nombre?: string }

const dia = (iso: string) => iso.split('-').reverse().join('/')
const QUE_PASA: Partial<Record<GiftLeida['estado'], string>> = {
  inactiva: 'Sin vender: no tiene saldo.',
  pendiente: 'Espera que se confirme el pago de su venta.',
  anulada: 'Anulada: no se puede usar.',
  vencida: 'Vencida: no se puede usar.',
  agotada: 'Sin saldo.',
}
type Hallada = { tipo: 'gift'; codigo: string; gift: GiftLeida } | { tipo: 'cliente'; doc: string; nombre: string; saldo: number }

function BuscarGiftODni({ yaUsadas, onUsar, onCerrar }: { yaUsadas: string[]; onUsar: (u: UsoDeSaldo) => void; onCerrar: () => void }) {
  const [texto, setTexto] = useState('')
  const [h, setH] = useState<Hallada | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [buscando, setBuscando] = useState(false)
  const [tipeada, setTipeada] = useState<{ codigo: string; error: string | null; enviando: boolean } | null>(null)
  const { anotarTecla, fueElLector } = useLector()
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { ref.current?.focus() }, [])

  async function buscar() {
    const t = texto.trim()
    const escaneado = fueElLector(t)
    if (!t || buscando) return
    setError(null)
    setH(null)
    setBuscando(true)
    try {
      if (pareceGift(t)) {
        const codigo = normalizarCodigo(t)
        if (yaUsadas.includes(codigo)) return setError('Esa gift card ya está en el cobro.')
        if (!escaneado) return setTipeada({ codigo, error: null, enviando: false })
        const r = await leerGiftCard(codigo)
        return setH({ tipo: 'gift', codigo, gift: r.gift })
      }
      const doc = t.replace(/\D/g, '')
      if (!/^\d{7,8}$/.test(doc)) return setError('Escribí el DNI (7 u 8 números) o escaneá la gift card.')
      if (yaUsadas.includes(`DNI${doc}`)) return setError('El saldo de ese DNI ya está en el cobro.')
      const r = await leerSaldoCaja(doc)
      if (!r.cliente) return setError(`Ninguna clienta con el DNI ${doc}.`)
      setH({ tipo: 'cliente', doc, nombre: r.cliente.nombre, saldo: r.saldo })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBuscando(false)
    }
  }
  async function autorizar(encargada: { persona: string; pin: string }) {
    if (!tipeada) return
    const { codigo } = tipeada
    setTipeada({ codigo, error: null, enviando: true })
    try {
      const r = await leerGiftCard(codigo, encargada)
      setTipeada(null)
      setH({ tipo: 'gift', codigo, gift: r.gift })
    } catch (e) {
      setTipeada({ codigo, error: (e as Error).message, enviando: false })
    }
  }

  const usable = !!h && (h.tipo === 'cliente' ? h.saldo > 0 : h.gift.estado === 'activa' && h.gift.saldo > 0)
  function usar() {
    if (!h || !usable) return
    if (h.tipo === 'gift') onUsar({ codigo: h.codigo, fin: h.gift.fin, saldo: h.gift.saldo, vence: h.gift.vence })
    else onUsar({ codigo: `DNI${h.doc}`, fin: h.nombre, saldo: h.saldo, vence: null, doc: h.doc, nombre: h.nombre })
  }
  const aviso = h ? (h.tipo === 'gift' ? QUE_PASA[h.gift.estado] : h.saldo > 0 ? null : 'Sin saldo a favor.') : null
  return (
    <>
      <Modal
        abierto
        onCerrar={onCerrar}
        titulo="Gift card o DNI"
        pie={
          <>
            <Button variant="outline" onClick={onCerrar}>Cerrar</Button>
            {usable && <Button tone="brand" variant="solid" onClick={usar}>Usar</Button>}
          </>
        }
      >
        <div style={{ display: 'grid', gap: space[3] }}>
          <div style={{ display: 'flex', gap: space[2] }}>
            <Input
              ref={ref}
              value={texto}
              placeholder="DNI o número de gift card"
              autoComplete="off"
              onChange={(e) => { anotarTecla(e.target.value); setTexto(e.target.value) }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                e.preventDefault()
                if (h && usable && texto.trim() === '') return usar()
                void buscar()
              }}
              style={{ fontSize: 17, height: 46, flex: 1 }}
            />
            <Button tone="brand" variant="solid" disabled={buscando} onClick={() => void buscar()} style={{ height: 46 }}>Buscar</Button>
          </div>
          {error && <Notice tone="warning">{error}</Notice>}
          {h && (
            <div style={{ display: 'grid', gap: space[1], padding: space[3], borderRadius: radius.lg, border: `1px solid ${color.line}` }}>
              <span style={{ fontSize: font.sm, color: color.mut }}>{h.tipo === 'gift' ? `Gift card ${h.gift.fin}` : `${h.nombre} · DNI ${h.doc}`}</span>
              <strong style={{ fontSize: font['3xl'], fontWeight: weight.heavy, color: color.ink, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>{plata(h.tipo === 'gift' ? h.gift.saldo : h.saldo)}</strong>
              {h.tipo === 'gift' && h.gift.vence && h.gift.estado !== 'pendiente' && h.gift.estado !== 'inactiva' && (
                <span style={{ fontSize: font.sm, color: color.mut }}>{h.gift.estado === 'vencida' ? 'Venció el' : 'Válida hasta el'} {dia(h.gift.vence)}</span>
              )}
              {aviso && <Notice tone="warning">{aviso}</Notice>}
            </div>
          )}
        </div>
      </Modal>
      {tipeada && (
        <ModalPinEncargada boton="Autorizar" error={tipeada.error} enviando={tipeada.enviando} onAutorizar={(e) => { void autorizar(e) }} onCerrar={() => { setTipeada(null); ref.current?.focus() }}>
          El número de la gift card se escribió a mano. Con la tarjeta en la mano, escaneala; si el lector no la lee, autoriza la encargada.
        </ModalPinEncargada>
      )}
    </>
  )
}

/** La tarjeta de «Gift card o DNI», junto a las formas de pago del cobro. */
export function BotonGiftODni({ yaUsadas, onUsar }: { yaUsadas: string[]; onUsar: (u: UsoDeSaldo) => void }) {
  const [abierto, setAbierto] = useState(false)
  return (
    <>
      <button
        type="button"
        className="caja-tarjeta"
        onClick={() => setAbierto(true)}
        style={{ height: 'auto', display: 'flex', alignItems: 'center', gap: space[3], textAlign: 'left', padding: space[3], borderRadius: radius.lg, border: `2px solid ${color.line}`, background: color.surface, cursor: 'pointer' }}
      >
        <span style={{ display: 'grid', placeItems: 'center', width: 40, height: 40, borderRadius: radius.md, background: color.warningBg, color: color.warningInk, flexShrink: 0 }}>
          <Icono nombre="tarjeta" size={22} />
        </span>
        <span style={{ flex: 1, minWidth: 0, display: 'grid', gap: space[0.5] }}>
          <span style={{ fontSize: font.md, fontWeight: weight.semibold, color: color.ink }}>Gift card o DNI</span>
          <span style={{ fontSize: font.xs, color: color.mut }}>DNI o número de tarjeta</span>
        </span>
      </button>
      {abierto && <BuscarGiftODni yaUsadas={yaUsadas} onCerrar={() => setAbierto(false)} onUsar={(u) => { onUsar(u); setAbierto(false) }} />}
    </>
  )
}

/** Qué hacer con la tarjeta después de cobrar: una por vez. */
export function AvisoTarjeta({ tarjeta, onCerrar }: { tarjeta: { fin: string; restante: number }; onCerrar: () => void }) {
  const sin = !(tarjeta.restante > 0.004)
  return (
    <Modal abierto onCerrar={onCerrar} titulo={sin ? 'Tarjeta sin saldo' : `Saldo restante ${plata(tarjeta.restante)}`} pie={<Button tone="brand" variant="solid" autoFocus onClick={onCerrar}>Cerrar</Button>}>
      <div style={{ display: 'flex', alignItems: 'center', gap: space[3], fontSize: font.xl, fontWeight: weight.semibold, color: color.ink }}>
        <Icono nombre="tarjeta" size={28} />
        {sin ? `Recibile la tarjeta ${tarjeta.fin}.` : `Devolvele la tarjeta ${tarjeta.fin}.`}
      </div>
    </Modal>
  )
}
