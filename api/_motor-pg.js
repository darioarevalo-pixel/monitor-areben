// La conexión pg a la base del MOTOR de una marca (donde viven el libro de stock, los ajustes y los PINs). La usan el armado
// de la reposición (`_repo-armado.js`, el PIN) y las alertas (`_alertas.js`, el cierre por ajuste). Sin la variable: 409, dicho.
import { configPg } from '../lib/pg.core.js'

export const PG_DE_MARCA = { bdi: 'DATABASE_URL_BDI', zattia: 'DATABASE_URL_ZATTIA' }

export async function conMotor(marca, que, fn) {
  const conexion = process.env[PG_DE_MARCA[marca]]
  if (!conexion) {
    console.error(`[motor] ${que}: falta ${PG_DE_MARCA[marca]} en este servidor`)
    return { status: 409, error: 'Todavía no disponible.' }
  }
  const { default: pg } = await import('pg')
  const db = new pg.Client({ ...configPg(conexion), connectionTimeoutMillis: 5000, statement_timeout: 15000 })
  try {
    await db.connect()
    return await fn(db)
  } finally {
    await db.end().catch(() => {})
  }
}
