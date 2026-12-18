'use client'

/**
 * Recibir varias solicitudes en un mismo escaneo (Tablero 1090; pedido de Lorena, diseño aprobado por Bruno el 17-dic-2026:
 * https://claude.ai/artifact/Py2C4uFBg1yiTzXCnsQ2Hy). Se seleccionan en Preparadas y cada una conserva su cuenta: lo escaneado
 * va a la que salió primero (`escanearVarias`), y lo que queda a la mitad sigue en «Seguir recibiendo», una por una.
 *
 * El guardado es el de siempre (`useAutosave` + `guardado.ts`), por solicitud: ⛔ se reescribe acá.
 */

import { useCallback, useEffect, useState } from 'react'
import {
  cerrarRecepcion, destinoPara, enOrdenDeSalida, enSalida, escanearVarias, estadoPos, faltaRecibir, PALABRAS, porRecibir, recibirUno, sacarRecibido,
  type QuienPos, type SolicitudPos,
} from '@/lib/sesionfotos/pos'
import { destinoDe } from '@/lib/sesionfotos/pos.core.js'
import { clasificarRespaldos, eliminarRespaldo, eliminarRespaldoSiIgual, type Respaldo } from '@/lib/sesionfotos/respaldo'
import type { ItemSolicitud, Origen, Solicitud } from '@/lib/sesionfotos/tipos'
import { BarraRepo, FotoProducto } from '@/components/reposicion/partes'
import { color, useConfirmar, useToast } from '@/components/ui'
import { AvisoGuardado, lasTodas, useAutosave } from '../autosave'
import { abrirBases, accionSobre, anotarBase, guardarConteos, type Persistir } from './guardado'
import type { AccionesPos } from './useAccionesPos'
import { ahora, Almanaque, BotonGrande, CampoEscaneo, CartelRojo, COLOR_ESTADO, Etiqueta, IconoInfo, LADO, PastillaLado, Segmento, sonar, type FotoDe } from './partes'

const nombreDe = (s: SolicitudPos) => s.descripcion || 'Sin motivo'

