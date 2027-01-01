# JulIA en Telegram — ficha

El grupo de trabajo «Areben Trabajo», en Telegram: el equipo pregunta en el tema que corresponde, contesta JulIA con los manuales y lo que
⛔ sabe queda como pregunta con responsable, estado y aviso. Reemplaza las consultas internas por WhatsApp (Bruno, 31-dic-2026: «no es
colaborativo, no tenemos automatizaciones»). ⛔ Es una sección del monitor: ⛔ tiene pantalla.

## Dónde vive

`api/_julia-telegram.js` por `datos.js?recurso=julia-telegram` (Telegram y el cron de `vercel.json`) · `lib/julia-telegram/core.core.js` (la regla,
pura) · tablas `julia_*` en la base de BDI (`sql/migrate-julia-telegram.sql` y `migrate-julia-sistemas.sql`) · `scripts/julia-telegram.mjs` (conectar, estado, desconectar) ·
tests `julia-telegram-core` y `julia-telegram-handler`. 🔑 **La IA, el tope de US$ 10 y lo que aprende son los de `api/_preguntas.js`**: es una sola
JulIA ⇒ leer también `arebot.md`. Maqueta: https://claude.ai/artifact/PmftXc26gn3rArtXbQYP88

## Lo que decidió Bruno (31-dic, no volver a preguntar)

- Un bot solo para el monitor y Telegram, con la misma lógica.
- Responsable: Lorena puede empezar a responder; hasta ahora respondía él en todos.
- **Lo que contesta Lorena espera su OK** para que JulIA lo aprenda («inicialmente, luego vamos viendo»).
- Horario hábil de 9 a 19 h. Lunes a sábado es supuesto de la sesión.
- ⛔ «Tomar / la tomó». Las palabras salen de JulIA, la Agenda y `AREBEN-COMUN.md`.
- **Un tema por LUGAR, ⛔ por asunto** (1-ene-2027: en el local hay una persona por turno): Local Zattia, Local BDI y Depósito, responde Lorena; Marketing y
  Producción, Bruno. Los dos turnos comparten tema. Empieza Local Zattia, una semana.
- **En Sistemas responde el responsable de cada sistema** (Ger, Bruno o Darío): quien pregunta elige cuál con un botón; la lista se carga con `/sistemas`.
- Sistemas: lo del monitor va a «Reportar un problema»; Ingresos y Logística (Ger), a Tablero. ⛔ Hecho todavía: hoy queda como pregunta.

## Reglas que el código no dice

- 🔑 **Se prende con dos variables** en Vercel, `TELEGRAM_BOT_TOKEN` y `TELEGRAM_SECRETO`. Sin ellas la puerta contesta 503 y el cron, nada.
- 🔑 El que revisa es UNO (índice único). El primero entra con el enlace que muestra `conectar`; a los demás les da acceso él, con un botón.
- 🔑 Un tema se carga escribiendo `/tema` adentro: sólo el que revisa.
- 🔴 JulIA tiene que ser **administradora del grupo** (o tener apagado el modo privacidad): si ⛔, Telegram le muestra sólo los comandos.
- 🔴 Telegram ⛔ deja escribirle en privado a quien nunca le habló. A esa persona el aviso le sale en el tema, nombrada.
- ⚠️ Los feriados cuentan como hábiles.
- ⚠️ Sólo `falta_regla` y «Respuesta incorrecta» pasan por «Para revisar»: un dato suelto (cuánto stock hay) ⛔ es una regla.

## Pendiente

- Confirmar con Darío: las palabras (Respondida · Marcar urgente · Sistemas · Areben Trabajo) y si Agenda › Incidencias se une o queda aparte.
- Después: Sistemas a «Reportar un problema» y Tablero · leer fotos · mirar la venta · resumen diario.
