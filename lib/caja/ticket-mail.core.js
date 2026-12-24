/**
 * El ticket por mail: cuando una venta de la Caja queda en GN y la clienta dejó su mail, se le pide
 * al mailer (`areben-mailer`, `POST /api/externo/ticket`) que la dé de alta en la base de Zattia
 * (`source: "pos"`) y le mande el comprobante (automation `TICKET`). F4 del plan del 3-oct-2026.
 *
 * Lo usa `enviarVenta` (`lib/caja/enviar.core.js`) apenas la venta queda `en_gn` —desde la pantalla
 * o desde el respaldo de la cola— y el respaldo reintenta los que fallaron.
 *
 * 🔑 ⛔ CALCULA: el ticket sale de lo que GUARDÓ la venta (`renglones`, `pagos`, `subtotal`,
 * `total`), los mismos números que viajaron a GN y que imprimió la térmica.
 *
 * 🔑 El mailer deduplica por `ventaId` ⇒ mandarlo dos veces es seguro (un solo comprobante).
 *
 * `caja_venta.ticket_mail` dice cómo quedó: `null` = todavía ⛔ se pidió · `encolado` · `ya estaba`
 * · `sin automation` (el mailer dio de alta el mail pero el mail del ticket está apagado) ·
 * `error: …` (se reintenta). ⛔ Lanza nunca: un mail que no sale ⛔ puede frenar una venta.
 *
 * 🔴 La llave va en el header `x-ticket-key`, ⛔ en la URL, y ⛔ se guarda en ningún texto de error.
 */
import { sinSecretos } from './gn.core.js';
import { VARIANTE_UNICA } from '../precios/core.core.js';
import { marcaDeVentaErp } from './corte-caja.core.js';

/**
 * El talle como va en un ticket. «Variante Única» (lo que GN le pone a un producto sin talles, p.ej.
 * los accesorios) ⛔ es un talle: escrito al lado del nombre se lee como un dato más. Lo usan el
 * ticket por mail y el impreso (`lib/caja/ticket.ts`).
 * @param {string | null | undefined} talle
 */
export function talleVisible(talle) {
  const t = typeof talle === 'string' ? talle.trim() : '';
  return t && t.toLowerCase() !== VARIANTE_UNICA.toLowerCase() ? t : null;
}

/** Cuánto se espera al mailer: la función de Vercel tiene 30 s y GN ya gastó parte. */
export const ESPERA_MAILER_MS = 8000;

/**
 * El ticket de Stunned por mail está APAGADO (Bruno, 26-oct): la marca no tiene remitente verificado en el
 * mailer, y mandarlo por la cuenta de Zattia metería al comprador en SU base de contactos. ⛔ No se manda
 * nada. Con remitente propio: `true` y crear la automation `TICKET` de la cuenta `stunned`.
 */
export const TICKET_DE_STUNNED_ACTIVO = false

/**
 * La marca del ticket (la automation `TICKET` de ESA marca en el mailer). Por la LÍNEA de la venta, ⛔ por el destino: desde su
 * corte (`erp_corte`) BDI y Zattia también van al ERP y siguen mandando SU ticket; Stunned es marca aparte aunque se cobre en la
 * Caja de Zattia. Lo que va a GN = la marca de la Caja.
 * @param {any} venta @returns {string}
 */
export function marcaDelTicket(venta) {
  return venta.destino === 'erp' ? marcaDeVentaErp(venta) : String(venta.store)
}

/**
 * El cuerpo para el mailer, a partir de la fila de `caja_venta`. Las filas viejas (antes de F4) ⛔
 * guardaban el nombre de la prenda ni el de la cuenta: salen como «Producto» y «Cuenta N».
 *
 * @param {any} venta la fila de `caja_venta`, ya `en_gn` y con `email`
 * @param {{ reglas: any, politica: string | null }} cfg la `caja_config` de la marca
 */
