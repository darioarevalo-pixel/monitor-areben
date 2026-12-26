import type { ConjuntoCaja } from '@/lib/caja/conjuntos.core.js'
/**
 * Caja, del lado del navegador (`/api/datos?recurso=caja`).
 *
 * El dinero lo calcula `lib/caja/core.core.js` en las DOS puntas: la pantalla para mostrarlo y el
 * servidor otra vez al confirmar. Acá ⛔ hay reglas: sólo el camino a la API y sus tipos.
 */

import { apiFetch } from '@/lib/api-fetch'
import type { LogoTicket } from '@/lib/caja/ticket'
import { storeCaja } from '@/lib/caja/marca'
import { anotarError } from '@/lib/errores/anotar'
import type { FormasDePago } from '@/lib/caja/formas-pago.core.js'

export type ReglaCuenta = { nombre: string; descuento: number; efectivo?: boolean; esperaPago?: boolean }
export type Medio = 'efectivo' | 'transferencia' | 'debito' | 'credito'
/** V4: las cuentas de oferta y las 6 cuotas pueden ⛔ existir en la tienda (BDI) ⇒ null. */
export type Medios = {
  efectivo: { normal: number; feria: number | null }
  transferencia: { opciones: number[]; feria: number | null }
  debito: { normal: number }
  credito: { normal: number; promo: number; seisCuotas: number | null; minSeisCuotas: number }
  tarjetaOferta?: number | null
}
/** `medios` ⛔ está hasta que se corre `sql/migrate-caja-medios.sql`. */
/** `feriaProductos` (Bruno, 5-oct): los productos de feria trabados —sólo efectivo o transferencia, a la cuenta de feria—. */
export type ProductoFeria = { id: number; nombre: string }
export type ModoOferta = 'final' | 'descuento' | 'recargo' | 'no'
export type Oferta = { efectivo: ModoOferta; transferencia: ModoOferta; debito: ModoOferta; credito: ModoOferta; recargo: number }
/** Una promo del local (W5). La regla vive en `lib/caja/promos.core.js`; ésta es la forma que guarda. */
export type TipoPromo = 'nxm' | 'segunda_unidad' | 'pct' | 'monto_minimo' | 'cantidad' | 'llevando' | 'llevando_precio' | 'regalo'
/** `excluidos`: los productos que se RESTAN de todo el local o de las categorías (10-nov). */
export type AlcancePromo = { tipo: 'todo'; excluidos?: ProductoFeria[] } | { tipo: 'categorias'; categorias: string[]; excluidos?: ProductoFeria[] } | { tipo: 'productos'; productos: ProductoFeria[] }
/** Un escalón de la promo por cantidad: desde `desde` unidades, `pct` % a todas. */
export type EscalonPromo = { desde: number; pct: number }
export type PromoCaja = { id: string; nombre: string; tipo: TipoPromo; lleva?: number; paga?: number; pct?: number; minimo?: number; pesos?: number; escalones?: EscalonPromo[]; /** «llevando_precio»: a cuánto queda la prenda (26-nov). */ precio?: number; alcance: AlcancePromo; /** «llevando»: lo que hay que llevar para que valga (la funda del templado). */ requiere?: AlcancePromo; desde: string; hasta: string | null; activa: boolean }
/** `transferenciaA`: la cuenta de GN de la transferencia, YA resuelta por el servidor desde la cuenta de MP en uso (null sin mapeo). */
export type Reglas = { redondeo: number; cuentas: Record<number, ReglaCuenta>; medios?: Medios; transferenciaA?: number | null; transferenciaPorMp?: Record<string, number>; feriaProductos?: ProductoFeria[]; /** Las campañas de Liquidación que son feria (Bruno, 11-oct). */ feriaCampanias?: string[]; precioCampanias?: string[]; preciosFijos?: Record<string, number>; preciosDeCampania?: Record<string, number>; pctCampanias?: Array<{ campania: string; nombre: string; efectivo: number; transferencia: number; debito?: number }>; pctDePrendas?: Record<string, { nombre: string; efectivo: number; transferencia: number; debito?: number }>; /** Los productos con el precio de esas campañas aplicado: los resuelve el servidor. */ feriaIdsCampania?: number[]; /** El precio de cada uno en su campaña de feria (13-oct): manda sobre el de Tienda Nube. */ feriaPrecios?: Record<string, number>; promos?: PromoCaja[]; /** Cómo se cobra la oferta por forma de pago (Bruno, 12-oct; `normalizarOferta`). */ oferta?: Partial<Oferta>; /** V4: false ⇒ la transferencia se confirma sin mirar Mercado Pago. */ verificarTransferencia?: boolean; transferenciaFija?: number | null; titulares?: Partial<Record<'areben' | 'dario' | 'bruno', number>> }
/** Un descuento a mano, a una prenda o a toda la venta. */
export type Rebaja = { tipo: 'pct' | 'pesos'; valor: number }
/** `ticket_logo`: el logo del ticket (null sin logo, o sin `sql/migrate-caja-logo.sql`). */
/** `versiones`: las de las listas que se guardan ENTERAS (promos, productos de feria): se mandan al guardar para ⛔ pisar a otro admin. */
/** `campaniasLiq`: sólo a un admin, para elegir cuáles son de feria. */
export type CampaniaLiq = { id: string; nombre: string; estado: string }
export type Config = { /** Zattia y Stunned en un solo cobro (Bruno 25-dic): sólo si el servidor lo sabe guardar. */ dos_marcas?: boolean; /** 🩱 Las bikinis (Bruno 22-nov): cada una con sus partes y lo que vale cada parte; null si no se pudieron leer. */ conjuntos?: ConjuntoCaja[] | null; conjuntos_error?: string; /** El depósito Evento del ERP está PRENDIDO: se ofrece la «Caja del evento» (29-oct). */ evento_activo?: boolean; /** Las líneas de esta Caja que ya venden por el ERP (`erp_corte`: Stunned 28-oct, BDI 15/16-nov, Zattia 23-nov); `null` si no se pudieron leer. */ erp_lineas?: string[] | null; /** Stunned ya vende por el ERP (`erp_lineas` la tiene): un ticket es de UNA marca. */ stunned_erp?: boolean; /** Stunned todavía ⛔ cortó: el cambio suelto va en prueba. */ stunned_prueba?: boolean; /** El precio LOCAL de Stunned CARGADO en el ERP (Bruno 28-oct), product_id → precio; null si no se pudo leer. */ stunned_local?: Record<string, number> | null; /** Por qué no se pudo leer el precio local del ERP (la Caja cobra el de TN y lo avisa). */ stunned_local_error?: string; reglas: Reglas; politica_cambio: string | null; ticket_logo?: LogoTicket | null; /** El de Stunned (Bruno, 12-oct): sale si el ticket lleva prendas de Stunned. */ ticket_logo_stunned?: LogoTicket | null; versiones?: { promos: string; feriaProductos: string }; campaniasLiq?: CampaniaLiq[]; /** V4: la marca de la Caja (`tienda` = su Tienda Nube, de donde sale el logo). */ marca?: { store: string; nombre: string; tienda: string | null; /** La Tienda Nube de Stunned (sólo Zattia): de ahí sale el logo de Stunned. */ tiendaStunned?: string | null } }

