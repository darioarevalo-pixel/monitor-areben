'use client'

/**
 * Los pendientes de hoy, con su tilde. **Un solo componente para los dos lugares donde se tildan**:
 * la pestaña Hoy de la Agenda y el bloque de Inicio.
 *
 * Que sea uno solo no es prolijidad: los dos leen `pendientesDe()`, que es la misma función de la
 * que sale el número del menú, así que **la lista, el bloque y el badge no pueden discrepar**. Un
 * contador que marca uno y una lista que no lo muestra es un número que no se puede apagar, y un
 * número que no se puede apagar se deja de mirar en una semana.
 *
 * # Qué dice el tilde, exactamente
 *
 * ⚠️ `usuario` es `perfil.name`, y `Local` y `Depósito` son **puestos compartidos**, no personas. Por
 * eso el renglón dice "lo marcó Local" y nunca "lo hizo tal": prometer trazabilidad de persona con
 * un usuario de puesto es peor que no prometer nada, porque después alguien la usa para preguntar.
 */

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useSesion } from '@/components/SesionProvider'
import { Button, ButtonLink, Card, Markdown, Modal, Notice, StatusPill, color, font, space, weight } from '@/components/ui'
import {
  actividadDe, feriadoDe, filasDeHoy, pendientesDe, puertasDeMarca, rotuloDestinoCorto, rotuloPuerta,
  type FilaHoy, type ItemAgenda, type PendienteHoy,
} from '@/lib/agenda'
import { contestarPuerta } from '@/lib/agenda/cliente'
import { deLaPersona, type PersonaEquipo } from '@/lib/agenda/equipo'
import { ContarStock } from './ContarStock'
import { MiniaturasFotos } from './FotosTarea'
import { rotuloFecha } from '@/lib/fechas/semana'
import { leerManual } from '@/lib/manuales/cliente'
import type { Manual } from '@/lib/manuales/tipos'
import type { Marca } from '@/lib/nav.datos'
import { puedeVer } from '@/lib/permisos'
import { useAgenda } from '@/store/useAgenda'
import { useSistema } from '@/store/useSistema'

export function PendientesHoy({
  fecha,
  /** En Inicio sólo va lo que falta: lo ya tildado ahí sería una lista de cosas para no hacer. */
  soloPendientes = false,
  para,
}: {
  fecha: string
  soloPendientes?: boolean
  /** 📱 Celular compartido: la lista de la compañera, y el tilde a su nombre. Ver `deLaPersona`. */
  para?: PersonaEquipo
}) {
  const { perfil, marca } = useSesion()
  const items = useAgenda((s) => s.items)
  const hechos = useAgenda((s) => s.hechos)

  const todos = para
    ? pendientesDe(deLaPersona(items, para), hechos, fecha, { marca: para.cuenta || marca })
    : pendientesDe(items, hechos, fecha, { marca })
  const lista = soloPendientes ? todos.filter((p) => !p.hecho) : todos
  if (lista.length === 0) return null

  /*
    🔑 **Se agrupa DESPUÉS de filtrar, ⛔ no antes.** En Inicio sólo va lo que falta, y un grupo
    armado sobre la lista entera diría «3 de 10» en una pantalla donde los 3 hechos no se muestran.
    El «de cuántas» tiene que contar lo que se está viendo.
  */
  // Como en la maqueta (Darío, 19-oct-2026): lo que falta arriba —lo nuevo y lo atrasado primero—
  // y lo hecho abajo, en una lista compacta. Lo agrupado (las órdenes de un ingreso) sigue entero.
  const peso = (p: PendienteHoy) => (esNueva(p) ? 0 : p.desde ? 1 : 2)
  const sueltasHechas = lista.filter((p) => p.hecho && !actividadDe(p.item))
  const resto = lista.filter((p) => !sueltasHechas.includes(p)).sort((a, b) => peso(a) - peso(b))
  const filas = filasDeHoy(resto)
  const yo = para ? para.name : perfil?.name ?? ''

  return (
    <div style={{ display: 'grid', gap: space[2] }}>
      {filas.map((f) => (
        f.tipo === 'grupo'
          ? <GrupoActividad key={f.clave} g={f} yo={yo} />
          : <Renglon key={f.clave} p={f.p} yo={yo} />
      ))}
      {sueltasHechas.length > 0 && <Hechas lista={sueltasHechas} />}
    </div>
  )
}

