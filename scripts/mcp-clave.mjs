// Las claves del MCP: una por persona. La clave ⛔ se imprime: queda en el portapapeles, para pegarla en Bitwarden.
//
//   node scripts/mcp-clave.mjs crear --persona "Nombre" --permisos stock:ver=bdi+zattia+stunned,fotos:crear=zattia --vence 2027-03-31 --por "Quién la crea"
//   node scripts/mcp-clave.mjs cambiar --id 3 --permisos … --vence …      (la misma clave; se escriben TODOS los permisos que quedan)
//   node scripts/mcp-clave.mjs baja --id 3                                            (deja de andar en el momento)
//   node scripts/mcp-clave.mjs lista
//   node scripts/mcp-clave.mjs registro [--persona "Nombre"]                          (lo último que hizo cada uno)
import { spawnSync } from 'child_process'
import { conBdi } from './lib/pg-bdi.mjs'
import { generarClave, permisosDeTexto, validarAlta } from '../lib/mcp/claves.core.js'

const [verbo] = process.argv.slice(2)
const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined }
const alta = () => validarAlta({ persona: arg('persona'), permisos: permisosDeTexto(arg('permisos')), vence: arg('vence') })
const id = () => { if (!/^\d+$/.test(arg('id') || '')) throw new Error('Falta --id'); return arg('id') }
const una = ({ rows }) => { if (!rows.length) throw new Error('No hay una clave activa con ese id'); console.table(rows) }

const VERBOS = {
  async crear(db) {
    const a = alta(), por = arg('por')
    if (!por) throw new Error('Falta --por (quién la crea)')
    const g = generarClave()
    // Primero al portapapeles: si falla, ⛔ queda una clave dada de alta que nadie tiene.
    if (spawnSync('pbcopy', { input: g.clave }).status !== 0) throw new Error('No se pudo copiar al portapapeles: no se creó nada')
    una(await db.query('insert into mcp_clave (persona, prefijo, hash, permisos, vence_en, creada_por) values ($1,$2,$3,$4,$5,$6) returning id, persona, prefijo, permisos::text, vence_en',
      [a.persona, g.prefijo, g.hash, a.permisos, a.vence_en, por]))
    console.log('La clave está en el portapapeles: pegala ahora en Bitwarden. No se puede volver a ver.')
  },
  async cambiar(db) {
    const n = id()
    const { rows: [r] } = await db.query('select persona from mcp_clave where id = $1', [n])
    if (!r) throw new Error('No hay una clave con ese id')
    const a = validarAlta({ persona: r.persona, permisos: permisosDeTexto(arg('permisos')), vence: arg('vence') })
    una(await db.query('update mcp_clave set permisos = $2, vence_en = $3 where id = $1 and revocada_en is null returning id, persona, permisos::text, vence_en', [n, a.permisos, a.vence_en]))
  },
  async baja(db) { una(await db.query('update mcp_clave set revocada_en = now() where id = $1 and revocada_en is null returning id, persona, revocada_en', [id()])) },
  async lista(db) { console.table((await db.query('select id, persona, prefijo, permisos::text, vence_en, revocada_en, ultimo_uso_en from mcp_clave order by id')).rows) },
  async registro(db) {
    console.table((await db.query('select en, persona, herramienta, marca, ok, resultado, ms from mcp_registro where $1::text is null or persona = $1 order by en desc limit 50', [arg('persona') ?? null])).rows)
  },
}
if (!Object.hasOwn(VERBOS, verbo ?? '')) { console.error(`Usá: ${Object.keys(VERBOS).join(' | ')}`); process.exit(1) }
await conBdi(VERBOS[verbo]).catch((e) => { console.error(e.message); process.exit(1) })
