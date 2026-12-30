// Reposición — lo que hay que volver a leer del libro para ⛔ pedir dos veces lo mismo (Lorena, 30-dic-2026). ⛔ Archivo `_`: NO es una ruta.
// Las cuentas, puras, en `lib/reposicion/al-dia.core.js`.
import { llevadoDePedidos, numeroCB, pedidoAlDia } from '../lib/reposicion/al-dia.core.js'

const partes = (vid) => vid.split('_').map(Number)
const DIAS = 45

/**
 * Lo que los pedidos sin preparar YA tienen en el Local, con la `deuda` que el Local arrastraba justo antes de esa transferencia.
 * 🔴 Sin esto, un Local en negativo por algo viejo se comía lo transferido: seguía en negativo y el pedido se volvía a pedir (#7939, 30-dic:
 * el corpiño Tayra estaba en −2, se llevó 1 y quedó en −1). Un ajuste posterior de esa variante ya corrigió el libro ⇒ deuda 0.
 */
export async function llevadoAntes({ sb, conMotor }, linea, numeros) {
  if (!numeros.length) return []
  const desde = new Date(Date.now() - DIAS * 864e5).toISOString()
  const { data, error } = await sb.from('repo_armado').select('pedido, transfer').eq('linea', linea).eq('sentido', 'llevar').gte('creado_en', desde)
    .in('estado', ['transferido', 'en_curso']).order('creado_en', { ascending: true }).limit(300)
  if (error) throw new Error(error.message)
  const llevado = llevadoDePedidos(data || [], numeros)
  if (!llevado.length) return []
  const r = await conMotor('zattia', 'Reposición › lo ya llevado', async (pg) => ({ filas: (await pg.query(`
    with x as (select * from unnest($2::bigint[], $3::bigint[], $4::int[]) as t(pid, sid, erp)),
    m as (select x.*, min(s.id) as mov from x join stock_movimiento s on s.linea = $1 and s.deposito = 'local' and s.tipo = 'transferencia' and s.cantidad > 0
            and s.product_id = x.pid and s.size_id = x.sid and s.detalle->>'transferencia' = x.erp::text group by 1, 2, 3)
    select m.pid::text || '_' || m.sid::text as vid, m.erp, coalesce(sum(s.cantidad) filter (where s.id < m.mov), 0)::int as antes,
           coalesce(bool_or(s.tipo = 'ajuste' and s.id > m.mov), false) as ajustado
      from m join stock_movimiento s on s.deposito = 'local' and s.product_id = m.pid and s.size_id = m.sid group by m.pid, m.sid, m.erp`,
  [linea, llevado.map((l) => partes(l.vid)[0]), llevado.map((l) => partes(l.vid)[1]), llevado.map((l) => l.erp)])).rows }))
  if (!r.filas) throw new Error(r.error)
  const antes = new Map(r.filas.map((f) => [`${f.vid}|${f.erp}`, f.ajustado ? 0 : Math.max(0, -f.antes)]))
  return llevado.map(({ erp, ...l }) => ({ ...l, deuda: antes.get(`${l.vid}|${erp}`) ?? 0 }))
}

/** Una lista «Para preparar» de Zattia o Stunned, con lo de AHORA. 🔴 Sin poder leerlo queda como se envió: ⛔ frena la preparación. */
export async function listaAlDia({ conMotor }, armado) {
  if (armado.sentido !== 'llevar' || armado.store !== 'zattia' || !armado.pedido?.length) return { armado, menos: 0 }
  const desde = armado.enviado?.en ?? armado.creado_en
  const nros = [...new Set(armado.pedido.flatMap((l) => l.nros || []))]
  const pedidos = nros.filter((n) => typeof n === 'number'), cambios = nros.map(numeroCB).filter(Boolean)
  const vids = armado.pedido.filter((l) => !l.exhib).map((l) => partes(l.vid))
  try {
    const r = await conMotor('zattia', 'Reposición › la lista al día', async (pg) => {
      const salio = pedidos.length ? (await pg.query(`select (s.detalle->'tn'->>'numero')::int as numero, s.product_id::text || '_' || s.size_id::text as vid, (-sum(s.cantidad))::int as n
          from stock_movimiento s where s.grupo like 'tn:' || $1 || ':%' and s.ocurrido_en > $2 and (s.detalle->'tn'->>'numero')::int = any($3::int[]) group by 1, 2 having sum(s.cantidad) < 0`, [armado.linea, desde, pedidos])).rows : []
      const cancelados = pedidos.length ? (await pg.query('select numero::int as numero from tn_orden where tienda = $1 and numero = any($2::bigint[]) and cancelada_en is not null', [armado.linea, pedidos])).rows : []
      const cb = cambios.length ? (await pg.query("select numero::int as numero from cambio_envio where marca = $1 and numero = any($2::int[]) and estado <> 'en_curso'", [armado.linea, cambios])).rows : []
      const dep = (await pg.query(`select x.pid::text || '_' || x.sid::text as vid, coalesce(sum(s.cantidad), 0)::int as n from unnest($1::bigint[], $2::bigint[]) as x(pid, sid)
          left join stock_movimiento s on s.deposito = 'deposito' and s.product_id = x.pid and s.size_id = x.sid group by 1`, [vids.map((v) => v[0]), vids.map((v) => v[1])])).rows
      return { salio, cancelados, cb, dep }
    })
    if (!r.dep) throw new Error(r.error)
    const salieron = {}
    for (const f of r.salio) (salieron[f.numero] ||= {})[f.vid] = f.n
    const deCambio = new Set(r.cb.map((x) => x.numero))
    const cerrados = [...r.cancelados.map((x) => x.numero), ...nros.filter((n) => deCambio.has(numeroCB(n)))]
    const d = pedidoAlDia(armado.pedido, { salieron, cerrados, deposito: Object.fromEntries(r.dep.map((x) => [x.vid, x.n])) })
    return { armado: { ...armado, pedido: d.pedido }, menos: d.menos }
  } catch (e) {
    console.error(`[repo-armado] la lista al día: ${e?.message ?? e}`)
    return { armado, menos: 0 }
  }
}
