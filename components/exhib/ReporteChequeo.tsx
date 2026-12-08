'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, KpiCard, Notice, TableWrap, TBody, Td, Th, THead, Tr, color, font, space, useToast, weight } from '@/components/ui'
import { guardarConfirmacion, leerRecorrido, mandarCorreo } from '@/lib/exhib/cliente'
import { listaDelTicket, resumenConfirmacion } from '@/lib/exhib/confirmacion'
import { altasDesde, paraElCorreo } from '@/lib/exhib/correo'
import type { Cobertura, EscaneoLibre, RecorridoLibre } from '@/lib/exhib/libre'
import { nuevosDesde, reporteDelChequeo, type AlDeposito, type Duplicada, type FeriaEnRegulares, type Pendiente } from '@/lib/exhib/reporte'
import { useSoloOnline } from '@/lib/exhib/soloOnline'
import { imprimirTicket } from '@/lib/exhib/ticket'
import type { ExhibItem } from '@/lib/exhib/tipos'
import type { MapaLocal } from '@/lib/mapa-local/tipos'
import type { Marca } from '@/lib/nav'
import { FotoTicket } from './FotoTicket'
import { useEdadStock } from './useEdadStock'

/**
 * **El reporte del chequeo** (Darío, 11-oct-2026): lo pendiente de exhibición y las variantes
 * duplicadas de los recorridos de un día, sólo de regulares, y el ticket de 80 mm para la empleada.
 * La cuenta vive en `lib/exhib/reporte.ts` y el papel en `lib/exhib/ticket.ts`.
 * La feria colgada en regulares se muestra sólo acá: se decide después, ⛔ es tarea del ticket.
 *
 * 🔑 **Un chequeo son los recorridos del DÍA** (uno por sector). Se tildan todos los cerrados de ese
 * día; se puede destildar uno que fue una prueba o un arranque en falso.
 * ⛔ El celular es para escanear: esto se mira e imprime desde la computadora (lo muestra
 * `ExhibLibre` sólo a quien edita el Mapa del local).
 */

const EN_AR = { timeZone: 'America/Argentina/Buenos_Aires' } as const
/** El día del local (`YYYY-MM-DD` en hora de Buenos Aires). Lo usa también la foto del ticket de `ExhibLibre`. */
export const diaDe = (iso: string) => new Date(iso).toLocaleDateString('en-CA', EN_AR)
const fechaLarga = (dia: string) => new Date(`${dia}T12:00:00-03:00`).toLocaleDateString('es-AR', { ...EN_AR, weekday: 'long', day: '2-digit', month: '2-digit' })
const fechaYHora = (iso: string) => `${diaCorto(diaDe(iso))} ${hora(iso)}`
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { ...EN_AR, hour: '2-digit', minute: '2-digit' })
/** Con una foto del stock más nueva que esto, abrir el reporte ⛔ la vuelve a traer. */
const FRESCO_MIN = 30
const variante = (v: string) => (v && v !== 'Variante Única' ? v : '—')
/** `2026-10-08` → `8-oct`. */
const diaCorto = (dia: string) => new Date(`${dia}T12:00:00-03:00`).toLocaleDateString('es-AR', { ...EN_AR, day: 'numeric', month: 'short' }).replace(/\s+de\s+|\s+/, '-').replace('.', '')

/**
 * `soloImprimir` (Darío, 17-oct-2026: «tiene que poder Camila imprimir el ticket»): la empleada ve
 * sólo el botón de imprimir del último chequeo, sin los números ni las listas. ⛔ Trae el stock sola
 * al abrirse —la pantalla de la empleada se abre para escanear—: si está viejo, lo dice con su botón.
 */
