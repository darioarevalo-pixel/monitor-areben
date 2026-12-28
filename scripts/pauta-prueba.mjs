/**
 * LA SEMANA DE PRUEBA de la pauta automática (Bruno, 28-dic-2026: «1 si, 2 si, 3 si»).
 *
 * Cada mañana anota qué HARÍA la regla con cada conjunto. 🔴 ⛔ Toca Meta: este script ⛔ tiene el token
 * ni importa nada que escriba. ⛔ Escribe en la base tampoco: una fila en `meta_ads_decision` se leería
 * como una decisión de Bruno y frenaría el objeto. Deja un JSON por día en el bucket PRIVADO
 * `pauta-prueba` de Storage, que al final se compara contra lo que decidió él.
 *
 * 🔴 Este repo es PÚBLICO: sus registros y artefactos los ve cualquiera. ⛔ Imprimir acá nombres de
 * avisos, presupuestos ni costos; en Actions sale sólo cuántos conjuntos miró.
 *
 *   node scripts/pauta-prueba.mjs                 anota el día
 *   node scripts/pauta-prueba.mjs --ver a.json    no anota: imprime y guarda en un archivo (en la Mac)
 */
import { createClient } from '@supabase/supabase-js'
import { readFileSync, writeFileSync } from 'fs'
import pg from 'pg'
import { leerSnapshot } from '../lib/meta-ads/leer-snapshot.core.js'
import { calcularRentabilidad, normalizar } from '../lib/meta-ads/rentabilidad.core.js'
import { armarJuez, diasDeAlmanaque, esBikini, ICONO, restarDias, seJuzga, TECHO_BIKINIS, TECHO_ZATTIA, VARA_SEGUIDOR, verPct } from '../lib/meta-ads/regla-pauta.core.js'

try {
  for (const l of readFileSync('.env', 'utf8').split('\n')) {
    const i = l.indexOf('=')
    if (i > 0 && !l.trim().startsWith('#')) process.env[l.slice(0, i).trim()] ??= l.slice(i + 1).trim().replace(/^['"]|['"]$/g, '')
  }
} catch { /* en Actions vienen del entorno */ }

const n = (x) => Number(x || 0), M = (x) => '$' + Math.round(n(x)).toLocaleString('es-AR')
// 🔴 El día es el de Argentina: en Actions el reloj es UTC y a la noche ya es mañana.
const HOY = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })
const AYER = restarDias(HOY, 1), DESDE = restarDias(HOY, diasDeAlmanaque(AYER, 10))
const i = process.argv.indexOf('--ver'), VER = i > 0 ? process.argv[i + 1] || 'pauta-prueba.json' : null
if (VER && process.env.GITHUB_ACTIONS) { console.error('🔴 --ver no se usa en Actions: el registro es público'); process.exit(1) }
const cortar = (m) => { console.error(`🔴 ${m}`); process.exit(1) }

const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } })
const cols = 'fecha,objeto_id,campaign_id,nombre,linea,objetivo,spend,compras,seguidores,estado,estado_efectivo,estado_real,diario_crudo,frecuencia,capturado_at'
const [conj, camp, dec, fic] = await Promise.all([
  leerSnapshot(sb, { cols, desde: DESDE, nivel: 'conjunto' }), leerSnapshot(sb, { cols, desde: DESDE, nivel: 'campania' }),
  sb.from('meta_ads_decision').select('objeto_id,fecha,accion,vence,estado').gte('fecha', restarDias(HOY, 60)).limit(1000),
  sb.from('meta_ads_rentabilidad').select('linea,supuestos'),
])
for (const r of [conj, camp, dec, fic]) if (r.error) cortar(`no se pudo leer la base: ${r.error.message || r.error}`)
if (dec.data.length === 1000) cortar('las decisiones llegaron al límite de 1.000 filas: faltan leer')
// Sin la foto de HOY no se sabe el presupuesto ni qué está prendido, y ayer puede estar a medio cerrar.
const foto = conj.filas.filter((x) => x.fecha === HOY).reduce((a, x) => (x.capturado_at > a ? x.capturado_at : a), '')
if (!foto) cortar(`no hay foto de Meta del ${HOY}: no se anota nada`)

