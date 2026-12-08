// @ts-check
/**
 * Caja · W5 — las PROMOS del local (plan v2, Bruno 4-oct y 5-oct-2026). Núcleo puro: lo usan la
 * pantalla (para mostrar) y el servidor (para cobrar), con los mismos parámetros. ⛔ Lee el reloj ni
 * la base: `hoy` y las promos entran por parámetro.
 *
 * Las cuatro (Bruno, 4-oct): **NxM** (2x1, 3x2) · **2ª unidad al X %** · **X % sobre un alcance**
 * (categoría de Tienda Nube, productos, o todo) · **$ fijos por compra mayor a X**.
 * La quinta (Bruno, 10-nov): **por cantidad** (escalera) — con N unidades del alcance en la venta, el %
 * del escalón más alto alcanzado va a TODAS esas unidades, cada una sobre su precio (los escalones ⛔
 * se suman). Es la regla de la web de BDI post-Cyber (Resorty, modo `todo`, `acumula:false`):
 * 2 → 15 %, 3 → 25 %, 4 o más → 30 %. Las prendas de feria y las de descuento a mano ⛔ cuentan para
 * llegar al escalón (son las que la promo ⛔ toca).
 * La séptima (Bruno, 26-nov): **precio fijo llevando otro producto** (`llevando_precio`) — «el short a $34.990 con cualquier
 * bikini»: la MISMA regla de habilitar que la sexta, pero la unidad queda a `precio` (si ya vale menos, ⛔ se toca).
 * La octava (Bruno, 8-dic): **regalo por compra mayor a** (`regalo`) — «se ganó una tote bag, ¿cuál le gusta?»: con las
 * prendas que ⛔ son del regalo sumando `minimo` o más a PRECIO DE LISTA (precio × cantidad, ⛔ las otras promos ni el
 * descuento a mano: Bruno 8-dic, «antes de las promos»; la oferta cuenta a su precio), UNA unidad del `alcance` (los
 * productos que puede elegir) que esté en la venta sale al 100 %. El regalo ⛔ suma para el monto (como en la web).
 * Se resuelve ANTES que las de prenda: esa unidad ⛔ entra en otra promo. Una de oferta o con descuento a mano ⛔ es regalo.
 * La elige la clienta en la Caja (el aviso de `CajaPOS`); acá sólo se dice si se ganó y cuál del ticket va gratis.
 * Si devuelve y baja del monto: lo decide la cajera (Bruno 8-dic) ⇒ el cambio ⛔ la toca.
 * La sexta (Bruno, 10-nov): **% llevando otro producto** — «llevando una funda, 15 % en el templado».
 * `alcance` es lo que se descuenta y `requiere` lo que lo habilita. 🔑 **Cada unidad que habilita
 * habilita UNA** (2 templados + 1 funda ⇒ uno solo, el más caro). Las que habilitan se cuentan sobre
 * TODO el carrito —también las de oferta, las de descuento a mano y las que ya usó otra promo (la
 * escalera usa todas las fundas)— y ⛔ se gastan. 🔴 **Lo que entra en el `alcance` ⛔ habilita
 * nunca**: en TN los templados viven también dentro de FUNDAS, y un templado ⛔ se habilita a sí mismo.
 * Todo alcance que ⛔ sea «productos» puede RESTAR productos (`excluidos`): en la web, FUNDAS trae
 * adentro templados y protectores que quedan afuera.
 *
 * 🔑 Decidido por Bruno al arrancar W5 (5-oct):
 * 1. **Una promo por prenda, la mejor para el cliente.**
 * 2. **La promo se SUMA al % de la forma de pago**: promo ⇒ venta ⇒ forma de pago. Por eso la promo
 *    de prenda sale como la `rebaja` en pesos del renglón, y la de compra como el descuento a la venta:
 *    `cobro()` ya hace la cascada.
 * 3. En NxM **sale gratis la más barata**.
 * 4. **Feria ⛔ entra** en promos, y **el descuento a mano de la cajera REEMPLAZA a la promo** de esa
 *    prenda. Para la de compra, lo mismo: el descuento a mano a la venta reemplaza a la promo de
 *    monto mínimo (lo decide quien llama: `descuentoVenta ?? promoVenta`).
 *
 * «La mejor para el cliente» con varias promos a la vez: se elige, de a una, la promo que MÁS ahorra
 * sobre las prendas que quedan libres, y las prendas que usa (también las que pagan en un 3x2) ya ⛔
 * entran en otra. Es la mejor de a una, ⛔ la mejor combinación posible: con las promos del local
 * (pocas y de alcances distintos) dan lo mismo.
 */