/** Una cuenta de cobro de GN. `regla` en null ⇒ la Caja ⛔ la cobra (sin %, o con recargo). */
export type CuentaGN = { id: number; nombre: string; regla: ReglaCuenta | null }

export type Variante = { product_id: number; size_id: number; product_name: string; size_name: string; sku: string | null; barcode: string | null }
/** `vivo` = leído de GN recién; `espejo` = el de anoche, porque GN ⛔ contestó (`motivo`). */
/** `atras`: los estantes del depósito de atrás donde está el producto (Ubicaciones depósito); vacío = todo en percha. */
/** `precio`: el de lista del local en el ERP, para la prenda que la lista de la Caja todavía ⛔ tiene (#cd9acd08). */
export type Stock = { local: number; deposito: number; fuente: 'vivo' | 'espejo' | 'erp'; motivo?: string; atras?: string[]; precio?: number }
/** `candidatos`: el código es de varias prendas, o se buscó por nombre. `local` = stock del local de anoche; `mas` = las que no entraron. */
export type Candidato = Variante & { local?: number }
export type Producto = { variante: Variante; stock: Stock } | { candidatos: Candidato[]; mas?: number }

/** `esperando_pago`: cobrada por transferencia, el pago todavía ⛔ apareció en MP (F5). `cancelada`: ⛔ llegó y la cajera la canceló. `descartada`: GN la rechazó y se resolvió que ⛔ se cobró (B2). */
/** ¿La venta ya llegó adonde va (GN, o el ERP si es de Stunned)? */
export const ventaLlego = (v: { estado: string }): boolean => v.estado === 'en_gn' || v.estado === 'en_erp'
/** El número de la venta: el de GN o, si es del ERP (Stunned), el del ERP; `null` mientras ⛔ llegó a ninguno. */
export const numeroDeLaVenta = (v: { gn_number: number | null; erp_numero?: number | null }): number | null => v.gn_number ?? v.erp_numero ?? null

