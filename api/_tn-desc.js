// «Descripción y medidas» — tablas tn_descripciones, tn_atributos y tn_medidas
// (ver sql/migrate-tn-descripciones.sql, migrate-tn-atributos.sql y migrate-tn-medidas.sql).
//
//   GET  ?recurso=tn-desc&store=zattia                     → { ok, filas, atributos, medidas }
//   POST { recurso:'tn-desc', store, tn_id, nombre?, op:'insumo',   insumo }
//   POST { recurso:'tn-desc', store, tn_id, op:'atributos', familia, atributo, valor, propuesto? }
//   POST { recurso:'tn-desc', store, tn_id, op:'medida', familia, ficha, talle, medida, valor }
//   POST { recurso:'tn-desc', store, tn_id, op:'sin-medidas', motivo }
//   POST { recurso:'tn-desc', store, tn_id, op:'familia', familia }
//   POST { recurso:'tn-desc', store, tn_id, op:'borrador', borrador:{parrafo,bullets} }
//   POST { recurso:'tn-desc', store, tn_id, op:'aprobar' }
//   POST { recurso:'tn-desc', store, tn_id, op:'publicar', conservarResiduo? }
//   POST { recurso:'tn-desc', store, tn_id, op:'revisar',  borrador?, conservarResiduo? }
//   POST { recurso:'tn-desc', store, tn_id, op:'quitar' }
//
// 🔑 Dos niveles de permiso, y la línea está donde está el costo: cargar el INSUMO ("gasa,
// botones nacarados") lo hace el local y sólo pide la sección; aprobar un borrador pide el
// sub `publicar`, porque de ahí en adelante el texto sale a la tienda en vivo.
//
// 🔴 `publicar` es el único verbo que sale a la tienda, y el ORDEN es el invariante: el
// respaldo (`html_previo`) se escribe y confirma ANTES de que TiendaNube se entere. Si el
// respaldo falla, no se escribe nada — TiendaNube no tiene historial, así que esa fila es la
// única copia que va a existir del texto anterior.
//
// El monitor no habla con TiendaNube: le pide a `bdi-catalogo` (que tiene el token) que lea
// fresco y que escriba con compare-and-swap. Va del lado del servidor y no del navegador para
// que cerrar la pestaña no pueda dejar la tienda escrita y la fila diciendo que no.
//
// Es un archivo `_`: NO es una ruta. Entra por api/datos.js (el plan Hobby de Vercel admite
// 12 funciones por deploy y cada archivo de ruta cuenta una).
import { createClient } from '@supabase/supabase-js';
import { exigirUsuario } from './_auth.js';
import { puedeVerAlguna, puedeSub, esAdmin } from '../lib/permisos.core.js';
import { generarHtml } from '../lib/tn-desc/formato.core.js';
import { componer, conservaLaTabla } from '../lib/tn-desc/bloques.core.js';
import { htmlDeMedidas } from '../lib/tn-medidas/bloque.core.js';
import { tallesDe } from '../lib/tn-medidas/medidas.core.js';
import { ATRIBUTOS, FAMILIAS, bulletsDe, esPalabraPropuesta, esValor, normalizarPropuesta, sinTela } from '../lib/tn-desc/atributos.core.js';
import { cuidadosDe } from '../lib/tn-desc/cuidados.core.js';
import { pieDe } from '../lib/tn-desc/origen.core.js';
import { esMedida, esValorDeMedida } from '../lib/tn-medidas/medidas.core.js';
import { leerTodo } from '../lib/supabase/paginar.core.js';
import { baseDeLinea } from '../lib/lineas.core.js';

/** El único campo libre de la ficha. El tope es el mismo que tenía un bullet escrito a mano. */
const MAX_DETALLE = 60;

/** Por qué una prenda no lleva tabla. Lista cerrada: es un dato que se va a querer sumar. */
const MOTIVOS_SIN_MEDIDAS = ['elastizada', 'talle unico', 'accesorio'];

// El repo que tiene el token de TiendaNube. El monitor NUNCA habla con TiendaNube directo:
// las credenciales de la tienda viven de aquel lado y de uno solo.
const CATALOGO = process.env.CATALOGO_URL || 'https://bdi-catalogo.vercel.app/api/tn-categorias';

// `tn_descripciones` tiene RLS PRENDIDO: la clave pública no entra ni a leer ni a escribir.
// Acá pesa más que en ninguna otra tabla, porque adentro vive `html_previo` — la ÚNICA copia
// que existe de la descripción anterior, ya que TiendaNube no tiene historial. Con la pública
// las consultas no fallan: devuelven vacío, y eso se leería como "no hay respaldo". Se grita.
// Se mira **la clave, no el nombre de la variable** (en Vercel la de servicio puede estar
// cargada como `SUPABASE_KEY` a secas). Las keys de Supabase son JWT y traen el rol adentro.
function rolDe(key) {
  if (!key) return null;
  try {
    const payload = JSON.parse(Buffer.from(key.split('.')[1], 'base64').toString('utf8'));
    return payload.role || null;
  } catch {
    return null; // no es un JWT (formato nuevo sb_secret_/sb_publishable_): no se opina
  }
}

