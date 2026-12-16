'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Badge, Button, Field, Input, color, font, radius, space, weight } from '@/components/ui'
import { numeroProvisorio, plata } from '@/lib/caja/ticket'
import { ESPERA_SALIDA_MS, titularesDe } from '@/lib/caja/otra-cuenta.core.js'
import type { Autorizacion } from '@/lib/caja/cliente'
import { TOLERANCIA_TRANSFERENCIA } from '@/lib/pagos-recibidos/core.core.js'
import { leerEncargadas, type MarcaErp } from '@/lib/erp/cliente'
import { storeCaja } from '@/lib/caja/marca'
import {
  cancelarVenta,
  confirmarComprobante,
  confirmarOtraCuenta,
  confirmarTransferencia,
  confirmarVarios,
  cruzarVenta,
  type Cruce,
  type PagoReciente,
  type Reglas,
  type Venta,
} from '@/lib/caja/cliente'

export const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' })
/** De dónde vino el pago (Bruno 13-dic, las palabras de la ventana nueva: el dato a secas). */
const TEXTO_ORIGEN: Record<string, string> = { mp: 'Mercado Pago', banco: 'Otro banco', tarjeta: 'Tarjeta', otro: 'Otro' }

/** Lo que dice el pago al lado del monto: «Coincide», o cuánto de más o de menos (la tolerancia, Bruno 12-oct). */
export const textoDiferenciaPago = (d: number) => (!d ? 'Coincide' : d < 0 ? `− ${plata(-d)}` : `+ ${plata(d)}`)

type Vista = 'espera' | 'comprobante' | 'cuenta' | 'sumar'
type Encargada = { usuario: string; nombre: string }

/** La inicial de cada encargada; si dos empiezan igual, las dos primeras letras (Bruno 10-dic: «botoncitos con J»). */
export function iniciales(lista: Encargada[]): Map<string, string> {
  const primera = (n: string) => n.trim().charAt(0).toUpperCase()
  const veces = new Map<string, number>()
  for (const e of lista) veces.set(primera(e.nombre), (veces.get(primera(e.nombre)) ?? 0) + 1)
  return new Map(lista.map((e) => [e.usuario, (veces.get(primera(e.nombre)) ?? 0) > 1 ? e.nombre.trim().slice(0, 2) : primera(e.nombre)]))
}

/** Encargada (su inicial) + PIN + Nota: lo que piden «Comprobante verificado» y «Cambiar cuenta». */
function Autoriza({ persona, setPersona, pin, setPin, nota, setNota }: {
  persona: string; setPersona: (p: string) => void; pin: string; setPin: (p: string) => void; nota: string; setNota: (n: string) => void
}) {
  const [lista, setLista] = useState<Encargada[] | null>(null)
  useEffect(() => {
    let vivo = true
    leerEncargadas(storeCaja() as MarcaErp).then((r) => vivo && setLista(r.encargadas ?? [])).catch(() => vivo && setLista([]))
    return () => { vivo = false }
  }, [])
  const ini = iniciales(lista ?? [])
  const elegida = lista?.find((e) => e.usuario === persona)
  return (
    <>
      <div style={{ display: 'grid', gap: space[1] }}>
        <span style={{ fontSize: font.sm, fontWeight: weight.semibold, color: color.ink2 }}>Encargada</span>
        {lista && lista.length > 0 ? (
          <div style={{ display: 'flex', gap: space[2], alignItems: 'center', flexWrap: 'wrap' }}>
            {lista.map((e) => (
              <button key={e.usuario} type="button" title={e.nombre} aria-label={e.nombre} aria-pressed={persona === e.usuario} onClick={() => setPersona(e.usuario)}
                style={{ height: 44, width: 44, borderRadius: radius.pill, border: `1px solid ${persona === e.usuario ? color.brand : color.line}`,
                  background: persona === e.usuario ? color.brand : color.surface, color: persona === e.usuario ? '#fff' : color.ink, fontWeight: weight.bold, fontSize: font.lg, cursor: 'pointer' }}>
                {ini.get(e.usuario)}
              </button>
            ))}
            {elegida && <span style={{ fontSize: font.md, color: color.ink2 }}>{elegida.nombre}</span>}
          </div>
        ) : (
          <Input value={persona} onChange={(ev) => setPersona(ev.target.value)} placeholder="Usuario" autoComplete="off" style={{ maxWidth: 220 }} />
        )}
      </div>
      <Field label="PIN">
        <Input type="password" inputMode="numeric" maxLength={4} value={pin} onChange={(ev) => setPin(ev.target.value.replace(/\D/g, ''))} autoComplete="off" style={{ width: 120 }} />
      </Field>
      <Field label="Nota">
        <Input value={nota} onChange={(ev) => setNota(ev.target.value)} maxLength={300} placeholder="Opcional" autoComplete="off" />
      </Field>
    </>
  )
}

