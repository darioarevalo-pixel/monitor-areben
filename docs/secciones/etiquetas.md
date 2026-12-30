# Etiquetas — ficha de sección

Sección `etiquetas`, área `local` — **y desde el 11-sep-2026 la ve también Administración**, por `keys` en `ACCESO_POR_FUNCION` y ⛔ no moviéndole el área (moverla se la sacaba al Local, que es quien la usa todos los días). Imprime las etiquetas de 5 × 2,5 cm de las prendas (Code 128) en
una Zebra, cargando cantidades a mano o escaneando con el lector. Desde el 11-sep-2026 tiene la
pestaña **Precio de campaña**, que escanea contra una liquidación y saca el precio **de la campaña**,
no de Tienda Nube (ver abajo: es la única que no depende de que el precio esté puesto en la tienda). Desde el 17-ago-2026 incluye la
**cola de reetiquetado**: qué prenda hay que volver a etiquetar porque le cambió el precio. Desde el
3-sep-2026 la pestaña de SKU imprime además la **etiqueta de bolsa de 10 × 15 cm**, con los SKU de
todos los colores de un producto juntos. Desde el 9-sep-2026 la **etiqueta de formas de pago** ya no
es sólo de la pestaña de Precio: va detrás de cualquiera de las dos que dicen un número.

## Dónde vive

- `components/etiquetas/` — `Etiquetas.tsx` (944 l.: los seis paneles, el escáner y las dos vistas
  previas) · `useEtiquetasTn.ts` (el catálogo y los precios de Tienda Nube, con caché) ·
  `useColaReetiquetado.ts`.
- `lib/etiquetas/` — `pdf.ts` (el dibujo, **las dos geometrías**) · `core.ts` (precios, filtros, la
  secuencia de impresión, **las hermanas de una bolsa**)
  · `cola.core.js` + `cola.ts` (la regla de la cola) · `tipos.ts` (los tipos **y la tabla de
  metadatos de cada etiqueta**).
- Handler: **no tiene uno propio**. Entra por `api/_liquidacion.js` con `?etiquetas=1` (ver abajo).
- Tabla: `etiquetas_impresas` (`sql/migrate-etiquetas-impresas.sql`), una fila por producto, que se
  pisa en cada impresión. Lee además `liquidacion_bitacora` e `inventario`.
- Tests: `etiquetas-core` · `etiquetas-cola` · `etiquetas-cola-handler` · `etiquetas-pdf` ·
  `liquidacion-etiquetas`, más el candado de permisos en `handlers-autorizacion`.

## ⛔ Lo que comparte con otras secciones

- 🔑 **Desde el 26-nov-2026, en Precio de campaña la de formas de pago sale SÓLO SI CAMBIA** (Bruno, BF: «la de formas de pago si ya
  está actualizada no la cambiaría»). Tilde «Formas de pago: sólo si cambia», prendido por defecto: compara la de la campaña con la que
  arma hoy la Caja para esa prenda (`mismaFormaDePago` + `lineasFpDeCaja`). Sin la Caja leída, sale. Medido el 26-nov: de 1.331 prendas
  de BLACK en el Local, cambian 306 (Liquidar 10/10 y el Buzo Future). Test `etiquetas-fp-si-cambia`.

- 🔑 **Desde el 26-nov-2026, la etiqueta POR PRENDA de Precio de campaña queda registrada** (Bruno, BF: «que haya un registro de que
  reetiquetaron»): se sella con su número, y cuando se aplica la campaña la cola ⛔ la vuelve a pedir si dice el número que quedó y se
  imprimió después del último cambio de rótulo (`etiquetaAnticipada`, `lib/etiquetas/cola.core.js`). ⚠️ Entre imprimir y aplicar, esas
  prendas cuentan en «precio distinto» (la etiqueta dice el de la campaña, la tienda todavía el de antes). La de MESA (feria) sigue sin sellar.

- 🔑 **Desde el 26-nov-2026, Precio de campaña junta las campañas de la misma línea con el mismo rótulo** (`nombreComercial`) en una opción
  más del selector («BLACK ZATTIA · todas juntas»). Bruno: «unificar todas las campañas de black friday en una». ⛔ Se fusionan en la
  Liquidación: están separadas porque la Caja cobra distinto la forma de pago por campaña (BF 15/10, Liquidar 10/10). Cada prenda imprime
  el rótulo y la forma de pago de SU campaña (`rotuloDe`). Núcleo `lib/etiquetas/grupos.ts`, test `etiquetas-grupos`.

- 🔴 **Desde el 26-nov-2026, la parte de una BIKINI 2027 se etiqueta como SU bikini** (Bruno: «escanear una parte cualquiera y que
  salga la etiqueta de su bikini»). Nombre y precio de la bikini, «Corpiño · S» / «Bombacha · M» abajo, y **el código de la PARTE**
  (es lo que escanea la Caja, que después pide la otra). El precio es el que cobra la Caja: `?etiquetas=1&bikinis=1` →
  `conjuntosDeCaja` (`api/_caja-motor.js`) → lista blanca `bikinisParaEtiquetas` (`lib/etiquetas/bikinis.core.js`, ⛔ viaja el
  reparto por costo). Gana sobre TN y sobre el Minorista de la parte. Sólo Zattia. Test: `etiquetas-bikinis`.
  **El buscador la encuentra también por el nombre de la parte** (Bruno, 19-dic): «corpiño», «bombacha maddie», «maddie sky»; por
  palabras, sin importar tildes, ñ ni el «·» (`filtrarVariantes`, campo `parte`, ⛔ se imprime).