function cfgFor(linea) {
  // Stunned vive en la base de Zattia: `baseDeLinea` es el único dueño de esa regla.
  const store = baseDeLinea(linea);
  const key =
    store === 'zattia'
      ? process.env.ZATTIA_SUPABASE_SERVICE_KEY || process.env.ZATTIA_SUPABASE_KEY
      : process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY;
  const url =
    store === 'zattia'
      ? process.env.ZATTIA_SUPABASE_URL
      : process.env.SUPABASE_URL || 'https://srqzzffmiiescffabtlc.supabase.co';
  return { url, key, esPublica: rolDe(key) === 'anon' };
}

const COLUMNAS =
  'tn_id, nombre, familia, insumo, insumo_por, insumo_at, borrador, html_previo, hash_previo, html_escrito, verificado, estado, aprobado_por, aprobado_at, escrito_at, error, updated_at, sin_medidas, sin_medidas_por, sin_medidas_at';

/**
 * 🔴 **El `dice` de un chivato lo pone LA FICHA, ⛔ no quien mira la foto.**
 *
 * Lo encontró caminar la pantalla el 8-sep-2026: BLUSA HUBER mostraba el aviso de la manga como
 * **saldado** —«✓ la ficha decía "larga" … ahora dice "manga larga"»— cuando ⛔ nadie había
 * corregido nada. El valor guardado era `manga larga` y el chivato se había escrito con `larga`:
 * dos cadenas distintas, el mismo valor.
 *
 * 🔑 **Y el modo de falla es el peor posible**: «saldado» ⛔ no se guarda, se DEDUCE de que el
 * valor actual ⛔ no sea el que el aviso discute. Con un `dice` aproximado, el aviso **se apaga
 * solo y en silencio** — desaparece sin que nadie haya tocado la ficha. Un aviso que se apaga sin
 * que pase nada es peor que no tenerlo.
 *
 * ⇒ Quien mira la foto aporta **`campo` y `veo`**, que es lo que sabe. El `dice` se toma de
 * `tn_atributos` al guardar, así que es exacto por construcción y la comparación de la pantalla
 * vale. Es la misma doctrina que los bullets: el dato lo pone quien lo tiene, ⛔ no quien lo cuenta.
 */
