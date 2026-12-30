# Reposición — ficha de sección

Sección `reposicion`, área `administracion`. Qué llevar del depósito al local y qué devolver. **Las
dos marcas reponen según ventas** con la misma pantalla (`ReposicionZattia.tsx` + `porVentas.ts`):
Zattia desde el 11-oct-2026 (con selector **Zattia / Stunned**) y **BDI desde el 12-oct** (ver «BDI»
abajo). El mínimo fijo por categoría/modelo de `core.ts` quedó sin pantalla. Las reglas de Zattia las decidieron Darío y su socio ese día, medidas
contra las ventas reales; la conversación entera está en la nota viva de Darío (Claude Docs).

## Dónde vive

- `components/reposicion/Reposicion.tsx` — BDI (y el modal viejo de mínimos/topes). Para Zattia
  monta `ReposicionZattia.tsx`: dos pestañas, la config por línea y la tabla con el porqué.
- `lib/reposicion/porVentas.ts` — el cálculo de Zattia (puro). `pdf.ts` — la hoja A4 (compartida con
  BDI). `rollo.ts` — el rollo de 80 mm de «Devolver al depósito». `cliente.ts` — `leerReposicionErp` (stock y
  ventas DIRECTO de Areben Gestión) y guardado.
- 🔑 **Datos: DIRECTO de Areben Gestión desde el 25-nov-2026** (Darío: «¿por qué tendría en cuenta la copia si ahora es
  100 % nuestros los datos?»). `api/_reposicion-erp.js` por `api/deposito.js?recurso=reposicion-erp&marca=…&dias=7,60`;
  las consultas en `lib/reposicion/erp.core.js`. Stock = el LIBRO con la misma consulta que escribe el espejo; ventas =
  `venta` con la regla «GN antes del corte ∪ ERP después» (⛔ prueba ni anuladas). ⛔ espejo de GN, ⛔ `sync_state`, ⛔ foto
  guardada en la compu. Con una línea de la base sin cortar contesta 409 (⛔ lista corta callada).
- Config: KV de **bdi-catalogo** (`/api/reposicion` → `api/ingresos.js?kind=reposicion`), una clave
  por marca. Zattia guarda `ventas` y `ventasStunned` adentro del mismo objeto.
- **Armar con el lector** (Zattia, 12-oct-2026): `components/reposicion/ArmadoLector.tsx` (la
  pantalla de Lorena) · `lib/reposicion/armado.ts` (qué hacer con cada código + cliente) ·
  `lib/reposicion/armado.core.js` (sanear y qué se transfiere, compartido con el servidor) ·
  `api/_repo-armado.js` por `api/datos.js?recurso=repo-armado` · tabla `repo_armado` en la base de
  ZATTIA (`sql/migrate-repo-armado.sql`, se corre en el SQL Editor: no hay `DATABASE_URL` en `.env`).
- Tests: `reposicion-ventas` (Zattia) · `reposicion-core` (BDI) · `reposicion-erp` (la lectura directa) · `reposicion-sync-reloj` · `repo-armado`.

## Con la forma del POS (Bruno y Darío, 12-dic-2026)

