// Lo ya escaneado en Logística de los pedidos web que Tienda Nube todavía da por «sin empaquetar».
import { conMotor } from './_motor-pg.js'

/**
 * Lo que cada pedido web YA tiene fuera del estante, por su número: `Map(numero → { 'pid_sid': unidades })`. 🔴 Desde el 9-dic el libro baja al
 * ESCANEAR en Logística, pero Tienda Nube sigue diciendo «sin empaquetar» hasta que se marca listo: sin esto la Reposición lo descontaba dos veces y
 * volvía a pedir lo ya llevado (24-dic-2026: 23 renglones de más en un mes; #7871). La vista es la del motor (`tn_pedido_libro`, negativo = fuera).
 * La usan Reposición y la Caja (el aviso «Reservada · Pedido #N»). 🔴 Sin poder leerla TIRA: qué hacer lo decide quien llama.
 */
export async function fueraDelEstante(quien, store, tienda, numeros) {
  if (!numeros.length) return new Map()
  const r = await conMotor(store, `${quien} › lo ya escaneado`, async (pg) => ({ filas: (await pg.query(`select o.numero::int as numero, l.product_id::text || '_' || l.size_id::text as vid, (-l.neto)::int as fuera
      from tn_orden o join tn_pedido_libro l on l.tienda = o.tienda and l.tn_id = o.tn_id::text
     where o.tienda = $1 and o.numero = any($2::bigint[]) and l.neto < 0`, [tienda, numeros])).rows }))
  if (!r.filas) throw new Error(r.error)
  const out = new Map()
  for (const f of r.filas) out.set(f.numero, { ...out.get(f.numero), [f.vid]: f.fuera })
  return out
}
