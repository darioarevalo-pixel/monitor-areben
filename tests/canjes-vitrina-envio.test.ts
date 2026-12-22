/** Con envío, en BDI, la vitrina es obligatoria; lo que retira en el local va sin ella (Bruno, 22-dic). El freno está en el SERVIDOR. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clienteFalso, conPerfil, db, llamar, vaciar, type Fila } from './_base-falsa'

vi.mock('@supabase/supabase-js', () => ({ createClient: () => clienteFalso() }))

const post = async (body: Fila) => llamar((await import('../api/_canjes.js')).default, { method: 'POST', query: { store: 'bdi' }, body: { store: 'bdi', ...body } })
const propuesta = (o: Fila = {}) => ({ action: 'canje-crear', persona_id: 5, tope_tipo: 'unidades', tope_unidades: [{ cantidad: 3, descripcion: 'fundas' }], entregables: [], ...o })
const canje = (o: Fila = {}): Fila => ({ id: 9, store: 'bdi', persona_id: 5, estado: 'acuerdo', retiro_local: false, vitrina_id: null, entregado_at: null, envio_estado: 'pendiente', historial: [], ...o })

beforeEach(() => {
  vaciar()
  process.env.SUPABASE_SERVICE_KEY = 'k'
  conPerfil({ name: 'marketing', admin: true, cuenta: null, acceso: {}, funcion: [] })
  db.canje_personas = [{ id: 5, nombre: 'Persona', apellido: 'Prueba', vetada: false }, { id: 6, nombre: 'Otra', vetada: false }]
  db.canje_vitrinas = [{ id: 2, store: 'bdi', nombre: 'Summer', estado: 'activa' }]
  db.canjes = []
})
afterEach(() => { vi.unstubAllGlobals() })

describe('proponer', () => {
  it('🔴 con envío y sin vitrina ⛔ se crea nada, ni de a uno ni en lote', async () => {
    expect((await post(propuesta())).body.error).toMatch(/Falta la vitrina/)
    expect((await post({ ...propuesta({ action: 'canjes-crear-lote' }), persona_ids: [5, 6] })).body.error).toMatch(/Falta la vitrina/)
    expect(db.canjes).toHaveLength(0)
  })
  it('con envío y vitrina, sí; retirando en el local, sin vitrina aunque la pantalla mande una', async () => {
    const a = await post(propuesta({ vitrina_id: 2 }))
    expect(a.code, JSON.stringify(a.body)).toBe(200)
    expect((await post(propuesta({ retiro_local: true, vitrina_id: 2 }))).code).toBe(200)
    expect(db.canjes.map((c) => [c.retiro_local, c.vitrina_id])).toEqual([[false, 2], [true, null]])
  })
})

describe('la ficha', () => {
  it('⛔ se saca la vitrina de un canje con envío, ni se le cuelga a uno del local', async () => {
    db.canjes = [canje({ vitrina_id: 2 })]
    expect((await post({ action: 'canje-vitrina', id: 9, vitrina_id: null })).code).toBe(400)
    db.canjes = [canje({ retiro_local: true })]
    expect((await post({ action: 'canje-vitrina', id: 9, vitrina_id: 2 })).code).toBe(409)
  })
  it('de local a envío: con una sola activa queda ésa; sin ninguna, ⛔', async () => {
    db.canjes = [canje({ retiro_local: true })]
    expect((await post({ action: 'retiro', id: 9, retiro_local: false })).code).toBe(200)
    expect(db.canjes[0]).toMatchObject({ retiro_local: false, vitrina_id: 2 })
    db.canje_vitrinas = []
    db.canjes = [canje({ retiro_local: true })]
    expect((await post({ action: 'retiro', id: 9, retiro_local: false })).code).toBe(409)
    expect(db.canjes[0].retiro_local).toBe(true)
  })
  it('de envío a local conserva la vitrina, por si vuelve', async () => {
    db.canjes = [canje({ vitrina_id: 2 })]
    await post({ action: 'retiro', id: 9, retiro_local: true })
    expect(db.canjes[0]).toMatchObject({ retiro_local: true, vitrina_id: 2 })
  })
  it('🔴 `entrega-local` ⛔ entrega más: es en Caja › Publicidad', async () => {
    db.canjes = [canje({ retiro_local: true })]
    const r = await post({ action: 'entrega-local', id: 9, gn_venta_number: '1' })
    expect(r.code).toBe(409)
    expect(db.canjes[0].entregado_at).toBeNull()
  })
})
