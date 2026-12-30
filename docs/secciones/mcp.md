# MCP de Areben — ficha

La puerta por la que Claude consulta y carga en el monitor (`/api/mcp`, `api/_mcp.js`). Bruno, 29-dic-2026: «ir sumando claves, y
permisos segun cada persona … desde aca sabemos quien es ese usuario y que hace».

- 🔑 **Una clave por persona** (`mcp_clave`, base de BDI): permisos, cada uno con SUS marcas (`lib/mcp/claves.core.js`), y vencimiento. Se guarda el hash.
  ⛔ Es el token `erk_` del ERP: ése es de una app y de UN negocio; una persona mira varias marcas y además carga.
- 🔴 **Se carga, ⛔ se edita**: `insert` y nunca `upsert` (`_solicitudes.js` sí pisa la del mismo id). Lo cuida `tests/mcp.test.ts`.
- 🔴 **Todo se anota ANTES de hacerse** (`mcp_registro`); si ⛔ se puede anotar, ⛔ se hace.
- **Cargar son dos pasos**: preparar guarda un borrador y lo muestra; confirmar carga ESE borrador (1 hora, sólo con la misma clave).
- La solicitud es el mismo documento que arma `NuevaPos.tsx` (comparado en `tests/mcp-solicitud-fotos.test.ts`) + `via: 'mcp'`.
  El lado se decide con prioridad Depósito: ⛔ lee `prioridadRetiro` de Reposición (sólo importa si hay en los dos lados).
- 🔴 **Lo que mueve stock se APLICA al confirmar** (conteo, ingreso del taller, ajuste; `lib/mcp/carga-stock.core.js`), a nombre de la
  persona: `crearAjuste` + `aprobarAjuste`, como `ajustar-local`. Bruno, 29-dic: «soy un cuello de botella, no voy a revisar nada». Con la
  aprobación de conteos prendida en esa marca queda pendiente. El identificador es su número (A-118); se deshace eliminándolo en Ajustes.
  - `ref` = `conteo:mcp:<borrador>`: con otro prefijo el motor ⛔ deja eliminarlo después. Confirmar dos veces devuelve el mismo.
  - 🔑 **El reconteo** (diferencia ≥ `UMBRAL_AVISO_CONTEO`): hay que contar de nuevo ese talle y vale el número que se REPITE. ⛔ alcanza un
    «estoy segura», y la respuesta ⛔ trae lo que dice el sistema. Cada vuelta es un borrador nuevo (repetir el pedido ⛔ cuenta como contar);
    el `ref` es el del primero. ⚠️ `buscar_producto` sí trae el stock (hace falta el id): ahí sólo se le PIDE a Claude que no lo diga.
  - Si otro ajuste movió ese producto desde que se preparó, ⛔ se aplica: la diferencia mostrada iría dos veces.
  - Dos cargas pendientes del mismo producto se SUMAN al aprobarlas ⇒ un conteo con otra pendiente se frena.
  - Ingreso del taller: si en 4 días ya entró alguno de esos talles (con cualquier cantidad, en Local o Depósito) avisa, y queda en el detalle
    del ajuste. Se carga sólo con `es_aparte` (un lote entra en partes: puede ser aparte).
  - El talle que ⛔ se nombró ⛔ va (⛔ es 0). ⛔ «canje» acá: el motor lo aplica en el acto.
  - Un conteo cargado acá ⛔ va a `conteos_deposito`: ⛔ cambia la fecha de último conteo de esa pantalla.
- Stock = `listaDeStock` (el Disponible de ERP › Stock); ventas = `ventasPorProducto`. ⛔ Salen plata, costos ni clientes.
  Las listas salen de a 80 talles (`pagina`), con el total y cuántos faltan.
- **Ver las solicitudes de fotos** (`fotos:ver`, `lib/mcp/ver-fotos.core.js`, 30-dic-2026, pedido de Lorena: «las que cerré hoy»): sólo lectura y permiso aparte
  de `fotos:crear`. Estado, lo que salió y a dónde volvió = los de la pantalla (`pos.core.js`). Quién cerró y cuándo es `recibio`: las de antes del
  12-dic ⛔ lo tienen y lo dice. La marca es la de la SOLICITUD (una de Zattia puede traer productos de Stunned).
- **El día a día del stock** (30-dic-2026, para Lorena; `lib/mcp/ver-operacion.core.js`), sólo lectura, un permiso cada uno: `movimientos:ver`, `ajustes:ver`,
  `reposicion:ver` (también los «No encontrado»), `transferencias:ver`, `agenda:ver` y `cancelados:ver`. Las reglas son las de cada pantalla.
  - 🔴 El cliente viene en las filas de movimientos de venta y de pedidos cancelados: ⛔ sale. La nota de una transferencia, sólo si es suya. En las tareas se tapa el monto.
  - 🔑 «Lo suyo» (ajustes y tareas) necesita saber cómo firma en el monitor: `USUARIO_DEL_MONITOR` (`claves.core.js`), escrito a mano. Sin eso ⛔ ve tareas.
  - Las tareas usan la regla de «Hoy» (`lib/agenda/pendientes.core.js`) y sólo lo que le llega a ELLA. ⛔ Se tildan por acá.
- **Transferir de Local a Depósito** (`transferencia:cargar`, `lib/mcp/transferencia.core.js`): preparar + confirmar. Un solo sentido (al Local se lleva por Reposición).
  Al confirmar queda RECIBIDA, como la Reposición al armar: en camino ⛔ se podría vender. 🔴 El motor sólo avisa si falta stock; acá se frena.
  `origen_ref` = `mcp:<borrador>`: si se corta o se confirma dos veces, sigue desde donde quedó.
- **Sumar una herramienta**: una entrada en `HERRAMIENTAS` con su permiso; a quien ya tiene clave se le suma con `cambiar`, ⛔ hace falta otra. Si escribe: preparar + confirmar.
- Claves: `node scripts/mcp-clave.mjs crear|cambiar|baja|lista|registro`. Tablas: `node scripts/apply-mcp.mjs` (antes de publicar).