async function conDiceReal(supabase, store, tnId, chivatos) {
  if (!Array.isArray(chivatos) || !chivatos.length) return chivatos;
  const [{ data, error }, { data: filaVieja }] = await Promise.all([
    supabase.from('tn_atributos').select('atributo, valor').eq('store', store).eq('tn_id', tnId),
    supabase.from('tn_descripciones').select('borrador').eq('store', store).eq('tn_id', tnId).maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  const ficha = Object.fromEntries((data || []).map((a) => [a.atributo, a.valor]));
  const previos = (filaVieja && filaVieja.borrador && filaVieja.borrador.chivatos) || [];
  return chivatos.map((c) => {
    // 🔴 **`dice` se fija UNA vez: la primera.** Reescribirlo en cada guardado tiene el defecto
    // simétrico al que este helper vino a arreglar — el 8-sep, después de que Bruno corrigiera las
    // cinco fichas y publicara, `op:'revisar'` volvió a copiar el valor **ya corregido** adentro
    // del aviso, así que `dice` y el valor actual pasaron a coincidir y los cinco avisos quedaron
    // marcados como PENDIENTES para siempre. Antes se apagaban solos; así ⛔ no se apagan nunca.
    // ⇒ Si ya había un aviso del mismo campo diciendo lo mismo, se conserva su `dice` original:
    // el aviso ⛔ no cambió, y lo que tiene que cambiar es la ficha.
    const previo = previos.find((x) => x && x.campo === c.campo && x.veo === c.veo);
    return { ...c, dice: previo ? String(previo.dice || '') : String(ficha[c.campo] || '') };
  });
}

/**
 * 🆕 Guarda el borrador que se acaba de leer y lo aprueba, **en una sola escritura**.
 *
 * 🔴 Existe por el veredicto de Bruno del 7-sep-2026 —«mucha fricción, tengo que revisar todo»—:
 * publicar una prenda pedía TRES gestos (Guardar, Aprobar, Publicar) sobre un texto que la persona
 * ya había leído. Tres botones para una sola decisión no son tres controles, son dos pasos que
 * cuestan y no preguntan nada nuevo: quien aprieta «Publicar» en la pantalla de revisión ya miró
 * la foto, los bullets y el párrafo.
 *
 * ⛔ Lo que ⛔ NO se afloja es el invariante: el HTML que sale a la tienda se compone del borrador
 * **guardado** y de la ficha **guardada** —`op:'publicar'` vuelve a leer la fila de la base— así
 * que este paso escribe primero y publica después, ⛔ nunca al revés. Si el pedido se corta en el
 * medio, lo que queda es una fila aprobada con el texto que se leyó, ⛔ no una tienda escrita con
 * un texto que no está en ningún lado.
 *
 * `borrador` es opcional: sin él se aprueba lo que ya estaba guardado (el caso de la fila que se
 * revisó sin tocarle una letra). Devuelve el motivo del rechazo, o `null` si quedó aprobada.
 */
async function guardarYAprobar({ supabase, store, tnId, yo, ahora, nombre, borrador }) {
  if (borrador === undefined || borrador === null) {
    // ⛔ Mismo freno que `op:'aprobar'`: sin borrador guardado, aprobar sella una firma sobre nada.
    const { data, error } = await supabase
      .from('tn_descripciones')
      .select('borrador')
      .eq('store', store)
      .eq('tn_id', tnId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data || !data.borrador) return 'no hay borrador guardado para aprobar';
    const { error: e2 } = await supabase
      .from('tn_descripciones')
      .update({ estado: 'aprobado', aprobado_por: yo, aprobado_at: ahora, updated_at: ahora })
      .eq('store', store)
      .eq('tn_id', tnId);
    if (e2) throw new Error(e2.message);
    return null;
  }
  // La misma frontera que `op:'borrador'`: el handler no confía en la forma que manda el navegador.
  if (typeof borrador !== 'object' || typeof borrador.parrafo !== 'string' || !Array.isArray(borrador.bullets)) {
    return 'borrador inválido: se espera {parrafo, bullets:[{etiqueta,texto}]}';
  }
  const fila = {
    store,
    tn_id: tnId,
    borrador: Array.isArray(borrador.chivatos)
      ? { ...borrador, chivatos: await conDiceReal(supabase, store, tnId, borrador.chivatos) }
      : borrador,
    estado: 'aprobado',
    aprobado_por: yo,
    aprobado_at: ahora,
    updated_at: ahora,
  };
  // ⚠️ `nombre` se manda SÓLO si vino. Ponerlo en `null` cuando el navegador no lo mandó le
  // borraría el nombre a la fila, y el pie de marca cruza las OC **por nombre**: la prenda
  // saldría sin el pie y sin que nadie se entere.
  if (nombre != null) fila.nombre = String(nombre);
  const { error } = await supabase.from('tn_descripciones').upsert(fila, { onConflict: 'store,tn_id' });
  if (error) throw new Error(error.message);
  return null;
}

export default async function handler(req, res) {
  const perfil = await exigirUsuario(req, res);
  if (!perfil) return;

  const body = req.method === 'POST' ? req.body || {} : {};
  const store = String((req.method === 'POST' ? body.store : req.query.store) || '').toLowerCase();
  if (!['bdi', 'zattia', 'stunned'].includes(store)) return res.status(400).json({ error: 'store inválido (usá bdi, zattia o stunned)' });

  // 🆕 **Stunned entra SÓLO a las medidas** (Bruno, 11-dic-2026: el equipo mide las prendas del
  // Drop 3 en la sesión de fotos y la tabla se sube a la tienda de Stunned por tandas).
  // Stunned es una LÍNEA de Zattia: su base y sus permisos son los de Zattia (`baseDeLinea`), y
  // `puedeVerAlguna` ya traduce la línea a la marca. ⛔ El resto de las ops (ficha, borrador,
  // publicar) están escritas para la tienda de Zattia: publicar con `store='stunned'` le pediría
  // a bdi-catalogo escribir en otra tienda con el formato de otra marca. Por eso se cierran acá.
  if (store === 'stunned' && req.method === 'POST' && String(body.op || '') !== 'medida') {
    return res.status(400).json({ error: 'En Stunned esta sección sólo guarda medidas.' });
  }

  if (!puedeVerAlguna(perfil, store, ['gen-desc'])) {
    return res.status(403).json({ error: 'No tenés acceso a Redacción en esta marca.' });
  }

  // 🔑 La firma sale de `perfil.name`, NO del body: si saliera del POST, el rastro de quién
  // aprobó un texto que salió a la tienda se podría firmar con el nombre de otro cambiando
  // un campo. Es el molde de `api/_canjes.js` y `api/_tn-fotos-verificadas.js`.
  const yo = perfil.name || null;
  const puedePublicar = esAdmin(perfil) || puedeSub(perfil, store, 'gen-desc', 'publicar');

  const cfg = cfgFor(store);
  if (!cfg.url || !cfg.key) return res.status(500).json({ error: `Faltan credenciales de Supabase para ${store}.` });
  if (cfg.esPublica) {
    const nombre = baseDeLinea(store) === 'zattia' ? 'ZATTIA_SUPABASE_SERVICE_KEY' : 'SUPABASE_SERVICE_KEY';
    return res.status(500).json({
      ok: false,
      error: `En Vercel falta ${nombre} (la que hay es la clave pública). Esta tabla tiene RLS prendido y la pública no entra.`,
    });
  }
  const supabase = createClient(cfg.url, cfg.key);

  try {
    if (req.method === 'GET') {
      // 🔴 **Las tres van por `leerTodo`: PostgREST corta en 1.000 filas y NO avisa.**
      //
      // Es un caso REAL, medido el 3-sep-2026 contra la base viva de Zattia: la sección devolvía
      // `atributos` con **exactamente 1.000** pares —el número redondo es la firma del corte— y
      // los productos que caían más allá de esa fila volvían con la ficha en blanco. El local
      // cargaba los siete campos, los veía cargados (la pantalla se queda con lo que confirmó el
      // servidor al elegir cada uno), y al recargar la cola el producto reaparecía vacío. Lo
      // contó Bruno así: «dice como que está completado pero al refrescar vuelve el mismo
      // producto sin los datos».
      //
      // ⛔ Y **el guardado estaba bien**: lo que fallaba era la LECTURA. Ése es el modo de falla
      // caro de este corte —«no se guardó» y «no lo leímos» se ven igual desde la pantalla, y el
      // primero manda a cargar todo de nuevo—. Es la tercera vez en este repo (la cola de
      // etiquetas y el stock de MINI BLUSH fueron las otras dos).
      //
      // ⚠️ Las tres, no sólo la que se rompió: `tn_medidas` iba por 303 pares ese mismo día, pero
      // crece MÁS RÁPIDO que los atributos —una fila por casillero **por talle**, hasta 30 en una
      // prenda con 5 talles— así que es la próxima en cruzar el techo, no la que está a salvo.
      const data = await leerTodo(supabase, 'tn_descripciones', (q) => q.select(COLUMNAS).eq('store', store));

      // Los atributos viajan en la MISMA respuesta y no en un endpoint aparte: la pantalla los
      // necesita para dibujar cada fila (el contador «4/6») y para componer el bullet, así que
      // dos llamadas serían dos estados que se pueden desincronizar por medio segundo.
      const attrs = await leerTodo(supabase, 'tn_atributos', (q) =>
        q.select('tn_id, atributo, valor').eq('store', store),
      );
      const atributos = {};
      for (const a of attrs || []) {
        const id = String(a.tn_id);
        (atributos[id] || (atributos[id] = {}))[a.atributo] = a.valor;
      }

      // Las medidas viajan en la MISMA respuesta que los atributos y por el mismo motivo: la fila
      // las necesita para el contador y para saber si queda trabajo. Tres llamadas serían tres
      // estados que se pueden desincronizar por medio segundo.
      const meds = await leerTodo(supabase, 'tn_medidas', (q) =>
        q.select('tn_id, talle, medida, valor').eq('store', store),
      );
      const medidas = {};
      for (const m of meds || []) {
        const id = String(m.tn_id);
        const porTalle = medidas[id] || (medidas[id] = {});
        (porTalle[m.talle || ''] || (porTalle[m.talle || ''] = {}))[m.medida] = m.valor;
      }

      return res.status(200).json({ ok: true, filas: data || [], atributos, medidas, puedePublicar });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'método no soportado' });

    const tnId = body.tn_id != null ? String(body.tn_id) : '';
    if (!tnId) return res.status(400).json({ error: 'falta tn_id' });
    const op = String(body.op || '');
    const ahora = new Date().toISOString();

    if (op === 'quitar') {
      if (!puedePublicar) return res.status(403).json({ error: 'Sacar una fila de la cola pide el permiso de aprobar.' });
      const { error } = await supabase.from('tn_descripciones').delete().eq('store', store).eq('tn_id', tnId);
      if (error) throw new Error(error.message);
      return res.status(200).json({ ok: true });
    }

    // El insumo lo carga el local: es la única op que NO pide `publicar`. Sin esto no hay
    // de dónde salga la tela, que es el dato que ni la foto ni Gestión Nube tienen.
    if (op === 'insumo') {
      const fila = {
        store,
        tn_id: tnId,
        nombre: body.nombre != null ? String(body.nombre) : null,
        insumo: String(body.insumo || '').trim() || null,
        insumo_por: yo,
        insumo_at: ahora,
        estado: String(body.insumo || '').trim() ? 'con-insumo' : 'sin-insumo',
        updated_at: ahora,
      };
      const { error } = await supabase.from('tn_descripciones').upsert(fila, { onConflict: 'store,tn_id' });
      if (error) throw new Error(error.message);
      return res.status(200).json({ ok: true });
    }

    // Qué prenda es, cuando TiendaNube no lo dice.
    //
    // 🔴 Medido el 27-ago-2026: hay DOS productos publicados cargados sólo como «NEW IN», sin
    // ninguna categoría de prenda. La pantalla no puede adivinarles la ficha — pero la persona que
    // tiene la prenda en la mano sí sabe qué es, y bloquearla hasta que alguien arregle la
    // categoría en la tienda es dejar el producto mudo por algo que no depende de ella.
    //
    // ⚠️ La categoría de TiendaNube le sigue GANANDO a esto en la pantalla: si mañana alguien se
    // la pone, la familia sale de ahí y se corrige sola. Esto es el piso, no el techo.
    if (op === 'familia') {
      const familia = String(body.familia || '');
      if (!FAMILIAS[familia]) return res.status(400).json({ error: `familia desconocida: ${familia}` });
      const fila = { store, tn_id: tnId, familia, updated_at: ahora };
      if (body.nombre != null) fila.nombre = String(body.nombre);
      const { error } = await supabase.from('tn_descripciones').upsert(fila, { onConflict: 'store,tn_id' });
      if (error) throw new Error(error.message);
      return res.status(200).json({ ok: true, familia });
    }

    // La ficha de atributos la carga el local, igual que el insumo: elegir de una lista es
    // gratis y reversible, y es el dato del que sale el bullet. Tampoco pide `publicar`.
    //
    // Un atributo por llamada y no la ficha entera a propósito: son 6 desplegables y se guarda
    // al elegir cada uno. Un botón «Guardar» que junta los seis es un botón que alguien no
    // aprieta, y ahí se pierde la carga de un producto entero.
    if (op === 'atributos') {
      const familia = String(body.familia || '');
      const atributo = String(body.atributo || '');
      if (!FAMILIAS[familia]) return res.status(400).json({ error: `familia desconocida: ${familia}` });
      if (!ATRIBUTOS[atributo]) return res.status(400).json({ error: `atributo desconocido: ${atributo}` });

      const valor = String(body.valor == null ? '' : body.valor).trim();

      // Vacío = lo destildaron. Se borra la fila en vez de guardar '' — un valor vacío contaría
      // como cargado en el `4/6` y saldría en cualquier `group by` como una categoría más.
      if (!valor) {
        const { error } = await supabase
          .from('tn_atributos')
          .delete()
          .eq('store', store)
          .eq('tn_id', tnId)
          .eq('atributo', atributo);
        if (error) throw new Error(error.message);
        return res.status(200).json({ ok: true, valor: null });
      }

      // 🔴 La lista cerrada la chequea el SERVIDOR, no el `<select>`. Un desplegable es una
      // comodidad del que carga; lo único que separa una lista cerrada de un campo de texto
      // —y con eso, un catálogo que se puede sumar de uno que no— es este `if`.
      // La palabra PROPUESTA: el escape para lo que no está en ninguna lista.
      //
      // 🔴 Pide `propuesto: true` EXPLÍCITO. Sin eso, el guard es el de siempre — un valor mal
      // escrito que llegue por cualquier otro camino se sigue rechazando, y ése es todo el punto
      // de la lista cerrada. La válvula tiene que ser un gesto, no un agujero.
      //
      // ⛔ Y no se publica: `bulletsDe` saltea lo que `esValor` rechaza, así que la palabra queda
      // guardada y NO sale a la ficha hasta que entre al diccionario. Es texto que lee una
      // clienta: un error de tipeo ⛔ no puede llegar solo a la tienda.
      let valorFinal = valor;
      if (!esValor(familia, atributo, valor)) {
        if (body.propuesto !== true) {
          return res.status(400).json({ error: `«${valor}» no es un valor de ${atributo} para ${familia}` });
        }
        if (ATRIBUTOS[atributo].libre) {
          return res.status(400).json({ error: `${atributo} es un campo libre: no hace falta proponer nada` });
        }
        valorFinal = normalizarPropuesta(valor);
        if (!esPalabraPropuesta(valorFinal)) {
          return res.status(400).json({ error: `«${valor}» no tiene forma de etiqueta: una o dos palabras, sin signos` });
        }
      }
      if (atributo === 'detalle' && valor.length > MAX_DETALLE) {
        return res.status(400).json({ error: `el detalle tiene ${valor.length} caracteres y el máximo es ${MAX_DETALLE}` });
      }

      const { error } = await supabase
        .from('tn_atributos')
        .upsert({ store, tn_id: tnId, atributo, valor: valorFinal, por: yo, at: ahora }, { onConflict: 'store,tn_id,atributo' });
      if (error) throw new Error(error.message);

      // 🔑 La familia se guarda en la cola en cada carga. El servidor no ve las categorías de
      // TiendaNube —las tiene el navegador, que ya bajó el catálogo— y sin esto el paso que
      // publica no sabría contra qué lista componer el bullet. `nombre` sólo si vino: pisarlo
      // con null dejaría la cola sin nombre para el que la abra después.
      const cola = { store, tn_id: tnId, familia, updated_at: ahora };
      if (body.nombre != null) cola.nombre = String(body.nombre);
      const { error: eCola } = await supabase.from('tn_descripciones').upsert(cola, { onConflict: 'store,tn_id' });
      if (eCola) throw new Error(eCola.message);

      return res.status(200).json({ ok: true, valor: valorFinal });
    }

    // Las medidas las carga el local con la prenda apoyada y la cinta en la mano, en el mismo
    // momento que la ficha — por eso viven en la misma pantalla y piden el mismo permiso, no el de
    // publicar. Una medida por llamada y se guarda al tipear, igual que los atributos: un botón
    // «Guardar» que junta doce números es un botón que alguien no aprieta.
    if (op === 'medida') {
      const familia = String(body.familia || '');
      const medida = String(body.medida || '');
      const talle = String(body.talle || '');
      const ficha = body.ficha && typeof body.ficha === 'object' ? body.ficha : {};
      if (!FAMILIAS[familia]) return res.status(400).json({ error: `familia desconocida: ${familia}` });

      // 🔴 El servidor vuelve a preguntar qué se le mide a esta prenda. Que el casillero no se
      // dibuje es una comodidad del que carga: un top sin mangas no tiene largo de manga, y si
      // esto no estuviera, un pedido por otro camino lo guardaría igual.
      if (!esMedida(familia, medida, ficha)) {
        return res.status(400).json({ error: `${medida} no es una medida de ${familia}` });
      }

      const valor = String(body.valor == null ? '' : body.valor).trim();

      // Vacío = lo borraron. Se saca la fila en vez de guardar '': un vacío contaría como
      // contestada y saldría en cualquier `group by` como una categoría más.
      if (!valor) {
        const { error } = await supabase
          .from('tn_medidas')
          .delete()
          .eq('store', store)
          .eq('tn_id', tnId)
          .eq('talle', talle)
          .eq('medida', medida);
        if (error) throw new Error(error.message);
        return res.status(200).json({ ok: true, valor: null });
      }

      // 🔴 Un número o la palabra «estira», y nada más. Y el largo NO admite «estira»: es la regla
      // de Bruno —«si elastiza mucho no se mide la medida que elastiza, pero se mide el largo»—
      // hecha imposible de romper, y la cierra el núcleo, no este `if`.
      if (!esValorDeMedida(medida, valor)) {
        return res.status(400).json({ error: `«${valor}» no es una medida válida de ${medida}` });
      }

      const { error } = await supabase
        .from('tn_medidas')
        .upsert({ store, tn_id: tnId, talle, medida, valor, por: yo, at: ahora }, { onConflict: 'store,tn_id,talle,medida' });
      if (error) throw new Error(error.message);

      // La familia se guarda en la cola igual que en `atributos`, y por el mismo motivo: el
      // servidor no ve las categorías de TiendaNube.
      const cola = { store, tn_id: tnId, familia, updated_at: ahora };
      if (body.nombre != null) cola.nombre = String(body.nombre);
      const { error: eCola } = await supabase.from('tn_descripciones').upsert(cola, { onConflict: 'store,tn_id' });
      if (eCola) throw new Error(eCola.message);

      return res.status(200).json({ ok: true, valor });
    }

    // «Esta prenda no lleva tabla de medidas», con su motivo.
    //
    // 🔴 Sin esta salida, las elastizadas se quedan en la cola para siempre y una cola que nunca
    // baja a cero deja de mirarse. Medido el 1-sep-2026: 60 de las 111 prendas sin medidas hablan
    // de una tela que estira. El motivo es de lista cerrada —no texto libre— porque «cuánto del
    // catálogo no lleva medidas por elastizado» tiene que poder sumarse.
    if (op === 'sin-medidas') {
      const motivo = body.motivo == null ? '' : String(body.motivo).trim();
      if (motivo && !MOTIVOS_SIN_MEDIDAS.includes(motivo)) {
        return res.status(400).json({ error: `motivo desconocido: ${motivo}` });
      }
      const fila = {
        store,
        tn_id: tnId,
        updated_at: ahora,
        sin_medidas: motivo || null,
        sin_medidas_por: motivo ? yo : null,
        sin_medidas_at: motivo ? ahora : null,
      };
      if (body.nombre != null) fila.nombre = String(body.nombre);
      const { error } = await supabase.from('tn_descripciones').upsert(fila, { onConflict: 'store,tn_id' });
      if (error) throw new Error(error.message);
      return res.status(200).json({ ok: true, motivo: motivo || null });
    }

    if (!puedePublicar) return res.status(403).json({ error: 'Esta acción pide el permiso de aprobar y publicar.' });

    if (op === 'borrador') {
      const b = body.borrador;
      // ⛔ Se valida la FORMA acá aunque la pantalla ya haya validado: el handler es la
      // frontera, y un borrador que no es un objeto con bullets rompería la pantalla del
      // que lo abra después, no la del que lo guardó.
      if (!b || typeof b !== 'object' || typeof b.parrafo !== 'string' || !Array.isArray(b.bullets)) {
        return res.status(400).json({ error: 'borrador inválido: se espera {parrafo, bullets:[{etiqueta,texto}]}' });
      }
      const fila = {
        store,
        tn_id: tnId,
        nombre: body.nombre != null ? String(body.nombre) : null,
        borrador: Array.isArray(b.chivatos) ? { ...b, chivatos: await conDiceReal(supabase, store, tnId, b.chivatos) } : b,
        estado: 'borrador',
        // Un borrador nuevo desaprueba lo que hubiera: si no, quedaría aprobado un texto
        // que nadie leyó, con la firma de quien aprobó el anterior.
        aprobado_por: null,
        aprobado_at: null,
        updated_at: ahora,
      };
      const { error } = await supabase.from('tn_descripciones').upsert(fila, { onConflict: 'store,tn_id' });
      if (error) throw new Error(error.message);
      return res.status(200).json({ ok: true });
    }

    if (op === 'aprobar') {
      // ⛔ No se aprueba lo que no está: sin borrador guardado, aprobar sellaría una firma
      // sobre nada y la fila diría "listo para publicar" con el campo vacío.
      const { data, error: e1 } = await supabase
        .from('tn_descripciones')
        .select('borrador')
        .eq('store', store)
        .eq('tn_id', tnId)
        .maybeSingle();
      if (e1) throw new Error(e1.message);
      if (!data || !data.borrador) return res.status(400).json({ error: 'no hay borrador guardado para aprobar' });
      const { error } = await supabase
        .from('tn_descripciones')
        .update({ estado: 'aprobado', aprobado_por: yo, aprobado_at: ahora, updated_at: ahora })
        .eq('store', store)
        .eq('tn_id', tnId);
      if (error) throw new Error(error.message);
      return res.status(200).json({ ok: true });
    }

    // 🆕 `revisar` es `publicar` con el aprobado adentro del mismo gesto: la pantalla de revisión
    // manda el texto que la persona tiene delante, se guarda, se aprueba y sale. De acá para abajo
    // ⛔ no hay ninguna diferencia entre las dos ops — el HTML se compone de lo que quedó GUARDADO.
    if (op === 'publicar' || op === 'revisar') {
      // Se conserva la prosa vieja sin marcar (y los `<img>` que vengan con ella) salvo que
      // quien revisa lo haya visto en pantalla y lo haya destildado. Sin default destructivo.
      const conservarResiduo = body.conservarResiduo !== false;
      const sobre = req.headers && req.headers['x-monitor-auth'];
      if (!sobre) return res.status(400).json({ error: 'Falta la credencial para hablar con el catálogo.' });

      if (op === 'revisar') {
        const motivo = await guardarYAprobar({ supabase, store, tnId, yo, ahora, nombre: body.nombre, borrador: body.borrador });
        if (motivo) return res.status(400).json({ error: motivo });
      }

      // ⛔ Sólo sale a la tienda un borrador APROBADO. El HTML se arma acá, del borrador
      // guardado — no de lo que mande el navegador: lo que se aprobó es lo que se publica.
      const { data: fila, error: eFila } = await supabase
        .from('tn_descripciones')
        .select('borrador, estado, familia, sin_medidas')
        .eq('store', store)
        .eq('tn_id', tnId)
        .maybeSingle();
      if (eFila) throw new Error(eFila.message);
      if (!fila || !fila.borrador) return res.status(400).json({ error: 'no hay borrador guardado' });
      if (fila.estado !== 'aprobado') {
        return res.status(400).json({ error: `sólo se publica un borrador aprobado (esta fila está en «${fila.estado}»)` });
      }

      // 🔑 Los bullets se componen ACÁ, desde la ficha guardada — no vienen del borrador ni del
      // navegador. Es la misma razón por la que el párrafo sale del borrador guardado: lo que se
      // publica tiene que ser lo que está en la base, y no lo que la pantalla creía tener.
      // La familia se guarda en la fila (`op:'atributos'`) porque el servidor no ve las
      // categorías de TiendaNube y sin ella no sabría qué lista mirar.
      const { data: attrs, error: eAttrs } = await supabase
        .from('tn_atributos')
        .select('atributo, valor')
        .eq('store', store)
        .eq('tn_id', tnId);
      if (eAttrs) throw new Error(eAttrs.message);
      const cargados = Object.fromEntries((attrs || []).map((a) => [a.atributo, a.valor]));
      // 🔴 SIN TELA NO SALE A LA TIENDA (decisión de Bruno, 4-sep-2026). El freno vive acá y no
      // sólo en la pantalla por el mismo motivo que la lista cerrada: un botón escondido es una
      // comodidad, no un candado. Y `no identifico` cuenta como sin tela: es la prenda que hay
      // que volver a mirar, no una que se puede publicar a medias.
      if (sinTela(cargados)) {
        return res.status(400).json({ error: 'Sin tela cargada no se publica: la tela decide los cuidados de la prenda.' });
      }
      const bullets = bulletsDe(fila.familia, cargados);
      // Los cuidados se componen acá, desde la tela guardada, igual que los bullets y la tabla.
      const cuidados = cuidadosDe(cargados);

      // 🆕 El PIE DE MARCA sale de la orden de compra por la que entró el producto, ⛔ no de un
      // campo que alguien carga: producción propia es «la OC cuyo proveedor es la marca misma».
      // El cruce va por NOMBRE, que es lo que las dos puntas comparten —medido: con igualdad
      // insensible a mayúsculas cruzan 218 de los 220 que cruzan normalizando, y los 2 que se
      // pierden son pañuelos, que están fuera de alcance—.
      // 🔴 Si esto falla, el pie ⛔ no sale y la descripción se publica igual: es una línea de más,
      // ⛔ no un motivo para no publicar.
      let proveedores = [];
      try {
        const { data: lin } = await supabase
          .from('recepcion_linea')
          .select('oc_ref')
          .eq('store', store)
          .ilike('nombre', String(fila.nombre || '').trim());
        const refs = [...new Set((lin || []).map((l) => l.oc_ref).filter(Boolean))];
        if (refs.length) {
          const { data: ocs } = await supabase.from('recepcion_oc').select('proveedor_nombre').in('id', refs);
          proveedores = (ocs || []).map((o) => o.proveedor_nombre).filter(Boolean);
        }
      } catch {
        proveedores = [];
      }
      const pie = pieDe(store, proveedores);

      // La tabla de medidas se compone acá, con lo que está GUARDADO, igual que los bullets: lo
      // que manda el navegador no decide qué sale a la tienda.
      const { data: meds, error: eMeds } = await supabase
        .from('tn_medidas')
        .select('talle, medida, valor')
        .eq('store', store)
        .eq('tn_id', tnId);
      if (eMeds) throw new Error(eMeds.message);
      const porTalle = {};
      for (const m of meds || []) (porTalle[m.talle || ''] || (porTalle[m.talle || ''] = {}))[m.medida] = m.valor;
      // ⚠️ Los talles salen de las variantes, y el servidor ⛔ no ve el catálogo de TiendaNube:
      // los infiere de las claves que trae la tabla, que es lo que el navegador ya usó para
      // dibujar los casilleros. Una prenda sin talles guarda con la clave vacía.
      const tallesGuardados = tallesDe(Object.keys(porTalle));
      // 🔴 Si la prenda está marcada «no lleva tabla», ⛔ no se compone ninguna: es una respuesta,
      // no un olvido. Y una tabla vacía tampoco se compone, así que la que había queda intacta.
      const htmlTalles = fila.sin_medidas ? '' : htmlDeMedidas(fila.familia, cargados, tallesGuardados, porTalle);

      // 1. Leer la descripción FRESCA de TiendaNube. No sale del audit, que está cacheado: lo
      //    que se lee acá es lo que se va a respaldar y lo que se va a comparar antes de pisar.
      const rLeer = await fetch(`${CATALOGO}?store=${store}&accion=descripcion&productId=${encodeURIComponent(tnId)}`, {
        headers: { 'x-monitor-auth': sobre },
      });
      const dLeer = await rLeer.json().catch(() => ({}));
      if (!rLeer.ok || !dLeer.ok) {
        return res.status(502).json({ error: dLeer.error || `No se pudo leer la descripción en TiendaNube (${rLeer.status})` });
      }
      const actual = typeof dLeer.html === 'string' ? dLeer.html : '';

      // 2. Componer. Una sola vez y en un lugar solo (`lib/tn-desc/bloques.core.js`).
      const nuevo = componer(actual, generarHtml({ parrafo: fila.borrador.parrafo, bullets, tip: fila.borrador.tip, cuidados, pie }), { conservarResiduo, htmlTalles });
      if (!conservaLaTabla(actual, nuevo, htmlTalles)) {
        return res.status(500).json({ error: 'La composición se come la tabla de talles. No se escribió nada.' });
      }

      // 3. 🔴 EL RESPALDO VA PRIMERO, y tiene que CONFIRMAR. Si esto falla, se corta acá: sin
      //    respaldo, escribir en la tienda destruye el único ejemplar del texto anterior.
      const { error: eResp } = await supabase
        .from('tn_descripciones')
        .update({ html_previo: actual, hash_previo: dLeer.hash, estado: 'escribiendo', error: null, updated_at: ahora })
        .eq('store', store)
        .eq('tn_id', tnId);
      if (eResp) return res.status(500).json({ error: `No se pudo guardar el respaldo, así que no se escribió en la tienda: ${eResp.message}` });

      // 4. Recién ahora, la tienda. `hashPrevio` es lo que hace el compare-and-swap del otro
      //    lado: si alguien la tocó entre la lectura y esto, muere en 409 sin escribir.
      let rEsc, dEsc;
      try {
        rEsc = await fetch(CATALOGO + `?store=${store}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-monitor-auth': sobre },
          // 🆕 `htmlTalles` viaja para que el catálogo sepa que REEMPLAZAR la tabla es a propósito:
          // sin esto su guard exige la vieja byte a byte y rebota (TOP MERY, 22-sep-2026).
          body: JSON.stringify({ accion: 'descripcion-prosa', productId: tnId, nuevo, hashPrevio: dLeer.hash, ...(htmlTalles ? { htmlTalles } : {}) }),
        });
        dEsc = await rEsc.json().catch(() => ({}));
      } catch (e) {
        dEsc = { error: e.message };
        rEsc = { ok: false, status: 0 };
      }

      // 5. Lo que pasó queda escrito, salga como salga. Una fila que no dice cuándo se
      //    escribió ni si se verificó es indistinguible de una que nunca se tocó.
      if (!rEsc.ok || !dEsc.ok) {
        const motivo = dEsc.error || `Error ${rEsc.status} al escribir en TiendaNube`;
        await supabase
          .from('tn_descripciones')
          .update({ estado: 'falla', error: motivo, updated_at: new Date().toISOString() })
          .eq('store', store)
          .eq('tn_id', tnId);
        // El 409 se pasa tal cual: significa «alguien la tocó, volvé a mirarla», y es lo único
        // que quien aprieta puede resolver (recargar y republicar). No es un error nuestro.
        return res.status(rEsc.status === 409 ? 409 : 502).json({ ok: false, error: motivo, hashActual: dEsc.hashActual || null });
      }

      const fin = new Date().toISOString();
      const { error: eFin } = await supabase
        .from('tn_descripciones')
        .update({
          html_escrito: typeof dEsc.escrito === 'string' ? dEsc.escrito : null,
          verificado: !!dEsc.verificado,
          estado: 'escrito',
          escrito_at: fin,
          error: dEsc.verificado ? null : 'El PUT dio 200 pero la relectura no coincide.',
          updated_at: fin,
        })
        .eq('store', store)
        .eq('tn_id', tnId);
      if (eFin) throw new Error(eFin.message);

      return res.status(200).json({ ok: true, verificado: !!dEsc.verificado, conservarResiduo });
    }

    return res.status(400).json({ error: `op desconocida: ${op || '(vacía)'}` });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