- 🔴 **Desde el 18-nov-2026, en las líneas CORTADAS (BDI, Stunned) el precio sale de Areben Gestión, ⛔ de Tienda Nube**
  (Bruno: la etiqueta dice lo que cobra la Caja). `?etiquetas=1&minorista=1` → `minoristaDelErp` (`api/_liquidacion-erp.js`, lista
  blanca `pid`/`local`/`online`) → `conPreciosDelErp` (`lib/etiquetas/core.ts`): Minorista = lo que se cobra (ya sigue a la
  oferta); `online` mayor ⇒ tachado. Un producto de esas líneas sin Minorista sale **sin precio**, ⛔ cae al de TN. Zattia sigue
  con TN hasta su corte. Por qué: desde el corte el producto nuevo nace en el ERP (huérfano para el ETL) y a veces ⛔ está en TN.
  ⚠️ **Exhibición sigue con el precio de Tienda Nube** (recorre el catálogo de TN): en BDI/Stunned puede discrepar y ⛔ ve lo
  que no está en TN — pendiente.

- **El armado de Reposición imprime con estos dibujos** (12-oct-2026, `components/reposicion/EtiquetasArmado.tsx`):
  precio + formas de pago, precio rebajado, información de producto y la de campaña. Por eso
  `FP_DEFAULT` / `claveFormasDePago` viven en `lib/etiquetas/tipos.ts` y `dibujoDeCampania` en
  `useEtiquetasCampania.ts`: una sola definición para las dos pantallas.

- 🔴 **El handler es el de Liquidación.** `?etiquetas=1` es una de sus cuatro llaves y la única que
  además **escribe** (`action:'etiquetado'`). Tocar el gate de arriba de `api/_liquidacion.js` le
  cambia el acceso a gente que no tiene esta sección → leer `docs/secciones/liquidacion.md`.
- 🔴 **La cola se arma leyendo `liquidacion_bitacora`**, o sea que **depende de que todos los
  descuentos entren por el Monitor** (decisión de Bruno del 16-ago-2026). Un precio cargado a mano
  en Gestión Nube no deja evento; lo que igual lo caza es que la etiqueta guarde **qué número dijo**
  (ver abajo).
- 🔑 **La cola también trae lo que cambió de RÓTULO, ⛔ sólo de precio** (Bruno, 10-nov-2026: «ya sea
  por precio o por título, se tiene que reetiquetar» — el Cyber pasó a «OFERTAS» con el mismo precio).
  Editar el nombre comercial o los renglones de abajo de una campaña sella `datos.rotuloDesde`
  (`renombrar` con `reetiquetar: true` lo sella a pedido) y `conCambioDeRotulo` le corre el `cuando`
  a las prendas que **siguen puestas** ahí. La cola dibuja el rótulo de la campaña de cada prenda
  (`rotuloPromoDe`), ⛔ para todas: sólo las de **etiqueta por prenda** (hoy, el Cyber).
- 🔑 **Escanear en la cola imprime siempre** (10-nov-2026): la cola es por PRODUCTO y escanear lo da
  por hecho ⇒ la 2ª talla, o reescanear la que no salió, rebotaba con «no está en la lista».
- **El resto que la cola descarta va al chequeo de exhibición**: `sinEtiquetar()` lo consume
  `components/exhib/Exhib.tsx` con `sospechososNoExhibidos` (`lib/exhib/core.ts`).
- ⚠️ **Para Zattia se fusiona el catálogo de Stunned y en Exhibición no** ⇒ un producto de Stunned
  se etiqueta con precio y en el control de exhibición sale «sin precio en Tienda Nube».

## Reglas que el código no dice

### 🎪 Precio de campaña — la pestaña que etiqueta ANTES de aplicar (11-sep-2026)

Pedido de Bruno, armando la feria de Zattia: *«pensar en etiqueta una sección de carga automática de
etiqueta en etiqueta libre, y que sea escaneo y que imprima la etiqueta de feria de ese producto, que
venga vinculada con los precios definidos en monitor»*.

- 🔴 **Es la ÚNICA pestaña donde el precio ⛔ no sale de Tienda Nube, y no es comodidad.** La regla de
  toda la sección —«la campaña dice *cuáles*, TN dice *a cuánto*»— supone que el precio ya está puesto
  en la tienda. **En una feria de local no lo está y ⛔ no lo va a estar**: las prendas se **ocultan**
  en Tienda Nube justo para que el precio de remate no se publique online. Preguntarle a TN ahí no
  devuelve un precio viejo: devuelve el del sale anterior, o nada.
  ⇒ **etiquetar deja de depender de aplicar**, que era lo que ataba las 1.282 prendas del local al
  único día del switch.
- 🔑 **Entra por la MISMA llave** (`?recurso=liquidacion&etiquetas=1`), con `&precios=1`: el permiso
  es el que el local ya tiene. Lo que viaja lo arma `preciosAEtiquetar` (`api/_liquidacion.js`) y es
  **lista blanca de cuatro campos** — `pid`, `nombre`, `precio`, `firme`. 🔴 **La foto congelada del
  ítem trae costo, markup, margen y ventas, y la feria se vende AL COSTO**: un `select` en vez de la
  lista blanca publica el margen de la casa. Mismo criterio que `listaParaMarketing`
  (`lib/precios/core.core.js`), de donde se **importan** `ESTADOS_VISIBLES` y `esFirme` en vez de
  copiarlos: dos definiciones de «firme» que se separen dejan a una etiquetando lo que la otra
  todavía no aprobó.
- 🔑 **`firme` viaja y ⛔ no se esconde, y los provisorios NO se imprimen por default.** Un `definido`
  es un precio que nadie revisó: cambiarlo lo devuelve a la cola. **Una etiqueta de más ⛔ no es
  trabajo de más: es trabajo que hay que DESHACER** —ir a sacarla de la percha—, que es el costo que
  Bruno nombró el 10-sep sobre la orden de etiquetado. La tilde está y arranca apagada, con la
  cuenta de cuántos hay sin revisar al lado.
- 🔑 **⛔ NO anota la etiqueta como hecha** (`etiquetas_impresas`). La cola compara lo que dice la
  etiqueta contra el precio de **Tienda Nube**; sellar acá el precio de campaña —que en TN ⛔ no está,
  porque la prenda se oculta— marcaría las 1.282 como «desactualizadas» al instante. Una etiqueta de
  feria ⛔ no es un reetiquetado: es una etiqueta paralela que se saca cuando la feria termina.