export function ReporteChequeo({ marca, previos, items, mapa, onTraerStock, trayendo, onCobertura, soloImprimir = false }: { marca: Marca; previos: RecorridoLibre[]; items: ExhibItem[]; mapa: MapaLocal | null; onTraerStock: () => Promise<void>; trayendo: boolean; onCobertura: (id: string, c: Cobertura) => void; soloImprimir?: boolean }) {
  const toast = useToast()
  const cerrados = useMemo(() => previos.filter((r) => r.estado === 'cerrado' && (r.escaneos ?? 0) > 0), [previos])
  const dias = useMemo(() => [...new Set(cerrados.map((r) => diaDe(r.creado_en)))].sort().reverse(), [cerrados])
  const [dia, setDia] = useState<string | null>(null)
  const diaVisto = dia && dias.includes(dia) ? dia : (dias[0] ?? null)
  const delDia = useMemo(() => cerrados.filter((r) => diaDe(r.creado_en) === diaVisto).sort((a, b) => a.creado_en.localeCompare(b.creado_en)), [cerrados, diaVisto])
  /**
   * 🔑 Desde el 12-oct-2026 el chequeo es UN recorrido de corrido (Darío: «no me sirve a medias»):
   * ⛔ se tildan recorridos. Si un día tiene varios (los de antes, por sector), entran todos.
   */
  const elegidos = delDia
  /** Los escaneos de cada recorrido, por id: un recorrido cerrado ⛔ cambia, así que se bajan una vez. */
  const [escaneos, setEscaneos] = useState<Record<string, EscaneoLibre[]>>({})
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    const faltan = elegidos.filter((r) => !escaneos[r.id])
    if (!faltan.length) return
    let vivo = true
    Promise.all(faltan.map((r) => leerRecorrido(marca, r.id).then((d) => [r.id, d.escaneos] as const)))
      .then((pares) => {
        if (!vivo) return
        setError(null)
        setEscaneos((prev) => ({ ...prev, ...Object.fromEntries(pares) }))
      })
      .catch((e: Error) => vivo && setError(e.message))
    return () => {
      vivo = false
    }
  }, [elegidos, escaneos, marca])

  /**
   * Los productos dados de alta en GN desde el chequeo anterior (Darío, 12-oct-2026): en la lista
   * separan «entró y todavía no se colgó» de «se dejó de exhibir». Si ⛔ se pudieron leer, el reporte
   * sale igual, sin la marca.
   */
  const desde = useMemo(() => (diaVisto ? nuevosDesde(diaVisto, cerrados.map((r) => ({ dia: diaDe(r.creado_en), escaneos: r.escaneos ?? 0 }))) : null), [diaVisto, cerrados])
  const [nuevos, setNuevos] = useState<{ desde: string; porProducto: Map<string, string> } | null>(null)
  useEffect(() => {
    if (!desde) return
    let vivo = true
    void altasDesde(marca, desde.desde).then((porProducto) => vivo && setNuevos({ desde: desde.desde, porProducto }))
    return () => {
      vivo = false
    }
  }, [desde, marca])
  const nuevosAlDia = nuevos && desde && nuevos.desde === desde.desde ? nuevos.porProducto : null

  const soloOnline = useSoloOnline(marca)
  const listo = elegidos.length > 0 && elegidos.every((r) => escaneos[r.id]) && nuevosAlDia !== null
  const reporte = useMemo(() => (listo && nuevosAlDia ? reporteDelChequeo(elegidos.flatMap((r) => escaneos[r.id]), items, mapa, nuevosAlDia, soloOnline) : null), [listo, elegidos, escaneos, items, mapa, nuevosAlDia, soloOnline])
  const { stockDe, stockViejo, texto: textoStock } = useEdadStock(marca, items)
  const [imprimiendo, setImprimiendo] = useState(false)

  /**
   * 🔑 **El stock se trae SOLO al abrir el reporte** (Darío, 12-oct-2026): el espejo es una foto de la
   * mañana, y una venta o una reposición posterior hacen que la lista pida lo que ya se vendió o
   * se olvide de lo que llegó. El botón quedaba librado a la memoria de quien imprime.
   * Es el MISMO sync del botón (2-4 min); ⛔ se dispara si la foto tiene menos de `FRESCO_MIN`, y
   * una sola vez por apertura (si falla, queda el botón y el aviso de la hora).
   */
  const disparado = useRef(false)
  useEffect(() => {
    if (soloImprimir || disparado.current || stockDe === undefined || trayendo || !dias.length) return
    if (stockDe && stockDe.horas * 60 < FRESCO_MIN) return
    disparado.current = true
    void onTraerStock()
  }, [soloImprimir, stockDe, trayendo, dias.length, onTraerStock])

  /**
   * 📬 El correo del chequeo (Darío, 12-oct-2026). Sale solo al cerrar el recorrido; esto es para
   * reenviarlo o mandarlo si ⛔ salió. Se guarda en el ÚLTIMO recorrido del día (el que cerró).
   */
  const [mandando, setMandando] = useState(false)
  const correo = [...delDia].reverse().map((r) => r.cobertura?.correo).find(Boolean) ?? null
  async function mandarPorCorreo() {
    const ultimo = elegidos.at(-1)
    if (!ultimo || !nuevosAlDia || !desde) return
    setMandando(true)
    try {
      const r = await mandarCorreo(marca, ultimo.id, paraElCorreo(elegidos.flatMap((x) => escaneos[x.id]), items, mapa, nuevosAlDia, desde, soloOnline), true)
      toast.ok(`Correo enviado${r.correo?.a?.length ? ` a ${r.correo.a.join(', ')}` : ''}`)
      if (r.correo) onCobertura(ultimo.id, { ...(ultimo.cobertura ?? { cats: [], por: null, cuando: new Date().toISOString() }), correo: r.correo })
    } catch (e) {
      toast.error('No salió el correo: ' + (e as Error).message)
    } finally {
      setMandando(false)
    }
  }

  async function imprimir() {
    if (!reporte) return
    setImprimiendo(true)
    try {
      await imprimirTicket(reporte.pendientes, reporte.duplicadas, reporte.alDeposito)
    } catch (e) {
      toast.error('No se pudo armar el ticket: ' + (e as Error).message)
      setImprimiendo(false)
      return
    }
    // 🔑 La lista del papel queda guardada: es contra la que se escanea lo exhibido y retirado
    // (`ConfirmarTicket`). Va en el PRIMER recorrido del día, como la foto del ticket.
    const primero = delDia[0]
    try {
      if (primero) onCobertura(primero.id, await guardarConfirmacion(marca, primero.id, { lista: listaDelTicket(reporte.pendientes, reporte.duplicadas, reporte.alDeposito) }))
    } catch (e) {
      toast.error('El ticket salió, pero no se guardó su lista para escanear: ' + (e as Error).message)
    } finally {
      setImprimiendo(false)
    }
  }

  if (!dias.length) return null
  const pct = reporte && reporte.total ? Math.round((reporte.vistas / reporte.total) * 100) : 0
  const inicio = delDia[0]?.creado_en
  const fin = delDia.at(-1)?.cerrado_en ?? null
  const minutos = inicio && fin ? Math.round((Date.parse(fin) - Date.parse(inicio)) / 60000) : null
  const personas = [...new Set(delDia.map((r) => r.persona || 'sin nombre'))].join(', ')
  const conf = delDia[0]?.cobertura?.confirmacion ?? null

  if (soloImprimir) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: space[2], flexWrap: 'wrap', marginBottom: space[3], fontSize: font.sm, color: color.mut }}>
        {/* ⛔ Se imprime mientras se trae el stock: el papel saldría con la foto vieja. */}
        <Button variant="outline" onClick={() => void imprimir()} loading={imprimiendo || (!reporte && !error)} disabled={trayendo || !reporte}>
          Imprimir ticket del {diaVisto ? diaCorto(diaVisto) : ''}
        </Button>
        {error && <span style={{ color: color.danger }}>No se pudo armar: {error}</span>}
        {trayendo ? (
          <span>Actualizando el stock (2 a 4 minutos)…</span>
        ) : (
          stockViejo && (
            <>
              <span>{textoStock}</span>
              <Button size="sm" variant="ghost" onClick={() => void onTraerStock()}>
                Actualizar stock
              </Button>
            </>
          )
        )}
      </div>
    )
  }

  return (
    <div style={{ marginBottom: space[5] }}>
      {/* 🔑 Arriba, la RESPUESTA (Darío, 12-oct-2026: «mucho texto»): quién, cuándo y si se hizo completo. */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: space[2], flexWrap: 'wrap', marginBottom: space[2] }}>
        <b style={{ fontSize: font.md, color: color.ink }}>Último chequeo</b>
        <select
          className="mo-input"
          value={diaVisto ?? ''}
          onChange={(e) => setDia(e.target.value)}
          aria-label="Día del chequeo"
          style={{ height: 30, width: 'auto', fontSize: font.sm }}
        >
          {dias.map((d) => (
            <option key={d} value={d}>
              {fechaLarga(d)}
            </option>
          ))}
        </select>
        <span style={{ fontSize: font.sm, color: color.mut }}>
          {personas}
          {inicio && <> · {hora(inicio)}{fin ? ` a ${hora(fin)}` : ''}</>}
          {minutos != null && <> ({minutos} min)</>}
          {delDia.length > 1 && <> · {delDia.length} recorridos</>}
        </span>
      </div>

      {error && <Notice tone="danger" icon="⚠" style={{ marginBottom: space[3] }}>No se pudieron leer los recorridos: {error}</Notice>}
      {!reporte && !error && <div style={{ color: color.mut, fontSize: font.sm, marginBottom: space[3] }}>Armando el reporte…</div>}

      {reporte && (
        <>
          {/* 🔑 Un dato, ⛔ un juicio (Darío, 12-oct-2026): el porcentaje mezcla lo que ⛔ se escaneó con
              lo que ⛔ está colgado. Lo que avisa que se salteó algo es un TIPO entero sin escanear. */}
          <Notice tone={reporte.tiposSinEscanear.length ? 'warning' : 'success'} icon={reporte.tiposSinEscanear.length ? '⚠' : '✓'} style={{ marginBottom: space[3] }}>
            <span title="Variantes con stock en el Local (sin feria, outlet, accesorios ni Stunned) que pasaron por el lector">
              <b>Exhibido el {pct} %</b> ({reporte.vistas} de {reporte.total}) · faltan colgar {reporte.pendientes.length}
            </span>
            {reporte.tiposSinEscanear.map((t) => (
              <div key={t.tipo} style={{ marginTop: 4 }}>
                No se escaneó ningún <b>{t.tipo}</b> ({t.variantes} variantes): ¿se saltearon o no están colgados?
              </div>
            ))}
          </Notice>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: space[3], marginBottom: space[3] }}>
            <KpiCard label="Pendientes" value={reporte.pendientes.length} tone={reporte.pendientes.length ? 'warning' : 'success'} />
            <KpiCard label="Duplicadas" value={reporte.duplicadas.length} tone={reporte.duplicadas.length ? 'warning' : 'success'} />
            <KpiCard label="Feria fuera de su sector" value={reporte.feria.length} />
            {reporte.alDeposito.length > 0 && <KpiCard label="Solo online: al depósito" value={reporte.alDeposito.length} tone="warning" />}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: space[3], flexWrap: 'wrap', marginBottom: space[3], fontSize: font.sm, color: color.mut }}>
            {/* ⛔ Se imprime mientras se trae el stock: el papel saldría con la foto vieja. */}
            <Button size="sm" variant="solid" tone="brand" onClick={() => void imprimir()} loading={imprimiendo} disabled={trayendo}>
              Imprimir ticket
            </Button>
            <Button size="sm" variant="outline" onClick={() => void mandarPorCorreo()} loading={mandando} disabled={trayendo}>
              Enviar por correo
            </Button>
            <span style={{ color: correo?.error && !correo.enviado_en ? color.danger : color.mut }} title={correo?.error || correo?.a?.join(', ') || undefined}>
              {correo?.enviado_en ? `✓ Correo enviado ${fechaYHora(correo.enviado_en)}` : correo?.error ? 'El correo no salió' : 'Correo sin enviar'}
            </span>
          </div>

          {/* 🔑 El stock sólo se nombra si se está trayendo o si algo anda mal: al día, ⛔ ocupa lugar. */}
          {trayendo ? (
            <Notice tone="brand" icon="↻" style={{ marginBottom: space[3] }}>
              Actualizando el stock con Gestión Nube (2 a 4 minutos). Cuando termine, la lista se vuelve a armar sola y se puede imprimir.
            </Notice>
          ) : (
            stockViejo && (
              <div style={{ display: 'flex', alignItems: 'center', gap: space[2], flexWrap: 'wrap', marginBottom: space[3], fontSize: font.sm, color: color.warning }}>
                <span title="El local vende unas 160 prendas por día: con el stock viejo, el reporte puede pedir cosas que ya se vendieron.">{textoStock}</span>
                <Button size="sm" variant="outline" onClick={() => void onTraerStock()}>
                  Actualizar stock
                </Button>
              </div>
            )
          )}

          {/* 🔑 La prueba de que se exhibió y retiró lo del ticket: lo que pasó por el lector (17-oct-2026). */}
          <EstadoConfirmacion conf={conf} />
          {/* Las fotos del ticket tildado quedan para los chequeos de antes del lector. */}
          {delDia.some((r) => r.cobertura?.ticket?.length) && <FotoTicket marca={marca} recorridos={delDia} onCobertura={onCobertura} />}

          <ListaPendientes lista={reporte.pendientes} porUnaVariante={reporte.porUnaVariante} desde={desde} />
          <ListaDuplicadas lista={reporte.duplicadas} />
          <ListaFeria lista={reporte.feria} />
          <ListaAlDeposito lista={reporte.alDeposito} />
        </>
      )}
    </div>
  )
}

