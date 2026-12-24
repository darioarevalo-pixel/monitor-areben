'use client'

/**
 * «EDITAR» una venta o un cambio de la Caja (Bruno 21-dic: «en gestion nube era asi»; y sobre la v2: «le falta completamente diseno…
 * el cambiar producto esta mucho mas avanzado… el buscador es cualqueir cosa»). Es la forma de «Cambiar producto» (`CambiarProductoTN`,
 * `cambio-tn.css`), con sus MISMAS piezas: la capa ancha, dos paneles, el renglón con foto y ⇄ Cambiar · ✕ Eliminar · ↺ Deshacer, el
 * buscador agrupado con el stock del depósito de la venta, Antes → Ahora, «Bonificar la diferencia» y la encargada con iniciales.
 *
 *   izquierda  Productos (en un cambio: «Devuelve», fijo, y «Se lleva», editable) · Datos (cliente, quién vendió, entrega, facturar, nota)
 *   derecha    la cuenta: Antes → Ahora, A cobrar / A devolver / Sin diferencia; en un cambio la bonificación y el cobro, con la caja
 *
 * Lo que escribe, con el motor de siempre: los datos (`editarVenta`, `agregarNota`), el precio (`corregirPrecio`, Administración), los
 * productos (`corregirProductos`) y, en un cambio, el cobro con su bonificación (`corregir-cobro-cambio`). Productos o plata piden motivo;
 * en un cambio de la Caja el Local además pone la encargada y su PIN (Bruno 21-dic).
 */

import { useEffect, useRef, useState } from 'react'
import { AjusteDeCaja } from './AjusteDeCaja'
import { avisoSinAjustar } from '@/lib/erp/ajuste-cierre.core.js'
import { usePuedeErp } from '@/lib/erp/usePuedeErp'
import {
  buscarPrendas, corregirCobroDeCambio, corregirDescuentoDeVenta, corregirPrecioDeVenta, corregirProductosDeVenta, editarVentaErp, guardarNotaDeVenta, leerExtraDeVenta, leerFichaDeVenta, leerPrecioDeProducto,
  type CambiosDeVenta, type DescuentoAMano, type ExtraDeVenta, type FichaDeVenta, type FilaVentaLista, type MarcaErp, type PrendaEncontrada, type QueSabeElMotor,
} from '@/lib/erp/cliente'
import { deLaTienda } from '@/lib/erp/linea-erp'
import { MOTIVO_MINIMO } from '@/lib/erp/venta.core.js'
import { cuentaDeDescuentos, PROMO_COMPRA } from '@/lib/erp/descuento-venta.core.js'
import { parsearMonto } from '@/lib/compromisos/plata.core.js'
import { cuandoCorto } from '@/components/ui/PiezasLista'
import { Capa, ChipsVar, Cu, I, Miniatura, useFotoTN } from './CambiarProductoTN'
import { Encargada } from './DiferenciaVenta'
import { medioDe, montoDelCambio, NOMBRE_MEDIO } from './CorregirCobroCambio'

/** El precio vigente de una línea: el de la última corrección (el motor las guarda aparte: la venta ⛔ se edita). */
export function precioVigente(extra: ExtraDeVenta | null | undefined, n: number, original: number) {
  const cs = extra?.correcciones?.correcciones ?? []
  for (let i = cs.length - 1; i >= 0; i--) {
    const l = cs[i].lineas?.find((x) => x.n === n)
    if (l) return l.precio_despues
  }
  return original
}

const plata = (n: number) => `$ ${Math.round(n).toLocaleString('es-AR')}`
const LISTA_DE_CANAL: Record<string, string> = { local: 'local', online: 'online', mayorista: 'mayorista', ml: 'online' }
const CONDICIONES: Array<[string, string]> = [['5', 'Consumidor final'], ['6', 'Monotributo'], ['1', 'Responsable inscripto'], ['4', 'Exento']]
const PCT: Record<string, number> = { efectivo: 15, transferencia: 10, debito: 10, credito: 0 }

/** Un producto del buscador (una variante con su stock en el depósito de la venta y su precio de lista, cuando llega). */
type Item = { producto: string; talle: string; nombre: string; talleNombre: string | null; sku: string | null; disponible: number; precio: number | null }
/** El descuento a mano mientras se escribe (el %/$ se elige ANTES de escribir, como en la Caja). */
type Desc = { tipo: 'pct' | 'pesos'; valor: string }
const aDesc = (d: DescuentoAMano | null): Desc | null => (d ? { tipo: d.tipo, valor: String(d.valor) } : null)
type Ren = { id: string; n: number; nombre: string; talle: string | null; sku: string | null; max: number; unit: number; lista: number; cantidad: number; estado: '' | 'eliminado' | 'cambiado'; por: Item | null; precio: string | null
  /** El descuento del producto: el de hoy (`desc0`, lo que tiene de rebaja) y el que queda; `abierto`: se está editando. */
  desc0: Desc | null; desc: Desc | null; abierto: boolean }

export function EditarVenta({ marca, fila, puede, vendedores, onCerrar, onHecho }: {
  marca: MarcaErp; fila: FilaVentaLista; puede: QueSabeElMotor; vendedores: string[]; onCerrar: () => void; onHecho: (aviso: string) => void
}) {
  const [ficha, setFicha] = useState<FichaDeVenta | null>(null)
  const [extra, setExtra] = useState<ExtraDeVenta | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    Promise.all([leerFichaDeVenta(marca, fila.id), leerExtraDeVenta(marca, fila.id)])
      .then(([f, x]) => { if (vivo) { setFicha(f); setExtra(x) } })
      .catch((e) => vivo && setError(e instanceof Error ? e.message : 'No se pudo leer la venta.'))
    return () => { vivo = false }
  }, [marca, fila.id])
  const titulo = <><Cu k="lapiz" tono="br" /><div><div className="tt">Editar {fila.tipo === 'cambio' ? 'el cambio' : 'la venta'} {fila.ref}</div><div className="w">{fila.cliente} · {cuandoCorto(fila.pedidoEn)}</div></div></>
  if (!ficha || !extra) return <Capa onCerrar={onCerrar} titulo={titulo}><div className="cv"><div className="panel">{error ? <div className="aviso">{error}</div> : <span style={{ color: 'var(--mo-mut)' }}>Leyendo…</span>}</div></div></Capa>
  return <Form marca={marca} fila={fila} puede={puede} vendedores={vendedores} onCerrar={onCerrar} onHecho={onHecho} ficha={ficha} extra={extra} titulo={titulo} />
}