/** Recién asignada a alguien en particular (menos de un día) y todavía sin hacer. */
function esNueva(p: PendienteHoy): boolean {
  if (p.hecho || p.item.destino.tipo !== 'personas' || !p.item.creado) return false
  return Date.now() - Date.parse(p.item.creado) < 24 * 3600_000
}

/** Lo ya hecho, compacto: se ve que está, se puede destildar, y no le quita lugar a lo que falta. */
function Hechas({ lista }: { lista: PendienteHoy[] }) {
  const desmarcar = useAgenda((s) => s.desmarcar)
  const [error, setError] = useState<string | null>(null)
  const hora = (iso: string | null) =>
    iso ? new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }) : ''
  return (
    <div style={{ display: 'grid', gap: space[1], marginTop: space[2] }}>
      <div style={{ fontSize: font.xs, fontWeight: weight.semibold, color: color.mut, textTransform: 'uppercase', letterSpacing: 0.6 }}>
        Hechas · {lista.length}
      </div>
      <Card padding={2}>
        {lista.map((p, i) => (
          <div key={p.item.id + p.fecha} style={{
            display: 'flex', gap: space[2], alignItems: 'center', padding: `${space[1]}px 0`,
            borderTop: i ? `1px solid ${color.line}` : undefined, fontSize: font.sm, color: color.mut,
          }}>
            <button
              type="button"
              title="Destildar"
              aria-pressed
              onClick={() => desmarcar(p.item.id, p.fecha).catch((e) => setError(e instanceof Error ? e.message : 'No se pudo destildar.'))}
              style={{
                height: 22, width: 22, flex: '0 0 auto', borderRadius: 11, cursor: 'pointer', fontSize: 12, lineHeight: 1,
                border: `1px solid ${color.success}`, background: color.success, color: '#fff', padding: 0,
              }}
            >✓</button>
            <span style={{ flex: 1, minWidth: 0, textDecoration: 'line-through' }}>{p.item.titulo}</span>
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>{hora(p.hecho?.hechoAt ?? null)}</span>
          </div>
        ))}
        {error && <div style={{ fontSize: font.sm, color: color.dangerInk }}>{error}</div>}
      </Card>
    </div>
  )
}

/**
 * **La misma actividad de varias órdenes, en una sola tarjeta** (1-sep-2026, pedido de Bruno:
 * *«cuando hay varias OC, las actividades de cada evento, unificarlas en factor común»*).
 *
 * El 1-sep entraron **diez órdenes en un día**: cada una siembra diez pasos y la lista de Hoy pasó a
 * tener cien renglones donde ninguno decía nada que el de al lado no dijera. El paso se dice una vez
 * y las órdenes van adentro.
 *
 * 🔴 **Cada orden conserva SU tilde**, y es la mitad de por qué esto sirve: *«el precio de tres ya lo
 * puse y de siete no»* es la respuesta normal, y un tilde único que cerrara las diez la haría
 * imposible de dar. El «marcar todas» está al lado para cuando sí es una sola pasada.
 *
 * ⚠️ **Y el tilde de cada una viaja a SU fecha** (`p.fecha`, la ocurrencia que ese renglón cierra),
 * ⛔ no a la del grupo: dos órdenes de días distintos cierran ocurrencias distintas y el servidor
 * rechaza un tilde en un día en que el ítem no corría.
 */
