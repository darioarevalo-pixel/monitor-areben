'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSesion } from '@/components/SesionProvider'
import { HeaderAcciones } from '@/components/layout/acciones'
import { Button, Card, Field, Input, Notice, color, font, formatMoney, space, useConfirmar, useToast, weight } from '@/components/ui'
import { descargarXlsx } from '@/lib/excel'
import { candidatosPorCodigo, coincidencias, precioDeGondola } from '@/lib/exhib/core'
import { leerRecorrido, leerRecorridos, mandarCorreo } from '@/lib/exhib/cliente'
import { altasDesde, paraElCorreo } from '@/lib/exhib/correo'
import { useSoloOnline } from '@/lib/exhib/soloOnline'
import { nuevosDesde } from '@/lib/exhib/reporte'
import { agruparPorLugar, ANCHOS_EXPORT, balanceHecho, catsVisibles, compararConHistorial, filasExport, hallazgoDe, RAFAGA_MS, resumenRecorrido, separarEscaneoDelLugar, type Cobertura, type EscaneoLibre, type RecorridoLibre } from '@/lib/exhib/libre'
import { colgarEnLugar, paraColgar, resumenColgar, type Colgar } from '@/lib/exhib/colgar'
import type { StockLeidoEn } from './useEdadStock'
import { ParaColgar } from './ParaColgar'
import { ControlModulo, ControlRecorridoPanel } from './ControlModulo'
import { leerMapa, type MapaGuardado } from '@/lib/mapa-local/cliente'
import { prendasDelLocal, ubicar } from '@/lib/mapa-local/core'
import { controlDelRecorrido, controlDeModulo, moduloDelLugar, type ControlRecorrido } from '@/lib/mapa-local/control'
import type { MapaLocal } from '@/lib/mapa-local/tipos'
import { BalanceSector } from './BalanceSector'
import { ElegirEspacio, otraAltura } from './ElegirEspacio'
import { RelevamientoPanel } from './RelevamientoPanel'
import { FinMapa } from './FinMapa'
import { ConfirmarTicket } from './ConfirmarTicket'
import { diaDe, ReporteChequeo } from './ReporteChequeo'
import { ElegirVoz } from './ElegirVoz'
import { UbicacionFlotante } from './UbicacionFlotante'
import { percherosDelChequeo } from '@/lib/exhib/paradas'
import type { ExhibItem } from '@/lib/exhib/tipos'
import { useExhibLibre, type ResultadoLibre } from './useExhibLibre'
import { useActividad } from '@/components/mapa-local/useMapaLocalDatos'
import { avisoDe, nombrePropio } from '@/lib/exhib/aviso'
import { avisar, estadoSonido, prepararSonido, type EstadoSonido } from '@/lib/sonido'

/**
 * Chequeo de exhibición **libre**: se camina el local escaneando por LUGAR («perchero tops»), y
 * cada escaneo se guarda en la base con su lugar.
 *
 * 🔑 **Por qué no alcanzaba el modo por categoría.** Una misma categoría de Tienda Nube está
 * colgada en varios lugares del salón, y además engloba mal: el perchero de tops se compara contra
 * «TOPS Y BODIES», un bolsón de 291 que se come tops, bodies, blusas, camisas, corsets y
 * musculosas. Acá la unidad de trabajo es el mueble que uno tiene delante.
 *
 * 🔑 **Desde el 19-sep-2026 sí contesta UNA cosa: qué falta colgar** (`lib/exhib/colgar.ts`) —los
 * **hermanos** de las prendas que este recorrido tocó, que tienen stock y ⛔ no pasaron por el
 * lector—. Lo pidió Bruno mirando el reporte: *«son 3 colores, sólo se escanearon dos y me dice que
 * no pasa nada»*.
 * ⛔ **Lo que sigue sin hacer es decidir qué DEBERÍA estar colgado en cada perchero**: sobre un
 * mueble que nadie caminó ⛔ no se afirma nada. Ésa es la línea, y es lo que hace que a la lista se
 * le pueda creer.
 */

/**
 * `cierre` es la fase de después de guardar: la caminata terminó y lo que queda por contestar es
 * **qué hay que ir a colgar**. Va como fase propia y ⛔ no como un cartel en «Configurar» porque
 * `cerrar` limpia el borrador del teléfono: si la lista no se congela acá, se la lleva el guardado.
 */
type Fase = 'config' | 'scan' | 'cierre' | 'ver'

/**
 * Cuántos escaneos se dibujan mientras se camina.
 *
 * 🔑 **25 es lo que entra en una pantalla de teléfono con margen**, y alcanza de sobra para lo
 * único que se mira de esta lista con el lector en la mano: **que la última prenda enganchó**.
 */
const TOPE_FILAS = 25

/** Todo en hora de Buenos Aires: el reloj del teléfono es el del local, y el servidor guarda UTC. */
const EN_AR = { timeZone: 'America/Argentina/Buenos_Aires' } as const

