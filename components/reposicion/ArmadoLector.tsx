'use client'

/**
 * El armado de «Llevar al local» con el lector (tanda 1 del escaneo, Darío 12-oct-2026).
 *
 * Lorena escanea en la COMPU del depósito cada prenda que junta. La pantalla la cuenta CONTRA la
 * lista congelada al empezar, la dice en voz alta y, al terminar, el Monitor hace la transferencia
 * depósito → local en Gestión Nube **sólo con lo escaneado** (`api/_repo-armado.js`).
 *
 * 🔑 Lo que no se adivina (mismas lecciones que Conteo, `docs/secciones/conteo.md`):
 * - **Lo que no va, frena la pantalla** (cartel rojo a pantalla completa): una prenda que sobra o que
 *   no está en la lista no puede quedar en la pila por no haber oído el pitido.
 * - El cartel rojo ⛔ no es el `Modal` del kit: el Enter del lector lo cerraba solo. Lo que se escanea
 *   con el cartel abierto no se cuenta, y el cartel lo dice.
 * - Lo escaneado vive en el aparato (localStorage) y se sube a la base cada pocos segundos: si se
 *   cierra la pestaña o se corta internet, no se pierde.
 */

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GRUPOS_REPOSICION, grupoDe } from '@/lib/reposicion/paraPedido'
import { modeloDe, ordenarModelo } from '@/lib/reposicion/grupos'
import { buildEtiquetasPdf, imprimirPdf } from '@/lib/etiquetas/pdf'
import {
  articuloDe,
  cancelarArmado,
  destino,
  transferidoDe,
  ErrorArmado,
  frase,
  guardarArmado,
  leerArmadoHoy,
  leerCodigo,
  motivoRechazo,
  sumarDeMasArmado,
  storeDeLinea,
  resumenArmado,
  talle,
  transferirArmado,
  type Armado,
  type Lectura,
  type LineaPedido,
  type MotivoFaltante,
  type Prenda,
  type Rechazado,
} from '@/lib/reposicion/armado'
import { leerEncargadas } from '@/lib/erp/cliente'
import { avisar, prepararSonido } from '@/lib/sonido'
import { bolsaDeLectura } from '@/lib/reposicion/solicitud'
import type { RepoItem } from '@/lib/reposicion/tipos'
import { aVarianteEti } from '@/lib/reposicion/etiquetasExhibir'
import type { VarianteEti } from '@/lib/etiquetas/tipos'
import type { Producto } from '@/lib/etl/tipos'
import { BotonEtiquetasExhibir, ImpresionRapida, useEtiquetasArmado, type EtiquetasArmado } from './EtiquetasArmado'
import { Badge, Button, Field, Input, Modal, Notice, Select, TBody, THead, TableWrap, Td, Th, Tr, color, font, space, useConfirmar, useToast } from '@/components/ui'

type Guardado = 'ok' | 'guardando' | 'error'
/** `deMas`: la prenda que sobra o no está pedida, y su código: con el PIN de la encargada se lleva igual (Bruno 30-nov). */
type Cartel = { titulo: string; texto: string; nombre?: string; deMas?: { prenda: Prenda; codigo: string } }

const claveLocal = (id: string) => `monitor_repo_armado_${id}`
const claveModelo = (id: string) => `monitor_repo_armado_modelo_${id}`
const SIN_MODELO = 'Otros'
/** El modelo de iPhone de una funda (sin el color), o «Otros». */
const modeloFunda = (l: Pick<LineaPedido, 'size'>) => modeloDe(l.size) ?? SIN_MODELO

/**
 * La etiqueta de depósito de UNA funda (nombre, modelo, código de barras y SKU), apenas se escanea
 * (Darío, 10-nov-2026: «escaneás una funda y te abre la ventana de impresión»). Un marco por
 * impresión: dos seguidas en el mismo se pisan y sale una sola.
 */
let nImpresion = 0
async function imprimirEtiquetaFunda(v: VarianteEti) {
  const pdf = await buildEtiquetasPdf([v], 'dep', { precioDe: () => 0, promoDe: () => null, fpLines: [] })
  nImpresion = (nImpresion + 1) % 6
  imprimirPdf(pdf, `eti-funda-${nImpresion}`)
}

