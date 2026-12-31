# ERP — ficha de sección

Sección `erp`, área propia `erp` (ninguna función la hereda), **sólo admin**: grupo `adminOnly` en el
menú y `esAdmin` en el handler. Bruno, 12-oct-2026: todo lo que el monitor construye para **reemplazar a Gestión Nube** va
acá, en pestañas, mientras dura el desarrollo —lo ven él y Darío, prueban y opinan—; cuando reemplace
a GN se reparte en las secciones de siempre. Plan y mediciones del ERP: `~/Documents/erp-monitor/`.

📅 **LOS MESES DE ANTES (Bruno 10-nov: «no veo como ir para atras en los meses»):** Ventas, Por producto, Cobros, Gastos y Cajas suman al selector de período los meses de antes del pasado, un año (`m:AAAA-MM`, «Septiembre 2026»; `lib/erp/meses.core.js`, `tests/erp-meses.test.ts`); el buscador abre una venta vieja en SU mes. Inicio: «‹ Mes ›» al lado del título mueve el resultado (`inicio-resultado&mes=AAAA-MM`: el mes ENTERO contra el anterior entero); «Para hacer» sigue siendo de hoy. ⛔ Movimientos (Stock) ni el buscador (sigue buscando desde el mes pasado).
🐛 **El cartel «modo paralelo» se dibuja recién LEÍDO el corte** (salía 2 s en Stunned); si la lectura falla, sale (`tests/erp-cartel-paralelo.test.tsx`).

