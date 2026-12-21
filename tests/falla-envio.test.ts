// LA FALLA CON ENVÍO en el monitor (Tablero 2557 parte 6): quién la ve, los pasos de la ficha, los mensajes y el permiso de cada acción.
import { describe, expect, it } from 'vitest'
import { botonFalla, cancelaFalla, fallaSinCostos, hechosDeFalla, mensajeDeOferta, mensajeFalla, motivoTexto, pasosFalla, veFallaEnvio } from '../lib/erp/falla-envio.core.js'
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
    expect(mensajeFalla('foto', { marca: 'bdi' })).toContain('¿Nos mandás una foto')
    expect(cancelaFalla({ ...base, estado: 'revisar' })).toBe(true)
    expect(cancelaFalla({ ...base, estado: 'aceptada' })).toBe(true)
    expect(cancelaFalla({ ...base, estado: 'resuelta' })).toBe(false)
  })

  it('la oferta: si se puede usar va cupón + dinero; si no, cupón u otra', () => {
    const o = ofertaDe({ lineas: base.lineas, envio: 8918, entrega: 'otra_provincia', uso: 'se_usa', regla: REGLA_FALLA.bdi })
    const util = mensajeDeOferta({ ...base, estado: 'aceptada', uso: 'se_usa', numeros: { oferta: o } })
    expect(util).toContain('$ 20.000')
    expect(util).toContain('$ 3.000 en dinero')
    expect(util).toContain('La funda quedátela')
    const no = mensajeDeOferta({ ...base, estado: 'aceptada', uso: 'no_se_usa', numeros: { oferta: { ...o, dinero: null } } })
    expect(no).toContain('Te enviamos otra igual')
    expect(no).not.toContain('en dinero')
  })

  it('Zattia dice «producto», BDI «funda» (son productos, ⛔ prendas)', () => {
    expect(mensajeFalla('recibido', { marca: 'zattia' })).toContain('tu producto')
    expect(mensajeFalla('recibido', { marca: 'bdi' })).toContain('tu funda')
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
