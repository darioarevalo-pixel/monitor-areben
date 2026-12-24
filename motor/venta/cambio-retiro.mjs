/**
 * RETIRA EN EL LOCAL, el lado de la CAJA (sql/132, Bruno 22-dic-2026): `registrarCambio` con `cambio_retiro_id` abre la solicitud (CB-n), exige que
 * vuelva lo pedido y la CIERRA con el cambio. Pedirla, cancelarla y marcar que llegó: `cambio-envio.mjs`.
 *
 * 🔑 Lo que se lleva ⛔ tiene que ser lo solicitado («se podria llevar eso que pidio o sino otra cosa»): la reserva se suelta igual, y lo que quedó
 * en el local lo propone Devolución. Lo que DEVUELVE sí: «tiene que verificarse que sea el correcto».
 * Vive aparte y sin importar el motor de Tienda Nube: lo carga cada venta de la Caja.
 */
const q = async (db, sql, p = []) => (db.q ? db.q(sql, p) : (await db.query(sql, p)).rows)
const falla = (codigo, mensaje, campo) => ({ ok: false, error: campo ? { codigo, mensaje, campo } : { codigo, mensaje } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const RETIRA = 'retira'

/** La solicitud de esta venta, bloqueada hasta el commit y lista para cerrarse, o por qué ⛔. La venta ya está bloqueada (`leerParaCambiar`). */
export async function retiroParaCerrar(db, { id, venta, devueltas }) {
  if (!UUID.test(String(id ?? ''))) return falla('ENTRADA_INVALIDA', 'Falta el cambio', 'cambio_retiro_id')
  if (!venta) return falla('ENTRADA_INVALIDA', 'El cambio que se retira va con su venta', 'venta_original_id')
  const [c] = await q(db, `select id::text, venta_id::text, estado, camino, prueba, (to_jsonb(c)->>'numero')::int as numero, to_jsonb(c)->>'en_local_en' as en_local_en from cambio_envio c where id = $1 for update`, [id])
  if (!c || c.camino !== RETIRA || c.venta_id !== venta.id) return falla('NO_ENCONTRADA', 'Ese cambio no es de esta venta')
  if (c.estado !== 'en_curso') return falla(c.estado === 'cerrado' ? 'CERRADO' : 'CANCELADO', `El CB-${c.numero} ${c.estado === 'cerrado' ? 'ya se retiró' : 'está cancelado'}`)
  if (!c.en_local_en) return falla('NO_LLEGO', `El CB-${c.numero} todavía no está en el local`)
  const pide = await q(db, `select venta_linea_id::text as id, nombre, cantidad from cambio_envio_linea where cambio_id = $1 and lado = 'sale'`, [c.id])
  const cuenta = (l, id, n) => l.reduce((m, x) => m.set(String(id(x)).toLowerCase(), (m.get(String(id(x)).toLowerCase()) ?? 0) + Number(n(x))), new Map())
  const pedidas = cuenta(pide, (x) => x.id, (x) => x.cantidad), vuelven = cuenta(devueltas ?? [], (x) => x?.linea_id, (x) => x?.cantidad)
  if (pedidas.size !== vuelven.size || [...pedidas].some(([k, n]) => vuelven.get(k) !== n)) return falla('NO_COINCIDE', `No coincide: devuelve ${pide.map((x) => x.nombre).join(', ')}`, 'devueltas')
  // Otro talle que el del ticket (`volvio`) ⛔ es lo solicitado.
  if ((devueltas ?? []).some((d) => d?.volvio != null)) return falla('NO_COINCIDE', `No coincide: devuelve ${pide.map((x) => x.nombre).join(', ')}`, 'devueltas')
  return { ok: true, id: c.id, numero: c.numero, prueba: c.prueba }
}

/**
 * La clienta trajo OTRA cosa y se sigue como cambio común (Bruno 24-dic): la solicitud se cancela ADENTRO de la transacción de ese cambio
 * (`cancela_retiro_id`). Si el cambio ⛔ entra, el rollback la deja en curso y reservando. ⛔ tiene plata que soltar: la cobra la Caja.
 * Ya cancelada (desde la ficha) es lo que se quería: sigue. La venta ya está bloqueada (`leerParaCambiar`).
 */
export async function cancelarRetiro(db, { id, venta, usuario }) {
  if (!UUID.test(String(id ?? ''))) return falla('ENTRADA_INVALIDA', 'Falta el cambio', 'cancela_retiro_id')
  if (!venta) return falla('ENTRADA_INVALIDA', 'El cambio que se retira va con su venta', 'venta_original_id')
  const quien = String(usuario ?? '').trim()
  if (!quien) return falla('ENTRADA_INVALIDA', 'Falta quién lo cancela', 'usuario')
  const [c] = await q(db, `select id::text, venta_id::text, estado, camino, (to_jsonb(c)->>'numero')::int as numero from cambio_envio c where id = $1 for update`, [id])
  if (!c || c.camino !== RETIRA || c.venta_id !== venta.id) return falla('NO_ENCONTRADA', 'Ese cambio no es de esta venta')
  if (c.estado === 'cerrado') return falla('CERRADO', `El CB-${c.numero} ya se retiró`)
  if (c.estado === 'en_curso') await q(db, `update cambio_envio set estado = 'cancelado', cancelado_por = $2, cancelado_en = now(), actualizado_en = now() where id = $1`, [c.id, quien])
  return { ok: true, id: c.id, numero: c.numero }
}

/** Retirada: suelta la reserva y queda con el cambio de la Caja y lo que se llevó de verdad. Adentro de la transacción del cambio. */
export async function cerrarRetiro(db, retiro, { venta, lineas, usuario }) {
  const nuevas = lineas.filter((l) => Number(l.cantidad) > 0)
  const nombres = await q(db, `select va.product_id::text, va.size_id::text, p.nombre, va.talle from variante va join producto p on p.empresa_id = va.empresa_id and p.id = va.product_id
    where va.empresa_id = $1 and (va.product_id, va.size_id) in (select * from unnest($2::bigint[], $3::bigint[]))`, [venta.empresa_id, nuevas.map((l) => l.product_id), nuevas.map((l) => l.size_id)])
  const entra = nuevas.map((l) => {
    const n = nombres.find((x) => x.product_id === String(l.product_id) && x.size_id === String(l.size_id))
    return { product_id: String(l.product_id), size_id: String(l.size_id), nombre: [n?.nombre ?? 'Producto', n?.talle].filter(Boolean).join(' · '), cantidad: Number(l.cantidad), precio: Math.round((Number(l.importe) / Number(l.cantidad)) * 100) / 100 }
  })
  await q(db, `update cambio_envio set estado = 'cerrado', cerrado_en = now(), venta_cambio_id = $2, actualizado_en = now() where id = $1`, [retiro.id, venta.id])
  await q(db, `insert into cambio_envio_pago (cambio_id, que, detalle, ref, usuario, prueba) values ($1, 'retirado', $2::jsonb, 'retirado', $3, $4)`,
    [retiro.id, JSON.stringify({ venta: Number(venta.numero), entra }), usuario, retiro.prueba])
}
