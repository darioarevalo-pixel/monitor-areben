/**
 * «PRODUCTO NO ENCONTRADO» de un pedido (Bruno 29-dic-2026: «una incidencia en la ficha, con un estado de producto no encontrado»; la
 * resuelve el Local). Puro: lo usan `api/_erp-no-encontrado.js` y los tests.
 *
 * 🔑 La incidencia ⛔ se guarda: sale de LEER las preparaciones cerradas (`repo_armado`) y la venta, como las alertas «No encontrado»
 * (`lib/alertas/core.core.js`). Así el cierre de la preparación, el cambio y la cancelación ⛔ tienen que avisarle a nadie, y se cierra
 * sola. Lo único guardado son las dos marcas que hace una persona: «Marcar encontrado» y «Marcar avisado».
 */

/** Desde cuándo un «No encontrada» abre la incidencia (los pedidos del día en que el equipo lo pidió, #7914 y #7923, entran). */
export const DESDE_INCIDENCIA = '2026-12-28T03:00:00.000Z'
/** El `tipo` de la fila de `alertas` que guarda las marcas. Nace «sin aviso»: ⛔ cuenta en la bandeja ni va al mail de Administración. */
export const TIPO_MARCAS = 'pedido-no-encontrado'
export const claveMarcas = (tienda, pedido) => `${TIPO_MARCAS}:${tienda}:${pedido}`

/** Con qué empieza el `ref` del ajuste automático en el Depósito: ⛔ cierra «Verificar stock» (`cierresPorAjuste`). */
export const REF_AJUSTE_NO_ENCONTRADO = 'no-encontrado:'

const ms = (x) => { const n = Date.parse(String(x ?? '')); return Number.isFinite(n) ? n : 0 }
const iso = (x) => (ms(x) ? new Date(ms(x)).toISOString() : null)
/** Producto + talle: la funda de la pared lleva además su lugar en el `vid`, y acá importa la variante. */
export const varianteDe = (l) => `${l.pid}_${l.sid}`

/**
 * Lo que las preparaciones cerradas dicen de cada pedido. Las unidades se escanean en el orden de `nros`: con 1 escaneada de 2, la que
 * falta es la del segundo pedido; la que era sólo para reponer ⛔ tiene número y ⛔ abre nada. Un cambio con envío («CB-1001») tampoco.
 * @param {any[]} armados filas de `repo_armado` ya transferidas
 * @returns {Map<string, { tienda: string, pedido: number, creada_en: string, productos: Map<string, any> }>} por `tienda:pedido`
 */
export function pedidosConFaltantes(armados) {
  const out = new Map()
  const orden = [...(armados || [])].filter((a) => a?.sentido === 'llevar' && ms(a.cerrado_en) >= ms(DESDE_INCIDENCIA)).sort((a, b) => ms(a.cerrado_en) - ms(b.cerrado_en))
  for (const ar of orden) {
    for (const l of ar.pedido || []) {
      const nros = Array.isArray(l.nros) ? l.nros : []
      if (!nros.length) continue
      const n = Math.max(0, Number(ar.escaneos?.[l.vid]) || 0), k = varianteDe(l), cuando = iso(ar.cerrado_en)
      const faltan = ar.faltantes?.[l.vid] === 'no-estaba' ? new Set(nros.slice(n).filter((x) => typeof x === 'number')) : new Set()
      // Se encontró en una preparación posterior: se escaneó su unidad.
      for (const nro of new Set(nros.slice(0, n))) {
        const p = out.get(`${ar.linea}:${nro}`)?.productos.get(k)
        if (p && !faltan.has(nro)) p.escaneado_en = cuando
      }
      for (const nro of faltan) {
        const clave = `${ar.linea}:${nro}`
        const caso = out.get(clave) ?? { tienda: ar.linea, pedido: nro, creada_en: cuando, productos: new Map() }
        caso.productos.set(k, { variante: k, pid: String(l.pid), sid: String(l.sid), nombre: [l.name, l.size].filter(Boolean).join(' · '), sku: l.sku || null, falto_en: cuando, escaneado_en: null })
        out.set(clave, caso)
      }
    }
  }
  return out
}

/** Con el pedido ya armado, lo que faltaba apareció (`tn_orden.estado`, el mismo corte que `vueltaDe` del motor). */
const ARMADO = ['listo', 'despachado', 'retirado', 'entregado']

/**
 * La incidencia, con la venta como está AHORA.
 * @param {any} caso uno de `pedidosConFaltantes`
 * @param {{ estado: string, estado_tn: string|null, anulada_en?: any, anulada_por?: string|null, lineas: { product_id: any, size_id: any, quedan: any }[], cambio?: { en: any, usuario: string|null, entra: boolean } | null }} venta
 * @param {{ avisada_en?: string, encontrados?: Record<string, { en: string, por: string|null }> } | null} marcas
 * @returns la incidencia, o null si nada de lo que faltó es de esta venta
 */