import { repartirDescuento, unidadesParaPromos } from './conjuntos.core.js';

/**
 * @typedef {'nxm' | 'segunda_unidad' | 'pct' | 'monto_minimo' | 'cantidad' | 'llevando' | 'llevando_precio' | 'regalo'} TipoPromo
 * @typedef {Array<{ id: number, nombre: string }>} ListaProductos
 * @typedef {{ tipo: 'todo', excluidos?: ListaProductos } | { tipo: 'categorias', categorias: string[], excluidos?: ListaProductos } | { tipo: 'productos', productos: ListaProductos }} Alcance
 * @typedef {{ desde: number, pct: number }} Escalon
 * @typedef {{ id: string, nombre: string, tipo: TipoPromo, lleva?: number, paga?: number, pct?: number, minimo?: number, pesos?: number, escalones?: Escalon[], precio?: number, alcance: Alcance, requiere?: Alcance, desde: string, hasta: string | null, activa: boolean }} Promo
 * @typedef {{ tipo: 'pct' | 'pesos', valor: number }} Rebaja
 * @typedef {{ product_id: number, size_id: number, cantidad: number, precio: number, descuento?: number, rebaja?: Rebaja | null, categorias?: string[] }} ItemPromo
 * @typedef {{ id: string, nombre: string, pesos: number }} PromoAplicada
 * @typedef {{ id: string, nombre: string, minimo: number, productos: ListaProductos, gana: boolean, falta: number, enTicket: boolean }} RegaloPromo
 *   `gana`: la compra llega al monto · `falta`: los pesos que faltan (0 si gana) · `enTicket`: una del ticket ya va de regalo
 */

export const TIPOS_PROMO = Object.freeze(['nxm', 'segunda_unidad', 'pct', 'monto_minimo', 'cantidad', 'llevando', 'llevando_precio', 'regalo']);

/** El nombre que lee la gente de cada tipo. */
export const NOMBRE_TIPO = Object.freeze({
  nxm: 'Lleva N, paga M',
  segunda_unidad: '2ª unidad con descuento',
  pct: '% de descuento',
  monto_minimo: '$ de descuento por compra mayor a',
  cantidad: '% según cuántas lleva',
  llevando: '% llevando otro producto',
  llevando_precio: '$ fijo llevando otro producto',
  regalo: 'Regalo por compra mayor a',
});

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** @param {unknown} cond @param {string} msg @returns {asserts cond} */
function exigir(cond, msg) {
  if (!cond) throw new Error(msg);
}

/** @param {number} n */
const aC = n => Math.round(n * 100);

/** Mayúsculas y sin espacios de más: la categoría de TN se compara así. @param {unknown} s */
export const normCategoria = s => String(s ?? '').trim().replace(/\s+/g, ' ').toUpperCase();

/**
 * Valida y limpia la lista de promos que guarda un admin. Tira con un mensaje para la pantalla.
 * @param {unknown} lista @returns {Promo[]}
 */
