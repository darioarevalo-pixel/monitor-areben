/**
 * ALERTA «Venta sin registrar» — una venta PAGA de Mercado Libre que ⛔ entró a Areben Gestión: el stock ⛔ bajó y la misma unidad se
 * puede vender dos veces (Darío 21-dic, punto 4). Bruno 22-dic: el aviso va «a los dos» ⇒ la bandeja y el mail de las 16 h (Darío,
 * Bruno) + una tarea en la Agenda de Administración. Puro: la lista sale del motor (`ventasMLSinEntrar`), la lee `api/_alertas.js`.
 *
 * 🔑 Se CIERRA SOLA cuando la venta entra (el motor vuelve a probar 14 días). La cerrada A MANO ⛔ se reabre aunque siga en la lista:
 * alguien ya la resolvió por otro lado. 🗣️ «Venta sin registrar»: palabra propuesta, a confirmar con Darío.
 */
export const TIPO_VENTA_ML = 'venta-ml-sin-registrar'
export const TIPOS_VENTA_ML = { [TIPO_VENTA_ML]: 'Venta sin registrar' }
/** El campo de `agenda_items.datos` que une la tarea con su alerta. ⛔ `noEncontrado`: ésa se cierra contando stock; ésta se tilda. */
export const CAMPO_VENTA_ML = 'ventaSinRegistrar'

