# JulIA — ficha (en el código, `arebot`)

🔑 El equipo la ve como **JulIA** (Bruno, 30-dic: un nombre de persona que termine en «ia»). Nació como Arebot y así quedaron los archivos,
las clases y `veArebot`: ⛔ se renombran por prolijidad.

⛔ Es una sección: es el botón con la cara de JulIA, arriba del «!» de reportar, en todas las pantallas. El equipo pregunta
cómo se hace algo y contesta la IA **sólo con los manuales publicados** (Bruno, 28 al 30-dic-2026).

## Dónde vive

`components/preguntas/` (`BotonPreguntas.tsx` el panel · `Arebot.tsx` el dibujo) · `lib/preguntas/` (`core.core.js` la regla,
pura · `cliente.ts`) · `api/_preguntas.js` por `datos.js?recurso=preguntas` · tabla `bot_preguntas` en la base de BDI
(`sql/migrate-bot-preguntas.sql`) · se monta en `app/[[...seccion]]/page.tsx` (Caja, Areben Gestión, Reposición y el resto) ·
tests `arebot-core`, `arebot-handler` y `arebot-boton`.

🔑 **Se prende con la clave**: el botón sale sólo si `ANTHROPIC_API_KEY` está en Vercel (`vista=estado`), y Vercel la toma recién en el
deploy siguiente. Sacarla y volver a deployar lo apaga. Si aun así falta algo, contesta «Todavía no disponible.» (a un admin le dice cuál falta).

## Lo que decidió Bruno (no volver a preguntar)

- El botón va en todas las pantallas y **lo ve todo el personal** (30-dic; antes, sólo el local de Zattia) ⇒ `veArebot`, la misma para la
  pantalla y el servidor: quien tiene función y ve Manuales. Logística entra sin función ⇒ ⛔ lo ve.
- Lo que no sabe queda en una lista **para Bruno**, sin aviso por cada pregunta, y «que respuestas incorrectas o respuestas no deseadas se vayan mejorando».
- IA barata: Haiku 5.5. Una veinte veces más cara «no vale la pena».
- Un personaje con nombre y diseño propio, «media mujer»; la pregunta es «¿Fue útil?».

## Reglas que el código no dice

- 🔴 **Haiku 5.5 cobra 5 veces más por el pedido entero si la entrada pasa los 100.000 tokens.** Con 12 manuales son ~26.000. Pasado
  `MAX_CARACTERES_MANUALES` viajan sólo los del tema, elegidos por palabras. ⛔ Subir ese número sin volver a medir.
- 🔴 **El tope corta en el servidor**, y la fila nace con un costo estimado de más: lo que se corta en el medio cuenta de más, ⛔ de menos.
- 🔑 **Cómo aprende**: ⛔ se entrena nada. La respuesta que un admin guarda en «Para revisar» viaja con los manuales en cada pregunta
  y le gana a un manual si se contradicen. Si una corrección vieja hizo contestar mal, corregir esa respuesta **apaga la vieja**.
- 🔑 «Contestada» sin ningún manual ni corrección citados se muestra como «No está en los manuales»: es el freno a una regla inventada.
- 🔑 El esquema lleva todos los títulos aunque viajen menos manuales: la API lo compila, y uno distinto por pregunta tarda de más.
- 🔑 En la Caja un escaneo con el panel abierto cae en la pregunta: `useLector` lo reconoce, ⛔ se manda y el foco vuelve al buscador.
- ⚠️ Lo que se escribe viaja a la IA y queda en la tabla con el nombre de quien preguntó. ⛔ Se registra en el log de Vercel.

## Lo que ya se rompió acá

- **30-dic, en la prueba con Haiku:** tenía la respuesta corregida y contestó «no está en los manuales». Los tests daban verde: sólo se
  ve preguntándole al modelo. ⇒ **las instrucciones se tocan y se vuelven a probar con preguntas reales**, también con correcciones.
- **30-dic:** dijo que se puede cambiar sin ticket porque el buscador permite buscar por nombre. Que el sistema deje ⛔ es permiso: está en las instrucciones.

## Pendiente

- ▶️ Contesta de más algunas veces, y «se venció la gift card» a veces la da por no definida.
- ▶️ Las palabras nuevas de la pantalla, para confirmar con Darío.

## Cómo se prueba

`npx vitest run tests/arebot-*`. La API de verdad ⛔ la ejerce ningún test: después de poner la clave, preguntar una que esté en los
manuales, una que no, y mirar el gasto en «Para revisar».
