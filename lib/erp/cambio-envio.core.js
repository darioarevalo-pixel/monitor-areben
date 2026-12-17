/**
 * EL CAMBIO CON ENVÍO (Bruno 14/17-dic-2026, Tablero 2557; maqueta v13 aprobada https://claude.ai/artifact/7BLuLgd9Lkh7cNizx6yrnC).
 * La clienta ya tiene el producto y se le manda otro. Puro y JS plano: lo usan la ventana, la ficha, la lista y el servidor
 * (`api/_erp-cambio-envio.js`), que vuelve a controlar todo antes de guardar.
 *
 * Está publicado POR PARTES (8). Hoy: la precarga de BDI (parte 2). Hasta la parte 4 ⛔ se puede terminar ⇒ la ve sólo Bruno.
 */
export const DIAS_CAMBIO = 30
/** Sin fecha de entrega por ningún lado, los 30 días se cuentan desde que salió + esto de viaje (Bruno 17-dic: «dale si con 10»). */
export const DIAS_VIAJE = 10
const DIA_MS = 86_400_000

/** 🔒 Quién la ve mientras está por la mitad. El MISMO chequeo en la pantalla y en el servidor; se abre al equipo en la parte 4. */
export const veCambioEnvio = (perfil) => !!perfil?.admin && String(perfil.name ?? '').trim().toUpperCase() === 'BRUNO AREVALO'

/** Las marcas que ya lo tienen (Zattia, en la parte 5). */
export const MARCAS_CAMBIO_ENVIO = ['bdi']
/** «Falla» es la parte 6: hasta entonces ⛔ se ofrece. */
export const MOTIVOS_CAMBIO_ENVIO = ['Variante', 'No le gustó', 'Otro']
export const TRANSPORTES = ['Andreani', 'Correo Argentino']
export const CAMINOS = { inversa: 'Logística inversa', primero: 'Vuelve primero', novuelve: 'No vuelve' }
/** Por qué ⛔ se puede ese retorno ('' = se puede). BDI en un cambio: sólo «No vuelve» (Bruno 14-dic). */
export const frenoCamino = (marca, camino) => (marca === 'bdi' && camino !== 'novuelve' ? 'En BDI, en un cambio no vuelve.' : '')

/**
 * ¿Retiró en el LOCAL? (su pedido ⛔ tiene dirección). La sucursal del correo también es `pickup` en Tienda Nube: se reconoce por el
 * nombre. Sin el nombre se toma como retiro en el local: pedir la dirección de más ⛔ rompe nada, ⛔ pedirla sí.
 */
export const retiroEnElLocal = ({ envioTipo, envio }) => envioTipo === 'pickup' && !/correo|andreani|punto de retiro|sucursal/i.test(String(envio ?? ''))

const dia = (x) => { const t = Date.parse(String(x ?? '')); return Number.isFinite(t) ? t : null }
/** @param {{ entregada?: string|null, salio?: string|null }} f @returns {{ vence: string|null, pasado: boolean, freno: string|null }} */
export function plazoDeCambio({ entregada, salio }, ahora = Date.now()) {
  const base = dia(entregada) ?? (dia(salio) == null ? null : dia(salio) + DIAS_VIAJE * DIA_MS)
  if (base == null) return { vence: null, pasado: false, freno: 'Sin fecha de entrega.' }
  // Por días de calendario en la Argentina (UTC−3): el día 30 entero todavía vale.
  const diaDe = (t) => Math.floor((t - 3 * 3_600_000) / DIA_MS)
  const pasado = diaDe(ahora) - diaDe(base) > DIAS_CAMBIO
  return { vence: new Date(base + DIAS_CAMBIO * DIA_MS).toISOString(), pasado, freno: pasado ? 'Pasaron más de 30 días.' : null }
}

const r2 = (n) => Math.round(Number(n) * 100) / 100
/** Lo que sale y lo que entra, a precio de LISTA (Bruno 17-dic). El envío va aparte: ⛔ se netean (Bruno 14-dic). */
export function cuentaCambioEnvio(renglones) {
  const sale = r2(renglones.reduce((s, r) => s + r.sale, 0)), entra = r2(renglones.reduce((s, r) => s + r.entra, 0))
  return { sale, entra, diferencia: r2(entra - sale) }
}

/** El monto que se escribe en «Envío»: «6.500» ⇒ 6500; vacío ⇒ null. */
export const montoEscrito = (t) => Number(String(t ?? '').replace(/\D/g, '')) || null

/**
 * Los pasos de la ficha (la maqueta): qué está hecho y qué falta. En esta parte sólo el envío puede estar hecho; cobro, etiqueta y
 * preparación llegan con las partes 3 y 4.
 */
export function pasosCambioEnvio(c) {
  const pasos = [{ k: 'envio', t: c.envio != null ? 'Envío' : 'Envío pendiente', ok: c.envio != null, monto: c.envio }]
  if (c.diferencia > 0) pasos.push({ k: 'forma', t: 'Forma de pago pendiente', ok: false })
  pasos.push({ k: 'cobro', t: 'A cobrar', ok: false }, { k: 'etiqueta', t: 'Etiqueta pendiente', ok: false }, { k: 'orden', t: 'A enviar a preparar', ok: false })
  return pasos
}
/** En qué está, como clave de `ESTADO` (`ventas-lista.core.js`). */
export const estadoCambioEnvio = (c) => `cambio_${pasosCambioEnvio(c).find((p) => !p.ok).k}`

/** Los hechos del historial de la venta: cambiado, reservado y, si se canceló, quién y cuándo. */
export function hechosDeCambioEnvio(cambios, { plata, deposito }) {
  return (cambios || []).flatMap((c) => {
    const nombres = (l) => l.map((x) => (x.cantidad > 1 ? `${x.nombre} × ${x.cantidad}` : x.nombre))
    const h = [
      { cuando: c.creado_en, titulo: `Producto cambiado · ${c.motivo} · ${CAMINOS[c.camino]}`, detalle: [c.transporte, c.envio != null ? `envío ${plata(c.envio)}` : 'envío —', c.usuario].filter(Boolean).join(' · '), icono: 'cambios', tono: 'brand', sale: nombres(c.sale), entra: nombres(c.entra) },
      { cuando: c.creado_en, titulo: `Reservado · ${deposito(c.deposito)}`, detalle: nombres(c.entra).join(' · '), icono: 'envios', tono: 'warning' },
    ]
    if (c.estado === 'cancelado') h.push({ cuando: c.cancelado_en, titulo: 'Cambio cancelado', detalle: [c.cancelado_por, `Disponible · ${deposito(c.deposito)}`].filter(Boolean).join(' · '), icono: 'cambios', tono: 'neutral' })
    return h
  })
}