const fechaHora = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('es-AR', { ...EN_AR, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'

const fechaDe = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('es-AR', { ...EN_AR, weekday: 'long', day: '2-digit', month: '2-digit' }) : '—'

const hora = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('es-AR', { ...EN_AR, hour: '2-digit', minute: '2-digit' }) : '—'

export function ExhibLibre({ items, buscables, enCero, deStunned, cargando, errorMsg, selector, stockLeidoEn, onTraerStock, trayendo }: { items: ExhibItem[]; buscables: ExhibItem[]; enCero: number; deStunned: number; cargando: boolean; errorMsg: string | null; selector: React.ReactNode; stockLeidoEn: StockLeidoEn; onTraerStock: () => Promise<void>; trayendo: boolean }) {
  const { marca } = useSesion()
  const { confirmar } = useConfirmar()
  const toast = useToast()
  // 🔑 El lector engancha contra TODO el Local —`buscables`—, ⛔ no contra lo que tiene stock: una
  // prenda colgada que el sistema tiene en cero es un hallazgo, y antes caía en «no cruzó».
  const lib = useExhibLibre(marca, buscables)

  const [fase, setFase] = useState<Fase>('config')
  /** Lo que el teléfono pudo hacer con el sonido, para poder DECIRLO. Ver `lib/sonido.ts`. */
  const [audio, setAudio] = useState<EstadoSonido | null>(null)
  const [fb, setFb] = useState<ResultadoLibre | null>(null)
  /** Ver la lista entera del lugar: se pide a mano, ⛔ no se dibuja sola mientras se escanea. */
  const [verTodosLosEscaneos, setVerTodosLosEscaneos] = useState(false)
  const [previos, setPrevios] = useState<RecorridoLibre[] | null>(null)
  const [viendo, setViendo] = useState<{ recorrido: RecorridoLibre; escaneos: EscaneoLibre[] } | null>(null)
  /** Lo que quedó sin colgar del mueble que se acaba de dejar, y lo del recorrido entero al cerrar. */
  const [cierreLugar, setCierreLugar] = useState<{ lugar: string; lista: Colgar[] } | null>(null)
  const [cierreFinal, setCierreFinal] = useState<Colgar[]>([])
  /** El control del Mapa del local de todos los módulos caminados, congelado al cerrar. */
  const [cierreMapa, setCierreMapa] = useState<ControlRecorrido | null>(null)
  /**
   * «Chequeo + mapa» (5-oct-2026): el mismo recorrido, eligiendo el espacio con botones, y al
   * finalizar el relevamiento en vez de «Para colgar». Se elige antes de iniciar; el recorrido en
   * curso lo recuerda solo (`lib.conMapa`, va en el borrador del teléfono).
   */
  /**
   * 🔑 **El chequeo de siempre es CON MAPA** (Darío, 12-oct-2026: «para que agarre costumbre de
   * usarlo siempre»): la empleada ⛔ elige; el sin mapa queda para quien edita el mapa.
   */
  const [conMapa, setConMapa] = useState(marca === 'zattia')
  /** Lo apagado en Reposición de Zattia = solo online: al escanearlo, la voz dice «al depósito» (8-dic-2026). */
  const soloOnline = useSoloOnline(marca)
  /** Los escaneos del recorrido «+ mapa» recién cerrado, congelados para el relevamiento. */
  const [cierreRelev, setCierreRelev] = useState<EscaneoLibre[] | null>(null)
  /**
   * 🔑 **Quien escanea termina con un «listo» y nada más** (Bruno, 5-oct-2026): *«me preocupa que no
   * le aparezca nada, y que diga ya terminé, ¿tengo que apretar algo más?»*. La hora en que cerró y
   * cuánto quedó guardado. El relevamiento, el «falta exhibir» y guardar el mapa son de quien edita el
   * Mapa del local (Bruno o Darío), y se abren con un botón o desde la lista.
   */
  const [terminado, setTerminado] = useState<{ hora: string; escaneos: number; lugares: number } | null>(null)

  /**
   * 🔴 **¿Lo que se oyó es lo que quedó guardado?** (26-sep-2026, Bruno: *«si a ella le dice 198
   * quiero que haya 198»*). Se lee el historial del servidor DESPUÉS de cerrar y se compara con lo
   * que contó el teléfono. `null` = todavía ⛔ se sabe; `'sin-leer'` = ⛔ hubo señal para leerlo.
   */
  const [verificacion, setVerificacion] = useState<ReturnType<typeof compararConHistorial> | 'sin-leer' | null>(null)
  const [verColgarAca, setVerColgarAca] = useState(false)
  const scanRef = useRef<HTMLInputElement>(null)
  const lugarRef = useRef<HTMLInputElement>(null)
  /** Lo que entró de golpe en el campo del lugar: ver `separarEscaneoDelLugar`. */
  const rafagaRef = useRef<{ texto: string; ultima: number }>({ texto: '', ultima: 0 })

  const cargarPrevios = useCallback(() => {
    void leerRecorridos(marca)
      .then(setPrevios)
      // La lista de anteriores es un extra: si falla, el recorrido de hoy arranca igual. Se
      // distingue «no pude preguntar» (null) de «no hay ninguno» ([]), que es lo que dibuja abajo.
      .catch(() => setPrevios(null))
  }, [marca])

  useEffect(cargarPrevios, [cargarPrevios])

  /** Lo que contestó el servidor al guardar algo de la cobertura (la foto del ticket), sin releer la lista. */
  const ponerCobertura = useCallback((id: string, c: Cobertura) => {
    setPrevios((prev) => prev && prev.map((r) => (r.id === id ? { ...r, cobertura: c } : r)))
  }, [])
  /** Los recorridos cerrados del último día con chequeo, del primero al último: ahí va la foto del ticket. */
  const ultimoChequeo = useMemo(() => {
    const cerrados = (previos ?? []).filter((r) => r.estado === 'cerrado' && (r.escaneos ?? 0) > 0)
    const ultimo = cerrados.map((r) => diaDe(r.creado_en)).sort().at(-1)
    return cerrados.filter((r) => diaDe(r.creado_en) === ultimo).sort((a, b) => a.creado_en.localeCompare(b.creado_en))
  }, [previos])

  /**
   * El Mapa del local **guardado** (F4). 🔑 Sólo el guardado: el armado inicial es un borrador y ⛔ no
   * es lo que está colgado. Sin mapa —o sin poder leerlo— el recorrido anda igual que antes.
   */
  const [mapaGuardado, setMapaGuardado] = useState<MapaGuardado | null>(null)
  const mapaLocal: MapaLocal | null = mapaGuardado?.mapa ?? null
  useEffect(() => {
    if (marca !== 'zattia') return
    let vivo = true
    void leerMapa()
      .then((m) => vivo && setMapaGuardado(m))
      .catch(() => {})
    return () => {
      vivo = false
    }
  }, [marca])
  // Cómodo, como abre la pantalla del mapa: es la misma ubicación que imprime la hoja del módulo.
  // Con el mismo tramo y el mismo día que el Mapa del local (`useActividad`): si no, el control ordenaría
  // distinto que la hoja del módulo.
  const { hoy, actividad } = useActividad()
  const ubicacionMapa = useMemo(() => (mapaLocal ? ubicar(prendasDelLocal(items, 'zattia', actividad), mapaLocal, 'comodo', hoy) : null), [mapaLocal, items, actividad, hoy])

  function foco(ref: React.RefObject<HTMLInputElement | null>) {
    setTimeout(() => ref.current?.focus(), 150)
  }

  function iniciar() {
    // ⚠️ El audio del navegador arranca bloqueado hasta que la persona toca algo de verdad, y el
    // Enter del lector ⛔ no siempre alcanza: sin este enganche, el primer escaneo ⛔ no suena.
    // 🔑 **Y el «listo» ⛔ no es un adorno**: hablar DENTRO del toque es lo que destraba la voz en
    // iPhone, y de paso es la prueba de que el teléfono ⛔ no está en silencio — que es la forma más
    // fácil de caminar el local entero sin oír nada y no enterarse.
    prepararSonido()
    avisar('ok', 'listo')
    lib.iniciar(conMapa)
    setFb(null)
    setFase('scan')
    foco(lugarRef)
  }

  /**
   * 🔑 **Todo lo que contesta el escaneo pasa por acá, y por eso el sonido ⛔ no se puede olvidar en
   * una rama.** Quien camina el local ⛔ no mira el teléfono: un final que ⛔ no suena es un final
   * que ⛔ no existe. Ver `lib/exhib/aviso.ts`, que decide qué pitido le toca a cada uno.
   */
  /**
   * **Escuchar los cinco avisos antes de salir a caminar.**
   *
   * 🔑 Todo esto sirve sólo si la persona los **reconoce de oído**: leer en la pantalla que «el
   * grave es no figura» ⛔ no sirve de nada parado en el salón con el lector en la mano. Y es
   * además el único momento en que se comprueba que el teléfono **no está en silencio**, que es la
   * forma más fácil de que el recorrido entero pase mudo sin que nadie se entere.
   *
   * ⚠️ Van espaciados ~2,2 s (un nombre es más largo que un número): encimados ⛔ no se distinguen, que es justo lo que se viene a probar.
   */
  function escucharAvisos() {
    prepararSonido()
    // ⚠️ Se pregunta DESPUÉS de un respiro: reanudar el audio es asíncrono, y preguntando en el
    // mismo suspiro diría «bloqueado» sobre un teléfono que está por sonar perfecto.
    window.setTimeout(() => setAudio(estadoSonido()), 400)
    // ⚠️ Son los tres que hay que reconocer de oído: el nombre, la repetida y la que ⛔ leyó.
    const demo: Array<{ tipo: string; nombre?: string; repetida?: boolean }> = [
      { tipo: 'ok', nombre: nombrePropio('BLUSA MILANO') },
      { tipo: 'ok', nombre: nombrePropio('BLUSA MILANO'), repetida: true },
      { tipo: 'no-cruzo' },
    ]
    demo.forEach((d, i) => {
      window.setTimeout(() => {
        const a = avisoDe(d)
        avisar(a.aviso, a.voz)
        // Un nombre tarda más que un número: con 1,2 s el siguiente lo cortaba.
      }, i * 2200)
    })
  }

  function sonando(r: ResultadoLibre): ResultadoLibre {
    // ⚠️ `avance` y `parecidos` viajan adentro del resultado y ⛔ no se calculan acá: el primero sale
    // de la ref de la cola —la única que ya tiene el escaneo recién hecho— y el segundo decide entre
    // «no figura» y «pasala de nuevo».
    // 🗣️ Dice la prenda en vez del número (Darío, 11-oct-2026), y desde el 17-oct sólo su nombre
    // propio («ivory»). `it` puede faltar en un repetido que ⛔ cruzó: ahí sale del escaneo guardado.
    const it = 'it' in r ? r.it : null
    const nombre = it ? nombrePropio(it.name) : 'e' in r && r.e.product_name ? nombrePropio(r.e.product_name) : ''
    const a = avisoDe({ ...r, nombre })
    // 🔑 Solo online colgado: se escanea igual, pero la voz avisa que esa prenda va al depósito.
    const pid = it ? String(it.productId) : 'e' in r && r.e.product_id ? String(r.e.product_id) : ''
    const alDeposito = a.aviso === 'ok' && pid && soloOnline.has(pid)
    avisar(a.aviso, alDeposito ? `${a.voz}, al depósito` : a.voz)
    return r
  }

  // ⚠️ `lugar` viene por parámetro cuando se acaba de corregir: el estado todavía ⛔ se re-dibujó.
  function marcar(code: string, lugar: string = lib.lugar) {
    const c = code.trim()
    if (!c) return
    if (!lugar.trim()) {
      toast.aviso('Escribí primero en qué lugar estás parado.')
      foco(lugarRef)
      return
    }
    /*
     * 🔑 **El cierre del mueble se dispara con el PRIMER escaneo del siguiente, ⛔ no al tipear el
     * lugar.** El campo «Lugar» cambia letra por letra mientras se escribe —ahí el lugar todavía no
     * es nada—, y el momento en que de verdad se dejó un mueble es cuando ya se está escaneando en
     * otro. Es también cuando la persona todavía puede volver tres pasos.
     */
    const previo = lib.escaneos.at(-1)?.lugar
    setFb(sonando(lib.escanear(c, lugar)))
    // Al escanear se vuelve a la vista corta: si quedó abierta la lista entera de un mueble, cada
    // lectura siguiente pagaría el dibujo completo otra vez.
    setVerTodosLosEscaneos(false)
    // ⛔ En «+ mapa» no se dice qué falta mientras se camina: se ve al finalizar (Bruno, 5-oct-2026).
    if (previo && previo !== lugar.trim() && !lib.conMapa) {
      const quedo = colgarEnLugar(paraColgar(lib.escaneos, items), previo)
      setCierreLugar(quedo.length ? { lugar: previo, lista: quedo } : null)
      setVerColgarAca(false)
    }
  }

  async function terminar() {
    // La lista se calcula ANTES de cerrar: `cerrar` limpia el borrador del teléfono y con él se
    // irían los escaneos de los que sale.
    const quedan = paraColgar(lib.escaneos, items)
    // ⚠️ Los escaneos se congelan por lo mismo que la lista: `cerrar` limpia el borrador del
    // teléfono, y el conteo sale justamente de ellos.
    const caminados = lib.escaneos
    const relevando = lib.conMapa
    // 🔑 En «+ mapa» ⛔ se compara contra el mapa guardado: está viejo, y por eso se releva.
    const mapaCaminado = !relevando && mapaLocal && ubicacionMapa ? controlDelRecorrido(mapaLocal, ubicacionMapa, caminados) : null
    const id = lib.recorridoId
    try {
      await lib.cerrar()
    } catch (e) {
      toast.error((e as Error).message)
      return
    }
    toast.ok('Recorrido guardado')
    // 📬 El correo a los dueños, apenas se cierra (Darío, 12-oct-2026: «que me reporten por correo»).
    // ⛔ Se espera ni se avisa acá: la empleada ya terminó, y si falla se reenvía desde el reporte.
    if (marca === 'zattia' && id && caminados.length) {
      const hoy = diaDe(new Date().toISOString())
      const nd = nuevosDesde(hoy, (previos ?? []).filter((r) => r.estado === 'cerrado').map((r) => ({ dia: diaDe(r.creado_en), escaneos: r.escaneos ?? 0 })))
      void altasDesde(marca, nd.desde)
        .then((nuevos) => mandarCorreo(marca, id, paraElCorreo(caminados, items, mapaLocal, nuevos, nd, soloOnline)))
        .catch((e: Error) => console.warn('[exhib] el correo del chequeo no salió:', e.message))
    }
    cargarPrevios()
    setCierreLugar(null)
    setCierreFinal(relevando ? [] : quedan)
    setCierreRelev(relevando && caminados.length ? caminados : null)
    const res = resumenRecorrido(caminados)
    setTerminado(relevando && caminados.length ? { hora: new Date().toISOString(), escaneos: res.escaneos, lugares: res.lugares } : null)

    // Sin ningún módulo caminado ⛔ hay nada que juntar: el recorrido fue por lugares que ⛔ son del mapa.
    setCierreMapa(mapaCaminado?.modulos.length ? mapaCaminado : null)
    setFase(quedan.length || caminados.length ? 'cierre' : 'config')
    setVerificacion(null)
    if (id && caminados.length) {
      leerRecorrido(marca, id)
        .then((r) => setVerificacion(compararConHistorial(caminados, r.escaneos)))
        .catch(() => setVerificacion('sin-leer'))
    }
  }

  async function eliminar() {
    const n = lib.escaneos.length
    const ok = await confirmar({
      titulo: '¿Eliminar este recorrido?',
      tono: 'danger',
      ok: 'Eliminar',
      mensaje: `Se van los ${n} ${n === 1 ? 'escaneo' : 'escaneos'} con sus lugares, acá y en el servidor. No se puede deshacer.`,
    })
    if (!ok) return
    try {
      await lib.eliminar()
    } catch (e) {
      // 🔑 «Ese recorrido no está» ⛔ no es una falla: pasa cuando nunca llegó a subir (sin señal),
      // y el borrador del teléfono ya se limpió igual. Cortar acá dejaba la pantalla trabada en el
      // recorrido, con un cartel rojo, sobre algo que sí se eliminó.
      const msg = (e as Error).message
      if (!/no está/i.test(msg)) toast.error('No se pudo eliminar: ' + msg)
    }
    setFase('config')
    cargarPrevios()
  }

  async function bajarExcel(escaneos: EscaneoLibre[], cuando: string) {
    if (!escaneos.length) {
      toast.aviso('Todavía no hay nada escaneado.')
      return
    }
    await descargarXlsx(filasExport(escaneos), {
      archivo: `chequeo-exhibicion-${marca}-${cuando.slice(0, 10)}.xlsx`,
      hoja: 'Exhibición',
      anchos: ANCHOS_EXPORT,
    })
  }

  function abrirPrevio(id: string) {
    void leerRecorrido(marca, id)
      .then((d) => {
        setViendo(d)
        setFase('ver')
      })
      .catch((e: Error) => toast.error('No se pudo abrir: ' + e.message))
  }

  const grupos = useMemo(() => agruparPorLugar(lib.escaneos), [lib.escaneos])
  const deEsteLugar = useMemo(() => grupos.find((g) => g.lugar === lib.lugar.trim())?.escaneos ?? [], [grupos, lib.lugar])
  /**
   * Lo que falta colgar **de este mueble**, en vivo.
   *
   * ⚠️ Va como **contador con un botón**, ⛔ no como una lista desplegada que se rearma a cada
   * escaneo: mientras se camina el perchero, cada color que todavía ⛔ no pasó por el lector figura
   * como faltante, así que desplegarla sería ruido puro justo cuando hay que mirar el lector. Se
   * abre cuando la persona quiere, y se corrige sola en cuanto el color aparece.
   */
  const colgarAca = useMemo(() => colgarEnLugar(paraColgar(lib.escaneos, items), lib.lugar), [lib.escaneos, items, lib.lugar])
  /** Si el lugar escrito es un módulo del mapa, lo que el mapa pone ahí contra lo que pasó por el lector. */
  const controlAca = useMemo(() => {
    if (lib.conMapa) return null
    const m = mapaLocal && moduloDelLugar(mapaLocal, lib.lugar)
    return m && ubicacionMapa ? controlDeModulo(mapaLocal, ubicacionMapa, m, lib.escaneos) : null
  }, [mapaLocal, ubicacionMapa, lib.escaneos, lib.lugar, lib.conMapa])
  // Los módulos del mapa se SUGIEREN, ⛔ no se imponen: el lugar sigue siendo texto libre.
  const sugerencias = useMemo(() => {
    const cods = [...(mapaLocal?.modulos ?? [])].sort((a, b) => a.orden - b.orden).map((m) => m.codigo)
    return [...lib.sugerencias, ...cods.filter((c) => !lib.sugerencias.includes(c))]
  }, [mapaLocal, lib.sugerencias])

  /** Los percheros del mapa guardado, en el orden del recorrido (sólo los nombres: ver `paradas.ts`). */
  const percheros = useMemo(() => percherosDelChequeo(mapaLocal), [mapaLocal])
  const usarFlotante = lib.conMapa && percheros.length > 0
  const setLugar = lib.setLugar
  const elegirLugar = useCallback(
    (l: string) => {
      setLugar(l)
      foco(scanRef)
    },
    [setLugar],
  )

  return (
    <>
      <HeaderAcciones>
        {fase === 'scan' && (
          <>
            <Button variant="ghost" tone="danger" onClick={() => void eliminar()}>Eliminar</Button>
            {/* ⛔ Sin «Excel» mientras se escanea (Darío, 12-oct-2026): a la empleada ⛔ le sirve, y la
                planilla de un recorrido se baja desde «Recorridos anteriores › Ver». */}
            <Button variant="solid" tone="brand" onClick={() => void terminar()} loading={lib.subiendo}>Finalizar</Button>
          </>
        )}
        {fase === 'ver' && viendo && (
          <>
            <Button variant="outline" onClick={() => { setViendo(null); setFase('config') }}>← Volver</Button>
            <Button variant="solid" tone="brand" onClick={() => void bajarExcel(viendo.escaneos, viendo.recorrido.creado_en)}>Descargar Excel</Button>
          </>
        )}
      </HeaderAcciones>

      {/* ── Configurar ── */}
      {fase === 'config' && (
        <Card>
          {selector}

          {errorMsg ? (
            <Notice tone="danger" icon="⚠" style={{ marginBottom: space[4] }}>Error cargando inventario: {errorMsg}</Notice>
          ) : cargando ? (
            <Notice tone="neutral" icon="⏳" style={{ marginBottom: space[4] }}>Cargando inventario…</Notice>
          ) : null}
          {/* ⛔ El recuadro de «N variantes con stock · N en cero · N de Stunned» se sacó el 12-oct-2026
              (Darío: «hay mucho texto»): a quien escanea ⛔ le sirve. Stunned y lo que está en cero se
              siguen pudiendo escanear igual. */}

          {/* 🔑 Para la empleada, de dónde viene: el último chequeo y si quedó completo (lo dice el
              asunto del correo que salió al cerrarlo). Los dueños lo ven entero en el reporte. */}
          {marca === 'zattia' && !mapaGuardado?.puede.editar && ultimoChequeo.length > 0 && (
            <div style={{ fontSize: font.sm, color: color.mut, marginBottom: space[3] }}>
              Último chequeo: {fechaDe(ultimoChequeo[0].creado_en)}
              {(() => {
                const asunto = ultimoChequeo.map((r) => r.cobertura?.correo?.asunto).find(Boolean) ?? ''
                const sin = asunto.match(/sin escanear ([^·]+)/)
                const pct = asunto.match(/exhibido (\d+) %/)
                return sin ? <b style={{ color: color.warning }}> · ⚠️ quedó sin escanear {sin[1].trim()}</b> : pct ? <> · exhibido el {pct[1]} %</> : null
              })()}
            </div>
          )}

          {/* 🔑 UN botón (Darío, 12-oct-2026): el chequeo es un solo recorrido, de corrido. */}
          {lib.recorridoId ? (
            <div style={{ marginBottom: space[4] }}>
              <Button size="lg" variant="solid" tone="brand" fullWidth onClick={() => { prepararSonido(); setFase('scan'); foco(scanRef) }}>
                Retomar el chequeo
              </Button>
              <div style={{ fontSize: font.sm, color: color.mut, marginTop: space[2] }}>
                Hay uno en curso con <b>{lib.escaneos.length}</b> {lib.escaneos.length === 1 ? 'escaneo' : 'escaneos'}
                {lib.sinSubir > 0 && <> · <b>{lib.sinSubir}</b> sin subir</>}.
              </div>
            </div>
          ) : (
            <div style={{ marginBottom: space[4] }}>
              <Button
                size="lg"
                variant="solid"
                tone="brand"
                fullWidth
                onClick={iniciar}
                disabled={cargando || !items.length}
                title={`${items.length} variantes con stock en el Local${enCero ? ` · ${enCero} en cero (también se pueden escanear)` : ''}${deStunned ? ` · ${deStunned} de Stunned (se registran pero no cuentan)` : ''}`}
              >
                Iniciar chequeo
              </Button>
            </div>
          )}

          {/* 🔑 La empleada imprime el ticket del último chequeo y, con él en la mano, escanea lo que
              exhibe y lo que retira (Darío, 17-oct-2026). Reemplaza a la foto del ticket tildado. */}
          {marca === 'zattia' && !mapaGuardado?.puede.editar && ultimoChequeo.length > 0 && previos && (
            <>
              <ReporteChequeo soloImprimir marca={marca} previos={previos} items={items} mapa={mapaLocal} stockLeidoEn={stockLeidoEn} onTraerStock={onTraerStock} trayendo={trayendo} onCobertura={ponerCobertura} />
              <ConfirmarTicket marca={marca} recorrido={ultimoChequeo[0]} buscables={buscables} onCobertura={ponerCobertura} />
            </>
          )}

          {/* 🔑 El reporte del chequeo: de quien edita el Mapa del local (el celular es para escanear). */}
          {marca === 'zattia' && mapaGuardado?.puede.editar && previos && (
            <ReporteChequeo marca={marca} previos={previos} items={items} mapa={mapaLocal} stockLeidoEn={stockLeidoEn} onTraerStock={onTraerStock} trayendo={trayendo} onCobertura={ponerCobertura} />
          )}

          {/* 🔑 El chequeo sin mapa queda como alternativa sólo para quien edita el mapa, chico. */}
          {marca === 'zattia' && !lib.recorridoId && mapaGuardado?.puede.editar && (
            <div style={{ fontSize: font.sm, color: color.mut, marginBottom: space[4] }}>
              <button type="button" onClick={() => setConMapa(!conMapa)} style={{ height: 'auto', background: 'none', border: 'none', padding: 0, color: color.brand, cursor: 'pointer', fontSize: font.sm, textDecoration: 'underline' }}>
                {conMapa ? 'Hacer el chequeo sin mapa (escribiendo el lugar)' : 'Volver al chequeo con mapa'}
              </button>
              {!conMapa && <> · El próximo chequeo se hace escribiendo el lugar en vez de elegirlo con botones.</>}
            </div>
          )}

          {/* 🔑 Los avisos se aprenden **antes** de caminar, ⛔ no en el primer perchero. */}
          <details style={{ marginBottom: space[4] }}>
            <summary style={{ cursor: 'pointer', fontSize: font.base, fontWeight: weight.semibold, color: color.ink, padding: `${space[2]}px 0` }}>🔊 Probar sonido y voz</summary>
          <Notice tone="neutral" icon="🔊" style={{ marginTop: space[2] }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: space[3], flexWrap: 'wrap' }}>
              {/* 🔑 Son dos cosas y se dicen en dos renglones: la persona que lo lee está por salir a
                  caminar el salón, ⛔ no estudiando la pantalla. */}
              <span>
                Mientras escaneás <b>no hace falta mirar el teléfono</b>. Son tres avisos:<br />
                • <b>Un pitido y el nombre de la prenda</b> («ivory») = la detectó. Si dice otra prenda, la etiqueta está cambiada.<br />
                • <b>Dos pitidos y «duplicado»</b> = esa variante ya se escaneó. Seguí: queda en el reporte.<br />
                • <b>Un pitido grave y «no leído»</b> = no la detectó: pasá la prenda de nuevo.
              </span>
              <Button size="sm" variant="outline" onClick={escucharAvisos}>Escuchar los avisos</Button>
            </div>
            <ElegirVoz />
            {/* 🔴 **«Se oye la voz pero no los pitidos» es un síntoma con nombre**, y pasó la primera
                noche: en iPhone el interruptor de silencio del costado apaga los pitidos y deja
                pasar la voz. Decirlo acá es la diferencia entre resolverlo en diez segundos y
                caminar el local entero a medias. */}
            {audio && (
              <div style={{ fontSize: font.sm, marginTop: space[2], color: audio === 'listo' ? color.mut : color.ink }}>
                {audio === 'listo' && <>Si escuchás la voz pero <b>no los pitidos</b>, es el <b>interruptor de silencio</b> del costado del teléfono: la voz lo ignora y los pitidos no.</>}
                {audio === 'bloqueado' && <>El teléfono todavía no deja sonar. Subí el volumen, sacalo de silencio y tocá de nuevo.</>}
                {audio === 'sin-audio' && <>Este navegador no puede hacer sonidos. La voz puede andar igual.</>}
              </div>
            )}
          </Notice>
          </details>

          <details>
            <summary style={{ cursor: 'pointer', fontSize: font.base, fontWeight: weight.semibold, color: color.ink, padding: `${space[2]}px 0` }}>Recorridos anteriores{previos?.length ? ` (${previos.length})` : ''}</summary>
          {previos === null ? (
            // 🔑 «No se pudo preguntar» ⛔ no es «no hay ninguno»: un cero acá se leería como que
            // nunca se hizo un recorrido, que es exactamente lo contrario de lo que pasa.
            <div style={{ color: color.mut, fontSize: font.sm, padding: '8px 0' }}>No se pudo leer la lista de recorridos.</div>
          ) : previos.length === 0 ? (
            <div style={{ color: color.mut, fontSize: font.sm, padding: '8px 0' }}>Todavía no hay ninguno guardado.</div>
          ) : (
            previos.map((r) => (
              <div key={r.id} style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between', padding: '8px 4px', borderBottom: `1px solid ${color.line}`, flexWrap: 'wrap' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: font.base, color: color.ink }}>
                    {fechaHora(r.creado_en)} · {r.persona || 'sin nombre'}
                  </div>
                  <div style={{ fontSize: font.xs, color: color.mut }}>
                    {r.escaneos ?? 0} {r.escaneos === 1 ? 'escaneo' : 'escaneos'} · {r.estado === 'cerrado' ? 'cerrado' : 'sin cerrar'}
                    {r.modo === 'mapa' && <> · <b>+ mapa</b></>}
                    {/* 🔑 El balance es de otra persona y de otro momento, así que la lista tiene
                        que decir cuáles esperan que alguien los mire. */}
                    {r.estado === 'cerrado' && r.modo !== 'mapa' && (balanceHecho(r.cobertura) ? <> · <b>balance hecho</b></> : <> · sin balance</>)}
                  </div>
                </div>
                <Button size="sm" variant="outline" onClick={() => abrirPrevio(r.id)}>Ver</Button>
              </div>
            ))
          )}
          </details>
        </Card>
      )}

      {/* ── Recorrer ── */}
      {fase === 'scan' && (
        <Card>
          {/* 🔑 Con el mapa guardado, la ubicación FLOTANTE (Darío, 12-oct-2026): un toque por barra
              en vez de cinco filas de botones. Sin mapa, los botones de siempre. */}
          {usarFlotante && (
            <UbicacionFlotante percheros={percheros} lugar={lib.lugar} escaneos={lib.escaneos} onElegir={elegirLugar} />
          )}
          {lib.conMapa && !usarFlotante && (
            <>
              <ElegirEspacio
                mapa={mapaLocal}
                lugar={lib.lugar}
                onElegir={(l) => {
                  lib.setLugar(l)
                  foco(scanRef)
                }}
              />
              {lib.lugar.trim() && <LugarActual lugar={lib.lugar} onCambiar={(l) => { lib.setLugar(l); foco(scanRef) }} />}
            </>
          )}
          {!usarFlotante && (
            <>
          <Field
            label={lib.conMapa ? 'O escribí el lugar' : '¿En qué lugar estás?'}
            hint={lib.conMapa ? 'Para la vidriera, una mesa o lo que no sea un perchero del mapa.' : 'Por ejemplo: perchero tops. Cuando termines de escribirlo, tocá Enter y ya podés escanear.'}
            width={320}
          >
            <Input
              ref={lugarRef}
              value={lib.lugar}
              onChange={(e) => lib.setLugar(e.target.value)}
              /*
               * 🔴 **El lector de códigos TIPEA, y termina con Enter.** Si el foco quedó acá, el
               * código de barras entra como si fuera el nombre del lugar: el escaneo se pierde y
               * ⛔ nadie se entera —no hay error, el campo simplemente dice «7790001234567»—. Por
               * eso Enter y salir del campo mandan el foco al escaneo, que es donde tiene que
               * estar todo el tiempo que se camina.
               */
              onKeyDown={(e) => {
                const ahora = performance.now()
                if (e.key.length === 1) {
                  const r = rafagaRef.current
                  rafagaRef.current = ahora - r.ultima <= RAFAGA_MS ? { texto: r.texto + e.key, ultima: ahora } : { texto: e.key, ultima: ahora }
                  return
                }
                if (e.key === 'Enter') {
                  e.preventDefault()
                  const r = rafagaRef.current
                  rafagaRef.current = { texto: '', ultima: 0 }
                  // 🔴 El código que cayó acá se saca del nombre y se escanea igual.
                  const sep = separarEscaneoDelLugar(e.currentTarget.value, ahora - r.ultima <= RAFAGA_MS ? r.texto : null)
                  if (sep) {
                    // Sin nombre escrito todavía, va al último mueble: el balance es por tipo de
                    // prenda, así que un lugar de más ⛔ cambia la lista.
                    const lugar = sep.lugar || lib.escaneos.at(-1)?.lugar || ''
                    lib.setLugar(lugar)
                    marcar(sep.codigo, lugar)
                  }
                  foco(scanRef)
                }
              }}
              onBlur={() => lib.lugar.trim() && foco(scanRef)}
              // 🔑 `datalist` y ⛔ no un desplegable: el salón se reacomoda, y una lista cerrada que
              // no tiene el perchero de hoy obliga a elegir uno que miente.
              list="mo-exhib-lugares"
              placeholder={lib.conMapa ? 'vidriera' : 'perchero tops'}
              autoComplete="off"
              style={{ height: 44, fontSize: 16 }}
            />
          </Field>
          <datalist id="mo-exhib-lugares">
            {sugerencias.map((l) => (
              <option key={l} value={l} />
            ))}
          </datalist>
            </>
          )}

          <div style={{ display: 'flex', gap: space[2], alignItems: 'center', margin: `${space[3]}px 0`, flexWrap: 'wrap' }}>
            <input
              ref={scanRef}
              className="mo-input"
              type="text"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  marcar((e.target as HTMLInputElement).value)
                  ;(e.target as HTMLInputElement).value = ''
                }
              }}
              placeholder="código de barras"
              aria-label="Código de barras"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              style={{ flex: '1 1 240px', maxWidth: 320, height: 46, fontSize: 17, textAlign: 'center', borderWidth: 2, borderColor: color.brandSolid }}
            />
            <Button
              variant="solid"
              tone="brand"
              size="lg"
              onClick={() => {
                if (scanRef.current) {
                  marcar(scanRef.current.value)
                  scanRef.current.value = ''
                  scanRef.current.focus()
                }
              }}
            >
              Marcar
            </Button>
          </div>

          <div style={{ minHeight: 26, marginBottom: space[3] }}>
            {fb?.tipo === 'ok' && (
              <Notice tone="success" icon="✓">
                <div>{fb.it.name} · {fb.it.size}</div>
                <div style={{ marginTop: 2 }}><PrecioEtiqueta it={fb.it} /></div>
              </Notice>
            )}
            {/* 🔑 La prenda EN CERO es un hallazgo con nombre y apellido, ⛔ no un código huérfano:
                existe, está colgada, y el sistema la tiene en cero. Hasta el 19-sep-2026 el lector
                ni siquiera la encontraba y caía en «no cruzó», junto con las lecturas malas. */}
            {fb?.tipo === 'stock-cero' && (
              <Notice tone="warning" icon="⚠">
                <div style={{ fontWeight: 700 }}>{fb.it.name}{fb.it.size ? ` · ${fb.it.size}` : ''} — el sistema la tiene en CERO</div>
                <div style={{ margin: '2px 0' }}><PrecioEtiqueta it={fb.it} /></div>
                <div>Queda anotada con este lugar: está colgada y el stock está mal.</div>
              </Notice>
            )}
            {/* 🔑 El que no cruza se GUARDA, y el cartel lo dice. Antes se contestaba «ese código no
                está en la lista» y el dato se perdía: una prenda colgada que no figura en el Local
                es justo lo que después nadie puede reconstruir.
                🔴 **Y desde el 20-sep-2026 tampoco frena cuando el código engancha VARIAS.** Antes
                abría un panel para elegir cuál era, y eso se lo preguntaba a quien tiene el lector
                en la mano: «yo no la frenaría a la chica que escanea, luego prefiero hacer el
                balance yo mismo» (Bruno). Lo que corresponde decirle es **pasala de nuevo**, que la
                prenda todavía está ahí; quién era se resuelve después, mirando el recorrido. */}
            {/* 🔴 **Rojo y «pasala de nuevo», SIEMPRE** (5-oct-2026, Bruno: «hacé que avise cuando
                el código no lee bien»). Antes, si el código ⛔ se parecía a nada, el cartel decía
                «está colgado y el sistema no lo tiene» — y eso es justo lo que parece una lectura
                CORTADA: medido sobre 1.461 escaneos, las que fallan tras 15–60 s sin escanear
                pierden el COMIENZO del código (`R358BL` = `RTO0358BL` sin «TO0»), 11 de 67, contra
                4 de 1.312 con el lector en uso. La voz ya decía «de nuevo»; la pantalla la
                contradecía y dejaba seguir. */}
            {fb?.tipo === 'no-cruzo' && (
              <Notice tone="danger" icon="✕">
                <div style={{ fontWeight: 800, fontSize: 18 }}>NO LEYÓ — pasala de nuevo</div>
                <div>
                  Entró «{fb.e.codigo_crudo}» y no es ninguna prenda: casi siempre el lector cortó el código. Volvé a pasar la misma. Si sale esto otra vez, seguí: queda anotado.
                </div>
              </Notice>
            )}
            {/* 🔴 El repetido ⛔ ya no frena nada: suma y sigue. El cartel es para que la persona
                vea que quedó contado —«van 3»—, que es justo lo que antes ⛔ no se podía anotar. */}
            {fb?.tipo === 'sumado' && (
              <Notice tone="brand" icon="＋">
                <b>Van {fb.veces}</b> de esta prenda en «{fb.e.lugar}»{fb.it ? ` · ${fb.it.name}${fb.it.size ? ' · ' + fb.it.size : ''}` : ''}.
              </Notice>
            )}
            {/* ⚠️ El lector entra como teclado y repite el Enter solo. Ese rebote ⛔ no es una
                segunda prenda, y contarlo sería inventar una unidad que no está colgada. */}
            {fb?.tipo === 'doble-lectura' && (
              <Notice tone="neutral" icon="↺">
                Doble lectura del aparato: no se contó. Siguen siendo <b>{fb.veces}</b>. Si hay otra de verdad, pasala de nuevo.
              </Notice>
            )}
          </div>

          {lib.errorMsg && (
            <Notice tone="warning" icon="📡" style={{ marginBottom: space[3] }}>
              <div style={{ fontWeight: 700 }}>Hay {lib.sinSubir} {lib.sinSubir === 1 ? 'escaneo' : 'escaneos'} sin subir</div>
              <div style={{ margin: '2px 0 8px' }}>Seguí escaneando: no se pierde nada, queda guardado en el teléfono hasta que suba. ({lib.errorMsg})</div>
              <Button size="sm" variant="outline" onClick={() => void lib.reintentar()} loading={lib.subiendo}>Reintentar</Button>
            </Notice>
          )}

          {/* El mueble que se acaba de dejar, con lo que quedó sin colgar: se avisa cuando todavía
              se puede volver tres pasos, ⛔ no al final del recorrido. */}
          {cierreLugar && (
            <div style={{ position: 'relative' }}>
              <ParaColgar lista={cierreLugar.lista} titulo={`Antes de irte de «${cierreLugar.lugar}»`} plegable />
              <Button size="sm" variant="ghost" style={{ position: 'absolute', top: 6, right: 6 }} onClick={() => setCierreLugar(null)}>
                Listo
              </Button>
            </div>
          )}

          {controlAca && <ControlModulo key={controlAca.codigo} c={controlAca} />}

          {colgarAca.length > 0 && !lib.conMapa && (
            <Notice tone="neutral" icon="🧺" style={{ marginBottom: space[3] }}>
              <div style={{ display: 'flex', gap: space[3], alignItems: 'center', flexWrap: 'wrap' }}>
                <span>
                  De lo que colgaste acá faltan <b>{colgarAca.length}</b> {colgarAca.length === 1 ? 'color o talle' : 'colores o talles'} ({resumenColgar(colgarAca).unidades} u).
                </span>
                <Button size="sm" variant="outline" onClick={() => setVerColgarAca((v) => !v)}>
                  {verColgarAca ? 'Ocultar' : 'Ver cuáles'}
                </Button>
              </div>
            </Notice>
          )}
          {verColgarAca && <ParaColgar lista={colgarAca} titulo={`Falta colgar en «${lib.lugar.trim()}»`} plegable />}

          <Subtitulo>
            {lib.enEsteLugar} {lib.enEsteLugar === 1 ? 'escaneo acá' : 'escaneos acá'} · {lib.escaneos.length} en el recorrido
            {lib.sinSubir > 0 && ` · ${lib.sinSubir} sin subir`}
          </Subtitulo>
          {/* 🔴 **Se dibujan las ÚLTIMAS, ⛔ no todas, y es por velocidad.** Esta lista se rearma en
              CADA escaneo: con el sector entero adentro serían cientos de filas —cada una con su
              botón— redibujándose mientras la persona ya está pasando la prenda siguiente. Medido
              el 20-sep-2026, la cuenta de un escaneo con 400 ya escaneados tarda **0,4 ms**; lo que
              pesa ⛔ no es calcular, es dibujar. Y quien escanea sólo mira **la última** para
              confirmar que enganchó: el resto está en el Excel y en la base.
              ⚠️ El contador de arriba sigue diciendo el total, así que ⛔ no se esconde nada. */}
          <div style={{ maxHeight: 340, overflowY: 'auto' }}>
            {deEsteLugar.length ? (
              <>
                {deEsteLugar.slice(0, verTodosLosEscaneos ? undefined : TOPE_FILAS).map((e) => (
                  <FilaEscaneo key={e.variante_id} e={e} onSacar={lib.sacar} />
                ))}
                {!verTodosLosEscaneos && deEsteLugar.length > TOPE_FILAS && (
                  <div style={{ padding: '10px 4px', textAlign: 'center' }}>
                    <Button size="sm" variant="ghost" onClick={() => setVerTodosLosEscaneos(true)}>
                      Ver los {deEsteLugar.length} de este lugar
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <div style={{ color: color.mut, padding: 14, textAlign: 'center' }}>
                {lib.lugar.trim() ? 'Nada escaneado en este lugar todavía.' : 'Escribí el lugar y empezá a escanear.'}
              </div>
            )}
          </div>
        </Card>
      )}

      {/* ── El cierre de la caminata: qué hay que ir a colgar ── */}
      {fase === 'cierre' && (
        <Card>
          {verificacion === 'sin-leer' && (
            <Notice tone="warning" icon="📶" style={{ marginBottom: space[3] }}>
              No se pudo comprobar el historial ahora. Buscá este recorrido en la lista y tocá «Ver» cuando haya señal.
            </Notice>
          )}
          {/* En «+ mapa» el ✓ de arriba ya lo dice: la verificación sólo se muestra si algo NO cuadra. */}
          {verificacion && verificacion !== 'sin-leer' && (verificacion.faltan.length === 0 && verificacion.telefono === verificacion.historial ? (
            terminado ? null : (
            <Notice tone="success" icon="✓" style={{ marginBottom: space[3] }}>
              El teléfono contó <b>{verificacion.telefono}</b> · en el historial hay <b>{verificacion.historial}</b>. Quedó todo guardado.
            </Notice>
            )
          ) : (
            <Notice tone="danger" icon="⚠️" style={{ marginBottom: space[3] }}>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>
                El teléfono contó {verificacion.telefono} · en el historial hay {verificacion.historial}
              </div>
              {verificacion.faltan.length > 0 && (
                <div style={{ fontSize: font.sm }}>
                  Faltan en el historial:{' '}
                  {verificacion.faltan.map((f) => `${f.nombre}${f.talle ? ` ${f.talle}` : ''}${f.reconocida ? '' : ' (no reconocida)'} en «${f.lugar}» (${f.faltan})`).join(', ')}.
                </div>
              )}
            </Notice>
          ))}
          {cierreMapa && <ControlRecorridoPanel r={cierreMapa} />}
          {terminado ? (
            // Quien escanea ve el «listo»; el relevamiento, sólo quien edita el mapa y a pedido.
            <FinMapa
              {...terminado}
              relevamiento={
                cierreRelev && mapaGuardado?.puede.editar ? (
                  <RelevamientoPanel escaneos={cierreRelev} items={items} guardado={mapaGuardado} onGuardado={setMapaGuardado} stockLeidoEn={stockLeidoEn} onTraerStock={onTraerStock} trayendo={trayendo} />
                ) : null
              }
            />
          ) : (
            <ParaColgar
              lista={cierreFinal}
              titulo="Terminaste. Para colgar"
              archivo={`para-colgar-${marca}-${new Date().toISOString().slice(0, 10)}.xlsx`}
            />
          )}
          {/* ⛔ «El conteo» en UNIDADES se sacó el 26-sep-2026: a Bruno le interesa que esté
              exhibida, ⛔ cuántas hay (regla del 21-sep). `Analisis.tsx` queda sin usar en el libre. */}
          <Button variant="solid" tone="brand" onClick={() => { setCierreFinal([]); setCierreMapa(null); setCierreRelev(null); setTerminado(null); setVerificacion(null); setFase('config') }}>
            Listo
          </Button>
        </Card>
      )}

      {/* ── Ver uno guardado ── */}
      {fase === 'ver' && viendo && (
        <Card>
          {/*
            🔑 **El titular que antes sólo estaba en la planilla.** Quién, qué día, de qué hora a
            qué hora, cuántos muebles y cuántos hallazgos: para saberlo había que bajar el Excel, y
            eso ⛔ no se hace parado en el local. Bruno: *«que tenga registro de hora, día y quién»*.
            ⚠️ Las horas son del **reloj del teléfono que escaneó**, ⛔ no de cuándo subió la cola.
          */}
          <Notice tone="neutral" icon="📋" style={{ marginBottom: space[4] }}>
            <div style={{ fontWeight: 700 }}>
              {fechaDe(viendo.recorrido.creado_en)} · {viendo.recorrido.persona || 'sin nombre'} ·{' '}
              {viendo.recorrido.estado === 'cerrado' ? 'cerrado' : 'sin cerrar'}
            </div>
            {(() => {
              const r = resumenRecorrido(viendo.escaneos)
              return (
                <div style={{ fontSize: font.sm }}>
                  <b>{r.escaneos}</b> {r.escaneos === 1 ? 'escaneo' : 'escaneos'} en <b>{r.lugares}</b>{' '}
                  {r.lugares === 1 ? 'lugar' : 'lugares'}
                  {r.desde && <> · de <b>{hora(r.desde)}</b> a <b>{hora(r.hasta)}</b></>}
                  {r.enCero > 0 && <> · <b>{r.enCero}</b> en cero</>}
                  {r.noCruzo > 0 && <> · <b>{r.noCruzo}</b> sin cruzar</>}
                </div>
              )
            })()}
          </Notice>

          {/* 🔴 **El balance va PRIMERO**, y ⛔ no es orden de pantalla: es lo que se viene a hacer
              cuando la empleada avisa que terminó el sector. «Para colgar» queda abajo porque es la
              lista conservadora —los hermanos de lo que tocó—, que sigue valiendo aunque nadie
              declare nada. */}
          {/* 🔑 Un recorrido «+ mapa» se mira con su relevamiento, ⛔ con el balance: serían dos
              respuestas a «¿qué falta?», y eso ya se sacó una vez (26-sep-2026). */}
          {viendo.recorrido.modo === 'mapa' ? (
            mapaGuardado?.puede.editar && <RelevamientoPanel escaneos={viendo.escaneos} items={items} guardado={mapaGuardado} onGuardado={setMapaGuardado} stockLeidoEn={stockLeidoEn} onTraerStock={onTraerStock} trayendo={trayendo} />
          ) : (
            <BalanceSector
              escaneos={viendo.escaneos}
              items={items}
              marca={marca}
              recorridoId={viendo.recorrido.id}
              cobertura={viendo.recorrido.cobertura}
              stockLeidoEn={stockLeidoEn} onTraerStock={onTraerStock}
              trayendo={trayendo}
              onGuardada={(c) => {
                setViendo({ ...viendo, recorrido: { ...viendo.recorrido, cobertura: c } })
                // La lista de atrás muestra cuáles ya tienen balance: sin esto, volver mostraría el
                // recorrido que se acaba de balancear como si siguiera pendiente.
                cargarPrevios()
              }}
            />
          )}

          {/* ⛔ «Para colgar» y «El conteo» se sacaron de acá el 26-sep-2026: daban otras dos
              respuestas a «¿qué falta?». */}

          {/*
            🔴 **Los códigos que quedaron sin identificar, con a qué prenda se parecen.**
            Es la otra mitad de «⛔ no frenar a quien escanea» (20-sep-2026): si el panel de
            candidatos ⛔ ya no aparece en el salón, la pregunta tiene que aparecer **acá**, donde
            mira quien decide. Sin esto, «⛔ no frenarla» sería perder el dato en silencio.
            ⚠️ Es informativo: dice **qué podía ser**, ⛔ no lo reasigna. Con el lector es raro —de 97
            escaneos reales, 97 engancharon por código de barras y sólo 2 quedaron así—.
          */}
          {(() => {
            const sinIdentificar = viendo.escaneos.filter((e) => !e.encontrado)
            if (!sinIdentificar.length) return null
            return (
              <Notice tone="warning" icon="❓" style={{ marginBottom: space[4] }}>
                <div style={{ fontWeight: weight.bold }}>
                  {sinIdentificar.length} {sinIdentificar.length === 1 ? 'código' : 'códigos'} sin identificar
                </div>
                {sinIdentificar.map((e) => {
                  // Las mismas dos puertas del escaneo: el código exacto que engancha a varias, o el
                  // pedazo que se parece a unas pocas.
                  const exactas = coincidencias(buscables, e.codigo_crudo)
                  const posibles = exactas.length ? exactas : candidatosPorCodigo(buscables, e.codigo_crudo)
                  return (
                    <div key={e.variante_id} style={{ padding: '6px 2px', borderBottom: `1px solid ${color.line}` }}>
                      <div style={{ fontSize: font.base, color: color.ink }}>
                        <b>{e.codigo_crudo}</b> <span style={{ color: color.mut }}>· {e.lugar} · {hora(e.escaneado_en)}</span>
                      </div>
                      <div style={{ fontSize: font.xs, color: color.mut }}>
                        {posibles.length
                          ? 'Puede ser: ' + posibles.slice(0, 6).map((c) => `${c.name}${c.size ? ' · ' + c.size : ''}`).join('  |  ')
                          : 'No se parece a ninguna prenda del Local: puede ser de otra marca, o stock sin ingresar.'}
                      </div>
                    </div>
                  )
                })}
              </Notice>
            )
          })()}

          {/* Los escaneos crudos son el respaldo, ⛔ lo que se viene a mirar: van plegados. */}
          <details>
            <summary style={{ cursor: 'pointer', fontSize: font.sm, color: color.mut, marginBottom: space[2] }}>
              Ver los {viendo.escaneos.length} escaneos
            </summary>
            {agruparPorLugar(viendo.escaneos).map((g) => (
              <div key={g.lugar} style={{ marginBottom: space[4] }}>
                <Subtitulo>{g.lugar} ({g.escaneos.length})</Subtitulo>
                {g.escaneos.map((e) => <FilaEscaneo key={g.lugar + e.variante_id} e={e} />)}
              </div>
            ))}
          </details>
        </Card>
      )}
    </>
  )
}

