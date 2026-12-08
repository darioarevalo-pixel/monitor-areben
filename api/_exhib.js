// Chequeo de exhibición LIBRE — el recorrido del local por LUGAR (ver sql/migrate-exhib-libre.sql).
//
//   GET  ?recurso=exhib&store=…&action=recorridos       → los recorridos, con cuántos escaneos tiene cada uno
//   GET  ?recurso=exhib&store=…&action=recorrido&id=…   → UNO entero: cabecera + TODOS sus escaneos
//   GET  ?recurso=exhib&store=…&action=lugares          → los lugares ya usados, para sugerir
//   POST ?recurso=exhib&store=…  { action: 'abrir'|'escanear'|'cerrar'|'cobertura'|'tachar'|'repetida'|'foto-ticket'|'correo'|'confirmacion'|'sacar-escaneo'|'eliminar', … }
//
// ⛔ Archivo `_`: NO es una ruta, entra por `api/datos.js` con `?recurso=exhib`. El plan Hobby de
// Vercel admite 12 funciones y hay 7 usadas; una ruta nueva sería la octava por un solo recurso.
//
// 🔑 **Por qué existe.** Hasta el 19-sep-2026 el chequeo de exhibición ⛔ no escribía una sola fila:
// todo vivía en el `localStorage` del teléfono que escaneaba, así que lo que se marcaba en el local
// moría ahí y desde otra máquina ⛔ no había forma de ver qué dio un recorrido. Esto es esa mitad.
//
// ⛔ **Acá NO se calcula nada.** Ni faltantes, ni qué debería estar colgado en cada perchero: lo que
// se pidió es el DATO de qué se escaneó en cada lugar, para compararlo por afuera. El armado de la
// fila y el export viven en `lib/exhib/libre.ts`, que es TypeScript y un handler ⛔ no puede importar.
import { createClient } from '@supabase/supabase-js'
import { exigirUsuario } from './_auth.js'
import { puedeVerAlguna } from '../lib/permisos.core.js'
import { cfgDeMarca } from './_recepciones-base.js'
import { leerTodo } from '../lib/supabase/paginar.core.js'
import { pathnameDeBlob } from './_blob.js'
import { armarCorreoChequeo, armarCorreoConfirmacion, limpiarListaTicket, limpiarMarcas, limpiarReporte } from '../lib/exhib/correo.core.js'
// 🔑 El Monitor ⛔ manda mails: los pide a Mailer, como el ticket de la Caja.
import { pedirAvisoInterno } from '../lib/mailer/aviso.core.js'

const texto = (v) => (v == null || v === '' ? null : String(v))
/**
 * **Las dos mitades del balance que se marcan de a una prenda**, con los valores que cada una
 * acepta. Las dos viven adentro de `cobertura` y se guardan igual, así que se escriben UNA vez.
 *
 * - `tachar` → sacar una prenda **del mandado**: ya está colgada (en otro lugar, o se colgó después).
 * - `repetida` → qué hacer con una **colgada de más**: se queda, o vuelve al depósito.
 *
 * 🔴 **Los valores se validan contra esta lista y ⛔ no se guarda lo que venga.** Son el dato con el
 * que después se va a contestar «¿por qué el sector ⛔ no está donde el sistema cree?» y «¿cuánto
 * espacio se está yendo en repetidos?», y algo escrito libre ⛔ no se puede contar.
 * ⛔ Copia a mano de `MotivoTachada`/`DecisionRepetida` (`lib/exhib/balance.ts`): un handler de
 * `api/*.js` ⛔ no puede importar TypeScript. El día que sean muchas, se mudan a un `.core.js`
 * compartido, como ya hicieron `permisos` y `lineas`.
 */
const MARCAS = {
  tachar: { lista: 'tachadas', campo: 'motivo', validos: ['otro-lugar', 'despues'] },
  repetida: { lista: 'repetidas', campo: 'decision', validos: ['queda', 'sacar'] },
}
const numero = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v))
/**
 * Una hora que **mandó el teléfono**, o el respaldo si vino vacía o ilegible.
 *
 * 🔴 **Un `null` explícito ⛔ NO cae al default de la columna.** `escaneado_en` es
 * `not null default now()`, pero el default sólo corre cuando la columna ⛔ no viaja en el insert:
 * mandarle `null` la rechaza. Y como la tanda entera es **un solo insert de N filas**, esa fila
 * mala **se lleva puestas a todas las buenas** — y del otro lado no es un renglón perdido: la cola
 * deja TODO en «sin subir», reintenta para siempre contra el mismo error, y **cerrar con pendientes
 * está prohibido** ⇒ el que está caminando el local ⛔ no puede cerrar el recorrido y ⛔ nada le dice
 * por qué.
 * 📊 Medido contra producción el 19-sep-2026: **4 filas buenas + 1 sin hora = 0 guardadas**, 500.
 * Lo mismo con una hora ilegible (`invalid input syntax for type timestamp with time zone`).
 *
 * 🔑 Por eso el saneo es acá y ⛔ no en el cliente: éste es el punto donde ya se sanea todo lo demás,
 * y **⛔ ninguna fila puede salir de `filaDeEscaneo` en un estado que la base rechace**.
 */