export function normalizarPromos(lista) {
  exigir(Array.isArray(lista) && lista.length <= 200, 'La lista de promos es inválida.');
  const ids = new Set();
  return lista.map((x, i) => {
    const p = /** @type {any} */ (x) || {};
    const n = `Promo ${i + 1}`;
    const id = String(p.id || '').trim();
    exigir(/^[A-Za-z0-9_-]{1,40}$/.test(id), `${n}: falta el id.`);
    exigir(!ids.has(id), `${n}: id repetido.`);
    ids.add(id);
    const nombre = String(p.nombre || '').trim().slice(0, 60);
    exigir(nombre, `${n}: falta el nombre.`);
    exigir(TIPOS_PROMO.includes(p.tipo), `${nombre}: tipo inválido.`);
    exigir(typeof p.desde === 'string' && FECHA.test(p.desde), `${nombre}: falta desde cuándo.`);
    exigir(p.hasta == null || p.hasta === '' || (typeof p.hasta === 'string' && FECHA.test(p.hasta) && p.hasta >= p.desde), `${nombre}: el «hasta» es anterior al «desde».`);
    /** @type {Promo} */
    const out = { id, nombre, tipo: p.tipo, alcance: alcanceValido(p.alcance, nombre), desde: p.desde, hasta: p.hasta ? p.hasta : null, activa: p.activa !== false };
    if (p.tipo === 'nxm') {
      const lleva = Number(p.lleva), paga = Number(p.paga);
      exigir(Number.isInteger(lleva) && Number.isInteger(paga) && paga >= 1 && lleva > paga && lleva <= 10, `${nombre}: «lleva» tiene que ser mayor que «paga» (por ejemplo 3x2).`);
      Object.assign(out, { lleva, paga });
    }
    if (p.tipo === 'segunda_unidad' || p.tipo === 'pct' || p.tipo === 'llevando') {
      const pct = Number(p.pct);
      exigir(Number.isFinite(pct) && pct > 0 && pct <= 100, `${nombre}: el % va de 1 a 100.`);
      out.pct = pct;
    }
    if (p.tipo === 'monto_minimo') {
      const minimo = Number(p.minimo), pesos = Number(p.pesos);
      exigir(Number.isFinite(minimo) && minimo > 0, `${nombre}: falta el monto mínimo de la compra.`);
      exigir(Number.isFinite(pesos) && pesos > 0 && pesos < minimo, `${nombre}: el descuento tiene que ser menor que el mínimo de la compra.`);
      Object.assign(out, { minimo, pesos });
    }
    if (p.tipo === 'regalo') {
      const minimo = Number(p.minimo);
      exigir(Number.isFinite(minimo) && minimo > 0, `${nombre}: falta el monto de la compra.`);
      exigir(out.alcance.tipo === 'productos', `${nombre}: elegí los productos que puede elegir de regalo.`);
      out.minimo = minimo;
    }
    if (p.tipo === 'cantidad') out.escalones = escalonesValidos(p.escalones, nombre);
    if (p.tipo === 'llevando_precio') {
      const precio = Number(p.precio);
      exigir(Number.isFinite(precio) && precio > 0, `${nombre}: falta el precio con la promo.`);
      out.precio = precio;
    }
    if (p.tipo === 'llevando' || p.tipo === 'llevando_precio') {
      exigir(p.requiere && typeof p.requiere === 'object', `${nombre}: falta qué productos hay que llevar.`);
      out.requiere = alcanceValido(p.requiere, nombre);
    }
    return out;
  });
}

/**
 * Los escalones de la promo por cantidad: de 2 unidades para arriba, sin repetir, ordenados.
 * @param {unknown} lista @param {string} nombre @returns {Escalon[]}
 */
function escalonesValidos(lista, nombre) {
  exigir(Array.isArray(lista) && lista.length > 0 && lista.length <= 10, `${nombre}: cargá al menos un escalón (desde cuántas unidades y qué %).`);
  const out = lista.map(x => {
    const e = /** @type {any} */ (x) || {};
    const desde = Number(e.desde), pct = Number(e.pct);
    exigir(Number.isInteger(desde) && desde >= 2 && desde <= 50, `${nombre}: cada escalón empieza en 2 unidades o más.`);
    exigir(Number.isFinite(pct) && pct > 0 && pct <= 100, `${nombre}: el % va de 1 a 100.`);
    return { desde, pct };
  }).sort((a, b) => a.desde - b.desde);
  for (let i = 1; i < out.length; i++) {
    exigir(out[i].desde !== out[i - 1].desde, `${nombre}: hay dos escalones con la misma cantidad.`);
    exigir(out[i].pct > out[i - 1].pct, `${nombre}: con más unidades el % tiene que ser mayor.`);
  }
  return out;
}

/** @param {unknown} lista @param {string} nombre @returns {ListaProductos} */
function productosValidos(lista, nombre) {
  const vistos = new Set();
  const productos = [];
  for (const x of Array.isArray(lista) ? lista : []) {
    const id = Number(x && /** @type {any} */ (x).id);
    exigir(Number.isInteger(id) && id > 0, `${nombre}: un producto sin id.`);
    if (vistos.has(id)) continue;
    vistos.add(id);
    productos.push({ id, nombre: String((x && /** @type {any} */ (x).nombre) || '').slice(0, 200) });
  }
  return productos;
}

