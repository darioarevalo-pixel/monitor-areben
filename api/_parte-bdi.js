// El parte de BDI para Darío (10-dic-2026): venta mayorista del día (o del finde) y cómo vienen los
// últimos ingresos contra el ritmo de referencia. El armado es `lib/parte-bdi/core.js`.
//
//   GET ?recurso=parte-bdi&tarea=correo   (el reloj de `vercel.json`, lunes a sábado 8:00 AR = 11:00 UTC)
//       &simulacro=1  → devuelve asunto y texto, ⛔ manda
//       &hoy=AAAA-MM-DD → arma el de otro día
//
// ⛔ Archivo `_`: NO es una ruta, entra por `api/datos.js`. Sin sesión: lo llama el cron de Vercel y se
// defiende con `CRON_SECRET`, igual que el correo diario de la Agenda. ⛔ SÓLO LEE (pg del motor de BDI);
// lo único que escribe es el mail, por Mailer, a `MAIL_PARTE_BDI_A` (casillas @arebensrl.com, por coma).
import { conMotor } from './_motor-pg.js'
import { pedirAvisoInterno } from '../lib/mailer/aviso.core.js'
import { armarParteBdi, periodoDelParte, semanaAntes, tramosDelMes } from '../lib/parte-bdi/core.js'
import { diaArgentino } from '../lib/envios/portal.core.js'
import { sumarDias } from '../lib/fechas/dia.core.js'
import { indiceDeFotos, fotoDe } from '../lib/parte/fotos.core.js'

/**
 * Las fotos de los diseños, de la tienda (el mismo catálogo público que usa el parte de la mañana).
 * Si la tienda ⛔ contesta, el mail sale igual: cada foto cae a un cuadrado con la inicial.
 */
async function fotosPara(nombres) {
  try {
    const r = await fetch('https://bdi-catalogo.vercel.app/api/tiendanube-audit?store=bdi', { signal: AbortSignal.timeout(8000) })
    const j = await r.json()
    const idx = indiceDeFotos(Array.isArray(j?.products) ? j.products : [])
    const out = {}
    for (const n of nombres) {
      const u = fotoDe({ name: n }, idx, 64)
      if (u) out[String(n).toUpperCase().trim()] = u
    }
    return out
  } catch {
    return {}
  }
}

const TZ = 'America/Argentina/Buenos_Aires'
/** Hasta cuántos días atrás entra una compra en «Últimos ingresos». */
const DIAS_COMPRAS = 120
/** Hasta cuántos días atrás entran las importaciones de antes del libro de stock. */
const DIAS_VIEJAS = 150
/** Desde cuándo hay libro de stock (antes, las compras se leen de las órdenes). */
const INICIO_LIBRO = '2026-10-13T03:00:00Z'
/** Desde cuántas unidades una compra se muestra aunque ya esté casi vendida. */
const GRANDE = 1000
const esFechaIso = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s)
const ultimos10 = (t) => { const d = String(t || '').replace(/\D/g, ''); return d.length >= 8 ? d.slice(-10) : null }

/** Venta mayorista que cuenta: confirmada, ⛔ de prueba. Misma vara para todas las consultas. */
const VENTA_MAY = `v.marca = 'bdi' and v.canal = 'mayorista' and v.tipo = 'venta' and v.estado = 'confirmada' and coalesce(v.prueba, false) = false`

export { fotosPara }

