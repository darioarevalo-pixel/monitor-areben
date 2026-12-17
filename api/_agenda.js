// "Agenda operativa": qué corre HOY. Tablas `agenda_promos`, `agenda_items` y `agenda_hechos`.
//
//   GET  ?recurso=agenda                                    → { ok, promos, items, hechos, puede }
//   POST { recurso:'agenda', action:'guardar-promo', promo }
//   POST { recurso:'agenda', action:'borrar-promo', id }
//   POST { recurso:'agenda', action:'guardar-item', item }
//   POST { recurso:'agenda', action:'borrar-item', id }
//   POST { recurso:'agenda', action:'marcar', id, fecha, nota }
//   POST { recurso:'agenda', action:'desmarcar', id, fecha }
//   POST { recurso:'agenda', action:'ingreso', nombre, fecha, puerta, marca }      → siembra
//   POST { recurso:'agenda', action:'condicion', nombre, fecha, cambio, marca }    → siembra
//
// ⛔ Archivo `_`: NO es una ruta, entra por `api/datos.js` con `?recurso=agenda`. El plan Hobby de
// Vercel admite 12 funciones y hay 9 usadas. Si alguien crea `api/agenda.js` "por prolijidad",
// **frena todos los deploys sin error visible**: Vercel sigue sirviendo la versión anterior y no
// avisa. Ya pasó una vez.
//
// # Tres cosas que van escritas porque su ausencia se leería como un olvido
//
// 1. **No valida `store`.** Una promoción bancaria la define el banco, no BDI ni Zattia (ver el
//    encabezado del `.sql`). Que valga sólo para una marca se dice con la columna `marcas`, que es
//    una lista. El `Content-Type: application/json` del POST **sigue siendo obligatorio**: sin él
//    Vercel no parsea el cuerpo y el síntoma sería "falta id" en vez de un error de formato.
// 2. **No usa `puedeVer` en el GET.** La agenda la ve todo el equipo — es la contracara de que
//    exista: una promo que no le llega a quien cobra no sirve. `agenda` está en `KEYS_SIN_PERMISO`.
// 3. **`autor` sale de `perfil.name`, NUNCA del body.** Si viajara del cliente, cualquiera podría
//    firmar como otro. Vale igual para el `usuario` del tilde.
//
// # Lo único que se escribe SIN el sub es el tilde
//
// Cargar un pendiente es de gerencia; marcarlo hecho es de quien lo hace. El alcance del tilde no
// sale de un permiso sino del **destino**, que se filtra acá y no en la pantalla: si filtrara sólo
// la pantalla, un pendiente ajeno igual encendería el badge del menú.
import { createClient } from '@supabase/supabase-js';
import { del, list, put } from '@vercel/blob';
import { equipoDelPadron, exigirUsuario } from './_auth.js';
import { esAdmin, marcasConAcceso } from '../lib/permisos.core.js';
import { aplicaEn, esFechaIso, motivoReglaInvalida } from '../lib/agenda/reglas.core.js';
// El "¿a quién le llega?" ya estaba resuelto para las novedades y es exactamente la misma pregunta.
// Se importa de su carpeta en vez de mudarlo a `lib/`: mover el archivo tocaría cuatro archivos de
// Novedades, que es código compartido, y la ruta rara cuesta menos que el conflicto.
import { esParaMi, normalizarDestino } from '../lib/novedades/destino.core.js';
import { CLAVES_PUERTA, moldeCorreEnMarca, puertaDeTipo } from '../lib/agenda/puertas.core.js';
// Las plantillas de siembra y su EJE. Desde el 29-ago-2026 son **dos** —el ingreso de mercadería y
// la sesión de fotos— y este handler no sabe decir «ingreso»: lee cuál es la plantilla, cuál es su
// eje y qué rango de días admite. La lista blanca vive en `plantillas.core.js` porque la pantalla
// la necesita tipada y el handler la necesita en `.js`. Ver su encabezado.
import { CLAVES_PLANTILLA, clavesDeEje, ejeValeEnMarca, esClavePlantilla, hechoYaPaso, moldeCorreEnEje, offsetDeMolde, PLANTILLAS, plantillaDe } from '../lib/agenda/plantillas.core.js';
// El techo. Va acá y no en la pantalla por lo mismo que el destino: un pendiente que se
// filtra sólo al dibujar igual enciende el badge y sigue viajando en el JSON.
import { esDeArriba, veLoDeArriba } from '../lib/agenda/jerarquia.core.js';
import { avisar, faltaParaMandar, guardarSuscripcion, suscripcionValida } from './_push.js';
import { armarCorreoDiario, hoyAR } from '../lib/agenda/correo-diario.core.js';
import { avisosAlTildar, quienesSeEnteran } from '../lib/agenda/aviso-terminado.core.js';
import { incidencias } from './_incidencias.js';
import { cuerpoTarea } from '../lib/agenda/aviso-texto.core.js';
import { textoDeRespuesta } from './_tn-desc-ia.js';
import { SISTEMA as SISTEMA_MEJORAR, descripcionLimpia, respuestaLimpia } from '../lib/agenda/mejorar.core.js';
import { promosProducto } from './_promos-producto.js';
import { companerasDe, perfilDe } from '../lib/agenda/celular-compartido.core.js';
import { EQUIPO } from '../lib/agenda/correo-diario.core.js';
import { pedirAvisoInterno } from '../lib/mailer/aviso.core.js';
import { esVerificarStock, paraContar, tildesQueValen } from '../lib/alertas/verificar-stock.core.js';
import { CAMPO_NO_ENCONTRADO } from '../lib/alertas/agenda-no-encontrado.core.js';
import { contarStock } from './_verificar-stock.js';
import { CAMPO as CAMPO_PREGUNTA, conRespuesta, preguntaDeItem } from '../lib/agenda/pregunta-ingreso.core.js';

/**
 * Siempre la base de BDI, tenga la sesión la marca que tenga. No es un descuido: acá no hay marca.
 * Además Zattia no tiene service key. Mismo criterio que `_sistema.js`.
 */
function cfgMaestra() {
  return {
    url: process.env.SUPABASE_URL || 'https://srqzzffmiiescffabtlc.supabase.co',
    key: process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY,
  };
}

/** Cargar es cross-marca: tildado en cualquiera de las dos alcanza, porque esto no tiene marca. */
function puedeCargar(perfil) {
  return marcasConAcceso(perfil, 'agenda.cargar', ['bdi', 'zattia']).length > 0;
}

/**
 * ¿Le sirve a esta persona algo marcado para `marcas`?
 *
 * 🔑 **`marcas` vacío es LAS DOS**, no ninguna — una promoción la define el banco y lo normal es que
 * valga para todo lo que se cobre en ese mostrador. Leerlo al revés escondería la mayoría.
 *
 * ⚠️ Las marcas de la persona salen de `marcasConAcceso` y **no de `perfil.cuenta` a secas**: `cuenta`
 * contesta otra pregunta —¿está clavado a una marca?— y da vacío para todo el que puede cambiar de
 * marca en el header. Ese atajo es el que dejó Canjes roto una vez.
 */
function esDeMisMarcas(marcas, mias) {
  const lista = marcas || [];
  return lista.length === 0 || lista.some((m) => mias.includes(m));
}

const MEDIOS = ['credito', 'debito', 'app', 'qr', 'transferencia'];
const CANALES = ['mostrador', 'web'];
const MARCAS = ['bdi', 'zattia'];
const CLASES = ['pendiente', 'aviso'];

/**
 * Cuántos ítems puede sembrar la puerta en un día. Es un techo de **cordura** —para que un bucle no
 * llene la Agenda—, ⛔ no una regla de uso: no está para racionarle el trabajo a nadie.
 *
 * 🔴 **Estaba en 60 y lo chocó el uso normal el 1-sep-2026.** Ese día el webhook de Ingresos empezó
 * a mandar en vivo y entraron **11 órdenes**; contestar la puerta de cada una siembra **6 pasos**,
 * y el tope cuenta además los clones de sesión de fotos: 60 de ingreso + 8 de sesión = **68**, así
 * que la 11ª pregunta contestada devolvió «se llegó al tope» — un mensaje que no dice ni cuántos
 * van ni qué hacer, sobre un día de trabajo perfectamente normal.
 *
 * 300 deja lugar a un día como aquél cuatro veces, y sigue siendo dos órdenes de magnitud menos que
 * lo que dejaría un bucle. ⚠️ **Un tope que frena el uso normal no protege: enseña a ignorarlo** —
 * y éste, además, frenaba de rebote a la otra plantilla.
 */
const TOPE_SEMBRADO_DIARIO = 300;

/** 💾 La copia de cada noche: dónde va y cuántas se guardan (una por día). */
const CARPETA_COPIAS = 'respaldos/agenda/';
const COPIAS_AGENDA = 30;

const CAMPOS =
  'id, banco, medio, beneficio, regla, desde, hasta, condiciones, pasos, canales, marcas, activa, autor, created_at';

// 🔑 `datos` es lo accesorio del ítem, y las columnas de al lado son proyecciones para filtrar y
// ordenar: un campo nuevo viaja por ahí **sin migración**. Estuvo en la tabla desde el día uno y
// vacía; la primera que la usa es `arrastra`.
const CAMPOS_ITEM =
  'id, clase, titulo, cuerpo, regla, destino, marcas, manual_id, activo, datos, autor, created_at';

const CAMPOS_HECHO = 'item_id, fecha, usuario, nota, hecho_at';

/** Los días de acuse que viajan en el GET **de todos los ítems**. Espejo de `lib/agenda/tipos.ts`. */
const DIAS_CUMPLIMIENTO = 30;

/**
 * Hasta dónde va la cola vieja del acuse, **sólo de los ítems que arrastran**. Espejo de
 * `DIAS_ARRASTRE` en `lib/agenda/tipos.ts`.
 *
 * 🔴 **Los dos lados o ninguno.** `ocurrenciaAbierta()` mira hacia atrás exactamente este número de
 * días; si el GET mandara menos, el navegador vería una ocurrencia vieja sin tilde y la llamaría
 * pendiente cuando en realidad el tilde existe y no viajó. Un rojo que no se puede apagar.
 */
const DIAS_ARRASTRE = 120;

/**
 * ¿Vino un número, o vino la ausencia de uno?
 *
 * 🔴 ⛔ **`Number(null)` es `0`, no `NaN`**, así que un `Number.isFinite(Number(x))` a secas
 * convierte «vacío» en «cero». En `arrastraDias` eso sería «vence el mismo día» en vez de «sin
 * tope»: el renglón que desaparece antes de que nadie lo vea. Por eso `null`, `undefined` y `''`
 * se descartan a mano.
 *
 * ⚠️ Lo mismo valía para `offsetDias` y estaba vivo: el formulario devuelve `null` en todo lo que no
 * es molde, así que **cada guardado a mano le escribía `offsetDias: 0` a un ítem que no lo tiene**.
 * Se vio en producción el 25-ago, releyendo la pasada de Tienda Nube después de ponerle el tope. Es
 * inerte —sólo lo miran los moldes, y ahí 0 es el default— pero es basura escrita en `datos` y es la
 * misma trampa, así que se tapa en el mismo lugar.
 */
