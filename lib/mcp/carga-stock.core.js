/**
 * Lo que mueve stock y se carga por el MCP: conteo, ingreso del taller y ajuste (Bruno, 29-dic-2026: «conteos y ajustes de stock e
 * ingresos desde taller … que todo tenga un identificador, obvio si cuenta y tiene mucha diferencia, eso tiene que generarle alerta»).
 *
 * Es un ajuste de Areben Gestión (`motor/stock/ajuste.mjs`) que se APLICA cuando la persona confirma, sin que lo apruebe otro
 * (Bruno, 29-dic: «soy un cuello de botella, no voy a revisar nada»). El control es el RECONTEO, ⛔ una firma: con diferencia grande
 * se cuenta de nuevo ese talle, sin decir cuánto dice el sistema, y vale el número que se repite. El identificador es el número del
 * ajuste (A-118). Puro: el handler (`api/_mcp.js`) trae el stock y los otros ajustes.
 */
import { UMBRAL_AVISO_CONTEO } from '../erp/conteo-erp.core.js'
import { DEPOSITO_DE } from '../erp/salida-solicitud.core.js'

export const TOPE_RENGLONES = 200
export const TOPE_CANTIDAD = 2000
export const UBICACIONES = { local: 'Local', deposito: 'Depósito' }

/** Cada carga con su permiso. */
export const TIPOS = {
  conteo: { permiso: 'conteo:cargar', nombre: 'Conteo' },
  taller: { permiso: 'taller:cargar', nombre: 'Ingreso del taller' },
  ajuste: { permiso: 'ajuste:cargar', nombre: 'Ajuste' },
}
/** ⛔ «canje»: el motor lo aplica en el acto, y tiene su pantalla. */
export const MOTIVOS_AJUSTE = { falla: { motor: 'fallado', nombre: 'Con falla' }, regalo: { motor: 'regalo', nombre: 'Regalo' }, otro: { motor: 'otro', nombre: 'Otro' } }

/** 🔑 Empieza con `conteo:` porque es lo que el motor deja ELIMINAR una vez aplicado (`porQueNoSeElimina`). */
export const refDe = (codigo) => `conteo:mcp:${codigo}`
export const PREFIJO_REF = 'conteo:mcp:'
export const depositoDeCarga = (marca, ubicacion) => (Object.hasOwn(UBICACIONES, ubicacion ?? '') ? DEPOSITO_DE[marca]?.[ubicacion] ?? null : null)

export const claveDe = (r) => `${r.product_id}:${r.size_id}`
/** El id con el que Claude nombra la variante: el de `buscar_producto`. */
const idDe = (r) => `${r.product_id}/${r.size_id}`
export const como = (r) => `${r.nombre} ${r.talle}`.trim()

/** « (28/12, Depósito)», en hora argentina. */
const cuandoYDonde = (x, marca) => {
  const [, mes, dia] = new Date(new Date(x.creado_en).getTime() - 3 * 3600_000).toISOString().slice(0, 10).split('-')
  const lado = Object.keys(UBICACIONES).find((u) => depositoDeCarga(marca, u) === x.deposito)
  return ` (${Number(dia)}/${Number(mes)}${lado ? `, ${UBICACIONES[lado]}` : ''})`
}

/** Las filas del stock que se nombraron, o `{ error }`. Sólo de la marca pedida: el ajuste es de UNA línea. */
export function variantesPedidas(productos, { filas, marca }) {
  if (!Array.isArray(productos) || !productos.length) return { error: 'Falta agregar productos.' }
  if (productos.length > TOPE_RENGLONES) return { error: `Son demasiados renglones: hasta ${TOPE_RENGLONES} por carga.` }
  const porId = new Map(filas.map((f) => [f.id, f]))
  const vistas = new Set()
  const variantes = []
  for (const p of productos) {
    const f = porId.get(String(p?.id ?? ''))
    if (!f || f.linea !== marca) return { error: `No encuentro el producto con id ${JSON.stringify(p?.id ?? null)} en esta marca. Buscalo de nuevo con buscar_producto.` }
    if (vistas.has(f.id)) return { error: `${f.nombre} ${f.talleNombre} está dos veces: va una sola, con el total.` }
    vistas.add(f.id)
    variantes.push({ product_id: Number(f.producto), size_id: Number(f.talle), sku: f.sku || null, barcode: f.barcode || null, nombre: f.nombre, talle: f.talleNombre || '' })
  }
  return { variantes }
}

/**
 * La carga lista para mostrar y guardar. En un conteo cada renglón guarda sus `conteos`: ver `aRecontar`.
 * @param {any} pedido  lo que mandó Claude, con `tipo`
 * @param {{ filas: any[], niveles: Map<string, number>, pendientes: any[], recientes: any[] }} x  `niveles`: el Físico AHORA en esa
 *   ubicación; `pendientes`: renglones de ajustes sin aprobar ahí; `recientes`: lo que entró del taller en los últimos días, en cualquier ubicación
 * @returns {{ error: string } | { coincide: true, productos: number } | { carga: any, avisos: string[] }}
 */
