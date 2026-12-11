/**
 * ALERTA «Pedido cancelado» — un pedido de Tienda Nube cancelado DESPUÉS de empaquetarse sigue con algo en el paquete hace
 * MÁS DE 1 DÍA (🏁 Bruno 11-dic). Lo mismo que avisa ERP › Stock › «Pedidos cancelados»; sale también en el mail de las 16 h.
 * Puro: `api/_alertas.js` lee la lista del motor (`pedidosCanceladosEnPaquete`, `atrasado` = más de 1 día) en cada base.
 *
 * 🔑 Una alerta por pedido (`pedido-cancelado:<tienda>:<tn_id>`). Se CIERRA SOLA («Se corrigió») cuando el pedido ya ⛔ está en la
 * lista (alguien eligió Desempaquetar / No encontrado, o Logística lo desarmó) — sólo en una base que se leyó bien.
 */

export const TIPOS_PAQUETE = { 'pedido-cancelado': 'Pedido cancelado' }

export const clavePaquete = (tienda, tnId) => `pedido-cancelado:${tienda}:${tnId}`
const historial = (a) => (Array.isArray(a?.historial) ? a.historial : [])
const VIVAS = ['abierta', 'reabierta']
const NOTA_CIERRE = 'Ya no está en Pedidos cancelados (se desempaquetó o se marcó no encontrado)'

/**
 * @param {{ pedidos: Array<{ tienda: string, store: string, tn_id: string, numero: number, cliente: string | null, cancelado_en: string | null,
 *   atrasado: boolean, empaquetado_en: string, lineas: Array<{ unidades: number }> }>, leidas: string[], existentes: any[], ahora: string }} p
 *   `leidas` = las bases (`store`) que se leyeron bien. `existentes` = las alertas de este tipo que ya hay.
 * @returns {{ nuevas: any[], cambios: { id: string, estado: string, cambios: any }[] }}
 */
export function alertasDePaquetes({ pedidos, leidas, existentes, ahora }) {
  const porClave = new Map((existentes || []).map((a) => [a.clave, a]))
  const enLista = new Set()
  const nuevas = []
  const cambios = []
  for (const p of pedidos || []) {
    if (!leidas.includes(p.store)) continue
    const clave = clavePaquete(p.tienda, p.tn_id)
    enLista.add(clave)
    if (!p.atrasado) continue
    const productos = p.lineas.reduce((a, l) => a + Number(l.unidades || 0), 0)
    const titulo = `Tienda Nube ${p.numero}${p.cliente ? ` · ${p.cliente}` : ''}`
    const datos = { tnId: String(p.tn_id), numero: p.numero, tienda: p.tienda, canceladoEn: p.cancelado_en, productos, empaquetadoEn: p.empaquetado_en }
    const previa = porClave.get(clave)
    if (!previa) {
      nuevas.push({ clave, tipo: 'pedido-cancelado', store: p.store, linea: p.tienda, titulo, datos, estado: 'abierta', abierta_en: ahora, actualizada_en: ahora,
        historial: [{ cuando: ahora, que: 'abierta', nota: `Cancelado y empaquetado hace más de 1 día · ${productos} ${productos === 1 ? 'producto' : 'productos'}` }] })
    } else if (previa.estado === 'resuelta') {
      cambios.push({ id: previa.id, estado: previa.estado, cambios: { estado: 'reabierta', resuelta_en: null, resuelta_por: null, como: null, nota: null, titulo, datos, actualizada_en: ahora,
        historial: [...historial(previa), { cuando: ahora, que: 'reabierta', nota: 'Sigue en Pedidos cancelados' }] } })
    } else if (Number(previa.datos?.productos) !== productos || previa.titulo !== titulo) {
      cambios.push({ id: previa.id, estado: previa.estado, cambios: { titulo, datos, actualizada_en: ahora } })
    }
  }
  for (const a of existentes || []) {
    if (a.tipo !== 'pedido-cancelado' || !VIVAS.includes(a.estado) || enLista.has(a.clave) || !leidas.includes(a.store)) continue
    cambios.push({ id: a.id, estado: a.estado, cambios: { estado: 'resuelta', como: 'se_corrigio', resuelta_en: ahora, resuelta_por: null, nota: NOTA_CIERRE, actualizada_en: ahora,
      historial: [...historial(a), { cuando: ahora, que: 'resuelta', nota: NOTA_CIERRE }] } })
  }
  return { nuevas, cambios }
}