function numeroDado(v) {
  if (v === null || v === undefined || v === '') return false;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0;
}

/**
 * Las fotos de un pendiente: URLs públicas del Blob, de la carpeta `agenda/`, sin repetir y con
 * tope. 🔴 Lo que no es nuestro se tira: una URL de afuera dibujada en el «Hoy» del equipo sería
 * una imagen que nadie del Monitor subió.
 */
const MAX_FOTOS = 10;
const RX_FOTO_AGENDA = /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/agenda\/[^\s?#]+$/i;
function fotosDe(v) {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((u) => typeof u === 'string' && RX_FOTO_AGENDA.test(u)))].slice(0, MAX_FOTOS);
}

/**
 * De qué **hecho** salió un renglón copiado por un evento, o `null` si se cargó a mano.
 *
 * 🔑 El dato para agrupar ya se escribía —`datos.de` y la clave de idempotencia— desde el
 * 24-ago-2026, *«para el día que la pantalla quiera agrupar por hecho»*. Lo que faltaba era que
 * llegara al navegador, y desde el 29-ago se escribe además `datos.hecho` con el nombre y la fecha.
 *
 * ⚠️ **Los clones anteriores a esa fecha no lo traen**, así que se lee de la clave: en tres de las
 * cuatro plantillas es `fecha·nombre`. Cuando ni eso —la sesión de fotos usa el id de la sesión, que
 * es opaco— se cae al nombre crudo y a la fecha del propio renglón. 🔑 Un grupo con nombre feo se
 * arregla mirando; un renglón que no entra en ningún grupo **desaparece de la pantalla**, y ése es
 * el modo de falla que no se puede tener.
 */
function hechoDelClon(datos, regla) {
  if (!datos || !datos.de) return null;
  const p = plantillaDe(datos.de);
  if (!p) return null;
  const clave = String(datos[p.campoClave] || '');
  const guardado = datos.hecho && typeof datos.hecho === 'object' ? datos.hecho : null;
  const partida = /^(\d{4}-\d{2}-\d{2})·(.+)$/.exec(clave);
  const suya = regla && regla.tipo === 'unica' ? regla.fecha : null;
  return {
    evento: p.key,
    clave,
    nombre: (guardado && guardado.nombre) || (partida ? partida[2] : clave),
    fecha: (guardado && guardado.fecha) || (partida ? partida[1] : suya) || null,
  };
}

/**
 * El día de hoy en UTC, que es el reloj del servidor.
 *
 * 🔴 **No es el día de la persona**, y por eso acá se usa sólo para poner topes holgados —la ventana
 * del acuse, el techo de "no se tilda el futuro"—, nunca para decidir qué se ve. A las 21:00 de
 * Argentina esto ya devuelve mañana. El día que se muestra lo manda el navegador.
 */
function hoyUtc() {
  return new Date().toISOString().slice(0, 10);
}

/** `fecha + n` días, en ISO. Sólo para correr los topes; la aritmética fina vive en el motor. */
function masDias(fecha, n) {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Una lista de strings de un catálogo cerrado, sin repetidos. Devuelve `null` si trae basura. */
function listaDe(v, validos) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) return null;
  const out = [...new Set(v.map(String))];
  return out.every((x) => validos.includes(x)) ? out : null;
}

/**
 * El beneficio, validado por rama.
 *
 * Los tres se cobran distinto y por eso no se aplanan en un `pct` suelto. `tope` sólo existe en el
 * reintegro —es lo que el banco devuelve después, y sin tope el número no significa nada— y va
 * `null` cuando no lo hay, que no es lo mismo que cero.
 */
function normalizarBeneficio(b) {
  if (!b || typeof b !== 'object') return { error: 'Falta el beneficio.' };
  const pct = Number(b.pct);
  if (b.tipo === 'descuento' || b.tipo === 'reintegro') {
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) return { error: 'El porcentaje va entre 1 y 100.' };
    if (b.tipo === 'descuento') return { valor: { tipo: 'descuento', pct } };
    const tope = b.tope === null || b.tope === undefined || b.tope === '' ? null : Number(b.tope);
    if (tope !== null && (!Number.isFinite(tope) || tope <= 0)) return { error: 'El tope tiene que ser un monto.' };
    return { valor: { tipo: 'reintegro', pct, tope } };
  }
  if (b.tipo === 'cuotas') {
    const n = Number(b.n);
    if (!Number.isInteger(n) || n < 2 || n > 24) return { error: 'Las cuotas van de 2 a 24.' };
    return { valor: { tipo: 'cuotas', n, sinInteres: !!b.sinInteres } };
  }
  return { error: 'Tipo de beneficio desconocido (descuento, reintegro o cuotas).' };
}

/**
 * Sembrar la lista corta de un hecho: **clona los moldes de una plantilla** con su fecha.
 *
 * Las plantillas son dos —el ingreso de mercadería y la sesión de fotos— y este motor no sabe cuál
 * es cuál: lee de `plantillas.core.js` cuál es su eje, cómo se llama el hecho y qué días admite.
 *
 * 🔑 **Los renglones no están escritos acá y eso es el diseño.** Salen de los ítems marcados como
 * molde (`datos.plantilla`), que se cargan una vez con el mismo formulario de siempre: así la dueña
 * de cada paso —que cambia cuando cambia la gente— se edita en una pantalla y no en un deploy. Sin
 * moldes cargados no hace nada y lo dice, en vez de fingir que sembró.
 *
 * 🔑 **La idempotencia es por `clave`**, no por «ya corrió hoy»: el mismo hecho avisado dos veces
 * —el reintento de un webhook, alguien que aprieta dos veces— no puede duplicar los pendientes. La
 * clave se guarda en el campo que dice la plantilla (`datos.ingreso`, `datos.sesion`), y ⛔ no en
 * uno solo compartido: `datos.ingreso` ya está escrito en la base desde el 24-ago.
 *
 * 🔑 **El eje es obligatorio y no tiene default.** En el ingreso es la PUERTA: dos de los pasos —el
 * nombre y la descripción— cambian de dueña según por dónde entró el producto. En la sesión de
 * fotos es el ORIGEN: de quién es la sesión lo decide si vino de un ingreso, de una campaña o de un
 * faltante. Sembrar «todo» dejaría renglones con la dueña equivocada, que es peor que no sembrar:
 * nadie revisa un pendiente que ya tiene nombre puesto. Mismo criterio que el 503 de la puerta sin
 * secreto: **lo que falta cierra, no abre.**
 *
 * 🔑 **La MARCA también es obligatoria, y por el mismo motivo.** Un paso puede ser de una sola de
 * las dos: la descripción de una compra nacional la escribe **el local si es ropa de Zattia y nunca
 * si son fundas de BDI** (Bruno, 25-ago-2026). Sin saber la marca, esa regla no se puede decir con
 * un molde, así que faltando la marca **se cierra, no se abre**: 400. Se lee igual que el eje:
 * `marcas: []` en el molde quiere decir **las dos**, y por eso los pasos que no cambian se cargan
 * una sola vez.
 *
 * ⛔ **Ni el eje ni la marca entran en la clave de idempotencia.** El mismo ingreso es el mismo
 * ingreso: las dos son propiedades suyas, no parte de su identidad. Avisarlo dos veces con puertas
 * distintas es un error de quien avisa, y duplicar los renglones no lo arreglaría.
 *
 * Devuelve `{ creados, ya }`: `ya` cuenta el caso en que estaba sembrado y no se tocó nada.
 */
