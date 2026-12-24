# Exhibición — ficha de sección

Sección `exhibicion`, área `local`, sólo BDI. La pared de fundas del local: qué funda va en cada uno de los 151 lugares, cuál conviene
cambiar porque su diseño se está terminando, y el cambio (Reposición la prepara; en el local se retira y se exhibe escaneando).
Reemplaza la planilla y el ojo. Maqueta aprobada por Bruno y Darío el 23-dic-2026: https://claude.ai/artifact/LCXEKQiGo19GET7pKcjAqj

## Dónde vive

`components/exhibicion-bdi/` · `lib/exhibicion-bdi/` (`reglas.core.js` = qué se cambia y por cuál; `datos.core.js` = la lectura del ERP;
`vista.ts` = lo que deriva la pantalla) · `api/_exhibicion-bdi.js` por `?recurso=exhibicion-bdi` · tablas `exhibicion_lugar`,
`exhibicion_cambio`, `exhibicion_diseno`, `exhibicion_config` en la base de BDI (`sql/migrate-exhibicion-bdi.sql`) · la ubicación
`exhibicion` es del motor (`sql/135` de areben-motor).

⛔ Es `exhib`, el chequeo de exhibición de Zattia: comparten la palabra y nada más.

## Reglas que el código no dice

- 🔴 **Retirar y exhibir ⛔ mueven stock.** La funda está en la ubicación Exhibición desde que Reposición la prepara hasta que se
  transfiere o se ajusta. Mueven stock sólo `transferir` y `ajuste`, con los verbos del motor.
- 🔑 **Las retiradas vuelven siempre al Depósito** (Bruno, 24-dic-2026), en una transferencia que queda en camino hasta que la reciben allá.
- 🔴 **Exhibición ⛔ vende**: lo que está ahí no se ofrece en ningún canal. Una retirada sin transferir es stock que no se vende.
- 🔑 **Las propuestas las calcula el servidor en cada lectura y ⛔ se guardan.** Se guarda un cambio recién cuando alguien elige o envía;
  `enviar` manda la lista que se vio en pantalla y el servidor la vuelve a validar.
- 🔑 **`preparada` la pone Reposición** (la etapa siguiente), ⛔ esta sección. Hasta entonces un cambio enviado se queda en `en_reposicion`.
- 🔑 **El stock que manda es el del DISEÑO**, sumando todos los celulares, y ⛔ el de la funda exhibida: la exhibida se ve aunque su
  celular esté agotado; lo que no se quiere es mostrar un diseño que no se puede vender.
- 🔑 **El centro (C–F × 6–14) es sólo de la colección nueva** (`exhibicion_diseno.nueva`); su nombre en pantalla sale de `exhibicion_config`.
- ⚠️ **Un diseño sin fila en `exhibicion_diseno` ⛔ se propone solo** (no se sabe su color ni su estilo). A mano se puede elegir igual.
  Todavía ⛔ hay pantalla para cargarla: va por `scripts/exhibicion-bdi-armado.mjs`.
- ⚠️ Hay SKU repetidos entre fundas ⇒ el escaneo compara primero el código de barras.
- ⚠️ «Venta sin sale» = cobrada a 75 % o más de la lista. Da igual que la planilla de Bruno en 145 de 155 diseños (24-dic-2026); en
  otros 10 da más. Ordena los reemplazos; ⛔ decide qué se cambia.

- 🔑 **Quien deja un cambio `preparada` es Reposición**, al transferir (`api/_exhibicion-preparar.js`, § Exhibición de
  `reposicion.md`): ahí el Depósito puede cambiar el lugar o sumar una funda que nadie pidió desde esta pantalla.

## Pendiente

- ▶️ Prueba con una funda real y el armado de la pared (`scripts/exhibicion-bdi-armado.mjs`, sin `--cargar` sólo muestra).

## Cómo se prueba

`npx vitest run tests/exhibicion-bdi` y, contra un Postgres LOCAL y vacío con el motor real,
`VENTA_TEST_PG=postgres://…@127.0.0.1:…/postgres node scripts/exhibicion-bdi-prueba-pg.mjs <ruta de areben-motor>`: ejerce todos los
verbos, los pedidos simultáneos y lo que pasa cuando el motor dice que no. ⛔ Borra el esquema `public` de esa base.
