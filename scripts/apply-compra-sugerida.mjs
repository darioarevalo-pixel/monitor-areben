// Aplica sql/migrate-compra-sugerida.sql y sql/migrate-compra-sugerida-reglas.sql a la base de BDI (la del PRM). Idempotente.
// Uso: node scripts/apply-compra-sugerida.mjs [ruta del .env]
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
const sql = ['', '-reglas'].map((x) => readFileSync(new URL(`../sql/migrate-compra-sugerida${x}.sql`, import.meta.url), 'utf8')).join('\n')
const db = new pg.Client({ connectionString: env.DATABASE_URL_BDI, ssl: { rejectUnauthorized: false } })
const FILA = (respuesta) => `insert into compra_flores_respuesta (id, marca, proveedor, producto_id, producto, respuesta, fecha)
  values ('__s__', 'zattia', 'Sonda', '1', 'Sonda', '${respuesta}', current_date)`
const REGLAS = (reglas) => `insert into compra_flores_reglas (id, marca, proveedor_erp_id, proveedor, reglas) values ('__s__', 'zattia', '1', 'Sonda', '${reglas}')`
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
  const pruebas = [
    ['una respuesta válida entra', await entra(FILA('sin_stock'))],
    ['una respuesta inventada no entra', !(await entra(FILA('otra')))],
    ['el mismo id dos veces no entra', !(await entra(`${FILA('sin_stock')}; ${FILA('sin_stock')}`))],
    ['unas reglas válidas entran', await entra(REGLAS('{}'))],
    ['unas reglas que no son un objeto no entran', !(await entra(REGLAS('[]')))],
  ]
  for (const [que, ok] of pruebas) console.log(ok ? '✓' : '✗', que)
  const { rows } = await db.query('select count(*)::int as n from compra_flores_respuesta')
  console.log(`compra_flores_respuesta: ${rows[0].n} respuestas cargadas`)
  if (pruebas.some(([, ok]) => !ok)) process.exitCode = 1
} catch (e) {
  await db.query('rollback').catch(() => {})
  console.error('No se aplicó:', e.message)
  process.exitCode = 1
} finally {
  await db.end().catch(() => {})
}