/** Cómo va la confirmación con el lector (`ConfirmarTicket`): lo hecho y lo que quedó, para los dueños. */
function EstadoConfirmacion({ conf }: { conf: NonNullable<Cobertura['confirmacion']> | null }) {
  if (!conf) return <div style={{ fontSize: font.sm, color: color.mut, marginBottom: space[3] }}>Exhibir y retirar con el lector: falta imprimir el ticket.</div>
  const r = resumenConfirmacion(conf)
  const empezado = r.exhibidos + r.retirados > 0
  const completo = !r.sinExhibir.length && !r.sinRetirar.length && !r.sinLlevar.length
  return (
    <Notice tone={conf.terminado_en ? (completo ? 'success' : 'warning') : 'neutral'} icon={conf.terminado_en ? (completo ? '✓' : '⚠') : '…'} style={{ marginBottom: space[3] }}>
      <b>
        Exhibidos {r.exhibidos} de {r.pendientes} · Retirados {r.retirados} de {r.duplicadas}
        {r.alDeposito > 0 && <> · Al depósito {r.retiradasAlDeposito} de {r.alDeposito}</>}
      </b>
      <span style={{ color: color.mut }}>
        {' '}
        · {conf.terminado_en ? `terminado ${fechaYHora(conf.terminado_en)}${conf.terminado_por ? ` por ${conf.terminado_por}` : ''}` : empezado ? 'en curso' : `ticket impreso ${fechaYHora(conf.impreso_en)}, sin empezar`}
      </span>
      {conf.terminado_en && r.sinExhibir.length > 0 && <div style={{ marginTop: 4 }}>No se exhibieron: {r.sinExhibir.map((x) => `${x.sku || x.nombre}`).join(', ')}</div>}
      {conf.terminado_en && r.sinRetirar.length > 0 && <div style={{ marginTop: 4 }}>Siguen duplicadas: {r.sinRetirar.map((x) => `${x.sku || x.nombre}`).join(', ')}</div>}
      {conf.terminado_en && r.sinLlevar.length > 0 && <div style={{ marginTop: 4 }}>Solo online sin llevar: {r.sinLlevar.map((x) => `${x.sku || x.nombre}`).join(', ')}</div>}
    </Notice>
  )
}

