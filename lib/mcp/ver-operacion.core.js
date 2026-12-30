/**
 * Lo que Claude puede VER del día a día de quien maneja el stock (Bruno, 30-dic-2026, para Lorena: «cancelados por desempaquetar si,
 * 1 2 3 4 5 6 todas»): movimientos de un producto, sus conteos y ajustes, Reposición y «No encontrado», transferencias, sus tareas y
 * los pedidos cancelados por desempaquetar. Puro. LISTA CERRADA de campos: ⛔ salen precios, costos ni clientes. ⛔ Escribe nada.
 * Las reglas son las de cada pantalla: acá sólo se elige qué sale y se pagina.
 */
import { ocurrenciaAbierta, pendientesDe } from '../agenda/pendientes.core.js'
import { CAMPO_NO_ENCONTRADO } from '../alertas/agenda-no-encontrado.core.js'
import { esVerificarStock, lugaresDe } from '../alertas/verificar-stock.core.js'
import { EMPAQUETADO_EN, nombreDePedido } from '../erp/pedidos-cancelados.core.js'
import { NOMBRE_DEPOSITO } from '../erp/stock.core.js'
import { ABIERTOS, deArmado, ESTADOS as ESTADOS_ARMADO } from '../erp/transferencias.core.js'
import { origenDeDoc, pasoDeDoc } from '../erp/transferencias-doc.core.js'
import { coincideTexto } from './lecturas.core.js'

/** Renglones por página. Un documento ⛔ se parte: el que es más grande va solo. */
export const TOPE_RENGLONES = 200

const num = (x) => Number(x) || 0
const suma = (l, f) => l.reduce((a, x) => a + f(x), 0)
const lugar = (d) => (/^deposito_minorista$/.test(d) ? 'Depósito' : NOMBRE_DEPOSITO[d] ?? d)
const ms = (x) => (x == null ? NaN : new Date(x).getTime())
/** «2026-12-30 15:46», en Argentina. */
export const horaAR = (x) => (Number.isNaN(ms(x)) ? null : new Date(ms(x) - 3 * 3600_000).toISOString().slice(0, 16).replace('T', ' '))
export const diaAR = (x) => horaAR(x)?.slice(0, 10) ?? null
/** El primer día que entra cuando se piden `dias`, contando hoy. */
export const desdeDe = (dias, ahora) => diaAR(ahora - (dias - 1) * 86_400_000)

/** De a páginas de `TOPE_RENGLONES`, sin partir un documento. `pesa`: cuántos renglones trae. @template T @param {T[]} todas @param {number} pagina @param {(x: T) => number} [pesa] */
function paginar(todas, pagina, pesa = () => 1) {
  /** @type {T[][]} */
  const paginas = [[]]
  let van = 0
  for (const x of todas) {
    const n = Math.max(1, pesa(x))
    if (van && van + n > TOPE_RENGLONES) { paginas.push([]); van = 0 }
    paginas[paginas.length - 1].push(x)
    van += n
  }
  const faltan = suma(paginas.slice(pagina), (p) => p.length)
  return { esta: paginas[pagina - 1] ?? [], pie: { total: todas.length, pagina, quedaron_afuera: faltan, ...(faltan ? { sigue: `Faltan ${faltan}: pedí lo mismo con pagina ${pagina + 1}.` } : {}) } }
}

/** `product_id/size_id` ⇒ la fila del stock, para poner el nombre donde el documento sólo trae el código. */
const porVariante = (filas) => new Map(filas.map((f) => [`${f.producto}/${f.talle}`, f]))
const nombrar = (r, m) => {
  const f = m.get(`${r.product_id}/${r.size_id}`)
  return { producto: f?.nombre ?? r.sku ?? `Producto ${r.product_id}`, talle: f?.talleNombre ?? null, sku: r.sku ?? f?.sku ?? null }
}
const entra = (buscar, productos) => !buscar || productos.some((p) => coincideTexto(buscar, { nombre: p.producto, talle: p.talle, sku: p.sku }))

export const GRUPOS = Object.freeze({ ventas: 'Ventas y cambios', compras: 'Ingresos', ajustes: 'Ajustes y salidas', transf: 'Transferencias', otros: 'Otros' })

/**
 * Por qué cambió el stock de una variante: los renglones de la tabla «Movimientos» de su ficha (`armarHistorial`).
 * 🔴 En los de una venta la descripción trae el CLIENTE: ⛔ sale.
 * @param {any} h @param {{ variante: any, grupo?: string, dias: number, pagina?: number, ahora: number }} p
 */
