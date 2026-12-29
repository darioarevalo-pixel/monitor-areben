// La conexión a la base de BDI para los scripts del MCP (lee DATABASE_URL_BDI del .env de la carpeta).
import { readFileSync } from 'fs'
import pg from 'pg'

export async function conBdi(fn) {
  const linea = readFileSync('.env', 'utf8').split('\n').find((l) => l.startsWith('DATABASE_URL_BDI='))
  if (!linea) throw new Error('Falta DATABASE_URL_BDI en .env')
  const raw = linea.slice(linea.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')
  // La contraseña puede tener caracteres sin escapar: se parte por el último @.
  const resto = raw.slice(raw.indexOf('://') + 3)
  const at = resto.lastIndexOf('@')
  const [cred, donde] = [resto.slice(0, at), resto.slice(at + 1)]
  const [host, port] = donde.slice(0, donde.indexOf('/')).split(':')
  const db = new pg.Client({
    user: cred.slice(0, cred.indexOf(':')), password: cred.slice(cred.indexOf(':') + 1), host, port: Number(port) || 5432,
    database: donde.slice(donde.indexOf('/') + 1).split('?')[0], ssl: { rejectUnauthorized: false },
  })
  await db.connect()
  try {
    return await fn(db)
  } finally {
    await db.end().catch(() => {})
  }
}
