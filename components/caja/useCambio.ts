'use client'

/**
 * El CAMBIO de la Caja, en un solo lugar: lo usan el POS (`CajaPOS`, modo «Cambios») y la pantalla del ERP (`CambioCaja`).
 * ⛔ Reglas copiadas: el importe de lo que se lleva es `renglones`, la prenda repetida es `exigirDevolucion`, la diferencia y el
 * cobro con el descuento de la forma de pago son los de `lib/erp/venta.core.js` (los mismos que rearma el servidor).
 *
 * Tres orígenes de lo que se devuelve (Bruno, 27-oct):
 *  - `erp`: una venta del ERP (la ficha); el motor ata el cambio a ella.
 *  - `gn`: una venta de Gestión Nube (la ven del espejo); el servidor pone lo que se pagó por unidad y frena devolver de más.
 *  - `suelto`: sin ticket. Lo que se pagó lo escribe la cajera y la encargada autoriza con su PIN.
 *  - `varias`: VARIAS ventas del ERP en un cambio (Bruno 7-dic, «el punto intermedio»): cada producto se elige desde SU venta y el
 *    cambio ⛔ se cuelga de ninguna; el motor pone lo que se pagó y controla lo ya cambiado línea por línea. Misma marca, ⛔ de prueba.
 * Los dos últimos son de la línea que ya vende por el ERP (`config.erp_lineas`, por su corte: Stunned 28-oct, BDI 15/16-nov,
 * Zattia 23-nov), ⛔ «sólo Stunned»: el servidor decide igual con la línea del PRODUCTO (`marcaDelCambio`). Un cambio es de UNA marca.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { baseParaMonto, cuentaDeMedio, renglones } from '@/lib/caja/core.core.js'
import { aNumero } from '@/lib/caja/textos'
import { medioDeForma, respuestasDe, type FormaCaja } from '@/lib/caja/formas'
import { hoyIso } from '@/lib/fechas/dia'
import { exigirDevolucion } from '@/lib/caja/repetida.core.js'
import { bikiniDePartes, conjuntoIncompleto, conjuntosConPieza, piezasSueltas, precioDeParte, tallesDeParte, type ConjuntoCaja } from '@/lib/caja/conjuntos.core.js'
import type { Config, Stock, Variante } from '@/lib/caja/cliente'
import { ventaFueraDePlazo } from '@/lib/erp/cambio-envio.core.js'
import { buscarVentas, cambiarVenta, leerFichaDeVenta, leerSaldo, leerVentaGnCambio, verificarPin, type ConjuntoDeVenta, type CruceCambio, type FichaDeVenta, type MarcaErp, type PagoMp, type SalidaCambio, type VentaGnCambio, type VentaPropia } from '@/lib/erp/cliente'
import { cobroDelCambio, diferenciaDeCambio, diferenciaDeCambioSuelto, filasDeLaDiferencia, MOTIVO_MIN, nuevasDelCambio } from '@/lib/erp/venta.core.js'
import type { ComprobanteCambio } from '@/lib/caja/ticket'
import { deVentas } from '@/lib/erp/ticket-erp'
import { ETIQUETA_LINEA, esStunned as skuEsStunned, type Linea } from '@/lib/lineas'

export type MedioCambio = FormaCaja
export const MEDIOS_CAMBIO: MedioCambio[] = ['efectivo', 'transferencia', 'debito', 'credito', 'credito_otra']
/** Un pago de la diferencia, como los de «Varios pagos» de la venta: la forma de pago y lo que paga con ella (el último, el resto). */
export type PagoCambio = { medio: MedioCambio | null; base: string }
const CADA_MS = 5000

/** Una línea de la venta original: lo que vendió, lo que pagó por unidad y cuántas ya se cambiaron. */
export type Vendida = {
  clave: string; productId: number; sizeId: number; sku: string | null; nombre: string; talle: string
  cantidad: number; precio: number; cambiado: number
  /** Sólo en una venta del ERP: la línea y su importe exacto (la diferencia se cuenta con él). */
  lineaId?: string; importe?: number
  /** Sólo en una venta de Gestión Nube: la marca del producto (la pone el servidor). */
  linea?: string
  /** 🩱 La bikini de la que es parte (venta del ERP): sus partes van juntas en el cambio. */
  bikini?: { indice: number; nombre: string | null } | null
  /** Con varias ventas en el cambio: el número de SU venta (para agruparlas en pantalla). */
  ventaNumero?: number
  /** Las unidades de un CB cuyo producto todavía ⛔ llegó al local: ⛔ se cambian hasta que llegue (Bruno 24-dic). */
  enCamino?: { numero: number; cantidad: number }
}
export type Origen =
  | { tipo: 'gn'; id: string; numero: string | number; fecha: string | null; cliente: string | null; prueba: boolean }
  | OrigenErp
  | { tipo: 'varias'; ventas: OrigenErp[] }
  | { tipo: 'suelto' }
export type OrigenErp = { tipo: 'erp'; ventaId: string; numero: number; cliente: string | null; prueba: boolean; gnSaleId: string | null; marca: string; /** Ya tiene su propia factura: se cambia sola (Bruno 7-dic). */ facturada?: boolean }
/** ¿Lo que se devuelve sale de líneas de ventas del ERP (una o varias)? */
export const porLineas = (o: Origen | null | undefined): o is OrigenErp | Extract<Origen, { tipo: 'varias' }> => o?.tipo === 'erp' || o?.tipo === 'varias'
/** «#32100» o «#32100 · #32115»: el número con que se muestra el origen (vacío sin venta). */
export const numeroDeOrigen = (o: Origen): string => (o.tipo === 'suelto' ? '' : o.tipo === 'varias' ? o.ventas.map((v) => `#${v.numero}`).join(' · ') : `#${o.numero}`)

/**
 * Sumar otra venta del ERP al cambio (Bruno 7-dic): una sola marca y ⛔ de prueba (el motor ⛔ mezcla una de prueba con otras).
 * Las líneas se juntan (cada una con el número de su venta) y las bikinis también, cada una con SU índice.
 */
export function unirVentas(actual: VentaOriginal, nueva: VentaOriginal): VentaOriginal {
  if (!porLineas(actual.origen) || nueva.origen.tipo !== 'erp') throw new Error('Ya hay productos devueltos de otra venta o sin venta: sacalos antes de elegir esta venta.')
  const ventas = actual.origen.tipo === 'varias' ? actual.origen.ventas : [actual.origen]
  const n = nueva.origen
  if (ventas.some((v) => v.ventaId === n.ventaId)) return actual
  if (ventas.some((v) => v.marca !== n.marca)) throw new Error(`La venta #${n.numero} es de otra marca: un cambio es de una sola marca.`)
  if (n.prueba || ventas.some((v) => v.prueba)) throw new Error('Una venta de prueba se cambia sola, no junto con otras.')
  // 🔑 Bruno 7-dic: la venta con su propia factura se cambia SOLA (su cambio lleva la NC contra esa factura); el resto va al lote del mes.
  const facturada = n.facturada ? n : ventas.find((v) => v.facturada)
  if (facturada) throw new Error(`La venta #${facturada.numero} tiene factura: se cambia sola.`)
  const conNumero = (v: VentaOriginal, numero: number, desde: number) => v.vendidas.map((l) => ({ ...l, ventaNumero: numero, ...(l.bikini ? { bikini: { ...l.bikini, indice: l.bikini.indice + desde } } : {}) }))
  const previas = actual.conjuntos ?? []
  return {
    origen: { tipo: 'varias', ventas: [...ventas, n] },
    vendidas: [...(actual.origen.tipo === 'erp' ? conNumero(actual, actual.origen.numero, 0) : actual.vendidas), ...conNumero(nueva, n.numero, previas.length)],
    conjuntos: [...previas, ...(nueva.conjuntos ?? [])],
    fueraDePlazo: !!(actual.fueraDePlazo || nueva.fueraDePlazo),
  }
}
export type VentaOriginal = { origen: Origen; vendidas: Vendida[]; /** 🩱 Las bikinis de la venta (sólo la del ERP). */ conjuntos?: ConjuntoDeVenta[]; /** Pasaron más de 30 días: se cambia con el PIN de la encargada (Bruno 24-dic). */ fueraDePlazo?: boolean }
/**
 * Lo que devuelve. 🔑 De una bikini puede volver OTRO talle que el del ticket (Bruno 19-dic: «libertades en tema de talles» · «entra lo que
 * dice el escaneado»): `sizeId`/`talle` son los que VOLVIERON (entran al stock) y `vendida`/`sizeVendido`, la línea y el talle del ticket (la
 * plata, lo ya cambiado y qué bikini se completa). Cada talle que vuelve de una misma línea es un renglón aparte.
 */
export type Devuelta = { /** El precio ⛔ salió de la lista de la Caja: cuando llega, manda ella. */ precioProvisorio?: boolean; clave: string; /** La `clave` de la línea vendida (la propia, sin venta). */ vendida: string; sizeVendido: number; /** El talle del ticket, cuando ⛔ es el que volvió. */ ticket?: string; productId: number; sizeId: number; sku: string | null; nombre: string; talle: string; cantidad: number; precio: number | ''; lineaId?: string; /** La marca (cambio suelto). */ linea?: string; /** Con varias ventas: la de este producto. */ ventaNumero?: number }
/** `conjunto`: la parte de una bikini que se lleva entera; `parte`: la parte que sale SOLA en otro talle. En las dos, el precio es el de la bikini. */
export type Nueva = { variante: Variante; cantidad: number; precio: number | ''; /** Como en `Devuelta`. */ precioProvisorio?: boolean; conjunto?: { variant_id: number; n: number; nombre: string } | null; parte?: boolean; /** El stock del local al escanearla, para el «ÚLTIMA» del renglón (como en la venta, Bruno 30-nov). Sin él, el renglón ⛔ dice nada. */ stock?: Stock }
/** 🩱 Lo que la pantalla pregunta de una bikini: qué cambia de la que devuelve, o con qué otra parte se lleva una. */
export type PreguntaBikini =
  | { tipo: 'devuelve'; indice: number; nombre: string; clave: string; parte: string }
  | { tipo: 'lleva'; variante: Variante; opciones: ConjuntoCaja[]; stock?: Stock }
