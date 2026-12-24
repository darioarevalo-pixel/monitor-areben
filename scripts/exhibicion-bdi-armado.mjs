#!/usr/bin/env node
/**
 * Carga la pared elegida en Exhibición (BDI): la ficha de cada diseño (color, estilo, colección) y la funda de cada lugar, como cambios
 * PENDIENTES. ⛔ Los manda a Reposición: eso se aprieta en la pantalla. ⛔ Mueve stock.
 *
 *   node scripts/exhibicion-bdi-armado.mjs <pared.json> <disenos.json>              muestra qué cargaría
 *   node scripts/exhibicion-bdi-armado.mjs <pared.json> <disenos.json> --cargar     lo carga por la API (producción)
 *
 * pared.json: [{ lugar, producto, talle }] (`~/Documents/bdi-pared/<fecha>/exhibicion-151.json`).
 * disenos.json: [{ p, color, estilo, nueva, importada }].
 */
import { readFileSync } from 'node:fs'
import { LUGARES } from '../lib/exhibicion-bdi/reglas.core.js'
import { authKv } from './lib/kv-auth.mjs'

const [rutaPared, rutaDisenos] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
if (!rutaPared || !rutaDisenos) { console.error('Uso: node scripts/exhibicion-bdi-armado.mjs <pared.json> <disenos.json> [--cargar]'); process.exit(2) }
const cambios = JSON.parse(readFileSync(rutaPared, 'utf8')).map((x) => ({ lugar: x.lugar, p: Number(x.producto), t: Number(x.talle) }))
const disenos = JSON.parse(readFileSync(rutaDisenos, 'utf8'))
const con = new Set(cambios.map((c) => c.lugar)), fichas = new Set(disenos.map((d) => d.p))
const faltan = LUGARES.filter((l) => !con.has(l)), sinFicha = [...new Set(cambios.map((c) => c.p))].filter((p) => !fichas.has(p))
console.log(`${cambios.length} lugares · ${new Set(cambios.map((c) => c.p)).size} diseños · ${disenos.length} fichas`)
if (faltan.length) console.log(`Sin funda: ${faltan.join(' ')}`)
if (sinFicha.length) console.log(`Sin ficha: ${sinFicha.join(' ')}`)
if (con.size !== cambios.length) { console.error('Hay un lugar repetido.'); process.exit(1) }
if (!process.argv.includes('--cargar')) { console.log('No se cargó nada (falta --cargar).'); process.exit(0) }

const pedir = async (body) => {
  const r = await fetch(process.env.MONITOR_API ?? 'https://monitorareben.vercel.app/api/datos', {
    method: 'POST', headers: { ...authKv(), 'Content-Type': 'application/json' }, body: JSON.stringify({ recurso: 'exhibicion-bdi', ...body }), signal: AbortSignal.timeout(45000),
  })
  const d = await r.json().catch(() => null)
  if (!r.ok || !d?.ok) throw new Error(`${body.accion}: ${r.status} ${d?.error ?? ''}`)
  return d
}
await pedir({ accion: 'disenos', disenos })
const r = await pedir({ accion: 'elegir', cambios })
console.log(`Cargados: ${r.elegidas} lugares pendientes.`)
