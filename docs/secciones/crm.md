# Clientes (CRM) y el panel de WhatsApp — ficha de sección

Sección `clientes`, área `clientes`. Es el CRM mayorista: quién compró, cuándo, cuánto, cuándo hay
que volver a hablarle y qué se le dijo. Reemplazó una libreta y una planilla. Desde ago-2026 tiene
una segunda cara, **el panel de WhatsApp** (`/panel/<telefono>`), que es la misma información
mostrada de a un cliente adentro de un iframe al costado del chat.

## Dónde vive

- Pantalla: `components/crm/` (`CRM.tsx` la tabla, `ClienteModal.tsx` la ficha, `Leads.tsx`,
  `LeadsDelDia.tsx` el bloque de leads arriba de la lista del día, `BancoMensajes.tsx` la ventana
  de los textos de WhatsApp, `Metricas.tsx`, `GuiaTrabajo.tsx`, `useCRM.ts` la carga).
- Panel: `components/panel/PanelWhatsApp.tsx` (cuatro solapas desde el 15-nov: Cliente · Pedidos · Agenda · Pagos) +
  `components/panel/PedidosDelDia.tsx` (Pedidos) + `components/panel/AgendaDelDia.tsx` (Agenda, la lista del día) + `lib/crm/panel.ts` +
  `lib/crm/lista-dia.ts` (quién entra en la lista, con el KV solo). La ruta la resuelve la
  catch-all (`app/[[...seccion]]/page.tsx`, rama `esPanel`), **no** es un archivo de ruta propio.
- Dominio: `lib/crm/` — `core.ts` (agregado RFM + las dos etapas del día), `seguimiento.ts` (las
  escrituras), `leads.ts`, `mensajes.ts` (el banco), `metricas.ts`, `tipos.ts`, `telefono.core.js`.
- Servidor: `api/_crm.js`, por la puerta `api/datos?recurso=crm`. Cinco acciones: padrón (sin
  `action`), `detalles`, `ventas`, `panel` y `lista` (nombre + teléfono + total de un puñado de
  ids, para la lista del día del panel).
- Datos: **desde el corte de BDI, el ERP** (ver abajo); antes, Supabase `clientes` / `ventas` /
  `venta_detalles` (**bdi-only por esquema**: esas tablas no existen en Zattia) + cuatro claves del
  KV de bdi-catalogo: `crmseg`, `crmtel`, `crmleads` y `mensajes` (esta última es un ARRAY bajo
  `{bank}`, no un mapa).

## 🔴 De dónde lee: el ERP desde el corte de BDI (15-nov-2026)

Bruno, 15-nov: «hay que pasar todo al ERP, porque si no perdemos todo; a Darío le tiene que andar, y no
podemos depender de los espejos». `api/_crm.js` le pide cada cosa a una **fuente** con los mismos verbos
(`ventasCrm`, `ventasDeClientes`, `detalles`, `clientes`, `telefonos`, `porNombre`): el espejo de GN o el
ERP. La elige `erp_corte` de BDI (`crmEnErp`, con el caché tolerante de la Caja), ⛔ una variable.
- La fuente del ERP es del **motor**: `motor/crm/lectura.mjs` (se trae con `npm run traer-motor`). Lee
  las tablas (`venta`, `cliente`, `venta_gn`) con índice —la vista `espejo_motor.ventas` filtrada por
  cliente tarda 5 s— y su `test/crm-lectura-pg.mjs` exige que dé lo MISMO que la vista.
- 🔑 **Los ids que ve el navegador no cambian**: un cliente de GN sigue con su número de GN (el
  seguimiento del KV está atado a ése); uno nacido en el ERP lleva su `id_espejo`: **desde 704.001**, pegado al último de GN (703.036). Antes
  arrancaba en 1.000.000.000 y el CRM mostraba «#1000015700» (Bruno 15-nov: «más cerca»). 🔴 El contador de GN
  es compartido y sigue subiendo: un cliente de GN ≥ 704.000 (alta después del corte) la base lo rechaza.
- 🔑 Lo que sólo sabía GN de su historia (fecha de venta, `channel_id`, el cliente que la historia no
  enganchó, ciudad/provincia) se copió UNA vez a tablas del ERP: motor `sql/083` + `bin/historia-gn.mjs`.
  Sin esa copia, el ERP da otra «última compra» en 2.225 ventas y pierde el modo Mayorista en 168.
- 🔴 Sin saber si BDI cortó, **tira** (⛔ elige camino a ciegas). Tests: `tests/crm-erp-servidor.test.ts`.
- Extensión de Chrome: `extension/` (no se despliega; se carga a mano en el navegador).
- Tests: `tests/crm-*.test.ts`. El del panel es `tests/crm-panel.test.ts`.
- «📦 Compra pack / A veces pack / Compra suelto» en la ficha (Darío 18-nov-2026): `lib/crm/tipo-compra.ts`, sale de las ventas
  y detalles que ya trae la ficha (canal 10 y 8, últimos 150 días, solo las 20 compras con detalle). Se calcula en el navegador, ⛔ no se guarda.

## ⛔ Lo que comparte con otras secciones

- **`lib/crm/telefono.core.js`** (`normalizeArgPhone`) lo usan Envíos, Canjes y el portal del
  cadete. Es JS plano porque `api/_crm.js` lo importa desde Node; `core.ts` sólo lo re-exporta.
  Cambiarle la regla mueve a quién se le puede mandar un WhatsApp en cuatro secciones.
- **`components/crm/temperatura.ts`** (`TEMP_UI`) lo dibujan la tabla y el panel. Vive aparte para
  que el mismo cliente no se vea 🔥 en una pantalla y ámbar en la otra.
- **`lib/kv/cliente.ts`** es de las 7 secciones que escriben en el KV, no del CRM.

## 🔴 Lo ESCONDIDO del panel: la cuenta corriente del ERP (31-oct-2026)

**Hay una cara del panel que hoy nadie ve, y ⛔ se saca.** Es la cuenta corriente de BDI en el ERP (plan «BDI directo al
ERP», pedido de Darío del 30-oct): la franja con el saldo y «$ Cargar pago» en el encabezado oscuro, la tarjeta de compras
con saldo / últimos pagos / «Enviar saldo» / «Quién compra», la hoja de cargar pago y el segmento «Cuentas» de Pagos.
- 🔑 **Se construye AL LADO de lo de Darío y se PRENDE el día que BDI pasa al ERP** (Bruno, 31-oct: antes «es basura
  visual porque molesta y no le sirve»). El interruptor es el **corte de BDI** (`erp_corte`, `panelAbierto`): se abre solo, a
  todos los que tienen el permiso. Hasta entonces `PANEL_CUENTA_CORRIENTE` en Vercel lo abre para probar (`1` = todos; una lista
  de usuarios o mails = sólo ellos). Hoy: sólo el mail de Bruno ⇒ para el resto el panel es el de siempre, y por eso **ni
  Darío ni su sesión lo ven en pantalla**.
- Vive en `components/panel/CuentaCorriente.tsx`; del panel sólo hay ENGANCHES: en `PanelWhatsApp.tsx` (`useCuentaPanel`,
  `FranjaCuenta`, `TarjetaCuenta`, `HojaCargarPago`) y en `Pagos.tsx` (`useCuentaPrendida`, `ListaCuentas`). Al
  reordenar el panel, **los enganches se mueven con su bloque, ⛔ se borran**: `tests/panel-cuenta-enganche.test.ts` falla
  si falta uno.
- Servidor: la vista `cuenta-panel` y las acciones `anotar-whatsapp` / `sacar-whatsapp` de `api/_erp-clientes.js`
  (permiso `cuentas`); el pago es el mismo `cobrar-cuenta` de ERP › Clientes. Lee el libro de PRUEBA hasta el corte.
