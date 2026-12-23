'use client'
/**
 * RECIBIR ESCANEANDO (Bruno 23-dic-2026; maqueta v6 aprobada https://claude.ai/artifact/RhE5QPUjgGuvmYgu7tTMyc): UNA ventana para lo que vuelve de una
 * devolución, un cambio con envío, un redespacho o una incidencia cargada a mano; la abren el panel de Posventa y la ficha de la venta.
 * Las reglas: `lib/erp/recibir.core.js`. En la devolución sigue «Usado o dañado» con «Qué se hace» (regla del 21-dic).
 */
import { useEffect, useRef, useState } from 'react'
import { useSesion } from '@/components/SesionProvider'
import { leerRecibir, recibirEscaneado, type CasoRecibir, type MarcaErp, type OrigenRecibir, type Recibido } from '@/lib/erp/cliente'
import { DECISION_USADO } from '@/lib/erp/devolucion.core.js'
import { ESTADO_RECIBIDO, LLEGO_A, avisoRecibido, contar, escaneo, estadosDe, pideDeMas, renglonesDe, sePuedeRecibir, sinEscanear, unidadesDe } from '@/lib/erp/recibir.core.js'
import { Cu } from '../ventas/CambiarProductoTN'
import { Dialogo } from '../ventas/DiferenciaVenta'
import '../ventas/cambio-tn.css'

type Estado = 'vender' | 'usado' | 'falla'
type Donde = 'local' | 'deposito'
const leerMonto = (t: string) => Number(t.replace(/\./g, '').replace(',', '.')) || 0
/** Dónde está quien recibe, si su función lo dice. */
const dondeDe = (funcion: readonly string[] | undefined): Donde | null => {
  const l = !!funcion?.includes('local'), d = !!funcion?.includes('deposito')
  return l && !d ? 'local' : d && !l ? 'deposito' : null
}