function leerLocal(id: string): { escaneos: Record<string, number>; faltantes: Record<string, MotivoFaltante> } | null {
  try {
    const raw = localStorage.getItem(claveLocal(id))
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function ArmadoLector({ armado, inv, allProductos, campaniaEtiqueta, onSalir, onTerminado }: {
  armado: Armado
  /** Todo el inventario de la línea: para nombrar una prenda que no está en la lista. */
  inv: RepoItem[]
  /** Los productos del ETL: el precio de respaldo de las etiquetas (como en Etiquetas). */
  allProductos: Producto[]
  /** La campaña cuyas prendas salen con su etiqueta propia (Configurar), o `null`. */
  campaniaEtiqueta: string | null
  /** Volver a la lista sin cerrar el armado (sigue abierto). */
  onSalir: () => void
  /** Se transfirió o se descartó: la pantalla de arriba vuelve a leer el armado y el stock. */
  onTerminado: (transferido: boolean) => void
}) {
  const toast = useToast()
  const { confirmar } = useConfirmar()
  // La lista puede cambiar desde otra compu (cantidades, Darío 17-oct-2026): se vuelve a mirar cada 15 s.
  const [pedido, setPedido] = useState(armado.pedido)
  const pedidoRef = useRef(JSON.stringify(armado.pedido))
  useEffect(() => {
    if (armado.sentido !== 'llevar') return
    const r = setInterval(() => {
      void leerArmadoHoy(armado.linea, armado.sentido)
        .then((a) => {
          if (!a || a.id !== armado.id || a.estado !== 'en_curso') return
          const j = JSON.stringify(a.pedido)
          if (j === pedidoRef.current) return
          pedidoRef.current = j
          setPedido(a.pedido)
        })
        .catch(() => {})
    }, 15_000)
    return () => clearInterval(r)
  }, [armado.id, armado.linea, armado.sentido])
  const inicial = useMemo(() => leerLocal(armado.id), [armado.id])
  const [escaneos, setEscaneos] = useState<Record<string, number>>(() => inicial?.escaneos ?? armado.escaneos ?? {})
  const [faltantes, setFaltantes] = useState<Record<string, MotivoFaltante>>(() => inicial?.faltantes ?? armado.faltantes ?? {})
  const [guardado, setGuardado] = useState<Guardado>('ok')
  // La última que SUMÓ: un cartel rojo no la borra, así se sigue viendo dónde iba.
  const [ultima, setUltima] = useState<Extract<Lectura, { tipo: 'suma' }> | null>(null)
  const [bolsa, setBolsa] = useState<{ va: ReturnType<typeof bolsaDeLectura> } | null>(null)
  const [cartel, setCartel] = useState<Cartel | null>(null)
  const [extra, setExtra] = useState(0)
  const [escuchando, setEscuchando] = useState(false)
  // «cerrar» = Finalizar; «seguir» = Transferir y continuar (la limpieza grande, en tandas del carro).
  const [terminar, setTerminar] = useState<false | 'cerrar' | 'seguir'>(false)
  // Lo ya transferido en tandas anteriores: no se puede restar ni se vuelve a mandar.
  const [transferido, setTransferido] = useState<Record<string, number>>(() => transferidoDe(armado.transfer))
  const devolucion = armado.sentido === 'devolver'
  const inputRef = useRef<HTMLInputElement>(null)
  // La Zebra está en la compu del depósito (tanda 4, Darío 12-oct-2026): etiquetas para exhibir e
  // impresión rápida, sólo en la reposición.
  // ⛔ Las etiquetas son de la ropa de Zattia (precio + formas de pago en la Zebra): BDI no las usa.
  const bdi = armado.linea === 'bdi'
  const etZ = useEtiquetasArmado(allProductos, campaniaEtiqueta)
  const et = bdi ? null : etZ
  const art = articuloDe(armado.linea)
  const [rapida, setRapida] = useState(false)
  // 🔑 BDI, la devolución grande de fundas (Darío, 10-nov-2026): Lorena escanea en el depósito UN
  // modelo por vez, y cada funda escaneada imprime su etiqueta al toque (sin juntar de a 10 para
  // después buscar cuál es cuál). Lo de otro modelo frena, como lo que no está pedido.
  const fundas = bdi && devolucion
  const [modelo, setModeloSt] = useState<string | null>(() => {
    if (!fundas) return null
    try {
      return localStorage.getItem(claveModelo(armado.id))
    } catch {
      return null
    }
  })
  const setModelo = (m: string | null) => {
    setModeloSt(m)
    try {
      if (m) localStorage.setItem(claveModelo(armado.id), m)
      else localStorage.removeItem(claveModelo(armado.id))
    } catch {
      /* sin almacenamiento: se elige de nuevo */
    }
    setTimeout(() => inputRef.current?.focus(), 0)
  }
  const [imprimir, setImprimir] = useState(true)
  const imprimirFunda = (l: LineaPedido) => {
    if (!imprimir) return
    if (!l.barcode) return toast.aviso(`${l.name} ${talle(l.size)}: no tiene código de barras en Gestión Nube. No se imprime.`)
    imprimirEtiquetaFunda(varDeLinea(l)).catch((e) => toast.error('No se pudo armar la etiqueta: ' + (e as Error).message))
  }
  // Al cerrar la ventana de impresión, el lector vuelve a escuchar solo.
  useEffect(() => {
    if (!fundas) return
    const volver = () => setTimeout(() => inputRef.current?.focus(), 0)
    window.addEventListener('focus', volver)
    return () => window.removeEventListener('focus', volver)
  }, [fundas])
  const varsInv = useMemo(() => inv.map(aVarianteEti), [inv])

  // ── Guardar: en el aparato al instante, en la base cada 1,5 s ──────────────────────────────
  const pendiente = useRef(false)
  const t = useRef<ReturnType<typeof setTimeout> | null>(null)
  const estadoRef = useRef({ escaneos, faltantes })
  useEffect(() => {
    estadoRef.current = { escaneos, faltantes }
  }, [escaneos, faltantes])

  const subir = useCallback(async () => {
    if (!pendiente.current) return
    pendiente.current = false
    setGuardado('guardando')
    try {
      await guardarArmado(armado.linea, armado.id, estadoRef.current.escaneos, estadoRef.current.faltantes)
      setGuardado(pendiente.current ? 'guardando' : 'ok')
    } catch {
      pendiente.current = true
      setGuardado('error')
    }
  }, [armado.id, armado.linea])

  const primera = useRef(true)
  useEffect(() => {
    if (primera.current) {
      primera.current = false
      return
    }
    try {
      localStorage.setItem(claveLocal(armado.id), JSON.stringify({ escaneos, faltantes }))
    } catch {
      /* sin almacenamiento: queda la base */
    }
    pendiente.current = true
    setGuardado('guardando')
    if (t.current) clearTimeout(t.current)
    t.current = setTimeout(() => void subir(), 1500)
  }, [escaneos, faltantes, armado.id, subir])
  // Al salir de la pantalla, lo que quedó sin subir se sube.
  useEffect(() => () => void subir(), [subir])
  // Si falló, reintenta solo cada 10 s.
  useEffect(() => {
    if (guardado !== 'error') return
    const r = setInterval(() => void subir(), 10_000)
    return () => clearInterval(r)
  }, [guardado, subir])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const seguirTrasCartel = () => {
    setCartel(null)
    setExtra(0)
    setTimeout(() => inputRef.current?.focus(), 0)
  }

  // ── El lector ─────────────────────────────────────────────────────────────────────────────
  const onCodigo = (codigo: string) => {
    if (!codigo.trim()) return
    prepararSonido()
    if (cartel) {
      // Con el cartel abierto no se cuenta nada: es la prenda que hay que separar, más ésta.
      setExtra((n) => n + 1)
      avisar('no')
      return
    }
    const l = leerCodigo(pedido, escaneos, codigo, inv)
    if (fundas && (l.tipo === 'suma' || l.tipo === 'sobra') && modeloFunda(l.linea) !== modelo) {
      setExtra(0)
      setCartel({ titulo: 'Es de otro modelo', texto: `Esta funda es de ${modeloFunda(l.linea)}. Ahora estás con ${modelo}: separala.`, nombre: `${l.linea.name} · ${talle(l.linea.size)}` })
      avisar('no', 'Otro modelo')
      return
    }
    if (l.tipo === 'suma') return sumarLectura(l)
    setExtra(0)
    // Lo que sobra o no está pedido se puede llevar igual con el PIN de la encargada (Bruno 30-nov): sólo en la reposición.
    if (l.tipo === 'sobra') {
      setCartel({ titulo: 'Artículo excedente', texto: `Este producto ya está completo: se ${l.linea.cant === 1 ? 'pidió 1' : `pidieron ${l.linea.cant}`}.`, nombre: `${l.linea.name}${talle(l.linea.size) ? ` ${talle(l.linea.size)}` : ''}`, ...(devolucion ? {} : { deMas: { prenda: l.linea, codigo } }) })
      avisar('no', 'Excedente')
    } else if (l.tipo === 'no-pedida') {
      setCartel({ titulo: 'Artículo NO solicitado', texto: `Este producto no se encuentra en la ${devolucion ? 'devolución' : 'reposición'} de hoy.`, nombre: l.nombre, ...(devolucion ? {} : { deMas: { prenda: l.prenda, codigo } }) })
      avisar('no', 'No solicitado')
    } else {
      setCartel({ titulo: 'Código desconocido', texto: `«${codigo.trim()}» no corresponde a ${art.ninguna}.` })
      avisar('no', 'Código desconocido')
    }
  }

  /** Una prenda que suma al pedido (escaneada, o de más ya autorizada). */
  const sumarLectura = (l: Extract<Lectura, { tipo: 'suma' }>) => {
    setUltima(l)
    // Devolución: a qué bolsa va (la primera de un producto abre su bolsa) o suelta al carro.
    setBolsa(devolucion ? { va: bolsaDeLectura(pedido, { ...escaneos, [l.linea.vid]: l.n }, l.linea) } : null)
    setEscaneos((e) => ({ ...e, [l.linea.vid]: l.n }))
    // Si estaba anotada como «no estaba», apareció: se saca la marca.
    if (faltantes[l.linea.vid]) setFaltantes(({ [l.linea.vid]: _, ...resto }) => resto)
    avisar(l.pedido || l.exhibir || l.soloAlarma ? 'mira' : l.faltan > 0 ? 'ok' : 'suma', frase(l))
    if (fundas) imprimirFunda(l.linea)
  }

  // ── De más con el PIN de la encargada (Bruno 30-nov) ──────────────────────────────────────
  const [deMas, setDeMas] = useState<NonNullable<Cartel['deMas']> | null>(null)
  /** El servidor verificó el PIN y sumó el renglón: la prenda entra como un escaneo más. */
  const llevadaDeMas = (a: Armado, codigo: string) => {
    setDeMas(null)
    setCartel(null)
    setExtra(0)
    pedidoRef.current = JSON.stringify(a.pedido)
    setPedido(a.pedido)
    const l = leerCodigo(a.pedido, escaneos, codigo, inv)
    if (l.tipo === 'suma') sumarLectura(l)
    setTimeout(() => inputRef.current?.focus(), 0)
  }

  // Caja cerrada de vidrios (BDI): no tiene etiqueta, se suma entera sin escanear (hasta lo pedido).
  const sumarCaja = (l: LineaPedido) => {
    if (!l.caja) return
    const n = Math.min(l.cant, (escaneos[l.vid] || 0) + l.caja)
    setEscaneos((e) => ({ ...e, [l.vid]: n }))
    if (faltantes[l.vid]) setFaltantes(({ [l.vid]: _, ...resto }) => resto)
    avisar(n >= l.cant ? 'suma' : 'ok')
    setTimeout(() => inputRef.current?.focus(), 0)
  }

  // BDI: una funda cuya etiqueta del local no tiene código se suma a mano (y se imprime la suya).
  const sumarUna = (l: LineaPedido) => {
    const n = escaneos[l.vid] || 0
    if (n >= l.cant) return
    setEscaneos((e) => ({ ...e, [l.vid]: n + 1 }))
    if (faltantes[l.vid]) setFaltantes(({ [l.vid]: _, ...resto }) => resto)
    setUltima({ tipo: 'suma', linea: l, n: n + 1, faltan: l.cant - n - 1 } as Extract<Lectura, { tipo: 'suma' }>)
    avisar(n + 1 >= l.cant ? 'suma' : 'ok')
    imprimirFunda(l)
    setTimeout(() => inputRef.current?.focus(), 0)
  }

  const sacarUna = (l: LineaPedido) => setEscaneos((e) => {
    const n = Math.max(transferido[l.vid] || 0, (e[l.vid] || 0) - 1)
    const { [l.vid]: _, ...resto } = e
    return n > 0 ? { ...resto, [l.vid]: n } : resto
  })

  const r = resumenArmado(pedido, escaneos)
  const modelos = useMemo(() => {
    if (!fundas) return []
    const m = new Map<string, { pedidas: number; escaneadas: number }>()
    for (const l of pedido) {
      const k = modeloFunda(l)
      const x = m.get(k) || { pedidas: 0, escaneadas: 0 }
      x.pedidas += l.cant
      x.escaneadas += Math.min(l.cant, escaneos[l.vid] || 0)
      m.set(k, x)
    }
    return [...m.entries()].map(([nombre, x]) => ({ nombre, ...x })).sort((a, b) => (a.nombre === SIN_MODELO ? 1 : b.nombre === SIN_MODELO ? -1 : ordenarModelo(a.nombre, b.nombre)))
  }, [fundas, pedido, escaneos])
  const delModelo = fundas ? pedido.filter((l) => modeloFunda(l) === modelo) : pedido
  const abiertas = delModelo.filter((l) => (escaneos[l.vid] || 0) < l.cant)
  const completas = delModelo.filter((l) => (escaneos[l.vid] || 0) >= l.cant)
  const rModelo = fundas ? modelos.find((m) => m.nombre === modelo) : undefined
  const yaTransferidas = Object.values(transferido).reduce((x, n) => x + n, 0)
  const porTransferir = r.escaneadas - yaTransferidas

  const onDescartar = async () => {
    const ok = await confirmar({
      titulo: '¿Descartar este armado?',
      tono: 'danger',
      ok: 'Descartar armado',
      mensaje: 'Se pierde lo escaneado y no se transfiere nada.',
    })
    if (!ok) return
    try {
      await cancelarArmado(armado.linea, armado.id)
      try {
        localStorage.removeItem(claveLocal(armado.id))
      } catch {
        /* nada */
      }
      onTerminado(false)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: space[3], flexWrap: 'wrap', marginBottom: space[3] }}>
        <Button variant="ghost" onClick={onSalir}>
          ← Volver
        </Button>
        <span style={{ fontSize: font.lg, color: color.ink }}>
          <b>{r.escaneadas}</b> / {r.pedidas} {art.plural}
        </span>
        {yaTransferidas > 0 && <span style={{ fontSize: font.sm, color: color.mut }}>{yaTransferidas} ya transferidas</span>}
        <span style={{ marginLeft: 'auto', fontSize: font.sm, color: guardado === 'error' ? color.danger : color.mut2 }}>
          {guardado === 'ok' ? '✓ Guardado' : guardado === 'guardando' ? 'Guardando…' : 'Sin conexión: guardado en esta compu'}
        </span>
        {devolucion && (
          <Button variant="outline" onClick={() => setTerminar('seguir')} disabled={porTransferir <= 0} title="Transfiere lo escaneado hasta ahora y la lista sigue abierta">
            Transferir y continuar
          </Button>
        )}
        {!devolucion && et && (
          <Button variant="outline" onClick={() => setRapida((x) => !x)}>
            Impresión rápida
          </Button>
        )}
        <Button variant="solid" tone="brand" onClick={() => setTerminar('cerrar')} disabled={r.escaneadas === 0 && !Object.keys(faltantes).length}>
          Finalizar
        </Button>
      </div>

      {devolucion && !fundas && (
        <div style={{ marginBottom: space[3] }}>
          <Notice tone="warning" icon="⚠">
            <b>Retirar solo de la reserva, nunca la exhibida.</b>
          </Notice>
        </div>
      )}

      {fundas && (
        <SelectorModelo
          modelos={modelos}
          modelo={modelo}
          onElegir={setModelo}
          imprimir={imprimir}
          setImprimir={(v) => {
            setImprimir(v)
            setTimeout(() => inputRef.current?.focus(), 0)
          }}
        />
      )}

      <div style={{ height: 8, background: color.bg2, borderRadius: 4, overflow: 'hidden', marginBottom: space[3] }}>
        <div style={{ width: `${r.pedidas ? Math.round((r.escaneadas / r.pedidas) * 100) : 0}%`, height: '100%', background: 'var(--mo-brand-solid)' }} />
      </div>

      {fundas && rModelo && (
        <div style={{ fontSize: font.lg, color: color.ink, marginBottom: space[2] }}>
          <b>{modelo}</b> — escaneadas <b>{rModelo.escaneadas}</b> de {rModelo.pedidas}
        </div>
      )}
      {fundas && !modelo ? (
        <div style={{ padding: space[4], border: `1px dashed ${color.line}`, borderRadius: 'var(--mo-r-xl)', textAlign: 'center', color: color.mut, fontSize: font.md }}>
          Elegí el modelo con el que vas a trabajar.
        </div>
      ) : (
      <input
        ref={inputRef}
        className="mo-input"
        type="text"
        // Un campo de texto suelto con foco lo toman por usuario/contraseña los gestores de claves
        // (Darío, 12-oct-2026: «me abre un espacio para rellenar una contraseña»). `name` propio y
        // las marcas de cada gestor para que lo ignoren.
        name="codigo-prenda"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        data-1p-ignore=""
        data-lpignore="true"
        data-bwignore="true"
        data-form-type="other"
        placeholder={`Escanear ${art.singular}…`}
        aria-label="Código de barras a escanear"
        onFocus={() => setEscuchando(true)}
        onBlur={() => setEscuchando(false)}
        onKeyDown={(e) => {
          // Con el cartel rojo: Escape o espacio lo cierran (Darío, 12-oct-2026). ⛔ Enter no: el
          // lector manda Enter después de cada código y lo cerraría sin que nadie lo lea.
          if (cartel && (e.key === 'Escape' || e.key === ' ')) {
            e.preventDefault()
            e.currentTarget.value = ''
            seguirTrasCartel()
            return
          }
          if (e.key === 'Enter') {
            e.preventDefault()
            const v = e.currentTarget.value
            e.currentTarget.value = ''
            onCodigo(v)
          }
        }}
        style={{ height: 52, fontSize: 18, borderWidth: 3, borderColor: escuchando ? color.successBorder : color.line }}
      />
      )}
      {!escuchando && !cartel && !terminar && (!fundas || modelo) && (
        <button
          type="button"
          onClick={() => inputRef.current?.focus()}
          style={{ display: 'block', width: '100%', height: 'auto', marginTop: space[2], padding: space[2], border: `1px dashed ${color.warningInk}`, borderRadius: 8, background: 'transparent', color: color.warningInk, fontSize: font.md, cursor: 'pointer' }}
        >
          Lector inactivo: hacé clic acá para seguir.
        </button>
      )}

      {rapida && !devolucion && et && (
        <ImpresionRapida
          vars={varsInv}
          et={et}
          onCerrar={() => {
            setRapida(false)
            setTimeout(() => inputRef.current?.focus(), 0)
          }}
        />
      )}

      <UltimaLectura l={ultima} et={devolucion ? null : et} art={art} bolsa={bolsa} />

      {abiertas.length > 0 && (
        <>
          <h3 style={{ fontSize: font.md, margin: `${space[4]}px 0 ${space[2]}px`, color: color.ink }}>Pendientes ({abiertas.length})</h3>
          <TablaRenglones lineas={abiertas} escaneos={escaneos} faltantes={faltantes} transferido={transferido} onSacar={sacarUna} onCaja={sumarCaja} onSumar={fundas ? sumarUna : undefined} et={devolucion ? null : et} />
        </>
      )}
      {completas.length > 0 && (
        <>
          <h3 style={{ fontSize: font.md, margin: `${space[4]}px 0 ${space[2]}px`, color: color.success }}>Completas ({completas.length})</h3>
          <TablaRenglones lineas={completas} escaneos={escaneos} faltantes={faltantes} transferido={transferido} onSacar={sacarUna} onCaja={sumarCaja} et={devolucion ? null : et} />
        </>
      )}

      {/* Con tandas ya transferidas no se puede descartar: esas prendas ya cambiaron de depósito. */}
      {yaTransferidas === 0 && (
        <div style={{ marginTop: space[5], display: 'flex', justifyContent: 'flex-end' }}>
          <Button variant="ghost" tone="danger" onClick={() => void onDescartar()}>
            Descartar armado
          </Button>
        </div>
      )}

      {cartel && (
        <CartelFreno
          cartel={cartel}
          extra={extra}
          onSeguir={seguirTrasCartel}
          onLlevarIgual={cartel.deMas ? () => setDeMas(cartel.deMas!) : undefined}
        />
      )}
      {deMas && (
        <ModalDeMas
          armado={armado}
          nombre={`${deMas.prenda.name}${talle(deMas.prenda.size) ? ` ${talle(deMas.prenda.size)}` : ''}`}
          prenda={deMas.prenda}
          onCerrar={() => setDeMas(null)}
          onListo={(a) => llevadaDeMas(a, deMas.codigo)}
        />
      )}

      <Terminar
        key={terminar || 'cerrado'}
        abierto={!!terminar}
        seguir={terminar === 'seguir'}
        transferido={transferido}
        armado={{ ...armado, pedido }}
        escaneos={escaneos}
        faltantes={faltantes}
        setEscaneos={setEscaneos}
        setFaltantes={setFaltantes}
        onCerrar={() => {
          setTerminar(false)
          setTimeout(() => inputRef.current?.focus(), 0)
        }}
        onTanda={(t, nueva) => {
          setTransferido(transferidoDe(t))
          setTerminar(false)
          if (nueva) toast.ok(`${t.tandas?.at(-1)?.unidades ?? ''} ${art.plural} transferidas al ${destino(armado.sentido)}${t.transfer_id ? ` · Transferencia ${t.transfer_id}` : ''}`)
          else toast.ok(`Ya estaba transferido${t.transfer_id ? ` · Transferencia ${t.transfer_id}` : ''}`)
          setTimeout(() => inputRef.current?.focus(), 0)
        }}
        onTransferido={() => {
          try {
            localStorage.removeItem(claveLocal(armado.id))
          } catch {
            /* nada */
          }
          onTerminado(true)
        }}
        onSinConfirmar={() => onTerminado(false)}
      />
    </div>
  )
}

/** La prenda del pedido con la forma que piden las etiquetas. */
const varDeLinea = (l: LineaPedido): VarianteEti => ({ id: l.vid, pid: l.pid, name: l.name, size: l.size, sku: l.sku, barcode: l.barcode, stock: 0 })

function UltimaLectura({ l, et, art, bolsa }: { l: Extract<Lectura, { tipo: 'suma' }> | null; et: EtiquetasArmado | null; art: { singular: string }; bolsa: { va: ReturnType<typeof bolsaDeLectura> } | null }) {
  if (!l)
    return (
      <div style={{ marginTop: space[3], padding: space[4], border: `1px solid ${color.line}`, borderRadius: 'var(--mo-r-xl)', textAlign: 'center', color: color.mut, fontSize: font.md }}>
        Escaneá la primera {art.singular}.
      </div>
    )
  const ok = l.faltan === 0
  // «Para exhibir» en amarillo; «con alarma, sin precio» en índigo, para no confundirlas (Darío, 12-oct-2026).
  // «Pedido» en verde y grande: no es un detalle de la prenda, cambia adónde va (1-nov-2026).
  const borde = l.pedido ? color.successInk : l.exhibir ? color.warningInk : l.soloAlarma ? color.brand : ok ? color.successBorder : color.line
  const fondo = l.pedido ? color.successBg : l.exhibir ? 'var(--mo-warning-bg, #FEF3C7)' : l.soloAlarma ? color.brandBg : 'transparent'
  return (
    <div
      role="status"
      style={{
        marginTop: space[3],
        padding: space[4],
        borderRadius: 'var(--mo-r-xl)',
        textAlign: 'center',
        border: `2px solid ${borde}`,
        background: fondo,
      }}
    >
      {bolsa && (
        // Devolución (Darío, 15-oct-2026): lo que va en bolsa, a la bolsa de SU producto; el resto suelto.
        <div style={{ fontSize: 30, fontWeight: 800, color: bolsa.va ? color.brand : color.ink2, marginBottom: space[2] }}>
          {bolsa.va ? `${bolsa.va.nueva ? 'Bolsa nueva' : 'A la bolsa'} ${bolsa.va.bolsa}` : 'Suelta al carro'}
        </div>
      )}
      {l.pedido && <div style={{ fontSize: 30, fontWeight: 800, color: color.successInk, marginBottom: space[2] }}>Pedido: a la bolsa</div>}
      {l.soloAlarma && <div style={{ fontSize: font.lg, fontWeight: 800, color: color.brand, marginBottom: space[2] }}>Con alarma · sin etiqueta de precio</div>}
      {l.exhibir && <div style={{ fontSize: font.lg, fontWeight: 800, color: color.warningInk, marginBottom: space[2] }}>Para exhibir: alarma y etiquetas</div>}
      {l.exhibir && et && (
        <div style={{ marginBottom: space[2] }}>
          <BotonEtiquetasExhibir v={varDeLinea(l.linea)} et={et} />
        </div>
      )}
      <div style={{ fontSize: 22, fontWeight: 700, color: color.ink }}>
        {l.linea.name} {talle(l.linea.size) && <span style={{ fontWeight: 400 }}>· {talle(l.linea.size)}</span>}
      </div>
      <div style={{ fontSize: font.lg, marginTop: space[1], color: ok ? color.success : color.ink2 }}>
        {ok ? `✓ Completa (${l.linea.cant})` : `${l.n} / ${l.linea.cant}`}
      </div>
    </div>
  )
}

/** El grupo del renglón, con el mismo orden y los mismos títulos que la lista. Sólo la reposición los tiene. */
function tituloGrupo(l: LineaPedido): string {
  const clave = grupoDe(l.exhibir && l.cant > (l.paraPedido || 0), l.paraPedido || 0)
  return GRUPOS_REPOSICION.find((g) => g.clave === clave)!.titulo
}

function TablaRenglones({ lineas, escaneos, faltantes, transferido, onSacar, onCaja, onSumar, et }: { lineas: LineaPedido[]; escaneos: Record<string, number>; faltantes: Record<string, MotivoFaltante>; transferido: Record<string, number>; onSacar: (l: LineaPedido) => void; onCaja: (l: LineaPedido) => void; onSumar?: (l: LineaPedido) => void; et: EtiquetasArmado | null }) {
  return (
    <TableWrap>
      <THead>
        <Tr>
          <Th width={130}>SKU</Th>
          <Th>Producto</Th>
          <Th width={110}>Variante</Th>
          <Th align="center" width={80}>Pedido</Th>
          <Th align="center" width={90}>Escaneado</Th>
          <Th />
        </Tr>
      </THead>
      <TBody>
        {lineas.map((l, i) => {
          const n = escaneos[l.vid] || 0
          const grupo = tituloGrupo(l)
          const hayGrupos = new Set(lineas.map(tituloGrupo)).size > 1
          return (
            <Fragment key={l.vid}>
            {hayGrupos && (i === 0 || tituloGrupo(lineas[i - 1]) !== grupo) && (
              <Tr>
                <Td colSpan={6} style={{ background: color.ink, color: 'var(--mo-bg, #fff)', fontWeight: 800 }}>{grupo}</Td>
              </Tr>
            )}
            <Tr>
              <Td style={{ fontSize: font.sm, color: color.mut }}>{l.sku || '—'}</Td>
              <Td wrap>
                {l.name}
                {(l.paraPedido || 0) > 0 && (
                  <span style={{ marginLeft: 6 }} title="Las primeras que se escanean van a la bolsa de pedidos">
                    <Badge tone="success">{l.paraPedido} para pedido</Badge>
                  </span>
                )}
                {l.exhibir && l.cant > (l.paraPedido || 0) && (
                  <span style={{ marginLeft: 6 }}>
                    <Badge tone="warning">para exhibir</Badge>
                  </span>
                )}
                {l.soloAlarma && l.cant > (l.paraPedido || 0) && (
                  <span style={{ marginLeft: 6 }} title="Todas con alarma, ninguna con etiqueta de precio">
                    <Badge tone="brand">con alarma, sin precio</Badge>
                  </span>
                )}
                {l.exhibir && l.cant > (l.paraPedido || 0) && et && (
                  <span style={{ marginLeft: 6 }}>
                    <BotonEtiquetasExhibir v={varDeLinea(l)} et={et} size="sm" />
                  </span>
                )}
                {l.bolsa && (
                  <span style={{ marginLeft: 6 }} title="Va en la bolsa de su producto">
                    <Badge tone="brand">en bolsa</Badge>
                  </span>
                )}
                {faltantes[l.vid] === 'no-estaba' && (
                  <span style={{ marginLeft: 6 }}>
                    <Badge tone="danger">no encontrada</Badge>
                  </span>
                )}
              </Td>
              <Td>{talle(l.size) || '—'}</Td>
              <Td align="center">{l.cant}</Td>
              <Td align="center" style={{ fontWeight: 700, color: n >= l.cant ? color.success : n > 0 ? color.ink : color.mut2 }}>
                {n}
              </Td>
              <Td align="right" style={{ whiteSpace: 'nowrap' }}>
                {l.caja && n < l.cant && (
                  <Button size="sm" variant="outline" onMouseDown={(e) => e.preventDefault()} onClick={() => onCaja(l)} title="La caja cerrada no tiene etiqueta: suma la caja entera" aria-label={`Sumar una caja cerrada de «${l.name}»`}>
                    Caja cerrada (+{Math.min(l.caja, l.cant - n)})
                  </Button>
                )}
                {onSumar && n < l.cant && (
                  <Button size="sm" variant="outline" onMouseDown={(e) => e.preventDefault()} onClick={() => onSumar(l)} title="Para una funda sin código de barras: la suma e imprime su etiqueta" aria-label={`Sumar una de «${l.name}» sin escanear`}>
                    +1 sin código
                  </Button>
                )}
                {n > (transferido[l.vid] || 0) && (
                  <Button size="sm" variant="ghost" onMouseDown={(e) => e.preventDefault()} onClick={() => onSacar(l)} title="Restar una (escaneo por error)" aria-label={`Restar una de «${l.name}»`}>
                    −1
                  </Button>
                )}
              </Td>
            </Tr>
            </Fragment>
          )
        })}
      </TBody>
    </TableWrap>
  )
}

/** BDI: el modelo con el que se trabaja, con lo escaneado de cada uno, y si imprime al escanear. */
function SelectorModelo({ modelos, modelo, onElegir, imprimir, setImprimir }: {
  modelos: { nombre: string; pedidas: number; escaneadas: number }[]
  modelo: string | null
  onElegir: (m: string) => void
  imprimir: boolean
  setImprimir: (v: boolean) => void
}) {
  return (
    <div style={{ marginBottom: space[3] }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: space[3], flexWrap: 'wrap', marginBottom: space[2] }}>
        <b style={{ fontSize: font.md, color: color.ink }}>Modelo</b>
        <label style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, fontSize: font.sm, color: color.ink2, cursor: 'pointer' }}>
          <input type="checkbox" checked={imprimir} onChange={(e) => setImprimir(e.target.checked)} style={{ accentColor: 'var(--mo-brand-solid)', width: 16, height: 16 }} />
          Imprimir la etiqueta al escanear
        </label>
      </div>
      <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap' }}>
        {modelos.map((m) => {
          const elegido = m.nombre === modelo
          const listo = m.escaneadas >= m.pedidas
          return (
            <Button key={m.nombre} size="sm" variant={elegido ? 'solid' : 'outline'} tone={elegido ? 'brand' : 'neutral'} onMouseDown={(e) => e.preventDefault()} onClick={() => onElegir(m.nombre)}>
              {m.nombre} · {listo ? '✓' : `${m.escaneadas}/${m.pedidas}`}
            </Button>
          )
        })}
      </div>
      {imprimir && (
        <div style={{ fontSize: font.sm, color: color.mut, marginTop: space[2] }}>
          Cada funda abre la ventana de impresión: la primera vez, elegí la Zebra. Después, Enter.
        </div>
      )}
    </div>
  )
}

