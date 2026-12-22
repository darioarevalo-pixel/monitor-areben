# Canjes — ficha de sección

Sección `canjes`, área `marketing`. Canjes con creadoras de contenido, de punta a punta: el padrón
(quién es cada una, cuándo se habló por última vez), la propuesta, lo que ella elige, la compra o el
retiro, el contenido que publica y el cierre. **Está en producción y en uso real desde agosto de
2026** — no es un módulo a estrenar: lo usan marketing y el mostrador todos los días.

## Dónde vive

Es la sección más grande del monitor (~18.700 líneas con tests) y **cruza cinco lugares**:

| | |
|---|---|
| panel | `components/canjes/` (26 archivos; los caros: `FichaCanje.tsx` 866 · `Vitrinas.tsx` 783) |
| lógica | `lib/canjes/` (18 archivos; `tipos.ts` **1.261** · `cliente.ts` 803 · `vitrina.ts` 462) |
| la venta en GN | `lib/canjes/venta-gn.ts` (de qué sistema es cada id) · `lib/canjes/nota-gn.core.js` (la nota) |
| reglas duras | `lib/canjes/reglas.core.js` — 📌 **se mudó de `api/_canjes-reglas.js`**, que ya no existe |
| servidor | `api/_canjes.js` (**2.227**) y `api/_canje-portal.js`, por `api/postventa.js?recurso=canjes` y `?recurso=canje` |
| la llave del portal | `api/_canje-token.js` — qué abre un token. **La comparten el portal y `api/blob-upload.js`** |
| el contenido | `components/canjes/PortalContenido.tsx` + `useSubirContenido.ts` (ella) · `ContenidoDeElla.tsx` (el equipo) |
| el archivo en Drive | `lib/drive/subir.ts` (el browser sube) · `lib/canjes/drive.ts` (los nombres) · acción `evidencia-archivada` |
| lo que retira en el local | **Caja › Publicidad** (22-dic): `lib/caja/canje-fundas.core.js` · `api/_caja-canje.js`. La pestaña de Cupones se sacó |
| base | 8 tablas `canje_*` en la base de **BDI, para las tres marcas** (`sql/migrate-canjes.sql`) |
| tests | 13 archivos `tests/canje*.test.ts` (🆕 `canjes-venta-gn`) |

Portal público sin sesión: `/canje/<token>`, fuera del nav y resuelto antes del guard de permisos.

🔑 **`api/_canjes.js` no se lee entero.** Son ~47 acciones en una sola cadena de `if`: ubicarlas con
`grep -n "action === '" api/_canjes.js` y leer por rango. Arriba de `const id = parseInt(b.id, 10)`
(~848) están las que no cuelgan de un id; de ahí para abajo todas lo asumen.

## ⛔ Lo que comparte con otras secciones

- **`lib/canjes/reglas.core.js` lo importan los DOS handlers**, y uno es `api/_canje-portal.js`, el
  único endpoint del módulo **sin sesión y abierto a internet**. Por eso ese archivo **no importa
  nada**: arrastrar `_auth.js` + `permisos.core.js` al bundle del portal es justo lo que evita.
  Tocarlo toca el panel y el teléfono de ella a la vez.
- **El precio de la vitrina ya no es de Canjes**: `precioDeVitrina` es un re-export de
  `precioVigente` (`lib/tienda.core.js:58`), que usa también el buscador de **Atención**. Cambiar la
  regla del precio cambia lo que se cotiza por WhatsApp.
- 🔑 **Lo que retira en el local lo entrega la CAJA** (Bruno, 22-dic; antes, una pestaña de Cupones): Caja › Publicidad trae el canje
  de BDI `retiro_local` en `acuerdo`/`preparando` con sus fundas. Es la ÚNICA puerta: `entrega-local` contesta 409 y `crear-venta` con
  `proposito: 'canje'` y `origen: 'local'` también (una pantalla vieja abierta ⛔ baja el stock dos veces).
  - **El tope cuenta sólo fundas** (`tipoBdi`, con el nombre y el SKU del inventario, ⛔ de la pantalla) y salen en $0. **De más**: $0
    con PIN de la encargada y motivo; sin PIN ⛔, ni pagándolas. **Vidrio/accesorio**: se cobra, o se bonifica con PIN y motivo.
  - Quién autorizó, el motivo y cuántas de más quedan en la venta (`a_mano.publicidad` y su nota) y en el canje (`historial`).
  - 🔴 **`tomarCanje` va ANTES de guardar la venta**: el WHERE deja pasar una sola (dos cobros a la vez ⇒ el segundo 409, sin venta).
    Si la venta ⛔ se guarda, `soltarCanje`; si se cortó en el medio, la misma venta lo retoma (`gn_venta_number = 'POS <id>'`).
  - Lo que se llevó reemplaza a `canje_items` (lo elegido por el link trae ids de Tienda Nube): lo de más va `extra`.
- 🔑 **Con envío, en BDI, la vitrina es obligatoria** (`vitrinaObligatoria`; crear, lote y `canje-vitrina`). Lo que retira en el local va
  sin vitrina: el portal ⛔ la ofrece aunque tuviera una de antes, y si vuelve a envío la conserva (sin ninguna, toma la única activa).
- 🔴 **`api/blob-upload.js` ahora tiene una cara pública por culpa de acá.** La creadora sube sus
  fotos y videos desde `/canje/<token>` sin sesión del Monitor, y esa rama corre **antes** de
  `exigirUsuario`. El archivo lo comparten además Fundas, Diseños, la galería de Ingresos y las
  piezas de Meta Ads: un guard nuevo "arriba de todo" ahí se lo come también el portal, y un guard
  que asuma que hay sesión, en esa rama no la tiene. Las reglas viven en `api/_canje-token.js`.
