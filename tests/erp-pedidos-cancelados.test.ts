// ERP › Stock › «Pedidos cancelados» (Bruno 11-dic, maqueta aprobada): la vista por pedido y su ventana.
import { describe, expect, it } from 'vitest'
import { AVISO_ESCANEO, cambioDe, cambioEscaneado, filtrarPedidos, preguntaFaltantes, prendasDelPaquete, resolucionEscaneada, textoEscaneo, haceDias, lineasIniciales, mensajeResuelto, paraMandar, resumenPedidos, textoAviso, textoPie } from '@/lib/erp/pedidos-cancelados.core.js'
import { reservaDePedidos, VISTAS } from '@/lib/erp/stock-lista.core.js'
import { escanear, faltanEscanear } from '@/lib/erp/desarme.core.js'

const p169 = { tienda: 'stunned', tn_id: '1', numero: 169, cliente: 'Misael Mansilla', cancelado_en: '2026-12-02T15:00:00Z', dias: 9, atrasado: true, empaquetado_en: 'tienda_nube', deposito: 'local',
  lineas: [{ id: '6/1', product_id: 6, size_id: 1, sku: 'STU-BUZ-0006-M', nombre: 'BUZO DIY', talleNombre: 'M', unidades: 1 }, { id: '7/2', product_id: 7, size_id: 2, sku: 'STU-REM-0007-M', nombre: 'REMERA S-MAIL GREY', talleNombre: 'M', unidades: 1 }] }
const p22611 = { ...p169, tienda: 'bdi', tn_id: '2', numero: 22611, cliente: 'Alejo Galvan', dias: 0, atrasado: false, empaquetado_en: 'logistica', deposito: 'deposito_minorista',
  lineas: [{ id: '9/9', product_id: 9, size_id: 9, sku: 'AUR-0001', nombre: 'AURICULAR AIR', talleNombre: 'Variante Única', unidades: 1 }] }

describe('Pedidos cancelados', () => {
  it('la vista y la columna se llaman «Pedidos cancelados» (⛔ «En bolsas»)', () => {
    expect(VISTAS.find(([k]) => k === 'bol')?.[1]).toBe('Pedidos cancelados')
  })
  it('busca por pedido, cliente o producto y por la tienda del menú', () => {
    expect(filtrarPedidos([p169, p22611], { q: 'mail grey' }).map((p: { numero: number }) => p.numero)).toEqual([169])
    expect(filtrarPedidos([p169, p22611], { q: 'galvan' }).map((p: { numero: number }) => p.numero)).toEqual([22611])
    expect(filtrarPedidos([p169, p22611], { q: 'tienda nube 169' }).map((p: { numero: number }) => p.numero)).toEqual([169])
    expect(filtrarPedidos([p169, p22611], { linea: 'bdi' }).map((p: { numero: number }) => p.numero)).toEqual([22611])
  })
  it('pie y aviso (más de 1 día)', () => {
    const r = resumenPedidos([p169, p22611])
    expect(r).toEqual({ pedidos: 2, productos: 3, atrasados: 1 })
    expect(textoPie(r)).toBe('2 pedidos · 3 productos · pedidos empaquetados que después se cancelaron y nadie dijo qué pasó con el paquete')
    expect(textoAviso(1)).toBe('1 pedido cancelado sigue sin resolver hace más de 1 día. El aviso también va a Alertas y al mail diario.')
    expect(textoAviso(0)).toBeNull()
    expect([haceDias(0), haceDias(1), haceDias(9)]).toEqual(['hoy', 'hace 1 día', 'hace 9 días'])
  })
  it('Desempaquetar sube el Físico y deja el Disponible; No encontrado baja el Disponible', () => {
    const fila = { estanteria: 1, enBolsas: 1, disponible: 1 }
    expect(cambioDe(fila, 'desempaquetado', 1)).toEqual({ antes: { fisico: 1, paquete: 1, disponible: 1 }, despues: { fisico: 2, paquete: 0, disponible: 1 } })
    expect(cambioDe(fila, 'no_encontrado', 1).despues).toEqual({ fisico: 1, paquete: 0, disponible: 0 })
  })
  it('la ventana arranca con el botón elegido y «Vuelve a» = de donde salió; el depósito viaja sólo si vuelve', () => {
    const l = lineasIniciales(p169, 'no_encontrado')
    expect(l.map((x: { accion: string; deposito: string | null }) => [x.accion, x.deposito])).toEqual([['no_encontrado', 'local'], ['no_encontrado', 'local']])
    expect(paraMandar([{ ...l[0], accion: 'desempaquetado', deposito: 'deposito' }, l[1]])).toEqual([
      { product_id: 6, size_id: 1, accion: 'desempaquetado', deposito: 'deposito' }, { product_id: 7, size_id: 2, accion: 'no_encontrado', deposito: null }])
  })
  it('el mensaje verde de la maqueta', () => {
    expect(mensajeResuelto({ numero: 169, desempaquetadas: 1, no_encontradas: 1 })).toBe('Tienda Nube 169: 1 producto volvió al stock y 1 producto sale del disponible.')
    expect(mensajeResuelto({ numero: 150, desempaquetadas: 0, no_encontradas: 2 })).toBe('Tienda Nube 150: 2 productos salen del disponible.')
  })
  it('lo resuelto deja de contarse en el paquete (la misma regla que el motor)', () => {
    const base = {
      ordenes: [{ tienda: 'stunned', tn_id: 1, numero: 169, status: 'cancelled', payment_status: 'voided', creada_en: '2026-12-01T10:00:00Z', envio_estado: 'PACKED' }],
      lineas: [], netos: [{ tienda: 'stunned', tn_id: '1', product_id: 6, size_id: 1, neto: -1 }, { tienda: 'stunned', tn_id: '1', product_id: 7, size_id: 2, neto: -1 }],
      cortes: { stunned: '2026-11-22T18:10:00Z' }, inventario: [], kits: [],
    }
    expect([...reservaDePedidos(base).enBolsas]).toEqual([['6/1', 1], ['7/2', 1]])
    expect([...reservaDePedidos({ ...base, resueltos: [{ tienda: 'stunned', tn_id: '1', product_id: 7, size_id: 2, cantidad: 1 }] }).enBolsas]).toEqual([['6/1', 1]])
  })
})