export type Hecho = { numero: number; cobrado: number; aFavor: number; /** Lo que la clienta dejó (desestimado con PIN). */ desestimado: number; saldo: number | null; ncPendiente: boolean; /** Lo que volvió y es Exclusivo online: ⛔ se exhibe (Bruno 22-dic). */ alDeposito?: string[]; /** Para imprimir (y reimprimir) el comprobante del cambio. */ comprobante: ComprobanteCambio }
export type Espera = { desde: string; monto: number; cruce: CruceCambio; recientes: PagoMp[]; /** La cuenta de Mercado Pago que mira (su nombre). */ cuentaMp: string | null }

const nuevoId = () => crypto.randomUUID()
export const claveDePrenda = (productId: number, sizeId: number) => `${productId}_${sizeId}`
/** Lo que vuelve de una línea vendida; con `v`, en el talle que volvió de verdad. */
const devueltaDe = (l: Vendida, cantidad: number, v: { size_id: number; talle: string } = { size_id: l.sizeId, talle: l.talle }): Devuelta => {
  const otro = v.size_id !== l.sizeId
  return {
    clave: otro ? `${l.clave}~${v.size_id}` : l.clave, vendida: l.clave, sizeVendido: l.sizeId, ...(otro ? { ticket: l.talle } : {}),
    productId: l.productId, sizeId: v.size_id, sku: otro ? null : l.sku, nombre: l.nombre, talle: v.talle, cantidad, precio: l.precio,
    ...(l.lineaId ? { lineaId: l.lineaId } : {}), ...(l.linea ? { linea: l.linea } : {}), ...(l.ventaNumero ? { ventaNumero: l.ventaNumero } : {}),
  }
}
const cuantasDe = (lista: Devuelta[], vendida: string) => lista.reduce((s, d) => s + (d.vendida === vendida ? d.cantidad : 0), 0)

/** Una venta de Gestión Nube (la vista `venta-gn-cambio`): lo que vendió de las marcas que ya cortaron y lo que se pagó por unidad. */
export function ventaDeGn(g: VentaGnCambio): VentaOriginal & { total: number } {
  return {
    origen: { tipo: 'gn', id: g.venta.id, numero: g.venta.numero, fecha: g.venta.fecha, cliente: g.venta.cliente, prueba: g.venta.prueba },
    vendidas: g.lineas.map((l) => ({ clave: claveDePrenda(l.product_id, l.size_id), productId: l.product_id, sizeId: l.size_id, sku: l.sku, nombre: l.nombre ?? `Producto ${l.product_id}`, talle: l.talle ?? String(l.size_id), cantidad: l.cantidad, precio: l.precio, cambiado: l.cambiado, linea: l.linea })),
    total: g.lineas.reduce((s, l) => s + l.precio * l.cantidad, 0),
    fueraDePlazo: ventaFueraDePlazo(g.venta.fecha),
  }
}

/** Una venta del ERP (su ficha): cada línea con lo que vale en el cambio (`importeCambio`: la lista, ⛔ el redondeo) y cuántas unidades ya se cambiaron. */
export function ventaDeFicha(f: FichaDeVenta): VentaOriginal & { total: number } {
  const conjuntos = f.conjuntos ?? []
  const bikiniDe = (pid: number, sid: number) => {
    const i = conjuntos.findIndex((c) => c.piezas.some((pz) => pz.product_id === pid && pz.size_id === sid))
    return i >= 0 ? { indice: i, nombre: conjuntos[i].nombre } : null
  }
  return {
    origen: { tipo: 'erp', ventaId: f.venta.id, numero: f.venta.numero, cliente: f.cliente?.nombre ?? null, prueba: f.venta.prueba, gnSaleId: f.venta.gnSaleId, marca: f.venta.marca, facturada: (f.facturas ?? []).some((x) => x.tipo === 'factura') },
    vendidas: f.lineas.filter((l) => l.cantidad > 0 && !l.devuelta).map((l) => { const importe = l.importeCambio ?? l.importe; return { clave: l.id, productId: Number(l.producto), sizeId: Number(l.talle), sku: l.sku, nombre: l.nombre ?? `Producto ${l.producto}`, talle: l.talleNombre ?? l.talle, cantidad: l.cantidad, precio: Math.round((importe / l.cantidad) * 100) / 100, cambiado: l.cambiado, lineaId: l.id, importe, bikini: bikiniDe(Number(l.producto), Number(l.talle)) } }),
    conjuntos,
    total: f.venta.total,
    fueraDePlazo: !f.venta.prueba && ventaFueraDePlazo(f.venta.ocurridaEn),
  }
}

/** Una venta que salió de la búsqueda: lo que se ve en la lista y cómo abrirla. */
export type FilaVenta = { clave: string; numero: string | number; cliente: string | null; fecha: string | null; total: number; rotulo: 'Areben Gestión' | 'Gestión Nube'; prueba: boolean; /** Más de 30 días: aparece bloqueada y se abre con el PIN de la encargada. */ fueraDePlazo?: boolean; abrir: () => Promise<VentaOriginal & { total: number }>; /** «Tienda Nube Stunned · 182»: la orden de la que salió. */ orden?: string | null; /** El cambio que se retira en el local: trae lo que devuelve y lo que se lleva. */ retira?: CambioARetirar | null; /** El CB cuyo producto todavía ⛔ llegó: la fila lo dice (Bruno 24-dic). */ enCamino?: CambioEnCamino | null }
/** Un cambio «Retira en el local» que ya está en el local (Bruno 22-dic). */
export type CambioARetirar = { id: string; numero: number; hasta: string; devuelve: { lineaId: string; cantidad: number }[]; lleva: { variante: Variante; cantidad: number; stock: Stock }[] }
/** Un CB «Retira en el local» en curso cuyo producto todavía ⛔ está en el local. */
export type CambioEnCamino = { numero: number; devuelve: { lineaId: string; cantidad: number }[] }
/** La venta con las unidades de ese CB marcadas: el resto de la venta se cambia igual. */
export const conEnCamino = <T extends VentaOriginal>(v: T, c: CambioEnCamino | null | undefined): T => (c ? { ...v, vendidas: v.vendidas.map((l) => { const d = c.devuelve.find((x) => x.lineaId === l.lineaId); return d ? { ...l, enCamino: { numero: c.numero, cantidad: d.cantidad } } : l }) } : v)

/**
 * Buscar la venta original: del ERP por número, orden de Tienda Nube, CB o cliente (los números se pisan: ⛔ se elige sola) y, con `gn` (alguna línea de `lineas` ya cortó) y un número, también la de
 * Gestión Nube con ese número. `lineas`: sólo las ventas de ESAS líneas —el POS, con las de su Caja que ya cortaron, y la pantalla
 * del ERP, con la tienda del menú (Bruno, 30-oct: mirando Stunned ofrecía ventas de Zattia)—; sin `lineas` (BDI), todas. De la de
 * Gestión Nube quedan sólo los productos de esas líneas (el servidor ya dejó sólo las cortadas). Devuelve las filas y, aparte, por
 * qué no se encontró la de Gestión Nube (para decirlo).
 */
export async function buscarVentasDelCambio(store: MarcaErp, texto: string, { gn, lineas }: { gn: boolean; lineas?: readonly string[] }): Promise<{ filas: FilaVenta[]; aviso: string | null }> {
  const filas: FilaVenta[] = []
  let aviso: string | null = null
  const t = texto.trim()
  let vieja: VentaGnCambio | null = null
  if (gn && /^\d{1,12}$/.test(t)) {
    try {
      const leida = await leerVentaGnCambio(t, store)
      const deAca = lineas ? leida.lineas.filter((l) => lineas.includes(l.linea)) : leida.lineas
      if (!deAca.length) throw new Error(`La venta ${leida.venta.numero} de Gestión Nube no tiene productos de ${(lineas ?? []).map((l) => ETIQUETA_LINEA[l as Linea] ?? l).join(' ni de ')}.`)
      vieja = { ...leida, lineas: deAca }
    } catch (e) {
      aviso = e instanceof Error ? e.message : null
    }
  }
  const r = await buscarVentas(store, { q: t, desde: '', hasta: '', orden: true })
  if (vieja) {
    // 🔑 UNA vez cada venta (Bruno 24-dic): las tablas del sistema anterior tienen copia de TODAS las de Areben Gestión, con el precio de
    // lista ⇒ salía dos veces con dos totales. Queda la de Areben Gestión; la vieja, sólo por los productos que ⛔ están allá (Stunned antes
    // de su corte). Si se buscó por el id viejo, la de Areben Gestión se busca por su número.
    const id = String(vieja.venta.id), numero = String(vieja.venta.numero)
    const esCopia = (v: VentaPropia) => v.copia === id
    if (!r.ventas.some(esCopia) && numero !== t) r.ventas.push(...(await buscarVentas(store, { q: numero, desde: '', hasta: '' })).ventas.filter(esCopia))
    const marcas = new Set(r.ventas.filter((v) => esCopia(v) && !v.prueba).map((v) => v.marca as string))
    const faltan = vieja.lineas.filter((l) => !marcas.has(l.linea))
    if (faltan.length) {
      const g = ventaDeGn({ ...vieja, lineas: faltan })
      const o = g.origen as Extract<Origen, { tipo: 'gn' }>
      filas.push({ clave: `gn-${o.id}`, numero: o.numero, cliente: o.cliente, fecha: o.fecha, total: g.total, rotulo: 'Gestión Nube', prueba: o.prueba, fueraDePlazo: g.fueraDePlazo, abrir: async () => g })
    }
  }
  // 🔴 Con la línea cortada (`gn`), una venta del ERP DE PRUEBA es la copia del paralelo de una de GN: cambiarla ⛔ movería el
  // stock (revisión 10-nov). Se ofrece sólo la de Gestión Nube; el servidor también la frena (`cambiarVentaPropia`).
  for (const v of r.ventas.filter((x) => x.tipo === 'venta' && x.estado === 'confirmada' && (!lineas || lineas.includes(x.marca)) && !(gn && x.prueba))) {
    filas.push({ clave: `erp-${v.id}`, numero: v.numero, cliente: v.cliente, fecha: v.ocurridaEn, total: v.total, rotulo: 'Areben Gestión', prueba: v.prueba, fueraDePlazo: !v.prueba && !v.retira && ventaFueraDePlazo(v.ocurridaEn), orden: v.ordenTn ? `Tienda Nube ${ETIQUETA_LINEA[v.marca as Linea] ?? v.marca} · ${v.ordenTn}` : null, retira: v.retira ?? null, enCamino: v.enCamino ?? null, abrir: async () => conEnCamino(ventaDeFicha(await leerFichaDeVenta(store, v.id)), v.enCamino) })
  }
  return { filas, aviso: filas.length ? null : aviso ?? 'No hay ventas con esa búsqueda.' }
}

