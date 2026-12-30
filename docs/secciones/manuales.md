# Manuales — ficha de sección

Sección `manuales`, área `sistema`. **Cómo se hace cada cosa**: el procedimiento de trabajo, no el
paso a paso de la pantalla. Reemplazó que el procedimiento viviera en la cabeza del que lo hace.
Está en `KEYS_PARA_TODOS`: **la ve todo el equipo**; lo que se tilda es el sub `manuales.editar`.

⚠️ No confundir con la **Agenda** —«esto va hoy»— ni con **Novedades** —«esto cambió, leelo una
vez»—. Un manual no vence y no avisa: se busca cuando hace falta.

## Dónde vive

`components/manuales/` (`Manuales.tsx` la lista y la lectura · `EditorManual.tsx` el alta ·
`BotonImagen.tsx` la subida) ·
`lib/manuales/` · handler **`api/_sistema.js`, compartido con Novedades**, por
`datos.js?recurso=sistema` · tabla `manuales` **en la base de BDI** (un manual no tiene marca) ·
`sql/migrate-manuales.sql` + `scripts/apply-manuales.mjs` · CLI de carga `scripts/manual.mjs` ·
tests `tests/manuales.test.ts` y `tests/markdown.test.ts`.

## ⛔ Lo que comparte con otras secciones

- 🔴 **`lib/markdown/core.ts` + `components/ui/Markdown.tsx` NO son de Manuales.** Los usan también
  Novedades (cuerpo y cartel), la Agenda —el detalle de un pendiente y **los pasos de la promo
  bancaria, que se leen con el cliente delante**— y la Guía. ⇒ **un cambio en el parser se camina en
  cinco pantallas, no en una.**
- **`api/_sistema.js` es de Novedades y de Manuales.** El GET trae las dos cosas de una: por eso el
  botón «Cómo se usa» de cualquier pantalla **no dispara ningún fetch para saber si existe**.
- **`agenda_items.manual_id` cuelga de esta tabla** — es lo que hace que la rutina avise y el manual
  explique, y desde el 23-ago-2026 **se lee en los dos sentidos**. Ver «Lo que ya se rompió».
- 🔴 **`api/blob-upload.js` es de cinco pantallas**, y una de sus ramas **no tiene sesión** (la
  creadora de un canje). Manuales entra por el camino del body —una data URL que sube la función—,
  que es el más chico de los dos: lo único que se le tocó es una palabra en `PREFIJOS`, para que las
  capturas caigan en `manuales/` y no mezcladas con las miniaturas de Fundas. ⛔ **Antes de tocar ese
  archivo, `docs/secciones/ingresos.md`.**

## 🔴 Un cambio en cómo se trabaja actualiza su manual

Bruno, 30-dic-2026: «es importante que cada cambio que haya se actualice el manual». Arebot contesta **sólo** con los manuales
publicados: uno viejo le hace decir algo falso al equipo, con toda seguridad.

1. Antes de publicar un cambio que el equipo ve: `node scripts/manual.mjs --listar` y buscar los que nombran ese botón, esa pantalla o ese paso.
2. El texto corregido va **junto con el cambio**: se le muestra a Bruno y, con su OK, se carga con `--editar` (conserva `publicado`)
   apenas el cambio está en producción. ⛔ Antes: diría algo que todavía no pasa.
3. Si ningún manual lo cubre y es algo que se hace todos los días, se propone uno nuevo.
4. En el PR va una línea: qué manual se actualizó, o «ningún manual lo nombra».

## Reglas que el código no dice

- 🔑 **El mismo manual se lee en TRES lugares**, y lo que se le agregue al cuerpo aparece en los
  tres: la página `/manuales`, el modal «📘 Manual de uso» del encabezado de cada pantalla
  (`components/layout/AyudaDeSeccion.tsx`) y el «📘 Cómo se hace» del renglón de un pendiente
  (`components/agenda/PendientesHoy.tsx`). Los dos últimos son **modales**: lo que ahí adentro no
  entra en una pantalla, no entra.