export type EstadoVenta = 'borrador' | 'enviando' | 'en_gn' | 'en_erp' | 'error' | 'esperando_pago' | 'cancelada' | 'descartada'
/** B2: cómo se resolvió una venta que GN rechazó. */
export type Resolucion = { tipo: 'a_mano' | 'descartada'; por: string | null; en: string; nota: string; gn_number?: number }
/** B5: lo hecho a mano en la venta, en pesos (a la venta, a las prendas, bajando el precio). */
/** `publicidad` (25-nov): lo a favor de la persona; ⛔ es descuento a mano (`lib/caja/publicidad.core.js`). */
export type PublicidadGuardada = { persona: string; a_favor: number; usado: number; sobra: number; canje_id?: number; bikinis?: number | null; lleva?: number | null }
export type AMano = { venta: number; prendas: number; precios: number; publicidad?: PublicidadGuardada }
/** Un renglón como quedó guardado: con lo que necesita el ticket. */
export type RenglonGuardado = { product_id: number; size_id: number; cantidad: number; precio: number; importe?: number; nombre: string | null; talle: string | null; /** Para el logo de la marca (12-oct); las ventas anteriores ⛔ lo tienen. */ sku?: string | null; promos?: string[]; /** B5: el de la etiqueta, si la cajera lo cambió. */ precio_lista?: number; /** 14-oct: qué contestó la cajera al escanearla de nuevo. */ repetida?: { si: number; no: number; en: string[] }; /** Se vendió el exhibido (26-dic). */ exhibido?: boolean; /** 🎁 La gift card que se vendió en este renglón: «····9ABC». */ gift?: string }
export type PagoGuardado = { cuenta: number; base: number; rebaja?: number; porcentaje: number; descuento: number; redondeo: number; monto: number; /** 🎁 Con qué gift card: «····9ABC». */ gift?: string }
/** Una gift card de la venta, para el ticket. `saldo`: el que le quedó. */
export type GiftDeVenta = { fin: string; que: 'cargada' | 'usada'; monto: number; saldo: number; vence: string | null }
export type Venta = {
  /** Zattia y Stunned en un solo cobro: las dos ventas, mientras se espera (y cuando llega) la transferencia. */
  juntas?: Venta[]
  gift_tarjetas?: GiftDeVenta[]
  id: string
  estado: EstadoVenta
  pagos: PagoGuardado[]
  subtotal: number
  total: number
  paga_con: number | null
  email: string | null
  gn_number: number | null
  /** El número que le dio el ERP (ventas de Stunned, `destino = 'erp'`); `gn_number` es el de GN. */
  erp_numero?: number | null
  /** `erp` = venta de Stunned que va al ERP, ⛔ a GN (`destino` de `caja_venta`). */
  destino?: 'erp' | null
  /** Cómo quedó el ticket por mail: `encolado`, `ya estaba`, `sin automation`, `error: …`, o null. */
  ticket_mail?: string | null
  usuario: string | null
  intentos: number
  ultimo_error: string | null
  reintentable: boolean | null
  creada_en: string
  renglones?: RenglonGuardado[]
  /** Lo que tiene que llegar por transferencia; null si la venta ⛔ espera. */
  espera_monto?: number | null
  mp_pago_id?: string | null
  /** `varios`: completada sumando cobros; `otra_cuenta`: transfirió a otra cuenta nuestra (Bruno, 12-oct); `pin`: la plata
   * llegó y el sistema ⛔ la conectó, autorizó la encargada (ítem 769, Bruno 3-dic). */
  mp_cruce?: 'solo' | 'cajera' | 'admin' | 'varios' | 'otra_cuenta' | 'pin' | 'comprobante' | null
  /** Lo que llegó menos lo esperado (la tolerancia de $100; negativo = de menos). */
  mp_diferencia?: number | null
  /** `cambio_pago`: se canceló para cobrarla de otra forma (⛔ «no llegó»). */
  cancelada_motivo?: string | null
  a_mano?: AMano | null
  resolucion?: Resolucion | null
  /** Quién confirmó la transferencia y cómo: B3 (admin, con `comprobante`), los cobros sumados (`cobros`) o la otra cuenta (`titular`, `banco`, y si salió el `mail`). */
  confirmacion?: {
    por: string | null
    en: string
    comprobante?: string
    cobros?: Array<{ id: string; monto: number; cuando: string }>
    titular?: string
    banco?: string
    mail?: { enviado_en?: string; a?: string[]; error?: string }
    /** Con PIN (`pin`): la encargada que autorizó, el motivo, el nº de operación y el pago de MP que se ató, si había. */
    autoriza?: string
    motivo?: string
    operacion?: string
    atado?: { id: string; monto: number; cuando: string; en?: string }
    /** Con comprobante (`comprobante`, 4-dic): el mail a Dirección cuando el pago ⛔ apareció en una hora. */
    aviso?: { en: string; a?: string[]; error?: string }
  } | null
}

/**
 * Lo que pasa trabajando bien y vuelve como error: falta de stock (pide el PIN) y un código que ⛔ existe. Se guarda igual, pero
 * ⛔ cuenta como falla.
 */
const esNormal = (accion: string, status: number, j: { sinStock?: boolean } | null) => !!j?.sinStock || (accion === 'producto' && status === 404)

/** Cada rechazo o caída de la Caja queda guardado solo (Bruno, 16-dic): `lib/errores/anotar.ts`. ⛔ Lleva el pedido. */
const anotar = (accion: string, e: { tipo: 'rechazo' | 'caida'; estado?: number; texto: string; normal?: boolean }) =>
  anotarError({ pantalla: 'Caja', marca: storeCaja(), accion, ...e })

/** El pedido, anotando si ⛔ hubo respuesta (sin conexión). */
const pedir = (accion: string, url: string, opts?: RequestInit) =>
  apiFetch(url, opts).catch((e) => {
    anotar(accion, { tipo: 'caida', texto: `Sin respuesta: ${(e as Error)?.message || 'sin conexión'}` })
    throw e
  })

async function leer<T>(r: Response, fallo: string, accion: string): Promise<T> {
  const j = await r.json().catch(() => null)
  if (!r.ok) {
    anotar(accion, { tipo: r.status >= 500 ? 'caida' : 'rechazo', estado: r.status, texto: (j && j.error) || fallo, normal: esNormal(accion, r.status, j) })
    const e = new Error((j && j.error) || fallo) as Error & { status?: number; datos?: unknown }
    e.status = r.status
    e.datos = j
    throw e
  }
  return j as T
}

/**
 * El PUESTO de este equipo (29-oct): el local o el EVENTO (lib/caja/puesto.core.js). Cada puesto tiene su turno; el del
 * evento vende Stunned desde el depósito Evento del ERP. Lo elige la pantalla al abrir la caja y lo recuerda este navegador.
 */