export function VariasPos({
  ids,
  data,
  quien,
  usuario,
  mapaBc,
  catalogoListo,
  acciones,
  fotoDe,
  persistir,
  onVolver,
  onAbrir,
  onInfo,
}: {
  ids: string[]
  data: SolicitudPos[]
  quien: QuienPos
  usuario: string
  mapaBc: Record<string, string>
  catalogoListo: boolean
  acciones: AccionesPos
  fotoDe: FotoDe
  persistir: Persistir
  onVolver: () => void
  onAbrir: (id: string) => void
  onInfo: () => void
}) {
  const { confirmar } = useConfirmar()
  const toast = useToast()

  // ── las copias de trabajo y su guardado ──
  const [iniciales] = useState(() => enOrdenDeSalida(data.filter((s) => ids.includes(s.id))))
  const [works, setWorks] = useState(iniciales)
  useEffect(() => abrirBases(iniciales), [iniciales])
  const persistTodas = useCallback((ws: SolicitudPos[], opts?: { silencioso?: boolean }) => guardarConteos(ws, iniciales, persistir, opts), [persistir, iniciales])
  const [alAbrir] = useState(() => clasificarRespaldos(iniciales))
  const auto = useAutosave(works, iniciales, persistTodas, lasTodas as (ws: SolicitudPos[]) => Solicitud[], alAbrir.iguales)
  const [pendientes, setPendientes] = useState<Respaldo[]>(alAbrir.distintos)
  const [ocupado, setOcupado] = useState(false)
  const bloqueado = auto.sinGuardar || pendientes.length > 0 || ocupado

  const [destinoElegido, setDestino] = useState<Origen>('deposito')
  const destino = destinoPara(quien.vis, quien.administracion, destinoElegido)
  const vis = quien.vis.length === 2 ? undefined : quien.vis
  const [ultimo, setUltimo] = useState<{ id: string; vid: string; tambien: string[]; sobra?: boolean } | null>(null)
  const [cartel, setCartel] = useState<{ titulo: string; texto: string } | null>(null)
  const [foco, setFoco] = useState(0)
  const [abiertas, setAbiertas] = useState<Record<string, boolean>>({})

  const suyos = (s: SolicitudPos) => (s.items || []).filter((i) => enSalida(s, i) > 0 && (!vis || vis.includes(i.origen)))
  const recibidas = (s: SolicitudPos, i: ItemSolicitud) => enSalida(s, i) - faltaRecibir(s, i)
  const cuenta = (s: SolicitudPos) => {
    const t = suyos(s).reduce((a, i) => a + enSalida(s, i), 0)
    const falta = porRecibir(s, vis)
    return { t, falta, hecho: t - falta }
  }
  const total = works.reduce((a, s) => a + cuenta(s).t, 0)
  const hecho = works.reduce((a, s) => a + cuenta(s).hecho, 0)
  const listo = total > 0 && hecho >= total

  const leer = (code: string) => {
    if (bloqueado) {
      sonar('no')
      toast.error('Mirá el aviso de arriba antes de seguir.')
      return
    }
    const { sols, resultado: r } = escanearVarias(works, code, mapaBc, destino, { por: usuario, ts: ahora() })
    if (r.tipo === 'no-esta') {
      sonar('no')
      setCartel({ titulo: PALABRAS.noEstaEnLista, texto: `«${code}»: producto o talle equivocado.` })
      return
    }
    if (r.tipo === 'ya-completo') {
      sonar('no')
      setUltimo({ id: r.en.sol.id, vid: r.en.item.vid, tambien: [], sobra: true })
      return
    }
    setWorks(sols)
    setUltimo({ id: r.en.sol.id, vid: r.en.item.vid, tambien: r.tambien.map(nombreDe) })
    sonar(r.cerro ? 'fin' : 'ok')
    if (r.cerro) toast.ok(`${nombreDe(r.en.sol)}: volvió todo, solicitud cerrada.`)
  }

  /** «a mano» − / + (lo sin código). */
  const mas = (s: SolicitudPos, it: ItemSolicitud, d: 1 | -1) => {
    if (bloqueado) return
    const n = d > 0 ? recibirUno(s, it, destino, { por: usuario, ts: ahora() }).sol : sacarRecibido(s, it.vid)
    setWorks((l) => l.map((x) => (x.id === s.id ? n : x)))
    setUltimo({ id: s.id, vid: it.vid, tambien: [] })
  }

  const cerrarRec = async (s: SolicitudPos) => {
    const { hecho: h, falta } = cuenta(s)
    const ok = await confirmar({ titulo: '¿Cerrar la recepción?', ok: PALABRAS.cerrarRecepcion, mensaje: `${nombreDe(s)} · ${h} recibidos · ${falta} ${PALABRAS.sinDevolver.toLowerCase()}` })
    if (!ok) return
    setOcupado(true)
    try {
      let error: string | null = null
      const r = await accionSobre(acciones, s, iniciales.find((x) => x.id === s.id) ?? s, (x) => {
        const c = cerrarRecepcion(x, { por: usuario, ts: ahora() })
        if ('error' in c) {
          error = c.error
          return x
        }
        return c.sol
      })
      if (error) return toast.error(error)
      if (!r) return
      setWorks((l) => l.map((x) => (x.id === r.id ? r : x)))
      const quedan = porRecibir(r)
      toast.ok(`Solicitud cerrada.${quedan ? ` ${quedan} ${PALABRAS.sinDevolver.toLowerCase()}: los sigue Administración.` : ''}`)
    } finally {
      setOcupado(false)
      setFoco((f) => f + 1)
    }
  }

  /** Se guarda ANTES de abrirla: si ⛔, la otra pantalla arrancaría de una copia vieja. */
  const abrir = async (id: string) => {
    if (bloqueado) return
    setOcupado(true)
    const ok = await persistTodas(works)
    setOcupado(false)
    if (!ok) return
    // Ya está en la base: sin esto, la otra pantalla ofrecería «recuperar» la copia de la compu y frenaría el escaneo.
    works.forEach(eliminarRespaldoSiIgual)
    onAbrir(id)
  }

  const us = ultimo ? works.find((s) => s.id === ultimo.id) : null
  const ul = us && ultimo ? us.items.find((i) => i.vid === ultimo.vid) : null
  const recibidoPor: Partial<Record<Origen, number>> = {}
  for (const s of works)
    for (const i of suyos(s))
      for (let u = 0; u < recibidas(s, i); u++) {
        const d = destinoDe(s, i, u) as Origen
        recibidoPor[d] = (recibidoPor[d] || 0) + 1
      }
  const pie = listo ? COLOR_ESTADO.cerrada : COLOR_ESTADO.preparada

  return (
    <>
      <BarraRepo
        izquierda={
          <>
            <button type="button" className="repo-tbtn" onClick={onVolver}>
              ← Volver
            </button>
            <div style={{ display: 'grid', lineHeight: 1.25 }}>
              <b style={{ fontSize: 15, color: color.sideActiveInk }}>{PALABRAS.recibir}</b>
              <span style={{ fontSize: 12, color: color.sideInk2 }}>{works.length} solicitudes</span>
            </div>
          </>
        }
        derecha={
          <>
            <span style={{ fontSize: 12, color: auto.sinGuardar ? color.sideDanger : color.sideOk }}>{auto.sinGuardar ? '● Sin guardar' : '✓ Guardado'}</span>
            <button type="button" className="repo-tbtn icono" onClick={onInfo} aria-label="Cómo se usa" title="Cómo se usa">
              <IconoInfo />
            </button>
          </>
        }
      />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, maxWidth: 1400, width: '100%', boxSizing: 'border-box', margin: '0 auto', padding: '16px 0', alignItems: 'flex-start' }}>
        <section style={{ flex: '999 1 560px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <AvisoGuardado
            sinGuardar={auto.sinGuardar}
            guardando={auto.guardando}
            onReintentar={auto.reintentar}
            pendientes={pendientes}
            onRecuperar={() => {
              const por = new Map(pendientes.map((r) => [r.sol.id, r.sol as SolicitudPos]))
              setPendientes([])
              setWorks((l) => l.map((x) => por.get(x.id) ?? x))
            }}
            onEliminar={() => {
              pendientes.forEach((r) => eliminarRespaldo(r.sol.id))
              works.forEach(anotarBase)
              setPendientes([])
            }}
          />

          <div className="sfp-card" style={{ padding: 16, display: 'grid', gap: 12 }}>
            {quien.administracion ? (
              <div style={{ display: 'grid', gap: 6, justifyItems: 'start', fontSize: 12, fontWeight: 600, color: color.ink2 }}>
                {PALABRAS.destino}
                <Segmento
                  ancho={260}
                  valor={destinoElegido}
                  onChange={(v) => {
                    setDestino(v)
                    setFoco((f) => f + 1)
                  }}
                  opciones={[{ v: 'deposito', txt: 'Depósito' }, { v: 'local', txt: 'Local' }]}
                />
              </div>
            ) : (
              <div className="sfp-k">
                {PALABRAS.destino}: <b>{LADO[destino]}</b>
              </div>
            )}
            <CampoEscaneo placeholder={catalogoListo ? 'Escanear lo que vuelve…' : 'Leyendo…'} onLeer={leer} disabled={bloqueado || !!cartel} foco={foco} />
            {us && ul ? (
              <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', padding: 14, borderRadius: 12, border: `2px solid ${ultimo?.sobra ? color.dangerInk : color.brandSolid}`, background: ultimo?.sobra ? color.dangerBg : '#f8f9ff' }}>
                <FotoProducto src={fotoDe({ sku: ul.sku, nombre: ul.nombre })} nombre={ul.nombre} size={64} />
                <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                  <div style={{ fontSize: ultimo?.sobra ? 20 : 11.5, fontWeight: 800, color: ultimo?.sobra ? color.dangerInk : color.brand, letterSpacing: '.04em' }}>{ultimo?.sobra ? 'PRODUCTO EXCEDENTE' : 'ÚLTIMO ESCANEADO'}</div>
                  <div style={{ fontSize: 17, fontWeight: 700 }}>
                    {ul.nombre} · {ul.variante}
                  </div>
                  {ultimo?.sobra ? (
                    <div style={{ fontSize: 14, fontWeight: 700, color: color.dangerInk }}>Ya estaba completo. Este no se sumó.</div>
                  ) : (
                    <div style={{ fontSize: 15, fontWeight: 700, color: color.brand, marginTop: 2 }}>→ {nombreDe(us)}</div>
                  )}
                  <div className="sfp-k">
                    {ultimo?.sobra ? nombreDe(us) : `Entra a ${LADO[destino]}`} · {ul.sku || 'sin código'}
                  </div>
                  {!!ultimo?.tambien.length && (
                    <div style={{ marginTop: 6 }}>
                      <Etiqueta tono="wa">
                        {PALABRAS.tambienEsta} {ultimo.tambien.join(' y ')}
                      </Etiqueta>
                    </div>
                  )}
                </div>
                <div style={{ textAlign: 'center', minWidth: 72 }}>
                  <div className="sfp-sec">RECIBIDO</div>
                  <div style={{ fontSize: 26, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                    {recibidas(us, ul)}/{enSalida(us, ul)}
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ padding: 14, border: `1px dashed ${color.line2}`, borderRadius: 12, textAlign: 'center', color: color.mut, fontSize: 13.5 }}>Escaneá lo que vuelve de la sesión.</div>
            )}
          </div>

          {works.map((s) => {
            const { t, falta, hecho: h } = cuenta(s)
            const lista = falta === 0
            const cerrada = estadoPos(s) === 'cerrada'
            const c = lista ? COLOR_ESTADO.cerrada : COLOR_ESTADO.pendiente
            const abierta = !!abiertas[s.id]
            return (
              <div key={s.id} className="sfp-card" style={{ overflow: 'hidden', outline: ultimo?.id === s.id && !ultimo.sobra ? `2px solid ${color.brandSolid}` : undefined }}>
                <div style={{ padding: '12px 16px', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', background: c.bg, borderBottom: `1px solid ${c.borde}` }}>
                  <Almanaque fecha={s.fecha} estado={lista ? 'cerrada' : 'preparada'} />
                  <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                    <b style={{ fontSize: 14 }}>{nombreDe(s)}</b>
                    <div style={{ fontSize: 13, fontWeight: 700, color: lista ? color.successInk : color.warningInk }}>
                      {h} de {t} recibidos
                    </div>
                  </div>
                  {lista ? (
                    <Etiqueta tono="ok">{PALABRAS.recibido}</Etiqueta>
                  ) : cerrada ? (
                    <Etiqueta tono="da">
                      {PALABRAS.cerrada} · {falta} {PALABRAS.sinDevolver.toLowerCase()}
                    </Etiqueta>
                  ) : (
                    quien.administracion && (
                      <button type="button" className="sfp-b" onClick={() => void cerrarRec(s)} disabled={bloqueado} aria-label={`${PALABRAS.cerrarRecepcion} de «${nombreDe(s)}»`}>
                        {PALABRAS.cerrarRecepcion}
                      </button>
                    )
                  )}
                  <button type="button" className="sfp-bg" onClick={() => void abrir(s.id)} disabled={bloqueado} aria-label={`Ver solicitud «${nombreDe(s)}»`}>
                    Ver solicitud
                  </button>
                </div>
                {!lista && (
                  <button type="button" aria-expanded={abierta} onClick={() => setAbiertas((a) => ({ ...a, [s.id]: !a[s.id] }))} style={{ width: '100%', height: 38, textAlign: 'left', border: 0, background: '#fff', padding: '0 16px', fontSize: 12, fontWeight: 800, color: color.ink2, letterSpacing: '.04em', cursor: 'pointer' }}>
                    {abierta ? '▾' : '▸'} FALTAN · {falta}
                  </button>
                )}
                {abierta &&
                  suyos(s)
                    .filter((i) => faltaRecibir(s, i) > 0)
                    .map((i) => (
                      <div key={i.vid} className="sfp-fila" style={{ padding: '8px 16px' }}>
                        <FotoProducto src={i.manual ? null : fotoDe({ sku: i.sku, nombre: i.nombre })} nombre={i.nombre} size={40} />
                        <div style={{ flex: '1 1 160px', minWidth: 0 }}>
                          <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                            {i.nombre} <span style={{ fontWeight: 500, color: color.ink2 }}>· {i.variante}</span>
                          </div>
                          <div className="sfp-k">{i.manual ? 'sin código' : i.sku}</div>
                        </div>
                        <PastillaLado o={i.origen} />
                        {i.manual && (
                          <>
                            <button type="button" className="sfp-b" style={{ width: 30, height: 30, padding: 0, justifyContent: 'center' }} onClick={() => mas(s, i, -1)} aria-label={`Restar 1 a «${i.nombre}»`}>
                              −
                            </button>
                            <button type="button" className="sfp-b" style={{ width: 30, height: 30, padding: 0, justifyContent: 'center' }} onClick={() => mas(s, i, 1)} aria-label={`Agregar 1 a «${i.nombre}»`}>
                              +
                            </button>
                          </>
                        )}
                        <b style={{ minWidth: 44, textAlign: 'right', fontSize: 16, fontVariantNumeric: 'tabular-nums' }}>
                          {recibidas(s, i)}/{enSalida(s, i)}
                        </b>
                      </div>
                    ))}
              </div>
            )
          })}
        </section>

        <aside className="sfp-card sfp-resumen" style={{ flex: '1 1 340px', maxWidth: 400, position: 'sticky', top: 72, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <div className="sfp-resumen-det" style={{ padding: 16, display: 'grid', gap: 10, fontSize: 13.5 }}>
            {works.map((s) => {
              const { t, falta, hecho: h } = cuenta(s)
              return (
                <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                  <span style={{ minWidth: 0 }}>{nombreDe(s)}</span>
                  <b style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', color: falta ? color.ink : color.successInk }}>
                    {h} de {t}
                  </b>
                </div>
              )
            })}
            {hecho > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: `1px solid ${color.bg2}`, paddingTop: 10 }}>
                <span>Recibido</span>
                <b>
                  {(['deposito', 'local'] as Origen[])
                    .filter((o) => recibidoPor[o])
                    .map((o) => `${LADO[o]} ${recibidoPor[o]}`)
                    .join(' · ')}
                </b>
              </div>
            )}
          </div>
          <div style={{ borderTop: `1px solid ${pie.borde}`, background: pie.bg, padding: 16, display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <span className="sfp-sec" style={{ color: pie.tinta }}>RECIBIDO</span>
              <span style={{ fontSize: 30, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: pie.tinta }}>
                {hecho} de {total}
              </span>
            </div>
            <div style={{ height: 8, borderRadius: 99, background: pie.borde, overflow: 'hidden' }}>
              <div style={{ height: '100%', borderRadius: 99, width: `${Math.round((hecho / Math.max(1, total)) * 100)}%`, background: listo ? '#067647' : '#4f46e5' }} />
            </div>
            {listo && <BotonGrande texto={PALABRAS.recibido} listo />}
          </div>
        </aside>
      </div>

      {cartel && (
        <CartelRojo
          titulo={cartel.titulo}
          texto={cartel.texto}
          onCerrar={() => {
            setCartel(null)
            setFoco((f) => f + 1)
          }}
        />
      )}
    </>
  )
}