function Form({ marca, fila, puede, vendedores, onCerrar, onHecho, ficha, extra, titulo }: {
  marca: MarcaErp; fila: FilaVentaLista; puede: QueSabeElMotor; vendedores: string[]; onCerrar: () => void; onHecho: (aviso: string) => void
  ficha: FichaDeVenta; extra: ExtraDeVenta; titulo: React.ReactNode
}) {
  const rol = usePuedeErp(marca)
  const [error, setError] = useState<string | null>(null)
  const fotoDe = useFotoTN(fila.linea)
  const esCambio = fila.tipo === 'cambio'
  const esCambioCaja = esCambio && fila.origen === 'caja'
  const admin = rol('corregir-monto')
  const conProductos = !fila.facturada && !fila.anulada && (esCambioCaja ? rol('corregir-cambio') : !esCambio && rol('corregir-precio'))
  // En un cambio de la Caja, por ahora, sólo la bonificación y el cobro: el motor todavía ⛔ corrige los productos de un cambio (`ES_CAMBIO`).
  const conCantidades = conProductos && !esCambio && !['tn', 'ml', 'mayorista'].includes(fila.origen)
  const conPrecio = conProductos && !esCambio && rol('corregir-precio')
  const deposito = ficha.venta.deposito

  // ── Datos (lo de antes de Editar: cliente, quién vendió, entrega, facturar, nota). Se manda SÓLO lo que cambió. ──
  const hoy = {
    vendedor: extra.vendedor ?? '', entrega: extra.entrega?.tipo ?? '', direccion: extra.entrega?.direccion ?? '',
    facDoc: extra.facturar?.doc ?? '', facCond: extra.facturar ? String(extra.facturar.condicion_iva) : '', nota: extra.nota?.texto ?? fila.nota?.texto ?? '',
  }
  const [doc, setDoc] = useState('')
  const [vendedor, setVendedor] = useState(hoy.vendedor)
  const [entrega, setEntrega] = useState(hoy.entrega)
  const [direccion, setDireccion] = useState(hoy.direccion)
  const [facDoc, setFacDoc] = useState(hoy.facDoc)
  const [facCond, setFacCond] = useState(hoy.facCond)
  const [nota, setNota] = useState(hoy.nota)
  const cambios: CambiosDeVenta = {}
  if (vendedor.trim() !== hoy.vendedor) cambios.vendedor = vendedor.trim() || null
  if (entrega !== hoy.entrega || direccion.trim() !== hoy.direccion) cambios.entrega = entrega ? { tipo: entrega as 'retira' | 'envio' | 'cadete', ...(direccion.trim() ? { direccion: direccion.trim() } : {}) } : null
  if (!fila.facturada && (facDoc.trim() !== hoy.facDoc || facCond !== hoy.facCond)) cambios.facturar = facDoc.trim() && facCond ? { doc: facDoc.replace(/\D/g, ''), condicion_iva: Number(facCond) as 1 | 4 | 5 | 6 } : null
  const cambiaNota = nota.trim() !== hoy.nota.trim() && !!nota.trim()
  const cambiaCliente = !!doc.trim()
  const cambiaDatos = Object.keys(cambios).length > 0 || cambiaCliente
  const faltaDireccion = (entrega === 'envio' || entrega === 'cadete') && !direccion.trim()

  // ── Productos: el renglón de «Cambiar producto». ──
  const devuelve = ficha.lineas.filter((l) => l.devuelta)
  // Los descuentos de una venta de la Caja (etapa 3, motor sql/129): la MISMA cuenta que hace el servidor al guardar.
  const dsc = !esCambio ? extra.descuentos?.estado ?? null : null
  const [ren, setRen] = useState<Ren[]>(() => ficha.lineas.filter((l) => !l.devuelta).map((l) => {
    const max = l.cantidad - l.cambiado
    // El descuento a mano de hoy: el de la Caja (`descuentos`, motor sql/129); sin eso, lo que le falta al importe para la lista.
    const d = dsc?.lineas.find((x) => x.n === l.n)
    const reb = Math.round((l.precio * l.cantidad - l.importe) * 100) / 100
    const desc0: Desc | null = dsc ? aDesc(d?.mano ?? null) : !esCambio && reb > 0.5 ? { tipo: 'pesos', valor: String(Math.round(reb)) } : null
    return { id: l.id, n: l.n, nombre: l.nombre ?? l.sku ?? 'Sin nombre', talle: l.talleNombre ?? null, sku: l.sku, max, unit: l.cantidad ? l.importe / l.cantidad : 0, lista: l.precio, cantidad: max, estado: '', por: null, precio: null, desc0, desc: desc0, abierto: false }
  }))
  const [nuevos, setNuevos] = useState<Array<Item & { cantidad: number }>>([])
  const [busca, setBusca] = useState<number | 'nuevo' | null>(null)
  const [q, setQ] = useState('')
  const [res, setRes] = useState<Item[]>([])
  const [buscando, setBuscando] = useState(false)
  const [precios, setPrecios] = useState<Record<string, number | null>>({})
  const pedidos = useRef(new Set<string>())
  const nBusqueda = useRef(0)
  useEffect(() => {
    const t = q.trim()
    const n = ++nBusqueda.current
    if (busca === null || t.length < 3) return
    const espera = setTimeout(() => {
      setBuscando(true)
      buscarPrendas(marca, t).then((r) => {
        if (n !== nBusqueda.current) return
        const vs: PrendaEncontrada[] = marca === 'bdi' ? r.variantes : deLaTienda(r.variantes, fila.linea === 'stunned' ? 'stunned' : 'zattia')
        setRes(vs.map((v) => ({ producto: v.producto, talle: v.talle, nombre: v.nombre ?? v.sku ?? 'Sin nombre', talleNombre: v.talleNombre, sku: v.sku, disponible: v.porDeposito?.[deposito] ?? 0, precio: null })))
        // El precio de lista del canal, uno por producto (una vez por ventana).
        for (const p of [...new Set(vs.map((v) => v.producto))].slice(0, 12)) {
          if (pedidos.current.has(p)) continue
          pedidos.current.add(p)
          leerPrecioDeProducto(marca, p).then((pr) => { const v = pr.listas.find((l) => l.lista === LISTA_DE_CANAL[fila.canal ?? 'local'])?.precio ?? null; setPrecios((x) => ({ ...x, [p]: v })) }).catch(() => {})
        }
      }).catch((e) => setError(e instanceof Error ? e.message : 'No se pudo buscar.')).finally(() => n === nBusqueda.current && setBuscando(false))
    }, 300)
    return () => clearTimeout(espera)
  }, [q, busca, marca, fila.linea, fila.canal, deposito])
  const precioDe = (it: Item) => it.precio ?? precios[it.producto] ?? null
  const elegir = (it: Item) => {
    const conPrecio = { ...it, precio: precioDe(it) }
    if (busca === 'nuevo') setNuevos((x) => [...x, { ...conPrecio, cantidad: 1 }])
    else if (typeof busca === 'number') setRen((x) => x.map((r, k) => (k === busca ? { ...r, estado: 'cambiado', por: conPrecio } : r)))
    setBusca(null); setQ('')
  }
  const grupos = (() => {
    const m = new Map<string, Item[]>()
    for (const it of res) { const l = m.get(it.producto) ?? []; l.push(it); m.set(it.producto, l) }
    const orden = (t: string | null) => { const i = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'].indexOf(String(t ?? '').toUpperCase()); return i < 0 ? 99 : i }
    return [...m.values()].slice(0, 20).map((g) => [...g].sort((a, b) => orden(a.talleNombre) - orden(b.talleNombre) || String(a.talleNombre).localeCompare(String(b.talleNombre))))
  })()

  // ── La cuenta. ──
  const precioNuevo = (r: Ren) => (r.precio == null ? null : parsearMonto(r.precio))
  const vigente = (r: Ren) => precioVigente(extra, r.n, r.lista)
  const valorDe = (d: Desc | null) => (d ? parsearMonto(d.valor) || 0 : 0)
  /** Lo que descuenta un descuento a mano sobre `bruto` (la cuenta de la Caja: % del bruto, o $ hasta el bruto). */
  const montoDesc = (d: Desc | null, bruto: number) => { const v = valorDe(d); return !d || !(v > 0) ? 0 : Math.round(Math.min(d.tipo === 'pct' ? bruto * Math.min(v, 100) / 100 : v, bruto) * 100) / 100 }
  const brutoDe = (r: Ren) => (precioNuevo(r) ?? vigente(r)) * r.cantidad
  // Las promos de la Caja (Bruno 21-dic: «las promos podrian activarse o desactivarse… como opcional»): prendidas por defecto, sobre la lista.
  const promos = dsc?.promos ?? []
  const [promosOff, setPromosOff] = useState<string[]>(dsc?.promosApagadas ?? [])
  // Editar los descuentos: quien corrige precios, en una venta de la Caja (motor sql/129).
  const conDesc = conPrecio && !!dsc
  const [formaOn, setFormaOn] = useState(dsc?.forma ?? true)
  const desc0Venta = aDesc(dsc?.venta ?? null)
  const [desc, setDesc] = useState<Desc | null>(desc0Venta)
  const aMano = (d: Desc | null): DescuentoAMano | null => (d && valorDe(d) > 0 ? { tipo: d.tipo, valor: valorDe(d) } : null)
  const enLaVenta = ren.filter((r) => r.estado === '')
  const cuenta = dsc ? cuentaDeDescuentos(dsc, {
    forma: formaOn, venta: aMano(desc), promosApagadas: promosOff,
    manos: Object.fromEntries(enLaVenta.map((r) => [String(r.n), aMano(r.desc)])),
    precios: Object.fromEntries(enLaVenta.flatMap((r) => { const p = precioNuevo(r); return p != null && Number.isFinite(p) && p >= 0 ? [[String(r.n), p]] : [] })),
  }) : null
  const kDe = (r: Ren) => cuenta?.lineas.find((x) => x.n === r.n) ?? null
  const cantDe = (r: Ren) => dsc?.lineas.find((x) => x.n === r.n)?.cantidad ?? r.max
  /** Lo que vale el producto con sus descuentos (por la cantidad que queda). */
  const importeDe = (r: Ren) => { const k = kDe(r); return k ? k.importe / cantDe(r) * r.cantidad : brutoDe(r) - montoDesc(r.desc, brutoDe(r)) }
  /** Lo que descuenta en ESTE producto: su descuento a mano o la promo. */
  const descDe = (r: Ren) => { const k = kDe(r); return k ? Math.max(0, k.precio * r.cantidad - importeDe(r)) : montoDesc(r.desc, brutoDe(r)) }
  const promoDe = (r: Ren) => { const k = kDe(r); return k && k.promo > 0 ? k.promo / cantDe(r) * r.cantidad : 0 }
  const montoPromo = (id: string) => Math.round((cuenta?.lineas ?? []).filter((x) => x.promo > 0 && dsc!.lineas.find((l) => l.n === x.n)?.promos.includes(id)).reduce((a, x) => a + x.promo, 0) * 100) / 100
  const mismoDesc = (a: Desc | null, b: Desc | null) => (valorDe(a) > 0 ? `${a!.tipo}${valorDe(a)}` : '') === (valorDe(b) > 0 ? `${b!.tipo}${valorDe(b)}` : '')
  // Lo que cambia por los PRODUCTOS (sacar, cambiar, agregar): el motor lo suma tal cual, al importe vigente de cada uno.
  let delta = 0, descLineas = 0, bruto = 0
  for (const r of ren) {
    const unit = kDe(r) ? kDe(r)!.importe / cantDe(r) : r.unit
    if (r.estado === 'eliminado') delta -= unit * r.max
    else if (r.estado === 'cambiado') delta += (r.por?.precio ?? r.unit) * r.max - unit * r.max
    else {
      if (dsc) delta -= unit * (r.max - r.cantidad)
      else delta += importeDe(r) - r.unit * r.max
      descLineas += descDe(r); bruto += importeDe(r) + descDe(r)
    }
  }
  for (const nn of nuevos) delta += (nn.precio ?? 0) * nn.cantidad
  // En una venta, lo que se corrige es el precio de LISTA: el descuento que ya tenía (forma de pago, promo) se aplica igual sobre lo nuevo.
  const sub0 = Number(ficha.venta.subtotal ?? ficha.venta.total)
  const factor = !esCambio && sub0 > 0 ? Number(ficha.venta.total) / sub0 : 1
  const base = esCambio ? sub0 : Number(ficha.venta.total)
  // Los descuentos de la venta: el de la forma de pago (se deja o se saca) y uno más, en % o en $ (sólo quien corrige precios).
  const pagoConDesc = !esCambio ? ficha.pagos.find((p) => (p.porcentaje ?? 0) > 0) ?? null : null
  const pctForma = dsc ? Math.max(0, ...dsc.pagos.map((p) => Math.round(p.pct * 100) / 100)) : pagoConDesc?.porcentaje ?? Math.round((1 - factor) * 100)
  const tieneForma = !esCambio && (dsc ? pctForma > 0 : factor < 0.9999)
  const productos = sub0 + delta
  const dForma = cuenta ? cuenta.pagos.reduce((a, p) => a + p.descuento, 0) : tieneForma && formaOn ? Math.round(productos * (1 - factor) * 100) / 100 : 0
  const dMan = cuenta ? (cuenta.venta ? cuenta.aVenta : 0) : 0
  const dCompra = cuenta && !cuenta.venta ? cuenta.aVenta : 0
  const dRedondeo = cuenta ? cuenta.pagos.reduce((a, p) => a + p.redondeo, 0) : 0
  const ahora = Math.round((esCambio ? productos : cuenta ? cuenta.total + delta : productos - dForma) * 100) / 100
  const lineasDesc = enLaVenta.filter((r) => !mismoDesc(r.desc, r.desc0))
  const cambiaPromos = [...promosOff].sort().join('|') !== [...(dsc?.promosApagadas ?? [])].sort().join('|')
  const cambiaDescuento = conDesc && (formaOn !== dsc!.forma || !mismoDesc(desc, desc0Venta) || lineasDesc.length > 0 || cambiaPromos)
  const faltaPrecio = nuevos.some((x) => x.precio == null) || ren.some((r) => r.estado === 'cambiado' && r.por?.precio == null)
  const precioMalo = ren.some((r) => { const p = precioNuevo(r); return p != null && !(Number.isFinite(p) && p >= 0) })
  const cambiaProductos = ren.some((r) => r.estado !== '' || r.cantidad !== r.max || (precioNuevo(r) != null && precioNuevo(r) !== vigente(r))) || nuevos.length > 0
  const cobrado = ficha.pagos.reduce((s, p) => s + p.monto, 0)

  // En un cambio de la Caja: la bonificación y el cobro (el cálculo de la Caja, con la diferencia de ahora).
  const cc0 = esCambioCaja && conProductos ? extra.cobroCambio ?? null : null
  const cc = cc0 ? { ...cc0, diferencia: ahora } : null
  const [bonifOn, setBonifOn] = useState((cc0?.bonificacion ?? 0) > 0)
  const [bonifM, setBonifM] = useState<number | null>(cc0 && cc0.bonificacion > 0 && cc0.bonificacion < cc0.diferencia ? cc0.bonificacion : null)
  const bonificacion = cc && bonifOn ? Math.min(bonifM ?? cc.diferencia, Math.max(cc.diferencia, 0)) : 0
  const medio = cc0 ? medioDe(cc0) : 'efectivo'
  const cobroNuevo = cc ? montoDelCambio(cc, medio, bonificacion) : null
  const descForma = cc && cobroNuevo != null ? Math.max(0, ahora - bonificacion - cobroNuevo) : 0
  const cambiaBonif = !!cc0 && Math.abs(bonificacion - cc0.bonificacion) > 0.004
  const tocaPlata = conProductos && (cambiaProductos || cambiaBonif || cambiaDescuento)
  const recobra = esCambioCaja && tocaPlata

  const [motivo, setMotivo] = useState('')
  const [persona, setPersona] = useState('')
  const [pin, setPin] = useState('')
  const pidePin = tocaPlata && esCambioCaja && !admin
  const [confirmando, setConfirmando] = useState(false)
  const [trabajando, setTrabajando] = useState(false)
  const bloqueo = (!puede.editar && cambiaDatos) || (!puede.notas && cambiaNota) ? 'Todavía no disponible.' : null
  const hayAlgo = cambiaDatos || cambiaNota || tocaPlata
  const listo = hayAlgo && !faltaDireccion && !bloqueo && !trabajando
    && (!tocaPlata || (!faltaPrecio && !precioMalo && ahora >= 0 && motivo.trim().length >= MOTIVO_MINIMO && (!pidePin || (!!persona && /^\d{4}$/.test(pin)))))

  const sello = useRef<string | null>(null)
  const guardar = async () => {
    setConfirmando(false)
    sello.current ??= Date.now().toString(36)
    const s0 = sello.current
    setTrabajando(true)
    setError(null)
    try {
      if (cambiaDatos) await editarVentaErp(marca, fila.id, cambios, cambiaCliente ? doc : null)
      if (cambiaNota) await guardarNotaDeVenta(marca, fila.id, nota.trim(), extra.nota?.id ?? null)
      let aviso = ''
      if (tocaPlata) {
        const m = motivo.trim()
        const encargada = pidePin ? { persona, pin } : undefined
        const nuevosPrecios = conPrecio ? ren.filter((r) => r.estado === '' && precioNuevo(r) != null && precioNuevo(r) !== vigente(r)).map((r) => ({ n: r.n, precio: precioNuevo(r)! })) : []
        if (nuevosPrecios.length) await corregirPrecioDeVenta(marca, fila.id, m, nuevosPrecios)
        const sacar = ren.flatMap((r) => (r.estado !== '' ? [{ lineaId: r.id, cantidad: r.max }] : r.cantidad < r.max ? [{ lineaId: r.id, cantidad: r.max - r.cantidad }] : []))
        const agregar = [
          ...ren.filter((r) => r.estado === 'cambiado' && r.por).map((r) => ({ producto: r.por!.producto, talle: r.por!.talle, cantidad: r.max, precio: r.por!.precio ?? 0 })),
          ...nuevos.map((x) => ({ producto: x.producto, talle: x.talle, cantidad: x.cantidad, precio: x.precio ?? 0 })),
        ]
        if (cambiaDescuento) await corregirDescuentoDeVenta(marca, fila.id, { ref: `${fila.id}:descuento:${s0}`, motivo: m, forma: formaOn, venta: aMano(desc), lineas: lineasDesc.map((x) => ({ n: x.n, descuento: aMano(x.desc) })), promosApagadas: promosOff })
        if (sacar.length || agregar.length) await corregirProductosDeVenta(marca, fila.id, { motivo: m, ref: `${fila.id}:editar:${s0}`, ...(encargada ? { encargada } : {}), sacar, agregar })
        const cobro = recobra && cc ? await corregirCobroDeCambio(marca, fila.id, { ref: `${fila.id}:cobro:${s0}`, medio, bonificacion, motivo: m, ...(encargada ? { encargada } : {}) }) : null
        aviso = recobra ? `Cambio ${fila.ref}: cobro de ${plata(cobroNuevo ?? 0)}.${avisoSinAjustar(cobro?.cajas)}` : `Venta ${fila.ref} corregida.`
      }
      onHecho(aviso || 'Cambios guardados.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.')
      setTrabajando(false)
    }
  }

  // ── Piezas. ──
  const foto = (nombre: string, sku: string | null, w = 30) => <Miniatura foto={fotoDe(nombre, sku)} w={w} si_no={<span className="cu c-ne"><I k="bolsa" /></span>} />
  const chips = (talle: string | null, extraChip?: React.ReactNode) => <div className="m">{talle ? <ChipsVar valores={[talle]} /> : null}{extraChip}</div>
  const masMenos = (valor: number, poner: (n: number) => void, max: number, nombre: string) => (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      <button className="ib" disabled={valor <= 1} aria-label={`Una menos de ${nombre}`} onClick={() => poner(valor - 1)}>−</button>
      <b className="num" style={{ minWidth: 18, textAlign: 'center' }}>{valor}</b>
      <button className="ib" disabled={valor >= max} aria-label={`Una más de ${nombre}`} onClick={() => poner(valor + 1)}>+</button>
    </span>
  )
  const poner = (i: number, f: (r: Ren) => Ren) => setRen((x) => x.map((r, k) => (k === i ? f(r) : r)))
  const deshacer = (i: number) => poner(i, (r) => ({ ...r, estado: '', por: null, cantidad: r.max, precio: null, desc: r.desc0, abierto: false }))
  const difPill = (d: number) => d > 0 ? <span className="pill t-wa"><I k="sube" />{plata(d)}</span> : d < 0 ? <span className="pill t-in"><I k="baja" />{plata(-d)}</span> : <span className="pill t-ne"><I k="igual" />Mismo precio</span>

  /** El descuento a mano de la Caja (`CampoRebaja`): % o $ elegido antes, el valor y los atajos. */
  const editorDesc = (d: Desc | null, poner: (d: Desc | null) => void, etiqueta: string) => (
    <div className="bonm" style={{ marginTop: 0, flexWrap: 'wrap' }}>
      <button className={`bch ${(d?.tipo ?? 'pct') === 'pct' ? 'on' : ''}`} onClick={() => poner({ tipo: 'pct', valor: '' })}>%</button>
      <button className={`bch ${d?.tipo === 'pesos' ? 'on' : ''}`} onClick={() => poner({ tipo: 'pesos', valor: '' })}>$</button>
      <span className="campo chico" style={{ flex: '1 1 90px' }}>{d?.tipo === 'pesos' ? '$' : '%'}<input inputMode="decimal" autoFocus aria-label={etiqueta} value={d?.valor ?? ''} onChange={(e) => { const v = e.target.value; poner({ tipo: d?.tipo ?? 'pct', valor: v }) }} /></span>
      {(d?.tipo ?? 'pct') === 'pct' && [5, 10, 20].map((n) => <button key={n} className={`bch ${valorDe(d) === n ? 'on' : ''}`} onClick={() => poner({ tipo: 'pct', valor: String(n) })}>{n}%</button>)}
    </div>
  )
  const textoDesc = (d: Desc | null) => (d?.tipo === 'pct' ? `${valorDe(d)}%` : plata(valorDe(d)))

  const renglon = (r: Ren, i: number) => {
    if (r.estado === 'eliminado') return (
      <div key={r.id} className="tk fuera">{foto(r.nombre, r.sku)}<div className="x"><div className="n">{r.nombre}</div>{chips(r.talle)}</div>
        <span className="pr">{plata(r.unit * r.max)}</span><button className="ib gr" title="Deshacer" aria-label={`Deshacer ${r.nombre}`} onClick={() => deshacer(i)}><I k="volver" c="ic16" /></button></div>
    )
    if (r.estado === 'cambiado' && r.por) return (
      <div key={r.id} className="swap">
        <div className="lado sale">{foto(r.nombre, r.sku, 28)}<div style={{ minWidth: 0 }}><div className="n">{r.nombre}</div><div className="s">{r.talle ? <ChipsVar valores={[r.talle]} /> : null}</div></div></div>
        <span className="flecha"><I k="flecha" c="ic20" /></span>
        <div className="lado entra">{foto(r.por.nombre, r.por.sku, 28)}<div style={{ minWidth: 0 }}><div className="n">{r.por.nombre}</div><div className="s">{r.por.talleNombre ? <ChipsVar valores={[r.por.talleNombre]} /> : null}</div></div></div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}>{r.por.precio == null ? <span className="pill t-ne">Leyendo…</span> : difPill(r.por.precio - r.unit)}<button className="ib gr" title="Deshacer" aria-label={`Deshacer ${r.nombre}`} onClick={() => deshacer(i)}><I k="volver" c="ic16" /></button></div>
      </div>
    )
    const p = precioNuevo(r)
    const dl = valorDe(r.desc) > 0 ? descDe(r) : 0
    const tocado = r.cantidad !== r.max || (p != null && p !== vigente(r)) || !mismoDesc(r.desc, r.desc0)
    const conPromo = promoDe(r) > 0
    const conDescLinea = conDesc && !esCambio && !dsc!.lineas.find((x) => x.n === r.n)?.fija
    return (
      <div key={r.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div className={`tk ${busca === i || r.abierto ? 'activo' : ''}`}>{foto(r.nombre, r.sku)}
        <div className="x"><div className="n">{r.nombre}</div>{chips(r.talle, <>{promos.filter((x) => x.lineas.includes(r.n)).map((x) => <span key={x.id} className={`pill ${conPromo ? 't-ok' : 't-ne'}`} style={conPromo ? undefined : { textDecoration: 'line-through' }}>{x.nombre}</span>)}{dl > 0 ? <span className="pill t-ok"><I k="etiqueta" />− {textoDesc(r.desc)}</span> : null}{tocado ? <span className="pill t-wa">Editado</span> : null}</>)}</div>
        {conCantidades && r.max > 1 && masMenos(r.cantidad, (n) => poner(i, (x) => ({ ...x, cantidad: n })), r.max, r.nombre)}
        {r.precio != null
          ? <span className="campo chico" style={{ flex: 'none', width: 120 }}>$<input inputMode="decimal" autoFocus aria-label={`Precio de ${r.nombre}`} value={r.precio} onChange={(e) => { const v = e.target.value; poner(i, (x) => ({ ...x, precio: v })) }} /></span>
          : <span className="pr">{(p != null && p !== vigente(r)) || dl > 0 || conPromo ? <><s style={{ color: 'var(--mo-mut2)', fontWeight: 500 }}>{plata(vigente(r) * r.cantidad)}</s> </> : null}{plata(importeDe(r))}</span>}
        {conDescLinea && <button className={`ib ${r.abierto ? 'az' : ''}`} title="Descuento" aria-label={`Descuento de ${r.nombre}`} onClick={() => poner(i, (x) => ({ ...x, abierto: !x.abierto, desc: x.desc ?? { tipo: 'pct', valor: '' } }))}><I k="etiqueta" c="ic16" /></button>}
        {conPrecio && r.precio == null && <button className="ib" title="Corregir precio" aria-label={`Corregir el precio de ${r.nombre}`} onClick={() => poner(i, (x) => ({ ...x, precio: String(Math.round(vigente(x))) }))}><I k="lapiz" c="ic16" /></button>}
        {conCantidades && <button className="ib az" title="Cambiar" aria-label={`Cambiar ${r.nombre}`} onClick={() => { setBusca(i); setQ('') }}><I k="cambio" c="ic16" /></button>}
        {conCantidades && <button className="ib ro" title="Eliminar" aria-label={`Eliminar ${r.nombre}`} onClick={() => { setBusca(null); poner(i, (x) => ({ ...x, estado: 'eliminado', por: null })) }}><I k="sacar" c="ic16" /></button>}
        {tocado && <button className="ib gr" title="Deshacer" aria-label={`Deshacer ${r.nombre}`} onClick={() => deshacer(i)}><I k="volver" c="ic16" /></button>}
      </div>
      {r.abierto && <div style={{ display: 'flex', flexDirection: 'column', gap: 8, margin: '0 0 2px 24px', padding: '10px 12px', borderRadius: 12, background: 'var(--mo-canvas)', border: '1px solid var(--mo-line)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="lbl" style={{ margin: 0, flex: 1 }}>Descuento</span>
          {dl > 0 && <span className="num" style={{ color: 'var(--mo-success-ink)', fontWeight: 700 }}>− {plata(dl)}</span>}
          <button className="ib ro" title="Eliminar" aria-label={`Eliminar el descuento de ${r.nombre}`} onClick={() => poner(i, (x) => ({ ...x, desc: null, abierto: false }))}><I k="sacar" c="ic16" /></button>
        </div>
        {editorDesc(r.desc, (d) => poner(i, (x) => ({ ...x, desc: d })), `Descuento de ${r.nombre}`)}
      </div>}
      </div>
    )
  }

  // Lo que ya está en la venta ⛔ se vuelve a elegir (21-dic: el buscador ofrecía el MISMO talle): lo que queda, lo que entra y el que se cambia.
  const varDe = new Map(ficha.lineas.map((l) => [l.id, `${l.producto}/${l.talle}`]))
  const enCurso = new Set([...ren.flatMap((r) => (r.estado === 'eliminado' ? [] : [r.por ? `${r.por.producto}/${r.por.talle}` : '', varDe.get(r.id) ?? ''])), ...nuevos.map((x) => `${x.producto}/${x.talle}`)])
  const ref0 = typeof busca === 'number' ? ren[busca].unit : null
  const buscador = busca === null ? null : (
    <div className="pick">
      <div className="pick-top"><span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>{busca === 'nuevo' ? <><I k="mas" c="ic16" />Agregar productos</> : <><I k="cambio" c="ic16" />En lugar de {ren[busca].nombre}</>}</span>
        <button className="ib" title="Cerrar" aria-label="Cerrar el buscador" onClick={() => setBusca(null)}><I k="x" c="ic16" /></button></div>
      <div className="campo"><I k="lupa" /><input autoFocus placeholder="Escaneá o buscá el producto" value={q} autoComplete="off" onChange={(e) => setQ(e.target.value)} /></div>
      <div className="lista-res">
        {q.trim().length < 3 ? null : buscando && !grupos.length ? <div style={{ fontSize: 13, color: 'var(--mo-mut)', padding: '8px 2px' }}>Leyendo…</div>
          : grupos.length ? grupos.map((g) => {
            const pr = precioDe(g[0])
            return (
              <div key={g[0].producto} className="gp">
                <div className="gp-top">{foto(g[0].nombre, g[0].sku, 24)}<b>{g[0].nombre}</b><span className="p">{pr == null ? '…' : plata(pr)}</span><span style={{ marginLeft: 'auto' }}>{ref0 == null || pr == null ? null : difPill(pr - ref0)}</span></div>
                <div className="mod"><span>Variante</span><div className="vchips">
                  {g.map((it) => { const ok = it.disponible > 0 && !enCurso.has(`${it.producto}/${it.talle}`); return (
                    <button key={it.talle} className="vchip" disabled={!ok} title={`${it.talleNombre ?? ''} · stock ${it.disponible}`} onClick={() => elegir(it)}>
                      {!ok && it.disponible <= 0 ? <I k="candado" c="ic14" /> : null}{it.talleNombre ?? it.sku}<span className={`st ${it.disponible === 1 ? 'uno' : ''}`}>{it.disponible}</span></button>) })}
                </div></div>
              </div>
            )
          }) : <div style={{ fontSize: 13, color: 'var(--mo-mut)', padding: '8px 2px' }}>Ningún producto coincide con «{q}».</div>}
      </div>
    </div>
  )

  const lbl = (t: string, hijo: React.ReactNode, ancho = false) => <label style={ancho ? { gridColumn: '1 / -1' } : undefined}><span className="lbl">{t}</span>{hijo}</label>
  const campo = (hijo: React.ReactNode) => <span className="campo chico" style={{ width: '100%' }}>{hijo}</span>
  const sel: React.CSSProperties = { flex: 1, border: 0, outline: 'none', background: 'transparent', font: 'inherit', fontWeight: 600, color: 'var(--mo-ink)', height: '100%' }
  const tipoDif = esCambio ? null : Math.abs(ahora - cobrado) < 0.01 ? 'igual' : ahora > cobrado ? 'cobrar' : 'devolver'

  return (
    <Capa onCerrar={onCerrar} titulo={titulo} extra={fila.facturada ? <span className="pill t-ne"><I k="factura" />Facturada</span> : null}>
      <div className="cv">
        <div className="panel">
          {esCambio && devuelve.length > 0 && <>
            <div className="h3" style={{ margin: 0, color: 'var(--mo-danger)' }}>Devuelve</div>
            {devuelve.map((l) => <div key={l.id} className="tk fuera" style={{ borderStyle: 'solid' }}>{foto(l.nombre ?? '', l.sku)}<div className="x"><div className="n" style={{ textDecoration: 'none', color: 'var(--mo-ink)' }}>{l.nombre}</div>{chips(l.talleNombre ?? null)}</div><span className="pr" style={{ textDecoration: 'none', color: 'var(--mo-danger)' }}>− {plata(Math.abs(l.importe))}</span></div>)}
          </>}
          <div className="h3" style={{ margin: esCambio ? '6px 0 0' : 0 }}>{esCambio ? 'Se lleva' : 'Productos'}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {ren.map(renglon)}
            {nuevos.map((x, j) => (
              <div key={`n${j}`} className="tk nuevo">{foto(x.nombre, x.sku)}<div className="x"><div className="n">{x.nombre}</div>{chips(x.talleNombre)}</div>
                {masMenos(x.cantidad, (n) => setNuevos((y) => y.map((z, k) => (k === j ? { ...z, cantidad: n } : z))), Math.max(1, x.disponible), x.nombre)}
                <span className="pr">{x.precio == null ? '…' : plata(x.precio * x.cantidad)}</span>
                <button className="ib ro" title="Eliminar" aria-label={`Eliminar ${x.nombre}`} onClick={() => setNuevos((y) => y.filter((_, k) => k !== j))}><I k="sacar" c="ic16" /></button></div>
            ))}
          </div>
          {conCantidades && (buscador ?? <button className="mas" onClick={() => { setBusca('nuevo'); setQ('') }}><I k="mas" c="ic16" />Agregar productos</button>)}

          <section style={{ borderTop: '1px solid var(--mo-line)', paddingTop: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="h3" style={{ margin: 0 }}>Datos</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(200px,1fr))', gap: 12 }}>
              {lbl('Cliente', campo(<input inputMode="numeric" value={doc} placeholder={`${fila.cliente} · DNI o CUIT`} onChange={(e) => setDoc(e.target.value)} />))}
              {lbl('Vendió', campo(<><input list="erp-vendedores" value={vendedor} placeholder={fila.vendio} onChange={(e) => setVendedor(e.target.value)} /><datalist id="erp-vendedores">{vendedores.map((x) => <option key={x} value={x} />)}</datalist></>))}
              {lbl('Entrega', campo(<select style={sel} value={entrega} onChange={(e) => setEntrega(e.target.value)}><option value="">Sin dato</option><option value="retira">Retira</option><option value="envio">Envío</option><option value="cadete">Cadete</option></select>))}
              {(entrega === 'envio' || entrega === 'cadete') && lbl('Dirección', campo(<input value={direccion} onChange={(e) => setDireccion(e.target.value)} />))}
              {lbl('Datos para facturar · documento', campo(<input inputMode="numeric" disabled={fila.facturada} value={facDoc} placeholder="DNI o CUIT" onChange={(e) => setFacDoc(e.target.value)} />))}
              {lbl('Condición frente al IVA', campo(<select style={sel} disabled={fila.facturada} value={facCond} onChange={(e) => setFacCond(e.target.value)}><option value="">Sin dato</option>{CONDICIONES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>))}
              {lbl('Nota', <textarea className="mo-input mo-input--multi" style={{ width: '100%', boxSizing: 'border-box', borderRadius: 12 }} value={nota} onChange={(e) => setNota(e.target.value)} />, true)}
            </div>
          </section>
        </div>

        <div className="panel" style={{ gap: 14 }}>
          {Math.abs(ahora - base) > 0.01
            ? <div className="antes-ahora"><div><div className="k">{esCambio ? 'Diferencia antes' : 'Antes'}</div><div className="a num">{plata(base)}</div></div><span className="flecha"><I k="flecha" c="ic20" /></span><div><div className="k">Ahora</div><div className="z num">{plata(ahora)}</div></div></div>
            : <div className="antes-ahora" style={{ gridTemplateColumns: 'minmax(0,1fr)' }}><div><div className="k">{esCambio ? 'Diferencia' : 'Total'}</div><div className="z num">{plata(base)}</div></div></div>}
          {tipoDif === 'cobrar' ? <div className="dif cob"><Cu k="sube" tono="wa" tam="s" /><span>A cobrar</span><b className="num">{plata(ahora - cobrado)}</b></div>
            : tipoDif === 'devolver' ? <div className="dif dev"><Cu k="baja" tono="in" tam="s" /><span>A devolver</span><b className="num">{plata(cobrado - ahora)}</b></div>
              : tipoDif === 'igual' ? <div className="dif igual"><Cu k="check" tono="ok" tam="s" /><span>Sin diferencia</span></div> : null}
          {!esCambio && (tieneForma || conDesc || descLineas > 0 || promos.length > 0) && <div><span className="lbl">Descuentos</span>
            {extra.descuentos?.motivo && conPrecio && <div className="dr" style={{ color: 'var(--mo-mut)' }}><span>{extra.descuentos.motivo}</span><span /></div>}
            <div className="dr" style={{ color: 'var(--mo-ink)' }}><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><I k="bolsa" c="ic14" />Productos</span><span className="num">{plata(dsc ? bruto : productos + descLineas)}</span></div>
            {promos.map((pr) => { const on = !promosOff.includes(pr.id); const m = on ? montoPromo(pr.id) : 0
              return conDesc
                ? <div key={pr.id} className={`dr ${on ? '' : 'off'}`}><label><input type="checkbox" checked={on} onChange={(e) => { const v = e.target.checked; setPromosOff((x) => (v ? x.filter((y) => y !== pr.id) : [...x, pr.id])) }} />{pr.nombre}</label><span className="num">{on ? `− ${plata(m)}` : ''}</span></div>
                : <div key={pr.id} className="dr"><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><I k="etiqueta" c="ic14" />{pr.nombre}</span><span className="num">− {plata(m)}</span></div> })}
            {descLineas - promos.reduce((a, pr) => a + (promosOff.includes(pr.id) ? 0 : montoPromo(pr.id)), 0) > 0.5 && <div className="dr"><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><I k="etiqueta" c="ic14" />Descuento de productos</span><span className="num">− {plata(descLineas - promos.reduce((a, pr) => a + (promosOff.includes(pr.id) ? 0 : montoPromo(pr.id)), 0))}</span></div>}
            {dsc?.compra && !desc && (conDesc
              ? <div className={`dr ${promosOff.includes(PROMO_COMPRA) ? 'off' : ''}`}><label><input type="checkbox" checked={!promosOff.includes(PROMO_COMPRA)} onChange={(e) => { const v = e.target.checked; setPromosOff((x) => (v ? x.filter((y) => y !== PROMO_COMPRA) : [...x, PROMO_COMPRA])) }} />{dsc.compra.nombre}</label><span className="num">{dCompra > 0 ? `− ${plata(dCompra)}` : ''}</span></div>
              : <div className="dr"><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><I k="etiqueta" c="ic14" />{dsc.compra.nombre}</span><span className="num">− {plata(dCompra)}</span></div>)}
            {conDesc && (desc
              ? <>
                <div className="dr"><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><I k="etiqueta" c="ic14" />Descuento a la venta{dMan > 0 ? ` · ${textoDesc(desc)}` : ''}</span>
                  <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span className="num">− {plata(dMan)}</span><button className="ib ro" title="Eliminar" aria-label="Eliminar el descuento a la venta" onClick={() => setDesc(null)}><I k="sacar" c="ic16" /></button></span></div>
                {editorDesc(desc, setDesc, 'Descuento a la venta')}
              </>
              : <button className="mas" style={{ marginTop: 6, height: 38 }} onClick={() => setDesc({ tipo: 'pct', valor: '' })}><I k="mas" c="ic16" />Descuento a la venta</button>)}
            {!conDesc && dMan > 0 && <div className="dr"><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><I k="etiqueta" c="ic14" />Descuento a la venta</span><span className="num">− {plata(dMan)}</span></div>}
            {tieneForma && (conDesc
              ? <div className={`dr ${formaOn ? '' : 'off'}`}><label><input type="checkbox" checked={formaOn} onChange={(e) => setFormaOn(e.target.checked)} />{pagoConDesc?.cuenta ?? 'Forma de pago'} {pctForma}%</label><span className="num">{formaOn ? `− ${plata(dForma)}` : ''}</span></div>
              : <div className="dr"><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><I k="etiqueta" c="ic14" />{pagoConDesc?.cuenta ?? 'Forma de pago'} {pctForma}%</span><span className="num">− {plata(dForma)}</span></div>)}
            {Math.abs(dRedondeo) > 0.5 && <div className="dr" style={{ color: 'var(--mo-mut)' }}><span>Redondeo</span><span className="num">{dRedondeo > 0 ? '+' : '−'} {plata(Math.abs(dRedondeo))}</span></div>}
          </div>}
          {cc && cc.diferencia > 0 && <>
            <label className={`sw ${bonifOn ? 'on' : ''}`}><Cu k="regalo" tono="pk" tam="s" /><span className="x">Bonificar la diferencia<small>{plata(cc.diferencia)}</small></span>
              <input type="checkbox" checked={bonifOn} onChange={(e) => { setBonifOn(e.target.checked); setBonifM(null) }} /><span className="tg" /></label>
            {bonifOn && <div className="bonm"><span className="campo chico">$<input inputMode="numeric" aria-label="Bonificación" value={Math.round(bonificacion)} onChange={(e) => { const v = Number(e.target.value.replace(/\D/g, '')); setBonifM(v > 0 ? v : 0) }} /></span>
              <button className={`bch ${bonificacion >= cc.diferencia ? 'on' : ''}`} onClick={() => setBonifM(null)}>Toda</button>
              <button className={`bch ${bonifM === Math.round(cc.diferencia / 2) ? 'on' : ''}`} onClick={() => setBonifM(Math.round(cc.diferencia / 2))}>50%</button></div>}
          </>}
          {cc && <div><span className="lbl">Cobro</span>
            {descForma > 0.5 && <div className="dr"><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><I k="etiqueta" c="ic14" />{NOMBRE_MEDIO[medio]} {PCT[medio]}% · diferencia</span><span className="num">− {plata(descForma)}</span></div>}
            {bonificacion > 0 && <div className="dr"><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><I k="regalo" c="ic14" />Bonificación</span><span className="num">− {plata(bonificacion)}</span></div>}
            <div className="dr" style={{ fontWeight: 700, fontSize: 15 }}><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><I k={medio === 'efectivo' ? 'billete' : medio === 'transferencia' ? 'banco' : 'tarjeta'} c="ic14" />{NOMBRE_MEDIO[medio]}</span>
              <span className="num">{cobroNuevo != null && Math.abs(cobroNuevo - cobrado) > 0.01 ? <><s style={{ color: 'var(--mo-mut2)', fontWeight: 500 }}>{plata(cobrado)}</s> → </> : null}{cobroNuevo == null ? '—' : plata(cobroNuevo)}</span></div>
            {cc0?.caja && (cc0.caja.abierta || !extra.cierre) && medio === 'efectivo' && cobroNuevo != null && Math.abs(cobroNuevo - cobrado) > 0.01 && (
              <div className="dr"><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><I k="caja" c="ic14" />Caja {cc0.caja.codigo}{!cc0.caja.abierta && <span className="pill t-ne">Cerrada · se recalcula</span>}</span><span className="num">{plata(cobrado)} → {plata(cobroNuevo)}</span></div>
            )}
            <AjusteDeCaja cierre={extra.cierre} efectivo={cc0 && medio === 'efectivo' ? cobroNuevo : null} />
          </div>}
          {tocaPlata && (pidePin
            ? <Encargada marca={marca} persona={persona} setPersona={setPersona} pin={pin} setPin={setPin}><label style={{ flex: 1, minWidth: 180 }}><span className="lbl">Motivo</span><span className="campo chico"><input value={motivo} maxLength={200} autoComplete="off" onChange={(e) => setMotivo(e.target.value)} /></span></label></Encargada>
            : <label><span className="lbl">Motivo</span><span className="campo chico"><input value={motivo} maxLength={200} autoComplete="off" onChange={(e) => setMotivo(e.target.value)} /></span></label>)}
          {(faltaDireccion || bloqueo || ahora < 0 || precioMalo) && <div className="aviso">{faltaDireccion ? 'Falta la dirección.' : bloqueo ?? (ahora < 0 ? 'El total no puede quedar en negativo.' : 'Revisá los precios.')}</div>}
          {error && <div className="aviso">{error}</div>}
          {hayAlgo && !listo && !trabajando && (() => {
            const falta = tocaPlata && faltaPrecio ? 'Falta el precio de un producto.' : tocaPlata && motivo.trim().length < MOTIVO_MINIMO ? 'Falta el motivo.' : pidePin && !persona ? 'Falta la encargada.' : pidePin && !/^\d{4}$/.test(pin) ? 'Falta el PIN.' : null
            return falta ? <div style={{ fontSize: 13, color: 'var(--mo-warning-ink)', fontWeight: 600, textAlign: 'center' }}>{falta}</div> : null
          })()}
          <button className="b p ancho" disabled={!listo} onClick={() => (tocaPlata ? setConfirmando(true) : void guardar())}><I k="check" c="ic16" />{trabajando ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </div>
      {confirmando && (
        <div className="velo" style={{ zIndex: 80 }}><div className="fondo" style={{ background: 'rgba(16,24,40,.45)' }} onClick={() => setConfirmando(false)} />
          <div className="dlg" role="dialog" aria-modal="true">
            <div className="hd"><Cu k="lapiz" tono="br" tam="l" /><div><p>¿Guardar {esCambio ? 'el cambio' : 'la venta'} {fila.ref}?</p><span className="pill t-ne" style={{ marginTop: 4 }}>{motivo.trim()}</span></div></div>
            <div className="bd">
              {ren.map((r) => r.estado === 'eliminado' ? <div key={r.id} className="rq"><span className="pill t-ro" style={{ textDecoration: 'line-through' }}>{r.nombre}{r.talle ? ` · ${r.talle}` : ''}</span></div>
                : r.estado === 'cambiado' && r.por ? <div key={r.id} className="rq"><span className="pill t-ro" style={{ textDecoration: 'line-through' }}>{r.nombre}{r.talle ? ` · ${r.talle}` : ''}</span><I k="flecha" c="ic14" /><span className="pill t-ok">{r.por.nombre}{r.por.talleNombre ? ` · ${r.por.talleNombre}` : ''}</span></div>
                  : r.cantidad !== r.max ? <div key={r.id} className="rq"><span className="pill t-wa">{r.nombre} · {r.max} → {r.cantidad}</span></div>
                    : precioNuevo(r) != null && precioNuevo(r) !== vigente(r) ? <div key={r.id} className="rq"><span className="pill t-wa">{r.nombre} · {plata(vigente(r))} → {plata(precioNuevo(r)!)}</span></div> : null)}
              {nuevos.map((x, k) => <div key={`c${k}`} className="rq"><span className="pill t-ok"><I k="mas" />{x.nombre}{x.talleNombre ? ` · ${x.talleNombre}` : ''}{x.cantidad > 1 ? ` × ${x.cantidad}` : ''}</span></div>)}
              <div className="cuentas" style={{ marginTop: 6 }}>
                {Math.abs(ahora - base) > 0.01 && <div className="r"><span style={{ color: 'var(--mo-mut)' }}>{esCambio ? 'Diferencia' : 'Total'}</span><span className="num"><s style={{ color: 'var(--mo-mut2)' }}>{plata(base)}</s> → <b>{plata(ahora)}</b></span></div>}
                {dsc && formaOn !== dsc.forma && <div className="r" style={{ color: 'var(--mo-mut)' }}><span>{formaOn ? 'Con' : 'Sin'} el {pctForma}% de {pagoConDesc?.cuenta ?? 'la forma de pago'}</span><span /></div>}
                {cambiaPromos && [...promos, ...(dsc?.compra ? [dsc.compra] : [])].filter((pr) => promosOff.includes(pr.id) !== (dsc?.promosApagadas ?? []).includes(pr.id)).map((pr) => <div key={`p${pr.id}`} className="r" style={{ color: 'var(--mo-mut)' }}><span>{promosOff.includes(pr.id) ? 'Sin' : 'Con'} la {pr.nombre}</span><span /></div>)}
                {lineasDesc.map((x) => <div key={`d${x.id}`} className="r" style={{ color: 'var(--mo-success-ink)' }}><span>{x.nombre} · {valorDe(x.desc) > 0 ? `descuento ${textoDesc(x.desc)}` : 'sin descuento'}</span><span className="num">{valorDe(x.desc) > 0 ? `− ${plata(descDe(x))}` : ''}</span></div>)}
                {!mismoDesc(desc, desc0Venta) && <div className="r" style={{ color: 'var(--mo-success-ink)' }}><span>Descuento a la venta · {dMan > 0 ? textoDesc(desc) : 'sin descuento'}</span><span className="num">{dMan > 0 ? `− ${plata(dMan)}` : ''}</span></div>}
                {bonificacion > 0 && <div className="r" style={{ color: 'var(--mo-success-ink)' }}><span>Bonificación</span><span className="num">− {plata(bonificacion)}</span></div>}
                {cc && cobroNuevo != null && <div className="r" style={{ fontWeight: 700 }}><span>Cobro · {NOMBRE_MEDIO[medio]}</span><span className="num"><s style={{ color: 'var(--mo-mut2)', fontWeight: 500 }}>{plata(cobrado)}</s> → {plata(cobroNuevo)}</span></div>}
                {tipoDif && tipoDif !== 'igual' && <div className="r" style={{ color: tipoDif === 'devolver' ? 'var(--mo-info)' : 'var(--mo-warning-ink)', fontWeight: 700 }}><span>{tipoDif === 'devolver' ? 'A devolver' : 'A cobrar'}</span><span className="num">{plata(Math.abs(ahora - cobrado))}</span></div>}
              </div>
            </div>
            <div className="ft"><button className="b" onClick={() => setConfirmando(false)}>Volver</button><button className="b p" onClick={() => void guardar()}><I k="check" c="ic16" />Guardar</button></div>
          </div>
        </div>
      )}
    </Capa>
  )
}