- 🔑 **La etiqueta es SÓLO EL PRECIO, sin nombre** (decisión de Bruno). En una feria de mesas la
  prenda ⛔ no lleva su propia ficha: lleva el número de la mesa. Por eso dibuja con `buildLibrePdf`
  y ⛔ no con `buildEtiquetasPdf`, y por eso **cualquier etiqueta de esa mesa sirve para cualquier
  prenda de esa mesa** ⇒ imprimir de más es gratis, pegar de más no. El código de barras es una
  tilde aparte, para el caso en que la etiqueta tape la que la prenda ya tiene.
- ✅ 🔑 **LA PREVIA ES EL PDF DE VERDAD, Y LAS DOS SALEN DE LA MISMA FUNCIÓN** (Bruno, 11-sep-2026:
  *«no puedo ver la previsualización de la etiqueta»*). `dibujo()` arma el objeto que consume
  `buildLibrePdf`, y lo usan **la previa y las dos formas de imprimir**. Una previa armada aparte se
  ve linda y **miente** el día que alguien toca una de las dos. Dibuja **el último precio que salió**
  —⛔ no un ejemplo inventado—, para poder compararla con el papel que se tiene en la mano, y con
  **una sola copia**: dibujar 176 páginas para mirarlas cuesta lo mismo que imprimirlas.
  ⚠️ De paso, `PreviaPdf` acepta ahora `Promise<Pdf | null>`: la etiqueta **libre** vuelve `null`
  cuando no tiene ni texto, ni barras, ni precio — el cuerpo ya lo contemplaba y **el tipo no lo
  decía**.
- ✅ 🔑 **EL DISEÑO DE LA ETIQUETA VIVE EN LA CAMPAÑA, CON LAS CONDICIONES DEL EVENTO** (idea de
  Bruno, 11-sep-2026: *«no estaría mal pensar en que la edición de la etiqueta esté en la campaña con
  las condiciones del evento»*). Se edita en **Liquidación → Editar campaña → 🏷️ La etiqueta de esta
  campaña**, y tiene tres cosas: el **título** y su cuerpo, los **renglones debajo del precio** —
  «EFECTIVO · TRANSFERENCIA», hasta 3 — y el **tamaño del precio** (8 a 30 pt, default 15).
  🔴 **Es el lugar correcto porque las condiciones son del EVENTO, ⛔ no de la máquina que imprime.**
  Va en ~1.800 etiquetas y tiene que ser una sola: guardado por computadora, dos personas etiquetando
  desde dos lugares cuelgan carteles distintos y ⛔ nadie se entera hasta que las prendas están en la
  mesa. Por eso en la pestaña de Etiquetas el diseño **se ve y ⛔ no se edita**, y el cartel lo dice.
  🔑 **Lo normaliza `lib/liquidacion/etiqueta.core.js`, que es LISTA BLANCA**: esto se DIBUJA en un
  PDF, así que un `tam` que no existe, treinta renglones o un texto de dos mil caracteres ⛔ no rompen
  ninguna pantalla — se ven cuando ya salieron doscientas etiquetas mal. Y devuelve **siempre el
  objeto completo**, también para una campaña vieja sin nada guardado: ésa tiene que seguir dibujando
  exactamente la etiqueta de siempre (`tests/liquidacion-etiqueta-campania.test.ts`).
- 🔑 **Poner texto DEBAJO del precio ⛔ no fue una geometría nueva.** `buildLibrePdf` apila los
  bloques en el orden en que se empujan a `ops` y centra el conjunto ⇒ alcanza con empujar esas
  líneas **después** del bloque del precio. Eso es `lineasAbajo`; el cuerpo del número es
  `tamPrecio`. Los dos son opcionales y vacíos por default, así que **la cinta de paridad ⛔ no se
  movió** — lo que la protege es justamente eso.
  ⚠️ **`tamPrecio` ⛔ no se acota al alto de la etiqueta.** Con título, precio grande y tres renglones
  abajo el conjunto se pasa de los 25 mm y sale cortado. **El freno ⛔ no es una cuenta escondida: es
  la previa**, que dibuja este mismo PDF y está en las dos pantallas.
- ✅ 🔑 **EL NOMBRE COMERCIAL DE LA CAMPAÑA ES LO QUE SALE IMPRESO** (Bruno: *«me gustaría poder
  ponerle nombre comercial al evento así la etiqueta sale con ese título»*). Campo nuevo
  `nombreComercial` en `liquidaciones.datos`, que se carga en **Liquidación → Editar campaña**.
  🔑 **Es OTRA COSA que `nombre`**, y por eso son dos campos: el interno tiene que identificar la
  campaña dentro de seis meses («Feria Septiembre 2026»); el comercial tiene que entrar en 5 × 2,5 cm
  y decirle algo a quien tiene la prenda en la mano («FERIA ZATTIA»). Se recorta a **40** para que
  `splitTextToSize` ⛔ no lo parta en tres renglones y le coma el lugar al precio.
  🔴 **Vive en la CAMPAÑA y ⛔ no en cada máquina**: va impreso en ~1.800 etiquetas y tiene que ser
  uno solo. Dos personas etiquetando desde dos computadoras con un cartel distinto es el modo de
  falla que ⛔ no se ve hasta que las prendas están en la mesa.
  📌 **Vacío es válido y es el default**: la etiqueta sale sólo con el precio, que es como se decidió
  la feria de mesas.