export function movimientosPara({ filas, depositos }, { variante, grupo, dias, pagina = 1, ahora }) {
  const desde = desdeDe(dias, ahora)
  const todas = filas.filter((f) => diaAR(f.cuando) >= desde && (!grupo || f.grupo === grupo))
  const { esta, pie } = paginar(todas, pagina)
  return {
    producto: variante.nombre, talle: variante.talle || null, sku: variante.sku, desde,
    hay_ahora: Object.fromEntries(depositos.filter((d) => d.saldo).map((d) => [lugar(d.deposito), d.saldo])),
    movimientos: esta.map((f) => ({
      cuando: f.horaExacta ? horaAR(f.cuando) : diaAR(f.cuando), que: f.tipoNombre, numero: f.ref || null, ubicacion: lugar(f.deposito), cantidad: f.cantidad, quedaron: f.saldo,
      ...(f.grupo !== 'ventas' && f.desc ? { detalle: f.desc } : {}), ...(f.quien ? { quien: f.quien } : {}),
    })), ...pie,
  }
}

const ESTADO_AJUSTE = { para_aprobar: 'Pendiente', aplicado: 'Aplicado', rechazado: 'Descartado', eliminado: 'Eliminado' }
const MOTIVO_AJUSTE = { fallado: 'Con falla', canje: 'Canje', regalo: 'Regalo', otro: 'Otro', conteo: 'Conteo' }

/**
 * Los conteos y ajustes de UNA persona, los haya hecho por acá o en el monitor. `sesiones`: los conteos de depósito enteros
 * (`conteos_deposito`), que también dicen lo que coincidió y por eso ⛔ dejó ajuste. Su `store` es la BASE: Stunned se separa por código.
 * @param {{ ajustes: any[], sesiones: any[] }} x @param {{ filas: any[], marca: string, buscar?: string, pagina?: number }} p
 */
export function ajustesPara({ ajustes, sesiones }, { filas, marca, buscar, pagina = 1 }) {
  const m = porVariante(filas)
  const lista = ajustes.map((a) => ({
    identificador: `A-${a.numero}`, cuando: horaAR(a.creado_en), motivo: MOTIVO_AJUSTE[a.motivo] ?? a.motivo, ubicacion: lugar(a.deposito), detalle: a.detalle || null,
    estado: ESTADO_AJUSTE[a.estado] ?? a.estado, ...(a.rechazo ? { por_que: a.rechazo } : {}), hecho_en: String(a.ref ?? '').startsWith('conteo:mcp:') ? 'Claude' : 'Monitor',
    unidades: suma(a.renglones, (r) => num(r.diferencia)),
    productos: a.renglones.map((r) => ({ ...nombrar(r, m), habia: r.antes, ...(r.contado == null ? {} : { contado: r.contado }), diferencia: num(r.diferencia) })),
  })).filter((a) => entra(buscar, a.productos))
  const { esta, pie } = paginar(lista, pagina, (a) => a.productos.length)
  const deLaMarca = new Set(filas.filter((f) => f.linea === marca && f.barcode).map((f) => String(f.barcode)))
  const conteos = sesiones.map((s) => ({ s, suyos: (Array.isArray(s.detalle) ? s.detalle : []).filter((d) => deLaMarca.has(String(d.barcode))).map((d) => ({ producto: d.producto, talle: d.variante ?? null, sku: null, diferencia: num(d.diferencia) })) }))
    .filter((x) => x.suyos.length && entra(buscar, x.suyos))
    .map(({ s, suyos }) => ({ cuando: horaAR(s.fecha_aplicado ?? s.created_at), ubicacion: String(s.ubicacion ?? '').trim() || null, talles_contados: suyos.length, con_diferencia: suyos.filter((d) => d.diferencia).length, productos: [...new Set(suyos.map((d) => d.producto))] }))
  return { ajustes: esta, ...pie, ...(pagina === 1 && conteos.length ? { conteos_de_deposito: conteos } : {}) }
}

export const ESTADOS_REPO = Object.freeze({ abiertas: 'Sin terminar', transferidas: 'Transferidas', todas: 'Todas' })
const FALTO = { 'no-estaba': 'No encontrado', despues: 'Para después' }

