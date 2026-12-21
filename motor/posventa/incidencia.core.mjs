/**
 * LAS INCIDENCIAS DE POSVENTA: las reglas, puras (sql/123; Bruno 21-dic-2026). Las usan el motor (`incidencia.mjs`), el servidor del
 * monitor y la pantalla: el servidor vuelve a controlar todo antes de guardar.
 */

/** Qué se espera de la incidencia. */
export const ENVIOS = ['recibir', 'despachado', 'proveedor']
export const TIPOS = ['redespacho', 'retorno', 'cambio', 'devolucion', 'falla', 'pedido_cancelado', 'pedido_proveedor', 'otro']
/** Los tipos que se eligen al cargar, según qué se espera. */
export const TIPOS_DE = {
  recibir: ['retorno', 'devolucion', 'cambio', 'falla', 'pedido_cancelado', 'otro'],
  despachado: ['redespacho', 'cambio', 'falla', 'otro'],
  proveedor: ['pedido_proveedor'],
}
export const TRANSPORTES = ['correo', 'andreani', 'cadete', 'otro']
export const RESPONSABLES = ['administracion', 'deposito', 'local', 'bruno']
/** Cómo se cierra, según qué se espera. «cerrada» (sin recibir ni entregar) vale siempre. */
export const CIERRES_DE = {
  recibir: ['recibido', 'no_volvio', 'cerrada'],
  despachado: ['entregado', 'cerrada'],
  proveedor: ['recibido', 'cerrada'],
}
/** Días sin un paso nuevo del Correo para que una incidencia abierta quede «Demorada» (como «Sin movimiento» de Seguimiento de envíos). */
export const DIAS_DEMORA = 7

const limpio = (c) => String(c ?? '').toUpperCase().replace(/[\s-]/g, '')

/**
 * El código de Correo Argentino, leído: `{ clase: 'hc', id, pieza }` para una pieza nacional (HC-585030905-AR, HC585030905,
 * HC585030905AR) o `{ clase: 'ecommerce', id }` para el código largo de Tienda Nube / Envío Nube. Otra cosa: null.
 * 🔑 Medido 21-dic: el HC se consulta directo y siempre trae la historia; el largo sólo si Envío Nube lo dejó vinculado al HC (#7632 ⛔).
 */
export function codigoCorreo(entrada) {
  const c = limpio(entrada)
  const hc = /^HC(\d{9})(AR)?$/.exec(c)
  if (hc) return { clase: 'hc', id: hc[1], pieza: `HC-${hc[1]}-AR` }
  if (/^[0-9A-Z]{18,26}$/.test(c) && /\d/.test(c)) return { clase: 'ecommerce', id: c }
  return null
}

/** El código como se guarda: la pieza HC con su forma de siempre; el resto, en mayúsculas y sin espacios. */
export function codigoGuardado(transporte, entrada) {
  const c = String(entrada ?? '').trim()
  if (!c) return null
  if (transporte === 'correo') {
    const k = codigoCorreo(c)
    return k ? (k.clase === 'hc' ? k.pieza : k.id) : null
  }
  return c.replace(/\s+/g, '').slice(0, 60) || null
}

/** Por qué el código ⛔ sirve, o null. */
export function frenoCodigo(transporte, entrada, sinCodigo = false) {
  const c = String(entrada ?? '').trim()
  if (!c) return transporte === 'correo' && !sinCodigo ? 'Falta el código de seguimiento.' : null
  if (transporte === 'correo' && !codigoCorreo(c)) return 'El Correo no reconoce ese código: HC-123456789-AR o el código largo de Tienda Nube.'
  if (transporte === 'andreani' && !/^[0-9A-Z]{8,30}$/i.test(c.replace(/\s+/g, ''))) return 'Ese número de Andreani no es válido.'
  return null
}

/** La página de Andreani con el envío (medido 21-dic: abre directo). */
export const enlaceAndreani = (codigo) => (codigo ? `https://www.andreani.com/envio/${encodeURIComponent(String(codigo).replace(/\s+/g, ''))}` : null)

/** ¿Está demorada? Abierta, con Correo leído y sin un paso nuevo hace DIAS_DEMORA días o más. */
export function demorada(inc, ahora = Date.now()) {
  if (inc?.estado !== 'abierta' || inc.transporte !== 'correo' || !inc.ultimo_movimiento_en) return false
  if (inc.correo?.entregado) return false
  return (ahora - new Date(inc.ultimo_movimiento_en).getTime()) / 864e5 >= DIAS_DEMORA
}

/** Días desde que se cargó, enteros. */
export const antiguedad = (inc, ahora = Date.now()) => Math.max(0, Math.floor((ahora - new Date(inc.creado_en).getTime()) / 864e5))

/** Lo que llega para cargar, controlado. Devuelve `{ ok: true, inc }` limpio o `{ ok: false, campo, mensaje }`. */
export function entradaIncidencia(e) {
  const t = (v, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
  const no = (campo, mensaje) => ({ ok: false, campo, mensaje })
  const envio = e?.envio
  if (!ENVIOS.includes(envio)) return no('envio', 'Falta qué se espera')
  const tipo = envio === 'proveedor' ? 'pedido_proveedor' : e?.tipo
  if (!TIPOS_DE[envio].includes(tipo)) return no('tipo', 'Falta el motivo')
  if (!TRANSPORTES.includes(e?.transporte)) return no('transporte', 'Falta el transporte')
  if (!RESPONSABLES.includes(e?.responsable)) return no('responsable', 'Falta el responsable')
  const sinCodigo = e?.sin_codigo === true
  const freno = frenoCodigo(e.transporte, e?.codigo, sinCodigo)
  if (freno) return no('codigo', freno)
  const codigo = codigoGuardado(e.transporte, e?.codigo)
  const proveedor = envio === 'proveedor' ? t(e?.proveedor, 120) : null
  if (envio === 'proveedor' && !proveedor) return no('proveedor', 'Falta el proveedor')
  const pedido = t(e?.pedido, 40)
  const cliente = envio === 'proveedor' ? null : t(e?.cliente, 120)
  if (envio !== 'proveedor' && !pedido && !cliente) return no('cliente', 'Falta el pedido o el cliente')
  return {
    ok: true,
    inc: { envio, tipo, transporte: e.transporte, responsable: e.responsable, codigo, sin_codigo: codigo ? false : sinCodigo, proveedor, pedido: pedido?.replace(/^#/, '') ?? null,
      cliente, producto: t(e?.producto, 200), motivo: t(e?.motivo, 300), nota: t(e?.nota, 1000) },
  }
}
