import { describe, it, expect, vi, afterEach } from 'vitest'
import { geocodificarEnEscalera } from '@/api/_georef.js'
import { direccionDeGoogle, urlDeGoogle } from '@/lib/envios/google.core.js'
import { puntoDeGeoref } from '@/lib/envios/direccion.core.js'

/**
 * **Google como respaldo de Georef** (7-dic-2026, Georef en 521 desde las 10:33).
 *
 * Bruno: Google, y **sólo cuando Georef falla**. 🔴 Google SUGIERE donde Georef RESTRINGE: si no
 * encuentra la calle en Funes, contesta la homónima de Rosario con cara de resultado bueno. Estos
 * tests son los «se niega en vez de inventar».
 */

const ROSARIO = { direccion: 'Garay Bis 47', localidad: 'Rosario', provincia: 'Santa Fe', max: 1 }

function respuesta(o: {
  locality?: string | null
  provincia?: string
  numero?: string | null
  calle?: string
  tipo?: string
  types?: string[]
  partial?: boolean
}) {
  const comps: { long_name: string; types: string[] }[] = []
  if (o.numero !== null) comps.push({ long_name: o.numero ?? '47', types: ['street_number'] })
  comps.push({ long_name: o.calle ?? 'Garay Bis', types: ['route'] })
  if (o.locality !== null) comps.push({ long_name: o.locality ?? 'Rosario', types: ['locality', 'political'] })
  comps.push({ long_name: o.provincia ?? 'Santa Fe', types: ['administrative_area_level_1', 'political'] })
  return {
    status: 'OK',
    results: [
      {
        address_components: comps,
        geometry: { location: { lat: -32.97, lng: -60.66 }, location_type: o.tipo ?? 'ROOFTOP' },
        types: o.types ?? ['street_address'],
        ...(o.partial ? { partial_match: true } : {}),
      },
    ],
  }
}

describe('direccionDeGoogle', () => {
  it('con calle, altura, localidad y provincia iguales: punto preciso en forma de Georef', () => {
    const d = direccionDeGoogle(ROSARIO, respuesta({}))
    const p = puntoDeGeoref(d)
    expect(p?.preciso).toBe(true)
    expect(p?.altura).toBe(47)
    expect(p?.encontrado).toBe('GARAY BIS 47, Rosario, Santa Fe')
  })

  it('🔴 pedida en Funes y contestada en Rosario (la homónima): nada', () => {
    const d = direccionDeGoogle({ ...ROSARIO, localidad: 'Funes' }, respuesta({ locality: 'Rosario' }))
    expect(d).toBeNull()
  })

  it('🔴 sin localidad en la respuesta (fuera de CABA): nada', () => {
    expect(direccionDeGoogle(ROSARIO, respuesta({ locality: null }))).toBeNull()
  })

  it('🔴 otra provincia: nada', () => {
    expect(direccionDeGoogle(ROSARIO, respuesta({ provincia: 'Córdoba' }))).toBeNull()
  })

  it('🔴 partial_match: nada', () => {
    expect(direccionDeGoogle(ROSARIO, respuesta({ partial: true }))).toBeNull()
  })

  it('🔴 otra calle con la misma palabra de pila: «Martin 500» → MARTÍN GÜEMES 500 (medido 7-dic): nada', () => {
    const pedido = { ...ROSARIO, direccion: 'Martin 500', localidad: 'Roldán' }
    expect(direccionDeGoogle(pedido, respuesta({ numero: '500', calle: 'Martín Güemes', locality: 'Roldán' }))).toBeNull()
  })

  it('el apellido alcanza: «Rodriguez 1062» → MARTÍN RODRÍGUEZ 1062', () => {
    const pedido = { ...ROSARIO, direccion: 'Rodriguez 1062' }
    expect(puntoDeGeoref(direccionDeGoogle(pedido, respuesta({ numero: '1062', calle: 'Martín Rodríguez' })))?.preciso).toBe(true)
  })

  it('🔴 otra altura: la calle sí, la altura no (sin precio)', () => {
    const p = puntoDeGeoref(direccionDeGoogle(ROSARIO, respuesta({ numero: '49' })))
    expect(p?.altura).toBeNull()
    expect(p?.preciso).toBe(false)
  })

  it('🔴 el centro de la calle (GEOMETRIC_CENTER) no es una puerta: sin precio', () => {
    const p = puntoDeGeoref(direccionDeGoogle(ROSARIO, respuesta({ tipo: 'GEOMETRIC_CENTER' })))
    expect(p?.preciso).toBe(false)
  })

  it('🔴 sólo el CP, «(2000)», no tiene calle: nada', () => {
    const d = direccionDeGoogle(
      { ...ROSARIO, direccion: '(2000)' },
      { status: 'OK', results: [{ address_components: [{ long_name: 'Rosario', types: ['locality'] }, { long_name: 'Santa Fe', types: ['administrative_area_level_1'] }], geometry: { location: { lat: -32.9, lng: -60.6 }, location_type: 'APPROXIMATE' }, types: ['postal_code'] }] },
    )
    expect(d).toBeNull()
  })

  it('la esquina vale sólo si Google contestó un cruce', () => {
    const pedido = { ...ROSARIO, direccion: 'Rioja y Corrientes' }
    expect(direccionDeGoogle(pedido, respuesta({ numero: null, types: ['route'] }))).toBeNull()
    const p = puntoDeGeoref(direccionDeGoogle(pedido, respuesta({ numero: null, types: ['intersection'], tipo: 'GEOMETRIC_CENTER' })))
    expect(p?.esquina).toBe(true)
    expect(p?.preciso).toBe(true)
  })

  it('en CABA la provincia ya es la ciudad: no exige locality', () => {
    const pedido = { direccion: 'Avellaneda 3252', localidad: 'CABA', provincia: 'Ciudad Autónoma de Buenos Aires' }
    const d = direccionDeGoogle(pedido, respuesta({ numero: '3252', calle: 'Avenida Avellaneda', locality: null, provincia: 'Ciudad Autónoma de Buenos Aires' }))
    expect(puntoDeGeoref(d)?.preciso).toBe(true)
  })

  it('ZERO_RESULTS es «no la encontré»; un error de servicio TIRA', () => {
    expect(direccionDeGoogle(ROSARIO, { status: 'ZERO_RESULTS', results: [] })).toBeNull()
    expect(() => direccionDeGoogle(ROSARIO, { status: 'OVER_QUERY_LIMIT' })).toThrow(/OVER_QUERY_LIMIT/)
    expect(() => direccionDeGoogle(ROSARIO, { status: 'REQUEST_DENIED' })).toThrow(/REQUEST_DENIED/)
  })

  it('la consulta lleva localidad, provincia y país', () => {
    const u = new URL(urlDeGoogle(ROSARIO, 'k'))
    expect(u.searchParams.get('address')).toBe('Garay Bis 47, Rosario, Santa Fe, Argentina')
    expect(u.searchParams.get('components')).toBe('country:AR')
  })
})