export async function sembrar(supabase, { plantilla, nombre, fecha, autor, eje, marca, clave: claveDada, ocRef }) {
  const p = plantillaDe(plantilla);
  // ⛔ Nunca la primera por descarte: una plantilla desconocida sembraría la lista de otro hecho.
  if (!p) {
    const trajo = String(plantilla === undefined || plantilla === null ? '' : plantilla).trim();
    return { error: `No sé qué es la plantilla «${trajo.slice(0, 40)}». Las plantillas son: ${CLAVES_PLANTILLA.join(', ')}.` };
  }

  const limpio = String(nombre || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80);
  if (!limpio) return { error: `Falta el nombre ${p.delHecho}.` };
  if (!esFechaIso(fecha)) return { error: `La fecha ${p.delHecho} tiene que ser YYYY-MM-DD.` };
  /*
    🔴 **El hecho vencido ⛔ no siembra, y lo DICE.** Lo piden las dos plantillas que cuelgan de una
    fecha que alguien tipeó y que se puede editar después: un lanzamiento firme de agosto y una
    promo bancaria de junio están los dos cargados en producción, y a los dos les alcanza con que
    alguien les corrija una coma para sembrar hoy una lista de pendientes con fechas viejas — la
    mitad fuera de la ventana de arrastre, o sea invisibles, y la otra mitad vencidos.

    ⚠️ **El silencio se leería como que sembró**, así que devuelve `{ error }` y ⛔ no `{ creados: 0 }`.
    Va ANTES de tocar la base, como el resto de las validaciones.

    ⛔ **El ingreso ⛔ NO lo lleva, y es una decisión**: la mercadería llega y a veces se avisa dos
    días después. Ahí el pendiente atrasado es exactamente lo que hay que ver.
  */
  if (p.noSiembraSiPaso && hechoYaPaso(fecha)) {
    return { error: `La fecha ${p.delHecho} ya pasó: no se sembró nada.` };
  }
  /*
    🔑 **El eje es obligatorio en la plantilla que TIENE eje, y ⛔ no existe en la que no.** El
    lanzamiento no tiene: sus once renglones tienen la misma dueña pase lo que pase. Y un eje que
    llega igual es un 400 que lo nombra, ⛔ no un dato que se descarta callado: el que lo mandó cree
    que va a filtrar algo.
  */
  if (!p.eje && eje !== undefined && eje !== null && eje !== '') {
    return { error: `${p.evento} no tiene eje: sacá «${String(eje).slice(0, 40)}».` };
  }
  if (p.eje && !p.eje.claves.includes(String(eje))) {
    return { error: `${p.eje.pide} (usá ${p.eje.claves.join(', ')}).` };
  }
  // 🔑 Nombra lo que trajo cuando trajo algo: el que llama desde afuera manda su vocabulario y el
  // error es a la vez el pedido, igual que el 400 de `tipo`. ⛔ Y no hay un mapa de marcas como el
  // de las puertas: `bdi` y `zattia` son los dos negocios y no son una traducción de nada.
  if (!MARCAS.includes(String(marca))) {
    const trajo = String(marca === undefined || marca === null ? '' : marca).trim();
    return {
      error: trajo
        ? `No conozco la marca «${trajo.slice(0, 40)}». Las marcas son: ${MARCAS.join(', ')}.`
        : `Falta de qué marca es ${p.elHecho} (usá ${MARCAS.join(', ')}).`,
    };
  }

  /*
    🆕 🔴 **Y el eje tiene que existir EN ESA MARCA** (1-sep-2026). Va acá y ⛔ no arriba porque
    necesita las dos cosas ya validadas: hasta este punto no se sabe si la marca es una marca.

    Bruno: *«bdi y zattia tienen compra nacional; la diferencia es que bdi tiene importado, y zattia
    tiene producción propia»*. La pantalla ya no dibuja la puerta imposible, pero **el guard vive
    acá igual**: la pregunta de la puerta se contesta con un POST, el webhook de Gerardo manda su
    propio vocabulario, y una puerta que en esa marca no existe siembra los pasos con la dueña de
    otro negocio. ⛔ Y se dice **distinto** que «esa puerta no existe»: la acción es otra —allá se
    corrigió un tipeo, acá se eligió la marca o la puerta equivocada.
  */
  if (p.eje && !ejeValeEnMarca(p.eje, eje, marca)) {
    const valen = clavesDeEje(p.eje, marca).map((k) => p.eje.rotulo(k)).join(', ');
    return { error: `«${p.eje.rotulo(eje)}» no existe en ${marca}. Ahí ${p.elHecho} entra por: ${valen}.` };
  }

  /*
    🔑 **La clave la puede dar el que llama, y cuando puede darla es MEJOR que la nuestra.** La del
    ingreso es `fecha·nombre` porque del otro lado no hay un identificador: el aviso de Gerardo trae
    lo que trae. La sesión de fotos SÍ tiene id propio y estable, y ésa es la diferencia que importa:
    **la fecha de una sesión se edita**, y con `fecha·nombre` mover la sesión un día sembraría los
    nueve renglones otra vez.
  */
  const clave = String(claveDada || '').trim() || `${fecha}·${limpio.toLowerCase()}`;

  const { data: existentes, error: eLeer } = await supabase.from('agenda_items')
    .select('id, clase, titulo, cuerpo, regla, destino, marcas, manual_id, datos, created_at');
  if (eLeer) throw new Error(eLeer.message);
  const todos = existentes || [];

  // Ya sembrado: no se toca nada. ⛔ Ni siquiera se re-crea lo que alguien haya borrado a mano —
  // borrar un renglón es una decisión, y volver a ponerlo sería discutírsela.
  if (todos.some((i) => i.datos && i.datos[p.campoClave] === clave)) return { creados: 0, ya: true };

  // 🔑 El tope cuenta los clones de **las dos** plantillas: es un techo de cordura sobre lo que la
  // Agenda puede recibir en un día, y partirlo por plantilla lo duplicaría sin querer.
  const hoy = hoyUtc();
  const esClon = (i) => !!(i.datos && (i.datos.de || CLAVES_PLANTILLA.some((k) => i.datos[plantillaDe(k).campoClave])));
  const sembradosHoy = todos.filter((i) => esClon(i) && String(i.created_at || '').slice(0, 10) === hoy).length;
  // 🔑 El mensaje dice los NÚMEROS. El anterior era «se llegó al tope» a secas: quien lo leía no
  // podía saber si le faltaba uno o cien, ni que lo que lo frenaba podía ser de otra plantilla.
  if (sembradosHoy >= TOPE_SEMBRADO_DIARIO) {
    return { error: `Se llegó al tope de listas sembradas por hoy: van ${sembradosHoy} de ${TOPE_SEMBRADO_DIARIO}, contando todas las plantillas. Mañana vuelve a cero.` };
  }

  const deLaPlantilla = todos.filter((i) => i.datos && i.datos.plantilla === p.key);
  if (!deLaPlantilla.length) return { error: `No hay ningún paso cargado como plantilla de ${p.evento}.` };

  // 🔑 El filtro por eje y por marca va **acá y no en la carga**: el molde de «descripción» de
  // producción propia no existe (ese paso no lleva renglón), y el de compra nacional está cargado
  // dos veces —el local para Zattia, Administración para BDI—. Las dos cosas se dicen cargando o no
  // cargando un molde, y las dos listas vacías quieren decir «todas».
  // ⚠️ La marca la contesta `moldeCorreEnMarca` y ⛔ no `esDeMisMarcas`, que es la de mirar: un
  // ingreso tiene UNA marca y una persona puede tener las dos. Están al lado y dicen cosas
  // distintas; el comentario de `puertas.core.js` explica por qué no son la misma función.
  const moldes = deLaPlantilla
    .filter((i) => (!p.eje || moldeCorreEnEje(i.datos[p.eje.campo], eje)) && moldeCorreEnMarca(i.marcas, marca))
    .sort((a, b) => (Number(a.datos.offsetDias) || 0) - (Number(b.datos.offsetDias) || 0) || String(a.titulo).localeCompare(String(b.titulo), 'es'));
  // Hay moldes, pero ninguno para esta combinación. ⚠️ Se dice distinto que «no hay moldes» porque
  // la acción es otra: allá hay que cargarlos, acá hay que revisar en qué puertas y en qué marcas
  // corren los que hay. 🔑 Y nombra **las dos**: con una sola, quien lo lea revisa la mitad
  // equivocada y concluye que la carga está bien.
  if (!moldes.length) {
    return {
      error: p.eje
        ? `Hay moldes cargados, pero ninguno corre para «${p.eje.rotulo(eje)}» en ${marca}.`
        : `Hay moldes cargados, pero ninguno corre en ${marca}.`,
    };
  }

  const filas = moldes.map((m, n) => ({
    id: `it${Date.now()}_${n}_${Math.random().toString(36).slice(2, 8)}`,
    clase: m.clase,
    // El prefijo es el agrupador, y es un prefijo a propósito: ⛔ no se escribe un motor de
    // agrupación hasta haberlo usado dos veces (decisión de Bruno, 24-ago-2026).
    titulo: `${limpio} · ${m.titulo}`,
    cuerpo: m.cuerpo,
    // Un día puntual: lo del ingreso pasa una vez. El molde dice a cuántos días del hecho, y en la
    // sesión de fotos ese número puede ser NEGATIVO: la modelo se busca 48 h antes. El rango lo
    // validó la carga (`offsetDeMolde`), así que acá se usa tal como está guardado.
    regla: { tipo: 'unica', fecha: masDias(fecha, Math.trunc(Number(m.datos.offsetDias) || 0)) },
    destino: m.destino,
    // 🔑 El clon nace **en la marca del hecho**, ⛔ no con las del molde: un molde sin marca corre
    // en las dos, pero el renglón que salió de un ingreso de BDI es de BDI y de nadie más. Sin
    // esto, los ocho pasos comunes caerían en las dos marcas y el que trabaja parado en Zattia
    // vería los pendientes de un ingreso de fundas.
    marcas: [marca],
    manual_id: m.manual_id || null,
    activo: true,
    // 🔑 El clon **arrastra**: es la razón de ser de esto. Un paso del lanzamiento que se evapora al
    // día siguiente es exactamente el que «se cae porque nadie lo mira». ⛔ Y NO es plantilla: si lo
    // fuera, el molde se clonaría a sí mismo en el próximo ingreso.
    // 🔑 El eje y la marca quedan en el clon aunque nada las lea todavía: son el ÚNICO rastro de
    // por qué este ingreso sembró nueve renglones y no diez. Sin ellas, «faltó el de la
    // descripción» no se puede contestar sin adivinar. ⛔ Ninguna entra en `clave`.
    datos: {
      arrastra: true,
      // De qué plantilla salió. Es lo que deja contar los clones sin adivinar por el campo de la
      // clave, y lo que va a leer el día que la pantalla quiera agrupar por hecho.
      de: p.key,
      [p.campoClave]: clave,
      // 🔑 **El nombre y la fecha del HECHO, para poder agruparlos después.** La clave sola no
      // alcanza: en la sesión de fotos es un id opaco, y en las otras tres es `fecha·nombre`, que
      // habría que partir con una regex para mostrarlo — o sea, adivinarle la forma a una llave que
      // existe para ser comparada, ⛔ no para ser leída. ⚠️ Va **al lado** de la clave y no adentro:
      // `datos[campoClave]` es la llave de idempotencia y ⛔ no se toca.
      hecho: { nombre: limpio, fecha },
      /*
        🆕 🔑 **De qué ORDEN salió, cuando el hecho fue una OC confirmada** (1-sep-2026, pedido de
        Bruno: *«si apretás la OC, que vaya a la OC para ver los productos»*). Es el id de
        `recepcion_oc` (`store:oc_id`), ⛔ no el rótulo: el rótulo es lo que se muestra y el id es lo
        que resuelve.

        ⚠️ **Sólo lo traen los clones sembrados desde la pregunta de la puerta**, ⛔ no los del
        alta a mano —ahí el nombre lo escribe una persona y puede no ser ninguna orden—. Los
        sembrados antes de hoy tampoco: la pantalla cae al rótulo, y por eso `recepciones` resuelve
        el `?oc=` contra el id **o** el rótulo. Preferir un dato que no existe a una migración de
        cien filas es la decisión, y el costo es una línea allá.
      */
      ...(ocRef ? { oc: String(ocRef) } : {}),
      ...(p.eje ? { [p.eje.campoClon]: eje } : {}),
      marca,
      // 🔑 El tope lo pone el MOLDE, no el disparador: el formulario del molde es el mismo que el
      // de una rutina, así que si alguien le carga «hasta N días» ahí, tiene que valer para lo que
      // siembre — una pantalla que ofrece un campo que después no viaja igual afirma algo que no
      // es cierto. Sin tope en el molde, el clon queda hasta que lo tilden, que es el caso normal
      // del ingreso: lo que tarda no se puede decir de antemano.
      ...(numeroDado(m.datos.arrastraDias) ? { arrastraDias: Math.trunc(Number(m.datos.arrastraDias)) } : {}),
    },
    autor,
    updated_at: new Date().toISOString(),
  }));

  const { error } = await supabase.from('agenda_items').insert(filas);
  if (error) throw new Error(error.message);
  return { creados: filas.length, ya: false };
}

/**
 * Sembrar desde OTRO handler, con la base maestra.
 *
 * 🔑 **Existe porque el 2º disparador no entra por una puerta: entra por una pantalla nuestra.** El
 * del ingreso lo avisa un sistema de afuera; la sesión de fotos se arma acá adentro, y el hecho que
 * la dispara es que alguien la haya creado. Así que quien tiene que llamar es `api/_solicitudes.js`,
 * que escribe en la base de su marca —y las de Zattia son otra base— mientras la Agenda vive siempre
 * en la maestra. Por eso el cliente lo abre esta función y ⛔ no viaja el del que llama.
 *
 * 🔴 **Nunca tira.** Sembrar es una consecuencia del guardado, no una condición: una sesión que no
 * se pudo guardar es un problema, una sesión guardada cuyos pasos no se sembraron es un aviso. El
 * que llama recibe `{ error }` y decide qué contar, ⛔ pero no pierde lo que la persona cargó.
 */