export function armarCarga(pedido, { filas, niveles, pendientes, recientes }) {
  const { tipo, marca, ubicacion, productos } = pedido
  const nota = String(pedido.nota ?? '').trim()
  if (nota.length > 200) return { error: 'La nota es muy larga (hasta 200 letras).' }
  const motivo = tipo === 'ajuste' ? (Object.hasOwn(MOTIVOS_AJUSTE, pedido.motivo ?? '') ? MOTIVOS_AJUSTE[pedido.motivo] : null) : null
  if (tipo === 'ajuste' && !motivo) return { error: `Falta el motivo: ${Object.keys(MOTIVOS_AJUSTE).join(', ')}.` }
  if (tipo === 'ajuste' && nota.length < 3) return { error: 'Falta contar qué pasó, en la nota.' }
  const v = variantesPedidas(productos, { filas, marca })
  if (v.error) return v

  const avisos = []
  /** Los ajustes que pueden ser este mismo ingreso: hay que decir que es aparte, y queda en el detalle. */
  const parecidos = []
  const renglones = []
  for (const [n, x] of v.variantes.entries()) {
    const sistema = niveles.get(claveDe(x)) ?? 0
    const valor = tipo === 'conteo' ? productos[n].contado : productos[n].cantidad
    const minimo = tipo === 'conteo' ? 0 : tipo === 'taller' || motivo.motor !== 'otro' ? 1 : -TOPE_CANTIDAD
    if (!Number.isInteger(valor) || valor < minimo || valor > TOPE_CANTIDAD || (tipo !== 'conteo' && valor === 0)) return { error: `${tipo === 'conteo' ? 'Lo contado' : 'La cantidad'} de ${como(x)} no se entiende.` }
    const diferencia = tipo === 'conteo' ? valor - sistema : tipo === 'ajuste' && motivo.motor !== 'otro' ? -valor : valor
    if (tipo === 'ajuste' && diferencia < 0 && sistema + diferencia < 0) return { error: `De ${como(x)} hay ${sistema} en ${UBICACIONES[ubicacion]} y se quieren sacar ${-diferencia}. Si el producto está, primero hay que contarlo.` }
    renglones.push({ ...x, sistema, ...(tipo === 'conteo' ? { contado: valor, conteos: [{ contado: valor, diferencia }] } : {}), diferencia })
  }

  // 🔴 Dos cargas pendientes del mismo producto se SUMAN al aprobarlas: el conteo ya incluye lo que la otra va a mover.
  const pend = new Map(pendientes.map((p) => [claveDe(p), p]))
  for (const r of renglones) {
    const p = pend.get(claveDe(r))
    if (!p) continue
    if (tipo === 'conteo') return { error: `${como(r)} ya está en el ajuste A-${p.numero}, que falta aprobar. Primero hay que resolver ese en Ajustes; después se carga el conteo.` }
    if (tipo === 'taller' && !parecidos.includes(p.numero)) parecidos.push(p.numero)
    avisos.push(`${como(r)} ya está en el ajuste A-${p.numero}, que falta aprobar: fijate que no sea lo mismo.`)
  }
  if (tipo === 'taller') {
    // Aunque la cantidad sea otra: un lote entra en partes, y lo repetido puede venir con un talle corregido.
    for (const numero of new Set(recientes.map((x) => x.numero))) {
      const deEse = recientes.filter((x) => x.numero === numero)
      const iguales = renglones.flatMap((r) => { const x = deEse.find((y) => claveDe(y) === claveDe(r)); return x ? [`${como(r)} ${Number(x.diferencia)}`] : [] })
      if (!iguales.length) continue
      parecidos.push(numero)
      avisos.push(`Hace poco ya entró del taller, en el A-${numero}${cuandoYDonde(deEse[0], marca)}: ${iguales.join(', ')}. Preguntale si esto es aparte o es lo mismo.`)
    }
  }

  if (tipo === 'conteo') {
    // Lo que ⛔ se nombró ⛔ se toca: se dice, para que ⛔ parezca contado.
    const nombrados = new Set(renglones.map(claveDe)), productosContados = new Set(renglones.map((r) => r.product_id))
    const faltan = filas.filter((f) => f.linea === marca && productosContados.has(Number(f.producto)) && !nombrados.has(`${Number(f.producto)}:${Number(f.talle)}`) && Number(f.deps?.[depositoDeCarga(marca, ubicacion)] ?? 0) !== 0)
    if (faltan.length) avisos.push(`Sin contar, quedan como están: ${faltan.slice(0, 20).map((f) => `${f.nombre} ${f.talleNombre}`).join(', ')}${faltan.length > 20 ? ` y ${faltan.length - 20} más` : ''}.`)
    if (renglones.every((r) => r.diferencia === 0)) return { coincide: true, productos: renglones.length, avisos }
  }
  return { carga: { clase: 'stock', tipo, marca, ubicacion, motivo: tipo === 'ajuste' ? pedido.motivo : null, nota, renglones, parecidos }, avisos }
}