/**
 * Llevar igual lo que sobra o no estaba pedido: la encargada elige su usuario y pone su PIN (Bruno 30-nov). El PIN lo verifica el
 * servidor, que suma el renglón y deja quién autorizó.
 */
function ModalDeMas({ armado, nombre, prenda, onCerrar, onListo }: { armado: Armado; nombre: string; prenda: Prenda; onCerrar: () => void; onListo: (a: Armado) => void }) {
  const marca = storeDeLinea(armado.linea)
  const [personas, setPersonas] = useState<{ usuario: string; nombre: string }[] | null>(null)
  const [persona, setPersona] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [trabajando, setTrabajando] = useState(false)
  useEffect(() => {
    let vivo = true
    leerEncargadas(marca).then((r) => vivo && setPersonas(r.encargadas ?? [])).catch(() => vivo && setPersonas([]))
    return () => { vivo = false }
  }, [marca])
  const falta = !persona.trim() || pin.length !== 4
  const autorizar = async () => {
    if (falta || trabajando) return
    setTrabajando(true)
    setError(null)
    try {
      const r = await sumarDeMasArmado(armado.linea, armado.id, prenda, persona.trim(), pin)
      onListo(r.armado)
    } catch (e) {
      setError((e as Error).message)
      setPin('')
    } finally {
      setTrabajando(false)
    }
  }
  return (
    <Modal abierto onCerrar={onCerrar} titulo="Llevar igual" cerrarConFondo={false}
      pie={
        <>
          <Button variant="outline" onClick={onCerrar}>Cancelar</Button>
          <Button variant="solid" tone="brand" disabled={falta} loading={trabajando} onClick={() => void autorizar()}>Autorizar</Button>
        </>
      }>
      <form onSubmit={(ev) => { ev.preventDefault(); void autorizar() }} style={{ display: 'grid', gap: space[3] }}>
        <div style={{ fontSize: font.lg, fontWeight: 600 }}>{nombre}</div>
        <span style={{ color: color.mut }}>Se suma 1 a la reposición de hoy. Lo autoriza la encargada con su PIN.</span>
        <Field label="Encargada">
          {personas && personas.length > 0
            ? <Select value={persona} onChange={(ev) => setPersona(ev.target.value)}><option value="">Elegir…</option>{personas.map((p) => <option key={p.usuario} value={p.usuario}>{p.nombre}</option>)}</Select>
            : <Input value={persona} onChange={(ev) => setPersona(ev.target.value)} placeholder="Su usuario del monitor" autoComplete="off" />}
        </Field>
        <Field label="PIN de 4 dígitos">
          <Input type="password" inputMode="numeric" maxLength={4} value={pin} onChange={(ev) => setPin(ev.target.value.replace(/\D/g, '').slice(0, 4))} autoComplete="off" autoFocus style={{ letterSpacing: '0.4em', width: 120 }} />
        </Field>
        {error && <Notice tone="danger">{error}</Notice>}
      </form>
    </Modal>
  )
}