export function ticketParaMail(venta, { reglas, politica }) {
  const cuentas = (reglas && reglas.cuentas) || {};
  const pagos = (venta.pagos || []).map((p) => ({
    // Desde el 4-oct `nombre` es la forma de pago («Tarjeta de crédito»): la cuenta de GN es interna.
    cuenta: p.nombre || (cuentas[p.cuenta] && cuentas[p.cuenta].nombre) || `Cuenta ${p.cuenta}`,
    // La parte de este pago del descuento a mano a la VENTA (0 en las ventas de antes).
    rebaja: Number(p.rebaja) || 0,
    porcentaje: p.porcentaje,
    descuento: p.descuento,
    redondeo: p.redondeo,
    monto: p.monto,
  }));
  const enEfectivo = (venta.pagos || []).filter((p) => cuentas[p.cuenta] && cuentas[p.cuenta].efectivo).reduce((s, p) => s + p.monto, 0);
  const vuelto = venta.paga_con != null && enEfectivo > 0 ? Math.max(0, Math.round((venta.paga_con - enEfectivo) * 100) / 100) : null;
  // V4: la marca de la venta es la de la Caja que la cobró (la automation `TICKET` de ESA marca en el mailer).
  if (!venta.store) throw new Error('La venta no dice de qué marca es.');
  return {
    marca: marcaDelTicket(venta),
    email: venta.email,
    ticket: {
      ventaId: venta.id,
      numero: venta.gn_number ?? venta.erp_numero ?? null,
      fecha: venta.en_gn_en || venta.creada_en,
      renglones: (venta.renglones || []).map((r) => ({
        nombre: r.nombre || 'Producto',
        talle: talleVisible(r.talle),
        cantidad: r.cantidad,
        precio: r.precio,
        importe: r.importe,
        foto: r.foto || null,
      })),
      subtotal: venta.subtotal,
      pagos,
      total: venta.total,
      pagaCon: vuelto == null ? null : venta.paga_con,
      vuelto,
      politica: politica || null,
    },
  };
}

/** Lo que queda escrito en `ticket_mail` según lo que contestó el mailer. */
export function estadoDeRespuesta(status, body) {
  if (status === 200 && body && typeof body === 'object') {
    if (body.encolado) return 'encolado';
    if (body.motivo === 'ya estaba encolado') return 'ya estaba';
    return 'sin automation';
  }
  const detalle = body && typeof body === 'object' && body.error ? `: ${body.error}` : '';
  return sinSecretos(`error: el mailer contestó ${status}${detalle}`);
}

/** El pedido al mailer, el mismo para el envío solo y el que hace una persona (`reenvio`: el id de ese toque). */
async function pedirTicket(venta, { sb, fetch, url, key }, reenvio) {
  const cfg = await sb.from('caja_config').select('reglas, politica_cambio').eq('store', venta.store).maybeSingle();
  const cuerpo = ticketParaMail(venta, { reglas: cfg && cfg.data ? cfg.data.reglas : null, politica: cfg && cfg.data ? cfg.data.politica_cambio : null });
  const r = await fetch(`${url.replace(/\/+$/, '')}/api/externo/ticket`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-ticket-key': key },
    body: JSON.stringify(reenvio ? { ...cuerpo, reenvio } : cuerpo),
    signal: AbortSignal.timeout(ESPERA_MAILER_MS),
  });
  const t = await r.text();
  let body = null;
  try { body = JSON.parse(t); } catch { /* 401 = texto plano */ }
  return { status: r.status, body };
}

/**
 * Pide el ticket y anota el resultado en la fila. ⛔ Lanza. Sin `url` o sin `key` ⛔ hace nada y deja
 * `ticket_mail` en null (el respaldo lo pide cuando estén cargadas).
 *
 * @param {any} venta la fila de `caja_venta` recién `en_gn` o `en_erp` (Stunned, 26-oct)
 * @param {{ sb: any, fetch: typeof fetch, url?: string, key?: string }} dep
 * @returns {Promise<string | null>} lo que quedó en `ticket_mail`
 */
