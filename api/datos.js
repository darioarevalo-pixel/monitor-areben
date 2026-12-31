// Una puerta para los recursos propios del monitor que no son de post-venta.
//
// Nació como `tienda.js` con un solo recurso y ya tiene dos de dominios distintos —los
// productos apartados de la revisión de fotos y el tablero de diseños—, así que se llama por
// lo que es. Es un router por lo que aprendimos en la Fase 2A: Vercel cuenta **una función serverless por archivo de ruta** en `api/`, y el
// plan Hobby admite 12. Sumar un archivo por cada cosita nueva ya frenó todos los deploys
// una vez —sin error visible, con la app sirviendo la versión anterior—, así que cada
// dominio entra por una puerta y crece con `?recurso=`.
//
// Los archivos con `_` no son rutas (Vercel los ignora), por eso el handler real vive en
// `_tn-ignorados.js` y acá solo se despacha. La auth la valida cada handler.
//
//   GET/POST /api/datos?recurso=ignorados|disenos|disenos-rondas|votacion|norte|fotos-verificadas|tn-desc|tn-desc-ia|meta-funnel|meta-rentabilidad|calendario|liquidacion|atencion|sistema|organizacion|agenda|crm|logistica|costos|proveedor-erp|espejo|buzon|pedidos-clientes|ventas-diarias|clavados|recepciones|oc-webhook|prm|acreedores|compromisos|cuentas|adelantos|adelantos-puente|gastos-puente|modelos|precios|destacados|exhib|mapa-local|exhibicion-bdi|ubicaciones-local|cobranzas|seguimiento-envios|pagos-recibidos|erp|caja|mp-aviso|repo-armado|reportes|preguntas|errores|tn-erp|prospectos|sesion&...
import { medirPedido } from '../lib/tiempos.core.js';
import ignorados from './_tn-ignorados.js';
import disenos from './_disenos.js';
import disenosRondas from './_disenos-rondas.js';
import disenosVotacion from './_disenos-votacion.js';
import fotosVerificadas from './_tn-fotos-verificadas.js';
import tnDesc from './_tn-desc.js';
import tnDescIa from './_tn-desc-ia.js';
import metaFunnel from './_meta-funnel.js';
import calendario from './_calendario.js';
import liquidacion from './_liquidacion.js';
import atencion from './_atencion.js';
import sistema from './_sistema.js';
import organizacion from './_organizacion.js';
import reportes from './_reportes.js';
import reportesMaketa from './_reportes-maketa.js';
import preguntas from './_preguntas.js';
import errores from './_errores.js';
import alertas from './_alertas.js';
import agenda from './_agenda.js';
import vigiaErp from './_vigia-erp.js';
import parteBdi from './_parte-bdi.js';
import fotosZattia from './_fotos-zattia.js';
import cajaAtar from './_caja-atar.js';
import relojDevolucion from './_erp-devolucion.js';
import relojMayorista from './_erp-mayorista-vencer.js';
import mpAviso from './_mp-aviso.js';
import juliaTelegram from './_julia-telegram.js';
import syncTn from './_sync-tn.js';
import metaRentabilidad from './_meta-rentabilidad.js';
import envios from './_envios.js';
import crm from './_crm.js';
import logistica from './_logistica.js';
import costos from './_costos.js';
import proveedorErp from './_proveedor-erp.js';
import espejo from './_espejo.js';
import mcp from './_mcp.js';
import memo from './_memo.js';
import buzon from './_buzon.js';
import pedidosClientes from './_pedidos-clientes.js';
import norte from './_norte.js';
import mktVentas from './_mkt-ventas.js';
import ventasDiarias from './_ventas-diarias.js';
import clavados from './_clavados.js';
import recepciones from './_recepciones.js';
import prm from './_prm.js';
import comprasFlores from './_compras-flores.js';
import insumos from './_insumos.js';
import modelos from './_modelos.js';
import ocWebhook from './_oc-webhook.js';
import ingresosLectura from './_ingresos-lectura.js';
import acreedores from './_acreedores.js';
import compromisos from './_compromisos.js';
import cuentas from './_cuentas.js';
import adelantos from './_adelantos.js';
import adelantosPuente from './_adelantos-puente.js';
import gastosPuente from './_gastos-puente.js';
import precios from './_precios.js';
import destacados from './_destacados.js';
import exhib from './_exhib.js';
import mapaLocal from './_mapa-local.js';
import exhibicionBdi from './_exhibicion-bdi.js';
import ubicacionesLocal from './_ubicaciones-local.js';
import cobranzas from './_cobranzas.js';
import seguimientoEnvios from './_seguimiento-envios.js';
import pagosRecibidos from './_pagos-recibidos.js';
import erp from './_erp.js';
import sesion from './_sesion.js';
import caja from './_caja.js';
import repoArmado from './_repo-armado.js';
import tnErp from './_tn-erp.js';
import tiendaZattia from './_tienda-zattia.js';
import prospectos from './_prospectos.js';
import { soloMismoOrigen } from './_auth.js';

