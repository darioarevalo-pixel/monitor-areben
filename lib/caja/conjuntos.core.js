// @ts-check
/**
 * Caja — LOS CONJUNTOS (la bikini 2027 de Zattia = corpiño + bombacha; Bruno 21/22-nov). Núcleo puro: lo usan la pantalla, el
 * servidor (`confirmar`) y la entrada al motor, con los mismos parámetros.
 *
 * 🔑 Lo decidido (`reglas-vigentes.md` del ERP):
 *   - La bikini es UNA unidad: un producto con dos partes adentro. ⛔ se venden sueltas: escanear una parte pide la otra.
 *   - Precio: el de Tienda Nube del producto bikini (mismo de lista online y local), repartido entre las partes por COSTO de
 *     producción (lo reparte el servidor con `repartirPrecio` del motor: el costo ⛔ viaja al navegador, sólo lo que vale cada parte).
 *   - Cuenta 1 en las promos por cantidad (`unidadesParaPromos`) · ticket y factura en UNA línea (`lineasParaMostrar` del motor).
 *
 * 🔑 Cómo viaja: un renglón por PARTE (el libro y el costo son por prenda), cada uno con `conjunto: { variant_id, n }` — la variante de
 * TN de la bikini y qué parte es (1 = corpiño). Las partes de una bikini van juntas: se agregan, se suman y se sacan de a las dos.
 * La venta del motor lleva en `detalle.conjuntos` qué renglones forman cada bikini (`detalleDeConjuntos`): de ahí lo leen el ticket,
 * la factura y el cambio.
 *
 * @typedef {{ n: number, product_id: number, size_id: number, cantidad: number, precio: number, nombre?: string | null, producto?: string | null, talle?: string | null }} PiezaCaja
 * @typedef {{ variant_id: number, nombre: string, valores?: string[], precio: number, piezas: PiezaCaja[] }} ConjuntoCaja
 * @typedef {{ variant_id: number, n: number }} MarcaConjunto
 */

import { conjuntoIncompleto, lineasParaMostrar } from '../../motor/venta/conjuntos.mjs';

// La regla del cambio de una bikini es la del MOTOR (la misma que da el 409 CONJUNTO_INCOMPLETO): la pantalla la corre antes del cobro.
export { conjuntoIncompleto };

/** @param {unknown} cond @param {string} msg @returns {asserts cond} */
function exigir(cond, msg) {
  if (!cond) throw new Error(msg);
}

const clave = (/** @type {any} */ pid, /** @type {any} */ sid) => `${Number(pid)}:${Number(sid)}`;
const aC = (/** @type {number} */ n) => Math.round(n * 100);

/**
 * La marca de conjunto de un renglón (la manda la pantalla), limpia; null si ⛔ trae.
 * @param {any} it @returns {MarcaConjunto | null}
 */
export function marcaDe(it) {
  const c = it && it.conjunto;
  if (!c || typeof c !== 'object') return null;
  const variant_id = Number(c.variant_id), n = Number(c.n);
  if (!(Number.isInteger(variant_id) && variant_id > 0 && Number.isInteger(n) && n >= 1 && n <= 9)) return null;
  return { variant_id, n };
}

/**
 * Las bikinis que llevan esta prenda (corpiño S ⇒ las de bombacha S, M, L de ese modelo y color).
 * @param {ConjuntoCaja[] | null | undefined} catalogo @param {number} product_id @param {number} size_id @returns {ConjuntoCaja[]}
 */
export const conjuntosConPieza = (catalogo, product_id, size_id) =>
  (catalogo || []).filter((c) => c.piezas.some((p) => clave(p.product_id, p.size_id) === clave(product_id, size_id)));

/** ¿La prenda es parte de alguna bikini? Entonces ⛔ se vende suelta. @param {ConjuntoCaja[] | null | undefined} catalogo @param {number} product_id @param {number} size_id */
export const esPieza = (catalogo, product_id, size_id) => conjuntosConPieza(catalogo, product_id, size_id).length > 0;

/**
 * Lo que vale UNA unidad de esa parte en su bikini (el precio de TN de la bikini repartido por costo: el costo es del PRODUCTO, así que
 * la parte vale lo mismo en todas las bikinis de ese modelo y color). null si no es parte de ninguna.
 * @param {ConjuntoCaja[] | null | undefined} catalogo @param {number} product_id @param {number} size_id @returns {number | null}
 */
