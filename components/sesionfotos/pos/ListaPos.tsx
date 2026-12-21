'use client'

/**
 * La lista de Sesión de fotos con la forma del POS: pestañas Abiertas · Preparadas · Cerradas (y «Sin devolver» para
 * Administración), una fila por solicitud con el botón de quien trabaja (`botonFila`), y arriba los «Verificar stock» de la
 * Agenda de Administración. Todo sale de `lib/sesionfotos/pos.ts`.
 */

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { leerAgenda } from '@/lib/agenda/cliente'
import { ETIQUETA_LINEA, type Linea } from '@/lib/lineas'
import {
  botonFila, destinoPara, escanearRec, estadoPara, estadoPos, ladoDe, ladosConItems, PALABRAS, pestanaDe, porRecibir, puedeEliminar,
  recibirUno, sinDevolver, sinDevolverEnErp, visibles, type Pestana, type QuienPos, type SolicitudPos,
} from '@/lib/sesionfotos/pos'
import { faltaRecibir } from '@/lib/sesionfotos/pos.core.js'
import type { ItemSolicitud, Origen } from '@/lib/sesionfotos/tipos'
import { color, useConfirmar, useToast } from '@/components/ui'
import { FotoProducto } from '@/components/reposicion/partes'
import { ahora, Almanaque, CampoEscaneo, CartelRojo, Etiqueta, IconoPapelera, LADO, Segmento, sonar, Vacio, type FotoDe, type Tono } from './partes'

const ESTADO: Record<string, [string, Tono]> = { pendiente: [PALABRAS.pendiente, 'wa'], preparada: [PALABRAS.preparada, 'br'], cerrada: [PALABRAS.cerrada, 'ne'] }
const fechaCorta = (f: string) => (/^\d{4}-\d{2}-\d{2}/.test(f) ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : f)