function CartelFreno({ cartel, extra, onSeguir, onLlevarIgual }: { cartel: Cartel; extra: number; onSeguir: () => void; onLlevarIgual?: () => void }) {
  return (
    <div
      role="alertdialog"
      aria-label={cartel.titulo}
      onMouseDown={(e) => e.preventDefault()}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, background: color.danger, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: space[4] }}
    >
      <div style={{ maxWidth: 600, textAlign: 'center' }}>
        <div style={{ fontSize: 56, lineHeight: 1 }}>✋</div>
        <div style={{ fontSize: 32, fontWeight: 800, marginTop: space[3] }}>{cartel.titulo}</div>
        {cartel.nombre && <div style={{ fontSize: font.md, marginTop: space[2], opacity: 0.85 }}>{cartel.nombre}</div>}
        <div style={{ fontSize: font.lg, marginTop: space[3] }}>{cartel.texto}</div>
        {extra > 0 && (
          <div style={{ fontSize: font.md, marginTop: space[3], padding: space[3], background: 'rgba(0,0,0,.2)', borderRadius: 'var(--mo-r-xl)' }}>
            {extra === 1 ? '1 lectura' : `${extra} lecturas`} con este aviso abierto: no {extra === 1 ? 'se contó' : 'se contaron'}. Volvé a escanear.
          </div>
        )}
        <div style={{ marginTop: space[5] }}>
          <Button variant="solid" tone="neutral" size="lg" onMouseDown={(e) => e.preventDefault()} onClick={onSeguir}>
            Continuar
          </Button>
          {onLlevarIgual && (
            <Button variant="outline" tone="neutral" size="lg" onMouseDown={(e) => e.preventDefault()} onClick={onLlevarIgual} style={{ marginLeft: space[3], background: 'rgba(255,255,255,.15)', color: '#fff' }}>
              Llevar igual (PIN)
            </Button>
          )}
          <div style={{ fontSize: font.sm, marginTop: space[2], opacity: 0.85 }}>o apretá Esc o la barra espaciadora</div>
        </div>
      </div>
    </div>
  )
}

