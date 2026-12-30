# Sesión de fotos — ficha de sección

Sección `sesion-fotos`, área `marketing`. Marketing pide productos para fotografiar: se eligen las
variantes, el sistema decide depósito o local, se crea la venta en Gestión Nube (que **separa** el
stock), se retira, se fotografía y **vuelve**. El eje es que el retiro es reversible: cada ítem se
cuenta dos veces —preparado y devuelto— y la solicitud no cierra hasta que GN confirma que la venta
se anuló. Reemplazó a la pantalla `sfXxx` del `index.html` legacy, de la que es un port literal.

🔑 **Es la puerta de MARKETING, y desde el 5-sep-2026 vuelve a tener entrada de menú** — el primer
renglón del grupo, arriba de todo. Entre el 24-jul y esa fecha ⛔ no la tuvo (la había absorbido
`solicitudes`, la vista unificada de estado), y el precio fue que **el evento, el banco y los
outfits vivieron cinco días en producción sin que nadie pudiera llegar**: las dos únicas puertas
—el botón «Ver» y el puente de Marketing— aterrizan **con una solicitud abierta**, o sea tapando el
bloque «Sesiones planificadas», que vive arriba de la lista.

⚠️ **Sigue siendo además el destino del botón «Ver»** de Depósito, Local y Administración, que
llegan por `DETALLE_DE` (`lib/permisos.core.js`) sin tener el área `marketing`. Las dos cosas
conviven porque **el menú y la ruta preguntan distinto**: el sidebar usa `puedeVerPropio` («¿esto es
suyo?») y el guard de la ruta `puedeVer` («¿puede abrirlo?»). Sin esa distinción, a los tres
sectores que sólo ejecutan les aparecía un grupo «Marketing» entero de un solo renglón. Amarrado por
`tests/nav-menu.test.ts`.

## 🆕 La forma del POS (13-dic-2026): las reglas nuevas (PR 1; la pantalla, PR 2)

