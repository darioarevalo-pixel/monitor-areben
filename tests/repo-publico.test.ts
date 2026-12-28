import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { respaldoPrivado } from '../scripts/lib/respaldo-privado.mjs'

/** 🔴 Este repo es PÚBLICO: un artefacto lo baja cualquiera con cuenta de GitHub (28-dic-2026). */
describe('lo que una corrida deja a la vista', () => {
  it('ningún workflow sube artefactos', () => {
    const suben = readdirSync('.github/workflows').filter((f) => /uses:\s*actions\/upload-artifact/.test(readFileSync(`.github/workflows/${f}`, 'utf8')))
    expect(suben).toEqual([])
  })
})

describe('el respaldo de la purga', () => {
  const cliente = (error: { message: string } | null) => {
    const upload = vi.fn(async () => ({ error }))
    return { upload, sb: { storage: { from: () => ({ upload }) } } }
  }
  it('guarda cada tanda en su archivo, sin pisar la anterior', async () => {
    const { sb, upload } = cliente(null)
    const r = respaldoPrivado(sb, 'bdi', 'c1')
    await r('ventas', [{ id: 1 }, { id: 2 }])
    await r('venta_detalles', [{ id: 3 }])
    expect(upload.mock.calls.map((c: unknown[]) => c[0])).toEqual(['bdi/c1/0001-ventas.jsonl', 'bdi/c1/0002-venta_detalles.jsonl'])
    expect((upload.mock.calls as unknown[][])[0][1]).toBe('{"tabla":"ventas","fila":{"id":1}}\n{"tabla":"ventas","fila":{"id":2}}\n')
  })
  it('si no pudo guardar, tira: la purga no borra', async () => {
    await expect(respaldoPrivado(cliente({ message: 'caído' }).sb, 'bdi')('ventas', [{ id: 1 }])).rejects.toThrow('caído')
  })
})