export type Puesto = 'local' | 'evento'
const CLAVE_PUESTO = 'caja-puesto'
export function puestoCaja(): Puesto {
  if (storeCaja() !== 'zattia') return 'local'
  try { return localStorage.getItem(CLAVE_PUESTO) === 'evento' ? 'evento' : 'local' } catch { return 'local' }
}
export function elegirPuesto(p: Puesto) {
  try { if (p === 'evento') localStorage.setItem(CLAVE_PUESTO, 'evento'); else localStorage.removeItem(CLAVE_PUESTO) } catch { /* sin almacenamiento: el local */ }
}

// V4: el `store` es el de la marca activa de la pestaña (`usarMarcaCaja`, lib/caja/marca.ts).
const get = <T>(q: string, fallo: string) => pedir(new URLSearchParams(q).get('action') || '', `/api/datos?recurso=caja&store=${storeCaja()}&deposito=${puestoCaja()}&${q}&nc=${Date.now()}`).then((r) => leer<T>(r, fallo, new URLSearchParams(q).get('action') || ''))

const post = <T>(body: Record<string, unknown>, fallo: string) =>
  pedir(String(body.action || ''), '/api/datos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recurso: 'caja', store: storeCaja(), deposito: puestoCaja(), ...body }),
  }).then((r) => leer<T>(r, fallo, String(body.action || '')))

/** Lo que `confirmar` rebota con `sinStock`: las prendas que el ERP da sin stock. La venta ⛔ se guardó. */
export type PrendaSinStock = { product_id: number; size_id: number; nombre: string | null; talle: string | null; hay: number; pide: number }

export const leerConfig = () => get<Config>('action=config', 'No se pudo leer la configuración de la Caja.')
export const leerCuentas = () => get<{ cuentas: CuentaGN[] }>('action=referencias', 'No se pudieron leer las cuentas de cobro.')
export const buscarProducto = (codigo: string) => get<Producto>(`action=producto&codigo=${encodeURIComponent(codigo)}`, 'No se pudo buscar el producto.')
/** La lista mientras se escribe: con stock en el local, y aparte las que ⛔ tienen (el botón «Mostrar sin stock»). */
/** Un producto de la lista del POS (Bruno, 5-oct): sus variantes que coinciden, las del local primero. `local` = de anoche. */
export type ProductoLista = { product_id: number; product_name: string; local: number; variantes: Candidato[] }
export type ListaNombre = { conStock: ProductoLista[]; sinStock: ProductoLista[]; masCon: number; masSin: number }
export const buscarNombre = (q: string) => get<ListaNombre>(`action=buscar&q=${encodeURIComponent(q)}`, 'No se pudo buscar el producto.')
/** El stock del local AHORA de todo el producto. Falla si Gestión Nube o el ERP ⛔ contestan. */
export const stockEnVivo = (productId: number) =>
  get<{ variantes: Candidato[] }>(`action=stock-producto&product_id=${productId}`, 'No se pudo confirmar el stock.')
export const elegirVariante = (v: Variante) =>
  get<Producto>(`action=producto&product_id=${v.product_id}&size_id=${v.size_id}`, 'No se pudo traer el producto.')
export const leerPendientes = () => get<{ ventas: Venta[] }>('action=pendientes', 'No se pudieron leer las ventas pendientes.')
/** «Publicidad con saldo» (25-nov): las ventas con publicidad a las que les sobró algo a favor, de la más nueva a la más vieja. */
export type VentaConPublicidad = { id: string; estado: string; subtotal: number; total: number; a_mano: AMano & { publicidad: PublicidadGuardada }; anulada?: boolean | null; gn_number: number | null; erp_numero: number | null; usuario: string | null; creada_en: string }
/** El canje de bikinis en el POS (2-dic): los canjes de la marca que se pueden retirar, para el buscador de Publicidad. */
export type CanjePos = { id: number; numero: string; persona: string; nombre: string; instagram: string | null; bikinis: number; /** BDI (22-dic): las fundas acordadas (`canje-fundas.core.js`); con ellas, `bikinis` va en 0. */ fundas?: number }
export const leerCanjesPos = () => get<{ canjes: CanjePos[] }>('action=canjes', 'No se pudieron leer los canjes.')
export const leerPublicidadConSaldo = () => get<{ ventas: VentaConPublicidad[]; dias: number }>('action=publicidad', 'No se pudo leer la publicidad con saldo.')
/** B1: las ventas del turno (sin id, el abierto), de la más nueva a la más vieja: para reimprimir. */
export const leerVentasTurno = (turnoId?: string) =>
  get<{ ventas: Venta[] }>(`action=ventas${turnoId ? `&turno=${encodeURIComponent(turnoId)}` : ''}`, 'No se pudieron leer las ventas de la caja.')
/** E: el POS manda solo las cobradas que ⛔ llegaron a GN (cada 3 min mientras está abierto). */
export const reintentarPendientes = () => post<{ intentadas: number; llegaron: number }>({ action: 'reintentar-pendientes' }, 'No se pudieron reintentar las ventas pendientes.')