/**
 * Cerrar: por cada renglón incompleto se pregunta «¿no estaba, o lo dejás para después?», y recién
 * con todo contestado se transfiere. Si GN rechaza renglones (no movió nada), se muestran y se
 * pueden sacar para transferir el resto.
 */
function Terminar({ abierto, seguir, transferido, armado, escaneos, faltantes, setEscaneos, setFaltantes, onCerrar, onTanda, onTransferido, onSinConfirmar }: {
  abierto: boolean
  /** «Transferir y continuar»: no pregunta por lo que falta y el armado sigue abierto. */
  seguir: boolean
  transferido: Record<string, number>
  armado: Armado
  escaneos: Record<string, number>
  faltantes: Record<string, MotivoFaltante>
  setEscaneos: React.Dispatch<React.SetStateAction<Record<string, number>>>
  setFaltantes: React.Dispatch<React.SetStateAction<Record<string, MotivoFaltante>>>
  onCerrar: () => void
  /** `nueva` = false: no salió nada nuevo (la tanda ya estaba hecha y su respuesta se había perdido). */
  onTanda: (t: NonNullable<Armado['transfer']>, nueva: boolean) => void
  onTransferido: () => void
  /** Quedó sin confirmar: se vuelve a la lista, que muestra qué buscar en GN. */
  onSinConfirmar: () => void
}) {
  const lugar = destino(armado.sentido)
  const art = articuloDe(armado.linea)
  const [enviando, setEnviando] = useState(false)
  const [rechazados, setRechazados] = useState<Rechazado[]>([])
  const [error, setError] = useState<string | null>(null)
  const [hecho, setHecho] = useState<{ transfer_id?: string | number | null; unidades?: number } | null>(null)
  // Quedó sin confirmar en GN: ⛔ no se puede reintentar desde acá, hay que verificar en GN.
  const [sinConfirmar, setSinConfirmar] = useState(false)
  const incompletas = seguir ? [] : armado.pedido.filter((l) => (escaneos[l.vid] || 0) < l.cant)
  const sinContestar = incompletas.filter((l) => !faltantes[l.vid])
  const r = resumenArmado(armado.pedido, escaneos)
  const porTransferir = r.escaneadas - Object.values(transferido).reduce((x, n) => x + n, 0)
  const porVid = useMemo(() => Object.fromEntries(armado.pedido.map((l) => [l.vid, l])), [armado.pedido])

  const transferir = async (esc = escaneos, fal = faltantes) => {
    setEnviando(true)
    setError(null)
    setRechazados([])
    try {
      const d = await transferirArmado(armado.linea, armado.id, esc, fal, seguir)
      if (seguir) onTanda(d.transfer, !!d.tanda)
      else setHecho(d.transfer)
    } catch (e) {
      if (e instanceof ErrorArmado && e.status === 422 && Array.isArray(e.datos.rechazados)) setRechazados(e.datos.rechazados as Rechazado[])
      // 🔴 Sin respuesta clara (internet, servidor cortado, «ya se cerró»): puede haber salido igual.
      // Antes de mostrar un error se mira cómo quedó el armado, para que nadie la repita a mano en
      // la app de GN creyendo que falló (revisión del 12-oct-2026).
      const incierto = e instanceof ErrorArmado && ![400, 422, 429].includes(e.status)
      if (!incierto || !(await verComoQuedo(e as Error))) setError((e as Error).message)
    } finally {
      setEnviando(false)
    }
  }

  /** Mira el armado en el servidor. `true` si ya se resolvió qué mostrar (hecho o sin confirmar). */
  const verComoQuedo = async (e: Error): Promise<boolean> => {
    let a: Armado | null
    try {
      a = await leerArmadoHoy(armado.linea, armado.sentido)
    } catch {
      setError(`${e.message} No se sabe si la transferencia salió: cuando vuelva la conexión, tocá de nuevo «Transferir» (no se repite: si ya salió, avisa).`)
      return true
    }
    if (!a || a.id !== armado.id) return false
    if (a.estado === 'transferido') {
      setHecho(a.transfer ?? {})
      return true
    }
    if (a.estado === 'revisar' || a.estado === 'transfiriendo') {
      setSinConfirmar(true)
      return true
    }
    // En curso: si una tanda de «Transferir y continuar» salió y su respuesta se perdió, ya figura.
    if (seguir && a.transfer && (a.transfer.unidades ?? 0) > Object.values(transferido).reduce((x, n) => x + n, 0)) {
      onTanda(a.transfer, true)
      return true
    }
    return false
  }

  if (sinConfirmar)
    return (
      <Modal abierto={abierto} onCerrar={onSinConfirmar} titulo="Transferencia sin confirmar" cerrarConFondo={false} pie={<Button variant="solid" tone="brand" onClick={onSinConfirmar}>Volver a la lista</Button>}>
        <p style={{ fontSize: font.md, margin: 0 }}>
          Gestión Nube no confirmó la transferencia: <b>puede haberse hecho</b>. No la hagas a mano en la app de Gestión Nube. En la lista figura qué buscar para verificarla.
        </p>
      </Modal>
    )

  const sacarRechazadas = () => {
    const esc = { ...escaneos }
    const fal = { ...faltantes }
    for (const x of rechazados) {
      delete esc[x.vid]
      fal[x.vid] = 'rechazada'
    }
    setEscaneos(esc)
    setFaltantes(fal)
    void transferir(esc, fal)
  }

  if (hecho)
    return (
      <Modal abierto={abierto} onCerrar={onTransferido} titulo="Transferencia realizada" cerrarConFondo={false} pie={<Button variant="solid" tone="brand" onClick={onTransferido}>Volver</Button>}>
        <p style={{ fontSize: font.md, margin: 0 }}>
          {hecho.unidades ?? r.escaneadas} {(hecho.unidades ?? r.escaneadas) === 1 ? `${art.singular} transferida` : `${art.plural} transferidas`} al {lugar}
          {hecho.transfer_id ? ` · Transferencia ${hecho.transfer_id}` : ''}.
        </p>
      </Modal>
    )

  return (
    <Modal
      abierto={abierto}
      onCerrar={enviando ? () => {} : onCerrar}
      titulo={seguir ? 'Transferir y continuar' : 'Finalizar armado'}
      ancho="ancho"
      cerrarConFondo={false}
      pie={
        <>
          <Button variant="ghost" onClick={onCerrar} disabled={enviando}>
            Volver al escaneo
          </Button>
          {rechazados.length > 0 ? (
            <Button variant="solid" tone="brand" onClick={sacarRechazadas} loading={enviando}>
              Excluirlas y transferir
            </Button>
          ) : (
            <Button variant="solid" tone="brand" onClick={() => void transferir()} loading={enviando} disabled={sinContestar.length > 0 || (porTransferir <= 0 && (seguir || r.escaneadas === 0))}>
              {porTransferir > 0 ? `Transferir ${porTransferir} ${porTransferir === 1 ? art.singular : art.plural}` : 'Cerrar armado'}
            </Button>
          )}
        </>
      }
    >
      <p style={{ fontSize: font.md, marginTop: 0 }}>
        {seguir ? (
          <>
            Se transfieren al {lugar} las <b>{porTransferir}</b> escaneadas desde la última transferencia. La lista sigue abierta.
          </>
        ) : (
          <>
            <b>{r.escaneadas}</b> / {r.pedidas} {art.plural} escaneadas. Se transfieren al {lugar} solo las escaneadas
            {r.escaneadas > porTransferir ? ` (${r.escaneadas - porTransferir} ya transferidas)` : ''}.
          </>
        )}
      </p>

      {incompletas.length > 0 && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: space[2], flexWrap: 'wrap', margin: `${space[3]}px 0` }}>
            <span style={{ fontSize: font.md, fontWeight: 600, flex: '1 1 200px' }}>Sin escanear</span>
            {incompletas.length > 1 && (
              <>
                <span style={{ fontSize: font.sm, color: color.mut }}>Todas:</span>
                <Button size="sm" variant="ghost" onClick={() => setFaltantes((f) => ({ ...f, ...Object.fromEntries(incompletas.map((l) => [l.vid, 'no-estaba' as const])) }))}>
                  No encontradas
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setFaltantes((f) => ({ ...f, ...Object.fromEntries(incompletas.map((l) => [l.vid, 'despues' as const])) }))}>
                  Pendientes
                </Button>
              </>
            )}
          </div>
          {incompletas.map((l) => {
            const n = escaneos[l.vid] || 0
            const m = faltantes[l.vid]
            const elegir = (v: MotivoFaltante) => setFaltantes((f) => ({ ...f, [l.vid]: v }))
            return (
              <div key={l.vid} style={{ display: 'flex', alignItems: 'center', gap: space[2], flexWrap: 'wrap', padding: `${space[2]}px 0`, borderBottom: `1px solid ${color.bg2}` }}>
                <span style={{ flex: '1 1 240px', fontSize: font.md }}>
                  {l.name} {talle(l.size) && <span style={{ color: color.mut }}>· {talle(l.size)}</span>}
                  <span style={{ color: color.danger, marginLeft: 8 }}>{l.cant - n}</span>
                </span>
                <Button size="sm" variant={m === 'no-estaba' ? 'solid' : 'outline'} tone={m === 'no-estaba' ? 'danger' : 'neutral'} onClick={() => elegir('no-estaba')}>
                  No encontrada
                </Button>
                <Button size="sm" variant={m === 'despues' ? 'solid' : 'outline'} tone={m === 'despues' ? 'brand' : 'neutral'} onClick={() => elegir('despues')}>
                  Pendiente
                </Button>
              </div>
            )
          })}
          {sinContestar.length > 0 && (
            <p style={{ fontSize: font.sm, color: color.mut, marginTop: space[2] }}>Indicá qué pasó con {sinContestar.length === 1 ? 'la que queda' : `las ${sinContestar.length} que quedan`}.</p>
          )}
        </>
      )}

      {error && (
        <div style={{ marginTop: space[3] }}>
          <Notice tone="danger" icon="⚠">
            {error}
            {rechazados.length > 0 && (
              <ul style={{ margin: `${space[2]}px 0 0`, paddingLeft: 18 }}>
                {rechazados.map((x) => (
                  <li key={x.vid}>
                    <b>
                      {porVid[x.vid]?.name ?? x.vid} {talle(porVid[x.vid]?.size || '')}
                    </b>
                    : {motivoRechazo(x.reason)}
                  </li>
                ))}
              </ul>
            )}
            {rechazados.length > 0 && <div style={{ marginTop: space[2] }}>Separalas: hay una diferencia de stock.</div>}
          </Notice>
        </div>
      )}
    </Modal>
  )
}
