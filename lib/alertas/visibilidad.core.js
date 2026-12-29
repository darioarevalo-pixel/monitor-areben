/**
 * La pasada de VISIBILIDAD, en MODO AVISO (Bruno 29-dic: «programalo con zattia primero en modo aviso»): qué se mostraría y
 * qué se ocultaría en la tienda. ⛔ Escribe nada: sólo arma el bloque del mail de las 16 h.
 *   - se mostraría: oculto con stock y con foto comercial · esperan foto: sin foto o con la de Ingresos
 *   - se ocultaría: publicado sin stock
 * Sale de las alertas VIVAS ⇒ ya quedaron afuera las partes de bikini, los apartados y lo marcado «Sin aviso».
 * La regla de la foto vive en `bdi-catalogo` › `api/_foto-interna.js`: acá sólo se le pregunta (`fotos_publicar`).
 */
export const TIENDAS_EN_AVISO = ['zattia']

const VIVAS = ['abierta', 'reabierta']
const AUDIT = 'https://bdi-catalogo.vercel.app/api/tiendanube-audit'
const TANDA = 100

const deTienda = (alertas, tienda, tipo) => (alertas || []).filter((a) => a.tipo === tipo && a.linea === tienda && VIVAS.includes(a.estado) && a.datos?.tnId)
const fila = (a) => ({ id: String(a.datos.tnId), nombre: a.titulo, stock: Number(a.datos.stock) || 0 })
const porNombre = (x, y) => x.nombre.localeCompare(y.nombre, 'es')

/** Los productos a los que hay que mirarles la foto. */
export const idsAMirar = (alertas, tienda) => deTienda(alertas, tienda, 'oculto-con-stock').map((a) => String(a.datos.tnId))

/**
 * @param {{ alertas: any[], tienda: string, leida: boolean, motivos: Record<string, string|null> | null }} p
 *   `leida` = la tienda se leyó bien hoy. `motivos` = lo que contestó la foto por producto (null si no contestó).
 */
export function planDeVisibilidad({ alertas, tienda, leida, motivos }) {
  const plan = { tienda, leida, mostrar: [], ocultar: [], esperanFoto: [], sinRevisar: [] }
  if (!leida) return plan
  plan.ocultar = deTienda(alertas, tienda, 'publicado-sin-stock').map(fila).sort(porNombre)
  for (const a of deTienda(alertas, tienda, 'oculto-con-stock')) {
    const f = fila(a)
    // 🔴 Sin respuesta ⛔ es «está bien»: `undefined` va a sin revisar.
    const m = motivos ? motivos[f.id] : undefined
    if (m === null) plan.mostrar.push(f)
    else if (m === 'sin-foto' || m === 'foto-interna') plan.esperanFoto.push({ ...f, motivo: m === 'sin-foto' ? 'Sin foto' : 'Tiene la foto de Ingresos' })
    else plan.sinRevisar.push(f)
  }
  for (const k of ['mostrar', 'esperanFoto', 'sinRevisar']) plan[k].sort(porNombre)
  return plan
}

/** Pregunta las fotos por tandas. Si algo falla, lanza: quien llama lo deja como «sin revisar». */
export async function leerMotivos(ids, tienda, pedir) {
  const out = {}
  for (let i = 0; i < ids.length; i += TANDA) {
    const r = await pedir(`${AUDIT}?store=${tienda}&fotos_publicar=${ids.slice(i, i + TANDA).join(',')}`, { signal: AbortSignal.timeout(20000) })
    const d = await r.json().catch(() => null)
    if (!r.ok || !d?.ok || !d.motivos) throw new Error(`fotos (${tienda}): ${d?.error || r.status}`)
    Object.assign(out, d.motivos)
  }
  return out
}