/** `pos`: una venta hecha en el POS de GN (13-oct, las dos cajas en paralelo); si no, el cobro de un pedido web. */
export type CobroGN = { id: number; venta: number | null; tn: string | null; cliente: string | null; cuenta: number; monto: number; en: string; pos?: boolean }
/** v2, W3: el turno propio de la Caja (`lib/caja/cierre.core.js`). */
export type ResumenTurno = {
  porCuenta: { cuenta: number; nombre: string; efectivo: boolean; monto: number; cobros: number }[]
  /** Lo mismo sumado por forma de pago (13-oct). Un resumen guardado antes ⛔ lo trae. */
  porForma?: { nombre: string; efectivo: boolean; monto: number; cobros: number }[]
  total: number
  ventas: number
  /** `deEspera`: la parte en efectivo de las ventas que esperan la transferencia (A2): ya está en el cajón. */
  efectivo: { fondo: number; cobrado: number; deEspera?: number; cobradoGN: number; cobradoERP?: number; cobradoCambios?: number; aportes?: number; salidas: number; esperado: number }
  /** W3b: el efectivo cobrado EN GN durante el turno que ⛔ es venta presencial. `null` = GN ⛔ contestó. */
  cobrosGN: CobroGN[] | null
  /** 29-oct: los pedidos web de Stunned cobrados en efectivo, del ERP (`id` = `erp-<número>`). `null` = el ERP ⛔ contestó; un
   *  resumen guardado antes ⛔ lo trae. */
  cobrosERP?: (Omit<CobroGN, 'id' | 'cuenta'> & { id: string; cambio?: boolean })[] | null
  esperando: { id: string; estado: EstadoVenta; total: number; creada_en: string }[]
  sinGN: { id: string; estado: EstadoVenta; total: number; creada_en: string }[]
  /** A12: las anuladas del turno (⛔ suman): las anuladas a mano en GN y las del ERP (`estado = 'en_erp'`, Stunned, con su
   *  `erp_numero`). `null` = ⛔ se pudo mirar GN. */
  anuladasGN?: { id: string; estado?: string; total: number; creada_en: string; gn_number: number | null; erp_numero?: number | null }[] | null
  /** B5: lo hecho a mano en el turno. */
  aMano?: { ventas: number } & AMano
  /** 🎁 Gift cards del turno: lo usado ⛔ está en `total`; lo cargado sí, por su forma de pago. */
  gift?: { usadas: number; usado: number; vendidas: number; cargado: number }
  /** 💳 Lo pagado con saldo a favor: ⛔ suma al total. */
  saldoFavor?: { usos: number; usado: number }
  /** Todas las líneas de esta Caja ya estaban en el ERP al abrirla (BDI desde su corte): GN ⛔ cuenta. Un resumen guardado
   *  antes ⛔ lo trae. */
  soloErp?: boolean
}
/** Fase B: cuántos billetes de cada valor (`{ "20000": 3 }`). El total lo rearma el servidor. */
export type Conteo = Record<string, number>
export type ConteoGuardado = { billetes: Conteo; total: number; en: string; por: string | null; esperado?: number; diferencia?: number }
export type Conteos = { apertura?: ConteoGuardado; intermedios?: ConteoGuardado[]; cierre?: ConteoGuardado }
/** Un movimiento de efectivo del turno: `salida` resta, `aporte` suma (B4). El anulado queda tachado. */
export type SalidaTurno = { id: string; tipo?: 'salida' | 'aporte'; monto: number; motivo: string; usuario: string | null; usuario_cuenta?: string | null; creado_en: string; anulado_en?: string | null; anulado_por?: string | null; anulado_motivo?: string | null }
export type Turno = {
  id: string
  abierto_en: string
  abierto_por: string | null
  /** Quién abrió, con un dato que ⛔ cambia (el mail del padrón): la fase C lo usa para el POS. */
  abierto_por_usuario?: string | null
  fondo: number
  cerrado_en: string | null
  cerrado_por: string | null
  contado: number | null
  esperado: number | null
  nota: string | null
  conteos?: Conteos | null
  resumen?: ResumenTurno & { diferencia?: number }
  salidas?: SalidaTurno[]
  /** El número del cierre = el código del sobre (`codigoArqueo`); sin sql/migrate-caja-arqueo.sql ⛔ viene. */
  numero?: number | null
  /** El arqueo del sobre (`lib/caja/arqueo.core.js`): null = sin recibir. */
  arqueo?: ArqueoSobre | null
}
export type ArqueoSobre = {
  estado: 'bien' | 'diferencia'; esperado: number; contado: number; diferencia: number; nota: string | null
  por: string | null; por_usuario?: string | null; en: string; anterior?: ArqueoSobre | null
}
/**
 * `liviano`: la fila sola, sin `resumen` ni `ultimos` (⛔ consulta GN): para dibujar el POS sin esperar.
 * `fresco`: relee los cobros de GN sin el cache de 60 s (la ventana de cierre, 22-oct).
 */
export const leerTurno = (liviano = false, fresco = false) =>
  get<{ turno: Turno | null; ultimos: Turno[] }>(liviano ? 'action=turno&liviano=1' : fresco ? 'action=turno&fresco=1' : 'action=turno', 'No se pudo leer la caja.')
export const abrirTurno = (fondo: number, conteo?: Conteo | null) =>
  post<{ turno: Turno }>({ action: 'abrir-turno', fondo, ...(conteo ? { conteo } : {}) }, 'No se pudo abrir la caja.')