- **La compra del canje con envío escribe por `api/crear-venta.js`** (🔴 un producto con id de Tienda Nube ⇒ 409, `canjeErpDe`),
  que es también de Sesión de fotos y de Fallas. 🔴 Su CORS no se puede sacar.
  🔑 **Desde el corte de BDI** (`erp_corte`, 15/16-nov) el canje ⛔ va a GN: es un **ajuste «Canje» del ERP aplicado en el acto**
  (`canjeAlErp`, `api/_salida-documento.js`; mismo `ref` que la sombra de antes, `canje-<id>:<depósito>`). La «venta» que vuelve es
  `ERP A-N` (`gn_venta_number`), `gn_venta_id` queda vacío, y reintentar ⛔ descuenta dos veces. Antes del corte: venta de GN + el
  ajuste en sombra (`documentarCanje`), como siempre.
  🔑 **Cancelar con el stock ya descontado lo decide dónde está la prenda** (`cancelarDevuelveStock`, Bruno 9-nov): sigue acá ⇒ vuelve
  al mismo depósito con su costo (`devolverCanje` del motor, sólo lo salido desde el corte), y si no se puede devolver el canje ⛔ se
  cancela. Ya recibida o despachada ⇒ ⛔ vuelve sola. 🔴 El despacho que ve esto es el que se marca en la ficha: Logística ⛔ lo escribe.
- `lib/canjes/seguimiento.ts` importa `diasDesde`/`addDiasISO` de `lib/crm/core.ts`, no los copia.

## Lo que ya está comentado, y hay que leer antes de tocar

El módulo está muy documentado **adentro**. Esta ficha no lo repite: acá va qué mirar con cuidado.

- El **grafo de estados** y por qué `propuesta → acuerdo` no existe → `lib/canjes/reglas.core.js:35`.
  🔑 El token del portal y `acordado_at` nacen **cuando ella acepta**, no al aprobar puertas adentro.
- **De dónde sale «¿hay para su celular?»**: son tres respuestas, no una → `lib/canjes/modelos.ts:84`.
- **El orden de la lista** («primero lo que espera algo nuestro») sale de `tramoDeCanje` + `PESO_TRAMO`,
  una sola derivación con la etiqueta que se lee → `lib/canjes/tipos.ts:132`.
- **La venta del retiro es TÉCNICA** ⇒ esas unidades no existen para rotación, vida útil, caducados
  ni CRM; cómo revertirlo, en dos líneas → `api/crear-venta.js:36`.
- **El puntaje se escribió antes de tener datos** y lo único que lo sostiene es el piso mínimo →
  `lib/canjes/puntaje.ts:1`.
- **`bloquear_por_vencidos` arranca apagado a propósito** → `lib/canjes/tipos.ts:1025`.
- **El precio es `promo_price ?? price`**, con la medición de los dos catálogos → `lib/tienda.core.js:58`.

## Reglas que el código no dice

Decisiones de Bruno y cosas medidas contra los catálogos y las vitrinas reales. **Ya están tomadas:
no re-preguntarlas.**

- 🆕 🔴 🔑 **LA VENTA DEL CANJE SE ESCRIBE EN GESTIÓN NUBE, ⛔ YA NO SE TIPEA EN TIENDA NUBE**
  (1-sep-2026, pedido de Bruno: *«poder escribir los canjes de las personas en ventas de gestión nube
  con el nombre de canjes bdi, en la nota que diga el nombre de la persona, y luego le genero
  etiqueta por afuera»*). Un botón en el paso 1 crea la venta a $0 y **la etiqueta del envío se hace
  por afuera** — por eso los datos de ella, campo por campo, siguen ahí: son los que se copian para
  esa etiqueta, no para un checkout.
  - 🔑 **El cliente de GN es `Canjes BDI` (645369), y antes era `PUBLICIDAD BDI` (159249)** — para
    los dos caminos, mostrador incluido. Ya existía en GN desde el 23-ago **y estaba sin usar**
    (cero ventas, verificado contra el espejo). ⚠️ **El histórico queda partido en esa fecha** a
    propósito: reatribuir las viejas es tocar ventas a mano en GN.
  - 🔴 **Lo que la creadora elige por su link trae ids de TIENDA NUBE, no de Gestión Nube.** Medido
    el 1-sep-2026: de los 49 ítems vivos de canjes con envío, **0 de 45 de origen `persona` existen
    en GN** (ids 359.143.xxx) y **4 de 4 de origen `equipo` sí** (481.248–1.051.818). Mandar uno de
    TN a GN, en el mejor caso lo rechaza y en el peor **le descuenta el stock a otro producto**.
    🔑 **Los rescata el SKU**: los mismos 45 resuelven a un único artículo cruzando contra
    `inventario` (45 de 45, sin ambigüedades). Eso es `resolverLineas` (`lib/canjes/venta-gn.ts`).
    ⛔ **La verificación es "existe en el inventario de GN", NUNCA el rango del id**: que hoy los
    rangos no se pisen es suerte, no un invariante, y el día que se pisen el error es mudo.
  - 🔴 **Se valúa con el precio de GN, ⛔ no con el `pvp_unit` del canje.** La venta va a precio de
    lista con 100 % de descuento justamente para que el histórico diga cuánto costó lo que se
    regaló; con un precio mal, esa valuación no sirve. Y hoy está mal: ver el Pendiente.
  - 🔑 **La pantalla muestra las líneas ANTES de apretar** (qué producto, de dónde salió el precio,
    cuánto stock hay en el depósito) y **la nota sale de la misma función que la manda**
    (`nota-gn.core.js`), como en `lib/sync-tn/nota.core.js`: si fueran dos, la pantalla prometería
    una nota y GN guardaría otra.
  - 🔴 **Es irreversible: GN no anula ventas por API.** El guard duro es que el canje no tenga ya
    venta (`listoParaVenderEnGn`, la hermana de `listoParaEntregar`), y está en la pantalla **y** en
    el handler. Los ítems se descuentan del **depósito** (13307), no del local.
  - ⛔ **El camino de Tienda Nube no se borró**: quedó plegado, para los canjes que ya tenían su
    orden tipeada y para lo que no pasa por GN. 🔴 Hacer los dos **descuenta el stock dos veces**, y
    el resumen del bloque lo dice en vez de confiar en que se sepa.
  - ⚠️ **Sólo BDI** (`ventaGnDisponible`), por lo mismo que el retiro en el local. Medido: los 77
    canjes que existen son de BDI.
  - 🆕 🔴 **El canal es 15 «Influencer», un canal PRESETEADO de GN** (1-sep). Bruno creó el canal
    propio «Canjes» pero **GN no lo ofrece en el selector de la venta** —hay que habilitarlo en
    Preferencias → «Personalizar Canales de Venta»— así que eligió uno existente: *«utilicemos algún
    canal que tengan existentes, vi uno de influencer»*. Con esto los canjes **CUENTAN** en el ETL
    (rotación, vida útil, caducados, CRM), que era el objetivo; antes iban con 12 «Ninguno» y
    `esVentaTecnica` los borraba.
    🔑 **El id salió del DOM del selector** (`a.item_channel[data-id]`) y **se validó contra una
    medición vieja**: en la misma lista `Mi Local` da 3 y `Mayorista` 10, los mismos `channel_id` de
    las ventas reales del espejo. La lista entera: 1 Showroom · 2 Feria y Eventos · 3 Mi Local ·
    4 Mi Tienda Online · 5 Facebook/Instagram · 6 Email Marketing · 7 Mercadolibre · 8 Whatsapp ·
    9 Minorista · 10 Mayorista · 11 Revendedor · 12 Ninguno · 13 Otro Canal · **15 Influencer** ·
    16 Tienda Nube · 17 Vendedores · 1206 Catálogo · 1207 Tienda Negocio.
    🔴 **«Influencer» queda RESERVADO para canjes**: `canalDe` lo manda a `tecnica` para que una
    venta a $0 no hunda el precio promedio ⇒ **una venta COBRADA cargada en ese canal tampoco
    contaría**. Hoy no hay ninguna (medido sobre el espejo entero: los canales con ventas son 1, 3,
    7, 8, 9, 10, 12, 13 y 16).
