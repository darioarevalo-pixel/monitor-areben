/**
 * EL CUPÓN DE UNA FALLA LO CREA RESORTY (Bruno 21-dic-2026, Tablero 2557 parte 6d). Lo usa `responderFalla` como `io.crearCupon`.
 *
 *   POST https://resorty.arebensrl.com/api/falla/cupon   Authorization: Bearer <RESORTY_FALLA_TOKEN>   { cuenta, fallaId, monto }
 *
 * Resorty lo crea en Tienda Nube: monto fijo, un uso, vence al año, ⛔ cubre el envío; idempotente por falla (`areben-popups/lib/cupon-falla.ts`).
 * Contesta `{ ok, codigo, vence }`, o `{ ok: false, mensaje }`: 409 = ya hay un cupón de OTRO monto para esa falla (`repetido_otro`).
 * ⛔ tira: un error es `{ ok: false }`.
 */
const RESORTY = 'https://resorty.arebensrl.com'

export function cuponResorty(env = process.env, { fetch: f = globalThis.fetch } = {}) {
  return async ({ falla_id, marca, monto }) => {
    const token = String(env.RESORTY_FALLA_TOKEN || '').trim()
    if (!token) return { ok: false, mensaje: 'Falta RESORTY_FALLA_TOKEN' }
    try {
      const r = await f(`${env.RESORTY_URL || RESORTY}/api/falla/cupon`, {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ cuenta: marca, fallaId: falla_id, monto: Number(monto) }), signal: AbortSignal.timeout(15000),
      })
      const j = await r.json().catch(() => null)
      if (r.status === 200 && j?.ok && j.codigo) return { ok: true, codigo: String(j.codigo), vence: j.vence ?? null }
      if (r.status === 409) return { ok: false, repetido_otro: true, mensaje: String(j?.error || 'Ya hay otro cupón para esta falla.') }
      return { ok: false, mensaje: `Resorty ${r.status}${j?.error ? `: ${j.error}` : ''}` }
    } catch (e) {
      return { ok: false, mensaje: String(e?.message ?? e) }
    }
  }
}