export const sacarEfectivo = (monto: number, motivo: string, tipo: 'salida' | 'aporte' = 'salida') =>
  post<{ turno: Turno }>({ action: 'salida', monto, motivo, tipo }, tipo === 'aporte' ? 'No se pudo registrar el ingreso.' : 'No se pudo registrar la salida.')
/** B4: anula una salida o un aporte del turno abierto (⛔ se borra: queda tachado). */
export const anularMovimiento = (id: string, motivo: string) => post<{ turno: Turno }>({ action: 'anular-mov', id, motivo }, 'No se pudo anular.')
/** `sinCobrosGN`: cerrar aunque GN ⛔ contestó los cobros web (A3); el servidor exige la nota. */
export const cerrarTurno = (id: string, contado: number, nota: string, conteo?: Conteo | null, sinCobrosGN = false) =>
  post<{ turno: Turno }>({ action: 'cerrar-turno', id, contado, nota, ...(conteo ? { conteo } : {}), ...(sinCobrosGN ? { sinCobrosGN: true } : {}) }, 'No se pudo cerrar la caja.')
/** El conteo intermedio: ⛔ cierra nada, queda en el turno con lo que tenía que haber. */
export const contarBilletes = (id: string, conteo: Conteo) => post<{ turno: Turno }>({ action: 'contar', id, conteo }, 'No se pudo guardar el conteo.')

/** Un pedido de Tienda Nube por empaquetar (v2, W1). `sinPagar`: «a convenir», paga al retirar. `horas` desde que se pagó (o se hizo). */
export type PedidoWeb = {
  numero: number
  sinPagar: boolean
  desde: string | null
  horas: number | null
  envioTipo: string | null
  envio: string | null
  prendas: Array<{ sku: string; nombre: string; cantidad: number }>
  sinSku: number
}
/** `porSku`: qué pedidos llevan cada variante. `fuera`: lo ya escaneado en Logística, por pedido y variante (`pid_sid`). `noLeidas`: órdenes del rango que TN ⛔ devolvió. `guardada`: la del aparato, mientras llega la nueva. */
export type PedidosWeb = { pedidos: PedidoWeb[]; porSku: Record<string, Array<{ numero: number; cantidad: number; sinPagar: boolean }>>; fuera?: Record<string, Record<string, number>>; noLeidas: number; leidoEn: string; guardada?: boolean }
export const leerPedidosWeb = () => get<PedidosWeb>('action=pedidos-web', 'No se pudieron leer los pedidos web.')

/** `rebaja` es SÓLO la de la cajera: la promo la aplica el servidor (con `categorias`, las de Tienda Nube). */
export type ItemConfirmar = { product_id: number; size_id: number; cantidad: number; precio: number; rebaja?: Rebaja | null; categorias?: string[]; nombre?: string; talle?: string; foto?: string | null; /** 🎁 El código de la gift card que se vende en este renglón. */ gift?: string; /** B5: el de la etiqueta (para mostrar si la cajera lo cambió). */ precioLista?: number | null; /** Se vende el exhibido (26-dic). */ exhibido?: boolean }
export type PagoConfirmar = { cuenta: number; base?: number }

/** `reintentable` sólo importa si la venta quedó en `error`. */
export type Resultado = { venta: Venta; reintentable?: boolean }

/** La gift card escaneada (`estadoGift`), con el producto del ERP con que se vende. */
export type GiftLeida = { fin: string; estado: 'inactiva' | 'pendiente' | 'activa' | 'anulada' | 'vencida' | 'agotada'; saldo: number; vence: string | null }
type GiftConProducto = { gift: GiftLeida; producto: { product_id: number; size_id: number } }
/** Escaneada: directo. Tipeada: con la encargada y su PIN. */
export const leerGiftCard = (codigo: string, encargada?: { persona: string; pin: string }) =>
  encargada
    ? post<GiftConProducto>({ action: 'gift', codigo, encargada }, 'No se pudo leer la gift card.')
    : get<GiftConProducto>(`action=gift&codigo=${encodeURIComponent(codigo)}`, 'No se pudo leer la gift card.')

/** 💳 El saldo a favor de una clienta por DNI (Bruno 18-dic, «Gift card o DNI»). `cliente` null = ninguna ficha con ese DNI. */
export const leerSaldoCaja = (doc: string) =>
  get<{ cliente: { nombre: string } | null; saldo: number }>(`action=saldo&doc=${encodeURIComponent(doc)}`, 'No se pudo leer el saldo a favor.')

export const confirmarVenta = (v: { id: string; giftPagos?: { codigo: string; monto: number }[]; saldoPago?: { doc: string; monto: number }; items: ItemConfirmar[]; pagos: PagoConfirmar[]; total: number; descuentoVenta: Rebaja | null; email: string | null; nota?: string | null; pagaCon: number | null; encargada?: { persona: string; pin: string }; /** `motivo` y `bonificados` (los índices de los renglones): lo que autoriza la encargada con su PIN (Bruno, 22-dic). */ publicidad?: (({ persona: string; aFavor: number } | { canjeId: number }) & { motivo?: string; bonificados?: number[] }) | null }) =>
  post<Resultado & { avisoCanje?: string }>({ action: 'confirmar', ...v }, 'No se pudo confirmar la venta.')