🎯 **2-DIC · LA FILA DE VENTAS ABRE MODALES + EL LOCAL AJUSTA CON PIN** (diseño aprobado https://claude.ai/artifact/8T5ZqiB4ivD4XJjgF2vgsr; Bruno: «todo con modal y acciones desde afuera»). **$** ⇒ modal «Cobros» (⛔ lleva a la pantalla Cobros): venta = Total · Cobrado · **Pendiente** + los cobros (los de la venta + los imputados después, `vista=cobros-venta`) + Monto · Cuenta · Fecha si queda Pendiente (`VentanaCobro`); **pedido de TN sin pagar** = productos · descuento · envío · Pendiente, tilde «Retira en el local · sin envío» y la cuenta (`VentanaCobroPedido` → `accion=cobrar-pedido` → motor `cobrarPedidoTN`: la venta nace AL COBRO en la cuenta elegida, por el total o sin el envío; monto ⛔ se tipea). 🔑 Nace al cobro ⇒ su efectivo entra solo al cierre de la caja del local (`cobrosERPDelTurno`; Bruno 2-dic: «sí»). **Impresora** ⇒ modal «Imprimir» (`ModalImprimir`): PDF (el MISMO ticket bajado, `bajarTicketPdf`; medido 2-dic: la venta ⛔ tenía PDF propio) · Ticket · Ticket de regalo (el de cambio, repartido en tickets: un regalo por ticket, 19-dic). **Ajustar** (`HistorialPrenda`): «+ Positivo / − Negativo», botón «Ajustar −1 en el Local»; permiso nuevo **`ajustar-local`** (Local y Depósito): sólo el Local, UNA prenda, con **Responsable + PIN de quien lo hace** (`accion=ajustar-local`, el PIN se prueba en el servidor y el ajuste queda a su nombre; ⛔ lista de personas: «revela mucha info»). 🔴 **El PIN es SÓLO para los usuarios del local** (Bruno 2-dic: «solo queria para los usuarios del local»): Admin y Depósito (`ajustar`) sin PIN. Responsable = el nombre: «Camila» encuentra a `camilaquintana` si es la ÚNICA con PIN que empieza así (`usuarioDePin`; a Camila le daba «erróneo»). Tests: `erp-cobros-imprimir-ajuste*.test.ts*`.
🔴 **UN BOTÓN QUE ESCRIBE PREGUNTA SU PERMISO (10-nov):** cada acción que guarda se dibuja sólo si `usePuedeErp(marca)(permiso)` lo deja (el mismo permiso que `permisoErpDe` le pide en el servidor). Caminado con «Ver como»: Consulta veía Editar/Hacer cambio/Anular…, Local veía Nuevo ajuste/Mover, y el 403 llegaba recién al guardar. Falla ABIERTO (sin respuesta, se ve; el servidor frena igual). Sin `cuentas`, Clientes ⛔ muestra «Por cobrar» ni las vistas de cuenta (antes: «…» eterno y ceros). Test: `tests/erp-botones-por-rol-pantalla.test.tsx`.
🔴 **MARGEN Y RESULTADO COMERCIAL: SÓLO ADMIN (Bruno 10-nov: «administracion costos si, margen y resultado comercial NO»).** Permiso `margen` (lista vacía, ⛔ editable): `inicio-resultado` y el margen de `ventas-producto`. El COSTO sigue en `costos`. **RECIBIR una transferencia: Local y Depósito** (permiso `recibir`, Bruno 10-nov); mover, preparar y cancelar siguen en `ajustar`.
🔴 **EL COSTO (Bruno 30-oct): lo ven Admin y Administración (que lo carga); el resto ⛔, y lo corta el SERVIDOR** (`ERP_PERMISOS.costos`,
`puedeErp(perfil, marca, 'costos')`). Desde el 30-oct el LOCAL entra (Stunned) y veía el costo en Productos y el stock a costo
en el Inicio. Cada lectura con costo que el local abre pide `ver` y recibe `costos` OBLIGATORIO: `productos-lista`
(`listaDeProductos`: ⛔ lee `costo_vigente`; la fila ⛔ lleva el campo ⇒ «Sin costo» ⛔ cuenta), `precio` (la ficha, abierta a
todos: `sinCostos` saca el costo del ERP, de GN, de TN, sus avisos y su historial) y `ventas-producto` (el margen). La pantalla
lee el `costos` de la respuesta (⛔ un «Sin costo» que mienta). Tests: `tests/erp-costos-rol.test.ts`.

🔴 **CARGAR UN GASTO = la CAJA CHICA (Bruno 30-oct): una SALIDA de la caja abierta con `categoria`** (`lib/caja/gasto.core.js`,
`sql/migrate-caja-gasto.sql`, en `api/_caja.js`: `salida` + `mis-gastos`) ⇒ resta sola del cierre. Permiso `cargar-gasto` (Local y
Administración) + A8 (la cuenta que abrió la caja). Cada uno ve SÓLO lo que cargó: lo corta el SERVIDOR (`delQueCarga`). La lista
de Gastos (comerciales, motor) sigue de Admin.
🔴 **TANDA 2 (Bruno 30-oct): la OFICINA y LA REVISIÓN.** La oficina (`gasto-oficina`: Administración) carga gastos que ⛔ salen de la caja
(tabla `gasto_oficina`, `sql/migrate-gasto-revision.sql`) y **TODO gasto —caja chica incluida— queda PARA REVISAR** (`revision` null). Lo
revisa un admin (Bruno o Darío) en la MISMA pantalla: aprobar ⇒ el SERVIDOR lo escribe en el **dashboard** (`lib/caja/gasto-puente.js` →
`/api/puente/gastos` del otro repo, candado por el id de la fila), ⛔ en el motor (la tabla `gasto` del ERP es la COMERCIAL). Allá la caja
chica entra PAGADA en efectivo y la oficina PENDIENTE. Las categorías cuelgan de una del dashboard (`dashboard` en `CATEGORIAS_OFICINA`;
la sub va al concepto). Un gasto de caja ya aprobado ⛔ se anula en la Caja (409: está en el dashboard).

🔑 **`/erp` es una pantalla PROPIA, como el POS** (Bruno, 19-oct: «que abra una sección completa nueva, que se navegue
solo sin ir atrás»): sale del shell en `app/[[...seccion]]/page.tsx` (`esERP`, antes de `permitida`: el ERP cambia la
marca adentro) con SU menú (`components/erp/Erp.tsx`, `SECCIONES_ERP`): Inicio · Ventas + Caja (POS) · Stock ·
Productos y precios · Clientes y proveedores · Configuración, y «Volver al monitor». Una dirección por sección y por
pestaña: `/erp/ventas`, `/erp/ventas/facturacion`, `/erp/stock/ajustes`… (una vieja o mal escrita se corrige sola).
🎨 **30-oct (Bruno, mapa del menú aprobado; `~/Documents/erp-monitor/erp-stunned.md` §7): menú de GRUPOS.** Cada pestaña es un ÍTEM del menú, colgado de su sección (el grupo abierto los muestra con su contador); sus vistas son las pestañas de arriba. Ventas = Ventas (pestañas Ventas · Por producto) · Cobros · Cajas · Facturación · Gastos · «Abrir la Caja ↗» (`/pos`). 🔑 La sección **Caja ⛔ existe**: Cajas pasó a Ventas y Cambio quedó `oculta` (se llega por «Hacer cambio» de la venta y por el modo Cambios del POS); «Facturar una venta» es una vista `oculta` de Facturación con su botón al lado del título. Redondeo pasó a Configuración › Descuentos y redondeo. Todas las direcciones viejas caen en la nueva (`VIEJAS` y `SECCIONES_VIEJAS`, también `/erp/caja` pelado). En el celular los ítems del grupo van como pestañas (`erp-pestanias-movil`) y la barra de abajo es Inicio · Ventas · Stock · Productos. Inicio: el título es el MES y «Ver como» es un botón arriba a la derecha. El cartel «Stunned ya vende por el ERP» ⛔ sale.
🎨 **30-oct · Inicio con GRÁFICOS (tanda 2; maqueta «Inicio · propuesta» aprobada).** Tarjeta oscura de vendido (con lo de **AYER** y la línea día a día) · margen · resultado comercial · ventas y ticket · **stock a costo** · franja de avisos · «Ventas y margen, mes a mes» (12) · «Cómo viene el mes» (acumulado contra el anterior entero) · por canal · lo que más deja · «Para hacer». Dibuja `components/erp/inicio/PanelInicio.tsx` (recharts, índigo + verde agua `MARGEN`); arma `lib/erp/inicio-panel.core.js`. 🔑 **⛔ cuentas nuevas**: días, 12 meses y canales son la MISMA consulta del vendido agrupada (`api/_erp-inicio.js`; oráculo `~/Documents/erp-monitor/oraculos/inicio-panel-lectura.mjs`: suman `mes.vendido` al peso en las dos marcas); el stock a costo = disponible de las filas de Productos (el de Stock) × su costo; lo que más deja = `agrupar` de Por producto. 🔴 «Ayer», ⛔ «Hoy»: la copia de GN llega a medias en el día. 🔴 GN ⛔ tiene costo en Zattia de nov-25 a abr-26 ⇒ esos meses van SIN barra de margen y se dice. En el celular la barra de abajo dice «Productos» (`CORTO_ABAJO`).

🎨 **27-oct, §9: fusiones** (`VIEJAS` en `Erp.tsx`: toda dirección/vista de antes cae en la nueva, también entre secciones): Ventas = Ventas · Por producto · Cobros · Gastos · Facturación (vistas Facturas · Facturar una venta, la ex Caja › Factura); Caja = Cambio · Cajas; Clientes = Clientes (vistas Clientes · Cuenta corriente) · Proveedores; Productos y precios = Productos · Precios · Redondeo; Configuración = Cuentas y medios de cobro (vistas Cuentas · Rutas, ⛔ ya sin las keys cruzadas) · Descuentos por forma de pago (`reglas`) · Marcas y depósitos (`estructura`). Color por marca: `COLOR_DE_MARCA` (sólo selector, cartel y título). Lo que sigue abajo es el detalle de antes de la fusión. Las pestañas de antes: Ventas = Ventas · Por producto · Cobros · Gastos · Cajas · Facturación (🎨 19-oct: «Pedidos sin pagar» pasó a ser la vista «Sin pagar» de Ventas; su
dirección vieja cae en Ventas) · Caja (POS) = Cambio · Factura · Stock =
Stock (🎨 27-oct, §9: 9 → 4 pestañas con VISTAS en la dirección `/erp/stock/<pestaña>/<vista>`: Stock = Productos · Movimientos; Transferencias = Transferencias · Mover y recibir; Ingresos y ajustes = Ajustes · Ingresos; Diferencias = Con Tienda Nube y Mercado Libre · Conciliación · Con Gestión Nube; las nueve direcciones viejas caen en su vista, `PESTANIAS_VIEJAS_DE_STOCK`) · Productos = Productos · Precios · Configuración = Reglas · Cuentas de cobro · Redondeo;
Clientes y proveedores = Clientes · Cuenta corriente · Proveedores. El contenido va adentro de `.shell-content` A PROPÓSITO (las pantallas heredan de ahí tablas,
botones crudos y `select`). Tests: `tests/erp-navegacion*.test.ts*`. El registro (`registro.ts`) conserva `erp` sólo
porque el test de registro lo exige: el shell ya ⛔ lo monta.

**Stock** (14-oct, sólo lectura; 🎨 **19-oct, Diseño: rehecha con el molde de Ventas**): UNA lista con cada prenda
(variante) y lo que hay por depósito, vistas con número (🆕 25-nov, Bruno: **abre en Todo**, después Con stock · Sin stock ·
Sin stock en el Local · Negativos · Con reservado · Pedidos cancelados (ex «En bolsas»); las columnas de depósito son SÓLO las ubicaciones ACTIVAS
del motor —`depositosDe`, la misma regla de Mover y recibir—: el Evento desactivado ⛔ aparece, tampoco en la ficha del
producto), resumen ARRIBA, buscador (nombre, SKU, código entero), columnas por usuario (`erp-stock-<marca>`) y la ficha AL
COSTADO (por depósito ERP contra GN + «Ver movimientos»). 🆕 18-nov (Darío): «Ver movimientos» abre la VENTANA grande
(`HistorialPrenda`, vista `historial-prenda`, núcleo `lib/erp/historial-prenda.core.js`): tabla Fecha · Movimiento · Entrada ·
Salida · Saldo · Descripción, por depósito o Todos, filtro por tipo (con filtro ⛔ Saldo). 🔑 Regla de Darío: UN renglón por
cada vez que entra o sale de verdad — el pedido de TN (venta + preparado + desarme «sin armar» del 16-nov) es una «Venta»;
el desarme real es «Pedido cancelado/devuelto»; las correcciones de una venta que dan 0 ⛔ se ven (si no, «Ajuste de venta»).
Colores por tipo: tokens `--mo-mov-*`. 🆕 18-nov (2): en Stock, Movimientos y la búsqueda general tocar el producto abre DIRECTO esta
ventana (con código de barras, «Ajustar» y «Etiquetas ↗»); `FichaPrenda` al costado queda sólo en Diferencias, Conciliación y
Comparación, donde lo que importa es contra Gestión Nube / Tienda Nube. ⏭️ Transferir y Ajustar dentro de la ventana (propuesta ya aprobada). 🔑 Palabras del diseño: **en estantería** = el
**libro de stock** (`stock_movimiento`, la SUMA: es inmutable) · **en pedidos** = lo que apartan los pedidos de TN SIN
PAGAR (cruce por SKU con `inventario`; el libro ⛔ los descontó) · **disponible** = estantería − pedidos, el número que
manda. 🔴 La reserva del motor (`reservasTN`) además VENCE a las 72 h; mientras GN viva eso es seco ⇒ acá cuentan todos
los sin pagar abiertos.
🔑 **16-nov (Bruno, escrito): después del corte la funda se mueve por el PREPARADO, ⛔ por el pago.** Reservado = la regla del
motor (`esReservaTN` con el corte de la tienda, `reservaDePedidos`): abierto, ⛔ devuelto, que todavía ⛔ se preparó —pagado o
no—; lo preparado ya bajó del Físico (lo escribe el motor, `lib/tn/armado.mjs`). **En bolsas** (columna, vista y tarjeta) = pedido
CANCELADO que se había preparado y ⛔ se desarmó: ⛔ está en el Físico pero se puede vender ⇒ **Disponible = Físico + En bolsas −
Reservado** (lo mismo que se manda a TN, y lo que usa la Comparación). Las unidades salen del libro del pedido (`tn_pedido_libro`,
motor sql/086); sin la vista, en bolsas vacío (`sinBolsas`). 🆕 **11-dic (Bruno, maqueta https://claude.ai/artifact/YKagzjHydC5L26Nqws8yPt): «En bolsas» pasa a ser «PEDIDOS CANCELADOS»** (cuadro con «N pedidos ›» que abre la pestaña; columna y vista), con **Por pedido** (Pedido · Cliente · Productos · Empaquetado en —Tienda Nube o Logística, según se escaneó— · Cancelado) y **Por producto** (la lista). Cada pedido: **Desempaquetar** (vuelve al Físico del depósito de «Vuelve a»; de entrada `DEPOSITO_ONLINE`) o **No encontrado** (deja de contarse y ⛔ vuelve: baja el disponible), elegible por producto en la ventana (`PedidosCancelados.tsx`, núcleo `lib/erp/pedidos-cancelados.core.js`). Verbo `resolver-paquete` (permiso `desarmar`: Local y Depósito) ⇒ motor `resolverPaqueteTN` (`lib/tn/paquete.mjs`, tabla `tn_paquete_resuelto` sql/098: quién y cuándo, y el conciliador escribe el `desarme` en la misma transacción). Lo resuelto deja de contarse también en el empuje a TN y en Logística (`enPaqueteTN`). Aviso a **más de 1 día** en la pestaña, en Alertas («Pedido cancelado», `lib/alertas/pedidos-cancelados.core.js`) y en el mail de las 16 h. 🆕 **11-dic, Desempaquetar ESCANEANDO (Bruno, propuesta de Darío; maqueta https://claude.ai/artifact/Sj7xjAfT9iLeKMk3fKALdV)**: la ventana de «Desempaquetar» tiene la caja de escaneo (código de barras o SKU, el `escanear` de Ventas › anular, `lib/erp/desarme.core.js`; ⛔ «+1» a mano) y «Vuelve a» uno por pedido; un producto ajeno ⛔ suma; lo escaneado vuelve y lo que no, pasa a No encontrado preguntando antes («¿Confirmar con N sin escanear?» / «Seguir escaneando»). Obligatorio siempre, en las tres tiendas. «No encontrado» = ventana sin escaneo. 2 iguales y 1 escaneada ⇒ partido: el verbo manda `cantidad` por fila (motor sql/099, clave con `accion`). 🗣️ Palabras con aprobación inicial de Bruno, a confirmar con Darío. 🔴 Bruno 9-dic: lo que está en un paquete ⛔ se cuenta en los conteos. 🔑 **9-dic (Darío/Bruno, ítem 847): el pedido MAYORISTA también APARTA** hasta quedar preparado (antes bajaba el Físico al entrar y el conteo ⛔ cerraba): «En pedidos» suma `apartadoMayoristaDe` del motor (`motor/pedido/apartado.mjs`, por `conApartadoMayorista`); el Físico lo baja el motor al marcarse preparado. «Para desarmar» en Ventas › Sin pagar = abierto, pago anulado y
preparado (después del corte). Los lee `pedidosParaStock` (`api/_erp-stock.js`). El libro se suma POR PG (`conMotor`; sin la conexión, 409 dicho en pantalla) en `api/_erp-stock.js`
(`vista=stock-lista`); núcleo `lib/erp/stock-lista.core.js` (`tests/erp-stock-lista.test.ts`, pantalla en
`tests/erp-stock-pantalla.test.tsx`). Se dibujan de a 300 filas (la lista ⛔ es virtual). «Ajustar» (fila y ficha) lleva
la prenda a «Nuevo ajuste» de Conteos y ajustes (`AjustesStock` › `pedida`); transferir y etiquetas, al monitor (↗).
La ficha sigue leyendo `vista=stock&producto=…` (núcleo `lib/erp/stock.core.js`, `tests/erp-stock.test.ts`). La cuenta
de las columnas elegidas es una sola para todas las listas: `lib/erp/lista-columnas.core.js`.
**Exhibición (BDI, motor sql/135)**: la pared de fundas. Suma al Físico y ⛔ al Disponible (`SIN_VENTA`/`vendeDesde` en
`stock.core.js`); ⛔ va al espejo `inventario`, ⛔ recibe lo que vuelve de una venta y ⛔ sale por la API de afuera. Se mueve con
Mover y recibir cuando está activa (`ACTIVABLE_DE`).
- **Desempaquetar avisa «Exclusivo online → Depósito»** (Zattia, 30-dic): al escanear uno que ⛔ se exhibe con «Vuelve a» en Local. Sólo avisa.
  La marca sale de `leerOnline` en `listaDeStock`; si ⛔ se puede leer, ninguna.

**Chequeo de movimientos** (Stock › Diferencias, sólo Admin; Bruno 10-nov: «ver contenciones nocturnas para chequeo correcto de los
movimientos»): las MISMAS reglas que el motor corre cada noche («Reglas del libro», `motor/invariantes.mjs`, traído con `npm run
traer-motor`), corridas EN VIVO contra la base de la marca (`vista=reglas-libro`, `api/_erp-chequeo-libro.js`, ~4 s). Error (gravedad
«falla» con filas) · Para mirar (aviso) · Sin revisar (falta la tabla) · Bien; las primeras 5 filas de cada una. 🔑 Las reglas son de la
BASE (Zattia trae Stunned). Los títulos del motor pasan por `enPalabras` (`lib/erp/chequeo-libro.core.js`): ⛔ «libro», «GN», «motor» en
pantalla. Tests: `tests/erp-chequeo-libro*.test.ts*`.

**Movimientos** (🎨 19-oct, Diseño 7, sólo lectura; lista de REGISTRO, tablero 3 del v8): cada fila del libro
(`stock_movimiento`) del período (Hoy · Ayer · 7 días · Este mes) — cuándo · tipo · prenda · dónde · cantidad · **queda** ·
documento · quién — con vistas (Todos · Ventas, con las anulaciones · Transferencias · Ajustes · Ingresos · Del libro),
resumen ARRIBA (una transferencia ⛔ entra ni sale), buscador (prenda, SKU, código, documento, quién), columnas por usuario
(`erp-movimientos`) y «Exportar». Clic ⇒ la ficha de la PRENDA (`FichaPrenda`). 🔑 «Queda» = la suma corrida por prenda ×
depósito con el MISMO orden que el historial de la ficha (hora, id) ⇒ los dos dicen el mismo número. 🔴 El libro ⛔ guarda
quién: sale de la venta del ERP (`detalle.caja` = `venta.origen_ref` → `venta.usuario`) o del ajuste (`stock_ajuste.creado_por`); si ⛔, la
celda dice el SISTEMA en gris (⛔ una persona inventada). Más de `TOPE_MOVS` (20.000) ⇒ los más nuevos y se avisa.
Servidor `api/_erp-stock.js` (`vista=movimientos`, por pg con `conMotor`), núcleo `lib/erp/movimientos.core.js`
(`tests/erp-movimientos*.test.ts*`).

🎨 **Transferencias rediseñada con Darío (18-nov, `MoverYRecibir`; molde para las demás pantallas):** «Mover» ⇒ **Transferir / Nueva transferencia**; pestañas SUBRAYADAS (`VistasLista`, vale para las ~28 listas) con «Con faltantes» en rojo y SIN cuadros de resumen; columnas Nº · Fecha · Origen · Destino · Tipo (Reposición · **Devolución** = de Reposición que sale del local · Manual) · Responsable · Estado · Productos · Unidades (lo recibido si llegó) + 🖨 por fila. El detalle es VENTANA (`Modal` pos xl), una columna «Cantidad» con la diferencia sólo si no coincide. **Transferir sólo ofrece lo que hay en el ORIGEN** (`deps` de la lista de stock: escaneo, opciones y tope de cantidad); la búsqueda por nombre es una TABLA (stock origen/destino + «A transferir» + «Todo el stock», como GN) con AUTOCOMPLETADO (3 letras + 500 ms; sólo números ⛔). El código/SKU se resuelve LOCAL con la lista de stock (antes cada escaneo esperaba al servidor y el siguiente se perdía). Recibir: frena al escanear lo que ⛔ vino o ya está completo, franja «Llegó todo» (⛔ ventana: el Enter de la pistola la confirmaría), y con faltantes PREGUNTA mostrando producto por producto. `Notice` pasó a 14 px y los `<select>` tienen flecha propia con aire (kit.css). Tests: `erp-mover-recibir-pantalla`, `erp-celular-tareas`.

🎨 **Ventas rediseñada con Darío (19-nov, mismas reglas que Transferencias):** «Ventas | Por producto» es un **INTERRUPTOR** al lado del título («Por venta | Por producto», `components/ui/Interruptor.tsx`; ⛔ la fila de pestañas) — **sólo en Ventas** por ahora (`comoInterruptor` en `Erp.tsx`). Arriba, **lo vendido es SÓLO de Admin** (`perfil.admin` y ⛔ «Ver como»): `ResumenVentas` = el número grande, contra el mes pasado al MISMO día (Por venta: segunda lectura de la misma lista, `mismoTramoDelMesPasado`) y barras por día (`vendidoPorDia`); al costado «Por cobrar» en ámbar (Por venta) o el margen con su % (Por producto). ⛔ cambia con la pestaña ni con lo buscado. Sin subtítulo ni cartel. Origen = el texto solo (⛔ sigla); «Sin factura» ⛔ rojo (`sinRojo` de `VistasLista`); «+ Venta» índigo y ↻ ícono (`BotonActualizar`). **Por producto:** pestañas **Resumen / Detalle**, ⛔ columna Variantes, puesto + barrita de lo vendido (sólo ordenado por vendido) y el % del margen; el clic en Resumen abre la VENTANA `VentasDelProducto` (por variante con el Disponible de la lista de Productos; «Ver ficha del producto» lleva a `FichaProducto`). **La ficha de la venta es VENTANA** (`FichaCostado ventana`, dos columnas): datos Canal · Vendedor · Ubicación · Factura · Forma de pago (⛔ Canal/Línea repetidos); el pago ⛔ se resta en los productos: se detallan los DESCUENTOS (los del producto ya están en `importe`; los del pago = `base − monto`); ⛔ «Agregar nota» (va en Editar); «Hacer cambio» ⇒ **Cambiar producto**; historial «Venta realizada / Cobro recibido / Cambio realizado». Tests: `erp-ventas-resumen`, `erp-por-producto`, `erp-ventas-pantalla`.

🎨 **Productos rediseñada con Darío (20-nov, mismas reglas):** la **ficha del producto es VENTANA** (`FichaCostado ventana`, dos columnas: Precios + Variantes con Total | Proveedor · Categoría · Marca (+ Liquidación) y UN historial que junta precios, costos y cambios de la ficha). ⛔ precio Local en grande (ninguna lista vale más); arriba a la derecha **Editar** (índigo) y **Eliminar** (rojo de borde; por dentro DESACTIVA ⇒ «Inactivos»; con stock apagado; en un inactivo, «Activar»). Precios: Lista · Areben Gestión · Tienda Nube (rojo sólo si no coincide) + **lápiz por fila** (Local, Online, Mayorista, Costo) que abre la carga EN la fila (`CargarPrecio fijo`); la lista que copia a otra dice «Igual a X» y la cargada a mano ofrece **«Igualar a X»** (era «Volver a seguir»); ⛔ columna Gestión Nube; fuente `gn` = «Copia inicial». **Editar** = tabla (Variante · SKU · Código de barras) con UN «Guardar N cambios» y lo cambiado marcado. Lista de Productos: **5 pestañas** (Todos · Con stock · Sin stock · **Para revisar** con desplegable de qué · Inactivos), ⛔ cuadros de resumen ni subtítulo. Precios: + columna **Costo** (con permiso de costos), ⛔ cuadros; el cartel fijo sólo ANTES del corte (Zattia). **Vincular:** ventana con la variante de TN arriba, resultados en tabla, botón «Vincular». **SKU** (⛔ «código») y «Código de barras» en todas las pantallas (VOCABULARIO §5). Tests: `erp-productos-pantalla`, `erp-vincular-pantalla`, `erp-precios-lista`.

**Transferencias** (🎨 20-oct, Diseño 8, sólo lectura; tablero 3 del v8): cada transferencia con la **barrita de 4 pasos**
(Borrador · Armada · En tránsito · Recibida) — Nº de GN · creada · de → a · origen · quién · estado · prendas (pedidas → enviadas)
· «En el ERP» (lo que anotó el libro) — vistas Abiertas · Con faltantes · Transferidas · Canceladas · Todas (se entra a Abiertas
si hay), período, origen, buscador, columnas por usuario (`erp-transferencias`), «Exportar»; clic ⇒ ficha AL COSTADO con lo
pedido/armado/enviado de cada prenda. Se arman y se mandan en **Reposición** (↗). 🔑 El motor ⛔ guarda la transferencia como
documento (sólo los movimientos hechos, `grupo`) ⇒ sale de `repo_armado` de cada base (supabase-js con la clave de la marca, como
`api/_repo-armado.js`) + las hechas a mano en GN del libro (`origen = 'gn_foto'`). 🔴 «Recibida» ⛔ existe (GN mueve de un golpe,
nadie escanea al llegar): el 4º paso va RAYADO y la pantalla lo dice. «Faltó» = lo pedido que ⛔ salió, sólo si ya salió. Lo
transferido antes de que arrancara el libro (13-oct) dice «antes del libro». Servidor `api/_erp-stock.js` (`vista=transferencias`),
núcleo `lib/erp/transferencias.core.js` (`tests/erp-transferencias*.test.ts*`), barritas en `components/erp/stock/Barritas.tsx`.

**Recepciones** (🎨 20-oct, Diseño 8, sólo lectura; tablero 3 del v8; 🔑 «Llegó» = la `fecha_ingreso` que carga Ingresos,
SALVO que sea posterior a la confirmación —OC-3047 30/10 confirmada el 20/10—: ahí la confirmación, y la otra en la ficha): cada orden de compra que llegó — orden · llegó · de ·
va a · recibidas (la barrita «a de b») · estado — vistas Con diferencia · Este mes · Todas, buscador (orden, proveedor), columnas
por usuario (`erp-recepciones`), «Exportar»; clic ⇒ ficha AL COSTADO con los renglones que NO cerraron primero («Ver los N»).
⛔ alta de producto (nace en Ingresos). 🔑 Lee por la MISMA puerta de Ingresos (`api/_recepciones.js` + `lib/recepciones/cliente.ts`,
que corta el proveedor en el servidor): las órdenes viven en la base del monitor (BDI, las dos marcas), ⛔ en el motor. 🔴 Ingresos
avisa sólo al CONFIRMAR ⇒ ⛔ hay «Esperando» (pedida y sin llegar) ni depósito real («va a» = el supuesto del libro); lo dice la
pantalla. «Con diferencia» = faltantes o sobrantes > 0 (⛔ el neto: medido 20-oct, Zattia 5 por renglón contra 4 por neto). El día
es el de `diaDeIngreso` (⛔ `recibido_en`). Núcleo `lib/erp/recepciones-lista.core.ts` (`tests/erp-recepciones-pantalla.test.tsx`).

**Comparación con TN y ML** (🎨 20-oct, Diseño 8, sólo lectura; tablero 3 del v8): por variante — prenda · talle · «Según el ERP»
(el libro de los depósitos que publica ESA tienda − lo apartado por pedidos sin pagar, ⛔ < 0) · Tienda Nube · Diferencia (+ = muestra
de más: se vende sin tenerlo) · En GN (los mismos depósitos) · «Qué pasa» — vistas No coinciden · Muestra de más · Muestra de menos ·
Sin producto en el ERP · Sin publicar · Todas; buscador, tienda (Zattia/Stunned), columnas por usuario (`erp-comparacion`), «Exportar»;
clic ⇒ la ficha de la prenda. 🔑 La cuenta y las palabras son las de la CONCILIACIÓN del motor (`conciliarStockTN`; `CLASE.stock_tn`),
en vivo y con TODAS las variantes: cruce por SKU y, si no, por código; SKU repetido en TN ⇒ decide la primera. 🔴 `DEPOSITOS_TN`
(BDI depósito minorista · Zattia local · Stunned depósito + local) es COPIA del motor (`lib/tn/stock.mjs`) hasta que A traiga `lib/tn`.
🔴 Mercado Libre ⛔ se compara: el motor ⛔ guarda lo publicado (`ml_publicaciones` de BDI quedó del 24-sep) ⇒ la pantalla lo dice y
manda a Conciliación con cuántas ⛔ cerraron. 🔴 **El número de TN sale del último ENVÍO, ⛔ del catálogo** (2-nov, sql/070): `tn.mjs productos`
lee por `updated_at` y el stock cambia sin moverlo, así que la «foto» quedaba vieja con la hora de hoy y daba falso rojo (23 «no coinciden» con 0
en el envío). Cada envío pisa `tn_variante.stock` con lo leído + lo escrito; el entero anota `stock_leido_en`, que es la hora de la pantalla.
Servidor `api/_erp-stock.js` (`vista=comparacion`, `tn_variante` + `tn_producto` por pg),
núcleo `lib/erp/comparacion.core.js` (`tests/erp-comparacion*.test.ts*`).
**Enviar el stock a Tienda Nube** (28-oct, Bruno: la diferencia es INFORMATIVA, el ERP manda el stock): bloque debajo de los totales
(`components/erp/stock/EnviarStockTN.tsx`), sólo admin. 🔴 Va la tienda ENTERA (BDI, o Zattia/Stunned según la línea), ⛔ un producto;
confirma antes. Avisa el trabajo `stock-tn:<tienda>` de la cola del motor (`api/_erp-empuje-stock.js`, `lib/tn/pedido-stock.mjs`) y
lista los últimos 5 envíos. ⛔ Escribe en TN hasta que `STOCK_TN_MANDA` (Vercel de `areben-erp`) incluya esa tienda: antes dice
«Sin enviar» y qué cambiaría. Si el último envío fue real, el aviso de la confirmación cambia a «de verdad». ⛔ GN ni ML.

**Diferencias con GN** (14-oct, sólo lectura; 🎨 19-oct, Diseño 7: molde de REGISTRO — números arriba (sin explicar · sobreventa · explicadas solas), UNA lista con una vista por clase + «Sobreventa», buscador, y la fila abre `FichaPrenda` AL COSTADO; ⛔ cambió qué se calcula; `tests/erp-diferencias-pantalla.test.tsx`): lo que el libro ⛔ pudo explicar al comparar su día con
el de GN (`stock_diff`), agrupado por clase con qué mirar, y la **sobreventa**: las prendas que el libro
deja en NEGATIVO hoy. Cada fila abre la ficha de Stock. Núcleo en `lib/erp/diferencias.core.js`
(`tests/erp-diferencias.test.ts`). 🔴 La sobreventa ⛔ es una clase del diff: si GN también quedó en
negativo, el día cierra (medido: las 13 de BDI del 14-oct están en −1/−4 en los dos) ⇒ se suma aparte, por
pg con `DATABASE_URL_<MARCA>` (supabase-js ⛔ agrupa); sin esa variable la pantalla lo dice. 🔴 Los nombres
salen del espejo PAGINADOS: una fila por talle y depósito pasa las 1000 de Supabase y cortaba callado.

**Conciliación** (18-oct, sólo lectura, paso 7; 🎨 19-oct, Diseño 7: molde de REGISTRO — cuánto coincide en tarjetas arriba, UNA lista de lo que ⛔ coincide con una vista por clase (con su número y qué mirar), la tienda sale de la marca del ERP (Zattia trae el selector Zattia/Stunned), la prenda abre `FichaPrenda` AL COSTADO y el pedido, Tienda Nube ↗; ⛔ cambió qué se calcula): el ERP contra Tienda Nube, GN y Mercado Libre, por tienda (Zattia,
Stunned, BDI) y por día: cuánto coincide y lo que ⛔, agrupado por clase con qué mirar. Tres tipos: el **stock de TN**
(leído EN VIVO a las 13:40) contra el libro MENOS lo reservado y contra GN; los **pedidos** de 7 días contra la venta
del ERP y la de GN. Lo de GN por depósito sigue en Diferencias (acá sólo su cuenta, por `porLinea`); ML dice «sin
conexión» hasta su app. Lo escribe el MOTOR (`lib/conciliacion.mjs`, `bin/tn.mjs conciliar`, sql/024: sólo lo que ⛔
cierra, con los días seguidos); núcleo de la pantalla en `lib/erp/conciliacion.core.js` (`tests/erp-conciliacion.test.ts`).
🔴 Una clase nueva del motor se nombra en `CLASE`; si ⛔, la pantalla la avisa como desconocida (⛔ la esconde).

**Ajustes** (19-oct, paso 7; ESCRIBE en el libro): el ajuste de stock con motivo — Conteo (lo contado) · Fallado ·
Influencer / canje · Regalo / sorteo / donación (sacan) · Otro (con porqué). Se arma `para_aprobar` con lo que decía el
libro (`antes`) y al aprobarlo el motor (`motor/stock/ajuste.mjs`, sql/026, por pg en UNA transacción) escribe un
movimiento `ajuste` por renglón; descartar ⛔ mueve nada; ⛔ se edita. **«Eliminar» (Bruno 18-nov, sólo Admin, sql/091)**: el APLICADO
vuelve atrás —el libro guarda el movimiento contrario, el ajuste queda «Eliminado» en la lista, ⛔ nace otro—; sólo los hechos a mano
o por Conteo de depósito, después del corte, y si el stock de hoy ⛔ queda negativo (`porQueNoSeElimina` del motor). Handler
`api/_erp-ajustes.js`, núcleo `lib/erp/ajuste.core.js` (`tests/erp-ajuste*.test.ts*`).
🔴 **Salida que deja el depósito en NEGATIVO (11-nov):** el motor la rechaza (`QUEDA_NEGATIVO`) ⇒ la pantalla la frena ANTES: «Queda» en rojo y el porqué al lado del botón —también en el celular, donde el pie fijo dejaba «Guardar» gris sin explicar—, y manda a Conteo de depósito / de fundas (⛔ al motivo «Conteo», que ⛔ está en el menú). Los motivos que llegan de otros flujos (`uso_interno`, `consumible`…) se muestran con nombre.
🔴 EN SOMBRA: mueve SÓLO el libro, ⛔ GN ni TN (el diff lo explica como `ajuste_erp`). La lista «A contar» es
`libro_aparte` de la Conciliación (TN y ML) + `venta.detalle.contar` (Caja con PIN). 🔴 Un ajuste APROBADO antes de que
se calculara la conciliación ⛔ cierra la fila: si sigue sin coincidir, vuelve a la lista. 🔴 Un conteo del módulo de
Depósito (`conteos_deposito`) también entra solo al libro (`ajuste_conteo`) ⇒ el motor AVISA si la prenda tiene uno de
los últimos 3 días (contarla dos veces la descuenta dos veces).
🎨 **19-oct (Diseño, Bruno): la pestaña pasa a «Conteos y ajustes» (`/erp/stock/ajustes`, misma dirección).** ⛔ se
cuenta en el ERP (el libro se igualó a GN el 19-oct y el Conteo del monitor entra solo) ⇒ la pantalla ⛔ muestra «A contar»
ni ofrece «Conteo» a mano (lo de arriba sigue en el servidor y el núcleo, sin pantalla). Quedan: «Nuevo ajuste» (Fallado ·
Canje · Regalo · Otro) que GUARDA = `crearAjuste` + `aprobarAjuste` (aprobación apagada; si el 2º falla queda en «Sin
confirmar») y la lista de ajustes (`ListaTrabajo`) con la ficha al costado (antes → cambio → después por prenda).

**Ventas** (19-oct, el PILOTO del diseño aprobado — `~/Documents/erp-monitor/diseno.md` §3–§5 y §8; lo construye la sesión
Diseño): UNA lista con todo lo que es venta del motor (Caja, Tienda Nube, mayoristas, cambios) + los pedidos de TN SIN PAGAR
(los abiertos hoy, de cualquier fecha), con vistas que dicen cuántas hay (A preparar · Listas · Sin pagar · Con saldo · Sin
factura · Anuladas), el resumen del filtro ARRIBA, buscador (número, pedido de TN, cliente, nota), columnas a elección
**guardadas por usuario** (`lib/erp/lista-prefs.ts`, localStorage por usuario) y la ficha AL COSTADO con su historial.
Pantalla `components/erp/ventas/` · núcleo puro `lib/erp/ventas-lista.core.js` (`tests/erp-ventas-lista.test.ts`, también
el servidor) · servidor `api/_erp-ventas.js` (`vista=ventas-lista`, `vista=venta-extra`, `accion=editar-venta|nota-venta|cobrar-venta`)
· pantalla en `tests/erp-ventas-pantalla.test.tsx`. Las piezas nuevas son del kit (`components/ui/ListaTrabajo`,
`PanelColumnas`, `FichaCostado` con `Historial`, `DatoFicha`, `BarraSeleccion` y `AccionSeleccion`, y `PiezasLista`: `TileResumen`,
`VistasLista`, `BuscadorLista`, `InterruptorDensidad`, `ChipEstado`, `cuandoCorto`): Stock, Clientes y Productos salen con el
mismo molde. ⛔ se copian en la pantalla nueva (Ajustes y Stock ya las usan).
- 🔑 Lo que el motor ⛔ tiene se LEE de donde está y se dice: el **cliente** (0 de ~950 ventas traen `cliente_id`, medido 18-oct)
  sale del espejo de GN (`ventas.client_name`, por la venta de GN o por `tn_order`) con «de GN»; un pedido online sin nombre
  todavía ⛔ es «consumidor final» (el espejo llega al otro día). El **estado** del pedido, de `tn_orden.estado` (§14.1); el
  de un mayorista, el `sale_state` de GN. La **factura**, la del ERP (`venta_factura` → `facturas`) o la de GN (`ventas_factura_gn`).
- 🔑 Editar · notas · cobrar una venta van por el contrato §16 del motor (`motor/venta/ficha.mjs`, `motor/cuenta/cuenta.mjs`)
  por pg. 🔴 Si la COPIA del motor del monitor ⛔ trae la función, la ventana se dibuja y dice «espera al motor» (`queSabeElMotor`):
  ⛔ un camino inventado. Lo económico (prendas, precios, pagos) ⛔ se edita: lleva a Hacer cambio / Registrar cobro / Anular.
- 🔑 El cobro va IMPUTADO a esa venta (`registrarPagoACuenta`, `imputar`, nunca más que su saldo); lo que sobra va a la venta
  más vieja que deba (lo hace el motor). Clave por ventana abierta (`erp-cobro:<uuid>`): reintentar ⛔ duplica.
- 🔑 **Para cancelar** (Bruno, 3-nov): a los `DIAS_PARA_CANCELAR` (15, `motor/venta/pago-tn.mjs`) el pedido sin pagar entra en la vista «Para cancelar», con la marca en la fila y el aviso en la ficha. Se cancela a mano en Tienda Nube (el ERP ⛔ escribe ahí) y sigue reteniendo hasta entonces. Quién cancela: sin definir.
- 🔑 **Los pedidos sin pagar viven ACÁ** (Bruno, 17-oct: «Ventas abarca todo lo que es venta… se separan con FILTROS»; la
  pestaña se fue el 19-oct): la fila dice el medio que eligió en el origen y, desde `PEDIDO_VIEJO_DIAS` (3), cuántos días lleva
  colgado al lado del estado; el $ y el «⋯» llevan a **Cobranzas** del monitor (↗, ahí se cobra transferencia o efectivo) y a
  Tienda Nube (cancelarlo); la ficha muestra cuándo entró, el medio y las prendas que retiene. El buscador lee también las
  prendas. Al pie, cuándo se leyó Tienda Nube (`tnLeidaEn`, cada 2 h).
- 🎨 **Por producto (Diseño 8, 20-oct; pestaña `/erp/ventas/por-producto`, ⛔ «por prenda»)**: **Agrupado por producto**
  (unidades NETAS, ventas, vendido, precio promedio y, sólo con permiso `costos`, el margen) y **Cada renglón** (como GN).
  🔑 Sale del ESPEJO DE GN (`ventas` + `venta_detalles`, por pg con `conMotor`), como Inicio: el motor tiene sólo una parte
  (20-oct: Zattia local 181 ventas en el motor contra 604 en GN; BDI local 3 contra 317). El margen usa `costo_vigente`
  (el de HOY; sin costo ⇒ «sin costo», ⛔ 0) y el servidor ⛔ lo manda sin `costos`. GN guarda el DÍA sin hora ⇒ `diaCorto`
  (⛔ `cuandoCorto`: diría 00:00). Período ≤ 93 días. Clic ⇒ `FichaProducto` (sin la fila de Productos: sin la grilla de
  stock). Medido 20-oct (1–20): BDI 3.840 renglones, 2,4 s, 1,1 MB · Zattia 1.468, 1,5 s; oráculo `oraculos/por-producto-
  servidor-lectura.mjs` (Σ y unidades = la base). Núcleo `lib/erp/ventas-producto.core.js`; test `tests/erp-por-producto.test.tsx`.
- 🎨 **Anular y desarmar (Diseño 8, 20-oct; contrato-venta.md §17, 37a)**: la ventana de anular dice ADÓNDE va la
  prenda (`vueltaSiAnula` = `vueltaDe` del motor con `tn_orden.estado`: al instante · «A desarmar» si estaba empaquetada ·
  «A recibir» si ya salió) y, si entró plata, hace ELEGIR: **devolver la plata** (por el medio con que pagó) o **dejar
  saldo a favor** (a precio de LISTA; sin clienta en la venta pide documento y nombre). 🔴 Siempre manda `devolucion`
  (`leerAnular` la exige). PIN apagado (`DEVOLUCION_CON_PIN`) ⇒ ⛔ manda `autoriza`. Una anulada pendiente tiene estado
  «A desarmar»/«A recibir», su vista en la lista (entran SIEMPRE, de cualquier mes: `venta_vuelta_pendiente`) y en la
  ficha el **escaneo**: código de barras (`inventario.barcode`) o SKU, sin guiones; «+1» a mano; con TODAS contadas,
  «Confirmar que volvieron» ⇒ `confirmarVuelta` (acción `confirmar-vuelta`, permiso `desarmar`: Local y Depósito).
  Núcleo `lib/erp/desarme.core.js`; tests `tests/erp-ventas-anular.test.tsx`. 🔴 `venta_devolucion` y `venta_vuelta` son
  INMUTABLES ⇒ ⛔ ejercer en prod sin OK de Bruno y sólo en una venta de PRUEBA.
- 🆕 **«CANCELAR» CON MOTIVO (Bruno 14-dic; maqueta https://claude.ai/artifact/BVAmCzCa7AE2EY3yaqmrjv) reemplaza a «Anular…»** (el estado sigue «Anulada»). Botón rojo de borde y separado en la ficha; se apaga si el pedido ya salió. Ventana `CancelarVenta.tsx`, núcleo `lib/erp/cancelar.core.js`, servidor `api/_erp-cancelar.js` (acción `cancelar`, permiso `anular`: Local, Administración y Admin). Motivo obligatorio: Sin stock · Arrepentimiento · No se retiró · Pedido duplicado · Otro (con el porqué). **«Sin stock»** = marcar ≥ 1 producto (con uno, viene marcado): después de la anulación de siempre (`anularVentaPropia`) va el **ajuste −** en la ubicación de la venta (`ref cancelar-sin-stock:<venta>`) y la **Alerta de stock** (`api/_erp-alerta-sin-stock.js`, la MISMA de «Cambiar producto»). Empaquetado + «Sin stock» ⇒ «Empaquetado: desempaquetar primero.» (el desarme ⛔ sabría que ése no vuelve). 🔴 **Tienda Nube ⛔ se toca** (Bruno 14-dic: «me da miedo que por haber cancelado piensen que esta devuelto»; la API cancela pero ⛔ devuelve Pago Nube): una venta de TN con «Devolver la plata» queda **«Pendiente de devolución»** (motor sql/104 `venta_devolucion_pendiente`; sin la tabla ⇒ 409) hasta que Administración cancela y devuelve en TN y toca **«Registrar devolución»** (permiso `registrar-devolucion`: Local y Administración, Bruno 14-dic). 🆕 Bruno 14-dic: al quedar pendiente nace una **tarea en la Agenda de Administración** («Devolver la plata: Tienda Nube #N · $X», arrastra hasta hacerse; `lib/erp/tarea-devolucion.core.js`, `api/_erp-tarea-devolucion.js`) y «Registrar devolución» la apaga. 🆕 En la ficha, la anulada pendiente muestra el bloque **«Falta devolver la plata»** con los pasos (cancelar el pedido en Tienda Nube con el link · devolver · registrar) y el botón «Registrar devolución» adentro; sin permiso dice «Lo hace Administración.» (Bruno 14-dic: «que se vea el accionable»). Cuando TN avisa la cancelación, la venta ya está anulada (`YA_ANULADA`). Tests `tests/erp-cancelar.test.ts`, `tests/erp-ventas-anular.test.tsx`.
- 🆕 **«CAMBIAR PRODUCTO» DE UNA ONLINE QUE LA CLIENTA YA TIENE = cambio en el local (Bruno 17-dic, Tablero 2557, parte 1 de 8).** Entregada o retirada ⇒ el botón (ficha, ⋯ de la lista y Editar) abre **Cambio** con esa venta, igual que una de la Caja; antes tenía candado («El pedido ya salió.»). La regla vive en `cambiaEnElLocal` (`lib/erp/ventas-lista.core.js`). Siguen con candado: **Despachada** (en camino), **empaquetada** y la de **prueba** (copia del sistema anterior: la Caja ⛔ la ofrece). 🔑 El pedido de Tienda Nube ⛔ se toca. Cuando exista «Con envío», el botón va a preguntar «En el local» / «Con envío». Test: `tests/erp-ventas-pantalla.test.tsx`.
- 🆕 **LOS DESCUENTOS DE UNA VENTA DE LA CAJA SE CORRIGEN EN «EDITAR» (Bruno 21-dic, etapa 3; motor sql/129).** Lo que la Caja deja poner al cobrar: el descuento de cada producto (% o $, **reemplaza a la promo** de ese producto), cada promo y la de compra (tilde), el descuento a la venta (% o $) y el % de la forma de pago (se deja o se saca). 🔑 **Una sola cuenta** para la pantalla y el servidor: `lib/erp/descuento-venta.core.js`, con lo que guardó la Caja (`caja_venta`) y el **% que se aplicó al cobrar** (⛔ el de las reglas de hoy; de las reglas sólo sale el redondeo). El navegador manda lo ELEGIDO, ⛔ montos (`api/_erp-descuento.js`). Los pagos ⛔ se tocan: la diferencia queda en «Cobros». **Corregir el precio** de una venta de la Caja también rehace el % de la forma de pago (`pagosConPrecios`). Sólo ventas de la Caja: las otras dicen por qué. Permiso: el de corregir el precio. Tests: `erp-descuento-venta`, `erp-descuento`.
- 🆕 **LA FALLA DE UNA CLIENTA, CON ENVÍO (Bruno 18–20-dic, Tablero 2557 parte 6a). 🔓 Abierta al equipo desde el 21-dic** (Bruno: «lo puedan ver todos asi lo vamos probando»; `veFallaEnvio` + `FALLA_ENVIO_ABIERTA = true`, `lib/erp/falla-envio.core.js`; el mismo chequeo en la pantalla y en el servidor). BDI y Zattia, venta de Tienda Nube entregada, hasta 6 meses. «Registrar falla» pregunta **En el local** (abre la Caja) / **Con envío**. Pasos: Registrada → (Sin foto → «Cargar foto») → «Revisar falla» (Administración, permiso `revisar-falla`: aceptar con «se puede usar» o rechazar con motivo) → «Enviar propuesta» (se copia el mensaje y se marca enviada) → «Cargar respuesta». «Cancelar falla» mientras está abierta. La oferta sale SOLA al aceptar (`ofertaDe` del motor) y queda guardada; los números, plegados y sólo para Administración. 🔴 **Los porcentajes por marca (`REGLA_FALLA`) son PROPUESTA**: se definen con las primeras fallas. ⛔ mueve stock ni plata: el cupón lo crea Resorty al «Cargar respuesta › Cupón» (6d, 21-dic: `api/falla/cupon` de Resorty con `RESORTY_FALLA_TOKEN`; un uso, un año, sin envío; si falla se reintenta, ⛔ código a mano) y enviar otro / devolver van por afuera (6b/6c). Fotos al Blob con prefijo `fallas`. Servidor `api/_erp-falla-envio.js`, ventanas `components/erp/ventas/FallaEnvio.tsx`, escritura `motor/venta/falla-envio.mjs` (sql/122).
- 🆕 **CAMBIO CON ENVÍO, LA PRECARGA (Bruno 17-dic, Tablero 2557, parte 2 de 8; maqueta v13 aprobada https://claude.ai/artifact/7BLuLgd9Lkh7cNizx6yrnC).** 🔓 **ABIERTO AL EQUIPO el 18-dic (Bruno: «si que esperen»): llega hasta la etiqueta y ESPERA en «Enviar a preparar» hasta que Logística lo reciba.** Hasta ese día lo veía sólo Bruno (`veCambioEnvio`, el mismo chequeo en la pantalla y en el servidor); al resto «Cambiar producto» le sigue abriendo la Caja. BDI, online entregada o retirada ⇒ el botón pregunta **En el local / Con envío**. La ventana (`CambioEnvio.tsx`): Productos · Motivo · Retorno (sólo «No vuelve») · Envío (opcional) · Diferencia a precio de lista. Servidor `api/_erp-cambio-envio.js`, reglas `lib/erp/cambio-envio.core.js`, escritura `motor/venta/cambio-envio.mjs` (sql/106).
  - **Separar ⛔ mueve el libro:** la unidad se APARTA como la del mayorista (`apartadoFueraDeTN`): baja el Disponible acá, en Tienda Nube (puntual, avisado al guardar) y en el catálogo. ⛔ Mercado Libre: ahí nunca se restan reservas. Cancelar, o anular la venta, la suelta.
  - **El mismo producto ⛔ se cambia dos veces:** lo frena el motor en los dos sentidos (`CAMBIO_EN_CURSO` en la Caja; `DEVUELVE_DE_MAS` acá).
  - **Plazo 30 días desde la entrega** = `shipped_at` de Tienda Nube con el pedido ENTREGADO; si falta, el Correo; si tampoco, 30 + 10 desde que salió. El servidor lo vuelve a controlar al guardar.
  - 🆕 **LA PLATA (parte 3, Bruno 17-dic; motor sql/107, `venta/cambio-envio-plata.mjs`).** Vive en el CAMBIO (`cambio_envio_pago`), ⛔ en la venta original, hasta que se cierre (parte 4). Handler `api/_erp-cambio-envio-plata.js`, ventanas `CambioEnvioPlata.tsx` (reusan las piezas de `DiferenciaVenta.tsx`). Transferencia = UN pago (envío + diferencia −10%); Mercado Pago = sólo la diferencia, a lista. 🔑 **El enlace de Mercado Pago ⛔ aparece en «Pagos recibidos»** ⇒ siempre con «Comprobante verificado».
    - El envío pagado sólo sube; la forma se corrige hasta el primer cobro. Cancelar el cambio (o la venta) con plata adentro ⇒ «Pendiente de devolución» por TODO. 🔴 Sin la sql/107 las pantallas andan y cobrar dice «Todavía no disponible».
    - 🔴 **El cron compara cambios y diferencias JUNTOS** (`conectarDiferencias`): por separado, dos del mismo monto se llevarían el mismo pago cada uno «sin duda». La ventana de 15 min corre desde que se dijo cuánto se paga (envío o forma), ⛔ desde que se cargó.
    - En Facturación entra con la clave `cambio:<id>`, sólo como tope; en Cobros, origen `cambio` con la venta original.
    - 🔒 La tarea de Administración se abre recién con `CAMBIO_ENVIO_ABIERTO` (`lib/erp/cambio-envio.core.js`): mientras lo ve sólo Bruno mandaría a una ficha que Administración ⛔ ve. **Prendida el 18-dic, antes que la salida a Logística, con el sí de Bruno.**
    - ⚡ Cada guardado devuelve el cambio y la ficha se queda con eso, ⛔ espera a releer la venta (tardaba >8 s y seguía ofreciendo «Cambiar producto»).
  - 🆕 **ETIQUETA, «ENVIAR A PREPARAR» Y CIERRE (parte 4, Bruno 18-dic; motor sql/108, `venta/cambio-envio-cierre.mjs`).** Orden: cobro → etiqueta (transporte + código, se corrige hasta enviar) → enviar. Enviado ⛔ vuelve atrás: ni cancelar el cambio, ni anular la venta, ni tocar el envío. «Preparado» y «En camino» los dice SÓLO Logística.
    - 🔒 **La salida a Logística se prende POR MARCA**: `MARCAS_EN_LOGISTICA` (`motor/venta/cambio-envio.core.mjs`), una sola lista para el motor y la pantalla; Stunned desde el 22-dic, BDI y Zattia desde el 31-dic. En una marca que ⛔ está: «Enviar a preparar» con candado («Todavía no disponible.») y `/internal-orders` ⛔ muestra cambios. Se prende cuando Logística los reciba y con el sí de Bruno.
    - Cuando sale, el motor hace la **venta del cambio** (`origen` postventa, `origen_ref` `cambio-envio:<id>`): baja el Físico (el Disponible ⛔ cambia: ya estaba apartada) y la plata pasa con la fecha en que ENTRÓ. Lo que no vuelve ⇒ ajuste `no_volvio` al costo (gasto de post-venta); ⛔ el monto en pantalla: es el costo.
    - La plata a favor ⛔ frena nada: el que ya salió sigue en «Cambios» como «A devolver» hasta que se resuelve.
    - La dirección del que retiró en el local va **por campos** (`leerDestino`).
    - Sin la sql/108 todo anda como antes y la etiqueta dice «Todavía no disponible.».
  - 🆕 **ZATTIA, STUNNED Y LO QUE VUELVE (parte 5, Bruno 18-dic; motor sql/121, `recibirCambio` / `noVolvioCambio` / `agregarAlCambio`).** 🔒 Sigue sólo para Bruno.
    - 🔑 **`marca` en la API es la BASE (bdi | zattia); la marca de verdad la dice la venta** (`stunned` vive en la de Zattia, con SU tienda: catálogo, orden y aviso de stock). PIN, pagos y mails usan la base; la pantalla recibe además `linea`.
    - Retorno: BDI las tres, con «No vuelve» marcada; Zattia y Stunned «No vuelve» sólo si el envío sale más caro que el producto. La inversa, sólo Andreani (`frenoRetorno`, del motor).
    - **La inversa sigue EN CURSO hasta «Recibir»**, pero la venta, el Físico y la plata van cuando SALE (`salio_en`). **«Vuelve primero»**: dos etiquetas, y ⛔ «Enviar a preparar» sin recibir. Recibido ⇒ «Cancelar cambio» con candado.
    - Recibir: a dónde llegó y «Para vender» / «Con falla» (⇒ ajuste). Permiso `desarmar` (Local y Depósito). «No volvió»: sólo Administración (`registrar-devolucion`). A los 20 días, alerta «Cambio a recibir».
    - **Saldo a favor y gift card cubren la DIFERENCIA a lista, ⛔ el envío; el −10% va sobre lo que falta.** Si cubren todo, `monto` 0 y sin pago. Gift card sólo Zattia. Mercado Pago se ve y ⛔ se elige (`conMercadoPago`). Desestimar: con PIN.
    - Número de **precarga** (lo da el correo al cotizar): opcional, se busca en la lista, ⛔ viaja a Logística y ⛔ es el de seguimiento. El **PDF** de la etiqueta va del navegador al Blob (`etiquetas/`).
    - Agregar productos hasta «Enviar a preparar»; se sacan mientras ⛔ se hayan cobrado.
    - Un cambio enviado a preparar que falta en el Local sale en Reposición con su número (`docs/secciones/reposicion.md`).
  - ⏱️ **LA DEMORA DE LA VENTANA (📏 18-dic).** Abrir tardaba 5 a 8 s en BDI y 3 a 5 s en Zattia, y crecía con la antigüedad del pedido. Dos tramos: (1) el pedido se buscaba en Tienda Nube por NÚMERO, página por página (`tiendanube-audit?orden=`); ahora por su id, al motor (`tn-pedido-editar`, `accion: 'envio'`, ⛔ trae datos de la clienta); (2) ~30 consultas cortas en fila contra la base; ahora venta, catálogo, stock y fechas van A LA VEZ (`leerTodo`). Guardar ⛔ lee el disponible del catálogo: si queda o no lo decide el motor.
  - ⛔ Falta: «Falla» (6), «Pasar a devolución» (7). Tests: `tests/erp-cambio-envio*.test.ts*`, `tests/reposicion-cambio-envio.test.ts`.
  - 🆕 **RETIRA EN EL LOCAL (Bruno 22-dic; motor sql/132, camino `retira`).** «Cambiar producto» → «Retira en el local» → «Solicitar producto»: es una SOLICITUD, la venta ⛔ cambia hasta la Caja. Zattia y Stunned; BDI ⛔ (`MARCAS_RETIRO`). 🔓 Abierto al equipo el 23-dic (`RETIRO_ABIERTO`, `lib/erp/cambio-envio.core.js`; en `false` lo pide sólo Bruno), en la pantalla y en el servidor.
    - ⛔ Tiene transporte, etiqueta ni plata (la diferencia la cobra la Caja): el motor rechaza esas acciones con `SE_RETIRA`. El CB tiene número desde que se pide.
    - Caminos: Reposición la lleva → «En el local», 7 días → la Caja la abre con su CB y la CIERRA (`cambiar` con `cambioId` ⇒ `cambio_retiro_id`, en la misma transacción). Lo que devuelve tiene que ser EXACTAMENTE lo pedido; lo que se lleva puede ser otra cosa.
    - Vencida ⛔ se cancela sola: «No lo retiró» en la lista de Ventas, en la ficha y en Posventa › Para revisar. La cancela una persona (permiso `cambiar`); hasta entonces se puede retirar.
    - Sin su CB, la Caja ⛔ cambia ese producto (`CAMBIO_EN_CURSO`, dice cuál es). Tests: `tests/cambio-retiro.test.ts` y, en el motor, `test/cambio-retiro-pg.mjs`.
- 🆕 **COBRAR O DEVOLVER LA DIFERENCIA DE «CAMBIAR PRODUCTO» (Bruno 14/16-dic, Tablero 2556; maqueta v11 aprobada https://claude.ai/artifact/GnSR6WsB4oi6w1i2bJzmUS).** Piezas: cuenta y escritura en el motor (`motor/venta/diferencia.mjs` + `.core.mjs`, sql/105; 🔴 sin la tabla, todo queda como antes), servidor `api/_erp-diferencia.js` (vistas `diferencia-pagos` / `diferencia-posibles`, acciones `diferencia-*`), núcleo `lib/erp/diferencia.core.js`, pantalla `components/erp/ventas/DiferenciaVenta.tsx` (adentro de `FichaVenta`).
  - **El cambio se registra primero y la diferencia queda pendiente.** Con envío, el pedido listo dice «Espera el cobro» y Logística lo ve pendiente (`amount-due` suma la diferencia); si retira, «Se cobra al retirar». 🔑 `estadoVisto` es lo que se MUESTRA: `estadoKey` ⛔ cambia (las acciones y las pestañas miran ése).
  - **La cuenta:** lista contra lista, menos la bonificación, menos el descuento de la forma de pago (Transferencia −10%; si retira, Efectivo −15%). Cambiar la forma recalcula.
  - **Transferencia:** se elige el pago recibido, o «Comprobante verificado» (encargada + PIN + mail, como la Caja). 🔴 **Un pago es de UNA venta de CUALQUIER marca**: `api/_pagos-diferencias.js` junta lo tomado en las dos bases y, si una ⛔ contesta, ⛔ se ofrece ninguno. El navegador manda sólo el id: monto, hora y origen se releen. 🔴 ⛔ se muestra el nombre del que pagó.
  - **Se conecta solo** (cron `_caja-atar`, firma `caja-atar`) el del mismo monto hasta 15 min DESPUÉS del cambio y sólo si ⛔ hay duda (un pago, una venta, ninguna venta de la Caja esperando ese monto). Todo lo demás es «Pago posible»; el que entró antes lo dice («Antes del cambio») y ⛔ se conecta solo nunca.
  - 🔴 **«Sin stock» deja el producto en 0, ⛔ «−1 siempre» (16-dic, pedido 7773 de Zattia; regla de Bruno).** La baja quien la baje: si está en el libro, ajuste −1; si la escaneó ESTE pedido, vuelve (+1) y ajuste −1; si el local ya vendió la última, el libro está en 0 ⇒ sin ajuste. Vive en el motor (`stock/sin-stock.mjs`) y la usan Cambiar producto, el motivo y Cancelar. Antes de tocar Tienda Nube se hace un ENSAYO en seco: si la venta ⛔ se puede corregir, TN ⛔ se toca.
  - 🆕 **Pedido SIN PAGAR (reporte de Bruno #c4203369, 20-dic):** «Cambiar producto» también ofrece «Bonificar la diferencia» cuando el cambio sube (`puedeBonificar`). Se resta de la base nueva ANTES del % del medio de pago (`cuentasCambio`, rama sin pagar) ⇒ «Toda» deja el total como estaba, y Tienda Nube cobra el total ya bonificado (el servidor manda `total: c.ahora`).
  - **Bonificar después pide el PIN de la encargada**; motivo y forma de pago ⛔. Pasar el motivo a «Sin stock» hace el ajuste y la Alerta; sacarlo, deshace el ajuste. Cobrada ⇒ candado.
  - **A favor:** plata (lo que pagó de más, con el descuento de la compra ⇒ «Pendiente de devolución» + tarea de Administración, que la registra por Transferencia o Pago Nube; con tarjeta, por donde pagó) o saldo a precio de LISTA. Devuelta ⇒ la venta es «Cobrada», ⛔ «Devuelta». ⛔ frena el envío.
  - **Contabilidad:** el cobro es un `venta_pago` más (la devolución, negativo). 🔴 Por eso se lo excluye por id donde se cruza por venta y total (Caja, `esperarTransferencia`, `_caja-atar`); en efectivo entra al cierre del día en que se cobró (`diferenciasEnEfectivo`).
  - **La lista:** en Pendientes están también las de otro mes (`fueraDelPeriodo`: ⛔ suman a lo vendido). ¿? Bonificar con el pedido ya empaquetado: Tienda Nube ⛔ deja editarlo ⇒ manda el ERP y el total de TN queda distinto (falta que Bruno lo confirme).
- 🆕 **Devolución › «NO LA RECIBIÓ» (Bruno 31-dic, #7866):** el pedido salió, ⛔ llegó y la clienta ya ⛔ lo quiere. En la ventana de «Devolución», con el pedido
  `despachado` y sin entrega, se elige «Ya la recibió» / «No la recibió» (`sinRecibir` de `api/_erp-devolucion.js`). Vuelve ENTERO el mismo paquete: nace `vuelve` con el
  código y el transporte de IDA, ⛔ propuesta, etiqueta ni plazo, y cuando se recibe se devuelve el **TOTAL con el envío** (`numeros.pagado`, ⛔ más de lo cobrado).
  La marca vive en `detalle.no_recibida` (⛔ migración). 🔴 `etiqueta_en` ahí es cuándo se CARGÓ (la 127 lo exige en `vuelve`) y ⛔ se cancela a los 20 días.
  ⛔ Se ofrece: sin código ni transporte conocido, con algo ya cambiado o devuelto, o con un cambio o redespacho en curso. Tests: `tests/erp-devolucion.test.ts`.
- Anular (con motivo, sólo admin) y la NC de una anulada facturada siguen como antes, desde la ficha (`anularVenta` del
  motor por pg; 🔴 sin `DATABASE_URL_<MARCA>` en Vercel contesta 409). 🔑 «Prueba» = corre en paralelo con GN y ⛔ movió el libro.

Y **Facturación** (F5 del plan): el tope del mes, lo ya facturado y las ventas sin
factura, que se facturan con ARCA (ex AFIP) por web service. Reemplaza la facturación masiva de GN
y el «Pendiente de facturar» del dashboard de Darío.
🎨 **Con el molde (19-oct, Diseño 7)**: arriba el tope (tarjeta oscura), lo facturado con su % del tope (GN · ERP), lo
pendiente (las dos marcas) y cuántas sin factura tiene la marca del menú; abajo UNA lista con tres vistas —Sin factura
(Nº y clienta de GN, último cobro, a qué cuenta entró, «A facturar»; clic o tilde ⇒ barra con «Facturar»; la barra DICE
por qué ⛔ se puede: pasa lo pendiente, más de `porPedido`, facturación apagada) · Facturas (las de GN del mes, por el día
de la venta, + las del ERP con CAE; «⋯» = PDF y NC) · Notas de crédito (sólo las del ERP)—, de a 300 («Mostrar N más»).
Núcleo `lib/erp/facturacion-lista.core.js`; el Nº, la clienta y las facturas de GN los suma el GET del mes
(`vistaDeFacturacion`, sólo lectura: ⛔ entra en `facturarVentas`). Test `tests/erp-facturacion-pantalla.test.tsx`.

- 🔑 **`erp › Ventas › Cobros` · vista «Contraentrega»** (🎨 20-oct, Diseño 9; motor `9bdf6a1`, contrato §20): las ventas que el
  cadete cobra al entregar y todavía ⛔ se cerraron (`contraentregasAbiertas`, por línea, en el GET de Cobros como `contraentregas`).
  ⛔ son cobros: filas de clase `entrega` SÓLO en su vista, fuera de «Todos» y del cobrado; tarjeta «Contraentrega» con cuántas y
  desde cuándo; ⛔ dependen del período. El cierre (al marcar entregado en Envíos, ⛔ conectado todavía: lo hace A) sí es un cobro y
  llega por `cobrosDe` el día que se cerró. En «Cargar venta» la cuenta se ve «Contraentrega (lo cobra el cadete)».
- 🔑 **`erp › Ventas › Cobros` · vista «Cheques»** (Bruno 10-nov; motor sql/079, `cuenta/cheque.mjs`): la CARTERA de cheques recibidos, SÓLO
  ADMIN (vista y acciones `configurar`; «Cobrar» con `cheque` también, chequeado en `api/_erp.js`). 🔑 Recibir = «Cobrar» con la cuenta «Cheque»
  (`useChequeDelCobro` en los TRES «Cobrar»): baja la deuda AL RECIBIRLO y queda en cartera SIN cuenta real. Depositar (desde la fecha de pago,
  a la cuenta que se ELIGE) · Marcar acreditado · Marcar rechazado (la deuda VUELVE: anula su pago a cuenta). ⛔ endoso («más adelante»).
  🔴 La cuenta «Cheque» ⛔ paga una venta (el motor la rechaza; «Cargar venta» ⛔ la ofrece). `api/_erp-cheques.js`, `lib/erp/cheque.core.js`,
  `components/erp/ventas/ChequesErp.tsx`, `tests/erp-cheques.test.ts`.
- 🔑 **`erp › Ventas › Cobros` · vista «Entrega sin cobrar»** (🎨 26-oct, Resto): las entregas de Logística cuyo ÚLTIMO intento en `entrega_cobro` quedó `pendiente`
  (falta la cuenta de ese medio, una variante…). Sale del GET de Cobros como `entregasPendientes` (`entregasSinCobro` en `api/_erp-cobros.js`, SQL sobre
  `entrega`/`entrega_cobro` del motor sql/039; base sin la tabla ⇒ vacía; ⛔ depende del período). Filas de clase `sin_cobrar` SÓLO en su vista (fuera de «Todos»
  y del cobrado); aviso arriba cuando hay, con «Verlas»; la columna «Cuenta» pasa a «Por qué quedó sin cobrar» (el `motivo` del motor); la ficha muestra
  quién entregó, el medio, el monto que dijo Logística (el ERP usa el del pedido) y los intentos. **«Reintentar el cobro»** (sólo Admin: `usePuedeErp('configurar')`;
  POST `reintentar-entregas` → `reintentarEntregasErp` en `api/_erp-cobros.js`, que llama `reintentarEntregas` del motor por línea; el resultado sale en palabras con
  `textoDelReintento`). 🔴 Cada cobro que ahora sí sale CREA una venta (fila inmutable) ⇒ ⛔ ejercerlo en prod sin una entrega de PRUEBA y el OK de Bruno.
  La lista se vacía cuando se arregla lo que faltaba y se reintenta. Tests en `erp-cobros`.
- 🔑 **`erp › Ventas › Cobros` · «Para revisar» también lleva las DEVOLUCIONES PARCIALES de Tienda Nube** (Bruno 12-dic, punto 3 del doc de Darío
  «Pedidos BDI»): desde el motor `78b2008` una devolución PARCIAL en TN (`partially_refunded`) ⛔ anula la venta (`ANULA_VENTA`: sólo `refunded`/`voided`);
  la venta queda ENTERA y sale acá. GET de Cobros ⇒ `devolucionesParciales` (`devolucionesParcialesTN`: venta viva + `tn_orden.payment_status`, ⛔ depende del
  período) ⇒ filas de clase `devolucion_parcial` (`armarDevolucionParcial`), ⛔ en «Todos» ni en el resumen. TN ⛔ dice el monto ni el producto ⇒ la fila
  lleva el TOTAL en cursiva. La columna «Cuenta» de la vista se llama «Qué revisar». ⚠️ Todavía ⛔ hay cómo sacarla de la lista: eso es decir qué volvió
  y por qué (punto 7). Palabras nuevas, propuesta para Darío: «Devolución parcial en Tienda Nube» · «Qué revisar» · «Nada para revisar.».
- 🔑 **`erp › Configuración › Tokens de la API`** (estándar de Ger B.13, reemplaza a `bin/ext-token.mjs` del motor salvo apagar a una persona): quién consulta
  `erp.arebensrl.com/api/ext/v1`. **Sólo Admin, lo corta el SERVIDOR** (`configurar`; ⛔ `PERMISOS_EDITABLES` lo reparte). Puerta `api/_erp-tokens.js`, núcleo
  `lib/erp/tokens.core.js`, pantalla `components/erp/TokensApi.tsx`; verbos del motor `motor/ext/tokens.mjs`, base de BDI también para Zattia. Lista con estado, nuevo con
  resumen (qué puede, qué datos salen, qué nunca: `PERMISOS` y `NUNCA` del contrato), editar sin cambiar el secreto, regenerar, revocar, probar (`autenticar`, la misma regla que
  la API) y actividad (`ext_consulta`, 30 días). «Cómo conectarse» arriba de la lista (dirección, ejemplo, documentación), «Copiar todo para Bitwarden» al entregar (`textoDeEntrega`), «⋯» por fila y vistas Activos/Revocados. 🔴 El token sale UNA vez en la respuesta de crear/regenerar, vive en el estado de la ventana y ⛔ se guarda ni se loguea.
  El aviso de un token por vencer lo manda el vigía del motor (`reglasDeConexion`). Tests: `tests/erp-tokens*.test.*`.
- 🔑 **`erp › Configuración › Cuentas` y `› Marcas, depósitos y puntos de venta`** (🎨 20-oct, Diseño 9: v8 `Configuracion.dc.html`,
  tabs `cuentas`/`estructura`): SÓLO LECTURA, `vista=estructura` (`api/_erp-estructura.js`, sin permiso propio ⇒ `configurar`).
  Cuentas = `cuenta_real` (la copia del dashboard: titular, tipo, activa) + «Recibe» = las rutas VIGENTES de la marca que caen
  en cada una; vistas Activas · Reciben plata · Sin ruta · Dadas de baja; el saldo ⛔ está acá («Abrir en el dashboard» ↗
  `finanzas/saldos`). Estructura = una fila por línea (depósitos, PV y nombre fiscal, razón social y CUIT de `empresa`).
  La pestaña de rutas se llama **«Rutas»** (dirección `configuracion/cuentas` de siempre) y la tira lleva Cuenta a la suya.
  Núcleo `lib/erp/estructura.core.js` (`tests/erp-estructura.test.ts`).
- 🔑 **`erp › Ventas › Cajas`** (🎨 20-oct, Diseño 9: v8 `VentasMas.dc.html`, pestaña «Cajas»): SÓLO LECTURA, un turno de la
  Caja (POS) por fila —abrió/cerró y quién, estado (Abierta · Cerró justo · Sobró · Faltó), ventas, efectivo esperado, contado,
  diferencia (+ sobró / − faltó, la del cierre)—, vistas Todas · Con diferencia, período (este mes · el pasado · 7 días),
  Exportar, ficha al costado con el efectivo del cierre (`resumen.efectivo`) y por forma de pago. Arriba: la caja abierta y su
  efectivo esperado EN VIVO (el `action=turno` de siempre: lo calcula la Caja y lee GN, 1–10 s, por separado). Lista: lectura
  nueva `action=turnos&desde&hasta` de `api/_caja.js` (`caja_turno` por `abierto_en`, tope 500). Núcleo `lib/erp/cajas.core.js`
  (`tests/erp-cajas.test.ts`). Abrir, contar y cerrar ⛔ acá: en la Caja.
  🧾 **ARQUEO DE CAJA (Bruno, 30-oct)**: ⛔ más sólo lectura. Cada cierre tiene el código de su sobre (`Z-0142` / `B-0031` =
  `caja_turno.numero`, `sql/migrate-caja-arqueo.sql`), impreso en el ticket del cierre arriba y en barras CODE128 abajo. Un
  admin escanea o escribe el código arriba de la lista («Arqueo de caja»; si es de otro período lo busca `action=arqueo&codigo=`)
  y se abre DIRECTO la **revisión** (30-oct, molde `~/Documents/erp-monitor/diseno/arqueo-revision.html`): cada billete que
  tiene que traer el sobre (`billetesDelSobre`, la misma `armarSobre` del ticket) con su «Verificado» a mano o con el ✓
  («Igual al esperado», ⛔ mueve el foco: se revisa con el botón O escribiendo; Enter sí pasa al siguiente). Todos coinciden ⇒
  «Listo» (Lista) y se cierra el panel; alguno ⛔ ⇒ nota y «Guardar con diferencia» (mismo total con otros billetes TAMBIÉN es
  diferencia). Desde la lista, la ficha muestra «Caja Z-0142» con «Revisar». Sin conteo de billetes en el cierre, un renglón
  con el monto. Se guardan `arqueo.billetes` (verificados) y `arqueo.esperados` (los rearma el SERVIDOR); la ficha revisada
  muestra los que ⛔ coincidieron. «Corregir el arqueo» vuelve a la revisión y guarda el anterior adentro. Textos: «Caja
  Z-0142», «Código de la caja», «Verificado» (VOCABULARIO §5). Lo que tiene que traer = `sobreEsperado` (`lib/caja/arqueo.core.js`), la MISMA cuenta del
  «TOTAL SOBRE» del ticket. POST `action=arqueo` de `api/_caja.js`, sólo admin; ⛔ toca el cierre (`caja_turno.arqueo` es otra
  foto). Vistas Sin recibir · Sobre con diferencia · Listas, columnas Código / Arqueo (fija) / En el sobre. Sin la migración
  la lista sale igual con el aviso y la Caja cierra igual (las columnas se leen APARTE de `COLS_TURNO`). La Caja del local es
  UNA para Zattia y Stunned (un cajón, «Caja del local»): lo ÚNICO del ERP que ⛔ se separa por línea (Bruno, 30-oct).
  Tests `caja-arqueo`, `erp-cajas`, `caja-handler` (§ arqueo), `caja-ticket`, `erp-cajas-arqueo-pantalla` (la revisión).
- 🔄 **Recalcular el cierre** (Bruno, 31-oct: «que se pueda actualizar los cierres de caja con los cambios actuales»; el caso:
  Z-0038, el pedido web de Stunned #36 entró como efectivo $ 43.795 y después se le corrigió el medio ⇒ el cierre decía que
  faltaba eso con la plata bien). Botón de admin en la ficha: POST `action=recalcular-cierre` (`api/_caja.js`) rearma la foto con
  `conResumen` fresco y `fotoDelCierre` —la MISMA cuenta del cierre— (`recalcularCierre`, `lib/caja/cierre.core.js`). Sin
  `guardar` muestra qué cambia («Con lo de hoy»); con `guardar` escribe `esperado`/`resumen`/`conteos.cierre` y anota lo anterior
  en `resumen.recalculos` (⛔ migración). 🔑 **Lo CONTADO ⛔ cambia ⇒ el sobre y su arqueo tampoco**: cambia sólo lo esperado y la
  diferencia. GN o el ERP sin contestar ⇒ 409 (⛔ se guarda a medias). ⛔ manda el aviso de cierre otra vez. Tests `caja-cierre`
  (§ recalcularCierre), `erp-cajas-recalcular-pantalla`.
- 🔑 **`erp › Productos y precios › Productos` › «Corregir datos»** (🎨 26-oct, Resto; el botón se llama como en el v8, tablero 5): en la ficha, nombre y categoría
  del producto y, de cada variante, talle · SKU · código de barras, más «Agregar una variante». Cada «Guardar» confirma con el antes → después y avisa que lo
  que venía de GN pasa a «cargada» (la copia de GN ⛔ lo pisa más); abajo, «Cambios de la ficha» (quién, antes → después). Sólo Admin (permiso `configurar`
  de la puerta `api/_erp-catalogo.js`; motor `catalogo-edicion.mjs`, sql/037). ⛔ «Desactivar»/«Archivar»: sin vuelta desde la pantalla y el v8 no lo dibuja; ⛔ alta (nace en
  Ingresos). Pantalla `components/erp/productos/EditarProducto.tsx`, test `tests/erp-productos-pantalla.test.tsx`.
- 🔑 **`erp › Productos y precios › Precios`** (🎨 20-oct, Diseño 9: pestaña «Precios» del tablero 5 del v8): la grilla se LEE, pero (🎨 26-oct, Resto, pedido de Bruno «Listas de precios (d)») el **$ de cada fila abre la ficha con «Cargar en el ERP» a la vista** (precio de cualquier lista, también la «Tienda Nube con oferta», o el costo; el mismo formulario de Productos; «Volver a seguir» en la ficha), ⛔ se edita en la celda. Las reglas por forma de pago están en Configuración › Reglas. Las
  mismas filas de Productos (`vista=productos-lista`) en una grilla de listas —Local · Online · Mayorista— + «Oferta o liquidación»
  (la liquidación EN CURSO del monitor, `liquidaciones`/`liquidacion_items` aplicados, manda; si no, el precio «Tienda Nube con
  oferta» cuando es MÁS BAJO que Online) + «Último cambio» (último renglón de `producto_precio`; `gn-copia`/`tn-copia` dicen
  «Copia de …»). Vistas Todos · Con liquidación u oferta · Cambiados este mes (un precio DISTINTO del anterior de la misma lista:
  la copia inicial ⛔ cuenta) · Sin precio mayorista; Exportar; el ícono abre `FichaProducto` con el historial. Núcleo
  `lib/erp/precios-lista.core.js` (`tests/erp-precios-lista.test.ts`). 🔑 Medido 20-oct: 4 listas en el motor (⛔ «Mayorista
  especial» ⇒ lo dice el pie); historial desde el 15-oct, 0 cambios de verdad; si el rol del motor ⛔ lee `liquidaciones`, la
  pantalla lo dice (`liquidacionesError`).
- 🔑 **`erp › Productos y precios › Productos`** (🎨 19-oct, Diseño 7: lista de TRABAJO con el molde, tablero 5 del v8; reemplaza
  al «buscá un producto» de `PreciosProducto.tsx`, 15-oct): un producto por fila —variantes, disponible, costo, precio Local ·
  Online · Mayorista, si está en Tienda Nube (publicado / oculto / no está), categoría, proveedor— con vistas de lo que FALTA
  (Sin costo · Sin precio mayorista · Sin proveedor · Sin código de barras · Ocultos / No están en TN), resumen arriba,
  buscador (nombre, SKU, código entero, categoría, proveedor), columnas por usuario (`erp-productos`) y Exportar. 🔑 Medido 19-oct:
  los activos del motor (`producto.activo`) = los del espejo de GN (BDI 313, Zattia 890 con Stunned). Las variantes y su stock
  son las filas de la lista de Stock (`listaDeStock`) agrupadas; lo del producto, `precio_lista`, `costo_vigente` y el cruce con
  TN (`tn_variante` por SKU → `tn_producto.publicado`), por pg (`api/_erp-productos.js`, `vista=productos-lista`; núcleo
  `lib/erp/productos-lista.core.js`, `tests/erp-productos-*.test.ts*`). ⛔ fotos en la base ⇒ ⛔ vista «Sin foto». ⛔ alta (nace en Ingresos).
  La FICHA al costado (`components/erp/productos/FichaProducto.tsx`) es lo que era Precios: lee `vista=precio&producto=…` —precio
  por LISTA y costo como los tiene el motor (`precio_vigente`/`costo_vigente`), de dónde salió cada uno y su historial, con GN
  (`productos.retailer_price`…) y TN (`tn_variante` por los SKU, con cuándo se leyó: puede estar vieja); avisa local ≠ TN, sin costo
  y costo de TN ≠ ERP— + cada variante con su stock por depósito (en GN cada color es OTRO producto ⇒ la grilla color × talle del
  tablero es una fila por variante). «Cargar en el ERP» (`CargarPrecio.tsx`; el $ de la fila abre la ficha con el formulario) =
  `cargarPrecio`/`cargarCosto` del motor (contrato §13): fila `carga` que manda sobre las copias, pero
  🔴 mientras GN vive ⛔ cambia la Caja ni TN. La `marca` del motor es la LÍNEA (`lineaDe`: un SKU `STU…` es `stunned`).
  El monto pasa por `parsearMonto` (el de compromisos: el punto decimal de `String(n)` ⛔ se lee como miles).
  🔑 **El proveedor NACE EN INGRESOS** (Bruno, 18-oct; motor sql/021): la ficha muestra el proveedor DEL PRODUCTO
  (`producto.proveedor_id`, ⛔ el del costo) y la OC que lo dio (`producto_proveedor_oc`); lo ata el motor en `traer`
  por el SKU del renglón de la OC. «Crear proveedor» queda para la excepción. El costo cargado a mano viene con ese proveedor elegido.

- 🔑 **`erp › Reglas`** (`ReglasComerciales.tsx`, 16-oct; ❓ 15 de `~/Documents/erp-monitor/reglas-comerciales.md`): las reglas por
  forma de pago como FILAS (`regla_comercial`, motor sql/016), cargar / editar / apagar, y un SIMULADOR que cobra una venta con
  las 4 formas de pago y dice qué regla ganó (una regla a medio cargar se prueba sin guardar). La cuenta es del motor
  (`motor/venta/reglas.mjs`: campaña reemplaza a temporada en sus prendas, gana la mejor, el % sobre el precio de campaña,
  canal obligatorio); el servidor es `api/_erp-reglas.js`. La promo bancaria se LEE de la Agenda (no se copia). 🔑 **Parte 3
  (17-oct): «Que la Caja cobre con estas reglas» se prende POR MARCA** (`prenderCajaErp`): copia las activas a
  `caja_config.reglas.reglasComerciales` y cada guardado la rehace; la pantalla dice con qué copia cobra, si está vieja y qué
  reglas la Caja no puede cobrar (`queNoCobraLaCaja`: banco que no es el de la Agenda, cuotas ≠ 6). Apagada, compara con
  `caja_config` y dice dónde se separan. Detalle en `docs/secciones/caja.md`. 🔑 Las
  categorías son las de TN por nombre, y las pone la PANTALLA (`matchTn`), como la Caja: la de GN la tienen 135 de 890.
  Oráculos: `oraculo-reglas-134.mjs` (el núcleo) y `oraculo-caja-con-reglas.mjs` + `caminar-caja-reglas.mjs` (la Caja
  prendida), en `~/Documents/erp-monitor/oraculos/`.

**Cuentas de cobro** (18-oct): las RUTAS de gerencia —qué cuenta REAL (las del dashboard, copiadas a `cuenta_real`)
recibe cada medio, por línea × canal, desde un momento— (`components/erp/RutasCobro.tsx`, `api/_erp-rutas.js`, núcleo
`lib/erp/rutas.core.js`). Leer y poner van por el contrato del motor (`motor/cuentas/rutas.mjs`, sql/019-020): una ruta
⛔ se edita, se pone otra, y ⛔ para atrás (lo frena el motor). 🔑 Bruno: la cajera ve sólo el MEDIO; el descuento va
en el medio (Reglas), ⛔ en la cuenta. Cambiar a una cuenta que FACTURA (`esFacturable`: Areben y ⛔ efectivo) un medio
con descuento AVISA antes y después de guardar (`avisoDeRuta`, Stunned con sus reglas o las de Zattia como la Caja):
⛔ cambia la regla. 🔴 EN SOMBRA: la ruta anota la cuenta real de cada cobro del motor (TN, Caja→motor); la Caja sigue
con su cuenta de MP hasta activar el ERP. Saldo a favor ⛔ lleva ruta (⛔ entra plata).
🎨 **Reglas y Cuentas de cobro con el molde de REGISTRO (19-oct, Diseño 7)**: las dos llevan arriba la tira cuenta · medio ·
ruta · regla (`TiraConfiguracion.tsx`; Ruta y Regla llevan a su pestaña) y toman la marca del MENÚ (`key={marca}` en
`Erp.tsx`; se fue el selector propio). Reglas: UNA lista con vistas Prendidas · Apagadas · Promos bancarias (de la Agenda,
sólo se ven) · Todas, la campaña como columna, Stunned por el selector de línea; «⋯» = Editar / Apagar-Prender; clic en
la fila ⇒ el formulario de esa regla (el formulario y el simulador siguen igual, abajo). Cuentas de cobro: una fila por
canal × medio de la línea, vistas por canal + «Sin ruta» + «Cambios» (el historial); clic o «⋯» ⇒ la ventana «Cambiar la
ruta» (mismo aviso antes de guardar). ⛔ cambió ningún contrato. Tests `tests/erp-reglas-pantalla.test.tsx`, `erp-rutas-pantalla`.

🎨 **Cobrar a la cuenta y «Cobrado al entregar»** (26-oct, Resto): en la ficha de la cuenta corriente, **«Cobrar»** (permiso `cobrar`) abre una ventana
sin elegir venta (monto, cuenta de cobro, fecha) que avisa a qué se aplica —la compra más vieja primero, lo que sobra a la siguiente, a favor sólo si
no debe nada— y manda `cobrar-cuenta` con una clave por ventana (⛔ duplica). La vista `cuenta-cliente` trae las cuentas de cobro. En la ficha de una
venta, si Logística cobró al entregar (motor sql/039, `detalle.entrega`), «Cobrado al entregar» dice medio · quién · cuándo y la transferencia avisa que
falta verificar (Pagos recibidos del monitor). ▶️ Falta la lista «entregas con el cobro pendiente» (las anotadas sin venta: `entrega_cobro`).

**Redondeo** (🎨 26-oct, Resto; `erp › Configuración › Redondeo`, `components/erp/Redondeo.tsx`, `api/_erp-redondeo.js`, núcleo
`lib/erp/redondeo.core.js`): a cuánto se redondea el precio de cada canal (Local · Online · Mayorista · Mercado Libre), por línea
(Stunned por el selector, como Rutas). Una fila por canal con lo que vale hoy, un ejemplo ($12.345,67 ⇒ …) y lo que ya está
puesto para más adelante; vista «Cambios» con el historial (quién, cuándo, desde cuándo). «⋯» o clic ⇒ «Cambiar el redondeo»
(a $1 · $10 · $100 · $1.000; al más cercano / hacia abajo / hacia arriba; desde ahora o un día) con el ejemplo antes de guardar.
Va por el contrato del motor (`redondeosDe` / `ponerRedondeo`, sql/029): un redondeo ⛔ se edita, se pone otro, y ⛔ para atrás;
sin redondeo puesto, ⛔ se redondea. Sólo Admin (`configurar`). 🔴 Hoy lo lee el pedido mayorista; la Caja sigue con su
`redondeo: 100` propio. Tests `erp-redondeo`, `erp-redondeo-puerta`, `erp-redondeo-pantalla`.

**Inicio** (🎨 19-oct, Diseño 7, `components/erp/inicio/InicioErp.tsx`): arriba el **resultado comercial del mes**
(vendido · margen bruto con su % · ventas y ticket · contra el mes pasado), del 1 a hoy contra el MISMO tramo del mes
anterior, del espejo de GN (`api/_erp-inicio.js`, `vista=inicio-resultado`; GN es el que vende hoy). 🔴 El estado de la
venta ⛔ se filtra (`lib/crm/metricas.ts` §2: «Compra Pendiente» es normal). Oráculo 19-oct
(`~/Documents/erp-monitor/oraculos/inicio-resultado-lectura.mjs`): BDI $29.525.439 = «Ventas mensuales › Día a día»
$29.525.075 (1 venta), Zattia $22.416.415 contra $22.373.468 (0,2%). Abajo, **«Para hacer» por rol** (Local ·
Administración · Productos) con el número de la vista de cada lista, contado con SU núcleo (`contarVistas` de Ventas del
mes, Stock y Productos: ⛔ otra cuenta); cada uno lleva a su pestaña y una lista que falla dice «no se pudo».

**Clientes y proveedores** (🎨 19-oct, Diseño 7: molde de TRABAJO, sólo lectura): **Clientes** = UNA lista con cada
cliente (tipo, compras, comprado, última/primera compra, canales, **saldo de la cuenta**), vistas Todos · Compraron este
mes · Mayoristas · Con saldo · Sin comprar hace +90 días, resumen arriba, buscador (nombre, DNI/CUIT), columnas por
usuario (`erp-clientes`), Exportar y la ficha AL COSTADO (saldo en grande = debe − a favor, ventas con saldo, contacto,
sus compras). 🔑 Medido 19-oct: el motor ⛔ tiene clientes (`cliente` vacía, 0 ventas con `cliente_id`, `cuenta_movimiento`
vacía) ⇒ la lista sale del espejo de GN (`ventas`, sumado por pg en `api/_erp-clientes.js`): BDI por `client_id` (13.453;
contacto de `clientes`, el CRM), Zattia por NOMBRE (4.028: su espejo ⛔ trae el id; dos homónimos se ven como uno — la
pantalla lo dice). «Consumidor Final» ⛔ es un cliente. Sin cuenta en el motor el saldo dice «sin cuenta» (⛔ un 0 que
parece al día); la cuenta del motor (§15, `cuentasCorrientes`/`cuentaDe`) se pega por `gn_client_id` o por nombre. Los de
GN viajan como TUPLAS (`aTupla`/`deTupla`: con objetos BDI pesaba 3,7 MB, así 1,1) y las arma el navegador. Núcleo
`lib/erp/clientes-lista.core.js` (`tests/erp-clientes-lista.test.ts`, pantalla `tests/erp-clientes-pantalla.test.tsx`).
**Proveedores** = los del motor (sql/013, `vista=proveedores`) con cuántos productos tiene cada uno, vistas Con/Sin
productos · Sin CUIT; sólo ver (nacen en Ingresos) y «⋯» a PRM / Ingresos ↗. ⛔ todavía: «Nuevo cliente», «Registrar
cobro a cuenta» desde Clientes (el cobro vive en la ficha de la venta) y la «decisión de cobro» por venta (⛔ existe en el motor).
**Cuenta corriente** (🎨 20-oct, Diseño 8 · 7; contrato §15): UNA lista por cliente × línea con lo de `cuentasCorrientes`
del motor (pendiente · a favor · **saldo** · vencido · la más vieja · crédito · estado · los 4 tramos de antigüedad como
columnas opcionales), vistas Con saldo · Atrasadas · Con saldo a favor · Con crédito · Todas, resumen arriba (por cobrar =
Σ saldo, vencido, a favor, por antigüedad), y la ficha AL COSTADO (`cuentaDe`): crédito, ventas con saldo nombradas por
su número (`nombresDeVentas`, del detalle del mayor), el **mayor** entre dos fechas y «Exportar» (el CSV lo arma el motor:
`mayorCSV`). **«Marcar crédito» sólo admin**: la acción `poner-credito` ⛔ está en `PERMISO_DE_ACCION` ⇒ pide `configurar`.
🔑 **Dos libros que ⛔ se suman**: real y PRUEBA (las mayoristas de GN en sombra, `sql/030` de A); **hasta el corte abre
en PRUEBA** («Reales / De prueba») y avisa que los cobros a cuenta cargados en GN ⛔ llegan (saldos de más). Sin documento
(los 233 de GN) dice «sin documento». La ficha de la VENTA avisa «GN la vendió sin crédito» (`detalle.cuenta_autoriza.motivo
= 'gn'`, `sinCreditoGN` de `fichaDeVenta`): aviso, ⛔ error. Medido 20-oct: BDI 232 clientes, 0 cuentas reales, 15 de prueba
($ 7.149.977,60); Zattia 0 clientes. Servidor `api/_erp-clientes.js` (`vista=cuentas-corrientes`, `vista=cuenta-cliente`),
núcleo `lib/erp/cuenta-corriente.core.js` (`tests/erp-cuenta-corriente.test.ts`). ⚠️ `cuentasCorrientes` hace 3 consultas
POR cliente: con 15 tardó 8,5 s desde la Mac.

## Dónde vive

`components/erp/` · `lib/erp/cliente.ts` · `lib/arca/` (todo el dominio, puro y testeado:
`arca.core.js` arma y lee ARCA · `lote.core.js` el lote · `techo.core.js` el tope · `mes.core.js`
lo pendiente) · `api/_erp.js` por `?recurso=erp` · `motor/arca/cliente.js` (WSAA/WSFE) · `api/_facturacion.js`
(el repo). Tablas: `facturas`, `arca_ta`, `arca_candado`, `cuentas_cobro`, `facturacion_mes` **sólo en
BDI**; `ventas_cobros` y `ventas_factura_gn` en las dos bases, las llena el sync de ventas.
Tests: `tests/arca-*.test.ts`. Prueba contra ARCA: `scripts/arca-probar.mjs` (cert en
`~/Documents/erp-monitor/arca-certificado/`, ⛔ en el repo).

## Reglas que el código no dice

- 🔑 **Con factura se corrige SÓLO la cuenta donde entró la plata (Bruno 17-dic, Stunned #150: «por un lado es la venta y por otro
  lado es cobro»).** En la ficha, «Cambiar cuenta…» (`CorregirCuenta.tsx`) manda el cobro como está y cambia la cuenta
  real (`corregir-medio`). Otra forma de pago, otra cuenta de cobro, el monto, el precio o los productos ⇒ `FACTURADA`.
- 🔑 **Corregir a TRANSFERENCIA lleva el pago de Mercado Pago** (Bruno 23-dic, motor sql/134; vale para una venta y para un cambio de la Caja): se elige
  el que entró (`correccion-pagos`, la lista de la diferencia) o «Sin pago», que se completa después con «Conectar pago» en Cobros (`corregir-medio-pago`,
  ⛔ PIN). El elegido queda tomado para la Caja, el cron, los cambios y la diferencia (`_pagos-diferencias.js`, vista `venta_pago_mp`); si el cobro pasa a otra
  forma de pago o se anula la venta, queda libre. Con la plata en otra cuenta (la excepción) ⛔ se pide. 🔴 La 134 va ANTES que el monitor: sin ella,
  corregir a Transferencia contesta «Todavía no disponible.».
- 🔴 **Corregir una venta ⛔ la edita (motor sql/036 precio, sql/088 productos; Bruno 16/18-nov: «mismo número»).** La venta
  y sus líneas son inmutables: corregir PRODUCTOS agrega líneas (negativa = lo que se sacó, con `linea_origen_id` a la original;
  positiva = lo agregado), cada una con su movimiento en el depósito de la venta ⇒ las reglas de la noche cierran igual. El
  TOTAL VIGENTE lo da `venta_ficha.total` (la última corrección; `total_original` al lado) y `espejo_motor.ventas`. Quien lea
  renglones de una VENTA para mostrarlos o facturarlos pasa por `netearLineas` (`lib/erp/venta.core.js`): sin eso, lo sacado
  se ve como «devuelta» y la factura lleva la historia. Mismo permiso e interruptor que el precio. ⛔ TN/ML (se corrige en la
  plataforma), mayorista y a cuenta (fase 2: el panel y la cuenta corriente).
- 🔴 **Cada línea ve lo suyo (Bruno, 30-oct: «no quiero que siga pasando»).** Zattia y Stunned comparten la base: toda
  vista nueva que lea ventas, cobros, facturas, gastos o cuentas recibe `linea` y la exige en Zattia (`lineaDelPedido` en
  `api/_erp.js`; sin ella, 400 — antes contestaba las dos sumadas y nadie se enteraba). El espejo de GN ⛔ tiene línea:
  `lib/erp/linea-gn.core.js` (criterios lista / factura) y `ventasDeLinea` de `api/_erp-inicio.js` (plata por peso). El
  lote de Facturación es de UNA línea y sale con su PV (`marcaDePuntoDeVenta`). ⛔ La Caja es la única unificada.
  Proveedores y clientas TAMBIÉN van por línea («sí o sí»): ver `docs/lineas.md`; ⛔ los buscadores que ELIGEN una ficha
  para escribir (factura A, Cargar venta) no se cortan, o la clienta se carga repetida.

- 📱 **El ERP en el celular (Bruno, 29-oct; artifact `~/Documents/erp-monitor/diseno/celular/erp-celular.html`)**: abajo de
  900 px el menú de la izquierda se esconde; arriba van la sección, la marca y la lupa, y abajo Inicio · Ventas · Caja · Stock ·
  Más (la hoja de «Más» trae la marca, las otras secciones, Buscar y Volver al monitor). Todo por CSS (`globals.css` § erp-menu),
  ⛔ la compu cambia. `ListaTrabajo` pasa a TARJETAS sólo si la pantalla declara `movil` en sus columnas
  (`'titulo' | 'dato' | 'chico' | 'oculta'`; sin declarar, sigue la tabla que se corre de costado): desde la tanda 2 (30-oct)
  TODAS las listas del ERP (Ventas dato = total, Stock dato = disponible; `tests/erp-celular-listas.test.tsx`). Las que
  arman las columnas desde las preferencias usan `prefs.orden` en el celular: una columna escondida en la compu igual llega. ⛔ tilde en el celular. La regla «es celular» vive en `lib/movil.ts` (`usePantallaAngosta`:
  ≤ 900 px, con mouse o con dedo; `?movil=1`/`?movil=0` la fuerza); la Caja la usa con su propia medida (640 px Y táctil).
  Los filtros de una lista van en `BuscadorLista` › `filtros` (`FiltroOpciones`): al lado en la compu, en la hoja «Filtros»
  en el celular. `tests/erp-celular-lista.test.tsx`.
  La FICHA (`FichaCostado` › `pie`, tanda 2, 30-oct): en el celular la acción principal va fija al pie (venta → Registrar
  cobro · prenda → Ajustar · cliente → WhatsApp, con `normalizeArgPhone` · producto → Cargar precio o costo), una segunda
  de borde y el resto en «⋯» (`MenuAcciones alPie`, abre hacia arriba). Cada ficha esconde su fila de botones de arriba
  con `usePantallaAngosta` para ⛔ duplicarlos. `BarraSeleccion` ⛔ aparece en el celular. `tests/erp-celular-ficha.test.tsx`.
  Las TAREAS (tanda 3, 30-oct): **recibir/preparar** (`MoverYRecibir` › `TarjetasEscaneadas`) y el **nuevo ajuste**
  (`AjustesStock` › `TarjetaDeAjuste`) ocupan la pantalla (la lista vuelve al terminar), con `PasoCantidad grande` (44 px) y
  el botón fijo al pie (`PieFijo`, el mismo de la ficha; `data-pie-tarea` esconde «Reportar un problema»). Recibir: verde = llegó
  entero, ámbar = una parte, rojo = de más. El ajuste conserva sus motivos (Fallado/Canje/Regalo cuentan lo que SALE, Otro con
  signo) ⛔ «Conteo». Las pantallas de compu (Configuración, Facturación, Redondeo) llevan el cartel `.erp-aviso-compu`
  (sólo ≤ 900 px) y las tablas sueltas van en `.erp-tabla-desliza`. `tests/erp-celular-tareas.test.tsx`.
- 🔑 **`erp › Caja` = el CAMBIO en el local** (`CambioCaja.tsx`, Bruno 14-oct): busca la venta propia, marca lo
  devuelto (al precio que se PAGÓ), escanea lo nuevo y cobra o deja a favor la diferencia; lo registra
  `registrarCambio` del motor por `cambiarVentaPropia` (`api/_erp.js`). 🔴 Usa el MISMO código de la Caja
  (`buscarProducto`, `construirPrecios`+`precioDeFeria`, `renglones`, `exigirDevolucion`), ⛔ una copia: al cortar
  GN se muda al POS. 🔴 De PRUEBA hasta el corte (⛔ libro, ⛔ GN). Que ⛔ se devuelva de más y que el pago cierre lo
  hace cumplir el MOTOR (409); la pantalla usa `diferenciaDeCambio`, la MISMA cuenta. ✅ (Bruno, 14-oct) La diferencia
  se cobra CON el descuento de la forma de pago (`cobroDelCambio` = el `cobro()` de la Caja), la transferencia se
  ESPERA como en la Caja (`cruzarTransferencia`) y lo devuelto que vale más queda como SALDO A FAVOR (DNI + nombre).
  🔑 **Lo devuelto vale la LISTA, ⛔ el redondeo** (Bruno 22-nov): la historia de GN que hizo la Caja trae el redondeo para
  arriba sumado al renglón (`armarVentaGN`); el motor la devuelve a la lista de `caja_venta.renglones` (`aLaListaDeLaCaja`,
  sólo baja) y el monitor hace la MISMA cuenta en la ficha (`importeCambio`, `conImporteDelCambio`) y en el servidor, o el
  cambio da 409. La ficha sigue mostrando lo cobrado. Muere sola cuando pasa el plazo de cambio de esas ventas (fin de dic).
- 🔑 **`erp › Caja › Factura` = la factura A PEDIDO** (`FacturaCaja.tsx`, 14-oct): busca la venta propia y saca UNA
  factura B (sin identificar, DNI o CUIT) o A (CUIT + inscripta/monotributista) por el MISMO `facturarLote` de la
  masiva (`facturarVentaPropia` en `api/_erp.js`, núcleo en `lib/erp/factura.core.js`). 🔴 **`facturas.venta_id` =
  la venta de GN si la refleja una** (`detalle.gn_sale_id`), si no el uuid del motor: con la misma clave, ni la
  Caja ni la masiva facturan dos veces la misma venta. Con CAE se ata en el motor (`venta_factura`); pedirla de
  nuevo devuelve la MISMA (para el PDF). Frena: GN ya la facturó (`ventas_factura_gn`), anulada, cambio, y 🔴 una
  venta de PRUEBA en producción (hasta el corte la factura real sale de GN). «Facturas del monitor» lee los
  renglones de una venta propia de `venta_ficha` (la clave ⛔ es numérica).
  🔴 **`venta_factura` es INMUTABLE (motor 009)**: se escribe SÓLO con `vincularFactura` del motor (`atarFactura`). Si ⛔
  la ata (la venta se anuló mientras ARCA autorizaba), el comprobante ya tiene CAE ⇒ vuelve con `sinAtar`, a pantalla.
- 🔑 **La A deja la FICHA de la clienta** (contrato §11, `guardarCliente`, una por EMPRESA y documento): CUIT, razón
  social (obligatoria en la A), condición y domicilio (opcional). La Caja la busca por CUIT o nombre
  (`vista=clientas`) y un CUIT completo con ficha se completa solo. Lo que viene con dato PISA la ficha; lo vacío ⛔
  borra. El PDF de la A imprime razón social y domicilio del receptor DE LA FICHA (`receptor_nombre`/`_domicilio`,
  también al reimprimir y en «Facturas del monitor»); sin ficha, sólo el CUIT (⛔ se inventa).
- 🔑 **El CAMBIO se factura desde `Caja › Factura`** (Bruno, 14-oct: NC por lo devuelto + factura por lo nuevo;
  `facturarCambio`, núcleo `armarFacturaDelCambio`): misma clase y receptor que la factura de la venta ORIGINAL (sin
  ella ⛔ se factura: dice por qué). Lo devuelto se acredita al valor FACTURADO (`× total/subtotal` de la original) y la
  factura nueva = el crédito usado + lo cobrado hoy ⇒ lo facturado neto = la plata que entró. Las dos con la clave del
  CAMBIO (una de cada una; repetir trae las mismas). La NC va asociada a la factura original y atada a la venta original;
  🔴 nunca acredita más de lo que a esa factura le queda, y la NC ENTERA de Facturación se frena si ya hay una parcial.
- 🔑 **La NC de una venta propia**: botón «Hacer nota de crédito» en la ficha de Ventas, SÓLO con la venta ANULADA
  y facturada (a una en pie la NC le anula la factura y el lote ⛔ la deja refacturar). Va por el MISMO
  `notaDeCredito` de Facturación (entera, asociada) y se ata como `nc` en `venta_factura`.
- 🔴 **Homologación por defecto.** Facturas reales sólo con `ARCA_AMBIENTE=produccion` **y**
  `ARCA_PRODUCCION_HABILITADA=si` (las pone Bruno), y con `ARCA_PTOVTA_BDI`/`_ZATTIA` cargados: en
  producción ⛔ hay punto de venta por defecto, y los de GN (00002 BDI, 00005 Zattia) se rechazan —dos
  sistemas en el mismo PV se pisan la numeración—. Los PV nuevos esperan el OK del contador.
- 🔑 **La NOTA DE DÉBITO (25-oct)**: «Hacer nota de débito» en el «⋯» de una factura de Facturación pide el importe (IVA incluido) y suma una ND de la
  clase de la factura (`notaDeDebito`, acción `nota-debito`, permiso `facturacion`); una factura puede llevar varias. ⛔ Todavía no para las facturas de una
  venta del ERP (habría que atarla a la venta: `venta_factura` tipo `nd`). Un error en una ND se corrige con una NC que la acredita (el mismo
  `notaDeCredito`, por el importe de la ND, asociada a ELLA): por eso el índice `facturas_venta_nc_uq` es «una NC por comprobante asociado»
  (`sql/migrate-facturas-nc-por-asociado.sql`), ⛔ «una por venta». Caminada en PRODUCCIÓN el 25-oct: ND B #1 de $100 sobre la B #6044.

- 🔴 **Una factura con CAE ⛔ se borra ni se edita**: se anula con nota de crédito. Por eso el número
  se reserva en la base ANTES de pedirlo y un corte se resuelve CONSULTANDO a ARCA, ⛔ reintentando
  (reintentar duplica). Medido contra homologación y Postgres local el 12-oct (`motor/arca/lote.core.js`).
- 🔑 **El tope va cobro por cobro**, por la fecha y la cuenta de cada pago (regla del contador: se
  factura lo que entra a la cuenta). Validado: sep-2026 desde producción = $29.936.566,32 = cierre del
  dashboard + $33.500 de Feria TC.
- 🔑 **Reclasificar una cuenta mueve los meses abiertos** (el 5-oct «Transferencia» pasó de areben a
  propia y agosto bajó $5,2 M) ⇒ un mes CERRADO queda con su tope en `facturacion_mes` y ⛔ se recalcula.
- 🔑 **Cada factura del monitor guarda el MES del tope** (`facturas.mes`): sale con fecha de hoy (ARCA
  acepta ±5 días) y el tope de septiembre se factura a principios de octubre.
- 🔑 **Mientras GN facture, lo facturado es GN + monitor**, y una venta con factura de GN en CUALQUIER
  mes ⛔ es candidata (se busca por id, ⛔ por fecha). GN imputa por la fecha de la VENTA.
- ⚠️ El monto de cada factura lo rearma el servidor (lo cobrado en cuentas Areben de esa venta en el
  mes, ⛔ el total); del navegador sólo viajan ids. Hoy sólo Factura B a consumidor final; la A
  (mayoristas, CUIT del cliente) falta.

- **Dos diseños del PDF** (Darío 16-dic): BDI, con banda negra y logo (`dibujoBdi`, `lib/arca/logo-bdi.ts`); Zattia y Stunned, el de siempre (`dibujoClasico`).
- 🔑 **El PDF** (`lib/arca/factura-pdf.ts`, botón en «Facturas del monitor») se arma en el navegador con la
  fila de `facturas` tal como se le mandó a ARCA, ⛔ con la venta; el QR es el de la RG 4892
  (`motor/arca/qr.core.js`). 🔴 ⛔ Sale sin los datos fiscales del emisor (`motor/arca/emisor.core.js`: razón
  social, IIBB, inicio de actividades, domicilio de cada punto de venta): se copian de una factura de GN o
  de la constancia de ARCA, ⛔ se inventan. Una de homologación sale sellada «SIN VALIDEZ FISCAL».

- **Editar el producto** (26-oct, puerta sin pantalla todavía; `api/_erp-catalogo.js`, núcleo `lib/erp/catalogo-edicion.core.js`, motor `catalogo-edicion.mjs`, sql/037): `producto-editar` (nombre, categoría, activo), `variante-editar` (talle, SKU, código de barras, activa), `variante-agregar` y la vista `producto-historial`. Sólo Admin (`configurar`). ⛔ Crear producto, proveedor y costo: nacen en Ingresos. 🔴 Editar una fila que vino de GN la pasa a «cargada» y la copia de GN ⛔ la actualiza más; el código de barras ⛔ se repite en la empresa (el motor dice con qué variante choca). Cada campo cambiado queda en `catalogo_edicion`, inmutable.

🎨 **Cuenta corriente: WhatsApp e imprimir el resumen · Inicio «Ver como»** (26-oct, Resto). (1) En la fila y en la ficha de la
cuenta: **«Escribir por WhatsApp»** abre `wa.me` con un texto armado del saldo y lo vencido (`lib/erp/resumen-cuenta.core.js`);
el número sale del campo `whatsapp` del cliente del motor (lectura aparte en `cuentasDeLaMarca`, `cuentasCorrientes` ⛔ lo trae) y
`numeroWhatsapp` lo lleva a 549 + 10 dígitos o da `null`: ⛔ adivina, el botón queda apagado y dice por qué (sin WhatsApp · número que
no se entiende · cuenta en cero). **«Imprimir resumen de cuenta»** arma una página (saldo, ventas con saldo, mayor) y abre la
impresión; la ventana se abre en el clic y se llena cuando llega la cuenta. (2) **Inicio › «Ver como»** (sólo Admin; los 6 roles en
`lib/erp/inicio-roles.core.js`): cambia las tarjetas de «Para hacer» y el resultado comercial sólo lo ve Admin; cada renglón apunta
a una vista que existe en su lista (test). Sin tile de cheques. Tests `erp-resumen-cuenta`, `erp-resumen-cuenta-pantalla`, `erp-inicio-ver-como`.

📱 **Cargar el WhatsApp de un cliente** (27-oct, Resto). En la ficha de la cuenta, sólo Admin: **«Cargar el WhatsApp»** (o «Cambiar»)
abre una ventana que, antes de guardar, dice a qué número va a escribir (`+549…`) y ⛔ deja guardar uno que no se entiende. Guarda por
el id del cliente (acción `poner-contacto`, verbo `ponerContactoCliente` del motor): vale también para las mayoristas de GN sin
documento, y el botón «Escribir por WhatsApp» se prende al guardar. ⛔ borra un número ya cargado (vacío no se acepta). Test
`erp-contacto-pantalla`, `erp-poner-contacto`.

💸 **Gastos comerciales — la puerta (sin pantalla todavía)** (27-oct, Resto). Sólo admin. Son comisiones de plataformas, impuestos y
lo que cuesta vender (⛔ estructura, socios ni operativos: esos siguen en el dashboard), para sacar el resultado ANTES de gastos
operativos. La **comisión sale sola** de cada cobro (tasa de la ruta × monto) y ⛔ se carga; si una ruta con tarjeta o MP ⛔ tiene
tasa, el cobro queda fuera y la lectura lo cuenta en `cobrosSinComision`. Los **impuestos y otros** se cargan a mano; un gasto es
inmutable y se corrige cargando otro en negativo. `GET vista=gastos` (total, por tipo, por mes, lo cargado) y `POST registrar-gasto`.
Test `erp-gastos`.

🎨 **Búsqueda global (⌘K) y atajos** (26-oct, Resto; `Piezas.dc.html`). `components/erp/BusquedaGlobal.tsx` + núcleo `lib/erp/busqueda-global.core.js`
(test `erp-busqueda-global`). ⌘K / Ctrl+K abren siempre; «/» y «?» sólo fuera de un campo (`accionDeTecla`); botón «Buscar» en el pie del menú.
🔑 ⛔ **Sin lectura nueva**: reparte lo escrito entre `buscarVentas` (número o cliente), `buscarPrendas` (SKU, código, nombre) y
`buscarClientas` (DNI/CUIT, nombre) — `queBuscar` — y suma saltos a pantallas (`saltosA`). Las ventas se buscan sólo en **este mes y el
mes pasado** (`desdeBusquedaDeVentas`): son los dos períodos que Ventas puede listar, así toda venta encontrada se abre. Pedido de TN y
factura (`TN-…`, `B-0005-…`) ⛔ tienen lectura por número ⇒ no se buscan (el cartel lo dice). «Buscar en todas las marcas» corre las
lecturas en BDI y Zattia. Enter abre: la prenda en `FichaPrenda` encima de lo que hay; la venta/cliente viajan en memoria (`pedidoDeBusqueda`, a nivel de módulo: `Erp` se REMONTA al cambiar de sección y un `useState` se perdía) y `VentasErp`/`ClientesErp` la abren al llegar su lista (`abrir`/`alAbrir`). Un escaneo (8+ cifras) + Enter espera la lectura y
abre si hay UNA sola coincidencia. Un cliente sin documento (los de GN) se abre por NOMBRE: ⛔ comparar `doc` nulos. «?» abre la hoja de atajos (`ATAJOS`; los de la Caja, F2/F4, ⛔ se tocan).
- 🎯 **Ventas › «Nueva venta» (Bruno 10-nov, ex «Cargar venta»; maqueta aprobada https://claude.ai/artifact/3Nutg1d5DUosBacCS6JZnF)**:
`components/erp/ventas/NuevaVenta.tsx` ocupa la pantalla de Ventas. «Muy parecido al POS, pero sin la validación», «más manual y más
libre»: UN «Sale de» para toda la venta; precio de lista, descuento % por producto y % de la forma de pago EDITABLES (arrancan en los
de la Caja: `pct` de `formasDePago`); el redondeo es el de la Caja; la cuenta la rearma el SERVIDOR con `cuentaDeNuevaVenta`
(`lib/erp/nueva-venta.core.js`, la misma que la pantalla). «Entra a» = la cuenta real de la configuración, editable: si se cambia,
la venta nace con la de la ruta y se corrige con `corregirMedioCobro` (fila inmutable). 🔴 **⛔ suma a la caja** («el POS sólo recibe
ventas del local en el POS o cobros de pedidos de TN»). Modos: «Venta del local» (ahora; permiso `nueva-venta`: Local y
Administración) y «Corregir una venta pasada» (fecha + motivo obligatorios en `detalle`; permiso `venta-pasada`: Administración).
**ERP sin CG**: la transferencia es la de Areben (`transferenciaDeAreben`) y CG ⛔ se ofrece en «Más». Tests:
`erp-cargar-venta`, `erp-formas-pago`, `erp-nueva-venta-pantalla`.
- 🔑 **Ventas › Cargar venta (`api/_erp-cargar.js`): real o de prueba por el CORTE de la línea elegida** (`erp_corte`, la misma
lectura con caché que la Caja, `cortesDeCaja`), ⛔ `ERP_STUNNED_PRUEBA` (1-nov). Sin poder leer los cortes ⇒ 503 y ⛔ se guarda.
Se mira el corte en la FECHA DE LA VENTA (`ocurrida_en`; sin fecha, ahora) — Bruno 1-nov: una venta de antes del corte cargada
después ya está en GN ⇒ de prueba (⛔ se descuenta dos veces).
- 🎯 **Posventa (Bruno 21-dic; maqueta https://claude.ai/artifact/RhE5QPUjgGuvmYgu7tTMyc)**: las incidencias abiertas y los envíos que
esperamos (de clientes y de proveedores), juntas por pedido. `components/erp/posventa/PosventaErp.tsx`, `api/_erp-posventa.js`, núcleo
`lib/erp/posventa.core.js`; guarda el motor (`motor/posventa/incidencia.mjs`, sql/123: `incidencia` + `incidencia_evento`). Parte 1 = la
carga A MANO. **Parte 2 (21-dic, rama `posventa-panel-2`)**: se juntan las fuentes que ya existen, cada una como fila de SÓLO LECTURA
(`origen`, `ref`, `etapa`, `abrir`), armadas en el núcleo (`filaDeReclamo`, `filasDeCambio`, `filaDeFalla`, `filaDeARecibir`):
reclamos abiertos (Supabase `devoluciones`, su `seguimiento_vuelta`) · cambio con envío `en_curso` (una fila que vuelve y una que sale) ·
falla con envío en revisar/aceptada ⇒ pestaña «Para revisar» (`fallasAbiertas` del motor, que nadie llamaba) · A recibir de Pedidos
cancelados (`ventasARecibir`). ⛔ Se decide ni se cierra en el panel: el botón abre su pantalla (`onIr` en `Erp.tsx`: la venta, Stock ›
A recibir, o `/postventa?tab=reclamos`). Si una fuente no se lee, la lista sale igual con «No se pudo leer: …» (`faltan`). Sus códigos
del Correo usan la misma lectura (caché en memoria 2 h, ⛔ se guarda). Vista `posventa-correo` (GET, sólo lectura): lee un código
mientras se tipea en «Nueva incidencia». La pantalla sigue la maqueta v3 (`erp-monitor/panel-posventa/diferencias-maqueta-21dic.md`).
🎯 **«Producto no encontrado» (Bruno 29-dic; maqueta en el artifact de Ventas, `GnSR6WsB4oi6w1i2bJzmUS`)**: lo que la preparación marcó «No
encontrada» y era de un pedido se ve en la ficha de la venta (`NoEncontrado.tsx`) y en «Para revisar»; lo resuelve el Local. Regla
`lib/erp/no-encontrado.core.js`, servidor `api/_erp-no-encontrado.js`. 🔑 ⛔ se guarda: sale de leer `repo_armado` contra la venta, y se cierra
sola (escaneado después, pedido armado, producto cambiado o eliminado, venta cancelada). Sólo se guardan «Marcar encontrado» y «Marcar
avisado», en `alertas` con `tipo = 'pedido-no-encontrado'` y «sin aviso» (⛔ sale en la bandeja, el contador ni el mail). 🔑 El stock: cambiar,
eliminar o cancelar desde ahí con «Sin stock» ajusta en el DEPÓSITO, ⛔ en la ubicación de la venta (Bruno 29-dic: «si la reposicion viene del
deposito, el ajuste es en el deposito»), y sólo si así queda en 0 (`seAjustan`); con más unidades en el sistema, o si ya se contó, lo ve
Administración. «Verificar stock» queda SIEMPRE («si aparece hay que venderla tambien»): el automático (`ref` `no-encontrado:…`) ⛔ la cierra
(`cierresPorAjuste`). Si el servidor ⛔ puede confirmar la incidencia, ⛔ hace nada. ⛔ Cubre: un pedido SIN PAGAR (todavía ⛔ hay venta) ni un cambio con envío (`CB-…`).
🔑 **El Correo, con DOS consultas** (medido 21-dic): la pieza `HC-#########-AR` va por `action=ondnc` (trae la historia siempre); el código
largo de Tienda Nube por `action=ecommerce` (sólo si Envío Nube vinculó el HC: en el #7632, ⛔). Con Correo el código es obligatorio salvo
«Sin código todavía» (queda en rojo, «Falta el código»). Andreani ⛔ se consulta: abre su página (`/envio/<n>`). La lectura se refresca al
abrir la pantalla, de a 6 y a lo sumo 24, si pasaron 2 h (`HORAS_LECTURA`); «Demorado» = 7 días sin un paso nuevo.
🔴 **⛔ Mueve stock ni plata**: «Recibir», «Entregado», «No volvió» sólo cierran la incidencia. Permisos: `posventa-ver` (la lista) y
`posventa-cargar` (cargar, el código y los productos; Bruno 30-dic) = Local, Depósito y Administración; `posventa` (cerrar a mano) = Administración. Test `erp-posventa`.
- 🎯 **Mayorista, sólo en Stunned (Bruno 28-dic: «armar todo como si fuese un punto de venta»; maqueta https://claude.ai/artifact/BHScHovkjTyZdyxkCJoq3C)**:
`components/erp/mayorista/` (`MayoristaStunned` arma; `PuntoDeVenta`, `Cobro`, `ListaPedidos`, `FichaPedido`), puerta `api/_erp-mayorista.js`, núcleo
`lib/erp/mayorista.core.js`; guarda el motor (`motor/pedido/`, sql/136 en la base de Zattia). El ítem del menú lleva `linea: 'stunned'`.
🔑 ⛔ Es la mayorista de BDI (`api/_erp-pedido.js`, panel de WhatsApp): sin packs, ofertas ni escala; el precio es el de la lista `mayorista` y lo pone el
SERVIDOR. Sin precio cargado, el producto se ve y ⛔ se vende.
🔑 El pedido sale de las DOS ubicaciones, primero Depósito: «de dónde sale» viene por renglón (`sale_de`), ⛔ de la cabecera de la venta (dice `local` siempre).
🔑 **El descuento ⛔ existe en el motor**: baja el precio de cada renglón, y el % con los precios de antes queda en `contacto.descuento`. Al leerlo se verifica
renglón por renglón (`descuentoDe`); si no cierra, vale el precio del renglón y el % ⛔ se muestra.
🔴 Guardar y cobrar son DOS pasos: si el pago falla, el pedido ya está y se abre su ficha diciéndolo. Un pago sin respuesta se busca por su `ref` antes de decir que no
entró (`cobrarPedidoMayorista`). Guardar es idempotente por `clave`; si el total que se ve ⛔ es el del servidor, 409 `PRECIOS`.
🔴 Con factura ⛔ se cambia ni se anula. Despachar frena sin pagar, salvo cliente con cuenta corriente (se habilita por CLIENTE, vale también en Zattia).
🔑 **La reserva del catálogo vence a las 48 horas, sin contar sábado, domingo ni feriados** (Bruno 28-dic): `api/_erp-mayorista-vencer.js`, cron cada hora. Sólo pedidos `catalogo` sin
ningún pago, sin preparar, sin cuenta corriente y sin factura. Un día antes sale un mail (a Bruno; `MAIL_MAYORISTA_A` lo cambia) y ahí se FIJA cuándo vence
(`contacto.vencimiento`): 🔴 sin mail ⛔ se anula. Reglas en `lib/erp/reserva-mayorista.core.js`, tests `erp-mayorista-vencer`. Los feriados salen de `lib/calendario/fechas.core.js` (más Navidad, que allá es comercial).
🔑 **Se prepara en el DEPÓSITO** (Bruno 28-dic): lo que está en el Local viaja por Reposición (`docs/secciones/reposicion.md` § Mayorista de Stunned) y el pedido se
publica a Logística recién cuando está todo allá (motor: `lib/pedido/camino.mjs` y `pase.mjs`, sql/137 `a_logistica_en`). La ficha dice cuánto falta: en el Local, en
camino y sin stock (`delLocal`). Lo que entra al Depósito (una tanda estampada) lo toma solo el pedido más viejo. Cuando el Depósito termina, un mail a Bruno, que hace
la etiqueta: `api/_mayorista-local.js`, cron `tarea=avisos` cada 10 minutos.
Configuración, ⛔ código: a qué cuenta va el cobro (`ruta_cobro`, canal `mayorista`) y el redondeo. Permiso `mayorista`: VACÍO = sólo Admin, hasta definir quién lo atiende y
que Darío vea las palabras. Tests `erp-mayorista-stunned*`; de punta a punta contra un Postgres local, `scripts/probar-mayorista-stunned-pg.mjs`.

## Pendiente

Factura A en la masiva (en la Caja ya está) · NC PARCIAL (la del cambio) · los datos del emisor para el PDF · reabrir un mes ·
en producción: certificado, PV nuevos (contador) y las dos variables.
- 🔑 **`erp › Ventas › Gastos`** (🎨 27-oct, Resto; sólo admin; `components/erp/ventas/GastosErp.tsx`, núcleo `lib/erp/gastos.core.js`, tests `erp-gastos-pantalla` y `erp-gastos-ui`): los gastos COMERCIALES del
  período (comisiones de plataformas, impuestos, otros) sobre `vista=gastos` y `registrar-gasto`. Abre en «De prueba» (como Cobros). Tiles: total, comisiones (cuánto salió solo y cuánto a mano), costo de TN, costo de envío (motor sql/067: `shipping_cost_owner` de cada pedido con venta, en su renglón y dentro del total; lo que paga el cliente es venta), impuestos, otros. Inicio › Resultado comercial muestra cada gasto en su renglón (`renglonesDelResultado`). La comisión de Mercado Libre es lo que ML cobró en cada orden (motor sql/068, `sale_fee`), ⛔ una tasa; la orden sin ese dato ⛔ suma y se avisa (`ordenesMlSinComision`).
  La comisión automática llega SUMADA del motor ⇒ es UNA fila («Comisiones de plataformas de todos los cobros del período»), ⛔ renglón por venta como dibujaba el v8; los cargados a mano, una fila cada uno.
  Si `cobrosSinComision` > 0 lo dice arriba: esas comisiones NO están en el total (la tasa se carga en Configuración › Rutas). «Nuevo gasto» pide confirmar (es inmutable) y acepta monto con
  signo menos para corregir uno de más. ⛔ «Cambios y devoluciones» como gasto automático (el v8 lo dibuja): el motor todavía no lo calcula.
- 🔑 **`erp › Inicio` resta los gastos**: debajo del resultado comercial, «Gastos comerciales» y «Resultado después de gastos comerciales» (= margen bruto − gastos REALES del ERP del mismo mes;
  ⛔ los de prueba, que son de ventas que Gestión Nube no tiene). Con 0 gastos reales dice que el resultado es antes de gastos.
- 🎨 **Contadores rojos del menú y las pestañas (§9)**: `lib/erp/contadores-erp.ts` (`useContadoresErp`, núcleo `contadoresDe`) — Stock = productos en negativo, Productos y precios = productos sin costo, los MISMOS números de «Para hacer» de Inicio (`contarVistas`). Sin nada para hacer no hay contador (⛔ un 0 rojo) y una lista que no se lee no inventa el número. `Erp` se remonta al cambiar de sección ⇒ el resultado vive en el módulo, por marca, 2 minutos. Falta: Ventas y Diferencias (necesitan una lectura barata que hoy no hay: la lista de Ventas tarda ~9 s).
- 🔑 **Gastos › «Envío de una devolución»** (27-oct, Bruno): el envío de vuelta lo paga el vendedor por ley ⇒ es un gasto de vender. Se carga en «Nuevo gasto» con ese tipo; sale como tipo `otro` con el detalle «Envío de devolución · …» (⛔ tipo nuevo en el motor: no hizo falta migración).