/** Las preparaciones de Reposición: qué se pidió, qué se preparó y qué quedó sin llevar. @param {any[]} armados `repo_armado`, la más nueva primero @param {{ marca: string, base: string, estado?: string, dias: number, buscar?: string, pagina?: number, ahora: number }} p */
export function reposicionesPara(armados, { marca, base, estado = 'abiertas', dias, buscar, pagina = 1, ahora }) {
  const desde = desdeDe(dias, ahora)
  const lista = armados.filter((a) => (a.linea ?? a.store) === marca && a.estado !== 'cancelado'
    // Una abierta vieja sigue abierta: ⛔ la esconde la fecha.
    && (ABIERTOS.includes(a.estado) ? estado !== 'transferidas' : estado !== 'abiertas' && diaAR(a.creado_en) >= desde))
    .map((a) => {
      const f = deArmado(a, base, null)
      const pedido = Array.isArray(a.pedido) ? a.pedido : []
      const productos = f.renglones.map((r) => {
        const p = pedido.find((x) => x.vid === r.vid), falto = FALTO[a.faltantes?.[r.vid]]
        return { producto: r.nombre ?? r.sku ?? r.vid, talle: r.talle, sku: r.sku, pedida: r.pedida, preparada: r.armada, ...(p?.ubic ? { estante: p.ubic } : {}), ...(falto ? { quedo: falto } : {}) }
      })
      return {
        fecha: horaAR(a.creado_en), estado: a.estado === 'transferido' ? 'Transferida' : ESTADOS_ARMADO[a.estado]?.[1] ?? a.estado, de: lugar(f.desde), a: lugar(f.hacia), la_preparo: a.persona || null, terminada: horaAR(a.cerrado_en),
        transferencias: (a.transfer?.tandas ?? []).flatMap((t) => (t.erp ?? t.transfer_id ? [`T-${t.erp ?? t.transfer_id}`] : [])), unidades: { pedidas: suma(productos, (p) => p.pedida), preparadas: suma(productos, (p) => p.preparada) }, productos,
      }
    }).filter((r) => entra(buscar, r.productos))
  const { esta, pie } = paginar(lista, pagina, (r) => r.productos.length)
  return { desde, reposiciones: esta, ...pie }
}

/** Los «No encontrado» sin resolver. 🔴 ⛔ dice cuánto figura en el sistema: hay que contarlo sin saberlo. @param {any[]} alertas @param {{ marca: string, buscar?: string }} p */
export function noEncontradosPara(alertas, { marca, buscar }) {
  const lista = alertas.filter((a) => (a.linea ?? a.store) === marca)
    .map((a) => ({
      producto: a.datos?.name ?? a.titulo, talle: a.datos?.size || null, sku: a.datos?.sku || null, donde_se_busco: lugaresDe(a).map((l) => lugar(l.deposito)).join(' y '),
      veces: num(a.datos?.veces) || 1, primera_vez: a.datos?.primera ?? diaAR(a.abierta_en), ultima_vez: a.datos?.ultima ?? null, quien: a.datos?.persona || null,
    })).filter((x) => entra(buscar, [x]))
    .sort((a, b) => String(b.ultima_vez ?? '').localeCompare(String(a.ultima_vez ?? '')) || b.veces - a.veces)
  return { total: lista.length, no_encontrados: lista.slice(0, TOPE_RENGLONES), quedaron_afuera: Math.max(0, lista.length - TOPE_RENGLONES) }
}

export const ESTADOS_TRANSF = Object.freeze({ sin_enviar: ['borrador', 'armada'], en_camino: ['en_transito'], recibidas: ['recibida'] })

/** Las transferencias entre Local y Depósito, como en Areben Gestión. La nota sólo en las SUYAS: la de otro puede nombrar un cliente. @param {any[]} docs @param {{ filas: any[], nombres: string[], estado?: string, dias: number, buscar?: string, pagina?: number, ahora: number }} p */
export function transferenciasPara(docs, { filas, nombres, estado, dias, buscar, pagina = 1, ahora }) {
  const m = porVariante(filas), desde = desdeDe(dias, ahora)
  const lista = docs.filter((d) => (estado ? ESTADOS_TRANSF[estado].includes(d.estado) : d.estado !== 'cancelada') && (['borrador', 'armada', 'en_transito'].includes(d.estado) || diaAR(d.creada_en) >= desde))
    .map((d) => ({
      identificador: `T-${d.numero}`, estado: pasoDeDoc(d).texto, de: lugar(d.desde), a: lugar(d.hacia), origen: origenDeDoc(d), la_hizo: d.creada_por, creada: horaAR(d.creada_en),
      ...(d.recibida_en ? { recibida: horaAR(d.recibida_en), la_recibio: d.recibida_por } : {}), ...(d.nota && nombres.includes(d.creada_por) ? { nota: d.nota } : {}),
      productos: d.renglones.map((r) => ({ ...nombrar(r, m), pedida: num(r.pedida), salio: num(r.enviada ?? r.armada), ...(r.recibida == null ? {} : { llego: num(r.recibida) }) })),
    })).filter((d) => entra(buscar, d.productos))
  const { esta, pie } = paginar(lista, pagina, (d) => d.productos.length)
  return { desde, transferencias: esta, ...pie }
}