export function precioDeParte(catalogo, product_id, size_id) {
  for (const c of conjuntosConPieza(catalogo, product_id, size_id)) {
    const pz = c.piezas.find((p) => clave(p.product_id, p.size_id) === clave(product_id, size_id));
    if (pz) return pz.precio;
  }
  return null;
}

/**
 * Los talles en que existe una parte (los de sus bikinis en Tienda Nube), en el orden del catálogo. [] si el producto ⛔ es parte de ninguna.
 * @param {ConjuntoCaja[] | null | undefined} catalogo @param {number} product_id
 * @returns {Array<{ size_id: number, talle: string, producto: string | null }>}
 */
export function tallesDeParte(catalogo, product_id) {
  const m = new Map();
  for (const c of catalogo || []) for (const p of c.piezas) {
    if (Number(p.product_id) === Number(product_id) && !m.has(Number(p.size_id))) m.set(Number(p.size_id), { size_id: Number(p.size_id), talle: p.talle ?? String(p.size_id), producto: p.producto ?? null });
  }
  return [...m.values()];
}

/** La otra parte de la bikini. @param {ConjuntoCaja} c @param {{ product_id: number, size_id: number }} v @returns {PiezaCaja} */
export const otraParteDe = (c, v) => /** @type {PiezaCaja} */ (c.piezas.find((p) => clave(p.product_id, p.size_id) !== clave(v.product_id, v.size_id)));

/**
 * 🩱 La bikini que forman las dos partes ESCANEADAS (Bruno 19-dic: la otra parte se escanea, entra con su talle real). Si no forman
 * ninguna, tira con el porqué para la pantalla.
 * @param {ConjuntoCaja[]} opciones las bikinis de la primera parte (`conjuntosConPieza`)
 * @param {{ product_id: number, size_id: number }} primera @param {{ product_id: number, size_id: number, product_name: string, size_name: string }} segunda
 * @returns {ConjuntoCaja}
 */
export function bikiniDePartes(opciones, primera, segunda) {
  const c = opciones.find((x) => { const o = otraParteDe(x, primera); return !!o && clave(o.product_id, o.size_id) === clave(segunda.product_id, segunda.size_id); });
  if (c) return c;
  const cual = `${segunda.product_name} · ${segunda.size_name}`;
  throw new Error(Number(segunda.product_id) === Number(primera.product_id) ? `Es la misma parte: ${cual}.` : `No es de esta bikini: ${cual}.`);
}

/**
 * Las partes que vuelven SUELTAS en un cambio (lo que vuelve de una bikini por encima de las bikinis completas): esas son las que se
 * pueden cambiar por otro talle de la misma parte. Sin los conjuntos de la venta (sin ticket, de Gestión Nube), toda parte que vuelve
 * cuenta como suelta (lo que vuelve, ⛔ se sabe con qué se vendió).
 * 🔑 Bruno 19-dic: puede volver OTRO talle que el del ticket (`volvio`). Qué bikini se completa lo dice el talle vendido (`size_id`); la
 * suelta sale con el talle que volvió, que es contra el que se mide «otro talle».
 * @param {Array<{ piezas: Array<{ product_id: number, size_id: number, cantidad?: number }> }> | null} conjuntos los de la venta original
 * @param {Array<{ product_id: number, size_id: number, cantidad: number, volvio?: number | null }>} devueltas
 * @param {ConjuntoCaja[] | null | undefined} catalogo
 * @returns {Array<{ product_id: number, size_id: number, cantidad: number }>}
 */