- 🔴 **Y la lista de campañas vacía ⛔ no decía por qué** (lo cazó Bruno el 11-sep: *«listan las
  campañas pero no se ve ninguna»*). El selector se dibujaba con su «Elegí una campaña…» aunque
  adentro hubiera **cero**, así que una lista sana vacía se veía igual que una rota. **Medido: BDI
  tiene 0 campañas vivas y Zattia 2** ⇒ el caso más probable es el **selector de marca**. Ahora,
  sin campañas, el selector ⛔ no se dibuja y el cartel nombra las dos causas: la marca, y que una
  campaña en **borrador** ⛔ no entra aunque tenga los precios decididos (`ESTADOS_CAMPANIA_VIVA`).
- 🔑 **La TIRADA POR MESA: escribir la cantidad e imprimir, sin escanear** (Bruno, 11-sep-2026:
  *«también un casillero para poder escribir la cantidad y poder imprimirlas, sin necesidad de
  escanear»*). Es el caso del **depósito**, donde escanear ⛔ no aporta nada: la prenda está en una
  bolsa y la cuenta ya viene hecha de afuera —la orden del día 1 son **3 tiradas: $4.990 × 176,
  $12.990 × 70, $14.990 × 28**—, así que lo único que hay que decir es «de esta mesa, tantas».
  ⚠️ **Y por qué no alcanza con la pestaña Libre**, que ya imprime precio + copias: ahí el precio se
  **tipea**. Un dedo de más en un `$4.990` sale igual de lindo y nadie lo ve hasta que está colgado
  en la mesa. Acá las mesas son las de la campaña y ⛔ no se puede inventar una. El casillero se
  **vacía al imprimir**: dejarlo cargado es cómo se imprime la misma tirada dos veces.
- 🔑 **Las COPIAS por escaneo son lo que hace que esto entre en un día.** El local de Zattia tiene
  **294 modelos y 1.282 prendas**: 4,4 prendas por modelo, todas a la misma mesa ⇒ se escanea **una
  prenda por modelo** y se piden las copias que tenga. 294 escaneos, ⛔ no 1.282.

- ✅ 🔑 **POR PRENDA: la etiqueta completa + la de formas de pago CON SUS MONTOS** (Bruno, 30-oct-2026,
  Cyber de Zattia): *«el cartón del exhibido tiene dos etiquetas […] si la de formas de pago va a
  cambiarse, la de arriba también»*. Se prende en **Liquidación → Editar campaña** (`porPrenda`,
  con `pctEfectivo` y `cuotas`) y la pestaña cambia: cada escaneo imprime **de a pares** —la de
  precio rebajado (lista tachada + precio de campaña, nombre, talle, barras) con el nombre comercial
  a la izquierda y las condiciones («EFT/TRANSF») bajo el precio, y detrás la de formas de pago—.
  Las tiradas por mesa desaparecen: cada etiqueta es de UNA prenda.
  🔑 **La de formas de pago es el MISMO dibujo de siempre** (`drawFP`, título + renglones normales)
  con los renglones en pesos de esa prenda: `formasDePagoDePrenda` (`lib/etiquetas/core.ts`). El
  precio de la campaña ES el de efectivo; tarjeta = `redondear90(precio ÷ (1 − pct))`, la cuenta que
  armó CYBER MONDAY ONLINE ⇒ el número de tarjeta del cartón es el de la tienda.
  ⚠️ `lista` entró a la lista blanca de `preciosAEtiquetar` (el precio público, para tacharlo).
  ⚠️ Con el encabezado alto, el SKU en texto **se cae si no entra** (`skuSiEntra`): las barras quedan.

🔴 **POR QUÉ ESTO Y NO LAS DOS ALTERNATIVAS OBVIAS — medido el 11-sep-2026 sobre el local de Zattia:**

- **«voy con las 17 tiradas y saco prenda por prenda»**: **el perchero ⛔ no ordena por mesa.** Los
  380 TOP del local caen en **13 mesas distintas**, los SWEATER en 9, las MINI en 6 ⇒ en un perchero
  de tops hacen falta casi todas las pilas a la vez. De 28 familias, sólo 9 caen en una sola mesa y
  entre todas son 78 prendas de 1.282.
- **«leo el precio que la prenda ya tiene y lo convierto»**: ⛔ **esa tabla no existe.** El precio de
  hoy determina la mesa sin ambigüedad en el **26%** de las prendas y el de lista en el **28%** — una
  regla de conversión se equivocaría en tres de cada cuatro.
- ⇒ **la consulta por modelo es inevitable.** Lo que hace la pestaña es que **la consulta y la
  etiqueta sean el mismo acto**: se escanea, sale el número, y ⛔ no hay ninguna pila que elegir.


- 🔑 **La pestaña de SKU etiqueta BOLSAS, no prendas** (Bruno, 3-sep-2026). El depósito guarda una
  bolsa por color y cada una lleva su SKU pegado, así que un producto de cuatro colores son cuatro
  etiquetas — y hasta ese día había que escanear las cuatro. `hermanasDe` convierte un escaneo en
  todas, y `conStock` decide cuáles arrancan tildadas. ⚠️ **La lista de hermanas NO sale de
  `variantesEtiquetables`**: ésa filtra por código de barras, que hace falta para *escanear* y no
  para la etiqueta de SKU, que no dibuja barras — filtrarlo escondía la bolsa de un color sin código.
- 🔑 **En la etiqueta de 10 × 15 manda el SKU y el nombre es el pie** (Bruno: *«el depósito se ordena
  por SKU»*). Los SKU arrancan en 46 puntos y bajan de a uno hasta entrar a lo alto y a lo ancho; el
  nombre del producto va abajo, en cuerpo fijo y gris, sólo para confirmar que la bolsa es la
  correcta. ⛔ **No lleva código de barras**: con cuatro SKU adentro no se sabría cuál se escanea.
- 🔑 **En Zattia la pestaña se llama «Bolsa» y la de 10 × 15 dice el CÓDIGO DE PRODUCTO, ⛔ no los SKU
  con su color** (Bruno, 6-oct-2026). Arriba va la clave (`RBT-0137`, el SKU sin color) grande, abajo
  sus barras para «Ubicaciones depósito» y el nombre. La mayoría de las bolsas mezcla colores: listarlos
  obligaba a reimprimir cada vez que la bolsa se rearmaba. Sale **una hoja por producto**, sin
  `repartirSku`. **BDI no cambia**: sigue con los SKU y sin barras (ahí un producto de GN puede juntar
  dos claves).