export function ListaPos({
  tabInicial,
  fotoDe,
  data,
  quien,
  linea,
  usuario,
  mapaBc,
  persistir,
  onAbrir,
  onRecibirVarias,
}: {
  /** Al volver de recibir varias se queda en Preparadas, donde estaban. */
  tabInicial?: Pestana
  fotoDe: FotoDe
  data: SolicitudPos[]
  quien: QuienPos
  linea: Linea
  usuario: string
  mapaBc: Record<string, string>
  persistir: (mutar: (l: SolicitudPos[]) => SolicitudPos[]) => Promise<boolean>
  onAbrir: (id: string, modo?: 'preparar' | 'recibir') => void
  onRecibirVarias: (ids: string[]) => void
}) {
  const { confirmar } = useConfirmar()
  const toast = useToast()
  const [tab, setTab] = useState<Pestana>(tabInicial ?? 'abiertas')
  const [destino, setDestino] = useState<Origen>('deposito')
  // «Seleccionar varias» en Preparadas: `null` = cerrado (sin cuadraditos).
  const [elegidas, setElegidas] = useState<string[] | null>(null)
  const [cartel, setCartel] = useState<{ titulo: string; texto: string } | null>(null)

  const mias = useMemo(() => visibles(data, quien.vis).slice().sort((a, b) => (b.creado || 0) - (a.creado || 0)), [data, quien.vis])
  const deTab = useMemo(() => {
    const out: Record<Exclude<Pestana, 'sindev'>, SolicitudPos[]> = { abiertas: [], preparadas: [], cerradas: [] }
    for (const s of mias) out[pestanaDe(s, quien.vis) as Exclude<Pestana, 'sindev'>].push(s)
    return out
  }, [mias, quien.vis])
  // Sólo lo que salió por Areben Gestión: lo de la época de GN ⛔ vuelve a ningún stock (#060eadf1).
  const sd = useMemo(() => data.flatMap((s) => sinDevolverEnErp(s).map((it) => ({ s, it }))), [data])
  const nSd = sd.reduce((a, x) => a + x.it.falta, 0)

  const pestanas: Array<{ v: Pestana; txt: string; n: number; tono: Tono }> = [
    { v: 'abiertas', txt: PALABRAS.abiertas, n: deTab.abiertas.length, tono: 'ne' },
    { v: 'preparadas', txt: PALABRAS.preparadas, n: deTab.preparadas.length, tono: 'ne' },
    { v: 'cerradas', txt: PALABRAS.cerradas, n: deTab.cerradas.length, tono: 'ne' },
    ...(quien.administracion ? [{ v: 'sindev' as Pestana, txt: PALABRAS.sinDevolver, n: nSd, tono: (nSd ? 'da' : 'ne') as Tono }] : []),
  ]
  const actual = tab === 'sindev' && !quien.administracion ? 'abiertas' : tab
  const filas = actual === 'sindev' ? [] : deTab[actual]
  const recibibles = actual === 'preparadas' ? filas.filter((s) => botonFila(s, quien)?.accion === 'recibir') : []
  const seleccionando = recibibles.length > 1 && elegidas != null
  const van = seleccionando ? recibibles.filter((s) => elegidas.includes(s.id)) : []
  const alternar = (id: string) => setElegidas((l) => (!l ? l : l.includes(id) ? l.filter((x) => x !== id) : [...l, id]))
  const vacio = { abiertas: 'Sin solicitudes abiertas.', preparadas: 'Sin solicitudes preparadas.', cerradas: 'Sin solicitudes cerradas.', sindev: 'Ningún producto sin devolver.' }[actual]

  // «Sin devolver»: lo escaneado entra al stock del Destino (Administración elige, Depósito marcado).
  const dest = destinoPara(quien.vis, quien.administracion, destino)
  const recibirDe = async (s: SolicitudPos, it: ItemSolicitud) => {
    const datos = { por: usuario, ts: ahora() }
    const ok = await persistir((l) => l.map((x) => (x.id === s.id ? recibirUno(x, (x.items || []).find((i) => i.vid === it.vid) || it, dest, datos).sol : x)))
    if (ok) {
      sonar('ok')
      toast.ok(`Recibido en ${LADO[dest]}: ${it.nombre} · ${it.variante}.`)
    }
  }
  const leerSinDevolver = (code: string) => {
    const hit = sd.find(({ s }) => escanearRec(s, code, mapaBc, dest, { por: usuario, ts: ahora() }).resultado.tipo === 'ok')
    if (!hit) {
      sonar('no')
      setCartel({ titulo: `No está en ${PALABRAS.sinDevolver}`, texto: `«${code}»: producto o talle equivocado.` })
      return
    }
    const datos = { por: usuario, ts: ahora() }
    void persistir((l) => l.map((x) => (x.id === hit.s.id ? escanearRec(x, code, mapaBc, dest, datos).sol : x))).then((ok) => {
      if (!ok) return
      sonar('ok')
      toast.ok(`Recibido en ${LADO[dest]}: ${hit.it.nombre} · ${hit.it.variante}.`)
    })
  }

  const eliminar = async (s: SolicitudPos) => {
    const ok = await confirmar({ titulo: 'Eliminar del historial', tono: 'danger', ok: 'Eliminar', mensaje: `Se elimina la solicitud «${s.descripcion || s.id}» del historial compartido. No hay papelera.` })
    if (ok) await persistir((l) => l.filter((x) => x.id !== s.id))
  }

  return (
    <main style={{ maxWidth: 1200, width: '100%', boxSizing: 'border-box', margin: '0 auto', padding: '20px 0 96px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      {quien.administracion && <PendientesAgenda linea={linea} />}

      <section className="sfp-card" style={{ overflow: 'hidden' }}>
        <div role="tablist" style={{ padding: '0 12px', display: 'flex', gap: 4, borderBottom: `1px solid ${color.bg2}`, flexWrap: 'wrap' }}>
          {pestanas.map((p) => (
            <button
              key={p.v}
              type="button"
              role="tab"
              aria-selected={actual === p.v}
              onClick={() => {
                setTab(p.v)
                setElegidas(null)
              }}
              style={{ height: 46, padding: '0 12px', border: 0, background: 'transparent', cursor: 'pointer', fontWeight: 700, fontSize: 13.5, color: actual === p.v ? color.ink : color.ink2, boxShadow: `inset 0 -3px 0 ${actual === p.v ? color.brandSolid : 'transparent'}`, display: 'inline-flex', gap: 6, alignItems: 'center' }}
            >
              {p.txt} <Etiqueta tono={p.tono}>{p.n}</Etiqueta>
            </button>
          ))}
        </div>

        {actual === 'sindev' && (
          <div style={{ padding: '12px 16px', borderBottom: `1px solid ${color.bg2}`, display: 'grid', gap: 10, background: '#f8fafc' }}>
            <div style={{ display: 'grid', gap: 6, justifyItems: 'start', fontSize: 12, fontWeight: 600, color: color.ink2 }}>
              {PALABRAS.destino}
              <Segmento ancho={260} valor={destino} onChange={setDestino} opciones={[{ v: 'deposito', txt: 'Depósito' }, { v: 'local', txt: 'Local' }]} />
            </div>
            <CampoEscaneo placeholder="Escanear lo que apareció…" onLeer={leerSinDevolver} disabled={!!cartel || !sd.length} />
          </div>
        )}

        {recibibles.length > 1 && (
          <div style={{ padding: '10px 16px', borderBottom: `1px solid ${color.bg2}`, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', background: seleccionando ? color.brandBg : '#f8fafc' }}>
            <span style={{ flex: '1 1 200px', fontSize: 13.5 }}>
              {van.length > 0 && (
                <>
                  <b>
                    {van.length} {van.length === 1 ? 'solicitud' : 'solicitudes'}
                  </b>{' '}
                  · {van.reduce((a, s) => a + porRecibir(s, quien.vis.length === 2 ? undefined : quien.vis), 0)} productos por recibir
                </>
              )}
            </span>
            {!seleccionando ? (
              <button type="button" className="sfp-b" onClick={() => setElegidas([])}>
                {PALABRAS.seleccionarVarias}
              </button>
            ) : (
              <>
                <button type="button" className="sfp-b" onClick={() => setElegidas(null)}>
                  Cancelar
                </button>
                {van.length > 0 && (
                  <button type="button" className="sfp-bp" onClick={() => (van.length === 1 ? onAbrir(van[0].id, 'recibir') : onRecibirVarias(van.map((s) => s.id)))}>
                    {PALABRAS.recibir}
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {(actual === 'sindev' ? !sd.length : !filas.length) && <Vacio>{vacio}</Vacio>}

        {actual === 'sindev' &&
          sd.map(({ s, it }) => (
            <div key={`${s.id}:${it.vid}`} className="sfp-fila">
              <FotoProducto src={fotoDe({ sku: it.sku, nombre: it.nombre })} nombre={it.nombre} size={40} />
              <span style={{ flex: '1 1 260px', fontSize: 13.5 }}>
                <b>{it.nombre}</b> · {it.variante} <span className="sfp-k">{it.sku || 'sin código'}</span>
                <div className="sfp-k">
                  {s.descripcion} · {fechaCorta(s.fecha)} · salió de {LADO[it.origen]}
                </div>
              </span>
              <b style={{ fontVariantNumeric: 'tabular-nums' }}>{it.falta} u.</b>
              {!it.pid && !it.barcode && (
                <button type="button" className="sfp-b" onClick={() => void recibirDe(s, it)}>
                  Recibir 1
                </button>
              )}
              <button type="button" className="sfp-b" onClick={() => onAbrir(s.id)}>
                Ver solicitud
              </button>
            </div>
          ))}

        {actual !== 'sindev' &&
          filas.map((s) => {
            const e = estadoPara(s, quien.vis)
            const [et, tono] = ESTADO[e]
            const total = estadoPos(s)
            const u = (o: Origen) => (s.items || []).filter((i) => i.origen === o).reduce((a, i) => a + i.qty, 0)
            const recibidoLado = (o: Origen) => {
              const its = (s.items || []).filter((i) => i.origen === o)
              return total !== 'cerrada' && ladoDe(s, o).cerrada && its.some((i) => ladoDe(s, o).salidas.some((t) => (t.items || {})[i.vid])) && its.every((i) => faltaRecibir(s, i) === 0)
            }
            const partes = ladosConItems(s)
              .filter((o) => quien.vis.includes(o))
              .map((o) => `${LADO[o]} ${u(o)}${total === 'pendiente' && e === total && ladoDe(s, o).cerrada ? ' ✓' : ''}${recibidoLado(o) ? ' · recibido' : ''}`)
            const faltan = total === 'pendiente' ? ladosConItems(s).filter((o) => !ladoDe(s, o).cerrada) : []
            if (e === 'preparada' && total === 'pendiente' && faltan.length) partes.push(`falta ${faltan.map((o) => LADO[o]).join(' y ')}`)
            const nSinDev = sinDevolver(s).reduce((a, x) => a + x.falta, 0)
            const boton = botonFila(s, { vis: quien.vis, prepara: quien.prepara, recibe: quien.recibe })
            const seElige = seleccionando && recibibles.includes(s)
            return (
              <div key={s.id} className="sfp-fila">
                {seElige && <input type="checkbox" aria-label={`Seleccionar «${s.descripcion || s.id}»`} checked={van.includes(s)} onChange={() => alternar(s.id)} style={{ width: 20, height: 20, flex: 'none', accentColor: color.brandSolid, cursor: 'pointer' }} />}
                <Almanaque fecha={s.fecha} estado={e} />
                <button type="button" onClick={() => (seElige ? alternar(s.id) : onAbrir(s.id))} style={{ flex: '1 1 280px', minWidth: 0, height: 'auto', textAlign: 'left', border: 0, background: 'transparent', padding: 0, cursor: 'pointer', color: 'inherit' }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <b style={{ fontSize: 14 }}>{s.descripcion || 'Sin motivo'}</b>
                    {nSinDev > 0 && <Etiqueta tono="da">{nSinDev} sin devolver</Etiqueta>}
                  </div>
                  <div className="sfp-k" style={{ marginTop: 3 }}>
                    {partes.join(' · ')}
                    {s.creadoPor ? ` · pidió ${s.creadoPor}` : ''}
                  </div>
                </button>
                <Etiqueta tono={tono}>{et}</Etiqueta>
                {puedeEliminar(s, quien.admin) && (
                  <button type="button" className="sfp-bg" style={{ color: color.dangerInk }} onClick={() => void eliminar(s)} aria-label={`Eliminar «${s.descripcion || s.id}»`} title="Eliminar solicitud">
                    <IconoPapelera />
                  </button>
                )}
                {seleccionando ? null : boton ? (
                  <button type="button" className="sfp-bp" onClick={() => onAbrir(s.id, boton.accion === 'preparar' ? 'preparar' : 'recibir')}>
                    {boton.texto}
                  </button>
                ) : (
                  <button type="button" className="sfp-b" onClick={() => onAbrir(s.id)}>
                    Ver
                  </button>
                )}
              </div>
            )
          })}
      </section>
      {cartel && <CartelRojo titulo={cartel.titulo} texto={cartel.texto} onCerrar={() => setCartel(null)} />}
    </main>
  )
}

/**
 * Los «Verificar stock» de la línea que se mira, en la Agenda de Administración (los abre cada «No encontrado» de la
 * preparación, `lib/alertas/agenda-no-encontrado.core.js`). Si la Agenda ⛔ se puede leer, ⛔ se muestra nada: es un aviso.
 */
function PendientesAgenda({ linea }: { linea: Linea }) {
  const [titulos, setTitulos] = useState<string[] | null>(null)
  useEffect(() => {
    let vivo = true
    leerAgenda()
      .then((a) => {
        if (!vivo) return
        const hechos = new Set(a.hechos.map((h) => h.itemId))
        const nombre = ETIQUETA_LINEA[linea]
        setTitulos(
          a.items
            .filter((it) => it.activo && !hechos.has(it.id) && it.titulo.startsWith('Verificar stock:') && it.titulo.includes(` · ${nombre} · `))
            .map((it) => it.titulo.replace(/^Verificar stock:\s*/, '').replace(` · ${nombre}`, '')),
        )
      })
      .catch(() => vivo && setTitulos(null))
    return () => {
      vivo = false
    }
  }, [linea])
  if (!titulos?.length) return null
  return (
    <div className="sfp-card" style={{ padding: '12px 16px', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
      <Etiqueta tono="wa">{titulos.length}</Etiqueta>
      <span style={{ flex: '1 1 300px', fontSize: 13.5 }}>
        {PALABRAS.verificarStock} · {titulos[titulos.length - 1]}
        {titulos.length > 1 ? ` y ${titulos.length - 1} más` : ''}
      </span>
      <Link href="/agenda" style={{ fontSize: 13.5, fontWeight: 600, color: color.brand }}>
        Agenda ↗
      </Link>
    </div>
  )
}