const VIVAS = ['abierta', 'reabierta']
const NOTA_CIERRE = 'La venta entró a Areben Gestión'
const historial = (a) => (Array.isArray(a?.historial) ? a.historial : [])
const pesos = (n) => `$ ${Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export const claveVentaML = (clave) => `${TIPO_VENTA_ML}:bdi:${clave}`

/**
 * Por qué ⛔ entró, para quien lo tiene que arreglar.
 * @param {{ motivo: string, productos?: Array<{ sku: string | null, titulo: string | null, cantidad: number, falta: boolean }> }} v
 */
export function porqueNoEntro({ motivo, productos = [] }) {
  if (motivo === 'sin_variante') {
    const faltan = productos.filter((p) => p.falta)
    const sinCodigo = faltan.filter((p) => !p.sku)
    const codigos = [...new Set(faltan.map((p) => p.sku).filter(Boolean))]
    const partes = []
    if (codigos.length) partes.push(`${codigos.length === 1 ? 'El SKU' : 'Los SKU'} ${codigos.join(', ')} no ${codigos.length === 1 ? 'existe' : 'existen'} en Areben Gestión.`)
    if (sinCodigo.length) partes.push(`La publicación no tiene SKU${sinCodigo[0].titulo ? ` (${sinCodigo[0].titulo})` : ''}.`)
    return partes.join(' ') || 'Un producto no existe en Areben Gestión.'
  }
  if (motivo === 'total_distinto') return 'El total de Mercado Libre no coincide con la suma de los productos.'
  if (motivo === 'cuenta_desconocida') return 'Falta la cuenta de cobro «Mercado Libre».'
  return 'Mercado Libre no mandó los productos de la venta.'
}

/**
 * @param {{ ventas: Array<{ clave: string, motivo: string, fecha: string | null, total: number, productos: Array<{ sku: string | null, titulo: string | null, cantidad: number, falta: boolean }> }>, existentes: any[], ahora: string }} p
 * @returns {{ nuevas: any[], cambios: { id: string, estado: string, cambios: any }[] }}
 */
export function alertasDeVentasML({ ventas, existentes, ahora }) {
  const porClave = new Map((existentes || []).map((a) => [a.clave, a]))
  const enLista = new Set()
  const nuevas = []
  const cambios = []
  for (const v of ventas || []) {
    const clave = claveVentaML(v.clave)
    enLista.add(clave)
    const porque = porqueNoEntro(v)
    const titulo = `Mercado Libre ${v.clave} · ${pesos(v.total)}`
    const datos = { pack: v.clave, motivo: v.motivo, porque, vendidaEn: v.fecha, productos: v.productos.reduce((a, p) => a + Number(p.cantidad || 0), 0),
      detalle: v.productos.map((p) => `${p.cantidad} × ${p.titulo ?? 'Producto'}${p.sku ? ` (${p.sku})` : ''}`).join(' · ') }
    const previa = porClave.get(clave)
    if (!previa) {
      nuevas.push({ clave, tipo: TIPO_VENTA_ML, store: 'bdi', linea: 'bdi', titulo, datos, estado: 'abierta', abierta_en: ahora, actualizada_en: ahora, historial: [{ cuando: ahora, que: 'abierta', nota: porque }] })
    } else if (previa.estado === 'resuelta' && previa.como === 'se_corrigio') {
      cambios.push({ id: previa.id, estado: previa.estado, cambios: { estado: 'reabierta', resuelta_en: null, resuelta_por: null, como: null, nota: null, titulo, datos, actualizada_en: ahora,
        historial: [...historial(previa), { cuando: ahora, que: 'reabierta', nota: porque }] } })
    } else if (VIVAS.includes(previa.estado) && previa.datos?.porque !== porque) {
      cambios.push({ id: previa.id, estado: previa.estado, cambios: { titulo, datos, actualizada_en: ahora } })
    }
  }
  for (const a of existentes || []) {
    if (a.tipo !== TIPO_VENTA_ML || !VIVAS.includes(a.estado) || enLista.has(a.clave)) continue
    cambios.push({ id: a.id, estado: a.estado, cambios: { estado: 'resuelta', como: 'se_corrigio', resuelta_en: ahora, resuelta_por: null, nota: NOTA_CIERRE, actualizada_en: ahora,
      historial: [...historial(a), { cuando: ahora, que: 'resuelta', nota: NOTA_CIERRE }] } })
  }
  return { nuevas, cambios }
}

/** Desde cuándo está viva: la última vez que se abrió o se reabrió. */
const vivaDesde = (a) => [...historial(a)].reverse().find((h) => h.que === 'abierta' || h.que === 'reabierta')?.cuando ?? a.abierta_en

/** La tarea de Administración (BDI). Se tilda como cualquiera; si la venta entra sola, se apaga. */
export function tareaDeVentaML(a, hoy) {
  return {
    clase: 'pendiente',
    titulo: `Venta de Mercado Libre sin registrar: ${a.datos.pack} · BDI`,
    cuerpo: `${a.datos.porque}\n\n${a.datos.detalle}\n\nEl stock no bajó. Cuando el SKU exista en Areben Gestión, la venta entra sola (hasta 14 días después).`,
    regla: { tipo: 'unica', fecha: hoy },
    destino: { tipo: 'roles', roles: ['administracion'] },
    marcas: [],
    manual_id: null,
    activo: true,
    autor: 'Mercado Libre',
    datos: { arrastra: true, [CAMPO_VENTA_ML]: { clave: a.clave, desde: vivaDesde(a) } },
  }
}

/** Compara las alertas vivas con las tareas que ya hay (activas o no): correrlo dos veces ⛔ duplica. @returns {{ crear: any[], apagar: string[] }} */
export function conciliarTareasML(alertas, items, hoy) {
  const vivas = (alertas || []).filter((a) => a.tipo === TIPO_VENTA_ML && VIVAS.includes(a.estado))
  const k = (c, d) => `${c}|${d}`
  const vigentes = new Set(vivas.map((a) => k(a.clave, vivaDesde(a))))
  const yaTienen = new Set()
  const apagar = []
  for (const it of items || []) {
    const v = it?.datos?.[CAMPO_VENTA_ML]
    if (!v) continue
    yaTienen.add(k(v.clave, v.desde))
    if (it.activo && !vigentes.has(k(v.clave, v.desde))) apagar.push(it.id)
  }
  return { crear: vivas.filter((a) => !yaTienen.has(k(a.clave, vivaDesde(a)))).map((a) => tareaDeVentaML(a, hoy)), apagar }
}
