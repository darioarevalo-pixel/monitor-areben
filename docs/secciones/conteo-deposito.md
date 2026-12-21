# Conteo de depósito — ficha de sección

Sección `conteo-deposito`, área `deposito`. Conteo físico **producto por producto, a mano** (no por
escaneo): se busca el producto, se carga cuánto hay de cada variante y se termina. Port sin DOM del
legacy (`index.html:11549-12021`).

## Dónde vive

`components/conteo-deposito/` (`ConteoDeposito.tsx` 690 · `useConteoDeposito.ts`) ·
`lib/conteo-deposito/` (`core.ts` 273 — toda la lógica pura · `cliente.ts` · `tipos.ts`) ·
`api/_conteos-deposito.js` por `deposito.js?recurso=conteos` · tabla `conteos_deposito` ·
`tests/conteo-deposito-core.test.ts` + `tests/conteo-flujo.test.ts`.

## ⛔ Es la casa compartida de los CUATRO conteos

`lib/conteo-deposito/core.ts` no es sólo de esta sección: `HEADER_AJUSTE`, `ANCHOS_AJUSTE` y
`aoaAjuste` los importan también `components/conteo-local-bdi/` y `components/conteo-estandar/`
(Zattia y Stunned). La tabla `conteos_deposito` es **una sola** y las cuatro se separan por
`resumen.modo`; el endpoint también es uno, y por eso `puedeContar` mira `SECCIONES_CONTEO` entera.
⇒ **tocar `core.ts` toca cuatro pantallas, y las cuatro ajustan stock.**

## Conteos enviados (Darío 1-dic-2026)

«Quiero mandarle yo el trabajo que tienen que hacer»: un **admin** elige qué contar («Enviar a contar», arriba del conteo:
todos o algunos productos, con buscador) o lo envía desde **Alertas** (los «No encontrado» vivos de esa marca). Le aparece a
quien cuenta arriba de la lista como **Conteos pendientes**; «Contar» deja la lista con SOLO esos productos (en Zattia, por
nombre, ⛔ por estante). Tabla `conteo_pedidos` en la **base de BDI** con `store` (`sql/migrate-conteo-pedidos.sql`), por
`deposito.js?recurso=conteo-pedidos` (`api/_conteo-pedidos.js`, regla en `lib/conteo-pedidos/core.core.js`).
- 🔑 **Se da por hecho solo**: en cada lectura, si todos sus productos tienen un conteo de DEPÓSITO (`modo` vacío o
  `deposito`) guardado **después** de enviarlo. ⛔ guarda lo contado: eso sigue en `conteos_deposito`, como siempre.
- Enviar y Descartar: sólo admin. Ver: quien tiene alguna pantalla de conteo de esa marca (`puedeContar`).
- **Posición** (columna de la lista, Darío 1-dic): la del ERP (`api/_ubicaciones-erp.js`, que ahora abre también con
  `conteo-deposito`) de ese depósito (`lib/conteo-deposito/posicion.ts`). Un conteo enviado se ordena por posición. Si el ERP
  ⛔ contesta, la columna ⛔ aparece y el conteo sigue igual.
- Sin la tabla, la lista ⛔ se rompe: no aparece nada y enviar avisa que falta la migración.

## La foto de cada producto (reporte de Lorena #42386f50, 20-dic-2026)

En la lista, en «Por estante» y arriba del producto abierto; se toca y se abre en grande (`Lightbox`). Sale del catálogo de
Tienda Nube (`useTnImages`, sólo productos con foto) cruzado por nombre y SKU: `lib/conteo-deposito/fotos.ts`. Stunned se
busca primero en SU tienda (se cuenta en el depósito de Zattia). Sin foto ⛔ se dibuja nada (una caja vacía parecía rota, Bruno 20-dic). Si Tienda Nube ⛔ contesta,
el conteo sigue igual. Medido 20-dic: Zattia 173 de 225 productos con stock con foto; BDI 263 de 294.

## Reglas que el código no dice