- 🆕 🔴 🔑 **EL BARRIO SE PIDE PORQUE LO EXIGE EL CORREO, Y LA PROVINCIA SE CORRIGE SOLA CONTRA EL
  CÓDIGO POSTAL** (2-sep-2026). Las dos salieron del mismo trabajo: cargar a mano las trece etiquetas
  de Envío Nube de los canjes con envío.
  - **`barrio` es obligatorio sólo con envío.** Envío Nube no emite la etiqueta sin él y el
    formulario no lo pedía: las trece se cargaron **deduciéndolo del código postal, una por una**.
    Con retiro en el local no se pide, como el resto del domicilio.
  - ⛔ **`barrio` NO entra a `tieneDireccion`, y no es un olvido.** Las fichas cargadas antes no lo
    tienen: sumarlo al criterio de «se puede despachar» dejaría a los canjes en curso con el aviso
    de «falta la dirección» prendido y el despacho frenado, por un dato que nadie les pidió cuando
    cargaron. **Lo nuevo se exige en la puerta; no se aplica hacia atrás sobre lo que ya está
    adentro.**
  - 🔑 **La provincia se corrige contra el CP en `lib/canjes/direccion.core.js`**, JS plano y sin un
    solo import, porque **lo llaman los dos lados que escriben**: el portal (`camposDeLaPersona`) y
    la ficha del equipo (`persona-editar`). Media regla en una de las dos pantallas es exactamente
    lo que dejó el problema: **de las trece fichas, cuatro decían «Buenos Aires» siendo CABA y una
    decía literalmente «Provincia»** — y las había tipeado el equipo, no ella.
  - 🔴 **Hay UN solo rango, y es a propósito**: CABA es 1000–1499 completo y ninguna otra provincia
    entra ahí. ⛔ **No es el comienzo de una tabla CP → provincia**: el resto de los rangos se pisan
    (el 2000 es Rosario pero el 2900 es San Nicolás, en Buenos Aires), así que una tabla larga
    escrita de memoria corregiría direcciones que están bien. Entra un rango nuevo el día que
    alguien lo mida contra el nomenclador.
  - 🔑 **Pisa lo que escribió la persona, y queda VISIBLE**: el valor corregido es el que la pantalla
    vuelve a mostrar. ⛔ Lo que no se puede es corregir callado hacia adentro. Y ⛔ **no completa un
    campo vacío**: un obligatorio en blanco llega en blanco al control de faltantes y el formulario
    lo reclama — darlo por afirmado sería aprobarle un dato que nunca escribió.
  - ⚠️ `persona-editar` escribe la provincia **sólo si hubo corrección**. Un campo de más en el
    `update` no es inocuo: dos personas editando la misma ficha se pisan el campo que ninguna tocó.
    Es el mutante que sobrevivió a la primera tanda y hubo que escribirle el caso.
- 🔑 **El arranque son DOS contactos**: primero el sondeo («¿te interesa?») y **sólo si contesta que
  sí**, la propuesta con el número. Tirarle el trato antes de que quiera hablar se contesta que no
  mucho más fácil, y si queda corto la negociación arranca perdiendo. Por eso `mensajeSondeo` no
  puede tener **ningún dígito**, y hay un test que lo exige.
- 🔑 **La vitrina se reutiliza entre canjes; el link NO.** Cada persona conserva su token, porque
  lleva su cantidad y sus datos prellenados.
- 🔴 **La llave de un item de vitrina es el `id` de variante de Tienda Nube, no el SKU.** Medido: en
  BDI falta en 4 de cada 10 variantes y en Zattia se repite igual en las 24 de un producto.
  Consecuencias que parecen olvidos: lo que ella elige llega **sin SKU** (el botón de buscar en el
  admin copia `nombre · variante`, no un código) y **el costo no se puede cruzar**, así que los items
  van con `costo_unit: null` y el balance los estima con `factor_costo_estimado` (0,4).
- 🔴 **Contestar con el stock general es la misma mentira que el texto libre, con más números
  encima.** Medido en la vitrina «Girlhood Collection» (19 productos activos): el iPhone 11 tiene
  **uno** y el iPhone 12 **ninguno**, mientras GN dice 3.205 y 901. Se **cayeron dos canjes** por
  acordar con alguien cuyo modelo no teníamos.
- 🆕 🔑 **EL BUZÓN SE ABRE EN DOS MOMENTOS DISTINTOS, y el segundo es nuevo** (24-ago-2026, decisión
  de Bruno): con envío, cuando el pedido **llegó**; con **retiro en el local, desde que aceptó**. No
  hay tránsito que esperar, y —esto es lo que se pagaba— el retiro **no tiene ningún mensaje
  posterior**: el que nombra el buzón sale del bloque de envío, que con retiro local ni se dibuja.
  La regla vive en `buzonAbierto` (`lib/canjes/reglas.core.js`) porque la contestan los dos lados: el
  portal decide si lo dibuja y el servidor si acepta el archivo.
  - Por eso, con retiro local, el link **vuelve a ser el botón que la pantalla empuja** y sale también
    en `preparando` y `en_curso`: antes, después de la entrega, no había forma de volver a pasárselo.
    Y `mensajeLinkDatos` tiene su variante — no le promete un envío que no va a existir y le dice
    dónde deja el contenido.
