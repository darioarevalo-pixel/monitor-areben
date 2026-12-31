/**
 * **Las claves del MCP** (Bruno, 29-dic-2026: «ir sumando claves, y permisos segun cada persona … desde aca sabemos quien es ese
 * usuario y que hace»). Una clave es de UNA persona; cada permiso dice en qué MARCAS vale: `{ 'stock:ver': ['bdi','zattia'], 'fotos:crear': ['zattia'] }`.
 * Se guarda el SHA-256, ⛔ el valor.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { esLinea } from '../lineas.core.js'

export const PREFIJO = 'mcp_'
const FORMA = /^mcp_[A-Za-z0-9_-]{43}$/
export const LARGO_PREFIJO = 12

/** Lo que se le puede dar a una persona. Un permiso que ⛔ está acá ⛔ existe. */
export const PERMISOS = Object.freeze({
  'stock:ver': 'Ver el stock por producto y talle. Sin costos ni precios.',
  'ventas:ver': 'Ver las unidades vendidas por producto y talle. Sin plata ni clientes.',
  'fotos:crear': 'Cargar solicitudes de Sesión de fotos nuevas. No puede editarlas ni eliminarlas.',
  'fotos:ver': 'Ver las solicitudes de Sesión de fotos: productos, qué volvió y a dónde, quién cerró. Sin plata ni clientes.',
  'movimientos:ver': 'Ver por qué cambió el stock de un producto. Sin plata ni clientes.',
  'ajustes:ver': 'Ver sus propios conteos y ajustes, también los hechos en el monitor.',
  'reposicion:ver': 'Ver las reposiciones y los «No encontrado» sin resolver.',
  'transferencias:ver': 'Ver las transferencias entre Local y Depósito.',
  'agenda:ver': 'Ver sus propias tareas de la Agenda. No puede marcarlas como hechas.',
  'cancelados:ver': 'Ver los pedidos cancelados que falta desempaquetar. Sin clientes.',
  'transferencia:cargar': 'Transferir de Local a Depósito. El stock cambia al confirmar.',
  'conteo:cargar': 'Cargar conteos. El stock cambia al confirmar; con diferencia grande hay que volver a contar.',
  'taller:cargar': 'Cargar ingresos del taller. El stock cambia al confirmar.',
  'ajuste:cargar': 'Cargar ajustes de stock (con falla, regalo u otro). El stock cambia al confirmar.',
})

/**
 * Con qué nombre firma esa persona en el monitor: hace falta para mostrarle LO SUYO (sus ajustes, su Agenda). Se escribe acá, ⛔ se
 * adivina por parecido: un nombre mal unido le mostraría lo de otro. Sin estar en la lista, ⛔ ve nada propio del monitor.
 */
export const USUARIO_DEL_MONITOR = Object.freeze({ Lorena: 'Lorena Reyes' })
/** Los nombres con los que firma: el de la clave (lo cargado por acá) y el del monitor. */
export const firmasDe = (clave) => [clave.persona, USUARIO_DEL_MONITOR[clave.persona]].filter(Boolean)

export const hashDe = (clave) => createHash('sha256').update(String(clave)).digest('hex')

export function generarClave() {
  const clave = PREFIJO + randomBytes(32).toString('base64url')
  return { clave, prefijo: clave.slice(0, LARGO_PREFIJO), hash: hashDe(clave) }
}

/** La clave de `Authorization: Bearer …`, o null si no tiene la forma. */
export function claveDeCabecera(cabecera) {
  const m = /^Bearer\s+(\S+)\s*$/i.exec(String(cabecera ?? ''))
  return m && FORMA.test(m[1]) ? m[1] : null
}

export function coincide(clave, hash) {
  const a = Buffer.from(hashDe(clave), 'hex')
  const b = Buffer.from(String(hash || ''), 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}

/** ¿La fila sirve hoy? Devuelve el motivo si no. ⛔ Sin vencimiento ⛔ vale: una clave sin fecha es una que nadie revisa. */
export function motivoDeRechazo(fila, ahora = new Date()) {
  if (fila.revocada_en) return 'Esta clave fue dada de baja. Pedile una nueva a Bruno.'
  if (!fila.vence_en || new Date(fila.vence_en) <= ahora) return 'Esta clave venció. Pedile una nueva a Bruno.'
  return null
}

/** Los datos para dar de alta o cambiar una clave. Tira con lo que esté mal. */
export function validarAlta({ persona, permisos, vence }, ahora = new Date()) {
  const quien = String(persona || '').trim()
  if (!quien) throw new Error('Falta la persona')
  const pares = Object.entries(permisos || {})
  if (!pares.length) throw new Error('Faltan los permisos')
  const ps = {}
  for (const [p, marcas] of pares) {
    if (!Object.hasOwn(PERMISOS, p)) throw new Error(`Permiso desconocido: ${p}. Son: ${Object.keys(PERMISOS).join(', ')}`)
    if (!Array.isArray(marcas) || !marcas.length) throw new Error(`Faltan las marcas de ${p}`)
    for (const m of marcas) if (!esLinea(m) || m !== m.toLowerCase()) throw new Error(`Marca desconocida: ${m}`)
    ps[p] = [...new Set(marcas)]
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(vence || ''))) throw new Error('El vencimiento va AAAA-MM-DD')
  const vence_en = new Date(`${vence}T23:59:59-03:00`)
  if (!(vence_en > ahora)) throw new Error('El vencimiento ya pasó')
  return { persona: quien, permisos: ps, vence_en: vence_en.toISOString() }
}

/** En qué marcas vale un permiso para esta clave. Lo que ⛔ se entiende ⇒ ninguna. */
export const marcasDe = (clave, permiso) => {
  const m = Object.hasOwn(clave.permisos ?? {}, permiso) ? clave.permisos[permiso] : null
  return Array.isArray(m) ? m.filter(esLinea) : []
}

/** `stock:ver=bdi+zattia,fotos:crear=zattia` ⇒ el objeto de arriba (así se escribe en la terminal). */
export function permisosDeTexto(texto) {
  const out = {}
  for (const par of String(texto || '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const [p, marcas, ...sobra] = par.split('=')
    if (!marcas || sobra.length) throw new Error(`No se entiende «${par}»: va permiso=marca+marca`)
    if (Object.hasOwn(out, p)) throw new Error(`${p} está dos veces`)
    out[p] = marcas.split('+').filter(Boolean)
  }
  return out
}