export async function mandarTicket(venta, { sb, fetch, url, key }) {
  if (!venta || !venta.email || !['en_gn', 'en_erp'].includes(venta.estado) || !url || !key) return null;
  let estado;
  try {
    if (marcaDelTicket(venta) === 'stunned' && !TICKET_DE_STUNNED_ACTIVO) {
      // Ni se pide al mailer ni queda en null/error: así `caja-reintentar` no lo vuelve a intentar.
      const apagado = 'apagado: Stunned sin remitente'
      try { await sb.from('caja_venta').update({ ticket_mail: apagado }).eq('id', venta.id) } catch { /* la venta ya está en el ERP: esto ⛔ la frena */ }
      return apagado
    }
    const r = await pedirTicket(venta, { sb, fetch, url, key }, null);
    estado = estadoDeRespuesta(r.status, r.body);
  } catch (e) {
    estado = sinSecretos(`error: no se pudo hablar con el mailer (${e && e.message})`);
  }
  try {
    await sb.from('caja_venta').update({ ticket_mail: estado }).eq('id', venta.id);
  } catch { /* la venta ya está en GN: esto ⛔ la frena */ }
  return estado;
}

const MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A qué mail salió el ticket de la venta, o null si ⛔ salió. @param {{ email?: string | null, ticket_mail?: string | null }} venta */
export function ticketEnviadoA(venta) {
  return venta.email && ['encolado', 'ya estaba'].includes(String(venta.ticket_mail)) ? venta.email : null;
}

/** ¿A esta venta se le puede enviar el ticket? Ya llegó, y su marca tiene el mail prendido (Stunned ⛔). @param {any} venta */
export function sePuedeEnviarTicket(venta) {
  if (!['en_gn', 'en_erp'].includes(venta.estado)) return false;
  try {
    return TICKET_DE_STUNNED_ACTIVO || marcaDelTicket(venta) !== 'stunned';
  } catch {
    return false; /* una fila que ⛔ dice de qué marca es ⛔ tiene con qué remitente salir */
  }
}

/**
 * ✉️ «Enviar» o «Reenviar» el ticket de una venta ya cobrada (Bruno 24-dic, reporte #ded54b58), desde Ventas de la Caja y desde la
 * ficha de Areben Gestión. A diferencia de `mandarTicket`, hay una persona esperando: contesta el error, ⛔ lo anota.
 * `reenvio`: el uuid de ESE toque; el mailer deduplica por él, así que el doble clic es un solo mail.
 * 🔑 La venta se queda con el mail nuevo SÓLO si el ticket salió. Un mailer sin `reenvio` ⛔ lo devuelve y contesta «ya estaba»:
 * eso ⛔ es un envío.
 * @param {any} venta la fila de `caja_venta` @param {{ email: unknown, reenvio: unknown }} pedido
 * @param {{ sb: any, fetch: typeof fetch, url?: string, key?: string }} dep
 * @returns {Promise<{ ok: true, email: string, ticket_mail: string } | { ok: false, status: number, error: string }>}
 */
export async function enviarTicketA(venta, { email, reenvio }, { sb, fetch, url, key }) {
  const no = (status, error) => ({ ok: false, status, error });
  const para = String(email ?? '').trim().toLowerCase(), toque = String(reenvio ?? '').toLowerCase();
  if (!MAIL.test(para) || para.length > 200) return no(400, 'El mail no es válido.');
  if (!UUID.test(toque)) return no(400, 'Envío inválido.');
  if (!sePuedeEnviarTicket(venta) || !url || !key) return no(409, 'Todavía no disponible.');
  let r;
  try {
    r = await pedirTicket({ ...venta, email: para }, { sb, fetch, url, key }, toque);
  } catch (e) {
    console.error('[caja] ticket por mail:', sinSecretos(String(e && e.message)));
    return no(502, 'No se pudo enviar: volvé a intentar.');
  }
  const b = r.body && typeof r.body === 'object' ? r.body : {};
  if (r.status !== 200) {
    console.error('[caja] ticket por mail:', sinSecretos(`el mailer contestó ${r.status}: ${b.error || ''}`));
    return no(502, 'No se pudo enviar: volvé a intentar.');
  }
  if (b.motivo === 'rebotado' || b.motivo === 'spam') return no(409, 'Ese mail no recibe.');
  if (b.reenvio !== toque || !b.runId) return no(409, 'Todavía no disponible.');
  const up = await sb.from('caja_venta').update({ email: para, ticket_mail: 'encolado' }).eq('id', venta.id);
  if (up && up.error) console.error('[caja] ticket enviado sin anotar:', up.error.message);
  return { ok: true, email: para, ticket_mail: 'encolado' };
}