/** Zattia y Stunned en un solo cobro: las dos ventas entran juntas o no entra ninguna. `espera`: falta la transferencia, por el total. */
export const confirmarDosMarcas = (v: { id: string; ventas: { linea: string; items: ItemConfirmar[]; pagos: PagoConfirmar[]; total: number }[]; total: number; email: string | null; nota: string | null; pagaCon: number | null; encargada?: { persona: string; pin: string } }) =>
  post<{ ventas: Venta[]; espera?: Venta | null }>({ action: 'confirmar-dos-marcas', ...v }, 'No se pudo confirmar la venta.')

/** «Pendiente de exhibición» (Bruno, 26-dic): se vendió el exhibido, o se agregó a mano. `habilitado` false = falta la migración, o ⛔ es Zattia. */
export type PendienteExhibicion = { product_id: number; size_id: number; sku: string | null; barcode: string | null; nombre: string; talle: string; local: number }
export type Exhibicion = { habilitado: boolean; pendientes: PendienteExhibicion[] }
export const leerExhibicion = () => get<Exhibicion>('action=exhibicion', 'No se pudo leer lo pendiente de exhibición.')
export const buscarExhibicion = (q: string) => get<{ productos: PendienteExhibicion[]; exacto: boolean }>(`action=exhibicion-buscar&q=${encodeURIComponent(q)}`, 'No se pudo buscar el producto.')
export const agregarExhibicion = (v: { product_id: number; size_id: number }) =>
  post<Exhibicion>({ action: 'exhibicion-agregar', product_id: v.product_id, size_id: v.size_id }, 'No se pudo agregar el producto.')
/** Con `codigo` lo cerró el lector; con la variante, la tilde. */
export const cerrarExhibicion = (que: { codigo: string } | { product_id: number; size_id: number }) =>
  post<Exhibicion & { exhibido?: { nombre: string; talle: string } }>({ action: 'exhibicion-cerrar', ...que }, 'No se pudo marcar como exhibido.')

/** ✉️ Cómo queda la venta después de enviar el ticket por mail. */
export type TicketEnviado = { email: string; ticket_mail: string }
/** Enviar o reenviar el ticket de una venta ya cobrada. `reenvio`: el uuid del toque, que deduplica. */
export const enviarTicketDeVenta = (id: string, email: string, reenvio: string) =>
  post<TicketEnviado>({ action: 'enviar-ticket', id, email, reenvio }, 'No se pudo enviar: volvé a intentar.')

/** Un pago de MP que puede ser el de la venta. ⛔ Trae datos de quien pagó. */
export type PagoMP = { id: string; monto: number; cuando: string; origen: 'mp' | 'banco' | 'tarjeta' | 'otro' }
export type Cruce =
  | { estado: 'esperando' }
  | { estado: 'llego'; por: 'solo' | 'cajera'; pago: PagoMP }
  | { estado: 'elegir'; candidatos: Array<PagoMP & { diferencia: number }>; motivo: string }
  | { estado: 'invalido' | 'sin_cuenta'; motivo: string }
  | { estado: 'ya' | 'cancelada' }

/** ¿Llegó la transferencia? Con `pago`, la cajera eligió cuál es. Si llegó, la venta ya salió a GN. */
/**
 * Un pago reciente de la cuenta de MP (paso «Validar transferencia», Bruno 12-oct). `coincide`: cae en la
 * tolerancia del monto; `diferencia`: el pago menos lo esperado.
 */
export type PagoReciente = PagoMP & { coincide: boolean; diferencia: number }
/** `todos`: la cajera está sumando cobros y necesita ver más que los últimos 5. */
export const cruzarVenta = (id: string, pago?: string, todos?: boolean) =>
  post<Resultado & { cruce: Cruce; recientes?: PagoReciente[]; cuentaMp?: string | null }>({ action: 'cruzar', id, ...(pago ? { pago } : {}), ...(todos ? { todos: true } : {}) }, 'No se pudo mirar Mercado Pago.')
/** Transfirió de menos y mandó el resto: los pagos de MP que juntos completan la venta (Bruno, 12-oct). */
export const confirmarVarios = (id: string, pagos: string[]) =>
  post<Resultado>({ action: 'confirmar-varios', id, pagos }, 'No se pudieron confirmar los cobros.')
/** Lo que piden «Comprobante verificado» y «Cambiar cuenta» (ventana nueva, Bruno 10/13-dic): la encargada con su PIN y una nota opcional. */
export type Autorizacion = { encargada: { persona: string; pin: string }; nota?: string }

/** «Cambiar cuenta» (Bruno 10/13-dic): transfirió a otra cuenta (Areben Comercial, Darío o Terceros). Banco opcional. */
export const confirmarOtraCuenta = (id: string, d: Autorizacion & { titular: string; banco?: string }) =>
  post<Resultado & { mail?: { error?: string } }>({ action: 'confirmar-otra-cuenta', id, titular: d.titular, encargada: d.encargada, ...(d.banco ? { banco: d.banco } : {}), ...(d.nota ? { nota: d.nota } : {}) }, 'No se pudo cobrar la venta.')

/**
 * «Comprobante verificado» (Bruno 4-dic; con PIN y nota desde la ventana nueva, 10/13-dic): la venta sale ya; `pago` = el de la
 * lista que eligió la cajera (puede ⛔ ser del monto); sin él, el servidor ata el único del monto o lo ata el cron cuando aparece.
 */
