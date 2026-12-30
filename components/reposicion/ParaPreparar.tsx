'use client'

/**
 * Reposición › **Para preparar** (Bruno 12-dic-2026): el espacio intermedio de todos. Administración define la lista y aprieta
 * «Enviar a preparar»; acá aparece el pedido y quien prepara aprieta **Preparar** (o Recibir, con el escaneo en Destino) «desde
 * afuera»: abre la preparación de siempre y, al transferir, queda **Preparado**. Se ven los pedidos de las tres marcas.
 * Depósito y Local ven SÓLO esta pestaña (`soloParaPreparar`). Prototipo: https://claude.ai/artifact/At5PiVonU5wBjcN8T5ZgCg.
 */

import { useCallback, useEffect, useState } from 'react'
import { leerParaPreparar, numeroMayorista, resumenArmado, trabado, vaAlDeposito, type Armado } from '@/lib/reposicion/armado'
import { codigoPedido } from '@/lib/erp/mayorista.core.js'
import { botonEscaneo, type Escaneo } from '@/lib/reposicion/escaneo'
import { ETIQUETA_LINEA } from '@/lib/lineas'
import { Button, EmptyState, Icono, Notice, color, font, space } from '@/components/ui'
import { Pastilla } from './partes'

const ORDEN = { en_curso: 0, transfiriendo: 0, revisar: 0, para_preparar: 1, transferido: 2 } as Record<string, number>
const hhmm = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '')
/** «el mar 29/12 » si ⛔ es de hoy: una lista de ayer se leía como de esta mañana (30-dic-2026). */
const diaSiNoEsHoy = (iso: string) => {
  const dia = (d: Date) => d.toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric', month: 'numeric' }).replace(',', '')
  return dia(new Date(iso)) === dia(new Date()) ? '' : `el ${dia(new Date(iso))} `
}
const productos = (n: number) => `${n.toLocaleString('es-AR')} ${n === 1 ? 'producto' : 'productos'}`

/** Los pedidos de las bases que la cuenta ve, releídos cada 30 s (lo que manda Administración aparece solo). */
export function useParaPreparar(stores: ('zattia' | 'bdi')[], vuelta: number) {
  const [pedidos, setPedidos] = useState<Armado[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sinMayorista, setSinMayorista] = useState(false)
  const clave = stores.join(',')
  const leer = useCallback(async () => {
    const r = await Promise.allSettled(clave.split(',').filter(Boolean).map((s) => leerParaPreparar(s as 'zattia' | 'bdi')))
    const ok = r.flatMap((x) => (x.status === 'fulfilled' ? x.value.pedidos : []))
    setSinMayorista(r.some((x) => x.status === 'fulfilled' && x.value.sinMayorista))
    const mal = r.find((x) => x.status === 'rejected') as PromiseRejectedResult | undefined
    setError(mal ? (mal.reason as Error).message : null)
    // Lo de un pedido mayorista, arriba de todo (Bruno 28-dic-2026): el pedido entero espera por eso.
    const espera = (a: Armado) => (numeroMayorista(a.sentido) != null && a.estado !== 'transferido' ? 0 : 1)
    setPedidos(ok.sort((a, b) => espera(a) - espera(b) || (ORDEN[a.estado] ?? 3) - (ORDEN[b.estado] ?? 3) || String(b.actualizado_en).localeCompare(String(a.actualizado_en))))
  }, [clave])
  useEffect(() => {
    void (async () => {
      await leer()
    })()
    const t = setInterval(() => void leer(), 30_000)
    return () => clearInterval(t)
  }, [leer, vuelta])
  return { pedidos, error, sinMayorista, leer }
}

export function ParaPreparar({
  pedidos,
  error,
  sinMayorista = false,
  escaneoDe,
  onPreparar,
  onImprimir,
  onResolver,
  ocupado,
}: {
  pedidos: Armado[] | null
  error: string | null
  /** No se pudo leer lo que el Local manda por los mayoristas: se dice, ⛔ una lista corta callada. */
  sinMayorista?: boolean
  escaneoDe: (a: Armado) => Escaneo
  onPreparar: (a: Armado) => void
  onImprimir: (a: Armado) => void
  onResolver: (a: Armado) => Promise<void>
  /** El pedido que se está abriendo (el botón muestra que carga). */
  ocupado: string | null
}) {
  if (pedidos === null) return <p style={{ color: color.mut, fontSize: font.md }}>Leyendo…</p>
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: space[3] }}>
      {error && (
        <Notice tone="danger" icon="⚠">
          <span title={error}>No se pudieron leer los pedidos.</span>
        </Notice>
      )}
      {sinMayorista && <Notice tone="danger" icon="⚠">No se pudieron leer los pedidos mayoristas de Stunned.</Notice>}
      {!pedidos.length ? (
        <EmptyState icon="📦" title="No hay pedidos para preparar" hint="Los manda Administración. Cuando llegue uno, aparece acá." dashed />
      ) : (
        pedidos.map((a) => <Tarjeta key={a.id} a={a} escaneo={escaneoDe(a)} onPreparar={onPreparar} onImprimir={onImprimir} onResolver={onResolver} cargando={ocupado === a.id} />)
      )}
    </div>
  )
}