export async function sembrarEnMaestra(opts) {
  try {
    const cfg = cfgMaestra();
    if (!cfg.url || !cfg.key) return { error: 'Faltan credenciales de Supabase.' };
    return await sembrar(createClient(cfg.url, cfg.key), opts);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** Lee una consulta entera: Supabase corta en 1.000 filas sin avisar. */
async function todasLasFilas(q) {
  const out = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await q().range(i, i + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) return out;
  }
}

export default async function handler(req, res) {
  /*
    🔴 **La puerta del ingreso, y va ANTES de exigir la sesión.** La llama el sistema de Ingresos
    (`ingreso2.arebensrl.com`, que es de Gerardo y ni siquiera tiene SSO), así que del otro lado no
    hay ninguna sesión del Monitor: la llave es un secreto compartido.

    El orden de los guards es la mitad de la seguridad, como en `api/blob-upload.js`. Por eso:

     - **Sin `INGRESO_SECRETO` configurado, la puerta está CERRADA**, no abierta. Una variable que
       falta no puede significar «que pase cualquiera»: es el modo de falla que convierte un olvido
       de configuración en un endpoint público.
     - **Se compara antes de tocar la base.** Lo que no trae el secreto no cuesta una consulta.
     - **Lo único que puede hacer es sembrar la plantilla.** No elige destinatarios, no escribe
       texto libre más allá del nombre del ingreso (80 caracteres, sin saltos de línea) y tiene tope
       diario. Una puerta abierta a internet que pudiera crear cualquier ítem de la Agenda le
       escribe a todo el equipo.
  */
  /*
    📬 **EL CORREO DIARIO** (Darío, 18-oct-2026): quién del equipo operativo usó la Agenda hoy. Lo
    llama el reloj de Vercel (`vercel.json`, lunes a sábado) y por eso va ANTES de `exigirUsuario`:
    no hay sesión. Se defiende igual que la puerta del ingreso: **sin `CRON_SECRET` está cerrado
    (503)**, y Vercel manda ese secreto solo, como `Authorization: Bearer …`. Sólo lee y sólo le
    escribe a las casillas fijas (`MAIL_AGENDA_A`, @arebensrl.com por Mailer). El armado es
    `lib/agenda/correo-diario.core.js`. `&simulacro=1` lo devuelve sin mandarlo; `&fecha=` arma el de otro día.
  */
  if (req.method === 'GET' && String((req.query || {}).tarea || '') === 'correo-diario') {
    const esperado = process.env.CRON_SECRET || '';
    if (!esperado) return res.status(503).json({ error: 'El correo diario no está configurado (CRON_SECRET).' });
    if (String(req.headers.authorization || '') !== `Bearer ${esperado}`) return res.status(401).json({ error: 'no autorizado' });

    const cfgC = cfgMaestra();
    if (!cfgC.url || !cfgC.key) return res.status(500).json({ error: 'Faltan credenciales de Supabase.' });
    const sb = createClient(cfgC.url, cfgC.key);
    // `&fecha=` es para probar con un día que ya pasó; el reloj no la manda.
    const hoy = esFechaIso(String(req.query.fecha || '')) ? String(req.query.fecha) : hoyAR();
    try {
      // 🔴 Paginado: Supabase corta en 1.000 filas sin avisar, y la Agenda ya pasó las 500.
      const todas = async (q) => {
        const out = [];
        for (let i = 0; ; i += 1000) {
          const { data, error } = await q().range(i, i + 999);
          if (error) throw new Error(error.message);
          out.push(...(data || []));
          if (!data || data.length < 1000) return out;
        }
      };
      const items = await todas(() => sb.from('agenda_items').select('id, clase, titulo, regla, destino, marcas, activo, datos, created_at').order('id'));
      // Los tildes de HOY (la ocurrencia de hoy) y los que se pusieron hoy (lo que venía de antes).
      // El día de Argentina empieza a las 03:00 UTC.
      const hechos = await todas(() => sb.from('agenda_hechos').select('item_id, fecha, usuario, hecho_at')
        .or(`fecha.eq.${hoy},hecho_at.gte.${hoy}T03:00:00Z`).order('hecho_at'));
      const c = armarCorreoDiario({ hoy, items, hechos: tildesQueValen(hechos, items) });
      if (String(req.query.simulacro || '') === '1') return res.status(200).json({ ok: true, simulacro: true, asunto: c.asunto, texto: c.texto });

      const para = String(process.env.MAIL_AGENDA_A || 'darioarevalo@arebensrl.com').split(',').map((x) => x.trim()).filter(Boolean);
      const r = await pedirAvisoInterno({ url: process.env.MAILER_URL, key: process.env.MAILER_TICKET_KEY, fetch }, { para, asunto: c.asunto, html: c.html, texto: c.texto });
      if (!r.ok && !r.configurado) return res.status(503).json({ error: 'Falta la conexión con Mailer (MAILER_URL / MAILER_TICKET_KEY) en Vercel.' });
      if (!r.ok) return res.status(502).json({ error: r.motivo });
      return res.status(200).json({ ok: true, asunto: c.asunto, enviados: r.enviados, fallas: r.fallas });
    } catch (e) {
      return res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
    }
  }

  /*
    💾 **LA COPIA DE CADA NOCHE** (Darío, 26-oct-2026: «no tiene back up las tareas de la agenda»).
    Eliminar una tarea se lleva sus tildes (`on delete cascade`) y la base no guarda versiones: sin
    esto, lo borrado por error no vuelve. Las tres tablas enteras, una vez por día, al Blob
    (`respaldos/agenda/<día>-….json`), y se quedan las últimas `COPIAS_AGENDA`. Su propio reloj (03:30) y el
    mismo `CRON_SECRET` que el correo. ⚠️ Nombre con sufijo al azar: el Blob es público, y una
    dirección adivinable sería la agenda entera a la vista. ⛔ `respaldos/` no está en `FUENTES`
    de Archivos, así que esa pantalla ⛔ nunca la ofrece para eliminar.
    Para recuperar: listar `respaldos/agenda/` con el token del Blob y bajar el del día anterior.
  */
  if (req.method === 'GET' && String((req.query || {}).tarea || '') === 'respaldo') {
    const esperado = process.env.CRON_SECRET || '';
    if (!esperado) return res.status(503).json({ error: 'La copia no está configurada (CRON_SECRET).' });
    if (String(req.headers.authorization || '') !== `Bearer ${esperado}`) return res.status(401).json({ error: 'no autorizado' });

    const cfgR = cfgMaestra();
    if (!cfgR.url || !cfgR.key) return res.status(500).json({ error: 'Faltan credenciales de Supabase.' });
    const sb = createClient(cfgR.url, cfgR.key);
    try {
      const tablas = {};
      // Orden por la clave entera: paginando sobre una columna con empates se repiten o se saltean filas.
      tablas.agenda_items = await todasLasFilas(() => sb.from('agenda_items').select('*').order('id'));
      tablas.agenda_hechos = await todasLasFilas(() => sb.from('agenda_hechos').select('*').order('item_id').order('fecha'));
      tablas.agenda_promos = await todasLasFilas(() => sb.from('agenda_promos').select('*').order('id'));
      const dia = hoyAR();
      const conToken = process.env.BLOB_READ_WRITE_TOKEN ? { token: process.env.BLOB_READ_WRITE_TOKEN } : {};
      await put(`${CARPETA_COPIAS}${dia}.json`, JSON.stringify({ dia, hecho: new Date().toISOString(), tablas }), {
        access: 'public', contentType: 'application/json', addRandomSuffix: true, ...conToken,
      });
      // Se quedan las más nuevas: el nombre empieza por el día, así que el orden alfabético es el de las fechas.
      const { blobs } = await list({ prefix: CARPETA_COPIAS, limit: 1000, ...conToken });
      const viejas = blobs.map((b) => b.pathname).sort().reverse().slice(COPIAS_AGENDA);
      if (viejas.length) await del(blobs.filter((b) => viejas.includes(b.pathname)).map((b) => b.url), conToken);
      const filas = Object.fromEntries(Object.entries(tablas).map(([t, v]) => [t, v.length]));
      return res.status(200).json({ ok: true, dia, filas, eliminadas: viejas.length });
    } catch (e) {
      return res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
    }
  }

  if (req.method === 'POST' && String((req.body || {}).action || '') === 'ingreso-externo') {
    const esperado = process.env.INGRESO_SECRETO || '';
    const trajo = String(req.headers['x-ingreso-secreto'] || '');
    if (!esperado) return res.status(503).json({ error: 'La puerta del ingreso no está configurada.' });
    if (!trajo || trajo !== esperado) return res.status(401).json({ error: 'no autorizado' });

    const cfgP = cfgMaestra();
    if (!cfgP.url || !cfgP.key) return res.status(500).json({ error: 'Faltan credenciales de Supabase.' });
    const sb = createClient(cfgP.url, cfgP.key);
    const b = req.body || {};

    /*
      🔑 **La puerta la elige Administración en `ingreso2`, en la misma carga** (decisión de Bruno,
      24-ago-2026): la sabe quien carga, en el momento en que la sabe. Por eso viaja en el aviso y el
      Monitor no pregunta nada — no hay una rutina nueva que alguien tenga que acordarse de contestar.

      Se aceptan las dos formas y no es indulgencia: `tipo` es el vocabulario de Gerardo —el que va a
      mandar `ingreso2`— y `puerta` es el nuestro, que es lo que se puede probar con un `curl` sin
      esperar a que el mapa esté completo.

      🔴 **Un tipo que no está en el mapa contesta 400 y lo nombra, ⛔ no elige una puerta por
      defecto.** El error es a la vez el pedido: la primera prueba de Gerardo devuelve el texto exacto
      que hay que agregarle a `TIPOS_INGRESO2`.
    */
    const puerta = b.tipo === undefined || b.tipo === null || b.tipo === ''
      ? b.puerta
      : puertaDeTipo(b.tipo);
    if (b.tipo && !puerta) {
      return res.status(400).json({
        error: `No sé a qué puerta corresponde el tipo «${String(b.tipo).slice(0, 40)}». Las puertas son: ${CLAVES_PUERTA.join(', ')}.`,
      });
    }

    const r = await sembrar(sb, {
      plantilla: 'ingreso',
      nombre: b.nombre,
      fecha: esFechaIso(b.fecha) ? b.fecha : hoyUtc(),
      autor: 'Ingresos',
      eje: puerta,
      // 🔑 La marca viaja igual que la puerta y por el mismo motivo: la sabe quien carga el ingreso.
      // ⛔ No se deduce de la puerta —las cuatro existen en los dos negocios— ni se cae a una por
      // defecto: `sembrar` contesta 400 y la nombra.
      marca: b.marca,
    });
    if (r.error) return res.status(400).json({ error: r.error });
    return res.status(200).json({ ok: true, creados: r.creados, ya: r.ya });
  }

  const perfil = await exigirUsuario(req, res);
  if (!perfil) return;

  const yo = perfil.name || null;
  if (!yo) return res.status(400).json({ error: 'La sesión no tiene nombre; volvé a entrar.' });

  const cfg = cfgMaestra();
  if (!cfg.url || !cfg.key) return res.status(500).json({ error: 'Faltan credenciales de Supabase.' });
  const supabase = createClient(cfg.url, cfg.key);
  const cargar = puedeCargar(perfil);
  // ¿Está arriba del techo? El admin y Dirección ven y asignan todo; el resto, ni ve ni asigna nada
  // dirigido a Dirección. Se calcula una sola vez, igual que `cargar`.
  const veArriba = veLoDeArriba(perfil);
  /**
   * El padrón, sólo si hace falta y sólo una vez por request.
   *
   * ⚠️ **Sólo lo pide quien está DEBAJO del techo**, que es el único para el que la respuesta puede
   * cambiar algo: para el admin y para Dirección el filtro no corre, así que ir a buscarlo sería una
   * ida a `bdi-catalogo` por cada carga de agenda de Bruno para no usarla.
   */
  let equipoMemo = null;
  const equipo = async () => {
    if (veArriba) return [];
    if (equipoMemo === null) equipoMemo = await equipoDelPadron(req);
    return equipoMemo;
  };

  try {
    if (req.method === 'GET') {
      // Quien no carga no ve las apagadas: una promo apagada es una que se decidió no dar, y verla
      // en el mostrador se leería como vigente.
      //
      // 🔴 **No se filtra por fecha acá, y es a propósito.** El servidor corre en UTC: a las 21:00 de
      // Argentina ya es mañana, así que una promo que termina hoy desaparecería tres horas antes,
      // justo en el horario en que el local sigue cobrando. El día lo decide el navegador con
      // `hoyIso()`, que es el día que la persona tiene en la cabeza. Son decenas de filas, no miles.
      let q = supabase.from('agenda_promos').select(CAMPOS).order('desde', { ascending: false });
      if (!cargar) q = q.eq('activa', true);

      // Los ítems apagados son de administración, igual que las promos apagadas.
      let qi = supabase.from('agenda_items').select(CAMPOS_ITEM).order('titulo');
      if (!cargar) qi = qi.eq('activo', true);

      // El acuse viaja acotado a la ventana que mira Cumplimiento, con un día de más de colchón por
      // el desfasaje de UTC. Es la única tabla que crece con el uso: sin tope, en un año el GET del
      // shell se llevaría miles de tildes que nadie va a mirar.
      const desdeHechos = masDias(hoyUtc(), -(DIAS_CUMPLIMIENTO + 1));

      // Las promos de PRODUCTO (Resorty y la Caja) arrancan en paralelo y ⛔ tiran: ver `_promos-producto.js`.
      const prodP = promosProducto(marcasConAcceso(perfil, 'agenda', MARCAS));
      const [pro, ite, hec] = await Promise.all([
        q,
        qi,
        supabase.from('agenda_hechos').select(CAMPOS_HECHO).gte('fecha', desdeHechos),
      ]);
      const { data, error } = pro;
      if (error) throw new Error(error.message);
      if (ite.error) throw new Error(ite.error.message);
      if (hec.error) throw new Error(hec.error.message);

      /*
        🔑 **El segundo tramo del acuse: la cola vieja, y sólo de los que arrastran.**

        Un pendiente que arrastra se debe hasta que alguien lo tilde, y un ingreso de mercadería
        —Bruno, 24-ago: «a veces más rápido, a veces más lento»— puede tardar más de un mes. Con la
        ventana de treinta días, ese renglón se evaporaba **callado** el día 31: no se hizo, no está
        tildado, y desaparece igual. Ver `DIAS_ARRASTRE`.

        🔴 **Por qué acotado a los que arrastran y no subiendo la ventana de todos.** Medido el
        25-ago contra producción: el acuse entero de 30 días eran 6 filas (0,8 KB de un GET de
        28,5 KB), pero la agenda tal como está cargada —32 pendientes vivos— genera 6 ocurrencias
        por día, así que 120 días de **todos** serían ~544 tildes (~73 KB), y eso antes del primer
        clon de ingreso. Acotada a los que arrastran, la cola crece con la cantidad de ítems que
        arrastran y no con el uso diario, que es lo que hace la diferencia entre un techo y una
        cuenta que sube sola.

        Va en una consulta aparte y no en un `.or()` porque necesita los ids, que salen de `qi`: es
        un viaje más, contra un GET que hoy tarda ~900 ms. `.lt(desdeHechos)` deja los dos tramos
        sin solapamiento, así que se concatenan y no hay que deduplicar.
      */
      const idsArrastre = (ite.data || [])
        .filter((i) => String(i.clase) === 'pendiente' && i.datos && i.datos.arrastra && !i.datos.plantilla)
        .map((i) => i.id);
      let colaVieja = [];
      if (idsArrastre.length) {
        const desdeArrastre = masDias(hoyUtc(), -(DIAS_ARRASTRE + 1));
        const vie = await supabase.from('agenda_hechos').select(CAMPOS_HECHO)
          .in('item_id', idsArrastre)
          .gte('fecha', desdeArrastre)
          .lt('fecha', desdeHechos);
        if (vie.error) throw new Error(vie.error.message);
        colaVieja = vie.data || [];
      }

      // Las marcas que esta persona puede mirar. Quien no está clavado a una son las dos; quien sí,
      // la suya y nada más — y para ésa, lo de la otra marca no es que no se dibuje: **no viaja**.
      // La pantalla igual filtra por la marca del header, que es la que está mirando en este momento;
      // esto acota lo que sale del servidor, que es otra pregunta.
      const mias = marcasConAcceso(perfil, 'agenda', MARCAS);

      // 🔑 El destino se resuelve ACÁ. Quien carga recibe todos los ítems porque los administra,
      // pero cada uno viaja con `paraMi`: la pestaña Hoy, el bloque de Inicio y el badge miran ese
      // campo, así que administrar un pendiente ajeno no lo mete en la lista de nadie.
      // «Verificar stock»: la pantalla necesita dónde se cuenta, y eso lo sabe la alerta. Sólo si hay alguna activa.
      const clavesAContar = (ite.data || []).filter((i) => i.activo && esVerificarStock(i)).map((i) => i.datos[CAMPO_NO_ENCONTRADO].clave);
      const alertaDe = new Map();
      if (clavesAContar.length) {
        const { data: als, error: eAl } = await supabase.from('alertas').select('clave, tipo, store, titulo, datos').in('clave', clavesAContar);
        if (eAl) console.error('[agenda] verificar stock', eAl.message);
        for (const a of als || []) alertaDe.set(a.clave, a);
      }
      const itemsTodos = (ite.data || []).map((i) => ({
        id: i.id,
        clase: i.clase,
        titulo: i.titulo,
        cuerpo: i.cuerpo,
        regla: i.regla,
        destino: normalizarDestino(i.destino),
        marcas: i.marcas || [],
        manualId: i.manual_id || null,
        activo: i.activo,
        // Sigue apareciendo hasta que lo tilden. El arrastre lo resuelve `pendientesDe()` en el
        // cliente: acá viaja la bandera y nada más.
        arrastra: !!(i.datos && i.datos.arrastra),
        // Cuántos días se debe, si arrastra. **`null` = sin tope**, que es lo que tienen las
        // reuniones y los clones del ingreso. Lo resuelve `ocurrenciaAbierta()`; acá viaja el número.
        arrastraDias: i.datos && Number.isFinite(i.datos.arrastraDias) ? i.datos.arrastraDias : null,
        fotos: fotosDe(i.datos && i.datos.fotos),
        importante: !!(i.datos && i.datos.importante),
        // 📥 Guardada para después (Darío, 25-oct-2026): sin dueño, apagada, no le llega a nadie.
        reserva: !!(i.datos && i.datos.reserva),
        // De qué evento es actividad este ítem. Una actividad no corre ningún día: lo filtra `vaEl`.
        // ⚠️ La clave sigue siendo `datos.plantilla`: lo que cambió el 29-ago-2026 es la palabra de
        // la pantalla, ⛔ no lo que hay escrito en las 44 filas cargadas.
        plantilla: (i.datos && i.datos.plantilla) || null,
        // De qué HECHO salió, si lo copió un evento. `null` = se cargó a mano.
        sembrado: hechoDelClon(i.datos, i.regla),
        // La orden de la que salió el clon, cuando el hecho fue una OC confirmada. Ver `sembrar`.
        oc: (i.datos && i.datos.oc) || null,
        offsetDias: i.datos && Number.isFinite(i.datos.offsetDias) ? i.datos.offsetDias : null,
        // En qué valores del eje corre el molde. **Vacío = todos**, igual que `marcas`. Es un campo
        // por eje y no uno «eje» genérico porque cada plantilla tiene el suyo y se guardan así en
        // `datos`: aplanarlos acá obligaría a saber de qué plantilla es para poder leerlos.
        // ⚠️ Al guardar se escribe **sólo el de su plantilla**: cambiarle la plantilla a un molde le
        // borra la lista del otro eje, que es lo correcto —un molde de sesión no corre en puertas—.
        // 🔴 🔑 **Sale de PLANTILLAS y ⛔ no de una lista escrita acá.** Estuvo escrita, con dos
        // nombres, hasta el 29-ago-2026: el eje de la tercera plantilla habría viajado siempre
        // vacío, la pantalla habría mostrado los tildes apagados —afirmando que corre en todos— y
        // el próximo guardado los habría borrado de verdad. Nada falla, y el molde queda mal.
        ...Object.fromEntries(PLANTILLAS.filter((p) => p.eje).map((p) => [
          p.eje.campo,
          i.datos && Array.isArray(i.datos[p.eje.campo]) ? i.datos[p.eje.campo] : [],
        ])),
        // 🔑 **La pregunta de la puerta**, si este ítem es una. Viaja entera y ⛔ no como un
        // booleano: la pantalla necesita el nombre y la fecha para poder decir qué va a sembrar
        // ANTES de que alguien apriete, y un `true` pelado obligaría a leerlo del título — que se
        // puede editar. Sale del núcleo (`pregunta-ingreso.core.js`), que es el que valida la forma:
        // una pregunta a medio escribir viaja como `null` y la fila se dibuja como un pendiente
        // normal, ⛔ no como un botón que siembra cualquier cosa.
        [CAMPO_PREGUNTA]: (i.datos && preguntaDeItem(i.datos)) || null,
        // ⛔ se tilda: se cierra contando (`lib/alertas/verificar-stock.core.js`). ⛔ viaja el stock del sistema.
        verificarStock: i.activo && esVerificarStock(i) ? paraContar(alertaDe.get(i.datos[CAMPO_NO_ENCONTRADO].clave)) : null,
        autor: i.autor,
        creado: i.created_at,
        paraMi: esParaMi(i.destino, perfil),
      }));
      // Quien carga los recibe todos aunque no sean suyos —los administra— pero la marca acota
      // igual a los dos: administrar lo de BDI parado en una cuenta clavada a Zattia no se puede
      // ni mirando, porque el header no cambia.
      const items = itemsTodos.filter((i) => esDeMisMarcas(i.marcas, mias));
      // 🔴 **El techo.** Quien carga sin ser Dirección administra la agenda del equipo, ⛔ no la de
      // arriba: la reunión de los socios y lo que se esté por decidir no le salen ni en «Cargar» ni
      // en «Cumplimiento» ni en el Mes. Los tres cuelgan de esta misma lista, que es el punto de que
      // el corte esté acá.
      //
      // ⚠️ Al que NO carga no le cambia nada: `paraMi` ya es más chico que esto —lo de Dirección no
      // es suyo—, así que el filtro se aplica sólo en la rama de arriba y no se paga el padrón.
      const delEquipo = cargar && !veArriba
        ? await (async () => { const eq = await equipo(); return items.filter((i) => !esDeArriba(i.destino, eq)); })()
        : items;
      // 📱 En el celular compartido viaja además lo de la compañera, para su solapa.
      const compas = companerasDe(yo).map(perfilDe);
      const visibles = cargar ? delEquipo : items.filter((i) => i.paraMi || compas.some((c) => esParaMi(i.destino, c)));
      const idsVisibles = new Set(visibles.map((i) => i.id));

      return res.status(200).json({
        ok: true,
        items: visibles,
        // Los dos tramos, mezclados: el corto de todos y la cola vieja de los que arrastran. Quien
        // los lee no tiene por qué saber de qué consulta salió cada uno — `.lt`/`.gte` los dejaron
        // sin solapar, así que concatenar alcanza.
        hechos: tildesQueValen([...(hec.data || []), ...colaVieja], ite.data)
          .filter((h) => idsVisibles.has(h.item_id))
          .map((h) => ({
            itemId: h.item_id,
            fecha: h.fecha,
            usuario: h.usuario,
            nota: h.nota,
            hechoAt: h.hecho_at,
          })),
        promos: (data || []).filter((p) => esDeMisMarcas(p.marcas, mias)).map((p) => ({
          id: p.id,
          banco: p.banco,
          medio: p.medio,
          beneficio: p.beneficio,
          regla: p.regla,
          desde: p.desde,
          hasta: p.hasta,
          condiciones: p.condiciones || [],
          pasos: p.pasos,
          canales: p.canales || [],
          marcas: p.marcas || [],
          activa: p.activa,
          autor: p.autor,
          creado: p.created_at,
        })),
        // Bruno, 23-nov-2026: en la misma banda que las bancarias. Cada una con su canal (web/mostrador).
        promosProducto: (await prodP).promos,
        fallasPromosProducto: (await prodP).fallas,
        puede: { cargar, incidencias: quienesSeEnteran().includes(yo) },
      });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'método no permitido' });

    const b = req.body || {};
    const action = String(b.action || '');

    // ─── 🔔 Avisos al celular (Darío, 20-oct-2026) ───────────────────────────────────────────────
    // Cualquiera con sesión anota SU teléfono y se manda un aviso de prueba A SÍ MISMO: ⛔ ninguna de
    // las dos elige a otra persona, así que no piden el permiso de cargar. Ver `api/_push.js`.
    if (action === 'push-alta') {
      if (!suscripcionValida(b.suscripcion)) return res.status(400).json({ error: 'El teléfono no mandó una dirección de avisos válida.' });
      const falta = faltaParaMandar();
      if (falta) return res.status(503).json({ error: falta });
      // 📱 En el celular compartido, el teléfono queda anotado también para la compañera.
      for (const u of [yo, ...companerasDe(yo).map((p) => p.name)]) {
        await guardarSuscripcion(u, b.suscripcion, req.headers['user-agent']);
      }
      return res.status(200).json({ ok: true });
    }
    if (action === 'push-prueba') {
      const r = await avisar([yo], { titulo: 'Aviso de prueba', cuerpo: 'Los avisos llegan a este teléfono.', url: '/agenda', tag: 'prueba' });
      if (r.falta) return res.status(503).json({ error: r.falta });
      if (!r.telefonos) return res.status(400).json({ error: 'Este usuario no tiene ningún teléfono con avisos activados.' });
      return res.status(200).json({ ok: true, enviados: r.enviados, fallas: r.fallas });
    }

    // ⚠️ Incidencias del trabajo: las reporta cualquiera con sesión y las contesta Darío. Ver `_incidencias.js`.
    if (action.startsWith('incidencia')) {
      const r = await incidencias(req, res, { yo, action, b, fotosDe });
      if (r !== null) return r;
    }

    // ─── La escritura abierta: el tilde ───────────────────────────────────────────────────────
    //
    // Va ANTES del control del sub, y es la única que lo saltea. Cargar un pendiente es de gerencia;
    // marcarlo hecho es de quien lo hace, y pedirle un permiso a eso sería pedirle un permiso a
    // trabajar. El alcance sale del `destino`, que ya se evaluó contra este perfil.
    if (action === 'marcar' || action === 'desmarcar') {
      const id = String(b.id || '');
      const fecha = String(b.fecha || '');
      if (!id) return res.status(400).json({ error: 'falta id' });
      if (!esFechaIso(fecha)) return res.status(400).json({ error: 'La fecha del tilde no es un día real.' });

      const { data: item, error: errItem } = await supabase
        .from('agenda_items')
        .select('id, titulo, regla, destino, activo, clase, marcas, datos, autor')
        .eq('id', id)
        .maybeSingle();
      if (errItem) throw new Error(errItem.message);
      if (!item) return res.status(404).json({ error: 'Ese pendiente ya no existe.' });
      // 📱 `por`: en el celular compartido se tilda en la solapa de la compañera, y queda a su nombre.
      // ⛔ Sólo por alguien que comparte celular con quien entró.
      const compas = companerasDe(yo);
      const por = b.por ? String(b.por) : yo;
      const compa = por === yo ? null : compas.find((p) => p.name === por);
      if (por !== yo && !compa) return res.status(403).json({ error: 'No podés tildar por otra persona.' });
      const esDeAlguien = action === 'desmarcar'
        ? [perfil, ...compas.map(perfilDe)].some((q) => esParaMi(item.destino, q))
        : esParaMi(item.destino, compa ? perfilDe(compa) : perfil);
      if (!esDeAlguien) {
        return res.status(403).json({ error: 'Ese pendiente no es tuyo.' });
      }

      if (action === 'desmarcar') {
        // Destildar no pide más que tildar, y es a propósito: en un puesto compartido el que se da
        // cuenta del error rara vez es el mismo que lo cometió.
        const { error } = await supabase.from('agenda_hechos').delete().eq('item_id', id).eq('fecha', fecha);
        if (error) throw new Error(error.message);
        return res.status(200).json({ ok: true });
      }

      // «Verificar stock» se cierra contando (Bruno 17-dic, Tablero 1134).
      if (esVerificarStock(item)) return res.status(409).json({ error: 'Se cierra con el conteo: actualizá.' });
      if (!item.activo) return res.status(400).json({ error: 'Ese pendiente está apagado.' });
      if (item.clase !== 'pendiente') return res.status(400).json({ error: 'Un aviso no se tilda.' });
      // Tildar un día en que la rutina no corre ensuciaría Cumplimiento con ocurrencias que no
      // existen, y ahí ya no se puede distinguir lo que se hizo de lo que se tildó de más.
      if (!aplicaEn(item.regla, fecha)) {
        return res.status(400).json({ error: 'Ese pendiente no corre ese día.' });
      }
      // Se puede tildar un día pasado —olvidarse y anotarlo al otro día es exactamente lo que pasa—
      // pero no el futuro. El día de más es el colchón de UTC: el servidor va tres horas adelante.
      if (fecha > masDias(hoyUtc(), 1)) {
        return res.status(400).json({ error: 'Todavía no se puede tildar un día que no llegó.' });
      }

      const nota = b.nota ? String(b.nota).trim().slice(0, 300) : null;
      // 🔑 `ignoreDuplicates`: el tilde lo pone **el primero que llega**. Sin esto, dos personas del
      // mismo puesto tildando a la vez se pisarían el nombre y "quién lo hizo" cambiaría de a ratos.
      const { data: nuevo, error } = await supabase
        .from('agenda_hechos')
        .upsert([{ item_id: id, fecha, usuario: por, nota }], {
          onConflict: 'item_id,fecha',
          ignoreDuplicates: true,
        })
        .select('item_id');
      if (error) throw new Error(error.message);

      // 🔔 ¿Terminó todo lo de hoy, o una importante? Sólo si el tilde es NUEVO (el duplicado no
      // vuelve a sonar) y ⛔ nunca falla el tilde: si algo de esto se cae, el tilde ya quedó.
      if (nuevo && nuevo.length) {
        try {
          const hoy = hoyAR();
          const necesitaTodo = fecha === hoy;
          const items = necesitaTodo ? await todasLasFilas(() => supabase.from('agenda_items').select('id, clase, titulo, regla, destino, marcas, activo, datos').order('id')) : [];
          const hechos = necesitaTodo ? await todasLasFilas(() => supabase.from('agenda_hechos').select('item_id, fecha, usuario, hecho_at').eq('fecha', hoy).order('item_id')) : [];
          for (const a of avisosAlTildar({ yo: por, item, fecha, hoy, items, hechos: tildesQueValen(hechos, items) })) {
            await avisar(a.para, { titulo: a.titulo, cuerpo: a.cuerpo, url: a.url, tag: a.tag });
          }
        } catch { /* el aviso es de yapa */ }
      }
      return res.status(200).json({ ok: true });
    }

    // «Verificar stock»: contar y, si no coincide, ajustar. Como el tilde, ⛔ pide el sub: alcanza con que la tarea sea suya.
    if (action === 'contar-stock') {
      const { data: item, error } = await supabase.from('agenda_items').select('id, regla, destino, activo, datos').eq('id', String(b.id || '')).maybeSingle();
      if (error) throw new Error(error.message);
      if (!item || !esVerificarStock(item)) return res.status(404).json({ error: 'Ese pendiente ya no existe.' });
      if (!esParaMi(item.destino, perfil) && !esAdmin(perfil)) return res.status(403).json({ error: 'Ese pendiente no es tuyo.' });
      const r = await contarStock({ sb: supabase, item, perfil, body: b });
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r);
    }

    // ─── De acá para abajo, todo pide el sub ──────────────────────────────────────────────────
    if (!cargar) return res.status(403).json({ error: 'No tenés permiso para cargar en la agenda.' });

    /**
     * 🔴 **El techo, del lado que escribe.** Contesta el 403 si corresponde, o `null` para seguir.
     *
     * Hay que preguntarlo por DOS destinos y ninguno sobra:
     *  - el que **llega** en el body, o asignar para arriba sería tipear un nombre;
     *  - el que **ya tiene** la fila, porque `guardar-item` es un `upsert` por id y `borrar-item` un
     *    delete por id: sin esto, alguien de abajo pisa o borra la reunión de los socios mandando su
     *    id, que no ve pero puede haber visto antes de que se cerrara el techo.
     *
     * ⚠️ **Y si el padrón no se pudo leer, CIERRA.** En el listado la caída deja ver de más, que es
     * un problema chico y transitorio; acá dejaría *escribir* de más, que no se deshace. Es el mismo
     * criterio del 503 de la puerta del ingreso: lo que falta cierra, no abre.
     */
    async function techoBloquea(...destinos) {
      if (veArriba) return null;
      const necesitaPadron = destinos.some((d) => d && normalizarDestino(d).tipo === 'personas');
      const eq = await equipo();
      if (necesitaPadron && !eq.length) {
        return res.status(503).json({ error: 'No se pudo leer el padrón para verificar a quién se le asigna. Probá de nuevo.' });
      }
      if (destinos.some((d) => d && esDeArriba(d, eq))) {
        return res.status(403).json({ error: 'Eso es de Dirección: no lo podés ver ni asignar desde tu perfil.' });
      }
      return null;
    }

    /** El destino que la fila YA tiene, o `null` si no existe todavía (un alta). */
    async function destinoGuardado(id) {
      const { data } = await supabase.from('agenda_items').select('destino').eq('id', id).maybeSingle();
      return data ? data.destino : null;
    }

    if (action === 'borrar-promo') {
      const id = String(b.id || '');
      if (!id) return res.status(400).json({ error: 'falta id' });
      const { error } = await supabase.from('agenda_promos').delete().eq('id', id);
      if (error) throw new Error(error.message);
      return res.status(200).json({ ok: true });
    }

    if (action === 'guardar-promo') {
      const p = b.promo || {};
      const id = String(p.id || '');
      const banco = String(p.banco || '').trim();
      if (!id) return res.status(400).json({ error: 'falta id' });
      if (!banco) return res.status(400).json({ error: 'Falta el banco.' });
      if (!MEDIOS.includes(String(p.medio))) {
        return res.status(400).json({ error: `Medio de pago inválido (usá ${MEDIOS.join(', ')}).` });
      }

      const ben = normalizarBeneficio(p.beneficio);
      if (ben.error) return res.status(400).json({ error: ben.error });

      // 🔑 La regla se valida ANTES de escribir. Una regla mal formada se guarda igual, la promo no
      // aparece nunca y nadie puede diagnosticar por qué — el motivo viaja en el 400 para que se lea
      // en la pantalla de alta, no en un log.
      const motivo = motivoReglaInvalida(p.regla);
      if (motivo) return res.status(400).json({ error: motivo });

      if (!esFechaIso(p.desde)) return res.status(400).json({ error: 'El "desde" tiene que ser un día real (AAAA-MM-DD).' });
      const hasta = p.hasta ? String(p.hasta) : null;
      if (hasta !== null && !esFechaIso(hasta)) {
        return res.status(400).json({ error: 'El "hasta" tiene que ser un día real (AAAA-MM-DD), o quedar vacío.' });
      }
      // Una ventana al revés deja la promo invisible para siempre y se ve como "no anda".
      if (hasta !== null && hasta < String(p.desde)) {
        return res.status(400).json({ error: 'El "hasta" no puede ser anterior al "desde".' });
      }

      const canales = listaDe(p.canales, CANALES);
      if (canales === null) return res.status(400).json({ error: `Canal inválido (usá ${CANALES.join(', ')}).` });
      // Sin canal no la ve nadie en ningún lado. Es el mismo caso que la lista de roles vacía en
      // `normalizarDestino`: no es lo que nadie quiso decir.
      if (canales.length === 0) return res.status(400).json({ error: 'Elegí por lo menos un canal.' });

      // ⚠️ `marcas` vacío SÍ es válido y quiere decir **las dos**. No confundir con `canales`.
      const marcas = listaDe(p.marcas, MARCAS);
      if (marcas === null) return res.status(400).json({ error: `Marca inválida (usá ${MARCAS.join(', ')}).` });

      const condiciones = Array.isArray(p.condiciones)
        ? p.condiciones.map((c) => String(c).trim()).filter(Boolean).slice(0, 20)
        : [];

      const fila = {
        id,
        banco,
        medio: String(p.medio),
        beneficio: ben.valor,
        regla: p.regla,
        desde: String(p.desde),
        hasta,
        condiciones,
        pasos: p.pasos ? String(p.pasos) : null,
        canales,
        marcas,
        // Una promo nace prendida salvo que se diga lo contrario: cargarla y que no aparezca sería
        // el primer bug que reporta quien la cargó.
        activa: p.activa === undefined ? true : !!p.activa,
        autor: yo,
        updated_at: new Date().toISOString(),
      };
      const { error } = await supabase.from('agenda_promos').upsert([fila], { onConflict: 'id' });
      if (error) throw new Error(error.message);

      /*
        🔑 **EL 4º DISPARADOR, la mitad automática: una promo bancaria PRENDIDA siembra los pasos
        de comunicarla.**

        El manual «Las chiquitas» dice que un cambio de condición comercial *«no es un posteo: es
        destacadas + barra de anuncios + bio + el local avisado + el mail»*, y ⛔ hoy no lo dispara
        nada. El objeto que dice «cambió una condición comercial» **ya existía**: esta promo, que
        alguien carga con su banco, su beneficio y su fecha.

        🔴 **El hecho es que esté PRENDIDA, ⛔ no que se haya creado** —igual que el lanzamiento es
        «quedó firme» y ⛔ no «se creó»—. Una promo cargada apagada todavía no cambió nada afuera;
        el día que la prendan, este mismo `upsert` la siembra, sin preguntar si la promo existía:
        eso lo resuelve la clave.

        🔴 **Una por MARCA, y la marca SÍ entra en la clave.** Es la única de las cuatro plantillas
        donde el hecho no tiene una marca: la promo la define el banco y `marcas: []` quiere decir
        **las dos tiendas**. Cambiar el banner de Zattia y el de BDI son dos trabajos, de dos
        personas, en dos tiendas ⇒ son dos hechos, y con una sola clave el segundo se leería como
        «ya estaba sembrado». ⚠️ En las otras tres la marca ⛔ no entra: allá el hecho ya tiene una.

        🔴 **Sembrar ⛔ no puede voltear el guardado**, como en el calendario: la promo es el dato y
        los pendientes son la consecuencia. Si no hay moldes cargados, la promo igual quedó
        guardada y el error viaja en la respuesta — ⛔ no se calla, o quien la cargó da por hecho
        que el trabajo salió.
      */
      const deLaPromo = marcas.length ? marcas : MARCAS;
      const sembrado = fila.activa
        ? await Promise.all(deLaPromo.map(async (m) => ({
          marca: m,
          ...(await sembrar(supabase, {
            plantilla: 'condicion',
            // El agrupador del título de cada clon. El banco es lo que la nombra en la pantalla de
            // promos, así que es lo que hace reconocible el pendiente.
            nombre: `Promo ${banco}`,
            // 🔑 **`desde`, ⛔ no hoy**: una promo se carga con anticipación y los pasos cuelgan del
            // día en que la promo EMPIEZA a regir. Es el mismo reloj que la fecha objetivo del
            // lanzamiento, y por eso los offsets del molde pueden ser negativos.
            fecha: fila.desde,
            autor: yo,
            eje: 'promo',
            marca: m,
            clave: `promo·${id}·${m}`,
          })),
        })))
        : null;
      return res.status(200).json({ ok: true, id, ...(sembrado ? { sembrado } : {}) });
    }

    if (action === 'borrar-item') {
      const id = String(b.id || '');
      if (!id) return res.status(400).json({ error: 'falta id' });
      const noPuede = await techoBloquea(await destinoGuardado(id));
      if (noPuede) return noPuede;
      // Los tildes se van con él (`on delete cascade`): un acuse sin la rutina que lo explica no le
      // sirve a nadie. Para dejar de verlo sin perder el historial está el interruptor de activo.
      const { error } = await supabase.from('agenda_items').delete().eq('id', id);
      if (error) throw new Error(error.message);
      return res.status(200).json({ ok: true });
    }

    /**
     * El alta a mano: «entró mercadería». Siembra los mismos moldes que la puerta.
     *
     * Pide `agenda.cargar` como todo lo que escribe en la Agenda: sembrar seis pendientes con dueña
     * es cargar rutinas, no tildarlas.
     */
    if (action === 'ingreso') {
      // El permiso ya lo pidió el guard de arriba («de acá para abajo, todo pide el sub»): repetirlo
      // acá sería la segunda implementación de la misma regla, que es justo lo que este repo no hace.
      const r = await sembrar(supabase, {
        plantilla: 'ingreso',
        nombre: b.nombre,
        fecha: esFechaIso(b.fecha) ? b.fecha : hoyUtc(),
        autor: yo,
        eje: b.puerta,
        marca: b.marca,
      });
      if (r.error) return res.status(400).json({ error: r.error });
      return res.status(200).json({ ok: true, creados: r.creados, ya: r.ya });
    }

    /**
     * El alta a mano del 4º disparador: «cambió una condición comercial».
     *
     * 🔑 **Existe aunque la promo bancaria ya siembre sola, y ⛔ no es un duplicado**: de las tres
     * cosas que el manual nombra —una promo, una forma de pago, un cambio de envío— **una sola
     * tiene objeto en el Monitor**. Un cambio de envío o una billetera nueva no los carga nadie en
     * ninguna pantalla, y son exactamente los que hoy se comunican de a pedazos.
     *
     * ⚠️ Pide `agenda.cargar` por el guard de arriba, como todo lo que escribe en la Agenda.
     */
    if (action === 'condicion') {
      const r = await sembrar(supabase, {
        plantilla: 'condicion',
        nombre: b.nombre,
        // ⛔ Sin default a hoy, a diferencia del ingreso: acá la fecha es **desde cuándo rige**, que
        // es un dato que la persona tiene y que casi nunca es hoy. Un default la contestaría sola.
        fecha: b.fecha,
        autor: yo,
        eje: b.cambio,
        marca: b.marca,
      });
      if (r.error) return res.status(400).json({ error: r.error });
      return res.status(200).json({ ok: true, creados: r.creados, ya: r.ya });
    }

    /**
     * **Contestar la pregunta de la puerta**: un click siembra los seis pasos del ingreso.
     *
     * 🔑 **Existe porque el hecho llega sin la puerta.** El webhook `oc.confirmada` de Ingresos trae
     * proveedor, líneas y unidades contadas, y ⛔ ningún tipo de ingreso — y sin puerta `sembrar`
     * contesta 400 a propósito, porque dos de los seis renglones cambian de dueña con ella. En vez
     * de adivinarla, cada OC confirmada deja UN pendiente que arrastra y esto es lo que lo cierra.
     *
     * 🔑 **El nombre, la fecha y la marca salen de `datos` y ⛔ NO del body.** Lo único que el que
     * aprieta elige es la puerta: si el resto viajara desde la pantalla, este endpoint sería un
     * segundo «sembrá lo que quieras» con otro nombre, y el techo de `agenda.cargar` estaría
     * protegiendo una sola de las dos puertas.
     */
    if (action === 'ingreso-puerta') {
      const id = String(b.id || '');
      if (!id) return res.status(400).json({ error: 'falta id' });

      const { data: fila, error: eLeer } = await supabase
        .from('agenda_items').select('id, datos, regla').eq('id', id).maybeSingle();
      if (eLeer) throw new Error(eLeer.message);
      // ⚠️ «No existe» y «existe pero no es una pregunta» se dicen distinto: la primera pasa cuando
      // otro ya la contestó y la borró, y la segunda es que alguien está mandando un id cualquiera.
      if (!fila) return res.status(404).json({ error: 'Esa pregunta ya no está.' });
      const p = preguntaDeItem(fila.datos);
      if (!p) return res.status(400).json({ error: 'Ese pendiente no es una pregunta de puerta.' });

      const r = await sembrar(supabase, {
        plantilla: 'ingreso',
        nombre: p.nombre,
        fecha: p.fecha,
        autor: yo,
        eje: b.puerta,
        marca: p.marca,
        // La orden de la que salió: es lo que después deja abrirla desde el renglón.
        ocRef: p.oc,
      });
      if (r.error) return res.status(400).json({ error: r.error });

      /*
        🔑 **La pregunta se TILDA, ⛔ no se borra.** Borrarla dejaría la Agenda sin rastro de que
        alguien contestó, y Cumplimiento contaría una ocurrencia que desapareció — que es peor que
        no contarla. Tildada sale de Hoy (corta el arrastre) y queda en el historial con quién fue.

        ⚠️ El tilde va a `regla.fecha`, que es la fecha del hecho y ⛔ no hoy: es la única que el
        propio handler de `marcar` acepta, y es la que corta el arrastre entero.

        ⛔ **Y si el tilde falla, esto NO se deshace**: los seis ya están sembrados y volver a
        apretar contesta `ya` sin duplicar. Lo que se hace es decirlo, para que el que ve la pregunta
        todavía abierta sepa que el trabajo ya salió.
      */
      const fechaTilde = (fila.regla && fila.regla.fecha) || p.fecha;
      const { error: eTilde } = await supabase.from('agenda_hechos').upsert(
        [{ item_id: id, fecha: fechaTilde, usuario: yo, nota: null }],
        { onConflict: 'item_id,fecha', ignoreDuplicates: true },
      );

      /*
        🔑 **Se guarda QUÉ SE CONTESTÓ, y va acá y no en el clon.** La puerta ya se escribía en cada
        paso sembrado (`datos.puerta`), pero eso vive en los seis renglones nuevos y la pregunta ⛔ no
        lo mira: al recargar volvía a dibujar los tres botones sin apretar. Con esto el renglón puede
        decir «entró por Compra nacional», que es la mitad de para qué se pregunta.

        ⛔ **Y si esto falla, tampoco se deshace nada**: los pasos están sembrados y el tilde puesto.
        Es el mismo criterio que el tilde de arriba — se avisa, no se revierte.
      */
      const { error: eGuardar } = await supabase.from('agenda_items')
        .update({ datos: conRespuesta(fila.datos, b.puerta, yo) })
        .eq('id', id);

      return res.status(200).json({
        ok: true,
        creados: r.creados,
        ya: r.ya,
        ...(eTilde || eGuardar
          ? {
            aviso: eTilde
              ? 'Se sembraron los pasos, pero la pregunta quedó sin tildar.'
              : 'Se sembraron los pasos, pero no quedó anotado por qué puerta.',
          }
          : {}),
      });
    }

    // ✨ «Ordenar con IA»: devuelve la propuesta y se para. ⛔ No guarda nada: aplicarla lo decide la persona.
    if (action === 'mejorar-descripcion') {
      const texto = descripcionLimpia(b.texto);
      if (texto.length < 8) return res.status(400).json({ error: 'Escribí un poco más para poder ordenarla.' });
      const clave = process.env.GEMINI_API_KEY;
      if (!clave) return res.status(500).json({ error: 'Falta la clave de la IA en el servidor.' });
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': clave },
        body: JSON.stringify({
          model: 'gemini-3.1-flash-lite',
          system_instruction: SISTEMA_MEJORAR,
          input: [{ type: 'text', text: texto }],
          store: false,
          generation_config: { max_output_tokens: 1000, thinking_level: 'low' },
        }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || (j && j.status && j.status !== 'completed')) {
        return res.status(502).json({ error: 'La IA no pudo ordenarla ahora. Probá de nuevo.' });
      }
      const mejorada = respuestaLimpia(textoDeRespuesta(j));
      if (!mejorada) return res.status(502).json({ error: 'La IA no devolvió nada. Probá de nuevo.' });
      return res.status(200).json({ ok: true, texto: mejorada });
    }

    if (action === 'guardar-item') {
      const it = b.item || {};
      const id = String(it.id || '');
      const titulo = String(it.titulo || '').trim();
      if (!id) return res.status(400).json({ error: 'falta id' });
      if (!titulo) return res.status(400).json({ error: 'Falta el título.' });
      if (!CLASES.includes(String(it.clase))) {
        return res.status(400).json({ error: `Clase inválida (usá ${CLASES.join(', ')}).` });
      }

      const motivo = motivoReglaInvalida(it.regla);
      if (motivo) return res.status(400).json({ error: motivo });

      const marcas = listaDe(it.marcas, MARCAS);
      if (marcas === null) return res.status(400).json({ error: `Marca inválida (usá ${MARCAS.join(', ')}).` });

      /*
        El EJE del molde: las puertas del ingreso, o el origen de la sesión de fotos. Se lee como
        `marcas` —**vacío es todos**— y **sólo existe si el ítem es molde**: en un pendiente normal
        «¿para qué puerta?» no quiere decir nada, y guardarlo sería basura en `datos`.

        🔑 Cuál es el eje lo dice la plantilla, ⛔ no este handler: si lo supiera acá, agregar la
        tercera plantilla sería tocar el motor en vez de agregar una fila al catálogo.
      */
      const plant = esClavePlantilla(it.plantilla) ? plantillaDe(String(it.plantilla)) : null;
      // ⚠️ Sin eje —el lanzamiento— la lista es vacía y no se guarda nada: no hay pregunta que hacer.
      const eje = plant && plant.eje ? listaDe(it[plant.eje.campo], plant.eje.claves) : [];
      if (eje === null) {
        return res.status(400).json({ error: `${plant.eje.invalido} (usá ${plant.eje.claves.join(', ')}).` });
      }

      /*
        🔑 **`offsetDias` es del MOLDE**, igual que `arrastraDias` es de lo que arrastra, y **el
        rango lo pone la plantilla**: el ingreso se entera cuando la mercadería ya llegó, así que un
        paso «dos días antes» nacería vencido; la sesión de fotos se arma con fecha y el manual pone
        la modelo 48 h ANTES.

        🔴 Fuera de rango es **400 y lo nombra**, ⛔ no un recorte callado: hasta el 29-ago-2026 un
        `-2` se guardaba como `0` y un `120` como `90` —la pantalla decía una cosa y la base
        guardaba otra—, que es la misma trampa que el monto descartado sin avisar.
      */
      const dioOffset = plant && it.offsetDias !== null && it.offsetDias !== undefined && it.offsetDias !== '';
      const offset = plant ? offsetDeMolde(plant.key, it.offsetDias) : null;
      if (dioOffset && offset === null) {
        return res.status(400).json({
          error: `«A los cuántos días» va entre ${plant.offsetMin} y ${plant.offsetMax} para ${plant.evento}.`,
        });
      }

      // El techo, sobre los dos destinos: el que se quiere poner y el que la fila ya tiene.
      const noPuede = await techoBloquea(it.destino, await destinoGuardado(id));
      if (noPuede) return noPuede;

      const fila = {
        id,
        clase: String(it.clase),
        titulo,
        cuerpo: it.cuerpo && String(it.cuerpo).trim() ? String(it.cuerpo) : null,
        regla: it.regla,
        // Ante la duda, para todos: un destino roto que no le llegue a nadie sería un pendiente
        // invisible, que es peor que uno de más. Lo decide `normalizarDestino`, no este handler.
        destino: normalizarDestino(it.destino),
        marcas,
        manual_id: it.manualId ? String(it.manualId) : null,
        activo: it.activo === undefined ? true : !!it.activo,
        // ⚠️ Se escribe entera, no se mezcla con lo que había: el formulario manda el ítem completo,
        // así que un merge escondería un campo que la pantalla creyó haber borrado.
        datos: {
          arrastra: String(it.clase) === 'pendiente' && !!it.arrastra,
          // ⚠️ Sólo se guarda si arrastra Y trae número: **`null` es el caso normal** —sin tope,
          // queda hasta que lo tilden— y escribirlo sería guardar un campo que dice lo mismo que no
          // estar. Se acota a `DIAS_ARRASTRE` porque más allá el GET no manda el acuse: un tope de
          // 400 días prometería un arrastre que la pantalla no puede sostener.
          ...(String(it.clase) === 'pendiente' && !!it.arrastra && numeroDado(it.arrastraDias)
            ? { arrastraDias: Math.min(DIAS_ARRASTRE, Math.trunc(Number(it.arrastraDias))) }
            : {}),
          ...(plant ? { plantilla: plant.key } : {}),
          // Atarlo a `plantilla` es lo que hace que un ítem que ya se llevó el `0` fantasma se
          // limpie solo la próxima vez que alguien lo guarde.
          ...(offset === null ? {} : { offsetDias: offset }),
          // ⚠️ Sólo se guarda si hay alguno: la lista vacía **es** el caso normal (el paso corre en
          // las cuatro puertas, o en los tres orígenes) y escribirla sería guardar un `[]` que dice
          // lo mismo que no estar.
          ...(eje.length ? { [plant.eje.campo]: eje } : {}),
          // Las fotos que deja quien asigna (Darío, 19-oct-2026). Sólo URLs de NUESTRA carpeta
          // `agenda/` del Blob: lo que llega de otro lado no se guarda, se descarta.
          ...(fotosDe(it.fotos).length ? { fotos: fotosDe(it.fotos) } : {}),
          // ⭐ «Importante» (Darío, 20-oct-2026): al tildarla le avisa a Darío y a quien la cargó.
          ...(String(it.clase) === 'pendiente' && it.importante ? { importante: true } : {}),
          // 📥 La reserva es una tarea apagada que espera dueño: al asignarla se prende y se va el rótulo.
          ...(String(it.clase) === 'pendiente' && it.reserva ? { reserva: true } : {}),
        },
        autor: yo,
        updated_at: new Date().toISOString(),
      };
      // ¿Es nueva? Sólo la tarea NUEVA dirigida a personas avisa: editar una ⛔ vuelve a sonar.
      const { data: previo } = await supabase.from('agenda_items').select('id, datos').eq('id', id).maybeSingle();
      const eraReserva = !!(previo && previo.datos && previo.datos.reserva);
      const { error } = await supabase.from('agenda_items').upsert([fila], { onConflict: 'id' });
      if (error) throw new Error(error.message);
      if ((!previo || eraReserva) && fila.clase === 'pendiente' && fila.activo && !fila.datos.reserva && fila.destino.tipo === 'personas') {
        // 🔔 Se espera (en Vercel lo que queda colgado después de contestar se corta), pero ⛔ falla
        // nunca la tarea: `avisar` no lanza, y la tarea ya quedó guardada arriba.
        // Con el nombre: en el celular compartido suenan las de las dos.
        for (const p of fila.destino.personas || []) {
          const e = EQUIPO.find((x) => x.name === p);
          await avisar([p], { titulo: e ? `${e.nombre.split(' ')[0]}: nueva tarea` : 'Nueva tarea', cuerpo: cuerpoTarea(titulo, fila.regla && fila.regla.fecha, hoyAR()), url: '/agenda', tag: `${id}-${p}` });
        }
      }
      return res.status(200).json({ ok: true, id });
    }

    return res.status(400).json({ error: `action inválida (${action || 'vacía'})` });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
}