export const confirmarComprobante = (id: string, d: Autorizacion & { operacion?: string; pago?: string | null }) =>
  post<Resultado & { mail?: { error?: string } }>({ action: 'confirmar-comprobante', id, encargada: d.encargada, ...(d.operacion ? { operacion: d.operacion } : {}), ...(d.nota ? { nota: d.nota } : {}), ...(d.pago ? { pago: d.pago } : {}) }, 'No se pudo cobrar la venta.')

/** `cambio_pago`: la clienta paga de otra forma y el carrito vuelve al POS (Bruno, 12-oct). */
export const cancelarVenta = (id: string, motivo?: 'cambio_pago') => post<{ venta: Venta }>({ action: 'cancelar', id, ...(motivo ? { motivo } : {}) }, 'No se pudo cancelar la venta.')

export const reintentarVenta = (id: string) => post<Resultado>({ action: 'reintentar', id }, 'No se pudo reintentar la venta.')
/** B2: la venta que GN RECHAZÓ: cargada a mano en GN (con su número) o descartada (sólo admin). */
export const resolverVenta = (id: string, como: 'a_mano' | 'descartar', nota: string, gnNumber?: number) =>
  post<{ venta: Venta }>({ action: 'resolver', id, como, nota, ...(gnNumber ? { gn_number: gnNumber } : {}) }, 'No se pudo resolver la venta.')
/** B3: sólo admin: la transferencia que el cruce ⛔ ve, confirmada con el comprobante. */
export const confirmarTransferencia = (id: string, comprobante: string) =>
  post<Resultado>({ action: 'confirmar-transferencia', id, comprobante }, 'No se pudo confirmar la transferencia.')

export const guardarPolitica = (texto: string) => post<{ politica_cambio: string | null }>({ action: 'politica', texto }, 'No se pudo guardar la política de cambio.')

/** Sólo admin: a qué cuenta van las transferencias y el modo feria (bajadas de línea). */
/** La cuenta de Mercado Pago donde se detectan las transferencias (la de Pagos recibidos). `cuentas` sólo llega a un admin. */
export type CuentaMp = { cuenta_id: number; nombre: string }
export const leerCuentasMp = () => get<{ enUso: CuentaMp | null; cuentas?: CuentaMp[] }>('action=cuentas-mp', 'No se pudo leer la cuenta de Mercado Pago.')
export const usarCuentaMp = (cuenta_id: number) => post<{ enUso: CuentaMp }>({ action: 'usar-mp', cuenta_id }, 'No se pudo cambiar la cuenta de Mercado Pago.')
/** El logo propio de la marca de la Caja (`zattia` | `bdi`), o el de Stunned (sólo en la Caja de Zattia). */
export type MarcaLogo = string
export const guardarLogo = (logo: LogoTicket | null, marca: MarcaLogo = storeCaja()) =>
  post<{ ticket_logo: LogoTicket | null; ticket_logo_stunned: LogoTicket | null }>({ action: 'logo', logo, marca }, 'No se pudo guardar el logo.')
/** V4: la URL del logo de la Tienda Nube de la marca (por defecto, el del ticket). Sólo admin. */
/** `stunned`: el logo de la Tienda Nube de Stunned (Caja de Zattia); sin nada, el de la marca de la Caja. */
export const leerLogoTN = (de?: 'stunned') => get<{ url: string }>(`action=logo-tn${de ? `&de=${de}` : ''}`, 'No se pudo traer el logo de Tienda Nube.')
/** V4: las formas de pago de la tienda (cuenta de GN, %, cuotas, oferta, verificación). Sólo admin. */
export const guardarFormasDePago = (formas: FormasDePago) =>
  post<{ reglas: Reglas; versiones?: Versiones }>({ action: 'formas-pago', formas }, 'No se pudieron guardar las formas de pago.')
/** Sólo admin: la lista ENTERA de promos (W5). */
/** `version`: la de la lista que se editó (`Config.versiones`); si otro admin la cambió, 409. */
export type Versiones = NonNullable<Config['versiones']>
export const guardarPromos = (promos: PromoCaja[], version?: string) =>
  post<{ reglas: Reglas; versiones?: Versiones }>({ action: 'promos', promos, ...(version ? { version } : {}) }, 'No se pudieron guardar las promos.')
export const guardarBajadas = (b: { transferenciaPorMp?: { mp: number; gn: number }; feriaProductos?: ProductoFeria[]; feriaCampanias?: string[]; oferta?: Oferta; version?: string }) =>
  post<{ reglas: Reglas; versiones?: Versiones }>({ action: 'bajadas', ...b }, 'No se pudo guardar.')

/** W6: un lote de gift cards (tarjetas físicas, nacen INACTIVAS). Sólo admin. */
export type LoteGift = { id: number; cantidad: number; nota: string | null; creado_en: string; creado_por: string | null }
export const leerLotesGift = () => get<{ lotes: LoteGift[] }>('action=gift-lotes', 'No se pudieron leer los lotes de gift cards.')
export const generarLoteGift = (cantidad: number, nota: string) => post<{ lote: LoteGift }>({ action: 'gift-lote', cantidad, nota }, 'No se pudo generar el lote.')
/** El CSV para la imprenta (código en las barras, número impreso). */
export const csvLoteGift = (lote: number) => get<{ nombre: string; csv: string }>(`action=gift-lote&lote=${lote}`, 'No se pudo descargar el lote.')