/** El precio que la etiqueta tendría que decir. Gemelo del de `Exhib.tsx`, sobre el escaneo guardado. */
function PrecioEtiqueta({ it }: { it: Pick<ExhibItem, 'precio' | 'promo'> }) {
  const { aCobrar, lista, enOferta, pct } = precioDeGondola(it)
  if (aCobrar == null) return <span style={{ fontSize: font.sm, color: color.mut }}>sin precio en Tienda Nube</span>
  return (
    <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
      <span style={{ fontSize: font['2xl'], fontWeight: weight.bold, color: color.ink }}>{formatMoney(aCobrar)}</span>
      {enOferta && (
        <span style={{ fontSize: font.sm, color: color.mut }}>
          <s>{formatMoney(lista!)}</s> · en oferta −{pct}%
        </span>
      )}
    </span>
  )
}

/** Dónde se está escaneando, grande, con el cambio de altura a un toque («Pasar a abajo»). */
function LugarActual({ lugar, onCambiar }: { lugar: string; onCambiar: (l: string) => void }) {
  const otra = otraAltura(lugar)
  return (
    <div style={{ display: 'flex', gap: space[3], alignItems: 'center', flexWrap: 'wrap', marginBottom: space[3] }}>
      <span style={{ fontSize: font.lg, fontWeight: weight.bold, color: color.ink }}>📍 {lugar.trim()}</span>
      {otra && (
        <Button variant="outline" onClick={() => onCambiar(otra.lugar)}>
          {otra.label}
        </Button>
      )}
    </div>
  )
}

