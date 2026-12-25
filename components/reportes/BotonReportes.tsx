'use client'

/**
 * «Ayuda / problemas» (Bruno, 12-oct): un botón fijo abajo a la derecha, en todo el monitor, para dejar
 * registrado algo que falta mejorar o un problema que pasó. La sección y la URL se guardan solas; el
 * autor, el servidor (de la sesión). Un admin ve la lista en el mismo botón y los marca resueltos.
 * Bruno, 24-dic-2026: ⛔ se veía (dos personas pidieron el botón en la Caja, y ya estaba) ⇒ oscuro y con signo, redondo (Bruno, mismo día: «un boton unico en vez del texto»): el texto sale al pasar el mouse;
 * y quien reporta un problema elige la gravedad, que ordena la lista.
 * Bruno, 25-dic-2026 (pedido de Lorena, `#39bf9fcd`): fotos adjuntas o una captura pegada; en la lista se agrandan al tocarlas.
 * En el POS va abajo a la IZQUIERDA: a la derecha está «Continuar al cobro».
 */
import { useEffect, useMemo, useState, type DragEvent } from 'react'

import { EditorFotos, MiniaturasFotos } from '@/components/agenda/FotosTarea'
import { Badge, Button, Field, Modal, Notice, color, font, radius, space, toneSolid, toneTokens, weight, type Tone } from '@/components/ui'
import { cambiarGravedad, crearReporte, leerReportes, marcarReporte, type Gravedad, type Reporte, type TipoReporte } from '@/lib/reportes/cliente'
import { GRAVEDADES, MAX_FOTOS_REPORTE, ordenarReportes } from '@/lib/reportes/core.core.js'
import { lugarDelReporte, lugarParaMostrar } from '@/lib/reportes/lugar'

const fechaCorta = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' })

const TONO = (g: { tono: string }) => g.tono as Tone

const traeArchivos = (d: DataTransfer | null) => !!d && [...d.types].includes('Files')

