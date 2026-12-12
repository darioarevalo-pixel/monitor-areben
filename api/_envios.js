// "Envíos del día": la hoja del cadete. Tablas `envios_reparto` y `envios_movimientos`.
//
//   GET  ?recurso=envios&fecha=YYYY-MM-DD                    → { ok, envios, cierre, puede }
//   GET  ?recurso=envios&pendientes=1                        → { ok, envios } (los que no tienen día)
//   GET  ?recurso=envios&cuenta=1                            → { ok, envios, dias, movimientos }
//   POST { recurso:'envios', action:'traer-tn', envios:[…] }
//   POST { recurso:'envios', action:'guardar', envio }
//   POST { recurso:'envios', action:'agendar', id, fecha, turno }   ·  action:'desagendar', id
//   POST { recurso:'envios', action:'pagado', id, envio_pagado }    ·  action:'bonificado', id, envio_bonificado
//   POST { recurso:'envios', action:'costo', id, monto_envio }
//   POST { recurso:'envios', action:'cobrado', id, cobrado }  (true | false | null — corrige el tilde del cadete)
//   POST { recurso:'envios', action:'estado', id, estado }
//   POST { recurso:'envios', action:'borrar', id }
//   POST { recurso:'envios', action:'anular-venta', id }   «no entregado» sin reintento ⇒ anula su venta del ERP (§20)
//   (`guardar` acepta `envio.venta_id`: el envío apunta a su venta del ERP. Los que cambian `estado` o `cobrado`
//    le avisan al motor —`_envios-venta.js`— y, si el motor falla, contestan `{ ok, aviso }`: el envío ya quedó.)
//   POST { recurso:'envios', action:'movimiento', fecha, clase, monto, nota }
//   POST { recurso:'envios', action:'anular-movimiento', id }
//   GET  ?recurso=envios&zonas=1                             → { ok, zonas } (el mapa de reparto)
//   POST { recurso:'envios', action:'zona-guardar', zona }   ·  action:'zona-borrar', id
//   POST { recurso:'envios', action:'zonas-importar', archivo, ajuste, confirmar }
//   POST { recurso:'envios', action:'zonas-sugerir', ids:[…] }  → { ok, sugerencias } (no escribe)
//   POST { recurso:'envios', action:'zonas-cotizar', direccion, localidad, cp }  → { ok, cotizacion }
//                                                (una dirección suelta, sin envío; no escribe)
//
// ⛔ Archivo `_`: NO es una ruta, entra por `api/datos.js` con `?recurso=envios`. El plan Hobby de
// Vercel admite 12 funciones y hay 7 usadas. Si alguien crea `api/envios.js` "por prolijidad",
// **frena todos los deploys sin error visible**: Vercel sigue sirviendo la versión anterior y no
// avisa. Ya pasó una vez.
//
// # Tres cosas que van escritas porque su ausencia se leería como un olvido
//
// 1. **No valida `store` en la puerta, y cada fila igual lleva el suyo.** El cadete sale con
//    paquetes de BDI y de Zattia en la misma mochila: el turno es uno y la rendición es una, así
//    que la pantalla no tiene selector de marca. Pero cada envío sabe de qué marca es, porque sin
//    esa columna el análisis por marca queda ciego —que es exactamente lo que pasó dos años con la
//    planilla—. El permiso se pide sobre las dos marcas: alcanza con tenerlo en una.
// 2. **El día lo manda el navegador.** El servidor corre en UTC y a las 21:00 de Argentina ya
//    devuelve mañana: si el `fecha` saliera de acá, a esa hora la hoja del cadete se vaciaría sola
//    en el medio del turno tarde. Mismo criterio que la agenda.
// 3. **`autor` sale de `perfil.name`, NUNCA del body.** Si viajara del cliente, cualquiera podría
//    firmar el cierre de caja de otro.
//
// # La escritura que de verdad importa es `traer-tn`
//
// Traer los envíos de Tienda Nube dos veces no puede duplicar un paquete: se leen los números de
// orden que ya están y se insertan sólo los que faltan. El índice único parcial de la migración es
// el segundo candado, no el primero — pero si salta, salta como error y no en silencio.
import { randomInt, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { exigirUsuario } from './_auth.js';
import { venceElProximoPrimero } from '../lib/envios/portal.core.js';
import { CAMPOS_ZONA, planDeImportacion, validarZona } from '../lib/envios/zonas.core.js';
import { consultaDe, motivoDeSugerencia, pedidosDelReintento, puntoDeGeoref, sugerenciaDePunto } from '../lib/envios/direccion.core.js';
import { esPorKm, kmLeido, localDe } from '../lib/envios/tarifa.core.js';
import { metrosPorCalle } from './_osrm.js';
import { geocodificarEnEscalera } from './_georef.js';
import { marcasConAcceso, permisoErpDe, puedeErp } from '../lib/permisos.core.js';
import { anularVentaDeEnvio, seguirVenta } from './_envios-venta.js';
import { COLUMNAS_DE_LA_VENTA, puedeAnularVenta, ventaIdDe } from '../lib/envios/venta.core.js';
// `ESTADOS` son sólo los cinco nuevos, a propósito: el handler nuevo no tiene por qué **escribir**
// un estado legado, aunque la base todavía los acepte para no romper lo que prod ya guardó.
import {
  CAMPOS,
  CAMPOS_CUENTA,
  CAMPOS_MOVIMIENTO,
  conIntentoFallido,
  ESTADOS,
  selloDeEntrega,
  FILTRO_BANDEJA,
  montoDelMovimiento,
  MOTIVOS_A_MANO,
  motivoDeTN,
  num,
  revisableEnTN,
  parcheAlSacarDelDia,
  TURNOS,
  validarEnvio,
  validarMovimiento,
  valorDeCobro,
} from '../lib/envios/reglas.core.js';

/**
 * Siempre la base de BDI, tenga la sesión la marca que tenga. No es un descuido: el reparto no es
 * de una marca. Además Zattia no tiene service key. Mismo criterio que `_agenda.js` y `_sistema.js`.
 */
function cfgMaestra() {
  return {
    url: process.env.SUPABASE_URL || 'https://srqzzffmiiescffabtlc.supabase.co',
    key: process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY,
  };
}

/**
 * Ver los envíos del día es cross-marca: tildado en cualquiera de las dos alcanza, porque la hoja
 * del cadete mezcla las dos a propósito.
 *
 * ⚠️ Las marcas salen de `marcasConAcceso` y **no de `perfil.cuenta` a secas**: `cuenta` contesta
 * otra pregunta —¿está clavado a una marca?— y da vacío para todo el que puede cambiar de marca en
 * el header. Ese atajo es el que dejó Canjes roto una vez.
 */
function puedeEnvios(perfil) {
  return marcasConAcceso(perfil, 'envios', ['bdi', 'zattia']).length > 0;
}

const esFechaIso = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

/** Un monto que llega del cliente. `null`/`''` es "no se cargó", que NO es cero. */
function monto(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : undefined; // `undefined` = venía basura
}

/** `id` propio, con la misma forma que el resto del repo. */
function nuevoId() {
  return `en${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Una fila lista para la base, a partir de lo que mandó el cliente.
 *
 * Los campos que no están en la lista se caen a propósito: el cliente no escribe `created_at`, ni
 * `autor`, ni se inventa columnas. Lo accesorio viaja en `datos`, que es jsonb.
 */
/** Lo que se lee de un envío para avisarle al motor de su venta (`seguirVenta`). */
const DE_LA_VENTA = COLUMNAS_DE_LA_VENTA;

function filaDe(e, yo) {
  const mEnvio = monto(e.monto_envio);
  const mSaldo = monto(e.monto_pedido_a_cobrar);
  return {
    id: e.id || nuevoId(),
    store: e.store,
    // `''` y `null` son lo mismo acá: "todavía no tiene día". Un string vacío en una columna `date`
    // es un 500 de Postgres, y sale por la puerta como "error interno" en vez de decir qué pasó.
    fecha: e.fecha == null || e.fecha === '' ? null : e.fecha,
    turno: e.turno == null || e.turno === '' ? null : e.turno,
    origen: e.origen || 'manual',
    orden_numero: e.orden_numero == null || e.orden_numero === '' ? null : String(e.orden_numero),
    cliente: e.cliente || null,
    telefono: e.telefono || null,
    direccion: String(e.direccion || '').trim(),
    piso_depto: e.piso_depto || null,
    localidad: e.localidad || null,
    cp: e.cp == null || e.cp === '' ? null : String(e.cp).trim(),
    anotacion: e.anotacion || null,
    monto_envio: mEnvio == null ? 0 : mEnvio,
    // Los dos tildes de quién paga el envío. El costo (`monto_envio`) no los mira: existe igual.
    envio_pagado: !!e.envio_pagado,
    envio_bonificado: !!e.envio_bonificado,
    monto_pedido_a_cobrar: mSaldo == null ? 0 : mSaldo,
    estado: e.estado || 'pendiente',
    vendedor: e.vendedor || null,
    cadete: e.cadete || null,
    datos: e.datos && typeof e.datos === 'object' ? e.datos : {},
    autor: yo,
    updated_at: new Date().toISOString(),
  };
}

/**
 * **Las dos vueltas al geocoder: una sola decisión, en un solo lugar.**
 *
 * Recibe pedidos ya pasados por el candado (`consultaDe`) y devuelve, por `clave`, en qué terminó
 * cada uno. Lo usan las dos formas de cotizar —la bandeja por `ids` y la dirección suelta— y por eso
 * vive acá y no copiado en cada una: lo que se duplicaría no es código de adorno, es **el orden**.
 *
 * 🔴 **La segunda vuelta va con la localidad del CP, y sólo para las que no ubicaron nada.** Es una
 * vuelta más de lote, no una por fila. Que corra **después** es toda la seguridad que tiene: no
 * puede pisar un punto que ya salió bien, sólo llenar un hueco. Al revés —el CP primero— devuelve
 * puntos precisos de la zona de al lado, con 200 y con cara de buenos, que es el único error caro de
 * todo este módulo. `consultaDe` ya dejó `reintento` en `null` cuando la localidad se reconoció.
 *
 * 🔑 **Por eso no hay dos copias de este bloque.** Cuando el orden vivía escrito adentro de la única
 * acción que cotizaba, la red era un test que afirmaba ese orden ahí; con dos llamadores, dos copias
 * serían dos órdenes que hay que corregir juntos —y corregir uno solo es exactamente el modo de
 * falla que esta sección ya se comió con `cobrado`—. Acá hay una sola cosa que afirmar.
 */
async function cotizarPuntos(aPreguntar, zonas) {
  const puntos = aPreguntar.length ? await geocodificarEnEscalera(aPreguntar) : new Map();

  const segunda = pedidosDelReintento(aPreguntar, puntos);
  if (segunda.length) {
    const otra = await geocodificarEnEscalera(segunda);
    for (const p of segunda) {
      const r = otra.get(p.clave);
      if (r && r.resultado) puntos.set(p.clave, r);
    }
  }

  // 🔑 **Los km por calle, una consulta por LOCAL** (no una por envío): sólo los puntos precisos de
  // Rosario, que son los únicos que se cobran por distancia. OSRM caído ⇒ `null` ⇒ `sin_km`, se tipea.
  const kmDe = new Map();
  const porLocal = new Map();
  for (const p of aPreguntar) {
    const punto = puntoDeGeoref((puntos.get(p.clave) || {}).resultado);
    if (!punto || !punto.preciso || !esPorKm(punto.localidad)) continue;
    const local = localDe(p.marca);
    if (!porLocal.has(local)) porLocal.set(local, []);
    porLocal.get(local).push({ clave: p.clave, lat: punto.lat, lng: punto.lng });
  }
  await Promise.all(
    [...porLocal].map(async ([local, lista]) => {
      const metros = await metrosPorCalle(local, lista);
      lista.forEach((d, i) => kmDe.set(d.clave, kmLeido(metros[i])));
    }),
  );

  return aPreguntar.map((p) => {
    const hallazgo = puntos.get(p.clave) || {};
    const s = sugerenciaDePunto(hallazgo.resultado, zonas, kmDe.has(p.clave) ? kmDe.get(p.clave) : null);
    return { clave: p.clave, ...s, motivo: motivoDeSugerencia(s.estado), consulta: hallazgo.usada };
  });
}

export default async function handler(req, res) {
  const perfil = await exigirUsuario(req, res);
  if (!perfil) return;

  const yo = perfil.name || null;
  if (!yo) return res.status(400).json({ error: 'La sesión no tiene nombre; volvé a entrar.' });

  if (!puedeEnvios(perfil)) {
    return res.status(403).json({ error: 'No tenés acceso a Envíos del día.' });
  }

  const cfg = cfgMaestra();
  if (!cfg.url || !cfg.key) return res.status(500).json({ error: 'Faltan credenciales de Supabase.' });
  const supabase = createClient(cfg.url, cfg.key);
  const b = req.body || {};

  try {
    // ── El día ────────────────────────────────────────────────────────────────
    if (req.method === 'GET') {
      // ── La bandeja: todo lo que falta coordinar ────────────────────────────
      //
      // 🔑 **No es una bandeja de entrada, es la lista de trabajo.** Son los que todavía no tienen
      // día **más los que volvieron sin entregar**: para las chicas es el mismo trabajo —hablar con
      // la clienta y acordar cuándo— y separarlos dejaba al que volvió únicamente en la hoja de un
      // día que ya pasó, o sea en una pantalla que nadie vuelve a abrir.
      //
      // El que volvió sigue teniendo fecha, así que aparece **en los dos lados**: en su día, para
      // que ese día siga diciendo la verdad de lo que salió, y acá, para que alguien lo agarre.
      if (req.query.pendientes === '1') {
        const { data, error } = await supabase
          .from('envios_reparto')
          .select(CAMPOS)
          .or(FILTRO_BANDEJA)
          // Lo que ya se resolvió por fuera de la moto (TN o «Sacar…») no vuelve. Ver `MOTIVOS_RESUELTO`.
          .is('resuelto_motivo', null)
          .order('created_at');
        if (error) throw new Error(error.message);
        return res.status(200).json({ ok: true, envios: data || [] });
      }

      // ── La cuenta corriente del cadete ─────────────────────────────────────
      //
      // 🔑 **Se piden todos los días, no una ventana.** El saldo de hoy es la suma de todos los
      // anteriores, así que recortar el rango daría un número distinto según por dónde se empiece a
      // mirar — y el saldo es justo lo que se arrastra. Lo que la hace barata es `CAMPOS_CUENTA`,
      // que deja afuera el jsonb de la orden congelada: con ~10 envíos por día de reparto son unos
      // 2.500 registros flacos al año, y el día que eso moleste se corta por fecha de cierre, no
      // por ventana ciega.
      // ── El link vigente del cadete, para copiarlo y mandárselo ─────────────
      //
      // Devuelve el token y el PIN en claro: las chicas tienen que poder leerlos para pasarlos por
      // WhatsApp. Pasa por `exigirUsuario` y por el permiso de Envíos como todo lo demás de este
      // archivo — es una pantalla interna, la que da a internet es `_cadete.js`.
      // ── El mapa de zonas de reparto ────────────────────────────────────────
      //
      // Se piden enteras, con el polígono adentro: es lo que se evalúa para saber en qué zona cae
      // una dirección. Son dieciséis filas.
      if (req.query.zonas === '1') {
        const { data, error } = await supabase.from('envios_zonas').select(CAMPOS_ZONA).order('nombre');
        if (error) throw new Error(error.message);
        return res.status(200).json({ ok: true, zonas: data || [] });
      }

      if (req.query.portal === '1') {
        const { data, error } = await supabase
          .from('envios_portal')
          .select('token, token_vence, pin, rotado_por, rotado_en')
          .eq('id', 'cadete')
          .maybeSingle();
        if (error) throw new Error(error.message);
        return res.status(200).json({ ok: true, portal: data || null });
      }

      if (req.query.cuenta === '1') {
        const [env, mov] = await Promise.all([
          supabase.from('envios_reparto').select(CAMPOS_CUENTA).not('fecha', 'is', null).order('fecha'),
          // Todos, anulados incluidos: la pantalla los muestra tachados, y un movimiento anulado que
          // desaparece de la lista es un recibo impreso del que no queda rastro.
          supabase.from('envios_movimientos').select(CAMPOS_MOVIMIENTO).order('fecha'),
        ]);
        if (env.error) throw new Error(env.error.message);
        if (mov.error) throw new Error(mov.error.message);
        return res
          .status(200)
          .json({ ok: true, envios: env.data || [], movimientos: mov.data || [] });
      }

      const fecha = req.query.fecha;
      if (!esFechaIso(fecha)) return res.status(400).json({ error: 'Falta la fecha del día (YYYY-MM-DD).' });

      const [env] = await Promise.all([
        supabase.from('envios_reparto').select(CAMPOS).eq('fecha', fecha).order('created_at'),
      ]);
      if (env.error) throw new Error(env.error.message);

      return res.status(200).json({ ok: true, fecha, envios: env.data || [] });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'método no permitido' });

    // ── Traer los de Tienda Nube ──────────────────────────────────────────────
    //
    // El cliente ya bajó las órdenes (pasa por `apiFetch`, que es quien tiene la credencial del
    // Monitor) y manda las que van a la calle. Acá se validan y se insertan **sólo las que
    // faltan**: apretar el botón dos veces es lo normal —alguien entra a mirar, vuelve, aprieta— y
    // no puede terminar con el mismo paquete dos veces en la hoja.
    if (b.action === 'traer-tn') {
      const lista = Array.isArray(b.envios) ? b.envios : [];
      if (!lista.length) return res.status(400).json({ error: 'No vino ningún envío para traer.' });

      const filas = [];
      for (const e of lista) {
        const fila = filaDe({ ...e, origen: 'tn' }, yo);
        const mal = validarEnvio(fila);
        if (mal) return res.status(400).json({ error: `Orden ${e.orden_numero || '?'}: ${mal}` });
        filas.push(fila);
      }

      // Los que ya están, por (marca, número de orden). Es la misma clave del índice único.
      const numeros = filas.map((f) => f.orden_numero);
      const { data: yaEstan, error: eSel } = await supabase
        .from('envios_reparto')
        .select('store, orden_numero')
        .eq('origen', 'tn')
        .in('orden_numero', numeros);
      if (eSel) throw new Error(eSel.message);

      const vistos = new Set((yaEstan || []).map((x) => `${x.store}|${x.orden_numero}`));
      const nuevas = filas.filter((f) => !vistos.has(`${f.store}|${f.orden_numero}`));

      // 🔴 Una orden que ya se COBRÓ en Cobranzas (`tn_cobros`) puede seguir `pending` en TN —el
      // «pagado» de allá lo aprieta una persona—, y entonces `ordenAEnvio` le pone el total como
      // saldo a cobrar en la puerta: el cadete le cobraría dos veces. Entra en cero, y el cobro se
      // queda con el previo para devolvérselo si se anula (`api/_cobranzas.js`).
      const conSaldo = nuevas.filter((f) => Number(f.monto_pedido_a_cobrar) > 0);
      const aCobro = [];
      if (conSaldo.length) {
        const { data: cobros, error: eCob } = await supabase
          .from('tn_cobros')
          .select('id, store, numero')
          .is('anulado_en', null)
          .in('numero', conSaldo.map((f) => f.orden_numero));
        // ⚠️ Si Cobranzas no contesta, traer los envíos igual: el camino de todos los días ⛔ se cae
        // por una sección nueva. El costo es el de antes de que existiera (el saldo de TN entero).
        if (eCob) console.warn('[envios] traer-tn: no se pudo leer tn_cobros:', eCob.message);
        const cobrada = new Map((cobros || []).map((c) => [`${c.store}|${c.numero}`, c.id]));
        for (const f of conSaldo) {
          const id = cobrada.get(`${f.store}|${f.orden_numero}`);
          if (!id) continue;
          aCobro.push({ id, envio_id: f.id, envio_saldo_previo: Number(f.monto_pedido_a_cobrar) });
          f.monto_pedido_a_cobrar = 0;
        }
      }

      if (nuevas.length) {
        const { error } = await supabase.from('envios_reparto').insert(nuevas);
        if (error) throw new Error(error.message);
      }
      for (const c of aCobro) {
        await supabase.from('tn_cobros').update({ envio_id: c.envio_id, envio_saldo_previo: c.envio_saldo_previo }).eq('id', c.id);
      }
      // Se informan las dos cuentas: "traje 2 y 3 ya estaban" es una respuesta; "listo" no lo es.
      return res.status(200).json({ ok: true, agregados: nuevas.length, ya_estaban: filas.length - nuevas.length });
    }

    // ── Alta o edición a mano (el 10% que no pasa por la tienda) ───────────────
    if (b.action === 'guardar') {
      const fila = filaDe(b.envio || {}, yo);
      const mal = validarEnvio(fila);
      if (mal) return res.status(400).json({ error: mal });
      // 🔑 La venta del ERP sólo se toca si vino en el cuerpo: la ficha que no la conoce ⛔ la suelta al guardar.
      const ventaId = ventaIdDe((b.envio || {}).venta_id);
      if (ventaId === false) return res.status(400).json({ error: 'La venta de Areben Gestión no es válida.' });
      if (ventaId !== undefined) fila.venta_id = ventaId;

      // Se lee antes: `guardar` también puede cambiar el estado, y el motor tiene que enterarse igual.
      const { data: antes, error: eLeer } = await supabase.from('envios_reparto').select(DE_LA_VENTA).eq('id', fila.id).maybeSingle();
      if (eLeer) throw new Error(eLeer.message);
      const { data, error } = await supabase.from('envios_reparto').upsert(fila, { onConflict: 'id' }).select(DE_LA_VENTA);
      if (error) throw new Error(error.message);
      const { aviso } = await seguirVenta({ antes, despues: data && data[0], usuario: yo, supabase });
      return res.status(200).json({ ok: true, id: fila.id, ...(aviso ? { aviso } : {}) });
    }

    // ── El tilde del día: preparado, despachado, entregado ────────────────────
    if (b.action === 'estado') {
      const id = String(b.id || '');
      if (!id) return res.status(400).json({ error: 'Falta el envío.' });
      if (!ESTADOS.includes(b.estado)) {
        return res.status(400).json({ error: `Ese estado no existe. Los válidos son: ${ESTADOS.join(', ')}.` });
      }
      const ahora = new Date().toISOString();
      // 🔴 **El sello de la hora sale de `selloDeEntrega` y no de un `if` acá.** Lo escriben los dos
      // lados —esta pantalla y el portal del cadete— y tiene que decir lo mismo: entregado pone la
      // hora, cualquier otro estado la borra. Un `if (b.estado === 'entregado')` suelto acá deja el
      // sello viejo cuando alguien corrige a `no_entregado`, o sea el registro con hora exacta de
      // una entrega que no pasó.
      const parche = { estado: b.estado, ...selloDeEntrega(b.estado, ahora), autor: yo, updated_at: ahora };
      // Quién lo llevó se anota cuando sale, no antes.
      if (b.cadete !== undefined) parche.cadete = b.cadete || null;

      // Se lee antes por la venta del ERP: lo que hace el motor depende de cómo estaba (`verboDeVenta`).
      const { data: antes, error: eLeer } = await supabase.from('envios_reparto').select(DE_LA_VENTA).eq('id', id).maybeSingle();
      if (eLeer) throw new Error(eLeer.message);
      const { data, error } = await supabase.from('envios_reparto').update(parche).eq('id', id).select(DE_LA_VENTA);
      if (error) throw new Error(error.message);
      // Sin esto, tildar un envío borrado por otra pantalla contestaría "ok" y no habría pasado nada.
      if (!data || !data.length) return res.status(404).json({ error: 'Ese envío ya no está.' });
      const { aviso } = await seguirVenta({ antes, despues: data[0], usuario: yo, supabase });
      return res.status(200).json({ ok: true, ...(aviso ? { aviso } : {}) });
    }

    // ── Mandar un pendiente a un día, o devolverlo a la bandeja ───────────────
    //
    // Los dos campos viajan juntos y se escriben juntos. Un `update` que dejara la fecha y borrara
    // el turno —o al revés— produce la fila que la planilla tenía en el 53,8% de los casos: la base
    // lo rechaza con `envios_fecha_turno_juntos`, pero acá el error se dice en castellano.
    //
    // ⚠️ **No se valida contra la grilla de días a propósito.** El reparto normal es lun-vie tarde y
    // mar/jue mañana, y la pantalla ofrece sólo esos turnos; pero un envío especial un sábado tiene
    // que poder salir sin tocar el código. La pantalla avisa, el handler guarda.
    if (b.action === 'agendar' || b.action === 'desagendar') {
      const id = String(b.id || '');
      if (!id) return res.status(400).json({ error: 'Falta el envío.' });

      let parche;
      // Sacar del día a un `entregado` lo reabre (`parcheAlSacarDelDia`) ⇒ su venta del ERP vuelve a la calle.
      let antesDeSacar = null;
      if (b.action === 'desagendar') {
        // 🔴 **Se lee antes de escribir por lo mismo que `agendar`**: el parche depende del estado
        // en el que está la fila. Un `entregado` que se saca del día cae en la bandeja —el filtro
        // pregunta `fecha is null` y nada más— y ahí no tiene un solo botón encima, porque los
        // cerrados no dibujan el de estado ni llevan el cartel de «volvió». Quién se reabre y quién
        // no lo decide `parcheAlSacarDelDia`, que es donde se puede afirmar.
        const { data: actual, error: eLeer } = await supabase
          .from('envios_reparto')
          .select(DE_LA_VENTA)
          .eq('id', id)
          .maybeSingle();
        if (eLeer) throw new Error(eLeer.message);
        parche = parcheAlSacarDelDia(actual);
        antesDeSacar = actual;
      } else {
        if (!esFechaIso(b.fecha)) return res.status(400).json({ error: 'Falta el día del reparto (YYYY-MM-DD).' });
        if (!TURNOS.includes(b.turno)) return res.status(400).json({ error: `El turno tiene que ser ${TURNOS.join(' o ')}.` });
        parche = { fecha: b.fecha, turno: b.turno };

        // 🔑 **Reprogramar un envío que volvió deja rastro del intento.** Se lee la fila antes de
        // escribir porque el paquete **se muda** al día nuevo: el día que falló deja de mostrarlo,
        // y sin esta anotación «cuántas entregas fallan» vuelve a ser la pregunta que la planilla no
        // pudo contestar en dos años. Y vuelve a `pendiente`: sale al día nuevo como cualquier otro,
        // no ya pintado de rojo.
        const { data: actual, error: eLeer } = await supabase
          .from('envios_reparto')
          .select('fecha, turno, estado, datos')
          .eq('id', id)
          .maybeSingle();
        if (eLeer) throw new Error(eLeer.message);
        if (actual && actual.estado === 'no_entregado') {
          Object.assign(parche, conIntentoFallido(actual, { por: yo, at: new Date().toISOString() }));
        }
      }

      const { data, error } = await supabase
        .from('envios_reparto')
        .update({ ...parche, autor: yo, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select(DE_LA_VENTA);
      if (error) throw new Error(error.message);
      if (!data || !data.length) return res.status(404).json({ error: 'Ese envío ya no está.' });
      const { aviso } = antesDeSacar ? await seguirVenta({ antes: antesDeSacar, despues: data[0], usuario: yo, supabase }) : {};
      return res.status(200).json({ ok: true, ...(aviso ? { aviso } : {}) });
    }

    // ── El tilde de «ya lo pagó» ──────────────────────────────────────────────
    //
    // Existe aparte del `guardar` porque es la decisión que cambia lo que el cadete cobra en la
    // puerta, y tiene que poder tomarse desde la fila sin abrir la ficha ni reenviar el resto de los
    // campos: mandar la fila entera para tocar un booleano es la forma de pisar sin querer un monto
    // que otra persona acaba de corregir.
    if (b.action === 'pagado') {
      const id = String(b.id || '');
      if (!id) return res.status(400).json({ error: 'Falta el envío.' });
      const pagado = !!b.envio_pagado;
      const parche = { envio_pagado: pagado, autor: yo, updated_at: new Date().toISOString() };
      // Simétrico al de bonificado: marcar que la clienta lo pagó apaga el «se lo regalamos».
      if (pagado) parche.envio_bonificado = false;
      const { data, error } = await supabase
        .from('envios_reparto')
        .update(parche)
        .eq('id', id)
        .select('id');
      if (error) throw new Error(error.message);
      if (!data || !data.length) return res.status(404).json({ error: 'Ese envío ya no está.' });
      return res.status(200).json({ ok: true });
    }

    // ── Cotizar: el precio del envío, desde la fila ───────────────────────────
    //
    // Un campo solo, por la misma razón que `pagado`: cotizar es lo que se hace de a diez seguidos
    // mirando el mapa, y abrir la ficha entera para escribir un número la reenvía completa —con lo
    // que estaba en pantalla cuando se abrió— y pisa lo que otra persona corrigió mientras tanto.
    if (b.action === 'costo') {
      const id = String(b.id || '');
      if (!id) return res.status(400).json({ error: 'Falta el envío.' });
      const m = monto(b.monto_envio);
      if (m === undefined) return res.status(400).json({ error: 'El precio del envío tiene que ser un número de cero para arriba.' });
      const { data, error } = await supabase
        .from('envios_reparto')
        .update({ monto_envio: m == null ? 0 : m, autor: yo, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select('id');
      if (error) throw new Error(error.message);
      if (!data || !data.length) return res.status(404).json({ error: 'Ese envío ya no está.' });
      return res.status(200).json({ ok: true });
    }

    // ── El tilde de «va bonificado» ───────────────────────────────────────────
    //
    // Un campo solo, calcado de `pagado` y por el mismo motivo. Y **apaga el otro tilde**: los dos
    // juntos son dos verdades sobre la misma plata y `validarEnvio` los rechaza, así que bonificar
    // algo marcado como pagado tiene que resolverse acá y no dejar la fila en un estado que el
    // guardado siguiente va a rebotar sin que nadie entienda por qué.
    if (b.action === 'bonificado') {
      const id = String(b.id || '');
      if (!id) return res.status(400).json({ error: 'Falta el envío.' });
      const bonificado = !!b.envio_bonificado;
      const parche = { envio_bonificado: bonificado, autor: yo, updated_at: new Date().toISOString() };
      if (bonificado) parche.envio_pagado = false;
      const { data, error } = await supabase.from('envios_reparto').update(parche).eq('id', id).select('id');
      if (error) throw new Error(error.message);
      if (!data || !data.length) return res.status(404).json({ error: 'Ese envío ya no está.' });
      return res.status(200).json({ ok: true });
    }

    // ── Corregir quién cobró en la puerta ─────────────────────────────────────
    //
    // 🔴 **Existe porque el portal del cadete sólo puede escribir ±1 día.** Ese límite es la barrera
    // que hace que un link filtrado no entregue la agenda entera, así que no se afloja; pero deja un
    // tilde equivocado sin arreglo posible a partir del segundo día, y ese tilde mueve plata: un
    // `false` de más le saca al cadete de lo que tiene que traer, y uno de menos se lo cobra.
    //
    // 🔑 **Es una corrección del dato, no un hecho nuevo.** Lo que dice `cobrado` es por dónde entró
    // la plata —la mano del cadete o una transferencia al local—, no si entró: un pedido no se
    // entrega si no está pago. Por eso no hay un movimiento de por medio ni nada que anotar en la
    // cuenta corriente: la partición se recalcula sola. Ver `pagoAlLocal`.
    //
    // 🔴 **`valorDeCobro` y no `!!b.cobrado`**, al revés que `pagado` y `bonificado`: son tres
    // valores y el campo ausente significa algo. Con el `!!`, un cuerpo sin el campo escribiría
    // «pagó al local» sobre un envío que el cadete sí cobró, sin que fallara nada.
    if (b.action === 'cobrado') {
      const id = String(b.id || '');
      if (!id) return res.status(400).json({ error: 'Falta el envío.' });
      const cobrado = valorDeCobro(b.cobrado);
      if (cobrado === undefined) {
        return res.status(400).json({ error: 'Quién cobró tiene que ser true (el cadete), false (se pagó al local) o null (sin dato).' });
      }
      // 🔑 Con su venta del ERP ya cerrada, corregir el tilde CORRIGE el cobro de la venta (⛔ choca con `YA_CERRADA`).
      const { data: antes, error: eLeer } = await supabase.from('envios_reparto').select(DE_LA_VENTA).eq('id', id).maybeSingle();
      if (eLeer) throw new Error(eLeer.message);
      const { data, error } = await supabase
        .from('envios_reparto')
        .update({ cobrado, autor: yo, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select(DE_LA_VENTA);
      if (error) throw new Error(error.message);
      if (!data || !data.length) return res.status(404).json({ error: 'Ese envío ya no está.' });
      const { aviso } = await seguirVenta({ antes, despues: data[0], usuario: yo, supabase });
      return res.status(200).json({ ok: true, ...(aviso ? { aviso } : {}) });
    }

    // ── El link del cadete ────────────────────────────────────────────────────
    //
    // 🔴 **Rotar mata el link viejo en el acto**, y eso es lo que se pide del botón: es el camino de
    // revocación. No hay estado de sesión del otro lado —el teléfono guarda token y PIN y los manda
    // en cada pedido— así que cambiar la fila ES cerrar la sesión de todos.
    //
    // El primer token también nace por acá, nunca sembrado en el SQL: un token escrito en un archivo
    // del repo es un token comprometido, y además así el camino que renueva queda ejercido el día
    // uno en vez de descubrirse roto en noviembre.
    if (b.action === 'rotar-token') {
      const token = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
      // Cuatro dígitos, con el cero adelante si toca: es para tipear con una mano arriba de la moto.
      const pin = String(randomInt(0, 10000)).padStart(4, '0');
      const vence = venceElProximoPrimero(new Date().toISOString().slice(0, 10));
      const { error } = await supabase.from('envios_portal').upsert(
        {
          id: 'cadete',
          token,
          token_vence: `${vence}T03:00:00.000Z`, // medianoche de Argentina, no de UTC
          pin,
          pin_fallos: 0,
          pin_bloqueado_hasta: null,
          rotado_por: yo,
          rotado_en: new Date().toISOString(),
        },
        { onConflict: 'id' },
      );
      if (error) throw new Error(error.message);
      return res.status(200).json({ ok: true, token, pin, vence });
    }

    // ── Revisar contra Tienda Nube lo que sigue en la bandeja ─────────────────
    //
    // El cliente bajó las órdenes (pasa por `apiFetch`, como `traer-tn`) y manda, por fila, lo que TN
    // dice HOY. 🔑 **La decisión es de acá**: se relee la fila, se pregunta `revisableEnTN` —una fila de
    // la hoja ⛔ se toca aunque el cliente la mande— y el motivo sale de `motivoDeTN`. El cliente sólo
    // trae el dato.
    //
    // Se guarda también lo que TN dice ahora en `datos.tn`: la copia era la del día que se importó, y
    // la pantalla necesita saber que una orden se CERRÓ para mostrar el aviso.
    if (b.action === 'revisar-tn') {
      const lista = Array.isArray(b.ordenes) ? b.ordenes.slice(0, 500) : [];
      const porId = new Map(lista.filter((o) => o && o.id).map((o) => [String(o.id), o]));
      if (!porId.size) return res.status(200).json({ ok: true, entregadas: 0, canceladas: 0, cerradas: 0 });
      const { data: filas, error: eSel } = await supabase
        .from('envios_reparto')
        .select('id, origen, fecha, estado, datos, resuelto_motivo')
        .in('id', [...porId.keys()]);
      if (eSel) throw new Error(eSel.message);
      const cuenta = { entregadas: 0, canceladas: 0, cerradas: 0 };
      const ahora = new Date().toISOString();
      for (const f of filas || []) {
        if (!revisableEnTN(f)) continue;
        const o = porId.get(f.id);
        const tn = { ...((f.datos && f.datos.tn) || {}), estado_orden: o.estado_orden || null, envio_estado: o.envio_estado || null, revisada_en: ahora };
        const motivo = motivoDeTN(o);
        const parche = { datos: { ...(f.datos || {}), tn }, updated_at: ahora };
        if (motivo === 'tn_entregada' || motivo === 'tn_cancelada') {
          Object.assign(parche, { resuelto_motivo: motivo, resuelto_en: ahora, resuelto_por: 'Tienda Nube' });
          if (motivo === 'tn_entregada') cuenta.entregadas++;
          else cuenta.canceladas++;
        } else if (motivo === 'cerrada') cuenta.cerradas++;
        const { error } = await supabase.from('envios_reparto').update(parche).eq('id', f.id);
        if (error) throw new Error(error.message);
      }
      return res.status(200).json({ ok: true, ...cuenta });
    }

    // ── «Sacar…»: resolver a mano, de a una o varias, y deshacerlo ─────────────
    //
    // `motivo: null` la devuelve a la bandeja. 🔑 **Parche fijo**: sólo las cuatro columnas de
    // `resuelto_*`; ni `estado` ni `fecha` ni `cobrado` (ver `MOTIVOS_RESUELTO`).
    if (b.action === 'resolver') {
      const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(String).filter(Boolean))] : [];
      if (!ids.length) return res.status(400).json({ error: 'Falta el envío.' });
      if (ids.length > 200) return res.status(400).json({ error: 'De a 200 envíos como máximo.' });
      const motivo = b.motivo == null ? null : String(b.motivo);
      if (motivo !== null && !MOTIVOS_A_MANO.includes(motivo)) return res.status(400).json({ error: 'Ese motivo no existe.' });
      const nota = motivo && b.nota ? String(b.nota).trim().slice(0, 300) || null : null;
      if (motivo === 'otro' && !nota) return res.status(400).json({ error: 'Con «Otro» hay que escribir qué pasó.' });
      const ahora = new Date().toISOString();
      const parche = motivo
        ? { resuelto_motivo: motivo, resuelto_en: ahora, resuelto_por: yo, resuelto_nota: nota, updated_at: ahora }
        : { resuelto_motivo: null, resuelto_en: null, resuelto_por: null, resuelto_nota: null, updated_at: ahora };
      const { data, error } = await supabase.from('envios_reparto').update(parche).in('id', ids).select('id');
      if (error) throw new Error(error.message);
      if (!data || !data.length) return res.status(404).json({ error: 'Esos envíos ya no están.' });
      return res.status(200).json({ ok: true, n: data.length });
    }

    if (b.action === 'borrar') {
      const id = String(b.id || '');
      if (!id) return res.status(400).json({ error: 'Falta el envío.' });
      const { data, error } = await supabase.from('envios_reparto').delete().eq('id', id).select(DE_LA_VENTA);
      if (error) throw new Error(error.message);
      // Eliminar un entregado con venta ⇒ la plata de ese cierre ⛔ tiene envío detrás: la venta vuelve a la calle.
      const { aviso } = await seguirVenta({ antes: data && data[0], despues: null, usuario: yo });
      return res.status(200).json({ ok: true, ...(aviso ? { aviso } : {}) });
    }

    // ── «No entregado» sin reintento: anular su venta del ERP (contrato §20.4) ──────────────────
    //
    // 🔑 Lo ofrece la pantalla en un `no_entregado` con venta; si se reprograma, ⛔ (vuelve a `pendiente` y la venta
    // sigue). Anular es del ERP ⇒ pide el permiso de anular del ERP en la marca del envío (`puedeErp`), ⛔ el de Envíos.
    if (b.action === 'anular-venta') {
      const id = String(b.id || '');
      if (!id) return res.status(400).json({ error: 'Falta el envío.' });
      const { data: envio, error: eLeer } = await supabase.from('envios_reparto').select(`${DE_LA_VENTA}, orden_numero, datos`).eq('id', id).maybeSingle();
      if (eLeer) throw new Error(eLeer.message);
      if (!envio) return res.status(404).json({ error: 'Ese envío ya no está.' });
      if (!puedeErp(perfil, envio.store, permisoErpDe({ method: 'POST', accion: 'anular' }))) {
        return res.status(403).json({ error: 'Tu rol no puede anular ventas en Areben Gestión.' });
      }
      if (!puedeAnularVenta(envio)) return res.status(409).json({ error: 'Sólo se anula la venta de un envío «no entregado».' });
      const r = await anularVentaDeEnvio({ envio, usuario: yo || 'envíos' });
      if (!r.ok) return res.status(r.status).json({ error: r.error });
      // Queda anotado en el envío para que la pantalla ⛔ vuelva a ofrecerlo (`datos` se APILA: ahí vive la orden de TN).
      const datos = { ...(envio.datos || {}), venta_anulada: { at: new Date().toISOString(), por: yo } };
      await supabase.from('envios_reparto').update({ datos, autor: yo, updated_at: new Date().toISOString() }).eq('id', id);
      return res.status(200).json({ ok: true });
    }

    // ── Un movimiento de plata entre el cadete y el local ─────────────────────
    //
    // 🔑 **El cliente manda la clase y un monto positivo; el signo lo pone `montoDelMovimiento`.**
    // Es el único lugar donde el signo se decide, acá y en la pantalla, la misma función. Si el
    // monto viajara ya firmado, un `-` de más en el input daría vuelta el sentido del movimiento sin
    // que nada se queje: rendir $10.000 y que nos deban $10.000 son números igual de plausibles.
    //
    // La fecha es la del movimiento y **no** tiene que ser un día de reparto: el jueves que rinde lo
    // del lunes al miércoles es un movimiento del jueves. Por eso no se valida contra la grilla.
    if (b.action === 'movimiento') {
      const fila = {
        id: b.id || `mv${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        fecha: b.fecha,
        monto: montoDelMovimiento(b.clase, b.monto),
        nota: b.nota ? String(b.nota) : null,
        autor: yo,
      };
      const mal = validarMovimiento(fila);
      if (mal) return res.status(400).json({ error: mal });

      const { error } = await supabase.from('envios_movimientos').insert(fila);
      if (error) throw new Error(error.message);
      return res.status(200).json({ ok: true, id: fila.id });
    }

    // 🔑 **Anular, no borrar.** Puede haber un recibo impreso en la mano del cadete: si la fila
    // desaparece, ese papel habla de algo que en el sistema no existe y la conversación vuelve a ser
    // la memoria de dos personas contra un papel. Queda quién lo anuló y cuándo.
    if (b.action === 'anular-movimiento') {
      const id = String(b.id || '');
      if (!id) return res.status(400).json({ error: 'Falta el movimiento.' });
      const { error } = await supabase
        .from('envios_movimientos')
        .update({ anulado_en: new Date().toISOString(), anulado_por: yo })
        .eq('id', id);
      if (error) throw new Error(error.message);
      return res.status(200).json({ ok: true });
    }

    // ── El mapa de zonas ──────────────────────────────────────────────────────
    //
    // Guardar una zona a mano: el precio, el nombre, la marca de coordinar y los días. El dibujo no
    // se toca desde acá —para eso está importar— pero viaja igual, porque el `check` de la base
    // exige `poligono not null` y una zona sin él no se puede escribir.
    if (b.action === 'zona-guardar') {
      const z = b.zona || {};
      const zona = {
        id: String(z.id || '') || randomUUID(),
        nombre: String(z.nombre || '').trim(),
        tipo: z.tipo === 'exclusion' ? 'exclusion' : 'servicio',
        // 🔴 El precio entra por `num`, no por `Number(...) || null`: con ese `||`, un precio
        // tipeado en cero se guardaría como `null` y el mensaje de error hablaría de un campo vacío
        // que en la pantalla tiene un número escrito.
        precio: z.tipo === 'exclusion' ? null : num(z.precio),
        prioridad: Number.isInteger(Number(z.prioridad)) ? Number(z.prioridad) : 1,
        coordinar: z.coordinar === true,
        dias: Array.isArray(z.dias) && z.dias.length ? z.dias.map(Number) : null,
        turnos: Array.isArray(z.turnos) && z.turnos.length ? z.turnos.map(String) : null,
        poligono: z.poligono,
        autor: yo,
        updated_at: new Date().toISOString(),
      };
      const mal = validarZona(zona);
      if (mal.length) return res.status(400).json({ error: mal.join(' · ') });

      const { error } = await supabase.from('envios_zonas').upsert(zona, { onConflict: 'id' });
      if (error) throw new Error(error.message);
      return res.status(200).json({ ok: true, id: zona.id });
    }

    if (b.action === 'zona-borrar') {
      const id = String(b.id || '');
      if (!id) return res.status(400).json({ error: 'Falta la zona.' });
      const { error } = await supabase.from('envios_zonas').delete().eq('id', id);
      if (error) throw new Error(error.message);
      return res.status(200).json({ ok: true });
    }

    // ── Importar el JSON que exporta el mapa ──────────────────────────────────
    //
    // 🔑 **El plan lo calcula el servidor y la previsualización sale del MISMO llamado**, con
    // `confirmar: false`. Si la pantalla calculara lo que va a pasar y el servidor decidiera aparte,
    // se puede mostrar «14 quedan igual» y escribir otra cosa — y lo que se pisa son los precios de
    // todas las zonas a la vez, que es de lo que nadie se da cuenta hasta que el cadete cobra de
    // menos durante una semana.
    if (b.action === 'zonas-importar') {
      const { data: actuales, error: eLeer } = await supabase.from('envios_zonas').select(CAMPOS_ZONA);
      if (eLeer) throw new Error(eLeer.message);

      const plan = planDeImportacion(b.archivo, actuales || [], { ajuste: num(b.ajuste) || 0 });
      const resumen = {
        nuevas: plan.nuevas.map((z) => ({ nombre: z.nombre, tipo: z.tipo, precio: z.precio })),
        actualizadas: plan.actualizadas.map((z) => ({ nombre: z.nombre, cambios: z.cambios, precio: z.precio })),
        iguales: plan.iguales.map((z) => z.nombre),
        ausentes: plan.ausentes.map((z) => z.nombre),
        problemas: plan.problemas,
      };
      if (b.confirmar !== true) return res.status(200).json({ ok: true, plan: resumen, escrito: false });

      // 🔴 Con problemas no se escribe NADA. Media importación deja el mapa en un estado que nadie
      // pidió y que no se puede deshacer mirando el archivo: unas zonas nuevas, otras viejas, y la
      // pantalla proponiendo precios de las dos épocas.
      if (plan.problemas.length) {
        return res.status(400).json({ error: `El archivo tiene ${plan.problemas.length} zona(s) con problemas.`, plan: resumen });
      }

      const ahora = new Date().toISOString();
      const filas = [
        ...plan.nuevas.map((z) => ({ ...z, id: randomUUID(), coordinar: false, dias: null, turnos: null })),
        // `cambios` es para que la pantalla pueda listar qué se toca; no es una columna.
        ...plan.actualizadas.map(({ cambios, ...z }) => z),
      ].map((z) => ({ ...z, autor: yo, updated_at: ahora }));

      if (filas.length) {
        const { error } = await supabase.from('envios_zonas').upsert(filas, { onConflict: 'id' });
        if (error) throw new Error(error.message);
      }
      return res.status(200).json({ ok: true, plan: resumen, escrito: true });
    }

    // ── Cotizar UNA dirección suelta, sin envío que la sostenga ───────────────
    //
    // 🔑 **Acá la dirección SÍ viene del body, y es exactamente lo contrario de lo que hace
    // `zonas-sugerir` unas líneas más abajo.** La diferencia no es de confianza, es que esta acción
    // **no conoce ningún envío**: no recibe `id`, no lee `envios_reparto`, y lo que devuelve no
    // tiene dónde pegarse. El agujero que aquel comentario cierra se escribe «cotizame ESTA otra
    // dirección y aplicámelo a ESE envío», y acá esa oración no se puede ni formar.
    //
    // 🔴 **Por eso `zonas-sugerir` no se relajó para aceptar direcciones sueltas.** Habría sido una
    // acción menos y dejaría las dos mitades juntas: el mismo llamado con `id` y con `direccion`, y
    // el día que alguien mande los dos, nadie sabe cuál gana. Dos acciones que no se pisan valen más
    // que la línea que ahorrarían.
    //
    // 🔑 **Superficie**: quien llega acá ya pasó por `exigirUsuario` y `puedeEnvios`, o sea que ya
    // podía geocodificar **cien** direcciones de un saque con la otra acción. Ésta hace una.
    //
    // ⛔ **No escribe nada**, igual que su hermana: el único `select` es al mapa. El precio llega a
    // la base sólo si una persona aprieta «cargar este envío», ve el número en un campo editable y
    // guarda — o sea, por `action: 'guardar'`, como cualquier alta a mano.
    if (b.action === 'zonas-cotizar') {
      const direccion = String(b.direccion == null ? '' : b.direccion).trim();
      const localidad = String(b.localidad == null ? '' : b.localidad).trim();
      const cp = String(b.cp == null ? '' : b.cp).trim();

      if (!direccion) return res.status(400).json({ error: 'Escribí la dirección.' });
      // Sin localidad no se pregunta, y no es una validación de formulario: Georef necesita el
      // pueblo, y la diferencia entre Rosario y Funes la decide ese dato. Preguntar sólo por la
      // provincia hace que una calle de Funes matchee su homónima de Rosario y devuelva un punto
      // **preciso** en la zona equivocada.
      if (!localidad) {
        return res.status(400).json({ error: 'Escribí la localidad: sin ella el mapa no distingue una calle de Funes de su homónima de Rosario.' });
      }
      // 🔴 **Largo: se RECHAZA, nunca se recorta.** Un `slice` acá cotiza una dirección que no es la
      // que se pidió, contesta 200 y el número sale con la misma cara de bueno que los demás.
      if (direccion.length > 200 || localidad.length > 80 || cp.length > 12) {
        return res.status(400).json({ error: 'La dirección, la localidad o el código postal son demasiado largos.' });
      }

      const { data: mapa, error: errZonas } = await supabase.from('envios_zonas').select(CAMPOS_ZONA);
      if (errZonas) throw new Error(errZonas.message);
      const zonas = mapa || [];
      // Desde el 15-nov-2026 las zonas sólo aportan la EXCLUSIÓN: el precio es la tarifa
      // (`lib/envios/tarifa.core.js`), así que un mapa vacío ya no frena la cotización.

      // El candado, igual que en la bandeja: el `cp` va SIEMPRE, porque es la segunda señal con la
      // que se caza la localidad que miente. Dejarlo afuera no rompe nada — afloja en silencio.
      const c = consultaDe({ direccion, localidad, cp });
      if (c.estado) {
        // Se contesta sin gastar una consulta a un servicio ajeno y gratis.
        return res.status(200).json({
          ok: true,
          cotizacion: { estado: c.estado, precio: null, zona: null, motivo: motivoDeSugerencia(c.estado, c) },
        });
      }

      // `provincia` es constante de verdad: la moto reparte en Santa Fe. Una localidad de otra
      // provincia tiene que salir sin ubicar, que es la respuesta correcta.
      const [cotizada] = await cotizarPuntos(
        [{ clave: 'suelta', marca: b.marca === 'bdi' ? 'bdi' : 'zattia', intentos: c.intentos, localidad: c.localidad, reintento: c.reintento, provincia: 'Santa Fe' }],
        zonas,
      );
      const { clave, ...cotizacion } = cotizada;
      return res.status(200).json({ ok: true, cotizacion });
    }

    // ── Proponer el precio de un puñado de filas, por zona ────────────────────
    //
    // 🔑 **No escribe nada.** Devuelve una sugerencia por fila y el campo del precio sigue vacío
    // hasta que alguien aprieta "usar": lo decidió Bruno y es lo que hace que un precio de la zona de
    // al lado no llegue a la calle. Escribir el precio es `action: 'costo'`, de a uno, como siempre.
    //
    // 🔑 **La dirección se lee de la base, no del body.** La pantalla ya la tiene, pero mandarla
    // desde el cliente abriría un camino para pedir el precio de una dirección que no es la del
    // envío — y el número que vuelve tiene cara de oficial.
    if (b.action === 'zonas-sugerir') {
      const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map((x) => String(x || '')).filter(Boolean))];
      if (!ids.length) return res.status(400).json({ error: 'No vino ningún envío para cotizar.' });
      // El tope es el del lote de Georef. Sin él, una bandeja grande se convierte en una tanda de
      // consultas encadenadas contra un servicio ajeno y gratis, y el pedido muere por timeout.
      if (ids.length > 100) return res.status(400).json({ error: 'De a 100 envíos como máximo.' });

      // 🔴 **`cp` va en el `select` y no es de adorno**: es la segunda señal con la que `consultaDe`
      // caza la localidad que miente, y una columna que falta acá llega `undefined` al candado, que
      // la lee como "no hay CP" y afloja **sin que falle nada**. Es exactamente lo que pasó con
      // `cobrado`, que el portal escribía y ninguna pantalla veía.
      const [env, zon] = await Promise.all([
        supabase.from('envios_reparto').select('id, store, direccion, localidad, cp').in('id', ids),
        supabase.from('envios_zonas').select(CAMPOS_ZONA),
      ]);
      if (env.error) throw new Error(env.error.message);
      if (zon.error) throw new Error(zon.error.message);

      const zonas = zon.data || [];
      // Desde el 15-nov-2026 las zonas sólo aportan la EXCLUSIÓN: el precio es la tarifa
      // (`lib/envios/tarifa.core.js`), así que un mapa vacío ya no frena la cotización.

      // Primera mitad del candado: las que ni se preguntan quedan resueltas acá y no gastan consulta.
      const sugerencias = [];
      const aPreguntar = [];
      for (const e of env.data || []) {
        const c = consultaDe(e);
        if (c.estado) {
          sugerencias.push({ id: e.id, estado: c.estado, precio: null, zona: null, motivo: motivoDeSugerencia(c.estado, c) });
          continue;
        }
        // `provincia` es obligatoria en `geocodificarEnEscalera` desde que el PRM también lo llama
        // (para locales de CABA). Acá es constante de verdad: la moto reparte en Santa Fe.
        aPreguntar.push({ clave: e.id, marca: e.store, intentos: c.intentos, localidad: c.localidad, reintento: c.reintento, provincia: 'Santa Fe' });
      }

      // Las dos vueltas —y sobre todo su orden— viven en `cotizarPuntos`, arriba: es lo único que
      // esta acción comparte con la cotización de una dirección suelta, y es justo lo que no puede
      // estar escrito dos veces.
      for (const { clave, ...resto } of await cotizarPuntos(aPreguntar, zonas)) {
        sugerencias.push({ id: clave, ...resto });
      }

      return res.status(200).json({ ok: true, sugerencias });
    }

    return res.status(400).json({ error: 'Acción desconocida.' });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
}