/** @param {any} a @param {string} nombre @returns {Alcance} */
function alcanceValido(a, nombre) {
  exigir(a && typeof a === 'object', `${nombre}: falta a qué productos aplica.`);
  const excluidos = productosValidos(a.excluidos, nombre);
  const resta = excluidos.length > 0 ? { excluidos } : {};
  if (a.tipo === 'todo') return { tipo: 'todo', ...resta };
  if (a.tipo === 'categorias') {
    const cats = [...new Set((Array.isArray(a.categorias) ? a.categorias : []).map(normCategoria).filter(Boolean))];
    exigir(cats.length > 0, `${nombre}: elegí al menos una categoría.`);
    return { tipo: 'categorias', categorias: cats, ...resta };
  }
  if (a.tipo === 'productos') {
    const productos = productosValidos(a.productos, nombre);
    exigir(productos.length > 0, `${nombre}: elegí al menos un producto.`);
    return { tipo: 'productos', productos };
  }
  throw new Error(`${nombre}: alcance inválido.`);
}

/**
 * Las promos que valen HOY. `hoy` es `AAAA-MM-DD` y es obligatorio.
 * @param {Promo[] | null | undefined} promos @param {string} hoy @returns {Promo[]}
 */
export function promosVigentes(promos, hoy) {
  exigir(typeof hoy === 'string' && FECHA.test(hoy), 'Falta la fecha de hoy');
  return (promos || []).filter(p => p && p.activa !== false && p.desde <= hoy && (!p.hasta || hoy <= p.hasta));
}

/**
 * ¿La prenda entra en el alcance? Una bikini (`ids`: el producto de cada parte, `unidadesParaPromos`) entra con cualquiera de sus partes.
 * @param {Alcance} a @param {ItemPromo & { ids?: number[] }} it
 */
export function entra(a, it) {
  const ids = it.ids || [Number(it.product_id)];
  if (a.tipo === 'productos') return a.productos.some(p => ids.includes(p.id));
  if ((a.excluidos || []).some(p => ids.includes(p.id))) return false;
  if (a.tipo === 'todo') return true;
  const suyas = new Set((it.categorias || []).map(normCategoria));
  return a.categorias.some(c => suyas.has(c));
}

/**
 * Lo que ahorra UNA promo de prenda sobre las unidades libres que entran en su alcance.
 * Unidades ordenadas por precio de mayor a menor (empate: el orden del carrito): los grupos se arman
 * así, y la(s) gratis / con descuento son las últimas de cada grupo ⇒ las más baratas.
 * @param {Promo} p @param {Array<{ i: number, precioC: number }>} u las unidades que entran
 * @param {number} habilitan en «llevando», cuántas unidades del carrito la habilitan
 * @returns {{ ahorroC: number, usadas: number[], descC: Map<number, number> }} `usadas` y `descC` por índice en `u`
 */
function evaluar(p, u, habilitan) {
  const orden = u.map((x, k) => ({ ...x, k })).sort((a, b) => b.precioC - a.precioC || a.k - b.k);
  /** @type {Map<number, number>} */
  const descC = new Map();
  const usadas = [];
  if (p.tipo === 'pct' || p.tipo === 'cantidad') {
    const pct = p.tipo === 'pct' ? Number(p.pct) : pctPorCantidad(p.escalones, orden.length);
    if (pct > 0) for (const x of orden) {
      descC.set(x.k, Math.round(x.precioC * pct / 100));
      usadas.push(x.k);
    }
  } else if (p.tipo === 'llevando' || p.tipo === 'llevando_precio') {
    // Una por cada una que habilita, de la más cara para abajo. A precio fijo: lo que la deja en `precio` (⛔ la sube).
    for (const x of orden.slice(0, Math.max(0, habilitan))) {
      const d = p.tipo === 'llevando' ? Math.round(x.precioC * Number(p.pct) / 100) : Math.max(0, x.precioC - aC(Number(p.precio)));
      if (d <= 0) continue;
      descC.set(x.k, d);
      usadas.push(x.k);
    }
  } else {
    const lleva = p.tipo === 'nxm' ? Number(p.lleva) : 2;
    const paga = p.tipo === 'nxm' ? Number(p.paga) : 1;
    for (let g = 0; g + lleva <= orden.length; g += lleva) {
      const grupo = orden.slice(g, g + lleva);
      grupo.forEach((x, j) => {
        usadas.push(x.k);
        if (j < paga) return;
        descC.set(x.k, p.tipo === 'nxm' ? x.precioC : Math.round(x.precioC * Number(p.pct) / 100));
      });
    }
  }
  let ahorroC = 0;
  for (const v of descC.values()) ahorroC += v;
  return { ahorroC, usadas, descC };
}