// ── El techo de BDI: la ficha con el ticket SIN envío de los últimos 30 días cerrados ──
// Sale del espejo `tn_orden`. Medido el 28-dic-2026: 345 pedidos y $7.209, igual que Tienda Nube directo.
const ficha = Object.fromEntries(fic.data.map((f) => [f.linea, normalizar(f.supuestos)]))
let bdi = null, bdiFalla = null
const cli = new pg.Client({ connectionString: process.env.DATABASE_URL_BDI, ssl: { rejectUnauthorized: false } })
try {
  await cli.connect()
  const { rows: [t] } = await cli.query(`select count(*)::int n, sum(total)::float total, sum(envio)::float envio,
      (select extract(epoch from now() - max(leida_en)) / 3600 from tn_orden where tienda = 'bdi')::float horas
    from tn_orden where tienda = 'bdi' and payment_status = 'paid' and cancelada_en is null
      and (creada_en at time zone 'America/Argentina/Buenos_Aires')::date between $1 and $2`, [restarDias(HOY, 30), AYER])
  if (!(t.horas < 24)) throw new Error(`el espejo de órdenes no se actualiza hace ${Math.round(t.horas)} h`)
  if (t.n < 20) throw new Error(`sólo ${t.n} pedidos en 30 días`)
  const base = calcularRentabilidad(ficha.bdi)
  bdi = calcularRentabilidad({ ...ficha.bdi, unidades: Math.max(1, (t.total - t.envio) / t.n / base.unidad.bruto) })
} catch (e) { bdiFalla = String(e.message).slice(0, 120) } finally { await cli.end().catch(() => {}) }
const techoStunned = calcularRentabilidad(ficha.stunned).costoMax

const juzgar = armarJuez({
  conjuntos: conj.filas, campanias: camp.filas, decisiones: dec.data, hoy: HOY,
  vara: (li, nom, traf) => (traf ? VARA_SEGUIDOR[li] ?? null : li === 'bdi' ? bdi?.costoMax ?? calcularRentabilidad(ficha.bdi).costoMax
    : li === 'stunned' ? techoStunned : esBikini(li, nom) ? TECHO_BIKINIS : TECHO_ZATTIA),
  equilibrio: (li, nom) => (li === 'bdi' ? bdi?.contribPedido ?? null : li === 'zattia' ? (esBikini(li, nom) ? TECHO_BIKINIS : TECHO_ZATTIA) * 2 : null),
  sinMedir: (li, traf) => (li === 'bdi' && !traf && bdiFalla ? `no se pudo medir el techo de BDI: ${bdiFalla}` : null),
})
const juicios = [...new Set(conj.filas.map((x) => x.objeto_id))].map((id) => juzgar(id))
  .filter((o) => o && !o.apagado && o.v['7d'].s >= 3000)

const orden = ['APAGAR', 'BAJAR', 'SUBIR', 'ESPERAR', 'NO TOCAR']
const filas = juicios.map((o) => ({
  id: o.id, nombre: o.n, linea: o.li, trafico: o.trafico, accion: o.ver?.accion ?? 'SIN VARA', segunCortes: o.ver?.segunCortes ?? null,
  // JSON no guarda Infinity: «gastó y no trajo nada» va como texto.
  ventanas: o.ver ? Object.fromEntries(['7d', '3d', 'ayer'].map((k, j) => [k, verPct(o.ver.p[j])])) : null,
  presupuesto: o.pres, nuevo: o.ver?.nuevo ?? null, deja: o.ver?.deja ?? null, nota: o.ver?.nota ?? '',
})).sort((a, b) => orden.indexOf(a.accion) - orden.indexOf(b.accion) || a.linea.localeCompare(b.linea))
const dia = JSON.stringify({ fecha: HOY, corrida: new Date().toISOString(), foto, ayerSeJuzga: seJuzga(AYER),
  techos: { bdi: bdi?.costoMax ?? null, bdiFalla, zattia: TECHO_ZATTIA, bikinis: TECHO_BIKINIS, stunned: techoStunned }, filas }, null, 1)

const lineas = [`# Pauta, prueba del ${HOY} (no se tocó nada en Meta)`, '', `Techo de BDI: ${bdi ? M(bdi.costoMax) : `sin medir (${bdiFalla})`} · foto ${foto}`, '',
  '| Qué haría | Marca | Conjunto | 7d · 3d · ayer | Presupuesto | Nota |', '|---|---|---|---|---|---|',
  ...filas.map((f) => `| ${ICONO[f.accion] ?? f.accion} | ${f.linea} | ${f.nombre.replaceAll('|', '/')} | ${f.ventanas ? Object.values(f.ventanas).join(' · ') : '—'} | ${M(f.presupuesto)}${f.nuevo ? ` → ${M(f.nuevo)}` : ''} | ${f.nota} |`)]
if (VER) { writeFileSync(VER, dia); console.log(lineas.join('\n')) } else {
  // Una corrida, un archivo: si un día corre dos veces, al comparar vale la primera.
  const { error } = await sb.storage.from('pauta-prueba').upload(`${HOY}/${Date.now()}.json`, dia, { contentType: 'application/json' })
  if (error) cortar(`no se pudo guardar lo anotado: ${error.message}`)
  console.log(`Anotado el ${HOY}: ${filas.length} conjuntos mirados. No se tocó nada en Meta.`)
}
if (bdiFalla) process.exitCode = 1
