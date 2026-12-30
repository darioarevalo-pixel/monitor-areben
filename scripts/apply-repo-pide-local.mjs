// Aplica sql/migrate-repo-pide-local.sql a la base de ZATTIA (Reposición › Pedir). Idempotente.
// Uso: node --env-file=<.env con DATABASE_URL_ZATTIA> scripts/apply-repo-pide-local.mjs
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { configPg } from '../lib/pg.core.js'

if (!process.env.DATABASE_URL_ZATTIA) { console.error('Falta DATABASE_URL_ZATTIA.'); process.exit(1) }
const db = new pg.Client({ ...configPg(process.env.DATABASE_URL_ZATTIA), connectionTimeoutMillis: 8000, statement_timeout: 20000 })
const uno = async (s) => (await db.query(s)).rows[0]
await db.connect()
try {
  await db.query('begin')
  // `repo_armado` se usa todo el día: si está tomada, se corta en vez de hacer cola.
  await db.query(`set local lock_timeout = '3s'`)
  await db.query(readFileSync('sql/migrate-repo-pide-local.sql', 'utf8'))
  await db.query('commit')
  console.log(await uno(`select current_user as usuario, (select count(*)::int from repo_pide_local) as pedidos, (select count(*)::int from repo_armado) as armados,
    (select bool_and(has_table_privilege('motor', 'repo_pide_local', p)) from unnest(array['select', 'insert', 'update']) p) as motor_puede,
    (select relrowsecurity from pg_class where oid = 'repo_pide_local'::regclass) as rls,
    (select count(*)::int from information_schema.columns where table_name = 'repo_armado' and column_name = 'insumos') as columna_insumos,
    (select count(*)::int from pg_indexes where tablename = 'repo_pide_local') as indices`))
} catch (e) {
  await db.query('rollback').catch(() => {})
  console.error(`✗ ${e.message}`)
  process.exitCode = 1
} finally {
  await db.end()
}
