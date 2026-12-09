// Importa cada archivo de `api/` como lo hace Vercel al arrancar la función, y falla si alguno no carga.
//
// 🔴 Por qué existe (9-dic-2026): `6f47a49f` importó `receptorDeFicha` en `api/_erp.js`, que ya tenía una función
// propia con ese nombre. Un identificador declarado dos veces hace que el módulo NO CARGUE, y como `api/datos.js`
// importa todo, `/api/datos` dio 500 de 18:24 a 18:39 (ERP, Caja y todo lo que pide datos). El CI pasó en VERDE:
//   - typecheck: `tsconfig.json` excluye `api/`;
//   - lint: `no-redeclare` no está prendido para los `.js` de `api/`;
//   - tests: vitest reescribe los `import` a `__vi_import_0__.x`, así que el choque de nombres desaparece en el test;
//   - build: `next build` no compila las funciones de `api/`.
// Este paso hace lo único que ninguno hacía: cargar el módulo con Node, igual que en producción. Tarda ~1 s y
// también frena un `import { x }` de algo que el otro archivo no exporta.
//
// Corre SIN claves ni red (así corre en el CI): un archivo de `api/` que al importarse necesite una variable de
// entorno o la red está mal hecho —tiene que leerla adentro de la función— y este paso lo marca.

import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = join(process.cwd(), 'api')
const archivos = readdirSync(dir).filter((f) => f.endsWith('.js')).sort()
const malos = []

for (const f of archivos) {
  try {
    await import(pathToFileURL(join(dir, f)).href)
  } catch (e) {
    malos.push(f)
    const msg = e instanceof Error ? e.message : String(e)
    console.log(`::error file=api/${f}::api/${f} no carga: ${msg}`)
  }
}

if (malos.length) {
  console.log(`\n${malos.length} de ${archivos.length} archivos de api/ no cargan. En producción, la función que los importa da 500 entera.`)
  process.exit(1)
}
console.log(`Los ${archivos.length} archivos de api/ cargan.`)
// Algún módulo puede dejar un timer o un cliente abierto al importarse: sin esto el paso podría no terminar.
process.exit(0)