Bruno 12-dic, probado en el prototipo (https://claude.ai/artifact/FGRbnZ8rGw4UxqbMAXS87S). Las reglas en `lib/sesionfotos/pos.ts`
(pantalla) y `pos.core.js` (lo que comparte con el servidor); los casos del prototipo son `tests/sesionfotos-pos.test.ts`.
⛔ **Solicitudes internas ⛔ cambia**: sigue con `core.ts` / `escaneo.ts` y `SolicitudesInner`.

- **Pendiente → Preparada → Cerrada**; cada lado (Depósito / Local) Sin preparar → «x de n» → Preparada. El estado se DERIVA
  (`estadoPos`) y se guarda igual (`conEstadoPos`) porque la columna se filtra. Quien trabaja UN lado ve su parte (`estadoPara`).
- **«Cerrar preparación»** de un lado = su salida en Areben Gestión, sólo con lo escaneado que todavía ⛔ salió (`pedidoDeLado`).
  Lo no escaneado queda en `noEncontrado` ⇒ alerta «No encontrado» con su lado ⇒ tarea «Verificar stock · … · Local/Depósito»
  en la Agenda de Administración (`alertasDeSolicitudes`; lo del Depósito comparte la clave de Reposición, lo del Local lleva
  `:local` y lo cierra un ajuste en el Local).
- 🔑 **Tandas**: agregar a un lado cerrado lo REABRE, y el próximo cierre saca otra salida sólo con lo nuevo
  (`lados[o].salidas[]`, ref `<id>:<depósito>:<tanda>` desde la 2ª — `refSalida`). Con `tanda` el servidor parte el pedido
  **por línea** (`salidasPorLinea`): una solicitud de Zattia con productos de Stunned saca una salida en cada libro.
- **Recibir**: lo escaneado suma `devuelto` y anota en `destinos[vid]` a dónde entró cada unidad (Local → Local; Administración
  elige, Depósito marcado). En cada guardado `devolucionesErpDe` reparte lo recibido entre las tandas en orden y le manda al
  motor `{ n, cantidad, deposito }` (⛔ el motor anterior al PR 31 de `areben-motor` ignora `deposito`: entra a donde salió).
- **Se cierra sola** cuando volvió todo y cerraron todos los lados. Si no, **«Cerrar recepción»** (Administración): la salida
  del ERP queda ABIERTA con lo que falta ⇒ eso es «Sin devolver», y recibirlo después lo devuelve al stock.
- Las de antes se leen igual: `ladoDe` arma el lado desde `ventas[o]` (una tanda con todo lo preparado); `devuelta` = Cerrada.
- Las palabras nuevas esperan a Darío: están todas en `PALABRAS` (`pos.ts`), para cambiarlas en un solo lugar.

**Recibir varias a la vez (17-dic, Tablero 1090; pedido de Lorena, diseño de Bruno)**: en Preparadas, «Seleccionar varias» abre
los cuadraditos y con una tildada aparece «Recibir» (`VariasPos.tsx`). Regla: `escanearVarias` (`pos.ts`), sobre `recibirUno`. Cada
solicitud conserva su cuenta: lo que está en dos va a la que **salió primero** y el siguiente a la otra; lo de una que ⛔ se tildó,
cartel rojo. A la mitad, cada una queda en «Seguir recibiendo». ⛔ Usar `escanearCombi` (es del ciclo viejo: ⛔ anota el Destino).

**Imprimir etiqueta (reporte de Lorena #7a889c11, 20-dic)**: en la recepción, la impresora de cada renglón (ícono solo, secundario a propósito)
imprime la etiqueta de depósito de esa prenda (la de Reposición: `buildEtiquetasPdf` modo `dep`, sin precio) y el foco vuelve
al escaneo. El código sale de la variante del catálogo o del `barcode` del renglón (`lib/sesionfotos/etiqueta.ts`); «a mano» ⛔.

**«Sin devolver» sólo cuenta lo de Areben Gestión (reporte de Bruno #060eadf1, 20-dic)**: `sinDevolverEnErp` — una solicitud de
la época de GN (sin `lados`, con venta de GN) ⛔ tiene salida en el ERP a la que devolver. Eran las únicas en la pestaña: Zattia
12 u. (10/7 y 12/8) y BDI 1 u. (28/7). Siguen en Cerradas con su «sin devolver» en la fila y en la ficha.

**El guardado** de las dos recepciones es uno: `components/sesionfotos/pos/guardado.ts`. 🔴 La base contra la que se compara es la
solicitud AL ABRIR (`abrirBases`), ⛔ la de la lista: la lista ya muestra lo escaneado aunque el guardado haya fallado, y hasta el
17-dic el reintento del primer guardado ⛔ mandaba nada y lo daba por guardado. 🔴 `CampoEscaneo` frena el Enter: si ⛔, le llega a
«Continuar» y cierra el cartel rojo solo. Tests: `tests/sesionfotos-varias.test.tsx`.

**La pantalla (PR 2, 13-dic)**: `components/sesionfotos/pos/` — `SesionFotosPos.tsx` (entrada, pantalla completa como Reposición:
`app/[[...seccion]]/page.tsx` la saca del shell), `ListaPos.tsx`, `SolicitudPos.tsx`, `NuevaPos.tsx`, `useAccionesPos.ts`.
⛔ `SesionFotos.tsx` sigue vivo: es `SolicitudesInner`, el de Solicitudes internas. Sesiones, la modelo y los outfits quedan
ocultos acá con su código entero.
- 🔑 **Lo escaneado se MEZCLA, ⛔ se pisa**: la vista guarda sola (`useAutosave`, movido a `../autosave.tsx`) y cada guardado
  aplica sólo la DIFERENCIA contra lo último guardado (`mezclarConteos`), así Local y Depósito preparan la misma solicitud a la vez.
  Lo último guardado vive en `BASES` (mapa del módulo): ⛔ se vacía al salir, porque el guardado de salida lo usa después.
- Las demás acciones (cerrar un lado, agregar, cambiar cantidad, sacar, cerrar la recepción) van sobre la solicitud RE-LEÍDA:
  `persistir(mutar, { alGuardar })` devuelve lo que quedó guardado (⛔ el optimista).
- Cerrar un lado crea la salida ANTES de guardar; si el guardado falla, volver a cerrar ⛔ duplica (misma referencia).
- Roles: `quienPos` (Marketing mira, Local/Depósito preparan su lado, Administración ve los dos, elige Destino y cierra la recepción).
- 🧪 Sólo en `next dev`: `?como=marketing|local|deposito|administracion` para caminar los roles con un ingreso.

### El buscador (29-dic-2026)

`buscarConResto` (`lib/sesionfotos/draft.ts`): todas las palabras, en cualquier orden, sin tildes ni ñ, singular o plural,
en el nombre o el SKU. 🩱 Buscar «bikini» trae BOMBACHA y CORPIÑO, que ⛔ dicen «bikini» en el nombre. 🔴 Antes cortaba en
25 **sin avisar** y las últimas partes (Maddie) no se podían pedir: ahora el tope es 80 y la pantalla dice cuántos faltan.
`buscarProductos` es la misma búsqueda hasta 25 (Solicitudes internas y el banco del evento).

## Dónde vive

| qué | dónde |
|---|---|
| pantalla | `components/sesionfotos/SesionFotos.tsx` (**1.820 líneas** — leer por rango) + `useSesionFotos.ts` |
| lógica pura | `lib/sesionfotos/` (10 archivos, 1.781): `core` `draft` `escaneo` `combinada` `ventas` `pdf` `ticket` `puente` `cfg` `tipos` |
| motor compartido | `components/solicitudes/useHistorialSolicitudes.ts` · `components/solicitudes/preset.ts` |
| dónde se guarda | tabla `solicitudes` por `lib/solicitudes/cajon.ts` → `api/_solicitudes.js`, que entra por la puerta **`/api/postventa?recurso=solicitudes`** (límite de 12 funciones de Vercel) |
| escritura irreversible | `lib/sesionfotos/ventas.ts` → `api/crear-venta.js` (GN) |
| tests | `tests/sesionfotos-{core,draft,escaneo,ventas}.test.ts` + `tests/legacy-sesionfotos.ts` (paridad) + `tests/solicitudes-cajon.test.ts` |

`tests/blob-upload-sesion.test.ts` **no es de acá** (es la sesión del Monitor, en piezas de Meta).

## ⛔ Lo que comparte con otras secciones

🔴 **`lib/sesionfotos/` no es de Sesión de fotos: es el motor de las solicitudes.** Un cambio ahí
toca **seis** lugares, y ninguno tiene su propia copia de la cuenta:

- **Solicitudes internas** (`components/solicitudes-internas/`, `lib/solicitudes-internas/`) monta
  **el mismo componente** (`SolicitudesInner`, que vive en `components/sesionfotos/SesionFotos.tsx`)
  y **el mismo hook** con otro `preset`. Eran dos gemelos byte por byte hasta la convergencia; hoy
  difieren solo en `kind`, el `comments` de GN y el estado post-venta.
  🔑 **Medido el 16-ago: `components/solicitudes-internas/` son 60 líneas y las dos son wiring** —
  no hay una sola copia de la cuenta. ⇒ **«¿este arreglo toca también a internas?» no es una
  decisión: es el mismo código.** La única forma de arreglar uno sin el otro sería duplicar.
- **Solicitudes** (`components/solicitudes/`) — la vista unificada, y el alta que rutea por motivo.
- **Inicio** y **Marketing** empujan por los tres puentes de `lib/sesionfotos/puente.ts`.
- **Gerencial** y **Notificaciones** (`lib/notificaciones/derivar.ts`) leen `salio`/`faltantes`.

⇒ Antes de tocar `core.ts`, `escaneo.ts` o `ventas.ts`, correr **los dos** juegos de tests
(`sesionfotos-*` y `solicitudes-internas-*`): la mitad de las funciones son genéricas con la
variante de internas pasada por parámetro.

## Lo que ya está comentado, y hay que leer antes de tocar

- El modelo entero, en 10 líneas → `lib/sesionfotos/tipos.ts:1`; el enum es la **unión** de los dos
  ciclos → `:26`; **venta creada = SEPARADO, no retirado** → `:108` y `:113`.
- La regla que parte el ciclo en dos mitades (`esperadoEn`) → `lib/sesionfotos/core.ts:64`.
- «Salió sin que nadie escanee» y por qué un **`0` explícito no es una ausencia** →
  `lib/sesionfotos/core.ts:23` y `:41`.
- El recorte por sector del historial (Local ve lo de local) → `lib/sesionfotos/core.ts:189`.
- El único choke point contra GN, y por qué el payload se verifica offline →
  `lib/sesionfotos/ventas.ts:1`; el `estado` que pasó a ir con sesión → `:129`.
- Asignación de origen (prioridad + fallback por stock) → `lib/sesionfotos/draft.ts:194`.
- El escáner que se come el cero de adelante → `lib/sesionfotos/escaneo.ts:23`.
- Los manuales **no** se agregan entre solicitudes → `lib/sesionfotos/combinada.ts:1`.
- Los dos ejes del modelo nuevo, MOTIVO vs DESTINO → `components/solicitudes/preset.ts:4`.
- Las dos disciplinas del guardado (`cargado`, re-leer fresco) →
  `components/solicitudes/useHistorialSolicitudes.ts:12`; el diff por solicitud →
  `lib/solicitudes/cajon.ts:108`.
- El autoguardado con debounce + flush al desmontar → `useAutosave` en `components/sesionfotos/SesionFotos.tsx`.
  🔴 Desde el 16-oct-2026 un guardado que falla **frena el escaneo**, se reintenta solo y lo no
  guardado queda copiado en la compu (`lib/sesionfotos/respaldo.ts`): a Lorena se le cortó la sesión
  en una devolución de una hora y se perdió todo. Una copia igual a lo abierto ⛔ no prueba que esté
  guardado (la lista en memoria ya tiene el cambio): se vuelve a mandar al abrir.

## Reglas que el código no dice

- 🔴 **`ventas.ts` pega a `https://monitorareben.vercel.app/api/crear-venta` por URL ABSOLUTA.**
  Desde `localhost` o desde un preview, crear una venta **crea una venta REAL en Gestión Nube de
  producción**. No hay entorno de prueba: la única forma de ejercerlo sin ensuciar es el test con
  `fetch` mockeado. Su CORS es a propósito y no se puede sacar (Reclamos y Fallas también
  le pegan absoluto). 🔴 Va con `apiFetch`, que manda `x-monitor-auth`: `corsOrigenPropio` lo tiene que permitir, o el navegador corta la
  venta desde monitor.arebensrl.com con «error de conexión» (28-dic-2026, #c79b91c9).
- 🔑 **La venta sale por lo PREPARADO, no por lo pedido — decisión de Bruno.** Se piden 10, se
  encuentran 7, la venta va por 7 y la devolución espera 7. Lo no encontrado no se vende, así que
  tampoco se devuelve.
- 🔴 **La prioridad de retiro sale de OTRO repo** (`bdi-catalogo/api/reposicion`, la config de
  Reposición). Ese endpoint exige la sesión del Monitor —**medido el 16-ago: sin sesión contesta
  403**— y `leerPrioridadRetiro` se traga cualquier error y **cae a `deposito` en silencio**. Si la
  cadena de logins se cortó, el banner dice «Depósito primero» y el armado asigna depósito sin que
  nada avise. Es el mismo patrón del 403 leído como «sin datos».
- ⚠️ **El escaneo depende del ETL.** El mapa código-de-barras → vid se arma de `allVariantes`; hasta
  que el catálogo baja, el escaneo va deshabilitado, no fallado.
- ⚠️ **Los ítems «nuevo» y «a mano» no generan venta ni tocan stock.** Un producto que todavía no
  está en GN viaja por código de barras (`bc_`) y el «a mano» por descripción (`man_`): salen de la
  solicitud pero no del sistema.

## Lo que ya se rompió acá

- **La devolución pedía lo que se había pedido, no lo que salió** (`8d8265e`, 26-jul). La lógica
  pura ya estaba bien; el render había quedado atrás. Se unificó en `esperadoEn`. 🔑 **La regla
  estaba escrita tres veces en tres archivos** — por eso hoy vive una sola.
- **El reporte PDF cortaba nombre y variante por cantidad de caracteres** y con `'…Pro Max'` el
  color desaparecía **entero, sin puntos suspensivos**: cinco fundas de cinco colores salían
  impresas idénticas. 1.578 de 6.765 filas del inventario de BDI. → `lib/sesionfotos/pdf.ts:48`.
- **Dos puertas al mismo dato con criterios distintos**: por `/sesion-fotos` se veían TODAS las
  solicitudes de la marca y por `/solicitudes` solo las del sector. → `core.ts:189`.
- **La lista se veía pero la pantalla rebotaba a Inicio sin decir nada** (Depósito y Administración
  entraban por `solicitudes` pero el detalle pedía `sesion-fotos`). → `permisos.core.js:132`.
- 🔴 **Hasta el 13-ago cualquier cuenta válida del Monitor leía y borraba las solicitudes de las dos
  marcas**, puestos compartidos incluidos: el control terminaba en `exigirUsuario`. →
  `api/_solicitudes.js:65`.
- 🔴 **`escanearCombi` quedó afuera de la unificación de `8d8265e` y la vista combinada aceptaba
  devolver más de lo que salió** (arreglado el 16-ago). La regla se había llevado a `esperadoEn` y
  aplicado en cuatro de los cinco lugares; acá seguía topeando contra `it.qty`, lo PEDIDO. Con 10
  pedidos, 7 salidos y 7 devueltos, el detalle rebotaba el 8º escaneo y la combinada lo aceptaba; y
  un ítem que nunca salió se devolvía por la combinada aunque `agregarCombinada` ni lo mostrara.
  🔑 **Sobrevivió tres semanas porque los tres tests que cubrían `escanearCombi` eran todos de fase
  `retiro`, y ahí `esperadoEn` ES `i.qty`**: el defecto sólo existe en la otra mitad del ciclo. La
  lección no es «faltaba un test» sino **«faltaba ejercer la fase»**.
  🔑 **El tope es por SOLICITUD, no por ítem**: dos solicitudes con el mismo ítem pueden haber
  sacado cantidades distintas, así que se recalcula en cada vuelta del loop.
  🔑 **Medido contra las dos bases: no ensució ningún dato.** 335 ítems, 301 con devolución, **0**
  con `devuelto` mayor a lo que salió. El agujero era real y nunca se materializó.
## Pendiente

- ▶️ **El select de prioridad de retiro está DESHABILITADO para siempre**
  (`SesionFotos.tsx:350`), con el cartel «Disponible al completar la migración» — que terminó el
  **31-jul**. Hoy la prioridad solo se cambia en Reposición, en `bdi-catalogo`.
- ▶️ Las claves viejas del KV (`sesionfotos:<marca>`) quedaron **intactas como respaldo** y nadie
  las lee desde el 31-jul (`MIGRACION_LISTA = true`). Volver atrás es poner el flag en false.

- ✅ 🔑 **Stunned tiene su sesión de fotos (22-ago-2026).** La pantalla lleva selector de línea
  —`Zattia · Stunned`, arranca en Zattia— y sus solicitudes son **filas propias** (`store='stunned'`
  en la misma tabla de la base de Zattia; la clave ya era `store,id`). Es la **única** operativa con
  selector, y el motivo no es mirar: el ciclo **termina subiendo la foto a una Tienda Nube**, y ésa
  es la única cosa que Stunned no comparte con Zattia.

  🔴 **Lo que la ficha decía antes estaba mal en su premisa.** Decía que la trababa
  `api/_solicitudes.js:63`, y medido el 22-ago **nadie chocaba contra esa puerta**: el catálogo de la
  pantalla es `datos.allProductos` de Zattia, y los 28 STU estaban adentro, así que la ropa **ya se
  podía pedir** desde Zattia. La prueba está en la base: de las 14 solicitudes de fotos de Zattia,
  **2 tienen ítems STU** y una de ellas es **13 de 13 STU** (8-jul-2026) — una sesión de Stunned
  hecha por el camino de Zattia. Lo que faltaba eran **los dos extremos**: ver qué falta fotografiar
  y subir la foto.

  Cómo quedó, y qué NO se toca:
  - **El catálogo se corta con la línea.** Con las dos mezcladas se podría meter una prenda de Zattia
    en una solicitud de Stunned, cuyas fotos van a la otra tienda. ⚠️ El precio: una sesión que
    fotografía las dos líneas son **dos solicitudes**.
  - **La venta de GN sigue saliendo como Zattia, byte-idéntica.** 🔴 `store:'stunned'` en
    `api/crear-venta.js` **no falla**: su `SF_CFG.stunned` existe sólo para `tn_import` y tiene
    `client_id: null`, así que la venta saldría **sin cliente**. El par lo nombra `destinosDe`.
  - **El historial viejo no se movió.** Las 2 solicitudes mixtas están **cerradas** (8-jul y 16-jul) y
    se dibujan con lo que guardan adentro (`ItemSolicitud` trae `nombre`, `variante` y `sku`), así
    que el corte del catálogo no las vacía. Ninguna abierta quedó partida.
  - **Solicitudes internas NO lleva selector**: se piden sobre la mercadería del local, que es una
    sola, y su ciclo no termina en ninguna tienda.
  - 🔴 **El aviso también se arregló**, y era la mitad que faltaba: `store/useAvisos.ts` pedía el
    cajón por marca, o sea que una solicitud de Stunned **no aparecía en `/solicitudes`** —de donde
    el local saca qué preparar—. Una solicitud que no aparece ahí no se prepara nunca.

  Los dos extremos, en su lugar: **Marketing** (la cola de qué falta fotografiar, con el puente a
  esta pantalla) y **Tienda Nube › Carga de imágenes** llevan el mismo selector, y
  `bdi-catalogo/api/tn-subir-imagen.js` ya conoce `stunned`. Detalle en `docs/lineas.md`.

## De dónde viene la sesión: el tercer eje (24-ago-2026)

Una sesión de fotos **no se pide sola**: la dispara un proceso. Hasta el 24-ago la app ya sabía
cuál —Marketing dejaba pids en `ponerPuenteFotos`, el aviso de ingreso sembraba los pasos en la
Agenda, la cola de faltantes está por existir— y **lo tiraba**: los tres caminos terminaban en el
mismo borrador anónimo. El campo `disparador` (`lib/solicitudes/disparador.ts`) lo anota.

| eje | qué contesta | quién lo decide | qué gobierna |
|---|---|---|---|
| `motivo` | para qué sale | quien pide | 🔴 **el CAJÓN** (`presetPorMotivo`) y con él el cliente de GN |
| `tipo` (destino) | si vuelve | quien pide | la aprobación (`necesitaAprobacion`) |
| `disparador` | **de dónde viene** | **la puerta** | 🆕 **de quién es cada paso** de la sesión en la Agenda (29-ago-2026) |

Los tres valores: `ingreso` (llegó mercadería y hay que publicarla) · `campania` (Marketing arma
una producción) · `faltante` (un producto ya a la venta no tiene foto).

- 🔴 **Por qué NO son tres motivos más.** `presetPorMotivo` rutea comparando contra el string
  exacto `'Sesión de fotos'`. Meterlos en `MOTIVOS` habría mandado **toda sesión nueva** al cajón
  de Solicitudes internas, en silencio y con la venta de GN a nombre de otro cliente. Son ejes
  distintos y viven en campos distintos; hay un test que lo fija
  (`tests/solicitudes-disparador.test.ts`).
- 🔑 **El disparador vive en la solicitud Y en el ítem.** El del ítem es opcional y ausente
  significa «el de la solicitud». Existe para el caso que antes no se podía escribir: el
  **faltante que se suma a una sesión ya armada** por un ingreso o una campaña. Por eso el filtro
  del historial mira los ítems y no sólo la cabecera — si mirara sólo la cabecera, mentiría por
  omisión justo en ese caso.
- 🔴 **La puerta que no sabe devuelve `null`, no un default.** El botón «mandar a Sesión de fotos»
  de Marketing sirve igual para una campaña que para tapar un faltante ⇒ `disparadorPorPuerta`
  contesta `null` y la pantalla **pregunta**. Y una solicitud sin disparador se muestra como
  **«sin origen»**, no se esconde: es un dato que falta, no un origen.
- ⚠️ Sin migración: la solicitud entera vive en el jsonb/KV. Las **30 solicitudes anteriores** no
  tienen disparador y no se les inventa uno.
- 🆕 🏁 **La cola de fotos ya es una puerta que lo llena sola** (24-ago): «Pedir una sesión de fotos»
  en la auditoría de fotos de Tienda Nube manda `disparador: 'faltante'`, los productos cruzados a
  GN y **las variantes sin foto tildadas** — ver `docs/secciones/tncat.md`. El puente ahora lleva
  `{pids, vids, disparador}` (`SeleccionFotos`) en vez de sólo `pids`; Marketing manda
  `{pids, vids: [], disparador: null}`, que es «este producto, elegí vos los talles».
- ▶️ **Falta que la del INGRESO lo llene sola.** El paso «foto» del molde de ingreso todavía no llama a
  `disparadorPorPuerta('ingreso')`. En las altas que no vienen de la cola, el valor lo pone a mano
  quien arma la sesión.
- ⚠️ **La dueña de cada disparador (Cande / Sofi) NO está en el código, a propósito**: la gente
  cambia y eso se carga como molde en la Agenda, igual que los pasos del ingreso.
- 🆕 🔴 🔑 **Y desde el 29-ago-2026 el origen dejó de ser sólo un dato: CREAR LA SESIÓN SIEMBRA SUS
  PASOS EN LA AGENDA**, y el origen es el que decide de quién es cada uno. Es el 2º disparador de la
  Agenda (el 1º es el ingreso) y el relato entero está en `docs/secciones/agenda.md`. Lo que hay que
  saber parado acá:
  - **El hecho es el guardado de una solicitud de `sesionfotos` que todavía no existía**, en
    `api/_solicitudes.js`. ⛔ **Editar no siembra**: la pantalla guarda la solicitud entera en cada
    cambio, y sembrar siempre le tiraría los nueve pendientes encima a tres personas cada vez que
    alguien agrega una prenda. Y **el lote tampoco**: ése es el camino de la migración del KV.
  - ⛔ **Sin origen no siembra** —y la pantalla lo dice al lado del selector—, porque de quién es el
    primer renglón lo decide de dónde viene: sembrar «igual» pondría la dueña equivocada.
  - 🔑 **La clave de idempotencia es el ID de la solicitud**, así que **moverle la fecha a la sesión
    ⛔ no la vuelve a sembrar** (y tampoco mueve los pendientes ya sembrados: eso es una mano).
  - 🔴 **Sembrar ⛔ no puede voltear el guardado**: si no hay moldes cargados o la base no contesta,
    la sesión se guarda igual y el error viaja en la respuesta (`sembrado`).
  - ⚠️ **De los nueve renglones del manual se cargan siete (+2 por origen)**: «armar el pedido» ⛔ no
    va —es el hecho que dispara esto— y «devolver la ropa contada» tampoco: **el cierre de la
    sección ya lo controla punta a punta**, y dos lugares que dicen lo mismo terminan diciendo cosas
    distintas.

## Qué se fotografió: el resultado, que no se registraba (24-ago-2026)

🔴 **El módulo entero seguía la LOGÍSTICA y no sabía nada del RESULTADO.** Sabía qué se pidió
(`items`), qué se preparó (`verif`), qué salió (`salioEfectivo`) y qué volvió (`devuelto`) — y con
eso una solicitud podía llegar a **`cerrada`**, el estado que se lee como «terminó bien», **sin una
sola foto sacada** y sin que quedara registro. Cerrar significaba «volvió la mercadería».

Ahora hay un mapa `fotos` por vid (`lib/sesionfotos/fotografiado.ts`). Sin migración: la solicitud
entera vive en el jsonb/KV.

- 🔑 **TRES respuestas, no dos: sí · no · SIN CONTESTAR.** No es un lujo, es forzado. Con un mapa de
  «fotografiados», las 30 solicitudes viejas dirían que **no fotografiaron nada**; con uno de «no
  fotografiados», dirían que **fotografiaron todo**. Las dos formas hacen que la ausencia de dato
  afirme algo que nadie escribió. La tercera respuesta es lo único que deja que la pantalla diga
  «esto todavía no lo contestó nadie» — mismo criterio que el `no_se` del «¿rindió?» de un canje, y
  la razón por la que `resumenFotos` **no suma `sinContestar` a `no`**.
- ⛔ **No confundir con `faltantes()`**, que es lo que salió y NO VOLVIÓ. Son dos ejes y se cruzan de
  las cuatro maneras: se puede fotografiar algo que no volvió, y devolver algo que no se fotografió.
  Hay un bloque de tests que fija justamente eso.
- 🔴 **Sólo se pregunta por lo que SALIÓ** (`fotografiables` filtra por `salioEfectivo > 0`): pedir
  que se conteste por lo que nunca salió del depósito ensuciaría el «sin contestar» con renglones
  que nadie puede contestar. Es el mismo criterio con que `esperadoEn` calcula la devolución.
- 🔑 **Contestar por error no es irreversible**: volver a apretar la respuesta elegida la devuelve a
  «sin contestar» (`conRespuestaFoto(..., null)`). Si marcar fuera definitivo, la única salida sería
  mentir en el otro sentido.
- ⛔ **El atajo «el resto sí» NO pisa lo ya contestado.** Sólo toca lo que está sin contestar: si
  borrara un «este no se pudo», el atajo estaría destruyendo el dato más caro de la pantalla.
- 🔑 **El motivo del «no» es texto libre con sugerencias de placeholder** (`MOTIVOS_SIN_FOTO`), no un
  catálogo cerrado: nadie caminó todavía una sesión anotando por qué no se pudo, y fijar la lista
  ahora sería inventar el vocabulario del trabajo antes de escucharlo.
- 🔑 **Lo no fotografiado vuelve a la cola SOLO**, y por eso este mapa no es una lista de tareas: la
  cola de fotos sale del estado de Tienda Nube (el color sigue sin foto), no de un pendiente que
  haya que crear. Lo que este mapa agrega es lo que la cola **no** puede saber: que ya se intentó,
  y por qué falló.
- ⚠️ **La fila del historial ahora dice el resultado** («3 de 8 fotografiadas · 2 sin contestar»).
  Sin eso, una sesión cerrada sin una sola foto se ve igual que una que salió perfecta: las dos
  dicen «cerrada». Se calcula en el componente y **no** en `filaHistorial` porque `resumenFotos`
  importa de `core` y sería un ciclo.
- ▶️ **Nadie lo contestó todavía en una sesión real**: las 30 solicitudes existentes arrancan las 30
  en «sin contestar», que es exactamente lo que la pantalla debe decir.

## La modelo y su talle (3-sep-2026, pedido de Bruno)

> «Dinámica sesión de fotos con talle de la modelo — para luego cargar el talle que usa la modelo en
> la descripción del producto.»

Es el dato que la clienta pregunta antes de comprar —*¿qué talle tiene puesto?*— y que hasta hoy ⛔
no estaba escrito en ningún lado: lo sabía quien estuvo en la sesión, y cuando alguien redacta la
ficha —días después, otra persona— ya no se puede preguntar.

**Dónde vive:** `lib/sesionfotos/modelo.ts` (núcleo puro) · `Solicitud.modelo` en `tipos.ts` ·
la ficha en `SesionFotos.tsx` (`FichaModelo`) · `tests/sesionfotos-modelo.test.ts`.

🔴 **La normalización del talle y de la altura ya ⛔ no vive acá: se mudó a `lib/modelos/core.core.js`**
el mismo 3-sep, cuando nació el padrón de modelos (`docs/secciones/modelos.md`). Desde que hay DOS
lugares donde se escribe el talle de una modelo —su ficha y esta sesión—, la misma regla escrita dos
veces se lee como un descuido. Acá se **re-exporta**, así que `SesionFotos.tsx` y `gen-desc` no se
enteraron, y `tests/modelos-core.test.ts` fija con un `toBe` que son **la misma función**.
🏁 **Y desde el 3-sep-2026 la modelo se ELIGE del padrón** (`Del padrón`, arriba de los tres campos).
Elegirla trae su talle y su altura **y deja el `id` de su ficha en la sesión** — que es lo único con
lo que después se puede contestar *«cuántas sesiones hizo cada modelo y cómo vendió lo que
fotografió»*, el análisis que Bruno pidió en el mismo dictado. **Tipear el nombre ⛔ no engancha
nada**, y la pantalla lo dice en chico cuando se tipea a mano en vez de elegir.

- ⚠️ **Los tres campos siguen libres**: la modelo que está parada en el estudio y ⛔ no tiene ficha se
  anota como siempre. El selector es un atajo, ⛔ no una puerta — y con el padrón vacío ⛔ no se
  dibuja, pero la pantalla explica por qué en vez de dejar el hueco.
- 🔑 **La ficha PISA lo tipeado, pero un dato que la ficha ⛔ NO tiene no pisa nada**: elegir a alguien
  cuyo talle todavía no se sabe ⛔ no borra el talle que ya estaba escrito (`desdeFicha`).
- 🔴 **El padrón se pide por MARCA y ⛔ nunca por línea.** Esta pantalla se mira por línea y `stunned`
  es una línea de Zattia: pedirlo con la línea contesta **403 sin decir por qué**.
- 🔴 **Quien carga una sesión ⛔ puede no tener la sección Modelos**, y el selector igual tiene que
  andar: el handler abre `?modo=elegibles` a `sesion-fotos` y ahí viajan **cuatro campos** —id,
  nombre, talle, altura—. El teléfono, el mail, la agencia, la nota y **escribir** siguen pidiendo
  `modelos`. Es un tipo aparte (`ModeloElegible`) y ⛔ no la ficha con campos en `null`: un `null` ahí
  **afirmaría** que no tiene Instagram.
▶️ **Falta caminarlo**: cargar una ficha en Modelos, elegirla en una sesión real y ver que quede.

- 🔑 **Es de la SESIÓN, ⛔ no de la prenda.** Lo eligió Bruno entre tres formas: una sesión es una
  modelo y su talle es el mismo en las 30 prendas. Anotarlo prenda por prenda sería 30 veces el
  mismo dato, y 30 lugares donde escribirlo distinto.
- ⚠️ **`talle` es lo obligatorio; `nombre` NO.** Al revés de lo que parece: el talle es lo que va a la
  descripción, y exigir el nombre —que en el momento no siempre se sabe cómo se escribe— perdería el
  dato que sirve por el que no. **Sin talle se borra la ficha entera**, y ése es el gesto de deshacer.
- 🔴 **El talle ⛔ no sale de una lista cerrada, pero se NORMALIZA a mayúsculas.** En Zattia conviven
  dos alfabetos (`S/M/L` y `38/40/42`) y encima se escribe `Talle M`, `m`, `M`. Cerrar la lista
  dejaría afuera al primer `ÚNICO` que aparezca — y una sesión sin el dato es el único fracaso que
  este campo no puede permitirse. Las sugerencias del campo salen de **las variantes de esa misma
  sesión**: son los talles que la modelo tuvo en la mano.
- 🔴 **La altura que no parsea se DESCARTA, ⛔ no se guarda cruda**: `170`, `1.70`, `1,70` y `1,70 m`
  son la misma persona y se guardan `1,70 m`, porque ese texto sale tal cual a una ficha que lee una
  clienta. Fuera de 1,20–2,20 no es una altura.
- 🔴 **El puente con «Descripción y medidas» es el SKU, ⛔ no el id del producto**: la sesión arma sus
  ítems con el catálogo de Gestión Nube y la ficha se escribe sobre el de TiendaNube — dos
  numeraciones. 📌 **Medido antes de escribirlo**: de los **79 SKU** distintos de las sesiones de BDI,
  **79 cruzan** con un SKU de variante de TiendaNube. ⚠️ En Zattia —la única marca donde corre
  `gen-desc`— ⛔ no se pudo medir desde afuera: `solicitudes` tiene RLS y la clave pública no entra.
- 🔴 **Una prenda contestada «no se fotografió» ⛔ NO hereda la modelo.** Ahí la respuesta explícita
  dice que no se la puso. Las que **nadie contestó** sí: salieron con la sesión, y `sin-contestar`
  significa «nadie lo anotó», ⛔ no «no pasó» (la misma regla de tres respuestas de arriba).

▶️ **Lo que falta, y es una decisión de Bruno**: hoy el talle **se muestra** en la ficha del producto
y ⛔ **no se publica solo**. El párrafo ⛔ no puede nombrar un talle —lo rechaza `validarParrafo`
desde el 27-ago por decisión suya, porque los talles del PRODUCTO se desactualizan— así que la frase
tiene que salir como **un bloque compuesto**, al lado de los bullets y de la tabla de medidas. Ese
bloque todavía no existe. Ver `docs/secciones/gen-desc.md`.

## Lo que se midió, y lo que nunca se ejerció (16-ago-2026)

Contra las dos bases, no contra la memoria: **BDI 10 solicitudes** (todas de fotos, 1-jul → 28-jul,
9 cerradas + 1 devuelta) · **Zattia 20** (14 de fotos + 6 internas, 30-jun → **13-ago**, con una
`cargada` del 11-ago todavía abierta). Zattia es donde la sección se usa.

Sobre esas 30 filas:

- 🔴 **El destino `consumo` NUNCA se usó**: 30 de 30 son `retornable` ⇒ la aprobación, el rechazo y
  `necesitaAprobacion` —toda la mitad de la Fase 2— están en prod **sin ejercer una sola vez**.
- 🔴 **Las bolsas numeradas nunca se usaron**: 0 ítems con `bolsa` en las dos marcas. El armado por
  bolsas, la etiqueta 5×2,5 y el reporte por bolsa se construyeron enteros y no se estrenaron.
- ⚠️ El historial de cambios de la Fase C tiene **un** uso (BDI); `eliminados`, dos (Zattia).
- ⚠️ **19 de 30 no tienen `motivo`**: son anteriores a la Fase 2 y el catálogo viejo tenía otras
  opciones. Abrir una vieja no le cambia el motivo por mirarla, y eso es a propósito
  (`SesionFotos.tsx:1288`). Los que sí hay: Moldería 5, Sesión de fotos 5, Video/contenido 1.
- ⚠️ **30 de 30 sin `disparador`**: el campo nació el 24-ago-2026 y arranca vacío en todas. La
  pantalla las muestra como «sin origen» — una lista de «sin origen» se lee como «falta cargarlo»,
  que es lo cierto, y no como «no vienen de ningún lado».

## El TOUR de la sección (5-sep-2026)

Está el botón **«Cómo se usa»** en el encabezado: recorre 13 pasos parándose sobre los controles
reales. Los pasos viven en `lib/sesionfotos/guia.ts` y el motor es el de Envíos
(`lib/guia/core.ts` + `components/ui/Guia.tsx` + `store/useGuia.ts`), sin una línea nueva.

Lo pidió Bruno mirando la sección recién abierta: *«si cambia mucho, no estaría mal pensar en un
tour virtual»*. Y es cierto acá más que en ninguna otra: **la mitad de lo que hay adentro no existía
la semana pasada**, y quien la abre no tiene cómo saber que el banco va ANTES de pedir.

🔑 **Acá NO van reglas de negocio.** El tour contesta *«¿dónde se aprieta?»*; el **manual** contesta
*«¿qué pasa si sale mal?»*. Que la venta salga por lo PREPARADO, que separar no sea retirar, que la
anulación se haga a mano en GN: eso vive en el manual y en esta ficha. Dos textos que cuentan lo
mismo derivan; dos que contestan cosas distintas, no.

🔴 **Las anclas: esta pantalla ⛔ no tiene pestañas, tiene ESTADOS**, y el tour ⛔ no puede abrirlos
—no hay ninguna sesión que abrir hasta que alguien cree la primera, y acá los botones **crean ventas
en Gestión Nube**—. Por eso casi todos los pasos anclan en el bloque «Sesiones planificadas»
(`sf.eventos`), que es **de lo que el paso habla**, y el control puntual va como `anclaFina`: con la
sesión cerrada el globo se para en el bloque y el texto dice **dónde aparece** el control. Ningún
paso se saltea, que es la lección que dejó Envíos.

⚠️ **`sf.eventos` vive en el envoltorio de `SesionFotos.tsx`, ⛔ no adentro de `Eventos`**: el
bloque de adentro ⛔ no existe mientras el cajón carga ni cuando falla, y un ancla que desaparece
deja el globo en el centro de la pantalla. Hay un test que lo fija.

Las 12 anclas están repartidas en cinco archivos (la pantalla, `Eventos`, `FichaModelo`,
`BancoSesion`, `AgregarDesdeOC`) y `tests/guia.test.ts` las afirma **una por una, en los dos
sentidos**: que cada paso tenga su ancla en el JSX, y que ⛔ no quede ningún `data-guia` huérfano.
Sacar un botón pone el test en rojo en vez de dejar un globo señalando el vacío.

⚠️ El tour se registra en `SesionFotos()` y ⛔ **no en `SolicitudesInner`**, que es el motor
compartido: Solicitudes internas monta el mismo componente y su recorrido sería otro — la mitad de
los pasos habla de sesiones, que ahí no existen.

### La sesión de EJEMPLO, y por qué no es una sesión de verdad

🔴 **Lo cazó Bruno caminando el tour**: *«desde la 4 no muestra nada, porque no hay nada creado»*.
Nueve de los trece pasos hablan de lo que hay ADENTRO de una sesión, y en una instalación sin
ninguna —la de quien recién abre la sección— los nueve caían al ancla estable. El motor hacía lo
correcto (⛔ no saltear, decir dónde aparece), pero **un tour que explica nueve veces seguidas «esto
aparece cuando abrís una sesión» ⛔ no enseña: enseñar dónde está un botón es MOSTRARLO.**

Mientras el globo está abierto se dibuja **una sesión de ejemplo** arriba de la lista, rotulada
«Ejemplo», ya desplegada, con modelo, hora y un banco de dos prendas —un top y un short, los dos en
el outfit 1— para que se vea un look completo y el aviso apagado. Se arma en
`sesionDeMuestra` (`lib/sesionfotos/guia.ts`) y desaparece al cerrar el tour.

⛔ **⛔ NO se crea una sesión de verdad para esto.** El cajón es compartido: la vería el equipo
entero, alguien la abriría, y desde adentro se piden productos que **crean ventas en Gestión Nube**.
Una sesión de mentira que se puede pedir ⛔ no es una demo: es un pedido real esperando.

🔴 **Y el candado ⛔ no es un comentario: `conEvento` la rechaza por id** (`ID_SESION_DE_MUESTRA`,
en `evento.ts`). Si mañana alguien le enchufa el `persistir` real por descuido, el ejemplo **igual
⛔ no entra al cajón**. Con test, y el test se verificó sacando el guard.

📌 **Dos tests, y prueban cosas distintas**: `tests/guia.test.ts` lee el fuente y afirma que cada
ancla existe en algún JSX; `tests/sesionfotos-guia-muestra.test.tsx` **monta** y afirma que, con la
lista vacía, los siete controles de los pasos 4 a 10 están **en pantalla**. Lo primero ⛔ no dice
nada de lo segundo, que es justo donde estaba el defecto.

⚠️ Y por eso el paso del botón «Abrir» ⛔ **no lo nombra**: en el ejemplo la sesión nace desplegada,
así que ese mismo botón dice «Cerrar». Un globo que resalta «Cerrar» mientras el texto dice «Abrir»
es la falla que dejó escrita Envíos, y se ve perfecta en un test.

## Cómo se prueba

```bash
npx vitest run tests/sesionfotos-core.test.ts --reporter=dot   # y draft / escaneo / ventas
npx vitest run tests/solicitudes-disparador.test.ts --reporter=dot   # el tercer eje: de dónde viene
npx vitest run tests/sesionfotos-fotografiado.test.ts --reporter=dot # el resultado: qué se fotografió
```

- 🔴 **Verde no dice nada sobre la venta.** Los tests de `ventas.ts` verifican que el **payload** sea
  byte-idéntico al del legacy con `fetch` mockeado (cero POST). Que GN acepte el pedido, que el
  stock se separe y que la anulación se detecte **solo se sabe ejerciéndolo a mano en prod**.
- **La tabla `solicitudes` no se puede mirar con la anon.** Medido el 16-ago: RLS prendido y **cero
  políticas** en las dos bases, con `GRANT SELECT` a `anon` ⇒ la consulta devuelve **`[]` con 200**,
  que se lee como «no hay solicitudes». En local se mira con `psql "$DATABASE_URL_BDI"` (o
  `_ZATTIA`), o con `SUPABASE_SERVICE_KEY`; **la service key de Zattia no está en el `.env`**.
- **Lo que hay que ejercer a mano**: el lector de código de barras (el mapa contempla el cero
  inicial comido, pero eso se ve con el lector puesto), el **ticket 80 mm en la térmica real**, y
  la hoja de compartir del reporte de faltantes, que solo existe en el teléfono.
- El mutante que hay que ver caer al tocar la cuenta de la devolución: poner `i.qty` en lugar de
  `esperadoEn(...)` en `escaneo.ts` o `combinada.ts` tiene que romper `sesionfotos-core` y
  `sesionfotos-escaneo`. **Los cinco lugares están cubiertos desde el 16-ago**, `escanearCombi`
  incluido (4 mutantes, uno por caso).
- 🔑 **Un test de escaneo que no dice la fase está probando `retiro`, y `retiro` no distingue nada**
  (`esperadoEn` devuelve `i.qty`). Todo caso nuevo sobre topes va **en devolución** o no mide.

## Los OUTFITS: la Fase 1 del octavo (4-sep-2026)

Lo pidió Bruno el 3-sep: *«eso tiene que generar un banco de productos de la sesión, donde se
realiza una clasificación rápida y se generan outfits digitales con distintos productos de arriba y
abajo»*. Esta es la **primera de las cinco fases** del plan que está en el `PENDIENTES.md`, y la
que contesta la queja **sin evento, sin tabla y sin banco**: vive adentro de la solicitud de hoy.

🔑 **El outfit ⛔ no es un objeto nuevo: es la BOLSA que ya existía** (`ItemSolicitud.bolsa`,
construida el 16-ago y nunca estrenada). Lo único que se sumó es **qué es cada prenda** y el aviso.

La regla, dictada por él: **un outfit es arriba + abajo, o una prenda entera** (un vestido o un mono
ocupa las dos ranuras).

### 🔴 La medición que dio vuelta el plan: la categoría ⛔ no podía contestar

El plan decía envolver `familiaDe`, que lee las categorías de **TiendaNube**. Se midió antes de
escribir una línea —4-sep-2026, contra las dos bases por `pg` directo— y no servía:

| | BDI | Zattia |
|---|---|---|
| productos con stock | 223 | 501 |
| cruzan con una familia | **0 (0%)** | **36 (7,2%)** |
| sin categoría en Gestión Nube | 1 | **400 (79,8%)** |

- 🔴 **La categoría de GN dejó de llenarse.** De lo dado de alta **desde julio-2026** con stock en
  Zattia, **el 100% viene sin categoría** (35/35 en julio, 50/50 en agosto, 67/67 en septiembre). Y
  lo que una sesión de fotos pide es, justamente, **lo que acaba de entrar**.
- 🔑 **En GN `category` ⛔ no es una categoría: es una lista separada por comas** (`'NEW IN, DAY,
  DENIM'`). La primera pasada de la medición la trató como una cadena sola y dio «casi nada cruza»;
  partida por coma, Zattia pasó de 9,9% a 24,1% sobre el catálogo entero. `catsDeGN` la parte.
- 🔴 **En BDI el 0% ⛔ no es un defecto: no vende ropa.** Son fundas, cables y vidrios templados.

⇒ **la zona sale del NOMBRE**, que está siempre y es un vocabulario cerrado (`TOP` 131, `SHORT` 40,
`MINI` 34, `BABY` 31…). La categoría queda de **segunda fuente**, para los productos viejos que sí
la tienen.

### Caminado contra el catálogo real, ⛔ no sólo contra el test

Pasando `zonaSugerida` por las dos bases el 4-sep:

- **Zattia, 501 con stock**: 322 arriba · 137 abajo · 22 enteras = **481 con zona (96,0%)**. De los
  20 restantes, **19 son accesorios que el vocabulario reconoce** (cintos, fajas, pañuelos,
  `MINI BAG`, `MINI CLUTCH`) y **una sola prenda** queda sin poder decirse: `FADE #002`.
  ⇒ de prendas de verdad, **481 de 482**.
- **BDI, 223 con stock**: **223 sin zona, y está bien.** Ahí el bloque entero desaparece.

🔴 **Lo que la caminata cazó y el test no podía**: `zonaSugerida` devolvía `null` igual para un
accesorio conocido que para una prenda desconocida ⇒ la pantalla iba a pedir que alguien
**clasificara un cinto**. Los separa `esPrendaDeOutfit`, y es lo que mira `sinZona`.

🔴 **Y en BDI eso todavía no alcanzaba**: `fueraDeAlcance` sólo conoce `ACCESORIOS`/`BAGS`, así que
una funda quedaba como «prenda sin clasificar» y una sesión de BDI habría mostrado **223 pendientes**.
Por eso existe `aplicaOutfits`: **si la solicitud ⛔ no tiene una sola prenda, el módulo entero se
calla**. Es la misma forma que `alertasDe`, que ⛔ no reclama sobre una bolsa sin nada clasificado.

### Las trampas del vocabulario, que salieron de mirar los nombres reales

- **`MINI BAG` y `MINI CLUTCH` son carteras**, ⛔ no polleras ⇒ las frases de dos palabras se
  prueban **antes** que la primera palabra. Sin eso, cuatro carteras entraban al outfit.
- **`BABY TEE` es una remera** (31 productos), ⛔ no ropa de bebé. Lo mismo `LONG TEE`.
- **El bikini es un outfit**: `CORPIÑO` va arriba y `BOMBACHA` abajo. Los nombres vienen con y sin
  tilde en la misma familia, así que la Ñ y los acentos se normalizan.
- **`FAJA` en Zattia es un accesorio** (categoría `ACCESORIOS`), ⛔ no ropa interior.

### Lo que se guarda, y lo que ⛔ no

`Solicitud.clasifOutfits?: Record<vid, ZonaPrenda>` guarda **sólo la corrección a mano**. La
propuesta se recalcula cada vez que se dibuja: 🔑 **si mañana el vocabulario aprende una palabra
nueva, las sesiones viejas la aprovechan solas.** Guardar la propuesta las dejaría congeladas en lo
que el sistema sabía el día que se armaron.

Y **soltar una corrección BORRA la clave**, ⛔ no la deja en `null`: con la clave puesta en null la
prenda quedaría «decidida como nada», y lo que se quiere es que vuelva a valer la propuesta.

⛔ **Sin migración**: `clasifOutfits` viaja adentro de `datos` (jsonb) y el cajón guarda el
documento entero sin lista blanca (`filaDe`), igual que `modelo` el día anterior.

### Cómo se camina

```bash
npx vitest run tests/sesionfotos-outfits.test.ts --reporter=dot
```

🏁 **Caminada en prod el 6-sep-2026** (ver § La CAMINATA del 6-sep). Lo que se ejerció, con una sesión de Zattia:
abrir una solicitud con prendas de arriba y de abajo, asignarles bolsa, **ver la zona propuesta**,
**corregir una** y comprobar que la bolsa con sólo «arriba» avisa y **deja de avisar** al sumarle el
abajo. Un verde ⛔ no dice que guardar ande: hay que **salir y volver a entrar** a ver que la
corrección quedó.
⚠️ Y abrir una de **BDI**: ahí ⛔ no tiene que aparecer ni el selector, ni el aviso, ni el renglón
de «faltan clasificar».

## La sesión como EVENTO: la Fase 2 del octavo (4-sep-2026)

🔑 **El pedido de Bruno da vuelta el objeto.** Hasta hoy **la solicitud ERA la sesión**, 1 a 1. Él lo
pidió al revés: *«sesión de fotos es un evento […] con modelo, fecha, hora, tiempo aproximado.
Dentro de la misma además tiene que poder solicitarse varias solicitudes de productos»*. Ahora la
sesión es el **padre** y las solicitudes son **hijas**.

Y ya había un caso real esperándolo desde otro lado: una sesión que fotografía **Zattia y Stunned
son dos solicitudes**, porque el catálogo se corta por línea a propósito.

### ⛔ Sin una sola migración, y sin gastar una función de Vercel

El evento es un **`kind` nuevo (`sesion-evento`) en la MISMA tabla `solicitudes`**, ⛔ no una tabla
aparte. 📌 **Verificado contra las dos bases reales el 4-sep**, ⛔ no contra el `.sql`: el único
constraint de `solicitudes` es `PRIMARY KEY (store, id)` — ⛔ **no hay CHECK** sobre `kind` ni sobre
`estado` ⇒ sumar un valor es **una línea** en `KINDS` de `api/_solicitudes.js`.

`filaDe` sirve tal cual (el evento también tiene `id`, `fecha`, `estado`, `creado`, `creadoPor`) y
reusa `leerCajon`/`diffSolicitudes`/`aplicarDiff` y el permiso `sesion-fotos`. `Solicitud` suma **un
solo campo**: `eventoId?`. Ausente = suelta, que es como quedan las **35 existentes** (BDI 11 ·
Zattia 18 + 6 internas): se siguen abriendo igual, **sin backfill**.

### 🔴 El agujero que abrió el kind nuevo, y que ⛔ no lo veía ningún test del núcleo

El GET de `api/_solicitudes.js` **siempre aceptó omitir el `kind`**, y eso significaba «todo el
historial de la marca». Con `sesion-evento` en la tabla, ese llamado pasaba a devolver **eventos
mezclados con solicitudes** — y un evento ⛔ no tiene `items`: el que lo recibiera se rompe en el
primer `s.items.length`.

Medido: **⛔ ningún llamador lo omite hoy** (todos pasan por `leerTabla`, que siempre manda el kind).
🔑 **Y por eso se arregló ahora y no «cuando pase»**: sin `kind` el GET filtra por `KINDS_SOLICITUD`
—los dos de siempre— y el significado viejo queda intacto. Fijado por `tests/solicitudes-kind-evento.test.ts`,
con los dos mutantes muertos (sacar el `else` · sacar el kind de la lista blanca).

### Las ausencias que ⛔ no se rellenan

- **Sin hora ⛔ no es «00:00».** `horaNormalizada` devuelve `null` y la clave **no se guarda**: una
  medianoche inventada se dibuja igual que una real y el que lee la agenda cree que la sesión es de
  madrugada.
- **El cero ⛔ no es una duración: es «no lo sé».** `duracionNormalizada` lo rechaza, y por eso
  `finEstimado` ⛔ no puede decir que una sesión termina a la misma hora que empieza.
- 🔴 **`finEstimado` necesita las DOS.** Con una sola contesta `null`: suponer «arranca a las 0» o
  «dura una hora» sería inventar el dato que la pantalla iba a mostrar como cargado.
- **Soltar cualquiera de las tres BORRA la clave**, ⛔ no la deja en `null` — la misma regla que la
  corrección de zona de los outfits, y por el mismo motivo: `diffSolicitudes` compara por JSON.

### Lo que se decidió no hacer, y por qué

- ⛔ **No siembra en la Agenda.** *(🆕 Lo hace desde la **Fase 5**, más abajo. Lo que sigue valiendo
  es el por qué: si el evento **y** sus hijas sembraran, uno con tres solicitudes sembraría **cuatro
  veces** los mismos nueve pasos — y por eso la hija ⛔ no siembra.)*
- ⛔ **No se tocó el motor compartido con Administración** — la objeción que levantó el propio Bruno
  (*«el motor es de administración, habría que ver si no hay problema»*). El bloque lo dibuja **sólo
  Sesión de fotos**: Solicitudes internas comparte `SolicitudesInner` y ⛔ no le pasa eventos.
- ⚠️ **Editar el día del evento ⛔ NO reescribe las hijas ya creadas**, y la pantalla lo dice. Se
  corrige a mano: reescribirlas pisaría una fecha que alguien pudo haber corregido a propósito.
- 🔴 **Un evento con hijas ⛔ no se elimina de un click** (`bloqueoEliminarEvento`): las hijas son
  retiros con venta en Gestión Nube, y el que borra el evento creyendo que «cancela la sesión»
  dejaría la mercadería separada y sin nadie que la devuelva.
- 🔴 **Una hija cuyo evento se eliminó sigue apareciendo en la lista plana**, como suelta. Es un
  retiro real: desaparecer de la pantalla es peor que quedar suelta.
- 🔴 **Si el cajón de eventos no se puede leer, la sección ⛔ NO se frena**: se dice en una línea y
  las solicitudes andan igual. Son el trabajo de todos los días; el evento es lo nuevo.

### La ficha de la modelo se mudó, y ahora es una sola para las dos

`FichaModelo` vivía adentro de `SesionFotos.tsx` y sabía de `Solicitud`. Ahora está en
`components/sesionfotos/FichaModelo.tsx`, es genérica sobre «algo que tiene `modelo`» y **recibe los
talles sugeridos por prop**: en una solicitud salen de las variantes que la modelo tuvo en la mano;
en un evento **todavía no hay ninguna**, y la lista vacía es la respuesta correcta — ⛔ no una lista
fija que imponga un alfabeto (S/M/L contra 38/40/42, que en Zattia conviven).
🔑 Vive en su archivo y ⛔ no adentro de la pantalla porque importarla de ahí sería un ciclo.
`conModelo` pasó a ser genérica **sin cambiar una línea de su cuerpo**.

### Cómo se camina

```bash
npx vitest run tests/sesionfotos-evento.test.ts tests/solicitudes-kind-evento.test.ts --reporter=dot
```

🏁 **Caminada en prod el 6-sep-2026** (ver § La CAMINATA del 6-sep). Los seis pasos, en Zattia:
1. Crear una sesión con día y **sin hora** → tiene que decir sólo la fecha, ⛔ nunca «00:00».
2. Ponerle hora y duración → tiene que aparecer «15:30 a 17:00 (1 h 30)».
3. Elegir la modelo del padrón adentro del evento, **salir y volver a entrar** a ver que quedó.
4. «+ Pedir productos» → armar una solicitud → tiene que quedar colgada de la sesión (el chip en la
   fila del evento) **y** con el rótulo «de una sesión» en la lista de abajo.
5. Pedir una **segunda** solicitud de la misma sesión: es el pedido textual de Bruno.
6. Intentar eliminar una sesión con pedidos → tiene que frenar y decir por qué.
⚠️ Y abrir **Solicitudes internas**: ahí ⛔ no tiene que aparecer nada de esto.

## El BANCO de productos: la Fase 3 del octavo (4-sep-2026)

Lo pidió Bruno el 3-sep: *«eso tiene que generar un banco de productos de la sesión, donde se
realiza una clasificación rápida y se generan outfits digitales con distintos productos de arriba y
abajo. Si el producto de la OC que ingresó no alcanza para armar outfits, se procede a pedir una
solicitud a local, es decir, el armado de outfits se realiza desde ahí, entonces va más ordenado»*.

🔑 **Es el paso que faltaba entre elegir y pedir.** Hasta la Fase 2 el orden era *busco → pido →
después veo cómo lo agrupo*. Ahora es **candidatos → outfits → pido**, y el pedido sale ya repartido:
cada pieza viaja con su número de outfit puesto.

### 🔑 El outfit se numera por EVENTO, y al pedir viaja a `item.bolsa`

Con eso la etiqueta «BOLSA n/N» y el reporte A4 de armado **siguen andando sin tocarlos** — y, lo
que el pedido de Bruno necesitaba, **un outfit puede cruzar dos solicitudes**: el top que sale del
depósito y el jean que sale del local son el **mismo outfit 5**. Fijado por test.

### Lo que se reusó, y lo que por eso ⛔ no hubo que escribir

- **La clasificación arriba/abajo/entero ⛔ no se reescribió.** `outfits.ts` pasó a hablar
  `PrendaClasificable` —`vid`, `nombre`, `pid`, `bolsa`— y el banco **mapea su `outfit` a ese
  `bolsa` en una línea** (`comoPrendas`). Ése es el adaptador entero. Escribir las reglas dos veces
  es lo que haría que un día el aviso del banco y el de la solicitud dijeran cosas distintas del
  mismo outfit.
- **El armado del pedido reusa el borrador que ya existía** (`expandirProductos` +
  `tildarVariantes` + `procesarDraft`) en vez de construir ítems a mano. 🔴 Y eso ⛔ no es
  prolijidad: `expandirProductos` **deja afuera las variantes sin stock**, así que ese control se
  hereda gratis, y el origen de cada pieza lo sigue decidiendo `procesarDraft` con la prioridad más
  el fallback por stock de siempre («Pedir al depósito» con una prenda que sólo hay en local la
  manda a local, como cualquier solicitud).
- **El buscador es `buscarProductos`**, el mismo del borrador.

### 🔴 Ninguna pieza pedida se pierde

Es el invariante que el plan pedía y el que sostiene el test de la cadena entera: cada `vid` que se
mandó a pedir **o entra a la solicitud, o sale nombrado en la lista de ausentes** — ⛔ nunca
desaparece en silencio. La pantalla los dice con la causa (*«no entraron porque ya ⛔ no tienen
stock»*) y **quedan en el banco**: una prenda que se agotó entre que entró al banco y que se pidió
haría que la sesión saliera corta sin que nadie se entere.

🔑 **La secuencia de pedir vive en el núcleo (`pedidoDesdeBanco`) y ⛔ no en la pantalla.** Estaba
escrita en las dos —el botón y el test— y un test que prueba **una copia** de la secuencia deja de
vigilar el día que el botón cambia.

### Las otras reglas, y por qué

- 🔴 **Lo ya pedido ⛔ no se saca del banco** (`bloqueoSacarDelBanco`): esa pieza está en una
  solicitud real con su venta en Gestión Nube. Sacarla del banco ⛔ no la devuelve — sólo borra el
  único rastro de que salió por esta sesión.
- 🔴 **Lo ya pedido ⛔ no se vuelve a pedir** (`paraPedir` lo filtra): en el depósito, pedir dos
  veces la misma pieza son **dos ventas en Gestión Nube por una prenda sola**.
- 🔑 **Un candidato sin outfit deja el ítem sin bolsa**: numerarlo al pedir le pondría un número que
  nadie eligió, y el reporte de armado imprimiría una bolsa que ⛔ no existe.
- **Soltar el outfit, o la zona, BORRA la clave** — la misma regla de las otras dos fases.
- **Un banco vacío borra `SesionEvento.banco`**: el evento vuelve a decir «nadie lo llenó», que es
  lo que quiere decir, y el diff del cajón queda igual que el de un evento que nunca tuvo banco.
- 🔴 **En BDI el banco se calla igual que la solicitud**: fundas y cables ⛔ no son ropa, así que no
  hay selector de zona, ni aviso, ni pendientes por clasificar.
- ⚠️ **`outfitsCompletos` ⛔ no se dibuja como un logro cuando el banco está vacío**: hoy diría 0
  para todas las sesiones, y eso es lo que dice un banco que nadie llenó, ⛔ no un problema.
- 🔴 **Al pedir se guardan las DOS puntas, en este orden**: primero la solicitud, después el banco
  con los candidatos marcados. Si fallara la segunda, la solicitud existe y el banco vuelve a
  ofrecer esas piezas —duplicar un pedido **se ve** y se arregla—; al revés, el banco diría «ya
  pedidas» piezas que ⛔ nunca salieron.

### Cómo se camina

```bash
npx vitest run tests/sesionfotos-banco.test.ts --reporter=dot
```

🏁 **Caminada en prod el 6-sep-2026** (ver § La CAMINATA del 6-sep). En una sesión de Zattia, adentro de un evento:
1. Buscar y agregar dos prendas (una de arriba, una de abajo) → tienen que aparecer en «Sin repartir».
2. Ponerles a las dos el outfit 1 → el aviso «le falta el abajo» tiene que aparecer con una sola y
   **apagarse** al poner la segunda.
3. Tildar una sola y **«Pedir al depósito»** → nace la solicitud hija, la prenda queda «ya pedida»
   y la solicitud lleva la bolsa 1.
4. Tildar la otra y **«Pedir al local»** → segunda solicitud, **mismo outfit 1**: es el caso que
   Bruno describió.
5. Intentar sacar del banco una ya pedida → ⛔ no tiene que dejar.
6. **Salir y volver a entrar**: el banco tiene que estar igual.
⚠️ Y abrir una sesión de **BDI**: ahí ⛔ no tiene que aparecer ni zona ni aviso.

## La ORDEN RECIBIDA entra al banco: la Fase 4 del octavo (4-sep-2026)

Es la puerta que le faltaba al banco, y la mitad del pedido de Bruno del 3-sep: *«si el producto de
la OC que ingresó no alcanza para armar outfits, se procede a pedir una solicitud a local»*. Para
que esa frase se pueda ejecutar, **lo que entró tiene que poder apoyarse en la mesa sin tipearlo de
nuevo**: una importación de 130 renglones cargada a mano no la carga nadie.

Adentro de un evento, arriba del buscador del banco, aparece **«Agregar desde una orden recibida»**:
un desplegable con las órdenes de los últimos 90 días —rótulo, fecha de ingreso y cuántos
renglones— y un botón. El núcleo es `lib/sesionfotos/banco-oc.ts` (`itemsBancoDesdeOC`); la pantalla
es `components/sesionfotos/AgregarDesdeOC.tsx`.

### 🔴 Se cruza con el espejo de HOY, ⛔ nunca con la foto que quedó guardada

Cada renglón de una recepción trae `en_gn` y `producto_id`: **la foto del momento en que llegó la
orden**. Y el caso normal de una importación es que el producto **todavía no esté** en Gestión Nube
cuando el aviso entra — se da de alta después.

📌 **Medido el 4-sep sobre las 74 órdenes de Zattia (819 renglones): 186 llegaron con `en_gn` en
false o null y HOY sí cruzan.** Leer la foto vieja habría dejado afuera **casi uno de cada cuatro**,
y quien mirara la pantalla lo habría leído como «esto no está cargado» — que es falso, y manda a
hacer un alta que ya está hecha.

🔑 Por eso `LineaOC` —el tipo que el cruce acepta— **⛔ ni siquiera declara `en_gn` ni
`producto_id`**. No es un comentario pidiendo que no se usen: es `tsc` diciendo que no están.

### 🔑 El cruce ⛔ no se reescribió: es el de la cola de fotos

`variantesGnDe` —**SKU primero, barcode después**— y los cuatro motivos de exclusión
(`sin-cruce` · `sin-producto-gn` · `sin-stock` · `ambiguo`) son los de `cruzarParaSesion`. Para
reusarlos hubo que **abrir dos firmas, ⛔ no copiar dos funciones**:

- `variantesGnDe` pasó a pedir `ConCodigos` (`{ sku?, barcode? }`) en vez de `VarianteFchk`: del
  otro lado del cruce ahora hay un renglón de una orden, que trae los mismos dos códigos y nada más.
- `porMotivo` pasa a pedir sólo `{ motivo }`: así el conteo del banco y el de la cola **se ordenan
  igual el día que se agregue un motivo nuevo**.

Lo único que cambia es la **unidad**: la cola pregunta por un producto de Tienda Nube, el banco por
un renglón de una orden, que ya es una variante.

### Lo medido, y por qué este número ⛔ no se parece al de la cola

El cruce TN → GN de la cola de fotos cubre **BDI 89,5% / Zattia 73,3%**, porque son dos catálogos
cargados por manos distintas. El de la orden es **otra cosa**: el SKU del renglón lo escribe el
mismo sistema de Ingresos que carga Gestión Nube.

| | renglones | cruzan por código | por SKU | por barcode | ⛔ no cruzan | sin stock hoy | al banco |
|---|---|---|---|---|---|---|---|
| Zattia (74 OCs) | 819 | **802 (97,9%)** | 800 | 2 | 17 | 252 | 550 |
| BDI (18 OCs) | 803 | **749 (93,3%)** | 749 | 0 | 54 | 83 | 666 |

Y sobre las **10 órdenes más recientes** —que es el caso de uso real, una sesión sobre lo que acaba
de entrar— queda **Zattia 167 de 167** y **BDI 402 de 424**.

🔑 **«Sin stock» ⛔ no es un defecto del cruce**: son las órdenes viejas, ya vendidas. Es la misma
exclusión que hereda el pedido (`expandirProductos`), y por eso se nombra igual.

⚠️ **`ambiguo` y el renglón que llega a dos variantes ⛔ no pasaron nunca** (0 de 1.622). El guard
queda igual: cuesta una línea, y el día que pase, elegir sería adivinar.

⚠️ **Ninguna orden trajo nunca mercadería de Stunned** (0 renglones con SKU `STU` en 819) ⇒ ⛔ no se
inventó un motivo «es de la otra línea». Una sesión de Stunned pide las órdenes de **Zattia**
(`baseDeLinea`, porque las recepciones ⛔ no conocen las líneas) y lo que ⛔ no cruce contra el
catálogo de la línea sale como «no cruza», que es lo que un catálogo partido puede contestar sin
adivinar.

### Lo que la pantalla dice en vez de esconder

- 🔴 **Nada se descarta en silencio**: cada renglón sale como candidato o como excluido **con su
  motivo**, contado por motivo abajo del parte. Un cruce que esconde lo que no pudo hace que la
  sesión salga corta y **nadie se entere**.
- 🔴 **Cuatro estados en el desplegable, ⛔ no dos**: cargando · **⛔ no se pudieron leer** · sin
  órdenes en la ventana · elegí una. «Sin órdenes» sobre una lectura que **falló** es la mentira que
  manda a buscar una orden que sí existe. *(Lo cazó el test de la pantalla, ⛔ no la revisión.)*
- **El 403 se lee como falta de permiso.** La lectura entra por `?recurso=recepciones`, el endpoint
  de «Lo que entró»: ⛔ no se estrena permiso, y quien no tenga esa sección lee que se destraba en
  Configuración.
- **El parte cuenta lo que entró DE VERDAD**, contando el banco antes y después: `agregarAlBanco`
  ⛔ no duplica, así que agregar dos veces la misma orden dice «0 al banco · N ya estaban».
- El nombre y el talle del candidato salen de **Gestión Nube**, ⛔ no del renglón: el banco y la
  solicitud hablan el idioma del pedido, que es donde alguien lo va a ir a buscar.

### Cómo se camina

```bash
npx vitest run tests/sesionfotos-banco-oc.test.ts tests/sesionfotos-agregar-desde-oc.test.ts --reporter=dot
```

🏁 **Caminada en prod el 6-sep-2026** (ver § La CAMINATA del 6-sep). En una sesión de Zattia, adentro de un evento:
1. **«Agregar desde una orden recibida»** → el desplegable tiene que traer las órdenes de los
   últimos 90 días, con rótulo y fecha.
2. Elegir una reciente y **«Agregar al banco»** → las prendas aparecen en «Sin repartir», con el
   badge **«de la OC»**.
3. Mirar el parte de abajo: el número tiene que coincidir con lo que apareció, y lo que ⛔ no entró
   tiene que estar **contado por motivo**.
4. **Volver a agregarla** → «0 prendas al banco · N ya estaban», y el banco ⛔ no puede duplicarse.
5. Armar un outfit con lo que entró, ver que **falta el abajo**, y pedir ese faltante **al local**:
   es el caso entero que dictó Bruno.
6. **Salir y volver a entrar**: los candidatos de la orden tienen que seguir ahí, con su `de la OC`.
⚠️ Y con un usuario **sin la sección «Lo que entró»**: tiene que decir que falta el permiso, ⛔ no
que no hay órdenes.

## La Agenda sale del EVENTO, con la hora: la Fase 5 del octavo (4-sep-2026)

Cierra el octavo. Hasta hoy los nueve pasos del manual 05 los sembraba **cada solicitud**; desde
acá los siembra **el evento**, una vez, y sus hijas ⛔ no repiten. La decisión vive en
`lib/sesionfotos/evento.core.js` (`siembraDeSesion`) y la ejecuta `api/_solicitudes.js`, que es el
único lugar que sabe que la fila es **nueva**.

### La regla, con sus tres respuestas

| lo que se guarda | ¿siembra? | clave |
|---|---|---|
| `sesion-evento` con origen | **sí** | `sesion-fotos·evento:<id>` |
| `sesionfotos` **con `eventoId`** (una hija) | 🔴 **no** — ya sembró el padre | — |
| `sesionfotos` suelta | sí, **igual que siempre** | `sesion-fotos·<id>` |

🔴 **Lo caro es el doble, y ⛔ ningún test del núcleo lo vería**: cada guardado por separado está
bien, y lo que rompe es la combinación. Un evento con tres hijas son **36 renglones** encima de tres
personas. Por eso el test que importa es el que guarda el evento **y después** sus tres hijas.

🔴 **El prefijo `evento:` es un espacio de nombres nuevo, a propósito.** Lo sembrado antes de hoy
vive con `sesion-fotos·<idSolicitud>` y **queda intacto: ⛔ no se re-siembra ni se migra**. Si el
evento usara la misma forma, un id repetido entre los dos cajones —los dos los elegimos nosotros—
dejaría a uno de los dos sin sembrar **para siempre**, y el que lo mirara ⛔ no tendría cómo saberlo.

### 🔑 La hora va en el TÍTULO, y `Regla` ⛔ no se toca

El pendiente queda **«Cápsula primavera 15:30 · Buscar modelo»**. La hora ⛔ no baja a la regla:
`Regla` es **día calendario en toda la Agenda** —Hoy, Mes, arrastre y cumplimiento la leen así— y
llevarla a hora-del-día por esto tocaría las cuatro a la vez, que ⛔ no lo pidió nadie. Lo que hace
falta es que quien abre el pendiente **sepa a qué hora tiene que estar**, y eso lo contesta el texto.

⛔ **Sin hora ⛔ no se inventa ninguna**: el evento la deja ausente hasta que se sepa —el alta lo
dice— y un «00:00» colgado del título se lee como una sesión de madrugada.

### Lo que se movió, y por qué ⛔ no se copió

- **`horaNormalizada` se MUDÓ** de `evento.ts` a `evento.core.js`, que `evento.ts` re-exporta.
  Desde esta fase la hora ⛔ ya no decide sólo lo que dibuja una pantalla: **entra al título de un
  pendiente que leen otras personas**, y ese texto lo arma un handler — que ⛔ no puede importar
  TypeScript. Mismo movimiento que `talleNormalizado` cuando la sesión empezó a escribir la ficha.
- **La lista de kinds que siembran vive en el núcleo y el handler la importa.** Allá sólo decide si
  vale la pena preguntarle a la base cuáles son nuevas; dos listas de los mismos dos valores es la
  forma exacta en que el atajo y la regla terminan diciendo cosas distintas. *(Lo destapó un
  **mutante que sobrevivió**: borrar el guard del kind adentro del núcleo ⛔ no ponía nada en rojo,
  porque el handler ya filtraba antes.)*

### Lo que esta fase ⛔ NO hace

- ⛔ **No re-siembra nada de lo viejo**, ni migra los clones ya sembrados.
- ⛔ **No toca el motor compartido con Administración**: `persistir` y `aplicarDiff` quedan como
  están. ⚠️ El costo, y hay que decirlo: **el resultado de sembrar ⛔ no se ve en la pantalla**. La
  respuesta lo trae (`sembrado: [{creados, ya}]` o `{error}`) y el cliente lo descarta — es así
  **desde el 24-ago**, cuando sembró la primera solicitud. Si ⛔ no hay moldes cargados para ese eje
  y esa marca, el evento se guarda y ⛔ nadie se entera de que no sembró: se ve **abriendo la
  Agenda**. ▶️ Surfacearlo toca el motor compartido y es una decisión aparte.
- ⛔ **No siembra al EDITAR**: el hecho es crear la sesión. Corregirle la hora después ⛔ no
  re-siembra —y por eso el título del pendiente queda con la hora **con la que se creó**. ⚠️ Es la
  misma ausencia que la fecha de las hijas, y se corrige a mano.

### Cómo se camina

```bash
npx vitest run tests/solicitudes-siembra.test.ts tests/solicitudes-kind-evento.test.ts --reporter=dot
```

🏁 **Caminada en prod el 6-sep-2026** (ver § La CAMINATA del 6-sep). En Zattia:
1. Crear una **sesión** (evento) con día, **hora** y **«De dónde viene»** cargado.
2. Abrir la **Agenda** → tienen que estar los pasos del manual 05, con el título
   **«<lo que escribiste> <hora> · <paso>»** y cada uno en su día (el offset del molde).
3. Volver a la sesión, **pedir del banco** una o dos solicitudes → la Agenda ⛔ **no** puede sumar
   ningún renglón nuevo.
4. Crear una **solicitud suelta** (sin evento) con origen → esa **sí** siembra, como siempre.
5. **Editar la hora** del evento → los pendientes ⛔ no se re-siembran ni cambian de título.
6. Crear una sesión **sin «De dónde viene»** → ⛔ no siembra nada, y se guarda igual.

## La CAMINATA del 6-sep-2026: las cinco fases del octavo, ejercidas en producción

Las cinco fases estaban hechas, testeadas y deployadas desde el 4-sep, y **ninguna se había
abierto**. Se caminaron las cinco en **prod**, con Zattia y con BDI, y con la **base como oráculo**
(`DATABASE_URL_ZATTIA` por `pg`, ⛔ no la anon: con RLS prendido y cero políticas, la anon devuelve
`[]` con 200 y eso se lee como «no hay nada»). Todo lo que la prueba escribió se borró después: la
tabla `solicitudes` de Zattia arrancó y terminó con **24 filas**.

### Lo que anduvo, y ⛔ no es poco

Los 26 pasos escritos en las cinco secciones de arriba se ejercieron y **dieron lo que decían**:
la zona sale del nombre, el aviso del outfit se prende y se apaga, la corrección a mano sobrevive a
salir y volver, dos solicitudes de la misma sesión comparten el outfit, la OC entra sin duplicarse
(«0 prendas al banco · 2 ya estaban»), la hora entra al título de los pendientes con el offset de
cada molde, editar la hora ⛔ no re-siembra, y una sesión con pedidos ⛔ no se puede eliminar.

### 🔴 Lo que ⛔ ningún test podía ver, y salió de abrir la pantalla

- 🔴 🔑 **El que planifica la sesión ⛔ NO PUEDE VER lo que sembró.** Ya estaba escrito que la
  respuesta del POST ⛔ no llega a la pantalla; lo que faltaba decir es que **la Agenda es
  personal**: los 8 renglones nacen de Sofi, Cande y Cami, así que en el **Hoy**, la **Semana** y el
  **Mes** de quien creó la sesión ⛔ no aparece **ninguno**. El único lugar donde se ven es
  `/agenda/eventos` → **«LO QUE YA SE COPIÓ»**, abajo de todo, un renglón por sesión y **sin
  botones**. ⇒ sembrar es hoy un acto **a ciegas de punta a punta**.
- 🔴 **Borrar una sesión ⛔ no borra sus pendientes, y nadie lo dice.** Medido: habían quedado **8
  renglones de «SS 27»** —sesión creada el 5-sep, que sembró y después **se eliminó**— colgados de
  Sofi, Cande y Cami, 5 de ellos venciendo el 6-sep. El diálogo del borrado dice *«No hay papelera»*,
  pero habla de **la sesión**, ⛔ no de la Agenda. Y desde el monitor ⛔ no hay forma de sacarlos:
  `borrar-item` existe en la API, pero esa lista ⛔ no ofrece el botón.
  🏁 **Los 8 se borraron el 7-sep** (eran de una prueba de Bruno) y **él fijó la regla**: *«la sesión
  no se tiene que eliminar, se tiene que terminar»* ⇒ el pendiente de diseño vive en el
  `PENDIENTES.md` del repo, § UNA SESIÓN DE FOTOS NO SE ELIMINA.
- 🔴 **«Pedir al depósito» acierta 1 de cada 4 veces, y ⛔ no avisa.** El fallback por stock está
  bien y es de siempre (`procesarDraft`: prioridad + fallback), pero el botón promete depósito y la
  solicitud nace **al local** sin decirlo en el momento —se ve recién adentro, en «Retirar de
  Local»—. 📌 **De las 1.011 variantes de Zattia con stock, 738 (73%) tienen 0 en depósito.**
- ⚠️ **⛔ No hay ni una ficha cargada en Modelos (Zattia)**, así que el paso «elegí la modelo del
  padrón» ⛔ no se pudo caminar: se anota a mano, que es el camino que la pantalla ya ofrece.
- ⚠️ **El bloque de sesiones tarda en aparecer**: el cajón de eventos es un fetch aparte y hasta que
  contesta la pantalla ⛔ no dibuja **nada** ahí —ni el título ni «+ Nueva sesión»—. Una captura
  tomada al segundo de entrar ⛔ no lo tiene.
- ⚠️ **Plural**: el parte del banco dice «1 completos · 1 ya pedidas» — va en singular con 1.
- ⚠️ **En BDI la ficha «La modelo» se dibuja igual** (en una solicitud de fundas), mientras que los
  outfits sí se callan solos. ⛔ No es del octavo, pero se ve al lado.

### Lo que ⛔ quedó sin caminar

- El mensaje de **«falta el permiso»** del desplegable de OCs: pide un usuario **sin** la sección
  «Lo que entró».
- Que una **solicitud suelta con origen** siembre: ⛔ no se ejerció en esta caminata, pero está
  **medido en producción** — hay clones con la clave vieja (`sesion-fotos·s…`) del 1 y el 2-sep.

## El código escaneado que quedaba de NOMBRE, y la vinculación que nunca se había portado (10-sep-2026)

Lo trajo Bruno: *«cargué unos productos sin código de barra pero tenía el SKU, entonces los escaneé
y los metí. Ahora quiero devolver los productos y está como nombre de producto y no como SKU.
Estaría bueno que si el nombre es como un SKU, que el SKU o código de barras sea eso mismo»*.

**Medido contra la base de Zattia antes de escribir una línea**, ⛔ no supuesto:

| | |
|---|---|
| solicitud | `s1788353298507_54730` · `pendiente` · 2-sep · «SESION ESTUDIO 02/09» (Lorena Reyes) |
| ítems | **152, los 152 `man_`** — `nombre` = el código (`RVE0047NG`, `RTO0380BLS`…), `sku: ''`, ⛔ sin `barcode` |
| avance | `verif` 6 · `devuelto` 1 |
| cruce con el espejo | **150 de 152** cruzan con una variante real, **0 ambiguas** |
| los 2 que no | `RMI0056` y `RMI0055CR` — ⛔ no existen en GN (existe `RMI-0056-NG`, pero eso sería adivinar) |

🔴 **La puerta por la que entró es el campo «Cargalo sin código», que dispara con Enter.** Un lector
físico tipea el código + Enter ⇒ escanear con el foco puesto ahí crea un ítem cuyo **nombre** es el
código. Y ese ítem es **irrecuperable por escáner**: `resolverItem` prueba vid → `sku` → `barcode`,
y los tres están vacíos. La devolución sólo se podía contar con los −/+.

### Los tres defectos, que eran uno solo mirado desde tres lados

1. 🔴 **`sfVincularNuevos` (`index.html:9800`) NUNCA se portó.** El campo `vinculado` existía en
   `tipos.ts` y ⛔ no lo escribía nadie, mientras la pantalla seguía prometiendo abajo de los
   «Nuevos escaneados»: *«cuando el producto se cargue en GN, se vinculan solos»*. Los `bc_` con
   `vinculado: true` que hay en la base son de **julio**, hechos por el legacy antes de morir.
   🔑 **Una pantalla que promete algo que no pasa es peor que una que no promete nada**: nadie va a
   revisar un ítem que el sistema dijo que se iba a arreglar solo.
2. 🔴 **El SKU se comparaba EXACTO, y el código de barras es el SKU sin guiones.** En Gestión Nube
   la variante tiene `sku` `RVE-0047-NG` y `barcode` `RVE0047NG` ⇒ escanear la etiqueta de un ítem
   **ya vinculado** tampoco lo encontraba por SKU. El mismo desfasaje mandaba a la caja de «nuevos
   sin cargar» un producto que **sí existía**, cuando se escaneaba su SKU en el borrador.
3. 🔴 **El código no se guardaba en ningún campo buscable**, sólo en el nombre.

### Cómo quedó

| dónde | qué |
|---|---|
| `lib/sesionfotos/codigo.ts` | `normCodigo` (comparar sin guiones) · `pareceCodigo` (¿lo tipeó alguien o lo escupió un lector?) |
| `lib/sesionfotos/vincular.ts` | el port de `sfVincularNuevos`, **ampliado a los `man_`** |
| `escaneo.ts` · `draft.ts` | el SKU normalizado como **última** red, después del match exacto |
| `SesionFotos.tsx` | el efecto que vincula al abrir · «Cargalo sin código» busca **antes** de dar por sentado que no está |
| tests | `sesionfotos-vincular` (nuevo) + bloques en `sesionfotos-escaneo` y `sesionfotos-draft` |

- 🔴 **Vincular ⛔ NO toca el `vid`.** `verif`, `devuelto`, `fotos`, `clasifOutfits` y `bolsa` están
  indexados por ahí: moverlo tira los 6 preparados y el 1 devuelto que esa solicitud ya tenía.
- 🔴 **Vincular ⛔ NO saca el `manual` ni el `nuevo`** — **decisión de Bruno**. Un ítem vinculado
  sigue sin venta en Gestión Nube y sigue con los −/+. Crear la venta ahora **separaría stock de
  mercadería que físicamente ya salió**, y `salio()` (`core.ts:99`) mira justamente `i.manual`.
  Lo que se completa es la **identidad**: nombre real, talle, SKU, barcode, `pid`/`sid`.
- 🔴 **Una clave que cae en DOS variantes se DESCARTA, ⛔ no se elige una.** Vincular mal es peor que
  no vincular: el ítem quedaría con el nombre de otra prenda y nadie lo notaría hasta contar la
  devolución. (Medido: en esta solicitud son 0.)
- 🔴 **`normCodigo` va SIEMPRE al final.** Borrar los guiones fusiona el espacio de los SKU con el de
  los barcodes: **894 claves del ETL de BDI son las dos cosas, y 3 apuntan a variantes distintas**.
  Como última red no cambia nada de lo que ya resolvía exacto; como primer intento, sí.
- 🔑 **Un código que ⛔ no cruza igual se guarda en `barcode`**: queda escaneable hoy y se vincula
  solo el día que el producto entre a GN. Es literalmente lo que pidió Bruno.
- 🔑 **La forma ⛔ no decide a qué producto corresponde, y no puede.** En Zattia un SKU puede ser
  literalmente el nombre del producto (`ANGELINA`, `BABY TEE HOT`, `CORSET FRANK`). `pareceCodigo`
  contesta **sólo** «¿esto lo tipeó una persona?»; **a qué producto pertenece lo contesta el cruce
  contra el espejo**, que es una medición.
- ⚠️ **Sin migración y sin script que toque producción**: la corrección la hace la pantalla al abrir
  la sección, por `persistir` —que re-lee fresco y escribe **sólo el diff**—, una sola vez por carga.
- ⚠️ **Vale tal cual para Solicitudes internas**, que monta el mismo componente: ahí ⛔ no hay ítems
  `nuevo` ni «a mano» por diseño ⇒ `cambios` da 0 y ⛔ no se escribe nada.

### El ENSAYO contra los datos reales, ⛔ no sólo contra el test

Se corrió el núcleo sobre las **152 filas reales** y el espejo de Zattia (2.003 variantes), sin
escribir nada: **150 con SKU · 2 sin** (`RMI0056`, `RMI0055CR`, los dos con su código en `barcode`) ·
**vids intactos** · **2ª pasada: 0 cambios** (idempotente). Es la predicción con la que se verifica
después de deployar.

### Cómo se camina

```bash
npx vitest run tests/sesionfotos-vincular.test.ts tests/sesionfotos-escaneo.test.ts tests/sesionfotos-draft.test.ts --reporter=dot
```

🔴 **Los mutantes, verificados uno por uno**: sacar el fallback `normCodigo` de `resolverItem` (3
rojos) · dejar que `vincularItem` pise el `vid` (1) · dejar que `mapaDeCodigos` elija una de dos
ambiguas (1) · sacar el código del ítem «a mano» en `procesarDraft` (1).

🔴 **Y lo que sólo se sabe ejerciéndolo en prod** (⛔ no tengo la credencial del Monitor):
1. Abrir la solicitud del 2-sep: las filas tienen que pasar de `RVE0047NG` a **VESTIDO BLAZE ·
   NEGRO · RVE-0047-NG**, y **⛔ sin perder** los 6 preparados ni el 1 devuelto.
2. **Escanear una etiqueta de verdad en la devolución**, con el lector puesto: es lo único que
   prueba el cero inicial comido.
3. Volver a leer la base y contar: **150 con `sku`**, y los 2 restantes tienen que ser `RMI0056` y
   `RMI0055CR`.
4. Abrir **Solicitudes internas**: ahí ⛔ no tiene que cambiar ni guardarse nada.

## El escáner del borrador ⛔ no marcaba preparado, y pedía el doble (21-sep-2026)

Lo trajo Administración (Lorena Reyes), 9:02:

> *«escanee todo lo que separamos para sesion de fotos en Monitor, usando la opcion "Ya separaste?
> Escanea". Y cuando puse "Procesar" me genero la lista con todos los productos que separe pero no
> estan tildados como separados»*

**Medido antes de escribir**, por el API de producción:
`s1789991477589_17455` «INGRESOS 18 DE SEPTIEMBRE», **140 ítems y `verif` con CERO claves**. Contra
las 20 anteriores, que lo tienen casi completo (150/152, 17/18, 28/28): todas ésas se escanearon
**en el detalle**.

### 🔑 Son DOS escáneres, y sólo uno escribía el tilde

| | borrador («¿Ya los separaste?») | detalle (fase retiro) |
|---|---|---|
| núcleo | `escanearDraft` (`draft.ts`) | `escanearSol` (`escaneo.ts`) |
| qué escribía | `sel`, `qty`, `origenManual` | `verif[vid]` + `transicionEstado` → `preparada` |
| sobrevivía a «Procesar» | **NO** — el `Draft` se descarta | sí |

`procesarDraft` traducía el borrador a `items[]` y **tiraba el escaneo**. El tilde de la pantalla
ES `verif`, así que los 140 salían en `0/1`. 🔴 **Y lo caro ⛔ no era el tilde**: la venta de Gestión
Nube se arma por `preparado()`, o sea por `verif` — con el mapa vacío la venta sale **sin ítems**.
Los ítems normales tampoco tienen −/+ en el detalle (son sólo de los «a mano»), así que la única
salida era **volver a escanear los 140 uno por uno**.

### La regla, y por qué el oráculo es una EQUIVALENCIA

Escanear en el borrador y escanear en el detalle son **el mismo hecho físico**: la prenda estuvo en
la mano. Entonces tienen que dar la misma solicitud, y eso es lo que fija el test:

> escanear N códigos en el borrador y procesar **==** procesar sin escanear y después pasar los
> mismos N por `escanearSol` — `verif` y `estado` idénticos.

Un `verif` esperado escrito a mano en el test se habría roto igual que se rompió el código.

- `DraftVar.escaneado` cuenta las unidades confirmadas por el escáner. ⛔ **No alcanza con `qty`**
  (`setVarQty` deja subirla a mano después) ni con `origenManual` (dice de DÓNDE, ⛔ no cuántas).
- `verif[vid] = min(escaneado, qty)`, y **sólo si es > 0**: la ausencia de la clave significa
  «nadie lo escaneó» y un `0` explícito significa «lo busqué y no está» — `salioSinEscanear` vive
  de esa diferencia.
- Los `bc_` escaneados entran (su `qty` ES la cuenta de escaneos); los `man_` tipeados ⛔ no.
- `verif` se **omite entero** si queda vacío, igual que `disparador` y `eventoId`: el cajón diffea
  por JSON y un `{}` le cambiaría la huella a toda solicitud armada con el buscador.
- 🔴 **El CONSUMO ⛔ no salta a `preparada`**: ahí `pendiente` ⛔ no significa «falta prepararlo» sino
  «falta que alguien lo apruebe». Escanear la mercadería ⛔ no es aprobar el gasto.

### 🔴 El segundo defecto, que sólo se vio al arreglar el primero: pedía el DOBLE

`expandirProductos` deja todas las variantes del producto en `qty: 1` **sin tildar** —es el default
de la casilla, ⛔ no una unidad pedida— y el escaneo le sumaba encima: **un escaneo dejaba `qty: 2`**.
Era fiel al legacy y se replicaba a propósito para el A/B del iframe, que ya no corre. Con el tilde
puesto encima, ese quirk dejaba el renglón en **`1/2`: sin tilde justo en el camino que existe para
tildarlo**. Ahora el primer escaneo de una variante sin tildar arranca en 1, y si ya estaba tildada
con una cantidad a mano el escaneo **se le suma**.

### Lo que la pantalla dice ahora

El escaneo pasó a tener una consecuencia que antes no tenía (habilita la venta de GN por esos
ítems), así que se dice **antes** de procesar: el `InfoPopover` lo explica, y arriba del botón
aparece **«N de M u. se escanearon: ésas salen marcadas como preparadas»** para que el caso mixto
(parte escáner, parte buscador) se lea en el borrador y ⛔ no se descubra adentro de la solicitud.
La cuenta sale de `escaneadasDraft`, **el mismo núcleo que escribe `verif`**: dos cuentas serían dos
verdades.

### De yapa: la palabra cruda «aprobada»

`estadoFoto` (`lib/solicitudes/overview.ts`) ⛔ no tenía `case 'aprobada'` y caía al `default`, que
imprime el estado crudo. Como desde la convergencia **toda** solicitud de fotos nace con `tipo`
puesto, nace `aprobada` ⇒ `/solicitudes` e Inicio venían mostrando la palabra **«aprobada»** en
minúscula, sin rótulo ni señal de GN. Fotos ⛔ no necesita aprobación: para ella eso es **Pendiente**.

### El backfill, y la que ⛔ NO se tocó

`scripts/backfill-verif-sesion.mjs` marca los ítems de una solicitud ya separada (lee y escribe por
el API de producción, **dry-run por defecto**, y vuelve a leer para contar). Corrido el 21-sep sobre
la del 18/9: **140/140 con tilde, estado `preparada`**, verificado releyendo.

🔴 **La sesión «SESION DE FOTOS ESTUDIO 21.09» ⛔ no se tocó, y el motivo es la regla del script**:
entre que se midió y se aplicó pasó a `cargada` con 8 de 12 escaneados —alguien la estaba
trabajando— y **con la venta de GN creada `verif` ya ⛔ no es una anotación**: es lo que esa venta
descontó y lo que la devolución espera de vuelta. El script saltea todo lo que ya salió.

⚠️ **Lo que ⛔ no se pudo cerrar**: los 140 ítems tienen `qty: 1` y **63 tienen un origen que la
asignación automática ⛔ no explica con ninguna prioridad** (`deposito` con `stockDep: 0`), o sea
`origenManual`, que sólo pone el escáner. Pero con el quirk vivo ese escaneo tendría que haber
dejado `qty: 2`. Las dos cosas ⛔ no cierran, y el bundle deployado se leyó para descartar que
producción tuviera otro código. ⇒ **falta preguntarle a Lorena si los productos le aparecieron en
la caja «Nuevos escaneados (aún no en GN)»**, que es el único camino que explicaría el `qty: 1`.
⛔ No cambia el arreglo: con `escaneado` contando escaneos, cualquiera de los dos caminos tilda.

## «Son todos de local» — el chip podía marcar contra el stock que el sistema mismo tiene (21-sep-2026)

Segundo reporte de Administración, el mismo día y sobre la misma solicitud:

> *«la lista de solicitud de sesion "INGRESOS 18 SEPT" son todos lo local · y los separo en deposito
> y local · y es todo de local»*

**Medido**: de los 140 ítems, **63 quedaron con `origen: 'deposito'` y `stockDep: 0`** — marcados
contra lo que el sistema mismo sabe. Y se ve el momento: por el orden de armado, **los primeros 74
salieron casi todos en Depósito y los últimos 66 todos en Local**; a mitad de camino cambió el chip.

### Por qué arrancaba en Depósito

El chip «Sacás de:» nace en `prioridad`, que sale de la config de **Reposición** (`leerPrioridadRetiro`,
otro repo). **La de Zattia dice `prioridadRetiro: 'deposito'`** (leído el 21-sep, 200) — para una
marca cuyo stock vive en el Local.

### 🔴 Lo que costaba, y ⛔ no era cosmético

La venta de GN se crea **una por origen** (`construirPedidosVenta` → `origenesVendibles`), así que
crear la venta habría descontado **63 unidades de una sucursal que tiene 0**. Es la misma forma del
agujero que dejó los tres negativos de depósito de Zattia por fallas.

### La regla, y dónde vive

📊 El número que decidió el diseño:

| | el stock la ubica de **un solo lado** | en los **dos** (ahí hay que elegir) | marcadas **contra** el stock |
|---|---|---|---|
| Zattia | **340 de 410** | 70 | **63**, todas de esta sesión |
| BDI | 19 de 114 | **95** | 0 |

⇒ **el stock gana cuando ubica la prenda de un solo lado; el chip decide sólo cuando el sistema ⛔ no
puede saberlo** (alcanza en los dos, o en ninguno). En Zattia el chip deja de poder equivocarse en
340 de 410; en BDI, donde 95 de 114 tienen stock en los dos lados, sigue siendo la pregunta real.

🔑 **La regla estaba escrita DOS veces** —`procesarDraft` y `itemDeVariante`, con el mismo agujero en
las dos— y ahora vive una sola en `core.ts`: `ubicaSola()` contesta «¿hay una respuesta que no la
tenga que poner una persona?» y `origenDe()` la usa. ⚠️ **Es una divergencia deliberada del legacy**,
que aplicaba `origenManual` siempre.

🔑 **Y el feedback del escaneo canta DÓNDE CAE, ⛔ no qué chip estaba puesto.** Si cantara el chip, la
pantalla afirmaría una cosa y la solicitud guardaría otra — que es exactamente lo que nadie vio pasar
63 veces.

### El botón que ⛔ no existía

Una vez creada la solicitud, el depósito/local de un ítem **⛔ no se podía cambiar en ninguna
pantalla**: una lista mal repartida sólo se arreglaba borrándola y rehaciéndola. Con 140 prendas eso
es «no se puede», y por eso la primera vez lo corregí yo en la base.

Ahora, cuando hay algo que acomodar, el detalle lo dice —*«63 prendas están marcadas de un lado y el
sistema las tiene del otro»*— con un botón **«Acomodar por stock»** (`acomodarPorStock`). Mueve sólo
lo inequívoco, ⛔ no toca los `bc_`/`man_` (no existen en GN, no tienen stock que mirar), deja rastro
en `cambios`, y **⛔ no pregunta motivo a propósito**: el motivo lo pone el sistema, no una persona.

⛔ **Con la venta de GN creada ⛔ NO acomoda, y el guard vive en el núcleo**, ⛔ no en el botón: esa
venta ya descontó de esa sucursal, así que mover el origen después ⛔ no mueve nada en Gestión Nube —
sólo deja la pantalla diciendo una cosa y GN otra, y la devolución esperaría del lado equivocado.

### Los tres textos que pasaron a mentir, y se corrigieron

- El banner decía **«Depósito primero (si no hay stock, se retira de Local)»** ⇒ ahora *«Depósito
  primero, **cuando la prenda está en los dos lados** · si el sistema la tiene de un solo lado, se
  retira de ahí»*.
- El popover del borrador decía *«Lo escaneado respeta la ubicación que elijas»* — hoy es falso.
- El chip decía **«Sacás de:»** ⇒ *«Si está en los dos, sacás de:»*.

### Verificado

**7 mutantes, 7 muertos** — y el que **sobrevivió primero** fue `contraElStock` ignorando el origen:
mi test contaba 2 y 2, porque ⛔ no tenía una prenda **bien** ubicada. Se agregó ese caso.
✅ La solicitud del 18/9 quedó **Local 140 · Depósito 0 · contra el stock 0**, releyendo.
