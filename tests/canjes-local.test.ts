/**
 * Canjes — retiro en el local (11-ago-2026). Desde el 22-dic la ENTREGA vive en Caja › Publicidad (`caja-canje-fundas.test.ts`); acá
 * queda qué marca tiene local, cuándo la vitrina es obligatoria, y si hay fundas del modelo de ella.
 */
import { describe, it, expect } from 'vitest'
import { retiroLocalDisponible, vitrinaObligatoria } from '@/lib/canjes/tipos'
// El espejo del handler. Si diverge, el botón dice una cosa y el servidor hace otra.
import { retiroLocalDisponible as retiroLocalDisponibleJS } from '@/lib/canjes/reglas.core.js'
import {
  deDondeElige, fundasPorModelo, modeloEnLaVitrina, modelosDeLaVitrina, stockDelModelo,
} from '@/lib/canjes/modelos'

describe('retiroLocalDisponible', () => {
  it('sólo BDI: es la única marca con local', () => {
    expect(retiroLocalDisponible('bdi')).toBe(true)
    expect(retiroLocalDisponible('zattia')).toBe(false)
    expect(retiroLocalDisponible('stunned')).toBe(false)
    expect(retiroLocalDisponible(null)).toBe(false)
    expect(retiroLocalDisponible(undefined)).toBe(false)
  })

  it('coincide con el espejo del handler', () => {
    for (const s of ['bdi', 'zattia', 'stunned', '', null]) {
      expect(retiroLocalDisponible(s)).toBe(retiroLocalDisponibleJS(s))
    }
  })
})

describe('vitrinaObligatoria (Bruno, 22-dic)', () => {
  it('BDI con envío, sí; retirando en el local, no; las otras marcas, no', () => {
    expect(vitrinaObligatoria({ store: 'bdi', retiro_local: false })).toBe(true)
    expect(vitrinaObligatoria({ store: 'bdi', retiro_local: true })).toBe(false)
    expect(vitrinaObligatoria({ store: 'zattia', retiro_local: false })).toBe(false)
  })
})

/**
 * 🔴 De acá salió un problema con plata adentro: **se cayeron dos canjes** por acordar con alguien
 * que tenía un celular viejo del que no había fundas. El modelo era texto libre y nadie lo cruzaba.
 *
 * Lo que se prueba es lo que decide ese "sí o no": que agrupar por variante encuentre las fundas y
 * deje afuera lo que no lo es, que el local se cuente aparte del depósito, y que un modelo tipeado
 * de cualquier forma matchee — un "no tenemos" falso es exactamente el error que esto viene a
 * evitar, en el otro sentido.
 */
describe('fundasPorModelo', () => {
  const inv = (size: string | null, store: string, n: number) =>
    ({ size_name: size, store_name: store, available_quantity: n })

  it('agrupa por modelo sumando las ubicaciones, y cuenta el local aparte', () => {
    const r = fundasPorModelo([
      inv('iPhone 15', 'Local', 4),
      inv('iPhone 15', 'Deposito Minorista', 10),
      inv('iPhone 15', 'Deposito Mayorista', 6),
    ])
    expect(r).toEqual([{ modelo: 'iPhone 15', total: 20, local: 4 }])
  })

  it('lo que no es una funda queda afuera: la variante no es un modelo', () => {
    expect(fundasPorModelo([
      inv('Variante Única', 'Local', 7),
      inv('Rosa', 'Local', 3),
      inv(null, 'Local', 5),
    ])).toEqual([])
  })

  it('un modelo en cero no entra: para el que decide es lo mismo que no venderlo', () => {
    expect(fundasPorModelo([inv('iPhone 12', 'Local', 0)])).toEqual([])
  })

  it('ordena del más nuevo al más viejo, que es como se pregunta', () => {
    const r = fundasPorModelo([
      inv('iPhone 12', 'Local', 1),
      inv('iPhone 16 Pro', 'Local', 1),
      inv('iPhone 14', 'Local', 1),
    ])
    expect(r.map((m) => m.modelo)).toEqual(['iPhone 16 Pro', 'iPhone 14', 'iPhone 12'])
  })

  it('🔴 un modelo que el orden canónico no conoce va al FONDO, no al tope', () => {
    // Caso real del catálogo: la variante dice `iPhone 16 E` y `ORDEN_IPHONE` tiene `iPhone 16e`.
    // Invirtiendo el comparador a secas encabezaba el desplegable, arriba del iPhone 17.
    const r = fundasPorModelo([
      inv('iPhone 16 E', 'Local', 20),
      inv('iPhone 17 Pro', 'Local', 5),
      inv('iPhone 13', 'Local', 5),
    ])
    expect(r.map((m) => m.modelo)).toEqual(['iPhone 17 Pro', 'iPhone 13', 'iPhone 16 E'])
  })
})

