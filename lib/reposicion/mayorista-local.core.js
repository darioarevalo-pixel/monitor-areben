/**
 * LO QUE EL LOCAL LE MANDA AL DEPÓSITO por un pedido mayorista de Stunned (Bruno 28-dic-2026: el pedido se prepara en el Depósito y el
 * Local manda lo suyo por Devolución, en una bolsa con el número). Puro. La cuenta la hace el motor (`motor/pedido/pase.mjs` › `loDelLocal`).
 *
 * 🔑 Es una preparación de Reposición con su propio sentido, `mayorista:<número>`: una por pedido, aparte de la Devolución común (el índice de
 * «uno abierto por lista» es por sentido). Y su `id` empieza igual ⇒ el `origen_ref` del documento nombra al pedido y el motor sabe de quién es.
 * 🔑 El pedido «Para preparar» ⛔ se guarda: sale en vivo de lo que falta. Nace la fila al tocar Preparar.
 */
import { codigoPedido } from '../erp/mayorista.core.js'
import { numeroMayorista } from './armado.core.js'

export const LINEA_MAYORISTA = 'stunned'
export const sentidoMayorista = (numero) => `mayorista:${Number(numero)}`

/** Los renglones que el Local tiene que mandar, con la forma del armado. */
export function pedidoDelLocal(p) {
  return p.renglones.filter((r) => r.mandar > 0).map((r) => ({
    vid: `${r.product_id}_${r.size_id}`, pid: String(r.product_id), sid: String(r.size_id), sku: r.sku ?? '', barcode: r.barcode ?? '', name: r.nombre ?? '—', size: r.talle ?? '',
    cant: r.mandar, exhibir: false, soloAlarma: false,
  }))
}

/** Los pedidos mandados a preparar que todavía necesitan algo del Local y nadie está preparando. `abiertos`: los sentidos con una preparación abierta. */
export function paraPrepararMayorista(pedidos, abiertos = []) {
  return (pedidos || []).filter((p) => p.enviado && !abiertos.includes(sentidoMayorista(p.numero))).map((p) => ({ p, pedido: pedidoDelLocal(p) })).filter((x) => x.pedido.length)
    .map(({ p, pedido }) => ({
      id: sentidoMayorista(p.numero), store: 'zattia', linea: LINEA_MAYORISTA, sentido: sentidoMayorista(p.numero), fecha: null, persona: null, estado: 'para_preparar',
      pedido, escaneos: {}, faltantes: {}, transfer: null, error: null, creado_en: null, actualizado_en: null, cerrado_en: null, enviado: null,
    }))
}

/**
 * Antes de mover: ¿el pedido sigue pidiendo eso? Se pudo anular o cambiar con la preparación abierta. `null` = se puede.
 * @param {any[]} pedidos de `loDelLocal` @param {string} sentido @param {Record<string, number>} unidades vid → lo que sale ahora
 */
export function frenoDeEnvio(pedidos, sentido, unidades) {
  const numero = numeroMayorista(sentido), codigo = codigoPedido(numero)
  const p = (pedidos || []).find((x) => x.numero === numero && x.enviado)
  if (!p) return `El pedido ${codigo} ya no necesita productos del Local: se anuló, se cambió o ya se preparó. Dejá los productos en el Local y descartá la preparación.`
  const pide = new Map(p.renglones.map((r) => [`${r.product_id}_${r.size_id}`, r]))
  const demas = Object.entries(unidades).find(([vid, n]) => n > (pide.get(vid)?.mandar ?? 0))
  return demas ? `El pedido ${codigo} cambió mientras lo preparabas. Descartá la preparación y volvé a empezar con la lista nueva.` : null
}

/** El número que lleva la bolsa, para la ficha: lo del Local, lo que viaja y lo que ⛔ hay. */
export function resumenDelLocal(p) {
  const s = (k) => (p?.renglones ?? []).reduce((n, r) => n + r[k], 0)
  return { mandar: s('mandar'), enCamino: s('en_camino'), falta: s('falta') }
}

// ── La tarea en la Agenda del Local ──
export const CAMPO_MAYORISTA_LOCAL = 'mayoristaLocal'
const firma = (pedido) => pedido.map((l) => `${l.vid}:${l.cant}`).sort().join('|')

/** Compara lo que falta mandar con las tareas que ya hay (activas o no): correrlo dos veces ⛔ duplica. @returns {{ crear: any[], apagar: string[] }} */
export function conciliarTareasLocal(pedidos, items, hoy) {
  const k = (numero, f) => `${numero}|${f}`
  const quiere = new Map(paraPrepararMayorista(pedidos).map((a) => [k(numeroMayorista(a.sentido), firma(a.pedido)), a]))
  const tienen = new Set(), apagar = []
  for (const it of items || []) {
    const v = it?.datos?.[CAMPO_MAYORISTA_LOCAL]
    if (!v) continue
    tienen.add(k(v.numero, v.firma))
    if (it.activo && !quiere.has(k(v.numero, v.firma))) apagar.push(it.id)
  }
  const crear = [...quiere].filter(([c]) => !tienen.has(c)).map(([, a]) => {
    const numero = numeroMayorista(a.sentido), codigo = codigoPedido(numero), n = a.pedido.reduce((s, l) => s + l.cant, 0)
    return {
      clase: 'pendiente',
      titulo: `Mayorista ${codigo} · Stunned: mandar ${n} ${n === 1 ? 'producto' : 'productos'} al Depósito`,
      cuerpo: `${a.pedido.map((l) => `${l.cant} × ${l.name}${l.size ? ` · ${l.size}` : ''}`).join('\n')}\n\nEntrá a Reposición › Para preparar, escaneá los productos y ponelos en una bolsa con el número ${codigo}.`,
      regla: { tipo: 'unica', fecha: hoy }, destino: { tipo: 'roles', roles: ['local'] }, marcas: ['zattia'], manual_id: null, activo: true, autor: 'Mayorista',
      datos: { arrastra: true, [CAMPO_MAYORISTA_LOCAL]: { numero, firma: firma(a.pedido) } },
    }
  })
  return { crear, apagar }
}

// ── El mail a Bruno cuando el Depósito terminó de preparar ──
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
/** 🔴 El nombre lo pudo escribir un desconocido en el catálogo: va escapado y ⛔ en el asunto. */
export function mailPreparados(pedidos) {
  const uno = pedidos.length === 1
  const filas = pedidos.map((p) => ({ titulo: `${codigoPedido(p.numero)}: ${p.unidades} ${Number(p.unidades) === 1 ? 'unidad' : 'unidades'}`, detalle: [p.cliente || 'Sin nombre', p.entrega].filter(Boolean).join(' · ') }))
  const pie = 'Si va por correo, falta la etiqueta.'
  return {
    asunto: uno ? `Mayorista Stunned: el pedido ${codigoPedido(pedidos[0].numero)} está preparado` : `Mayorista Stunned: ${pedidos.length} pedidos están preparados`,
    texto: ['El Depósito terminó de preparar:', ...filas.map((f) => `${f.titulo}\n${f.detalle}`), pie].join('\n\n'),
    html: `<p>El Depósito terminó de preparar:</p>${filas.map((f) => `<p><b>${esc(f.titulo)}</b><br>${esc(f.detalle)}</p>`).join('')}<p>${pie}</p>`,
  }
}