const panel = { display: 'grid', gap: space[3], padding: space[3], border: `1px solid ${color.line}`, borderRadius: radius.xl, background: color.bg } as const
const link = (rojo = false) => ({ background: 'none', border: 0, padding: `${space[1]}px 0`, height: 'auto', cursor: 'pointer', fontSize: font.md, fontWeight: weight.semibold, color: rojo ? color.danger : color.brand })

/** Lo que la ventana le pide al que la usa (la venta de la Caja o el cambio). Cada una TIRA con el texto del error para la cajera. */
export type AccionesEspera = {
  /** Elegir, entre los pagos que el cruce ofrece con duda, cuál es el de la clienta. */
  elegir: (pago: string) => Promise<void>
  /** «Comprobante verificado» (10 s + PIN): `pago` = el que marcó en la lista (puede ⛔ ser del monto). */
  comprobante: (a: Autorizacion & { operacion: string; pago: string | null }) => Promise<void>
  /** «Cambiar cuenta» (10 s + PIN): adónde fue la plata. */
  cuenta: (a: Autorizacion & { titular: string; banco: string }) => Promise<void>
  /** «Varios pagos»: los pagos de Mercado Pago que juntos completan el cobro. */
  varios: (pagos: string[]) => Promise<void>
  /** La tienda sin Mercado Pago conectado: el comprobante, con el N° de operación opcional. */
  sinCuenta: (operacion: string) => Promise<void>
  /** Comprobante y Varios pagos miran más que los últimos 5: la cajera busca el de la clienta. */
  verTodos: (si: boolean) => void
}

/**
 * La ventana «Validar transferencia» (ventana nueva, Bruno 10/13-dic, Tablero 2529; maqueta https://claude.ai/artifact/7DZGoMr8YZxAFgPQGovGur):
 * LA MISMA para la venta de la Caja y para el cambio («El cambio, igual que la venta»). Dibuja lo que espera y sus salidas; quién
 * la usa pregunta a Mercado Pago y registra (`acciones`). Tres salidas: «Comprobante verificado» y «Cambiar cuenta» (las dos 10 s
 * bloqueadas desde `desde` + PIN de la encargada, nota opcional; el mail a Darío y Bruno lo manda el servidor) y «Varios pagos».
 * ⛔ Se pierde ninguna función de la de antes: elegir entre dos pagos iguales, la tolerancia, «Anterior a la venta», el pago de la
 * clienta aunque ⛔ sea del monto, banco, N° de operación, la tienda sin Mercado Pago, y lo que quien la usa ponga arriba y abajo.
 */
