import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error — script .mjs sin tipos
import { FUNCIONES } from '../scripts/control-despues-del-deploy.mjs'

describe('control después del deploy', () => {
  it('prueba TODAS las funciones de api/ (los archivos sin «_»): una nueva que no se agrega, no se vigila', () => {
    const enApi = readdirSync(join(__dirname, '..', 'api')).filter((f) => f.endsWith('.js') && !f.startsWith('_')).map((f) => f.replace(/\.js$/, '')).sort()
    expect([...FUNCIONES].sort()).toEqual(enApi)
  })
})