/** Una lista del reporte, PLEGADA: el resumen ya está en los tres números de arriba. */
function Plegable({ titulo, children }: { titulo: React.ReactNode; children: React.ReactNode }) {
  return (
    <details style={{ marginTop: space[2] }}>
      <summary style={{ cursor: 'pointer', fontWeight: weight.bold, fontSize: font.base, color: color.ink, padding: `${space[2]}px 0` }}>{titulo}</summary>
      <div style={{ marginTop: space[2] }}>{children}</div>
    </details>
  )
}

function ListaPendientes({ lista, porUnaVariante, desde }: { lista: Pendiente[]; porUnaVariante: number; desde: { desde: string; hayAnterior: boolean } | null }) {
  const cuantosNuevos = lista.filter((p) => p.nuevo).length
  const unaSola = lista.filter((p) => p.enLocal === 1).length
  return (
    <Plegable titulo={<>
        Pendiente de exhibición ({lista.length})
        <span style={{ fontWeight: 400, fontSize: font.sm, color: color.mut }}>
          {cuantosNuevos > 0 && desde && (
            <span title="Productos dados de alta en Gestión Nube desde el chequeo anterior. La reposición de un producto que ya existía no se marca.">
              {' '}
              · {cuantosNuevos} nuevos {desde.hayAnterior ? `desde el chequeo del ${diaCorto(desde.desde)}` : `desde el ${diaCorto(desde.desde)}`}
            </span>
          )}
          {unaSola > 0 && <span title="El sistema dice que hay una sola unidad: si no aparece, revisar el stock"> · {unaSola} con 1 sola unidad</span>}
          {porUnaVariante > 0 && <> · {porUnaVariante} sin pedir por «una sola variante»</>}
        </span>
      </>}>
      {lista.length ? (
        <TableWrap maxHeight={420}>
          <THead>
            <Tr>
              <Th width={150}>SKU</Th>
              <Th>Producto</Th>
              <Th>Variante</Th>
              <Th align="center" width={80}>En el local</Th>
            </Tr>
          </THead>
          <TBody>
            {lista.map((p) => (
              <Tr key={p.clave}>
                <Td style={{ fontWeight: 600 }}>{p.sku || '—'}</Td>
                <Td wrap>
                  {p.nombre}
                  {p.nuevo && <Etiqueta tono="nuevo" titulo="Dado de alta en Gestión Nube desde el chequeo anterior">Nuevo {diaCorto(p.nuevo)}</Etiqueta>}
                  {p.enLocal === 1 && <Etiqueta tono="una" titulo="Una sola unidad: si no aparece, revisar el stock">1 sola</Etiqueta>}
                </Td>
                <Td wrap>{p.unaCualquiera ? 'una cualquiera' : variante(p.variante)}</Td>
                <Td align="center" style={{ color: p.enLocal === 1 ? color.danger : color.ink2 }} title={p.enLocal === 1 ? 'Una sola unidad: si no aparece, revisar el stock' : undefined}>
                  {p.enLocal}
                </Td>
              </Tr>
            ))}
          </TBody>
        </TableWrap>
      ) : (
        <div style={{ color: color.mut, fontSize: font.sm }}>No hay variantes pendientes.</div>
      )}
    </Plegable>
  )
}