/**
 * El % del escalón más alto al que llegan `n` unidades (0 si no llegan al primero).
 * @param {Escalon[] | undefined} escalones @param {number} n
 */
export function pctPorCantidad(escalones, n) {
  let pct = 0;
  for (const e of escalones || []) if (n >= Number(e.desde)) pct = Math.max(pct, Number(e.pct));
  return pct;
}

/** Un renglón con descuento a mano (la cajera): la promo ⛔ lo toca. @param {ItemPromo} it */
const aMano = it => it.rebaja != null || Number(it.descuento || 0) > 0;

/**
 * Aplica las promos vigentes al carrito.
 *
 * Devuelve los `items` listos para `renglones()`: a cada prenda con promo se le pone la `rebaja` en
 * PESOS que le toca (la suma de sus unidades) y `promos` (los nombres, para la pantalla y el ticket).
 * Las prendas de feria, las de descuento a mano y las que ⛔ entran en ninguna salen como vinieron.
 * `venta` es la promo de monto mínimo que corresponde (o null): quien llama la usa como descuento a
 * la venta SÓLO si la cajera ⛔ puso uno a mano.
 *
 * @param {{ items: ItemPromo[], promos: Promo[] | null | undefined, feriaIds: Set<number>, hoy: string }} args
 * `regalos`: cada promo de regalo vigente, con si la compra llega y si ya hay una del ticket de regalo. Al renglón
 * que va de regalo se le suma `regalo: true` (la marca «Regalo» de la pantalla y del ticket).
 * @returns {{ items: Array<ItemPromo & { promos?: string[], regalo?: boolean }>, venta: PromoAplicada | null, aplicadas: PromoAplicada[], regalos: RegaloPromo[] }}
 */