export function piezasSueltas(conjuntos, devueltas, catalogo) {
  const vuelve = new Map();
  /** Por parte vendida, el talle que volvió de cada unidad. @type {Map<string, number[]>} */
  const talles = new Map();
  for (const d of devueltas || []) {
    const k = clave(d.product_id, d.size_id);
    vuelve.set(k, (vuelve.get(k) || 0) + Number(d.cantidad));
    talles.set(k, [...(talles.get(k) || []), ...Array(Number(d.cantidad)).fill(Number(d.volvio ?? d.size_id))]);
  }
  /** @type {Array<{ product_id: number, size_id: number, cantidad: number }>} */
  const sueltas = [];
  if (conjuntos && conjuntos.length) {
    for (const c of conjuntos) {
      const ps = c.piezas || [];
      const kits = ps.map((pz) => Math.floor((vuelve.get(clave(pz.product_id, pz.size_id)) || 0) / (pz.cantidad || 1)));
      const completas = Math.min(...kits);
      ps.forEach((pz, i) => {
        const k = clave(pz.product_id, pz.size_id);
        const n = Math.min(vuelve.get(k) || 0, (kits[i] - completas) * (pz.cantidad || 1));
        if (n > 0) {
          const suyos = (talles.get(k) || []).splice(-n);
          for (const t of new Set(suyos)) sueltas.push({ product_id: Number(pz.product_id), size_id: t, cantidad: suyos.filter((x) => x === t).length });
          vuelve.set(k, (vuelve.get(k) || 0) - n);
        }
      });
      // Lo que cuenta en las completas ya no vuelve a contar en otra bikini de la venta.
      ps.forEach((pz) => { const k = clave(pz.product_id, pz.size_id); vuelve.set(k, Math.max(0, (vuelve.get(k) || 0) - completas * (pz.cantidad || 1))); (talles.get(k) || []).splice(0, completas * (pz.cantidad || 1)); });
    }
    return sueltas;
  }
  for (const d of devueltas || []) if (esPieza(catalogo, d.product_id, d.size_id)) sueltas.push({ product_id: Number(d.product_id), size_id: Number(d.volvio ?? d.size_id), cantidad: Number(d.cantidad) });
  return sueltas;
}

/**
 * 🔴 El servidor EXIGE que cada bikini venga entera y a su precio (si no, `curl`): toda parte de una bikini viaja marcada, cada
 * bikini con todas sus partes en la misma proporción y cada parte al precio que le toca. Tira con el mensaje para la pantalla.
 * @param {any[]} items los renglones que mandó la pantalla @param {ConjuntoCaja[]} catalogo
 * @param {{ sueltas?: Array<{ product_id: number, size_id: number, cantidad: number }> | null }} [op] sólo el CAMBIO: las partes que vuelven
 *   sueltas (`piezasSueltas`); con ellas, la misma parte en otro talle puede salir sola.
 */
export function exigirConjuntos(items, catalogo, { sueltas = null } = {}) {
  const porId = new Map((catalogo || []).map((c) => [Number(c.variant_id), c]));
  /** @type {Map<number, Map<number, { cantidad: number, it: any }>>} */
  const grupos = new Map();
  /** Lo que queda de cada parte que se puede llevar sola (el cambio: otro talle de la parte que vuelve sola). */
  const quedan = new Map((sueltas || []).map((x) => [Number(x.product_id), 0]));
  for (const x of sueltas || []) quedan.set(Number(x.product_id), (quedan.get(Number(x.product_id)) || 0) + Number(x.cantidad));
  items.forEach((it, i) => {
    const m = marcaDe(it);
    if (!m) {
      if (!esPieza(catalogo, it.product_id, it.size_id)) return;
      // 🔑 El cambio (Bruno 21/22-nov): una parte sola sale SÓLO por otro talle de la misma parte que vuelve sola, a lo que vale la parte.
      const suelta = (sueltas || []).some((x) => Number(x.product_id) === Number(it.product_id) && Number(x.size_id) !== Number(it.size_id));
      exigir(suelta, sueltas
        ? `Renglón ${i + 1}: es parte de una bikini. Sola se lleva sólo para cambiar el talle de la misma parte; si no, se lleva la bikini completa.`
        : `Renglón ${i + 1}: es parte de una bikini y se vende sólo con la otra parte. Sacalo y volvé a escanearlo.`);
      const q = (quedan.get(Number(it.product_id)) || 0) - Number(it.cantidad);
      exigir(q >= 0, `Renglón ${i + 1}: se lleva más partes sueltas de las que devuelve.`);
      quedan.set(Number(it.product_id), q);
      exigir(aC(Number(it.precio)) === aC(Number(precioDeParte(catalogo, it.product_id, it.size_id))), `Renglón ${i + 1}: la parte va a lo que vale en la bikini (el precio de Tienda Nube repartido). Recargá la Caja.`);
      return;
    }
    const c = porId.get(m.variant_id);
    exigir(c, `Renglón ${i + 1}: esa bikini ya no está en Tienda Nube. Recargá la Caja.`);
    const pz = c.piezas.find((p) => p.n === m.n);
    exigir(pz && clave(pz.product_id, pz.size_id) === clave(it.product_id, it.size_id), `Renglón ${i + 1}: el producto no es esa parte de ${c.nombre}. Recargá la Caja.`);
    exigir(aC(Number(it.precio)) === aC(pz.precio), `${c.nombre}: el precio de la bikini es el de Tienda Nube y no se cambia (se puede hacer un descuento). Recargá la Caja.`);
    const g = grupos.get(m.variant_id) || new Map();
    exigir(!g.has(m.n), `${c.nombre}: la misma parte está dos veces. Sacala y volvé a escanearla.`);
    g.set(m.n, { cantidad: Number(it.cantidad), it });
    grupos.set(m.variant_id, g);
  });
  for (const [vid, g] of grupos) {
    const c = /** @type {ConjuntoCaja} */ (porId.get(vid));
    const kits = c.piezas.map((p) => (g.get(p.n)?.cantidad ?? 0) / p.cantidad);
    exigir(kits.every((k) => k > 0 && Number.isInteger(k) && k === kits[0]), `${c.nombre}: faltan partes. La bikini se vende completa.`);
  }
}