/** Las tres gravedades, para elegir una. Con su explicación: sin ella, todo es urgente. */
function ElegirGravedad({ valor, onChange }: { valor: Gravedad | null; onChange: (g: Gravedad) => void }) {
  return (
    <div role="group" aria-label="Gravedad" style={{ display: 'grid', gap: space[1.5] }}>
      <b style={{ fontSize: font.sm, color: color.ink2 }}>Gravedad</b>
      <div style={{ display: 'grid', gap: space[2], gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
        {GRAVEDADES.map((g) => {
          const puesta = valor === g.v
          const t = toneTokens[TONO(g)]
          return (
            <button
              key={g.v}
              type="button"
              aria-pressed={puesta}
              onClick={() => onChange(g.v as Gravedad)}
              style={{
                height: 'auto', fontFamily: 'inherit', display: 'grid', gap: space[0.5], alignContent: 'start', textAlign: 'left', padding: space[3], cursor: 'pointer', borderRadius: radius.md,
                border: `1px solid ${puesta ? t.fg : color.line2}`, boxShadow: puesta ? `inset 0 0 0 1px ${t.fg}` : 'none', background: puesta ? t.bg : color.surface,
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: space[1.5], fontSize: font.base, fontWeight: weight.semibold, color: color.ink }}>
                <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', background: toneSolid[TONO(g)], flex: 'none' }} />
                {g.txt}
              </span>
              <span style={{ fontSize: font.sm, color: color.mut }}>{g.ayuda}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** La gravedad de un reporte de la lista: con su color, y un admin la cambia ahí mismo (los de antes ⛔ tienen). */
function SelectorGravedad({ r, onChange }: { r: Reporte; onChange: (g: Gravedad | null) => void }) {
  const g = GRAVEDADES.find((x) => x.v === r.gravedad)
  const t = toneTokens[g ? TONO(g) : 'neutral']
  return (
    <select
      aria-label="Gravedad"
      value={r.gravedad ?? ''}
      onChange={(e) => onChange((e.target.value || null) as Gravedad | null)}
      style={{ height: 30, padding: `0 ${space[2]}px`, borderRadius: radius.md, border: `1px solid ${g ? t.border : color.line2}`, background: g ? t.bg : color.surface, color: g ? t.fg : color.mut, font: 'inherit', fontSize: font.sm, fontWeight: g ? weight.semibold : weight.normal, cursor: 'pointer' }}
    >
      <option value="">Sin gravedad</option>
      {GRAVEDADES.map((x) => <option key={x.v} value={x.v}>{x.txt}</option>)}
    </select>
  )
}

export function BotonReportes({ seccion, admin, lado = 'derecha' }: { seccion: string | null; admin: boolean; lado?: 'derecha' | 'izquierda' }) {
  const [abierto, setAbierto] = useState(false)
  const [tipo, setTipo] = useState<TipoReporte>('problema')
  const [gravedad, setGravedad] = useState<Gravedad | null>(null)
  const [texto, setTexto] = useState('')
  const [fotos, setFotos] = useState<string[]>([])
  const [subiendo, setSubiendo] = useState(false)
  // Bruno, 25-dic: una foto arrastrada al botón abre el reporte con la foto cargada. En el formulario abierto también se suelta.
  const [soltadas, setSoltadas] = useState<File[]>([])
  const [encima, setEncima] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [msg, setMsg] = useState<{ tono: 'success' | 'danger'; texto: string } | null>(null)
  const [lista, setLista] = useState<Reporte[] | null>(null)
  const [errLista, setErrLista] = useState<string | null>(null)

  useEffect(() => {
    if (!abierto || !admin) return
    let vivo = true
    leerReportes()
      .then((r) => vivo && setLista(r))
      .catch((e) => vivo && setErrLista((e as Error).message))
    return () => {
      vivo = false
    }
  }, [abierto, admin])

  // Soltada al lado, el navegador abría la foto en lugar de la pantalla (en la Caja, con la venta a medio cargar). Donde otro la
  // recibe (`defaultPrevented`, un campo de archivo) ⛔ se toca.
  useEffect(() => {
    const frenar = (e: globalThis.DragEvent) => {
      if (e.defaultPrevented || !traeArchivos(e.dataTransfer) || (e.target instanceof HTMLInputElement && e.target.type === 'file')) return
      e.preventDefault()
      e.dataTransfer!.dropEffect = 'none'
    }
    window.addEventListener('dragover', frenar)
    window.addEventListener('drop', frenar)
    return () => {
      window.removeEventListener('dragover', frenar)
      window.removeEventListener('drop', frenar)
    }
  }, [])

  const recibir = {
    onDragOver: (e: DragEvent) => {
      if (!traeArchivos(e.dataTransfer)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      setEncima(true)
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEncima(false)
    },
    onDrop: (e: DragEvent) => {
      if (!traeArchivos(e.dataTransfer)) return
      e.preventDefault()
      setEncima(false)
      setSoltadas([...e.dataTransfer.files])
      if (!abierto) setMsg(null)
      setAbierto(true)
    },
  }
  const cerrar = () => {
    setAbierto(false)
    setSoltadas([]) // al reabrir ⛔ se suben de nuevo
  }

  async function guardar() {
    setGuardando(true)
    setMsg(null)
    try {
      // La pantalla abierta dice dónde está (el ERP: la pestaña y la venta); si no dijo nada, la sección del monitor.
      await crearReporte({ tipo, texto, gravedad: tipo === 'problema' ? gravedad : null, fotos, seccion: lugarDelReporte(seccion), url: typeof window !== 'undefined' ? window.location.pathname + window.location.search : null })
      setTexto('')
      setFotos([])
      setGravedad(null)
      setMsg({ tono: 'success', texto: 'Guardado. Queda registrado para revisarlo.' })
      if (admin) setLista(await leerReportes())
    } catch (e) {
      setMsg({ tono: 'danger', texto: (e as Error).message })
    } finally {
      setGuardando(false)
    }
  }

  async function marcar(r: Reporte) {
    try {
      const { reporte } = await marcarReporte(r.id, r.estado === 'abierto' ? 'resuelto' : 'abierto')
      setLista((l) => (l ?? []).map((x) => (x.id === reporte.id ? reporte : x)))
    } catch (e) {
      setErrLista((e as Error).message)
    }
  }

  async function gravar(r: Reporte, g: Gravedad | null) {
    try {
      const { reporte } = await cambiarGravedad(r.id, g)
      setLista((l) => (l ?? []).map((x) => (x.id === reporte.id ? reporte : x)))
    } catch (e) {
      setErrLista((e as Error).message)
    }
  }

  const ordenados = useMemo(() => ordenarReportes(lista ?? []), [lista])
  const abiertos = (lista ?? []).filter((r) => r.estado === 'abierto')
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setAbierto(true)
          setMsg(null)
        }}
        title="Reportar un problema o proponer una mejora"
        aria-label="Reportar un problema"
        // `mo-boton-reportes`: en el ERP del celular sube arriba de la barra de abajo (globals.css § erp).
        className="mo-boton-reportes"
        data-encima={encima && !abierto ? '' : undefined}
        {...recibir}
        style={{
          position: 'fixed',
          bottom: 16,
          [lado === 'derecha' ? 'right' : 'left']: 16,
          // Debajo de las ventanas (`.mo-backdrop`, z 200): en el celular tapaba el botón de guardar de
          // «Nueva tarea» (Darío, 20-oct). Con una ventana abierta queda atrás del velo, como el resto.
          zIndex: 150,
          height: 48,
          minWidth: 48,
          fontFamily: 'inherit',
          display: 'inline-flex',
          alignItems: 'center',
          padding: '0 9px',
          borderRadius: radius.pill,
          border: `1px solid ${color.surface}`,
          background: color.ink,
          color: color.surface,
          fontSize: font.base,
          fontWeight: weight.semibold,
          boxShadow: '0 4px 14px rgba(0,0,0,.28)',
          cursor: 'pointer',
        }}
      >
        <span aria-hidden style={{ width: 28, height: 28, flex: 'none', borderRadius: '50%', background: color.danger, fontSize: font.lg, display: 'grid', placeItems: 'center', fontWeight: weight.heavy, lineHeight: 1 }}>!</span>
        <span className="mo-boton-reportes-texto">Reportar un problema</span>
      </button>
      {abierto && (
        <Modal abierto onCerrar={cerrar} titulo="Reportar un problema" ancho={admin ? 'xl' : undefined}>
          <div {...recibir} style={{ display: 'grid', gap: space[3], borderRadius: radius.md, outline: encima ? `2px dashed ${color.brand}` : undefined, outlineOffset: 6 }}>
            <div style={{ display: 'flex', gap: space[2] }}>
              {(['problema', 'falta'] as const).map((t) => (
                <Button key={t} size="sm" variant={tipo === t ? 'solid' : 'outline'} tone={tipo === t ? 'brand' : 'neutral'} onClick={() => setTipo(t)} aria-pressed={tipo === t}>
                  {t === 'problema' ? 'Algo no funciona' : 'Propuesta de mejora'}
                </Button>
              ))}
            </div>
            <Field label={tipo === 'problema' ? '¿Qué pasó? Contá qué estabas haciendo.' : '¿Qué mejorarías?'}>
              <textarea
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                rows={5}
                maxLength={4000}
                style={{ width: '100%', resize: 'vertical', padding: space[2], border: `1px solid ${color.line2}`, borderRadius: radius.md, font: 'inherit', fontSize: font.base }}
                data-foco
              />
            </Field>
            <div style={{ display: 'flex', gap: space[2], alignItems: 'center', flexWrap: 'wrap' }}>
              <EditorFotos fotos={fotos} onChange={setFotos} carpeta="reportes" tope={MAX_FOTOS_REPORTE} pegar soltadas={soltadas} onSubiendo={setSubiendo} />
              {fotos.length === 0 && <span className="mo-solo-compu" style={{ fontSize: font.sm, color: color.mut }}>O pegá una captura con Ctrl+V.</span>}
            </div>
            {tipo === 'problema' && <ElegirGravedad valor={gravedad} onChange={setGravedad} />}
            <span style={{ fontSize: font.sm, color: color.mut }}>Se guarda con tu usuario y la pantalla en la que estás.</span>
            <div>
              <Button tone="brand" variant="solid" loading={guardando} disabled={subiendo || !texto.trim() || (tipo === 'problema' && !gravedad)} onClick={guardar}>
                Guardar
              </Button>
            </div>
            {msg && <Notice tone={msg.tono}>{msg.texto}</Notice>}
            {admin && (
              <div style={{ display: 'grid', gap: space[1.5], borderTop: `1px solid ${color.line}`, paddingTop: space[3] }}>
                <b style={{ fontSize: font.base }}>Reportes{lista ? ` · ${abiertos.length} ${abiertos.length === 1 ? 'abierto' : 'abiertos'}` : ''}</b>
                {errLista && <Notice tone="danger">{errLista}</Notice>}
                {!lista && !errLista && <span style={{ fontSize: font.sm, color: color.mut }}>Leyendo…</span>}
                {lista && lista.length === 0 && <span style={{ fontSize: font.sm, color: color.mut }}>Reportes: ninguno.</span>}
                {abiertos.length > 0 && (
                  <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap' }}>
                    {GRAVEDADES.map((g) => (
                      <Badge key={g.v} tone={TONO(g)}>{g.txt} · {abiertos.filter((r) => r.gravedad === g.v).length}</Badge>
                    ))}
                    <Badge>Sin gravedad · {abiertos.filter((r) => !r.gravedad).length}</Badge>
                  </div>
                )}
                {ordenados.map((r) => (
                  <div key={r.id} style={{ display: 'grid', gap: space[0.5], padding: space[2], border: `1px solid ${color.line}`, borderRadius: radius.md, opacity: r.estado === 'resuelto' ? 0.6 : 1 }}>
                    <div style={{ display: 'flex', gap: space[2], alignItems: 'center', flexWrap: 'wrap', fontSize: font.sm }}>
                      <Badge>{r.tipo === 'problema' ? 'Problema' : 'Mejora'}</Badge>
                      <b>{r.autor}</b>
                      <span style={{ color: color.mut }}>{fechaCorta(r.creado_en)}</span>
                      {lugarParaMostrar(r.seccion, r.url) && <span style={{ color: color.mut }} title={r.url ?? undefined}>· {lugarParaMostrar(r.seccion, r.url)}</span>}
                      <span style={{ flex: 1 }} />
                      <SelectorGravedad r={r} onChange={(g) => gravar(r, g)} />
                      <Button size="sm" variant="ghost" onClick={() => marcar(r)}>
                        {r.estado === 'abierto' ? 'Marcar resuelto' : 'Reabrir'}
                      </Button>
                    </div>
                    <span style={{ whiteSpace: 'pre-wrap', fontSize: font.base }}>{r.texto}</span>
                    <MiniaturasFotos fotos={r.fotos} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