/** Un ítem de `agenda_items` como lo mira la regla de «Hoy». Llega ya filtrado: es de la persona. */
const itemDe = (i) => ({
  id: i.id, clase: i.clase, titulo: i.titulo, regla: i.regla, marcas: i.marcas || [], activo: i.activo, paraMi: true, creado: i.created_at,
  arrastra: !!i.datos?.arrastra, arrastraDias: Number.isFinite(i.datos?.arrastraDias) ? i.datos.arrastraDias : null, plantilla: i.datos?.plantilla || null,
})
/** Hay tareas de devolver plata: el monto ⛔ sale por acá. */
const sinPlata = (t) => (t == null ? null : String(t).replace(/(?:U\$S|US\$|\$)\s*\d+(?:[.,]\d+)*/g, '$ (el monto está en la Agenda)'))

/**
 * Las tareas de hoy de una persona, con la MISMA regla que la solapa «Hoy» de la Agenda (`pendientesDe`): lo que cae hoy y lo que
 * quedó debiendo. @param {{ items: any[], hechos: any[], alertas: Map<string, any> }} x `hechos` ya sin los tildes que ⛔ valen
 * @returns {{ hoy: string, pendientes: any[], hechas_hoy: any[] }}
 */
export function tareasPara({ items, hechos, alertas }, { hoy }) {
  const porId = new Map(items.map((i) => [i.id, i]))
  const hs = hechos.map((h) => ({ itemId: h.item_id, fecha: h.fecha, usuario: h.usuario, nota: h.nota, hechoAt: h.hecho_at }))
  const lista = pendientesDe(items.map(itemDe), hs, hoy).map((p) => {
    const i = porId.get(p.item.id)
    const alerta = esVerificarStock(i) ? alertas.get(i.datos[CAMPO_NO_ENCONTRADO].clave) : null
    return {
      tarea: sinPlata(i.titulo), detalle: sinPlata(i.cuerpo) || null, hecha: Boolean(p.hecho), ...(p.hecho ? { hecha_el: horaAR(p.hecho.hechoAt) } : {}),
      ...(p.desde && !p.hecho ? { viene_del: ocurrenciaAbierta(p.item, hs, hoy) ?? p.desde } : {}), ...(i.datos?.importante ? { importante: true } : {}),
      ...(alerta ? { se_cierra: `Contando en la Agenda: ${lugaresDe(alerta).map((l) => lugar(l.deposito)).join(' y ')}` } : {}),
    }
  })
  const pendientes = lista.filter((t) => !t.hecha)
  pendientes.sort((a, b) => Number(!!b.importante) - Number(!!a.importante) || String(a.viene_del ?? hoy).localeCompare(String(b.viene_del ?? hoy)))
  return { hoy, pendientes, hechas_hoy: lista.filter((t) => t.hecha) }
}

/** Los pedidos de Tienda Nube cancelados que siguen empaquetados. 🔴 La fila trae el cliente: ⛔ sale. @param {any[]} pedidos @param {{ marca: string, buscar?: string }} p */
export function canceladosPara(pedidos, { marca, buscar }) {
  const lista = (pedidos || []).filter((p) => p.tienda === marca).map((p) => ({
    pedido: nombreDePedido(p), cancelado: horaAR(p.cancelado_en), hace_dias: p.dias, atrasado: Boolean(p.atrasado), empaquetado_en: EMPAQUETADO_EN[p.empaquetado_en] ?? null, vuelve_a: lugar(p.deposito),
    productos: p.lineas.map((l) => ({ producto: l.nombre, talle: l.talleNombre ?? null, sku: l.sku ?? null, unidades: l.unidades })),
  })).filter((p) => entra(buscar, p.productos) || p.pedido.includes(buscar))
  return { total: lista.length, unidades: suma(lista, (p) => suma(p.productos, (x) => x.unidades)), pedidos: lista }
}