/**
 * Los conjuntos de una venta guardada (`caja_venta.renglones`, cada parte con su `conjunto`), en la forma del motor
 * (`detalle.conjuntos`: `[{ variant_id, nombre, cantidad, piezas: [{ product_id, size_id, cantidad }] }]`).
 * @param {any[]} renglones
 */
export function detalleDeConjuntos(renglones) {
  /** @type {Map<number, any[]>} */
  const grupos = new Map();
  for (const r of renglones || []) {
    const m = marcaDe(r);
    if (m) grupos.set(m.variant_id, [...(grupos.get(m.variant_id) || []), { ...r, n: m.n }]);
  }
  return [...grupos].map(([variant_id, rs]) => {
    const orden = rs.sort((a, b) => a.n - b.n);
    // Por bikini, cada parte lleva 1 (las bikinis 2027); la cantidad es la de la parte 1.
    const cantidad = Number(orden[0].cantidad);
    return {
      variant_id,
      nombre: orden[0].conjunto?.nombre ?? null,
      cantidad,
      piezas: orden.map((r) => ({ product_id: Number(r.product_id), size_id: Number(r.size_id), cantidad: Math.max(1, Math.round(Number(r.cantidad) / cantidad)) })),
    };
  });
}

/**
 * Las unidades que ven las PROMOS: cada bikini es UNA (Bruno 22-nov, «cuenta 1 en las promos por cantidad»). Junta las partes en un
 * ítem con el precio de la bikini (la suma de las partes), el producto de cada parte (`ids`, para un alcance por productos) y las
 * categorías de todas. Devuelve los ítems y de qué renglones sale cada uno, para repartir lo que la promo descuente.
 * @param {any[]} items
 * @returns {{ ev: any[], de: number[][] }}
 */
export function unidadesParaPromos(items) {
  /** @type {any[]} */
  const ev = [];
  /** @type {number[][]} */
  const de = [];
  /** @type {Map<number, number>} */
  const grupo = new Map();
  items.forEach((it, i) => {
    const m = marcaDe(it);
    if (!m) { ev.push(it); de.push([i]); return; }
    const k = grupo.get(m.variant_id);
    if (k == null) { grupo.set(m.variant_id, ev.length); ev.push(null); de.push([i]); } else de[k].push(i);
  });
  de.forEach((idx, k) => {
    if (ev[k]) return;
    const partes = idx.map((i) => items[i]);
    const p1 = partes.find((p) => marcaDe(p)?.n === 1) || partes[0];
    const cantidad = Number(p1.cantidad) || 0;
    const totalC = partes.reduce((s, p) => s + aC(Number(p.cantidad) * Number(p.precio)), 0);
    ev[k] = {
      product_id: p1.product_id, size_id: p1.size_id, cantidad,
      precio: cantidad ? totalC / 100 / cantidad : 0,
      ids: partes.map((p) => Number(p.product_id)),
      categorias: [...new Set(partes.flatMap((p) => p.categorias || []))],
      // Un descuento a mano en cualquier parte es de la bikini: la promo ⛔ la toca.
      ...(partes.some((p) => p.rebaja != null || Number(p.descuento || 0) > 0) ? { rebaja: { tipo: 'pesos', valor: 0 } } : {}),
    };
  });
  return { ev, de };
}