- 🆕 🔑 **AHORA SE PUEDE BORRAR, de los dos lados** (24-ago-2026). Ella, desde su link
  (`contenido-borrar`), **sólo lo suyo y sólo mientras nadie lo tocó**: verificado, rechazado, atado
  a un entregable o ya en Drive contesta 409 —un archivo que ya se dio por cumplido no se puede caer
  solo—. El equipo, desde la ficha, mientras no esté en Drive.
  - 🔴 **El orden es el inverso al de archivar, y a propósito**: primero el Blob, después la fila.
    Archivar tiene que anotar antes de destruir porque lo caro es perder el material; borrar tiene
    que destruir antes de anotar porque lo caro es dejarlo **arriba, huérfano y pago** — la
    enfermedad que Ingresos tuvo durante meses. Si el Blob falla, no se borra la fila.
  - 🔑 **Lo que faltaba no era el botón: era que `evidencia-borrar` borrara el archivo.** Sacaba la
    fila sola, y por eso el bloque del contenido no ofrecía borrar.
- 🆕 🔑 **EL «¿RINDIÓ?» SE CONTESTA DESPUÉS DE CERRAR, Y ES UNA OPINIÓN** (24-ago-2026). Del canje ya
  estaba registrado todo menos si sirvió: el retiro (`entregado_at`), el tránsito, la publicación
  (evidencias verificadas) y lo que costó (el balance).
  - 🔑 **Es la única acción que escribe sobre un canje terminal** (`action:'resultado'`), y esa
    excepción es el diseño: la venta que un canje empuja llega días o semanas **después** del
    cierre, así que preguntarlo adentro de `cerrar` lo condena a contestarse siempre «no sabría
    decir». No mueve el estado, no toca el balance, escribe cuatro columnas y nada más.
  - 🔴 **No hay con qué medirlo, y por eso la pantalla dice que es a ojo**: no existe código ni link
    propio de la creadora —`canjes.cupon_codigo` es el cupón de 100 % **interno de la marca**—,
    `ventas.discount` es un monto **sin código** y el espejo no guarda la orden de TN. Un rótulo que
    sonara a medición sería una mentira prolija.
  - 🔑 **`no_se` es uno de los cuatro valores a propósito**: sin él, el que no sabe pone «nada» y el
    canje queda registrado como un fracaso que nadie midió. Y el vacío tampoco alcanza, porque un
    vacío es «todavía no lo contestaron».
  - ⛔ **No entra al puntaje** (`lib/canjes/puntaje.ts`): ese archivo se escribió antes de tener
    datos y su propia advertencia es que el riesgo no es que el score se equivoque, sino que alguien
    decida a quién no llamar mirándolo.
- 🆕 🔑 **UGC ES UN PEDIDO, ⛔ NO UN TIPO DE CANJE** (26-ago-2026, pedido de Bruno: *«un botón al
  momento de crear el canje que diga UGC, y que tenga preparado Contenido UGC»*). Una creadora de
  UGC entra por el mismo flujo que cualquier otra —eso lo confirmó él— y lo único que cambia es
  **qué se le pide**.
  - 🔑 **El botón es un COMBO, no una columna.** Vive en `COMBOS_ENTREGABLES`
    (`components/canjes/GrillaEntregables.tsx`) y es **el mismo que antes decía «Sólo contenido»**:
    un canje de puro contenido ya era esto. Se renombró en vez de agregarse porque dos botones que
    piden lo mismo con distinto nombre son peores que ninguno.
  - ⛔ **No se agregaron tipos de entregable.** Bruno eligió que alcanza `contenido` («Contenido para
    nosotros»): la lista cerrada de cinco no se tocó, y no hubo migración.
  - ⛔ **No se tocó `canjes.tipo`.** `producto | producto_plata` dice qué se le **da**; UGC es qué se
    le **pide**. Meterlo ahí movía `pago_estado`, el nivel de firma y el cierre.
  - 🔑 **Que un canje sea UGC se DERIVA, no se guarda** (`esPedidoUgc`, en `reglas.core.js`): es UGC
    si tiene entregables y **ninguno se publica**. Una bandera guardada al crear empieza a mentir en
    cuanto alguien le agrega una historia con `canje-editar`; la derivación no puede.
    🔑 **Todos crudos, ⛔ no «alguno»**: un canje mixto publica, y a lo que publica le sigue aplicando
    la pregunta de la venta. 🔴 **La lista vacía es `false`** — el cero afirma.
  - ⛔ **No se renombró el rótulo «Contenido para nosotros» a «Contenido UGC»**: `entregableEnCriollo`
    lo baja a minúsculas para armar **el mensaje de WhatsApp que se le manda a ella**, y quedaría
    *«te pedimos 3 contenidos ugc (para nosotros)»*. El rótulo del grid y el texto del mensaje salen
    del mismo `Record`.
  - 🆕 **El «¿rindió?» de un UGC es OTRA pregunta**: `RESULTADOS_UGC = uso_pauta · sirvio ·
    no_sirvio · no_se`, y la pantalla se titula «¿Sirvió el material?». 🔴 **Ningún valor se pisa con
    los de venta salvo `no_se`**, o la columna dejaría de decir qué pregunta se contestó. Sin
    migración (`resultado` es `text` sin CHECK). 🔑 **El handler valida con `resultadosDe`, la misma
    derivación que dibuja los botones** — escritas por separado, la pantalla ofrece un valor que el
    servidor contesta con 400.