/** La marquita al lado del producto: «Nuevo 8-oct» o «1 sola». Sólo en pantalla, ⛔ va al ticket. */
function Etiqueta({ tono, titulo, children }: { tono: 'nuevo' | 'una'; titulo: string; children: React.ReactNode }) {
  const c = tono === 'nuevo' ? color.brand : color.danger
  return (
    <span title={titulo} style={{ marginLeft: 6, padding: '1px 6px', borderRadius: 4, border: `1px solid ${c}`, color: c, fontSize: font.xs, fontWeight: 600, whiteSpace: 'nowrap' }}>
      {children}
    </span>
  )
}

function ListaDuplicadas({ lista }: { lista: Duplicada[] }) {
  return (
    <Plegable titulo={<>Variantes duplicadas ({lista.length})</>}>
      {lista.length ? (
        <TableWrap maxHeight={420}>
          <THead>
            <Tr>
              <Th width={150}>SKU</Th>
              <Th>Producto</Th>
              <Th>Variante</Th>
              <Th align="center" width={70}>Veces</Th>
            </Tr>
          </THead>
          <TBody>
            {lista.map((d) => (
              <Tr key={d.clave}>
                <Td style={{ fontWeight: 600 }}>{d.sku || '—'}</Td>
                <Td wrap>
                  {d.nombre}
                  {/* El lugar sólo cuando está en DOS: por el nombre ya se sabe el sector (Darío, 11-oct-2026),
                      pero con una en el perchero y otra en la vidriera hay que saber cuál se retira. */}
                  {d.lugares.length > 1 && <span style={{ fontSize: font.sm, color: color.mut }}> · en {d.lugares.slice(0, -1).join(', ')} y {d.lugares.at(-1)}</span>}
                </Td>
                <Td wrap>{variante(d.variante)}</Td>
                <Td align="center">{d.veces}</Td>
              </Tr>
            ))}
          </TBody>
        </TableWrap>
      ) : (
        <div style={{ color: color.mut, fontSize: font.sm }}>No hay variantes duplicadas.</div>
      )}
    </Plegable>
  )
}

