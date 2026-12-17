import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { revisarParams } from '@/api/_espejo.js'

const apiFetch = vi.hoisted(() => vi.fn())
vi.mock('@/lib/api-fetch', () => ({ apiFetch }))
const { actualizarInventario } = await import('@/lib/actualizar-inventario')

/**
 * 🔴 **La pantalla decía «actualizado» cuando el sync no había terminado, y sellaba la hora en la
 * que ella misma había leído.** Dos mentiras distintas que se sostenían mutuamente.
 *
 * El 4-sep-2026 `npm ci` en el workflow del sync pasó de 13 segundos a 7 minutos (un mal momento
 * del registry de npm; el sync en sí siguió tardando 40 s). El total se pasó del techo de espera de
 * `dispararSyncStock`, que devuelve `false` — y Reposición **tiraba ese `false`**: recargaba el
 * espejo viejo, sellaba «Actualizado: <ahora>» y apagaba el botón como si todo hubiera salido bien.
 * El local bajó al depósito con el stock del día anterior. Apretaron de nuevo, y el segundo intento
 * quedó 7 min 40 s haciendo cola detrás del primero (candado `gestion-nube`), sin nada en pantalla
 * que lo dijera.
 *
 * Los tres invariantes de acá abajo son las tres piezas de ese incidente. Los estructurales son
 * texto contra texto a propósito, igual que `blob-upload-sesion.test.ts`: lo que hay que impedir es
 * que alguien vuelva a escribir la forma peligrosa, y eso se ve en el archivo, no en el resultado.
 */

const raiz = join(__dirname, '..')
const leer = (p: string) => readFileSync(join(raiz, p), 'utf8')

// ═══════════════════════════════════════════════════════════════════════════════════════════
// 1. Nadie puede volver a tirar el `false` de dispararSyncStock
// ═══════════════════════════════════════════════════════════════════════════════════════════

/**
 * Las cinco pantallas que disparan el sync desde un botón. Cuatro miraban el resultado desde
 * siempre; Reposición era la única que no, y fue la única que mintió.
 */
const LLAMADORES = [
  // Reposición salió de acá el 25-nov-2026: lee DIRECTO de Areben Gestión y ⛔ dispara ningún sync.
  // Exhibición y el botón de Etiquetas y Productos salieron el 17-dic-2026 (ver `DIRECTOS`, abajo).
  'components/ubicaciones/Ubicaciones.tsx',
  'components/caducados/Caducados.tsx',
]

/**
 * Las que copian DIRECTO de Areben Gestión (`lib/actualizar-inventario.ts`): ahí una falla TIRA, ⛔ hay `false` que
 * descartar. El mismo invariante con otra forma: si algo falló, ⛔ se llega al cartel verde.
 */
const DIRECTOS = ['components/exhib/Exhib.tsx', 'components/productos/BotonActualizarInventario.tsx']