/** Los talles de un conteo que hay que volver a contar: diferencia grande la primera vez, y ningún número repetido todavía. */
export const aRecontar = (c) => c.renglones.filter((r) => r.conteos && !r.firme && Math.abs(r.conteos[0].diferencia) >= UMBRAL_AVISO_CONTEO)

/**
 * Suma lo que se volvió a contar. Vale el número que se REPITE: el mismo contado, o la misma diferencia (si se vendió uno en el
 * medio, hay uno menos y el sistema también). La diferencia que queda es la del último conteo, contra el nivel de AHORA.
 * @returns {{ error: string } | { carga: any }}
 */
export function recontar(c, reconteo, niveles) {
  const faltan = new Map(aRecontar(c).map((r) => [idDe(r), r]))
  const nuevos = new Map()
  for (const x of reconteo) {
    const r = faltan.get(String(x?.id ?? ''))
    if (!r) return { error: `El id ${JSON.stringify(x?.id ?? null)} no está entre los que hay que volver a contar.` }
    if (nuevos.has(idDe(r))) return { error: `${como(r)} está dos veces en el reconteo: va una sola.` }
    if (!Number.isInteger(x.contado) || x.contado < 0 || x.contado > TOPE_CANTIDAD) return { error: `Lo contado de ${como(r)} no se entiende.` }
    const sistema = niveles.get(claveDe(r)) ?? 0, diferencia = x.contado - sistema
    nuevos.set(idDe(r), { ...r, sistema, contado: x.contado, diferencia, conteos: [...r.conteos, { contado: x.contado, diferencia }], firme: r.conteos.some((y) => y.contado === x.contado || y.diferencia === diferencia) })
  }
  return { carga: { ...c, renglones: c.renglones.map((r) => nuevos.get(idDe(r)) ?? r) } }
}

/**
 * Lo que se le pasa a `crearAjuste`. Un conteo va como `lo que hay AHORA + la diferencia mostrada` (la regla de los otros conteos,
 * `lib/erp/conteo-erp.core.js`): una venta entre mostrarlo y confirmarlo ⛔ se cuenta dos veces.
 */
export function ajusteDeCarga(c, { codigo, niveles, persona }) {
  const mueven = c.renglones.filter((r) => r.diferencia !== 0)
  const recontados = c.renglones.filter((r) => r.conteos?.length > 1).length
  const alerta = recontados ? `diferencia grande, recontado: ${recontados} de ${c.renglones.length}` : null
  const parecido = c.parecidos?.length ? `dijo que es aparte de ${c.parecidos.slice(0, 5).map((n) => `A-${n}`).join(', ')}` : null
  return {
    linea: c.marca, deposito: depositoDeCarga(c.marca, c.ubicacion), usuario: persona, fuente: 'mano', ref: refDe(codigo),
    motivo: c.tipo === 'conteo' ? 'conteo' : c.tipo === 'taller' ? 'otro' : MOTIVOS_AJUSTE[c.motivo].motor,
    detalle: [c.tipo === 'ajuste' ? null : TIPOS[c.tipo].nombre, c.nota || null, alerta, parecido, 'cargado con Claude'].filter(Boolean).join(' · '),
    renglones: mueven.map((r) => ({
      product_id: r.product_id, size_id: r.size_id, sku: r.sku, barcode: r.barcode,
      ...(c.tipo === 'conteo' ? { contado: Math.max(0, (niveles.get(claveDe(r)) ?? 0) + r.diferencia) } : { cantidad: r.diferencia }),
    })),
  }
}

/** Lo que se le muestra a la persona antes y después de cargar. */
export const resumenDeCarga = (c) => {
  const faltan = aRecontar(c)
  return {
    tipo: TIPOS[c.tipo].nombre, ...(c.motivo ? { motivo: MOTIVOS_AJUSTE[c.motivo].nombre } : {}), marca: c.marca, ubicacion: UBICACIONES[c.ubicacion], nota: c.nota || null,
    // 🔴 De lo que hay que recontar ⛔ sale el sistema ni la diferencia (tampoco por el total): si lo saben, copian el número.
    ...(faltan.length
      ? { volver_a_contar: faltan.map((r) => ({ id: idDe(r), producto: r.nombre, talle: r.talle || null, veces_contado: r.conteos.length })) }
      : { unidades: c.renglones.reduce((a, r) => a + r.diferencia, 0) }),
    productos: c.renglones.filter((r) => !faltan.includes(r)).map((r) => ({ producto: r.nombre, talle: r.talle || null, sistema: r.sistema, ...(c.tipo === 'conteo' ? { contado: r.contado } : {}), diferencia: r.diferencia })),
  }
}