export async function leerDatos(pg, hoy) {
  const periodo = periodoDelParte(hoy)
  const ant = semanaAntes(periodo)
  const { mesPasado } = tramosDelMes(periodo.hasta)
  const desdeTodo = [ant.desde, mesPasado.desde].sort()[0]
  const desdeUtc = `${periodo.desde}T03:00:00Z`
  const hastaUtc = `${sumarDias(periodo.hasta, 1)}T03:00:00Z`
  const problemas = []

  // 1. La venta mayorista por día, desde el principio del mes pasado (alcanza para todas las comparaciones).
  const diarias = (await pg.query(`
    select to_char((v.ocurrida_en at time zone '${TZ}')::date, 'YYYY-MM-DD') as dia,
           sum(v.total)::float as plata, count(*)::int as pedidos,
           coalesce(sum((select sum(l.cantidad) from venta_linea l where l.venta_id = v.id)), 0)::int as fundas
      from venta v
     where ${VENTA_MAY} and v.ocurrida_en >= $1 and v.ocurrida_en < $2
     group by 1`, [`${desdeTodo}T03:00:00Z`, hastaUtc])).rows

  // 2. Quién compró en el período, y cuándo había comprado antes (por teléfono: hay clientes genéricos).
  let clientes = []
  try {
    const delPeriodo = (await pg.query(`
      select v.id, v.total::float as plata, coalesce(pm.contacto->>'nombre', c.nombre) as nombre,
             coalesce(pm.contacto->>'telefono', c.whatsapp) as tel,
             (select coalesce(sum(l.cantidad), 0) from venta_linea l where l.venta_id = v.id)::int as fundas
        from venta v
        left join cliente c on c.id = v.cliente_id
        left join pedido_mayorista pm on pm.venta_id = v.id
       where ${VENTA_MAY} and v.ocurrida_en >= $1 and v.ocurrida_en < $2`, [desdeUtc, hastaUtc])).rows
    const historia = (await pg.query(`
      select max(v.ocurrida_en) as ultima, coalesce(pm.contacto->>'telefono', c.whatsapp) as tel
        from venta v
        left join cliente c on c.id = v.cliente_id
        left join pedido_mayorista pm on pm.venta_id = v.id
       where ${VENTA_MAY} and v.ocurrida_en < $1
       group by 2`, [desdeUtc])).rows
    const ultimaPorTel = new Map()
    for (const h of historia) {
      const k = ultimos10(h.tel)
      if (!k) continue
      const t = new Date(h.ultima).getTime()
      if (!ultimaPorTel.has(k) || ultimaPorTel.get(k) < t) ultimaPorTel.set(k, t)
    }
    // Un cliente con dos pedidos en el período va en un renglón.
    const porCliente = new Map()
    for (const r of delPeriodo) {
      const k = ultimos10(r.tel) || `n:${String(r.nombre || '').toLowerCase()}`
      const x = porCliente.get(k) || { nombre: r.nombre || 'Sin nombre', plata: 0, fundas: 0, tel: ultimos10(r.tel) }
      x.plata += r.plata
      x.fundas += r.fundas
      porCliente.set(k, x)
    }
    const inicio = new Date(desdeUtc).getTime()
    clientes = [...porCliente.values()].map((x) => {
      const ult = x.tel ? ultimaPorTel.get(x.tel) : undefined
      return {
        nombre: x.nombre, plata: x.plata, fundas: x.fundas,
        primera: Boolean(x.tel) && ult === undefined,
        diasSinComprar: ult === undefined ? null : Math.floor((inicio - ult) / 86400000),
      }
    }).sort((a, b) => b.plata - a.plata)
  } catch (e) {
    problemas.push(`clientes (${e.message})`)
  }

  // 3. Los diseños más pedidos en el período.
  let disenos = []
  try {
    disenos = (await pg.query(`
      select p.nombre, sum(l.cantidad)::int as fundas
        from venta v join venta_linea l on l.venta_id = v.id join producto p on p.id = l.product_id
       where ${VENTA_MAY} and v.ocurrida_en >= $1 and v.ocurrida_en < $2
       group by 1 order by 2 desc limit 5`, [desdeUtc, hastaUtc])).rows
  } catch (e) {
    problemas.push(`diseños (${e.message})`)
  }

  // 4. Las compras recibidas en los últimos DIAS_COMPRAS días, diseño por diseño, sobre el libro de stock.
  //    Vendido = ventas − anulaciones − cambios de TODOS los canales desde que entró.
  let compras = []
  try {
    const filas = (await pg.query(`
      with ing as (
        select grupo, product_id, min(ocurrido_en) as t0, sum(cantidad)::int as u
          from stock_movimiento where tipo = 'ingreso' and linea = 'bdi' and ocurrido_en >= now() - ($1 || ' days')::interval
         group by 1, 2)
      select i.grupo, i.product_id, i.t0, i.u, p.nombre, cv.costo::float as costo,
             coalesce(-sum(s.cantidad) filter (where s.ocurrido_en >= i.t0 and s.tipo in ('venta','anulacion','cambio_sale','cambio_entra')), 0)::int as vendido,
             coalesce(-sum(s.cantidad) filter (where s.ocurrido_en >= greatest(i.t0, now() - interval '7 days') and s.tipo in ('venta','anulacion','cambio_sale','cambio_entra')), 0)::int as ult7,
             coalesce(-sum(s.cantidad) filter (where s.ocurrido_en >= $2 and s.ocurrido_en < $3 and s.tipo in ('venta','anulacion','cambio_sale','cambio_entra')), 0)::int as en_periodo,
             coalesce(sum(s.cantidad) filter (where s.deposito <> 'exhibicion'), 0)::int as queda
        from ing i
        join stock_movimiento s on s.product_id = i.product_id
        join producto p on p.id = i.product_id
        left join costo_vigente cv on cv.product_id = i.product_id and cv.marca = 'bdi'
       group by 1, 2, 3, 4, 5, 6`, [String(DIAS_COMPRAS), desdeUtc, hastaUtc])).rows
    const porGrupo = new Map()
    for (const f of filas) {
      const g = porGrupo.get(f.grupo) || { t0: f.t0, disenos: [] }
      if (f.t0 < g.t0) g.t0 = f.t0
      g.disenos.push({ nombre: f.nombre, entro: f.u, vendido: f.vendido, queda: f.queda, ult7: f.ult7, enPeriodo: f.en_periodo, costo: f.costo || 0 })
      porGrupo.set(f.grupo, g)
    }
    const diasDesde = (fecha) => Math.max(0, Math.round((new Date(`${hoy}T03:00:00Z`).getTime() - new Date(`${fecha}T03:00:00Z`).getTime()) / 86400000))
    compras = [...porGrupo.values()].map((g) => {
      const fecha = diaArgentino(new Date(g.t0).getTime())
      return { fecha, dias: diasDesde(fecha), disenos: g.disenos }
    })

    // 4b. Las IMPORTACIONES de antes del libro de stock (empieza el 13-oct-2026): Darío, 10-dic, «agregame las
    //     importaciones viejas». Salen de las órdenes recibidas (proveedor CHINA) y lo vendido de las ventas, que
    //     sí tienen historia. Las órdenes del mismo día van juntas (agosto fueron cuatro: 0143/0145/0146/0147).
    const viejas = (await pg.query(`
      with oc as (
        select oc_id, coalesce(fecha_ingreso, confirmada_at) as t0, coalesce(fecha_ingreso, (confirmada_at at time zone 'America/Argentina/Buenos_Aires')::date) as dia from recepcion_oc
         where store = 'bdi' and proveedor_nombre = 'CHINA' and unidades_contadas > 0
           and coalesce(fecha_ingreso, confirmada_at) >= now() - ($1 || ' days')::interval
           and coalesce(fecha_ingreso, confirmada_at) < $4),
      ing as (
        select oc.dia, rl.producto_id::bigint as product_id, min(oc.t0) as t0, sum(rl.cantidad_contada)::int as u
          from oc join recepcion_linea rl on rl.oc_ref = 'bdi:' || oc.oc_id and rl.producto_id is not null
         group by 1, 2),
      v as (
        select i.dia, i.product_id,
               coalesce(sum(l.cantidad) filter (where v.ocurrida_en >= i.t0), 0)::int as vendido,
               coalesce(sum(l.cantidad) filter (where v.ocurrida_en >= now() - interval '7 days'), 0)::int as ult7,
               coalesce(sum(l.cantidad) filter (where v.ocurrida_en >= $2 and v.ocurrida_en < $3), 0)::int as en_periodo
          from ing i
          join venta_linea l on l.product_id = i.product_id
          join venta v on v.id = l.venta_id and v.tipo = 'venta' and v.estado = 'confirmada' and coalesce(v.prueba, false) = false
         where v.ocurrida_en >= i.t0
         group by 1, 2)
      select to_char(i.dia, 'YYYY-MM-DD') as dia, i.t0, i.product_id, i.u, p.nombre, cv.costo::float as costo,
             coalesce(v.vendido, 0) as vendido, coalesce(v.ult7, 0) as ult7, coalesce(v.en_periodo, 0) as en_periodo,
             coalesce((select sum(s.cantidad) from stock_movimiento s where s.product_id = i.product_id and s.deposito <> 'exhibicion'), 0)::int as queda
        from ing i join producto p on p.id = i.product_id
        left join v on v.dia = i.dia and v.product_id = i.product_id
        left join costo_vigente cv on cv.product_id = i.product_id and cv.marca = 'bdi'`,
    [String(DIAS_VIEJAS), desdeUtc, hastaUtc, INICIO_LIBRO])).rows
    const porDia = new Map()
    for (const f of viejas) {
      const k = String(f.dia)
      const g = porDia.get(k) || { t0: f.t0, disenos: [] }
      // Si se repuso después, lo vendido puede pasar lo que entró: se topea para que el % ⛔ pase de 100.
      g.disenos.push({ nombre: f.nombre, entro: f.u, vendido: Math.min(f.vendido, f.u), queda: f.queda, ult7: f.ult7, enPeriodo: f.en_periodo, costo: f.costo || 0 })
      porDia.set(k, g)
    }
    // La fecha es la del día de la orden tal cual (`dia`), ⛔ pasada por huso: ya es un día, no un instante.
    for (const [fecha, g] of porDia) compras.push({ fecha, dias: diasDesde(fecha), disenos: g.disenos })

    compras = compras
      // Una compra chica ya vendida casi entera (o de muestras) ⛔ ocupa lugar en el mail; las importaciones
      // grandes (1.000 u. o más) se muestran igual, como vara para las nuevas.
      .filter((c) => {
        const entro = c.disenos.reduce((s, x) => s + x.entro, 0)
        const queda = c.disenos.reduce((s, x) => s + Math.max(0, x.queda), 0)
        return entro >= 50 && (entro >= GRANDE || queda / entro > 0.1)
      })
  } catch (e) {
    problemas.push(`ingresos (${e.message})`)
  }

  return { hoy, periodo, diarias, clientes, disenos, compras, problemas }
}

