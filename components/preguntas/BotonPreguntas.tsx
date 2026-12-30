'use client'

/**
 * JulIA, en el código Arebot (Bruno, 28 al 30-dic-2026): el equipo pregunta cómo se hace algo y contesta el bot con los manuales publicados.
 * Panel al costado, ⛔ ventana: se sigue viendo la pantalla mientras se hacen los pasos. Lo que ⛔ sabe, o lo que alguien marca
 * como incorrecto, queda en «Para revisar» (sólo admin); la respuesta que se guarda ahí es la que usa después.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import { Arebot, type Gesto } from './Arebot'
import { Badge, Button, Icono, Markdown, Modal, Notice, color, font, radius, space, type NombreIcono } from '@/components/ui'
import { useLector } from '@/lib/caja/lector'
import { leerManual } from '@/lib/manuales/cliente'
import { arebotActivo, descartar, leerRevision, preguntar, responder, valorar, type Contestada, type GuiaCitada, type ParaRevisar, type Revision } from '@/lib/preguntas/cliente'

type Turno = { pregunta: string; r?: Contestada; error?: string; voto?: 'si' | 'no' | 'enviado' }

/** Tres preguntas para arrancar, según la pantalla. */
/** En la letra del monitor la «l» y la «I» son iguales: sin el color, «JulIA» se lee «JuIIA». */
const NOMBRE = <>Jul<span className="arebot-ia">IA</span></>
const EJEMPLOS: Record<string, { icono: NombreIcono; q: string }[]> = {
  pos: [
    { icono: 'impresora', q: 'No me sale el ticket' },
    { icono: 'efectivo', q: 'Me equivoqué y puse una salida de más' },
    { icono: 'transferencia', q: 'La clienta dice que transfirió pero en la caja no sale nada' },
  ],
  '': [
    { icono: 'cambios', q: 'Me llegó una solicitud de cambio por talle' },
    { icono: 'envios', q: 'Ya hice la etiqueta y cancela' },
    { icono: 'etiquetas', q: 'La remera no tiene etiqueta' },
  ],
}
const gestoDe = (t: Turno): Gesto => t.error ? 'dormido' : !t.r ? 'pensando' : t.voto === 'si' ? 'contento' : t.r.estado === 'contestada' && t.voto !== 'enviado' && t.voto !== 'no' ? 'normal' : 'duda'
const campo = { width: '100%', resize: 'vertical', padding: space[2], border: `1px solid ${color.line2}`, borderRadius: radius.md, font: 'inherit', fontSize: 16, lineHeight: 1.4, background: color.surface, color: color.ink } as const
const dia = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' })
const mensaje = (e: unknown) => (e instanceof Error ? e.message : 'No se pudo: volvé a intentar.')

