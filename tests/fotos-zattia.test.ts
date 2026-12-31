import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { coloresSinFoto, revisar, tieneBordeVerde } from '../lib/fotos-zattia/core.js'
import { armarAvisoFotos } from '../lib/fotos-zattia/html.core.js'

const img = (n: string, id = 1) => ({ id, src: `https://x/products/${n}-1024-1024.jpg` })
const v = (color: string, stock: number, image_url: string | null = null, created_at = '2026-01-01T00:00:00+0000') => ({ color, sku: color, stock, image_url, created_at })
const cuadro = (borde: number[], centro: number[]) => {
  const w = 240, h = 300, px = new Uint8Array(w * h * 3)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set(x < 6 || x >= w - 6 ? borde : centro, (y * w + x) * 3)
  return tieneBordeVerde(px, w, h, 3)
}
const sassy = { id: 1, name: 'FALDA SASSY', published: true, imagenes: [img('falda-sassy-blanco-1'), img('falda-sassy-negro-1')],
  variantes: [v('BLANCO', 0, img('falda-sassy-blanco-1').src), v('NEGRO', 0, img('falda-sassy-negro-1').src), v('CHOCOLATE', 3, null, '2026-12-30T13:33:43+0000')] }

describe('aviso de fotos de Zattia', () => {
  it('reconoce el borde verde del proveedor y ⛔ una foto común ni una prenda verde', () => {
    expect(cuadro([57, 255, 20], [255, 255, 255])).toBe(true)
    expect(cuadro([230, 230, 230], [57, 255, 20])).toBe(false)
    expect(cuadro([120, 150, 70], [120, 150, 70])).toBe(false)
  })
  it('un color nuevo sin foto en un producto publicado se avisa', () => {
    expect(coloresSinFoto(sassy)).toMatchObject({ alguno: false, colores: [{ color: 'CHOCOLATE', stock: 3 }] })
  })
  it('⛔ avisa el color de la foto principal, aunque Tienda Nube no lo tenga asignado', () => {
    const lexie = { ...sassy, name: 'BLUSA LEXIE', imagenes: [img('blusa-lexie-crema-2'), img('blusa-lexie-negro-2')], variantes: [v('CREMA', 5), v('NEGRO', 3, img('blusa-lexie-negro-2').src)] }
    expect(coloresSinFoto(lexie).colores).toEqual([])
  })
  it('si la principal no dice su color: con dos candidatos «falta alguno», con uno calla', () => {
    const move = (a: number, b: number) => ({ ...sassy, name: 'TOP MOVE', imagenes: [img('top-move-1-2')], variantes: [v('BLANCO', a), v('NEGRO', b)] })
    expect(coloresSinFoto(move(1, 10))).toMatchObject({ alguno: true, colores: [{ color: 'BLANCO' }, { color: 'NEGRO' }] })
    expect(coloresSinFoto(move(0, 7)).colores).toEqual([])
  })
  it('sólo mira lo publicado, y lo recién cargado va primero', () => {
    const verdes = new Set([sassy.imagenes[0].src])
    const ahora = Date.parse('2026-12-31T11:00:00Z')
    expect(revisar([{ ...sassy, published: false }], verdes, ahora)).toEqual({ conVerde: [], sinFoto: [] })
    const m = revisar([sassy], verdes, ahora)
    expect(m.conVerde[0]).toMatchObject({ verdes: 1, total: 2 })
    expect(m.sinFoto[0].nuevo).toBe(true)
    const c = armarAvisoFotos({ ...m, sinMirar: 0, fecha: '31 de diciembre' })
    expect(c.asunto).toBe('Fotos Zattia: 1 publicado con borde verde y 1 producto con colores sin foto')
    expect(c.texto).toContain('Chocolate (3 u.)')
  })
  it('si quedaron fotos sin mirar ⛔ dice que no hay bordes verdes', () => {
    const c = armarAvisoFotos({ conVerde: [], sinFoto: [], sinMirar: 5, fecha: '' })
    expect(c.html).not.toContain('Ningún producto')
    expect(c.texto).toContain('5 fotos')
  })
  it('el reloj apunta a un recurso registrado', () => {
    expect(readFileSync('vercel.json', 'utf8')).toContain('recurso=fotos-zattia&tarea=correo')
    expect(readFileSync('api/datos.js', 'utf8')).toMatch(/'fotos-zattia':\s*fotosZattia/)
  })
})
