/**
 * La solicitud de Sesión de fotos que se carga por el MCP: el MISMO documento que guarda «Nueva solicitud» (`NuevaPos.tsx` →
 * `procesarDraft`), sin nada escaneado. `tests/mcp-solicitud-fotos.test.ts` la compara contra la de la pantalla.
 */
import { origenDe } from '../sesionfotos/origen.core.js'
import { baseDeLinea } from '../lineas.core.js'
import { filaDeStock } from './lecturas.core.js'

export const TOPE_RENGLONES = 200
export const TOPE_CANTIDAD = 50

const entero = (n) => Number.isInteger(n) && n >= 1 && n <= TOPE_CANTIDAD

/**
 * @param {{ marca: string, motivo: string, productos?: any[], sin_codigo?: any[] }} pedido
 * @param {{ filas: any[], marcas: string[], id: string, ahora: number, persona: string }} x  `marcas`: las de la clave
 * @returns {{ error: string } | { solicitud: any, avisos: string[] }}
 */
export function armarSolicitudFotos({ marca, motivo, productos = [], sin_codigo = [] }, { filas, marcas, id, ahora, persona }) {
  const descripcion = String(motivo ?? '').trim()
  if (!descripcion) return { error: 'Falta el motivo: para qué es la sesión.' }
  if (descripcion.length > 300) return { error: 'El motivo es muy largo (hasta 300 letras).' }
  if (!Array.isArray(productos) || !Array.isArray(sin_codigo)) return { error: 'La lista de productos no se entiende.' }
  if (!productos.length && !sin_codigo.length) return { error: 'Falta agregar productos.' }
  if (productos.length + sin_codigo.length > TOPE_RENGLONES) return { error: `Son demasiados renglones: hasta ${TOPE_RENGLONES} por solicitud.` }

  const porId = new Map(filas.map((f) => [f.id, f]))
  const vistos = new Set()
  const items = []
  const avisos = []
  for (const p of productos) {
    const f = porId.get(String(p?.id ?? ''))
    // Zattia y Stunned comparten depósito y van juntas en una solicitud; la clave tiene que alcanzar a la marca de cada producto.
    if (!f || !marcas.includes(f.linea) || baseDeLinea(f.linea) !== baseDeLinea(marca)) return { error: `No encuentro el producto con id ${JSON.stringify(p?.id ?? null)}. Buscalo de nuevo con buscar_producto.` }
    if (vistos.has(f.id)) return { error: `${f.nombre} ${f.talleNombre} está dos veces: va una sola, con la cantidad total.` }
    vistos.add(f.id)
    const cantidad = p.cantidad ?? 1
    if (!entero(cantidad)) return { error: `La cantidad de ${f.nombre} ${f.talleNombre} tiene que ser un número entre 1 y ${TOPE_CANTIDAD}.` }
    const s = filaDeStock(f)
    const hay = Math.max(0, s.local) + Math.max(0, s.deposito)
    if (hay === 0) return { error: `${f.nombre} ${f.talleNombre} no tiene stock.` }
    if (cantidad > hay) avisos.push(`${f.nombre} ${f.talleNombre}: se piden ${cantidad} y hay ${hay}.`)
    else if (cantidad > s.disponible) avisos.push(`${f.nombre} ${f.talleNombre}: hay ${hay}, pero disponibles ${s.disponible} (el resto está en pedidos).`)
    items.push({
      vid: `${f.producto}_${f.talle}`, pid: f.producto, sid: f.talle, nombre: f.nombre, variante: f.talleNombre, sku: f.sku || '', qty: cantidad,
      stockDep: s.deposito, stockLoc: s.local, origen: origenDe({ deposito: s.deposito, local: s.local }, cantidad, 'deposito'),
    })
  }
  for (const [n, m] of sin_codigo.entries()) {
    const desc = String(m?.descripcion ?? '').trim()
    const cantidad = m?.cantidad ?? 1
    if (!desc || desc.length > 200) return { error: 'A un producto sin código le falta la descripción (hasta 200 letras).' }
    // Un código guardado como nombre después ⛔ lo encuentra nadie (ver `pareceCodigo` en el borrador).
    if (/^[\d\s-]{6,}$/.test(desc)) return { error: `«${desc}» parece un código: buscalo con buscar_producto o escribí qué producto es.` }
    if (!entero(cantidad)) return { error: `La cantidad de ${desc} tiene que ser un número entre 1 y ${TOPE_CANTIDAD}.` }
    items.push({ vid: `man_${id}${n}`, pid: null, sid: null, nombre: desc, variante: '', sku: '', qty: cantidad, origen: 'deposito', nuevo: true, manual: true })
  }
  const solicitud = {
    id, fecha: new Date(ahora - 3 * 3600_000).toISOString().slice(0, 10), creado: ahora, creadoPor: persona, descripcion, items,
    motivo: 'Sesión de fotos', tipo: 'retornable', estado: 'pendiente', devuelto: {},
    // De dónde vino: la pantalla ⛔ lo usa; queda para saber cuáles entraron por Claude.
    via: 'mcp',
  }
  return { solicitud, avisos }
}

/** Lo que se le muestra a la persona antes de cargar. */
export const resumenDe = (s) => ({
  motivo: s.descripcion, fecha: s.fecha, a_nombre_de: s.creadoPor, unidades: s.items.reduce((a, i) => a + i.qty, 0),
  productos: s.items.map((i) => ({ producto: i.nombre, talle: i.variante || null, cantidad: i.qty, sale_de: i.origen === 'local' ? 'Local' : 'Depósito', ...(i.manual ? { sin_codigo: true } : {}) })),
})