- **Los PEDIDOS mayoristas del ERP** (paso 3, pedido de Darío §2-§3): la tarjeta «Pedidos» (con su pago: Pagado / Pagó una
  parte / Sin pagar), la hoja del pedido (stock al lado, cambiar cantidades, «Enviar a preparar», anular) y «Preparados sin
  pagar» arriba de Hoy. Vive en `components/panel/PedidosMayoristas.tsx` + `api/_erp-pedido.js`; el núcleo es del motor
  (`motor/pedido/venta.mjs`). 🔴 **DOS llaves**: leer = `PANEL_CUENTA_CORRIENTE`; ESCRIBIR = además `VENTA_MAYORISTA_REAL=bdi`
  (409 apagada). Mientras GN viva la venta mayorista la registra la copia de GN del motor: entrar un pedido acá reservaría
  dos veces ⇒ se prende el día del corte, junto con apagar esa copia. Enganches amarrados por el mismo test.
  - **«Agregar producto»** en la hoja: busca en el catálogo del motor (`pedido-productos`, `productosParaPedido`) por nombre,
    SKU o código, con el stock del depósito del pedido y el precio de la lista **mayorista** — el MISMO que cobra el cambio.
    🔴 Sin precio mayorista cargado se ve pero ⛔ se agrega (el motor contesta SIN_PRECIO). El agregado viaja en el mismo
    «Guardar» (`tests/pedido-agregar-producto.test.tsx`). ⛔ el buscador de la Caja: lee el espejo de GN y no trae ese precio.
    Entiende el MODELO (Darío 24-nov): «templado premium 16 pro max» / «16pm» ⇒ el producto va al motor y sólo queda ese
    talle (exacto primero; sin coincidencia, todo). Sin número ⛔ hay modelo («airpods pro»). `lib/erp/buscar-modelo.core.js`.
  - **Número desconocido** (Darío §1): con pedidos «sin entrar» y el chat sin cliente, la tarjeta pregunta «¿Es de un cliente
    que ya tenés?» — buscar (`clientes-panel`, fichas CON id) y elegir anota el número con quién es (`anotar-whatsapp`).
    «Es nuevo» = **nombre; el CUIT/DNI es OPCIONAL** (Darío/Bruno 15-nov; era obligatorio desde el 31-oct) y se completa al
    facturar en la misma ficha. Ficha y número juntos o ninguno (`cliente-nuevo-panel`): sin documento, lo que evita la
    repetida es el número (de una sola ficha ⇒ YA_ANOTADO ⇒ se deshace). 🔴 Un documento que ya tiene ficha ⇒ 409 (⛔ se
    renombra: `guardarCliente` pisa el nombre). 🔴 «Es nuevo» va detrás de `VENTA_MAYORISTA_REAL`.
  - **Número nuevo ↔ «Quién compra»** (Darío 16-nov): «Ya es cliente mío (otro número)» engancha en el CRM (`crm:tel`) Y
    anota el número en «Quién compra» del ERP (`anotarEnQuienCompra`, antes de releer la ficha; ⛔ tira: si falla, avisa). Y al
    revés: un número que ya está en «Quién compra» y el CRM no conoce muestra «Compra por X» con el buscador ya cargado (engancha
    sólo el toque de Darío). Desde la ficha de un LEAD, «Compra por un cliente que ya tengo» hace el mismo enganche (el
    panel mira `crm:tel` antes que los leads ⇒ el chat abre la ficha del cliente; el lead queda como estaba). Ojo: la cuenta se busca por `gn_client_id`; un cliente nacido en el ERP (id ≥ 704.001) ⛔ la encuentra.
  - **Sacar productos con el depósito armando** (Darío 1-dic, M-144): el motor toma lo que baja como FALTANTE (ajuste
    «Faltante o robo») salvo `vuelven`. Al «Guardar» en `en_preparacion` la hoja pregunta por renglón «No estaba» / «Vuelve
    al estante» (`lib/erp/bajas-pedido.core.js`, packs incluidos) y manda `vuelven`; en `preparado` ⛔ pregunta: todo va en
    `vuelven` (lo incompleto sigue «en preparación», así que ahí ⛔ pudo faltar). Antes el panel ⛔
    preguntaba: un cliente que sacaba algo dejaba el stock de menos. Test `pedido-baja-armando`.
  - **Precios de la tienda en la hoja del pedido** (Darío 18-nov): al agregar o cambiar, el precio lo pone la PUERTA
    (`preciosDelCambio` en `api/_erp-pedido.js`) con las reglas de bdi-catalogo (`api/_tienda-precios.js` lee `/api/config`,
    `cyber.json`, `lotes.json`; la cuenta pura en `lib/erp/precio-tienda.core.js`, COPIA de `index.html` del catálogo): pack
    (se cambia por packs enteros; ⛔ pack y suelta del mismo diseño), oferta (Cyber o margen < `ofertaMargen`), precio por
    modelo, y descuento por monto sobre TODO el pedido (sólo a lo regular; aparece o se va). Lo que ya estaba conserva su
    precio salvo lo regular, que recalcula el %. Precio a mano: quien cambia el pedido (24-nov: con `esDario` el panel de WhatsApp lo escondía; el panel es sólo de Darío), en lo nuevo y también en lo que ya estaba (25-nov, M-124: antes se perdía sin avisar). «Corregir precio» de la venta (ERP) reescribe el pedido y carga la diferencia en la cuenta (`motor/venta/correccion.mjs`). ⚠️ Una funda al 5% guardada se lee como regular: el próximo cambio le recalcula el % por monto. El motor respeta
    el `precio` que le llega (areben-motor 804c692). Packs vendidos ⇒ `lotes:vendidos` del catálogo por
    `POST /api/config?accion=packs-panel` con `PANEL_LLAVE_CATALOGO` (en los DOS proyectos de Vercel); sin llave guarda y
    avisa. Promos por cantidad (`descuentos.promos`, por `producto.categoria`) también: 🔴 sin ellas, el 18-nov un cambio le
    sacó el 10% a los smartwatch de un pedido del catálogo (#121). Si la tienda ⛔ contesta, guardar da 503.
  - **Pagos del pedido** (Darío §4): «$ Cargar pago» en la hoja del pedido abre la MISMA hoja de la cuenta, con lo que falta y
    `imputar` a ese pedido; lo que sobra va a lo más viejo y recién sin deuda queda a favor (regla del 18-oct). **N° de
    operación** opcional: si otro pago vivo ya lo usa, el motor contesta OPERACION_REPETIDA, la hoja dice cuál y «Cargar
    igual» lo manda sabiendo. 🔴 **Tolerancia $1.000** (Bruno 31-oct): faltando eso o menos el pedido se ve «Pagado» y va a
    «Despacho», pero ⛔ se perdona: la diferencia SIGUE en la cuenta. «A dónde fue la plata»: ⏸️ a futuro, con las deudas de
    proveedores (`tests/pedido-cargar-pago.test.tsx`, `tests/panel-cuenta-pantalla.test.tsx`).
  - **«Sin cliente»** (Hoy, Darío 15-nov; antes «Falta el cliente»): el pedido que entró a la ficha general «Pedido mayorista».
    «Elegir cliente» anota el número y le pasa el pedido, sin chat; tocar el pedido abre su hoja. Textos de Darío: sin pie,
    ⛔ aviso al terminar y ⛔ se habla de fundas «apartadas» en el panel (`tests/panel-elegir-cliente.test.tsx`).
  - **La ficha con el ERP** (Darío 15-nov, página https://claude.ai/artifact/XiTbXCnZ4RqBs6Gog2Ea9m): saldo en UNA línea con el
    crédito al lado (`FranjaCuenta`, «Sin crédito» / «Con crédito · hasta $X · N días»); «$ Cargar pago» arriba sin pedido abierto que
    deba, o si debe MÁS que esos pedidos (saldo viejo: el pago va a lo más viejo; Darío 18-nov). Abajo, en orden: «Lo que sigue» (`loQueSigue`: sin cliente → armado sin pagar →
    compra vieja, uno a la vista y «+N más»), Pedidos con barra Pedido·Pago·Preparación·Despacho y el botón del paso, Logística,
    la cuenta (sólo si debe), notas, última compra y «Más del cliente» plegado (Quién compra se abre solo con número sin anotar).
    Sin la temperatura («Sin marcar»): sale de la ficha, de los filtros de la Agenda y de la columna «Cómo viene» del CRM
    (el dato queda: los 🧊 Fríos del CRM lo siguen leyendo). `tests/panel-ficha-lo-que-sigue.test.ts`.
  - 🔴 **Anular un pedido = sólo Darío y Bruno** (+ el usuario «CRM», que usa SÓLO Darío, 7-dic), con motivo, chico al final de la
    hoja (Darío 15-nov). El servidor lo frena con `puedeAnularPedido` (`lib/crm/anular-pedido.core.js`: `esAprobador` o login
    `CRM`) → 403; la pantalla esconde el botón al resto.
- **Situación crediticia** (Bruno 31-oct, «sumalo»): en la tarjeta de cuenta, «Ver situación en el BCRA» consulta la
  Central de Deudores PÚBLICA del BCRA (sin clave, gratis; `lib/erp/bcra.core.js` + `situacionBcra`/`bcraDelPanel` de
  `api/_erp-clientes.js`, vista `bcra-panel`, permiso `cuentas`, misma llave del panel). Situación por banco, deuda, 12 meses
  y cheques rechazados. 🔴 **El monto de las deudas viene en MILES de pesos** (manual del BCRA) y el de los cheques en pesos;
  un 404 «No se encontró» = ⛔ debe nada, ⛔ es error. El CUIT sale de la FICHA (⛔ del navegador); con DNI ⛔ hay consulta.
  ⛔ se guarda ni se consulta sola (`tests/erp-bcra.test.ts`, `tests/panel-bcra-pantalla.test.tsx`).
- **Facturas del cliente** (facturación de mayoristas, Darío §5, Bruno 31-oct): bloque «Facturas» de la tarjeta
  (`components/panel/FacturasCliente.tsx`; servidor `api/_erp-factura-mayorista.js`, núcleo `lib/erp/factura-mayorista.core.js`).
  Lista las facturas de la FICHA (`facturas.cliente_id`) con su PDF (jsPDF se carga recién al pedirlo) y «Hacer factura libre»:
  sin venta, renglones a mano, suma al techo del mes, ⛔ mueve stock ni la cuenta corriente. 🔴 **Doble llave**: verlo = panel;
  facturar ADEMÁS `VENTA_MAYORISTA_REAL` (en prod el ARCA es el REAL). A/B por la condición de la ficha con lo que ACEPTA ARCA
  (RI y monotributo ⇒ A, medido 31-oct; «monotributo ⇒ B» de Darío queda como pregunta). Sin datos fiscales se piden en el
  mismo paso y se guardan con `ponerFiscalCliente` del motor (la MISMA ficha: las de GN vienen sin documento y `guardarCliente`
  crearía otra). 🔴 **«⛔ pasarse» lo frena la BASE** (`sql/migrate-facturas-mayorista.sql`, disparador con candado por venta):
  clases `venta`/`parte`/`libre`. Falta la PARTE por monto (`partePorMonto` ya está, sin puerta). «Mail» en cada factura: Mailer
  (SES), en homologación sólo a una casilla @arebensrl.com.
- **«Facturar» en la HOJA DEL PEDIDO** (Darío §5, 31-oct): la factura ENTERA de la venta del pedido, por su total como está, a
  la ficha del pedido (`facturarPedidoPanel` → la MISMA `facturarVentaPropia` de la Caja con el receptor ya armado: ⛔ guarda otra
  ficha; la fila sale `clase: 'venta'` + `cliente_id` ⇒ aparece en «Facturas» de la tarjeta). La hoja muestra «Facturado ✓» con
  el número, o «Facturado $X de $Y» con partes (`conFacturacion` + `facturacionDelPedido`; una factura que su NC dejó en cero ⛔
  cuenta). Misma doble llave. Si el pedido ⛔ está preparado, avisa: lo que falte en el depósito se corrige ANTES de facturar.

## Reglas que el código no dice

- 🔴 **La clave `crm:seg:bdi` no tiene backup en ningún lado.** Son 305 clientes, 274 ★ y las notas
  cargadas a mano, y **cada guardado reescribe el mapa entero**. Por eso `guardarMapa` exige el
  flag `cargado` y por eso el panel, además, **relee justo antes de escribir**
  (`guardarConRelectura`): se queda abierto horas al costado de WhatsApp mientras la sección, en
  otra pestaña, toca la misma clave. Sin la relectura, un clic en el panel a las 6 de la tarde
  pisaría todo lo que se hizo en el CRM desde la mañana.
- 🔴 **El panel guarda AL INSTANTE y en FILA** (25-oct-2026, `lib/crm/guardado-al-instante.ts`).
  Medido: cada guardado tardaba 1,6-1,8 s (releer 0,7-0,8 + reescribir 0,8-1) con la pantalla
  mostrando lo de antes. Ahora se dibuja enseguida y el servidor va por detrás, de a uno; si falla,
  vuelve a lo confirmado y avisa en rojo. ⛔ **Todo lo que el panel escribe en `crm:seg`/`crm:leads`
  pasa por `filaSeg`/`filaLeads`** (ficha, «Falta la fecha» de Hoy, alta de lead): sin el botón
  apagado, un guardado por fuera de la fila lee el mapa con otro en camino y lo borra.
- 🔑 **Las lecturas de «Hoy» salen al abrir `/panel`, sin esperar a la sesión** (`lib/crm/precarga.ts`,
  desde `page.tsx`). Una adelantada que falló ⛔ se usa: se vuelve a pedir — un cuaderno leído
  como `{}` es «no hay nadie para contactar».
- 🔴 **El panel lee el KV SIEMPRE, haya chat abierto o no.** Estaba adentro del efecto de la
  ficha, después del `if (!telNorm) return`: con la solapa "Hoy", abrir el panel sin chat dejaba el
  mapa vacío y la lista anunciaba **"No hay nadie para contactar hoy"** con ~300 vencidos adentro.
  Un error que se lee como una buena noticia no lo reporta nadie. Hoy son dos efectos separados y
  la lista no se monta hasta que `kvListo`. ⚠️ El efecto de la ficha lee el mapa de un **ref** y no
  del estado: si dependiera de `crmSeg`, cada guardado volvería a pedirle la ficha al servidor.
- 🔑 **La lista del día del panel se arma en DOS pasos, y el orden importa.** Primero quién entra,
  con el KV solo (`lista-dia.ts`: 771 entradas, pesan nada); después el nombre, el teléfono y el
  total, de esos ~90 y no de los 12.485 del padrón (`action:'lista'`). Al revés sería bajar el CRM
  adentro de WhatsApp.
- 🔴 **El panel mira TRES lugares para saber de quién es el chat, y el tercero faltaba.** Padrón
  (servidor) → `crm:tel` → **`crm:leads`** (24-ago-2026). Sin el tercero, volver al chat de un
  prospecto ya cargado lo daba por número nuevo **y ofrecía cargarlo otra vez**: el 24-ago ya había
  **2 números duplicados** hechos así ("Maximo"/"Maximo Valdiviezo", "Ximena"/"Ximena"), y **25 de
  31 leads activos sin ninguna fecha**, porque desde el chat no se podía agendar.
  Los leads van **últimos** a propósito: si la persona ya compró, la ficha de cliente dice más.
- ⚠️ **`indexarTelefonos` NO sirve para los leads.** Descarta toda fila sin id numérico entero
  (`Number.isInteger`) y los ids de los leads son texto (`l1756…_12345`): pasarlos por ahí devuelve
  vacío **siempre, sin error y sin aviso**. `leadsPorTelefono` hace el mismo cruce de dos pasos a
  mano sobre los 40 prospectos (`cola` se exporta justo para eso). Lo cazó un test, no el navegador.
- 🔴 **DOS guardas contra el borrado en masa, y cubren cosas distintas** (la segunda, 24-ago-2026).
  `cargado` cubre **"no pude leer"**: sin lectura previa no se escribe. Lo que faltaba era
  **"leí bien y vino vacío"** — si la clave se borrara o venciera del lado del servidor, la lectura
  sale `{ok:true, dato:{}}`, un éxito indistinguible de una clave nueva, y el guardado siguiente
  escribe un mapa de un cliente encima de 771. Ahora `lib/kv/cliente.ts` **anota cuántas entradas
  llegó a ver en cada clave y rechaza la escritura que encoja a menos de la mitad** (`motivoSiEncoge`,
  piso de 20 entradas). Vale para los mapas, las listas, los cupones, el banco y las resueltas: la
  clave sin backup del CRM no es la única así.
  ⚠️ **La cuenta es por pantalla abierta**, y tiene que serlo: una clave que de verdad está vacía
  —marca nueva, sección estrenada— tiene que poder escribirse. Lo que impide es que una pantalla que
  YA vio 771 guarde 3.
  ⚠️ **No protege de borrar de a uno**: 400 clientes borrados uno por uno pasan. Para eso está la
  copia diaria, que es la otra mitad.
- 🔑 **La copia diaria corre sola en la Mac** (24-ago-2026), no en Vercel:
  `~/Library/LaunchAgents/com.bdi.respaldo-crm.plist` → `scripts/crm-kv.mjs --dump --out
  ~/Bruno/respaldos-crm --conservar 30`, todos los días 13:30. Va **fuera del repo** (un `git clean`
  se llevaría puesta una copia guardada adentro) y **fuera de Vercel** porque el dump necesita
  `MONITOR_PASS`, que en la Mac ya está en el `.env` y en Vercel habría que cargar a mano.
  ⚠️ **Si el dump sale incompleto no poda**: cambiar 30 copias buenas por una rota es peor que no
  copiar. ⛔ La contra de este camino: **si la Mac está apagada todo el día, ese día no hay copia**.
  El log de la última corrida es `~/Bruno/respaldos-crm/_ultimo.log`.
- 🔑 **La nota no es una cosa, son CUATRO** (24-ago-2026). En `crm:seg:bdi` conviven ahora
  `pendiente` (⏳ una línea, con tilde de "listo"), `tener_en_cuenta` (📌 cómo es el cliente, no
  vence), `despacho` (📦 cómo se le manda) y la bitácora `notas` de siempre. Salió de contar las
  375 notas cargadas: el ~70% es "lo que hice", dura horas, y **tapaba** a las otras dos porque
  sólo se veía la última. Las notas viejas **no se migraron** — se quedan en la bitácora, que es
  donde estaban bien.
  ⚠️ Los tres campos nuevos se guardan **sin la clave cuando están vacíos** (`conTexto` en
  `seguimiento.ts`, no `conPatch`): tres claves en `''` por 744 clientes se pagan en cada POST del
  mapa entero, y ensucian el diff contra el dump que es como se verifica que no se pisó nada.
  ⚠️ **`cumplirPendiente` devuelve el mismo mapa por identidad** si no hay pendiente cargado, para
  que la capa de arriba pueda ahorrarse un POST de 133 KB.
- ⚠️ **`NOTAS_RAPIDAS` vive en `lib/crm/seguimiento.ts`, no en cada pantalla.** Son los seis textos
  que Bruno escribe de verdad (contados sobre las 375 notas: cubren más de la mitad) y los dibujan
  **la ficha del CRM y el panel de WhatsApp**. Estaban duplicados con listas distintas. **Escriben
  en el cuadro, no guardan solas**: casi siempre hay algo que agregarle, y una nota guardada de un
  toque equivocado hay que ir a borrarla a la sección.
- ⚠️ **UNA divergencia conocida entre el panel y la sección, y es a propósito.** En la sección,
  entre dos calientes, el que más compró baja un escalón (`prioridadContacto`); eso necesita el
  total de cada uno, o sea las ventas. En el panel los calientes salen mezclados, por fecha. Los
  FRÍOS sí respetan el criterio de la sección —primero el que más compró—: son pocos y sus totales
  vienen con los nombres. `tests/crm-lista-dia.test.ts` fija lo que NO puede divergir: quién está
  vencido, con qué fecha y con cuántos días.
- 🔑 **Cambiar de chat NO recarga el panel.** La extensión le pasa el número por `postMessage` y
  adentro sólo cambia un estado. Reasignar el `src` del iframe —como se hacía— volvía a bajar el
  bundle, revalidar la sesión y releer las 771 entradas del KV **por cada cliente**. El `src` queda
  para la primera carga y para cuando el panel todavía no cargó (`load` del iframe).
- 🔑 **Desde la lista, la ficha se pide por `clienteId` y no por teléfono.** Se saltea el índice de
  12.500 números y, sobre todo, **no espera a que WhatsApp abra el chat**: el clic dispara las dos
  cosas a la vez. Cuando el chat abre, si el teléfono coincide con el pedido no se vuelve a buscar
  nada.
- 🔑 **Abrir el chat lo hace la EXTENSIÓN, no el panel.** Adentro corre el monitor en un iframe: no
  puede tocar la pestaña de WhatsApp. Manda el teléfono por `postMessage`. 🔴 El listener de
  `sidepanel.js` **filtra por origen** (`monitorareben.vercel.app`): sin eso, cualquier página
  embebida podría hacer navegar la pestaña de WhatsApp a donde quiera.
- ⛔ **Abrir el chat SIN recargar WhatsApp: probado y no se puede** (23-ago-2026). `send?phone=`
  recarga WhatsApp Web entero, ~5 s por cliente, y es lo que más se siente del circuito. Lo que se
  intentó y hasta dónde llegó, para que nadie lo repita a ciegas: el wid se arma bien
  (`createUserWidOrThrow` con sólo dígitos), la conversación se encuentra **en 0 ms**
  (`ChatCollection.get`) — pero **mostrarla falla**: `Cmd.openChatBottom`, `openChatAt` y
  `openChatFromUnread` se rompen las tres con *Cannot read properties of undefined* sobre un chat
  traído de la colección, y funcionan con `getActive()`. O sea que al modelo le falta algo que sólo
  tiene el chat ya abierto; ahí encalla y ahí habría que retomar. ⚠️ Ojo `getLatestChatForWid`:
  devuelve un REGISTRO de la base, truthy y sin `id`, así que hay que validar antes de aceptarlo —
  aceptarlo fue lo que enmascaró el problema media hora.
  ▶️ **15-oct-2026: segundo intento, con red** (`abrirAca` en `pagina.js`). Busca la conversación
  que YA existe comparando el teléfono del contacto (las conversaciones viven con LID, no con
  `@c.us`) y prueba `openChatBottom({ chat })` además de `openChatBottom(chat)`; verifica con
  `getActive()`. Si no queda abierta, o `pagina.js` no contesta en 2 s, `sidepanel.js` recarga con
  `send?phone=` como siempre. ⏭️ Falta verlo en el WhatsApp real: la consola dice
  `[BDI] abrir chat sin recargar: sí/no`.
- 🔑 **Lo que sí compensa la demora**: la ficha no espera al chat. Se pide por `clienteId` en el
  mismo instante del clic, así que mientras WhatsApp recarga, el panel ya tiene al cliente.
- 🔑 **El panel NO baja el CRM.** La sección baja 27.990 ventas y 12.485 clientes (~6 s, 5 MB)
  porque muestra una tabla de todos; el panel se rearma en cada cambio de chat, así que pide la
  consulta puntual (`action:'panel'`). Es la única razón por la que esa acción existe.
- 🔑 **Los números y el resumen de compras del panel salen de `lib/crm/core.ts`**, el mismo módulo
  que la ficha grande. Si el panel recalculara por su cuenta, un día las dos pantallas dirían
  cosas distintas del mismo cliente y no habría forma de saber cuál miente.
- 🔑 **El cruce por teléfono se hace de este lado, no en PostgREST.** El padrón guarda el teléfono
  **como se cargó en Gestión Nube** (con 0, con 15, con guiones), así que no hay consulta que lo
  encuentre: se normalizan los 12.500 y se compara normalizado contra normalizado. El índice queda
  en memoria de la función 10 minutos (`TTL_INDICE`), contra un padrón que se sincroniza una vez
  por día.
- 🔴 **Con dos candidatos, el panel pregunta.** El segundo intento del cruce compara los últimos 8
  dígitos y por eso puede traer más de uno; elegir el primero significa **anotar el contacto en la
  ficha de otra persona**, en silencio y sin forma de enterarse.
- 🔑 **Un cliente descartado igual muestra ficha en el panel.** Sale de la tabla a propósito, pero
  si te está escribiendo existe: mostrarlo como desconocido llevaría a cargarlo otra vez como lead.
- ⚠️ **`es_mayorista` no es cosmético**: arma la consulta de ventas. El KV se lee SIEMPRE antes que
  las ventas, y un `Promise.all` "de sentido común" hace desaparecer a los 274 clientes ★ en
  silencio (está comentado en `useCRM.ts`, pero se pierde de vista al refactorizar).
- 🔴 **Adentro del panel, el ingreso con Google da 403 y no tiene arreglo del lado nuestro.**
  `entrarConGoogle` manda la ventana entera a Google (flujo de redirección) y Google **rechaza su
  login dentro de un iframe**, por política propia. Se entra con **usuario + contraseña**, que es lo
  que el panel necesita una sola vez. El arreglo de verdad, si algún día molesta: abrir el ingreso
  en una ventana aparte (`window.open`, donde Google sí lo acepta) y que ésa le devuelva el token al
  panel por `postMessage` — las dos son del mismo origen, así que puede guardarlo en el
  `localStorage` particionado.
- ⚠️ **La sesión del panel es aparte.** Adentro de un iframe de otro sitio, Chrome le da al monitor
  un `localStorage` particionado: hay que entrar una vez más ahí adentro, aunque el monitor esté
  abierto en otra pestaña. No es un bug y no se puede evitar sin cookies de terceros.
- 🔑 **El día tiene DOS etapas, y los fríos son la segunda.** Los chips de día (Atrasados / Hoy /
  Mañana / Esta semana) sacan a los 🧊 fríos (`sinFrios`), y el chip **🧊 Recuperar** trae la
  tanda de fríos del día: `TANDA_FRIOS` = 10, los que más compraron entre los que están vencidos.
  ⚠️ **No es un descarte**: Bruno trabaja fríos todos los días y tiene buenas recuperaciones; lo
  que no funciona es tenerlos mezclados, porque entonces no se termina ninguna de las dos listas.
  Medido el 23-ago-2026: 50 de los ~300 atrasados eran fríos.
- 🔑 **La tanda rota sola y no guarda nada.** Al registrarle el contacto a un frío se le fija el
  próximo, sale de vencidos y suben los diez siguientes. Un "ya lo mostré hoy" persistido sería
  un dato más que mantener para el mismo resultado.
- 🔴 **`friosParaRecuperar` incluye el estado `none`.** `setTemperatura` **no carga ninguna
  fecha**: un cliente sin cadencia ni fecha manual que se marca frío queda en `none` y, sin esa
  línea, salía de la lista del día por frío y de la de recuperación por no tener fecha —
  desaparecía del sistema en silencio. Hoy los 67 fríos tienen fecha; el caso se abre solo la
  próxima vez que se enfríe a alguien sin seguimiento.
- 🔑 **Los contadores de los chips salen de `contarPorDia`, no de `contarKpis`.** `contarKpis` es
  paridad con el legacy y no sabe de fríos: contarlos ahí hacía que el chip dijera 302 y la tabla
  mostrara 252. La misma función cuenta y filtra.
- 🔑 **Los leads entran en la lista del día** (`leadsDelDia` + `LeadsDelDia.tsx`), como bloque
  arriba de la tabla y no como filas: la tabla tiene 5 columnas de compras y un lead no compró
  nunca. Medido el 23-ago-2026: 37 leads cargados, **4 con un contacto registrado** y 6 que igual
  compraron — no sobran, no aparecían cuando se trabaja.
- 🔴 **Un lead `none` (sin cadencia ni fecha) entra igual en Atrasados.** 25 de los 28 activos
  estaban así: vienen del CRM viejo, donde cargar un lead no obligaba a agendarlo. Con la regla
  de los clientes, el bloque habría mostrado 3 de 28 y el problema seguía intacto. Y al marcarle
  "Le escribí hoy" se le pone cadencia **semanal** si no tiene — el mismo default del formulario
  del panel —, porque si no vuelve a quedar sin fecha y reaparece para siempre.
- 🔴 **El bloque de leads relee el mapa antes de escribir.** La pestaña Leads tiene su propia
  copia en memoria y guarda el mapa entero: sin la relectura, un clic en el bloque pisaría lo que
  se acabara de hacer allá. Misma disciplina que el panel de WhatsApp.
  ⚠️ **Y la pestaña Leads NO la tenía** hasta el 29-ago-2026 — el agujero era al revés del que este
  párrafo cuidaba. Ver el bloque del final.
- 🔑 **El banco de mensajes se edita desde una VENTANA, no una pestaña** (botón "Mensajes", al
  lado de "Guía de trabajo"). Se retoca cada tanto, no todos los días. **Los grupos los arma el
  que vende**: la división de fábrica (dormido / objeciones / canal) no es la de nadie. Se carga
  al abrirse, no con la sección.
- ⚠️ **No reponer el botón de WhatsApp en la tabla.** Bruno tiene a todos los clientes agendados y
  los busca por nombre. Este panel es justamente la dirección contraria: trae el monitor a donde ya
  se trabaja.

## 🗺️ Pestaña «Mapa» — locales nuevos de Google Maps (27-oct-2026, parte 1)

Pedido de Darío el 26-oct: los locales de la costa (Gesell, Pinamar, Madariaga, Mar del Plata) que
no son clientes ni leads, en un mapa al lado de Clientes/Leads/Métricas. **⛔ No van al panel de
WhatsApp**: un local vive sólo acá («Sin contactar») hasta que **responde → pasa a Lead**, y ahí sí.

- Dónde vive: `components/crm/MapaLocales.tsx` (filtros, lista, ficha) + `MapaLeaflet.tsx` (el
  dibujo) · `lib/crm/prospectos.ts` (navegador) + `prospectos.core.js` (reglas que comparten el
  servidor y la carga) · `api/_prospectos.js` (`?recurso=prospectos`) · `sql/migrate-prospectos.sql`
  · `scripts/prospectos-cargar.mjs` · `tests/crm-prospectos.test.ts`.
- 🔑 **En la BASE, ⛔ no en el KV**: `prospecto_local` (el local + su estado) y `prospecto_evento`
  (cada toque es una fila: contacto por medio, cambio de estado, nota, con quién y cuándo). Nada
  se reescribe entero y el historial no se pisa. La estadística por tanda/medio (parte 2) sale de
  contar eventos.
- 🔑 **Tocar un medio abre el canal Y anota el contacto**, un solo gesto. La ventana se abre antes
  del pedido al servidor (si no, el navegador la bloquea).
- 🔴 **El lead lo crea el NAVEGADOR, con `guardarLeadsConRelectura`**, y recién después se ata
  `lead_id` en la base. El servidor ⛔ escribe el KV: sería una segunda puerta a `crm:leads` sin la
  relectura. Antes de crear se busca un lead con el mismo teléfono (`leadExistente`) para no
  duplicar. Si se cae el segundo paso, volver a tocar encuentra el mismo lead.
- El id del local es nombre + punto (`idDeLocal`): la búsqueda de dentro de 6 meses se vuelve a
  cargar con el mismo script y suma sólo los nuevos, sin tocar estado ni historial.
- Mapa de OpenStreetMap (gratis, sin clave). Los colores van por clase CSS: Leaflet escribe el
  color como atributo SVG y ahí un `var(--mo-*)` no se resuelve. Sin contactar = violeta (brand),
  contactado = amarillo, respondió = verde, descartado = rojo tenue. 🔑 Sin contactar NO va en gris:
  es lo que hay que trabajar y tiene que llamar la atención (pedido de Darío, 27-oct).
- **Tandas (parte 2, 27-oct)**: `sql/migrate-prospectos-tandas.sql` (`prospecto_tanda` +
  `prospecto_local.tanda_id`). «Crear tanda» elige ciudad + cantidad y `elegirParaTanda` toma los
  más fáciles de contactar (WhatsApp seguro → teléfono → Instagram → correo, después reseñas).
  🔑 Un local entra a UNA tanda y queda: sólo entran «sin contactar» sin tanda, y ese filtro va
  también EN EL UPDATE del servidor (dos tandas a la vez no se pisan). La cuenta de la tanda
  (`resumenTanda`) sale de sus locales. Sin la tabla, el botón no aparece y el mapa anda igual.
- 🔴 **Tocar un medio NO anota el contacto**: abre el canal y la ficha pregunta «¿Le escribiste?»;
  se anota sólo con «Sí». Antes se anotaba con el toque y abrir el chat para mirar dejaba el local
  «Contactado» (le pasó a Darío el 27-oct; se limpió a mano).
- **Por medio (28-oct)**: `estadisticaPorMedio` — contactados (locales distintos por medio),
  respondieron y compraron. 🔑 La respuesta se la lleva el ÚLTIMO contacto ANTES del «Respondió»,
  sacado del historial: ⛔ no `ultimo_medio`, que se mueve con el seguimiento. «Compraron» = el lead
  atado está «comprado» en Leads (`leadsComprados`, se lee el KV al abrir; si falla, queda en 0).
  Va sobre lo filtrado (ciudad + tanda); sin contactos no se muestra. La línea de la tanda suma
  «compraron».
- **Tipo y «Venden fundas» (28-oct)**: chips «Tipo» con el rubro de Google (Accesorios, Celulares,
  Reparación, Informática, Electrónica — en ese orden, `rubros`) y, si hay alguno marcado, «Venden
  fundas» (`vende_fundas`, sql/migrate-prospectos-fundas.sql). La marca la pone
  `~/Bruno/leads-mapa/marcar_fundas.mjs` con las búsquedas «fundas para celulares / fundas iPhone
  {ciudad}» de Maps (cruce por id, teléfono o cercanía). 🔑 «Crear tanda» respeta el tipo y las
  fundas elegidos en el mapa (la ciudad se elige adentro). `vende_fundas` es opcional en el tipo:
  la pantalla anda antes de correr el SQL.
- ⏭️ Falta: los mayoristas actuales en el mapa. ⚠️ 28-oct: de 889 mayoristas sólo 85 tienen una
  dirección con número y 139 una ciudad en alguna venta: ubicarlos es por ciudad o a mano.

## Lo que ya se rompió acá

- El padrón entero se leía desde el navegador con la anon key: nombre, mail, teléfono y ciudad de
  12.523 personas a disposición de cualquiera. Cerrado en la Fase S → `api/_crm.js`, docblock.
- PostgREST corta en 1.000 filas sin avisar y el legacy no paginaba: 445 ventas y $12,5 M sin
  contar (f8977ca). Hoy se pagina con `id` de desempate en el `order` → `api/_crm.js:paginar`.
- El upsert de clientes de los syncs de ventas pisaba el teléfono bueno con vacío. Arreglado el
  23-ago-2026 con `ignoreDuplicates` + `scripts/sync-clientes.js`; de ahí salieron los 463
  teléfonos que hicieron viable el panel (722 de 785 mayoristas tienen teléfono usable).

## 🏷️ EM anotado antes de que pague (Darío 30-nov-2026)

La clienta nueva elige EM y Envío Nube ya dio el número, pero el pedido llega a Logística recién al enviarlo a preparación (y eso
espera el pago). En la hoja del pedido, debajo de «Envío», va **«EM»**: se anota cuando sea y se carga solo en Logística (forma EM
+ número) cuando el pedido llega. Si no paga, nunca llega y no pasa nada.
- Nota: Blob `logistica/em-anotado/<numero>-<sello>.json` (`api/_logistica-em.js`; ⛔ toca el pedido del ERP). Decisión pura en
  `lib/crm/em-anotado.core.js`. Acciones `em-anotado` / `em-anotar` (admin) por `recurso=logistica`.
- Se carga: al enviar a preparación (`api/_erp-pedido.js`, `waitUntil`, ~10 s), al anotar si ya estaba, y el cron de vercel.json
  cada 10 min (`tarea=em-anotados`, CRON_SECRET). ⛔ Pisa un EM que ya estaba: queda `estado: 'error'` y la hoja lo dice.
- El cron mira antes el pedido en el ERP (30-dic, pedido de Ger): anulado ⇒ borra la nota; sin mandar a preparar ⇒ ⛔ le pregunta
  a Logística. Si el ERP no contesta, no borra nada.
- Ya cargado, se cambia desde Logística (la tarjeta de la ficha). Tests: `tests/logistica-em-anotado.test.ts`.

## Pendiente

- ✅ **Probado en WhatsApp real el 23-ago-2026** (v0.2.0): la ficha aparece al costado del chat.
  ▶️ Falta ver en el uso diario **cuántos chats cruzan bien** contra el padrón — 722 de 785
  mayoristas tienen teléfono usable, así que el resto va a caer en "número nuevo".
- ▶️ Ponerle un ícono a la extensión: hoy Chrome le pone el cuadradito gris por defecto.
- ✅ **La lista del día ya está adentro del panel** (v0.3.0, 23-ago-2026): solapa "Hoy", 25 para
  contactar + la tanda de 10 fríos, y tocar un nombre abre su chat.
- ▶️ Del diseño acordado quedan afuera: **guiones** de la guía de ventas que escriben en el cuadro
  de WhatsApp, "**pidió y no teníamos**", el tilde de **difusión** y el **de dónde salió** del lead.
- ▶️ "Abrir la ficha completa" lleva a `/clientes` a secas: **la sección no tiene deep link** a un
  cliente. Es una línea de estado en `CRM.tsx` (`modalId`) leída de la URL.
- ⚠️ Los contactos registrados **todavía no se muestran en ningún lado**: el embudo de la Parte 9
  (contactados → respondieron → compraron) hay que sumarlo a la pestaña Métricas. Hasta que eso
  pase, el dato se junta pero no se lee. Medido el 23-ago-2026: `contactos[]` tiene **0 entradas**
  — el panel recién arrancó.
- ▶️ **El banco de mensajes todavía no se ve en el panel de WhatsApp.** Ya se edita desde la
  sección; falta que el panel muestre los grupos con `[Nombre]` completado (`completar`, en
  `lib/crm/mensajes.ts`) y un botón para copiar cada uno. ⚠️ Escribir el texto **adentro** del
  cuadro de WhatsApp quedó descartado por ahora: es la parte que ellos cambian seguido.
- ✅ **Las notas separadas en cuatro y el repaso visual del panel: hechos el 24-ago-2026.** Ver
  el bloque del final. Lo que sigue afuera del panel: el embudo en Métricas (y recién ahí bajar
  "¿Cómo te fue?" a dos botones), la ciudad y el Instagram cargables desde el panel, los
  seguidores de Instagram y el banco de mensajes.
- ▶️ **`[producto]` NO se completa solo, a propósito.** En un mensaje de postventa es lo que
  compró el cliente, pero en uno de novedad es lo que acaba de llegar —igual para todos ese día—
  y eso el sistema no lo sabe. Rellenarlo con la última compra manda "¿cómo te fue con la funda?"
  a alguien que la llevó hace ocho meses.
- ▶️ La **temperatura casi no está cargada**: 7 calientes, 4 templados, 67 fríos y **693 sin
  marcar** (que se leen como templados). Hoy la única marca que filtra de verdad es la de frío.
- ⚠️ El monitor **no manda `X-Frame-Options` ni `frame-ancestors`**, o sea que cualquier sitio lo
  puede embeber. Hoy eso es lo que hace posible el panel; el día que se acote, hay que dejar
  entrar al origen de la extensión.
- ⚠️ 3 clientes con el teléfono mal cargado en GN (Mariano Borgiattino, Octavio Passarini, Julieta
  Sosa) y 63 sin ficha. Al de la característica de más lo rescata el segundo intento del cruce; a
  los otros no.

## 🔴 WhatsApp ya no publica el teléfono (23-ago-2026)

Lo primero que se probó no anduvo, y la causa no era el selector: **el dato ya no está en la
página**. Medido sobre la cuenta de BDI (WhatsApp Business, build de 2026 con el ocultamiento de
teléfonos ya migrado — `localStorage.PhoneNumberHidingThreadPromotionMigrationState === "migrated"`):

- El `data-id` de un mensaje era `false_5493834270554@c.us_3EB0…` y **ahora es sólo el id del
  mensaje** (`3EB0E65E341B647932F5`).
- **No queda un teléfono en ningún atributo de la página.** Se recorrieron todos.
- Las conversaciones se identifican con un **LID** (`###############@lid`), un número interno de 15
  dígitos que no es el teléfono de nadie. `#main` sigue existiendo; el jid, no.
- El store `lid-pn-mapping` de IndexedDB, que sonaba al puente obvio, **está vacío** (0 registros).

⇒ Ningún retoque de selectores lo arregla. El teléfono se saca de la memoria de la aplicación:
`require('WAWebChatCollection').ChatCollection.getActive()` → `chat.contact.phoneNumber`. El store
`contact` de IndexedDB (7.418 registros, `id: …@lid` → `phoneNumber: …@c.us`) sirve de respaldo y
se puede leer desde el content script, que comparte origen con la página.

🔴 **El side panel es de la VENTANA, no de la pestaña, y tiene DOS niveles.** Abierto una vez se
quedaba abierto al cambiar de pestaña, y la ficha de un cliente aparecía al costado de cualquier
sitio. Costó tres intentos (v0.2.1 → v0.2.3, 23-ago-2026); lo que hay que saber para no repetirlos:

- **Habilitarlo por pestaña NO alcanza si el manifest declara `side_panel.default_path`**: ése es
  el panel GLOBAL y gana. Fue la v0.2.1, con el código de apagado corriendo perfecto. La versión
  que anda no declara panel en el manifest: apaga el global (`setOptions({enabled:false})`, sin
  `tabId`) y cada pestaña de WhatsApp enciende el suyo con su `path`.
- **Cambiar de VENTANA no dispara `tabs.onActivated`.** Hace falta `windows.onFocusChanged`
  también, o la pestaña activa de la otra ventana nunca pasa por el ajuste.
- ⚠️ **No manejar el clic del ícono a mano.** La v0.2.2 puso `openPanelOnActionClick:false` para
  decidir en `action.onClicked`, y **el panel dejó de abrir**: `sidePanel.open()` sólo vale como
  respuesta INMEDIATA a un gesto, y consultar la pestaña antes ya rompe esa ventana. Con el
  comportamiento nativo no hace falta: lo que `setOptions` deja escrito sobrevive al service
  worker (es estado del navegador), así que la pestaña ya está habilitada cuando llega el clic.
- No pide el permiso `tabs`: sin permiso, `tab.url` viene vacío y eso ya significa "no es
  WhatsApp".

⚠️ Eso obliga a que el script corra en el **mundo de la página** (`world: "MAIN"` en el manifest);
el mundo aislado de la extensión no ve `window.require`. Por eso la extensión tiene dos scripts:
`pagina.js` (MAIN, lee) y `content.js` (aislado, habla con el panel) que se pasan el número por
`window.postMessage`.

🔑 **El cambio deja la extensión MENOS frágil que antes para el día a día**: ya no depende del HTML,
así que los rediseños de WhatsApp —que son seguidos— dejan de romperla. Lo que ahora puede cambiar
sin aviso es esa puerta interna; cuando pase, lo que hay que buscar es el reemplazo de
`getActive()` y el resto queda igual.

## Cómo se prueba

    npx vitest run tests/crm-panel.test.ts --reporter=dot

Lo que los tests **no** cubren y hay que ejercer a mano:

- El cruce contra el padrón real. Se hace desde el navegador, logueado, con
  `fetch('/api/datos?recurso=crm',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"action":"panel","tel":"549..."}'})`.
  ⚠️ La **primera** llamada después de un rato arma el índice de 12.500 teléfonos: si tarda más de
  3-4 s, hay que mirar cuánto pesa esa consulta antes de tocar otra cosa.
- La extensión entera. `chrome://extensions` → Modo de desarrollador → Cargar descomprimida sobre
  `extension/`. Ver `extension/README.md`. ⚠️ Al cambiar un archivo hay que apretar el ⟳ de la
  extensión **y recargar la pestaña de WhatsApp**: los content scripts no entran solos en las
  pestañas ya abiertas.
- La lectura del número, sin tocar ninguna conversación de un cliente: abrir el chat propio
  (`web.whatsapp.com/send?phone=<el número de la cuenta>`) y comprobar en la consola que
  `require('WAWebChatCollection').ChatCollection.getActive().contact.phoneNumber` sea ese mismo
  número. Es como se verificó el arreglo del 23-ago.
- El guardado. Se verifica como todo lo que toca el KV del CRM: **el diff contra el dump tiene que
  ser exactamente el cliente tocado** (`scripts/crm-kv.mjs --dump`).

## ▶️ Lo que sigue — acordado con Bruno el 23-ago-2026 (de noche)

Todo esto salió de mirar los datos reales, no de suponer. Los números están para que la próxima
sesión no tenga que volver a medirlos.

### 1. Las notas: hoy son TRES cosas en un solo renglón

Medido sobre las **375 notas** cargadas en **251 clientes**:

| Tipo | Ejemplos reales | Cuánto | Cuánto dura |
|---|---|---|---|
| **Lo que hice** | "le mandé para que entre a la comunidad" (98), "le avisé de los ingresos" (58) | ~70% | horas |
| **Lo que hay que hacer** | "🔄 preguntar por reposición" (23), "controlar recepción" (11) | ~15% | hasta que se cumple |
| **Cómo es el cliente** | "tiene 4 locales en Santiago", "es dueña de @apple_cellfree…", "la próxima enviar por otro transporte que no sea Correo", "el número de siempre no funciona" | poquísimas | **no vence nunca** |

🔴 **El problema es estructural, no de redacción**: los tres van al mismo campo y sólo se ve el
último. Como el tipo 1 es el más frecuente, **tapa a los otros dos** — una nota de junio que dice
"tiene 4 locales" queda enterrada bajo cinco "le mandé los ingresos" y no se ve nunca más.

🔑 **Qué función tiene que tener la nota**: decir, al abrir el chat, **qué tener en cuenta con esta
persona y qué quedó pendiente**. No ser el diario de lo que se hizo — eso el sistema ya lo sabe
solo (la fecha de contacto).

**Lo acordado — cuatro lugares, todos en `crm:seg:bdi`:**

1. **📦 Despacho** (siempre visible). Cómo se le manda: transporte, sucursal, a nombre de quién.
   ⚠️ **Ese dato hoy no existe en ningún lado**: la sección Envíos es del local (Tienda Nube +
   cadete), la logística mayorista se acuerda por WhatsApp y se pierde ahí. Va como **texto libre**
   —se carga más rápido y aguanta cualquier caso raro—; si algún día hay que filtrar por
   transporte, ahí se separa en campos.
2. **📌 Para tener en cuenta** (siempre visible). El tipo 3 de arriba. No vence.
3. **⏳ Pendiente para la próxima** (una línea, con tilde de "listo"). El tipo 2. **Desaparece al
   cumplirse**, que es lo que hoy no pasa.
4. **Notas** (la bitácora de siempre) + **6 botones de nota rápida**, sacados de lo que Bruno
   escribe de verdad: comunidad · ingresos · preguntar por reposición · ya compró, consultar si
   llegó bien · controlar recepción · en cierre/cotizando. Cubren **más de la mitad** de las 375.
   ▶️ Falta definir: ¿un toque guarda, o escribe en el cuadro para poder agregarle algo?

⚠️ **Cada campo nuevo se paga en cada clic**: `crm:seg:bdi` pesa **133 KB** y se reescribe entero
en cada guardado. Con esto queda en ~200 KB, que es cómodo — pero es la razón para no ir sumando
campos "por si acaso". "Cómo paga" quedó propuesto y **sin decidir**, justamente por eso.

### 2. Datos del cliente que se cargan mientras se conversa

- **Ciudad**: de los **744 clientes del CRM, 626 NO la tienen** (118 sí). El "sin ciudad" del panel
  no es un bug: Gestión Nube no la tiene. Se carga del lado del monitor, como ya se hace con los
  teléfonos (`crm:tel`), sin tocar GN.
- **Instagram**: el campo ya existe (`pagina`) y **91 de 771** lo tienen. Falta poder verlo y
  escribirlo **desde el panel**, que es donde uno se entera.
- **Lo que falta, marcado**: un "falta ciudad" apagado y clickeable que deja escribir ahí mismo.
  Suave, no alarma. Es lo que convierte la ficha en algo que se completa solo con el uso.

### 3. Métricas de Instagram (seguidores) — POSIBLE, SIN VERIFICAR

Meta tiene *Business Discovery*: dado un `@usuario`, devuelve seguidores, publicaciones, biografía
y foto. El monitor **ya habla con esa API** (`lib/meta-ads/graph.core.js`, v25.0, `META_ADS_TOKEN`).

⛔ **No probado, y hay dos riesgos reales**: funciona **sólo con cuentas de empresa/creador** (una
cuenta personal no devuelve nada), y hay que confirmar que ese token tenga los permisos de
Instagram, que son otros que los de publicidad. **`META_ADS_TOKEN` no está en el `.env` local**, así
que la prueba tiene que correr en el servidor.

▶️ **Probar ANTES de construir nada alrededor**: si la mitad de los clientes tiene cuenta personal,
no vale la pena.

### 4. El panel se ve plano — y hay algo peor que plano

🔴 **Los botones no parecen botones.** "Contestó / No contestó / Pidió precio / No le interesa" se
leen como texto suelto, y es la acción principal del panel. Idem "En 3 días / En 1 semana".

Lo acordado: botones con borde y color según el sentido; los números (pedidos/total/último) como
números y no como etiquetas; **cortar la lista de "lo último que llevó" a 3 renglones con un "ver
los 8"** (hoy un cliente grande se come media pantalla y empuja abajo lo que se usa); secciones con
cuerpo en vez de rayitas.

### 5. "¿Cómo te fue?": de cuatro botones a dos

🔑 **No hace falta marcar a los que NO contestaron**: el sistema ya sabe a cuántos se contactó ese
día (`ultimo_contacto`), así que **"no contestó" es una resta**. De los cuatro botones:

- **"Me respondió"** — se queda. Es el único dato que no se puede deducir de ninguna tabla.
- **"No le interesa"** → se queda pero como lo que es: **"Este no va"**, que lo marca frío y lo
  manda a la tanda de recuperación. No es una estadística: **cambia lo que el sistema hace**.
- **"Pidió precio"** y **"No contestó"** — se van.

⚠️ **Y el orden importa**: hasta que exista el embudo en Métricas, ese botón es un clic al vacío.
Bruno lo dijo con todas las letras — *"no entiendo qué impacto tendría"*— y tiene razón. **Primero
la pantalla que muestra el número, después el botón.**

▶️ **Idea a explorar**: "contestó" se puede deducir **sin preguntar** — la extensión puede ver si
entró un mensaje después del nuestro, sin leer el contenido de nada. Depende de las mismas puertas
internas de WhatsApp que ya nos costaron una tarde, así que va después del botón manual, no antes.

### 6. Ajustar con el uso real (no decidir antes de usarlo)

Los tres números los eligió el que escribió esto, no el que vende: **25 en la lista del día**, el
orden (calientes arriba, y dentro de cada grupo el más atrasado primero) y **qué se ve de cada
uno** (nombre · hace cuánto vence · última nota). Se revisan después de un día de uso real.

⚠️ **El orden se dio vuelta el 27-ago-2026** — ver el bloque del final. Era el más atrasado
primero; ahora es el de hoy primero. Este párrafo queda como estaba porque describe la decisión
original, y lo que la cambió fue exactamente "el uso real" que acá se anticipaba.

---

# ✅ 24-ago-2026 — las notas en cuatro lugares + el repaso visual del panel

Los puntos **1** y **4** del plan de arriba, hechos. Los otros cuatro quedan como estaban y en el
mismo orden. Lo que hay que saber y no se deduce del código:

## Lo que cambió

- **Tres campos nuevos en `crm:seg:bdi`**: `pendiente`, `tener_en_cuenta`, `despacho`. Aditivos:
  las entradas viejas no los tienen y se leen como vacío. **Nada que migrar y ninguna nota tocada.**
- **En el panel** (`components/panel/PanelWhatsApp.tsx`, `Contexto`) van **arriba de todo**, que es
  lo que se mira al abrir un chat. 🔑 **Lo cargado se ve; lo que falta es un chip de puntitos**
  (`+ 📌 Tener en cuenta`): tres cuadros vacíos esperando texto ocupan media pantalla para no decir
  nada, y la pantalla mide 350 px. El panel arranca del tamaño de lo que se sabe del cliente.
- **En la sección** (`ClienteModal.tsx`, `CampoSeg`) se ven los tres siempre: ahí hay lugar. Sin
  esto, lo cargado desde WhatsApp no se veía en el CRM.
- **El tilde del pendiente** (`cumplirPendiente`) lo borra **y deja la constancia como nota**
  (`✅ <texto>`). Borrarlo a secas perdía lo único que el sistema no reconstruye solo.
- **Visual**: cada sección es una tarjeta sobre fondo gris (antes eran rayitas de 1 px sobre el
  mismo fondo, que en una columna angosta se leen como un bloque largo); los botones pasaron de
  `ghost` a `outline` **con el tono de lo que significan** (Contestó verde, No le interesa rojo,
  Pidió precio índigo) — eran texto suelto y son la acción principal del panel; los números del
  encabezado se leen como números y no como etiquetas; **la lista de compras se corta a 3** con un
  "Ver los 8", que era lo que empujaba los botones abajo del borde en los clientes grandes.
- **Las notas ahora muestran 2 con un "Ver las 12"**, no una sola. Mostrar sólo la última es lo que
  las enterraba.
- **El cuadro de la nota se vacía SÓLO si se guardó.** Antes se borraba igual cuando el POST fallaba
  — justo cuando el cartel dice que no se guardó.

## Decisiones que se tomaron acá (y por qué)

- **Las notas rápidas escriben en el cuadro, no guardan solas.** Era la pregunta abierta del plan.
  La ficha del CRM ya lo hacía así desde antes y el motivo se sostiene: casi siempre hay algo que
  agregarle al texto base. Cambiarlo es una línea si en el uso real molesta.
- **"¿Cómo te fue?" sigue con los CUATRO botones.** Bajarlo a dos está acordado, pero **después**
  del embudo en Métricas: sacar opciones de algo que todavía no se lee en ningún lado no cambia
  nada y saca datos.
- **Las 375 notas viejas no se repartieron en los campos nuevos.** Ninguna máquina sabe si "le
  mandé los ingresos" es bitácora o pendiente, y adivinar mal llena de ruido el renglón que se
  inventó justo para que no lo tenga.

## ▶️ Lo que falta probar (no lo cubren los tests)

Los tests cubren las escrituras puras (`tests/crm-panel.test.ts`: el vacío borra la clave, el tilde
no se lleva otras notas, el mapa no se muta). Lo que hay que ejercer a mano:

1. **En el navegador**: cargar los tres campos en un cliente y verificar como siempre —
   `scripts/crm-kv.mjs --dump`, el diff tiene que ser **exactamente ese cliente**.
2. **En el panel real**, que es lo único que dice si el chip de "falta cargar" se entiende o pasa
   desapercibido.

## ✅ 24-ago-2026 (tarde) — el panel ya reconoce a los prospectos

Lo reportó Bruno usándolo: *"a los que le cargué el número, cuando vuelvo a abrirlos no tengo forma
de aplicarle cuándo lo tengo que recontactar ni poner notas"*. Dos síntomas, una causa: **el panel
nunca miraba `crm:leads`**.

- **Ficha de prospecto** (`FichaLead` en `PanelWhatsApp.tsx`): cuándo volver a hablarle (los 3
  plazos + fecha + **cadencia**, que es lo que lo hace volver solo a la lista), notas con los mismos
  botones rápidos, y los dos desenlaces que cambian lo que el sistema hace: **✓ Ya compró** /
  **✕ Este no va**. Sin resumen de compras, por el motivo obvio.
- **Cargar un lead ya no termina en un cartel**: cae derecho en su ficha. Cargarlo y agendarlo son
  el mismo momento de la conversación; mandarlo a otra pantalla para la fecha es exactamente lo que
  hacía que no se agendaran.
- **Con dos prospectos en el mismo número, pregunta** en vez de elegir — igual que con los clientes.
- `escribiHoyLead` es el gemelo de `escribiHoy` que los leads no tenían. ⚠️ El orden importa:
  `hableHoy` limpia `proximo_manual`, así que la fecha se fija DESPUÉS o se pierde.
- Guardar pasa por `guardarLeadsConRelectura`: `crm:leads:bdi` también se reescribe entera y la
  pestaña de Leads toca la misma clave.

▶️ **Lo que queda de esto:**
1. **Los 2 leads duplicados hay que unirlos a mano** (o borrar el que sobre) — el arreglo evita los
   nuevos, no limpia los viejos.
2. **Los leads todavía NO están en la solapa "Hoy" del panel.** En la sección sí
   (`LeadsDelDia.tsx`); en el panel la lista es sólo de clientes. Es lo que haría que los 25 sin
   fecha aparezcan solos.

## ✅ 24-ago-2026 (noche) — fuera "¿Cómo te fue?" y fuera la cadencia

Las dos las decidió Bruno el primer día de uso real, y las dos tienen el número al lado.

### "¿Cómo te fue?" salió del panel

*"No voy a usar por ahora el cómo te fue. Siento que es post-contacto y si no me responde no tengo
forma de usarlo."* Es el argumento bueno: **en el momento de escribir todavía no sabés qué pasó**, y
volver más tarde al chat de cada uno para marcarlo es el trabajo extra que hizo que el CRM viejo no
se usara. No se pierde nada hoy: el embudo no existe en ninguna pantalla.

- **Lo guardado NO se borró** y `registrarContacto` sigue en `lib/crm/seguimiento.ts`.
- ▶️ El día que el embudo exista, el camino es que la extensión **mire si entró un mensaje después
  del nuestro** y lo deduzca sola. El botón manual ya se probó y perdió.
- ⚠️ Con esto, **lo único que marca "le escribí hoy" son los botones de Volver a hablarle**, que
  hacen las dos cosas: anotan el contacto y corren la fecha.

### La cadencia salió del CRM entero

Medido sobre los 771 clientes: **44 la tenían cargada, 744 tienen fecha a mano —que le gana
siempre— y en 0 clientes la cadencia decidía la fecha**. Peor: **ninguna pantalla dejaba ponerla**
(las 44 venían del sistema viejo), así que el panel mostraba "Cadencia mensual (cada 30 días)" al
lado de una fecha que salía de otro lado. Un cartel que miente es peor que no tener cartel.

Sacada de **las tres fórmulas** (`estadoSeguimiento`, `estadoDe` de lista-dia, `leadEstadoSeg`) y de
**las cuatro pantallas** (panel cliente, panel prospecto, alta de lead, ficha de Leads).

- ⚠️ **No se borró nada del KV**: lo que está guardado se ignora.
- ⚠️ El estado `pendiente` **ya no se produce**: sin fecha, es `none`. Sigue en el tipo porque hay
  pantallas que todavía lo mapean.
- **Impacto real**: 1 cliente y 2 leads perdieron su fecha calculada. Los leads sin fecha **siguen
  entrando en la lista del día** como "sin agendar", que es donde se les pone una.
- `LeadsDelDia` le ponía una cadencia semanal por atrás para que "Hablé hoy" agendara algo; ahora
  usa `escribiHoyLead(…, 7)`, que era lo que esa cadencia terminaba haciendo.

### 🛒 La compra corre la fecha (Darío, 15-nov-2026) — `fechaCorridaPorCompra` en `lib/crm/core.ts`

Un cliente que compró hace 17 días seguía «Atrasado 88 días». Regla, una sola para ficha, Agenda y Clientes:

- Compró el día de la fecha o después ⇒ fecha = compra + ritmo (sin ritmo, `PLAZO_SIN_RITMO` = 30), al día hábil.
- La fecha todavía no había llegado cuando compró ⇒ **se respeta** (la puesta a propósito, ej. avisar un ingreso).
- Sin fecha ⇒ no se inventa.
- 🔑 **Se calcula al leer** (`estadoSeguimiento` con `ventas`). La Agenda, que arma la lista sólo con el KV, recibe
  los días de compra de `action:'lista'` (`compras`) y **guarda** lo que corrió (`correrPorCompra`, sin aviso, sólo si
  la fecha guardada sigue igual a la leída) para que los números de arriba (`contarCola`, del KV) no mientan.
- ⚠️ Por eso los filtros por tipo piden siempre los totales/compras (antes, sólo los 🧊).

### En su lugar: la sugerencia calculada (`lib/crm/ritmo.ts`)

*"Que sea todo manual, con sugerencias de en cuánto tiempo recontactar."* La diferencia es de dónde
sale el número: **no de un campo que hay que mantener, sino de lo que el cliente ya hace**.

🔑 **Y lo que se muestra no es el promedio, es cuánto falta**: "compra cada 27 días, la última fue
hace 17" ⇒ botón **"En 10 días"**. Eso contesta la pregunta que uno tiene abierta con el chat
adelante.

- **Mediana, no promedio**: un pedido raro corre el promedio y no corre la mediana.
- **Días con compra, no ventas**: dos pedidos el mismo día son una sola vez.
- **Menos de 3 compras → no dice nada.** Un número inventado se lee igual de convincente que uno
  bueno. Tope de 120 días: más allá no es "volver a hablarle".
- ⚠️ **Si ya le toca, NO hay botón, hay un dato** ("Ya le tocaba comprar"). Agendarlo para hoy lo
  dejaría en la lista de hoy después de haberle escrito.
- **Medido el 24-ago-2026 contra las 28.260 ventas reales**: sugerencia para **201 de 771 clientes**
  (133 de los 273 mayoristas). Distribución de "compra cada X días": 31-60 → 60 · 61-120 → 60 ·
  16-30 → 48 · 8-15 → 23 · 3-7 → 7 · 1-2 → 3. Los 570 restantes no llegan a 3 compras: ven los tres
  plazos de siempre y nada más.

## ✅ 24-ago-2026 — "ya es cliente mío, cambió de número" + fuera el Excel de teléfonos

Lo preguntó Bruno usándolo: *"¿qué pasa si un cliente modificó su número, qué debería hacer para
que la ficha siga abriendo?"*. La respuesta honesta era: **cambiarlo en Gestión Nube y esperar a la
madrugada** (`sync-clientes.yml` corre 07:00 UTC). En el momento de la conversación, nada.

### El botón nuevo

La pantalla de número desconocido pasó a tener **dos caminos** (`NumeroNuevo` en
`PanelWhatsApp.tsx`):

1. **Ya es cliente mío, cambió de número** → busca por nombre y engancha el número.
2. **Es alguien nuevo** → el formulario de lead de siempre.

Antes había uno solo, y el caso más común es el primero: ofrecerle "guardar como lead" a alguien
que ya compró 8 veces crea un prospecto duplicado de un cliente.

- 🔑 **Enganchar NO pisa el número viejo.** El nuevo va a `crm:tel`, el que tenga GN sigue en el
  padrón, y el panel mira el padrón primero: **los dos abren la misma ficha**. Es lo que uno quiere
  cuando alguien cambia de línea pero sigue contestando por la vieja un tiempo.
- ⚠️ **La búsqueda va sólo contra los clientes del CRM** (`action:'buscar'`, con los ids del KV que
  el panel ya tiene). El padrón tiene **14.131** personas —cada consumidor final que pasó por el
  local—; ofrecerlos todos para "es un cliente mío" es ofrecer 14.000 que no lo son.
- ⚠️ El patrón del `ilike` va como **parámetro** de supabase-js y con los `%`/`_` escapados: lo
  escribe una persona y termina en la query string de PostgREST.
- Después de enganchar, la ficha se recarga **por id**: el índice de teléfonos del servidor se
  rearma cada 6 h, así que buscar por teléfono todavía no lo encontraría.
- Sirve igual para los **66 clientes del CRM sin ningún teléfono**: la primera vez que escriben,
  quedan enganchados.

### La subida del Excel de teléfonos salió

Existía porque la API de ventas de GN no expone el celular. **Eso lo resolvió el sync del padrón**
(23-ago-2026, corre solo todas las madrugadas).

**Medido antes de sacarla**: de las **653 entradas** que el Excel dejó en `crm:tel`, **las 653 dicen
exactamente lo mismo que el padrón**. Ninguna aportaba nada — y volver a subir el archivo sólo
servía para **pisar** los números enganchados a mano, porque el merge era `{...override, ...excel}`.

- ⚠️ **`crm:tel` NO se borró y se sigue leyendo.** Cambió quién lo escribe: ahora `vincularTelefono`,
  de a un cliente por vez. Las 653 entradas redundantes se dejan (borrar la única copia de algo, por
  unos KB, no se paga).
- Se fueron con ella: `parsearTelefonos` (`lib/crm/seguimiento.ts`), `guardarTel` (`useCRM`) y sus
  tests. `crmTelOverride` se sigue leyendo — `calcularAgregado` lo usa para el teléfono de los que
  el padrón no tiene.

## ✅ 24-ago-2026 — los plazos: siete números, el calendario adelante y nada en fin de semana

Bruno después de un día de uso: *"funciona más el calendario de cuándo volver a contactar, y
necesito más opciones — mañana, 1 2 3, 7 15 21 y 30, que sea medio factor común para que no sea
grande esa sección. Y la fecha tiene que ser un día que no sea fin de semana."*

- **De tres botones a siete fichitas.** "En 1 semana" ocupaba un renglón para dar una opción; un
  título ("En cuántos días") con siete números ocupa uno solo y da siete. `PLAZOS_DIAS` vive en
  `lib/crm/core.ts` y lo usan **las tres pantallas** — panel cliente, panel prospecto y ficha del
  CRM: con listas distintas, el mismo cliente se agenda distinto según desde dónde se lo toque.
- **Cada fichita dice en qué día cae** (`title`: "En 15 días · lun 8/9"), ya corrido. Un "15" pelado
  obliga a la cuenta de cabeza, que es lo que hacía preferir el calendario.
- **El calendario pasó a ancho completo**, debajo: es lo que más se usa.
- 🔑 **`diaHabil` corre sábado y domingo al LUNES, y es regla del DATO, no del botón**: la aplican
  `escribiHoy`, `escribiHoyLead` y también `setProximoManual` (la fecha elegida a mano). Corre para
  adelante — al revés estaría contactando antes de lo pedido.
- ⚠️ **Si la fecha se corrió, el panel lo dice** ("Ese día es fin de semana: quedó el lun 31/8").
  Un cambio silencioso en el dato que se acaba de tocar es cómo se deja de creer en la pantalla.
- ⚠️ **No sabe de feriados.** Una tabla de feriados hay que mantenerla todos los años y el día que
  se desactualiza miente en silencio; un feriado se ve el día que pasa y se corre a mano.
- **Lo ya guardado no se migró**: medido, **10 de los 744 clientes** tienen fecha de fin de semana
  (y 0 de los leads). Se acomodan solas la próxima vez que se las toque. Reescribir el KV entero
  para diez fechas no se paga.

## 🔴 25-ago-2026 — "no me reconoce a Candela Martin" (dos causas, una era un bug mío)

Bruno: *"no me reconoce a Candela Martin cuando abro el chat. Y si aprieto cambió de número, no la
encuentra."* Dos síntomas distintos, y conviene no mezclarlos:

**1. No la reconoce al abrir el chat → está escribiendo desde OTRO número.** No es un bug. En el
padrón es `#648111 Candela Martin`, teléfono `1170157094`, que normaliza bien
(`5491170157094`), es único —no lo comparte con nadie ni por los últimos 8 dígitos— y el índice del
servidor cubre **los 13.696 clientes con teléfono**, no sólo los del CRM. Si estuviera escribiendo
desde ése, lo encontraría. Es exactamente el caso para el que se hizo "cambió de número".

**2. La búsqueda no la encontraba → ése SÍ era un bug, y estaba en el filtro.**
`buscarClientes` buscaba entre las claves de `crm:seg`, que **no son "los clientes del CRM" sino
"los clientes que alguien ya tocó"**. Candela compró **$146.022 el 16-ago** (canal 10) y nadie le
había puesto todavía ni una nota, así que no tenía entrada y era invisible — **justo el caso en el
que más falta hace**: el cliente nuevo, sin historia en el CRM, que cambia de número.

Ahora el filtro es la definición de verdad: **tener una venta por el canal mayorista**. Dos
consultas chicas — los nombres que coinciden, y cuáles de ésos compraron.

### Y de paso, dos trampas que aparecieron mirando esto

- 🔴 **`ilike` NO ignora los acentos**: `%martin%` no encuentra a "Martín". Se resuelve reemplazando
  las **vocales del texto buscado por `_`** (`patronBusqueda`, exportada y con tests). Es la vuelta
  barata; la de verdad, `unaccent`, es una extensión de Postgres que hay que instalar. Sin esto,
  buscar "martinez" no encontraba a "Martínez Meli" y el que busca concluye que el cliente no está
  — y termina cargándolo de nuevo.
- ⚠️ **El tope de candidatos corta en silencio.** Estaba en 120 y el filtro por "compró" saca al
  ~95%: `"martin"` daba **6** clientes del CRM con tope 120 y **12** con tope 400. Quedó en 400.

### Cómo se diagnosticó (sirve para la próxima)

Con el `SUPABASE_SERVICE_KEY` del `.env` y el dump del KV: buscar a la persona en `clientes`,
mirar si su teléfono normaliza, si es único (exacto y por cola), si tiene entrada en `crm:seg` y si
tiene ventas. ⚠️ **Ojo con concluir desde una consulta con `limit`**: la primera búsqueda de esta
sesión usó `or=(...)` con `limit=40`, no la trajo, y llevó a decir que no existía. Existía.

## ⏸️ PENDIENTE (medido, no construido) — "¿está en la comunidad mayorista?"

Bruno preguntó el 25-ago-2026 si se puede saber solo, desde el panel, si el cliente con el que está
hablando está en la comunidad. **Se midió: SE PUEDE.** Queda pendiente de construir, por decisión
suya (*"¿lo podemos dejar como algo pendiente?"*).

### Lo medido el 25-ago-2026 (no hace falta volver a medirlo)

Comunidad `BDI Accesorios Mayorista`, **458 participantes**.

| Qué | Resultado |
|---|---|
| Con teléfono directo (`@c.us`) | **0 de 458** — todos vienen con LID |
| Traducidos con `ContactCollection.get(lid).phoneNumber` | **458 de 458 (100%)** |
| Que dan algo **distinto** del LID (traducción real, no eco) | **458** |
| Con forma argentina (empiezan con 54) | **456** |
| Dígitos LID / teléfono | **14 / 13** — 13 es la forma `549…` que usa el CRM |

🔑 El 100% se sostiene porque Bruno **tiene a todos agendados**; con otra cuenta sería otro número.

⚠️ **La trampa del falso 100%**: la primera medición contó "teléfono válido" con `length >= 8`, y
el LID tiene 15 dígitos — **habría dado 100% aunque no tradujera nada**. Hubo que medir aparte que
el resultado fuera DISTINTO del LID. Vale para cualquier medición parecida.

### Cómo se lee

- `require('WAWebChatCollection').ChatCollection.getModelsArray()` → filtrar `@g.us`
- `g.groupMetadata.participants.getModelsArray()`
- `require('WAWebContactCollection').ContactCollection.get(<lid>).phoneNumber`
- ⚠️ `groupMetadata` **está vacío hasta que la comunidad se abre una vez** en esa sesión.
- ⚠️ Misma puerta interna que `getActive()`: cuando WhatsApp la cambie, se rompe con el resto.

### El diseño acordado, en dos partes

- **A. En el panel, por chat**: "✅ Está en la comunidad" / "○ No está". **No manda nada al
  servidor** — la extensión ya tiene la lista en memoria y compara el teléfono del chat abierto.
  Es por donde hay que empezar.
- **B. En el CRM, quién falta**: cruzar los 458 contra los clientes exige que el monitor reciba la
  lista una vez por día y marque `en_difusion` solo. ⚠️ **Pisa las 120 marcas manuales**, que es el
  punto: la comunidad tiene 458 y el CRM sólo 120 marcados. Y **118 de las 383 notas** dicen "le
  mandé para que entre" — esa nota registra la INVITACIÓN, no la membresía.

⛔ **Límites que hay que decir antes de construirlo**: sólo anda con WhatsApp Web abierto; la
comunidad tiene que haberse abierto una vez; y depende de la puerta interna de WhatsApp.

## ✅ 26-ago-2026 — el Instagram, en el panel

Lo pidió Bruno: *"quería ver si podíamos agregar para agendar el instagram dentro del panel, o si
está ya cargado, que se pueda ver también"*.

**Está en el encabezado de la ficha**, debajo de la ciudad, en las dos fichas — la del cliente
(`crm:seg.pagina`) y la del prospecto (`Lead.instagram`):

- **Cargado**: se ve como enlace y abre el perfil (`leadInstaHref` resuelve `@usuario` y también un
  link completo). Al lado, un "cambiar".
- **Vacío**: un chip apagado `+ Instagram`, del mismo tamaño que los de los tres campos de la nota.
  Lo que falta se ofrece, no se reclama.

🔑 **Se carga acá porque acá es donde uno se entera**: el dato aparece en la conversación —te lo
pasa el cliente, o lo ves en su perfil—, y hasta ahora había que salir del chat, abrir el CRM y
buscar la ficha. Por eso lo tenían **91 de 773** clientes y **12 de 43** leads (medido el
26-ago-2026).

⚠️ Guarda al salir del cuadro, como todo el panel: cada guardado reescribe el mapa entero del KV.
Vaciar el cuadro borra el dato.

▶️ **La gemela que quedó sin hacer: la ciudad.** Le falta a **626 de 744** y el encabezado ya dice
"sin ciudad" en un renglón que no hace nada. Es el mismo componente con otro campo.


---

# 🔴 27-ago-2026 — el orden de la lista del día, dado vuelta

Bruno: *"hay un tema de recontactos que no funciona bien, en realidad no lo estoy usando bien, y
eso me genera problemas de a quién hablarle"*.

**No lo estaba usando mal.** Lo usaba bien y la lista no le devolvía nada.

## El bug, que no es un bug sino un orden

La lista ordenaba **del más atrasado al menos**: `(a.dias ?? 1) - (b.dias ?? 1)`, con los días
negativos para lo vencido. Suena a sentido común —"primero el que hace más que espera"— y hace
justo lo contrario de lo que hace falta:

- el que se agendó **para hoy** lleva 0 días de espera → **último**;
- el que quedó colgado hace dos semanas lleva 13 → **primero**.

O sea que **cuanto mejor se usa el CRM, menos aparece la gente**. Se agenda a un cliente para el
lunes, llega el lunes, y esa persona no está en la lista. La fecha que se le promete al cliente
**no se cumple nunca**, y quien la usa deja de confiar en la lista.

## Medido contra producción ese día

- 226 en la lista, **25 lugares** en el panel.
- Los **5 agendados para hoy** caían en los puestos **222, 223, 224, 225 y 226**. Ninguno entraba.
- Los 25 que se veían eran todos del **13 y 14 de agosto**.

⚠️ **Y la pila no era basura**: los 25 habían comprado todos hace menos de un año, y arriba estaban
Manuel Sosa ($5,8M, hace 35 días), Agustín Gramajo ($4M) y Agustina Córdoba ($2,9M). El problema
nunca fue **quién** entra en la lista sino **en qué orden**.

## El arreglo: `urgenciaFecha` en `lib/crm/core.ts`

```ts
export function urgenciaFecha(dias: number | null | undefined): number {
  return dias == null ? 999 : Math.abs(dias)
}
```

🔑 **El valor absoluto es todo el arreglo.** Los grupos ya vienen separados por `seg_estado`, así
que esto sólo desempata adentro de uno, y con la misma expresión sirve para los dos casos:

- **vencidos** (días ≤ 0) → 0, 1, 2…: hoy primero, el atraso más viejo último. **Dado vuelta.**
- **"esta semana"** (días 1 a 7) → 1, 2, 3…: mañana primero. **Igual que antes.**

`null` es el `pendiente` heredado: sin fecha contra la cual medir el atraso, va al final.

⚠️ **Se cambió en los DOS lados a propósito**: `listaDelDia` (el panel) y `filtrarOrdenar` (la
sección). Es la misma regla de siempre —si divergen, el panel dice que un cliente está atrasado y
la sección que está al día, sobre el mismo dato.

## El resultado, sobre los mismos datos reales

| | Antes | Ahora |
|---|---|---|
| Los 5 agendados para hoy | puestos 222 a 226 | puestos **2 a 6** |
| Fechas de los 25 visibles | 13 y 14 de agosto | 25, 26 y **27** de agosto |

## Tests

- `crm-lista-dia.test.ts`: el orden dado vuelta, y **"el de hoy le gana al colgado aunque el tope
  corte"** — 60 atrasados y uno de hoy, el de hoy sale primero. Ése es el caso real.
- `crm-prioridad.test.ts`: el mismo vuelco en la sección, más el test de que **los futuros NO se
  dan vuelta** (mañana sigue antes que dentro de 7 días), que es lo que el valor absoluto podría
  haber roto sin que nadie lo note.


---

# 🔴 29-ago-2026 — cuatro guardados correctos borraron 327 marcas

Darío, usando el panel: *"marqué una fecha de recontacto en el panel que luego en el CRM amplio no
se cargaba"*. Investigándolo apareció algo peor que el síntoma.

## Lo que pasó, reconstruido con ocho dumps consecutivos

El 27-ago se marcaron **327 clientes como 🧊 fríos a las 14:50**. **A las 16:30 no quedaba
ninguno.** En esa ventana alguien atendió **3 o 4 clientes** desde la pestaña del CRM —notas
nuevas, fechas de recontacto, un Instagram: trabajo legítimo, guardado bien—. Pero esa pestaña
estaba abierta desde antes de las 14:50, y **cada guardado posteó el mapa entero de 773 fichas con
su foto vieja**.

🔑 **Se pudo saber qué pantalla fue**: esa foto ya tenía los 43 descartados (escritos ~13:50) y
todavía no las temperaturas (14:50), así que se cargó entre esas dos horas y siguió abierta. El
panel no podía ser: relee milisegundos antes de escribir.

⚠️ **Ningún error, ningún aviso, y el `cargado` no lo cubre**: la lectura inicial fue exitosa. Lo
que envejeció fue la copia, no el permiso para escribir.

## La asimetría que lo causaba

`guardarConRelectura` existía desde el 23-ago y el docblock decía por qué: *"el panel queda abierto
horas mientras la sección Clientes escribe sobre la misma clave"*. **Se pensó el problema en una
sola dirección.** El panel no pisaba a la sección; la sección sí al panel — y la pestaña de Leads
también.

| Pantalla | Antes | Ahora |
|---|---|---|
| Panel de WhatsApp (`crm:seg`) | relee ✅ | relee ✅ |
| Panel: alta de lead | relee, a mano | `guardarLeadsConRelectura` |
| `LeadsDelDia` | relee, a mano | `guardarLeadsConRelectura` |
| **Sección Clientes (`useCRM.guardarSeg`)** | 🔴 **posteaba su copia** | `guardarConRelectura` |
| **Pestaña Leads (`Leads.persistir`)** | 🔴 **posteaba su copia** | `guardarLeadsConRelectura` |

## El arreglo

**`lib/crm/persistencia.ts`** (nuevo): `guardarConRelectura` y `guardarLeadsConRelectura`, mudadas
desde `panel.ts`. El nombre importaba: mientras vivieran ahí, que la sección las usara se leía como
un error, y por eso nadie lo hizo.

🔑 **La firma ES el arreglo.** `guardarSeg` y `persistir` ahora reciben el **patch**, no el mapa ya
armado. Una firma que aceptara el mapa hecho volvería a abrir el agujero **y se vería igual de
bien** — que es exactamente lo que pasó: `mutar` en `CRM.tsx` ya escribía patches puros, pero los
aplicaba contra su copia antes de mandarlos.

- El optimista se aplica sobre la copia local (la tabla responde ya); lo que se **guarda** se arma
  sobre el mapa recién leído. Son dos mapas distintos a propósito.
- Al volver el POST el estado se reemplaza por el del servidor, así que **la sección se entera de
  lo que escribió el panel** sin recargar.
- ⚠️ Si falla, se revierte a la copia previa. Antes no se revertía: la tabla mostraba un cambio que
  no se había guardado.
- ⚠️ **No usar un `ref` para leer la copia local durante el render**: `react-hooks/refs` lo prohíbe
  con razón. Va como dependencia del `useCallback`.

## Tests — `tests/crm-persistencia.test.ts`

El caso del 27 reproducido: la pantalla guarda sobre el cliente 1 mientras el 2 se marcó frío en el
servidor, y el POST tiene que salir con **el cambio propio y la marca ajena**.

🔑 **Y uno de arquitectura**: recorre `components/crm/` y `components/panel/` y falla si alguna
pantalla vuelve a llamar `guardarMapa` con `kind: 'crmseg'` o `'crmleads'`. **Encontró los tres
casos que quedaban** —`Leads.tsx` con el bug, y `LeadsDelDia`/`PanelWhatsApp` con el patrón copiado
a mano—, que la revisión a ojo no había visto.

## ⚠️ Lo que este arreglo NO hace

**No recupera las 327 temperaturas**: hay que volver a aplicarlas. Y **no cambia que los fríos
queden fuera de las listas de trabajo por día** (`sinFrios` en `filtrarOrdenar`, y `listaDelDia` en
el panel): un cliente frío con fecha a mano sigue apareciendo sólo en 🧊 Recuperar. Lo acordado con
Darío es **no tocarle la temperatura a nadie al escribirle** —que le hables no lo vuelve activo, y
el dato dejaría de significar lo que dice— sino **poner filtros por tipo en el panel**
(frío/tibio/caliente/todos). Eso está sin hacer.


---

# ✅ 29-ago-2026 — los cinco botones del panel, y el techo que cortaba sin avisar

Darío: *"quiero agregarle filtros de contacto al panel: 🔥 calientes / templados / 🧊 fríos / todos.
Poder ir a buscar a quien quiera desde el panel, **sin que el sistema me cambie la temperatura del
cliente**. Que le mande un mensaje a un frío no lo vuelve tibio — la temperatura describe al
cliente, no la cola de trabajo"*.

Es la deuda que había dejado escrita el arreglo de las 327 marcas, tres bloques más arriba.

## 🔴 Lo que apareció mirándolo: `action:'lista'` se comía clientes en silencio

El handler aceptaba 300 ids y hacía **`.slice(0, TOPE_IDS_LISTA)`**. Al que se pasara no le llegaba
un error: le llegaba **una lista del día con gente faltante**, sin nada que mirar y sin forma de
notarlo. Su propio docblock decía *"hoy se piden ~90"*.

**Medido ese día: se pedían 236.** A 64 del techo. Y el número **sube solo** —cada cliente que se
marca 🧊 suma un id al pedido—, así que las 327 temperaturas todavía sin recargar lo estaban
tapando: al volver a marcarlas, se pasaba.

| | antes | ahora |
|---|---|---|
| pedido de más | recorta a 300, sin aviso | **400 con el motivo escrito** |
| quién corta | el servidor, a ciegas | el llamador, que sabe qué pide |
| cómo pide el panel | todo de un saque | de a `LOTE_IDS` = 250 y une |

`tests/crm-lista-tope.test.ts` amarra las dos mitades, incluida la única relación entre los dos
archivos que **el compilador no ve**: `LOTE_IDS ≤ TOPE_IDS_LISTA`.

## 🔑 «Templado» y «nunca lo marcaste» eran el mismo valor — y son 4 contra 340

`temperatura` del KV es **opcional** (nació en ago-2026, aditivo), pero los dos lectores la leían
con `|| TEMPERATURA_DEFAULT`. O sea que la diferencia **estaba guardada** y se perdía al leer.

Medido el 29-ago sobre los 730 activos: **8 calientes · 4 templados · 378 fríos · 340 sin marca.**
Un botón "🟡 templados" habría devuelto **344**: el más grande de los cinco y el más inútil.

Se separó **la etiqueta, no la cola**:

- `FilaListaDia.marcada` y `ClienteCRM.temperatura_marcada` dicen si la puso alguien;
- `temperatura` **sigue cayendo al default**, así que los 340 ordenan, filtran y entran en la lista
  del día exactamente como antes;
- `TEMP_UI` gana `sin_marcar` (⚪) y lo usan **la tabla y el panel**, que es para lo que ese archivo
  existe — el badge no puede decir 🟡 de un lado y ⚪ del otro sobre el mismo cliente.

⚠️ **`sin_marcar` no se guarda nunca.** Es la falta de las otras tres. Marcar sigue escribiendo
`caliente`/`templado`/`frio`, y el primer clic del badge sigue yendo a 🧊 como siempre.

`tests/crm-filtros-panel.test.ts` prueba lo segundo antes que lo primero: **que la lista del día no
se mueva**. Si separar la etiqueta hubiera sacado a esos 340 de la cola, el cambio le habría
vaciado media lista a quien la usa todos los días.

## Las tres preguntas que Darío puso antes de que se escribiera nada

**1 · ¿El filtro muestra sólo los vencidos, o todos los de ese tipo?** → **todos**, vencidos
arriba. Con el corte de la cola, de 8 calientes se verían 2, y el que fue a buscar a alguien
agendado para el mes que viene no lo encontraría. Sin tocar nada, el panel sigue mostrando lo que
vence: **ése es el default y no cambió**.

**2 · ¿Qué pasa con el tope de 25 y la tanda de 10?** El tope de 25 era el paliativo del orden roto
del 27-ago; ahora es "mostrar 25 + **ver más**", un corte que se ve. La tanda de 10 es la que
**tapaba** a los fríos: de 192 vencidos se mostraban 10 y **se tiraban 182**. Sigue siendo la dosis
diaria de la vista "Hoy", y deja de aplicar en cuanto se toca 🧊.

**3 · ¿Hace falta un buscador?** Sí, y rinde más que los botones. `buscarClientesPorNombre` ya
existía **escondido adentro de "ya es cliente mío, cambió de número"**: sólo hubo que sacarlo
arriba. 🔑 **Es lo único que alcanza a quien no está en el KV** — los botones sólo pueden mostrar a
los 730 que alguien tocó alguna vez; el buscador pregunta por los 12.485 del padrón. Por eso
conviven: no son dos caminos al mismo lugar.

## Los prospectos: el problema no era filtrar

**En el panel no aparecía ninguno.** `AgendaDelDia` recibía sólo `crmSeg`; el bloque "Leads para
contactar" vive en la sección Clientes del monitor — justo la pantalla que no se mira mientras se
atiende WhatsApp. Y los 29 activos sin fecha **sí** salen en la sección: `leadsDelDia` los incluye
a propósito desde el 23-ago.

- `leadsDelPanel` (`lib/crm/leads.ts`): vencidos + **los de HOY** + los que no tienen fecha. Lo de
  hoy es lo que `atrasados` deja afuera, y repetir ese corte acá sería el defecto del 27-ago otra
  vez, con prospectos.
- Van **abajo y aparte**, decisión de Bruno: un lead no tiene temperatura, así que no cabe adentro
  de 🔥/🟡/⚪/🧊 sin inventarle una, y mezclarlo diría que un lead y un cliente son la misma cosa.

🔴 **Y un prospecto nuevo ya nace agendado**, que era el problema de fondo — 29 de 37 sin ninguna
fecha, o sea fuera de toda cola de trabajo:

| dónde | antes | ahora |
|---|---|---|
| panel (`NuevoLead`) | guardaba sin fecha | **pide "¿en cuántos días?"**, y sin eso no guarda |
| pestaña Leads (`agregar`) | lo creaba en blanco | nace a `PLAZO_LEAD_NUEVO` = 7 días hábiles |

⚠️ **Esto NO reintroduce la cadencia**, que salió el 24-ago. No calcula un ritmo a partir de nada:
en el panel **se pregunta**, y en la pestaña —que no tiene formulario de alta, crea y abre la
ficha— se pone un plazo por defecto que queda a la vista y se corre de un toque.

## Dos bugs que aparecieron de paso

- 🔴 **`id: 0` = "cruzalo por teléfono".** Tocar un prospecto de la lista mandaba `clienteId: 0`,
  que no existe, y el panel terminaba **ofreciendo cargarlo como lead de nuevo** — el duplicado que
  ya se pagó el 24-ago. Y el teléfono que se cruza es el **del pedido**, no `telNorm`: cuando se
  toca un nombre, WhatsApp todavía no navegó y `telNorm` es el del chat anterior.
- La ficha del cliente **sin ventas** salía clavada en `templado` y `en_difusion: false` aunque el
  KV dijera otra cosa. Ese fallback es para el cliente sin ventas, no para el cliente sin
  seguimiento: uno marcado 🔥 que todavía no compró existe, y es de los que más importan.

## Lo que este trabajo NO hace

- **No recupera las 327 temperaturas.** Siguen habiendo que volver a aplicarlas. Con el filtro ⚪
  ahora al menos se ve el tamaño del agujero.
- **No cambia quién entra en la lista de trabajo.** Ni la etiqueta ⚪, ni los filtros, ni el
  buscador tocan la temperatura de nadie: escribirle a un frío lo deja frío, que es lo pedido.
- **No se probó en el navegador**: los cinco botones, el buscador, el "ver más" y el formulario de
  alta con la fecha están sin mirar por Bruno.

---

# ✅ 28-sep-2026 — la solapa "Hoy" del panel, rediseñada (criterio de Cobranza)

Darío: *"los recontactos la verdad es una vista muy plana y no me convence"*, con la mejora de
Cobranza (21/25-sep) como referencia. **No cambió quién entra en la cola ni en qué orden**
(`listaDelDia` intacta): cambió cómo se lee.

## Lo que estaba mal, visto sobre una captura real
- Las 25 filas decían "vencido hace X días" **en rojo**: un color en todas las filas no marca
  ninguna. Ahora el estado es un NOMBRE en chapa (**Hoy** / **Atrasado N d** / **Sin fecha**) y el
  rojo queda para lo que se pasó de una semana.
- Lo más llamativo era la chapa de temperatura, y "⚪ Sin marcar" se repetía en 341 filas. Ahora es
  un emoji chico al lado del nombre, y sin marca no dibuja nada.
- Lo útil (la nota: de qué le vas a hablar) estaba en gris chico. Ahora es el renglón principal, en
  negro, y **el ⏳ pendiente le gana a la nota** (lo que hay que decir vs. lo que se hizo).
- No había avance: al atender a alguien desaparecía y subía otro. Ahora hay **tres números arriba**
  (Para hoy · Atrasados · Hechos hoy) y un grupo **Hechos hoy** plegado abajo
  (`hechosHoy`: `ultimo_contacto` = hoy, el campo que escribe `agendar`).
- El título decía 25 con 337 adentro. `contarCola` da la pila entera; lo que se dibuja sigue
  cortado en `TOPE_LISTA`, y un renglón lo dice.

## Los prospectos, en la misma lista
Revierte la decisión del 29-ago ("abajo y aparte"): quedaban debajo de 35 filas y eran los
contactos más frescos. Van **mezclados por fecha como templados**, con chapa "Prospecto" y "todavía
no compró" en lugar de la última compra. **Los datos siguen separados** (`crm:leads` / `crm:seg`).
⚠️ **Los prospectos SIN FECHA van a su propio grupo plegado**, no a "Para hoy": con datos reales
eran 29 de 51 y llenaban el grupo entero tapando a los clientes.

## Servidor
`action:'lista'` devuelve además `ultima_compra` (max `date_sale`), sacado de las mismas filas que
ya sumaban el total: ninguna consulta nueva. Con `totales:false` viene `null` y la fila no la muestra.

## Cómo se miró sin entrar al panel
Render en jsdom con el dump del KV del día y los nombres/ventas reales (service key), `apiFetch`
mockeado, y el HTML servido con `app/tokens.css` + `globals.css` en un ancho de 350 px.

## Lo que salió mirándolo con datos reales (sin tocar)
- **"Para hoy" da 0**: nadie tiene fecha de hoy, los 337 tibios están todos atrasados. La vista
  nueva no lo arregla; lo arregla reagendar la pila.
- **Fríos que compraron hace días** (Antonella Colato hace 3, Mauro Rodríguez hace 6, Alicia
  Agustina Herrera hace 5): la regla de Darío es que el frío cambia cuando compra, y no cambió solo.

▶️ **Falta**: lo mismo en la tabla de Clientes del monitor (prospectos adentro, mismos estados).

---

# ✅ 28-sep-2026 — ¿Está en la comunidad? + sugerir el cliente por el nombre agendado

**La comunidad** (`BDI Accesorios Mayorista`, 567 personas ese día). `extension/pagina.js` lee los
participantes cada 60 s y los traduce a teléfono con los contactos (sin traducir: 0) →
`content.js` → `sidepanel.js` → `components/panel/useComunidad.ts`, que marca la ficha (verde/rojo,
abajo del nombre) y **guarda la foto en `crm:comunidad:bdi`** (`kind=crmcomunidad` en
`bdi-catalogo/api/ingresos.js`) si cambió o tiene más de 20 h.
- 🔑 **No se escribe `en_difusion`.** `useCRM` cruza la foto al LEER (`lib/crm/comunidad.ts`) y la
  columna/filtro de Clientes pasan a ser el dato real. Las 120 marcas a mano quedan en `crm:seg`.
- 🔑 Se miran **los dos números** del cliente: el del padrón y el de `crm:tel`.
- ⛔ La guarda contra una foto a medias es del SERVIDOR: rechaza (409) si baja más de 30% de golpe.
- ⚠️ Al actualizar la extensión hay que **recargar la pestaña de WhatsApp**; si no, el panel dice
  "abrí el chat" con el chat abierto.

**La sugerencia por nombre** (`lib/crm/nombre.core.js`). Medido: de 28 clientes recientes con el
número de GN sin agendar, ~8 estaban agendados **con otro número**. La extensión pasa el nombre
agendado del chat (`contact.name || pushname`) y "Número nuevo" ofrece los clientes cuyo nombre
tiene todas las palabras del agendado (sin la ciudad después de " - ", sin "mayorista"). ⛔ **Sólo
sugiere: engancha el toque de Darío** (`vincularTelefono`), nunca solo — los nombres se repiten.
Con una sola palabra no sugiere.

**30-sep — repetidos con el mismo número.** Martina Macri tenía su teléfono en 4 clientes de GN (3
altas del mismo día, sin ventas, mismo mail) y el panel preguntaba entre cuatro "martina". Ahora
`panelPorTelefono` se queda con el **único que tiene alguna venta** (`clientesConCompras`, sin las
técnicas); con dos o más compradores sigue preguntando.

---

# ✅ 15-oct-2026 — la solapa "Hoy" quieta, y ficha ≠ chat

Darío, sobre una captura: *"siento que tiene que ser estático salvo movimiento"* y *"a veces quiero
hacer cambios en la persona y siempre me abre el chat"*.

- **El renglón tiene dos botones**: el nombre abre la ficha (solapa Cliente, por `pedido`, sin tocar
  WhatsApp) y el botón verde abre el chat. El buscador sigue abriendo el chat.
- **Quieta**: `memoria` (afuera del componente) guarda estado, filtro, grupos abiertos y scroll, así
  que volver de la ficha no muestra "Cargando la lista…". `estable()` le da a cada uno su lugar la
  primera vez que aparece: el que se atiende sale y los demás no se corren; el nuevo va al final.
- **Orden**: el más atrasado arriba, a igual atraso 🔥 primero (`porAtraso`). ⚠️ Sólo ordena a los
  25 que ya entraron: quiénes entran sigue siendo `listaDelDia` con `urgenciaFecha` (el 27-ago).
- **El número de Atrasados es lo que se ve** (antes 383 con 25 a la vista); lo que queda afuera lo
  dice el renglón "Hay N más esperando". Para hoy, igual.

# 🧪 16-oct-2026 — «Le escribiste hoy» (a prueba)

Darío: que el panel avise en rojo cuando le escribiste a alguien y no le marcaste fecha.
- `pagina.js` (`escritosHoy`, cada 20 s): de cada chat que se movió hoy mira **sólo** `id.fromMe` y
  `t` de los mensajes cargados; manda la lista de teléfonos. Ningún texto sale de WhatsApp.
- Viaja como la comunidad: `content.js` → `sidepanel.js` → iframe (`que-escritos` al armarse).
- Panel: `lib/crm/escritos.ts` cruza por los últimos 8 dígitos. Rojo en la ficha («Le escribiste
  hoy. Falta marcar cuándo volver a hablarle») y chapa roja en la lista. Se apaga al tocar un
  botón de días (`ultimo_contacto` = hoy) o con una fecha para adelante.
- ⚠️ Sólo ve mensajes cargados en WhatsApp Web: si te contestaron después y el chat nunca se abrió
  en la compu, puede no verlo. ⏭️ Medir con el uso real cuántos se escapan.

# ✅ 19-oct-2026 — rediseño del panel: «Encabezado oscuro» (Darío, sobre una maqueta)

Maqueta acordada: https://claude.ai/artifact/PF9FfwbesDs7NexFsp2EHE. Sólo cómo se ve y dónde está
cada cosa: ni una regla de datos cambió.

- 🔑 **Próximo contacto fijo abajo** (`components/panel/ProximoContacto.tsx`), arriba de la
  calculadora: fecha grande (el casillero ES la fecha, se sigue pudiendo tipear), estado
  Atrasado/Hoy/Agendado/Sin fecha y la franja del color del estado. Los siete plazos de siempre,
  **de menor a mayor**, con el sugerido por el ritmo de compra en azul **en su lugar**
  (`plazosConSugerido` en `lib/crm/proximo.ts`). ⚠️ Se pega arriba de la calculadora por
  `--alto-calc`, que publica `CalculadoraEnvio` con un `ResizeObserver`.
- **Encabezado en azul noche** (`SOBRE_OSCURO` en `components/panel/oscuro.ts`): no repinta cada
  componente, **redefine los `--mo-*` adentro del bloque**. Lo que se meta en el encabezado ya sale
  claro sobre oscuro. La temperatura va sin pintar: el rojo es sólo «atrasado».
- **Botón verde de WhatsApp siempre visible** arriba (lo pidió Darío). Si la ficha es la del chat
  abierto, no vuelve a pedir el chat: avisa «Ya estás en su chat».
- **Notas arriba y abiertas**; el despacho adentro. ⛔ «Pendiente» y «Tener en cuenta» ya no se
  ofrecen vacíos (medido: 1 cliente cada uno de 782); lo cargado se sigue viendo. Nada se borró
  del KV.
- **Última compra plegada** en un renglón (fecha · productos · total).
- **Hoy y Pagos**: el resumen de números en el mismo azul noche, y una raya de color a la
  izquierda de cada renglón (rojo vencido/atrasado de más de 7 días o «falta la fecha», amarillo
  hoy, verde hecho). En «Hoy» el atrasado de pocos días sigue sin color, por la regla del 28-sep.
- Fuera de la ficha: el chip de segmento («Compra seguido»…) y el chip «Volver a hablarle: fecha»,
  que repetía la fecha de abajo.
- Cómo se miró sin entrar al panel: render en jsdom con datos inventados (mocks de `leerMapa`,
  `buscarFicha`, `traerAgenda` y los hooks de Pagos), HTML con `tokens.css` + `kit.css` y foto con
  Chrome headless a 350 px. Hay que fijar `--alto-calc` a mano: jsdom no mide.

# ✅ 20-oct-2026 — «Pidieron hoy y ayer» arriba de «Hoy» (Darío, sobre una maqueta)

Maqueta: https://claude.ai/artifact/VnYGHZq2A7XCZErzDaru3S. Los pedidos y carritos del catálogo,
para escribirle al que pidió y no habló.
- 🔑 **Salen del catálogo, no de GN** (`bdi-catalogo/api/pedido.js?panel=1`): las ventas de GN
  llegan una vez por día. Hoy y ayer en día de Argentina; carritos sólo con teléfono y sin los que
  después confirmaron (la regla del correo de las 20:00). ⛔ **Sólo admin**, con `usuarioValido` y
  no `exigirUsuario` (el modo aviso dejaría pasar sin sesión, y son teléfonos).
- Panel: `lib/crm/pedidos-catalogo.ts` + `GrupoPedidos` en `AgendaDelDia.tsx`; se pide al montar y
  cada 2 min. Sin permiso el grupo y la celda «Pedidos sin hablar» no se dibujan.
- 🔑 **«Ya le escribiste» = un mensaje tuyo DESPUÉS del pedido.** La extensión 0.10.0 manda
  `ultimos` ([teléfono, segundos] desde ayer 00:00) junto con `tels`; con una anterior cae a «le
  escribiste hoy». Test: `tests/crm-pedidos-catalogo.test.ts`.
- El nombre es el que escribió el cliente en el catálogo; tocarlo abre la ficha buscando por teléfono.

# ✅ 22-oct-2026 — Logística en el panel (1ª tanda: sólo mirar)

Ger (logistica.arebensrl.com) abrió una API para el panel: `https://logistica.arebensrl.com/api/ext/v1`
(guía en `docs` de esa misma dirección; Swagger en `/docs`). Hoy sólo **mayorista de BDI**.
- 🔑 **Token `LOGISTICA_TOKEN` en Vercel**, creado por Darío: todo lo que el panel haga queda en el
  Historial del pedido como «Darío · desde Panel de WhatsApp». Vence a los 90 días; se renueva
  editando la fecha en Logística (el token no cambia). 401 = venció o lo revocaron.
- Servidor: `api/_logistica.js` (puerta `recurso=logistica`), gate de Clientes, **lista cerrada** de
  acciones (`me`, `cliente`, `telefono`, `pendientes`) y el error de Logística tal cual (`detail`).
  ⛔ La API no tiene CORS: el navegador nunca le habla directo.
- Panel: `lib/crm/logistica.ts` + `components/panel/PedidosLogistica.tsx` (en la ficha, debajo del
  encabezado, y en «Número nuevo» por teléfono) + `GrupoLogistica` en `AgendaDelDia.tsx`
  («Pendientes en Logística», debajo de «Pidieron hoy y ayer», cada 2 min). Sin pedidos no se dibuja.
- 🔑 Un pedido entra a Logística recién cuando Darío lo pasa a «Compra pendiente» en GN.
- 🔑 **`/pendientes` NO trae los preparados completos** (26-oct, el pedido de Pilar): un EM con el
  seguimiento leído del PDF no tiene dato sin cargar y Logística lo saca, justo cuando falta
  informar el seguimiento y despachar. `api/_logistica.js` recuerda los números que pasaron por
  pendientes (Blob `logistica/en-curso.json`, sólo números) y consulta los que ya no están: en curso
  (1-3) vuelven con `next_step: null` (Listo → «Preparado · Despachar»; antes, «En depósito»);
  despachado, cancelado, 404 o 60 días → se olvidan (`sumarRecordados`, con test). ⚠️ Lo que
  completó todo sin que nadie abriera el panel no se recuerda. Si Ger agrega los listos a
  `/pendientes`, esto sobra.
- ✅ **Forma de entrega desde la ficha** (22-oct, tarde): «Elegir / Cambiar forma de entrega» en
  cada pedido, nace marcada con lo que tiene o con la `suggestion` de `/pendientes` (la vez
  anterior). Acción `entrega` → `PATCH` con `dispatch_option` (+ `carrier` si es Transporte) y su
  `expected`; nada más viaja. 🔴 **Escribir es sólo de admin** (`esAdmin` en el servidor). En el
  panel se dice «forma de entrega»; Logística dice «modalidad de despacho» (se traduce en «Hoy»).
  Un timeout en una carga avisa «fijate si quedó guardado»: no contestar no es no guardar.
- ✅ **Armar la etiqueta desde la ficha** (22-oct, noche; Etiqueta libre y Transporte): el mensaje
  viene cargado con el «Despacho» de la ficha → «Completar con el mensaje» (`interpretar`, IA de
  Logística, 20/min, no guarda; lo que no encontró no borra lo cargado) → campos → «Ver etiqueta»
  (`vista-previa`, PNG que el servidor devuelve en base64) → «Guardar y generar» (`etiqueta`, con
  `expected` sólo de lo que cambió). 🔑 **Guardar pide haber visto la etiqueta con ESOS datos**: la
  huella del cuerpo se compara con la de la vista previa. Viajan sólo los campos de
  `CAMPOS_ENVIO` (`datosEtiqueta`). La imprime el depósito.
- ✅ **«Cargar EM»** en los pedidos con EM (acción `em`, `PATCH` con `em` + `expected`). ⛔ **En EM
  se carga SÓLO el número** (Darío, 22-oct): los datos y la etiqueta los pone Envío Nube; el
  formulario de datos de quien recibe es sólo para Etiqueta libre y Transporte. Si falta elegir
  domicilio o sucursal, el formulario muestra la dirección y la sucursal (antes escondía las dos).
- ✅ **«Despachado»** (acción `despachar`) sólo con el pedido en Listo, con confirmación. 🔑 **En
  transporte el seguimiento NO hace falta para despachar** (Darío, 24-oct): manda la foto de la guía
  al cliente y lo marca. Por eso en «Hoy» el paso `seguimiento` de un transporte en Listo se lee
  «Listo para despachar» (`pasoDe`). «Cargar seguimiento» quedó descartado por ahora.
- ✅ **«Hoy» separa lo tuyo de lo del depósito** (24-oct): «Esperando al depósito», apagado, son
  los EM con número cargado y sin PDF (`esDelDeposito`: `em` y `!has_label`) — los pagan y suben
  las chicas; también un transporte con etiqueta que todavía no está en Listo («Etiqueta lista: falta
  armar el pedido»). El número del grupo cuenta sólo lo tuyo. ⚠️ Supuesto sin verificar contra un pedido
  real: que `has_label` pase a `true` cuando suben el PDF del EM.
- ⏭️ **Lo que sigue de la 2ª tanda: cargar** (`PATCH` con `expected`, despachar, etiqueta de transporte). ⛔ No hay
  entorno de prueba: se prueba sobre un pedido acordado. ⛔ El 409 no se reintenta solo: se muestra
  cómo quedó el pedido y decide la persona.
- Test: `tests/crm-logistica.test.ts`.

# ✅ 3-nov-2026 — «Pendientes en Logística»: el botón verde sin teléfono

- 🔴 Logística puede traer `client_phone` vacío con `gn_client_id` cargado: el botón quedaba apagado pero se veía verde.
  Ahora `FilaLogistica` lo busca en la ficha (`telefonoDeCliente`) y, si no hay en ningún lado, se ve apagado y lo dice.

# ✅ 24-oct-2026 — Logística en el panel: el diseño nuevo («Lo que sigue»)

Cerrado con Darío en la página de prueba (https://claude.ai/artifact/MY9cf71XDcjaKXtpRc4YUr, panel de
la derecha, «Datos» como vienen). Código: `components/panel/PedidosLogistica.tsx` (ficha) y
`FilaLogistica`/`GrupoLogistica` en `AgendaDelDia.tsx` (Hoy). Pasos en `pasoPanel` (`lib/crm/logistica.ts`).
- **Ficha**: título «Logística»; por pedido, el número, la forma (`formaCorta`: «EM 4471203») y «⋯»; UN
  botón con el paso que toca («Elegir forma de entrega» / «Despachado» / «Entregado» en etiqueta libre).
  En el depósito no hay botón: el estado en gris (`estadoDeposito`) y la barra de escaneadas.
  Sin estado de Logística con color, sin avisos repetidos de lo que ya dice el botón.
- **Elegir forma de entrega y completar en el mismo paso** (`ElegirYCompletar`): EM → el número;
  Etiqueta libre → nombre, apellido, descripción → «Ver etiqueta» → «Guardar y generar»; Transporte →
  transporte + mensaje → «✨ Completar etiqueta con IA» (lee el mensaje y muestra la etiqueta) →
  «Guardar y generar». «Revisar datos» se abre solo si la IA no encontró algún dato básico. Guardar la
  etiqueta sigue pidiendo haberla visto con ESOS datos. En EM la forma y el número van en dos cargas
  seguidas (cada una con su `expected`).
- **«Confirmar despacho» / «Confirmar entrega»**, sin cartel: el pedido sale de la ficha al instante.
- **Hoy**: dos renglones (nombre + etiqueta de color, sin raya ámbar): 🟧 Pendiente · Forma de entrega,
  🟩 Preparado · Despachar/Entregar (+ «· faltan N»), y los del depósito plegados en «En depósito · N».
- ⚠️ Se escribió «Cambiar …» y no «Modificar …» (el glosario `VOCABULARIO.md` §1.5 prohíbe «Modificar»;
  lo clava `tests/vocabulario.test.ts`).
- ⚠️ **«Informar seguimiento» COPIA el mensaje, no lo escribe en el cuadro de WhatsApp**: la extensión
  no tiene todavía un mensaje para escribir en el chat. 🔑 **El correo se deduce del número** (`correoDe`,
  Darío 24-oct): con letras = Correo Argentino, sólo números = Andreani (Logística no manda el correo).
  El link lleva el número: `correoargentino.com.ar/formularios/e-commerce?id=<n>` y
  `andreani.com/envio/<n>` (ambos confirmados por Darío con un envío real de cada uno). No se usa `tracking_url`.
- ⏭️ Faltantes por producto («Preparado con 46 de 48» desplegable) y la sugerencia con los datos de
  etiqueta del último envío esperan a Ger; hoy es una línea ámbar con las unidades.

### 25-oct-2026 · Hoy: «Pedidos nuevos» y «Falta la fecha» con el diseño de Logística

Diseñado sobre la página de prueba https://claude.ai/artifact/8GWTbjRR9byk1J3fhHGw7U.

- «Pidieron hoy y ayer» pasa a **«Pedidos nuevos»**. Dos renglones: nombre, y abajo 🟧 «Pendiente · Contactar · $total» o 🟩 «Contactado». Sin hora ni unidades, sin raya al costado. El número del título cuenta sólo lo pendiente; los contactados van plegados al final («Contactados · N»). El cuadro de arriba dice «Pedidos sin contactar».
- ⛔ **Sin carritos**: casi nunca traen nombre ni teléfono. Vuelven cuando los clientes entren al catálogo con usuario.
- **✓ Contactado a mano**: el panel lo deduce de WhatsApp Web, pero si el cliente escribe desde otro número que el del pedido no lo une. La marca vive en el KV del catálogo, `crm:contactados:bdi` (`/api/ingresos?kind=crmcontactados`), clave = últimos 8 dígitos + fecha del pedido. Se cambia de a una en el servidor (`POST { clave, marcado }`), no reescribiendo el mapa, y se borra sola a los 4 días. Lo que vio WhatsApp tiene el ✓ apagado (no se desmarca).
- **«Falta la fecha»**: sólo el título en rojo; los renglones, normales. Debajo del nombre: 3 d · 1 sem · 15 d · 📅 Fecha, que guardan lo mismo que el pie de la ficha (`agendarDesdeLista` en `PanelWhatsApp.tsx`) sin abrirla. Sin la aclaración de abajo.

# ✅ 27-oct-2026 — «✉️ Qué le mando» en la ficha (Darío, sobre dos maquetas)

Botón a todo el ancho en la barra «Próximo contacto» (cliente y prospecto) → hoja que sube con unas
pocas preguntas → el recontacto que sigue + «Agendar». Ubicación: https://claude.ai/artifact/6VkmywsnrCxyYXFaChAyoT ·
lógica: https://claude.ai/artifact/QoSbPLgUVNQi2sr1hZMuoD · ⛔ los textos salen de la guía que Darío
corrige: https://claude.ai/artifact/FgX8oBCpvQY3u58zqqrTwE (si cambia, se cambia `M` en `lib/crm/que-le-mando.ts`).

- Reglas puras en `lib/crm/que-le-mando.ts` (tests: `tests/crm-que-le-mando.test.ts`); hoja en
  `components/panel/QueLeMando.tsx`, por portal al `body` (la barra es `sticky` con `zIndex`).
- Lo que el panel sabe no se pregunta: cliente (ventas), comunidad (elige el cierre) y perfil.
  ⛔ **«Hace cuánto le escribiste» se pregunta SIEMPRE**, aunque haya `ultimo_contacto`: tocar un
  botón de días no prueba que le escribió — a veces pone la fecha para NO hablarle hasta que entre
  mercadería (Darío, 27-oct-2026).
- **Campo nuevo `perfil`** (`'local' | 'emprendedor'`) en `crm:seg` (`setPerfil`) y en `crm:leads`
  (`setPerfilLead`). Aditivo, sin la clave cuando no se sabe, por las filas de siempre.
- **La novedad de la semana vive en el banco de mensajes** (`mensajes:bdi`), grupo «Novedad de la
  semana»: se cambia desde la hoja (relee antes de escribir) o desde «Mensajes» del CRM. ⚠️ La
  ventana de Mensajes del CRM no relee al guardar: abierta desde antes, pisa una novedad cargada
  desde el panel.
- **«Escribir en WhatsApp» ⛔ nunca manda.** Copia el texto y le pide a la extensión (0.11.0,
  `escribir-en-chat`) que lo pegue en el cuadro; `content.js` lo rechaza si el chat abierto no es
  de la ficha (`otro-chat`), y `pagina.js` lo pega como un «pegar» (si no, `insertText`) y verifica
  que quedó. Con la extensión vieja queda copiado. ⏭️ Probarlo en WhatsApp real (chat propio).

# ✅ 2-nov-2026 — «Número nuevo» también dice si está en la comunidad

Antes la marca salía sólo en cliente y lead. Ahora `NumeroNuevo` recibe `marcaComunidad` y compara el
número que muestra la pantalla (el del pedido si se llegó desde Logística; si no, el del chat).
⚠️ Un participante que Darío no tiene agendado puede no traducirse a teléfono (`sinTraducir` en
`extension/pagina.js`) y salir «No está»: en esta pantalla es más probable que en un cliente.

# ✅ 2-nov-2026 — Pagos: «Falta pagar de sueldos»

`GET /api/puente/adelantos` del dashboard suma `saldos` (nóminas PENDIENTE: neto menos todos sus pagos)
y lo muestra `SaldosSueldos` (`components/panel/AdelantosEmpleados.tsx`). ⛔ Los empleados BLANCO
quedan afuera de `empleados` y `saldos`: se pagan siempre desde la cuenta de la empresa.

# ✅ 15-nov-2026 — «Hoy» se parte en Pedidos y Agenda (Darío, página F9adDHTnQkLiZH6Z3DuMJD)

- Cuatro solapas, cada una con su número: **Cliente · Pedidos · Agenda · Pagos**. Sin chat arranca en **Pedidos**.
  Pedidos y Agenda quedan **las dos montadas** mientras se mira una (la otra con `hidden`), así las dos tienen número;
  ⚠️ la escondida ⛔ toca la barra (`activa` en `AgendaDelDia`, que guarda dónde quedó la lista).
- **Pedidos** (`PedidosDelDia.tsx`, piezas en `pasos-pedido.tsx`): bloques Nuevos (Sin cliente → Sin pago) · Retenidos ·
  Entregas (Armando · Despachar · Retiro · Seguimiento, de Logística con `pasoEntrega`). Un color por paso, lo de más de
  un día en rojo. ⛔ Sin grupo «Contactados»: «Sin contactar» primero, y el ✓ sólo si WhatsApp Web ⛔ vio que le escribiste.
  El número cuenta lo que te necesita: ⛔ Armando ni lo contactado. «Retenidos» = el viejo «Preparados sin pagar», con
  «💬 Cobrar» que copia el mensaje (`mensajeCobrar`; 30-nov Darío: «Hola! Ya tenemos tu pedido listo, avisame si pudiste realizar el pago!»).
- **Agenda**: lo de siempre, sin los pedidos; arriba Para hoy · Atrasados · Hechos. Número = Falta la fecha + Para hoy +
  Atrasados (lo que se ve).
- ⏭️ **Del lado del ERP (Bruno)**: una lista de todos los pedidos abiertos + cerrados de 60 días con su pago y crédito. Con
  eso entran el buscador (nombre, teléfono, M-1192; «💬 Estado» y «🔗 Pedido»), «Pagados» (para enviar a preparación),
  «Sin pago» leído del ERP (hoy son los pedidos del catálogo de hoy y ayer, que ⛔ saben si pagaron) y «Cerrados hoy N de M».
  Los botones del paso en Entregas (Despachado, Entregado, Etiqueta) siguen en la ficha.

# ✅ 30-nov-2026 — Pedidos por etapa, en una sola consulta (Darío: «mucho movimiento», «un enviado a preparar no aparece»)

- **Una consulta** (`vista=pedidos-abiertos-panel`, `pedidosAbiertosDelPanel` en `api/_erp-pedido.js`): TODOS los pedidos del
  ERP abiertos (entrados, sin despachar ni anular, ⛔ los de GN) con etapa, pago, cuenta corriente y zona. ⛔ usa `pagosDe` del
  motor (crédito cliente por cliente): deuda y crédito van en UNA consulta cada uno. Medido desde la Mac: 12 pedidos, ~2,4 s con
  la conexión. ⛔ El motor es copia del de Bruno: esto vive en la puerta, no en `motor/`.
- **Cada pedido cae en UN paso** (`lib/crm/pedidos-etapas.ts`, `pasoDePedido`): Sin cliente → Sin pago → Para enviar a preparar
  (pagado o con cuenta) → En preparación (enviado; si Logística todavía ⛔ lo tomó, igual se ve) → Retenidos → Entregas (Logística).
  El Retenido ⛔ se repite en Despachar. «Sin pago» ya ⛔ es «el catálogo de hoy y ayer»: caso Esmeralda M-0122, 12 días sin verse.
  Del catálogo sólo entran los que ⛔ llegaron al ERP (sin número).
- **Quieta**: hasta tener los pedidos, UN cartel; los pasos vacíos quedan con 0 gris (`Paso siempre`); lo último visto queda en
  `localStorage` (`panel:pedidos-abiertos:v1`, `panel:logistica-pendientes:v1`) y abre al instante.
- ✓ «Contactado» de un pedido del ERP: clave `pedido:<número>` (la vieja, teléfono + hora del catálogo, sigue valiendo).
- Link del catálogo: `M-0112` se busca como `112` (`claveLink`); con `0112` ⛔ aparecía.
- ⚠️ **La versión de prueba (Preview) ⛔ tiene `DATABASE_URL_BDI` ni `PANEL_CUENTA_CORRIENTE`**: ahí la solapa sale vacía. Se miró
  inyectando la respuesta real en el navegador.

# ✅ 30-nov-2026 — Crédito desde la ficha y fechas de pago por pedido (Darío: «no sé desde dónde dar crédito»)

- **Crédito**: el cartel «Sin crédito · Dar crédito» de la ficha (`FranjaCuenta`) abre la MISMA `VentanaCredito` de ERP › Clientes
  (`components/erp/clientes/FichaCuenta.tsx`, `poner-credito`, permiso `cuentas`: Admin, Administración, Mayorista y el usuario del CRM). Es del cliente, de ahí en adelante (⛔ por pedido).
- **Fechas de pago** (`FechasDePago` en la hoja; `api/_pagos-agendados.js`; regla pura `lib/crm/pagos-agendados.core.js`):
  - Un archivo del Blob por pedido (`crm/pagos-agendados/<número>-<sello>.json`, como el EM anotado). 🔴 Adentro SÓLO número,
    fechas, montos y `base`: el cliente y su teléfono se leen del ERP al mostrar (el Blob es público).
  - `base` = lo pagado al anotarlas: las fechas reparten lo que FALTABA. Lo pagado después cubre de la primera fecha a la última;
    qué parte está paga ⛔ se tilda. «Cambiar» vuelve a repartir sólo lo que falta.
  - **«Cobros de hoy»** arriba de la solapa Agenda (`CobrosDeHoy.tsx`, `vista=pagos-agendados` sin número): lo vencido que falta,
    con «💬 Cobrar» («Hola! Hoy vence el pago de tu pedido, avisame cuando lo puedas realizar!», texto de Darío). Suma al número de Agenda. Se lee al montar y al entrar a Agenda.
  - Lo pagado sale de `estadoDePedidosDelPanel` (ahora trae `pagado`, `cliente`, `whatsapp`). Las notas de pedidos anulados, o
    pagados con la última fecha hace +30 días, se sacan solas al leer.