- 🔑 **El orden de la de código es código · barras · nombre, centrado a lo alto** (Bruno, 6-oct-2026):
  las barras **pegadas al código y de 28 mm** —el lector se apunta adonde se mira y la altura perdona el
  ángulo y la bolsa arrugada; el borde de abajo es el que se dobla— y el nombre en **18 pt negrita**,
  que se lee sin acercarse. Es `dibujarBolsaClave`; la de BDI sigue en `dibujarBolsa`.
- La misma etiqueta de código sale también en **80 mm** desde la Caja (`lib/etiquetas/bolsa80.ts`, ficha `caja.md`): si cambia lo que dice una, cambia la otra.
- 🔑 **Los SKU de más se reparten PAREJO entre las etiquetas, no llenando la primera**
  (`repartirSku`). Cortando de a seis, diez colores daban una hoja apretadísima y otra con dos SKU
  enormes: la misma bolsa con dos etiquetas que no se parecían en nada.
- 🔑 **Escanear imprime y recién después se puede elegir**, y es a propósito. Toda la sección es
  «escaneá y ya está»; una lista para tildar en cada escaneo le sacaba al escáner justo lo que vino a
  ahorrar. El panel de la bolsa **queda en pantalla después de imprimir** con los colores tildados,
  así que corregir es cambiar un tilde y reimprimir, sin ir a buscar la prenda de nuevo. La tilde
  «elegir antes de imprimir» invierte el orden y **arranca apagada**.
- ⚠️ **Las tres tildes de la bolsa son de la pestaña de SKU y viven en `localStorage` por marca**
  (`monitor_eti_sku_cfg_<marca>`), con `CONFIG_SKU_DEFAULT` delante al leerlas: un guardado viejo al
  que le falte una tilde la dejaría `undefined` y convertiría el checkbox en no controlado.
- ⚠️ **Juntar colores es cosa del ESCÁNER, no de las cantidades de la tabla.** Ahí cada renglón es
  una variante y su número, así que con la etiqueta grande la cantidad son **copias de la misma
  bolsa**. El tamaño sí manda en las dos.

- 🔑 **La etiqueta de formas de pago va con el PRECIO, no con la pestaña** (Bruno, 9-sep-2026).
  Nació en «Precio» y la condición `modo === 'loc'` estaba escrita en tres lugares —la tilde, el
  botón de imprimir y el escáner—, así que una prenda **en oferta** no la tenía: justo el caso en
  que el cliente pregunta en cuántas cuotas. La regla es una sola función, `admiteFormasDePago`
  (`tipos.ts`), y dice `loc` y `promo` ⇒ con eso queda también en **«Para reetiquetar»**, que dibuja
  con `promo` y elige prenda por prenda (el escáner la consulta con `modoV`, el modo de *esa* prenda,
  no el de la pestaña). ⛔ Información de producto y SKU quedan afuera: no dicen ningún número.
  Lo ata `tests/etiquetas-core.test.ts`.
- 🔑 **El editor 💳 sigue viviendo en «Precio», y en las otras dos aparece con la tilde puesta**
  (Bruno: *«solo cuando se selecciona y se tilda el casillero»*). En Precio va siempre porque ahí
  está la **única** puerta para imprimir formas de pago sueltas («Imprimir solo formas de pago…»), y
  esconderla detrás de la tilde sacaría una función. ⚠️ **Las líneas son una sola para las tres**
  (`fpLines`, guardado arriba): editarla desde Precio rebajado cambia también la de Precio.

- 🔑 **Las etiquetas se llaman por lo que DICEN, no por dónde se pegan** (Bruno, 16-ago-2026):
  información de producto · precio · precio rebajado · SKU · libre. «Depósito» y «Local» eran
  ubicaciones y ninguna línea de código dependía de dónde está la prenda. La tabla `ETIQUETA` de
  `lib/etiquetas/tipos.ts` es el único lugar donde eso se escribe — antes estaba en tres, ya
  desincronizados, y un cuarto (`lib/nav.datos.ts`) que ni conocía dos de las pestañas. Los ata
  `tests/etiquetas-core.test.ts`. ⚠️ **Queda un quinto, y es de toda la app**: el subtítulo de la
  pantalla sale del mapa de `lib/nav.ts`, que no se unificó porque son las 40 secciones. Al cambiar
  cómo se llama algo acá, ese renglón se toca a mano — se descubrió en prod, diciendo todavía
  «depósito, local, promo y SKU».
- 🔑 **Hay DOS ejes y estaban colapsados en uno**: `ModoEtiqueta` es **el dibujo**; el `Slot` es
  **sobre qué prendas**. La cola es el caso que lo prueba: no tiene dibujo propio —usa los que ya
  están, y elige **prenda por prenda** con `modoDe`, porque mezcla las que entran a una oferta con
  las que vuelven a precio de lista.
- 🔴 **El contador decía 30 y la lista salía VACÍA** (medido en prod el 3-sep-2026: Zattia 30, BDI
  18, las dos con la tabla en cero). La cola usa el **dibujo** `promo`, y la pantalla leía eso como
  «mostrá sólo lo que hoy está rebajado en Tienda Nube» ⇒ la prenda a la que se le **sacó** la
  oferta —la mitad de la razón de ser de la cola— desaparecía de la lista, y el local no tenía cómo
  saber cuál buscar. Los dos ejes otra vez: **el dibujo no elige la lista**. La regla vive en
  `variantesAListar` (`lib/etiquetas/core.ts`) con la campaña como **parámetro obligatorio**, y el
  mismo error frenaba el **escaneo** (`modoV`, el modo de esa prenda y no el de la pestaña): escanear
  una prenda que volvió a lista contestaba «no está en promoción». La pestaña además contaba **una
  sola de las dos puertas**, así que se quedaba sin número justo cuando todas entraban por la otra.