Diseño aprobado: prototipo https://claude.ai/artifact/At5PiVonU5wBjcN8T5ZgCg · decisiones en `~/Documents/red/RED.md`
(«Pantallas de operación con la forma del POS»). PR 1 = las reglas (#146); PR 2 = las pantallas y las palabras de la §5.

- **Las pantallas (PR 2)**: `ReposicionZattia.tsx` arma todo y dibuja la barra oscura (`partes.tsx`: `BarraRepo`, foto,
  íconos de las marcas, `Pasos`) · `ListaRepo.tsx` (la lista de los dos sentidos: grupos con su color, producto con foto,
  variantes «talle − n +», detalle al tocar el nombre, `BuscadorManual`) · `ConfigRepo.tsx` (Configurar con menú: Cálculo ·
  Escaneo · … ; BDI suma **Productos**, lo que era `OpcionesBdi.tsx`) · `ModalImprimirRepo.tsx` (80 mm con vista previa · A4 ·
  en la Devolución Etiquetas 10 × 15, `etiquetasDevolucion.ts`) · `HistorialArmados.tsx` (tarjetas) · `ArmadoLector.tsx`
  (la preparación: escaneo a la izquierda, resumen fijo a la derecha, el cierre es un PASO ⛔ una ventana).
- El papel de 80 mm es UNO para los dos sentidos (`rollo.ts` · `armarRollo`): cantidad grande, producto, «posición · SKU»,
  y sólo las marcas «Pedido», «No encontrado N veces», «Caja cerrada de N» (Devolución: En bolsa / Libre). ⛔ alarma ni
  «para exhibir»: las avisa el escaneo.
- Con la preparación abierta, la Devolución también cambia cantidades y En bolsa / Libre (`cantidades` acepta `bolsa`).
- BDI ⛔ tiene En bolsa / Libre: sus fundas vuelven libres (como desde el 10-nov).

- 🔑 **Para preparar — pedidos en el medio** (Bruno 12-dic-2026: «administracion define la reposicion … un espacio intermedio
  … que la gente aprete el boton preparar desde afuera»). Administración (Lorena, a mano, a primera hora) arma la lista y
  aprieta **Enviar a preparar**: la lista queda fija en un pedido (`repo_armado` con estado `para_preparar`, uno por línea y
  sentido). **Uno nuevo reemplaza al que no se empezó** («se pide sobre el stock no sobre lo pendiente a transferir»): el
  botón dice «Enviar de nuevo» y pregunta. Con la preparación abierta dice «En preparación» y ⛔ manda.
  - La pestaña **Para preparar** es el espacio de TODOS: los pedidos de las tres marcas (`action=para-preparar`, una lectura
    por base), con Imprimir y **Preparar / Seguir preparando** (Recibir con el escaneo en Destino). Preparar = la MISMA fila
    pasa a `en_curso` (`action=preparar`): la preparación de siempre. Al transferir queda **Preparado** (`transferido`).
    En esta pestaña la barra de marcas se ve bloqueada: «la vista no puede cambiar tanto».
  - 🆕 **29-dic: se cierra también con NADA escaneado** (`cierraSinEscanear`): cada renglón contestado y al menos uno «No encontrada» ⇒ `transferido`
    sin transferencia, y abre su alerta como siempre. Todo «Pendiente» ⛔ cierra; lo de un mayorista de Stunned tampoco.
  - **Descartar la preparación la devuelve a «Para preparar»** con la lista como se mandó (`enviado.pedido`).
  - 🔴 **La lista sin empezar se muestra, se imprime y se prepara con lo de AHORA** (Lorena 30-dic-2026, #762ebbb7: se preparó la de ayer y nada estaba).
    `listaAlDia` (`api/_repo-al-dia.js`) saca lo que desde el envío se escaneó en Logística, lo de un pedido cancelado o un cambio cerrado, y lo que ya ⛔
    hay en el Depósito. ⛔ Suma nada. Si no queda nada, ⛔ se muestra. La tarjeta dice el día si no es de hoy. Sólo Zattia y Stunned, «llevar».
  - `enviado` = `{ por, en, pedido }`: quién mandó, cuándo y la lista. `creado_en` pasa a ser cuándo se EMPEZÓ a preparar
    (el historial y el correo miden abrir → cerrar). Migración: `sql/migrate-repo-armado-para-preparar.sql` (las dos bases);
    sin ella todo anda salvo «Enviar a preparar», que avisa. Por eso el handler lee con `select('*')`.
  - 🔴 **Depósito y Local ven SÓLO «Para preparar»** (`soloParaPreparar`, `lib/permisos.core.js`): entran a Reposición por la
    función (`ACCESO_POR_FUNCION` › `keys`) y ⛔ mandan pedidos ni abren una lista propia (403 en `enviar` y `abrir`). Quien
    ya la veía (admin, Administración, Dirección o la sección tildada en esa marca: hoy Lorena, Karen, Josefina, Agustina)
    sigue viendo todo. **Configurar: sólo Darío y Bruno, como antes** («si nunca lo tuvo, no lo necesito»).
  - El pedido sin empezar ⛔ es un armado: ⛔ historial, ⛔ correo de la mañana (la reposición sigue «sin iniciar»); en ERP ›
    Transferencias se ve como «Para preparar». El Local ⛔ escanea al recibir, por ahora.
  - Cada renglón congela su posición (`LineaPedido.ubic`): el papel de un pedido de otra línea sale por posición igual.
- 🔑 **Bikinis juntas** (Bruno 12-dic-2026: «en posicion, estan las bikinis y los corpinos en la misma bolsa»): `orden.ts`
  (`cmpRecorrido`) ordena la lista, los dos papeles y la preparación por posición y, dentro, la BOMBACHA y el CORPIÑO del
  mismo conjunto seguidos. El conjunto sale del NOMBRE (medido: 7 SKU de bikini mal cargados).
- **El papel de 80 mm** (Bruno 12-dic): nombre y «SKU · posición» en negrita a la izquierda, la cantidad a la derecha; ⛔
  casilla ni «Listo» («no salen con birome»). 🔴 Las PARTES de 250 mm (`lib/rollo80.ts`) quedan hasta que alguien suba el
  largo de hoja en el driver de la Epson y se pruebe: sacarlas antes vuelve a perder el final de la lista.
- 🔑 **«Ordenar por: Grupo | Posición | Variante»** (Bruno 15-dic-2026, por un reporte de Lorena: los títulos «Pedidos» y «Reposición»
  salían repetidos, porque se ordenaba sólo por posición). `ordenarLista` (`orden.ts`) para la preparación, el A4 y el de 80 mm:
  **Grupo** (como viene) = primero Pedidos y después Reposición, cada uno por posición y con su título; **Posición** = una sola
  pasada, ⛔ sin títulos (el pedido lo dice la marca; en el A4, la nota «Pedido: a la bolsa»). Se elige en la preparación y en
  Imprimir y se recuerda por compu y **por marca** (`monitor_repo_orden:<línea>`, 30-dic: el depósito de Stunned está por talle y el de
  Zattia por posición; la clave vieja, sin marca, vale para la que todavía ⛔ eligió). «Grupo» sólo se ofrece si la lista tiene de los dos.
  **Variante** (30-dic-2026, Lorena la pidió para Stunned): del S al XL y adentro por posición, para todas las marcas. Bruno: «que se pueda
  seleccionar … no desarrollar algo a medida de una sola persona» ⇒ un pedido de orden nuevo es una opción acá, ⛔ un orden fijo.
- **Dos grupos**: **Pedidos** y **Reposición** (`GRUPOS_REPOSICION`). «Para exhibir» ⛔ es grupo: es una marca de la línea.
  🔑 **Pedido es SÓLO del Exclusivo online** (`paraPedidoFila`): lo que no lo es va al local y el pedido se arma allá.
  En Pedidos la cantidad es **fija** (`cantidadFija`).
- **Agregar productos** (`manual.ts`): el buscador del ERP (`buscar-prenda.core.js`; en BDI también `buscar-modelo.core.js`)
  sobre el inventario de la pantalla. Arma el grupo **Manual**, que existe sólo en la lista: en la preparación ⛔ se dice
  (`LineaPedido.manual`, sólo para el Historial). Las marcas (para exhibir, alarma) salen de Configurar, ⛔ a mano.
- **Devolución = Reposición al revés**: la lista sale sola (`pedidoDevolucion`: todo lo que sobra + lo agregado) y `abrir`
  acepta `sentido: 'devolver'`. En bolsa / Libre igual que antes (`conBolsa`). La solicitud (`confirmados`/`enviar`,
  `SolicitudDevolucion.tsx`) **se sacó en el PR 2**: el servidor contesta 400 a esas dos acciones.
- 🔑 **Zattia, desde el 25-dic-2026: lo que la devolución deja con el local en 0 pasa a Exclusivo online** (`pasarAExclusivoOnline`, Bruno),
  ⛔ a «Sin reponer»: ahí su pedido online salía en Reposición, sin número ni bolsa. Lo que llega a 0 por VENTA se sigue reponiendo.
- **Stunned: «Sin reponer» se prende solo** (`quedanEnCero` + `apagarProductos`): si la devolución deja el local en 0 de un producto,
  ⛔ se vuelve a mandar; se prende en Configurar. Lo aplica la pantalla al transferir (como antes al confirmar).
- **Escaneo: Origen / Destino** (`escaneo.ts`, `cfg.escaneo`, viaja en `leerRepoConfig`), por línea y sentido. Por defecto
  Origen, salvo la Devolución de BDI (Destino: la escanea Lorena en el depósito). Botón: Preparar / Seguir preparando ·
  Recibir / Seguir recibiendo.
- **No encontradas**: una preparación POSTERIOR que escanea completa la variante cierra la alerta (`alertasDeArmados`,
  nota «Se encontró en la preparación del …»); con un ajuste de stock ya se cerraba. «Más veces no encontradas» recibe las
  vivas (`masNoEncontradas(…, vivas)`).

## Pedir: lo que el Local pide a mano (Bruno, 30-dic-2026)

Pestaña **Pedir**, SÓLO del Local (`pideDelLocal`; ⛔ Depósito, ⛔ Administración, ⛔ un admin) y por ahora sólo de Zattia. Productos e insumos para la próxima
reposición. `components/reposicion/PedirLocal.tsx` · reglas puras en `lib/reposicion/pide-local.core.js` (pantalla y servidor) · `api/_repo-pide-local.js` ·
tabla `repo_pide_local` y columna `repo_armado.insumos` (`sql/migrate-repo-pide-local.sql`, sólo la base de Zattia).
- Motivo OBLIGATORIO en productos («Tienda Nube» pide el N° de orden), opcional en insumos. La misma orden ⛔ se repite; para OTRA orden van los dos.
  Se puede pedir sin stock: espera y sale solo cuando entra.
- 🔑 **«Para preparar» ⛔ se guarda**: es un pendiente con `armado_id`. Cómo terminó se LEE del armado (`asentar` + `comoQuedo`) cada vez que alguien mira.
  La transferencia ⛔ sabe de esto. Reemplazado o descartado ⇒ vuelve a pendiente. Un armado que ⛔ existe se suelta a los 2 min.
- 🔑 Al enviar se atan los que la lista lleva, **también los que ya salían** para esa orden (`losQueVan`): sin eso quedaban pendientes y se mandaban de
  nuevo al otro día. Se ata ANTES de tocar la lista anterior: si falla, aquélla sigue en pie.
- «No encontrada» ⇒ «No encontrado», se cierra y se puede volver a pedir. «Pendiente», o lo que ⛔ salió ⇒ va en la próxima. Salió una parte ⇒ queda el resto.
- Lo saca el Local o Administración, sólo mientras ⛔ se envió. Lo que saca Administración el Local lo ve («Sacado por Administración»); lo cerrado se ve 7 días.
- **Insumos**: salen del catálogo de la sección Insumos (base de BDI: los activos sin marca o de Zattia); uno que ⛔ está se escribe. ⛔ Tienen código: el
  Depósito los marca a mano en la preparación. Sin marcar ⇒ quedan pendientes. ⛔ Descuenta el stock del insumo (`¿?`, Bruno ⛔ lo dijo). Van sólo con
  una lista que lleve productos.
- Tests: `reposicion-pide-local`, `repo-pide-local-handler` y, contra un Postgres local, `scripts/pide-local-prueba-pg.mjs`.

## Mayorista de Stunned: lo que el Local manda al Depósito (Bruno, 28-dic-2026)

El pedido mayorista se prepara en el Depósito. Lo que está en el Local va por acá, en una bolsa con el número («M-0001»). `lib/reposicion/mayorista-local.core.js`.
- Se ve en **Para preparar**, arriba de todo, ⛔ en Devolución: el Local y el Depósito sólo tienen esa pestaña. ⛔ se guarda: sale en vivo del motor (`loDelLocal`); la fila de
  `repo_armado` nace al tocar Preparar, con `sentido` = `mayorista:<número>` (una por pedido, aparte de la Devolución común).
- 🔑 El `id` empieza con `mayorista:<número>:`. Es el `origen_ref` del documento: con eso el motor pasa la reserva del Local al Depósito. ⛔ cambiarlo.
- Queda **«En camino»** (`en_destino`) y el Depósito la recibe en Stock › Transferencias. Lo que ⛔ llegó vuelve a deberlo el Local.
- ⛔ prende «Sin reponer»: se vendió, ⛔ dejó de reponerse. Las cantidades ⛔ se cambian acá, salen del pedido.
- 🔴 Antes de mover se vuelve a mirar el pedido (`frenoDeEnvio`): anulado o cambiado, ⛔ sale nada. Si la transferencia ya había salido y se cortó, se retoma la misma.
- La tarea en la Agenda del Local nace y se apaga sola (`conciliarTareasLocal`).
- 🔑 **Lo apartado por un mayorista ⛔ se repone ni se devuelve** (`sinLoApartado`): el stock de Stunned que ve Reposición ya viene sin eso.

## ⛔ Lo que comparte con otras secciones

- **La config la leen también Conteo (`catsOff`) y Sesión de fotos / Solicitudes (`prioridadRetiro`)**
  vía `lib/reposicion/cfg.ts`. 🔴 La pantalla guarda la config **ENTERA** que leyó: un campo que
  `leerRepoConfig` no mapea **se borra en el próximo guardado**. Campo nuevo → sumarlo ahí (lo cubre
  un test).
- `pdf.ts` es de las dos marcas: `FilaA4` **sin `local`** = papel sin columnas de stock (Zattia).

## Las palabras de la pantalla (Darío, 12-oct-2026; con la forma del POS, 12-dic-2026)

«Se usa mucho texto y pocas palabras formales.» Pestañas **Reposición** / **Devolución** / **Historial**; en el detalle
**Local · Depósito · Venta semanal · Stock ideal · Motivo** (Devolución: **Sobran**, **Vendidas en N días**); botones
**Preparar / Seguir preparando · Recibir / Seguir recibiendo · Finalizar · Transferir N productos · Actualizar** y el
ícono **Imprimir**. Las palabras nuevas están en la §5 de `AREBEN-COMUN.md` (filas del 12-dic). El **Motivo** dice sólo lo que las columnas
no dicen (vacío en el caso normal). **Una sola tabla** con el producto como separador: antes era una
tabla por producto con los encabezados repetidos. Antes de sumar un texto, ver si ya lo dice otra
columna.

## Reglas que el código no dice

- 🔑 **«Local» en GN = lo colgado + el depósito del local.** Con 1 en Local, ese 1 es la exhibida, y
  descolgarla cuesta (precio, alarma, lugar). Por eso nunca menos de 1 exhibida + 1 de reserva.
- 🔑 **El mínimo depende de lo que vende** (en 60 días): 2 si vende menos de 1 por semana, 3 si vende
  más. Medido: 2.055 u en el local contra 2.507 con 3 parejo, y 29 variantes en riesgo contra 91 con
  2 parejo. La última semana **sólo sube la reserva** de lo que se disparó; ⛔ no decide el piso
  (una venta suelta le subía el mínimo a todo).
- 🔑 **Se repone todos los días y de a una** (`loteMin` 1, «estructura chica»): reserva para 2 días.
- 🔑 **Los «topes por producto» de la pantalla vieja NO se aplican en Zattia** («anticuados»): se
  pusieron para el mínimo fijo y pisaban a las ventas. Siguen guardados porque BDI los usa. Los
  **apagados sí** se respetan.
- 🔑 **Devolver al depósito es la mitad que faltaba**: el local se llenó porque sólo existía el
  camino de ida. Desde el 15-oct es una **solicitud** sin tope (ver abajo); `topeDevolucion` quedó
  guardado pero sin uso.
- 🔑 **Confirmar una devolución apaga el producto de la reposición, para siempre** (Darío, 26-oct-2026:
  «se apague cuando se confirma y de forma definitiva; si luego se quiere volver a vender, hay que
  prenderlo manualmente»). Usa `cfg.apagados` (la lista de siempre, ya respetada por `porVentas`) con
  `lib/reposicion/sinReponer.ts`: frena el «llevar», ⛔ no el «devolver». «Sacar» un producto de
  Confirmados lo vuelve a prender. Se ve y se prende en Configurar → «Sin reponer» (`Volver a reponer`).
  ⚠️ Es la misma lista que las categorías/productos «no reponer» de BDI. Hoy sólo se dispara desde la
  Devolución de Zattia/Stunned (BDI la tiene oculta). `tests/reposicion-sin-reponer.test.ts`.
- 🔑 **Los papeles llevan sólo lo que se hace** (Darío): ⛔ ni stock ni ventas ni «para exhibir». El
  A4 de Lorena: producto · talle · cuánto · una casilla (tilde / cruz / número, **en palabras**:
  Helvetica no tiene ✓ ni ✗). El rollo de 80 mm: «PRODUCTO · variante» y «SKU · posición» a la izquierda, la cantidad a la derecha (⛔ «Listo» desde el 12-dic-2026).
- 🔑 **Orden:** la Devolución **por SKU**, que es como está ordenado el depósito del local. La Reposición
  **por posición** del depósito (la del ERP) y, dentro, las bikinis juntas (S con S, M con M) y cada producto del S al XL (`orden.ts`, Lorena 30-dic-2026); sin posición, al final. Con pedidos,
  por grupo o por posición, a elección («Ordenar por», arriba).
- 🔑 **OUTLET («SIN CAMBIO») y ACCESORIO** son «todo exhibido» por el nombre: no tienen categoría en
  GN. Una marca por producto les gana. «Por categoría» se sacó de la pantalla (TN mezcla «BEST
  SELLERS» y «(sin categoría)»); el cálculo la entiende igual (`modosCat`).
- ⚠️ **Stunned tiene su config propia** (`ventasStunned`) pero hoy con los mismos valores: sus
  condiciones quedaron para más adelante.
- ⚠️ **Configurar y Recargar los VEN sólo Darío y Bruno** (`puedeEliminarTn`, la regla de Caducados;
  Darío 12-oct-2026: pantalla más simple para quien arma). El POST a bdi-catalogo lo acepta
  cualquiera del equipo: el freno es la pantalla.
- «Actualizar» vuelve a leer Areben Gestión (segundos). ⛔ dispara el sync de GN ni espera `sync_state` (25-nov-2026:
  desde el corte ese reloj ⛔ se movía y la espera de 10 min terminaba siempre en aviso). «Recargar» se fue: era lo mismo.
- ⚠️ Un día sin stock en el local cuenta como día sin venta: el sistema no guarda el stock día por día.

## BDI (Darío, 12-oct-2026)

«Hoy no se devuelven fundas y eso es lo que más me preocupa, porque se podrían vender»: la funda
guardada en el local no se vende online (el online sale del Depósito Minorista). Todo se edita en
Configurar; los defaults son `CFG_VENTAS_BDI`.

- 🔑 Cuentan **sólo las ventas del local**. **Mínimo 1**; **2 en los modelos que venden ≥ 10 fundas
  por semana** sumando diseños (hoy la línea 17) — umbral alto a propósito: se repone a diario.
- ⛔ **Ese 2 exige que el DISEÑO venda** (`ventaDisenoMin`: 4 en 60 días, sumando todos sus modelos):
  «FLUX CASE no vende nada de nada y pide 2». Un **diseño nuevo** (< `diasNuevo`) de un modelo de
  venta alta arranca con 2 sin ventas; después se lo mide como a todos.
- 🔑 La reserva **redondea** en BDI (`ceil` le daba 2 a ~500 variantes con una venta en 60 días).
- 🔑 **Siempre queda `reservaDeposito` (1) en el depósito** para la venta online.
- ⏸️ **Devolución EN PAUSA** (Darío, 12-oct-2026: «pendiente de analizar»): la pestaña no se muestra
  en BDI. El cálculo está hecho (100 por día; la limpieza inicial medida ese día: ~1.400 fundas).
- 🔑 **Vidrios que venden **≥ 2 por semana** (`umbralCaja`): POR CAJA de 10 — debajo, de a 1 («uno que vende 1 por mes no puede recibir una caja»)** (`cajaTemplado`). Se pide una caja
  cuando en el local queda **una semana de venta** o menos (`diasPedidoTemplado` 7; Darío: «sino me pierdo ventas», sin excepciones por producto), y no se devuelve hasta
  pasar de lo que deja una caja. Darío: salían «de a 1 o 2, una locura» y el del 17 Pro igual se
  quedaba sin stock. Sin caja entera en el depósito, se lleva lo que hay. El que casi no vende, de a 1.
  🔑 **La caja cerrada NO tiene etiqueta** (9D Premium y Antiespía Premium vienen de a 10 y se
  etiquetan al abrirlas): en el armado ese renglón trae el botón **«Caja cerrada (+10)»** y no se
  escanea (`LineaPedido.caja`, sólo en «llevar»). Las sueltas ya etiquetadas se escanean de a una.
- Por caja van SÓLO el **9D Premium y el 9D Antiespía Premium** (`VIENE_EN_CAJA`). El **9D común** se está por discontinuar (de a 1). El **HIDROGEL** se compra directo al local y no pasa por el depósito: fuera de las listas (`REGLAS_NOMBRE_BDI`).
- **Accesorios**: mínimo 1; los que venden **≥ 2 por semana** tienen en el local **lo de una semana** (`umbralAccesorio`/`diasAccesorio`; hoy el enchufe y el cable Lightning BDI ≈ 4). Darío: «vamos a ir agregando más accesorios y gadgets, es esencial que de todo haya la cantidad justa» → todo sale de las ventas, sin cargar nada por producto.
- **Accesorio con variantes**: si el PRODUCTO (sumando variantes) vende ≥ 2 por semana, **2 de cada variante** (funda para cargador: 4,2/sem entre 5 diseños).
- **Vidrios: mínimo 2 en el local** (`minimoTemplado`; Darío: «son muy baratos, lo peor sería no tener»; que no haya en el depósito es error de COMPRA, no de reposición).
- `tipoBdi`: funda / templado / accesorio por prefijo de SKU (`F-`, `ATE-`, `AC-`/`SW-`) y, sin SKU,
  por el nombre; el nombre «templado/hidrogel/vidrio» le gana al SKU (hay un vidrio cargado `AC-0057`). **Sólo las fundas suman al modelo** (los templados también dicen «iPhone 17 Pro»).
- **Karen arma las DOS listas** con el lector en la compu del local (depósito 13307 → local 18393).
  Sin «para exhibir», sin reglas por nombre y sin etiquetas: son de la ropa.
- Los «topes por producto» viejos ⛔ no se aplican; los **no reponer** sí, y junto con las categorías
  a ignorar (las lee Conteo) se editan en `OpcionesBdi.tsx`.

## En preparación (BDI, Darío 6-dic-2026)

Los diseños nuevos que llegan y todavía se están etiquetando ⛔ van al local. `cfg.enPreparacion` (pid → `{ desde, nombre }`),
`lib/reposicion/enPreparacion.ts`, `tests/reposicion-en-preparacion.test.ts`.

- Frena sólo el «llevar», como los apagados (`porVentas.decidir`); online y mayorista siguen igual.
- Arriba de «Reposición» de BDI, el cartel con cada diseño y «desde <fecha>» (en rojo a los 3 días). Lorena lo ve sin
  botones; Darío y Bruno, con **«Listo para local»**: entra en el momento. Sin ninguno, el cartel ⛔ aparece.
- Se pone a mano en Configurar → «Productos que no se reponen» → buscar → **En preparación** (lo saca de «Sin reponer»).
  Automático para los ingresos BDI: después, si anda bien.
- ⛔ No es «Sin reponer»: eso es lo que se deja de vender y se olvidaba prender.
- El parte de la mañana avisa en «Sin terminar» lo que lleva 3 días o más (`lib/parte/preparacion.core.js`). Lo lee de
  bdi-catalogo con la llave del reloj (`STOCK_CRON_KEY`), que ahí abre sólo ese GET.

### Zattia: queda solo (Darío, 16-dic-2026)

«Ayer hubo ingreso que todavía falta etiquetar … la vista es larguísima»: 145 de las 166 unidades eran del viaje del 15-dic.

- Lo que entra de una compra (`tipo='ingreso'` en el libro, línea `zattia`, desde `INGRESOS_DESDE`) está en preparación **solo**:
  `api/_reposicion-erp.js` devuelve `ingresos` (último ingreso y proveedor por producto) y `conIngresos` lo suma a la config
  **de cálculo** (`cfgCalc`). 🔴 `cfgCalc` ⛔ se guarda nunca.
- Se guarda sólo lo liberado: `cfg.listos` (pid → hora del STOCK que se veía al tocar). Un ingreso posterior lo vuelve a poner.
- Frena el producto entero, ⛔ sólo lo que entró. Lo vendido en un pedido (Local en negativo) se pide igual.
- Cartel por proveedor; se abre y se libera por producto. El botón: Darío, Bruno y **Lorena** (por nombre, `puedeListo`).
- 🔑 «Listo para local» guarda con `cambiarCfg` (lee la última config y guarda encima), ⛔ con la de la pantalla: son varios
  tocando a la vez y la config se guarda entera. Si no la puede leer, ⛔ guarda.
- Stunned ⛔ entra: hoy no tiene ingresos de compra en el libro. El parte de la mañana avisa sólo lo de BDI.

## El correo de los lunes (BDI, 12-oct-2026)

Lo que la reposición descubre y no puede resolver, porque son decisiones de Darío: «la reposición se
ajusta sola; lo que hay que mirar es lo que ella no puede arreglar». `lib/reposicion/semanal.core.js`
(puro, `tests/reposicion-semanal.test.ts`) · `scripts/reposicion-semanal.mjs` (sólo lee BDI) ·
`.github/workflows/reposicion-semanal.yml` (cron de GitHub los lunes: que llegue tarde da igual).

1. **Para comprar: se vende y no queda en el depósito**: ≥ 4 ventas minoristas en 60 días y depósito
   ≤ 1 (la reserva online). ⛔ **Sin fundas** (casi todas se importan: no es compra de acá) ni el
   HIDROGEL (va directo al local) ni el 9D común (`DISCONTINUADO`: se está por discontinuar). `tipoBdi` vive en `lib/reposicion/tipo-bdi.core.js` por los scripts.
2. **No encontradas al armar**, últimos 7 días (si la tabla todavía no está, va sin esa lista).
3. **Sin ninguna venta en 60 días** (ningún canal, alta de más de 60 días), **sólo el primer lunes del
   mes**: de una semana a otra casi no cambia.

Medido el 12-oct: 41 sin depósito (encabeza STELLAR 17 Pro, 4,3 por semana) y 39 productos sin ventas.

## Armar con el lector (tanda 1 del escaneo, 12-oct-2026)

Lorena escanea en la **COMPU** del depósito, con lector, contra la lista de «Llevar al local»
**congelada al empezar**; al terminar, el Monitor hace la transferencia depósito → local en GN
(`POST /inventario/transferencia`, Zattia: depósito 18210 → local 11780).

- 🔑 **La transferencia sale al final y SÓLO con lo escaneado**, cortado en lo pedido (lo corta el
  servidor también). Lo no escaneado se contesta «no estaba» / «para después» y no se mueve.
- 🔴 **Nunca dos transferencias del mismo armado**: `en_curso → transfiriendo` con un update
  condicionado antes de llamar a GN, índice de «uno abierto por lista», y ⛔ **el POST a GN no se
  reintenta** salvo 429. Un 500 o un corte quedan en `revisar`: alguien mira GN y contesta.
- 🔴 **Recién transferido, «Armar» queda bloqueado mientras el stock leído sea anterior a la transferencia** (si no, se
  pide dos veces lo mismo). Al terminar el armado la pantalla vuelve a leer Areben Gestión sola (la transferencia del ERP
  mueve el stock al armar: `RECIBIR_DE_LINEA`).
- Lo que sobra o no estaba pedido **frena la pantalla** (cartel rojo, ⛔ no el `Modal`: el Enter del
  lector lo cerraba), igual que Conteo. La primera de una «para exhibir» se canta y se marca.
- El cartel rojo se cierra con **Esc o la barra espaciadora** (Darío, 12-oct-2026). ⛔ **Enter no**: el
  lector manda Enter después de cada código y lo cerraría sin que nadie lo lea. Dice «Artículo NO
  solicitado» + «Este producto no se encuentra en la reposición de hoy.» (sin «dejalo en el estante»).
- 🔈 **La voz calla en el caso normal** (Darío, 12-oct-2026: repetir cada producto «lo hace extenso»):
  prenda bien escaneada = sólo pitido (uno si faltan, dos al completarse). Habla sólo «Para exhibir» y
  los errores («Excedente», «No solicitada», «Código desconocido»).
- **Historial** (pestaña, `HistorialArmados.tsx`, `?action=historial`): un renglón por armado (sin
  los descartados) con horario, duración, pedidas/escaneadas/no encontradas y el detalle; arriba,
  **«Más veces no encontradas»** = la señal de stock mal cargado. Sólo cuenta armados transferidos.
- 🔴 **Que no quede trabada** (revisión del 12-oct-2026): a GN se le esperan como mucho 20 s
  (`PLAZO_GN_MS`, reintentos de 429 incluidos) porque el servidor se corta a los 30 s; si no contesta,
  queda `revisar`. Un `transfiriendo` de más de 90 s (`trabado`, el servidor se cortó o no pudo anotar)
  muestra los mismos botones que `revisar`. La lista lo vuelve a mirar cada 30 s.
- 🔴 **Que nadie la repita a mano**: si la respuesta no llega (internet, servidor cortado, «ya se
  cerró»), la pantalla mira cómo quedó el armado antes de mostrar un error: transferida → «realizada»;
  sin confirmar → «⛔ no la hagas a mano» y vuelve a la lista. Reintentar «Transferir» es seguro: el
  candado no deja que salga dos veces.
- 🔑 **Qué buscar en GN**: la descripción lleva el código del armado (`… · Monitor #K3X9AB (12 u)`,
  `codigoArmado`) y el cartel rojo lo muestra con la hora y las prendas. «No está: transferir de nuevo» pide confirmación (botones renombrados por Darío, 12-oct: «figura» no se entendía).
- Lo escaneado vive en `localStorage` (`monitor_repo_armado_<id>`) y se sube cada 1,5 s.
- 🔑 **Con el armado empezado, las cantidades son las del ARMADO** (Darío, 17-oct-2026). Antes, lo
  cambiado a mano en la lista vivía sólo en esa pantalla (`manual`, estado de React): en otra compu,
  con el mismo usuario, volvía el cálculo. Ahora, con un armado `en_curso`, la tabla muestra
  `armado.pedido` y cada cambio va a `action: 'cantidades'` (`cambiarCantidades` en
  `armado.core.js`): 🔴 nunca por debajo de lo escaneado o transferido, 0 sin escanear = sale de la
  lista, la lista no queda vacía. La lista se vuelve a mirar cada 20 s y el lector cada 15 s, así lo
  cambiado en una compu aparece en la otra. Antes de «Iniciar», lo cambiado sigue siendo de la
  pantalla y entra al armado al iniciar.
- GN es atómico: un 422 no movió nada; la pantalla muestra los renglones rechazados y ofrece
  sacarlos (quedan `rechazada`: diferencia de stock para la tanda 3).

## Devolución con el lector (tanda 2, 12-oct-2026)

Camila escanea en la **compu del local** la lista de «Devolución» y al **Finalizar** el Monitor
transfiere **local → depósito** (decisión de Darío: la opción A, sin re-escanear al recibir). Aviso
fijo: **«Retirar solo de la reserva, nunca la exhibida.»** Lo que sobra está en el depósito del local
(la trastienda, ordenada por SKU), no colgado.

- 🔑 **La limpieza grande** = la misma pantalla con «Ver todo» (sin tope diario) + **«Transferir y
  continuar»**: pasa lo escaneado hasta ahí y la lista sigue abierta, para hacerla en varios viajes del
  carro o en varios días. Una sola compu (Darío).
- 🔴 **Cada tanda manda SÓLO la diferencia**: lo ya transferido vive en `transfer.transferido` y cada
  tanda en `transfer.tandas`. El servidor no deja que lo escaneado baje de lo transferido (`conTransferido`),
  ni descartar un armado con tandas (esas prendas ya cambiaron de depósito). Un `revisar` a mitad de una
  tanda guarda lo que iba en `transfer.enCurso` y `resolver` lo suma.

## La devolución FUE una SOLICITUD (Darío, 15-oct → 12-dic-2026)

⛔ **Ya no**: desde el PR 2 de la forma del POS la Devolución es la Reposición al revés (arriba). Se queda lo que sigue
valiendo de acá: el **orden** de `propuesta` (sin ventas primero, después semanas de stock), las ventas con los talles
agotados, **En bolsa / Libre por producto** (era «bolsa / suelto») y la devolución grande de BDI. Lo de Confirmados y
Enviar al local es historia.

«Parece que todas las devoluciones valen lo mismo y hay que traer cerca de 700 productos»: la lista
diaria con tope (30) se reemplazó por una solicitud que deciden **Darío o Bruno** (`esAprobador` en
`armado.core.js`, la misma regla que `puedeEliminarTn`). `components/reposicion/SolicitudDevolucion.tsx`
+ `lib/reposicion/solicitud.ts` (puro, `tests/reposicion-solicitud.test.ts`).

- **Propuesta**: lo que sobra, **por producto**. 🔑 Orden: primero **sin ventas en 60 días** (sumando
  TODAS las variantes del producto), después **lo que más sobra**. ⛔ Sin tope diario («30 tops es re
  poco; 30 jeans se complica»): lo pone quien elige. No propone lo que ya está confirmado o en el local.
- 🔴 **Las ventas del producto incluyen los talles AGOTADOS** (19-oct-2026): `filas` sólo trae variantes
  con stock, y sumar desde ahí perdía las ventas del talle que se vendió y se agotó. Medido: 9 de los 39
  «sin ventas» habían vendido (Short Cliff 3, todas del 40 y 42; Top Laia 7). Ahora sale de las ventas
  por variante (`vendidasPorProducto(vv)`). ⏭️ Las ventas con canal «Ninguno» (25 en 60 días; Short
  Nate) siguen sin contar en ningún cálculo: falta que Darío diga qué son.
- 🔑 **«Con ventas» va por SEMANAS DE STOCK** (Darío, 19-oct-2026: «primero retirar los que más tiempo
  de venta pueden llegar a tener»): lo del local (todas las variantes) ÷ la venta semanal del producto,
  con `d.dias` (lo nuevo se mide con sus días de vida). Antes era «lo que más sobra»: Top Zara (28
  ventas) salía tercero. Columnas nuevas: **Alta en TN** y **Promo** (Sí/No, `promo_price` < `price`,
  cruzado con `matchTn` como las categorías) y **buscador** (`filtrarPropuesta`: nombre, categoría,
  código o SKU, sin tildes; lo elegido sigue elegido aunque se esconda).
- **Confirmados**: se confirma en varias veces; vive en `repo_armado` con estado **`sin_enviar`**
  (acción `confirmados`, GET y POST). ⛔ No es un armado: fuera del historial, del «hoy» y del índice
  de «uno abierto». Vacío = `cancelado`. ⚠️ No se llama «borrador»: el test del VOCABULARIO lo frena.
- **Cerrar solicitud** → resumen (productos, prendas, etiquetas de bolsa, sueltas) → **Enviar al
  local** (`enviar`): pasa a `en_curso` con `persona` vacía (la firma quien la arma, al primer
  guardado) y `transfer.solicitud = { por, hora }`. Si el local no terminó la anterior, el índice
  único frena el envío (409) y la solicitud queda guardada.
- ⛔ `abrir` con `sentido: 'devolver'` da 400: la devolución sale SÓLO de una solicitud.
- 🔑 **Bolsa por producto** (`LineaPedido.bolsa`): las etiquetas de 10 × 15 se imprimen en el local
  **antes de juntar** (`buildSkuGrandePdf`, con clave en Zattia). Por defecto van sueltos los códigos
  **RJE/RSH/RBE** y los nombres JEAN/SHORT/BERMUDA; ⛔ la categoría no cuenta («FALDAS Y SHORTS» es una
  mini, «FADE #002» es bermuda). Lo que se cambia a mano queda en `ventas.bolsaProd`.
- Al escanear, la pantalla dice **«Bolsa nueva RTO-0065»** (la primera del producto), **«A la bolsa…»**
  o **«Suelta al carro»**. La voz sigue callada.
- Medido el 15-oct: 633 prendas sobran en 225 productos; 45 sin ventas (129 prendas).
- **BDI: la devolución grande de fundas (Darío, 4/10-nov-2026)**, `lib/reposicion/devolucionBdi.ts`. La
  pestaña vuelve, pero la Propuesta ⛔ no sale de lo que sobra: sale de la lista decidida el 4-nov, por id de
  producto. **Se cierran** (85 diseños) vuelve todo; **queda 1 por modelo** (106) vuelve todo menos 1 por
  variante. Cantidad con el stock del día. Fundas sueltas, sin bolsa. Confirmar ⛔ apaga los de «queda 1».
- El lector, en BDI devolución: Lorena escanea en el **depósito** (la mitad ya estaba ahí, sin transferir)
  **un modelo por vez** (botones arriba, se recuerda en la compu); lo de otro modelo frena con el cartel
  rojo. 🔑 **Cada funda escaneada imprime su etiqueta de depósito** (`'dep'`, un marco por impresión) —
  «si escaneás 10, después tenés que compatibilizar las 10» (Darío). «+1 sin código» para la funda cuya
  etiqueta del local no tiene barras. Se transfiere con «Transferir y continuar» al terminar el modelo.
- ⏳ Es de la semana del corte: con la llave del ERP prendida, el mismo «Transferir» ya va por el ERP.

## Stunned: la transferencia vive en el ERP (corte 28-oct; lista única 30-oct-2026)

- 🔑 **Qué línea va por el ERP lo dice su CORTE** (`erp_corte`, `api/_repo-documento.js` › `transferenciaEnErp`; Bruno 1-nov: «todo
  con interruptor»), ⛔ una variable: Stunned 28-oct, BDI 15/16-nov, Zattia 23-nov. `RECIBIR_DE_LINEA` de `lib/erp/transferencia-doc.core.js`
  dice sólo CÓMO se recibe. En BDI sale de `deposito_minorista` (`depositosEnMotor`).
- Con la llave, «Transferir» ⛔ llama a GN: crea el documento del motor (`transferirEnErp`, `api/_repo-documento.js`) con
  `origen_ref` = `<armado>:t<tanda>`. La tanda guarda `erp: <número>` en vez de `transfer_id`.
- **Armar = transferido** (Bruno, 30-oct): `recibir: 'al_armar'` deja el documento «Recibida» al toque. Con `'en_destino'`
  queda «En camino» y el local lo recibe escaneando en ERP › Stock › Transferencias. ⛔ Está prendido para ninguna línea.
- ⛔ Hay «¿está en Gestión Nube?»: uno trabado se resuelve siempre como «transferir de nuevo», y el reintento retoma el MISMO
  documento por `origen_ref` (⛔ se duplica).
- La lista de esas transferencias es ERP › Stock › Transferencias (`MoverYRecibir unificada`): las de Reposición con lo que
  **faltó armar** (lo pedido que ⛔ salió, en la última tanda) y las movidas a mano.

## La Zebra en el armado (tanda 4, 12-oct-2026)

La Zebra está en la **misma compu** donde Lorena escanea (Darío). Sólo en la Reposición, no en la Devolución.
`components/reposicion/EtiquetasArmado.tsx` + `lib/reposicion/etiquetasExhibir.ts` (puro, `tests/reposicion-etiquetas*.test.ts*`).

- 🔑 **Qué etiqueta sale lo decide el estado de la VARIANTE** (Darío): en la **campaña elegida en
  Configurar** (`campaniaEtiqueta`, el 12-oct «Feria Septiembre 2026») → SÓLO la etiqueta de la
  campaña, con su precio (el dibujo de Etiquetas → Precio de campaña, `dibujoDeCampania`); precio
  regular → precio + formas de pago; en oferta en TN fuera de la campaña → precio rebajado + formas de pago.
  ⛔ Precio de campaña sin confirmar o sin precio: no imprime.
- 🔑 **La campaña de etiqueta por prenda sale completa** (29-dic, reporte cb85b2c1): `pdfDeExhibir` usa `pdfPorPrenda`; antes salía siempre la de
  mesa, sin código de barras. Lo comparte la Caja.
- 🔴 **Con una campaña elegida, si sus precios no se leen ⛔ no se imprime nada**: la prenda saldría
  con el precio regular. Una campaña que terminó también bloquea → cambiarla en Configurar.
- **Impresión rápida**: buscar por nombre / talle / SKU y reimprimir la etiqueta de información de
  producto (código de barras, sin precio), para una prenda mal etiquetada. Una o dos letras sueltas
  son el talle (palabra entera).
- Precios y formas de pago son los de Etiquetas: TN con caché de 30 min, y las formas de pago **de
  esa compu** (se editan en Etiquetas → Precio).
- 🔑 **La lectura de campañas la abre también Reposición** (`api/_liquidacion.js`, `?etiquetas=1`
  GET): quien arma puede no tener Etiquetas. ⛔ La escritura sigue siendo sólo de Etiquetas.
- `campaniaEtiqueta` viaja en `leerRepoConfig` (si no, el próximo guardado la borra).
- ⛔ «feria» en pantalla no: se dice «campaña» (VOCABULARIO §5); en el papel sale el título de la campaña.
- ⏭️ Imprimir de verdad no se ensaya desde una sesión de IA: se prueba en la compu del depósito.

## La alerta «Pedido» (Bruno y Darío, 1-nov-2026)

Desde el Cyber, el Depósito de Zattia suma en Tienda Nube. La venta online sigue descontando del Local: si la prenda estaba
en el depósito, el Local queda en negativo. La lista sigue siendo **una sola, con la suma de todo**, y al escanear la pantalla
dice cuáles van a la **bolsa de pedidos**.

- 🔑 **Cada una dice de qué pedido es** (Darío 15-dic-2026, reporte d8f3ba45: «se confunden de bolsas»; maqueta con OK de Bruno
  16-dic): ícono y `#7761` en la lista, la preparación y los papeles; al escanear, «Pedido #7761: a la bolsa» y **sale sola la
  etiqueta de 50 × 25** (`buildPedidoPdf`) con número, producto y talle. Los números quedan congelados en la preparación
  (casilla «Imprimir la etiqueta de pedido al escanear» en la preparación: viene prendida y la recuerda cada compu, Bruno 16-dic;
  `nros`, uno por unidad de `paraPedido`; si falta alguno, ninguno: mejor sin número que con el de otro).
- 🔑 **Dos pedidos del mismo producto: el más viejo primero** (Bruno 16-dic). Lo que el Local YA tiene cuenta como del más viejo
  (`pedidosDeLoQueSeLleva`): si a la mañana se llevó la de #7758, la de la tarde es de #7764.

- 🔴 **Después del corte el pedido RESERVA y el libro baja recién al ARMAR** (Bruno 16-nov, `esReservaTN`): el Local de una
  prenda pedida que está sólo en el depósito queda en 0, ⛔ en negativo, y la alerta ⛔ salía (25-nov: 0 renglones de pedido
  desde el corte de Zattia, 4 pedidos de retiro esperando hasta 61 h). Desde el 25-nov el Local que cuenta es **el físico MENOS
  lo reservado** (`descontarReservas`, sólo las prendas `reserva` de `pedidos-web`: lo pagado antes del corte ya bajó el libro)
  y los pedidos se leen **siempre** (antes, sólo con algún negativo).
- 🔴 **Lo ya ESCANEADO en Logística ⛔ se resta de nuevo** (Bruno 24-dic-2026: «a veces se transfiere y se pide la reposición de nuevo»). Desde el
  9-dic el libro baja al escanear, pero Tienda Nube sigue diciendo «sin empaquetar»: se descontaba dos veces y la lista volvía a pedir lo ya
  llevado (medido: 23 renglones de más en un mes; #7871). `pedidos-web` manda `fuera` (la vista `tn_pedido_libro`, por pedido y variante) y
  `cruzar` cuenta sólo lo que falta. Sin poder leer la vista ⇒ 502, ⛔ una lista que pide de más callada.
- 🔴 **Lo ya LLEVADO para un pedido ⛔ paga una deuda vieja del Local** (Lorena 30-dic-2026, #7939). Con el Local en −2 por algo viejo, llevar 1 lo
  dejaba en −1 y el pedido se volvía a pedir. `pedidos-web` manda `llevado` (`llevadoAntes`, `api/_repo-al-dia.js`: qué unidad de qué pedido viajó en qué
  T-n, y cuánto debía el Local justo antes) y `sumarDeudaVieja` lo compensa mientras el pedido siga sin preparar. «A revisar» sigue mostrando el negativo.
  Un ajuste posterior de la variante lleva la deuda a 0. Sin poder leerlo pide de más, ⛔ de menos.
- 🔑 **Cuántas = la menor entre el negativo del Local y lo que hay en pedidos sin armar** (`lib/reposicion/paraPedido.ts`).
  Pedido con stock en el Local: se saca de ahí.
- 🔴 **Negativo sin pedido = «A revisar», ⛔ se repone** (Darío, 12-nov-2026; reemplaza «va al perchero» del 1-nov): la prenda
  ya salió por otro lado (venta de la Caja de una que el sistema ⛔ tenía en el Local, pedido armado desde el depósito sin
  transferir). `separarNegativos` sube ese Local a lo que cubren los pedidos (sin pedido ⇒ 0) ANTES de `decidirTodo`, y la
  lista «A revisar» va debajo, sólo en pantalla. Mientras se leen los pedidos o si fallan, el negativo cuenta como antes.
- **Stunned lee los pedidos de SU Tienda Nube** (`action=pedidos-web&linea=stunned`, 12-nov-2026): su venta online también
  descuenta del Local (motor `DEPOSITO_ONLINE`) y su tienda muestra Local + Depósito (`DEPOSITOS_TN`). BDI no lee pedidos.
- Las primeras `paraPedido` dicen **«Pedido: a la bolsa»** (voz «Pedido»), sin alarma ni etiquetas. Las siguientes siguen como
  siempre: «para exhibir» pasa a la primera que va al perchero (`leerCodigo`).
- 🔴 **Hay SKU repetidos** (17 el 1-nov; el corpiño y la bombacha Tayra comparten el suyo): ahí desempatan nombre y talle, y si
  no coinciden no hay alerta.
- Los pedidos se leen al **Iniciar armado**, por `action=pedidos-web` de `repo-armado` (permiso de Reposición: quien arma puede no
  tener la Caja; sólo la prenda y el número, ni clienta ni plata). Si no se pueden leer, la pantalla lo dice y pregunta. Quedan congelados en
  el armado: ⛔ **un pedido cancelado con el armado empezado sigue diciendo «Pedido»**.
- 🔴 **El negativo sale del último sync**: un pedido posterior no avisa. Por eso se actualiza el stock antes de iniciar.
- **Apagado** frena el «llevar», salvo lo vendido: con el Local en negativo se lleva sólo eso (⛔ en BDI). **Todo exhibido** no
  lleva ni eso: un producto que se vende online desde el depósito va con **Cantidad fija 0**.

## Exclusivo online y los grupos de la lista (Bruno, 1-nov-2026)

- 🔑 **Exclusivo online** = se decidió que no se exhibe en el local, pero se vende por la tienda. Es `modo: 'online'` en
  `modosProd` (Configurar → «Exclusivo online»). Objetivo 0: sin venta no aparece, con el Local en negativo lleva sólo lo vendido,
  sus ventas no cuentan y lo que quede en el local se propone devolver. Sin «para exhibir» ni alarma, y apagado no lo frena.
  ⛔ El botón «Agregar los que hoy están sólo en el depósito» no pisa a los que ya tienen otra marca.
- 🔑 **La lista va en grupos: Pedidos · Para exhibir · Reposición**, lo ya vendido primero, en la pantalla, en el lector y en el A4
  (`agruparLista`). Una variante con parte de pedido va entera a Pedidos: «1 para pedido + 2 reposición», y el lector avisa cuál es cuál.
  Con un solo grupo no hay títulos. Los pedidos se leen al abrir, con cada stock nuevo y otra vez al iniciar el armado.

## Sin etiqueta de precio (Darío, 12-oct-2026)

Configurar → «Sin etiqueta de precio»: productos que van a una caja de precio único (las bikinis «todo
a $5.000»). Al escanear, **cada unidad** sale «Con alarma · sin etiqueta de precio» (voz: «Alarma»),
y ninguna sale «para exhibir» ni con botón de etiquetas. ⛔ No cambia cuánto se lleva. Con fecha
«hasta» se apaga sola. Guardado en `ventas.sinPrecio` (`{ pid: { hasta? } }`); la marca viaja en el
pedido congelado (`soloAlarma`), así que un armado empezado antes del cambio no la tiene.

## El correo de las 10:00 (tanda 3, 12-oct-2026)

A las 10:00 abre el local y la reposición tiene que estar ahí (Darío). Un correo a Darío
(`vars.MAIL_REPOSICION_A` lo pisa) con cada armado del día: estado, hora y quién, pedidas /
llevadas / no encontradas, el número de transferencia en GN y **sólo los renglones que no salieron
completos**, con «ya faltó N veces en 14 días».

- `lib/reposicion/correo.core.js` (puro, `tests/reposicion-correo.test.ts`) ·
  `scripts/reposicion-correo.mjs` (sólo lee `repo_armado`) · `.github/workflows/reposicion-correo.yml`.
- ⛔ **Sin la devolución** («por ahora no», Darío 12-oct): el correo es sólo depósito → local.
  El asunto avisa sin iniciar / sin transferir / transferencia **sin confirmar**. Antes de
  Finalizar los números dicen **Escaneadas** (no se movió nada); después, **Transferidas**.
- ⏱️ **La duración** = de «Iniciar armado» a «Finalizar» (`creado_en` → `cerrado_en`): si se abre la
  lista y se empieza a juntar más tarde, la duración sale inflada.
- 📅 **Un correo por marca**: Zattia de lunes a sábado y **BDI de lunes a viernes** (asunto «Reposición
  BDI …»). Una marca sin ningún armado en 14 días no manda correo: así BDI no avisa «sin iniciar»
  antes de estrenarlo. Si una marca falla, la otra sale igual.
  Los feriados no se saltean: ese día llega «sin iniciar».
- Stunned aparece sólo si tuvo un armado ese día: no tiene rutina propia todavía.
- 🔴 **El reloj es de Maketa** (`/api/cron/reposicion-monitor`, 13:00 UTC de lunes a sábado), igual que el parte de la
  mañana: los crons de GitHub de este repo llegan horas tarde.
- Para mirarlo sin mandarlo: `gh workflow run reposicion-correo.yml -f simulacro=true` (sólo el asunto,
  en el registro). 🔴 El HTML ⛔ se sube como artefacto desde el 28-dic-2026: el repo es público. Desde la Mac ⛔ se puede: el `.env` tiene sólo la clave anon de Zattia.

## La foto guardada (12-oct → 25-nov-2026, ya ⛔)

Hasta el 25-nov la pantalla guardaba en la compu la foto del espejo y la renovaba sólo si cambiaba `sync_state`. Desde el
corte de cada línea ese reloj ⛔ se movía: la foto quedaba del día y la hora de «Stock …» mentía. Con la lectura directa
⛔ hace falta: se lee siempre.

## Lo que ya se rompió acá

- 4-sep-2026: «Actualizado» con el stock de ayer → la hora es la del **sync**, no la de la lectura. Desde el 25-nov la
  lectura ES el stock: la hora es `leidoEn`, la del servidor (⛔ la del navegador).
- 14/22-nov → 25-nov-2026: pasado el corte, el espejo se llenaba del ERP pero `sync_state` ⛔ se movía: hora vieja, foto
  sin renovar y «Actualizar stock» de Zattia esperando 10 min para nada. Arreglado leyendo directo.
- `venta_detalles` ordenado sólo por `sale_id` pisaba empates entre páginas: va con desempate único.

## Pendiente

- ▶️ **Parte 2:** la lista de Lorena por correo a administración a las 7:00 (falta la dirección) (el de las 10:00 ya está: ver arriba).
- ▶️ **Parte 3, en tandas** (Darío, 12-oct): ✅ T1 Lorena escanea + transferencia · ✅ T2 Camila
  (devolver) + la limpieza grande · ✅ T3 correo de las 10:00 (⛔ «no estaba» → Conteo: descartado por Darío, 12-oct) · ✅ T4
  (Zebra: etiquetas para exhibir + impresión rápida, ver arriba).
- ▶️ Condiciones de Stunned. ▶️ Ubicaciones del depósito de Zattia (la sección Ubicaciones es sólo BDI).

## Cómo se prueba

`npx vitest run tests/reposicion-ventas.test.ts`. Los papeles se miran **generando el PDF** (A4:
`reposicionPDFFilas` con `compartirODescargarPDF` mockeado; rollo: `armarDevolucion` +
`pintarDevolucion`) y abriéndolo: la geometría no la cubre ningún assert.

## Cambios con envío (18-dic-2026, Bruno, Tablero 2557)

«genera una orden que es el CB … descuenta de local, pero si falta para cumplir repone». Un cambio de Zattia o Stunned ENVIADO A PREPARAR y sin
preparar entra en `action=pedidos-web` como un pedido más, con `numero: 'CB-1001'` (`prendasDeCambios`, lee la base del motor).
- 🔑 Los números son `number | string` (`NroPedido`): el texto es siempre un cambio. Cartel «CB-1001: a la bolsa» y su etiqueta.
- A diferencia de un pedido, va a su bolsa aunque el producto ⛔ sea Exclusivo online (`numerosDeFila`), y se lleva aunque sea la última del
  depósito o un «todo exhibido» (`conLoDeCambios`). 🔒 Con la salida a Logística apagada ⛔ hay ninguno.
- 🆕 **RETIRA EN EL LOCAL (22-dic, Bruno).** La solicitud entra desde que se pide como «CB-1001 · Retira en el local», aunque Logística esté apagada
  para la marca. 🔴 Reserva hasta que la retiran o se cancela, ⛔ hasta que llega: si no, Devolución la mandaría de vuelta.
  Su etiqueta de 50 × 25 dice «CB-1001» grande y «Retira en el local» en su renglón (`tituloEtiquetaPedido`, Bruno 23-dic).
  - Al transferir al local (y cada vez que se abre Reposición) `marcarLlegados` (`api/_erp-retiro-local.js`) marca las que ya están: ahí empiezan los
    7 días. Si dos piden lo mismo, es de la que pidió primero. Si falla ⛔ frena la transferencia: queda en el log y lo levanta la próxima.
  - Devolución muestra lo Exclusivo online en su grupo, arriba. Test: `tests/cambio-retiro.test.ts`.

## Exhibición (BDI, Bruno 23-dic-2026)

«en reposicion tednria que cargarse un grupo que se llame exhibicion en bdi, que es bastante ocasional». Las fundas para la pared del local,
un renglón por LUGAR y de a 1. Vive en `lib/reposicion/exhibicion.ts` (lo puro), `components/reposicion/GrupoExhibicion.tsx` y
`api/_exhibicion-preparar.js` (los cambios). Maqueta: https://claude.ai/artifact/At5PiVonU5wBjcN8T5ZgCg
- 🔑 El renglón lleva `exhib: { ref, lugar, etiqueta }` y su `vid` es `pid_sid_ref`: la misma funda va a varios lugares y además al Local.
  ⇒ ⛔ dar por hecho que el `vid` es la variante: es `pid` + `sid`. `ref` = el id de su cambio en `exhibicion_cambio`.
- 🔴 **Finalizar hace DOS transferencias**, Depósito → Local y Depósito → Exhibición, cada una como una tanda más: el libro reconoce el
  documento por el número de tanda (`<preparación>:t<n>`), y con otro nombre contaría el stock dos veces. Si falla la segunda, la primera
  queda anotada y al reintentar viaja sólo lo de Exhibición.
- 🔴 Los cambios se marcan `preparada` ANTES de mover: un lugar ocupado frena sin haber movido nada. Si el motor dice que no, se sueltan.
- El lugar se pone al cargar o en el Depósito, ⛔ en el Local. Sin lugar se puede enviar, ⛔ finalizar. Sin la etiqueta de ESE lugar tampoco.
- El orden es el de la pared (H → A, izquierda a derecha), siempre al final, y en la preparación ⛔ se reordena mientras se escribe.
- Con la ubicación Exhibición apagada ⛔ hay botón. Con todo vacío, el grupo ⛔ aparece.
- Tests: `tests/reposicion-exhibicion.test.ts`, `tests/reposicion-exhibicion-pantalla.test.tsx` y `scripts/exhibicion-bdi-prueba-pg.mjs`.