function Respuesta({ t, onVoto, onManual }: { t: Turno; onVoto: (v: Turno['voto']) => void; onManual: (g: GuiaCitada) => void }) {
  const [detalle, setDetalle] = useState('')
  const [error, setError] = useState<string | null>(null)
  const r = t.r!
  const votar = async (sirvio: boolean, d = '') => {
    setError(null)
    try { await valorar(r.id, sirvio, d); onVoto(sirvio ? 'si' : 'enviado') } catch (e) { setError(mensaje(e)) }
  }
  return (
    <div className="arebot-respuesta">
      {r.estado === 'falta_regla' && <Notice tone="warning">No está en los manuales. La pregunta queda guardada para revisarla.</Notice>}
      <div className="arebot-texto"><Markdown texto={r.respuesta} /></div>
      {r.revisada && <div><Badge tone="success">Respuesta revisada</Badge></div>}
      {r.guias.map((g) => (
        <button key={g.id} type="button" className="arebot-manual" onClick={() => onManual(g)}>
          <span className="arebot-manual-icono"><Icono nombre="manuales" size={16} /></span>
          <span><small>Manual</small>{g.titulo}</span>
          <Icono nombre="abrir" size={14} />
        </button>
      ))}
      {r.estado === 'contestada' && (
        <div className="arebot-voto">
          {!t.voto && <><b>¿Fue útil?</b><button type="button" onClick={() => votar(true)}><Icono nombre="check" size={14} />Sí</button><button type="button" onClick={() => onVoto('no')}><Icono nombre="cruz" size={14} />No</button></>}
          {t.voto === 'si' && <span>Guardado.</span>}
          {t.voto === 'enviado' && <span>Guardado. Queda registrado para revisarlo.</span>}
        </div>
      )}
      {t.voto === 'no' && (
        <div style={{ display: 'grid', gap: space[2] }}>
          <textarea aria-label="¿Qué está mal?" placeholder="¿Qué está mal? (opcional)" rows={2} maxLength={1000} value={detalle} onChange={(e) => setDetalle(e.target.value)} style={campo} />
          <div><Button size="sm" tone="brand" variant="solid" onClick={() => votar(false, detalle)}>Guardar</Button></div>
        </div>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
  )
}

function Revisar({ x, onListo }: { x: ParaRevisar; onListo: () => void }) {
  const [texto, setTexto] = useState('')
  const [ver, setVer] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hacer = async (f: () => Promise<unknown>) => {
    setGuardando(true); setError(null)
    try { await f(); onListo() } catch (e) { setError(mensaje(e)) } finally { setGuardando(false) }
  }
  return (
    <div className="arebot-ficha">
      <div style={{ display: 'flex', gap: space[2], alignItems: 'center', flexWrap: 'wrap', fontSize: font.sm, color: color.mut }}>
        <Badge tone={x.motivo === 'incorrecta' ? 'danger' : 'warning'}>{x.motivo === 'incorrecta' ? 'Respuesta incorrecta' : 'Sin respuesta'}</Badge>
        <span>{x.autor} · {dia(x.creado_en)}</span>
        {x.veces > 1 && <b style={{ color: color.ink2 }}>{x.veces} veces</b>}
      </div>
      <b style={{ fontSize: font.md }}>{x.pregunta}</b>
      {x.detalle && <span style={{ fontSize: font.base, color: color.ink2 }}>{x.detalle}</span>}
      <div><Button size="sm" variant="ghost" aria-expanded={ver} onClick={() => setVer(!ver)}>{ver ? 'Ocultar respuesta' : 'Ver respuesta'}</Button></div>
      {ver && <div style={{ background: color.bg, borderRadius: radius.md, padding: space[3], fontSize: font.base }}><Markdown texto={x.respuesta} /></div>}
      <textarea aria-label="Respuesta correcta" placeholder="Respuesta correcta" rows={3} maxLength={4000} value={texto} onChange={(e) => setTexto(e.target.value)} style={campo} />
      <div style={{ display: 'flex', gap: space[2] }}>
        <Button size="sm" tone="brand" variant="solid" loading={guardando} disabled={!texto.trim()} onClick={() => hacer(() => responder(x.id, texto.trim()))}>Guardar</Button>
        <Button size="sm" variant="ghost" disabled={guardando} onClick={() => hacer(() => descartar(x.id))}>Descartar</Button>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
  )
}

export function BotonPreguntas({ seccion, admin, lado = 'derecha' }: { seccion: string | null; admin: boolean; lado?: 'derecha' | 'izquierda' }) {
  const [activo, setActivo] = useState(false)
  const [abierto, setAbierto] = useState(false)
  const [vista, setVista] = useState<'preguntas' | 'revisar'>('preguntas')
  const [turnos, setTurnos] = useState<Turno[]>([])
  const [texto, setTexto] = useState('')
  const [esperando, setEsperando] = useState(false)
  const [rev, setRev] = useState<Revision | null>(null)
  const [errRev, setErrRev] = useState<string | null>(null)
  const [manual, setManual] = useState<{ titulo: string; cuerpo: string | null; error?: string } | null>(null)
  const ultima = useRef<HTMLDivElement>(null)
  const entrada = useRef<HTMLTextAreaElement>(null)
  // En la Caja el foco vuelve a donde estaba (el buscador): si ⛔, el próximo escaneo se pierde.
  const antes = useRef<HTMLElement | null>(null)
  const { anotarTecla, fueElLector } = useLector()
  const volver = () => requestAnimationFrame(() => { if (antes.current?.isConnected) antes.current.focus() })
  const cerrar = () => { setAbierto(false); volver() }

  useEffect(() => { let sigue = true; void arebotActivo().then((a) => { if (sigue) setActivo(a) }); return () => { sigue = false } }, [])
  const releer = useCallback(() => { leerRevision().then((r) => { setRev(r); setErrRev(null) }).catch((e) => setErrRev(mensaje(e))) }, [])
  useEffect(() => { if (abierto && admin) releer() }, [abierto, admin, vista, releer])
  useEffect(() => { if (abierto && vista === 'preguntas') entrada.current?.focus() }, [abierto, vista])
  // La pregunta nueva queda arriba y la respuesta se lee desde el principio.
  useEffect(() => { ultima.current?.scrollIntoView({ block: 'start' }) }, [turnos.length, esperando])

  /** Un escaneo con el panel abierto cae acá y su Enter lo mandaría: ⛔ es una pregunta. Un código es una sola palabra con números. */
  function mandarEscrita() {
    if (fueElLector(texto) && /^\S*\d\S*$/.test(texto.trim()) && texto.trim().length >= 5) { setTexto(''); volver(); return }
    void enviar(texto)
  }
  async function enviar(q: string) {
    const pregunta = q.trim()
    if (!pregunta || esperando) return
    const previos = turnos.filter((t) => t.r && t.pregunta !== pregunta)
    const base = turnos.filter((t) => !t.error)
    setTexto(''); setTurnos([...base, { pregunta }]); setEsperando(true)
    let t: Turno
    try { t = { pregunta, r: await preguntar(pregunta, seccion, previos.slice(-3).map((x) => ({ pregunta: x.pregunta, respuesta: x.r!.respuesta }))) } } catch (e) { t = { pregunta, error: mensaje(e) } }
    setTurnos([...base, t]); setEsperando(false)
  }
  async function abrirManual(g: GuiaCitada) {
    setManual({ titulo: g.titulo, cuerpo: null })
    try { setManual({ titulo: g.titulo, cuerpo: (await leerManual(g.id)).cuerpo }) } catch (e) { setManual({ titulo: g.titulo, cuerpo: null, error: mensaje(e) }) }
  }
  const pestania = (v: typeof vista, txt: string, n?: number) => (
    <button type="button" role="tab" aria-selected={vista === v} onClick={() => setVista(v)}>{txt}{n ? <span className="arebot-cuenta">{n}</span> : null}</button>
  )
  const actual = turnos[turnos.length - 1]
  const gesto: Gesto = actual ? gestoDe(actual) : 'normal'
  if (!activo) return null

  return (
    <>
      {!abierto && (
        <button type="button" className="mo-boton-reportes mo-boton-preguntas" title="Preguntar a JulIA" aria-label="Preguntar a JulIA" onPointerDown={() => { antes.current = document.activeElement as HTMLElement | null }} onClick={() => setAbierto(true)} style={{ [lado === 'derecha' ? 'right' : 'left']: 12 }}>
          <span className="arebot-asoma"><Arebot size={52} /></span>
          <span className="mo-boton-reportes-texto">{NOMBRE}</span>
        </button>
      )}
      {abierto && (
        <aside className="mo-preguntas" data-lado={lado} aria-label="JulIA" onKeyDown={(e) => { if (e.key === 'Escape' && !manual) cerrar() }}>
          <header className="arebot-cabecera">
            <div className="arebot-marca">
              <span className="arebot-asoma"><Arebot size={52} gesto={gesto} /></span>
              <span><b>{NOMBRE}</b><small>{esperando ? 'Leyendo…' : 'Contesta con los manuales'}</small></span>
              <button type="button" className="arebot-cerrar" aria-label="Cerrar JulIA" onClick={cerrar}><Icono nombre="cruz" size={16} /></button>
            </div>
            {admin && <div role="tablist" className="arebot-pestanias">{pestania('preguntas', 'Preguntas')}{pestania('revisar', 'Para revisar', rev?.lista.length)}</div>}
          </header>

          {vista === 'revisar' && admin ? (
            <div className="mo-preguntas-cuerpo">
              {errRev && <Notice tone="danger">{errRev}</Notice>}
              {!rev && !errRev && <span style={{ color: color.mut }}>Leyendo…</span>}
              {rev && (
                <div className="arebot-gasto">
                  <span>Gasto del mes</span><span><b>US$ {rev.gasto.usado.toFixed(2).replace('.', ',')}</b> de US$ {rev.gasto.tope}</span>
                  <i><i style={{ width: `${Math.min(100, (rev.gasto.usado / rev.gasto.tope) * 100)}%` }} /></i>
                </div>
              )}
              {rev?.lista.length === 0 && <div className="arebot-vacio"><Arebot size={88} gesto="contento" /><span>Ninguna pregunta para revisar.</span></div>}
              {rev?.lista.map((x) => <Revisar key={x.id} x={x} onListo={releer} />)}
            </div>
          ) : (
            <>
              <div className="mo-preguntas-cuerpo" aria-live="polite">
                {turnos.length === 0 && (
                  <div className="arebot-inicio">
                    <Arebot size={132} saluda />
                    <h2>Hola, soy {NOMBRE}</h2>
                    <p>¿Cómo se hace…? Preguntá con tus palabras.</p>
                    {(EJEMPLOS[seccion ?? ''] ?? EJEMPLOS['']).map((x) => <button key={x.q} type="button" className="mo-preguntas-ejemplo" onClick={() => enviar(x.q)}><span><Icono nombre={x.icono} size={18} /></span>{x.q}</button>)}
                  </div>
                )}
                {turnos.map((t, i) => (
                  <div key={i} ref={i === turnos.length - 1 ? ultima : undefined} className="arebot-turno">
                    <div className="arebot-pregunta">{t.pregunta}</div>
                    <div className="arebot-fila">
                      <span className="arebot-avatar"><Arebot size={36} gesto={gestoDe(t)} /></span>
                      {!t.r && !t.error && <div className="arebot-respuesta arebot-puntos" role="status" aria-label="Leyendo…"><i /><i /><i /></div>}
                      {t.error && <div className="arebot-respuesta"><Notice tone="danger">{t.error}</Notice><div><Button size="sm" variant="outline" onClick={() => enviar(t.pregunta)}>Reintentar</Button></div></div>}
                      {t.r && <Respuesta t={t} onManual={abrirManual} onVoto={(voto) => setTurnos((l) => l.map((x, j) => (j === i ? { ...x, voto } : x)))} />}
                    </div>
                  </div>
                ))}
              </div>
              <form className="arebot-entrada" onSubmit={(e) => { e.preventDefault(); mandarEscrita() }}>
                {turnos.length > 0 && <button type="button" className="arebot-nueva" disabled={esperando} onClick={() => setTurnos([])}><Icono nombre="mas" size={14} />Nueva pregunta</button>}
                <div>
                  <textarea ref={entrada} aria-label="Tu pregunta" placeholder="Escribí tu pregunta" rows={1} maxLength={600} value={texto} onChange={(e) => { anotarTecla(e.target.value); setTexto(e.target.value) }}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); mandarEscrita() } }} />
                  <button type="submit" disabled={!texto.trim() || esperando}>Preguntar</button>
                </div>
              </form>
            </>
          )}
        </aside>
      )}
      {manual && <Modal abierto onCerrar={() => setManual(null)} titulo={manual.titulo} ancho="ancho">{manual.error ? <Notice tone="danger">{manual.error}</Notice> : manual.cuerpo === null ? 'Leyendo…' : <Markdown texto={manual.cuerpo} />}</Modal>}
    </>
  )
}