export default async function handler(req, res) {
  const q = req.query || {}
  if (req.method !== 'GET' || String(q.tarea || '') !== 'correo') {
    return res.status(400).json({ error: 'Sólo GET con tarea=correo (lo llama el reloj).' })
  }
  const esperado = process.env.CRON_SECRET || ''
  if (!esperado) return res.status(503).json({ error: 'El parte no está configurado (CRON_SECRET).' })
  if (String(req.headers.authorization || '') !== `Bearer ${esperado}`) return res.status(401).json({ error: 'no autorizado' })

  const hoy = esFechaIso(String(q.hoy || '')) ? String(q.hoy) : diaArgentino(Date.now())
  try {
    const datos = await conMotor('bdi', 'El parte de BDI', (pg) => leerDatos(pg, hoy))
    if (datos && datos.status) return res.status(datos.status).json({ error: datos.error })
    const nombres = new Set([...datos.disenos.map((x) => x.nombre), ...datos.compras.flatMap((c) => c.disenos.map((x) => x.nombre))])
    const c = armarParteBdi({ ...datos, fotos: await fotosPara([...nombres]) })
    if (String(q.simulacro || '') === '1') return res.status(200).json({ ok: true, simulacro: true, asunto: c.asunto, texto: c.texto })

    const para = String(process.env.MAIL_PARTE_BDI_A || 'darioarevalo@arebensrl.com').split(',').map((x) => x.trim()).filter(Boolean)
    const r = await pedirAvisoInterno({ url: process.env.MAILER_URL, key: process.env.MAILER_TICKET_KEY, fetch }, { para, asunto: c.asunto, html: c.html, texto: c.texto })
    if (!r.ok && !r.configurado) return res.status(503).json({ error: 'Falta la conexión con Mailer (MAILER_URL / MAILER_TICKET_KEY) en Vercel.' })
    if (!r.ok) return res.status(502).json({ error: r.motivo })
    return res.status(200).json({ ok: true, asunto: c.asunto, enviados: r.enviados, fallas: r.fallas })
  } catch (e) {
    return res.status(500).json({ error: e instanceof Error ? e.message : String(e) })
  }
}
