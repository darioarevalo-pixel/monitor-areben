// LA FALLA CON ENVÍO en el monitor (Tablero 2557 parte 6): quién la ve, los pasos de la ficha, los mensajes y el permiso de cada acción.
import { describe, expect, it } from 'vitest'
import { primerNombre, botonFalla, cancelaFalla, fallaSinCostos, hechosDeFalla, mensajeDeOferta, mensajeFalla, motivoTexto, pasosFalla, unidadesDeFalla, veFallaEnvio } from '../lib/erp/falla-envio.core.js'
import { ERP_PERMISOS, permisoErpDe } from '../lib/permisos.core.js'
import { ofertaDe, REGLA_FALLA } from '../motor/venta/falla-envio.core.mjs'

const base = { id: 'f1', marca: 'bdi', entrega: 'otra_provincia', uso: null, respuesta: null, numeros: null, fotos: ['https://x/f.jpg'], usuario: 'local', detalle: { provincia: 'Córdoba' },
  lineas: [{ n: 1, nombre: 'STAR CASE · 13', cantidad: 1, pagado: 9990, costo: 1456 }], eventos: [] as Array<Record<string, unknown>> }

describe('falla con envío', () => {
  it('abierta al equipo desde el 21-dic (Bruno: «lo puedan ver todos»): la ve cualquiera; qué puede hacer lo dicen los permisos', () => {
    expect(veFallaEnvio({ admin: true, name: 'Bruno Arevalo' })).toBe(true)
    expect(veFallaEnvio({ admin: true, name: 'Dario Arevalo' })).toBe(true)
    expect(veFallaEnvio({ admin: false, name: 'Local BDI' })).toBe(true)
  })

  it('los pasos: por revisar ⇒ la revisa Administración; aceptada ⇒ se anota qué eligió; resuelta ⇒ nada', () => {
    expect(pasosFalla({ ...base, estado: 'revisar' }).map((p: { t: string }) => p.t)).toEqual(['Registrada', 'Por revisar', 'Propuesta', 'Respuesta'])
    expect(botonFalla({ ...base, estado: 'revisar' })).toMatchObject({ abre: 'revisar', pide: 'revisar-falla' })
    expect(botonFalla({ ...base, estado: 'aceptada', uso: 'se_usa' })).toMatchObject({ abre: 'ofrecer', t: 'Enviar propuesta', pide: 'cambiar' })
    expect(botonFalla({ ...base, estado: 'aceptada', uso: 'se_usa', ofrecida_en: '2026-12-20T12:00:00Z' })).toMatchObject({ abre: 'responder', t: 'Cargar respuesta' })
    expect(botonFalla({ ...base, estado: 'aceptada', uso: 'se_usa', respuesta: 'no_contesta' })).toMatchObject({ abre: 'responder' })
    expect(botonFalla({ ...base, estado: 'resuelta', uso: 'se_usa', respuesta: 'cupon' })).toBeNull()
    expect(pasosFalla({ ...base, estado: 'rechazada' }).map((p: { t: string }) => p.t)).toEqual(['Registrada', 'Rechazada'])
  })

  it('sin foto se registra, se pide y ⛔ se revisa hasta que llega; se cancela mientras está abierta (Bruno 20-dic)', () => {
    const sin = { ...base, estado: 'revisar', fotos: [] }
    expect(pasosFalla(sin).map((p: { t: string }) => p.t)).toEqual(['Registrada', 'Sin foto', 'Por revisar', 'Propuesta', 'Respuesta'])
    expect(botonFalla(sin)).toMatchObject({ abre: 'foto', t: 'Cargar foto', pide: 'cambiar' })
    expect(botonFalla({ ...base, estado: 'revisar' })).toMatchObject({ t: 'Revisar falla' })
    expect(mensajeFalla('foto', { marca: 'bdi' })).toContain('¿nos podés enviar una foto')
    expect(cancelaFalla({ ...base, estado: 'revisar' })).toBe(true)
    expect(cancelaFalla({ ...base, estado: 'aceptada' })).toBe(true)
    expect(cancelaFalla({ ...base, estado: 'resuelta' })).toBe(false)
  })

  it('la oferta: si se puede usar va cupón + dinero; si no, cupón u otra (el texto aprobado por Bruno el 21-dic)', () => {
    const o = ofertaDe({ lineas: base.lineas, envio: 8918, entrega: 'otra_provincia', uso: 'se_usa', regla: REGLA_FALLA.bdi })
    const util = mensajeDeOferta({ ...base, estado: 'aceptada', uso: 'se_usa', numeros: { oferta: o } })
    expect(util).toContain('presenta una falla estética')
    expect(util).toContain('un cupón de $ 20.000 para nuestra tienda online')
    expect(util).toContain('la devolución de $ 6.000 a través de la forma de pago')
    expect(util).toContain('Podés quedártela')
    expect(util).toContain('Contanos qué elegís y lo resolvemos.')
    expect(util).not.toMatch(/🎁|💵|enseguida/)
    const no = mensajeDeOferta({ ...base, estado: 'aceptada', uso: 'no_se_usa', numeros: { oferta: { ...o, dinero: null } } })
    expect(no).toContain('presenta una falla y')     // «solo falla», sin «estética»
    expect(no).toContain('te enviamos otra igual')
    expect(no).not.toContain('devolución')
  })

  it('la propuesta dice los montos OFRECIDOS; «el doble del valor» sólo si el cupón es 2× la lista', () => {
    const o = { ...ofertaDe({ lineas: [{ pagado: 9341.5, lista: 10990, costo: 1484.56, cantidad: 1 }], envio: 0, entrega: 'otra_provincia', uso: 'se_usa', regla: REGLA_FALLA.bdi }) }
    const f = { ...base, estado: 'aceptada', uso: 'se_usa', numeros: { oferta: o } }
    expect(mensajeDeOferta(f)).toContain('$ 22.000 para nuestra tienda online, el doble del valor de tu funda.')
    const ofrecida = mensajeDeOferta({ ...f, numeros: { oferta: o, ofrecido: { cupon: 20000, plata: 5000 } } })
    expect(ofrecida).toContain('un cupón de $ 20.000 para nuestra tienda online. Es válido')
    expect(ofrecida).toContain('la devolución de $ 5.000')
    expect(mensajeDeOferta(f, { plata: 4000 })).toContain('la devolución de $ 4.000')
  })

  it('el nombre sale de la venta: el primero, prolijo; si no es de una persona, queda [nombre]', () => {
    expect(primerNombre('MARIA PEREZ')).toBe('Maria')
    expect(primerNombre('josé luis')).toBe('José')
    expect(primerNombre('Consumidor final')).toBe(null)
    expect(primerNombre('')).toBe(null)
    expect(mensajeFalla('dinero', { marca: 'bdi', nombre: 'MARIA PEREZ', monto: 5600 })).toMatch(/^¡Perfecto, Maria! Ya estamos gestionando la devolución de \$ 5\.600/)
    expect(mensajeFalla('foto', { marca: 'bdi', nombre: null })).toContain('Hola, [nombre].')
  })

  it('la tarjeta dice cuántos productos tiene la falla', () => {
    expect(unidadesDeFalla({ marca: 'bdi', lineas: [{ cantidad: 1 }] })).toBe('1 funda')
    expect(unidadesDeFalla({ marca: 'bdi', lineas: [{ cantidad: 2 }, { cantidad: 1 }] })).toBe('3 fundas')
    expect(unidadesDeFalla({ marca: 'zattia', lineas: [{ cantidad: 2 }] })).toBe('2 productos')
  })

  it('Zattia dice «producto», BDI «funda» (son productos, ⛔ prendas)', () => {
    expect(mensajeFalla('foto', { marca: 'zattia' })).toContain('tu producto')
    expect(mensajeFalla('foto', { marca: 'bdi' })).toContain('tu funda')
    // El artículo y el PRONOMBRE no son lo mismo: «el producto» pero «quedártelo» / «lo devuelvas» (salía «quedárteel»).
    expect(mensajeFalla('dinero', { marca: 'zattia', monto: 1000 })).toContain('El producto es tuyo, podés quedártelo.')
    expect(mensajeFalla('todo', { marca: 'zattia', oferta: { todo: { monto: 1 } } })).toContain('no hace falta que lo devuelvas')
    expect(mensajeFalla('dinero', { marca: 'bdi', monto: 1000 })).toContain('La funda es tuya, podés quedártela.')
    expect(mensajeFalla('recibido', { marca: 'bdi' })).toContain('2 días hábiles')
  })

  it('el historial cuenta cada paso', () => {
    const h = hechosDeFalla([{ ...base, estado: 'resuelta', eventos: [
      { que: 'registrada', detalle: { fotos: 1 }, usuario: 'local', en: '2026-12-20T10:00:00Z' },
      { que: 'aceptada', detalle: { uso: 'se_usa' }, usuario: 'administracion', en: '2026-12-20T11:00:00Z' },
      { que: 'respuesta', detalle: { respuesta: 'cupon', monto: 19980, codigo: 'FALLA-1' }, usuario: 'local', en: '2026-12-20T12:00:00Z' }] }])
    expect(h.map((x: { titulo: string }) => x.titulo)).toEqual(['Falla registrada · Envío a Córdoba', 'Falla aceptada · Se puede usar', 'Cupón emitido · $ 19.980'])
    expect(h[2].detalle).toContain('Código FALLA-1')
  })

  it('el permiso: carga y responde el Local (cambiar); acepta o rechaza Administración', () => {
    expect(permisoErpDe({ method: 'POST', accion: 'falla-registrar' })).toBe('cambiar')
    expect(permisoErpDe({ method: 'POST', accion: 'falla-responder' })).toBe('cambiar')
    expect(permisoErpDe({ method: 'POST', accion: 'falla-foto' })).toBe('cambiar')
    expect(permisoErpDe({ method: 'POST', accion: 'falla-ofrecer' })).toBe('cambiar')
    expect(permisoErpDe({ method: 'POST', accion: 'falla-revisar' })).toBe('revisar-falla')
    expect(permisoErpDe({ method: 'GET', vista: 'falla-envio' })).toBe('cambiar')
    expect(ERP_PERMISOS['revisar-falla']).toEqual(['administracion'])
  })

  it('los costos salen sólo para Administración; el mensaje a la clienta sigue igual (Bruno 20-dic)', () => {
    const oferta = ofertaDe({ lineas: base.lineas, envio: 8918, envioCosto: 8918, entrega: 'otra_provincia', uso: 'se_usa', regla: REGLA_FALLA.bdi })
    const f = { ...base, estado: 'aceptada', uso: 'se_usa', detalle: { ...base.detalle, envio: 8918, envio_costo: 8918, cobro: { total: 28898, comision: 900, plataforma: 300 } }, numeros: { regla: { ...REGLA_FALLA.bdi }, oferta, motivo: { k: 'despegada' } } }
    const sin = fallaSinCostos(f)
    const texto = JSON.stringify(sin)
    expect(sin.lineas[0].costo).toBeNull()
    expect(sin.numeros.regla).toBeUndefined()
    expect(sin.detalle.envio_costo).toBeUndefined()
    expect(sin.detalle.cobro).toBeUndefined()
    for (const k of ['gana', 'costo', 'techo', 'cuesta', 'envio_referencia', 'costoLista']) expect(texto).not.toMatch(new RegExp(`"${k}":(?!null)`))
    expect(mensajeDeOferta(sin)).toBe(mensajeDeOferta(f))
    expect(motivoTexto(sin)).toBe('Despegada')
  })
})