type Entrada = {
  store: MarcaErp
  config: Config | null
  /** El precio de la etiqueta de la prenda (la regla de la Caja: `precioDeCaja`), o null si todavía no está. */
  precioDe: (v: Variante) => number | null
  /** ¿La prenda es de Stunned? (la misma pregunta que el precio). */
  esStunned: (v: Variante) => boolean
  /** ¿La prenda está en la oferta de su línea? La misma pregunta que la venta: su diferencia paga el % de la prenda (Bruno, 3-nov). */
  enOferta?: (v: Variante) => boolean
  /** Del POS: el stock del local de la otra parte de una bikini que se lleva (la escaneada ya lo trae). Sin esto, ese renglón ⛔ avisa. */
  stockDe?: (v: Variante) => Promise<Stock | null>
  /** Del POS: lo que se lleva deja el local en 0 ⇒ suena «Última», como en la venta (Bruno 30-nov). Para la bikini, que entra desde la pregunta. */
  alQuedarUltima?: () => void
  /** Las categorías de la prenda (las promos por categoría, como en la venta). Sin esto, sólo las promos sin categoría. */
  categoriasDe?: (productId: number) => string[]
  /** «Cambiar en el local» de una FALLA (parte 6c): lo que vuelve va a «Fallado» (lo hace el motor). */
  fallaId?: string | null
  /** Hay promo bancaria de crédito HOY (la Agenda, como en la venta): el crédito va con su descuento. */
  promoCreditoHoy?: boolean
}

/** La forma de pago del único pago (ya se miró que está). */
const p0 = (pagos: PagoCambio[]) => pagos[0].medio as MedioCambio

/** La lista con esa devuelta sumada (la del mismo talle de la misma línea crece; la otra se agrega). */
const sumarDevuelta = (lista: Devuelta[], una: Devuelta): Devuelta[] =>
  lista.some((d) => d.clave === una.clave) ? lista.map((d) => (d.clave === una.clave ? { ...d, cantidad: d.cantidad + una.cantidad } : d)) : [...lista, una]

/** ¿Lo que se lleva deja el local sin esa prenda? La misma cuenta que el renglón de la venta (`quedan <= 0`). */
export const esUltima = (stock: Stock | undefined, cantidad: number) => !!stock && stock.local - cantidad <= 0

/** Cómo se nombra una línea en un aviso. */
const nombreDe = (l: string) => ETIQUETA_LINEA[l as Linea] ?? l