/**
 * Reparte lo que la promo descontó a una bikini entre sus partes, por lo que vale cada una (centavos exactos: lo que sobra, a la última).
 * @param {number} pesosC lo descontado, en centavos @param {any[]} partes los renglones de la bikini @returns {number[]} centavos por parte
 */
export function repartirDescuento(pesosC, partes) {
  const pesos = partes.map((p) => aC(Number(p.cantidad) * Number(p.precio)));
  const suma = pesos.reduce((s, x) => s + x, 0);
  let resto = pesosC;
  return pesos.map((w, i) => {
    const c = i === pesos.length - 1 ? resto : suma ? Math.round((pesosC * w) / suma) : 0;
    resto -= c;
    return c;
  });
}

/**
 * 🩱 EL PEDIDO EN PANTALLA (Bruno 26-nov, probando en el local: «las partes no tendrían que tener precio, sino las bikini en general»):
 * cada bikini es UN renglón con su precio; las partes van adentro, sin precio, sólo por el stock. El carrito sigue llevando un renglón
 * por parte (lo que viaja al servidor ⛔ cambia): esto es sólo cómo se agrupa para mostrar, en el orden en que entraron.
 * @template {{ conjunto?: { variant_id: number, n: number, nombre?: string | null } | null, cantidad: number, precio: number | null }} R
 * @param {R[]} renglones
 * @returns {Array<{ indices: number[], bikini: null | { variant_id: number, nombre: string | null, cantidad: number, precio: number | null } }>}
 */
export function gruposDelPedido(renglones) {
  /** @type {Array<{ indices: number[], bikini: null | { variant_id: number, nombre: string | null, cantidad: number, precio: number | null } }>} */
  const grupos = [];
  /** @type {Map<number, number>} */
  const dondeVa = new Map();
  (renglones || []).forEach((r, i) => {
    const m = marcaDe(r);
    if (!m) { grupos.push({ indices: [i], bikini: null }); return; }
    const k = dondeVa.get(m.variant_id);
    if (k == null) { dondeVa.set(m.variant_id, grupos.length); grupos.push({ indices: [i], bikini: { variant_id: m.variant_id, nombre: r.conjunto?.nombre ?? null, cantidad: 0, precio: null } }); }
    else grupos[k].indices.push(i);
  });
  for (const g of grupos) {
    if (!g.bikini) continue;
    const partes = g.indices.map((i) => renglones[i]).sort((a, b) => Number(marcaDe(a)?.n) - Number(marcaDe(b)?.n));
    g.indices.sort((a, b) => Number(marcaDe(renglones[a])?.n) - Number(marcaDe(renglones[b])?.n));
    const cantidad = Number(partes[0].cantidad) || 0;
    g.bikini.cantidad = cantidad;
    // El precio de UNA bikini: lo que valen sus partes por bikini (cada parte va 1 por bikini en las 2027).
    g.bikini.precio = cantidad && partes.every((p) => p.precio != null)
      ? partes.reduce((s, p) => s + aC(Number(p.precio) * (Number(p.cantidad) / cantidad)), 0) / 100
      : null;
  }
  return grupos;
}

/**
 * El descuento a mano de la BIKINI, repartido entre sus partes (cada renglón lleva el suyo, que es lo que lee el servidor): el % va
 * igual en las dos; los pesos, por lo que vale cada parte (`repartirDescuento`: centavos exactos).
 * @param {{ tipo: 'pct' | 'pesos', valor: number } | null} rebaja @param {any[]} partes los renglones de la bikini, en orden
 * @returns {Array<{ tipo: 'pct' | 'pesos', valor: number } | null>}
 */