export function VentanaTransferencia({
  titulo,
  desde,
  monto,
  aparte = 0,
  cruce,
  recientes,
  error,
  acciones,
  titulares,
  arriba = [],
  abajo,
}: {
  /** «Venta 8D68F07E · 12:11» o «Cambio · 12:11». */
  titulo: string
  /** Desde cuándo espera: de ahí corren los 10 s y «Anterior a la venta». */
  desde: string
  monto: number
  /** Lo cobrado aparte (efectivo) en una venta con dos formas de pago. */
  aparte?: number
  cruce: Cruce | null
  recientes: { lista: PagoReciente[]; cuenta: string | null } | null
  error: string | null
  acciones: AccionesEspera
  /** Las cuentas de «Cambiar cuenta» (`titularesDe`). */
  titulares: Array<{ id: string; nombre: string }>
  /** Los links de arriba a la derecha («Seguir vendiendo», «Cambiar forma de pago»). Lo que devuelven se espera. */
  arriba?: Array<{ texto: string; onClick: () => void | Promise<void> }>
  /** Lo de abajo (la venta: «Cancelar venta» con su pregunta). */
  abajo?: ReactNode
}) {
  const [errorAccion, setErrorAccion] = useState<string | null>(null)
  const [trabajando, setTrabajando] = useState<string | null>(null)
  const [vista, setVista] = useState<Vista>('espera')
  // Lo que se carga en las salidas.
  const [elegido, setElegido] = useState<string | null>(null)
  const [sumando, setSumando] = useState<string[]>([])
  const [titular, setTitular] = useState<string | null>(null)
  const [banco, setBanco] = useState('')
  const [operacion, setOperacion] = useState('')
  const [persona, setPersona] = useState('')
  const [pin, setPin] = useState('')
  const [nota, setNota] = useState('')
  // Bruno 10-dic: «comprobante verificado tiene que estar aprox 10 segundos bloqueado… para que no sea la salida facil».
  const [ahora, setAhora] = useState(() => Date.now())

  const faltaMs = Math.max(0, Date.parse(desde) + ESPERA_SALIDA_MS - ahora)
  useEffect(() => {
    if (faltaMs <= 0) return
    const t = setTimeout(() => setAhora(Date.now()), Math.min(1000, faltaMs))
    return () => clearTimeout(t)
  }, [faltaMs])

  /** Corre una acción de la cajera; el error queda en pantalla (la consulta de cada 5 s ⛔ lo borra). */
  async function correr(que: string, accion: () => void | Promise<void>) {
    setTrabajando(que)
    setErrorAccion(null)
    try {
      await accion()
    } catch (e) {
      setErrorAccion((e as Error).message)
    } finally {
      setTrabajando(null)
    }
  }

  function abrir(v: Vista) {
    setErrorAccion(null)
    setElegido(null)
    setSumando([])
    setTitular(null)
    setPin('')
    acciones.verTodos(v === 'comprobante' || v === 'sumar')
    setVista(v)
  }

  function volver() {
    acciones.verTodos(false)
    setVista('espera')
  }

  const sinCuenta = cruce?.estado === 'sin_cuenta'
  // Los que el cruce ofrece para elegir (con duda); el resto de la lista es para mirar, elegir con PIN o sumar.
  const elegibles = new Set(cruce?.estado === 'elegir' ? cruce.candidatos.map((p) => p.id) : [])
  const lista: PagoReciente[] = [
    ...(recientes?.lista ?? []),
    ...(cruce?.estado === 'elegir' ? cruce.candidatos.filter((p) => !recientes?.lista.some((x) => x.id === p.id)).map((p) => ({ ...p, coincide: true })) : []),
  ]
  const suma = sumando.reduce((s, id) => s + (lista.find((p) => p.id === id)?.monto ?? 0), 0)
  const pendiente = Math.round((monto - suma) * 100) / 100
  const autorizaLista = persona.trim().length > 0 && pin.length === 4
  const encargada = { persona: persona.trim(), pin }

  /** Una fila de la lista de pagos. `boton`: lo que se puede hacer con ese pago en la vista actual. */
  const fila = (p: PagoReciente, boton?: React.ReactNode) => {
    const despues = Date.parse(p.cuando) >= Date.parse(desde)
    return (
      <div key={p.id} style={{ display: 'flex', gap: space[3], alignItems: 'center', flexWrap: 'wrap', padding: `${space[2]}px ${space[3]}px`, border: `1px solid ${p.coincide ? color.successBorder : color.line}`, borderRadius: radius.xl, background: p.coincide ? color.successBg : color.surface, fontSize: font.md }}>
        <b style={{ fontVariantNumeric: 'tabular-nums', color: color.ink }}>{plata(p.monto)}</b>
        <span style={{ color: color.ink2 }}>{hora(p.cuando)}</span>
        <span style={{ color: color.ink2 }}>{TEXTO_ORIGEN[p.origen] ?? p.origen}</span>
        {/* Para compararlo con el comprobante de la clienta (MP ⛔ dice quién transfirió). */}
        <span style={{ color: color.ink2, fontVariantNumeric: 'tabular-nums' }}>····{String(p.id).slice(-4)}</span>
        <span style={{ flex: 1 }} />
        {p.coincide && !despues && !elegibles.has(p.id) && <Badge tone="warning">Anterior a la venta</Badge>}
        {p.coincide ? <Badge tone={p.diferencia ? 'warning' : 'success'}>{textoDiferenciaPago(p.diferencia)}</Badge> : <span style={{ color: color.mut, fontSize: font.sm }}>No coincide</span>}
        {boton}
      </div>
    )
  }

  const tile = (que: Vista, texto: string, bloqueada: boolean) => (
    <button type="button" disabled={bloqueada || !!trabajando} onClick={() => abrir(que)}
      style={{ height: 'auto', minHeight: 64, display: 'grid', gap: space[1], alignContent: 'start', textAlign: 'left', padding: `${space[3]}px ${space[3] + 2}px`, borderRadius: radius.xl,
        border: `1px solid ${color.line}`, background: bloqueada ? color.bg : color.surface, color: bloqueada ? color.mut : color.ink, cursor: bloqueada ? 'not-allowed' : 'pointer' }}>
      <b style={{ fontSize: font.lg }}>{texto}</b>
      {bloqueada && (
        <>
          <span style={{ fontSize: font.sm }}>{Math.ceil(faltaMs / 1000)} s</span>
          <span style={{ height: 4, borderRadius: 4, background: color.line, overflow: 'hidden' }}>
            <span style={{ display: 'block', height: '100%', width: `${100 - (faltaMs / ESPERA_SALIDA_MS) * 100}%`, background: color.brand, transition: 'width 1s linear' }} />
          </span>
        </>
      )}
    </button>
  )

  const pieAutoriza = (que: string, puede: boolean, accion: () => Promise<void>) => (
    <div style={{ display: 'flex', gap: space[2] }}>
      <Button variant="outline" onClick={volver} disabled={!!trabajando}>Volver</Button>
      <Button tone="success" variant="solid" disabled={!puede || !!trabajando} loading={trabajando === que} onClick={() => correr(que, accion)}>Cobrar</Button>
    </div>
  )

  return (
    <div style={{ display: 'grid', gap: space[3] }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: space[3], flexWrap: 'wrap' }}>
        <span style={{ fontSize: font.md, fontWeight: weight.semibold, color: color.ink2 }}>{titulo}</span>
        <span style={{ display: 'flex', gap: space[4], flexWrap: 'wrap' }}>
          {arriba.map((a) => (
            <button key={a.texto} type="button" disabled={!!trabajando} onClick={() => correr(a.texto, a.onClick)} style={link()}>{a.texto}</button>
          ))}
        </span>
      </div>
      <div>
        <div style={{ fontSize: 48, lineHeight: 1, fontWeight: weight.bold, fontVariantNumeric: 'tabular-nums', color: color.ink }}>{plata(monto)}</div>
        {aparte > 0 && <span style={{ fontSize: font.md, color: color.ink2 }}>El resto ({plata(aparte)}) se cobra aparte.</span>}
      </div>
      {/* Bruno 10-dic: «una linea que diga esperando transferencia y otra linea mas sutil abajo de que cuenta esta verificando». */}
      <div style={{ display: 'grid', gap: 2, padding: `${space[3]}px ${space[3] + 2}px`, borderRadius: radius.xl, background: color.brandBg }}>
        <span style={{ display: 'flex', gap: space[2] + 2, alignItems: 'center', color: color.brand, fontWeight: weight.bold, fontSize: font.lg }}>
          <span className="caja-latido" aria-hidden style={{ width: 11, height: 11, borderRadius: radius.pill, background: 'currentColor', flexShrink: 0 }} />
          Esperando transferencia
        </span>
        {(recientes?.cuenta || sinCuenta) && (
          <span style={{ color: color.ink2, fontSize: font.md, paddingLeft: 21 }}>{sinCuenta ? 'Sin Mercado Pago conectado' : `Cuenta · ${recientes?.cuenta}`}</span>
        )}
      </div>

      {!sinCuenta && vista !== 'sumar' && (
        <div style={{ display: 'grid', gap: space[2] }}>
          {recientes && lista.length === 0 && <span style={{ color: color.ink2, fontSize: font.md }}>Sin pagos.</span>}
          {lista.map((p) =>
            fila(p, vista === 'espera' && p.coincide && elegibles.has(p.id)
              ? <Button size="sm" tone="success" variant="solid" loading={trabajando === p.id} disabled={!!trabajando} onClick={() => correr(p.id, () => acciones.elegir(p.id))}>Elegir</Button>
              : vista === 'comprobante'
                ? <Button size="sm" variant={elegido === p.id ? 'solid' : 'outline'} disabled={!!trabajando} onClick={() => setElegido(elegido === p.id ? null : p.id)}>{elegido === p.id ? 'Elegir ✓' : 'Elegir'}</Button>
                : undefined),
          )}
        </div>
      )}

      {/* V4 (Bruno, 12-oct): la tienda sin cuenta de MP conectada espera igual y la cajera la confirma con el comprobante. */}
      {sinCuenta && (
        <div style={{ display: 'flex', gap: space[2], alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <Field label="N° de operación">
            <Input value={operacion} onChange={(e) => setOperacion(e.target.value)} placeholder="Opcional" autoComplete="off" style={{ width: 200 }} />
          </Field>
          <Button tone="success" variant="solid" loading={trabajando === 'confirmada'} disabled={!!trabajando}
            onClick={() => correr('confirmada', () => acciones.sinCuenta(operacion.trim()))}>
            Comprobante verificado
          </Button>
        </div>
      )}

      {!sinCuenta && vista === 'espera' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: space[2] + 2, borderTop: `1px solid ${color.line}`, paddingTop: space[3] }}>
          {tile('comprobante', 'Comprobante verificado', faltaMs > 0)}
          {tile('cuenta', 'Cambiar cuenta', faltaMs > 0)}
          {tile('sumar', 'Varios pagos', false)}
        </div>
      )}

      {vista === 'comprobante' && (
        <div style={panel}>
          <b style={{ fontSize: font.lg }}>Comprobante verificado</b>
          <span style={{ fontSize: font.md }}><b>{plata(monto)}</b> · hoy{recientes?.cuenta ? ` · ${recientes.cuenta}` : ''}</span>
          {!elegido && (
            <Field label="N° de operación">
              <Input value={operacion} onChange={(e) => setOperacion(e.target.value)} placeholder="Opcional" autoComplete="off" style={{ maxWidth: 220 }} />
            </Field>
          )}
          <Autoriza persona={persona} setPersona={setPersona} pin={pin} setPin={setPin} nota={nota} setNota={setNota} />
          {pieAutoriza('comprobante', autorizaLista, () =>
            acciones.comprobante({ encargada, nota: nota.trim(), operacion: elegido ? '' : operacion.trim(), pago: elegido }))}
        </div>
      )}

      {vista === 'cuenta' && (
        <div style={panel}>
          <b style={{ fontSize: font.lg }}>Cambiar cuenta</b>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: space[2] }}>
            {titulares.map((t) => (
              <Button key={t.id} variant={titular === t.id ? 'solid' : 'outline'} aria-pressed={titular === t.id} onClick={() => setTitular(t.id)}>{t.nombre}</Button>
            ))}
          </div>
          {titular && (
            <>
              <span style={{ fontSize: font.md }}><b>{plata(monto)}</b> · hoy · {titulares.find((t) => t.id === titular)?.nombre}</span>
              <Field label="Banco">
                <Input value={banco} onChange={(e) => setBanco(e.target.value)} placeholder="Opcional" autoComplete="off" style={{ maxWidth: 260 }} />
              </Field>
              <Autoriza persona={persona} setPersona={setPersona} pin={pin} setPin={setPin} nota={nota} setNota={setNota} />
            </>
          )}
          {pieAutoriza('cuenta', !!titular && autorizaLista, () =>
            acciones.cuenta({ titular: titular as string, encargada, nota: nota.trim(), banco: banco.trim() }))}
        </div>
      )}

      {/* Bruno, 12-oct («13.300 + 100»): transfirió de menos y mandó el resto ⇒ la cajera suma los pagos de la clienta. */}
      {vista === 'sumar' && (
        <div style={panel}>
          <b style={{ fontSize: font.lg }}>Varios pagos</b>
          {recientes && lista.length === 0 && <span style={{ color: color.ink2, fontSize: font.md }}>Sin pagos.</span>}
          {lista.map((p) => {
            const esta = sumando.includes(p.id)
            return fila(p, <Button size="sm" variant={esta ? 'solid' : 'outline'} disabled={!!trabajando} onClick={() => setSumando(esta ? sumando.filter((x) => x !== p.id) : [...sumando, p.id])}>{esta ? 'Sacar' : 'Agregar'}</Button>)
          })}
          <b style={{ fontSize: font.lg, fontVariantNumeric: 'tabular-nums' }}>{pendiente >= 0 ? `Pendiente ${plata(pendiente)}` : `A favor ${plata(-pendiente)}`}</b>
          <div style={{ display: 'flex', gap: space[2] }}>
            <Button variant="outline" onClick={volver} disabled={!!trabajando}>Volver</Button>
            <Button tone="success" variant="solid" disabled={!sumando.length || Math.abs(pendiente) > TOLERANCIA_TRANSFERENCIA || !!trabajando} loading={trabajando === 'varios'}
              onClick={() => correr('varios', () => acciones.varios(sumando))}>
              Cobrar
            </Button>
          </div>
        </div>
      )}

      {(cruce?.estado === 'invalido' || (cruce?.estado === 'elegir' && vista === 'espera')) && <span style={{ fontSize: font.md, color: color.ink2 }}>{cruce.motivo}</span>}
      {error && <span style={{ color: color.danger }}>{error}</span>}
      {errorAccion && <span style={{ color: color.danger }}>{errorAccion}</span>}
      {abajo}
    </div>
  )
}

