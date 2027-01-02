# JulIA en Telegram — ficha

El grupo de trabajo «Areben Trabajo», en Telegram: el equipo pregunta en el tema que corresponde, contesta JulIA con los manuales y lo que
⛔ sabe queda como pregunta con responsable, estado y aviso. Reemplaza las consultas internas por WhatsApp (Bruno, 31-dic-2026: «no es
colaborativo, no tenemos automatizaciones»). ⛔ Es una sección del monitor: ⛔ tiene pantalla.

## Dónde vive

`api/_julia-telegram.js` por `datos.js?recurso=julia-telegram` (Telegram y el cron de `vercel.json`) · `lib/julia-telegram/core.core.js` (la regla,
pura) · tablas `julia_*` en la base de BDI (`sql/migrate-julia-telegram.sql` `migrate-julia-sistemas.sql` y `migrate-julia-central.sql`) · `scripts/julia-telegram.mjs` (conectar, estado, desconectar) ·
tests `julia-telegram-core` y `julia-telegram-handler`. 🔑 **La IA, el tope de US$ 10 y lo que aprende son los de `api/_preguntas.js`**: es una sola
JulIA ⇒ leer también `arebot.md`. Maqueta: https://claude.ai/artifact/PmftXc26gn3rArtXbQYP88

## Lo que decidió Bruno (31-dic, no volver a preguntar)

- Un bot solo para el monitor y Telegram, con la misma lógica.
- **Lo que contesta otro espera su OK** para que JulIA lo aprenda («inicialmente, luego vamos viendo»).
- Horario hábil de 9 a 19 h. Lunes a sábado es supuesto de la sesión.
- ⛔ «Tomar / la tomó». Las palabras salen de JulIA, la Agenda y `AREBEN-COMUN.md`.
- **Un grupo por lugar, ⛔ por asunto** (1-ene-2027): Local Zattia, Local BDI, Depósito, Marketing y Producción; cada uno ve sólo lo suyo y los dos turnos
  comparten grupo. **«Areben Trabajo» es de los responsables**, con un tema por lugar: recibe lo que JulIA ⛔ sabe y se responde desde ahí.
- Locales y Depósito: Darío y Bruno. Marketing y Producción: Bruno. ⛔ Lorena: pregunta desde Depósito, como una más. Los responsables cambian: `/tema`.
- **En Sistemas responde el responsable de cada sistema** (Ger, Bruno o Darío): quien pregunta elige cuál con un botón; la lista se carga con `/sistemas`.
- Sistemas: lo del monitor va a «Reportar un problema»; Ingresos y Logística (Ger), a Tablero. ⛔ Hecho todavía: hoy queda como pregunta.

## Reglas que el código no dice

- 🔑 **Se prende con dos variables** en Vercel, `TELEGRAM_BOT_TOKEN` y `TELEGRAM_SECRETO`. Sin ellas la puerta contesta 503 y el cron, nada.
- 🔑 El que revisa es UNO (índice único). El primero entra con el enlace que muestra `conectar`; a los demás les da acceso él, con un botón.
- 🔑 `/tema`, sólo el que revisa: **adentro de un tema** es Areben Trabajo (`julia_central`) y elige el responsable; **en un grupo sin temas** es el de un
  lugar (`julia_temas`). Sin grupo propio, el lugar pregunta en el mismo tema donde se responde.
- 🔴 En Areben Trabajo se responde SÓLO con «Responder»: lo que se hablan entre ellos ⛔ le puede llegar al lugar.
- 🔴 Si la respuesta ⛔ le llegó a quien preguntó, la pregunta vuelve a «Sin respuesta» y se avisa.
- 🔑 Lo preguntado en privado vuelve al privado, ⛔ al grupo.
- 🔑 La foto viaja con la pregunta y con la respuesta (`copyMessage`), igual que lo que el lugar agrega contestando su pregunta. De un álbum, sólo la que trae el texto.
- 🔴 En el grupo de un lugar sólo un saludo o un «ok» quedan sin contestar (`queEs`): un problema sin «?» («no me da la caja») es una pregunta, y lo que ⛔ se
  reconoce se pregunta: «¿Es una pregunta?» → «Sí». En Areben Trabajo, donde hablan entre ellos, sigue la regla estricta (`esPregunta`).
- ⏸️ Avisos al celular de cada empleada: en pausa (Bruno, 1-ene-2027). En el grupo del local está la cuenta del local.
- 🔴 JulIA tiene que ser **administradora del grupo** (o tener apagado el modo privacidad): si ⛔, Telegram le muestra sólo los comandos.
- 🔴 Telegram ⛔ deja escribirle en privado a quien nunca le habló. A esa persona el aviso le sale en el tema, nombrada.
- ⚠️ Los feriados cuentan como hábiles.
- ⚠️ Sólo `falta_regla` y «Respuesta incorrecta» pasan por «Para revisar»: un dato suelto (cuánto stock hay) ⛔ es una regla.

## Pendiente

- Confirmar con Darío: las palabras (Respondida · Marcar urgente · Sistemas · Areben Trabajo) y si Agenda › Incidencias se une o queda aparte.
- Después: Sistemas a «Reportar un problema» y Tablero · leer fotos · mirar la venta · resumen diario.
