// Aplica sql/migrate-compras-flores.sql a la base de BDI (la del PRM). Idempotente.
// Uso: node scripts/apply-compras-flores.mjs [ruta del .env]
import { readFileSync } from 'fs'
import pg from 'pg'

const env = Object.fromEntries(
  readFileSync(process.argv[2] || '.env', 'utf8').split('\n').filter((l) => l.includes('=') && !l.trim().startsWith('#')).map((l) => {
    const i = l.indexOf('=')
    return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')]
  }),
)
if (!env.DATABASE_URL_BDI) {
  console.error('Falta DATABASE_URL_BDI en el .env')
  process.exit(1)
}
const sql = readFileSync(new URL('../sql/migrate-compras-flores.sql', import.meta.url), 'utf8')
const db = new pg.Client({ connectionString: env.DATABASE_URL_BDI, ssl: { rejectUnauthorized: false } })

const FILA = (id, extra = {}) => {
  const f = { total: 1000, modo: 'porcentaje', valor: 50, estado: 'pendiente', ...extra }
  return `insert into compra_flores (id, marca, proveedor, fecha, total, pagos, factura_modo, factura_valor, factura_estado)
    values ('${id}', 'zattia', 'Sonda', current_date, ${f.total}, '[]', '${f.modo}', ${f.valor}, '${f.estado}')`
}
/** ¿La base acepta esta escritura? Se prueba y se deshace siempre. */
const entra = async (texto) => {
  await db.query('begin')
  try { await db.query(texto); return true } catch { return false } finally { await db.query('rollback') }
}

try {
  await db.connect()
  await db.query('begin')
  await db.query(sql)
  await db.query('commit')
  // Los candados se ejercen, y también que una compra buena SÍ entre.
  const pruebas = [
    ['una compra válida entra', await entra(FILA('__s__'))],
    ['sin total no entra', !(await entra(FILA('__s__', { total: 0 })))],
    ['un estado inventado no entra', !(await entra(FILA('__s__', { estado: 'otro' })))],
    ['un modo inventado no entra', !(await entra(FILA('__s__', { modo: 'dolares' })))],
    ['el mismo id dos veces no entra', !(await entra(`${FILA('__s__')}; ${FILA('__s__')}`))],
  ]
  for (const [que, ok] of pruebas) console.log(ok ? '✓' : '✗', que)
  const { rows } = await db.query('select count(*)::int as n from compra_flores')
  console.log(`compra_flores: ${rows[0].n} compras cargadas`)
  if (pruebas.some(([, ok]) => !ok)) process.exitCode = 1
} catch (e) {
  await db.query('rollback').catch(() => {})
  console.error('No se aplicó:', e.message)
  process.exitCode = 1
} finally {
  await db.end().catch(() => {})
}