// Desempaquetar ESCANEANDO (Bruno 11-dic, maqueta https://claude.ai/artifact/Sj7xjAfT9iLeKMk3fKALdV).
describe('Pedidos cancelados › desempaquetar escaneando', () => {
  const filaDe = (id: string) => (id === '6/1' ? { barcode: '7791234500061', sku: 'STU-BUZ-0006-M' } : null)
  const p2 = { ...p169, lineas: [{ ...p169.lineas[0], unidades: 2 }, p169.lineas[1]] }
  it('se escanea por código de barras o SKU; uno de otro pedido ⛔ suma; ⛔ más de las que lleva', () => {
    const prendas = prendasDelPaquete(p169, filaDe)
    expect(prendas.map((p: { codigos: string[] }) => p.codigos)).toEqual([['7791234500061', 'STUBUZ0006M'], ['STUREM0007M']])
    let r = escanear(prendas, {}, '7791234500061')
    expect([r.resultado, r.contados]).toEqual(['ok', { '6/1': 1 }])
    expect(escanear(prendas, r.contados, '7791234500061').resultado).toBe('de_mas')
    expect(escanear(prendas, r.contados, 'F-0325-17PM').resultado).toBe('no_es')
    r = escanear(prendas, r.contados, 'stu-rem-0007-m')
    expect(faltanEscanear(prendas, r.contados)).toBe(0)
    expect([AVISO_ESCANEO.no_es, AVISO_ESCANEO.de_mas]).toEqual(['Ese producto no es de este pedido. No se suma.', 'Ese producto ya está escaneado.'])
  })
  it('lo escaneado vuelve al depósito elegido y lo que no, No encontrado; 2 iguales y 1 escaneada ⇒ partido', () => {
    expect(resolucionEscaneada(p169, { '6/1': 1, '7/2': 1 }, 'deposito')).toEqual([
      { product_id: 6, size_id: 1, accion: 'desempaquetado', deposito: 'deposito', cantidad: 1 }, { product_id: 7, size_id: 2, accion: 'desempaquetado', deposito: 'deposito', cantidad: 1 }])
    expect(resolucionEscaneada(p2, { '6/1': 1 }, 'local')).toEqual([
      { product_id: 6, size_id: 1, accion: 'desempaquetado', deposito: 'local', cantidad: 1 }, { product_id: 6, size_id: 1, accion: 'no_encontrado', deposito: null, cantidad: 1 },
      { product_id: 7, size_id: 2, accion: 'no_encontrado', deposito: null, cantidad: 1 }])
  })
  it('antes → después con lo escaneado', () => {
    const fila = { estanteria: 3, enBolsas: 2, disponible: 5 }
    expect(cambioEscaneado(fila, 1, 2).despues).toEqual({ fisico: 4, paquete: 0, disponible: 4 })
    expect(cambioEscaneado(fila, 0, 2).despues).toEqual({ fisico: 3, paquete: 0, disponible: 3 })
    expect(cambioEscaneado(fila, 5, 2).despues).toEqual({ fisico: 5, paquete: 0, disponible: 5 })
  })
  it('los textos de la maqueta', () => {
    expect(textoEscaneo({ escaneadas: 0, faltan: 2, deposito: 'Local' })).toBe('Escaneá cada producto del paquete. Faltan 2.')
    expect(textoEscaneo({ escaneadas: 1, faltan: 1, deposito: 'Local' })).toBe('Falta 1 sin escanear: si confirmás así, pasa a No encontrado.')
    expect(textoEscaneo({ escaneadas: 2, faltan: 0, deposito: 'Local' })).toBe('Están todos. Vuelven al Físico de Local.')
    expect(preguntaFaltantes(1, ['BUZO DIY · M'])).toEqual({ titulo: '¿Confirmar con 1 sin escanear?', mensaje: 'BUZO DIY · M pasa a No encontrado: deja de contarse y no vuelve al stock.', ok: 'Confirmar con 1 sin escanear', cancelar: 'Seguir escaneando' })
  })
})