export function rebajaEnPartes(rebaja, partes) {
  if (!rebaja) return partes.map(() => null);
  if (rebaja.tipo === 'pct') return partes.map(() => ({ tipo: 'pct', valor: Number(rebaja.valor) }));
  return repartirDescuento(aC(Number(rebaja.valor)), partes.map((p) => ({ cantidad: p.cantidad, precio: p.precio ?? 0 })))
    .map((c) => ({ tipo: /** @type {'pesos'} */ ('pesos'), valor: c / 100 }));
}

/**
 * El descuento a mano que se ve en la bikini (la vuelta de `rebajaEnPartes`): el % si las partes llevan el mismo, si ⛔ la suma en pesos.
 * @param {Array<{ rebaja?: { tipo: 'pct' | 'pesos', valor: number } | null }>} partes @returns {{ tipo: 'pct' | 'pesos', valor: number } | null}
 */
export function rebajaDeBikini(partes) {
  const rs = partes.map((p) => p.rebaja ?? null);
  if (rs.every((r) => !r)) return null;
  if (rs.every((r) => r && r.tipo === 'pct' && Number(r.valor) === Number(rs[0]?.valor))) return { tipo: 'pct', valor: Number(rs[0]?.valor) };
  if (rs.every((r) => !r || r.tipo === 'pesos')) return { tipo: 'pesos', valor: rs.reduce((s, r) => s + aC(Number(r?.valor ?? 0)), 0) / 100 };
  return null;
}

/** «CORPIÑO MADDIE CAMO» ⇒ «Corpiño»: la parte, para el detalle de la bikini en el ticket. @param {unknown} nombre */
export const parteDe = (nombre) => {
  const w = String(nombre ?? '').trim().split(/\s+/)[0] || '';
  return w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : '';
};

/**
 * Los renglones de una venta guardada PARA MOSTRAR (ticket, mail): cada bikini en UNA línea (Bruno 22-nov) —«Bikini MADDIE · Camo»,
 * talle «Corpiño S / Bombacha M»—, con la regla del motor (`lineasParaMostrar`, la misma de la factura). El resto, como está.
 * @param {any[]} renglones `caja_venta.renglones`
 * @returns {Array<{ nombre: string | null, talle: string | null, cantidad: number, precio: number, importe: number, promos: string[] | null, sku: string | null, foto: string | null }>}
 */
export function renglonesParaMostrar(renglones) {
  const rs = renglones || [];
  const conjuntos = detalleDeConjuntos(rs);
  if (!conjuntos.length) {
    return rs.map((r) => ({ nombre: r.nombre ?? null, talle: r.talle ?? null, cantidad: r.cantidad, precio: r.precio, importe: r.importe ?? Math.round(r.cantidad * r.precio * 100) / 100, promos: r.promos ?? null, sku: r.sku ?? null, foto: r.foto ?? null }));
  }
  return lineasParaMostrar(rs.map((r) => ({ ...r, importe: r.importe ?? Math.round(r.cantidad * r.precio * 100) / 100 })), conjuntos).map((/** @type {any} */ f) => {
    if (!f.conjunto) {
      const r = f.linea;
      // Un renglón que quedó partido (raro: una parte suelta) sale con lo que queda.
      return { nombre: r.nombre ?? null, talle: r.talle ?? null, cantidad: f.cantidad, precio: r.precio, importe: f.importe, promos: r.promos ?? null, sku: r.sku ?? null, foto: r.foto ?? null };
    }
    const partes = /** @type {any[]} */ (f.partes);
    const lista = partes.reduce((s, p) => s + Number(p.precio) * (Math.abs(Number(p.cantidad)) / Math.abs(f.cantidad)), 0);
    return {
      nombre: f.nombre,
      talle: partes.map((p) => [parteDe(p.nombre), p.talle].filter(Boolean).join(' ')).join(' / ') || null,
      cantidad: f.cantidad,
      precio: Math.round(lista * 100) / 100,
      importe: f.importe,
      promos: [...new Set(partes.flatMap((p) => p.promos || []))].length ? [...new Set(partes.flatMap((p) => p.promos || []))] : null,
      sku: partes[0].sku ?? null,
      foto: partes[0].foto ?? null,
    };
  });
}