/** La feria que pasó por el lector en el sector regular: ⛔ se corrige en el chequeo, se decide después (Darío, 11-oct-2026). */
function ListaFeria({ lista }: { lista: FeriaEnRegulares[] }) {
  return (
    <Plegable titulo={<>
        Feria fuera de su sector ({lista.length})
        <span style={{ fontWeight: 400, fontSize: font.sm, color: color.mut }}> · para decidir después, no va en el ticket</span>
      </>}>
      {lista.length ? (
        <TableWrap maxHeight={420}>
          <THead>
            <Tr>
              <Th width={150}>SKU</Th>
              <Th>Producto</Th>
              <Th>Variante</Th>
              <Th>Dónde</Th>
              <Th align="center" width={70}>Veces</Th>
            </Tr>
          </THead>
          <TBody>
            {lista.map((f) => (
              <Tr key={f.clave}>
                <Td style={{ fontWeight: 600 }}>{f.sku || '—'}</Td>
                <Td wrap>{f.nombre}</Td>
                <Td wrap>{variante(f.variante)}</Td>
                <Td wrap>{f.lugares.join(', ') || '—'}</Td>
                <Td align="center">{f.veces}</Td>
              </Tr>
            ))}
          </TBody>
        </TableWrap>
      ) : (
        <div style={{ color: color.mut, fontSize: font.sm }}>No se escaneó feria.</div>
      )}
    </Plegable>
  )
}

/** Solo online con stock en el local (apagado en Reposición, 8-dic-2026): se retira y va al depósito. */
function ListaAlDeposito({ lista }: { lista: AlDeposito[] }) {
  if (!lista.length) return null
  return (
    <Plegable titulo={<>
        Solo online: va al depósito ({lista.length})
        <span style={{ fontWeight: 400, fontSize: font.sm, color: color.mut }}> · apagados en Reposición, no se cuelgan</span>
      </>}>
      <TableWrap maxHeight={420}>
        <THead>
          <Tr>
            <Th width={150}>SKU</Th>
            <Th>Producto</Th>
            <Th>Variante</Th>
            <Th align="center" width={80}>En el local</Th>
          </Tr>
        </THead>
        <TBody>
          {lista.map((a) => (
            <Tr key={a.clave}>
              <Td style={{ fontWeight: 600 }}>{a.sku || '—'}</Td>
              <Td wrap>{a.nombre}</Td>
              <Td wrap>{variante(a.variante)}</Td>
              <Td align="center">{a.enLocal}</Td>
            </Tr>
          ))}
        </TBody>
      </TableWrap>
    </Plegable>
  )
}
