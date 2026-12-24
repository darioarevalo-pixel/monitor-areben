'use client'

/**
 * ERP › Stock › Stock, con el molde del diseño aprobado (`~/Documents/erp-monitor/diseno.md` §3, §4 y §7; tablero 3 del v8):
 * UNA lista con cada prenda y lo que hay de ella por depósito, vistas con su número, el resumen ARRIBA, buscador, columnas
 * a elección (guardadas por usuario) y la ficha AL COSTADO con el historial. Reemplaza al «buscá una prenda» de antes.
 * Núcleo puro: `lib/erp/stock-lista.core.js`; servidor: `api/_erp-stock.js`.
 *
 * 🔑 Manda el DISPONIBLE (lo que se puede vender) = en estantería − lo que apartan los pedidos de TN sin pagar.
 * 🔑 Botones (§4, lista de TRABAJO): íconos a la izquierda. «Ajustar» vive en el ERP; transferir y etiquetas, en el
 *    monitor (↗). Hoy todo corre en paralelo con GN: el stock que sirve sigue siendo el de GN.
 */

import { useEffect, useMemo, useState } from 'react'
import { useSesion } from '@/components/SesionProvider'
import { Button, EmptyState, Icono, MenuAcciones, Notice, color, font, space, type AccionMenu } from '@/components/ui'
import { ListaTrabajo, IconoFila, type MovilColumna, type OrdenLista } from '@/components/ui/ListaTrabajo'
import { usePantallaAngosta } from '@/lib/movil'
import { PanelColumnas } from '@/components/ui/PanelColumnas'
import { AccionSeleccion, BarraSeleccion } from '@/components/ui/FichaCostado'
import { BuscadorLista, TileResumen, VistasLista, cuandoCorto, estiloNombre } from '@/components/ui/PiezasLista'
import { BarraNivel } from './Barritas'
import { leerListaDeProductos, leerListaDeStock, type FilaStock, type ListaDeStock, type MarcaErp } from '@/lib/erp/cliente'
import { stockACosto } from '@/lib/erp/inicio-panel.core.js'
import { filtrar as filtrarProductos } from '@/lib/erp/productos-lista.core.js'
import {
  VISTAS, VISTA_INICIAL, alternarColumna, columnasDe, contarVistas, filtrar, moverColumna, normalizarPrefs, ordenar, resumen,
} from '@/lib/erp/stock-lista.core.js'
import { NOMBRE_TIPO, vendeDesde } from '@/lib/erp/stock.core.js'
import { guardarPrefsDeLista, leerPrefsDeLista } from '@/lib/erp/lista-prefs'
import { diaArgentino } from '@/lib/envios/portal.core.js'
import { type PrendaAbierta } from './FichaPrenda'
import { HistorialPrenda } from './HistorialPrenda'
import { useLineaErp } from '@/lib/erp/linea-erp'
import { ListaPedidosCancelados, VentanaPedidoCancelado } from './PedidosCancelados'
import { ListaARecibir, VentanaARecibir, type AccionVuelta } from './ARecibir'
import { filtrarVentas } from '@/lib/erp/a-recibir.core.js'
import { filtrarPedidos } from '@/lib/erp/pedidos-cancelados.core.js'
import { type PedidoCancelado, type VentaARecibir } from '@/lib/erp/cliente'
import { usePuedeErp } from '@/lib/erp/usePuedeErp'

type Prefs = { orden: string[]; visibles: string[] }

/** La prenda que pide abrir otra pestaña (Diferencias, Conciliación): cada pedido nuevo es un objeto nuevo. */
export type PrendaPedida = { marca: MarcaErp; producto: string; talle: string }
/** La prenda que se lleva a «Nuevo ajuste» (Conteos y ajustes). */
export type PrendaAAjustar = { linea: string; producto: string; talle: string; sku: string | null; barcode: string | null; nombre: string | null; talleNombre: string | null }

const LINEA: Record<string, string> = { bdi: 'BDI', zattia: 'Zattia', stunned: 'Stunned' }
/** Cuántas filas se dibujan de una (la lista ⛔ es virtual: con miles, el navegador se arrastra). */
const DE_A = 300
const u = (n: number) => `${n.toLocaleString('es-AR')} u`