describe('las que actualizan directo de Areben Gestión tampoco ignoran una falla', () => {
  it('esperan el resultado antes del cartel verde y muestran la falla en rojo', () => {
    for (const archivo of DIRECTOS) {
      const src = leer(archivo)
      expect(src, `${archivo} volvió al workflow`).not.toContain('dispararSyncStock')
      const espera = src.indexOf('await actualizarInventario(marca)')
      expect(espera, `${archivo} no espera la actualización`).toBeGreaterThan(-1)
      expect(src.indexOf('toast.ok(', espera), `${archivo} sin cartel verde después`).toBeGreaterThan(espera)
      expect(src.slice(espera), `${archivo} no avisa la falla`).toMatch(/catch \(e\) \{\s*toast\.error\(/)
    }
  })
  it('y miran si la RECARGA salió bien: ninguna de las dos tira', () => {
    expect(leer('components/exhib/Exhib.tsx')).toMatch(/if \(await ex\.recargar\(\)\) toast\.ok/)
    expect(leer('components/productos/BotonActualizarInventario.tsx')).toMatch(/if \(estado === 'error'\) throw/)
  })
})

describe('actualizarInventario', () => {
  const contesta = (status: number, cuerpo: string) => apiFetch.mockResolvedValue(new Response(cuerpo, { status }))
  it('devuelve lo copiado cuando el servidor dice ok', async () => {
    contesta(200, JSON.stringify({ ok: true, productos: 3, stock: 0, leidoEn: 'x' }))
    expect(await actualizarInventario('zattia')).toMatchObject({ productos: 3, stock: 0 })
  })
  it('🔴 TIRA con el motivo, con una página que ⛔ es JSON y con un 200 sin ok', async () => {
    contesta(503, JSON.stringify({ error: 'la base no contestó' }))
    await expect(actualizarInventario('bdi')).rejects.toThrow('la base no contestó')
    contesta(504, '<html>')
    await expect(actualizarInventario('bdi')).rejects.toThrow('504')
    contesta(200, '{}')
    await expect(actualizarInventario('bdi')).rejects.toThrow()
  })
})

describe('el resultado de dispararSyncStock no se puede descartar', () => {
  it('las pantallas guardan lo que devuelve', () => {
    for (const archivo of LLAMADORES) {
      const src = leer(archivo)
      expect(src, `${archivo} importa dispararSyncStock`).toContain('dispararSyncStock')
      // `await dispararSyncStock(` sin un `=` adelante es exactamente la forma que causó el bug.
      const sueltas = src.match(/(?<![=\s]\s{0,4})^\s*await dispararSyncStock\(/gm) || []
      expect(sueltas, `${archivo} descarta el resultado del sync`).toEqual([])
      expect(src, `${archivo} no guarda el resultado`).toMatch(/=\s*await dispararSyncStock\(/)
    }
  })

  it('las pantallas avisan cuando el sync no llegó a terminar', () => {
    for (const archivo of LLAMADORES) {
      const src = leer(archivo)
      // Un `done` guardado y nunca mirado sería el mismo bug con un paso más.
      expect(src, `${archivo} no avisa cuando done es false`).toMatch(/if\s*\(!done\)|else\s*\n?\s*toast\.aviso|if\s*\(done\)/)
      // Dos dicen «tardó» y tres «tardando»: se acepta cualquiera de las dos, lo que no se acepta
      // es que no haya aviso.
      expect(src, `${archivo} no tiene el aviso de "tardó más de lo normal"`).toMatch(/tard(ando|ó) más de lo normal/)
    }
  })
})

// ═══════════════════════════════════════════════════════════════════════════════════════════
// 2. «Actualizado» es la hora del SYNC, no la de la lectura
// ═══════════════════════════════════════════════════════════════════════════════════════════

describe('el reloj de Reposición', () => {
  it('useReposicion no sella lastUpdate con la hora del navegador', () => {
    const src = leer('components/reposicion/useReposicion.ts')
    expect(src, 'volvió el new Date() que hacía ver fresco un espejo de ayer').not.toMatch(/setLastUpdate\(new Date\(\)\)/)
    // 25-nov-2026: lee DIRECTO de Areben Gestión ⇒ la hora es la de la lectura del SERVIDOR (`leidoEn`), que es la del stock.
    expect(src).toMatch(/setLastUpdate\(d\.leidoEn\)/)
    expect(src, 'Reposición volvió a leer el espejo de GN').not.toMatch(/ultimaSincronizacion|huellaDatos|leerInventario\(/)
    expect(leer('components/reposicion/ReposicionZattia.tsx'), 'Reposición volvió a disparar el sync de GN').not.toContain('dispararSyncStock')
  })

  it('el PDF lleva la hora del sync y no la de la lectura', () => {
    // El papel se lo lleva quien camina el depósito, que no estuvo en esta conversación.
    const src = leer('lib/reposicion/pdf.ts')
    expect(src).toContain('sincronizado')
    expect(src, 'el rótulo viejo decía "Stock leido", que era la hora de la pantalla').not.toContain('Stock leido')
  })

  it('sync_state está abierta en las dos puntas de la puerta del espejo', () => {
    // Si entra en una sola, la pantalla recibe [] con un 200 y vuelve a no tener hora.
    expect(leer('api/_espejo.js'), 'falta sync_state en el CATALOGO del servidor').toMatch(/sync_state:\s*\[/)
    expect(leer('lib/supabase/rest.ts'), 'falta sync_state en POR_EL_SERVIDOR').toContain("'sync_state'")
  })

  it('la puerta acepta la consulta del reloj tal cual la manda la pantalla', () => {
    // 🔴 **El modo de falla silencioso.** `revisarParams` rechaza los paréntesis en `select` y
    // cualquier clave que no sea columna de la tabla; `clave=in.(inventario,diario)` lleva
    // paréntesis.
    // Por eso el test manda los params EXACTOS, con el `limit`/`offset` que les agrega `fetchAll`.
    const params = 'select=clave,updated_at&clave=in.(inventario,diario)&order=clave&limit=1000&offset=0'
    expect(revisarParams('sync_state', params), 'la puerta rechaza la consulta del reloj').toBeNull()
  })

  it('el sync rápido sella la hora al terminar de escribir el inventario', () => {
    const src = leer('scripts/sync-inventario-solo.js')
    expect(src).toContain("clave: 'inventario'")
    // Después del upsert de inventario, no antes: una hora sellada sobre un sync a medias miente igual.
    expect(src.indexOf('await sellarHora()')).toBeGreaterThan(src.indexOf('[inventario] OK'))
  })
})

// ═══════════════════════════════════════════════════════════════════════════════════════════
// 3. Los workflows: el caché que evita que un sync de 40 s tarde 8 minutos
// ═══════════════════════════════════════════════════════════════════════════════════════════

describe('workflows de GitHub Actions', () => {
  const dir = join(raiz, '.github/workflows')
  const yamls = readdirSync(dir).filter((f) => f.endsWith('.yml'))

  it('todo workflow que instala dependencias cachea npm', () => {
    // Sin caché se bajan 548 paquetes —Next, React, recharts, vitest— para correr un script que
    // sólo importa @supabase/supabase-js. Un hipo del registry convierte 40 s en 8 minutos.
    const sinCache = yamls.filter((f) => {
      const src = readFileSync(join(dir, f), 'utf8')
      return src.includes('npm ci') && !src.includes("cache: 'npm'")
    })
    expect(sinCache, 'estos workflows instalan sin caché').toEqual([])
  })

  it('los dos syncs que dispara el Monitor dicen la marca en el título del run', () => {
    // La API de GitHub no devuelve los `inputs` al listar runs: sin esto, `api/sync.js` de
    // bdi-catalogo no puede distinguir un run de BDI de uno de Zattia y da el ajeno por propio.
    for (const f of ['sync-inventario.yml', 'sync-ventas-hoy.yml']) {
      const src = readFileSync(join(dir, f), 'utf8')
      expect(src, `${f} sin run-name con la marca`).toMatch(/^run-name:.*\$\{\{\s*inputs\.store\s*\}\}/m)
    }
  })
})
