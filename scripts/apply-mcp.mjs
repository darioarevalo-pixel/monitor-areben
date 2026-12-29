// Crea las tablas del MCP en la base de BDI (sólo ahí). Idempotente. Uso: node scripts/apply-mcp.mjs
import { readFileSync } from 'fs'
import { conBdi } from './lib/pg-bdi.mjs'

await conBdi(async (db) => {
  await db.query('begin')
  try {
    await db.query(readFileSync('sql/migrate-mcp.sql', 'utf8'))
    await db.query('commit')
  } catch (e) {
    await db.query('rollback')
    throw e
  }
  const { rows } = await db.query("select relname, relrowsecurity from pg_class where relname in ('mcp_clave','mcp_borrador','mcp_registro') and relkind = 'r' order by 1")
  for (const r of rows) console.log(`${r.relrowsecurity ? '✓' : '✗ SIN RLS'} ${r.relname}`)
  if (rows.length !== 3 || rows.some((r) => !r.relrowsecurity)) process.exitCode = 1
})