// `meta-funnel`, `meta-rentabilidad` y `calendario` entran por acá y NO por api/meta-ads.js, aunque
// el tema sea el mismo: aquel endpoint corta con 500 si falta o vence META_ADS_TOKEN, y ninguno de
// los tres necesita hablar con Meta —el umbral de rentabilidad sale de la economía del producto—.
// Atarlos a ese token los mataría justo cuando marketing tiene que estar craneando las piezas, o
// cuando hay que decidir si algo rinde.
const RECURSOS = {
  ignorados,
  disenos,
  // Las rondas de votación del tablero de diseños. Son DOS recursos y no uno a propósito:
  // `disenos-rondas` pide sesión y permiso de la sección, y `votacion` **no pide nada** porque lo
  // abre el equipo desde el celular con el link. Mismo criterio que `reclamos`/`reclamo` y
  // `canjes`/`canje` en `api/postventa.js`: un verbo abierto no convive con verbos con login en el
  // mismo archivo, que es como se cuela el que se olvidó de pedir la sesión.
  'disenos-rondas': disenosRondas,
  votacion: disenosVotacion,
  'fotos-verificadas': fotosVerificadas,
  'tn-desc': tnDesc,
  // El redactor con IA. Entra por acá y no por un archivo propio como todo el resto, y además
  // va SEPARADO de `tn-desc` a propósito: `tn-desc` guarda y no gasta un peso, éste no guarda
  // nada y factura en cada llamada. Mezclarlos dejaría el gasto atrás del mismo `op` que un
  // guardado.
  'tn-desc-ia': tnDescIa,
  'meta-funnel': metaFunnel,
  'meta-rentabilidad': metaRentabilidad,
  calendario,
  // `norte` es la vista de Direccion hacia adelante: cruza el ritmo de venta con las importaciones
  // que vienen y sus plazos de pago. Entra por aca —y no por un archivo de ruta propio— porque el
  // plan Hobby admite 12 funciones y cada ruta cuenta una.
  norte,
  // Ventas de Marketing: un solo verbo, traer las ventas de hoy al espejo. Entra por acá y no por
  // un archivo de ruta propio por lo mismo que `norte` — el plan Hobby admite 12 funciones.
  'mkt-ventas': mktVentas,
  // La venta día a día, por canal, en unidades y en plata. Es la otra pestaña de Ventas mensuales y
  // entra por acá y no por un archivo de ruta propio, como todo el resto (12 funciones en Hobby).
  // Existe como puerta porque **el ETL no baja la plata** y no se lo va a hacer bajar: el
  // razonamiento está en `lib/liquidacion/ventas.ts`. Sólo GET, no escribe nada.
  'ventas-diarias': ventasDiarias,
  clavados,
  liquidacion,
  atencion,
  // `sistema` y `agenda` son los que no tienen marca: novedades, manuales y las promociones
  // bancarias no son de BDI ni de Zattia, y por eso sus handlers no validan `store`. En la agenda,
  // que una promo valga sólo para una marca se dice con su columna `marcas`, que es una lista.
  sistema,
  // "Organización": de quién es cada cosa, sin fecha. Tampoco tiene marca —la misma persona
  // responde en las dos— y entra por acá y no por un archivo de ruta propio, como todo el resto
  // (12 funciones de Hobby, hay 7). Es la contracara de `agenda`: aquélla contesta "¿qué me toca
  // hoy?" y ésta "¿de quién es esto?".
  organizacion,
  // «Ayuda / problemas» (Bruno, 12-oct): el botón de abajo a la derecha. Sin marca, como `organizacion`.
  reportes,
  // Los de Maketa, con su llave y sin sesión: sólo crea.
  'reportes-maketa': reportesMaketa,
  // Arebot: el equipo pregunta y contesta la IA con los manuales publicados. Sin marca, base de BDI. 🔴 Gasta plata: tiene tope por mes.
  preguntas,
  errores,
  // La bandeja de ADMINISTRACIÓN (Bruno 30-nov): la 1ª alerta es «No encontrado» del armado de la reposición.
  alertas,
  agenda,
  // Ledger del sync de ventas TN→GN (Stunned). Entra por acá y no por un archivo propio en `api/`
  // porque el repo está a 3 funciones del límite del plan Hobby.
  'sync-tn': syncTn,
  // Envíos del día: la hoja del cadete. Tampoco tiene `store` en la puerta —el reparto mezcla las
  // dos marcas en la misma mochila— pero cada envío sí lleva la suya.
  envios,
  // El padrón del CRM. Entra por acá porque es el escalón 2 de la Fase S: la tabla `clientes` sale
  // del navegador para que se le pueda revocar el `select` a la anon key.
  crm,
  // El mapa de locales del CRM (los de Google Maps que todavía no compran). Ver `api/_prospectos.js`.
  prospectos,
  // El puente a Logística del panel de WhatsApp (sólo consultas por ahora). Ver `api/_logistica.js`.
  logistica,
  // El costo de los productos, por lo mismo (pieza B del escalón 3). A diferencia de los otros, es
  // un enriquecimiento opcional: sin permiso contesta 200 con la lista vacía en vez de 403, porque
  // el ETL de las 11 personas que no ven costos tiene que terminar igual.
  costos,
  // El proveedor de la ficha del ERP, para completar el que la copia de GN trae vacío (Darío 1-dic). Ver `_proveedor-erp.js`.
  'proveedor-erp': proveedorErp,
  // El espejo de GN (`inventario` y las 3 vistas materializadas), escalón 4 de la Fase S. A
  // diferencia de los otros dos es un PASE —reenvía la consulta de PostgREST tal cual— porque
  // tiene once lectores en el navegador y once consultas con nombre se desincronizan. Los
  // candados que lo hacen seguro están explicados en `_espejo.js`.
  espejo,
  // El Friday memo de Dirección. Tampoco tiene `store` —el memo es de la empresa y adentro tiene
  // las tres líneas—, y por eso su handler no valida marca. Mismo caso que `sistema`.
  memo,
  // Insumos: lo que la empresa consume y no vende (bolsas, rollos, yerba). Entra por acá y no por
  // un archivo de ruta propio, como todo el resto (12 funciones de Hobby). Sus tablas viven sólo en
  // la base de BDI —una caja de bolsas no es de una marca— pero la puerta SÍ valida `store`, porque
  // el permiso de la sección es por marca.
  insumos,
  // Modelos: el padrón de las modelos (Model Management). Entra por acá y no por un archivo de
  // ruta propio, como todo el resto (12 funciones de Hobby). Su tabla vive sólo en la base de BDI
  // —la misma modelo hace las dos marcas— pero la puerta SÍ valida `store`, porque el permiso de
  // la sección es por marca. Mismo arreglo que `insumos`.
  modelos,
  // Mensajes de clientes. Entra por acá y no por un archivo de ruta propio como todo el resto: el
  // plan Hobby admite 12 funciones y cada ruta cuenta una. Tampoco valida `store` en la puerta —la
  // bandeja es una sola, como la de Envíos— pero adentro recorta a las marcas del perfil.
  buzon,
  // Faltantes: lo que un cliente pidió y no teníamos. Entra por acá y no por un archivo de ruta
  // propio, como todo el resto (12 funciones de Hobby). Sí valida `store`: su tabla vive en la base
  // de CADA marca, porque lo que se decide con ella es qué compra cada una.
  'pedidos-clientes': pedidosClientes,
  // "Lo que entró": las órdenes de compra que el sistema de Ingresos confirma como recibidas, con
  // lo pedido contra lo contado. Entra por acá y no por un archivo de ruta propio, como todo el
  // resto (12 funciones de Hobby). ⛔ Sólo LEE.
  recepciones,
  // 🔴 **Éste no pide sesión**: lo llama el sistema de Ingresos, que es otro servidor, y se
  // autentica con la firma HMAC del estándar Standard Webhooks. Es el mismo par que
  // `disenos-rondas`/`votacion`: dos recursos y no uno, para que el verbo abierto viva en su
  // archivo y nadie le agregue al lado un verbo que se olvidó de pedir la sesión.
  //
  // ⚠️ El emisor tiene cargada `/api/datos?recurso=oc-webhook` o la dirección propia del ERP,
  // `/api/erp/ingreso`, que es una reescritura de `vercel.json` a este mismo recurso. Cambiarle el
  // nombre al recurso apaga el envío por LAS DOS sin que falle nada acá (lo frena
  // tests/erp-ingreso-ruta.test.ts).
  'oc-webhook': ocWebhook,
  // La lectura de la API de Ingresos, que reemplaza a ese aviso. Sin sesión: la llama el cron con CRON_SECRET.
  'ingresos-lectura': ingresosLectura,
  // Las URLs de privacidad de la app de TN «Areben ERP» (sin sesión: las llama Tienda Nube). En el Partner
  // Portal van como `/api/datos?recurso=tn-erp&accion=store-redact` (y `customers-redact`, `customers-data-request`).
  'tn-erp': tnErp,
  // Lo que la tienda online de Zattia le pide al ERP (cartel «Exclusivo online» y orden de /bikinis/). Sin sesión: lo pide
  // el navegador de la clienta. ⛔ Devuelve sólo ids de producto de TN (ver el archivo).
  'tienda-zattia': tiendaZattia,
  // PRM y Recorridas: la relación con el proveedor y el viaje a comprarle. Es UN recurso para DOS
  // secciones (`prm` lee la ficha, `recorridas` escribe lo de la calle) porque es el mismo dato;
  // el permiso se separa adentro, acción por acción.
  prm,
  // Compras en Flores: lo que se compró en cada viaje, cuánto factura el proveedor y sus fotos.
  'compras-flores': comprasFlores,
  // A quién le debemos: la cuenta corriente de los acreedores del dashboard, con la cuenta
  // bancaria de cada uno. Entra por acá y no por un archivo de ruta propio como todo el resto
  // (12 funciones de Hobby). ⛔ Sólo LEE, y ni siquiera de una base propia: se la pide al
  // dashboard, que es donde vive el cálculo del saldo.
  acreedores,
  // Las promesas de pago: "este cliente le va a transferir a este acreedor". Va SEPARADO de
  // `acreedores` a propósito, que es el mismo criterio de `disenos-rondas`/`votacion`: aquél sólo
  // lee y no escribe una fila; éste escribe, y su verbo `confirmar` mueve plata de verdad en el
  // ledger del dashboard. Mezclarlos es como se cuela un verbo que se olvidó de pedir permiso.
  compromisos,
  // Las cuentas manuales: a dónde juntar plata para algo que el dashboard NO conoce (la cuota del
  // crédito, las bolsas). Recurso propio y no un verbo de `compromisos` porque son dos cosas de
  // dos vidas distintas: la ficha de la cuenta se abre una vez y dura años, el compromiso nace y
  // muere en una semana. ⛔ Y porque `compromisos` tiene un verbo que mueve plata en el ledger del
  // dashboard: las cuentas manuales no le hablan al dashboard NUNCA, y mezclarlas en el mismo
  // handler es como se cuela un camino que sí lo hace.
  cuentas,
  // Adelantos de sueldo: el empleado como tercer destino de un compromiso. Son DOS recursos a
  // propósito: `adelantos` pide sesión (la pantalla) y `adelantos-puente` no pide sesión sino el
  // sobre del dashboard, que es quien pregunta al liquidar. Mismo criterio que `votacion`.
  adelantos,
  'adelantos-puente': adelantosPuente,
  // Los gastos comerciales del ERP para el Cierre de mes del dashboard: sin sesión, con el sobre (mismo criterio).
  'gastos-puente': gastosPuente,
  // La lista de precios de una campaña de liquidación, para MARKETING. Va SEPARADO de
  // `liquidacion` a propósito y por dos motivos que se refuerzan: aquel handler ya tiene cuatro
  // llaves y su test de autorización se apoya en que una llave ajena corte antes de las `action`;
  // y sobre todo, la foto congelada de un ítem trae **costo, markup y margen**, que es exactamente
  // lo que la función `marketing` no puede ver. Éste sólo LEE, y lo que devuelve pasa por la lista
  // blanca de `lib/precios/core.core.js`.
  precios,
  // Los productos estrella: la marca de "esto es lo que se comunica". Recurso propio y no un verbo
  // de `precios` porque se marca desde TRES pantallas de dos áreas distintas (la lista de precios,
  // la campaña por dentro y Análisis → Por producto), y `precios` es de sólo lectura.
  destacados,
  // El chequeo de exhibición LIBRE: el recorrido del local por LUGAR («perchero tops»), que hasta
  // el 19-sep-2026 ⛔ no escribía una sola fila —vivía entero en el localStorage del teléfono que
  // escaneaba—. Entra por acá y no por un archivo de ruta propio, como todo el resto (12 funciones
  // de Hobby). Sí valida `store`: sus dos tablas viven en la base de CADA marca, como el espejo de
  // inventario contra el que se escanea.
  exhib,
  // El mapa del local: el armado de los percheros de Zattia (qué tipos van en cada barra, alturas,
  // cupos). Entra por acá como todo el resto (12 funciones de Hobby). Una sola fila jsonb en la
  // base de Zattia; dónde cae cada prenda se deriva en la pantalla, ⛔ no se guarda.
  'mapa-local': mapaLocal,
  // La pared de fundas del local de BDI: qué hay en cada lugar, los cambios y el escaneo. ⛔ Confundir con `exhib` (el chequeo de Zattia).
  'exhibicion-bdi': exhibicionBdi,
  // En qué estante del depósito de atrás del local de Zattia está cada producto (lo lee también la Caja).
  'ubicaciones-local': ubicacionesLocal,
  // Cobranzas: las órdenes de TN con medio de pago MANUAL y su cobro (`tn_cobros`, base de BDI).
  // Escribe la nota interna de la orden por `bdi-catalogo` y le pone en cero el saldo al cadete.
  cobranzas,
  'seguimiento-envios': seguimientoEnvios,
  // Pagos recibidos: lo que entró a la cuenta de Mercado Pago del local, para que la empleada
  // verifique el cobro sin mirar el teléfono de la clienta. ⛔ Sólo LEE, y de MP directo: no hay
  // tabla propia. El total y los otros días los ve sólo un admin (lo decide el handler).
  'pagos-recibidos': pagosRecibidos,
  // ERP (sólo admin): lo que va a reemplazar a GN. Hoy, Facturación con ARCA.
  erp,
  // Caja: el POS propio del local de Zattia. Cobra con el descuento de cada cuenta y manda la venta a
  // Gestión Nube con cola y reintento (tabla `caja_venta`, base de Zattia). ⛔ Archivo de ruta propio.
  caja,
  // Reposición: el armado con el lector y la transferencia depósito → local en Gestión Nube (sólo
  // Zattia, tabla `repo_armado`). Entra por acá como todo el resto (12 funciones de Hobby).
  'repo-armado': repoArmado,
  // El vigía de erp.arebensrl.com, sin sesión: lo llama el cron de vercel.json con CRON_SECRET.
  'vigia-erp': vigiaErp,
  'parte-bdi': parteBdi,
  'fotos-zattia': fotosZattia,
  // Ata a su pago de MP las ventas de la Caja cobradas con comprobante (4-dic). Sin sesión: el cron, con CRON_SECRET.
  'caja-atar': cajaAtar,
  'erp-devolucion': relojDevolucion,
  // La reserva sin pagar del catálogo mayorista de Stunned: avisa y anula. Sin sesión: el cron, con CRON_SECRET.
  'erp-mayorista-vencer': relojMayorista,
  // Los avisos de Mercado Pago (ítem 954, 13-dic): «llegó un pago» ⇒ se lee por id y la Caja lo ve sin esperar la
  // búsqueda. 🔴 Sin sesión: lo llama MP, con la firma de la clave de cada cuenta. ⚠️ Cada cuenta de MP tiene cargada
  // `/api/datos?recurso=mp-aviso&cuenta=<id>`: cambiarle el nombre apaga los avisos sin que falle nada acá.
  'mp-aviso': mpAviso,
  // JulIA en Telegram. 🔴 Sin sesión: lo llama Telegram, con el secreto de la cabecera, y el cron con CRON_SECRET. ⚠️ Telegram tiene
  // cargada `/api/datos?recurso=julia-telegram`: cambiarle el nombre la deja muda sin que falle nada acá.
  'julia-telegram': juliaTelegram,
  // El MCP: Claude lee y carga con la CLAVE de cada persona. 🔴 Sin sesión del monitor: la clave es la puerta (`_mcp.js`).
  // Lo llaman por `/api/mcp` (reescritura de `vercel.json`): cambiarle el nombre desconecta a todos.
  mcp,
  // Quién soy según el Monitor: la recarga de la página cuando bdi-catalogo no contesta.
  sesion,
};

// El recurso `crm` es el que manda: con los 12.485 ids del modo «todos» son 25 consultas a
// PostgREST, medidas en 3,9 s. El default de una función de Vercel son 10 s, que hoy alcanzan pero
// sin aire para un día lento de la base. Va en el archivo de RUTA porque es el único lugar donde
// Vercel lee la config — los `_*.js` no son rutas (lo aprendió `_inventario-vivo.js`, que la tenía
// puesta y no hacía nada). El techo es un techo: no cambia lo que tarda el resto.
export const config = { maxDuration: 30 };

export default async function handler(req, res) {
  if (soloMismoOrigen(req, res, 'GET, POST, OPTIONS')) return;
  const recurso = String(req.query?.recurso || (req.body && req.body.recurso) || '');
  const destino = RECURSOS[recurso];
  if (!destino) {
    return res.status(400).json({ error: `recurso inválido (usá ${Object.keys(RECURSOS).join(', ')})` });
  }
  // Una línea `[tiempos]` en el log por pedido: dónde se van los segundos (Bruno 21-dic). Ver `lib/tiempos.core.js`.
  return medirPedido(recurso, req, res, () => destino(req, res));
}