- 🆕 🔑 **LA NOTA DEL CANJE ES UNA PILA, ⛔ NO UN CAMPO** (26-ago-2026, pedido de Bruno: *«poder
  sumar Nota libre dentro de los canjes para información adicional que se quiera sumar»*).
  - 🔑 **`canjes.nota` ya existía y estaba MUERTA**: la columna, el tipo, `CANJE_COLS` y las dos
    ramas del handler que la escriben (`canje-crear`, `canje-editar`) estaban desde el día uno, y
    **ningún formulario la mandaba ni ninguna pantalla la mostraba**. Medido antes de decidir: **0
    de 60 canjes** tenían algo adentro. Así que no había nada que rescatar, y tampoco alcanzaba con
    dibujarle un input: la información de un canje **no aparece toda junta al crearlo**, va
    llegando, y una columna que se pisa pierde lo anterior sin dejar rastro.
  - **Es `canjes.notas jsonb`, la copia exacta de `canje_personas.notas`** (`[{id, texto, at,
    usuario}]`), con `canje-nota` / `canje-nota-borrar` calcados de las de la persona y
    `components/canjes/NotasCanje.tsx` calcado del bloque de `FichaPersona`. ⛔ No se inventó una
    forma nueva. 🔴 **Se borra por `id`, nunca por índice** — la lista se dibuja invertida, así que
    el índice del render no es el de la base; es el bug que ya tiene `lib/crm/leads.ts`.
  - ⚠️ **Son DOS bitácoras y no se mezclan**: la de la **persona** es del vínculo («no contesta los
    martes») y sirve para el próximo canje; la del **canje** muere con él.
  - 🔑 **Se escribe en cualquier estado, terminales incluidos.** Es la segunda excepción del módulo
    después de `resultado`, y por el mismo motivo: de un canje lo más útil suele saberse **después**
    de cerrarlo. `canje-editar` sigue cerrándose en el acuerdo, porque eso sí es el trato.
  - ⛔ **No viaja al portal** (`tests/canje-portal.test.ts` exige que el texto no esté en el JSON).
  - 📌 De paso, `persona-nota` **ahora recorta**: `texto()` no lo hace y una nota de puros espacios
    pasaba el `!t` y quedaba guardada como un renglón en blanco.
- 🆕 🔑 **EL PRODUCTO A MANO Y EL «EXTRA»** (26-ago-2026, pedido de Bruno). La pregunta que lo abrió
  fue *«luego de que la persona elige sus productos, ¿se puede sumar uno más para después hacer la
  compra en Tienda Nube?»* — y la respuesta era **sí desde siempre**: el buscador de Gestión Nube se
  dibuja mientras el canje no esté cerrado y lo que carga el equipo **no toca la vitrina**. Lo que
  faltaba era otra cosa, y son dos:
  - **Cargar algo que NO está en Gestión Nube** (un regalo, algo que pidió de afuera). El handler ya
    lo aceptaba: `item-agregar` no exige `product_id`, y sin él deja `costo_unit: null` y el balance
    lo estima con `factor_costo_estimado` — el mismo camino que ya recorre todo lo que sale de la
    vitrina. Faltaba **sólo el formulario**. ⛔ Y va sin id inventado: uno falso cruzaría con el
    costo de otro producto.
  - 🔑 **Que ese regalo no lo frene el tope.** Un extra no es pasarse del acuerdo: es una decisión
    aparte, tomada después, y el control duro la trataba como un error (409). `canje_items.extra`
    lo saca de `controlDelTope` **y de nada más**.
  - 🔴 **Sale del TOPE, ⛔ NO del BALANCE.** `itemsVivos` lo sigue devolviendo, así que el costo y el
    nivel de firma lo cuentan igual: un regalo cuesta plata aunque esté fuera del acuerdo. Filtrarlo
    en `itemsVivos` «para simplificar» es el atajo que hace que un canje esconda lo que regaló, y
    **no rompe ninguna pantalla**: se ve en la plata, meses después. Los dos lados están juntos en
    `tests/canje-extras.test.ts` justamente para que ese cambio no pase.
  - ⚠️ **El portal cuenta aparte y hay que acordarse**: `laVitrina` (`api/_canje-portal.js`) calcula
    el saldo **a mano**, campo por campo, así que la regla está escrita dos veces. Sin excluir el
    extra ahí, un regalo le achicaría a ella el tope que acordó. ⛔ Y el regalo **no** aparece en «lo
    que elegiste»: es `origen:'equipo'`.
- 🆕 🔑 **QUE ELLA SUBA YA SE VE SIN ENTRAR A LA FICHA** (24-ago-2026): séptimo aviso derivado
  (`canje-contenido`), agrupado, en la campanita y en Inicio, más el chip **«Contenido sin revisar»**
  y una chapita en la fila. Antes, subir seis videos **no movía un solo píxel**: el canje se queda en
  el tramo `contenido`, que es el del fondo —«esperando que publique»—, así que la lista se veía
  igual con material esperando que sin nada. ⚠️ El resumen viaja **con el listado** (`sinRevisar`,
  como `vencidos`): el poll de avisos corre cada 3 minutos y una consulta por canje serían decenas de
  idas a la base para pintar un número. ⛔ No toca `PESO_TRAMO`: el orden de la lista ya está decidido.
- 🔑 **EL CONTENIDO ENTRA POR SU LINK, Y DRIVE PASÓ A SER EL ARCHIVO** (21-ago-2026, decisión de
  Bruno). Antes se le pedía que dejara las fotos y los videos en `canje_config.drive_url`: se
  trababa por permisos de Google, por no tener cuenta o por no saber usarlo, y terminaba llegando
  **por WhatsApp, comprimido**. Ahora sube desde `/canje/<token>`, que ya tiene. La carpeta de Drive
  no se sacó —sigue siendo el destino final— pero dejó de ser por dónde entra.
  - 🔴 **De paso se arregló un bug que nadie había visto**: el bloque de Drive vivía en la vista de
    formulario, que **deja de dibujarse** cuando el canje pasa a `en_curso` (`despachado` lo
    incluye). O sea que el único momento en que el portal le nombraba la carpeta era *antes* de que
    saliera el pedido, con un «No hace falta ahora» al lado. Justo cuando tenía que entregar, no
    veía nada. Hoy el buzón vive en la pantalla de «Tu pedido llegó».
  - 🔑 **El archivo NO se achica, ni las fotos.** La galería de Ingresos baja las suyas a 1.500 px y
    ahí tiene razón (se ven a 84 px en una grilla); acá el archivo **es** el entregable y puede
    terminar en una pauta. Vercel Blob guarda los bytes tal cual —no recomprime ni recodifica—, así
    que la única pérdida posible sería nuestra. El oráculo de que se cumple es el **peso en bytes**.
  - 🔑 **No hizo falta ni una tabla ni una columna**: `canje_evidencias` ya tenía `archivo_url`,
    `archivo_tipo` y `subido_por: 'persona' | 'equipo'` desde la migración original. Lo que faltaba
    era que algo pudiera escribir `'persona'`: el portal aceptaba **una sola acción**.
  - 🔑 **Ella manda material, no declara cumplimiento.** Las filas nacen **sueltas** (sin
    `entregable_id`) y **sin verificar**, y una evidencia sin verificar no cuenta ⇒ subir diez fotos
    no le cierra un reel sola. Atarlas a un entregable es un juicio, y lo hace el equipo.
  - ⛔ **El equipo NO sube archivos** en esta tanda (lo decidió Bruno): sube sólo ella, por su link.
  - 🔴 **El tope de evidencias se leía como «no se pueden subir videos» (7-sep-2026).** Una creadora
    de BDI llegó a las 30 del `tope_evidencias_por_canje`, sus dos videos fallaron y el cartel que
    vio fue **«Vercel Blob: Failed to retrieve the client token»**. El 409 del servidor decía «Ya
    subiste todo lo que entra», pero `upload()` de `@vercel/blob/client` **descarta el cuerpo** de
    toda respuesta que no sea 200 y muestra siempre ese texto. Lo traduce `lib/blob-motivo.ts`:
    ante ESE cartel vuelve a pedir el permiso con un `fetch` nuestro y muestra el motivo real.
    🔑 La lección que se paga dos veces (la primera fue el 403 de sesión de las piezas de Meta, en
    agosto): **un error que el servidor escribe bien no es un error que la pantalla muestre**, y el
    test del handler que mira el `res.status(409)` queda verde igual. El tope quedó en **100** para
    las tres marcas; el campo es «Tope de evidencias» en Canjes → Ajustes, por marca.