describe('stockDelModelo', () => {
  const lista = [{ modelo: 'iPhone 13', total: 12, local: 3 }]

  it('encuentra el modelo aunque se tipee distinto', () => {
    for (const t of ['iPhone 13', 'iphone 13', 'IPHONE 13', ' iphone13 ']) {
      expect(stockDelModelo(lista, t)?.total, t).toBe(12)
    }
  })

  it('un modelo del que no hay devuelve null: es el cartel rojo', () => {
    expect(stockDelModelo(lista, 'iPhone 8')).toBeNull()
  })

  it('sin modelo cargado no dice ni que sí ni que no', () => {
    expect(stockDelModelo(lista, '')).toBeNull()
    expect(stockDelModelo(lista, null)).toBeNull()
  })

  it('🔴 NO confunde un modelo con otro que lo contiene', () => {
    // "iPhone 1" no puede matchear la fila de "iPhone 13", ni al revés.
    expect(stockDelModelo(lista, 'iPhone 1')).toBeNull()
  })
})

/**
 * 🔑 Bruno lo cazó al toque: **si el canje tiene vitrina, ella elige de ahí y de ningún otro lado**.
 * Contestar con el stock general —"hay 2.945 fundas"— cuando esa vitrina no tiene ninguna de su
 * modelo es la misma mentira que el texto libre, con más números encima.
 */
describe('deDondeElige', () => {
  it('con retiro manda el local, aunque tenga vitrina colgada', () => {
    // El mostrador carga con el buscador de Gestión Nube; la vitrina no interviene.
    expect(deDondeElige(true, true)).toBe('local')
    expect(deDondeElige(true, false)).toBe('local')
  })

  it('con envío manda la vitrina si la hay, y el stock si no', () => {
    expect(deDondeElige(false, true)).toBe('vitrina')
    expect(deDondeElige(false, false)).toBe('stock')
  })
})

describe('modelosDeLaVitrina', () => {
  const item = (valores: string[], activo = true) => ({ activo, opciones: [{ valores }] })

  it('lista los modelos que ofrece, con de cuántos productos', () => {
    const r = modelosDeLaVitrina([
      item(['iPhone 15']),
      item(['iPhone 15']),
      item(['iPhone 13']),
    ])
    // El orden es el de la vitrina (`facetaDeLaVitrina`): del más nuevo al más viejo, el mismo que
    // ve ella en el link. No se re-ordena acá, justamente para que no se despeguen.
    expect(r).toEqual([
      { modelo: 'iPhone 15', total: 2, local: 2 },
      { modelo: 'iPhone 13', total: 1, local: 1 },
    ])
  })

  it('lo apagado a mano no cuenta: no se lo ofrece', () => {
    const r = modelosDeLaVitrina([item(['iPhone 15']), item(['iPhone 13'], false), item(['iPhone 12'])])
    expect(r.map((m) => m.modelo)).toEqual(['iPhone 15', 'iPhone 12'])
  })

  it('lo NEUTRO no suma a ningún modelo', () => {
    // Los accesorios de BDI que sólo tienen color no son de ningún modelo: se pueden ofrecer igual,
    // pero no son "una funda para su celular", que es la pregunta.
    const r = modelosDeLaVitrina([item(['iPhone 15']), item(['iPhone 13']), item(['Rosa'])])
    expect(r.reduce((a, m) => a + m.total, 0)).toBe(2)
  })

  it('una vitrina que no factea por modelo devuelve vacío, y la pregunta vuelve al stock', () => {
    expect(modelosDeLaVitrina([item(['S']), item(['M']), item(['L'])])).toEqual([])
    // Con un solo modelo tampoco hay faceta (`facetaDeLaVitrina` pide dos).
    expect(modelosDeLaVitrina([item(['iPhone 15'])])).toEqual([])
  })
})

describe('modeloEnLaVitrina', () => {
  const lista = [{ modelo: 'iPhone 11/12', total: 3, local: 3 }, { modelo: 'iPhone 15 Pro', total: 1, local: 1 }]

  it('🔑 respeta la palabra de la tienda: `iPhone 11/12` no es un modelo canónico', () => {
    // Pasarlo por `modeloDe` lo rompería (devolvería "iPhone 11"), y ese valor es el que la
    // creadora ve y elige en el link.
    expect(modeloEnLaVitrina(lista, 'iPhone 11/12')?.total).toBe(3)
    expect(modeloEnLaVitrina(lista, 'iphone 11/12')?.total).toBe(3)
  })

  it('un modelo que la vitrina no ofrece devuelve null: es el cartel rojo', () => {
    expect(modeloEnLaVitrina(lista, 'iPhone 8')).toBeNull()
    expect(modeloEnLaVitrina(lista, '')).toBeNull()
  })
})