const hora = (v, respaldo = null) => {
  const s = texto(v)
  return s && !Number.isNaN(Date.parse(s)) ? s : respaldo
}
/**
 * Las horas de las lecturas de un escaneo, saneadas: legibles, ordenadas y con el tope de `veces`.
 *
 * ⚠️ **Se ordenan acá y ⛔ no se confía en el orden que vino.** La cuenta que las usa pregunta qué
 * se escaneó **entre la primera y la última**, y con la lista desordenada esa ventana puede salir
 * dada vuelta —y contestar que ⛔ no pasó nada en el medio justo cuando pasó todo—.
 */
const horasDeEscaneo = (e) => {
  const crudas = Array.isArray(e && e.horas) ? e.horas : []
  const limpias = crudas.map((h) => hora(h)).filter(Boolean).sort()
  return limpias.length ? limpias.slice(0, 99) : null
}

/** Los estados del triage del recorrido POR CATEGORÍA. `null` = escaneo del modo libre. */
const ESTADOS = new Set(['exhibido', 'solucionado', 'una-unidad', 'no-encuentra'])

/**
 * Una fila de escaneo, saneada. ⛔ No se guarda lo que venga: `recorrido_id` lo pone el servidor
 * (ya verificó que ese recorrido es de esta marca) y las columnas salen de la lista blanca.
 */
function filaDeEscaneo(recorridoId, e) {
  const lugar = String((e && e.lugar) || '').trim()
  const varianteId = String((e && e.variante_id) || '').trim()
  if (!lugar || !varianteId) return null
  return {
    recorrido_id: recorridoId,
    lugar,
    variante_id: varianteId,
    encontrado: e.encontrado !== false,
    codigo_crudo: texto(e.codigo_crudo),
    barcode: texto(e.barcode),
    sku: texto(e.sku),
    product_id: texto(e.product_id),
    product_name: texto(e.product_name),
    size: texto(e.size),
    cats: Array.isArray(e.cats) ? e.cats.map(String) : [],
    qty: numero(e.qty),
    precio: numero(e.precio),
    promo: numero(e.promo),
    // 🔑 La hora la manda el teléfono y ⛔ no es `now()`: el local puede quedarse sin señal y la cola
    // subirse mucho después. `now()` diría cuándo se pudo subir, ⛔ no cuándo se escaneó. Si viene
    // vacía o ilegible se cae al default de la tabla, que es lo único que queda.
    // ⚠️ El respaldo es el reloj DEL SERVIDOR, que es lo único que queda cuando el teléfono ⛔ no
    // mandó la suya: dice cuándo se pudo subir y ⛔ no cuándo se escaneó. Es exactamente lo que
    // hubiera puesto el default de la tabla, sólo que ahora sí pasa (ver `hora`).
    escaneado_en: hora(e.escaneado_en, new Date().toISOString()),
    // 🔴 **El contador de unidades** (19-sep-2026): el repetido ⛔ ya no rebota, suma. Se sanea acá
    // como todo lo demás —entero, mínimo 1— y con **tope 99**: viene del teléfono, y un número
    // absurdo por un cliente roto quedaría en la columna con la que se compara el stock. 99 prendas
    // iguales colgadas en un mismo mueble ⛔ no existen: el perchero más cargado del Local tenía 9.
    veces: Math.min(99, Math.max(1, Math.trunc(Number(e.veces)) || 1)),
    // La hora de la última unidad sumada; la primera queda en `escaneado_en`. Acá el respaldo es
    // `null` —la columna lo admite— porque un escaneo de una sola unidad ⛔ no tiene «última».
    ultimo_en: hora(e.ultimo_en),
    // 🔴 **La hora de CADA lectura** (21-sep-2026, `sql/migrate-exhib-horas.sql`): es lo que separa
    // «dos prendas colgadas» de «la misma pasada dos veces», mirando qué se escaneó **en el medio**.
    // Se sanea como todo: horas legibles, en orden, sin más de 99 —el mismo tope que `veces`, y por
    // la misma razón: viene del teléfono—. ⚠️ Vacío ⇒ `null`, que es «fila sin el detalle» y ⛔ no
    // «ninguna lectura»: la diferencia la lee `horasDe`, que ahí cae a `escaneado_en`/`ultimo_en`.
    horas: horasDeEscaneo(e),
    // 🔴 Lista blanca de los cuatro estados del triage: lo que venga fuera de eso entra **null**,
    // que es «escaneo del modo libre». La columna decide qué dice el reporte —«exhibido» contra «no
    // se encuentra» son dos mandados distintos— así que un valor inventado por un cliente viejo o
    // por un reintento raro ⛔ no puede entrar y quedar ahí para siempre.
    estado: ESTADOS.has(e.estado) ? e.estado : null,
  }
}