- 🔑 **El mail de la orden de Tienda Nube es el de la MARCA** (`canje_config.email_pedido`), nunca el
  de ella: la orden es un trámite interno para que el envío salga y la venta marque $0. Con el de
  ella, TN le mandaba los avisos de una compra que no hizo. ⚠️ Si la marca no lo cargó el campo sale
  **vacío a propósito** — no cae al de ella, y así se ve que falta.
- 🔑 **QUE ELLA ACEPTE ES LA CONFIRMACIÓN** (Bruno, textual). Se empezó a construir un paso aparte de
  «confirmar para el local» y lo frenó antes de que llegara a la base: apenas el canje pasa a
  `acuerdo` aparece en Caja › Publicidad, y no hay nada en el medio.
- ⛔ **Cambiar envío ↔ retiro no es el trato, es logística.** «Ya lo acordamos y después me dice que
  pasa por el local» es el caso normal ⇒ es acción propia y el corte es **haber salido**, no el
  estado. ⚠️ La lección general: un campo que se elige al crear casi siempre necesita también dónde
  cambiarse después.
- ⛔ **Nada de CSV ni de subir un Excel para el alta masiva**: es una grilla para tipear. Los datos no
  vienen de una planilla, se tipean mirando Instagram.
- 🔑 **«Canjes masivos» = un canje IGUAL para N personas**, cada una con el suyo, su link y sus datos.
  **No** es un canje con varias personas adentro: el token, la cantidad y lo prellenado cuelgan de la
  persona.
- 🔑 **El cupón de 100% es genérico, uno por marca y sin vencimiento** — «es para uso interno de
  marketing, para que la venta marque $0, nada más». `cupon_desde`/`cupon_hasta` siguen sin usarse a
  propósito: no volver a proponerlas.
- ⛔ **De Tienda Nube sólo se LEE.** El monitor no crea órdenes ni cupones: la orden se tipea a mano
  en el admin con los botones de copiar campo por campo.
- 🔴 **Los sub-permisos no se heredan de la función.** Por eso **no se creó** `canjes-entregar`, que
  el plan pedía: habría que tildarlo usuario por usuario y el día del deploy no anda para nadie.
- ⚠️ **`published: false` en BDI significa dos cosas** y de afuera no se distinguen: lo agotado que se
  despublica, y **el ingreso nuevo que todavía no salió**. Medido el 4-ago-2026: 81 despublicados, de
  los cuales 20 modelos con stock completo y **sin ninguna categoría**. Por eso los ocultos son un
  filtro propio y «Revisar el stock» manda por el **stock**, no por la publicación.

## El contenido: el buzón es el Blob, el archivo es Drive

Dos tandas del 21-ago-2026, y la segunda **borra**. Leer esto antes de tocar `ContenidoDeElla.tsx`,
`lib/drive/subir.ts` o la acción `evidencia-archivada` de `api/_canjes.js`.

- **Ella sube desde su link** (`PortalContenido` + `useSubirContenido`) y el archivo cae en el Blob,
  en `canjes/<id>/`. Antes se le pedía una carpeta de Drive y **no funcionaba**: permisos de Google,
  no tener cuenta, no saber usarlo. Terminaba llegando por WhatsApp, comprimido.
- **El equipo lo manda a Drive** desde la ficha, y **eso borra la copia del Blob**: no es un
  respaldo, es una mudanza. Después de eso `archivo_url` apunta a una URL muerta a propósito
  —queda como registro de por dónde entró— y el link de `drive_url` es la única forma de llegar al
  material. Por eso el servidor **anota antes de borrar**: al revés, un update que falla después de
  un borrado que salió bien pierde el archivo sin que nadie se entere.
- 🔴 **Los bytes NO pasan por el servidor.** Van del Blob al browser y del browser a Drive, con la
  cuenta de Google de quien apreta (scope `drive.file`, el mismo cliente OAuth que trae piezas de
  Meta). ⛔ Desde el servidor no se puede: una service account no tiene Drive propio, y un video no
  entra por el body de 4,5 MB de una función.
- 🔑 **Medido el 21-ago-2026 contra un Drive real, porque todo esto podía no poderse**: un archivo de
  más de 5 MB obliga a la subida por partes, que devuelve la dirección de la sesión en un encabezado
  —y el navegador **sí lo puede leer** desde nuestro origen (probado con 6 MB, subidos y borrados)—;
  **escribir adentro de una carpeta ajena funciona con sólo saber su id**, sin pasar por el Picker; y
  el Blob deja leer sus bytes desde el monitor, que es lo que permite mostrar el avance.
- 🔴 **La carpeta se guarda en el canje (`drive_carpeta_id`), no se busca por nombre.** Google da el
  permiso **por archivo y por persona**: la subcarpeta que creó la sesión de uno no la ve la app de
  otro, así que buscarla por nombre haría una gemela por cada persona que archive.