export function useCambio({ store, config, precioDe, esStunned, enOferta, stockDe, alQuedarUltima, categoriasDe, promoCreditoHoy = false, fallaId = null }: Entrada) {
  /** Las líneas de esta Caja que ya venden por el ERP (su corte): las únicas que cambian sin venta del ERP. Sin config, ninguna. */
  const erpLineas = useMemo(() => config?.erp_lineas ?? [], [config])
  /** La marca de una prenda en esta Caja (la de Zattia trae a Stunned de la mano). */
  const lineaDe = (v: Variante): Linea => (store === 'bdi' ? 'bdi' : esStunned(v) ? 'stunned' : 'zattia')
  const [venta, setVenta] = useState<VentaOriginal | null>(null)
  const [devueltas, setDevueltas] = useState<Devuelta[]>([])
  const [nuevas, setNuevas] = useState<Nueva[]>([])
  // 🔑 El cobro de la diferencia, como el de una VENTA (Bruno 7-dic): una forma de pago o «Varios pagos», y la pregunta de las 6 cuotas.
  const [pagos, setPagos] = useState<PagoCambio[]>([{ medio: null, base: '' }])
  const [varios, setVarios] = useState(false)
  const [seisCuotas, setSeisCuotas] = useState<boolean | null>(null)
  /** Con UNA forma de pago: cuál (lo de siempre). */
  const medio: MedioCambio | '' = (!varios && pagos[0]?.medio) || ''
  const setMedio = (m: MedioCambio | '') => { setVarios(false); setPagos([{ medio: m || null, base: '' }]); setSeisCuotas(null) }
  const [clienta, setClienta] = useState({ doc: '', nombre: '', whatsapp: '' })
  const [espera, setEspera] = useState<Espera | null>(null)
  const [comprobante, setComprobante] = useState('')
  /** El saldo a favor de la clienta (por DNI) y si se usa para pagar la diferencia. */
  const [saldo, setSaldo] = useState<{ doc: string; monto: number } | null>(null)
  const [usaSaldo, setUsaSaldo] = useState(false)
  /** La encargada que autoriza el cambio sin ticket: quién y su PIN (sólo en memoria). */
  const [encargada, setEncargada] = useState({ persona: '', pin: '' })
  /** Bruno (14-nov): la clienta DEJA lo que queda a favor ⇒ ⛔ se guarda saldo ni se pide la clienta, pero sí el PIN de la encargada. */
  const [desestima, setDesestima] = useState(false)
  /** 🎁 Bruno (21-dic): «Bonificar la diferencia» ⇒ la diferencia ENTERA en $0, con el PIN de la encargada y el motivo (obligatorio). */
  const [bonifica, setBonifica] = useState(false)
  const [motivoBonifica, setMotivoBonifica] = useState('')
  const [id, setId] = useState(nuevoId)
  /** El cambio que está en pantalla (para descartar la respuesta de uno que ya ⛔ está) y si la ventana pide la lista larga. */
  const idVivo = useRef<string | null>(id)
  const verTodos = useRef(false)
  /** 🩱 La pregunta abierta de una bikini, y lo que ya se contestó de cada bikini de la venta («completa» o «otro talle»). */
  const [preguntaBikini, setPreguntaBikini] = useState<PreguntaBikini | null>(null)
  const [decididas, setDecididas] = useState<Record<number, 'completa' | 'talle'>>({})
  const [retiro, setRetiro] = useState<CambioARetirar | null>(null)
  /** Lo que tiene que devolver el que se retira en el local; `faltaEscanear` = lo que todavía ⛔ pasó por el lector. */
  const [porEscanear, setPorEscanear] = useState<Devuelta[]>([])
  /** Lo reservado para llevar que ya pasó por el lector, por producto y talle: escanearlo CONFIRMA, ⛔ agrega otra unidad (Bruno 22-dic). */
  const [llevaLeido, setLlevaLeido] = useState<Record<string, number>>({})
  /** Etiqueta rota (Bruno 24-dic): en qué paso del CB se está eligiendo a mano, y qué entró así (⛔ dice «Escaneado»). Cada paso se pide de nuevo. */
  const [aMano, setAMano] = useState<1 | 2 | null>(null)
  const [elegidas, setElegidas] = useState<string[]>([])
  /** El CB que se dejó por un cambio común: lo cancela el servidor AL REGISTRAR, junto con el cambio (Bruno 24-dic). Saliendo, sigue como estaba. */
  const [cancela, setCancela] = useState<CambioARetirar | null>(null)
  /** Lo que vino en vez de lo pedido y está en la misma venta: con esto se ofrece seguir como cambio común. */
  const [otraCosa, setOtraCosa] = useState<Variante | null>(null)
  const limpiarCB = () => { setAMano(null); setElegidas([]); setCancela(null); setOtraCosa(null) }
  const claveLleva = (v: Variante) => `${v.product_id}/${v.size_id}`
  const reservada = (v: Variante) => retiro?.lleva.find((x) => claveLleva(x.variante) === claveLleva(v)) ?? null
  const llevaEscaneada = (v: Variante) => { const r = reservada(v); return !!r && (llevaLeido[claveLleva(v)] ?? 0) >= r.cantidad }
  const faltaEscanear = retiro ? porEscanear.flatMap((d) => { const n = d.cantidad - (devueltas.find((x) => x.clave === d.clave)?.cantidad ?? 0); return n > 0 ? [{ ...d, cantidad: n }] : [] }) : []
  const [hecho, setHecho] = useState<Hecho | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Cada sondeo fallido suma una vuelta: el MISMO error no cambia el estado y el efecto no se volvería a armar.
  const [, setVuelta] = useState(0)
  const [trabajando, setTrabajando] = useState(false)

  const origen = venta?.origen ?? null
  const tipo = origen?.tipo ?? null
  const vendidas = useMemo(() => venta?.vendidas ?? [], [venta])
  /** 🩱 Las partes que vuelven sueltas (de una bikini a medias): las que pueden salir en otro talle. Regla de `conjuntos.core.js`. */
  const sueltas = useMemo(() => piezasSueltas(porLineas(venta?.origen) ? venta?.conjuntos ?? [] : null, devueltas.map((d) => ({ product_id: d.productId, size_id: d.sizeVendido, cantidad: d.cantidad, volvio: d.sizeId })), config?.conjuntos), [venta, devueltas, config])
  /** La marca del cambio: la de la venta del ERP o, suelto, la de lo que devuelve (el saldo de la clienta es de esa marca). */
  const lineaDelCambio: string | null = origen?.tipo === 'erp' ? origen.marca : origen?.tipo === 'varias' ? origen.ventas[0].marca : devueltas.find((d) => d.linea)?.linea ?? null

  async function correr(fn: () => Promise<void>, fallo: string) {
    setTrabajando(true)
    try {
      await fn()
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : fallo)
    } finally {
      setTrabajando(false)
    }
  }

  /**
   * El precio de lo escaneado: el de la lista de esta compu y, si ⛔ está, el que trajo el escaneo (#cd9acd08, como la venta).
   * 🔴 26-dic: sin esto quedaba vacío y «Continuar al cobro» apagado. Lo que ⛔ salió de la lista es PROVISORIO: cuando la lista
   * llega, manda ella (puede traer la oferta). Lo que escribe la cajera ⛔ se pisa.
   */
  const precioInicial = (v: Variante, stock?: Stock): { precio: number | ''; precioProvisorio?: boolean } => {
    const deLista = precioDe(v)
    return deLista != null ? { precio: deLista } : { precio: stock?.precio && stock.precio > 0 ? stock.precio : '', precioProvisorio: true }
  }
  const varianteDevuelta = (d: Devuelta): Variante => ({ product_id: d.productId, size_id: d.sizeId, product_name: d.nombre, size_name: d.talle, sku: d.sku, barcode: null })
  useEffect(() => {
    const hayDevueltas = devueltas.some((d) => d.precioProvisorio && precioDe(varianteDevuelta(d)) != null)
    const hayNuevas = nuevas.some((n) => n.precioProvisorio && precioDe(n.variante) != null)
    // Esperando la transferencia ⛔ se toca: el monto que se pidió es ése.
    if (espera || trabajando || (!hayDevueltas && !hayNuevas)) return
    const t = setTimeout(() => {
      if (hayDevueltas) setDevueltas((xs) => xs.map((d) => { const p = d.precioProvisorio ? precioDe(varianteDevuelta(d)) : null; return p != null ? { ...d, precio: p, precioProvisorio: false } : d }))
      if (hayNuevas) setNuevas((xs) => xs.map((n) => { const p = n.precioProvisorio ? precioDe(n.variante) : null; return p != null ? { ...n, precio: p, precioProvisorio: false } : n }))
    }, 0)
    return () => clearTimeout(t)
  })

  function empezarDeNuevo() {
    limpiarCB()
    setRetiro(null)
    setVenta(null)
    setDevueltas([])
    setNuevas([])
    setMedio('')
    setClienta({ doc: '', nombre: '', whatsapp: '' })
    setEspera(null)
    setComprobante('')
    setSaldo(null)
    setUsaSaldo(false)
    setEncargada({ persona: '', pin: '' })
    setDesestima(false)
    setBonifica(false)
    setMotivoBonifica('')
    setPreguntaBikini(null)
    setDecididas({})
    const nuevo = nuevoId()
    idVivo.current = nuevo
    verTodos.current = false
    setId(nuevo)
  }

  /** Con una venta elegida (gn o erp) no se devuelve de más: la regla de la Caja, contando lo ya cambiado. */
  function validar(v: VentaOriginal | null, lista: Devuelta[]) {
    const marcas = [...new Set(lista.map((d) => d.linea).filter((l): l is string => !!l))]
    if (marcas.length > 1) throw new Error(`Este cambio mezcla productos de ${marcas.map(nombreDe).join(' y de ')}: un cambio es de una sola marca.`)
    if (!v || v.origen.tipo === 'suelto') return
    const como = (x: { productId: number; sizeId: number; cantidad: number; nombre: string; talle: string }) => ({ product_id: x.productId, size_id: x.sizeId, cantidad: x.cantidad, nombre: x.nombre, talle: x.talle })
    exigirDevolucion({
      vendidas: v.vendidas.map(como),
      yaDevueltas: v.vendidas.map((x) => como({ ...x, cantidad: x.cambiado })),
      // Contra el ticket: el talle vendido, aunque haya vuelto otro.
      devuelve: lista.map((d) => como({ ...d, sizeId: d.sizeVendido, talle: d.ticket ?? d.talle })),
    })
    // El motor lo frena igual (`CAMBIO_EN_CURSO`): acá se dice al escanear, ⛔ al registrar.
    for (const l of v.vendidas) if (l.enCamino && cuantasDe(lista, l.clave) + l.cambiado + l.enCamino.cantidad > l.cantidad) throw new Error(`${l.nombre} · ${l.talle} es del CB-${l.enCamino.numero}: lo que se lleva todavía no está en el local.`)
  }

  /** Elegir la venta original sin devolver nada todavía (la pantalla del ERP marca después, producto por producto). */
  function elegirVenta(v: VentaOriginal) {
    setDevueltas([])
    setNuevas([])
    setDecididas({})
    setPreguntaBikini(null)
    setVenta(v)
  }

  /** Abrir el CB que se retira en el local: lo que se lleva queda cargado; lo que devuelve se ESCANEA (Bruno 22-dic: «tiene que verificarse que sea el correcto»). */
  function abrirRetiro(v: VentaOriginal, r: CambioARetirar) {
    const lista = r.devuelve.flatMap((d) => { const l = v.vendidas.find((x) => x.lineaId === d.lineaId); return l ? [devueltaDe(l, d.cantidad)] : [] })
    validar(v, lista)
    limpiarCB()
    setDecididas({})
    setPreguntaBikini(null)
    setVenta(v)
    setDevueltas([])
    setPorEscanear(lista)
    setLlevaLeido({})
    setNuevas(r.lleva.map((x) => ({ variante: x.variante, cantidad: x.cantidad, precio: precioDe(x.variante) ?? '', stock: x.stock })))
    setRetiro(r)
  }

  /** Devuelve otra cosa que la pedida ⇒ cambio común de la misma venta, con lo que trajo ya cargado. El CB se cancela al registrar. */
  function seguirComun() {
    if (!retiro || !otraCosa) return
    devolverTalle(otraCosa)
    setCancela(retiro)
    setRetiro(null)
    setPorEscanear([])
    setNuevas([])
    setLlevaLeido({})
    setAMano(null)
    setOtraCosa(null)
    setError(null)
  }

  /** Lo que falta escanear de lo que devuelve, elegido a mano (con «Elegir a mano» ya tocado). */
  function elegirDevuelta(d: Devuelta) {
    if (aMano !== 1) return
    devolverTalle({ product_id: d.productId, size_id: d.sizeId, product_name: d.nombre, size_name: d.talle, sku: d.sku, barcode: null } as Variante, d.vendida)
    setElegidas((xs) => [...xs, d.clave])
  }

  /**
   * 🩱 Bruno 21/22-nov: de una bikini, una parte sola vuelve SÓLO por otro talle de la misma parte; si no, vuelve la bikini completa.
   * Cuando lo devuelto deja una bikini a medias y todavía no se contestó, se pregunta cuál de las dos es.
   */
  function preguntarBikini(v: VentaOriginal | null, lista: Devuelta[], ya: Record<number, 'completa' | 'talle'> = decididas) {
    if (!v || !porLineas(v.origen) || !v.conjuntos?.length) return
    for (const [i, c] of v.conjuntos.entries()) {
      if (ya[i]) continue
      const vuelve = c.piezas.map((pz) => lista.filter((d) => d.productId === pz.product_id && d.sizeVendido === pz.size_id).reduce((s, d) => s + d.cantidad, 0) / (pz.cantidad || 1))
      if (!vuelve.some((k) => k > 0) || vuelve.every((k) => k === vuelve[0])) continue
      const d = lista.find((x) => x.cantidad > 0 && c.piezas.some((pz) => pz.product_id === x.productId && pz.size_id === x.sizeVendido))
      if (!d) continue
      setPreguntaBikini({ tipo: 'devuelve', indice: i, nombre: c.nombre ?? 'La bikini', clave: d.clave, parte: `${d.nombre} · ${d.talle}` })
      return
    }
  }

  /** 🩱 Los talles que existen de una parte de bikini (catálogo de la Caja); [] si el producto ⛔ es parte de ninguna. */
  const tallesDe = (productId: number) => tallesDeParte(config?.conjuntos, productId)
  /** ¿De esta línea puede volver otro talle? La parte de una bikini de la venta; de Gestión Nube (⛔ se sabe qué iba junto), toda parte. */
  const conTalleLibre = (l: Vendida) => (porLineas(venta?.origen) ? !!l.bikini : venta?.origen.tipo === 'gn' && tallesDe(l.productId).length > 0)

  /** La línea de la venta de la que sale lo que volvió: la pedida, la del mismo talle o —parte de una bikini— la misma parte en otro talle. */
  function lineaDeLoQueVuelve(v: Variante, pedida?: string): Vendida {
    const mismas = vendidas.filter((l) => l.productId === v.product_id)
    const queda = (l: Vendida) => l.cantidad - l.cambiado > cuantasDe(devueltas, l.clave)
    const otroTalle = (l: Vendida) => conTalleLibre(l) && tallesDe(l.productId).some((t) => t.size_id === v.size_id)
    const sirve = (l: Vendida) => l.sizeId === v.size_id || otroTalle(l)
    const l = mismas.find((x) => x.clave === pedida && queda(x) && sirve(x)) ?? mismas.find((x) => x.sizeId === v.size_id && queda(x)) ?? mismas.find((x) => queda(x) && otroTalle(x))
      // Ya volvieron todas: la regla de siempre dice cuántas son (`exigirDevolucion`).
      ?? mismas.find(sirve)
    if (!l) throw new Error(`${v.product_name} (${v.size_name}) no está en esa venta: no se puede devolver con este ticket.`)
    return l
  }

  /** Vuelve una unidad, en el talle escaneado (o elegido). `pedida`: la línea de la otra parte de la bikini que se está devolviendo. */
  function devolverTalle(v: Variante, pedida?: string) {
    const una = devueltaDe(lineaDeLoQueVuelve(v, pedida), 1, { size_id: v.size_id, talle: v.size_name })
    const lista = sumarDevuelta(devueltas, una)
    validar(venta, lista)
    setDevueltas(lista)
    setPreguntaBikini(null)
    preguntarBikini(venta, lista)
  }

  /** UNA unidad de ese renglón volvió en otro talle que el anotado. */
  function corregirTalle(clave: string, size_id: number) {
    const d = devueltas.find((x) => x.clave === clave)
    const l = vendidas.find((x) => x.clave === d?.vendida)
    const t = size_id === l?.sizeId ? { size_id, talle: l.talle } : tallesDe(d?.productId ?? 0).find((x) => x.size_id === size_id)
    if (!d || !l || !t || d.sizeId === size_id) return
    const una = devueltaDe(l, 1, t)
    // En su lugar: con una sola unidad, el renglón cambia de talle sin moverse.
    const i = devueltas.indexOf(d)
    const lista = devueltas.some((x) => x.clave === una.clave)
      ? sumarDevuelta(devueltas, una).flatMap((x) => (x.clave !== clave ? [x] : x.cantidad > 1 ? [{ ...x, cantidad: x.cantidad - 1 }] : []))
      : [...devueltas.slice(0, i), ...(d.cantidad > 1 ? [{ ...d, cantidad: d.cantidad - 1 }] : []), una, ...devueltas.slice(i + 1)]
    validar(venta, lista)
    setDevueltas(lista)
  }

  /** Cuántas vuelven de una línea vendida (la tabla de ERP › Caja): suma en el talle del ticket y saca primero lo último que entró. */
  function cambiarCantidadDeLinea(vendida: string, n: number) {
    const hay = cuantasDe(devueltas, vendida)
    const suyas = devueltas.filter((d) => d.vendida === vendida)
    const ultima = suyas[suyas.length - 1]
    if (n < hay && ultima) return cambiarCantidadDevuelta(ultima.clave, ultima.cantidad - 1)
    cambiarCantidadDevuelta(vendida, (devueltas.find((d) => d.clave === vendida)?.cantidad ?? 0) + (n - hay))
  }

  /** La línea de la otra parte de la bikini por la que se pregunta (la que falta para que vuelva completa). */
  const otraDeLaVenta: Vendida | null = (() => {
    const p = preguntaBikini
    if (!p || p.tipo !== 'devuelve') return null
    const d = devueltas.find((x) => x.clave === p.clave)
    const pz = venta?.conjuntos?.[p.indice]?.piezas.find((x) => !(d && x.product_id === d.productId && x.size_id === d.sizeVendido))
    if (!pz) return null
    const suyas = vendidas.filter((l) => l.productId === pz.product_id && l.sizeId === pz.size_id)
    return suyas.find((l) => l.bikini?.indice === p.indice) ?? suyas[0] ?? null
  })()

  /**
   * 🩱 Con la ventana de la bikini abierta, lo que llega del lector es la OTRA parte, con su talle real (Bruno 19-dic). false si ⛔ hay ventana.
   */
  function llegoOtraParte(v: Variante, stock?: Stock): false | 'ok' | 'pregunta' {
    const p = preguntaBikini
    if (!p) return false
    if (p.tipo === 'lleva') {
      llevarBikini(bikiniDePartes(p.opciones, p.variante, v), stock)
      return 'ok'
    }
    if (!otraDeLaVenta || otraDeLaVenta.productId !== v.product_id) throw new Error(`No es la otra parte de esta venta: ${v.product_name} · ${v.size_name}.`)
    devolverTalle(v, otraDeLaVenta.clave)
    return 'ok'
  }

  /** «Cambia el talle de esta parte»: vuelve sola; en «Lo que se lleva» sale la misma parte en otro talle. */
  function devolverSoloLaParte() {
    const p = preguntaBikini
    if (!p || p.tipo !== 'devuelve') return
    const ya = { ...decididas, [p.indice]: 'talle' as const }
    setDecididas(ya)
    setPreguntaBikini(null)
    preguntarBikini(venta, devueltas, ya)
  }

  /** Elegir una venta y llevar a la devolución las cantidades marcadas (1 por defecto en la pantalla que la elige). */
  function devolverDeVenta(nueva: VentaOriginal, cantidades: Record<string, number>) {
    const mismaVenta = venta && venta.origen.tipo === nueva.origen.tipo && JSON.stringify(venta.origen) === JSON.stringify(nueva.origen)
    // 🔑 Otra venta del ERP con productos ya devueltos de una del ERP: se SUMA al cambio (Bruno 7-dic). Con Gestión Nube o sin
    // venta, como antes: de a una.
    const queda = !devueltas.length || mismaVenta || !venta ? nueva : unirVentas(venta, nueva)
    const sumadas = queda.vendidas
      .filter((l) => (cantidades[l.clave] || 0) > 0)
      .map((l) => devueltaDe(l, (devueltas.find((d) => d.clave === l.clave)?.cantidad ?? 0) + cantidades[l.clave]))
    if (!sumadas.length) throw new Error('Marcá cuántas unidades devuelve.')
    const lista = [...devueltas.filter((d) => !sumadas.some((s) => s.clave === d.clave)), ...sumadas]
      .map((d) => { const l = queda.vendidas.find((x) => x.clave === d.vendida); return l?.ventaNumero ? { ...d, ventaNumero: l.ventaNumero } : d })
    validar(queda, lista)
    setVenta(queda)
    setDevueltas(lista)
    preguntarBikini(queda, lista)
  }

  /** La venta elegida, todavía sin nada devuelto: lo que vuelve se ESCANEA (Bruno 24-dic: «que se obligue a escanear cada parte»). */
  function tomarVenta(nueva: VentaOriginal) {
    const misma = venta && JSON.stringify(venta.origen) === JSON.stringify(nueva.origen)
    if (misma) return
    if (devueltas.length && venta) return sumarVenta(nueva)
    setDecididas({})
    setVenta(nueva)
  }

  /** La pantalla del ERP: «Agregar otra venta» suma la venta elegida al cambio sin sacar lo ya devuelto. */
  function sumarVenta(nueva: VentaOriginal) {
    if (!venta || !devueltas.length) return elegirVenta(nueva)
    const queda = unirVentas(venta, nueva)
    setDevueltas((xs) => xs.map((d) => { const l = queda.vendidas.find((x) => x.clave === d.vendida); return l?.ventaNumero ? { ...d, ventaNumero: l.ventaNumero } : d }))
    setVenta(queda)
  }

  /** Una prenda escaneada o tocada en el paso 1: de la venta elegida, o suelta (sin venta). */
  function devolverPrenda(v: Variante, conLector = true, stock?: Stock) {
    if (retiro) {
      const pedidas = porEscanear.map((d) => `${d.nombre} · ${d.talle}`).join(', ')
      const pedido = porEscanear.some((d) => d.productId === v.product_id && d.sizeId === v.size_id)
      // Está en la venta (y queda para cambiar): se ofrece seguir. Si ⛔ está, tampoco entra en un cambio común con este ticket.
      setOtraCosa(!pedido && vendidas.some((l) => l.productId === v.product_id && (l.sizeId === v.size_id || conTalleLibre(l)) && l.cantidad - l.cambiado > 0) ? v : null)
      if (!pedido) throw new Error(`No coincide: ${v.product_name} · ${v.size_name}. Devuelve ${pedidas}.`)
      if (!faltaEscanear.some((d) => d.productId === v.product_id && d.sizeId === v.size_id)) throw new Error(`${v.product_name} · ${v.size_name} ya está escaneado.`)
      if (!conLector && aMano !== 1) throw new Error('Escanear la etiqueta del producto que devuelve.')
      if (!conLector) setElegidas((xs) => [...xs, porEscanear.find((d) => d.productId === v.product_id && d.sizeId === v.size_id)!.clave])
    }
    if (venta && venta.origen.tipo !== 'suelto') {
      devolverTalle(v)
      return
    }
    const linea = lineaDe(v)
    if (!erpLineas.includes(linea)) throw new Error(`Los cambios de ${nombreDe(linea)} sin venta de Areben Gestión todavía se hacen en Gestión Nube.`)
    const otra = devueltas.find((d) => d.linea && d.linea !== linea)
    if (otra) throw new Error(`Este cambio mezcla productos de ${nombreDe(otra.linea as string)} y de ${nombreDe(linea)}: un cambio es de una sola marca.`)
    const clave = claveDePrenda(v.product_id, v.size_id)
    setVenta({ origen: { tipo: 'suelto' }, vendidas: [] })
    setDevueltas((xs) => {
      const i = xs.findIndex((x) => x.clave === clave)
      if (i >= 0) return xs.map((x, j) => (j === i ? { ...x, cantidad: x.cantidad + 1 } : x))
      return [...xs, { clave, vendida: clave, sizeVendido: v.size_id, productId: v.product_id, sizeId: v.size_id, sku: v.sku, nombre: v.product_name, talle: v.size_name, cantidad: 1, ...precioInicial(v, stock), linea }]
    })
  }

  function cambiarCantidadDevuelta(clave: string, n: number) {
    const lista = devueltas.flatMap((d) => (d.clave !== clave ? [d] : n > 0 ? [{ ...d, cantidad: n }] : []))
    if (!devueltas.some((d) => d.clave === clave) && n > 0) {
      const l = vendidas.find((x) => x.clave === clave)
      if (!l) return
      lista.push(devueltaDe(l, n))
    }
    validar(venta, lista)
    setDevueltas(lista)
    preguntarBikini(venta, lista)
    // Sin nada devuelto y sin venta elegida, se vuelve al principio: la próxima prenda decide de nuevo si es suelta.
    if (!lista.length && venta?.origen.tipo === 'suelto') setVenta(null)
  }

  const ponerPrecioDevuelta = (clave: string, p: number | '') => setDevueltas((xs) => xs.map((x) => (x.clave === clave ? { ...x, precio: p, precioProvisorio: false } : x)))

  /** Devuelve qué pasó, para el sonido del POS: entró y deja el local en 0 (`ultima`), entró (`ok`) o se abrió la pregunta de la bikini. */
  function sumarNueva(v: Variante, stock?: Stock, conLector = true): 'ultima' | 'ok' | 'pregunta' {
    // El que se retira en el local: lo que se lleva también se escanea, sea lo solicitado u otra cosa (Bruno 22-dic: «si ambas»).
    if (retiro && !conLector && aMano !== 2) throw new Error('Escanear la etiqueta del producto que se lleva.')
    const pedida = reservada(v)
    if (pedida) {
      if (!conLector && !llevaEscaneada(v)) setElegidas((xs) => [...xs, claveLleva(v)])
      // Se había eliminado y al final se lo lleva: vuelve a entrar, ya escaneado.
      if (!nuevas.some((x) => claveLleva(x.variante) === claveLleva(v))) {
        setNuevas((xs) => [...xs, { variante: pedida.variante, cantidad: pedida.cantidad, ...precioInicial(pedida.variante, stock ?? pedida.stock), stock: stock ?? pedida.stock }])
        setLlevaLeido((m) => ({ ...m, [claveLleva(v)]: 1 }))
        return 'ok'
      }
      if (llevaEscaneada(v)) throw new Error(`${v.product_name} · ${v.size_name} ya está escaneado.`)
      setLlevaLeido((m) => ({ ...m, [claveLleva(v)]: (m[claveLleva(v)] ?? 0) + 1 }))
      return 'ok'
    }
    // Un cambio es de UNA marca (Bruno, 26-oct): en el cambio suelto, lo que se lleva es de la marca de lo que devuelve.
    if (tipo && !porLineas(origen) && lineaDelCambio && lineaDe(v) !== lineaDelCambio) throw new Error(`Lo que se lleva tiene que ser de ${nombreDe(lineaDelCambio)}: un cambio es de una sola marca.`)
    // 🩱 La parte de una bikini: sola, SÓLO la misma parte en otro talle de la que vuelve sola (a lo que vale en la bikini); si no, se
    // elige con qué otra parte se lleva la bikini entera (como en la venta).
    const opciones = conjuntosConPieza(config?.conjuntos, v.product_id, v.size_id)
    if (opciones.length) {
      const suelta = sueltas.find((x) => x.product_id === v.product_id && x.size_id !== v.size_id)
      const yaSale = nuevas.filter((x) => x.parte && x.variante.product_id === v.product_id).reduce((s, x) => s + x.cantidad, 0)
      if (suelta && yaSale < sueltas.filter((x) => x.product_id === v.product_id).reduce((s, x) => s + x.cantidad, 0)) {
        const esta = (x: Nueva) => !!x.parte && x.variante.product_id === v.product_id && x.variante.size_id === v.size_id
        const cant = (nuevas.find(esta)?.cantidad ?? 0) + 1
        setNuevas((xs) => {
          const i = xs.findIndex(esta)
          if (i >= 0) return xs.map((x, j) => (j === i ? { ...x, cantidad: x.cantidad + 1, stock: stock ?? x.stock } : x))
          return [...xs, { variante: v, cantidad: 1, precio: precioDeParte(config?.conjuntos, v.product_id, v.size_id) ?? '', parte: true, stock }]
        })
        return esUltima(stock, cant) ? 'ultima' : 'ok'
      }
      setPreguntaBikini({ tipo: 'lleva', variante: v, opciones, stock })
      return 'pregunta'
    }
    const esta = (x: Nueva) => !x.conjunto && !x.parte && x.variante.product_id === v.product_id && x.variante.size_id === v.size_id
    const cant = (nuevas.find(esta)?.cantidad ?? 0) + 1
    setNuevas((xs) => {
      const i = xs.findIndex(esta)
      if (i >= 0) return xs.map((x, j) => (j === i ? { ...x, cantidad: x.cantidad + 1, stock: stock ?? x.stock } : x))
      return [...xs, { variante: v, cantidad: 1, ...precioInicial(v, stock), stock }]
    })
    return esUltima(stock, cant) ? 'ultima' : 'ok'
  }

  /** 🩱 La bikini que se lleva: un renglón por parte, a lo que vale cada parte, atados por `conjunto` (como en la venta de la Caja). */
  function llevarBikini(c: ConjuntoCaja, stockOtra?: Stock) {
    // Lo escaneado ya trae su stock (la otra parte también, `stockOtra`); la elegida a mano la lee el POS (`stockDe`), como la venta.
    const escaneada = preguntaBikini?.tipo === 'lleva' ? preguntaBikini : null
    setPreguntaBikini(null)
    const deLaPieza = (pz: ConjuntoCaja['piezas'][number]) => (x: Nueva) => x.conjunto?.variant_id === c.variant_id && x.conjunto.n === pz.n
    const varianteDe = (pz: ConjuntoCaja['piezas'][number]): Variante => ({ product_id: pz.product_id, size_id: pz.size_id, product_name: pz.producto ?? pz.nombre ?? `Producto ${pz.product_id}`, size_name: pz.talle ?? '', sku: null, barcode: null })
    const partes = c.piezas.map((pz) => {
      const ya = nuevas.find(deLaPieza(pz))
      const esLaEscaneada = !!escaneada && pz.product_id === escaneada.variante.product_id && pz.size_id === escaneada.variante.size_id
      return { pz, cantidad: (ya?.cantidad ?? 0) + pz.cantidad, stock: (esLaEscaneada ? escaneada.stock : stockOtra) ?? ya?.stock }
    })
    setNuevas((xs) => {
      const rs = xs.slice()
      for (const { pz, stock } of partes) {
        const conjunto = { variant_id: c.variant_id, n: pz.n, nombre: c.nombre }
        const i = rs.findIndex(deLaPieza(pz))
        if (i >= 0) rs[i] = { ...rs[i], cantidad: rs[i].cantidad + pz.cantidad, stock: stock ?? rs[i].stock }
        else rs.push({ variante: varianteDe(pz), cantidad: pz.cantidad, precio: pz.precio, conjunto, stock })
      }
      return rs
    })
    void (async () => {
      const leidas = await Promise.all(partes.map(async (p) => (p.stock || !stockDe ? p : { ...p, stock: (await stockDe(varianteDe(p.pz)).catch(() => null)) ?? undefined })))
      const nuevasLeidas = leidas.filter((p, i) => p.stock && !partes[i].stock)
      if (nuevasLeidas.length) setNuevas((xs) => xs.map((x) => {
        const p = nuevasLeidas.find((l) => deLaPieza(l.pz)(x))
        return p && !x.stock ? { ...x, stock: p.stock } : x
      }))
      if (leidas.some((p) => esUltima(p.stock, p.cantidad))) alQuedarUltima?.()
    })()
  }

  // El precio de una parte es el de la bikini (el servidor lo exige): ⛔ se cambia a mano.
  const cambiarNueva = (i: number, cambio: Partial<Nueva>) => setNuevas((xs) => xs.map((x, j) => (j === i && !(cambio.precio !== undefined && (x.conjunto || x.parte)) ? { ...x, ...cambio, ...(cambio.precio !== undefined ? { precioProvisorio: false } : {}) } : x)))
  // Las partes de una bikini van juntas: la cantidad se cambia en todas y se sacan todas.
  const cambiarCantidadNueva = (i: number, c: number) => setNuevas((xs) => {
    const el = xs[i]
    const misma = (x: Nueva) => !!el?.conjunto && x.conjunto?.variant_id === el.conjunto.variant_id
    return c <= 0 ? xs.filter((x, j) => j !== i && !misma(x)) : xs.map((x, j) => (j === i || misma(x) ? { ...x, cantidad: c } : x))
  })

  /** Lo solicitado ⛔ obliga (Bruno 22-dic: «se podria llevar eso que pidio o sino otra cosa»): se elimina y queda en el local, para Devolución. */
  const eliminarReservada = (v: Variante) => {
    setNuevas((xs) => xs.filter((x) => claveLleva(x.variante) !== claveLleva(v)))
    setLlevaLeido((m) => ({ ...m, [claveLleva(v)]: 0 }))
    setElegidas((xs) => xs.filter((k) => k !== claveLleva(v)))
  }
  /** ¿Esto del CB entró a mano? (la `clave` de lo que devuelve, o el producto que se lleva). */
  const elegidaAMano = (x: string | Variante) => elegidas.includes(typeof x === 'string' ? x : claveLleva(x))
  /** Lo solicitado que sigue en el cambio y ⛔ pasó por el lector: así ⛔ se cobra. */
  const faltaLlevar = nuevas.filter((n) => reservada(n.variante) && !llevaEscaneada(n.variante))

  // ── Lo que se lleva, con el importe de la Caja (`renglones`); sin precio todavía no se puede cobrar ──
  const sinPrecio = nuevas.some((n) => !(Number(n.precio) > 0))
  const sinPrecioDevuelta = tipo === 'suelto' && devueltas.some((d) => !(Number(d.precio) > 0))
  const items = nuevas.map((n) => ({ product_id: n.variante.product_id, size_id: n.variante.size_id, cantidad: n.cantidad, precio: Number(n.precio), sku: n.variante.sku, ...(categoriasDe ? { categorias: categoriasDe(n.variante.product_id) } : {}), ...(n.conjunto ? { conjunto: n.conjunto } : {}), ...(esStunned(n.variante) ? { linea: 'stunned', ...(enOferta?.(n.variante) ? { oferta: true } : {}) } : {}) }))
  // 🔑 Lo que se lleva se VENDE como una venta normal (Bruno 7-dic): con las promos del día (`nuevasDelCambio`, el mismo núcleo que el
  // servidor). Lo devuelto es una forma de cobro a su lista.
  let filas: Array<{ product_id: number; importe: number; promos?: string[] }> = []
  try {
    filas = sinPrecio || !items.length ? [] : config?.reglas ? nuevasDelCambio({ items, reglas: config.reglas, hoy: hoyIso() }).nuevas : renglones(items)
  } catch {
    filas = []
  }
  const unidadesDevueltas = devueltas.reduce((s, d) => s + d.cantidad, 0)
  const unidadesNuevas = nuevas.reduce((s, n) => s + n.cantidad, 0)
  /** Lo que vuelve, en pesos (a lo que se pagó, no al precio de hoy). */
  const vuelve = (() => {
    if (!venta) return 0
    if (porLineas(venta.origen)) {
      return Math.round(devueltas.reduce((s, d) => {
        const l = vendidas.find((x) => x.clave === d.vendida)
        return s + (l && l.importe != null ? (l.importe / l.cantidad) * d.cantidad : 0)
      }, 0) * 100) / 100
    }
    return Math.round(devueltas.reduce((s, d) => s + Number(d.precio || 0) * d.cantidad, 0) * 100) / 100
  })()
  const llevaFilas = filas.length === items.length
  const diferencia = (() => {
    if (!venta || !devueltas.length || !llevaFilas || sinPrecioDevuelta) return 0
    if (porLineas(venta.origen)) {
      return diferenciaDeCambio({
        lineas: vendidas.map((l) => ({ id: l.lineaId, cantidad: l.cantidad, importe: l.importe ?? 0 })),
        devueltas: devueltas.map((d) => ({ lineaId: d.lineaId, cantidad: d.cantidad })),
        nuevas: filas,
      })
    }
    return diferenciaDeCambioSuelto({ devueltas: devueltas.map((d) => ({ precio: Number(d.precio), cantidad: d.cantidad })), nuevas: filas })
  })()
  const reglas = config?.reglas ?? null
  const docLimpio = clienta.doc.replace(/\D/g, '')
  // El saldo sólo vale para el DNI con que se buscó (si se cambia el DNI, se vuelve a buscar).
  /** Se bonifica sólo lo que SUBE: sin diferencia a cobrar, el tilde ⛔ cuenta. */
  const bonificaDif = bonifica && diferencia > 0
  const saldoUsado = !bonificaDif && usaSaldo && saldo && saldo.doc === docLimpio && diferencia > 0 ? Math.min(saldo.monto, diferencia) : 0
  const resto = bonificaDif ? 0 : Math.round((diferencia - saldoUsado) * 100) / 100
  let cuenta: number | null = null
  let errorCobro: string | null = null
  // Las respuestas del crédito, como en la venta: la promo bancaria de HOY (Agenda) y las 6 cuotas.
  const cuentaDe = (m: MedioCambio) => cuentaDeMedio(medioDeForma(m), { reglas: reglas as NonNullable<typeof reglas>, total: resto, ...respuestasDe(m, { promoCreditoHoy, seisCuotas: seisCuotas === true }) }) as number
  const preguntaCuotas = !!reglas?.medios && resto > Number(reglas.medios.credito?.minSeisCuotas ?? Infinity) && pagos.some((p) => p.medio === 'credito')
  /** «Varios pagos»: lo que paga con una forma de pago ⇒ su parte de la diferencia (la vuelta de `cobro()`, como en la venta). */
  const filasDif = resto > 0 ? filasDeLaDiferencia(resto, filas) : []
  const aBase = (m: MedioCambio, monto: number): number | null => {
    if (!reglas?.medios || !filasDif.length) return null
    try {
      return baseParaMonto({ filas: filasDif as Parameters<typeof baseParaMonto>[0]['filas'], reglas, descuentoVenta: null, cuenta: cuentaDe(m), monto })
    } catch {
      return null
    }
  }
  let pedidos: Array<{ cuenta: number; base?: number }> = []
  try {
    if (reglas && resto > 0 && pagos.every((p) => p.medio)) {
      pedidos = varios
        ? pagos.map((p, i) => (i === pagos.length - 1 ? { cuenta: cuentaDe(p.medio as MedioCambio) } : { cuenta: cuentaDe(p.medio as MedioCambio), base: aBase(p.medio as MedioCambio, aNumero(p.base) ?? 0) ?? 0 }))
        : [{ cuenta: cuentaDe(p0(pagos)) }]
    }
    cuenta = pedidos[0]?.cuenta ?? null
  } catch (e) {
    errorCobro = e instanceof Error ? e.message : 'Esa forma de pago no se puede usar.'
  }
  // 🔑 El descuento de la forma de pago, con el MISMO cálculo que el servidor (`cobroDelCambio` = `cobro()` de la Caja).
  let cobrado: { pagos: Array<{ cuenta: number | string; monto: number }>; total: number; espera: number } = { pagos: [], total: 0, espera: 0 }
  try {
    if (reglas && diferencia > 0 && !bonificaDif && (pedidos.length || !(resto > 0))) cobrado = cobroDelCambio({ diferencia, pagos: pedidos, reglas, nuevas: filas, saldo: saldoUsado })
  } catch (e) {
    errorCobro = e instanceof Error ? e.message : 'No se pudo calcular el cobro.'
  }
  /** Lo que pagaría con cada forma de pago, pagando todo con ella: lo que dicen las tarjetas (como en la venta). */
  const totalPorMedio: Partial<Record<MedioCambio, number>> = {}
  /** El % que baja cada forma de pago (el del cobro calculado, ⛔ el de la regla suelta): lo dice la tarjeta, como en la venta. */
  const pctPorMedio: Partial<Record<MedioCambio, number>> = {}
  if (reglas?.medios && diferencia > 0) {
    for (const m of MEDIOS_CAMBIO) {
      try {
        const r = cobroDelCambio({ diferencia, pagos: resto > 0 ? [{ cuenta: cuentaDe(m) }] : [], reglas, nuevas: filas, saldo: saldoUsado })
        totalPorMedio[m] = r.total
        pctPorMedio[m] = Number((r.pagos.find((p: { cuenta: number | string }) => p.cuenta !== 'saldo') as { porcentaje?: number } | undefined)?.porcentaje ?? 0)
      } catch {
        /* sin regla: la tarjeta dice — */
      }
    }
  }
  const aFavor = diferencia < 0 ? -diferencia : 0
  // Saldo a favor (Bruno, 14-oct): se guarda a nombre de la clienta ⇒ DNI y nombre obligatorios.
  const desestimaSaldo = desestima && aFavor > 0
  const pideClienta = (aFavor > 0 && !desestimaSaldo) || saldoUsado > 0
  const faltaClienta = pideClienta && !(docLimpio.length >= 7 && clienta.nombre.trim().length >= 3)
  /** La venta pasó los 30 días. El que se retira en el local se pidió en término y la falla tiene su propio plazo. */
  const fueraDePlazo = !!venta?.fueraDePlazo && !retiro && !fallaId
  const pinCompleto = !!encargada.persona.trim() && /^\d{4}$/.test(encargada.pin)
  const faltaPin = (tipo === 'suelto' || desestimaSaldo || bonificaDif || fueraDePlazo) && !(encargada.persona.trim() && /^\d{4}$/.test(encargada.pin))
  /**
   * 🩱 La regla del MOTOR (`conjuntoIncompleto`, la del 409 CONJUNTO_INCOMPLETO) corrida antes del cobro, con lo que hay en pantalla:
   * una parte sola vuelve sólo si sale la misma parte en otro talle. Sólo con la venta del ERP (sabe qué renglones van juntos).
   */
  const problemaBikini: string | null = venta && porLineas(venta.origen) && venta.conjuntos?.length && devueltas.length
    ? conjuntoIncompleto(
      { detalle: { conjuntos: venta.conjuntos } },
      vendidas.map((l) => ({ id: l.clave, product_id: l.productId, size_id: l.sizeId })),
      new Map(vendidas.map((l) => [l.clave, cuantasDe(devueltas, l.clave)])),
      nuevas.map((n) => ({ product_id: n.variante.product_id, size_id: n.variante.size_id, cantidad: n.cantidad })),
      // «Otro talle» se cuenta contra el que volvió.
      new Map(vendidas.map((l) => [l.clave, devueltas.filter((d) => d.vendida === l.clave).map((d) => ({ size_id: d.sizeId, cantidad: d.cantidad }))])),
    )
    : null
  const faltaMotivo = bonificaDif && motivoBonifica.trim().length < MOTIVO_MIN
  const listo = !!venta && devueltas.length > 0 && !problemaBikini && !sinPrecio && !sinPrecioDevuelta && !errorCobro && (diferencia <= 0 || cobrado.total > 0 || bonificaDif) && !faltaMotivo && !(preguntaCuotas && seisCuotas == null) && !faltaClienta && !faltaPin
  /** El modo de la venta que se cambia: de prueba o real (el motor ⛔ mezcla uno con otro). El suelto es de una línea que ya cortó ⇒ real. */
  const deEnsayo = origen == null || origen.tipo === 'suelto' || origen.tipo === 'varias' ? false : origen.prueba

  const buscarSaldo = () => correr(async () => {
    const r = await leerSaldo(store, docLimpio, deEnsayo, lineaDelCambio ?? undefined)
    setSaldo({ doc: docLimpio, monto: r.saldo })
    if (r.cliente && !clienta.nombre.trim()) setClienta((x) => ({ ...x, nombre: r.cliente?.nombre ?? '' }))
    setUsaSaldo(r.saldo > 0)
  }, 'No se pudo leer el saldo.')

  /** Probar el PIN de la encargada antes de seguir al cobro (el servidor lo vuelve a verificar al confirmar). */
  const probarPin = async (): Promise<boolean> => {
    let bien = false
    await correr(async () => {
      await verificarPin(encargada.persona.trim(), encargada.pin, store)
      bien = true
    }, 'No se pudo probar el PIN.')
    return bien
  }

  /** El comprobante del cambio, con lo que había en pantalla al confirmarlo (después se vacía) y lo que contestó el servidor.
   *  Lo que vuelve va en renglones NEGATIVOS, a lista (Bruno, 28-oct), y lo que se lleva como en la venta. */
  function comprobanteDe(r: { venta: { numero: number }; total: number; aFavor: number; saldo: number | null }): ComprobanteCambio {
    const o = venta?.origen
    const porUnidad = (d: Devuelta) => {
      const l = porLineas(o) ? vendidas.find((x) => x.clave === d.vendida) : null
      return Math.round((l && l.importe != null ? l.importe / l.cantidad : Number(d.precio || 0)) * 100) / 100
    }
    return {
      numero: r.venta.numero,
      origen: !o || o.tipo === 'suelto' ? 'Sin ticket' : o.tipo === 'varias' ? deVentas(o.ventas.map((v) => v.numero)) : o.tipo === 'erp' ? `Venta #${o.numero}` : `Venta #${o.numero} de Gestión Nube`,
      renglones: [
        ...devueltas.map((d) => ({ nombre: d.nombre, talle: d.talle, cantidad: -d.cantidad, precio: porUnidad(d), importe: -Math.round(porUnidad(d) * d.cantidad * 100) / 100, stunned: skuEsStunned(d.sku) })),
        ...nuevas.map((n, i) => ({ nombre: n.variante.product_name, talle: n.variante.size_name, cantidad: n.cantidad, precio: Number(n.precio), importe: filas[i]?.importe ?? Number(n.precio) * n.cantidad, stunned: esStunned(n.variante) })),
      ],
      subtotal: diferencia,
      pagos: cobrado.pagos.filter((p) => typeof p.cuenta === 'number') as ComprobanteCambio['pagos'],
      saldoUsado,
      total: r.total,
      aFavor: r.aFavor,
      saldo: r.saldo,
    }
  }

  /** El pedido del cambio: el mismo cada vez (mismo `id`), así repetirlo no duplica. Una salida de la ventana de la transferencia
   *  (`salida`) TIRA con el error para la cajera. Una respuesta de un cambio que ya ⛔ está en pantalla (se registró o se empezó
   *  otro mientras viajaba) se descarta: ⛔ vuelve a abrir la espera. */
  async function mandar(extra: { pago?: string | null; comprobante?: string | null; salida?: SalidaCambio } = {}) {
    if (!venta) return
    const deEste = id
    const comun = {
      id, items, ...(retiro ? { cambioId: retiro.id } : {}), ...(cancela ? { cancelaCambioId: cancela.id } : {}),
      pagos: resto > 0 ? pedidos : [], total: cobrado.total, desde: espera?.desde ?? null, saldo: saldoUsado, ...(verTodos.current ? { todos: true } : {}),
      cliente: pideClienta ? { doc: clienta.doc, nombre: clienta.nombre, whatsapp: clienta.whatsapp || null } : null,
      ...(fueraDePlazo ? { fueraDePlazo: true, pin: encargada.pin, pinPersona: encargada.persona.trim() } : {}),
      ...(desestimaSaldo ? { desestimar: true, pin: encargada.pin, pinPersona: encargada.persona.trim() } : {}),
      ...(bonificaDif ? { bonificar: { motivo: motivoBonifica.trim() }, pin: encargada.pin, pinPersona: encargada.persona.trim() } : {}),
      ...extra,
    }
    // El talle que volvió viaja sólo cuando ⛔ es el del ticket: es el que entra al stock (Bruno 19-dic).
    const volvio = (d: Devuelta) => (d.sizeId !== d.sizeVendido ? { volvio: d.sizeId } : {})
    const suelta = devueltas.map((d) => ({ productId: d.productId, sizeId: d.sizeVendido, cantidad: d.cantidad, sku: d.sku, ...volvio(d), ...(venta.origen.tipo === 'suelto' ? { precio: Number(d.precio) } : {}) }))
    const porLinea = devueltas.map((d) => ({ lineaId: d.lineaId as string, cantidad: d.cantidad, ...volvio(d) }))
    const r = await cambiarVenta(store, venta.origen.tipo === 'erp'
      ? { ...comun, ventaId: venta.origen.ventaId, devueltas: porLinea, ...(fallaId ? { fallaId } : {}) }
      : venta.origen.tipo === 'varias'
        ? { ...comun, varias: true, devueltas: porLinea }
      : venta.origen.tipo === 'gn'
        ? { ...comun, gnVentaId: venta.origen.id, devueltas: suelta }
        : { ...comun, sinTicket: true, pin: encargada.pin, pinPersona: encargada.persona.trim(), devueltas: suelta })
    if (idVivo.current !== deEste) return
    if (r.esperando) {
      setEspera({ desde: r.desde, monto: r.espera, cruce: r.cruce, recientes: r.recientes ?? [], cuentaMp: r.cuentaMp ?? null })
      return
    }
    idVivo.current = null
    setHecho({ numero: r.venta.numero, cobrado: r.total, aFavor: r.aFavor, desestimado: r.desestimado ?? 0, saldo: r.saldo, ncPendiente: r.ncPendiente, alDeposito: r.alDeposito ?? [], comprobante: comprobanteDe(r) })
    empezarDeNuevo()
  }

  const confirmar = (extra?: { pago?: string | null; comprobante?: string | null }) => correr(() => mandar(extra), 'No se pudo registrar el cambio.')

  // Mientras se espera la transferencia, se vuelve a mirar Mercado Pago cada 5 s (como la Caja), también con pagos para elegir.
  const esperando = !!espera && espera.cruce.estado !== 'sin_cuenta'
  useEffect(() => {
    if (!esperando) return
    // Un error se MUESTRA y el sondeo sigue (el cambio de estado vuelve a armar el efecto): callado se cortaba.
    const t = setTimeout(() => { void mandar().catch((e) => { setError(e instanceof Error ? e.message : 'No se pudo mirar Mercado Pago.'); setVuelta((n) => n + 1) }) }, CADA_MS)
    return () => clearTimeout(t)
  })

  return {
    venta, origen, tipo, vendidas, devueltas, nuevas, medio, setMedio, pagos, setPagos, varios, setVarios, seisCuotas, setSeisCuotas, preguntaCuotas, totalPorMedio, pctPorMedio, aBase, filas, clienta, setClienta, espera, setEspera, comprobante, setComprobante,
    saldo, usaSaldo, setUsaSaldo, encargada, setEncargada, desestima, setDesestima, desestimaSaldo, bonifica, setBonifica, bonificaDif, motivoBonifica, setMotivoBonifica, faltaMotivo, fueraDePlazo, pinCompleto, hecho, setHecho, error, setError, trabajando, correr,
    aMano, setAMano, elegidaAMano, elegirDevuelta, cancela, otraCosa, setOtraCosa, seguirComun,
    retiro, reservada, llevaEscaneada, eliminarReservada, faltaLlevar, faltaEscanear, abrirRetiro, empezarDeNuevo, elegirVenta, sumarVenta, devolverDeVenta, tomarVenta, devolverPrenda, cambiarCantidadDevuelta, ponerPrecioDevuelta, sumarNueva, cambiarNueva, cambiarCantidadNueva,
    sinPrecio, sinPrecioDevuelta, unidadesDevueltas, unidadesNuevas, vuelve, diferencia, reglas, docLimpio, saldoUsado, resto, cuenta, errorCobro, cobrado,
    aFavor, pideClienta, faltaClienta, faltaPin, listo, lineaDelCambio, erpLineas, deEnsayo, buscarSaldo, probarPin, confirmar,
    /** Para la ventana de la transferencia: manda el cambio (con una salida) y TIRA con el error; y pide la lista larga de pagos. */
    mandar, verTodos: (si: boolean) => { verTodos.current = si; if (si && espera) void mandar().catch(() => {}) },
    preguntaBikini, setPreguntaBikini, devolverSoloLaParte, otraDeLaVenta, llegoOtraParte, devolverTalle, corregirTalle, cambiarCantidadDeLinea, tallesDe, conTalleLibre, llevarBikini, problemaBikini, decididas,
    /** Lo que se lleva, en pesos (los importes de `renglones`). */
    seLleva: Math.round(filas.reduce((s, f) => s + f.importe, 0) * 100) / 100,
  }
}

export type Cambio = ReturnType<typeof useCambio>