export function incidenciaDe(caso, venta, marcas) {
  const quedan = new Map()
  for (const l of venta.lineas || []) { const k = `${l.product_id}_${l.size_id}`; quedan.set(k, (quedan.get(k) || 0) + Number(l.quedan)) }
  const armado = ARMADO.includes(String(venta.estado_tn ?? ''))
  let ultima = null
  const productos = [...caso.productos.values()].filter((p) => quedan.has(p.variante)).map((p) => {
    const m = marcas?.encontrados?.[p.variante]
    // Marcado a mano ANTES de faltar otra vez ⛔ vale: manda lo último que pasó.
    const aMano = m && ms(m.en) > ms(p.falto_en) ? m : null
    const q = quedan.get(p.variante) || 0
    const estado = q <= 0 ? 'fuera' : aMano || p.escaneado_en || armado ? 'encontrado' : 'falta'
    const hecho = aMano ? { en: aMano.en, por: aMano.por ?? null } : p.escaneado_en ? { en: p.escaneado_en, por: null } : null
    if (estado === 'encontrado' && hecho && (!ultima || ms(hecho.en) > ms(ultima.en))) ultima = hecho
    return { linea_id: p.variante, product_id: Number(p.pid), size_id: Number(p.sid), nombre: p.nombre, sku: p.sku, cantidad: q, estado, falto_en: p.falto_en }
  })
  if (!productos.length) return null
  const base = { id: `${caso.tienda}:${caso.pedido}`, pedido: caso.pedido, creada_en: caso.creada_en, avisada_en: marcas?.avisada_en ?? null, productos }
  const cerrada = (cierre, en, por) => ({ ...base, estado: 'cerrada', cierre, cerrada_en: iso(en), cerrada_por: por ?? null })
  if (venta.estado === 'anulada') return cerrada('Venta cancelada', venta.anulada_en, venta.anulada_por)
  if (productos.some((p) => p.estado === 'falta')) return { ...base, estado: 'abierta', cierre: null, cerrada_en: null, cerrada_por: null }
  if (productos.some((p) => p.estado === 'fuera')) return cerrada(venta.cambio?.entra ? 'Producto cambiado' : 'Producto eliminado', venta.cambio?.en, venta.cambio?.usuario)
  return cerrada('Encontrado', ultima?.en, ultima?.por)
}

/**
 * Lo que sale con «Sin stock», partido: lo que está en una incidencia abierta ⛔ se ajusta en la ubicación de la venta (faltó en el
 * Depósito: `seAjustan`); el resto, como siempre.
 */
export function separarNoEncontrados(items, incidencia) {
  const faltan = new Set((incidencia?.estado === 'abierta' ? incidencia.productos : []).filter((p) => p.estado === 'falta').map((p) => `${p.product_id}_${p.size_id}`))
  const es = (x) => faltan.has(`${x.product_id}_${x.size_id}`)
  return { sinAjuste: items.filter(es), conAjuste: items.filter((x) => !es(x)) }
}

/**
 * De lo que faltó y sale del pedido, lo que se ajusta SOLO en el Depósito (Bruno 29-dic: «si la reposicion viene del deposito, el ajuste es
 * en el deposito»): cuando así queda en 0. Con más unidades en el sistema lo cuenta Administración («el producto no encontrado con mas
 * stock genera la tarea a lore para que vaya a contar»). La tarea «Verificar stock» queda igual en los dos casos («si aparece hay que
 * venderla tambien»). `en_deposito` null = ya se contó, o ⛔ se sabe ⇒ ⛔ se ajusta.
 * @param {any} incidencia @param {{ product_id: any, size_id: any, cantidad: number }[]} salen
 */
export function seAjustan(incidencia, salen) {
  if (incidencia?.estado !== 'abierta') return []
  return incidencia.productos.filter((p) => p.estado === 'falta' && Number(p.en_deposito) > 0).flatMap((p) => {
    const cantidad = salen.filter((x) => Number(x.product_id) === p.product_id && Number(x.size_id) === p.size_id).reduce((n, x) => n + Math.abs(Number(x.cantidad)), 0)
    return cantidad >= p.en_deposito ? [{ product_id: p.product_id, size_id: p.size_id, sku: p.sku ?? null, cantidad: p.en_deposito }] : []
  })
}

/** La fila de `alertas` con las marcas, después de una acción. */
export function conMarca(previa, { tienda, store, pedido, accion, variante, usuario, ahora }) {
  const d = previa?.datos ?? {}
  const datos = accion === 'no-encontrado-avisada' ? { ...d, avisada_en: d.avisada_en ?? ahora, avisada_por: d.avisada_por ?? usuario }
    : { ...d, encontrados: { ...(d.encontrados ?? {}), [variante]: { en: ahora, por: usuario } } }
  return { clave: claveMarcas(tienda, pedido), tipo: TIPO_MARCAS, store, linea: tienda, titulo: `Pedido ${pedido}`, datos: { ...datos, pedido }, estado: 'sin_aviso', actualizada_en: ahora,
    historial: [...(previa?.historial ?? []), { cuando: ahora, que: accion === 'no-encontrado-avisada' ? 'cliente avisado' : 'encontrado', quien: usuario, ...(variante ? { nota: variante } : {}) }] }
}
