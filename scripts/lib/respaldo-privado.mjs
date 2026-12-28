/**
 * El respaldo de lo que borra la purga histórica, en el bucket PRIVADO `respaldo-purga` de la base de BDI.
 *
 * 🔴 Hasta el 28-dic-2026 quedaba como artefacto de la corrida, y este repo es PÚBLICO: ventas enteras a la
 * vista 90 días. Además se subía al final; ahora cada tanda se guarda ANTES de borrarse, y si no se pudo
 * guardar tira ⇒ la purga ⛔ borra (lo promete `respaldar()` de `purga-ventas.mjs`).
 * ⛔ Va a `ventas_purgadas`: esa tabla la lee el libro de stock para anular ventas.
 */
export const BUCKET_RESPALDO = 'respaldo-purga'

export function respaldoPrivado(sb, marca, corrida = new Date().toISOString().replace(/[:.]/g, '-')) {
  const carpeta = `${marca}/${corrida}`
  let tanda = 0
  const fn = async (tabla, filas) => {
    if (!filas.length) return
    const archivo = `${carpeta}/${String(++tanda).padStart(4, '0')}-${tabla}.jsonl`
    const { error } = await sb.storage.from(BUCKET_RESPALDO).upload(archivo, filas.map((f) => JSON.stringify({ tabla, fila: f })).join('\n') + '\n', { contentType: 'text/plain' })
    if (error) throw new Error(`no se pudo guardar el respaldo de ${tabla}: ${error.message}`)
  }
  fn.carpeta = `${BUCKET_RESPALDO}/${carpeta}`
  return fn
}