- 🔴 **El monitor NO escribe stock en Gestión Nube.** Genera un Excel que alguien sube a
  «Importar y Ajustar». `HEADER_AJUSTE` es el header **exacto** de GN: no se toca.
- 🔑 **El ajuste es `nuevo = vivo + dif`, no `nuevo = contado`.** `dif` se congela al terminar el
  producto (contra el `snap` del sistema tomado al abrirlo), así que **las ventas que pasan durante
  el conteo no lo ensucian**. Es la razón de que exista `snap` y no se relea el stock al final.
  ⚠️ **Pero el `snap` NO es el stock del momento de abrir**: es el `esperado` del feed, o sea el
  de la última vez que se apretó «Cargar stock de GN» (el feed se cachea a nivel de módulo). Una
  venta entre esa carga y el conteo **se descuenta dos veces**. En el depósito central (estático)
  no pesa; en el **Local** sí. La regla operativa: cargar el stock con los pedidos armados y todo
  en su lugar, y que no se mueva nada hasta terminar.
- 🔴 **Candado de seguridad**: sólo ajusta la variante cuyo stock está confirmado **en vivo**
  (`inventory_id` no nulo en el feed y en la fila). Si no, va a `missing` = «revisar a mano». Sin
  eso, una variante del espejo desactualizado escribiría un stock inventado en GN.
- 🔴 **El Excel es de UNA marca.** Subirlo al GN de la otra da «Inventario no encontrado»: los IDs no
  existen ahí. El diálogo de confirmación lo dice con la marca en mayúsculas a propósito.
- ⚠️ **El conteo en curso vive en el `localStorage` de ESE dispositivo** (`monitor_conteodep_<marca>`,
  la misma clave que el legacy, para no perder lo cargado en el flip). **El que aplica tiene que
  estar en la misma compu o celular donde se contó.** 🔴 Y hay **dos dominios**, así que también
  tiene que ser el mismo — ver `project_monitor_dos_dominios_localstorage`.
- 🔑 **Terminar cuenta las variantes en blanco como 0**: «no lo conté» y «no hay» se resuelven igual
  al terminar, que es lo que pasa en el depósito. Volver sin terminar **no** congela nada.
- 🔑 **El historial guarda TODAS las variantes, no sólo las que difieren** (`registroConteo`): es lo
  que hace que un producto contado sin diferencia igual reciba fecha de último conteo. El Excel, en
  cambio, lleva sólo las diferencias.
- 🔑 **La firma sale de `perfil.name`, nunca del body.**
- 🔴 **Si falla el guardado del historial, el Excel ya se generó igual** (lo que ajusta stock es
  el archivo), pero **ya no se traga el error**: hasta el 1-oct-2026 un `catch {}` lo escondía y la
  pantalla decía «conteo guardado». Así se perdió el registro de Agustina del 30-sep (RSW+RTO+RCH,
  reconstruido a mano desde el Excel: registro id 34). Ahora el preview queda abierto con el error
  en rojo y «Reintentar guardar», que **no** vuelve a bajar el Excel (`excelHecho`).
- 🔴 **Freno al doble ajuste** (`separarYaAjustados`, sólo en esta pantalla, DESPUÉS de
  `calcularAjuste`): si el vivo de una variante ya es lo contado, el Excel ya se importó y sale del
  ajuste. Sin esto, lo terminado que quedó en el teléfono sumaba la diferencia dos veces.
  ⚠️ Una venta que deja el vivo justo en lo contado se confunde con «ya ajustado»: por eso se lista.

> 📌 **16-dic-2026 · los textos de pantalla ya no nombran GN ni el Excel** (reporte de Lorena): BDI, Zattia y Stunned ya
> están en Areben Gestión, así que el ajuste va ahí. «Cargar stock de GN» ahora es **«Actualizar stock»** y «Vivo GN»,
> **«Stock actual»**. Lo del Excel de arriba queda como respaldo y sólo se muestra si `filasExcel(preview)` trae filas.