function Tarjeta({ a, escaneo, onPreparar, onImprimir, onResolver, cargando }: { a: Armado; escaneo: Escaneo; onPreparar: (a: Armado) => void; onImprimir: (a: Armado) => void; onResolver: (a: Armado) => Promise<void>; cargando: boolean }) {
  const destino = escaneo === 'destino'
  const r = resumenArmado(a.pedido, a.escaneos || {})
  const mayorista = numeroMayorista(a.sentido)
  const titulo = mayorista != null ? `Mayorista ${codigoPedido(mayorista)} · ${ETIQUETA_LINEA[a.linea]}` : `${a.sentido === 'devolver' ? 'Devolución' : 'Reposición'} ${ETIQUETA_LINEA[a.linea]}`
  const camino = vaAlDeposito(a.sentido) ? 'Local → Depósito' : a.pedido.some((l) => l.exhib) ? 'Depósito → Local y Exhibición' : 'Depósito → Local'
  const hecho = a.estado === 'transferido'
  const sinConfirmar = a.estado === 'revisar' || (a.estado === 'transfiriendo' && trabado(a))
  const enCurso = a.estado === 'en_curso' || (a.estado === 'transfiriendo' && !sinConfirmar)
  const quien = a.persona ? ` · ${a.persona}` : ''
  const numeros = a.transfer?.tandas?.map((t) => (t.erp ? `T-${t.erp}` : t.transfer_id)).filter(Boolean) ?? []
  const chip = hecho ? (
    <Pastilla tono="ok">
      {destino ? 'Recibido' : 'Preparado'} {hhmm(a.cerrado_en)}
      {quien}
    </Pastilla>
  ) : sinConfirmar ? (
    <Pastilla tono="da">Transferencia sin confirmar{quien}</Pastilla>
  ) : enCurso ? (
    <Pastilla tono="br">
      En preparación{quien} · {r.escaneadas} de {r.pedidas}
    </Pastilla>
  ) : (
    <Pastilla tono="wa">{destino ? 'Para recibir' : 'Para preparar'}</Pastilla>
  )
  const detalle = hecho
    ? `${(a.transfer?.unidades ?? r.escaneadas).toLocaleString('es-AR')} de ${productos(r.pedidas)}${numeros.length ? ` · Transferencia ${numeros.join(', ')}` : ''}`
    : `${productos(r.pedidas)} · ${a.pedido.length} ${a.pedido.length === 1 ? 'variante' : 'variantes'}`
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: space[3],
        flexWrap: 'wrap',
        padding: '16px 18px',
        borderRadius: 12,
        border: `1px solid ${enCurso ? color.brandBorder : color.line}`,
        background: hecho ? color.bg2 : '#fff',
      }}
    >
      <div style={{ flex: 1, minWidth: 240 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: space[2], flexWrap: 'wrap' }}>
          <b style={{ fontSize: font.lg, color: color.ink }}>{titulo}</b>
          {chip}
        </div>
        <div style={{ fontSize: font.md, color: color.ink2, marginTop: 4 }}>
          {detalle} · {camino}
        </div>
        {mayorista != null && !hecho && <div style={{ fontSize: font.sm, color: color.mut2, marginTop: 2 }}>En una bolsa con el número {codigoPedido(mayorista)}</div>}
        {!!a.insumos?.length && <div style={{ fontSize: font.md, color: color.ink2, marginTop: 4 }}><b>Insumos</b> · {a.insumos.map((i) => `${i.cant} ${i.nombre}`).join(' · ')}</div>}
        {a.enviado && (
          <div style={{ fontSize: font.sm, color: color.mut2, marginTop: 2 }}>
            Enviado {diaSiNoEsHoy(a.enviado.en)}a las {hhmm(a.enviado.en)}
            {a.enviado.por ? ` por ${a.enviado.por}` : ''}
            {a.menos ? ` · ${productos(a.menos)} menos que al enviarla` : ''}
          </div>
        )}
      </div>
      {!hecho && (
        <div style={{ display: 'flex', gap: space[2], alignItems: 'center' }}>
          <Button variant="outline" aria-label={`Imprimir ${titulo}`} title="Imprimir" onClick={() => onImprimir(a)} style={{ height: 44, width: 44, padding: 0 }}>
            <Icono nombre="impresora" size={20} />
          </Button>
          {sinConfirmar ? (
            <Button variant="solid" tone="brand" onClick={() => void onResolver(a)} style={{ height: 48, padding: '0 24px', fontSize: font.lg }}>
              Transferir de nuevo
            </Button>
          ) : (
            <Button variant="solid" tone="brand" loading={cargando} onClick={() => onPreparar(a)} style={{ height: 48, padding: '0 24px', fontSize: font.lg }}>
              {botonEscaneo(escaneo, enCurso)}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