- 🔑 **`seccion` es opcional y ahí está todo el diseño.** Con la sección como clave habría que
  inventar keys falsas para «cómo se cierra la caja», y esas keys después ensucian el nav. El
  **índice único parcial** garantiza un manual por pantalla, y el handler traduce su violación a un
  409 legible («Esa pantalla ya tiene un manual»).
- ⚠️ **La `seccion` NO se valida contra las keys reales en el handler**: `api/_sistema.js` es JS
  plano y no puede importar `lib/nav.ts`. Sólo se corta a 60. La red real son el `<Select>` del
  editor y `tests/manuales.test.ts`.
- 🔑 **El índice viaja sin cuerpo, el cuerpo se pide al abrir.** Un manual largo en el GET del shell
  lo pagaría cada sesión, lo abra o no.
- 🔑 **Un manual sin publicar sólo lo ve quien edita** (GET y listado). Un botón que promete ayuda y
  abre un cartel vacío es peor que no tener botón.
- 🔑 **El ancla de cada título la calcula el PARSER, no la pantalla** (23-ago-2026). Es la única
  forma de que dos títulos iguales no compartan ancla: el que ve el documento entero es el parser.
  Sin eso, el índice de un manual con dos «Cómo se hace» manda siempre al primero y en silencio.
- 🔴 **Los `id` de los títulos llevan un prefijo de `useId()`**, y no es cosmético: en `/manuales`
  conviven el manual abierto y la vista previa del editor, los dos con los mismos títulos ⇒ dos `id`
  iguales y `getElementById` devuelve el que encuentra primero.
- 🔑 **La URL es la única fuente de cuál manual está abierto** (`?manual=<id>`, `useFiltroUrl`).
  Abrirlo es escribir su id ahí; no hay un segundo camino. Por eso llegar por un link y hacer clic
  en la lista son exactamente lo mismo. El `id` es opaco (`m<epoch>_<rand>`) ⇒ **el link se copia
  con el botón**, no se escribe.
- 🔴 **El salto del índice va SIN `behavior: 'smooth'`, y está medido.** Adentro de
  `.mo-modal-body` el scroll suave no mueve nada —el `scrollTop` se queda en 0—, mientras que el
  salto directo lleva el mismo contenedor a 4.497. En la página el suave andaba: por eso el defecto
  sólo aparecía en dos de los tres lugares donde se lee un manual, y ningún test lo toca.
- 🔑 **Los bloques nuevos se pintan con el KIT, no con markup** (23-ago-2026): la tabla con
  `TableWrap/Th/Td` y el recuadro con `Notice`. Por eso «entender tablas» no agrandó la superficie
  de ataque —sigue sin salir un string de HTML del parser—: agrandó el vocabulario.
- 🔑 **Tres reglas de tolerancia, y las tres son la misma**: lo que no matchea se ve tal cual.
  ⇒ una tabla **sin la fila de guiones no es una tabla**, es un párrafo con pipes (y la fila tiene
  que ser guiones de verdad: sin mirar la forma de cada celda, cualquier renglón con un guion
  convertiría al de arriba en encabezado) · un `>` que **no** abre con `[!REGLA]`, `[!OJO]` o
  `[!NUNCA]` se ve con el `>` adelante, porque las citas comunes acá no existen · y **un renglón
  sangrado no abre una lista**.
- 🔴 **La sangría de un sub-renglón son 4 espacios o un tab, NO 2.** El patrón de primer nivel
  acepta hasta 3, así que en los manuales ya escritos un ítem con 2 adelante **ya es de primer
  nivel**: pedir 4 no le cambia la forma a nada de lo cargado.
- ⚠️ **Los botones de tabla y recuadro NO son toggle**, a diferencia de los demás de la barra: una
  tabla no se desarma sacándole un prefijo, y un botón que a veces borra tres renglones no se
  aprieta tranquilo.
