'use client'

/**
 * 📅 «Cobros de hoy», arriba de la solapa Agenda (Darío 30-nov): los pedidos con una fecha de pago que vence hoy o ya pasó y
 * todavía deben esa parte. Las fechas se anotan en la hoja del pedido (`FechasDePago`); cuando el pago entra al ERP, el
 * renglón se va solo. Vacío ⇒ ⛔ se dibuja. Tocar el nombre abre la ficha; «💬 Cobrar» copia el mensaje.
 */
import { useEffect, useState } from 'react'
import { leerCobrosAgendados, type CobroAgendado } from '@/lib/erp/cliente'
import { codigoPedido } from '@/lib/erp/codigos.core.js'
import { copiarAlPortapapeles } from '@/lib/portapapeles'
import { color } from '@/components/ui/tokens'
import { useCuentaPrendida } from './CuentaCorriente'
import { Bloque, BotonChat, BotonPaso, Renglon } from './pasos-pedido'

const plata = (n: number) => '$' + Math.round(n).toLocaleString('es-AR')
const diaMes = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`

/** El mensaje para cobrarle (sin tildes, como los otros del panel). */
export function mensajeCobroAgendado(c: Pick<CobroAgendado, 'numero' | 'monto' | 'dias' | 'fecha'>): string {
  return c.dias > 0
    ? `Hola! Te recuerdo que el ${diaMes(c.fecha)} vencio el pago de tu pedido ${codigoPedido(c.numero)} por ${plata(c.monto)}`
    : `Hola! Te recuerdo que hoy vence el pago de tu pedido ${codigoPedido(c.numero)} por ${plata(c.monto)}`
}

export function CobrosDeHoy({ activa, onAbrirChat, onVerFicha, onCuantos }: {
  /** La solapa está a la vista: se vuelve a leer al entrar. */ activa: boolean
  onAbrirChat: (id: number, tel: string) => void
  onVerFicha: (id: number, tel: string) => void
  onCuantos?: (n: number) => void
}) {
  const prendido = useCuentaPrendida()
  const [cobros, setCobros] = useState<CobroAgendado[]>([])
  const [copiado, setCopiado] = useState<number | null>(null)
  useEffect(() => {
    // Se lee al montar (para el número de la solapa) y otra vez cada vez que se entra a Agenda.
    if (!prendido || (!activa && cobros.length)) return
    let vivo = true
    leerCobrosAgendados().then((r) => { if (vivo) setCobros(r.prendido ? r.cobros : []) }).catch(() => {})
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `cobros` sólo decide si hace falta la primera lectura
  }, [prendido, activa])
  useEffect(() => { onCuantos?.(cobros.length) }, [cobros, onCuantos])
  if (!cobros.length) return null
  const cobrar = async (c: CobroAgendado) => {
    const ok = await copiarAlPortapapeles(mensajeCobroAgendado(c))
    setCopiado(ok ? c.numero : null)
    if (ok) setTimeout(() => setCopiado(null), 1400)
  }
  return (
    <Bloque titulo="Cobros de hoy" tono="rojo" detalle={`${cobros.length} · ${plata(cobros.reduce((a, c) => a + c.monto, 0))}`}>
      {cobros.map((c) => (
        <Renglon key={c.numero} nombre={c.cliente} onTocar={c.telefono ? () => onVerFicha(0, c.telefono as string) : undefined} tituloTocar="Ver la ficha"
          detalle={<>{codigoPedido(c.numero)} · {plata(c.monto)} · {c.dias > 0 ? <b style={{ color: color.dangerInk }}>Atrasado {c.dias} {c.dias === 1 ? 'día' : 'días'}</b> : 'Hoy'}</>}
          botones={<>
            <BotonPaso onClick={() => cobrar(c)} title="Copiar el mensaje para cobrarle">{copiado === c.numero ? '✓ Copiado' : '💬 Cobrar'}</BotonPaso>
            <BotonChat tel={c.telefono ?? ''} nombre={c.cliente} onAbrir={() => c.telefono && onAbrirChat(0, c.telefono)} />
          </>} />
      ))}
    </Bloque>
  )
}