export function RecibirEscaneando({ marca, origen, id, onCerrar, onHecho }: { marca: MarcaErp; origen: OrigenRecibir; id: string; onCerrar: () => void; onHecho: (aviso: string, r: Recibido) => void }) {
  const { perfil } = useSesion()
  const [caso, setCaso] = useState<CasoRecibir | null>(null)
  const [elegido, setDonde] = useState<Donde | null>(null)
  const [estados, setEstados] = useState<Record<string, Estado | ''>>({})
  const [codigo, setCodigo] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)
  const [decision, setDecision] = useState<'reenviar' | 'parte' | 'todo' | null>(null)
  const [monto, setMonto] = useState('')
  const [nota, setNota] = useState('')
  const [pregunta, setPregunta] = useState(false)
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ref] = useState(() => `recibir-${crypto.randomUUID()}`)
  const caja = useRef<HTMLInputElement>(null)
  useEffect(() => {
    let vivo = true
    leerRecibir(marca, origen, id).then((c) => { if (vivo) setCaso(c) }, (e: Error) => { if (vivo) setError(e.message) })
    return () => { vivo = false }
  }, [marca, origen, id])
  // El lector escribe donde está el cursor: siempre vuelve a la caja del código.
  const alLector = () => caja.current?.focus()
  useEffect(() => { if (caso && !pregunta) alLector() }, [caso, pregunta])

  const donde = elegido ?? dondeDe(perfil?.funcion) ?? caso?.donde ?? null
  const unidades = unidadesDe(caso?.productos)
  const c = contar(estados), mas = pideDeMas(origen, estados), faltan = sinEscanear(unidades, estados)
  const listo = !!caso && sePuedeRecibir({ origen, unidades, estados, donde, conFalla: caso.conFalla, yaConFalla: caso.yaConFalla, decision, monto: leerMonto(monto), nota, pagado: caso.pagado })
  const leer = () => {
    const r = escaneo(unidades, estados, codigo, !!caso?.conFalla)
    setEstados(r.estados as Record<string, Estado | ''>); setAviso(r.aviso); setCodigo('')
  }
  const guardar = async () => {
    setTrabajando(true); setError(null)
    try {
      const r = await recibirEscaneado(marca, { origen, id, ref, donde, renglones: renglonesDe(unidades, estados), decision: mas.decision ? decision : null, monto: mas.decision && decision === 'parte' ? leerMonto(monto) : null, nota: mas.nota ? nota.trim() : null })
      onHecho(avisoRecibido({ titulo: caso!.titulo, donde, estados, quedan: faltan.length }), r)
    } catch (e) { setPregunta(false); setError((e as Error).message) } finally { setTrabajando(false) }
  }

  if (pregunta) return (
    <Dialogo titulo={`¿Recibir con ${faltan.length} sin escanear?`} icono="retorno" ok="Recibir" cancelar="Seguir escaneando" traba={false} trabajando={trabajando} error={error} onCerrar={() => setPregunta(false)} onOk={() => void guardar()}>
      <div>{faltan.join(', ')} → A recibir</div>
    </Dialogo>
  )
  return (
    <Dialogo titulo={caso ? `Recibir · ${caso.titulo}` : 'Recibir'} icono="retorno" ok="Recibir" traba={!listo} trabajando={trabajando} error={error} onCerrar={onCerrar}
      onOk={() => { if (faltan.length) setPregunta(true); else void guardar() }} pie={caso ? `${c.escaneados} de ${unidades.length} escaneados` : null}>
      {!caso && !error && <div className="mut">Leyendo…</div>}
      {caso && <>
        <div><span className="lbl">Llegó a</span><div className="tiles dos">{(Object.keys(LLEGO_A) as Donde[]).map((k) => (
          <button key={k} type="button" className={`tile bajo ${donde === k ? 'on' : ''}`} aria-pressed={donde === k} onClick={() => { setDonde(k); alLector() }}><Cu k={k === 'local' ? 'tienda' : 'caja'} tono="vi" tam="s" />{LLEGO_A[k]}</button>))}</div></div>
        <form onSubmit={(e) => { e.preventDefault(); leer() }}>
          <div className="campo"><input ref={caja} autoComplete="off" aria-label="Código de barras" placeholder="Escaneá cada producto" value={codigo} onChange={(e) => setCodigo(e.target.value)} /></div>
        </form>
        {aviso && <div className="recalc wa" role="alert">{aviso}</div>}
        {caso.conFalla && !caso.yaConFalla && <div className="mut">Motivo: {caso.motivo ?? 'Falla'} · ¿cuál es el de la falla?</div>}
        <div style={{ display: 'grid', gap: 8 }}>
          {unidades.map((u) => {
            const ya = u.id in estados
            return (
              <div key={u.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '10px 12px', border: '1px solid var(--mo-line)', borderRadius: 12 }}>
                <span style={{ flex: '1 1 180px', minWidth: 0, fontWeight: 500 }}>{u.nombre}</span>
                <span className={`pill ${ya ? 't-ok' : 't-ne'}`}>{ya ? '✓ Escaneado' : 'Sin escanear'}</span>
                {ya && <div className={`tiles ${estadosDe(origen).length === 3 ? 'tres' : 'dos'}`} style={{ flex: '1 1 100%' }}>{(estadosDe(origen) as Estado[]).map((k) => (
                  <button key={k} type="button" className={`tile bajo ${estados[u.id] === k ? 'on' : ''}`} aria-pressed={estados[u.id] === k} onClick={() => { setEstados((x) => ({ ...x, [u.id]: k })); if (k === 'vender') alLector() }}>{ESTADO_RECIBIDO[k]}</button>))}</div>}
                {ya && u.online && donde === 'local' && estados[u.id] === 'vender' && <div className="recalc wa" style={{ flex: '1 1 100%' }}>Exclusivo online → Depósito</div>}
              </div>
            )
          })}
        </div>
        {mas.decision && <div><span className="lbl">Qué se hace</span>
          <div className="tiles tres">{(Object.keys(DECISION_USADO) as Array<'reenviar' | 'parte' | 'todo'>).map((k) => (
            <button key={k} type="button" className={`tile bajo ${decision === k ? 'on' : ''}`} aria-pressed={decision === k} onClick={() => setDecision(k)}>{DECISION_USADO[k]}</button>))}</div>
          {decision === 'parte' && <div className="campo monto" style={{ marginTop: 8 }}><span>$</span><input inputMode="numeric" autoComplete="off" aria-label="Monto a devolver" value={monto} onChange={(e) => setMonto(e.target.value)} /></div>}</div>}
        {mas.nota && <div><span className="lbl">Qué tiene</span><div className="campo"><input autoComplete="off" maxLength={500} aria-label="Qué tiene" value={nota} onChange={(e) => setNota(e.target.value)} /></div></div>}
        {donde && c.escaneados > 0 && <div className="cuentas">
          {c.vender > 0 && <div className="r"><span style={{ color: 'var(--mo-mut)' }}>{LLEGO_A[donde]}</span><span>Físico + {c.vender} · Disponible</span></div>}
          {c.falla > 0 && <div className="r"><span style={{ color: 'var(--mo-mut)' }}>{LLEGO_A[donde]}</span><span>{c.falla} con falla · {origen === 'devolucion' ? 'Pasa a Administración' : 'Ajuste de stock'}</span></div>}
        </div>}
      </>}
    </Dialogo>
  )
}