## 🔑 Una línea que ya está en el ERP va al ERP, ⛔ al Excel (erp-stunned §8.4, Bruno 30-oct)

«Está en el ERP» = la línea tiene fila en **`erp_corte`** (motor sql/063) y el instante ya pasó (`lib/erp/corte.core.js`, la
MISMA tabla que el proyector; ⛔ `LECTURAS_STUNNED_ERP`). Stunned desde el 28-oct; **BDI 15/16-nov, Zattia 23-nov** (el día de su
`alinear --corte`). La línea sale del PRODUCTO (`productos.sku`, en el servidor). Vale para las **tres** pantallas: depósito,
estándar y el Local de BDI (fundas).
- El vivo (`api/_inventario-vivo.js` → `libroEnErp`, `api/_conteo-erp.js`) trae esas prendas con el **libro** en vez de GN
  (`fuente: 'erp'`, `linea`). 🔴 Lee `erp_corte` en CADA pedido, también de BDI antes de su corte: si la base ⛔ contesta, el vivo da
  503 ⇒ ⛔ se cuenta contra el GN viejo.
- Al guardar, sus diferencias son **un ajuste «Conteo» POR LÍNEA, aplicado en el acto** (`conteoAlErp`, regla en
  `lib/erp/conteo-erp.core.js`): lo contado = libro de ahora + `dif`, como el Excel. Salen del Excel (`filasExcel`); el preview
  las muestra igual. `ref` = `conteo:<id del preview>` ⇒ «Reintentar» ⛔ ajusta dos veces. El historial guarda `resumen.erp_ajustes`.
- Antes de confirmar, `AvisoErp` (`components/conteos/comunes.tsx`) marca las prendas que cambian **≥ `UMBRAL_AVISO_CONTEO` (2 u)**:
  el libro manda a Tienda Nube y un error se ve enseguida en la tienda (Bruno 30-oct). Cambiar el umbral = cambiar esa constante.
- En el Local de BDI, con parte ERP el guardado ES el ajuste: si falla ⛔ se limpia el conteo (sin parte ERP sigue como antes).
- El proyector del motor (`lib/fuentes/conteos.mjs`) ⛔ proyecta renglones de una línea contados después de su corte.

## Zattia: la vista «Por estante (SKU)» (30-sep-2026)

En Zattia la lista arranca en **«Por estante»** (`components/conteo-deposito/Estante.tsx`): el mismo
molde que el «Depósito del local» de abajo —categoría por prefijo de SKU, orden de SKU, tarjetas
con «Siguiente ↓»— con **una sola casilla** (lo contado). Reusa `ordenDeposito`/`skuDeProducto` de
`lib/conteo-estandar/core` (genéricos) y suma a `core.ts` `cargarContado`, `visiblesDeGrupo`,
`planTerminarGrupo` y `terminarVarios`. Solo se ven los productos con stock en sistema; el buscador
llega a los que están en 0. 🔑 «Terminar categoría» es **estricto** (Bruno, 30-sep: «la categoría se
inicia y se termina»): no cierra mientras quede un talle en blanco con stock en sistema
(`pendientesDeGrupo`), lo lista y lleva el foco al primero. Un blanco con sistema 0 no bloquea.
⚠️ Es distinto del Local, que termina solo lo cargado y pregunta por el resto. BDI no la tiene: sigue
la lista por nombre. El ajuste, el Excel y el historial son los de siempre.

## Conteo estándar del Local: la vista «Depósito del local»

El salón se **escanea** (vista lista/foco) y el depósito del local se **carga a mano** en
`components/conteo-estandar/DepositoLocal.tsx`: todos los talles en una lista, **ordenada por SKU**
porque así está ordenado el estante, y agrupada por el prefijo del SKU (`grupoSku`: `RBE-0010-34`
→ RBE, `STU-REM-0001-S` → STU-REM), que es la categoría. «Terminar categoría» (`planTerminarGrupo`)
termina **sólo los productos con algo cargado**; los que tienen stock en sistema y nada cargado
quedan sin terminar y se listan en el aviso — terminarlos solos los mandaría a 0 sin que nadie
los haya buscado.

