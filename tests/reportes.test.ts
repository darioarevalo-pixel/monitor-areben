import { describe, expect, it } from 'vitest'
import { gravedadValida, ordenarReportes, reporteValido } from '@/lib/reportes/core.core.js'

/** «Ayuda / problemas» (Bruno, 12-oct): lo que acepta el servidor. El autor ⛔ viaja en el body. */
describe('reporteValido', () => {
  it('limpia el texto y corta sección y URL; el autor del body se ignora', () => {
    const r = reporteValido({ tipo: 'problema', texto: '  se rompe el ticket  ', seccion: 'caja', url: '/caja', autor: 'otro' })
    expect(r).toEqual({ tipo: 'problema', texto: 'se rompe el ticket', gravedad: null, seccion: 'caja', url: '/caja', fotos: [] })
    expect(reporteValido({ tipo: 'falta', texto: 'x', seccion: 'a'.repeat(200) }).seccion).toHaveLength(80)
  })
  it('🔴 sin tipo válido, sin texto o con texto de más ⇒ error con el motivo', () => {
    expect(() => reporteValido({ tipo: 'otro', texto: 'x' })).toThrow(/problema o una mejora/)
    expect(() => reporteValido({ tipo: 'falta', texto: '   ' })).toThrow(/Contá/)
    expect(() => reporteValido({ tipo: 'falta', texto: 'x'.repeat(4001) })).toThrow(/4000/)
    expect(() => reporteValido(null)).toThrow()
  })
  it('la gravedad: va en un problema, se ignora en una mejora, y una inventada ⇒ error', () => {
    expect(reporteValido({ tipo: 'problema', texto: 'x', gravedad: 'urgente' }).gravedad).toBe('urgente')
    expect(reporteValido({ tipo: 'falta', texto: 'x', gravedad: 'urgente' }).gravedad).toBeNull()
    expect(() => reporteValido({ tipo: 'problema', texto: 'x', gravedad: 'gravisima' })).toThrow(/Gravedad/)
    expect(gravedadValida(null)).toBe(false)
  })
})

describe('las fotos de un reporte (#39bf9fcd)', () => {
  const u = (x: string) => `https://abc123.public.blob.vercel-storage.com/${x}`
  const de = (fotos: unknown) => reporteValido({ tipo: 'falta', texto: 'x', fotos }).fotos
  it('guarda las de la carpeta `reportes/` de nuestro Blob, sin repetir y con tope', () => {
    expect(de([u('reportes/foto-1.jpg'), u('reportes/foto-1.jpg')])).toEqual([u('reportes/foto-1.jpg')])
    expect(de(Array.from({ length: 9 }, (_, i) => u(`reportes/${i}.jpg`)))).toHaveLength(5)
  })
  it('🔴 otra carpeta, otro sitio, un base64 o algo que ⛔ es una lista ⇒ se ignora', () => {
    expect(de([u('fundas/1.jpg'), 'https://otro.com/reportes/1.jpg', 'https://x.com/?a=abc.public.blob.vercel-storage.com/reportes/1.jpg', 'data:image/png;base64,AAAA', 'javascript:alert(1)', 7])).toEqual([])
    expect(de('hola')).toEqual([])
  })
})

describe('ordenarReportes', () => {
  it('abiertos por gravedad y lo más viejo arriba; sin gravedad después; resueltos al final', () => {
    const r = (id: string, dia: number, gravedad: string | null, estado = 'abierto') => ({ id, gravedad, estado, creado_en: `2026-12-${dia}T12:00:00+00:00` })
    const lista = [r('res-viejo', 10, 'urgente', 'resuelto'), r('sin', 11, null), r('media', 12, 'media'), r('urg-nuevo', 20, 'urgente'), r('urg-viejo', 15, 'urgente'), r('imp', 13, 'importante'), r('res-nuevo', 21, null, 'resuelto')]
    expect(ordenarReportes(lista).map((x) => x.id)).toEqual(['urg-viejo', 'urg-nuevo', 'imp', 'media', 'sin', 'res-nuevo', 'res-viejo'])
  })
})
