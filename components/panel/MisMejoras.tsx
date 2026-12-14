'use client'

/**
 * «Resolver o mejorar» del panel de WhatsApp (Darío, 14-dic-2026). Lo mismo que «Reportar un problema» del resto del
 * Monitor, pero la lista es de Darío y no de Bruno: se guarda con el lugar «Panel CRM › <cliente>» y el servidor
 * (`api/_reportes.js`) la separa de la general. Botón chico al final de las solapas: el panel mide 360 px.
 */
import { useEffect, useState } from 'react'

import { Badge, Button, Field, Icono, Modal, Notice } from '@/components/ui'
import { color, font, radius, space } from '@/components/ui/tokens'
import { crearReporte, leerReportes, marcarReporte, type Reporte, type TipoReporte } from '@/lib/reportes/cliente'
import { SECCION_PANEL } from '@/lib/reportes/core.core.js'

const fechaCorta = (iso: string) =>
  new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' })

/** «Panel CRM › Juan Pérez» ⇒ «Juan Pérez». */
const clienteDe = (seccion: string | null) => (seccion ?? '').slice(SECCION_PANEL.length).replace(/^\s*›\s*/, '')

export function MisMejoras({ cliente }: { cliente: string | null }) {
  const [abierto, setAbierto] = useState(false)
  const [tipo, setTipo] = useState<TipoReporte>('problema')
  const [texto, setTexto] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [msg, setMsg] = useState<{ tono: 'success' | 'danger'; texto: string } | null>(null)
  const [lista, setLista] = useState<Reporte[] | null>(null)
  const [errLista, setErrLista] = useState<string | null>(null)
  const [verResueltos, setVerResueltos] = useState(false)

  useEffect(() => {
    if (!abierto) return
    let vivo = true
    leerReportes('panel')
      .then((r) => vivo && setLista(r))
      .catch((e) => vivo && setErrLista((e as Error).message))
    return () => {
      vivo = false
    }
  }, [abierto])

  async function guardar() {
    setGuardando(true)
    setMsg(null)
    try {
      const seccion = cliente ? `${SECCION_PANEL} › ${cliente}` : SECCION_PANEL
      await crearReporte({ tipo, texto, seccion, url: null })
      setTexto('')
      setMsg({ tono: 'success', texto: 'Anotado.' })
      setLista(await leerReportes('panel'))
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

  const abiertos = (lista ?? []).filter((r) => r.estado === 'abierto')
  const resueltos = (lista ?? []).filter((r) => r.estado === 'resuelto')
  const mostrar = verResueltos ? [...abiertos, ...resueltos] : abiertos

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setAbierto(true)
          setMsg(null)
        }}
        title="Resolver o mejorar"
        aria-label="Resolver o mejorar"
        style={{ flex: 'none', padding: '7px 10px', border: 0, background: 'none', color: color.sideInk2, cursor: 'pointer', display: 'flex', alignItems: 'center' }}
      >
        <Icono nombre="nota" size={15} />
      </button>
      {abierto && (
        <Modal abierto onCerrar={() => setAbierto(false)} titulo="Resolver o mejorar">
          <div style={{ display: 'grid', gap: space[3] }}>
            <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap' }}>
              {(['problema', 'falta'] as const).map((t) => (
                <Button key={t} size="sm" variant={tipo === t ? 'solid' : 'outline'} tone={tipo === t ? 'brand' : 'neutral'} onClick={() => setTipo(t)} aria-pressed={tipo === t}>
                  {t === 'problema' ? 'Para resolver' : 'Mejora'}
                </Button>
              ))}
            </div>
            <Field label={tipo === 'problema' ? '¿Qué pasó?' : '¿Qué mejorarías?'}>
              <textarea
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                rows={4}
                maxLength={4000}
                style={{ width: '100%', resize: 'vertical', padding: space[2], border: `1px solid ${color.line2}`, borderRadius: radius.md, font: 'inherit', fontSize: font.base }}
                data-foco
              />
            </Field>
            {cliente && <span style={{ fontSize: font.sm, color: color.mut }}>Cliente: {cliente}</span>}
            <div>
              <Button tone="brand" variant="solid" loading={guardando} disabled={!texto.trim()} onClick={guardar}>
                Guardar
              </Button>
            </div>
            {msg && <Notice tone={msg.tono}>{msg.texto}</Notice>}
            <div style={{ display: 'grid', gap: space[1.5], borderTop: `1px solid ${color.line}`, paddingTop: space[3] }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: space[2] }}>
                <b style={{ fontSize: font.base }}>Pendientes{lista ? ` · ${abiertos.length}` : ''}</b>
                <span style={{ flex: 1 }} />
                {resueltos.length > 0 && (
                  <Button size="sm" variant="ghost" onClick={() => setVerResueltos((v) => !v)}>
                    {verResueltos ? 'Ocultar resueltos' : `Resueltos (${resueltos.length})`}
                  </Button>
                )}
              </div>
              {errLista && <Notice tone="danger">{errLista}</Notice>}
              {!lista && !errLista && <span style={{ fontSize: font.sm, color: color.mut }}>Leyendo…</span>}
              {lista && mostrar.length === 0 && <span style={{ fontSize: font.sm, color: color.mut }}>Nada pendiente.</span>}
              {mostrar.map((r) => (
                <div key={r.id} style={{ display: 'grid', gap: space[0.5], padding: space[2], border: `1px solid ${color.line}`, borderRadius: radius.md, opacity: r.estado === 'resuelto' ? 0.6 : 1 }}>
                  <div style={{ display: 'flex', gap: space[2], alignItems: 'center', flexWrap: 'wrap', fontSize: font.sm }}>
                    <Badge tone={r.tipo === 'problema' ? 'danger' : 'warning'}>{r.tipo === 'problema' ? 'Resolver' : 'Mejora'}</Badge>
                    <span style={{ color: color.mut }}>{fechaCorta(r.creado_en)}</span>
                    {clienteDe(r.seccion) && <span style={{ color: color.mut }}>· {clienteDe(r.seccion)}</span>}
                    <span style={{ flex: 1 }} />
                    <Button size="sm" variant="ghost" onClick={() => marcar(r)}>
                      {r.estado === 'abierto' ? 'Marcar resuelto' : 'Reabrir'}
                    </Button>
                  </div>
                  <span style={{ whiteSpace: 'pre-wrap', fontSize: font.base }}>{r.texto}</span>
                </div>
              ))}
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
