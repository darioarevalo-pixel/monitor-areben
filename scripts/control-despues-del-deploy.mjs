// Después de cada deploy a PRODUCCIÓN: ¿las funciones de `api/` contestan? Lo corre `.github/workflows/control-deploy.yml`.
//
// 🔴 Por qué (9-dic-2026): un deploy con `receptorDeFicha` declarado dos veces dejó `/api/datos` en 500 de 18:24 a 18:39.
// Vercel lo marcó «Ready» y nadie se enteró hasta que la gente no podía trabajar. El vigía del ERP (`api/_vigia-erp.js`)
// ⛔ sirve para esto: vive ADENTRO de `/api/datos` (si se cae, se cae con él) y vigila `erp.arebensrl.com`, ⛔ el monitor.
// Por eso este control corre AFUERA, en GitHub.
//
// Cómo decide: pide cada función SIN sesión. Una función sana contesta 400/401/403/405 (no le mandamos nada válido);
// una que no carga contesta 500 desde el primer pedido. 5xx o sin respuesta = caída. Reintenta antes de avisar (el
// dominio puede tardar unos segundos en apuntar al deploy nuevo) y, si sigue, manda mail por Mailer y sale con error.
//
// Uso: node scripts/control-despues-del-deploy.mjs [base]   (base por defecto: https://monitor.arebensrl.com)
import { pedirAvisoInterno } from '../lib/mailer/aviso.core.js'

const BASE = (process.argv[2] || 'https://monitor.arebensrl.com').replace(/\/+$/, '')
// Las funciones de `api/` (los archivos sin `_`). Si se agrega una, va acá: `tests/control-deploy.test.ts` lo exige.
export const FUNCIONES = ['blob-upload', 'crear-venta', 'datos', 'deposito', 'meta-ads', 'postventa', 'sku-map']
const INTENTOS = 4
const ESPERA_ENTRE = 20_000

async function probar(fn) {
  try {
    const r = await fetch(`${BASE}/api/${fn}`, { signal: AbortSignal.timeout(25_000), redirect: 'manual' })
    return { fn, status: r.status, sana: r.status < 500 }
  } catch (e) {
    return { fn, status: null, sana: false, error: e instanceof Error ? e.message : String(e) }
  }
}

async function main() {
  let caidas = []
  for (let i = 1; i <= INTENTOS; i++) {
    const r = await Promise.all(FUNCIONES.map(probar))
    caidas = r.filter((x) => !x.sana)
    console.log(`Intento ${i}: ` + r.map((x) => `${x.fn}=${x.status ?? x.error}`).join('  '))
    if (!caidas.length) {
      console.log(`Las ${FUNCIONES.length} funciones de ${BASE} contestan.`)
      return 0
    }
    if (i < INTENTOS) await new Promise((ok) => setTimeout(ok, ESPERA_ENTRE))
  }

  const commit = (process.env.COMMIT || '').slice(0, 8)
  const lista = caidas.map((x) => `/api/${x.fn}: ${x.status ? `contesta ${x.status}` : `sin respuesta (${x.error})`}`)
  for (const l of lista) console.log(`::error::${l}`)
  const para = String(process.env.AVISO_CAIDA_A || '').split(',').map((x) => x.trim()).filter(Boolean)
  const envio = await pedirAvisoInterno({ url: process.env.MAILER_URL, key: process.env.MAILER_TICKET_KEY, fetch }, {
    para,
    asunto: `🔴 El Monitor quedó caído después del deploy ${commit}`,
    texto: `Después del deploy ${commit}, estas funciones no contestan:\n\n${lista.join('\n')}\n\nVolver atrás: en Vercel, «Instant Rollback» al deploy anterior, o revertir el commit en main.\nErrores: vercel logs --environment production --since 10m --status-code 5xx\n${process.env.RUN_URL || ''}`,
    html: `<p>Después del deploy <b>${commit}</b>, estas funciones no contestan:</p><ul>${lista.map((l) => `<li>${l}</li>`).join('')}</ul><p>Volver atrás: en Vercel, «Instant Rollback» al deploy anterior, o revertir el commit en <code>main</code>.<br>Errores: <code>vercel logs --environment production --since 10m --status-code 5xx</code></p>${process.env.RUN_URL ? `<p><a href="${process.env.RUN_URL}">La corrida del control</a></p>` : ''}`,
  })
  console.log(envio.ok ? `Aviso enviado a ${envio.enviados.join(', ')}` : `::warning::El aviso por mail no salió: ${envio.motivo || 'Mailer no está configurado'}`)
  return 1
}

if (import.meta.url === `file://${process.argv[1]}`) process.exit(await main())