- **Los nombres los decidió Bruno** y viven en `lib/canjes/drive.ts`: subcarpeta
  `@lucia.mendez · 2026-08-21 · C-0064` —🆕 **el nombre primero** (24-ago-2026): la carpeta se busca
  por quién es, y ordenar por fecha es una columna de Drive; la fecha es la del **primer archivo que
  dejó ella**— y adentro `01-IMG_4821.jpg`, numerado y con el nombre que le puso el teléfono de ella.
  ⚠️ **Las carpetas ya creadas no se renombran**: `drive_carpeta_id` se guarda una sola vez. ⚠️ Vercel Blob le pega un sufijo de **30 caracteres al azar**
  antes de la extensión y `nombreOriginal` se lo saca — sólo si calza exacto.
- 🔴 **El link de Drive de la marca ya no viaja al portal.** Los dos carteles que mandaban a la
  creadora a la carpeta se sacaron: esa carpeta es el archivo **interno** y el portal está abierto a
  internet. `tests/canje-portal.test.ts` chequea que la cadena no aparezca en el JSON.

## Lo que ya se rompió acá

- 🔴 **`itemDeVitrinaDelBody` es lista blanca** (`api/_canjes.js:377`): un campo nuevo que no se
  agregue ahí viaja desde el panel y **se pierde sin un solo error**. Y su `texto()` hace `String(v)`
  sobre lo que sea, así que una lista de URLs entra como `"[object Object]"`.
- 🔴 **La vitrina no se entera sola de que algo se agotó.** Traer de nuevo la categoría sólo refresca
  lo que vuelve en esa importación, y un producto agotado del todo **ya no vuelve**: su fila quedaba
  intacta y se ofrecía para siempre. Lo arregla «Revisar el stock», que además **no toca nada si la
  tienda devuelve cero productos** — sin esa guarda una lectura fallida apaga la vitrina entera y es
  indistinguible de «se agotó todo». ⛔ Y no vuelve a prender lo que alguien apagó a mano.
- 🔴 **El `pathname` del Blob lo manda el browser y hay que exigirle que EMPIECE con la carpeta.**
  Con `includes` en vez de `startsWith`, `fundas/canjes/12/reel.mp4` se firma y el archivo termina
  adentro de la carpeta de Fundas con el token de un canje. Es el mutante que sobrevivió a la
  primera tanda de tests y hubo que escribirle el caso.
- 🔴 **La pestaña del local abría con «store inválido»**: `leerCanjesDelLocal` no mandaba `store` y el
  handler lo exige antes de mirar la vista. **Ninguna prueba lo cazaba porque la capa cliente no
  estaba cubierta**; hoy hay un test que stubea `fetch` y mira la URL. Una vista nueva es justo donde
  se olvida un parámetro.
- 🔴 **`canje_entregables` no tiene columna `usuario`** (→ `api/_canjes.js:1297`) y el canje se
  inserta antes: cada intento dejaba un canje vacío. Hoy si los entregables fallan **el canje se
  borra** — supabase-js va por REST, no hay transacción, se compensa a mano.
- 🔴 **No se podía pasar a retiro un canje ya acordado**: el selector estaba sólo al proponer y
  `canje-editar` corre sólo en `propuesta`/`enviada`.
- ⚠️ **Dos listeners de Escape sobre `window` corren los dos**, y `stopPropagation` no los separa: por
  eso el visor de fotos **no** tiene listener propio, el dueño de las dos capas es `PortalVitrina`.
- ⚠️ **El lint prohíbe `setState` adentro de un `useEffect`**: `Ajustes` inicializa el formulario en
  el `useState` y **se remonta con `key`** desde `Canjes.tsx`. Es el patrón a copiar para el próximo
  formulario que espere datos asincrónicos.

## Pendiente

- ▶️ **Nadie midió cuánto pesa el store del Blob, y no lo puede medir Bruno**: el monitor deploya en
  el Vercel **de Darío** (Hobby, con cuota incluida), así que `vercel blob list` va con esa cuenta.
  Desde que existe «Mandar a Drive» el buzón se vacía solo, pero lo viejo sigue arriba.
- ▶️ **Falta cargar `email_pedido` en las tres marcas**: sin eso la tarjeta «Mail» de la orden sale
  vacía.
- ⚠️ **`acuerdo` quedó tercero en el orden de la lista por decisión de quien lo escribió, no de
  Bruno** — no estaba en la lista que él eligió y **falta que lo confirme**.
- ⚠️ **Las vitrinas cargadas antes de la galería no la tienen**, y el panel lo avisa. Se rellenan con
  «Revisar el stock», que recorre la vitrina entera contra la tienda de hoy — **no** con «Actualizar
  la tienda», que sólo refresca lo que venga en esa importación. Un backfill por script es imposible:
  el catálogo de TN sólo se lee desde el panel.
- ⚠️ `umbral_aprobacion_alta` sigue en `null`, o sea que **todo va a firma alta**.
- ▶️ La novedad del retiro en el local quedó en **borrador**, sin publicar.
- 🆕 🔑 **UNA VITRINA CONGELA EL PRECIO DEL DÍA QUE SE IMPORTÓ, Y ESO ENVEJECE MAL** (corregido el
  1-sep-2026). «Girlhood Collection» tenía sus **19 ítems a $1.490** —importada el 4-ago— cuando esas
  fundas valen **$13.990–14.990**, y ese número se había copiado ya a **45 ítems** elegidos por las
  creadoras, así que el balance de **13 canjes abiertos** contaba ~10 veces menos de lo que costaron.
  - 🔑 **El delator fue que 19 productos con precios de lista distintos dieran todos exactamente
    1.490**: un valor idéntico repetido no es un precio. Y el oráculo vino **por otro camino que el
    hecho** —el catálogo real de Tienda Nube, no el espejo ni la pantalla—: **0 de 252 productos**
    tienen 1.490 ni en `price` ni en `promo_price`, y el más barato de la tienda es 1.990.
  - ✅ Se corrigieron 19 ítems de vitrina y 39 ítems vivos de canjes abiertos con `precioVigente`
    sobre el catálogo de hoy. ⛔ **No se tocaron** los de canjes terminados —su balance es historia—
    ni los `quitado`.
  - 🔴 **Antes de escribir se midió el efecto sobre el TOPE**, porque subir un precio 10× puede pasar
    de tope un canje por monto y ahí `listoParaVenderEnGn` bloquearía la venta: los 13 son **por
    unidades**, ninguno cambia. Es la lección de siempre — completar un dato es prender las cuentas
    que lo consumen.
  - ▶️ **Queda vivo el mecanismo**: nada refresca la vitrina sola. «Revisar el stock» la recorre
    contra la tienda de hoy y es lo que hay que correr cada tanto, o los precios vuelven a envejecer.
