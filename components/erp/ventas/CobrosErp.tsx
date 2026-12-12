'use client'

/**
 * ERP › Ventas › Cobros, rediseño del 10-dic con el molde de Ventas (diseño aprobado: https://claude.ai/artifact/2jTKva1pNmNgMnMdaPTKUR;
 * palabras en AREBEN-COMUN §5, filas de Cobros del 9 y 10-dic): la lista de REGISTRO de lo que se cobró y lo que se devolvió
 * (`cobrosDe` del motor, contrato §18). Nada se borra: lo anulado queda marcado. Pestañas con su número, buscador, «Filtrar»
 * (período y forma de pago), columnas por usuario y «Exportar». Arriba, SÓLO Admin, «Total cobrado» con una barra por forma
 * de pago. Clic ⇒ el cobro en VENTANA (dos columnas, «Ver venta» · «Ver cliente»).
 * Núcleo puro: `lib/erp/cobros.core.js`; servidor: `api/_erp-cobros.js` (`vista=cobros`).
 *
 * 🔑 Lo que quedó debiendo y lo pagado con saldo a favor ⛔ van (Bruno 10-dic: no entró plata) ⇒ `esDeCobros`.
 * La pestaña «Contraentrega» muestra lo que está EN LA CALLE hoy (contrato §20; Bruno 10-dic: queda como pestaña); «Para
 * revisar», las entregas sin cobro registrado, con «Reintentar cobro» (sólo Admin). Los cheques tienen su vista (`ChequesErp.tsx`).
 */

import { usePantallaAngosta } from '@/lib/movil'
import { useEffect, useMemo, useState } from 'react'
import { useSesion } from '@/components/SesionProvider'
import { Button, EmptyState, Notice, color, font, space, useConfirmar, weight } from '@/components/ui'
import { ListaTrabajo, type MovilColumna, type OrdenLista } from '@/components/ui/ListaTrabajo'
import { PanelColumnas } from '@/components/ui/PanelColumnas'
import { AccionSeleccion, BarraSeleccion, DatoFicha, DatosFicha, FichaCostado } from '@/components/ui/FichaCostado'
import { BotonActualizar, BuscadorLista, ChipEstado, FiltroOpciones, VistasLista, cuandoCorto } from '@/components/ui/PiezasLista'
import { leerCobros, reintentarEntregas, type CobrosDelPeriodo, type MarcaErp } from '@/lib/erp/cliente'
import { usePuedeErp } from '@/lib/erp/usePuedeErp'
import {
  COLUMNAS, NOMBRE_LINEA, NOMBRE_MEDIO, PERIODOS_COBROS, VISTAS, alternarColumna, armarCobro, armarContraentrega, armarDevolucionParcial, armarEntregaSinCobrar, contarVistas, esDeCobros, filtrar, mediosOrdenados,
  moverColumna, normalizarPrefs, ordenar, rangoDeCobros, resumen, textoDelReintento,
} from '@/lib/erp/cobros.core.js'
import { guardarPrefsDeLista, leerPrefsDeLista } from '@/lib/erp/lista-prefs'
import { diaArgentino } from '@/lib/envios/portal.core.js'
import { useLineaErp, useTiendaErp } from '@/lib/erp/linea-erp'
import { usePruebaSegunCorte } from '@/lib/erp/prueba-corte'
import { conMesesAnteriores } from '@/lib/erp/meses.core.js'
import { useRolVisto } from '@/lib/erp/ver-como'
import { Monto } from './ResumenVentas'

const ANCHO_SELECT: React.CSSProperties = { cursor: 'pointer', width: 'auto', flex: '0 0 auto' }

type Prefs = { orden: string[]; visibles: string[] }
/** 📱 Qué es cada columna en la tarjeta del celular; la que no está, `oculta`. */
const MOVIL: Record<string, MovilColumna> = { venta: 'titulo', monto: 'dato', h: 'chico', cliente: 'chico', medio: 'chico' }
type FilaCobro = ReturnType<typeof armarCobro> & Partial<Omit<ReturnType<typeof armarEntregaSinCobrar>, keyof ReturnType<typeof armarCobro>>>
  & Partial<Omit<ReturnType<typeof armarDevolucionParcial>, keyof ReturnType<typeof armarCobro>>>