export default async function handler(req, res) {
  const perfil = await exigirUsuario(req, res)
  if (!perfil) return

  const store = String(req.query.store || (req.body && req.body.store) || '').toLowerCase()
  const accion = String(req.query.action || (req.body && req.body.action) || '')

  if (!['bdi', 'zattia'].includes(store)) return res.status(400).json({ error: 'store inválido (usá bdi o zattia)' })

  // 🔴 El gate del servidor es `puedeVerAlguna` y ⛔ nunca `puedeVer` pelado: la `store` la elige el
  // request, y una cuenta clavada a una marca puede pedir la otra a mano.
  if (!puedeVerAlguna(perfil, store, ['exhib'])) {
    return res.status(403).json({ error: 'No tenés acceso al chequeo de exhibición de esta marca.' })
  }

  const cfg = cfgDeMarca(store)
  if (!cfg.url || !cfg.key) return res.status(500).json({ error: `Faltan credenciales de Supabase para ${store}.` })
  const sb = createClient(cfg.url, cfg.key)

  /**
   * El recorrido, **verificando que sea de esta marca**.
   *
   * 🔴 Sin este control el gate de arriba ⛔ no alcanza: el id del recorrido lo genera el teléfono y
   * viaja en el body, así que quien tiene permiso en UNA marca podría escribirle escaneos a un
   * recorrido de la otra pasando su id. El `store` vive en la cabecera y ⛔ no en cada escaneo
   * justamente para que haya un solo lugar donde preguntarlo.
   */
  async function recorridoDeLaMarca(id) {
    if (!id) return null
    const { data, error } = await sb.from('exhib_recorrido').select('*').eq('id', id).eq('store', store).maybeSingle()
    if (error) throw new Error(error.message)
    return data || null
  }

  try {
    if (req.method === 'GET') {
      if (accion === 'recorridos') {
        const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200)
        const { data, error } = await sb
          .from('exhib_recorrido')
          .select('*, exhib_escaneo(count)')
          .eq('store', store)
          .order('creado_en', { ascending: false })
          .limit(limit)
        if (error) throw new Error(error.message)
        // PostgREST devuelve el conteo embebido como `[{count: n}]`. Se aplana acá para que la
        // pantalla reciba un número y ⛔ no tenga que conocer esa forma.
        const recorridos = (data || []).map((r) => {
          const { exhib_escaneo: emb, ...resto } = r
          return { ...resto, escaneos: (Array.isArray(emb) && emb[0] && emb[0].count) || 0 }
        })
        return res.status(200).json({ ok: true, recorridos })
      }

      if (accion === 'recorrido') {
        const recorrido = await recorridoDeLaMarca(String(req.query.id || ''))
        if (!recorrido) return res.status(404).json({ error: 'Ese recorrido no está.' })
        // 🔴 `leerTodo` y ⛔ no un `.limit()`: PostgREST corta en 1.000 filas sin avisar, y un
        // recorrido del local entero pasa las mil. Un export corto se lee como «se escaneó poco».
        const escaneos = await leerTodo(sb, 'exhib_escaneo', (q) =>
          q.select('*').eq('recorrido_id', recorrido.id).order('escaneado_en', { ascending: true }),
        )
        return res.status(200).json({ ok: true, recorrido, escaneos })
      }

      if (accion === 'lugares') {
        // Los lugares ya usados por esta marca, del más reciente al más viejo. El `!inner` es lo que
        // ata el escaneo a la marca: `exhib_escaneo` ⛔ no tiene `store` (vive en la cabecera).
        const { data, error } = await sb
          .from('exhib_escaneo')
          .select('lugar, exhib_recorrido!inner(store)')
          .eq('exhib_recorrido.store', store)
          .order('id', { ascending: false })
          .limit(1500)
        if (error) throw new Error(error.message)
        const vistos = new Set()
        const lugares = []
        for (const f of data || []) {
          const l = String(f.lugar || '').trim()
          if (!l || vistos.has(l.toLowerCase())) continue
          vistos.add(l.toLowerCase())
          lugares.push(l)
        }
        return res.status(200).json({ ok: true, lugares })
      }

      return res.status(400).json({ error: `action inválida (usá recorridos, recorrido o lugares)` })
    }

    if (req.method === 'POST') {
      const b = req.body || {}

      if (accion === 'abrir') {
        const id = String(b.id || '').trim()
        if (!id) return res.status(400).json({ error: 'falta el id del recorrido' })
        // 🔑 La lista blanca de `modo` vive acá: lo que no sea uno de estos entra como 'libre',
        // que es el que ⛔ no cambia cómo se lee el recorrido. Un modo inventado partiría en dos la
        // lista de recorridos sin que nadie se entere. `mapa` = el libre que además releva el Mapa
        // del local (5-oct-2026): se escanea igual, y al verlo se ofrece guardarlo como el mapa.
        const modo = b.modo === 'categoria' || b.modo === 'mapa' ? b.modo : 'libre'
        const row = {
          id,
          store,
          modo,
          // La categoría de TN que se recorrió. Sólo la usa el modo por categoría; en el libre es
          // null y la unidad de trabajo es el lugar de cada escaneo.
          categoria: modo === 'categoria' ? texto(b.categoria) : null,
          // 🔑 La firma sale de `perfil.name` y NUNCA del body: si saliera del POST, un recorrido se
          // podría firmar con el nombre de otro cambiando un campo (`api/_conteos-deposito.js:46`).
          persona: perfil.name || null,
          estado: 'en_curso',
          nota: texto(b.nota),
        }
        // `upsert` y no `insert`: el id lo genera el teléfono antes de tener señal, así que un
        // reintento de la misma apertura ⛔ no puede contestar "ya existe" y dejar el recorrido
        // muerto con los escaneos encima.
        const { error } = await sb.from('exhib_recorrido').upsert(row, { onConflict: 'id', ignoreDuplicates: true })
        if (error) throw new Error(error.message)
        return res.status(200).json({ ok: true, id })
      }

      if (accion === 'escanear') {
        const recorrido = await recorridoDeLaMarca(String(b.recorrido_id || ''))
        if (!recorrido) return res.status(404).json({ error: 'Ese recorrido no está.' })
        const crudos = Array.isArray(b.escaneos) ? b.escaneos : []
        const filas = crudos.map((e) => filaDeEscaneo(recorrido.id, e)).filter(Boolean)
        if (!filas.length) return res.status(400).json({ error: 'no vino ningún escaneo con lugar y variante' })
        // 🔑 Entra un ARRAY y ⛔ no un escaneo por pedido: así la cola que se juntó sin señal se
        // vacía en un viaje.
        // 🔴 **La fila del teléfono PISA a la de la base, salvo que la base ya tenga MÁS unidades**
        // (26-sep-2026). Hasta acá era `ignoreDuplicates` y el repetido se subía borrando primero la
        // fila vieja: si ese borrado fallaba, la base se quedaba con «1 vez», el teléfono con «2», y
        // la respuesta decía `ok` igual ⇒ la que caminaba oyó un número que el historial ⛔ no tenía.
        // El teléfono manda siempre la fila ENTERA con su contador, así que pisar es seguro y
        // reintentar sigue siendo inofensivo. Lo único que ⛔ se deja pisar es un contador más alto
        // con uno más bajo: dos tandas pueden viajar a la vez y llegar al revés.
        const yaEstan = new Map()
        const ids = [...new Set(filas.map((f) => f.variante_id))]
        for (let i = 0; i < ids.length; i += 200) {
          const { data, error: e } = await sb
            .from('exhib_escaneo')
            .select('lugar, variante_id, veces')
            .eq('recorrido_id', recorrido.id)
            .in('variante_id', ids.slice(i, i + 200))
          if (e) throw new Error(e.message)
          for (const r of data || []) yaEstan.set(r.lugar + '\u0000' + r.variante_id, Number(r.veces) || 1)
        }
        const aGuardar = filas.filter((f) => !((yaEstan.get(f.lugar + '\u0000' + f.variante_id) || 0) > f.veces))
        if (!aGuardar.length) return res.status(200).json({ ok: true, recibidos: filas.length })
        const guardar = (f) => sb.from('exhib_escaneo').upsert(f, { onConflict: 'recorrido_id,lugar,variante_id' })
        let { error } = await guardar(aGuardar)
        // 🔴 **PUENTE: si `horas` todavía ⛔ no existe en la base, se guarda sin ella.**
        // `sql/migrate-exhib-horas.sql` se corre a mano en el Supabase de Zattia, así que entre el
        // deploy y esa consulta hay una ventana — y en esa ventana **una columna desconocida hace
        // fallar el upsert entero**, que ⛔ no es un renglón perdido: la cola deja TODO en «sin
        // subir», reintenta para siempre contra el mismo error y **cerrar con pendientes está
        // prohibido** ⇒ quien está caminando el local ⛔ no puede cerrar el recorrido. Es
        // exactamente el pozo del 19-sep con la fila sin hora, y ⛔ no se puede pagar por un dato
        // que es un detalle de diagnóstico.
        // ⏳ **Se saca cuando la migración esté corrida** (verificar con el `select` de la migración).
        if (error && (error.code === 'PGRST204' || /horas/i.test(error.message || ''))) {
          // ⚠️ Se **saca la clave**, ⛔ no se manda en `undefined`: que `JSON.stringify` la tire es
          // un detalle del serializador, y esto tiene que seguir andando si algún día ⛔ no lo es.
          const sinHoras = aGuardar.map((f) => Object.fromEntries(Object.entries(f).filter(([k]) => k !== 'horas')))
          ;({ error } = await guardar(sinHoras))
        }
        if (error) throw new Error(error.message)
        // ⚠️ Cuántas venían **sin hora legible** y se guardaron con el reloj del servidor. ⛔ Todavía
        // ⛔ no lo muestra ninguna pantalla, pero queda en la respuesta: una reparación que ⛔ no se
        // puede contar de ningún lado es indistinguible de que nunca haya hecho falta.
        const sinHora = crudos.filter((e) => e && !hora(e.escaneado_en)).length
        return res.status(200).json({ ok: true, recibidos: filas.length, ...(sinHora ? { sinHora } : {}) })
      }

      if (accion === 'cerrar') {
        const recorrido = await recorridoDeLaMarca(String(b.id || ''))
        if (!recorrido) return res.status(404).json({ error: 'Ese recorrido no está.' })
        const { error } = await sb
          .from('exhib_recorrido')
          .update({ estado: 'cerrado', cerrado_en: new Date().toISOString(), nota: texto(b.nota) ?? recorrido.nota })
          .eq('id', recorrido.id)
        if (error) throw new Error(error.message)
        return res.status(200).json({ ok: true })
      }

      /**
       * **El balance del sector**: quién declaró que este recorrido cubrió estas categorías enteras.
       *
       * 🔴 **La declaración la firma el SERVIDOR con la sesión**, igual que `persona` al abrir: es
       * lo único que vuelve auditable una lista que manda a mover mercadería del depósito. Un
       * «quién» que manda el cliente ⛔ no dice nada.
       *
       * 🔑 **`cats: []` ⛔ no es lo mismo que `null`.** Vacío quiere decir «alguien lo miró y dijo
       * que esto ⛔ no cubrió un sector entero»; `null`, «todavía nadie lo miró». Distinguirlos es
       * lo que hace que la lista de recorridos pueda decir cuáles quedan por balancear.
       */
      if (accion === 'cobertura') {
        const recorrido = await recorridoDeLaMarca(String(b.id || ''))
        if (!recorrido) return res.status(404).json({ error: 'Ese recorrido no está.' })
        // ⚠️ Saneado: texto, sin vacías y sin repetir. Va a decidir qué mercadería se mueve.
        const limpiar = (v) => [...new Set((Array.isArray(v) ? v : []).map((c) => String(c || '').trim()).filter(Boolean))]
        // 🔑 `tipos` es el criterio vigente (el tipo de prenda, sacado del nombre en GN) y `cats` el
        // viejo (categorías de Tienda Nube). Se aceptan los DOS: una declaración guardada tiene que
        // poder leerse tal como se hizo, y el que la mandó decide con cuál está hablando.
        // 🔴 **Las tachaduras se CONSERVAN.** Son parte de la misma declaración pero se hacen de a
        // una, mientras se mira la lista; pisarlas al tildar un tipo más borraría veinte motivos sin
        // avisar, y del otro lado eso se ve como un mandado que creció solo.
        const antes = recorrido.cobertura || {}
        const cobertura = {
          cats: limpiar(b.cats),
          tipos: limpiar(b.tipos),
          tachadas: Array.isArray(antes.tachadas) ? antes.tachadas : [],
          repetidas: Array.isArray(antes.repetidas) ? antes.repetidas : [],
          // 🔴 La foto del ticket tildado también se conserva: es de la empleada, ⛔ del balance.
          ...(Array.isArray(antes.ticket) ? { ticket: antes.ticket } : {}),
          // Y la constancia del correo a los dueños: si se pierde, el próximo cierre lo manda de nuevo.
          ...(antes.correo ? { correo: antes.correo } : {}),
          // Y la confirmación del ticket: es de la empleada, ⛔ del balance.
          ...(antes.confirmacion ? { confirmacion: antes.confirmacion } : {}),
          por: perfil.name || null,
          cuando: new Date().toISOString(),
        }
        const { error } = await sb.from('exhib_recorrido').update({ cobertura }).eq('id', recorrido.id)
        if (error) throw new Error(error.message)
        return res.status(200).json({ ok: true, cobertura })
      }

      /**
       * **Marca UNA prenda del balance**, en cualquiera de sus dos mitades (ver `MARCAS`): tachar
       * una del mandado con su motivo, o decidir qué se hace con una colgada de más. Con el valor
       * en `null` se deshace.
       *
       * 🔑 **Van adentro de `cobertura` y ⛔ no en columnas nuevas**: son la misma afirmación de
       * quien hizo el balance. Así ⛔ no hace falta una migración para algo que nació el mismo día
       * que la pantalla que lo usa.
       * 🔑 **Y las dos entran por acá**, ⛔ no por un handler cada una: son el mismo guardado con
       * otro nombre de lista, y dos copias de esto se despegan a la tercera vez que se toca una.
       * ⚠️ **Es un leer-modificar-escribir**, así que dos personas marcando el MISMO recorrido a la
       * vez pueden pisarse. Se banca porque el balance lo hace **una** persona con la pantalla
       * delante —la sección está diseñada así, dos personas y dos momentos— y lo que se pierde es
       * una marca que se vuelve a poner. ⛔ No valdría para los escaneos, que van por su propio
       * camino con su único en la base.
       */
      if (MARCAS[accion]) {
        const { lista, campo, validos } = MARCAS[accion]
        const recorrido = await recorridoDeLaMarca(String(b.id || ''))
        if (!recorrido) return res.status(404).json({ error: 'Ese recorrido no está.' })
        const varianteId = String(b.variante_id || '').trim()
        if (!varianteId) return res.status(400).json({ error: 'falta la variante' })
        const valor = b[campo] == null ? null : String(b[campo])
        if (valor !== null && !validos.includes(valor)) return res.status(400).json({ error: 'Ese valor no existe.' })

        const antes = recorrido.cobertura || {}
        const marcas = (Array.isArray(antes[lista]) ? antes[lista] : []).filter((m) => m && m.variante_id !== varianteId)
        if (valor) marcas.push({ variante_id: varianteId, [campo]: valor, por: perfil.name || null, cuando: new Date().toISOString() })

        const cobertura = {
          cats: Array.isArray(antes.cats) ? antes.cats : [],
          tipos: Array.isArray(antes.tipos) ? antes.tipos : [],
          tachadas: Array.isArray(antes.tachadas) ? antes.tachadas : [],
          repetidas: Array.isArray(antes.repetidas) ? antes.repetidas : [],
          ...(Array.isArray(antes.ticket) ? { ticket: antes.ticket } : {}),
          ...(antes.correo ? { correo: antes.correo } : {}),
          ...(antes.confirmacion ? { confirmacion: antes.confirmacion } : {}),
          // ⚠️ `por`/`cuando` son de la DECLARACIÓN del sector, ⛔ no de esta marca: cada una trae
          // los suyos. Pisarlos haría que «lo declaró Fulano» cambie por marcar una prenda.
          por: antes.por || null,
          cuando: antes.cuando || new Date().toISOString(),
          [lista]: marcas,
        }
        const { error } = await sb.from('exhib_recorrido').update({ cobertura }).eq('id', recorrido.id)
        if (error) throw new Error(error.message)
        return res.status(200).json({ ok: true, cobertura })
      }

      /**
       * **La foto del ticket tildado** (Darío, 11-oct-2026): la empleada imprime el reporte, tilda
       * «Exhibido»/«No encontrado»/«Retirado» en el papel y sube la foto. Es la prueba de que el
       * chequeo se terminó. Con `quitar: true` se saca (una foto equivocada o movida).
       *
       * 🔑 **Va adentro de `cobertura.ticket` y ⛔ en una columna nueva**: así ⛔ hace falta migración.
       * ⚠️ Por eso «balance hecho» se pregunta por `cats`/`tipos` y ⛔ por que exista la cobertura
       * (`balanceHecho` en `lib/exhib/libre.ts`): una foto sola ⛔ es un balance.
       * 🔴 **Sólo URLs de NUESTRO Blob, carpeta `exhib/`.** La URL la manda el teléfono y se muestra
       * como imagen a los dueños: sin esto, cualquier sesión podría colgar ahí un link cualquiera.
       */
      if (accion === 'foto-ticket') {
        const recorrido = await recorridoDeLaMarca(String(b.id || ''))
        if (!recorrido) return res.status(404).json({ error: 'Ese recorrido no está.' })
        const url = String(b.url || '').trim()
        const camino = pathnameDeBlob(url)
        if (!camino || !camino.startsWith('exhib/')) return res.status(400).json({ error: 'Esa foto no es válida.' })
        const antes = recorrido.cobertura || {}
        const fotos = (Array.isArray(antes.ticket) ? antes.ticket : []).filter((f) => f && f.url !== url)
        if (!b.quitar) fotos.push({ url, por: perfil.name || null, cuando: new Date().toISOString() })
        const cobertura = { ...antes, ticket: fotos }
        const { error } = await sb.from('exhib_recorrido').update({ cobertura }).eq('id', recorrido.id)
        if (error) throw new Error(error.message)
        return res.status(200).json({ ok: true, cobertura })
      }

      /**
       * **El correo del chequeo a los dueños** (Darío, 12-oct-2026): lo pide el celular apenas cierra el
       * recorrido, y el botón «Enviar por correo» del reporte para reenviarlo.
       *
       * 🔴 **El reporte viaja CALCULADO** (`reporteDelChequeo` es TypeScript y este handler ⛔ lo
       * puede importar): acá sólo se acota (`limpiarReporte`). Quién y a qué hora salen de la fila.
       * 🔑 **Una sola vez por recorrido** salvo `reenviar`: el celular lo pide en cada cierre y un
       * reintento ⛔ tiene que llegar dos veces. La constancia vive en `cobertura.correo` (⛔ migración).
       * 🔑 Sale por **Mailer** (`lib/mailer/aviso.core.js`), que sólo acepta casillas @arebensrl.com.
       * ⚠️ Sin `MAILER_URL`/`MAILER_TICKET_KEY` contesta `configurado: false` y ⛔ un error: el cierre
       * del recorrido ya pasó y eso es lo que importa en el local.
       */
      if (accion === 'correo') {
        const recorrido = await recorridoDeLaMarca(String(b.id || ''))
        if (!recorrido) return res.status(404).json({ error: 'Ese recorrido no está.' })
        if (recorrido.estado !== 'cerrado') return res.status(400).json({ error: 'El recorrido todavía no se cerró.' })
        const antes = recorrido.cobertura || {}
        if (antes.correo && antes.correo.enviado_en && !b.reenviar) return res.status(200).json({ ok: true, yaEstaba: true, correo: antes.correo })

        const c = armarCorreoChequeo({ recorrido, reporte: limpiarReporte(b.reporte) })
        const para = String(process.env.MAIL_EXHIB_A || process.env.MAIL_REPOSICION_A || 'darioarevalo@arebensrl.com').split(',').map((x) => x.trim()).filter(Boolean)
        const r = await pedirAvisoInterno({ url: process.env.MAILER_URL, key: process.env.MAILER_TICKET_KEY, fetch }, { para, asunto: c.asunto, html: c.html, texto: c.texto })
        if (!r.ok && !r.configurado) return res.status(200).json({ ok: false, configurado: false, error: 'Falta la conexión con Mailer (MAILER_URL / MAILER_TICKET_KEY) en Vercel.' })
        const fallas = r.ok ? r.fallas : [r.motivo]
        const enviados = r.ok ? r.enviados.length : 0
        const correo = { ...(enviados ? { enviado_en: new Date().toISOString() } : antes.correo || {}), a: para, asunto: c.asunto, por: perfil.name || null, ...(fallas.length ? { error: fallas.join(' · ').slice(0, 400) } : {}) }
        const { error } = await sb.from('exhib_recorrido').update({ cobertura: { ...antes, correo } }).eq('id', recorrido.id)
        if (error) throw new Error(error.message)
        if (!enviados) return res.status(502).json({ error: `No salió el correo: ${correo.error}` })
        return res.status(200).json({ ok: true, correo })
      }

      /**
       * **La confirmación del ticket** (Darío, 17-oct-2026): la empleada pasa por el lector cada
       * prenda al exhibirla y cada duplicada al retirarla. Va en `cobertura.confirmacion` del PRIMER
       * recorrido del día, como la foto del ticket (⛔ migración). Tres usos:
       * - `lista` → la del ticket que se acaba de imprimir. Se reemplaza en cada impresión y se
       *   conservan las marcas que siguen en la lista nueva (un ticket reimpreso ⛔ borra lo hecho).
       * - `exhibidos`/`retirados` → TODAS las marcas que tiene el teléfono, ⛔ de a una: el celular
       *   es uno solo y manda su estado entero, así dos envíos encimados ⛔ se pisan con algo viejo
       *   (se juntan con las de la base, nunca se borra una).
       * - `terminar` → la constancia de quién y cuándo, y el correo a los dueños (Mailer).
       */
      if (accion === 'confirmacion') {
        const recorrido = await recorridoDeLaMarca(String(b.id || ''))
        if (!recorrido) return res.status(404).json({ error: 'Ese recorrido no está.' })
        const antes = recorrido.cobertura || {}
        const previa = antes.confirmacion || null
        const ahora = new Date().toISOString()
        let conf
        if (b.lista) {
          const lista = limpiarListaTicket(b.lista)
          conf = {
            lista,
            impreso_en: ahora,
            impreso_por: perfil.name || null,
            exhibidos: limpiarMarcas(previa?.exhibidos, lista.pendientes),
            retirados: limpiarMarcas(previa?.retirados, [...lista.duplicadas, ...(lista.alDeposito || [])]),
          }
        } else {
          if (!previa || !previa.lista) return res.status(400).json({ error: 'Primero hay que imprimir el ticket.' })
          const juntar = (base, nuevas) => {
            const out = { ...(base || {}) }
            for (const [k, v] of Object.entries(nuevas)) if (!out[k] || v < out[k]) out[k] = v
            return out
          }
          conf = {
            ...previa,
            exhibidos: juntar(previa.exhibidos, limpiarMarcas(b.exhibidos, previa.lista.pendientes)),
            retirados: juntar(previa.retirados, limpiarMarcas(b.retirados, [...previa.lista.duplicadas, ...(previa.lista.alDeposito || [])])),
          }
          if (b.terminar) {
            conf.terminado_en = ahora
            conf.terminado_por = perfil.name || null
          }
        }
        let error
        ;({ error } = await sb.from('exhib_recorrido').update({ cobertura: { ...antes, confirmacion: conf } }).eq('id', recorrido.id))
        if (error) throw new Error(error.message)

        if (b.terminar) {
          const marcas = [...Object.values(conf.exhibidos), ...Object.values(conf.retirados)].sort()
          const c = armarCorreoConfirmacion({ confirmacion: conf, persona: perfil.name || null, dia: String(recorrido.creado_en || ahora).slice(0, 10), desde: marcas[0] || null, hasta: ahora })
          const para = String(process.env.MAIL_EXHIB_A || process.env.MAIL_REPOSICION_A || 'darioarevalo@arebensrl.com').split(',').map((x) => x.trim()).filter(Boolean)
          const r = await pedirAvisoInterno({ url: process.env.MAILER_URL, key: process.env.MAILER_TICKET_KEY, fetch }, { para, asunto: c.asunto, html: c.html, texto: c.texto })
          const fallas = r.ok ? r.fallas : [r.configurado === false ? 'Falta la conexión con Mailer en Vercel.' : r.motivo]
          conf.correo = { ...(r.ok && r.enviados.length ? { enviado_en: new Date().toISOString() } : {}), a: para, ...(fallas.length ? { error: fallas.join(' · ').slice(0, 400) } : {}) }
          ;({ error } = await sb.from('exhib_recorrido').update({ cobertura: { ...antes, confirmacion: conf } }).eq('id', recorrido.id))
          if (error) throw new Error(error.message)
        }
        return res.status(200).json({ ok: true, cobertura: { ...antes, confirmacion: conf } })
      }

      if (accion === 'sacar-escaneo') {
        const recorrido = await recorridoDeLaMarca(String(b.recorrido_id || ''))
        if (!recorrido) return res.status(404).json({ error: 'Ese recorrido no está.' })
        const lugar = String(b.lugar || '').trim()
        const varianteId = String(b.variante_id || '').trim()
        if (!lugar || !varianteId) return res.status(400).json({ error: 'falta el lugar o la variante' })
        const { error } = await sb
          .from('exhib_escaneo')
          .delete()
          .eq('recorrido_id', recorrido.id)
          .eq('lugar', lugar)
          .eq('variante_id', varianteId)
        if (error) throw new Error(error.message)
        return res.status(200).json({ ok: true })
      }

      if (accion === 'eliminar') {
        const recorrido = await recorridoDeLaMarca(String(b.id || ''))
        if (!recorrido) return res.status(404).json({ error: 'Ese recorrido no está.' })
        // 🔴 Sólo se descarta uno SIN CERRAR. Un recorrido cerrado es el dato con el que alguien va
        // a comparar el salón, y ⛔ no hay verbo de vuelta: que se pueda eliminar de un toque desde el
        // teléfono es exactamente el accidente que ⛔ no se puede deshacer.
        if (recorrido.estado === 'cerrado') {
          return res.status(409).json({ error: 'Ese recorrido ya está cerrado: no se puede eliminar.' })
        }
        // Los escaneos caen solos por el `on delete cascade` de la tabla.
        const { error } = await sb.from('exhib_recorrido').delete().eq('id', recorrido.id)
        if (error) throw new Error(error.message)
        return res.status(200).json({ ok: true })
      }

      return res.status(400).json({ error: `action inválida (usá abrir, escanear, cerrar, cobertura, tachar, repetida, foto-ticket, correo, confirmacion, sacar-escaneo o eliminar)` })
    }

    return res.status(405).json({ error: 'método no permitido' })
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message })
  }
}