function Subtitulo({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: font.xs, fontWeight: 700, color: color.mut, marginBottom: space[2] }}>{children}</div>
}

function FilaEscaneo({ e, onSacar }: { e: EscaneoLibre; onSacar?: (e: EscaneoLibre) => void }) {
  // 🔑 El mismo `hallazgoDe` que escribe la columna del Excel: la pantalla y la planilla ⛔ no
  // pueden decir cosas distintas de la misma prenda.
  const hallazgo = hallazgoDe(e)
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 4px', borderBottom: `1px solid ${color.line}`, flexWrap: 'wrap' }}>
      <div style={{ flex: '1 1 160px', minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: font.base, color: hallazgo ? color.warningInk : color.ink }}>
          {e.encontrado ? `${e.product_name}${e.size ? ` · ${e.size}` : ''}` : `${e.codigo_crudo} · no cruzó`}
          {hallazgo && <span style={{ fontSize: font.xs, fontWeight: 700, marginLeft: 6 }}>· {hallazgo}</span>}
        </div>
        <div style={{ fontSize: font.xs, color: color.mut }}>
          {/* La hora de CADA escaneo, que hasta ahora sólo viajaba al Excel: es lo que deja
              reconstruir la caminata —y ver dónde se frenó— sin bajar nada. */}
          {hora(e.escaneado_en)} · {e.encontrado ? `SKU: ${e.sku || '—'} · Local: ${e.qty ?? '—'}` : 'No cruzó con el inventario del Local'}
          {e.cats.length > 0 && ` · ${catsVisibles(e.cats).join(' / ')}`}
        </div>
      </div>
      {onSacar && (
        <Button size="sm" variant="ghost" onClick={() => onSacar(e)}>sacar</Button>
      )}
    </div>
  )
}