- 🔴 **Y la cola leía sólo las primeras 1.000 filas de cada tabla, sin avisar** (3-sep-2026): las
  tres consultas del bloque `&cola=1` salían sin paginar en un archivo que ya importaba `leerTodo`
  para las otras nueve. Medido en prod: el inventario de Zattia son **3.892 filas** y el mapa de
  stock llegaba con **256 productos de 734** ⇒ las otras 478 se leían «sin stock» y se descartaban,
  acá y en la comparación de números del navegador. Lo destapó Bruno cambiándole el precio a **MINI
  BLUSH** —17 unidades en el Local— y no verla aparecer. ⚠️ **El mock del test devolvía todas las
  filas**, así que el corte no existía para el CI: ahora `tests/etiquetas-cola-handler.test.ts`
  corta en 1.000 como PostgREST y pagina de verdad en `range`.
- 🔑 **La cola pregunta «¿lo que dice el cartelito es lo que el cliente paga HOY?»**, no «¿hubo una
  campaña?». Arrancó comparando fechas contra la bitácora y Bruno preguntó *«¿y si cambia el precio
  de lista?»*: ahí se vio el agujero, porque el de lista se carga a mano en GN sin dejar rastro. Por
  eso la etiqueta guarda **el número que dijo** (`precio`, `precio_lista`) y la comparación se hace
  **en el navegador**, que es donde vive el precio de Tienda Nube.
- 🔴 **Y la prenda SIN oferta volvía a la cola al segundo de imprimirla, para siempre** (3-sep-2026).
  El sello guarda `precioLista: null` cuando la etiqueta no tacha nada, y el precio de hoy trae
  `lista = aCobrar` en ese mismo caso ⇒ comparar el `null` crudo daba **siempre distinto**. Medido en
  prod: **las 118 «por número» de Zattia eran todas esto** —118 de 118 con el mismo número en la
  etiqueta y en la tienda— y la lista crecía con cada impresión. La comparación normaliza:
  `listaSello = precioLista ?? precio`. ⛔ Arreglarlo del lado que ESCRIBE no alcanzaba: los 397
  sellos ya guardados tienen el `null` adentro.
- 🆕 **Y se compara también contra el espejo de Gestión Nube** (Bruno, 3-sep-2026: *«comparalo también
  contra el espejo de GN»*). La cola pregunta por el precio de **Tienda Nube**, que es lo que el
  cliente paga, así que un precio cargado en GN que todavía no propagó no la despierta.
  `preciosDesalineados` lista los que **los dos lados no cuentan igual**. 🔴 **Va como AVISO y ⛔ no
  como filas para imprimir**: la etiqueta se dibuja con el precio de la tienda ⇒ imprimir no arregla
  el desacuerdo y la prenda volvería a acusar mañana (el mismo ciclo del `precioLista: null`). Se
  arregla emparejando el precio en uno de los dos lados. 📌 **Medido antes de escribirlo**: GN y la
  tienda coinciden en el **99,4 %** (Zattia 494 de 495 con stock, BDI 215 de 218) ⇒ lo que salga es
  señal, no ruido. ⚠️ El espejo de GN se refresca **una vez por día**: es una lista para mirar, ⛔ no
  un semáforo.
- ⚠️ **Un sello sin número no acusa a nadie.** Las 262 filas del sellado inicial (17-ago) no tienen
  precio: ahí manda la fecha. Con el `null` contando como «distinto», sellar no habría servido.
- 🔑 **Reimprimir es libre y no avisa nada** (caso «se trabó la impresora»), y **de la cola sale sólo
  el que se queda sin stock**: ⛔ sin corte por tiempo, que esconde al rezagado. Se puede sacar a
  mano con «ya está», que se guarda como `ya_estaba`, no como `impresa`.
- 🔴 **La etiqueta de precio con precio 0 imprimía la de información, en silencio.** El dibujo
  decide con `precio > 0` y se caía a la otra rama: salía una etiqueta linda, sin precio, y la
  prenda quedaba en la percha sin número. Lo frena `partirPorPrecio` (`core.ts`), que además
  **nombra** cuáles — «3 de 40 no salieron» obliga a revisar las 40.
- 🔑 **El precio que se imprime es el del chequeo de exhibición** (`precioDeGondola`): una promo que
  **no es menor** que la lista no es oferta. Antes acá ganaba `promo_price` siempre, así que con una
  promo vieja arriba de una lista nueva **se imprimía un precio más caro que el de lista** y las dos
  pantallas se contradecían sobre el mismo producto. ⛔ De las ocho reglas de precio del repo se
  unificaron **sólo estas dos**; las otras seis cambian números que la gente ya usa.
- ⚠️ **El precio tachado y el nuevo pueden venir de fuentes distintas**: el tachado tiene respaldo al
  espejo de Supabase (hasta ~30 h viejo) y el nuevo sale de TN en vivo.
- 🔴 **El caché de precios de TN tiene vencimiento de 30 minutos** (`TTL_PRECIOS_MS`) y la pantalla
  dice de cuándo es el precio que va a imprimir. Sin eso, con todos los descuentos entrando por el
  Monitor, se cambia un precio y la pestaña de al lado sigue imprimiendo el viejo, en silencio.
- ⚠️ **La geometría de 5 × 2,5 no se toca.** Esos milímetros y cada constante salen en una Zebra real
  y el archivo es un port byte-fiel del legacy. ⚠️ **La de 10 × 15 (`BOLSA`) es otra cosa**: nació
  acá el 3-sep-2026 y sí se puede ajustar, con el diff de la cinta delante. Los tres dibujos con barras comparten un solo cuerpo
  (`dibujarCuerpo`) desde el 17-ago; lo que cambió es dónde está escrito, no un milímetro.