const LINEA = NOMBRE_LINEA as Record<string, string>
const MEDIO = NOMBRE_MEDIO as Record<string, string>
const DE_A = 300
const ANULADO = { anulado: ['neutral', 'Anulado'] } as const
/** Los usuarios que son SISTEMAS (⛔ personas): en la ventana, «Vendedor» sólo si cobró una persona. */
const SISTEMA = /^(tienda-nube|catálogo|catalogo|crm|mercado-libre|logistica|logística)/i
/** Un color por forma de pago en la barra de «Total cobrado» (en el orden en que vienen, de mayor a menor). */
const COLORES = ['#4f46e5', '#0ea5e9', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899', '#64748b', '#14b8a6']
/** Sin centavos, como Cajas (Bruno 10-dic). */
const $ = (n: number) => `${n < 0 ? '− ' : ''}$ ${Math.abs(Math.round(n)).toLocaleString('es-AR')}`
const diaCorto = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`
const numeroDe = (f: FilaCobro) => (f.ventaNumero != null ? `#${f.ventaNumero}` : f.pedidoNumero != null ? `#${f.pedidoNumero}` : null)

function bajarCsv(filas: FilaCobro[], marca: MarcaErp, desde: string, hasta: string) {
  const c = (x: unknown) => `"${String(x ?? '').replace(/"/g, '""')}"`
  const renglones = [['Fecha', 'Venta', 'Cliente', 'Origen', 'Forma de pago', 'Cuenta', 'Monto', 'Comisión', 'Acreditación', 'Anulado', 'Marca'].map(c).join(';')]
  for (const f of filas) {
    renglones.push([cuandoCorto(f.cuando), numeroDe(f) ?? '', f.cliente, f.origenTexto, f.medioTexto, f.cuenta, String(f.monto).replace('.', ','),
      f.comision == null ? '' : String(f.comision).replace('.', ','), f.acreditaEl, f.anulado ? 'sí' : '', LINEA[f.linea] ?? f.linea].map(c).join(';'))
  }
  const url = URL.createObjectURL(new Blob(['﻿' + renglones.join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `cobros-${marca}-${desde}${hasta !== desde ? `-a-${hasta}` : ''}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

/** Arriba, sólo Admin: «Total cobrado» y una barra por forma de pago (Bruno 9-dic). */
function TotalCobrado({ total, medios }: { total: number; medios: Array<{ medio: string; nombre: string; monto: number }> }) {
  const positivos = medios.filter((m) => m.monto > 0)
  const suma = positivos.reduce((a, m) => a + m.monto, 0)
  return (
    <section aria-label="Total cobrado" style={{ padding: '18px 22px', borderRadius: 16, background: color.surface, border: `1px solid ${color.line}`, display: 'flex', flexDirection: 'column', gap: 10, color: color.ink }}>
      <div style={{ fontSize: font.sm, fontWeight: weight.medium, color: color.mut }}>Total cobrado</div>
      <Monto valor={total} size={34} />
      {suma > 0 && (
        <>
          <div role="img" aria-label="Por forma de pago" style={{ display: 'flex', height: 10, borderRadius: 999, overflow: 'hidden', background: color.bg2 }}>
            {positivos.map((m, i) => <span key={m.medio} title={m.nombre} style={{ width: `${(m.monto / suma) * 100}%`, background: COLORES[i % COLORES.length] }} />)}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: font.sm, color: color.mut }}>
            {positivos.map((m, i) => (
              <span key={m.medio} style={{ whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span aria-hidden style={{ width: 8, height: 8, borderRadius: 2, background: COLORES[i % COLORES.length] }} />
                {m.nombre} <b style={{ color: color.ink, fontVariantNumeric: 'tabular-nums' }}>{$(m.monto)}</b>
              </span>
            ))}
          </div>
        </>
      )}
    </section>
  )
}

export function CobrosErp({ abrirVenta, abrirCliente }: {
  /** Desde la ventana del cobro: llevan a la venta o al cliente, en su pantalla. */
  abrirVenta?: (v: { id: string; numero: number; cuando: string }) => void
  abrirCliente?: (nombre: string) => void
} = {}) {
  const { marca: delShell, perfil } = useSesion()
  const marca: MarcaErp = delShell === 'bdi' ? 'bdi' : 'zattia'
  const usuario = perfil?.name ?? null
  const rolVisto = useRolVisto()
  const esAdmin = !!perfil?.admin && !rolVisto
  const lista = 'erp-cobros'
  const tienda = useTiendaErp()
  // «Reales / De prueba» se sacó (Bruno 9-dic): se lee el libro que corresponde según el corte de la línea.
  const { prueba, listo } = usePruebaSegunCorte(tienda)
  const [periodo, setPeriodo] = useState('mes')
  // 🎯 Bruno 10-nov: «no veo como ir para atras en los meses» ⇒ los meses de antes, en el mismo selector (`meses.core.js`).
  const [periodos] = useState(() => conMesesAnteriores(PERIODOS_COBROS, diaArgentino(Date.now())))
  const [datos, setDatos] = useState<(CobrosDelPeriodo & { clave: string }) | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [vista, setVista] = useState('todos')
  const [q, setQ] = useState('')
  const linea = useLineaErp()
  const [medio, setMedio] = useState('')
  const [orden, setOrden] = useState<OrdenLista>(null)
  const [tanda, setTanda] = useState({ de: '', n: DE_A })
  const [prefs, setPrefsState] = useState<Prefs>(() => normalizarPrefs(typeof window === 'undefined' ? null : leerPrefsDeLista(lista, usuario)))
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set())
  const [ficha, setFicha] = useState<FilaCobro | null>(null)
  const setPrefs = (p: Prefs) => { setPrefsState(p); guardarPrefsDeLista(lista, usuario, p) }

  const [vuelta, setVuelta] = useState(0)
  const puede = usePuedeErp(marca)
  const { confirmar } = useConfirmar()
  const [reintentando, setReintentando] = useState(false)
  const [reintento, setReintento] = useState<{ texto: string; ok: boolean } | null>(null)
  const clave = `${marca}|${periodo}|${prueba}|${vuelta}|${tienda}`
  useEffect(() => {
    if (!listo) return
    let vivo = true
    // El día se toma al leer (⛔ en el render): «Hoy» es el de cuando se apretó.
    const { desde, hasta } = rangoDeCobros(clave.split('|')[1], diaArgentino(Date.now()))
    leerCobros(marca, tienda, desde, hasta, prueba)
      .then((d) => { if (vivo) { setDatos({ ...d, clave }); setSeleccion(new Set()); setError(null) } })
      .catch((e) => { if (vivo) { setError(e instanceof Error ? e.message : 'No se pudieron leer los cobros.'); setDatos((x) => (x ? { ...x, clave } : x)) } })
    return () => { vivo = false }
  }, [marca, tienda, prueba, clave, listo])
  const cargando = datos?.clave !== clave
  async function reintentar(cuantas: number) {
    const ok = await confirmar({
      titulo: `¿Reintentar cobro de ${cuantas.toLocaleString('es-AR')} ${cuantas === 1 ? 'entrega' : 'entregas'}?`,
      mensaje: null,
      ok: 'Reintentar cobro',
    })
    if (!ok) return
    setReintentando(true)
    setReintento(null)
    try {
      const r = await reintentarEntregas(marca, tienda)
      setReintento({ texto: textoDelReintento(r), ok: !r.siguen.length })
      setFicha(null)
      setVuelta((v) => v + 1)
    } catch (e) {
      setReintento({ texto: e instanceof Error ? e.message : 'No se pudieron reintentar las entregas.', ok: false })
    } finally {
      setReintentando(false)
    }
  }

  const todas: FilaCobro[] = useMemo(() => [
    ...(datos?.cobros ?? []).map(armarCobro).filter(esDeCobros), ...(datos?.contraentregas ?? []).map(armarContraentrega), ...(datos?.entregasPendientes ?? []).map(armarEntregaSinCobrar),
    ...(datos?.devolucionesParciales ?? []).map(armarDevolucionParcial),
  ], [datos])
  const base = useMemo(() => filtrar(todas, { q, linea, medio }), [todas, q, linea, medio])
  const conteo = useMemo(() => contarVistas(base), [base])
  const filas: FilaCobro[] = useMemo(() => ordenar(filtrar(base, { vista }), orden), [base, vista, orden])
  const res = useMemo(() => resumen(datos?.totales ?? {}, todas, linea), [datos, todas, linea])
  const medios = mediosOrdenados(res.porMedio)
  const elegidas = filas.filter((f) => seleccion.has(f.id))
  const mirada = `${clave}|${vista}|${q}|${linea}|${medio}|${orden?.col ?? ''}|${orden?.dir ?? ''}`
  const mostrar = tanda.de === mirada ? tanda.n : DE_A
  const nombrePeriodo = (periodos.find(([k]) => k === periodo)?.[1] ?? '').toLowerCase()
  const mediosDelPeriodo = useMemo(() => [...new Set(todas.map((f) => f.medio ?? 'sin_medio'))].sort(), [todas])
  const opcionesMedio: Array<[string, string]> = [['', 'Todas las formas de pago'], ...mediosDelPeriodo.map((m): [string, string] => [m, m === 'sin_medio' ? 'Sin forma de pago' : (MEDIO[m] ?? m)])]

  // 📱 En el celular la tarjeta arma lo suyo con TODAS las columnas: las de `prefs` son de la compu.
  const angosta = usePantallaAngosta()
  const columnas = (angosta ? prefs.orden : prefs.visibles).map((k) => {
    const [titulo, ancho, ordena] = COLUMNAS[k]
    return { key: k, titulo: vista === 'revisar' && k === 'cuenta' ? 'Qué revisar' : titulo, ancho, ordena, derecha: k === 'monto' || k === 'comision', movil: MOVIL[k] ?? 'oculta' }
  })

  const nada = <span style={{ color: color.mut2 }}>—</span>
  const celda = (f: FilaCobro, k: string): React.ReactNode => {
    if (k === 'h') return <span style={{ color: color.mut }}>{cuandoCorto(f.cuando)}</span>
    if (k === 'venta') {
      const n = numeroDe(f)
      return (
        <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', minWidth: 0 }}>
          {n ? <b style={{ color: color.ink, fontVariantNumeric: 'tabular-nums' }}>{n}</b> : nada}
          {f.anulado && <ChipEstado mapa={ANULADO} k="anulado" />}
        </span>
      )
    }
    if (k === 'cliente') return f.cliente ? <span style={{ color: color.ink2 }} title={f.cliente}>{f.cliente}</span> : <span style={{ color: color.mut2 }}>Consumidor final</span>
    if (k === 'origen') return f.origenTexto && f.origenTexto !== '—' ? <span style={{ color: color.ink2 }}>{f.origenTexto}</span> : nada
    if (k === 'medio') return <span style={{ color: color.ink2 }}>{f.medioTexto}</span>
    if (k === 'cuenta') return <span style={{ color: color.ink2 }} title={f.cuenta}>{f.cuenta}</span>
    if (k === 'monto' && f.clase === 'devolucion_parcial') return <span style={{ color: color.mut, fontStyle: 'italic', fontVariantNumeric: 'tabular-nums' }}>{$(f.monto)}</span>
    if (k === 'monto' && f.clase === 'sin_cobrar') return <span style={{ color: f.montoDicho ? color.ink2 : color.mut2, fontVariantNumeric: 'tabular-nums' }}>{f.montoDicho ? $(f.monto) : '—'}</span>
    if (k === 'monto') {
      const tono = f.anulado || f.clase !== 'plata' ? color.mut : f.monto < 0 ? 'var(--mo-danger-ink)' : color.ink
      return <b title={f.clase === 'entrega' ? 'Lo cobra el cadete.' : undefined} style={{ color: tono, fontVariantNumeric: 'tabular-nums', textDecoration: f.anulado ? 'line-through' : undefined, fontStyle: f.clase !== 'plata' ? 'italic' : undefined }}>{$(f.monto)}</b>
    }
    if (k === 'comision') return <span style={{ color: color.mut, fontVariantNumeric: 'tabular-nums' }}>{f.comision == null ? '—' : $(f.comision)}</span>
    if (k === 'acredita') return <span style={{ color: color.mut }}>{f.acreditaEl ? diaCorto(f.acreditaEl) : '—'}</span>
    if (k === 'linea') return <span style={{ color: color.ink2 }}>{LINEA[f.linea] ?? f.linea}</span>
    return null
  }

  const vacio = q ? `Ningún cobro coincide con «${q}».` : vista === 'revisar' ? 'Nada para revisar.' : 'Sin cobros.'
  const tituloFicha = !ficha ? '' : ficha.clase === 'sin_cobrar' ? 'Entrega sin cobro registrado' : ficha.clase === 'devolucion_parcial' ? `Devolución parcial · Venta #${ficha.ventaNumero}` : `${ficha.ventaNumero != null ? `Venta #${ficha.ventaNumero}` : 'Pago'} · ${cuandoCorto(ficha.cuando)}`
  const persona = !!ficha?.quien && !SISTEMA.test(ficha.quien)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: space[4] }}>
      {error && <Notice tone="danger" onClose={() => setError(null)}>{error}</Notice>}
      {reintento && <Notice tone={reintento.ok ? 'success' : 'warning'} onClose={() => setReintento(null)}>{reintento.texto}</Notice>}

      {esAdmin && datos && <TotalCobrado total={res.cobrado} medios={medios} />}

      <div style={{ background: color.surface, border: `1px solid ${color.line}`, borderRadius: 14, overflow: 'hidden' }}>
        <VistasLista vistas={VISTAS} valor={vista} conteo={conteo} onCambio={(k) => { setVista(k); setSeleccion(new Set()) }} />
        <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', alignItems: 'center', padding: 12 }}>
          <BuscadorLista
            valor={q} onCambio={setQ} etiqueta="Buscar en los cobros" placeholder="Venta, cliente, origen, forma de pago o cuenta" boton="Filtrar"
            filtrosActivos={(periodo !== 'mes' ? 1 : 0) + (medio ? 1 : 0)}
            filtros={<>
              <FiltroOpciones etiqueta="Período" style={ANCHO_SELECT} opciones={periodos} valor={periodo} onCambio={setPeriodo} />
              <FiltroOpciones etiqueta="Forma de pago" style={ANCHO_SELECT} opciones={opcionesMedio} valor={medio} onCambio={setMedio} />
            </>}
          />
          {!angosta && <PanelColumnas
            columnas={prefs.orden.map((k) => ({ key: k, titulo: COLUMNAS[k][0], visible: prefs.visibles.includes(k), fija: COLUMNAS[k][3] }))}
            onAlternar={(k) => setPrefs(alternarColumna(prefs, k))}
            onMover={(k, d) => setPrefs(moverColumna(prefs, k, d))}
            onRestablecer={() => setPrefs({ ...normalizarPrefs(null) })}
          />}
          <BotonActualizar cargando={cargando} onClick={() => setVuelta((n) => n + 1)} />
          <span style={{ flex: 1 }} />
          {vista === 'revisar' && esAdmin && puede('configurar') && <Button disabled={!res.sinCobrar || reintentando} onClick={() => void reintentar(res.sinCobrar)}>{reintentando ? 'Reintentando…' : 'Reintentar cobro'}</Button>}
          <Button variant="outline" disabled={!filas.length} onClick={() => datos && bajarCsv(filas, marca, datos.desde, datos.hasta)}>Exportar</Button>
        </div>
        <ListaTrabajo
          columnas={columnas} filas={filas.slice(0, mostrar)} claveDe={(f) => f.id} celda={celda}
          seleccion={seleccion} onSeleccion={setSeleccion} orden={orden} onOrden={setOrden}
          activa={ficha?.id ?? null} onAbrir={setFicha} etiquetaFila={(f) => `el cobro ${f.que}`}
          vacio={!cargando && datos ? (
            <div style={{ padding: space[6] }}>
              <EmptyState title={vacio} />
              {periodo !== 'mes' && <div style={{ textAlign: 'center' }}><Button variant="outline" onClick={() => setPeriodo('mes')}>Ver este mes</Button></div>}
            </div>
          ) : null}
        />
        {filas.length > mostrar && (
          <div style={{ padding: 12, textAlign: 'center', borderTop: `1px solid ${color.bg2}` }}>
            <Button variant="outline" onClick={() => setTanda({ de: mirada, n: mostrar + DE_A })}>Mostrar {Math.min(DE_A, filas.length - mostrar).toLocaleString('es-AR')} más</Button>
          </div>
        )}
        <div style={{ padding: '8px 16px', fontSize: font.sm, color: color.mut, borderTop: `1px solid ${color.bg2}` }}>
          {cargando && !datos ? 'Leyendo…' : `${Math.min(mostrar, filas.length).toLocaleString('es-AR')} de ${filas.length.toLocaleString('es-AR')} · ${nombrePeriodo}`}
        </div>
      </div>

      <BarraSeleccion cuantas={elegidas.length} onSoltar={() => setSeleccion(new Set())}>
        <span style={{ color: '#cbd5e1', fontVariantNumeric: 'tabular-nums' }}>{$(elegidas.filter((f) => f.clase === 'plata' && !f.anulado).reduce((a, f) => a + f.monto, 0))}</span>
        <AccionSeleccion icono="bajar" onClick={() => datos && bajarCsv(elegidas, marca, datos.desde, datos.hasta)}>Exportar</AccionSeleccion>
      </BarraSeleccion>

      <FichaCostado abierta={!!ficha} ventana onCerrar={() => setFicha(null)} titulo={tituloFicha} etiqueta="Cobro">
        {ficha && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: space[4] }}>
            {(abrirVenta && ficha.ventaId && ficha.ventaNumero != null) || (abrirCliente && ficha.cliente) ? (
              <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                {abrirVenta && ficha.ventaId && ficha.ventaNumero != null && <Button variant="outline" onClick={() => abrirVenta({ id: ficha.ventaId!, numero: ficha.ventaNumero!, cuando: ficha.cuando })}>Ver venta</Button>}
                {abrirCliente && ficha.cliente && <Button variant="outline" onClick={() => abrirCliente(ficha.cliente!)}>Ver cliente</Button>}
              </div>
            ) : null}
            {ficha.clase === 'sin_cobrar' && <Notice tone="warning">{ficha.motivo}</Notice>}
            {ficha.clase === 'sin_cobrar' && ficha.medio === 'transferencia' && <Notice tone="neutral">Transferencia: falta validarla en Pagos recibidos.</Notice>}
            {ficha.clase === 'entrega' && <Notice tone="warning">Lo cobra el cadete al entregar.</Notice>}
            {ficha.clase === 'devolucion_parcial' && <Notice tone="warning">Devolución parcial en Tienda Nube.</Notice>}
            {ficha.clase === 'devolucion_parcial' ? (
              <DatosFicha>
                <DatoFicha titulo="Pedido">#{ficha.pedidoNumero}</DatoFicha>
                <DatoFicha titulo="Venta">#{ficha.ventaNumero}{ficha.ventaEn ? ` · ${cuandoCorto(ficha.ventaEn)}` : ''}</DatoFicha>
                <DatoFicha titulo="Total"><b style={{ fontVariantNumeric: 'tabular-nums' }}>{$(ficha.monto)}</b>{ficha.unidades ? ` · ${ficha.unidades} ${ficha.unidades === 1 ? 'producto' : 'productos'}` : ''}</DatoFicha>
                <DatoFicha titulo="Forma de pago">{ficha.medioTexto}</DatoFicha>
                <DatoFicha titulo="Cliente">{ficha.cliente ?? <span style={{ color: color.mut2 }}>Consumidor final</span>}</DatoFicha>
                <DatoFicha titulo="Marca">{LINEA[ficha.linea] ?? ficha.linea}</DatoFicha>
              </DatosFicha>
            ) : ficha.clase === 'sin_cobrar' ? (
              <DatosFicha>
                <DatoFicha titulo="Entregada">{cuandoCorto(ficha.cuando)}</DatoFicha>
                <DatoFicha titulo="Entregó">{ficha.quien ?? '—'}</DatoFicha>
                <DatoFicha titulo="Contraentrega">{ficha.medioTexto}</DatoFicha>
                <DatoFicha titulo="Monto que dijo Logística">{ficha.montoDicho ? <b style={{ fontVariantNumeric: 'tabular-nums' }}>{$(ficha.monto)}</b> : '—'}</DatoFicha>
                <DatoFicha titulo="Último intento">{ficha.intentoEn ? cuandoCorto(ficha.intentoEn) : '—'}{(ficha.intentos ?? 1) > 1 ? ` · ${ficha.intentos} intentos` : ''}</DatoFicha>
                <DatoFicha titulo="Marca">{LINEA[ficha.linea] ?? ficha.linea}</DatoFicha>
                <DatoFicha titulo="Nº de entrega">{ficha.ref}</DatoFicha>
              </DatosFicha>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: angosta ? 'minmax(0, 1fr)' : 'minmax(0, 1fr) minmax(0, 1fr)', gap: space[6] }}>
                <section style={{ display: 'flex', flexDirection: 'column', gap: space[3] }}>
                  <h3 style={{ margin: 0, fontSize: font.md, color: color.ink }}>Cobro</h3>
                  <div style={{ display: 'flex', gap: space[2], alignItems: 'center', flexWrap: 'wrap' }}>
                    <b style={{ fontSize: 28, fontVariantNumeric: 'tabular-nums', color: ficha.monto < 0 ? 'var(--mo-danger-ink)' : color.ink, textDecoration: ficha.anulado ? 'line-through' : undefined }}>{$(ficha.monto)}</b>
                    {ficha.anulado && <ChipEstado mapa={ANULADO} k="anulado" />}
                  </div>
                  <DatosFicha>
                    <DatoFicha titulo="Fecha">{cuandoCorto(ficha.cuando)}</DatoFicha>
                    <DatoFicha titulo="Cliente">{ficha.cliente ?? <span style={{ color: color.mut2 }}>Consumidor final</span>}</DatoFicha>
                    <DatoFicha titulo="Origen">{ficha.origenTexto}</DatoFicha>
                    <DatoFicha titulo="Forma de pago">{ficha.medioTexto}</DatoFicha>
                    {persona && <DatoFicha titulo="Vendedor">{ficha.quien}</DatoFicha>}
                  </DatosFicha>
                </section>
                <section style={{ paddingTop: angosta ? 0 : 30 }}>
                  <DatosFicha>
                    <DatoFicha titulo="Cuenta">{ficha.cuenta}</DatoFicha>
                    <DatoFicha titulo="Comisión">{ficha.comision == null ? '—' : $(ficha.comision)}</DatoFicha>
                    <DatoFicha titulo="Acreditación">{ficha.acreditaEl ? diaCorto(ficha.acreditaEl) : '—'}</DatoFicha>
                    <DatoFicha titulo="Marca">{LINEA[ficha.linea] ?? ficha.linea}</DatoFicha>
                  </DatosFicha>
                </section>
              </div>
            )}
          </div>
        )}
      </FichaCostado>
    </div>
  )
}