**«🧥 Para colgar»** (`lib/conteo-estandar/reporte.ts` + `ReporteColgar.tsx`): regla de Bruno,
**uno exhibido por talle y color**. Sale del HISTORIAL del día (el `detalle` con exhibido y
depósito por variante), no del conteo en curso, así sobrevive a «Reiniciar». Las marcas «No va» /
«Colgado ✓» del día viven en el `localStorage` del dispositivo, por día y línea. **«No va» se
recuerda entre conteos**, por variante, en la tabla `conteo_no_va` (`sql/migrate-conteo-no-va.sql`,
se corre a mano en el SQL Editor) vía `api/_conteo-no-va.js` (`?recurso=no-va` de `api/deposito.js`).
Sin la tabla, cae al teléfono y la pantalla lo avisa. Desde el 26-sep el
`detalle` guarda también el `sku`; para los conteos anteriores lo busca en el stock actual.

## Lo que ya se rompió acá

Los tres están comentados en el lugar exacto donde muerden; acá van para saber **qué mirar antes de
tocar**, no para repetirlos.

- 🔴 **Exigir usuario NO es exigir permiso** — hasta el 13-ago-2026 cualquier cuenta válida (incluidos
  los puestos compartidos, cuya contraseña conoce medio equipo) leía o escribía conteos de la **otra**
  marca. → `api/_conteos-deposito.js:34`
- 🔴 **La firma salía del body**, así que un conteo se podía firmar con el nombre de otro.
  → `api/_conteos-deposito.js:43`
- 🔴 **`maxDuration` huérfano**: vivía en `_inventario-vivo.js`, y Vercel sólo lo lee del archivo de
  **ruta**. Al pasarse, Depósito ve un `SyntaxError` en vez de un mensaje. → `api/deposito.js:37`

- 🔴 **La lectura completa del stock vivo se cortaba a los 10 s** y el Local de Zattia (~2.200
  talles) volvía con la mitad desde el espejo: el candado apartaba esos talles y el ajuste los
  dejaba sin corregir (27-sep-2026, 9 tops quedaron en −1). Ahora 19 s + relleno hasta ~26 s;
  medido: 2.204/2.204 en vivo en 24 s. Si el Local crece mucho, vuelve a pasar. → `api/_inventario-vivo.js`
- 🔴 **`guardarConteo` no miraba la respuesta**: un guardado fallido se daba por bueno. Ahora tira
  error y el conteo del Local lo muestra con «Reintentar». → `lib/conteo-deposito/cliente.ts`

## Pendiente
- ⚠️ **El GET del historial trae el `detalle` completo de 50 conteos**: con varios conteos del
  Local entero (~300 KB cada uno) se puede pasar de los 4,5 MB de respuesta de Vercel.
- ⚠️ **`?pids=` (consulta puntual) es lenta si GN viene de una ráfaga** (límite de pedidos por
  minuto): el ajuste la usa sólo para lo que falte, y hoy casi nunca falta nada.

- ⚠️ **`ultimosPorProducto` matchea por `pid` y, como fallback, por NOMBRE**: dos productos con el
  mismo nombre comparten fecha de último conteo. Es del legacy y todavía no mordió.
- ⚠️ **Un conteo viejo sin `resumen.modo` cuenta como de depósito** (`if (modo && modo !== 'deposito')`):
  los anteriores al sellado entran a esta lista aunque fueran de otra pantalla.

## Cómo se prueba

`npx vitest run tests/conteo-flujo.test.ts --reporter=dot` — corre el flujo entero (agrupar → abrir →
contar → terminar → calcular ajuste → Excel) y lo compara contra el **código del legacy extraído en
vivo de `index.html`**, así que el `nuevo_stock` que se sube a GN queda verificado byte a byte sin
depender de un conteo físico. Cubre de paso el conteo estándar, que reusa el mismo motor.