export function aplicarPromos({ items: renglonesCaja, promos, feriaIds, hoy }) {
  exigir(Array.isArray(renglonesCaja), 'Faltan los renglones');
  exigir(feriaIds instanceof Set, 'Faltan los productos en oferta');
  // 🔑 Cada bikini es UNA unidad para las promos (Bruno 22-nov): se evalúan sus partes juntas y lo que descuente se reparte.
  const { ev: items, de } = unidadesParaPromos(renglonesCaja);
  const enFeria = (/** @type {any} */ it) => (it.ids || [Number(it.product_id)]).some((/** @type {number} */ id) => feriaIds.has(id));
  const vigentes = promosVigentes(promos, hoy);
  const deCompra = vigentes.filter(p => p.tipo === 'monto_minimo');
  const deRegalo = vigentes.filter(p => p.tipo === 'regalo');
  let libres = vigentes.filter(p => p.tipo !== 'monto_minimo' && p.tipo !== 'regalo');

  // Las unidades que pueden llevar promo: ni feria ni descuento a mano.
  /** @type {Array<{ i: number, precioC: number }>} */
  let unidades = [];
  items.forEach((it, i) => {
    if (aMano(it) || enFeria(it)) return;
    const precioC = aC(Number(it.precio) || 0);
    if (precioC <= 0) return;
    for (let q = 0; q < (Number(it.cantidad) || 0); q++) unidades.push({ i, precioC });
  });

  /** Cuántas unidades de TODO el carrito habilitan una «llevando» (⛔ las que entran en su alcance). @param {Promo} p */
  const habilitan = p => {
    if ((p.tipo !== 'llevando' && p.tipo !== 'llevando_precio') || !p.requiere) return 0;
    const req = p.requiere;
    return items.reduce((s, it) => (entra(req, it) && !entra(p.alcance, it) ? s + Math.max(0, Number(it.cantidad) || 0) : s), 0);
  };

  const pesosC = items.map(() => 0);
  /** @type {Array<Set<string>>} */
  const nombres = items.map(() => new Set());
  /** @type {PromoAplicada[]} */
  const aplicadas = [];
  /** Las unidades (de `items`) que van de regalo. */
  const deRegaloEv = new Set();
  /** @type {RegaloPromo[]} */
  const regalos = [];
  for (const p of deRegalo) {
    // El monto, a precio de LISTA y sin las prendas que pueden ser el regalo (Bruno 8-dic).
    const baseC = renglonesCaja.reduce((s, it) => (entra(p.alcance, it) ? s : s + aC((Number(it.cantidad) || 0) * (Number(it.precio) || 0))), 0);
    const minC = aC(Number(p.minimo));
    const gana = baseC >= minC;
    let enTicket = false;
    if (gana) {
      // La más cara de las que pueden ser regalo (todas valen lo mismo, pero ⛔ se regala menos de lo que hay).
      let k = -1;
      unidades.forEach((x, j) => { if (entra(p.alcance, items[x.i]) && (k < 0 || x.precioC > unidades[k].precioC)) k = j; });
      if (k >= 0) {
        const { i, precioC } = unidades[k];
        pesosC[i] += precioC;
        nombres[i].add(p.nombre);
        deRegaloEv.add(i);
        aplicadas.push({ id: p.id, nombre: p.nombre, pesos: precioC / 100 });
        unidades = unidades.filter((_, j) => j !== k);
        enTicket = true;
      }
    }
    regalos.push({ id: p.id, nombre: p.nombre, minimo: Number(p.minimo), productos: p.alcance.tipo === 'productos' ? p.alcance.productos : [], gana, falta: gana ? 0 : (minC - baseC) / 100, enTicket });
  }
  for (;;) {
    let mejor = null;
    for (const p of libres) {
      const enAlcance = unidades.map((x, k) => ({ x, k })).filter(({ x }) => entra(p.alcance, items[x.i]));
      const r = evaluar(p, enAlcance.map(({ x }) => x), habilitan(p));
      if (r.ahorroC > 0 && (!mejor || r.ahorroC > mejor.r.ahorroC)) mejor = { p, r, enAlcance };
    }
    if (!mejor) break;
    const { p, r, enAlcance } = mejor;
    const usadas = new Set(r.usadas.map(k => enAlcance[k].k));
    for (const [k, d] of r.descC) {
      const { i } = enAlcance[k].x;
      pesosC[i] += d;
      nombres[i].add(p.nombre);
    }
    aplicadas.push({ id: p.id, nombre: p.nombre, pesos: r.ahorroC / 100 });
    unidades = unidades.filter((_, k) => !usadas.has(k));
    libres = libres.filter(x => x !== p);
  }

  // De vuelta a los renglones de la Caja: lo de una bikini, repartido entre sus partes.
  const pesosR = renglonesCaja.map(() => 0);
  /** @type {Array<Set<string>>} */
  const nombresR = renglonesCaja.map(() => new Set());
  const regaloR = renglonesCaja.map(() => false);
  de.forEach((idx, k) => {
    const partes = idx.length > 1 ? repartirDescuento(pesosC[k], idx.map((i) => renglonesCaja[i])) : [pesosC[k]];
    idx.forEach((i, j) => { pesosR[i] = partes[j]; if (partes[j] > 0) nombres[k].forEach((n) => nombresR[i].add(n)); if (deRegaloEv.has(k)) regaloR[i] = true; });
  });
  const salida = renglonesCaja.map((it, i) => (pesosR[i] > 0 ? { ...it, rebaja: { tipo: /** @type {'pesos'} */ ('pesos'), valor: pesosR[i] / 100 }, promos: [...nombresR[i]], ...(regaloR[i] ? { regalo: true } : {}) } : it));

  // La de compra: sobre lo que queda de las prendas que NO son de feria, la que más descuenta.
  const baseC = renglonesCaja.reduce((s, it, i) => {
    if (feriaIds.has(Number(it.product_id))) return s;
    const brutoC = aC(Number(it.cantidad) * Number(it.precio) * (1 - Number(it.descuento || 0) / 100));
    const manualC = it.rebaja && it.rebaja.tipo === 'pesos' ? aC(Number(it.rebaja.valor)) : it.rebaja && it.rebaja.tipo === 'pct' ? Math.round(brutoC * Number(it.rebaja.valor) / 100) : 0;
    return s + brutoC - manualC - pesosR[i];
  }, 0);
  /** @type {PromoAplicada | null} */
  let venta = null;
  for (const p of deCompra) {
    if (baseC < aC(Number(p.minimo))) continue;
    const pesos = Math.min(Number(p.pesos), baseC / 100);
    if (!venta || pesos > venta.pesos) venta = { id: p.id, nombre: p.nombre, pesos };
  }
  return { items: salida, venta, aplicadas, regalos };
}