function GrupoActividad({ g, yo }: { g: Extract<FilaHoy, { tipo: 'grupo' }>; yo: string }) {
  const marcar = useAgenda((s) => s.marcar)
  const desmarcar = useAgenda((s) => s.desmarcar)
  const [error, setError] = useState<string | null>(null)
  const [todas, setTodas] = useState(false)

  const pendientes = g.filas.filter((f) => !f.p.hecho)
  // Las preguntas de puerta no se tildan: se contestan. Se dibujan como filas y ⛔ no como fichas.
  const esPregunta = !!g.filas[0].p.item.preguntaIngreso

  const toggle = async (f: { p: PendienteHoy }) => {
    setError(null)
    try {
      if (f.p.hecho) await desmarcar(f.p.item.id, f.p.fecha)
      else await marcar(f.p.item.id, f.p.fecha, yo)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar el tilde.')
    }
  }

  /*
    🔴 **De a uno y ⛔ no en paralelo, y si uno falla se DICE cuántos quedaron.** Cada tilde es un
    POST que el servidor puede rechazar por su cuenta (la fecha, el destino), y «no pasó nada» sobre
    diez órdenes es el aviso que hace que nadie vuelva a apretar el botón.
  */
  const marcarTodas = async () => {
    setError(null)
    setTodas(true)
    let listas = 0
    try {
      for (const f of pendientes) {
        await marcar(f.p.item.id, f.p.fecha, yo)
        listas++
      }
    } catch (e) {
      const falta = pendientes.length - listas
      setError(`${e instanceof Error ? e.message : 'No se pudo guardar el tilde.'} Quedaron ${falta} sin marcar.`)
    } finally {
      setTodas(false)
    }
  }

  return (
    <Card padding={3}>
      <div style={{ display: 'flex', gap: space[3], alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 180 }}>
          <div style={{ display: 'flex', gap: space[2], alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: font.base, fontWeight: weight.semibold, color: color.ink }}>
              {g.actividad}
            </span>
            {/*
              El «3 de 10» va siempre, también en 0 de 10: es el dato que dice si esta tarjeta ya se
              puede saltear, y esconderlo cuando no hay ninguna hecha lo escondería justo el día que
              recién empieza.
            */}
            {/* El sector va en la tarjeta y ⛔ no en cada orden: las diez comparten molde, así que
                repetirlo diez veces sería la misma palabra diez veces. */}
            <DeQuienEs item={g.filas[0].p.item} />
            {/* 🔑 **También las preguntas cuentan «X de N».** Decían «11 órdenes» a secas, así que
                una tarjeta con diez ya contestadas se leía igual que una recién abierta — y era el
                único lugar donde el avance podía delatarse, porque abajo los botones tampoco lo
                decían. Contestar ES el hecho: se tilda con la misma tabla que un paso. */}
            <StatusPill
              tone={g.hechas === g.filas.length ? 'success' : 'neutral'}
              label={`${g.hechas} de ${g.filas.length}`}
            />
          </div>

          {g.cuerpo && (
            <div style={{ fontSize: font.sm, color: color.mut, marginTop: 2 }}>{g.cuerpo}</div>
          )}

          {esPregunta ? (
            <div style={{ display: 'grid', gap: space[2], marginTop: space[2] }}>
              {g.filas.map((f) => {
                const q = f.p.item.preguntaIngreso
                // 🔴 **El tilde manda, ⛔ no la puerta guardada.** Las preguntas contestadas antes
                // del 3-sep-2026 no tienen `puerta` escrita —el campo nació después— y volverían a
                // ofrecer los tres botones sobre una orden ya sembrada. Contestada es contestada;
                // qué se eligió se dice **si se sabe**.
                const contestada = !!f.p.hecho
                return (
                  <div key={f.p.item.id}>
                    <div style={{ display: 'flex', gap: space[2], alignItems: 'center', flexWrap: 'wrap' }}>
                      <span
                        style={{
                          fontSize: font.sm,
                          color: contestada ? color.mut : color.ink,
                          fontWeight: weight.semibold,
                        }}
                      >
                        {contestada ? '✓ ' : ''}
                        {f.hecho}
                        {q?.proveedor ? ` · ${q.proveedor}` : ''}
                      </span>
                      {/* 🔑 Acá el link pesa MÁS que en un paso: la puerta se elige mirando qué vino. */}
                      <VerLaOrden item={f.p.item} />
                    </div>
                    {contestada ? (
                      <div style={{ fontSize: font.sm, color: color.mut2, marginTop: 2 }}>
                        {q?.puerta
                          ? `Entró por ${rotuloPuerta(q.puerta)}`
                          : 'Ya se contestó'}
                        {q?.contestadaPor ? ` · lo eligió ${q.contestadaPor}` : ''}
                        {hora(q?.contestadaAt ?? null) ? ` a las ${hora(q?.contestadaAt ?? null)}` : ''}
                      </div>
                    ) : (
                      q && <ElegirPuerta id={f.p.item.id} marca={q.marca} />
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', marginTop: space[2] }}>
              {g.filas.map((f) => (
                <OrdenDeGrupo
                  key={f.p.item.id}
                  hecho={f.hecho}
                  oc={f.oc}
                  p={f.p}
                  onToggle={() => void toggle(f)}
                />
              ))}
              {pendientes.length > 1 && (
                <Button size="sm" variant="ghost" loading={todas} onClick={() => void marcarTodas()}>
                  Marcar las {pendientes.length}
                </Button>
              )}
            </div>
          )}

          {error && <Notice tone="danger" style={{ marginTop: space[2] }}>{error}</Notice>}
        </div>

        {g.manualId && <BotonComoSeHace manualId={g.manualId} />}
      </div>
    </Card>
  )
}

/**
 * **Una orden adentro de una actividad unificada: el tilde AFUERA del número** (1-sep-2026, pedido
 * de Bruno: *«estaría bueno que tenga la tilde afuera, en vez de apretar y que se marque como
 * hecho»* · *«si apretás la OC, que vaya a la OC para ver los productos»*).
 *
 * 🔴 **Eran una sola cosa y estaba mal.** El número de orden **era** el botón de tildar, así que la
 * pregunta obvia —*«¿qué vino en esta orden?»*— no tenía dónde apretarse, y el gesto de ir a mirar
 * marcaba el paso como hecho. Son dos intenciones distintas y ahora son dos blancos distintos: el
 * cuadradito tilda, el número abre la orden en Ingresos.
 *
 * 🔑 **El cuadradito es el mismo de un renglón suelto** —mismo gesto, mismo color, mismo
 * significado—: lo que cambia es cuántos hay, ⛔ no qué quieren decir.
 *
 * ⚠️ Los dos son `button` con **altura explícita**, porque `.shell-content button` fija altura y uno
 * de dos renglones se desborda (ver `AGENTS.md`).
 */
function OrdenDeGrupo({
  hecho, oc, p, onToggle,
}: {
  hecho: string
  oc: string | null
  p: PendienteHoy
  onToggle: () => void
}) {
  const router = useRouter()
  const { perfil, marca } = useSesion()
  const listo = !!p.hecho
  // ⛔ Sin el permiso de Ingresos ⛔ no se dibuja el link: llevar a un 403 es peor que no llevar.
  const abrible = !!oc && !!marca && puedeVer(perfil, marca, 'recepciones')
  // De cuándo viene y quién lo marcó van en el `title` y ⛔ no en el renglón: repetirlos diez veces
  // sería volver a la lista que esta tarjeta vino a acortar.
  const detalle = listo
    ? `Lo marcó ${p.hecho?.usuario}${hora(p.hecho?.hechoAt ?? null) ? ` a las ${hora(p.hecho?.hechoAt ?? null)}` : ''}`
    : p.desde ? `Atrasada · del ${rotuloFecha(p.desde)}` : 'Marcar como hecho'

  return (
    <div style={{
      display: 'flex', alignItems: 'center',
      border: `1px solid ${color.line2}`, borderRadius: 8, paddingRight: space[1],
    }}>
      {/*
        Es un `button` y ⛔ no un `input type=checkbox`: el tilde viaja al servidor y puede fallar,
        así que el estado real lo manda el store y no el navegador.
      */}
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={listo}
        title={detalle}
        style={{
          height: 28, width: 28, flex: '0 0 auto', borderRadius: 7, cursor: 'pointer',
          fontSize: font.sm, lineHeight: 1, margin: 1,
          border: `1px solid ${listo ? color.success : color.line2}`,
          background: listo ? color.success : 'transparent',
          color: listo ? '#fff' : color.mut,
        }}
      >
        {listo ? '✓' : ''}
      </button>
      {abrible ? (
        <button
          type="button"
          onClick={() => router.push(`/recepciones?oc=${encodeURIComponent(oc as string)}`)}
          title={`Ver qué vino en ${hecho}`}
          style={{
            height: 28, background: 'none', border: 'none', cursor: 'pointer',
            padding: `0 ${space[1]}px`, fontSize: font.sm, lineHeight: 1, whiteSpace: 'nowrap',
            color: listo ? color.mut : color.ink,
            textDecoration: listo ? 'line-through' : 'underline',
          }}
        >
          {hecho} ↗
        </button>
      ) : (
        <span style={{
          height: 28, display: 'flex', alignItems: 'center', padding: `0 ${space[1]}px`,
          fontSize: font.sm, whiteSpace: 'nowrap',
          color: listo ? color.mut : color.ink,
          textDecoration: listo ? 'line-through' : undefined,
        }}>
          {hecho}
        </span>
      )}
    </div>
  )
}

/**
 * **«Ver la orden»**, al lado del título de un renglón suelto.
 *
 * ⚠️ Existe para que **una sola orden del día no pierda el link**: un grupo se arma de a dos o más,
 * así que el día que entra una sola, su renglón es un suelto — y sería el único lugar de la Agenda
 * donde la orden que lo generó no se puede abrir.
 *
 * ⛔ **Sin `oc` no se dibuja nada.** Lo que no salió de una orden de compra —una rutina, un paso de
 * un lanzamiento, un ingreso cargado a mano con un nombre inventado— ⛔ no tiene orden que abrir, y
 * un botón que promete y contesta «no la encontré» enseña a no apretarlo.
 */
function VerLaOrden({ item }: { item: ItemAgenda }) {
  const router = useRouter()
  const { perfil, marca } = useSesion()
  const oc = actividadDe(item)?.oc
  if (!oc || !marca || !puedeVer(perfil, marca, 'recepciones')) return null
  return (
    <button
      type="button"
      onClick={() => router.push(`/recepciones?oc=${encodeURIComponent(oc)}`)}
      style={{
        height: 22, background: 'none', border: 'none', cursor: 'pointer', padding: 0,
        fontSize: font.sm, color: color.mut, textDecoration: 'underline', whiteSpace: 'nowrap',
      }}
    >
      ver la orden ↗
    </button>
  )
}

/**
 * **De qué sector es el renglón.** El dato ya viajaba —el servidor manda el `destino` armado— y lo
 * dibujan Rutinas, Cumplimiento y la grilla del mes; la única que no lo dibujaba era ésta, que es
 * la que se mira todos los días. Sin él, quien dirige varios sectores no puede saber de cuál es la
 * reunión que tiene delante.
 *
 * 🔑 **`{tipo:'todos'}` no dibuja nada** (`rotuloDestinoCorto` devuelve la cadena vacía): es el caso
 * más común y un rótulo que aparece siempre no distingue nada.
 */
function DeQuienEs({ item, yo }: { item: ItemAgenda; yo?: string }) {
  // Lo que es SÓLO de quien lo está mirando no lleva su nombre: ahí es ruido. Compartido, sí.
  if (yo && item.destino.tipo === 'personas' && item.destino.personas.length === 1 && item.destino.personas[0] === yo) return null
  const rotulo = rotuloDestinoCorto(item.destino)
  if (!rotulo) return null
  return <StatusPill tone="neutral" label={rotulo} />
}

function Renglon({ p, yo }: { p: PendienteHoy; yo: string }) {
  const marcar = useAgenda((s) => s.marcar)
  const desmarcar = useAgenda((s) => s.desmarcar)
  const [error, setError] = useState<string | null>(null)
  const hecho = p.hecho
  const feriado = feriadoDe(p.fecha)

  // 🔑 El tilde va a `p.fecha`, que **no siempre es hoy**: en un pendiente que arrastra es la última
  // vez que la regla cayó. Es la única fecha que el servidor acepta (rechaza un tilde en un día en
  // que la rutina no corre) y es la que corta el arrastre entero: la reunión de los martes que se
  // hace el jueves queda asentada el martes, y no vuelve a aparecer el viernes.
  const toggle = async () => {
    setError(null)
    try {
      if (hecho) await desmarcar(p.item.id, p.fecha)
      else await marcar(p.item.id, p.fecha, yo)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar el tilde.')
    }
  }

  return (
    <Card padding={3}>
      <div style={{ display: 'flex', gap: space[3], alignItems: 'flex-start', flexWrap: 'wrap' }}>
        {/*
          El cuadradito es el botón, y es grande a propósito: se toca de parado y muchas veces desde
          el teléfono. Es un `button` y no un `input type=checkbox` porque el tilde viaja al servidor
          y puede fallar — el estado real lo manda el store, no el navegador.
          ⛔ En «Verificar stock»: ésa se cierra contando (`ContarStock`).
        */}
        {!p.item.verificarStock && <button
          type="button"
          onClick={toggle}
          aria-pressed={!!hecho}
          title={hecho ? 'Destildar' : 'Marcar como hecho'}
          style={{
            height: 30, width: 30, flex: '0 0 auto', borderRadius: 15, cursor: 'pointer',
            fontSize: font.base, lineHeight: 1,
            border: `1px solid ${hecho ? color.success : color.line2}`,
            background: hecho ? color.success : 'transparent',
            color: hecho ? '#fff' : color.mut,
          }}
        >
          {hecho ? '✓' : ''}
        </button>}

        <div style={{ flex: 1, minWidth: 180 }}>
          <div style={{ display: 'flex', gap: space[2], alignItems: 'center', flexWrap: 'wrap' }}>
            <span
              style={{
                fontSize: font.base,
                fontWeight: weight.semibold,
                color: hecho ? color.mut : color.ink,
                textDecoration: hecho ? 'line-through' : undefined,
              }}
            >
              {p.item.titulo}
            </span>
            {/*
              El feriado se avisa y no se saltea: saltearlo solo sería deducir que el local está
              cerrado, y hay feriados que se trabaja. Quien mira decide.
            */}
            {esNueva(p) && <StatusPill tone="brand" label="nueva" />}
            <DeQuienEs item={p.item} yo={yo} />
            {feriado && <StatusPill tone="warning" label={`feriado · ${feriado}`} />}
            {/*
              De cuándo viene. Un pendiente que aparece un día en que su regla no corre se lee como
              un bug si no dice por qué está: acá dice que es la misma reunión que quedó abierta, no
              una nueva. Y es el dato con el que se decide si todavía tiene sentido hacerla.
            */}
            {p.desde && (p.hecho
              ? <StatusPill tone="neutral" label={`era del ${rotuloFecha(p.desde)}`} />
              : <StatusPill tone="warning" label={`atrasada · del ${rotuloFecha(p.desde)}`} />)}
            {/* Que una sola orden del día no pierda el link: un grupo se arma de a dos o más. */}
            <VerLaOrden item={p.item} />
          </div>

          {p.item.cuerpo && (
            <div style={{ fontSize: font.sm, color: color.mut, marginTop: 2, whiteSpace: 'pre-line' }}>{p.item.verificarStock ? p.item.cuerpo.split('\n\n')[0] : p.item.cuerpo}</div>
          )}
          <MiniaturasFotos fotos={p.item.fotos} />
          {p.item.verificarStock && <ContarStock item={p.item} />}

          {/*
            La pregunta de la puerta se contesta ACÁ y no en un modal aparte: es un click y la lista
            de Hoy es donde la persona ya está parada. Sólo mientras está sin tildar — contestada,
            el renglón vuelve a ser un pendiente hecho como cualquier otro.
          */}
          {!hecho && p.item.preguntaIngreso && (
            <ElegirPuerta id={p.item.id} marca={p.item.preguntaIngreso.marca} />
          )}

          {hecho && (
            <div style={{ fontSize: font.sm, color: color.mut2, marginTop: 2 }}>
              {/* En una pregunta contestada, lo que hace falta saber ⛔ no es que alguien apretó:
                  es POR QUÉ PUERTA entró, que es lo que decide de quién son los pasos sembrados. */}
              {p.item.preguntaIngreso?.puerta
                ? <>Entró por <b>{rotuloPuerta(p.item.preguntaIngreso.puerta)}</b> · lo eligió <b>{hecho.usuario}</b></>
                : <>Lo marcó <b>{hecho.usuario}</b></>}
              {hora(hecho.hechoAt) ? ` a las ${hora(hecho.hechoAt)}` : ''}
            </div>
          )}

          {error && (
            <Notice tone="danger" style={{ marginTop: space[2] }}>{error}</Notice>
          )}
        </div>

        {p.item.destino?.tipo === 'horas-extras' && <BotonHorasExtras />}
        {p.item.manualId && <BotonComoSeHace manualId={p.item.manualId} />}
      </div>
    </Card>
  )
}

/**
 * **Los botones de la puerta.** Contestar siembra los pasos del ingreso y tilda la pregunta, en un
 * solo POST.
 *
 * 🔑 **Botones y ⛔ no un `select` + «Confirmar»**: son pocas opciones fijas y la gracia de todo
 * esto era que fuera **un click**. Un desplegable con botón de confirmar son tres.
 *
 * 🆕 🔴 **Y son las de LA MARCA DEL INGRESO, ⛔ no las tres siempre** (1-sep-2026, pedido de Bruno:
 * *«bdi y zattia tienen compra nacional; la diferencia es que bdi tiene importado, y zattia tiene
 * producción propia»*). Acá cada botón está a un click de sembrar seis renglones con dueña, y **la
 * opción imposible que igual se puede apretar es la que se aprieta**. La marca sale de
 * `preguntaIngreso.marca` —la del hecho— y ⛔ **no de la del header**: el que contesta puede estar
 * mirando BDI y la orden ser de ropa. El servidor corta por la misma lista (`ejeValeEnMarca`).
 *
 * 🔴 **El que aprieta necesita `agenda.cargar`** —sembrar seis pendientes con dueña es cargar, no
 * tildar— y la pregunta llega por rol a Administración, que no es el mismo conjunto. Por eso, si el
 * servidor contesta que no, **se muestra el 403 tal cual en vez de tragarlo**: «no pasó nada» al
 * apretar es lo que hace que alguien lo intente tres veces y después no lo intente más.
 */
function ElegirPuerta({ id, marca }: { id: string; marca: Marca }) {
  const recargar = useAgenda((s) => s.cargar)
  const [mandando, setMandando] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)

  const elegir = async (puerta: string) => {
    setError(null)
    setOk(null)
    setMandando(puerta)
    try {
      const r = await contestarPuerta(id, puerta)
      // 🔑 Se dice CUÁNTOS se sembraron, y `ya` se dice distinto: «no pasó nada» y «ya estaban» son
      // la misma pantalla para el que mira y dos cosas distintas para el que tiene que actuar.
      setOk(r.ya ? 'Esos pasos ya estaban cargados.' : `Se cargaron ${r.creados} pasos del ingreso.`)
      if (r.aviso) setError(r.aviso)
      await recargar()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar.')
    } finally {
      setMandando(null)
    }
  }

  return (
    <div style={{ marginTop: space[2] }}>
      <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap' }}>
        {puertasDeMarca(marca).map((puerta) => (
          <Button
            key={puerta.key}
            size="sm"
            variant="outline"
            disabled={!!mandando}
            title={puerta.ayuda}
            onClick={() => elegir(puerta.key)}
          >
            {mandando === puerta.key ? 'Cargando…' : puerta.label}
          </Button>
        ))}
      </div>
      {ok && <Notice tone="success" style={{ marginTop: space[2] }}>{ok}</Notice>}
      {error && <Notice tone="danger" style={{ marginTop: space[2] }}>{error}</Notice>}
    </div>
  )
}

/** «hh:mm» del tilde. Vacío si el timestamp no vino (una fila vieja o un tilde optimista). */
function hora(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
}

/**
 * **«Cargar horas extras»**: el link personal de carga, en el renglón donde se pide.
 *
 * 🔑 **No hay ningún campo nuevo en el ítem, y no hace falta**: se dibuja cuando el destino del
 * pendiente es `{tipo:'horas-extras'}`, o sea cuando el propio destino ya dijo de qué se trata.
 * (Y no se podría haber hecho de otra forma barata: el `datos` de `guardar-item` es una lista
 * blanca cerrada y una clave extra se descarta en silencio.)
 *
 * ⚠️ **El link es de cada una y sale de SU perfil**, nunca del ítem: el ítem es uno solo y las
 * personas son varias. Por eso nadie puede ver el link de otra.
 *
 * ⛔ **Sin link no se dibuja un botón**, se dibuja el motivo. Es la misma regla que el «Cómo se
 * hace» de un manual sin publicar: un botón que promete y abre un 404 enseña a no apretarlo, y acá
 * además haría pensar que las horas se cargaron.
 */
function BotonHorasExtras() {
  const perfil = useSesion().perfil
  if (!perfil?.horasExtras) return null

  if (!perfil.horasLink) {
    return (
      <span style={{ fontSize: font.sm, color: color.mut2, alignSelf: 'center' }}>
        Te falta el link de carga: pedíselo a Bruno.
      </span>
    )
  }

  // `ButtonLink` y ⛔ no un `<a className="mo-btn">` pelado: la clase sola se dibuja sin fondo ni
  // borde, porque los colores salen de custom properties que pone `vars()` inline. Ver el kit.
  return (
    <ButtonLink
      href={perfil.horasLink}
      target="_blank"
      rel="noopener noreferrer"
      size="sm"
      iconLeft="⏱"
      style={{ alignSelf: 'flex-start' }}
    >
      Cargar horas extras
    </ButtonLink>
  )
}

/**
 * «Cómo se hace»: el manual enganchado a este pendiente.
 *
 * Es el mismo mecanismo que `AyudaDeSeccion` del encabezado, pero por **id** y no por sección: un
 * procedimiento como "cómo se cierra la caja" no cuelga de ninguna pantalla y por eso se elige a
 * mano al cargar. El cuerpo se pide recién al abrirlo; el título ya viaja en el índice del shell.
 */
function BotonComoSeHace({ manualId }: { manualId: string }) {
  const indice = useSistema((s) => s.manuales).find((m) => m.id === manualId && m.publicado)
  const [abierto, setAbierto] = useState(false)
  const [manual, setManual] = useState<Manual | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Si el manual se despublicó o se borró, no se ofrece: un botón que promete ayuda y no la da es
  // peor que no tener botón.
  if (!indice) return null

  const abrir = () => {
    setAbierto(true)
    if (manual) return
    leerManual(manualId)
      .then(setManual)
      .catch((e) => setError(e instanceof Error ? e.message : 'No se pudo abrir el manual.'))
  }

  return (
    <>
      <Button variant="ghost" size="sm" iconLeft="📘" onClick={abrir}>Cómo se hace</Button>
      {abierto && (
        <Modal abierto ancho="ancho" onCerrar={() => setAbierto(false)} titulo={indice.titulo}>
          {error ? <Notice tone="danger">{error}</Notice>
            : manual ? <Markdown texto={manual.cuerpo} indice="cerrado" />
            : <div style={{ color: color.mut }}>Abriendo…</div>}
        </Modal>
      )}
    </>
  )
}
