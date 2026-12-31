/**
 * **El aviso diario de fotos de Zattia** (Darío, 31-dic-2026). Puro: recibe el catálogo ya bajado.
 *
 * Dos listas, sólo de lo que está PUBLICADO:
 * 1. **Con foto del proveedor**: Ingreso sube el producto a Tienda Nube con la foto del proveedor y un
 *    borde verde fluorescente. Tener foto ⛔ quiere decir que esté listo: alguien lo ve con foto y lo publica.
 * 2. **Colores sin foto**: un color nuevo en un producto ya publicado sale a la venta en el acto, con las
 *    fotos de los otros colores (caso FALDA SASSY chocolate).
 */

/** ¿Este píxel es el verde del borde? Margen ancho por la compresión de la foto. */
export const esVerdeBorde = (r, g, b) => g > 200 && r < 130 && b < 130

/**
 * ¿La foto tiene el borde verde? Mira cuatro puntos del borde izquierdo y cuatro del derecho; con 6 de 8
 * alcanza. ⛔ Un punto solo: una prenda verde puede tocar el borde.
 * @param {ArrayLike<number>} px píxeles seguidos @param {number} ancho @param {number} alto @param {number} canales
 */
export function tieneBordeVerde(px, ancho, alto, canales) {
  const m = Math.max(1, Math.floor(ancho * 0.008))
  let n = 0
  for (const x of [m, ancho - 1 - m]) for (const f of [0.2, 0.4, 0.6, 0.8]) {
    const i = (Math.floor(alto * f) * ancho + x) * canales
    if (esVerdeBorde(px[i], px[i + 1], px[i + 2])) n++
  }
  return n >= 6
}

/** La foto chica de Tienda Nube: alcanza para ver el borde y pesa ~10 KB en vez de ~1 MB. */
export const fotoChica = (src) => String(src).replace(/-1024-1024(\.\w+)$/, '-240-0$1')

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

/** Cómo se nombra cada color en los archivos de fotos. Lo que ⛔ está se busca por su propio nombre. */
const ALIAS = [
  ['blanco', 'blanca', 'white', 'crema', 'cream', 'beige', 'natural', 'nude', 'off'],
  ['negro', 'negra', 'black'],
  ['chocolate', 'choco', 'marron', 'marrom', 'brown', 'mocca', 'mocha', 'cafe', 'vizon'],
  ['bordo', 'vino', 'burgundy'], ['rosa', 'pink'], ['rojo', 'roja', 'red'], ['azul', 'blue', 'celeste'],
  ['verde', 'green'], ['gris', 'gray', 'grey', 'plateado', 'plateada', 'plata', 'silver'],
  ['dorado', 'dorada', 'gold'], ['amarillo', 'amarilla', 'yellow'], ['lila', 'violeta', 'purple'], ['naranja', 'orange'],
]
const formasDe = (palabra) => ALIAS.find((a) => a.includes(palabra)) || [palabra]

/** ¿Alguna foto del producto nombra este color en su archivo? */
function algunaFotoLoNombra(color, archivos) {
  return norm(color).split(' ').filter((p) => p.length > 2).some((p) => formasDe(p).some((f) => archivos.some((a) => a.includes(f))))
}

/**
 * Los colores con stock que están a la venta sin foto propia: `{ colores, alguno }`.
 *
 * 🔑 «Sin foto asignada» ⛔ alcanza: casi todos los productos tienen UN color sin asignar, el de la foto
 * principal. Un color entra sólo si además ningún archivo lo nombra.
 *
 * ⚠️ `alguno: true` = la foto principal ⛔ dice de qué color es, así que uno de la lista sí la tiene y ⛔ se
 * sabe cuál («falta alguno de estos»). En ese caso, con UN solo candidato ⛔ se avisa: puede ser justo el de
 * la foto (medido el 31-dic: SWEATER MEMPHIS, REMERA ANTONIA y TOP VIPPER salían mal). Se prefiere perder
 * alguno a que la lista mienta y nadie la mire.
 */
export function coloresSinFoto(p) {
  const imagenes = p.imagenes || []
  const nombre = norm(p.name).split(' ')
  // Sin el nombre del producto: una palabra del nombre ⛔ puede contar como color de la foto.
  const archivos = imagenes.map((i) => norm(String(i.src).split('/').pop()).split(' ').filter((x) => !nombre.includes(x)).join(' '))
  const porColor = new Map()
  for (const v of p.variantes || []) {
    if (!v.color) continue
    const e = porColor.get(v.color) || { color: v.color, sku: v.sku, stock: 0, conFoto: false, creado: '' }
    e.stock += Math.max(0, Number(v.stock) || 0)
    if (v.image_url) e.conFoto = true
    if (String(v.created_at || '') > e.creado) e.creado = String(v.created_at)
    porColor.set(v.color, e)
  }
  const nada = { colores: [], alguno: false }
  if (porColor.size < 2) return nada
  const colores = [...porColor.values()]
    .filter((e) => !e.conFoto && e.stock > 0 && !algunaFotoLoNombra(e.color, archivos))
    .map(({ color, sku, stock, creado }) => ({ color, sku, stock, creado }))
  if (!colores.length) return nada
  const principalUsada = (p.variantes || []).some((v) => v.image_url && imagenes[0] && v.image_url === imagenes[0].src)
  const principalNombra = imagenes.length > 0 && algunaFotoLoNombra([...ALIAS.flat()].join(' '), [archivos[0]])
  const alguno = imagenes.length > 0 && !principalUsada && !principalNombra
  return alguno && colores.length < 2 ? nada : { colores, alguno }
}

/** Días que un color recién cargado se marca «Nuevo». */
export const DIAS_NUEVO = 7

/** Arma el modelo. `verdes`: Set de `src` con borde verde; `ahora` en ms. */
export function revisar(productos, verdes, ahora) {
  const publicados = productos.filter((p) => p.published)
  const conVerde = publicados.map((p) => {
    const mias = (p.imagenes || []).filter((i) => verdes.has(i.src))
    return { id: p.id, nombre: p.name, foto: mias[0]?.src, verdes: mias.length, total: (p.imagenes || []).length }
  }).filter((x) => x.verdes)
  const corte = ahora - DIAS_NUEVO * 86400000
  const sinFoto = publicados.map((p) => {
    const { colores, alguno } = coloresSinFoto(p)
    return {
      id: p.id, nombre: p.name, foto: p.imagenes?.[0]?.src, colores, alguno,
      stock: colores.reduce((s, c) => s + c.stock, 0),
      nuevo: colores.some((c) => c.creado && Date.parse(c.creado) >= corte),
    }
  }).filter((x) => x.colores.length).sort((a, b) => Number(b.nuevo) - Number(a.nuevo) || b.stock - a.stock)
  return { conVerde, sinFoto }
}