function bajarCsv(filas: FilaStock[], marca: MarcaErp, titulos: Record<string, [string, ...unknown[]]>) {
  const c = (x: unknown) => `"${String(x ?? '').replace(/"/g, '""')}"`
  const deps = Object.keys(filas[0]?.deps ?? {})
  const renglones = [['Producto', 'Variante', 'SKU', 'Disponible', 'Físico', ...deps.map((d) => titulos[`dep:${d}`]?.[0] ?? d), 'Reservado', 'Pedidos cancelados', 'Marca'].map(c).join(';')]
  for (const f of filas) renglones.push([f.nombre, f.talleNombre, f.sku, f.disponible, f.estanteria, ...deps.map((d) => f.deps[d]), f.enPedidos, f.enBolsas, LINEA[f.linea] ?? f.linea].map(c).join(';'))
  const url = URL.createObjectURL(new Blob(['﻿' + renglones.join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `stock-${marca}-${diaArgentino(Date.now())}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

/** 📱 Qué es cada columna en la tarjeta del celular (artifact aprobado 29-oct): el dato grande es el DISPONIBLE; cada depósito, chico y con su nombre («Local 3»). */
const movilDe = (k: string): MovilColumna => (k === 'p' ? 'titulo' : k === 'disp' ? 'dato' : k === 't' || k.startsWith('dep:') ? 'chico' : 'oculta')

export function StockErp({ pedida = null, ajustar, irA, abrirARecibir = false }: { pedida?: PrendaPedida | null; ajustar: (p: PrendaAAjustar) => void; /** Atajos de arriba (§9): saltan a Ajustes y a Mover y recibir sin pasar por las pestañas. */ irA?: (pestania: string, vista: string) => void; /** Posventa (21-dic): abre en Pedidos cancelados › A recibir. */ abrirARecibir?: boolean }) {
  const { marca: delShell, perfil } = useSesion()
  const marca: MarcaErp = delShell === 'bdi' ? 'bdi' : 'zattia'
  // 10-nov (caminado con «Ver como»): Ajustar, Nuevo ajuste y Mover son `ajustar` (Depósito); Local y Consulta los veían y el servidor
  // los frenaba con 403 al guardar.
  const ajusta = usePuedeErp(marca)('ajustar')
  // «Pedidos cancelados» (Bruno 11-dic): Desempaquetar / No encontrado lo hace quien desarma (Local y Depósito).
  const desarma = usePuedeErp(marca)('desarmar')
  const usuario = perfil?.name ?? null
  const lista = `erp-stock-${marca}`
  const [datos, setDatos] = useState<(ListaDeStock & { clave: string }) | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Bruno 25-nov: abre con TODO el stock; «Con stock» y «Sin stock» son filtros.
  const [vista, setVista] = useState<string>(abrirARecibir ? 'bol' : VISTA_INICIAL)
  const [q, setQ] = useState('')
  const linea = useLineaErp()
  // Stock a costo (Bruno, 9-nov): el servidor saca el costo a quien no lo puede ver y la tarjeta ⛔ aparece.
  const [productos, setProductos] = useState<{ marca: string; filas: unknown[] } | null>(null)
  useEffect(() => {
    let vivo = true
    leerListaDeProductos(marca).then((d) => { if (vivo) setProductos({ marca, filas: d.filas }) }).catch(() => {})
    return () => { vivo = false }
  }, [marca])
  const aCosto = productos?.marca === marca ? stockACosto(filtrarProductos(productos.filas as never, { linea }) as never) : null
  const [orden, setOrden] = useState<OrdenLista>(null)
  // Cuántas se dibujan: vuelve a la primera tanda cuando cambia lo que se mira (la tanda es de ESA mirada).
  const [tanda, setTanda] = useState({ de: '', n: DE_A })
  const [prefsGuardadas, setPrefsState] = useState<unknown>(() => (typeof window === 'undefined' ? null : leerPrefsDeLista(lista, usuario)))
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set())
  // La de otra pestaña se abre sola (con o sin la fila: el libro de la prenda lo lee la ficha).
  const [ficha, setFicha] = useState<{ marca: MarcaErp; prenda: PrendaAbierta } | null>(() => (pedida ? { marca: pedida.marca, prenda: { producto: pedida.producto, talle: pedida.talle, fila: null } } : null))

  // Otra marca ⇒ otras columnas (los depósitos): `Erp` monta la pestaña de nuevo (key) y se leen las suyas.
  const setPrefs = (p: Prefs) => { setPrefsState(p); guardarPrefsDeLista(lista, usuario, p) }

  const [vuelta, setVuelta] = useState(0)
  // «Pedidos cancelados»: por pedido (la nueva, con los botones) o por producto (la lista de siempre).
  const [porPedido, setPorPedido] = useState(true)
  const [ventana, setVentana] = useState<{ pedido: PedidoCancelado; accion: 'desempaquetado' | 'no_encontrado' } | null>(null)
  const [hecho, setHecho] = useState<string | null>(null)
  // 🔑 Bruno 12-dic (punto 6): «Pedidos cancelados» tiene dos vistas: Empaquetados (los pedidos de Tienda Nube) y A recibir (las ventas anuladas).
  const [subCancelados, setSubCancelados] = useState<'paquetes' | 'recibir'>(abrirARecibir ? 'recibir' : 'paquetes')
  const [ventanaVuelta, setVentanaVuelta] = useState<{ venta: VentaARecibir; accion: AccionVuelta } | null>(null)
  const clave = `${marca}|${vuelta}`
  useEffect(() => {
    let vivo = true
    leerListaDeStock(marca)
      .then((d) => { if (vivo) { setDatos({ ...d, clave }); setSeleccion(new Set()); setError(null) } })
      .catch((e) => { if (vivo) { setError(e instanceof Error ? e.message : 'No se pudo leer el stock.'); setDatos((x) => (x ? { ...x, clave } : x)) } })
    return () => { vivo = false }
  }, [marca, clave])
  const cargando = datos?.clave !== clave
  // Las columnas de depósito son las ubicaciones ACTIVAS que manda el servidor (Bruno 25-nov: «si se desactiva deja de aparecer»).
  const depositos = datos?.depositos
  const COLUMNAS = useMemo(() => columnasDe(marca, depositos), [marca, depositos])
  const prefs: Prefs = useMemo(() => normalizarPrefs(marca, prefsGuardadas, depositos), [marca, prefsGuardadas, depositos])

  const base = useMemo(() => filtrar(datos?.filas ?? [], { q, linea }), [datos, q, linea])
  const conteo = useMemo(() => contarVistas(base), [base])
  const enVista = useMemo(() => filtrar(base, { vista }), [base, vista])
  const filas: FilaStock[] = useMemo(() => ordenar(enVista, orden), [enVista, orden])
  const res = useMemo(() => resumen(enVista), [enVista])
  const pedidosCanc = useMemo(() => filtrarPedidos(datos?.pedidosCancelados ?? [], { q, linea }), [datos, q, linea])
  const pedidosCancDeLinea = useMemo(() => filtrarPedidos(datos?.pedidosCancelados ?? [], { linea }), [datos, linea])
  const aRecibir = useMemo(() => filtrarVentas(datos?.aRecibir ?? [], { q, linea }) as VentaARecibir[], [datos, q, linea])
  const aRecibirDeLinea = useMemo(() => filtrarVentas(datos?.aRecibir ?? [], { linea }), [datos, linea])
  const enCancelados = vista === 'bol'
  const enARecibir = enCancelados && subCancelados === 'recibir'
  const irACancelados = () => { setVista('bol'); setPorPedido(true); setSeleccion(new Set()) }
  const elegidas = filas.filter((f) => seleccion.has(f.id))
  const mirada = `${vista}|${q}|${linea}|${orden?.col ?? ''}|${orden?.dir ?? ''}`
  const mostrar = tanda.de === mirada ? tanda.n : DE_A

  const abrir = (f: FilaStock) => setFicha({ marca, prenda: { producto: f.producto, talle: f.talle, fila: f } })
  const aAjustar = (f: FilaStock): PrendaAAjustar => ({ linea: f.linea, producto: f.producto, talle: f.talle, sku: f.sku, barcode: f.barcode, nombre: f.nombre, talleNombre: f.talleNombre })
  // La de otra pestaña llega sin fila: cuando está la lista, la toma de ahí (lo apartado por pedidos sale de la fila).
  const filaDeFicha = ficha && (ficha.prenda.fila ?? (ficha.marca === marca ? datos?.filas.find((x) => x.producto === ficha.prenda.producto && x.talle === ficha.prenda.talle) ?? null : null))

  // 📱 En el celular la tarjeta lleva lo de `movilDe` aunque en la compu esa columna esté escondida (las columnas son de la compu).
  const angosta = usePantallaAngosta()
  const columnas = (angosta ? prefs.orden : prefs.visibles).map((k) => {
    const [titulo, ancho, ordena] = COLUMNAS[k]
    return { key: k, titulo, ancho, ordena, derecha: ['disp', 'est', 'ped', 'bol'].includes(k) || k.startsWith('dep:'), movil: movilDe(k) }
  })
  const numero = (n: number, fuerte = false) => <span style={{ fontWeight: fuerte ? 700 : 500, color: n < 0 ? 'var(--mo-danger-ink)' : n === 0 ? color.mut2 : color.ink }}>{n}</span>

  const celda = (f: FilaStock, k: string): React.ReactNode => {
    if (k === 'p') return <span title={f.nombre} style={estiloNombre}>{f.nombre}</span>
    if (k === 't') return <span title={f.talleNombre} style={{ color: color.ink2 }}>{f.talleNombre}</span>
    if (k === 'sku') return <span style={{ color: color.mut }}>{f.sku ?? '—'}</span>
    if (k === 'disp') return <BarraNivel n={f.disponible}>{numero(f.disponible, true)}</BarraNivel>
    if (k === 'est') return numero(f.estanteria)
    if (k.startsWith('dep:')) return numero(f.deps[k.slice(4)] ?? 0)
    if (k === 'ped') return f.enPedidos ? <span style={{ color: 'var(--mo-warning-ink)' }} title="Pedidos sin preparar">{f.enPedidos}</span> : <span style={{ color: color.mut2 }}>—</span>
    if (k === 'bol') return f.enBolsas ? <span style={{ color: color.ink2 }} title="Pedidos empaquetados que después se cancelaron">{f.enBolsas}</span> : <span style={{ color: color.mut2 }}>—</span>
    if (k === 'ult') return f.ultimo ? <span style={{ color: color.mut }} title={f.ultimo.ref ?? undefined}>{(NOMBRE_TIPO as Record<string, string>)[f.ultimo.tipo] ?? f.ultimo.tipo} · {cuandoCorto(f.ultimo.cuando)}</span> : <span style={{ color: color.mut2 }}>—</span>
    if (k === 'linea') return <span style={{ color: color.ink2 }}>{LINEA[f.linea] ?? f.linea}</span>
    return null
  }

  const acciones = (f: FilaStock) => {
    const menu: AccionMenu[] = [
      { key: 'ficha', label: 'Ver producto', icono: 'abrir', onClick: () => abrir(f) },
      ...(ajusta ? [{ key: 'ajustar', label: 'Ajustar', icono: 'conteo' as const, onClick: () => ajustar(aAjustar(f)) }] : []),
      { key: 'repo', label: 'Reposición ↗', icono: 'abrir', onClick: () => window.open('/reposicion', '_blank', 'noopener') },
      { key: 'etiq', label: 'Etiquetas ↗', icono: 'abrir', onClick: () => window.open('/etiquetas', '_blank', 'noopener') },
    ]
    return (
      <>
        <IconoFila label={ajusta ? 'Ajustar' : 'Sin permiso para ajustar'} apagado={!ajusta} onClick={() => ajusta && ajustar(aAjustar(f))}><Icono nombre="conteo" size={16} /></IconoFila>
        <MenuAcciones acciones={menu} etiqueta={`Más acciones del producto ${f.nombre} ${f.talleNombre}`} vertical alinear="izquierda" />
      </>
    )
  }

  // El aviso es de los pedidos de la tienda del menú (BDI ⛔ tiene líneas: el total).
  const sinVarianteAca = datos ? (linea ? datos.sinVariantePorTienda?.[linea] ?? 0 : datos.sinVariante) : 0
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: space[4] }}>
      {/* El título «Stock» lo pone el menú del ERP (`Erp.tsx`) arriba de las pestañas. */}
      {error && <Notice tone="danger" onClose={() => setError(null)}>{error}</Notice>}
      {hecho && <Notice tone="success" onClose={() => setHecho(null)}>{hecho}</Notice>}
      {!!sinVarianteAca && <Notice tone="warning">{u(sinVarianteAca)} de pedidos sin pagar con un SKU que no existe: no se reservan.</Notice>}

      <div style={{ display: 'flex', gap: space[3], flexWrap: 'wrap' }}>
        <TileResumen titulo="Disponible" valor={u(res.disponible)} oscuro />
        <TileResumen titulo="Físico" valor={u(res.estanteria)} nota={res.enPedidos ? `${res.enPedidos.toLocaleString('es-AR')} reservadas` : undefined} />
        {(res.enBolsas > 0 || pedidosCancDeLinea.length > 0 || aRecibirDeLinea.length > 0) && <TileResumen titulo="Pedidos cancelados" valor={u(res.enBolsas)} nota={`${pedidosCancDeLinea.length} ${pedidosCancDeLinea.length === 1 ? 'pedido' : 'pedidos'} ›`} onClick={irACancelados} />}
        {/* Darío 22-nov: «Negativos» y «Productos» ⛔ van en cuadros: repetían las pestañas (que ya tienen su número). */}
        {aCosto && aCosto.unidades > aCosto.sinCosto && <TileResumen titulo="Stock a costo" valor={`$ ${Math.round(aCosto.costo).toLocaleString('es-AR')}`} nota={aCosto.sinCosto ? `${aCosto.sinCosto.toLocaleString('es-AR')} u sin costo` : undefined} />}
      </div>

      <div style={{ background: color.surface, border: `1px solid ${color.line}`, borderRadius: 14, overflow: 'hidden' }}>
        <VistasLista vistas={VISTAS} valor={vista} conteo={conteo} onCambio={(k) => { setVista(k); setSeleccion(new Set()) }} />
        {enCancelados && <VistasLista vistas={[['paquetes', 'Empaquetados'], ['recibir', 'A recibir']]} valor={subCancelados} sinRojo={['paquetes', 'recibir']}
          conteo={{ paquetes: pedidosCanc.length, recibir: aRecibir.length }} onCambio={(k) => setSubCancelados(k === 'recibir' ? 'recibir' : 'paquetes')} />}
        <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', alignItems: 'center', padding: 12 }}>
          {enCancelados && !enARecibir && (
            <div role="radiogroup" aria-label="Ver" style={{ display: 'flex', background: color.bg2, borderRadius: 10, padding: 3, gap: 2 }}>
              {([[true, 'Por pedido'], [false, 'Por producto']] as const).map(([k, t]) => (
                <button key={t} type="button" role="radio" aria-checked={porPedido === k} onClick={() => setPorPedido(k)}
                  style={{ height: 'auto', border: 0, borderRadius: 8, padding: '5px 12px', fontSize: 13, fontFamily: 'inherit', cursor: 'pointer', background: porPedido === k ? color.surface : 'transparent', color: porPedido === k ? color.ink : color.mut, fontWeight: porPedido === k ? 600 : 500, boxShadow: porPedido === k ? '0 1px 2px rgba(16,24,40,.08)' : 'none' }}>{t}</button>
              ))}
            </div>
          )}
          <BuscadorLista valor={q} onCambio={setQ} etiqueta="Buscar en el stock" placeholder={enCancelados && (porPedido || enARecibir) ? 'Pedido, cliente o producto' : 'Nombre, SKU o código de barras'} />
          {!angosta && !(enCancelados && (porPedido || enARecibir)) && <PanelColumnas
            columnas={prefs.orden.map((k) => ({ key: k, titulo: COLUMNAS[k][0], visible: prefs.visibles.includes(k), fija: COLUMNAS[k][3] }))}
            onAlternar={(k) => setPrefs(alternarColumna(marca, prefs, k, depositos))}
            onMover={(k, d) => setPrefs(moverColumna(prefs, k, d))}
            onRestablecer={() => setPrefs({ ...normalizarPrefs(marca, null, depositos) })}
          />}
          <Button variant="outline" disabled={cargando} onClick={() => setVuelta((n) => n + 1)}>{cargando ? 'Leyendo…' : 'Actualizar'}</Button>
          {irA && ajusta && (
            <span style={{ marginLeft: 'auto', display: 'flex', gap: space[2] }}>
              <Button variant="soft" tone="brand" onClick={() => irA('ajustes', 'ajustes')}>Nuevo ajuste</Button>
              <Button variant="soft" tone="brand" onClick={() => irA('transferencias', 'mover')}>Transferir</Button>
            </span>
          )}
        </div>
        {enARecibir ? (
          cargando && !datos ? <div style={{ padding: space[6], color: color.mut }}>Leyendo…</div>
            : <ListaARecibir marca={marca} ventas={aRecibir} puede={desarma} onAbrir={(venta, accion) => setVentanaVuelta({ venta, accion })} />
        ) : enCancelados && porPedido ? (
          cargando && !datos ? <div style={{ padding: space[6], color: color.mut }}>Leyendo…</div>
            : <ListaPedidosCancelados pedidos={pedidosCanc} puede={desarma} onAbrir={(pedido, accion) => setVentana({ pedido, accion })} />
        ) : <>
        <ListaTrabajo
          columnas={columnas} filas={filas.slice(0, mostrar)} claveDe={(f) => f.id} celda={celda} acciones={acciones} anchoAcciones={72}
          seleccion={seleccion} onSeleccion={setSeleccion} orden={orden} onOrden={setOrden}
          activa={filaDeFicha?.id ?? null} onAbrir={abrir} etiquetaFila={(f) => `el producto ${f.nombre} ${f.talleNombre}`}
          vacio={!cargando && datos ? (
            <div style={{ padding: space[6] }}>
              <EmptyState title={q ? `Ningún producto coincide con «${q}».` : 'No hay productos en esta vista.'} />
              {vista !== 'todo' && <div style={{ textAlign: 'center' }}><Button variant="outline" onClick={() => setVista('todo')}>Ver todo</Button></div>}
            </div>
          ) : null}
        />
        {filas.length > mostrar && (
          <div style={{ padding: 12, textAlign: 'center', borderTop: `1px solid ${color.bg2}` }}>
            <Button variant="outline" onClick={() => setTanda({ de: mirada, n: mostrar + DE_A })}>Mostrar {Math.min(DE_A, filas.length - mostrar).toLocaleString('es-AR')} más</Button>
          </div>
        )}
        <div style={{ padding: '8px 16px', fontSize: font.sm, color: color.mut, borderTop: `1px solid ${color.bg2}` }}>
          {cargando && !datos ? 'Leyendo…' : `${Math.min(mostrar, filas.length).toLocaleString('es-AR')} de ${filas.length.toLocaleString('es-AR')}`}
          {datos && <> · {datos.pedidos.toLocaleString('es-AR')} pedidos sin pagar{datos.pedidosLeidosEn ? `, leídos ${cuandoCorto(datos.pedidosLeidosEn)}` : ''}</>}
        </div>
        </>}
      </div>

      <BarraSeleccion cuantas={elegidas.length} onSoltar={() => setSeleccion(new Set())}>
        <span style={{ color: '#cbd5e1', fontVariantNumeric: 'tabular-nums' }}>{u(elegidas.reduce((a, f) => a + Math.max(0, f.disponible), 0))} disponibles</span>
        <AccionSeleccion icono="bajar" onClick={() => bajarCsv(elegidas, marca, COLUMNAS)}>Exportar</AccionSeleccion>
      </BarraSeleccion>

      {ventana && datos && (
        <VentanaPedidoCancelado
          key={`${ventana.pedido.tienda}/${ventana.pedido.tn_id}/${ventana.accion}`} marca={marca} pedido={ventana.pedido} accion={ventana.accion}
          filas={datos.filas} depositos={datos.depositos.filter(vendeDesde)} usuario={usuario} onCerrar={() => setVentana(null)}
          onHecho={(m) => { setVentana(null); setHecho(m); setVuelta((n) => n + 1) }}
        />
      )}

      {ventanaVuelta && datos && (
        <VentanaARecibir
          key={`${ventanaVuelta.venta.id}/${ventanaVuelta.accion}`} marca={marca} venta={ventanaVuelta.venta} accion={ventanaVuelta.accion}
          depositos={datos.depositos.filter(vendeDesde)} usuario={usuario} onCerrar={() => setVentanaVuelta(null)}
          onHecho={(m) => { setVentanaVuelta(null); setHecho(m); setVuelta((n) => n + 1) }}
        />
      )}

      {ficha && (
        // 18-nov (Darío): tocar un producto abre DIRECTO sus movimientos (la ficha del costado repetía la lista).
        <HistorialPrenda
          key={`${ficha.marca}/${ficha.prenda.producto}/${ficha.prenda.talle}`} marca={ficha.marca} producto={ficha.prenda.producto} talle={ficha.prenda.talle}
          datos={filaDeFicha} onCerrar={() => setFicha(null)}
        />
      )}
    </div>
  )
}