describe('geocodificarEnEscalera con respaldo', () => {
  const pedido = [{ clave: 'a', intentos: ['Garay Bis 47'], localidad: 'Rosario', provincia: 'Santa Fe' }]

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('🔑 si Georef contesta —aunque sea «nada»— Google NO se consulta', async () => {
    vi.stubEnv('GOOGLE_GEOCODING_KEY', 'k')
    const f = vi.fn(async (url: string) => {
      if (String(url).includes('googleapis')) throw new Error('no debía llamarse')
      return { ok: true, json: async () => ({ resultados: [{ direcciones: [] }] }) }
    })
    vi.stubGlobal('fetch', f)
    const r = await geocodificarEnEscalera(pedido)
    expect(r.get('a')?.resultado).toBeNull()
    expect(f.mock.calls.every(([u]) => !String(u).includes('googleapis'))).toBe(true)
  })

  it('Georef en 521 y SIN clave: el mismo error de siempre', async () => {
    vi.stubEnv('GOOGLE_GEOCODING_KEY', '')
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 521 })))
    await expect(geocodificarEnEscalera(pedido)).rejects.toThrow('No se pudo consultar el geocoder: Georef contestó 521')
  })

  it('Georef en 521 y CON clave: contesta Google', async () => {
    vi.stubEnv('GOOGLE_GEOCODING_KEY', 'k')
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        String(url).includes('googleapis')
          ? { ok: true, json: async () => respuesta({}) }
          : { ok: false, status: 521 },
      ),
    )
    const r = await geocodificarEnEscalera(pedido)
    expect(puntoDeGeoref(r.get('a')?.resultado)?.altura).toBe(47)
  })

  it('Georef caído y Google con cupo agotado: error que nombra a los dos', async () => {
    vi.stubEnv('GOOGLE_GEOCODING_KEY', 'k')
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        String(url).includes('googleapis')
          ? { ok: true, json: async () => ({ status: 'OVER_QUERY_LIMIT' }) }
          : { ok: false, status: 521 },
      ),
    )
    await expect(geocodificarEnEscalera(pedido)).rejects.toThrow(/Georef contestó 521.*Google.*OVER_QUERY_LIMIT/)
  })
})