- 🔑 **La flecha con la Agenda se lee en los dos sentidos** (23-ago-2026). La rutina apunta al
  manual (`agenda_items.manual_id`) y el manual, al pie, dice qué rutinas se hacen con él. Es una
  segunda query y **sólo la pide la sección** (`?rutinas=1`): en los dos modales donde también se
  lee un manual no aporta —en el «Cómo se hace» de un pendiente sería el pendiente hablando de sí
  mismo— y sería una query por apertura.
- ⛔ **Esa lista NO se filtra por destino ni por marca**, a diferencia del GET de la Agenda. Allá la
  pregunta es «¿qué me toca?» y lo ajeno es ruido; acá es «¿para qué sirve este texto?», que no le
  pide nada a nadie. Y filtrar haría **mentir al cartel de borrado justo para el admin**: desde la
  tanda 1 un destino con nombre y apellido no le llega, así que contaría de menos.
- ⚠️ **Sólo las rutinas ACTIVAS.** Una apagada no le toca a nadie: nombrarla haría que el manual
  prometiera un trabajo que no está pasando.
- 🔑 **La imagen es un BLOQUE, sola en su renglón** (`![qué se ve](url)`). Un `![…](…)` en medio de
  un párrafo es un `!` y un link — se sigue viendo y se sigue pudiendo abrir, que es la regla de oro.
  El `src` pasa por el mismo `hrefSeguro` que los links: `javascript:`, `data:` y `//otro-dominio`
  **no dibujan nada y no desaparecen**, se ven escritos.
- 🔴 **La URL del Blob es PÚBLICA**: la ve cualquiera que la tenga, sin sesión del monitor. Una
  captura de producción lleva nombre, dirección y teléfono de clientas reales ⇒ el editor lo avisa
  **arriba del campo y no en el `hint`**, porque el único momento en que ese aviso sirve es antes de
  elegir el archivo. Es el mismo motivo por el que la **Guía** (`components/ui/Guia.tsx`) se sigue
  parando sobre el botón de verdad en vez de mostrar una foto.
- ⚠️ **Borrar el renglón del texto NO borra el archivo del Blob.** Queda huérfano, y es la decisión
  correcta: la alternativa es que sacar una foto de un manual la borre de otro que la use.
- 🔑 **La imagen se achica con `achicarAArchivo` y no con `imgAThumb`**: la segunda dibuja sobre un
  canvas sin fondo, así que **un PNG con transparencia sale con el fondo NEGRO** al pasar a JPEG — y
  la captura de una pantalla es exactamente ese caso. El techo del body son 1,5 MB (`api/_blob.js`);
  a 1.500 px y calidad 0,82 una captura pesa bastante menos, y si se pasa el servidor contesta 413
  con un mensaje que se lee.
- 🔴 **El botón «Imagen» NO se lleva puesto lo que estuviera marcado**, al revés que los de tabla y
  recuadro: la selección se colapsa al final. Lo marcado no tiene nada que ver con la imagen —es la
  palabra que quedó de antes— y borrarla sería borrar texto **después de una subida que tardó**, o
  sea justo cuando nadie mira el textarea.
- ⚠️ **Con un manual abierto las dos listas se esconden.** El manual se dibuja arriba de ellas, así
  que dejarlas obligaba a scrollear la lista entera para volver.

## Lo que ya se rompió acá

- 🔴 **Crear `api/manuales.js` «por prolijidad» frena TODOS los deploys sin error visible**: Hobby
  admite 12 funciones. Vercel sigue sirviendo la versión anterior y no avisa.
- 🔴 **`scripts/manual.mjs` DESPUBLICA en silencio.** Correrlo de nuevo sobre un manual publicado lo
  deja en borrador, porque el upsert escribe `publicado: !!m.publicado`. Para eso está `--editar`,
  que lee la fila antes y conserva `publicado` y `orden`. ⚠️ Ese script escribe en **producción**.