- ⚠️ **En jsPDF el corte de línea depende de la fuente activa** ⇒ el `setFont` va **antes** del
  `splitTextToSize`. Medir en normal y escribir en negrita parte el nombre en otro lado.

### 💳 La de formas de pago de «Para reetiquetar» sale de la CAJA (10-nov-2026)

Bruno, desarmando el Cyber de Zattia: *«tiene que ser la misma configuración que armamos con la de
precios de campaña, que viene con el dto en efectivo y en transferencia, después las otras se marcan
en caja»*.

- 🔴 **El problema:** la de formas de pago era texto escrito a mano y guardado EN CADA COMPU
  (`claveFormasDePago`), y la Caja cobra con su propia config. El 10-nov ya ⛔ coincidían: la
  etiqueta ⛔ decía el débito 10 % que cobra la Caja. Cambiar un % en la Caja ⛔ movía una sola etiqueta.
- 🔑 **Ahora, en la cola, los % los decide la Caja con SUS funciones** (`lib/etiquetas/fpCaja.core.js`
  importa `pctDeMedio` e `idsDeFeria` de `lib/caja/core.core.js`, ⛔ una copia): la prenda con % de
  campaña (`pctDePrendas`) lleva el de la campaña; la de feria, 0 (su precio ya es el final); el
  resto, la cuenta normal de efectivo y la de transferencia en uso. Renglones: «FORMAS DE PAGO» +
  «3 cuotas sin interés» + «N% OFF Transferencia» + «N% OFF Efectivo», el dibujo y orden de
  `fpDescuentos` de la campaña. 🔑 **Las 3 cuotas SON del precio de lista** (Bruno: *«el precio de
  lista es con 3 cuotas»*; en la Caja, la cuenta de crédito normal «Nro 1 o 13»), pero ⛔ hay un dato
  que diga «3» ⇒ `CUOTAS_SIN_INTERES`. Débito y crédito con descuento ⛔ van: se resuelven en el mostrador.
- 🔑 **Viaja con la cola** (`?etiquetas=1&cola=1` ⇒ `fpCaja`), con el permiso de Etiquetas: la
  Caja ⛔ se le abre a quien no la tiene. Son % que ya están impresos en el local: ⛔ plata.
- 🔑 **La prenda de cada etiqueta de formas de pago es la que va JUSTO ANTES** (`ctx.fpDe` en
  `buildEtiquetasPdf`); los `lineas` propios del label (los de una campaña) mandan. ⛔ Toca geometría:
  la cinta de paridad ⛔ se movió.
- 🔴 **Sin la Caja leída, la cola carga igual y lo dice en ROJO** (`fpCajaError`): sale la de la compu
  y nadie lo notaría mirando el papel. Con reglas comerciales prendidas el % por prenda ⛔ se anticipa
  (lo arma el motor con la venta entera): va el de la tienda y la cabecera lo avisa.
- ⚠️ Las otras pestañas (Precio, Precio rebajado) siguen con el texto de la compu: lo pedido fue la cola.

### 📋 La lista de la campaña, abajo del escaneo (12-sep-2026)

Pedido de Bruno: *«en el mismo lugar donde se imprime la etiqueta se pueda ver abajo los productos
confirmados con precio sale»*.

- 🔑 **Contesta otra pregunta que el escáner.** Escanear contesta «esta prenda que tengo en la mano,
  a cuánto»; la lista contesta **«¿está en la feria?»** y **«¿a qué mesa va?»** sin la prenda
  delante: desde el mostrador, con el lector ocupado, o cuando la etiqueta ya está puesta y lo que
  hace falta es el precio para cobrarlo.
- 🔑 **⛔ No cuesta una consulta más ni un campo más.** Son las mismas filas que la pestaña ya bajaba
  para poder escanear (`camp.porPid`), y siguen siendo las cuatro de la lista blanca de
  `preciosAEtiquetar` — pid, nombre, precio y `firme`. **Costo, margen y ventas ⛔ no viajan**, que
  es justo lo que deja tener esto abierto en el local.
- 🔑 **Las unidades salen del espejo (HOY), ⛔ no de la foto congelada del ítem**: la de la Feria
  Septiembre es del **6-sep**, y quien mira la lista está por bajar mercadería del depósito.
- 🔑 **La búsqueda es `filtrarVariantes`, la MISMA del resto de Etiquetas** (nombre, SKU o código).
  Dos búsquedas separadas es la forma de que con el mismo texto una encuentre y la otra no.
  ⚠️ Se le suma el nombre del ítem porque un producto **sin** variantes con código ⛔ no está en
  `vars` —`variantesEtiquetables` filtra las que no tienen barcode— y por código no aparecería nunca.
- 🔴 **La lista ⛔ no se corta** (mismo criterio que la pestaña de Liquidaciones): acá la lista *es*
  la respuesta a «¿qué entra y a cuánto?», y un «refiná la búsqueda» esconde justo la prenda que se
  vino a consultar.
- 🆕 **Foto y filtro por categoría (12-sep, mismo día)**: *«me gustó, que tengan foto de producto, y
  algún filtro para que se pueda ver por categoría»*.
  - **La foto obligó a tocar la lista blanca**: `preciosAEtiquetar` ahora manda **`imagen`** —la URL
    pública de la tienda, la misma que ya viaja a Precios de Marketing—. Son **cinco** campos y
    ninguno es el costo; el test fija la lista entera, así que no crece sin que alguien lo decida.
    ⚠️ **Viaja `null`, ⛔ no `undefined`**: `undefined` desaparece al serializar y la pantalla no
    podría separar «no tiene foto» de «el campo no llegó». 📌 En la Feria Septiembre son **36 de 339
    sin foto**, y ⛔ no es un agujero del snapshot: **tampoco la tienen hoy en Tienda Nube**.
  - **La categoría es `tipoDePrenda` IMPORTADA de Liquidación** (la primera palabra del nombre), la
    misma que usa la grilla de Productos y la orden de etiquetado del sábado. Dos definiciones de
    categoría que se separen dejan al local filtrando por una cosa distinta de la que dice la hoja
    que tiene en la mano. En la feria da **30 categorías**: TOP 80, BABY 28, SWEATER 28, SHORT 25…
    ⚠️ **`BABY` es «BABY TEE» y `FADE` es «FADE #002»** — la heurística es la primera palabra y ⛔ no
    una taxonomía; el nombre real sigue en cada fila.
  - Cada opción del desplegable **dice cuántas trae**: un menú de 30 nombres sin número ⛔ no deja
    elegir por dónde empezar, que es justo la pregunta de quien encara el perchero.