- ▶️ **Nada del camino nuevo se probó a mano todavía**: el guion es abrir un canje con envío en
  `acuerdo`, mirar que las líneas resuelvan al artículo correcto, crear la venta y **verificar en GN**
  que quedó a nombre de Canjes BDI, con la nota, y que el stock del depósito bajó.
- 🆕 🔴 **Sin la orden de Tienda Nube, el stock de la tienda online no baja por ese lado.** Antes, la
  orden tipeada en TN descontaba ahí; ahora la venta vive sólo en GN. Si la integración GN↔TN no lo
  replica, una funda regalada sigue figurando disponible online. **No está verificado** — mirarlo en
  la primera venta real.

## Dónde está parado uno

🆕 **La pestaña, la ficha abierta y la marca de la sección viven en la URL** (`?t=&persona=&canje=&m=`,
con `useFiltroUrl`, 24-ago-2026). Antes eran `useState` con inicializador constante, así que recargar
—o salir a otra sección y volver, que desmonta el chunk— devolvía al Padrón; y lo peor: **los filtros
de la lista sí sobrevivían** (viven en la URL desde siempre) y quedaban aplicados en una pestaña que
ya no se estaba mirando. ⛔ **No sacar el `key={tab}` de `ListaCanjes`**: `useFiltroUrl` lee la URL
una sola vez al montar, y ese remount es lo único que hace que cada pestaña relea sus filtros.

## Cómo se prueba

`npx vitest run tests/canjes-flujo.test.ts --reporter=dot` es el flujo entero; los otros nueve, por
nombre. Lo que no es obvio:

- 🔴 **`tests/canje-contenido.test.ts` es el único del módulo que prueba COMPORTAMIENTO del
  servidor**, no reglas puras: monta un supabase de mentira y llama a los dos handlers. Prueba la
  cara pública de `api/blob-upload.js`, y ahí el orden de los guards es la mitad de la seguridad —
  el mutante que la mueve debajo de `exigirUsuario` sale con **403 a un pedido legítimo**, que es
  exactamente cómo se rompió la subida de piezas de Meta en prod. **14 mutantes, 14 muertos.**

- 🔴 **Lo que ningún test cubre es la venta en Gestión Nube.** `entregado_at` es lo **único** que
  frena una venta duplicada y **GN no permite anular por API**: dos toques seguidos serían dos ventas
  y dos veces el stock descontado. Hay test y se cazó **mutando la guarda** — si se toca esa zona,
  volver a mutarla.
- 🆕 **`tests/canjes-direccion.test.ts` tiene las dos mitades del guard de la provincia**: la regla
  pura y **el handler del equipo llamándola**, con un supabase de mentira. La segunda mitad es la que
  importa —las fichas que salieron mal las tipeó el equipo, no ella— y sin ella borrar la corrección
  de `persona-editar` deja la suite entera en verde. **9 mutantes, 9 muertos**; el que sobrevivió a
  la primera vuelta fue escribir la provincia **siempre** en vez de sólo cuando hubo corrección.
- 🆕 **`tests/canje-extras.test.ts` mantiene juntas las TRES cuentas del tope**, que es lo único que
  impide que se despeguen: la del panel (`controlDelTope`), la del balance (`itemsVivos`) y la del
  portal, que está escrita a mano en `api/_canje-portal.js`. **3 mutantes, 3 muertos** —sacar el
  filtro del tope, colarlo en `itemsVivos`, y que el portal vuelva a contar los extras—.
- 🆕 **`tests/canje-notas.test.ts` es del handler, no de una regla pura**: monta un supabase de
  mentira y llama a `api/_canjes.js`. Lo que caza es el borrado por posición —el mutante fiel es el
  que interpreta el parámetro como el índice del render, que va **invertido**— y el 404 del id que
  ya no está. ⚠️ El primer mutante que se escribió (borrar el elemento *en la posición del id*)
  **sobrevivió**, y con razón: era la misma función escrita distinto.
- 🆕 **El «¿rindió?» de un UGC también vive en `tests/canje-drive.test.ts`**, y no es un descuido:
  ese archivo ya tiene el único arnés del módulo que llama a `api/_canjes.js` con la sesión mockeada,
  y lo que hay que probar es **comportamiento del handler** (que lea los entregables del canje antes
  de validar), no una regla pura. **7 mutantes, 7 muertos** entre las reglas y el handler.
- 🔴 **`tests/canje-drive.test.ts` cubre el único verbo del módulo que DESTRUYE**: archivar borra el
  archivo del Blob. Fija el orden (anotar y después borrar), que la URL borrada salga de la fila y no
  del pedido, que sólo se toque la carpeta `canjes` y que la subcarpeta no se pise. **9 mutantes, 9
  muertos.** Lo que ningún test puede ejercer es Drive: eso se camina a mano con una carpeta real.
- 🆕 **El extra se camina a mano en los dos lados**: cargá un producto a mano marcado como extra que
  se pase del tope —tiene que entrar, y el cartel tiene que decir el tope y los extras por
  separado— y después **abrí el link desde un celular**: el saldo que ve ella **no se puede haber
  movido**. Y desde el mostrador, un producto que se pase del tope tiene que seguir dando 409.
- 🆕 **El buzón con retiro local y el borrado se caminan a mano**: un canje de BDI con «lo retira» en
  `acuerdo` tiene que mostrar el buzón **antes** de que pase a buscarlo, y borrar una foto desde el
  link tiene que dejar la fila afuera de la base **y** la URL del Blob en 404. Que ella no pueda
  borrar una ya verificada es lo único que sí prueba un test.
- **La subida no se puede ejercer con un test**: hace falta un canje real en `en_curso` con token
  vivo y **abrir el link desde un celular**. Lo que hay que mandar es una foto, un video de más de
  8 MB (arriba de ahí el SDK lo parte y reintenta por pedazos) y un `.mov` de iPhone, que es el
  formato que ya rompió la galería de Ingresos una vez.
- **Una vitrina sólo se arma desde el panel**: el catálogo de TN no se lee de ningún otro lado, ni
  por script. Probar un cambio de vitrina es armar una de verdad, activarla, colgarla a un canje
  acordado y **abrir el link desde un celular** — el portal es lo único del monitor que se usa en un
  teléfono ajeno.
- ⚠️ En localhost el login por Google no anda: se entra por usuario y contraseña.
