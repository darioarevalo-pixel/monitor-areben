// **Google Geocoding como RESPALDO de Georef** (7-dic-2026). Puro: arma la consulta y traduce la
// respuesta a la forma de Georef, para que todo lo de abajo (`puntoDeGeoref`, el candado, las zonas)
// no se entere de quién contestó.
//
// Lo pidió Bruno el 7-dic, con Georef caído desde las 10:33 (521 en todo `apis.datos.gob.ar`):
// Google, y **sólo cuando Georef falla**. Si Georef contesta —aunque sea «no la encontré»— manda
// Georef: el respaldo no es una segunda opinión para las que no ubicó.
//
// # Por qué la traducción es más desconfiada que Georef
//
// 🔴 **Georef RESTRINGE y Google SUGIERE.** A Georef se le manda `provincia` y `localidad` y busca
// adentro; a Google se le pueden pasar como `components`, pero `locality` y `administrative_area`
// sólo **sesgan**: si no encuentra la calle en Funes, contesta la homónima de Rosario con cara de
// resultado bueno. Es el geocoder que inventa lejos por el que se descartó Nominatim. Por eso acá
// se exige **después**, mirando lo que contestó:
//
// - la **provincia** del resultado es la pedida;
// - la **localidad** del resultado es la pedida (en CABA la provincia ya es la ciudad);
// - `partial_match` ⇒ nada: es Google diciendo «encontré algo parecido»;
// - la **altura** sólo vale si el `street_number` que devolvió es **el mismo número** que se pidió
//   y el punto es de una puerta (`ROOFTOP` o `RANGE_INTERPOLATED`), no el centro de la calle;
// - la **calle** termina con la misma palabra que la pedida (el apellido: lo que la escalera nunca saca);
// - la **esquina** sólo vale si el resultado es de tipo `intersection`.
//
// Si la calle y la localidad coinciden pero no la altura, se devuelve **sin altura**: Georef hace
// lo mismo y `sugerenciaDePunto` lo frena como «la calle sí, la altura no». Ante la duda, `null`:
// quedarse sin precio es barato, un precio de la zona de al lado no lo caza nadie.

const URL_GOOGLE = 'https://maps.googleapis.com/maps/api/geocode/json';

/** Minúsculas, sin acentos, sin «provincia de», espacios simples. */
export function normalizar(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/^provincia de\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const CABA = new Set(['ciudad autonoma de buenos aires', 'caba', 'capital federal']);

function esCaba(s) {
  return CABA.has(normalizar(s));
}

/** El cruce «Rioja y Corrientes» → ['Rioja', 'Corrientes']; si no es un cruce, `null`. */
function cruce(texto) {
  const m = String(texto || '').match(/^(.+?)\s+(?:y|e|&)\s+(.+)$/i);
  if (!m || /\d\s*$/.test(m[1]) || /^\d+$/.test(m[2].trim())) return null;
  return [m[1].trim(), m[2].trim()];
}

/** La altura que se pidió: el último número del intento («Garay Bis 47» → 47). */
function alturaPedida(texto) {
  const m = String(texto || '').trim().match(/(\d+)\s*$/);
  return m ? Number(m[1]) : null;
}

/** «Rodriguez 1062» y «Martín Rodríguez» terminan igual; «Martin 500» y «Martín Güemes», no. */
function mismaUltimaPalabra(pedida, devuelta) {
  const nombre = normalizar(pedida).replace(/\s*\d+\s*$/, '').split(' ').filter(Boolean);
  const ruta = normalizar(devuelta).split(' ').filter(Boolean);
  return nombre.length > 0 && ruta.length > 0 && nombre[nombre.length - 1] === ruta[ruta.length - 1];
}

/** La URL de una consulta. `clave` es la API key; nunca se loguea esta URL. */
export function urlDeGoogle(pedido, clave) {
  const esquina = cruce(pedido.direccion);
  const calle = esquina ? `${esquina[0]} & ${esquina[1]}` : pedido.direccion;
  const params = new URLSearchParams({
    address: [calle, pedido.localidad, pedido.provincia, 'Argentina'].filter(Boolean).join(', '),
    components: 'country:AR',
    language: 'es',
    region: 'ar',
    key: clave,
  });
  return `${URL_GOOGLE}?${params}`;
}

function componente(r, tipo) {
  const c = (r.address_components || []).find((x) => (x.types || []).includes(tipo));
  return c ? c.long_name : null;
}

/**
 * **Lo que contestó Google, en la forma de una dirección de Georef — o `null`.**
 *
 * `json` es la respuesta entera de Google para UN pedido. Tira error si Google no contestó como
 * servicio (clave inválida, cupo agotado): eso no es «no la encontré» y no puede pasar por tal.
 */
export function direccionDeGoogle(pedido, json) {
  const status = json && json.status;
  if (status === 'ZERO_RESULTS') return null;
  if (status !== 'OK') {
    // Sin `error_message`: puede traer el pedido, y un texto de plataforma no se guarda tal cual.
    throw new Error(`Google contestó ${status || 'nada'}`);
  }
  const r = (json.results || [])[0];
  if (!r || r.partial_match) return null;

  const lat = Number(r.geometry && r.geometry.location && r.geometry.location.lat);
  const lon = Number(r.geometry && r.geometry.location && r.geometry.location.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const provincia = componente(r, 'administrative_area_level_1');
  if (!provincia || normalizar(provincia) !== normalizar(pedido.provincia)) {
    if (!(esCaba(provincia) && esCaba(pedido.provincia))) return null;
  }
  const localidad = componente(r, 'locality');
  if (!esCaba(pedido.provincia)) {
    if (!localidad || normalizar(localidad) !== normalizar(pedido.localidad)) return null;
  }
  const nombreLocalidad = localidad || pedido.localidad;

  const tipos = r.types || [];
  const tipoPunto = r.geometry && r.geometry.location_type;
  const esquina = cruce(pedido.direccion);

  let nomenclatura;
  let altura = null;
  if (esquina) {
    if (!tipos.includes('intersection')) return null;
    nomenclatura = `${esquina[0].toUpperCase()} (ESQUINA ${esquina[1].toUpperCase()})`;
  } else {
    const calle = componente(r, 'route');
    if (!calle) return null;
    // 🔴 **La última palabra de la calle tiene que ser la misma** (medido el 7-dic con la clave
    // real): la escalera despoja los nombres de pila, y «San Martin 500, Roldán» bajó a «Martin 500»,
    // que Google contestó como **MARTÍN GÜEMES 500**: otra calle, con punto preciso. Georef no hacía
    // eso; Google sí. El apellido es lo que la escalera nunca saca, así que es lo que se exige.
    if (!mismaUltimaPalabra(pedido.direccion, calle)) return null;
    const pedida = alturaPedida(pedido.direccion);
    const devuelta = Number(componente(r, 'street_number'));
    const dePuerta = tipoPunto === 'ROOFTOP' || tipoPunto === 'RANGE_INTERPOLATED';
    if (pedida != null && devuelta === pedida && dePuerta) altura = pedida;
    nomenclatura = altura != null ? `${calle.toUpperCase()} ${altura}` : calle.toUpperCase();
  }

  return {
    fuente: 'google',
    ubicacion: { lat, lon },
    altura: { valor: altura },
    nomenclatura: `${nomenclatura}, ${nombreLocalidad}, ${pedido.provincia}`,
    localidad_censal: { nombre: nombreLocalidad },
    provincia: { nombre: pedido.provincia },
  };
}
