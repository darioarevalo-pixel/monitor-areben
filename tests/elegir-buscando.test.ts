import { describe, it, expect } from 'vitest'
import { filtrarOpciones } from '@/components/ui/ElegirBuscando'

/** Bruno 1-dic: escribir «fei» y que aparezca FEI entre todos los proveedores. */
describe('filtrarOpciones', () => {
  const provs = ['CONTAMINA', 'Café Feito', 'FEI', 'Maysix', 'Psychic']
  it('sin mayúsculas ni tildes, primero los que empiezan así', () => {
    expect(filtrarOpciones(provs, 'fei')).toEqual(['FEI', 'Café Feito'])
    expect(filtrarOpciones(provs, 'CAFE')).toEqual(['Café Feito'])
  })
  it('vacío devuelve todos; sin coincidencia, ninguno', () => {
    expect(filtrarOpciones(provs, '  ')).toEqual(provs)
    expect(filtrarOpciones(provs, 'zzz')).toEqual([])
  })
})