- 🔑 **La lógica vive en `lib/etiquetas/core.ts`** (`productosDeCampania`, `filtrarProductosDeCampania`, `categoriasDeCampania`)
  y se testea sola: **8 mutantes, 8 muertos**. 🔴 Uno de ellos —«no ordena por nombre»— **sobrevivió
  al primer intento**: con pids que parecen índices (`492904`), `Object.values` ya los devuelve
  ordenados por número, así que el fixture pasaba solo. El test ahora lleva un producto real con el
  pid más alto y el nombre primero del abecedario (BODY ORIANA, 941566).

## Lo que ya se rompió acá

- 🔴 **La pestaña «🏷️ Liquidaciones» mostraba CERO justo el día que más hay para etiquetar.** Al
  sacar la oferta, cada ítem vuelve de `aplicado` a `confirmado`, y la lista sólo tomaba `aplicado`;
  y si además se cerraba la campaña, `cerrada` no está en `ESTADOS_CAMPANIA_VIVA` y ni aparecía en
  el selector. La reemplazó la cola.
- 🔴 **La primera escritura de la llave de Etiquetas.** Hasta la cola, la garantía era «Etiquetas es
  sólo GET». Marcar una etiqueta es un POST ⇒ la reemplaza que `escribeEtiquetado` pida **dos
  condiciones a la vez** (`?etiquetas=1` **y** `action:'etiquetado'`) y corte con `return` antes de
  mirar ninguna otra.
- ⚠️ **La vista previa de formas de pago mentía**: era HTML con tamaños en px contra un PDF en pt.
  Ahora las dos previas de la pantalla son el PDF real, por `PreviaPdf`.
- ⚠️ **Y la de formas de pago existía sólo para la mitad de los casos**: ver la regla de arriba.

## Pendiente

- 🔴 ⛔ **La etiqueta de bolsa no se imprimió nunca de verdad.** El dibujo se miró en PDF (jsPDF real,
  no el doble de los tests) y entra bien con uno, cuatro y seis SKU, pero **falta el rollo de 10 × 15
  en la impresora**: que Bruno escanee una prenda con las dos tildes prendidas y vea salir la hoja.
  Como el resto de la sección, eso no lo puede ejercer una sesión de IA (`autoPrint` abre el diálogo
  del navegador).

- 🔴 ⛔ **NADA de la cola se ejerció a mano.** Falta que Bruno cargue una cantidad, imprima con el
  lector y vea que la prenda **sale** de la cola. `pdf.autoPrint()` abre el diálogo del navegador y
  eso mata el puente de Chrome: esa parte no la puede probar una sesión de IA.
- ⏸️ **Los sub-permisos**: los seis están declarados en `lib/nav.datos.ts` y **no hay un solo
  `puedeSub` que los consulte** ⇒ hoy las pestañas las ve cualquiera que tenga la sección.
  Ejercerlos puede dejar a alguien sin una que usa; borrarlos es decir que Etiquetas es todo o nada.
  Decide Bruno.
- ⚠️ **El doble de jsPDF de los tests no mide la fuente real** ⇒ la paridad prueba que el layout no
  se movió, **no** que un nombre largo entre en la etiqueta. Eso lo mide la Zebra.

## Cómo se prueba

```bash
npx vitest run tests/etiquetas-pdf.test.ts --reporter=dot   # y los otros cuatro
```

- 🔴 **El dibujo se prueba por PARIDAD, no por bytes.** `tests/etiquetas-pdf.test.ts` graba la cinta
  de órdenes de dibujo (`text`/`line`/`addImage` con posición y tipografía) contra
  `tests/fixtures/etiquetas-pdf-paridad.json`. Un PDF binario cambia con la versión de jsPDF y no
  dice *qué* se movió. **Si el cambio de dibujo es a propósito**: `ETIQUETAS_PARIDAD=escribir`, se
  mira el diff renglón por renglón y se commitea junto con el cambio.
- 🔴 **Los mutantes que hay que ver caer**: correr una décima un `gNameVar`, sacarle la negrita al
  nombre de la etiqueta de información, y que el encabezado de precio no corra el cuerpo hacia
  abajo. Los tres dan rojo por `expect` en la cinta.
- **La cola tiene su handler ejercido aparte** (`etiquetas-cola-handler`): lo que se fija ahí es qué
  se le pide a la base y cómo se desduplica la bitácora, que ningún test de la función pura caza.
- ⚠️ **Imprimir de verdad no se ensaya desde acá** (ver Pendiente).

## «Actualizar inventario» (17-dic-2026, Tablero 1014)

- Copia DIRECTO de Areben Gestión: `lib/actualizar-inventario.ts` → `api/_actualizar-inventario.js` (regla en
  `lib/erp/actualizar-inventario.core.js`). Lo usan Etiquetas, Productos y Exhibición. 🔑 El stock ya está al día solo (motor
  sql/094): lo que trae de verdad son **productos, precios, costos y códigos cargados hoy**, que si no llegan a la noche.
- 🔴 Escribe **sólo lo distinto**: reescribir el stock entero con lo leído segundos antes pisaría una venta.
- Ubicaciones y Caducados siguen con `lib/sync-gn.ts` (el workflow, 1 a 2 min), que tampoco lee Gestión Nube.
