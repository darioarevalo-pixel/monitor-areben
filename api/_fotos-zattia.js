// El aviso diario de fotos de Zattia (Darío, 31-dic-2026): publicados con la foto del proveedor (borde
// verde) y colores a la venta sin foto. La regla es `lib/fotos-zattia/core.js`; el dibujo, `html.core.js`.
//
//   GET ?recurso=fotos-zattia&tarea=correo   (el reloj de `vercel.json`, lunes a viernes 8:05 AR = 11:05 UTC)
//       &simulacro=1  → devuelve lo que diría, ⛔ manda
//
// ⛔ Archivo `_`: NO es una ruta, entra por `api/datos.js`. Se defiende con `CRON_SECRET`, como el parte de
// BDI. ⛔ SÓLO LEE la tienda (el catálogo público): ⛔ oculta ni toca productos. Sin nada que avisar, ⛔ manda.
import { pedirAvisoInterno } from '../lib/mailer/aviso.core.js'
import { fotoChica, revisar, tieneBordeVerde } from '../lib/fotos-zattia/core.js'
import { armarAvisoFotos } from '../lib/fotos-zattia/html.core.js'

const CATALOGO = 'https://bdi-catalogo.vercel.app/api/tiendanube-audit?store=zattia&variantes=1'
/** Techo de `api/datos.js`: 30 s. Las fotos se cortan antes para llegar a mandar el mail. */
const LIMITE_FOTOS_MS = 21_000
const A_LA_VEZ = 40

async function traerCatalogo() {
  // Fresco primero (el catálogo se guarda 1 h allá); si tarda o falla, el guardado.
  for (const [url, ms] of [[`${CATALOGO}&refresh=1`, 8000], [CATALOGO, 5000]]) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(ms) })
      const j = await r.json()
      if (r.ok && Array.isArray(j?.products) && j.products.length) return j.products
    } catch { /* sigue con el guardado */ }
  }
  throw new Error('No se pudo leer el catálogo de Zattia.')
}

/** Mira el borde de cada foto. Las más nuevas primero: si el tiempo ⛔ alcanza, quedan afuera las viejas. */
export async function buscarVerdes(productos, corte) {
  // ⚠️ Acá adentro y ⛔ arriba: `api/datos.js` importa este archivo, y si `sharp` no cargara se caería TODO.
  const { default: sharp } = await import('sharp')
  const cola = productos.filter((p) => p.published).flatMap((p) => p.imagenes || [])
    .sort((a, b) => Number(b.id) - Number(a.id)).map((i) => i.src)
  const verdes = new Set()
  let k = 0
  let miradas = 0
  const obrero = async () => {
    while (k < cola.length && Date.now() < corte) {
      const src = cola[k++]
      try {
        const r = await fetch(fotoChica(src), { signal: AbortSignal.timeout(Math.max(500, Math.min(5000, corte - Date.now()))) })
        if (!r.ok) continue
        const { data, info } = await sharp(Buffer.from(await r.arrayBuffer())).raw().toBuffer({ resolveWithObject: true })
        if (tieneBordeVerde(data, info.width, info.height, info.channels)) verdes.add(src)
        miradas++
      } catch { /* queda contada en sinMirar */ }
    }
  }
  await Promise.all(Array.from({ length: A_LA_VEZ }, obrero))
  return { verdes, sinMirar: cola.length - miradas }
}

export async function revisarFotos(inicio) {
  const productos = await traerCatalogo()
  const { verdes, sinMirar } = await buscarVerdes(productos, inicio + LIMITE_FOTOS_MS)
  const fecha = new Date(inicio).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: 'numeric', month: 'long' })
  return { ...revisar(productos, verdes, inicio), sinMirar, fecha }
}

export default async function handler(req, res) {
  const inicio = Date.now()
  const q = req.query || {}
  if (req.method !== 'GET' || String(q.tarea || '') !== 'correo') {
    return res.status(400).json({ error: 'Sólo GET con tarea=correo (lo llama el reloj).' })
  }
  const esperado = process.env.CRON_SECRET || ''
  if (!esperado) return res.status(503).json({ error: 'El aviso de fotos no está configurado (CRON_SECRET).' })
  if (String(req.headers.authorization || '') !== `Bearer ${esperado}`) return res.status(401).json({ error: 'no autorizado' })
  try {
    const m = await revisarFotos(inicio)
    const c = armarAvisoFotos(m)
    if (String(q.simulacro || '') === '1') return res.status(200).json({ ok: true, simulacro: true, ms: Date.now() - inicio, sinMirar: m.sinMirar, asunto: c.asunto, texto: c.texto })
    if (!m.conVerde.length && !m.sinFoto.length && !m.sinMirar) return res.status(200).json({ ok: true, nada: true })
    const para = String(process.env.MAIL_FOTOS_ZATTIA_A || 'candela.luis@arebensrl.com,darioarevalo@arebensrl.com').split(',').map((x) => x.trim()).filter(Boolean)
    const r = await pedirAvisoInterno({ url: process.env.MAILER_URL, key: process.env.MAILER_TICKET_KEY, fetch }, { para, asunto: c.asunto, html: c.html, texto: c.texto })
    if (!r.ok && !r.configurado) return res.status(503).json({ error: 'Falta la conexión con Mailer (MAILER_URL / MAILER_TICKET_KEY) en Vercel.' })
    if (!r.ok) return res.status(502).json({ error: r.motivo })
    return res.status(200).json({ ok: true, asunto: c.asunto, enviados: r.enviados, fallas: r.fallas, sinMirar: m.sinMirar })
  } catch (e) {
    return res.status(500).json({ error: e instanceof Error ? e.message : String(e) })
  }
}