- 🔴 **La barra reponía la selección con un `requestAnimationFrame` y NO funcionaba** (23-ago-2026,
  caminando el editor en prod, y venía así desde que la barra nació en Novedades): el foco se quedaba
  en el botón y `selectionStart` en 0 ⇒ **cada bloque se insertaba arriba de todo**, encima de lo que
  ya había. El rAF puede correr antes de que React pinte el valor nuevo, y `setSelectionRange` sobre
  el valor viejo se recorta. Va en `useLayoutEffect`, que corre después del commit por definición.
- 🔴 **`agenda_items.manual_id` es `text` pelado, sin `references`**: borrar un manual deja las
  rutinas apuntando a la nada. No falla —el botón «Cómo se hace» simplemente no se dibuja— y **el
  cartel de borrado lo callaba**. 🏁 Desde el 23-ago-2026 el cartel las nombra, porque el conteo
  viaja con el manual. ⛔ El `references` sigue sin estar: ponerlo ahora obligaría a decidir qué pasa
  con las rutinas al borrar (¿se van con él?), y la respuesta correcta es que **no se vayan**.

## Pendiente

- 🔴 **HOY NINGUNA RUTINA APUNTA A NINGÚN MANUAL** (medido en producción el 23-ago-2026, mirando la
  pestaña «Cargar» de la Agenda en las dos marcas: cero renglones «· con manual»). O sea que la
  flecha está construida **de los dos lados y vacía de los dos lados**: el selector «Cómo se hace»
  del alta de un pendiente existe desde que existe la Agenda y no se usó nunca, y por eso el pie
  nuevo del manual no se le dibuja a nadie todavía. ⇒ **Lo que falta no es código: es que el manual
  de Envíos quede enganchado a la rutina de Envíos.** Hasta que eso pase, ni el pie ni el conteo del
  cartel de borrado se pueden caminar.
- ▶️ **Un índice para `agenda_items.manual_id`**, que hoy no existe:
  `create index if not exists idx_agenda_items_manual on agenda_items (manual_id) where manual_id is not null;`
  Con las decenas de filas de hoy no cambia nada — entra cuando se toque el `.sql` por otra razón.
- ▶️ **Mirar cuánto pesa la carpeta `manuales/` del Blob** (`vercel blob list`) cuando empiece a
  haber capturas: nada las borra, ni siquiera sacarlas del texto.
- ⚠️ **La barra ofrece UN recuadro (`[!OJO]`) y los tres se escriben cambiando la palabra.** Está
  dicho en el `hint` del campo; si resulta que nadie encuentra los otros dos, son tres botones.

## Cómo se prueba

`npx vitest run tests/manuales.test.ts` y `npx vitest run tests/markdown.test.ts`.

Lo que el test **no** ejerce y hay que caminar a mano:

- 🔴 **El salto del índice ADENTRO de un modal**, que es el que se rompe callado —y ya se rompió
  una vez, ver arriba—: en la página scrollea el documento y en el modal tiene que scrollear el
  modal. Abrir el mismo manual por «Cómo se usa» desde su pantalla y saltar a un título del final.
- **El link**: copiarlo con el botón y **pegarlo en otra pestaña**. Y un id que ya no existe, que
  tiene que avisar y dejar la lista igual, no una pantalla vacía.
- **Un manual sin publicar con un perfil que no edita**: no tiene que aparecer ni en la lista ni
  detrás del botón del encabezado.
- **Una tabla ancha adentro del modal** de «Cómo se usa», que es donde el manual se lee en menos
  ancho: tiene que scrollear sola y no empujar el modal.
- 🔴 **La subida de una imagen entera**: elegir un archivo, ver que entra en su propio renglón, que
  la vista previa la dibuja, guardar, y **abrir el manual en otra pestaña** — que la URL del Blob
  siga sirviendo es lo único que dice que se subió de verdad. Ningún test toca el Blob.
- **Y el pie de rutinas**: abrir un manual que tenga una rutina apuntándole (Agenda → «Cómo se
  hace»), ver la lista al pie, y **apretar Borrar sin confirmar** para leer que el cartel las nombra.