/**
 * La VENTA de la Caja que espera la transferencia (`VentanaTransferencia`). Pregunta cada 5 s si llegó; el servidor decide con
 * `cruzarTransferencia` y, si llegó, ya la mandó (`onLlego`). Agrega Seguir vendiendo, Cambiar forma de pago y la pregunta al
 * cancelar con lo cobrado aparte. `compacta`: la línea de arriba de la Caja mientras se sigue vendiendo (también mira Mercado Pago).
 */
export function EsperaTransferencia({
  venta,
  reglas,
  onLlego,
  onCambio,
  onSeguir,
  onCambiarPago,
  compacta,
  onVer,
}: {
  venta: Venta
  /** Las de la tienda: de ahí salen las cuentas de «Cambiar cuenta». */
  reglas: Reglas | null
  onLlego: (v: Venta) => void
  onCambio: () => void
  onSeguir?: () => void
  /** «Cambiar forma de pago» (Bruno, 12-oct): la pantalla cancela la venta y vuelve a cargar el carrito. */
  onCambiarPago?: (v: Venta) => Promise<void>
  compacta?: boolean
  onVer?: () => void
}) {
  const [cruce, setCruce] = useState<Cruce | null>(null)
  const [recientes, setRecientes] = useState<{ lista: PagoReciente[]; cuenta: string | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [seguro, setSeguro] = useState(false)
  const [cancelando, setCancelando] = useState(false)
  const [listo, setListo] = useState(false)
  const terminada = useRef(false)
  const verTodos = useRef(false)

  const mirar = useCallback(
    async (pago?: string) => {
      if (terminada.current) return
      try {
        const r = await cruzarVenta(venta.id, pago, verTodos.current)
        setError(null)
        if (r.cruce.estado === 'llego') {
          terminada.current = true
          setListo(true)
          onLlego(r.venta)
          return
        }
        if (r.cruce.estado === 'ya' || r.cruce.estado === 'cancelada') {
          terminada.current = true
          onCambio()
          return
        }
        setCruce(r.cruce)
        if (r.recientes) setRecientes({ lista: r.recientes, cuenta: r.cuentaMp ?? null })
      } catch (e) {
        setError((e as Error).message)
      }
    },
    [venta.id, onLlego, onCambio],
  )

  useEffect(() => {
    // La primera vez enseguida, fuera del render del efecto (el lint ⛔ deja un setState sincrónico ahí).
    const t0 = setTimeout(() => void mirar(), 0)
    const t = setInterval(() => void mirar(), 5_000)
    return () => {
      clearTimeout(t0)
      clearInterval(t)
    }
  }, [mirar])

  /** La venta salió: se termina la espera y se avisa. */
  const salio = (v: Venta) => {
    terminada.current = true
    setListo(true)
    onLlego(v)
  }

  async function cancelar() {
    setCancelando(true)
    try {
      await cancelarVenta(venta.id)
      terminada.current = true
      onCambio()
    } catch (e) {
      setError((e as Error).message)
      onCambio()
    } finally {
      setCancelando(false)
    }
  }

  const monto = venta.espera_monto ?? venta.total
  const aparte = Math.round((venta.total - monto) * 100) / 100
  const ref = `Venta ${numeroProvisorio(venta.id)}`

  if (listo) {
    return (
      <div style={{ display: 'grid', gap: space[2], padding: `${space[2]}px 0` }}>
        <span style={{ fontSize: font['3xl'], fontWeight: weight.bold, color: color.successInk }}>¡Listo! Venta cobrada</span>
      </div>
    )
  }

  if (compacta) {
    return (
      <div style={{ display: 'flex', gap: space[3], alignItems: 'center', flexWrap: 'wrap', padding: `${space[2]}px ${space[3]}px`, borderRadius: radius.xl, background: color.warningBg, border: `1px solid ${color.warningBorder}` }}>
        <span className="caja-latido" aria-hidden style={{ width: 10, height: 10, borderRadius: radius.pill, background: color.warning, flexShrink: 0 }} />
        <b style={{ color: color.warningInk }}>{ref} · Esperando transferencia</b>
        <span style={{ fontVariantNumeric: 'tabular-nums', color: color.ink }}>{plata(monto)}</span>
        {onVer && <button type="button" onClick={onVer} style={link()}>Ver venta</button>}
        {error && <span style={{ color: color.danger, fontSize: font.sm }}>{error}</span>}
      </div>
    )
  }

  const acciones: AccionesEspera = {
    elegir: (pago) => mirar(pago),
    comprobante: async (a) => salio((await confirmarComprobante(venta.id, a)).venta),
    cuenta: async (a) => salio((await confirmarOtraCuenta(venta.id, a)).venta),
    varios: async (pagos) => salio((await confirmarVarios(venta.id, pagos)).venta),
    sinCuenta: async (operacion) => salio((await confirmarTransferencia(venta.id, operacion)).venta),
    verTodos: (si) => {
      verTodos.current = si
      if (si) void mirar()
    },
  }
  const arriba = [
    ...(onSeguir ? [{ texto: 'Seguir vendiendo', onClick: onSeguir }] : []),
    ...(onCambiarPago ? [{ texto: 'Cambiar forma de pago', onClick: async () => { await onCambiarPago(venta); terminada.current = true } }] : []),
  ]

  return (
    <VentanaTransferencia
      titulo={`${ref} · ${hora(venta.creada_en)}`}
      desde={venta.creada_en}
      monto={monto}
      aparte={aparte}
      cruce={cruce}
      recientes={recientes}
      error={error}
      acciones={acciones}
      titulares={titularesDe(reglas)}
      arriba={arriba}
      abajo={
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: space[2], alignItems: 'center', flexWrap: 'wrap' }}>
          {seguro ? (
            <>
              <b style={{ fontSize: font.md }}>¿Cancelar la venta?</b>
              {aparte > 0 && <span style={{ fontSize: font.md, color: color.dangerInk }}>Devolver {plata(aparte)}</span>}
              <Button variant="outline" onClick={() => setSeguro(false)}>Volver</Button>
              <Button tone="danger" variant="solid" loading={cancelando} onClick={cancelar}>Cancelar venta</Button>
            </>
          ) : (
            <button type="button" onClick={() => setSeguro(true)} style={link(true)}>Cancelar venta</button>
          )}
        </div>
      }
    />
  )
}
