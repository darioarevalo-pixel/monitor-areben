# Caja — ficha de sección

Sección `caja`, área `local`, **Zattia y BDI** (V4, 12-oct-2026). El POS propio del local: se escanea, se cobra por cuenta
con su descuento, sale el vuelto y el ticket, y la venta queda en Gestión Nube con su número, en la
cuenta de cobro y bajando el stock. Reemplaza al POS de GN (`/ventas/pos`), que ⛔ muestra el stock
en el pedido, ⛔ tiene vuelto y ⛔ guarda el mail sin dar de alta al cliente (decidido el 3-oct-2026).
El plan completo, por fases, vive afuera del repo: `~/Documents/reunion-gerencia/2026-10-03-POS-plan-v1.md`
(v1) y `2026-10-04-POS-plan-v2.md` (v2).

## Dónde vive

`components/caja/CajaPOS.tsx` (el POS, `/pos`) · `components/caja/Caja.tsx` (la pestaña: el
informativo del turno) · `components/caja/partes.tsx` (lo que comparten) · `lib/caja/` (`core.core.js` el cobro, `gn.core.js` la respuesta de
GN, `enviar.core.js` el envío compartido con la cola, `ticket.ts` el papel, `cliente.ts`) ·
`api/_caja.js` por `?recurso=caja` · tablas `caja_*` en la base de CADA marca (Zattia: la suya; BDI: la
del monitor) (`sql/migrate-caja*.sql`, las 10 corridas en las dos) · respaldo de la cola `scripts/caja-reintentar.mjs` +
`.github/workflows/caja-reintentar.yml` · tests `tests/caja-*.test.ts`.

## ⛔ Lo que comparte con otras secciones

- **El precio es el de Etiquetas** (`construirPrecios`, `lib/etiquetas/core.ts`): la Caja cobra lo
  que dice la etiqueta colgada, y la cajera lo puede cambiar. Tocar esa regla cambia lo que se cobra.
  🔴 **Stunned (SKU `STU…`) cobra SÓLO lo de SU Tienda Nube** (store 7516263, con la oferta; ⛔ la lista
  de GN, ⛔ la feria; sin la prenda en su tienda, sin precio) — Bruno, 16-oct. La regla por línea vive en
  `lib/caja/precio.ts` (POS y tótem). Antes le pasaba el índice de Zattia y cobraba la lista: la REMERA
  S-MAIL GREY salía $31.490 con la etiqueta en $22.090 (25 de 40 productos de Stunned en oferta).
  🔑 **Salvo el precio LOCAL cargado en el ERP** (Bruno, 28-oct: «el precio en local igual al de Tienda Nube o
  distinto»): la config de la Caja trae `stunned_local` (la lista `local` del motor, SÓLO las filas cargadas,
  `preciosLocalStunned` en `api/_caja-motor.js`) y `precioDeCaja` cobra ESE en el POS, el tótem y `erp › Cambio`.
  Lo que no está cargado sigue a TN. Si ⛔ se puede leer, la Caja cobra lo de TN y lo AVISA (`stunned_local_error`).
  🔴 **La prenda nacida HOY en el ERP** (Drop 3, 4-dic: «escaneo y no anda») ⛔ está en el espejo `productos` hasta la
  noche ⇒ sin producto ⛔ había precio. `precioSinEspejo` cobra el local cargado igual (sin foto ni categorías de TN).
  🔴 **Y la prenda de Stunned EN OFERTA en su tienda paga 10 % en efectivo Y en transferencia** (Bruno,
  26-oct: la STND SALE está a ~1,07× el costo y el −15 % del efectivo la dejaba abajo). `PCT_OFERTA_DE_LINEA`
  en `core.core.js`; la pantalla marca `oferta` en el renglón (de `precioDeCaja`, `enOferta` de su TN) y
  `pctDeCuenta` pesa el % por prenda en la MISMA cuenta de GN. ⛔ toca las cuentas de feria de Zattia (0 %) ni
  débito/crédito. ⚠️ Es POR OFERTA y **sólo para el DROP 1** (la lista `productos`; Bruno, 30-oct, Cyber Monday): el drop 2 en
  oferta paga su cuenta, 15 % efectivo / 10 % transferencia.
- 🔴 **VENDER LO QUE EL ERP DA SIN STOCK PIDE EL PIN** (Bruno, 2-nov; `lib/caja/pin-venta.core.js`): en una línea que ya cortó (Stunned; Zattia desde
  su corte; BDI más adelante), `confirmar` mira el libro ANTES de guardar. Si falta, 409 `sinStock` ⇒ `ModalSinStock`; con el PIN, el servidor arma `autoriza`,
  lo guarda en el `payload` y el motor anota `detalle.contar` (se ve en «A contar»). Se pregunta antes porque la venta por transferencia llega al ERP más
  tarde, sin nadie delante ⇒ `VENTA_SIN_NEGATIVOS` ⛔ se carga. Sin poder leer el libro ⛔ frena. Los cambios ⛔ pasan por acá.
- 🔴 **EL % POR CAMPAÑA** (Bruno, 1-nov, Cyber Monday de Zattia): `reglas.pctCampanias` (`[{ campania, nombre, efectivo, transferencia }]`, por
  `bajadas`, sin pantalla todavía) hace que las prendas de esa campaña de Liquidación paguen ESE % en efectivo y transferencia, a la cuenta
  NORMAL de GN. `reglasDeHoy` lo resuelve a `pctDePrendas` (producto → %), con los ítems `confirmado` Y `aplicado` (la de Zattia tiene todo
  `confirmado`: el precio lo escribió CYBER MONDAY ONLINE); si ⛔ se puede leer, la Caja ⛔ cobra. `pctDeCuenta` pesa el % por importe.
  🔴 **⛔ lo dice la pantalla** (a diferencia de `oferta` de Stunned, acá mentir da MÁS descuento): la que quedó abierta con otras reglas se
  frena con el 409 de «Recargá la Caja». `debito` es opcional: los 253 del Cyber van con `debito: 0` (Bruno, 1-nov), sin cargarlo paga su cuenta. Crédito sigue con su cuenta. 🔴 Sólo sin reglas comerciales (`comerciales` null): si se
  prenden, el % sale de las reglas y esto ⛔ corre. El cambio con una de estas prendas entre lo nuevo ⛔ se cobra (como la feria).
- 🔴 **LA CAMPAÑA QUE MANDA EL PRECIO** (Bruno, 1-nov): `reglas.precioCampanias` (ids, por `bajadas`, sin pantalla) ⇒ `precioDeCaja` cobra el precio
  ESCRITO de sus ítems `aplicado` (`preciosDeCampania`), ⛔ el cruce por nombre con TN, y la prenda sigue pagando el % de la forma de pago (⛔ es
  feria). Por qué: `matchTn` le prestaba a CINTO 4 el precio de CINTO OUT ($13.890 con etiqueta $6.690) y 6 accesorios fuera de TN caían a la lista de GN.
  🔑 `reglas.preciosFijos` (`{ producto: precio }`, por `bajadas`, sin pantalla; `{}` los saca) carga a mano los que ⛔ están en TN y por eso la campaña
  ⛔ pudo aplicar (8 accesorios del Cyber de BDI, 1-nov); ganan a la campaña y se descargan a mano.
- 🔴 **EL % DE LA FORMA DE PAGO PUEDE SALIR DE `erp › Reglas`** (parte 3 de las reglas comerciales, 17-oct). Si la marca
  prendió «la Caja cobra con las reglas», `reglasDeHoy` (`api/_caja-reglas.js`) pone `reglas.comerciales` (la COPIA de
  `regla_comercial` guardada en `caja_config.reglas.reglasComerciales` + la Agenda leída + de qué campaña es cada producto)
  y `cobro()` / `baseParaMonto()` sacan el % de ahí (`pctDePago`), ⛔ de `reglas.cuentas`. **La cuenta de GN y el reparto
  NO cambian** (`pagosDeMedio`, `exigirFeria`, `exigirCuentas`): la cuenta es A DÓNDE va la plata; la regla, CUÁNTO.
  Cada prenda lleva la regla que gana en ella y el pago el % PESADO por importe («jeans −20 %» + resto −15 % ⇒ UN pago a
  la cuenta de efectivo, ⛔ dos pagos a la misma cuenta). La cuenta de la promo de crédito = «tarjeta del banco de la
  Agenda»; la de 6 cuotas = 6 cuotas. Una regla «no se acepta» en una prenda que ⛔ es oferta FRENA el cobro con el
  porqué (la pantalla ⛔ la separa sola). Lo que se DICE en la tarjeta de cada forma de pago y en la banda de promos sale
  de `pctDeMedio`. 🔴 Si la Agenda o Liquidación ⛔ se pueden leer con la llave prendida, la Caja ⛔ cobra (como la feria).
  Apagada (o sin la clave) es exactamente lo de antes. Oráculo: re-cobrar las ventas de las cajeras ⇒ 127/127 iguales.
- `lib/gn/inventario-vivo.core.js` es también de `api/_inventario-vivo.js` (los Conteos).
- `lib/rollo80.ts` es también del ticket y el recibo de Envíos.
- 🔑 **Los avisos de MP (954, 13-dic) entran por esa misma lectura**: un pago avisado aparece en `pagosDelDia` antes que en la
  búsqueda; ⛔ cambia ninguna regla del cruce. Ver `docs/secciones/pagos-recibidos.md`.
- **La transferencia se cruza con la MISMA lectura de Pagos recibidos** (`pagosDelDia` de
  `api/_pagos-recibidos.js`, `cruzarTransferencia` de `lib/pagos-recibidos/core.core.js`): cambiar
  qué cuenta como pago allá cambia qué confirma una venta acá.

## Reglas que el código no dice
- 🔑 **La DIFERENCIA de un «Cambiar producto» (dic-2026, ficha en `erp.md`) se cobra desde Areben Gestión, ⛔ desde la Caja**, pero en efectivo cae en el
  cajón del día en que se cobró (renglón propio del cierre, `diferenciasEnEfectivo`; la que cobró Logística ⛔). Sus pagos de Mercado Pago
  ⛔ se ofrecen para otra venta (`pagosParaCruzar` los excluye).
- 🔑 **FACTURAR DESDE LA CAJA (Bruno, 22-nov; maqueta aprobada https://claude.ai/artifact/R6Pgxdw9h62d7E6QvzYsV8)**: «Facturar» en la
  tarjeta de la última venta y en Ventas (lista y resumen), SÓLO con la venta `en_erp` y ⛔ en un cambio, con el permiso `facturar-venta`
  (`usePuedeErp`). Abre `components/caja/FacturarVenta.tsx` = la MISMA factura a pedido de Areben Gestión (`FacturaCaja` con
  `cajaInicial`: la ficha se lee por `caja_venta.id`, `vista=venta&caja=1`), ⛔ una copia. 🔑 **Primero se vende, después se factura.**
  🔑 **La clienta ANTES del CAE**: B con DNI/CUIT + nombre, o A ⇒ `guardarCliente` + `editarVenta(cliente_id)` (`fichaDeLaClienta` en
  `api/_erp.js`); si la ficha ⛔ se guarda, la factura ⛔ sale. Tests `caja-facturar-clienta`, `caja-ultima-venta`.
- 🔑 **El CAMBIO en el POS (modo «⇄ Cambios», Bruno, 27-oct; nació para Stunned)**: botón en la cabecera (con alguna línea en `erp_lineas`), banda con
  «1 Lo que devuelve ▸ 2 Lo que se lleva». **Todo el estado y las cuentas viven en `components/caja/useCambio.ts`**, el MISMO que usa
  erp › Caja › Cambio (`CambioCaja.tsx`): ⛔ copiar reglas ahí. Tres orígenes de lo devuelto: venta del ERP, venta de Gestión Nube
  (`vista=venta-gn-cambio`: el servidor pone lo pagado) y **sin ticket** (precio de la cajera + PIN de la encargada, que el servidor
  verifica ⛔ armado en el navegador). Con venta, `exigirDevolucion` frena devolver de más contando lo ya cambiado; el total se calcula
  en el paso 2 (en el paso 1 el pie sólo dice «Devuelve»). El saldo de la clienta se lee con la línea del cambio (`lineaDelCambio`), y el modo
  (prueba o real) lo da la venta del ERP; venta de GN y sin ticket son siempre REALES.
  🔴🔑 **Venta de GN y sin ticket van POR EL CORTE de la línea (`erp_corte`), ⛔ «sólo Stunned» con `CAJA_STUNNED_PRUEBA`** (tanda 2 de
  la Caja por corte, 1-nov): la marca del cambio = la línea de lo devuelto Y de lo que se lleva, **del PRODUCTO** (`lineasDePrendas`,
  la misma que la venta), permitido sólo si cortó (`marcaDelCambio`, `lib/caja/corte-caja.core.js`); `prueba: false`. Así BDI cambia
  desde el 15/16-nov una prenda comprada en GN antes del corte (30 días de política). `venta-gn-cambio` deja sólo los productos de
  las líneas cortadas de esa base, cada uno con su `linea`; el «ya cambiado» se cuenta por esas líneas y sólo lo real. Mezclado ⇒ 400.
  La pantalla pide con `erp_lineas` (y el PIN, el saldo y la venta de GN, con la base de la Caja). Tests: `erp-cambio-corte`. Las piezas de pantalla: `partesCambio.tsx`. Tests: `caja-cambio-suelto`, `caja-pos-cambios`.
  🔑 **Un cambio con productos de VARIAS ventas del ERP** (Bruno 7-dic, «el punto intermedio»): con algo ya devuelto de una venta del
  ERP, «Agregar otra venta» (POS: el botón de la banda; ERP › Caja › Cambio: al lado de «Volver a las ventas») SUMA otra (`unirVentas`,
  origen `varias`). Cada producto va con la línea de SU venta (`linea_origen_id`): el motor pone lo PAGADO, cuenta lo ya cambiado por
  línea y las bikinis contra su venta; el cambio ⛔ se cuelga de ninguna (`venta_original_id` null, `detalle.cambio_de.ventas`), ⛔ PIN,
  ⛔ migración. Una marca, ⛔ de prueba, ⛔ con Gestión Nube ni sin venta. Lo que queda a favor va como SALDO (como el suelto). La ficha
  de cada venta lo cuenta por la línea. 🔑 **La venta con su PROPIA factura ⛔ se suma** (Bruno 7-dic: «se cambia sola», su cambio lleva la NC
  contra esa factura; pantalla `unirVentas` y servidor); el cambio de varias se factura en el LOTE del mes (cobro del cambio + saldo que deja). Tests:
  `erp-cambio-varias` y `test/venta-pg.mjs` § 7c del motor.
  🔑 **El cambio es a precio de LISTA, a los dos lados** (Bruno, 28-oct): de una venta de GN, `listaEnGN` (`unit_price`, ⛔ lo
  pagado con el descuento del efectivo); de una del ERP, el importe de la línea (el descuento de la forma de pago va en los pagos).
  🔑 **Al registrarse sale el COMPROBANTE con el MOLDE DEL TICKET DE VENTA** (Bruno, 28-oct): `useCambio` lo arma
  (`hecho.comprobante`, ANTES de vaciar la pantalla) y `ticketDeCambio` ⇒ `armarTicket`; lo que vuelve va en renglones
  NEGATIVOS y donde la venta dice TOTAL dice SIN DIFERENCIA / DIFERENCIA A COBRAR / SALDO A FAVOR. Queda la MISMA tarjeta
  de «Última venta» («Cambio #N · en el ERP»): «Reimprimir ticket» = el comprobante, «Ticket de cambio» = el de regalo de lo
  que se lleva. ⛔ Lo imprime sólo el POS; erp › Caja › Cambio todavía ⛔.
- 🔑 **La FALLA en el POS (estado «Falla», Bruno 25-nov; pantallas cerradas en https://claude.ai/artifact/UogoxRzVs9iPMMHNak1Kdt)**: botón «Falla»
  en la barra (PC y el menú del celular), con el permiso de cargar una falla (alguna de `SECCIONES_POSTVENTA`, el mismo de `api/_fallas.js`).
  Es la MISMA venta en otro estado (`bor.falla`, viaja con el carrito): se escanea normal, el TOTAL da $0 y «Registrar falla» reemplaza a
  «Continuar al cobro» — ⛔ cobro, ⛔ comprobante, ⛔ mail, ⛔ descuento, y la pantalla de la clienta ⛔ la ve. Se entra con el pedido VACÍO
  (lo escaneado es una venta). Cada renglón va por el camino de «+Cargar falla» (`registrarFallaPOS`, `lib/caja/falla-pos.ts`):
  `crearFalla` + `registrarVentaGN` (en una línea cortada, el ajuste «Fallado» del ERP). 🔴 **De dónde se descuenta lo decide el STOCK**
  (`ubicacionDeFalla`, ⛔ `'local'` fijo). 🔴 Si cargó y ⛔ descontó, el renglón queda con `fallaId` (⛔ se saca, ⛔ se sale de falla) y el
  reintento sólo descuenta. Tests `caja-falla-pos`, `caja-pos-falla`.
- 🔑 **Publicidad con PIN (Bruno, 22-dic)**: la persona y el monto A MANO piden PIN de la encargada y motivo en BDI y Zattia (el servidor lo
  exige: 400 `pidePin`); queda en `a_mano.publicidad` y en la nota. En BDI trae el canje de fundas: reglas en `docs/secciones/canjes.md` y
  `lib/caja/canje-fundas.core.js`, tests `caja-canje-fundas`. Las bikinis de Zattia ⛔ cambian.
- 🔑 **PUBLICIDAD en el POS (estado «Publicidad», ⛔ «Canje»; Bruno 25-nov)**: la MISMA venta con la persona (nombre, DNI o @instagram) y lo
  que tiene a favor (`bor.publicidad`). Las cuentas, en `lib/caja/publicidad.core.js` (pantalla y servidor): lo a favor ES el descuento
  a la venta en pesos (`descuentoDePublicidad`, cortado en el subtotal), reemplaza al descuento a mano y a la promo de compra (con los dos
  ⇒ 400), y la diferencia se cobra como una venta (con el % de la forma de pago). 🔑 **Si cubre todo, total $0 SIN pagos**
  (`cobroConPublicidad`: `cobro()` ⛔ deja un pago en $0): «Registrar publicidad» en lugar del cobro; con pagos ⇒ 400, y sólo si el ticket
  va al ERP (a GN ⇒ 400; el `payload` va `{ publicidad: true }`, es NOT NULL). 🔴 **⛔ es descuento a mano**: `a_mano.venta` = 0 y
  `a_mano.publicidad` = { persona, a_favor, usado, sobra } (⛔ migración); al ERP va en `detalle.publicidad` (`entradaDelMotor`); el ticket
  dice «A favor de [persona]». Lo que sobra se ve en la pestaña Caja › «Publicidad con saldo» (`action=publicidad`, `conSaldo`, 120 días),
  sólo para mirar: lo organiza quien acordó el monto. Persona y monto A MANO: lo automático con Canjes es otra tanda (Bruno, 25-nov).
  ⚠️ El mail del ticket (`areben-mailer`) todavía dice «Descuento en la venta». Tests `caja-publicidad`, `caja-pos-falla`, `caja-handler`.
  🔴 **El botón de cobrar a la vista (16-dic)**: el alto del pedido descontaba 56 px fijos de cabecera y con la franja de Publicidad
  «Continuar al cobro» quedaba debajo del borde de la pantalla. Con Publicidad se descuenta lo que mide de verdad lo de arriba
  (`useAltoDeArriba` ⇒ `--pos-arriba`); la venta común, Cambios y Falla siguen con los 56 px. La franja va en un renglón y el aviso
  dice qué falta (`faltaEnPublicidad`). El mail del pie queda igual en todas las vistas (Bruno, 16-dic). Test `caja-pos-publicidad`.
- 🔑 **LO ACORDADO DE CANJES EN LA PUBLICIDAD (bikinis; Bruno 1/2-dic, para el evento del 4/12)**: «al poner el nombre, que traiga solo lo
  acordado». Bruno eligió: las invitadas se cargan en **Cupones › Canjes** (canje de la marca, tope por **unidades**) y lo acordado es una
  **cantidad de bikinis**. En la banda de Publicidad, al escribir el nombre, @ o CJ- salen los canjes de la marca en `enviada|acuerdo|preparando`
  sin entregar (`action=canjes`, `api/_caja-canje.js`, base MAESTRA). Elegido uno, la pantalla manda sólo `{ canjeId }`: el SERVIDOR pone la
  persona («Nombre (@ig) · CJ-0123») y lo a favor = lo que valen en ESTE ticket las N bikinis más caras (`aFavorDeCanje`, sobre el importe con
  promos, una bikini = sus partes con la misma `conjunto.variant_id`). Sin bikini en la venta ⇒ 400. Lo que no se lleva ⛔ queda a favor (sobra 0).
  Con la venta guardada, el canje queda **entregado** (`entregarCanjeEnPos`: `en_curso`, pasos cerrados, `gn_venta_number` = N° del ERP, sólo si
  `entregado_at` sigue null; ⛔ mueve stock: lo descontó la venta). Si falla, la venta sigue y la pantalla avisa. `a_mano.publicidad` suma
  `canje_id`, `bikinis`, `lleva`. 🔴 En el POS ⛔ se dice «canje» (test de términos): «lo acordado».
- 🎯 **«ERP sin CG; GN igual» (Bruno, 10-nov):** la venta de una línea en el ERP (`entradaDelMotorErp`, `reglas` OBLIGATORIO) anota el pago a
  «Transferencia CG» (Caja Gerencia: 20595 Zattia/Stunned, 20597 BDI, salen de `opciones`/`transferenciaFija`/`titulares`, `cajaGerencia`) como la
  «Transferencia» de Areben (`titulares.areben`); adónde fue la plata lo dice la cuenta REAL (la ruta del medio). `caja_venta.pagos` y lo que va a
  GN ⛔ cambian, ni la copia de PRUEBA. 🔴 Apagar la cuenta CG de una línea (`activa=false`) recién DESPUÉS de este código y de su corte: si no, el
  motor contesta `CUENTA_DESCONOCIDA`. Tests: `caja-sin-cg`.
- 🔑 **La Caja ENTERA en el ERP (BDI desde su corte, la primera; 11-nov)**: `resumen.soloErp` (`todoEnErp` al abrir la caja) ⇒ el
  cierre ⛔ nombra a GN («Consultar cobros del ERP», ⛔ «+ cobrado en Gestión Nube»). Los pedidos web del ERP son «Pedidos web (ERP)»,
  ⛔ «de Stunned». 🔴 **La rechazada que iba al ERP (`destino = 'erp'`) ⛔ se «carga a mano en GN»** (quedaba `en_gn` y el ERP ⛔ la
  tenía): 409 y sin botón; la descarta un admin y se carga por ERP › Ventas. Nunca pasó (0 rechazadas en las dos bases).
  Tests: `caja-textos-corte`, `caja-handler` («iba al ERP», «ENTERA en el ERP»).
- 🔑 **La venta del ERP (Stunned) lleva SU número** (`erp_numero`): `numeroDeLaVenta` = `gn_number ?? erp_numero`, en el ticket,
  la «Última venta» y la lista de Ventas («En el ERP»; ⛔ en Provisorias). Sin número todavía: «pendiente en el ERP», ⛔ en GN.
- 🔴🔑 **A DÓNDE VA EL TICKET LO DECIDE EL CORTE DE SU LÍNEA (`erp_corte`), ⛔ una llave** (Bruno 31-oct: «obvio, el día que sea
  el corte la Caja tendría que mandar al ERP las ventas de BDI y las de Zattia»). `lib/caja/corte-caja.core.js` sobre la regla de
  `lib/erp/corte.core.js` (la de conteos, fallas, canjes y `crear-venta`). Stunned desde el 28-oct, BDI 15/16-nov, Zattia 23-nov;
  sin fila de corte ⇒ GN + la copia de prueba al motor, como siempre. Reemplazó a `CAJA_STUNNED_ERP` y `CAJA_STUNNED_PRUEBA`.
  - **La línea sale del PRODUCTO** (`productos.sku`, proveedor de respaldo, y el SKU `STU` de la variante), ⛔ del `linea` de la
    pantalla; queda en `caja_venta.renglones[].linea` y de ahí sale la MARCA de la venta en el motor (`marcaDeVentaErp`; las filas
    de antes, sin línea, eran de Stunned). Lo que va al ERP es REAL (`prueba: false`).
  - **Sin poder leer los cortes ⇒ 503 y la venta ⛔ se guarda** (⛔ se elige camino a ciegas). Para que una caída corta del motor
    ⛔ frene el local, `api/_caja-corte.js` guarda la última lectura buena (5 min; las filas son inmutables). En frío y sin base, frena.
  - Un ticket es de UNA marca: mezclado con alguna línea en el ERP ⇒ 400 «cobralas por separado» (también después del corte de Zattia).
  - **Cierre**: los pedidos web cobrados en el local salen del ERP para cada línea cortada (`cobrosERPDelTurno`), y si TODAS las
    líneas de la Caja cortaron antes de abrirla ⇒ ⛔ se le pregunta a GN (`todoEnErp`: el día que se apague, leerlo frenaría el cierre).
  - **Stock**: de una línea cortada sale del LIBRO (`stockDelLibro`, `fuente: 'erp'`; en BDI el depósito es `deposito_minorista`),
    ⛔ de GN en vivo: la venta del ERP ⛔ baja GN y el POS decía «ÚLTIMA» con el local en 0. Si el ERP ⛔ contesta, el espejo con el motivo.
  - La pantalla recibe `erp_lineas` en la config. Tests: `caja-corte`, `caja-handler` («a dónde va el ticket»).


- 🔴 **LA PRENDA REPETIDA (Bruno, 14-oct)** — en GN se escaneó dos veces la prenda devuelta en un cambio:
  descontó de más y el stock quedó con +1 que ⛔ existe. Las reglas viven en `lib/caja/repetida.core.js`.
  **Venta**: escanear (o elegir de la lista) una prenda que ya está ⇒ ⛔ se suma: pregunta «¿se lleva otra?»,
  con el foco y el Enter en **«No, era la misma»** (el Enter del lector que disparó dos veces cae ahí) y
  Escape = No. Confirma la cajera con un toque. ⛔ Preguntan el «+» del renglón ni lo que vuelve solo al
  pedido. Lo contestado queda en `caja_venta.renglones[].repetida` `{ si, no, en }` (⛔ migración).
  🔴 La cuenta va en un `useRef` que `agregar` suma AL INSTANTE: con `bor`, las dos lecturas del lector
  veían «0 en el pedido» y entraban las dos. **Cambio** (lo arma la sesión B en `erp › Caja`): con ticket,
  `exigirDevolucion` **BLOQUEA** devolver más de lo que esa venta vendió, contando cambios anteriores
  (⛔ se confirma: esa prenda ⛔ viene de esa venta); sin ticket, pregunta con **PIN de encargada**.
- 🔑 **La venta va TAMBIÉN al motor del ERP** (opción (a), Bruno 14-oct: después del ERP GN desaparece).
  La que llega a GN (`en_gn`) se anota con `registrarVenta` en `prueba: true` (⛔ mueve el libro, que todavía
  cuenta la Caja desde `caja_venta`) desde la fila guardada (`lib/caja/motor.core.js`, `api/_caja-motor.js`).
  🔴 **⛔ frena a la cajera**: si el motor falla, log `[caja→motor]` y la sube el repaso de `reintentar-pendientes`
  (cada 3 min, últimos 3 días). Sin `DATABASE_URL_BDI`/`_ZATTIA` en Vercel ⛔ está prendido: cargarla (URL del
  rol `motor`, puerto 6543) ES prenderlo. Techo 4 s por venta.
- 🔴 **El dinero se calcula DOS veces con el MISMO núcleo**: la pantalla para mostrarlo, el servidor
  para mandarlo. Si el total que vio la cajera ⛔ coincide ⇒ 409 y ⛔ sale nada a GN.
- 🔴 **En el `POST /ventas`, `items[].discount` son PESOS; en las ventas del POS de GN, %.** Medido
  con ventas reales (#30046/#30047). Cualquier lector de ventas tiene que mirar `integration_source`.
- 🔴 **GN ⛔ acepta descuento negativo** ⇒ el redondeo PARA ARRIBA se suma al `unit_price`, y en el
  ticket se llama «Recargo por redondeo» (Bruno, 4-oct). El recargo de la OFERTA con tarjeta viaja igual:
  el total pasa la lista y lo que sobra se suma al `unit_price` (`armarVentaGN`).
- 🔑 **El id de la venta es el `integration_id` de GN, nace con el carrito y vive en el
  `localStorage` con él.** Reintentar con el mismo id ⇒ GN contesta 409 = «ya está». Se renueva sólo
  cuando el servidor contestó: renovarlo antes de saber es la forma de duplicar una venta.
  🔴 **El mismo id con OTRO pedido ⛔ es un reintento (auditoría A1, 11-oct)**: `mismaVenta`
  (`core.core.js`) compara lo que MANDÓ la pantalla —total, prendas (producto, talle, cantidad, precio) y
  cuentas— contra la fila, ⛔ recalcula. Distinto ⇒ 409 `yaCobrada` con la venta guardada: el POS la pone
  en «Última venta» para reimprimir y deja el carrito con un id nuevo. El borrador anota `enviado`, y
  «Vaciar pedido» renueva el id sólo si con él ⛔ se mandó nada. El ticket sale de la FILA guardada, ⛔
  del carrito.
- 🔑 **Con GN caído se cobra igual**: el ticket sale con el número provisorio (8 letras del id) y la
  venta queda en el cartel rojo de Pendientes. 🔑 **La reintenta el POS, cada 3 min mientras está
  abierto** (`reintentar-pendientes`, auditoría E, 11-oct): de a 2 por vuelta (techo de 30 s), las que GN
  ⛔ rechazó y las tocadas hace menos de 2 min ⛔ (`pendientesParaReintentar`, `enviar.core.js`, la
  MISMA del respaldo). 🔴 El respaldo de GitHub dice `*/10` y corrió **~3 veces por día** (7 al 11-oct):
  es para cuando nadie tiene el POS abierto, ⛔ un reloj. `enviarVenta` marca `enviando` sólo una que
  SIGUE sin llegar y un error ⛔ pisa un `en_gn`: dos envíos a la vez ⛔ la vuelven a `error`.
- 🔴 `referencias` trae el **saldo** de las cuentas de GN: al navegador va sólo id, nombre y regla.
- 🔑 **El stock que se vende es el de LOCAL** (percha + el «depósito» de atrás del local). El Depósito de
  GN ⛔ se vende desde la caja: sale como «para reponer» (Bruno, 4-oct).
- 🔑 **Se busca también por NOMBRE y talle** (`lib/caja/buscar.core.js`): sólo si el código y el SKU ⛔
  encontraron nada y hay letras. Cada palabra es comienzo de una del nombre o el talle entero, en
  cualquier orden. Elegir de la lista trae la variante por `product_id`+`size_id`, ⛔ por barcode.
- 🔑 **La lista aparece MIENTRAS se escribe, POR PRODUCTO** (`action=buscar`, Bruno 4 y 5-oct): desde 2
  caracteres con alguna letra (un código numérico del lector ⛔ la abre). La tarjeta es el PRODUCTO
  (`productosPorStock`, tope por producto) con «Elegir variante» ⇒ modal con las variantes del LOCAL y
  el resto tras «Mostrar sin stock»; con una sola variante va directo. Stock de anoche: ⛔ pega a GN,
  tipear ⛔ gasta el cupo, y ⛔ se muestra el número (confundía). Enter con UN producto a la vista abre
  el modal; si no, busca por código primero. 🔴 `inventario` se lee **paginado**: PostgREST corta en
  1.000 filas callado y «top» salía recortado.
- 🔑 **La foto es la del COLOR** (Bruno, 5-oct): `image_url` de cada variante del audit de TN
  (`traerAudit(..., { variantes: true })`), cruzada por SKU (TN y GN usan el mismo); sin foto propia, la
  del producto.
- 🔑 **Productos de FERIA TRABADOS** (Bruno, 5-oct): un admin los marca en la pestaña
  (`caja_config.reglas.feriaProductos: [{ id, nombre }]`, por `bajadas`).
  🔑 **Y sobre todo, la feria es la de LIQUIDACIÓN** (Bruno, 11-oct): un admin tilda qué campañas son feria
  (`reglas.feriaCampanias`) y el servidor resuelve `feriaIdsCampania` = los productos con el precio de esas
  campañas APLICADO (`liquidacion_items.estado`). Al sacar la campaña, dejan de ser feria solos; si la
  lectura falla, la Caja ⛔ cobra (fail cerrado). La lista a mano queda como agregado.  Precio final: sólo efectivo o
  transferencia, a la cuenta de feria, sin el % de la forma de pago. Pedido mixto = cada prenda con su
  regla: `pagosDeMedio` arma `[{ cuenta de feria, base: lo de feria }, { cuenta normal }]` y 🔴 el
  servidor lo EXIGE con `exigirFeria` (400). Con feria, débito/crédito y «Varios pagos» se traban. El
  descuento a mano a la venta se reparte como siempre; 🔴 **la promo de monto mínimo ⛔** (A9, 11-oct):
  viaja como `{ tipo: 'pesos', valor, sinFeria: true }` y `cobro()` ⛔ le da parte al pago de la cuenta
  de feria (`rebajaDeVenta`). Mixto por transferencia son DOS pagos de
  transferencia y UNA transferencia de la clienta: se espera la suma (`montoAEsperar`).
- 🔑 **CÓMO SE COBRA LA OFERTA, por forma de pago (Bruno, 12-oct)** — en pantalla «oferta», en el código
  sigue `feria`. Un admin lo elige en «Productos en oferta» ⇒ «Cómo se cobra la oferta» (`reglas.oferta`,
  acción `bajadas`, `normalizarOferta`): efectivo/transferencia `final` (cuenta de feria, sin el %) ·
  `descuento` (la oferta suma el % de la forma de pago: todo a la cuenta normal) · `no`; débito/crédito
  `recargo` (cuenta **25869 «Feria TC»**, +`recargo` % SÓLO sobre la parte en oferta) · `descuento` · `no`.
  Sin `reglas.oferta`, lo de antes: efectivo y transferencia a precio final, tarjetas no. 🔴 La 25869 es la
  ÚNICA cuenta con recargo y su % sale de `reglas.oferta` (`reglaDeCuenta`); débito y crédito comparten esa
  cuenta ⇒ el ticket dice «Tarjeta». ⚠️ Con un pedido mixto, `armarVentaGN` reparte el total por el peso de
  cada prenda: el TOTAL cierra, pero el recargo ⛔ queda pegado sólo a la prenda en oferta en GN. ▶️ Verificar
  en GN que la 25869 sirve también para débito (el token de GN de la Mac daba 401 el 12-oct). El texto de
  las tarjetas («No aplica a productos en oferta», «+10% en productos en oferta») sale de la misma config.
  Se muda a la lista de precios del local cuando exista (`PENDIENTES.md`).
- 🔑 **LA OFERTA EN VARIOS PAGOS (Bruno, 13-oct)** — «Varios pagos» ⛔ se traba más con oferta. Si alguna
  forma de pago cobra la oferta aparte (`final`/`recargo`, `mediosOfertaAparte`), son DOS repartos en
  pantalla: **«La oferta»** (sólo esas formas, cada una a su cuenta de oferta) y **«El resto»** (CUALQUIER
  forma, también las que están en `no`: débito para la prenda común, Bruno 13-oct — si no, eran dos ventas);
  la venta toda en oferta ⛔ tiene resto. Lo arma `pagosDeVarios`; el servidor
  (`exigirFeria`) exige que las cuentas de oferta sumen EXACTAMENTE la oferta y que ninguna se repita
  ⇒ débito y crédito ⛔ van juntos en la oferta (comparten la 25869; dos pagos a la misma cuenta en GN ⛔
  se probaron). Sin cuenta de oferta (BDI, todo `descuento`) es el reparto de siempre, con las formas en
  `no` fuera de la lista. ▶️ Oráculo pendiente: una venta real partida, y en GN los dos pagos a las
  cuentas de oferta sumando justo la oferta.
- 💳 **El crédito son DOS tarjetas, siempre a la vista** (Darío, 29-dic; reporte #92ffeb5a): Visa / Mastercard (la de la promo del día y las
  6 cuotas) y Cabal / Amex / Naranja X (⛔ promo, ⛔ 6 cuotas). `FormaCaja` de `lib/caja/formas.ts` lo traduce: `credito_otra` es sólo de la
  PANTALLA, ⛔ viaja ni se guarda (el pago, el ticket y el cierre dicen crédito). Va con `esDelBanco: false` ⇒ la cuenta normal. Vale en la
  venta, «Varios pagos», las dos marcas juntas, el cambio y `erp › Cambio`; el tótem dice «Visa / Mastercard» cuando hay promo. ⚠️ El servidor
  ⛔ puede saber qué tarjeta es. En la oferta aparte el crédito es UNO (las dos van a la misma cuenta). Lo que dice «Tarjetas y cuotas»
  (`TarjetasCredito.tsx`) está fijo salvo el %: si cambian las cuotas o Payway deja afuera otra tarjeta, se toca ahí.
- 🔑 **La cajera ve la forma de pago; la cuenta de GN es INTERNA** (Bruno, 4-oct). `cuentaDeMedio`
  (`core.core.js`) la resuelve con `caja_config.reglas.medios` (`sql/migrate-caja-medios.sql`):
  Efectivo 12921 · Débito 20196 · Transferencia ⇒ `transferenciaA` · Crédito ⇒ 25172 (−10 %) sólo si la
  Agenda tiene promo de crédito HOY **y** la cajera eligió la tarjeta Visa / Mastercard; 25173 «6
  cuotas» si pasa $250.000 y lo pide; si no 25188 (lista).
  🔑 **La cuenta de GN de la TRANSFERENCIA sale de la cuenta de Mercado Pago en uso** (Bruno, 11-oct): la
  de Darío ⇒ Transferencia CG (20595), Areben Comercial ⇒ Transferencia (13015). El mapeo lo carga un admin
  en «Las transferencias se detectan en» (`reglas.transferenciaPorMp`, acción `bajadas`), y el SERVIDOR
  resuelve `transferenciaA` (`reglasDeHoy`) para la pantalla y para cobrar. Sin mapeo para la cuenta en
  uso, la transferencia ⛔ se cobra. Antes la elegía un admin aparte y quedó desparejo (MP de Darío,
  asentando en Areben Comercial).
  🔑 **⛔ Hay modo feria general** (Bruno, 11-oct): la feria es POR PRODUCTO. Un solo botón «Efectivo» (y
  uno «Transferencia»): la Caja manda sola cada prenda a su cuenta —la de feria sin el %, la común con
  el %—, ⛔ como el POS de GN, donde la cajera elegía entre «Efectivo feria» y «Efectivo». Un `feria: true`
  viejo en la config ⛔ hace nada.
  El servidor rechaza una cuenta sin forma de pago, y 🔴 **exige la que corresponde HOY** (`exigirCuentas`,
  A6, 11-oct): la normal (y la de feria sólo con prendas de feria), la transferencia a `transferenciaA`, el
  −10 % de crédito sólo si la Agenda tiene promo de crédito hoy (la lee el SERVIDOR de `agenda_promos`,
  base de BDI, con `promosDeCreditoEnMostrador` de `lib/agenda/promos.core.js`, la MISMA del POS) y las 6
  cuotas sólo arriba del mínimo (`aPagarDe`). ⚠️ «¿Es de ese banco?» ⛔ se verifica.
  🔑 **La pantalla se pone al día sola** (`refrescarReglas`, Bruno 12-oct): relee la config y la Agenda
  **al abrir el cobro** (por detrás: ⛔ frena «Cobrar») y **cuando el servidor rebota** (400/409); si algo
  cambió, avisa «ya se actualizó, revisá y confirmá de nuevo» con el carrito intacto (⛔ recargar la página).
- 🔑 **El ticket (papel y mail) dice el MEDIO y «Descuento 15%»**, ⛔ «Descuento Transferencia CG».
  La fila guarda en `pagos[].nombre` el medio (`nombreParaTicket`). El mail lo arma `areben-mailer`
  (`lib/email/ticket.ts`): un cambio de renglones allá se deploya a mano (`vercel --prod`).
- 🔑 **Descuentos a mano en CASCADA** (Bruno, 4-oct): por prenda (`items[].rebaja`, % o $) ⇒ a la
  venta (`descuentoVenta`, obligatorio en `cobro`: null si ⛔ hay) ⇒ el de la forma de pago, y después
  el redondeo. El de la venta se reparte entre los pagos (`pagos[].rebaja`): ⛔ tiene columna propia.
  🔑 **Libre pero A LA VISTA (B5, Bruno 11-oct)**: ⛔ permiso ni tope. La fila guarda `a_mano` = { venta,
  prendas, precios } en pesos (`precios` = lo que se bajó del precio de la etiqueta: la pantalla manda
  `precioLista` y el renglón guarda `precio_lista` si cambió), el turno lo suma (`resumen.aMano`) y la lista
  de ventas del turno lo marca.
- 🔑 **«ubicación: A1 · A2»** (`stock.atras`; Bruno, 5-oct: en pantalla «ubicación», ⛔ «atrás»): los estantes de Ubicaciones depósito por `claveDe(sku)`. Si la
  consulta falla, sale vacío y la venta sigue igual; sin estante ⛔ se dice nada (todo en percha).
- 🔴 El stock se lee con `GN_TOKEN_ZATTIA`; `GN_TOKEN_VENTAS` ⛔ lee `inventario` (caía al espejo, callado).
- ⚠️ Cada unidad viaja en su renglón con `quantity: 1`: con cantidad > 1, cómo toma GN el descuento
  en pesos ⛔ está medido.
- ⚠️ La política de cambio del pie del ticket la escribe un admin desde la pantalla (`caja_config`).
- 🔑 **El ticket es el de GN** (Bruno, 5-oct): logo, `Comprobante: #N`, `Fecha:` con el día, `Cliente:`,
  `Cant. x Precio / Descripción / Total`, TOTAL, RECIBIMOS, SALDO (y VUELTO), política y fecha de
  registro. ⛔ Las formas de pago abajo. Los descuentos siguen en su renglón (sin ellos el total ⛔ cierra).
  **Logo**: `caja_config.ticket_logo` (`sql/migrate-caja-logo.sql`), lo sube un admin; la pantalla lo
  achica a 400 px y lo pasa a PNG con fondo blanco. Sin la columna, el ticket sale con el nombre.
  🔑 **Un logo por MARCA (Bruno, 12-oct)**: sale el de la marca de lo que se vende —Stunned = SKU `STU…`
  (`esStunned`)—, y si el ticket mezcla, **los dos lado a lado** (`marcasDelTicket`, `ticket.ts`); si a una
  le falta el logo, van los nombres. El de Stunned vive ADENTRO de la misma columna (`ticket_logo.stunned`,
  ⛔ migración) y al navegador va aparte (`ticket_logo_stunned`). Para el ticket reimpreso, el renglón
  guardado lleva `sku` desde el 12-oct (las ventas anteriores salen con el de Zattia). ▶️ El logo cargado una
  sola vez para todo el monitor es otra tanda (`PENDIENTES.md`).
- 🔑 **El turno en TÉRMINOS** (Bruno, 5-oct): `Esperado · Contado · Diferencia`, ⛔ «tenía que haber… se
  contaron…». Abrir, contar, cargar salida y cerrar son MODALES (`ModalesTurno`), los mismos en la
  pestaña y en el POS, que ⛔ repite la tarjeta del turno.
- 🔑 **TODA transferencia ESPERA el pago (F5; Bruno, 5-oct)**: la regla es la FORMA de pago
  (`montoAEsperar` ⇒ `medioDeCuenta === 'transferencia'`), ⛔ el `esperaPago` de cada cuenta —sólo lo
  tenía la 13015 y en modo feria una venta de $200 fue directo a GN—. Deja la venta en `esperando_pago` —⛔ GN, ⛔ ticket, ⛔ mail— hasta que aparece en
  MP un pago aprobado del monto (`espera_monto`: la SUMA de las partes por transferencia) **con ±$100 de
  tolerancia** (`TOLERANCIA_TRANSFERENCIA`, Bruno 12-oct: el redondeo de la clienta; antes era al centavo). GN
  recibe el TOTAL; lo que llegó de más o de menos queda en `mp_diferencia`. Si llegó uno EXACTO, el que sólo
  cae en la tolerancia ⛔ es duda: confirma el exacto. Compite toda venta que espera un monto a menos de $100.
  🔑 **Dónde se detecta** es la cuenta de MP en uso de **Pagos recibidos** (`mp_cuenta_uso`, la MISMA):
  la Caja la muestra («Las transferencias se detectan en») y un admin la cambia (`usar-mp`, que llama
  a `ponerEnUso` de `api/_pagos-recibidos.js`). Cargar una cuenta nueva sigue en Pagos recibidos.
  Sola, sólo sin duda: UN pago del monto y ninguna otra venta esperando ese monto. 🔑 **Desde el 3-dic (Bruno:
  «si, sumalos a la tanda con 5 minutos») entra sola también si llegó hasta 5 min ANTES de guardar la venta**
  (`VENTANA_SOLA_ANTES_MS`): medido 25-nov→3-dic, en las 27 que eligió la cajera el pago había llegado segundos antes
  (Zattia ≤ 30 s, BDI ≤ 4,7 min). 🔴 **«que no cubra duplicados»**: todo pago del monto desde 10 min antes
  (`VENTANA_ANTES_MS`) en adelante cuenta para «hay más de uno» —uno de antes y uno de después ⇒ elige la cajera— y el
  de 5 a 10 min antes se ofrece, ⛔ entra solo. ⛔ Alcanza el comprobante del teléfono.
  🔑 **Se leen los días desde el de la venta hasta hoy** (tope 3: el de la venta y los últimos; MP se
  lee cada 5 s) — antes sólo el de la venta y un pago después de medianoche ⛔ cruzaba nunca (A4). Y un
  pago ANTERIOR a la venta (la cancelada y vuelta a escanear) se OFRECE para elegir desde la medianoche
  de ese día (`antesManual`, obligatorio en `cruzarTransferencia`), ⛔ entra solo.
  🔴 **Sola, sólo si llegó dentro de los 15 min de la venta (A5, 11-oct, `VENTANA_SOLA_MS`)**: los totales
  van redondeados a $100 y MP ⛔ dice quién transfiere ⇒ una transferencia AJENA del mismo monto horas
  después confirmaba sola. Más tarde, la elige la cajera viendo la hora y los últimos 4 del número de
  operación. 🔑 La competidora (otra venta esperando el mismo monto) cuenta sólo si es de las últimas 12 h.
- 🔑 **Paso «Confirmar transferencia» (Bruno, 12-oct)**: con transferencia el botón dice «Confirmar
  transferencia $X» (⛔ «Finalizar»: la venta no está cobrada). Guardada en `esperando_pago`, el cobro pasa
  a un modal con `EsperaTransferencia` y los **últimos pagos** de la cuenta de MP (`pagosRecientes`: desde
  30 min antes de la venta, 5, los del monto exacto siempre), **sólo para mirar**: confirma `cruzarTransferencia`.
  «Seguir vendiendo mientras llega» la deja en el cartel ámbar de arriba. ⚠️ La cajera ve montos de otros
  pagos de esa media hora (⛔ el total del día, que sigue siendo de admin).
- 🔑 **Cada intento de cruce queda en la venta** (`caja_venta.mp_intentos`, Bruno 3-dic: la #32342 ⛔ se pudo explicar
  porque Vercel guarda los logs ~1 h): cuántos pagos leyó, los del monto (id, monto, hora, si estaba tomado), las
  competidoras y el resultado (`intentoDeCruce`/`sumarIntento`, `lib/caja/cruce.core.js`). Lo mismo cada 5 s ⛔ escribe:
  corre `hasta` una vez por minuto; quedan 40 y el primero siempre. Sin la columna, el cruce anda igual.
- 🔑 **VENTANA NUEVA (Bruno 10/13-dic, Tablero 2529; maqueta https://claude.ai/artifact/7DZGoMr8YZxAFgPQGovGur)** —
  `components/caja/EsperaTransferencia.tsx` (antes en `partes.tsx`, que la reexporta). «Esperando transferencia» + la cuenta; los
  pagos; TRES salidas: **«Comprobante verificado»** (absorbe «Autoriza la encargada»: el pago que elige la cajera viaja como `pago`)
  y **«Cambiar cuenta»** (era «Transfirió a otra cuenta») — las dos **bloqueadas 10 s desde `creada_en`** (`ESPERA_SALIDA_MS`, lo
  cumple también el servidor: 409 «Esperá unos segundos.») + **PIN de la encargada** (botoncitos con la inicial, `leerEncargadas`) +
  nota opcional + **mail a Darío y Bruno EN EL MOMENTO** (`mailAlerta`, Mailer/SES; el de la hora sigue) — y **«Varios pagos»**
  (era «Completar con otro cobro»). 🔑 **«Cambiar cuenta» va sobre la CUENTA REAL** (Bruno 13-dic): Areben Comercial ⇒ su Cuenta
  Corriente de MP, Darío ⇒ su Caja de Ahorro de MP, **Terceros ⇒ la cuenta real «Terceros»** (`cuentaRealDe`; se da de alta en el
  DASHBOARD: `cuenta_real` se copia de ahí y lo que ⛔ viene se desactiva). Bruno ⛔ es opción. El pago guarda `cuenta_real`; como la
  ruta del local fija la cuenta y `registrarVenta` ⛔ acepta otra, `registrarEnErp` la corrige DESPUÉS (`cuentaRealDeLaCaja` ⇒
  `corregirMedioCobro`, excepción `FUERA_DE_RUTA`, con motivo). Antes «otra cuenta» ⛔ cambiaba la cuenta real (el 131, a mano).
  Mientras se sigue vendiendo, la venta es una LÍNEA arriba (`compacta`, sigue mirando MP) con «Ver venta». `confirmar-con-pin` queda
  en el servidor (una pestaña con la versión vieja) pero la pantalla ⛔ lo usa.
  🔑 **El CAMBIO usa LA MISMA ventana** (13-dic): la pieza común es `VentanaTransferencia` (dibuja y lleva las vistas; quién la usa
  pregunta y registra por `acciones`); `EsperaTransferencia` es la de la venta (polling, compacta, cancelar) y `EsperaCambio`
  (`partesCambio.tsx`) la del cambio. 🔴 **El cambio ⛔ se guarda esperando**: `useCambio.mandar` reenvía el cambio entero cada 5 s y
  cada salida viaja como `salida` del pedido (`leerSalidaCambio`); el servidor (`salidaDelCambio` en `api/_erp.js`) aplica las MISMAS
  reglas (10 s desde `desde`, PIN con `verificarPin`, pago del monto en MP ⇒ ⛔ «Cambiar cuenta») y el mail (`mailAlerta` con
  `tipo: 'cambio'`). «Cambiar cuenta» en el cambio va AL REGISTRAR: el pago de transferencia lleva `cuenta_real` + `fuera_de_ruta`
  (motor `cobroReal`, areben-motor #34), porque así queda bien desde el principio; después se corrige con «Corregir forma de pago» de la ficha del cambio (23-dic). «Varios pagos» guarda
  `detalle.mp.pagos` y los reclamados los leen. ⛔ El cron de la hora ⛔ mira cambios: el comprobante sin pago lo avisa el mail del
  momento. Sin «Cancelar venta» en el cambio (⛔ hay nada guardado).
- 🔑 **Corregir el MONTO de un cobro** (Bruno 13-dic, la #32623: cobró $45.000, entraron $42.500): ERP › Ventas › ficha › «Corregir
  monto del cobro…», sólo **Administración** (`corregir-monto`). Motor `corregirMontoCobro` (migración **102**: monto antes/después
  en `venta_pago_correccion`; `venta_pago_vigente` toma el último). El precio va aparte («Corregir precio»): con los dos ⛔ queda diferencia.
- 🔑 **Cuando ⛔ llega justa, cinco salidas — HASTA EL 13-DIC (lo de abajo es la historia de cada una) (Bruno, 12-oct, segunda tanda; la cuarta el 3-dic, la quinta el 4-dic)** en el mismo modal (y en el cartel ámbar):
  - **«Comprobante verificado»** (Bruno, 4-dic: «no pueden esperar pq tienen el cliente ahí»). 🔴 **La búsqueda de MP
    (`/v1/payments/search`) muestra un pago con MINUTOS de demora**: el de $99.400 de Jose (#32379, 14:14:21) ⛔ aparecía a
    las ~14:25 y sí a las 14:30; a Cami le aparecen en segundos. La cajera mira el comprobante en el teléfono, nº de operación
    opcional ⇒ `confirmar-comprobante`: la venta sale YA con la cuenta de transferencia de siempre, `mp_cruce = 'comprobante'`.
    Si el pago ya se ve, se ata en el momento (uno del monto; con dos ⇒ 409 «elegí»). Si ⛔, lo ata **el cron
    `api/_caja-atar.js`** (cada 5 min, las dos marcas, `atarPendientes` en `lib/caja/cruce.core.js`: del monto ±$100, sin
    tomar, de 10 min antes a 1 h después de la venta; **gana el par venta–pago más cercano en horario**, ⛔ la venta más
    vieja). **A la hora sin pago ⇒ mail a Dirección** (`MAIL_CAJA_A`, una vez: `confirmacion.aviso`) y **ahí deja de buscar**:
    queda para revisar a mano. Durante esa hora cuenta como **competidora** en el cruce: una venta nueva del mismo monto ⛔ se
    lleva su pago sola. 🔴 10-dic (Zattia): antes buscaba 48 h y de la más vieja a la más nueva ⇒ la de Camila de las 12:11
    ($45.000, el pago nunca llegó) trabó todo el día el cruce de las de $45.000 y a las 17:30 se llevó el pago de una venta de
    Josefina de las 17:25. En Ventas: «esperando el pago» / «⚠ no apareció».
  - **«Completar con otro cobro»** (13.300 + 100): la lista pasa a 20 pagos (`todos`) y la cajera **suma**; con la
    suma dentro de ±$100, `confirmar-varios` (`sumarCobros`). 🔴 El candado es **`caja_venta_mp`** (PK
    `mp_pago_id`): un pago sumado ⛔ cruza otra venta; el cruce de un pago lee como tomados los de las dos
    tablas (`pagosParaCruzar`). `mp_cruce = 'varios'`, `mp_pago_id` = el primero, la lista en `confirmacion.cobros`.
    ⚠️ El cruce de UN pago sigue con el índice de `mp_pago_id`: entre un cruce solo y una suma simultáneos
    sobre el mismo pago hay una carrera (una sola compu en el local: como A5/A7).
  - **«Transfirió a otra cuenta»** (nuestra, ⛔ la que mira el cruce): titular (Areben Comercial / Darío / Bruno,
    `lib/caja/otra-cuenta.core.js`) + banco ⇒ `confirmar-otra-cuenta` la confirma YA (la cajera de la caja o un
    admin). 🔑 **La cuenta de GN sale del TITULAR**: Darío o Bruno ⇒ 20595 «Transferencia CG», Areben ⇒ 13015;
    la de oferta (25868) ⛔ cambia. El `payload` se REARMA (`aOtraCuenta`; si las dos cuentas tuvieran
    descuentos distintos, tira: el monto cambiaría). Sale un **mail a Darío y Bruno** por Mailer
    (`MAIL_CAJA_A`, si no los dos de @arebensrl.com) para verificar que entró; si ⛔ sale, la venta igual queda
    y `confirmacion.mail.error` lo dice («el mail no salió» en Ventas).
    🔴 **Tanda del 769 (3-dic)**: si en el MP en uso hay un pago del monto sin tomar (desde 10 min antes), ⛔ fue a otra
    cuenta ⇒ 409 `yaEntro` («elegila en la lista»). Era la salida que usaba la cajera para imprimir el ticket (#32342 y
    #32343 quedaron con el pago suelto en el MP de Darío).
  - **«Autoriza la encargada»** (ítem 769, Bruno 2/3-dic): la plata llegó y el sistema ⛔ la conecta —transferencia
    mal hecha, monto erróneo, el cruce ⛔ la vio—. Motivo + nº de operación (opcional) + encargada y PIN ⇒
    `confirmar-con-pin` (la cajera de la caja o un admin). **El MISMO PIN y la MISMA lista** que vender sin stock
    (`autorizarPinDeVenta`, `leerEncargadas`: quien cobra en la caja de esa marca y tiene PIN). `mp_cruce = 'pin'`,
    `confirmacion.{autoriza, motivo, operacion, atado}`; la cuenta de GN ⛔ cambia (la de transferencia, la del MP en uso).
    🔑 **⛔ deja un pago suelto** (`pagoParaAtar`, `core.core.js`): si la cajera tocó «Es éste» en la lista, se ata ése
    aunque ⛔ sea del monto; si no, el ÚNICO del monto (±$100, desde 10 min antes); con dos ⇒ 409 «elegí cuál» y el PIN ⛔
    se prueba (cada intento fallido cuenta para el bloqueo). Sin pago ⇒ sale igual, «sin pago de Mercado Pago» en Ventas.
    Migración: `sql/migrate-caja-transferencia-pin.sql` (las dos bases; sin ella el PIN da 503 y la venta sigue esperando).
  - **«Cambiar forma de pago»** (no le anda internet, paga en efectivo): cancela con `cancelada_motivo =
    'cambio_pago'` y las prendas VUELVEN AL CARRITO con el stock leído de nuevo (el precio cambiado a mano se
    conserva; los descuentos a mano ⛔). Con otra venta en el carrito ⛔ (mezclaría dos clientas).
- 🔑 **Confirmar a mano (B3, sólo admin, en la pestaña)**: la que el cruce ⛔ ve nunca (Caja Gerencia es la
  cuenta de un particular) se confirma con el comprobante (`confirmar-transferencia`): `mp_cruce = 'admin'`
  y `confirmacion` = { por, en, comprobante }. Sale a GN como con el cruce; el POS imprime al verla.
- 🔴 **Un pago de MP confirma UNA venta**: `mp_pago_id` con índice único. Y **sólo `cruzar` saca
  una venta de `esperando_pago`**: `reintentar`, el respaldo de la cola y `enviarVenta` se niegan.
- ⚠️ `cancelada` = esperaba y ⛔ llegó. Cancelar una que ya cruzó ⇒ 409. Hay que volver a escanear.
- 🔑 **Pedidos web sin armar (v2, W1)** (`lib/caja/pedidos-web.core.js`, `action=pedidos-web`): los de
  TN **POR EMPAQUETAR** (`envio_estado === 'unpacked'`), pagados o **sin pagar** («a convenir»: paga al
  retirar), éstos marcados aparte —«(sin pagar)»— (Bruno, 4-oct). ⛔ «pagada + abierta»: medido el 4-oct,
  daba 34 y 28 ya estaban empaquetadas esperando retiro. Se leen del audit de bdi-catalogo en 3 tramos
  de 3 días (corta en 200 por pedido) y lo que ⛔ llegó se dice. Caché de 60 s por instancia.
- 🔴 **Desde el corte, lo SIN PREPARAR ⛔ bajó del libro** (es reserva; Bruno 16-nov: la funda baja al PREPARAR, ⛔ al pagar): cada pedido lleva `reserva` (`esReservaTN` del motor con el corte de la tienda, `pedidosSinArmar`) y `stockSinReservasWeb` se lo resta antes del aviso, al Local en Zattia y Stunned y al Depósito en BDI; lo de abajo vale con GN.
- 🔴 **Lo ya ESCANEADO en Logística ⛔ cuenta** (Camila 24-dic, `#bc81d6b2`): bajó del libro aunque TN diga «sin empaquetar». `pedidos-web` manda `fuera` (`api/_pedidos-fuera.js`, la misma lectura que Reposición) y `faltaPreparar` lo saca antes del aviso.
- 🔴 **La bikini vendida como conjunto** llega de TN con un SKU «corpiño+bombacha»: `indicePorSku` lo parte y avisa en cada una (Bruno 25-dic).
- 🔑 **Sin token de GN** se frena sólo lo que va a GN (`enviar`, `confirmar`): lo del ERP cobra igual. Formas de pago: con todas las líneas cortadas y GN sin contestar, valen las cuentas de las reglas.
- 🔴 **El stock del Local YA descontó el pedido web**: cada orden de TN entra a GN como venta del Local
  (4 de 4 pagados y 7 de 7 sin pagar, medido), y el Depósito ⛔ lo toca. Los avisos (Bruno, 4-oct):
  alcanza el Local ⇒ ⛔ avisa (Bruno 25-dic); ⛔ alcanza el Local pero sí el Depósito ⇒ ámbar
  «Reservada · Pedido #N»; ⛔ alcanza ni con el Depósito ⇒ el mismo texto en rojo (Bruno 24-dic). Textos cortos
  y el cartel corta línea (Bruno, 12-oct: el `Badge` es `nowrap` y estiraba el carrito a lo ancho).
  El cruce es por SKU de variante (TN y GN usan el mismo). La Caja ⛔ frena: gana el local.
- 🔑 **«Con sonido / Sin sonido»** (botón en Escanear, Bruno 4-oct): apaga el pitido y la voz de la Caja en
  ESA computadora (`localStorage` `caja:sonido`). Todos los avisos siguen en pantalla.
- 🔑 **El TURNO es de la Caja (v2, W3, Bruno 4-oct)** (`lib/caja/cierre.core.js`, `caja_turno` +
  `caja_turno_mov`, `sql/migrate-caja-turno.sql`): la API de GN ⛔ tiene turnos y **el de GN se deja de
  usar**. Se abre con el fondo, se anotan salidas de efectivo (motivo + monto) y se cierra contando
  **sólo el efectivo**: `esperado = fondo + efectivo cobrado (cuentas con efectivo: true) + aportes − salidas`.
  🔑 **Una salida con `categoria` es un GASTO de caja chica** (30-oct, ERP › Ventas › Cargar un gasto): pide además `cargar-gasto` del
  ERP; ver la ficha del ERP.
  🔑 Tanda 2: ese gasto queda PARA REVISAR (`caja_turno_mov.revision`) y un admin lo pasa al dashboard; ya aprobado, `anular-mov` da 409.
  🔑 **Salidas y APORTES (A8 + B4, Bruno 11-oct)**: los carga la cuenta que abrió el turno o un admin
  (`puedeMoverEfectivo`) — antes cualquiera con permiso de Caja, y otra cuenta podía tapar un faltante. El
  aporte es el efectivo que ENTRA (el cambio que trae alguien). ⛔ Se borran: se ANULAN con motivo
  (`anular-mov`, queda tachado) — un admin, o la dueña lo que cargó ella (`puedeAnularMov`), sólo en el
  turno abierto. `usuario_cuenta` = el mail del padrón de quien lo cargó.
  🔴 **Sin turno abierto ⛔ se cobra** (409 `sinTurno`). Un solo turno abierto por marca (índice único
  parcial). La venta es del turno donde se COBRÓ (`caja_venta.turno_id`). El cierre guarda la foto
  (`esperado`, `resumen`) y ⛔ se reabre. Un día puede tener dos turnos. Una venta corregida DESPUÉS de cerrar ⇒ un admin
  lo **recalcula** desde ERP › Ventas › Cajas (`recalcular-cierre`, 31-oct; ⛔ toca lo contado: ver la ficha del ERP).
- 🔑 **Los cobros de GN suman al turno (v2, W3b, Bruno 4-oct)** (`cobrosDeGN`, `cierre.core.js`): el
  pedido web que se paga al retirar se cobra **EN GN, a mano** —la API ⛔ deja agregarle un pago a una
  venta que ya existe (sólo `POST /ventas` con `payments[]`; medido en la doc el 4-oct)—. El turno lee
  de GN el efectivo que entró **como cobro, ⛔ como venta en el local**, y lo suma al esperado: cuentas
  con `efectivo: true`, ⛔ `integration_source = 'monitor-caja'` ni un `gn_sale_id` de `caja_venta` (`deCaja`).
  🔑 **Desde el 13-oct también las VENTAS DEL POS DE GN** (canal 3, `pos: true`, listadas aparte): Bruno
  abre las dos cajas en paralelo («si una venta no anda en una, que vaya a la otra») y el cajón es UNO ⇒
  sin ellas el cierre daba un faltante falso. Las de la Caja se sacan por su id de GN, ⛔ sólo por la
  marca: una reintentada en otro turno lleva la hora del reintento.
  Va al turno por la **hora del cobro** (`payments[].created_at`, SIN zona: es hora argentina).
  🔴 El filtro de `GET /ventas` es por **día de la venta** y el pedido se cobra hasta 5 días después ⇒
  se leen **10 días** para atrás. Caché de 60 s; el cierre lee fresco. GN caído ⇒ `cobrosGN: null`, el
  turno se ve sin ellos y lo dice. ⚠️ Un cobro cargado en GN **sin turno abierto** ⛔ cae en ninguno.
- 🔑 **La calculadora de billetes (fase B, Bruno 5-oct)** (`lib/caja/conteo.core.js`,
  `components/caja/CalculadoraBilletes.tsx`, `caja_turno.conteos`, `sql/migrate-caja-conteos.sql`):
  cantidad × billete ⇒ total, al abrir (el fondo), en el **conteo intermedio** («Contar billetes» del
  turno abierto, acción `contar`: ⛔ cierra ni mueve plata) y al cerrar. 🔴 **El servidor rearma el
  total con el MISMO núcleo** y, si ⛔ es el fondo o el contado, 400: el turno ⛔ queda con un conteo
  que dice una cosa y un monto que dice otra. El input se sigue pudiendo escribir a mano: entonces va
  sin billetes. Los billetes son `caja_config.reglas.billetes` (los cambia un admin en «Formas de
  pago»); sin la lista, $20.000 a $100 sin monedas. 🔑 **Cada conteo arranca VACÍO** (Bruno, 5-oct:
  traía el anterior): sólo vuelve el borrador SIN usar del mismo momento (`caja:conteo:zattia:<apertura|
  intermedio:id|cierre:id>`, 12 h), y se olvida (`olvidarConteo`) cuando el servidor contestó. El botón
  ES la acción —«Abrir turno», «Guardar conteo», «Cerrar turno»— y al abrir/cerrar se puede escribir el
  total a mano (viaja sin billetes).
  `abierto_por_usuario` (`perfil.email`, si ⛔ `name`: el perfil ⛔ trae el usuario) es para la fase C.
- 🔑 **Se cobra en el POS, ⛔ en la pestaña (fase C, Bruno 5-oct)**: `/pos` es una rama de
  `app/[[...seccion]]/page.tsx` (⛔ una ruta de Next: el tope de Hobby), sin menú, con el formato del POS
  de GN: a la izquierda escanear/buscar con tarjetas, a la derecha el pedido fijo, el TOTAL y
  «Continuar al cobro» (Alt+C). La pestaña Caja queda como el informativo del turno, la configuración
  y «Pendientes en GN», con «Abrir POS» arriba. 🔴 **El POS lo usa SÓLO la cuenta que abrió la caja, ⛔
  ni un admin** (`puedeUsarPOS`, `cierre.core.js`) — para COBRAR. 🔑 **Para MIRAR entra cualquiera** (Bruno 22-nov: «quiero entrar al POS, ver cómo se ven los productos, las ventas, las vistas»; se entra con «Ver POS» en la pestaña Caja; Bruno 23-nov: se llama «Vista previa», ⛔ «Sólo para mirar»): sin caja abierta o con la de otra cuenta, el POS se dibuja entero con el cartel «Vista previa», «Continuar al cobro» (venta y cambio) trabado y sin Contar billetes / Salida / Ingreso / Cerrar caja (`soloMirar` en `CajaPOS.tsx`). 🔴 El cambio ⛔ pide caja en el servidor (erp › Caja › Cambio cobra sin ella): lo frena SÓLO la pantalla. Tests `caja-pos` y `caja-pos-cambios` (mutantes rojos): lo preguntan la pantalla y el servidor —`confirmar`
  y `contar` dan 403—. Quién es la cuenta: `caja_turno.abierto_por_usuario` = el mail del padrón (el
  perfil ⛔ trae el usuario de login), si ⛔ tiene, el nombre; un turno sin esa columna se compara por
  `abierto_por`. **La caja se cierra desde los dos lados**: en el POS la cuenta dueña, en la pestaña
  cualquiera con permiso de Caja. Las transferencias que esperan se siguen EN EL POS (imprime el ticket
  cuando llega). Sin el shell, el POS fuerza la marca Zattia antes de montar (el precio sale de sus
  datos) y pide él las promos de la Agenda.
- 🔑 **La pestaña, rediseño fase 2 (5-oct, prototipo aprobado)**: las acciones del turno («Contar
  billetes», «Cargar salida», «Cerrar turno») van al HEADER con `HeaderAcciones`, en UN portal que arma
  `TurnoCaja` (con «Abrir POS» primero, por la prop `antes`); la tarjeta muestra los mosaicos y la tabla
  por cuenta a la vista. La configuración son `Plegable variante="tarjeta"` apilados (Formas de pago
  abierto de entrada) y «Últimos turnos» es una tabla (`UltimosTurnos`), al final. 🔑 **«Así sale el
  ticket (80 mm)»** (`VistaTicket.tsx`, sólo admin) dibuja en SVG las MISMAS `ops` de `armarTicket` con un
  ticket de MUESTRA y el logo y la política guardados: ⛔ un HTML propio, que diría otra cosa que el papel.
- 🔑 **La pantalla de la clienta (`/pos/cliente`, rediseño fase 3 = V1)**: su compra en vivo, el total
  y el mail para el ticket. 🔴 **⛔ calcula**: el POS publica en `localStorage` (`caja:cliente:zattia`)
  la `VistaCliente` armada con SUS `filas` y SU `cobro` (`lib/caja/pantalla-cliente.ts`), y la pantalla
  la muestra; el mail vuelve por `caja:cliente-mail:zattia` al campo «Mail para el ticket». 🔴 **Es otra
  ventana del MISMO equipo** (segundo monitor o tablet espejada): una tablet suelta ⛔ ve nada hasta que
  el pedido viaje al servidor. Pide el permiso de Caja y ⛔ escribe en la base. La marca vive en
  `lib/caja/marca.ts` hasta la V4.
- 🔑 **El tótem (`/pos/totem`, rediseño fase 4 = V2)**: se escanea una prenda y se ve foto, talles
  del local, precio de lista y **precio en efectivo**, que sale
  de `cobro()` con `pagosDeMedio('efectivo')` (`lib/caja/totem.ts`): el % de la cuenta, el redondeo y
  la traba de feria —una prenda de feria muestra su precio FINAL—. ⛔ «precio × 0,85» a mano. La prenda
  y el precio salen de lo ya cargado (`indiceDelTotem`), sin ir al servidor; si el código ⛔ está o lo comparten
  varias, `buscarProducto` como el POS. 🔴 **El stock se afirma recién confirmado en vivo** (`action=stock-producto`:
  GN o el ERP según la línea; UNA lectura por escaneo; con un 429 da 503, ⛔ cae al espejo): lo cargado atrasa en lo
  vendido hoy (4-nov: de 11 vendidas, 6 con 1 de más y 1 decía «hay» con 0). Mientras confirma, cuadros vacíos (Bruno: con el nombre parecían disponibles y después se tachaban); sin confirmar, lo dice y manda a caja, sin talles.
  Sólo lectura. 🔴 Queda prendido días ⇒ en espera se
  recarga solo al vencer el caché (6 h + 10 min), o los precios quedaban los del día que se abrió.
  Muestra los dos precios (efectivo y transferencia; uno solo si dan igual) y todas las fotos del producto,
  con flechas y deslizar: cada toque le da otros 10 segundos a la ficha. 🔴 En Zattia la variante de GN
  suele SER el color (257 de 383 productos medidos el 4-nov, ninguno mezcla): ahí el stock va en la fila
  de colores (tocables, cambian la foto) y ⛔ hay fila de talles (`opcionesDelLocal`). La **tarjeta de la
  encargada** (código `ENCARGADA`, Code 128) suma estante y stock en vivo a la prenda en pantalla; sin
  prenda, espera la próxima 30 segundos. **`/pos/totem?prueba=1`** muestra la entrada y agrega la búsqueda por nombre, para probar sin lector;
  sin ese parámetro la clienta sólo escanea.
  🖤 **26-nov (Black Friday, diseño aprobado por Bruno)**: colores de la TIENDA (blanco y negro, ⛔ los del monitor) y
  Montserrat; el dibujo vive en `components/caja/TotemVista.tsx`. Toda prenda: precio grande (el de la ETIQUETA) + 3 cuadros
  iguales —tarjeta «3 cuotas sin interés», transferencia y efectivo con su chip—, cada uno del `cobro()` con su cuenta y el %
  calculado contra el grande (⛔ escrito). ⚠️ El de tarjeta puede dar más que el grande: la Caja redondea a $100 también con
  crédito (la bikini de $49.990 se cobra $50.000, medido). Tachado + chip: la lista de TN cuando el precio es su oferta
  (`precioDeCaja().antes`), o el precio antes de una promo de la Caja. 🩱 **Una parte de bikini muestra SU bikini**
  (`bikiniDeLaParte` sobre `config.conjuntos`, el MISMO precio que cobra la Caja) con los talles de cada parte y la
  escalera que la Caja cobra HOY (`escaleraDeHoy`, de las promos `cantidad`, ⛔ escrita). La cinta «BLACK FRIDAY · HASTA EL
  LUNES 30» y la etiqueta salen de `BLACK_FRIDAY` (jue 26 20 h → lun 30); ⛔ cambian precios: ésos vienen de TN y de la Caja.
  🩱 **Promo «$ fijo llevando otro producto» (`llevando_precio`, Bruno 26-nov)**: el combo «short a $34.990 con cualquier
  bikini» —misma regla de habilitar que «% llevando», pero la unidad queda a `precio` (⛔ la sube si ya vale menos; en BF el short
  a $38.290 sigue a $34.990)—. El tótem la muestra desde las dos puntas (`combosDeHoy`).
  💳 **La promo bancaria de crédito (23-dic, reporte #0f8dbf2e)**: el tótem la lee de la Agenda con `promosDeCreditoEnMostrador`, la
  misma del POS, al abrir y cada 10 minutos; `precioTotem` la recibe como dato OBLIGATORIO. Antes iba `false` fijo.
  `recargaDelTotem`: en espera, cada 15 min con TN fresco (`refrescar`) el 26 de 19:50 a 23 h y el 30 desde las 20 h; cada hora en el BF.
- 🔑 **La marca es CONFIGURACIÓN (rediseño fase 5 + V4)**: nombre, Local, Depósito, modo Local de GN,
  tokens de GN, los `store_name` del espejo, la Tienda Nube y la SIEMBRA de las formas de pago viven en
  `lib/caja/marcas.core.js` (JS plano: lo lee el handler). El handler resuelve `marcaDeCaja(store)` y
  contesta 400 si ⛔ está habilitada. Ver «V4 — BDI» abajo.
- 🔑 **Las PROMOS (v2, W5, Bruno 4 y 5-oct)** (`lib/caja/promos.core.js`, `components/caja/PromosCaja.tsx`):
  NxM · 2ª unidad al X % · X % sobre un alcance (todo, **categorías de Tienda Nube** —la de GN está
  vacía en el 85 %— o productos) · $ fijos por compra desde X. Las carga un ADMIN en la pestaña
  (acción `promos`, la lista entera en `caja_config.reglas.promos`: ⛔ tabla, ⛔ SQL); el resto las ve.
  Decidido por Bruno: **una promo por prenda, la que más ahorra** (se elige de a una la que más ahorra
  sobre las prendas libres) · **se suma al % de la forma de pago** (la de prenda sale como la `rebaja`
  en pesos del renglón, la de compra como descuento a la venta: la cascada de `cobro()`) · en NxM **gratis
  la más barata** · **feria ⛔ entra** · **el descuento a mano REEMPLAZA a la promo** (en la prenda y en
  la venta). 🔴 **La pantalla manda SÓLO el descuento a mano**; el servidor aplica las promos con las de
  la base y `fechaLocal` (Argentina). Las categorías de TN las manda la pantalla (el servidor ⛔ tiene
  el catálogo): mentirlas da, a lo sumo, una promo, lo mismo que un descuento a mano. El nombre de la
  promo queda en `caja_venta.renglones[].promos` y sale en el ticket («Promo 3x2» en vez de «Descuento»).
- 🔑 **Promo «por cantidad» (escalera, Bruno 10-nov)**: tipo `cantidad` con `escalones` `[{desde, pct}]`.
  Con N unidades del alcance, el % del escalón MÁS ALTO alcanzado (⛔ se suman) va a todas, cada una sobre
  su precio, redondeado al centavo por unidad (el redondeo a $100 es el de la forma de pago, después). Es
  la regla de la web de BDI (Resorty, modo `todo`, `acumula:false`); oráculo en
  `tests/caja-promos-cantidad.test.ts`. 🔴 **La de descuento a mano y la de oferta ⛔ cuentan para el
  escalón** (son las que la promo ⛔ toca). Todo alcance que ⛔ sea por productos admite **`excluidos`**
  («Menos estos productos»): ids de la CAJA, ⛔ de TN.
- 🔑 **Promo «% llevando otro producto» (Bruno 10-nov: «llevando una funda, 15 % en el templado»)**: tipo
  `llevando` con `pct`, `alcance` (lo que se descuenta) y **`requiere`** (lo que lo habilita; un alcance
  más, con `excluidos`). **Cada unidad que habilita habilita UNA** (1 funda + 2 templados ⇒ uno solo, el
  más caro). 🔴 Las que habilitan se cuentan sobre TODO el carrito —oferta, descuento a mano y **las que
  ya usó la escalera**— y ⛔ se gastan: contarlas sobre las libres dejaba al templado sin descuento con
  la escalera viva. 🔴 **Lo que entra en el `alcance` ⛔ habilita nunca**: en TN los 4 templados viven
  TAMBIÉN en FUNDAS (dos, despublicados, ⛔ están en los excluidos). El templado de oferta o con
  descuento a mano ⛔ la lleva. Oráculo y mutantes: `tests/caja-promos-llevando.test.ts`.
- 🎁 **Promo «Regalo por compra mayor a» (Bruno 8-dic: la tote bag desde $139.990, hasta el 31-dic)**: tipo `regalo` con `minimo` y
  `alcance` SÓLO por productos (los que puede elegir). Si las prendas que ⛔ son del regalo suman `minimo` o más **a precio de LISTA**
  (Bruno: «antes de las promos»; ⛔ el descuento a mano; la oferta cuenta a su precio), UNA unidad del alcance que esté en el pedido sale al
  100 % (`rebaja` en pesos = su precio, `regalo: true`, el nombre de la promo en `promos`). El regalo ⛔ suma para el monto y ⛔ entra en
  otra promo (se resuelve ANTES). `aplicarPromos(...).regalos` dice `gana`/`falta`/`enTicket`: con `gana && !enTicket`, «Continuar al
  cobro» abre el aviso con el **NOMBRE de la promo** de título (Bruno 8-dic: «Tote Bag de regalo», ⛔ «Se ganó un regalo») y «¿Cuál le gusta?» (`components/caja/ModalRegalo.tsx`; diseño https://claude.ai/artifact/K9A6AHBtzT9eNyoGXu8PoC):
  la foto de TN, el stock del LOCAL ahora (`stockEnVivo`), las sin stock apagadas; «Agregar al ticket» la suma como una prenda más (descuenta
  stock sola) y «No quiere» ⛔ lo vuelve a abrir en esa venta (`bor.regaloNo`). El servidor lo rearma con el MISMO núcleo: una tote
  gratis sin llegar ⇒ 409. ⛔ es descuento a mano (`a_mano` en 0). Si devuelve y baja del monto: **lo decide la cajera** (Bruno 8-dic),
  el cambio ⛔ la toca. Tests `caja-promos-regalo`, `caja-modal-regalo`, `caja-handler` (🎁). 🔴 **Cargar una promo `regalo` con un deploy
  que ⛔ la conoce rompe el cobro** (el núcleo viejo la evalúa como NxM sin números): primero se publica, después se carga.
- ⚠️ La que espera la transferencia ⛔ suma hasta que llega; si llega después del cierre queda en ese
  turno pero ⛔ en su foto. Las cobradas que ⛔ llegaron a GN SÍ suman (la clienta pagó).
  🔴 **Salvo su parte en EFECTIVO (auditoría A2, 11-oct)**: el billete ya está en el cajón ⇒ suma al
  esperado como `efectivo.deEspera`. Si se cancela deja de sumar, y el cartel dice «Devolver lo cobrado
  aparte».
- 🔴 **El cierre FRENA si GN ⛔ contestó los cobros web (auditoría A3, 11-oct)**: sin ellos el esperado
  queda corto, el cierre diría que sobra y ⛔ se reabre ⇒ 409 `sinCobrosGN`. Cerrar igual es explícito
  («Cerrar sin los cobros de Gestión Nube») y **con nota obligatoria**; la foto queda con `cobrosGN: null`.
  Leer más de 5 páginas de cobros también cuenta como «⛔ contestó» (antes cortaba callado).
- 🔴 **La carrera confirmar / cerrar turno (A7, 11-oct)**: un trigger (`sql/migrate-caja-auditoria.sql`)
  frena insertar una venta o un movimiento en un turno CERRADO y toma el turno `for share`; el cierre
  cierra PRIMERO y relee: si entró algo entre la foto y el cierre, la foto se rehace (`cambioAlCerrar`). La
  venta frenada contesta 409 `sinTurno` y ⛔ queda guardada (se cobra en el turno nuevo).
- 🔴 **La venta anulada a mano en GN deja de sumar (A12, 11-oct)**: GN ⛔ anula por API y la anulada
  DESAPARECE de `ventas/obtener` (⛔ viene con estado). El turno lee ENTEROS los días de sus ventas `en_gn`
  (`anuladasEnGN`) y las que faltan van aparte (`resumen.anuladasGN`). ⛔ Se pudo leer ⇒ `null` y el cierre
  frena como con los cobros web (cerrar igual, con nota).
  🔑 **Y queda ANOTADA en la venta** (libro de stock, 12-oct): `caja_venta.anulada_en_gn = { por: 'sync' | 'cierre',
  en }`, ⛔ cambia `estado`. La anotan el cierre (con lo que ya leyó) y el sync diario (con la bajada del tramo de
  repaso), con `lib/caja/anuladas.js` y la regla de `anuladasAMarcar` (margen de 15 min desde que LLEGÓ a GN, tope
  de 20). La lee el libro de stock (`areben-libro-stock/lib/fuentes/caja.mjs`). Sin la columna, ⛔ anota y lo dice
  en el log. `sql/migrate-caja-anulada-en-gn.sql` (las dos bases; marca además las 7 de prueba del 4 al 6-oct).
- 🔑 **Resolver una venta que GN RECHAZÓ (B2)**: sólo la `error` ⛔ reintentable (una reintentable puede
  estar en GN por un timeout: cargarla a mano la duplicaría). «Cargada a mano en GN» (con su número; la
  dueña del turno o un admin) ⇒ `en_gn` y sigue sumando; «Descartar» (sólo admin) ⇒ `descartada`, ⛔ suma.
  Las dos con nota, en `resolucion`. Con eso el respaldo de la cola deja de salir en rojo.
- 🔑 **Cerrar turno pide confirmación** con Esperado · Contado · Diferencia, y con la calculadora vacía
  el botón queda apagado (A10): un $0 de verdad se escribe en el total a mano.
- 🔑 **«Ventas del turno»** (botón del POS, B1, `action=ventas`): las del turno abierto con su estado y
  «Reimprimir» (el ticket sale de la fila). La que espera la transferencia o se canceló ⛔ tiene ticket.
  ⛔ Reenvía el mail todavía.
  🔑 **También en la PESTAÑA** (Bruno, 11-oct): «Ventas del turno» en el header con turno abierto, y
  «Ventas» en cada fila de «Últimos turnos» (`action=ventas&turno=<id>`). Lo ve cualquiera con permiso
  de Caja, como el resto de la pestaña. En la pestaña ⛔ hay «Reimprimir»: el ticket se imprime desde el POS.
  🔑 **12-oct (Bruno, segunda tanda)**: «Reimprimir» es el **ícono de impresora**; las **provisorias** (sin
  número de GN: esperando la transferencia, sin llegar a GN o canceladas) van en su sección **abajo**, **plegada** (cada computadora recuerda si la cajera la abrió); el
  **ojo** abre el **resumen** (prendas, formas de pago, total, quién cobró, mail, marcas) en el MISMO modal
  —dos modales apilados se cierran juntos con Escape—. Reemplazó al desplegable de prendas.
- ⚠️ Varias partes por transferencia en una venta se esperan como UNA transferencia por la suma.
- 🔑 **«Varios pagos» se escribe en lo que PAGA la clienta** con cada forma de pago (ya con su %), ⛔ en la
  parte del subtotal a lista: `baseParaMonto` hace la vuelta. Un monto múltiplo de $100 da exacto.
- 🔑 **Robustez (auditoría, 11-oct)**: topes de entrada en `renglones` (60 renglones, 50 por renglón, precio
  > 0 —un precio 0 por `curl` regalaba la prenda—) y en `pagaCon`/movimientos · el SKU con guiones se busca
  TAL CUAL antes que normalizado · la búsqueda tras el 409 lee hasta 5 páginas · un `enviando` de menos de
  1 min es otro envío en vuelo y ⛔ se vuelve a mandar · `promos` y `bajadas` escriben sólo si la fila ⛔
  cambió (y con `version`, si la LISTA que editó la pantalla cambió: 409) · el precio de una prenda
  escaneada antes de que cargaran los datos se completa al llegar · el selector %/$ del descuento se elige
  antes de escribir · el tótem distingue «no está» de «no se pudo consultar» y muestra la promo.

## V4 — BDI y la configuración por marca (12-oct-2026)

- 🔑 **BDI es OTRA empresa en Gestión Nube**: otro token (`GN_TOKEN_VENTAS_BDI` / `GN_TOKEN`), otros ids.
  Leídos de SU `GET /ventas/referencias` el 12-oct con `scripts/caja-referencias.mjs bdi` (sólo lectura):
  modo «Local» id 614 ⇒ depósito **18393**, canal 3, tipo 1, estado 6; consumidor final **158744** (78 de 81
  ventas del local, 1 al 11-oct); depósito para reponer **13307** «Deposito Minorista». 🔴 En el espejo,
  «Deposito Mayorista» ⛔ es el depósito (`ladoDelEspejo`, nombres EXACTOS; antes `startsWith('deposito')`).
- 🔑 **Las formas de pago son DATO DE CADA TIENDA** (`caja_config.reglas` de su marca), ⛔ código: cuenta de
  GN y % de cada una, crédito con promo, 6 cuotas, las cuentas de la oferta (`efectivo.feria`,
  `transferencia.feria`, **`medios.tarjetaOferta`** —era la constante 25869—) y los **`titulares`** de
  «Transfirió a otra cuenta» (eran `TITULARES` fijos). Las que la tienda ⛔ tiene van en `null` y esa opción
  ⛔ existe (`cuentaDeOferta` tira con el porqué; «Cómo se cobra la oferta» ⛔ las ofrece). Las cambia un admin
  en **«Formas de pago»** (`components/caja/FormasDePago.tsx`, acción `formas-pago`): la lógica es
  `lib/caja/formas-pago.core.js`, la MISMA en la pantalla y en el servidor, que valida contra las cuentas de
  GN de la marca (que existan, ⛔ repetidas, % de 0 a 100) y, si una cuenta de oferta desaparece, pasa esa
  oferta a «con el %» (si no, la Caja ⛔ cobraría). Verificado: la config REAL de Zattia ida y vuelta, igual.
- 🔑 **BDI nace con las de Zattia y SUS cuentas** (`REGLAS_INICIALES_BDI`): Efectivo 14685 (15 %) ·
  Transferencia AREBEN 14701 / CG 20597 (10 %) · Débito 21667 (10 %) · Crédito 25189 (0) · Crédito 10 % OFF
  25176. ⛔ Feria, ⛔ Feria TC, ⛔ 6 cuotas: **la oferta lleva el % de la forma de pago** (Bruno). Débito 10 %
  confirmado por Bruno (12-oct), aunque en el POS de GN de BDI salía sin descuento.
- 🔑 **Verificación de transferencia POR TIENDA** (`reglas.verificarTransferencia`; sólo un `false` explícito
  la apaga): sin ella, `montoAEsperar` da 0 ⇒ la venta va directo a GN como el efectivo.
  🔑 **BDI espera IGUAL aunque todavía ⛔ tenga cuenta de MP** (Bruno, 12-oct: «que no se pierda la costumbre
  de ver ese estado»): la venta queda en `esperando_pago`, el cruce contesta `sin_cuenta` y la CAJERA de la
  caja abierta toca **«Transferencia confirmada»** (N° de operación opcional) ⇒ `confirmar-transferencia` con
  `mp_cruce = 'cajera'`, `mp_pago_id` null y `confirmacion.sinCuentaMp: true`. 🔴 Sólo si la tienda ⛔ tiene
  cuenta de MP en uso (`usosDe` vacío); con cuenta, la cajera ⛔ (403): confirma el cruce o un admin. La cuenta
  de GN sin MP (o con MP sin mapeo) es `transferenciaFija` (BDI: CG 20597, la de su local, 53 de 53); Zattia ⛔
  la tiene ⇒ igual que antes. Cuando BDI conecte su cuenta en Pagos recibidos, el cruce es automático.
- 🔑 **La marca de la PANTALLA**: `lib/caja/marca.ts` guarda la marca ACTIVA de la pestaña
  (`usarMarcaCaja`); de ella salen el `store` de cada pedido (`cliente.ts`), las claves del `localStorage`
  (`caja:borrador:<marca>`, `caja:conteo:<marca>:…`, `caja:cliente:<marca>`) y `MARCA_CAJA` (getters). La
  pestaña usa la marca del shell; `/pos`, `/pos/totem` usan `?marca=` (lo pone «Abrir POS») o la del shell y
  ⛔ fuerzan Zattia; `/pos/cliente` sólo `?marca=`. El POS lleva `key` = marca.
- 🔑 **Logo desde Tienda Nube**: «Usar el de Tienda Nube» (acción `logo-tn`) lee el `"logo"` del HTML de la
  tienda pública (`logoDeTienda`, sólo la CDN de TN) y la pantalla lo achica como uno subido (la CDN tiene CORS
  abierto). Reemplazable con «Cargar otro (para la térmica)». Stunned (sin tienda) sigue a mano y su logo
  sólo en la Caja de Zattia.
- ✉️ **Ticket por mail de una venta YA cobrada** (Bruno 24-dic, #ded54b58): «Enviar» / «Reenviar» en Ventas (`TicketPorMail`, el resumen) y en
  la ficha de Areben Gestión (`DatoTicketMail`, permiso `facturar-venta`). Un solo envío: `enviarTicketA` (`lib/caja/ticket-mail.core.js`) por
  `action=enviar-ticket` (Caja) y `accion=ticket-enviar` (ERP). 🔑 `reenvio` = el uuid del toque: el mailer deduplica por él. La venta se queda
  con el mail nuevo SÓLO si salió. ⛔ en Stunned (apagado), ni en Tienda Nube, ni en un cambio.
- El mail del ticket va con `marca: venta.store` (la automation `TICKET` de ESA marca en el mailer; sin
  ella el mailer contesta «sin automation» y la venta sigue). `COLUMNAS_VENTA` lleva `store`.
- El respaldo de la cola (`scripts/caja-reintentar.mjs`) recorre las marcas; la que ⛔ tiene credenciales
  en el workflow se saltea y lo dice.
- `scripts/caja-esquema.mjs BDI|ZATTIA` (sólo lectura): el oráculo de una migración de la Caja.
- 🔴 `sql/migrate-caja-v4-marcas.sql` (Zattia: `tarjetaOferta`, `titulares`, `verificarTransferencia`) va
  ANTES del deploy. CORRIDA el 12-oct y verificada leyendo la fila.

## Gift card (W6) — parte 1: los lotes (11-oct-2026)

- 🏁 **Es una TARJETA FÍSICA de PVC con código de barras** (Bruno, 11-oct). Los códigos los genera el
  monitor (`lib/caja/gift.core.js`), nacen **inactivos** en `caja_gift_card` (sin monto, saldo ni
  vencimiento) y el CSV va a la imprenta: «Gift cards» en la pestaña, sólo admin (`gift-lote`,
  `gift-lotes`, `gift-lote&lote=`). **Vender = ACTIVAR** (parte 2): una tarjeta sin activar ⛔ vale nada.
- 🔴 **El código es plata**: `GC` + 10 símbolos al azar (`crypto.randomInt`, ⛔ `Math.random`, ⛔
  correlativos) + verificador Luhn mod 32 con el alfabeto de Crockford (sin I, L, O, U). Un símbolo mal
  tipeado o dos vecinos cambiados ⇒ ⛔ es válido. Las barras llevan el código pelado; el número impreso,
  `GC 1234 5678 9AB`. En pantalla y en el ticket, sólo los últimos 4.
- 🔑 **`saldo >= 0` es un CHECK de la base**: el freno del doble canje (dos canjes a la vez ⇒ el
  segundo falla), y `caja_gift_mov` tiene un canje por (tarjeta, venta) ⇒ reintentar ⛔ descuenta dos veces.
- Decisiones: `~/Documents/reunion-gerencia/2026-10-11-POS-auditoria-y-gift-card.md` § D y las del 12/14-dic (abajo).

### Parte 2 — venderla, recargarla y pagar con ella (18-dic-2026, SIN publicar)

- **Una sola puerta:** se escanea en el buscador del POS y `ModalGiftCard` ofrece cargarla o usarla. El número TIPEADO o pegado pide el
  PIN de la encargada (`anotarTecla`/`fueElLector`: el lector escribe de corrido en menos de 1 s).
- **Venderla** = un renglón del producto «Gift card» del ERP (motor `sql/120`, `clase = 'gift_card'`), mínimo $30.000, con el % de la forma
  de pago. ⛔ Promos, ⛔ descuento a mano, ⛔ pagarla con otra gift card, ⛔ stock ni PIN de «sin stock».
- **Pagar con ella** = la cuenta `CUENTA_GIFT` (99000001, ⛔ de GN), a lista. Tapa PRIMERO lo que está en oferta y el resto se cobra como
  siempre, con su % sobre la diferencia. 🔑 Toda la cuenta está en `lib/caja/gift-cobro.core.js` (`filasConGift`, `cobroConGift`): ⛔ hay otra.
- 🔑 **El saldo lo mueve la BASE** (`sql/migrate-caja-gift-uso.sql`), en la misma transacción que guarda la venta: descuenta al guardar,
  carga cuando deja de esperar la transferencia, devuelve al cancelar o anular. Sus errores empiezan con `caja_gift: ` y salen como 409.
- Vence a los 12 meses; recargar los renueva. La venta de una tarjeta YA USADA ⛔ se anula (`giftYaUsada` en `api/_erp.js` frena antes del motor).
- 🔴 El código entero ⛔ sale del servidor ni va al ticket (`sinPayload`, `enmascarado`): es plata.
- **Cierre:** lo usado ⛔ suma al total ni al efectivo (`resumen.gift`). **Cobros:** vista «Gift cards usadas». ⛔ Factura lo pagado con ella.
- Sólo Zattia y por el ERP; ⛔ Stunned, ⛔ en Cambios, Falla ni Publicidad.
- ⏭️ Falta decidir cómo se cuenta en «Vendido» (Inicio, Ventas): hoy suman la tarjeta al venderla Y la ropa al usarla.
- **Para publicar, en este orden:** motor a `main` → `node scripts/traer-motor.mjs ~/areben-motor` → `sql/120` y
  `sql/migrate-caja-gift-uso.sql` en Zattia → Monitor. Pruebas: `tests/caja-gift*.test.ts`, `scripts/probar-gift-pg.mjs`.

### Parte 3 — «Gift card o DNI» en el cobro (Bruno 18-dic-2026, rama `gift-cobro`)

- 🏁 **Usar la tarjeta ⛔ es del buscador**: el buscador sólo VENDE, recarga y muestra el saldo (`ModalGiftCard`, ⛔ «Usar en esta compra»).
  Usarla es una FORMA DE PAGO más del cobro, la tarjeta **«Gift card o DNI»** (`components/caja/GiftODni.tsx`): busca por número de tarjeta
  o por DNI, muestra saldo y vencimiento, y «Agregar». Textos de Bruno 18-dic: «Inactiva.» · «Pendiente de cobro.» · «Anulada.» ·
  «Vencida.» · «Sin saldo.» · «Ya agregada.» · «Pendiente $ X» (⛔ «Falta pagar … elegí con qué»). Tipeado (⛔ escaneado) ⇒ encargada y PIN (`useLector`, `lib/caja/lector.ts`, el MISMO
  del buscador).
- 💳 **El saldo a favor por DNI sale JUNTO con la gift card** y paga igual: a lista, tapa primero la oferta (`cobroConGift({ saldo })`). Cuenta
  `CUENTA_SALDO` (99000002, ⛔ de GN): `registrarEnErp` la traduce al uuid de la cuenta «Saldo a favor» del motor y la venta lleva
  `cliente: { doc }` (`payload.saldo`). El saldo es del libro REAL (`saldoDeClienta`, `prueba: false`); `confirmar` lo mira y el motor lo
  vuelve a exigir al registrar (`SALDO_INSUFICIENTE`, con la ficha bloqueada). ⛔ Compra una gift card (`leerSaldo`), ⛔ con publicidad.
  Lo usado ⛔ suma al total ni al efectivo del cierre (`resumen.saldoFavor`).
- Al terminar, **`AvisoTarjeta`** por cada tarjeta: sin saldo ⇒ «Tarjeta sin saldo · Recibile la tarjeta ····XXXX»; con saldo ⇒ «Saldo
  restante $X · Devolvele la tarjeta ····XXXX». Con transferencia, cuando llega.
- 🔑 **DNI obligatorio para DEJAR saldo a favor** (motor `faltaDniParaSaldo`, `FALTA_DNI`): cambio, anulación, diferencia y cambio con envío.
- 🔎 **CAMBIOS › LA VENTA SE BUSCA TAMBIÉN POR LA ORDEN DE TIENDA NUBE (Bruno 24-dic).** `vista=ventas&orden=1` (sólo el cambio la pide): las nuevas por `detalle.tn.numero`, la historia por `ventas.tn_order` → `gn_sale_id`.
  🔴 Los números se pisan (en 30 días, 24 de 25 órdenes de Stunned y 279 de 303 de Zattia son también el número de una venta) ⇒ salen TODAS y cada fila dice su orden; ⛔ abrir sola la primera. ⛔ Cubre las órdenes de Stunned de antes de su corte.
- 🆕 **CAMBIOS › EL CB QUE SE RETIRA EN EL LOCAL (Bruno 22-dic).** Se busca por «CB-1001», la venta o la clienta (`vista=ventas` lo trae en `retira`, sólo si ya está en el local; si no llegó, en `enCamino`). Lo que devuelve se ESCANEA y
  tiene que ser ése; lo que se lleva viene cargado, también se escanea, y puede eliminarse o cambiarse por otra cosa. Al registrar, cierra el CB.
  - **Etiqueta rota (Bruno 24-dic)**: «Elegir a mano» en la banda, un paso más, y se pide en cada paso. Lo que entra así dice «Elegido a mano», ⛔ «Escaneado».
  - **Devuelve otra cosa (24-dic)**: si está en la misma venta, «No coincide» ofrece «Seguir como cambio común». El CB se cancela AL REGISTRAR, en la transacción del cambio (`cancelaCambioId` ⇒ `cancela_retiro_id`
    del motor): si el cambio ⛔ entra o se sale antes, el CB sigue como estaba. La venta del cambio guarda `detalle.retiro_cancelado`. Lo solicitado que quedó en el local lo propone Devolución.
  - **Todavía ⛔ llegó (24-dic)**: lo dice la fila de la búsqueda y ese producto se frena al escanearlo. El resto de la venta se cambia igual.
- 📦 **«Exclusivo online, no exhibir: …»** al terminar CUALQUIER cambio de Zattia (`alDepositoDe`, `api/_erp-retiro-local.js`; reporte de Darío, Tablero 1100). Sale de los marcados en Reposición. ⛔ Cubre Stunned: su
  marca de Exclusivo online ⛔ la publica `bdi-catalogo` (`solo=online` es sólo Zattia). Sin poder leerla, ⛔ dice nada.

## Regalo y textos (13-oct-2026, Bruno)

- 🎁 **«Regalo»** en el pie del cobro: imprime el ticket + el **ticket de cambio** en **DOS órdenes de
  impresión** (Bruno, 13-oct: en un mismo PDF salían en un solo papel), cada una en su iframe y la de cambio
  1,5 s después (`imprimirTicket`, `armarTicketCambio`, `lib/caja/ticket.ts`): logo, número, fecha, prendas con talle y la política;
  ⛔ un solo precio. Con transferencia sale al llegar el pago (`regalos`, en memoria del POS: recargar la
  página en la espera lo pierde ⇒ queda «Ticket de cambio» en Última venta y en Ventas).
- 🎁 **Un ticket de cambio POR REGALO** (Bruno, 19-dic: 3 regalos en una compra). Con «Regalo» prendido y más de una unidad, el cobro
  muestra en qué ticket va cada una (`RepartoRegalo`, `components/caja/TicketsRegalo.tsx`): «Todo en un ticket» (como siempre, arranca
  así), «Un ticket por producto», o a mano; «Sin ticket» la deja afuera. Se elige ANTES de cobrar ⇒ salen solos, también cuando llega
  la transferencia. La bikini es UNA unidad. «Ticket de cambio» (última venta, Ventas, pestaña Caja) pregunta lo mismo si hay más de
  una unidad; la impresora de «Ventas» de la Caja abre la MISMA ventana que
  Areben Gestión (`VentanaImprimir`: PDF · Ticket · Ticket de regalo repartido). La cuenta: `unidadesDeRegalo` / `ticketsDeRegalo`.
- El redondeo se llama **«Redondeo»** suba o baje (⛔ «Recargo por redondeo») en el ticket, el cobro y la
  pantalla de la clienta. El paso de la transferencia vuelve a ser **«Validar transferencia»**.

- 🧾 **Ticket del cierre** (`armarTicketCierre`): sale solo al cerrar la caja (`CerrarTurnoModal`) y se
  reimprime con «Imprimir cierre» en el aviso y con la impresora en «Cajas anteriores».

- 🧾 **4ta vuelta (13-oct)**: el ticket de venta dice **siempre «Consumidor Final»** (el mail sólo sirve
  para mandarlo) y **termina en el TOTAL** (⛔ RECIBIMOS, SALDO ni VUELTO). El de cambio cierra con
  «¡Que lo disfrutes!» (puede ser regalo). La política de cambio es el campo «Política de cambio» de la
  pestaña: Bruno pega la de GN, por marca.
- 🔑 **Por FORMA DE PAGO, ⛔ por cuenta de GN** (Bruno, 13-oct: «crédito siempre es crédito», como el cierre
  de lote del posnet): `nombreEnCaja` (`core.core.js`) da sólo la forma de pago y `porFormaDePago`
  (`cierre.core.js`) suma las cuentas de la misma forma en una fila (la tabla de la pestaña). ⛔ «Feria -
  Efectivo». 🔴 La cuenta «Feria TC» la comparten débito y crédito en oferta ⇒ cae en «Tarjeta de crédito».
- 🔑 **El sobre** (`armarSobre`, `conteo.core.js`): al CERRAR, mientras cuentan, la calculadora muestra
  «Armá el sobre» y «Queda en la caja» (`ArmadoDelSobre`); lo mismo en el aviso de la caja cerrada. Fondo =
  el de la apertura (Bruno); se arma con la MAYOR cantidad de billetes que sume exacto (= los chicos, para
  tener cambio). ⛔ Exacto ⇒ lo más cerca por debajo y «Faltan $X de fondo».
- 🪙 **Falta cambio** (`cambioDeLaCaja`, `conteo.core.js`; Bruno, 22-oct): lo que QUEDA en la caja (el fondo de
  `armarSobre`) tiene que tener **la mitad del fondo en billetes de $1.000 o menos**. Los de $2.000 suman con menos
  peso: sacan de «falta» pero ⛔ llegan a «bien» (`bien` / `ojo` / `falta`). Se ve debajo del sobre al cerrar.
  ⚠️ El sobre suma el fondo EXACTO con la mayor cantidad de billetes: con 2 × $20.000 + 25 × $1.000 y fondo $50.000
  deja 10 de $1.000 y se lleva 15.
- 🔔 **Aviso al celular de cada cierre** (`avisoDeCierre`, `cierre.core.js`; Bruno, 30-oct: «nos sirve para saber
  cómo fue el día»): lo vendido en el turno y en cuántas ventas, por forma de pago, si el efectivo cuadró (o
  cuánto sobra/falta), quién abrió y de qué hora a qué hora. Sale de la FOTO que quedó guardada (la rehecha, si
  cambió al cerrar). Va a `quienesSeEnteranDelCierre` (`AVISOS_CAJA_A`, por defecto Bruno y Darío) por
  `api/_push.js` (el de la Agenda). Reemplaza al de «falta cambio» (22-oct), que ⛔ miraba nadie. ⛔ Frena el
  cierre si el aviso falla. `_push.js` se importa ADENTRO del cierre: arriba cargaba `web-push` en cada cobro.
- 🧾 **El ticket del cierre**: VENTAS por forma de pago (`resumen.porForma`, guardado al cerrar), la cuenta
  del efectivo (esperado, contado, sobra/falta), salidas e ingresos, y de billetes **SÓLO EL SOBRE** (cada
  billete y el total) + nota y firma. ⛔ Billetes contados ni lo que queda de fondo (Bruno: «los 3 conteos
  no servían»): quedan guardados en la caja.

- 🔴 **GN corta a 2 consultas por SEGUNDO, compartidas con la casa** (13-oct): el turno leía los cobros y
  las anuladas en paralelo y con un solo intento ⇒ un 429 era «GN no contestó» y el cierre frenaba en las
  dos cajas con GN andando. Ahora van de a una y `gnLeerTurno` espera el `retry-after` (hasta 4 intentos).
- ✉️ **El mail** (`CampoMail`, `lib/caja/mail.ts`): botones `@gmail.com` / `@hotmail.com`; un mail a medio
  escribir apaga el cobro ⇒ el cobro lo muestra para corregirlo ahí o «Sin mail» (13-oct).

## Entrar y salir del POS demoraba (13-oct-2026, reporte del local)

Dos causas, medidas en prod:

1. **«Abrir POS» y «Volver» eran un `<a>` pelado** ⇒ cada ida y vuelta RECARGABA el monitor entero:
   sesión («Entrando…»), shell, datos de la marca. Ahora es `IrA` (`partes.tsx`): navega con el router
   de Next; con Ctrl/⌘ sigue abriendo otra pestaña.
2. **El POS esperaba `action=turno` entero para dibujarse**, y el resumen lee GN de a una consulta
   (cobros en efectivo + anuladas, 2/s): **3,9 s** con el caché de 60 s vencido y **10,5 s** en frío,
   contra 0,6–0,8 s con caché. Ahora el POS pide primero `action=turno&liviano=1` (la fila sola, ⛔ GN) y
   la entera por detrás; la liviana ⛔ pisa a la entera si llega tarde. La pestaña Caja sigue leyendo la
   entera (muestra el resumen).

## La vista de celular del POS (27-oct-2026, Bruno)

`components/caja/CajaPOS.tsx` tiene DOS formatos del mismo POS: el de la PC y el del celular (`if (movil)` antes del
`return` de la PC). 🔑 **Comparten TODO lo que cobra**: el estado, `core.core.js`, y los diálogos (cobro, «Validar
transferencia», prenda repetida, turnos) están UNA sola vez en `modalesJSX` / `modalesTurnoJSX`; lo mismo el buscador
(`buscadorJSX`) y los renglones (`renglonesJSX`). ⛔ Ninguna regla de plata vive en la rama del celular.
- **Cuándo**: `useEsMovil` (`lib/caja/movil.ts`): pantalla ≤ 640 px, o `?movil=1` (`?movil=0` la apaga). La PC de las
  cajeras ⛔ cambia.
- **Qué cambia**: barra de arriba de una fila (volver · caja · estado de GN · «⋯» con Ventas, Contar billetes,
  + Ingreso, + Salida, sonido y Cerrar caja), franja fija de pedidos web, buscar primero, pedido con − / + de 40 px
  (`FilaRenglon tactil`), mail y descuento debajo del pedido, y abajo el total con «Continuar al cobro».
- 🔴 **⛔ Imprime en el celular**: `imprimir` del POS no hace nada con `movil` (sale el mail del servidor, `enviar.core.js`),
  no hay «Reimprimir» / «Ticket de cambio» y el botón «Regalo» (que sólo manda a imprimir) no se muestra.
- ⛔ Sin cámara (decidido el 27-oct: no lee las etiquetas). Un lector Bluetooth escribiría en el mismo campo.
- ⚠️ **Sin probar en un celular real** al escribir esto: sólo `tests/caja-movil.test.tsx` (jsdom). Pendiente: la venta
  en espera por transferencia al cerrar y volver a abrir la pestaña, y con qué cuenta se abre la caja (`puedeUsarPOS`).

## Arqueo de caja (30-oct-2026, Bruno)

«Hoy tengo los cierres de caja pero no hay registro de si fue recibido o no.» Cada cierre lleva un **código de sobre**
(`caja_turno.numero` ⇒ `Z-0142`, `lib/caja/arqueo.core.js`; `sql/migrate-caja-arqueo.sql`, numera los viejos por apertura):
el ticket del cierre lo imprime arriba («CAJA Z-0142», Bruno 30-oct) y abajo en barras CODE128 (`jsbarcode`, dibujado aparte en
`imprimirCierre`: `armarTicketCierre` sigue pura), y el aviso de caja cerrada lo muestra. El arqueo se hace en ERP › Ventas ›
Cajas (sólo admin): ver `docs/secciones/erp.md`. 🔑 **El cierre ⛔ depende de la migración**: `numero`/`arqueo` se leen en
una consulta APARTE (`conArqueo`) y sin columnas el ticket sale sin código. 🔑 «TOTAL SOBRE» del ticket y lo que se arquea
salen de la MISMA `sobreEsperado`.

## Las bikinis 2027: un producto con dos partes (Bruno 21/22-nov-2026)

- 🔑 **⛔ se venden sueltas**: escanear un corpiño (o una bombacha) que es parte de una bikini abre «Es parte de una bikini» y
  pide **escanear la otra parte** (Bruno 19-dic): entra con su talle real. Elegir el talle a mano queda para la etiqueta que ⛔ se lee,
  y ⛔ hay nada seleccionado: el Enter del lector caía en la primera opción y dejaba S, callado. 🔴 La parte que espera vive en una ref
  (`parteEsperando`), ⛔ en el estado: las dos escaneadas seguidas llegan antes de que se pinte la ventana. Ventanas:
  `components/caja/VentanaBikini.tsx` (venta, cambio y ERP › Caja). Entran las DOS, cada una su renglón, atadas por `renglones[].conjunto` (`{ variant_id, n, nombre }`:
  la variante de TN de la bikini y qué parte es). La cantidad se cambia en las dos y la cruz saca las dos. El precio ⛔ se cambia
  (se hace un descuento). Núcleo: `lib/caja/conjuntos.core.js`.
- 🔑 **El precio es el de TN de la bikini** (con la oferta vigente: el mismo de lista online y local), **repartido entre las partes
  por COSTO** con la regla del motor (`repartirPrecio`); el costo ⛔ viaja al navegador. Lo arma `conjuntosDeCaja` (`api/_caja-motor.js`,
  de `tn_kit_pieza` + `tn_variante` + `costosDe` del motor) y viaja en la config (`conjuntos`; si ⛔ se lee, `conjuntos_error` y la
  parte ⛔ tiene precio).
- 🔴 **El servidor lo EXIGE** en `confirmar` (`exigirConjuntos`): ninguna parte suelta, cada bikini completa y a su precio. Sin poder
  leer las bikinis, una venta que trae una ⇒ 503.
- 🔑 **Promos: la bikini cuenta UNA** (`unidadesParaPromos` dentro de `aplicarPromos`): se evalúa con el precio de la bikini y lo que
  descuenta se reparte entre las partes (`repartirDescuento`, al centavo).
- 🔑 La venta lleva al motor `detalle.conjuntos` (`entradaDelMotor`); **ticket** (`renglonesParaMostrar`) y **factura**
  (`renglonesDeVenta`) la muestran en UNA línea con la regla del motor (`lineasParaMostrar`, `motor/venta/conjuntos.mjs`).
- 🔑 **En la PANTALLA del POS la bikini también es UN renglón** (Bruno 26-nov, probando en el local: «las partes no tendrían que tener
  precio, sino las bikini en general»): `gruposDelPedido` junta las partes para mostrar —pedido (`FilaBikini`), resumen del cobro,
  pantalla de la clienta y el «Pedido · N productos», que cuenta bikinis—. Las partes van abajo SIN precio, sólo talle y stock. El
  carrito y lo que viaja al servidor siguen con un renglón por parte (⛔ cambia). El descuento a mano es de la bikini: `rebajaEnPartes`
  lo reparte (el % igual, los pesos por lo que vale cada parte) y `rebajaDeBikini` lo vuelve a leer. El redondeo a $100 ⛔ es de acá:
  es el de la forma de pago, al cobrar (medido 26-nov: $144.474,50 ⇒ efectivo $122.800, transferencia $130.000, cuotas $144.500).
- 🔑 **El CAMBIO** (`useCambio`: POS y ERP › Caja). La ficha de la venta trae sus bikinis (`conjuntos`, de `detalle`). Devolver una
  parte pide **escanear la otra** (vuelve la bikini completa) o **«Cambia el talle de esta parte»**. Lo que se lleva:
  la parte que vuelve SOLA sale sola sólo en **otro talle**, a lo que vale en la bikini (`precioDeParte`; en TN la parte ⛔ tiene
  precio); cualquier otra parte abre el mismo «Es parte de una bikini» y sale entera, atada por `conjunto`. Antes del cobro corre la
  regla del motor (`conjuntoIncompleto`, re-exportada en `conjuntos.core.js`): el mismo texto del 409 `CONJUNTO_INCOMPLETO`.
- 🔴 **Vuelve otro talle que el del ticket** (Bruno 19-dic: «libertades en tema de talles» · «entra lo que dice el escaneado»): al stock entra
  el talle que VOLVIÓ. La devuelta sigue siendo la línea vendida (plata, costo, lo ya cambiado y qué bikini se completa) y lleva aparte
  `volvio` (sólo si ⛔ coincide): el servidor acepta nada más que un talle de esa MISMA parte y el motor escribe la línea y el movimiento
  con él. «Otro talle» se mide contra el que volvió. En pantalla, un renglón por talle, con «Ticket S». Sólo partes de bikini; sin ticket
  ⛔ aplica (ya viaja el que vuelve). De una venta de GN, lo ya cambiado se cuenta por el talle vendido (`motor/venta/cambio-gn.mjs`).
- 🔴 **El servidor del cambio lo EXIGE** (`cambiarVentaPropia`): `exigirConjuntos(nuevas, catálogo, { sueltas: piezasSueltas(...) })`
  —parte sola sólo en otro talle de la que vuelve sola, ⛔ más de las que vuelven, a su precio—; sin poder leer las bikinis, un cambio
  que se lleva una ⇒ 503. La bikini que se lleva queda en `detalle.conjuntos` del cambio. Sin ticket o de GN ⛔ se sabe con qué se
  vendió: toda parte que vuelve cuenta como suelta. Tests: `caja-conjuntos`, `caja-cambio-bikini`, `erp-cambio-bikini`.

## Zattia y Stunned en un solo cobro (`d59f1f3e`, Bruno 25-dic-2026, rama `caja-dos-marcas`, SIN publicar)

Se escanea todo y se cobra UNA vez, con una forma de pago; por detrás son DOS ventas y salen DOS tickets. Alcance elegido por Bruno: «Lo simple» ⇒
con dos formas de pago, gift card, saldo a favor, descuento a la venta, publicidad o $0 se cobra por separado.

- 🔑 **La llave es la base**: `caja_dos_marcas()` de `sql/migrate-caja-dos-marcas.sql` (sólo ZATTIA). Sin la migración, o en `false`, la
  configuración manda `dos_marcas: false` y la Caja es la de siempre. ⇒ se puede publicar antes de prenderlo, y apagarlo sin publicar.
- **Cada marca hace SU cuenta** (`lib/caja/dos-marcas.core.js`): sus promos, su % (`Reglas` puede tener uno distinto para Stunned) y su
  redondeo; el total es la suma, ⛔ se reparte nada. El mínimo de las 6 cuotas mira el total de las dos (la tarjeta pasa una vez).
- **Guardar** (`api/_caja-dos-marcas.js`): un insert de dos filas, las dos o ninguna. Cada una dice cuál es la otra en
  `a_mano.junta = { id, primera, total }`. Después son dos ventas comunes: cambio, factura y anulación, cada una la suya. Si una ⛔ llega a
  Areben Gestión, queda pendiente y se reintenta sola; la otra ⛔ se frena.
- 🔑 **La transferencia es UNA, por el total**: la espera la PRIMERA (Zattia; `espera_monto` = el total) y toma el pago. La segunda la sigue en la
  misma transacción con un trigger (`caja_junta_sigue`), así ⛔ hay un camino (cruce, varios cobros, otra cuenta, comprobante, PIN, admin,
  cancelar) que deje una cobrada y la otra esperando. El N° de operación de la segunda va en `a_mano.junta.mp_pago_id`.
- **El vuelto sale una vez**: `paga_con` de la primera es su total justo; el de la segunda, el resto.
- 🔴 **Los dos tickets** (`imprimirDosTickets`): cada papel en su iframe y recién cuando terminó el anterior. Dos seguidos en el mismo iframe se
  pisan y sale uno solo. Con «Regalo», además, un ticket de cambio por marca.
- Pruebas: `tests/caja-handler.test.ts` (última sección), `tests/caja-dos-marcas.test.ts`, `tests/caja-tickets-regalo.test.tsx`, y la base en
  `scripts/probar-caja-dos-marcas-pg.mjs` (Postgres local).

## «Exhibido» y «Pendiente de exhibición» (Bruno, 26-dic-2026, publicado, #280)

Se marca en el renglón que se vende el exhibido, y queda anotado para exhibir otro. Sólo el local de Zattia: ⛔ Stunned, bikinis, gift cards, BDI ni
el evento; ⛔ en cambio, falla o publicidad.

- 🔑 **La llave es la tabla** `caja_exhibicion` (`sql/migrate-caja-exhibicion.sql`, sólo ZATTIA). Sin ella ⛔ se ve el botón ni la lista ⇒ se puede
  publicar antes de correrla.
- **Guardar** (`anotarExhibidos`, `api/_caja-exhibicion.js`): una fila por variante después de guardar la venta. 🔴 Si falla ⛔ frena la venta: queda en
  el log, y el renglón guarda `exhibido: true` igual.
- 🔑 **Qué se muestra se decide al LEER** (`lib/caja/exhibicion.core.js`), mirando la venta: esperando la transferencia, cancelada o anulada ⛔ aparece.
  Sin otro en el local tampoco, pero sigue abierta y aparece cuando llega de Reposición.
- El stock es el del LIBRO (`stockLocalDelLibro`), ⛔ el espejo: el de anoche todavía cuenta el que se acaba de vender. El espejo es el respaldo.
- Dos ventas del mismo son dos filas y UNA línea; al cerrar se cierran las que se muestran. `cierre` dice si fue `lector` o `tilde` (⛔ se ve en pantalla).
- **La etiqueta** es la de «para exhibir» de Reposición (`useEtiquetasArmado`). 🔴 Si ⛔ se pudo leer qué campaña está elegida en Configurar, ⛔ se
  imprime. Los precios de una campaña piden permiso de Etiquetas o Reposición.
- **«Imprimir lista»** (`lib/caja/listaExhibicion.ts`, 80 mm) es para el LOCAL (Bruno): ⛔ posición, ⛔ orden, ⛔ stock.
- Palabras: Darío ✅ «Imprimir lista» y «Escanear el que se exhibe» (`AREBEN-COMUN.md` §5).
- Pruebas: última sección de `tests/caja-handler.test.ts` y de `tests/caja-pos.test.tsx`, y `tests/caja-lista-exhibicion.test.ts`.

## «Impresión rápida» (Darío, 29-dic-2026; pedido de Camila, reporte 8cd4d847)

Etiquetas sin salir de la Caja: `components/caja/ImpresionRapida.tsx` + `lib/caja/impresionRapida.ts` (la búsqueda). Botón en la barra y **Alt+I**
(⛔ con otra ventana delante). Sólo la compu del local de Zattia: ⛔ BDI, ⛔ el evento, ⛔ la vista de celular (que ⛔ imprime nada).

- 🔑 **Escanear imprime directo UNA** (con la ventana abierta: en el buscador del POS el lector vende). Por nombre, Enter ⛔ imprime: se elige la
  cantidad y se aprieta «Imprimir». Sale el cuadro de imprimir de siempre, uno por escaneo.
- 🔴 **La etiqueta tiene que salir IGUAL que en Etiquetas** (Darío): mismas variantes (`resolverScan`, huérfanas, bikinis), mismos precios
  (`conPreciosDelErp` + `conPreciosDeBikini`) y mismo PDF. ⛔ Hacer otro dibujo. Los de las tarjetas son sólo para elegir.
- 🔴 Si ⛔ se leyeron los precios, las bikinis o la campaña de Configurar, ⛔ sale la de precio. Lo escaneado mientras cargan espera y sale solo.
- 🔑 **«Bolsa» sale en el rollo de 80 mm** (Darío, 29-dic: las bolsas del depósito del local tienen portaguía, ⛔ hace falta adhesivo):
  `lib/etiquetas/bolsa80.ts`. Dice lo mismo que la de 10 × 15 (código de producto · barras · nombre), una por PRODUCTO, con el dibujo armado para
  80 mm. ⛔ Mira precios. Escanear la etiqueta de una bolsa la reimprime. La impresora la elige quien imprime, en el cuadro de Chrome.
- «Formas de pago» arranca tildada en cada apertura. El texto es el de ESTA compu (Etiquetas → Precio).
- ⛔ Anota la etiqueta como hecha (`etiquetas_impresas`): la cola «Para reetiquetar» la sigue pidiendo.
- `pdfDeExhibir` (`EtiquetasArmado.tsx`) lo comparten el armado, «Pendiente de exhibición» y esto: la campaña **por prenda** sale completa, con barras
  y formas de pago (reporte cb85b2c1).
- Pruebas: `tests/caja-impresion-rapida.test.tsx` y Alt+I en `tests/caja-pos.test.tsx`. ⏭️ Comparar en papel con Etiquetas.

## Pendiente

- 🏁 `sql/migrate-caja-anulada-en-gn.sql` CORRIDA en las dos bases (12-oct), verificada leyendo la columna, el check y las 7 de prueba (`por: sync`).
- ▶️ **13-oct: comprobar que #30422, #30423 y #30424 tengan `anulada_en_gn`** (pruebas del 12-oct, anuladas a mano en
  GN por Bruno; las anota el cierre o el sync de la noche). Consulta: `select gn_number, anulada_en_gn from caja_venta where gn_number in (30422,30423,30424)` en ZATTIA.

- 🏁 `sql/migrate-caja-gift-card.sql` CORRIDA en Zattia (11-oct, `SOLO=ZATTIA node scripts/aplicar-sql.mjs`), verificada leyendo el esquema; BDI sin las tablas.

- 🔴 `sql/migrate-caja-auditoria.sql` va ANTES del deploy de la fase 2 (las columnas nuevas viajan en cada
  venta y en cada movimiento).

- Casilla «Quiero recibir novedades y promos» de `/pos/cliente`: destildada y ⛔ se guarda (Bruno, 6-oct).
  Viaja en `caja:cliente-mail:zattia` como `novedades`; falta que el POS la lea, una columna en
  `caja_venta`, sumarla a `ticketParaMail`, y que `areben-mailer` tome `tnAcceptsMkt` de ahí (hoy SIEMPRE true).
- Rediseño fase 2 (la pestaña): ⛔ vista en prod — con turno y sin turno, los 6 plegables, cambiar la
  política y verla en la vista previa, y los mosaicos del POS con el `Dato` nuevo.
- Rediseño fase 3 (`/pos/cliente`): ⛔ vista en prod con el POS al lado (agregar, cobrar, el mail de
  vuelta). ⛔ Decidido: tablet SUELTA (pide el pedido en el servidor) o segundo monitor.
- Rediseño fase 4 (`/pos/totem`): ⛔ visto en prod con el lector real. ⛔ Decidido (paso 0 de V2): si
  es la misma tablet que la de la clienta, y si escanea con la cámara.
- V4: ⛔ caminada en prod (la pestaña en BDI, «Formas de pago», el logo de TN, una venta real de BDI). ⛔ El
  color de cada marca. ⛔ La automation `TICKET` de BDI en el mailer. ⛔ Confirmado si BDI verifica en MP.
- F5: ⛔ probado con una transferencia real (la verificación del plan).
- ⚠️ La carrera de dos pantallas cruzando la MISMA venta la cubre el `.eq('estado','esperando_pago')`
  del update, y ⛔ tiene test (el mock de la base es secuencial).
- Una semana en paralelo con el POS de GN antes de apagarlo.
- W3b: ⛔ visto con un turno abierto real en prod (el primer día hábil: mirar que el cobro web aparezca en el turno).
- Fase C: ⛔ vista en prod (el POS con la cuenta dueña y con otra; cerrar desde los dos lados).
  ⛔ Comparado con el POS de GN en la PC del local (la demo `posHtml` ⛔ se miró: el armado sale del plan).
- Fase B: ⛔ vista en prod (abrir con la calculadora, recargar y reabrir, un conteo intermedio).
  ⚠️ Dos `contar` a la vez pueden pisarse los intermedios (se lee y se escribe la lista entera): un
  turno cuenta dos o tres veces, ⛔ se cubrió. El `.is('cerrado_en', null)` del update ⛔ tiene test.
- ⛔ Probado `--kiosk-printing` en la PC del local (imprimir sin diálogo).
- W5 (promos): ⛔ vistas en prod (cargar una, verla en el POS y en el ticket). ⛔ Tocadas: el tótem
  (muestra lista y contado SIN promo), el mail del ticket (`areben-mailer`: dice «Descuento», ⛔ el
  nombre) y la pantalla de la clienta (ve el importe con la promo, ⛔ el nombre).

## 19-oct: la sobra del viernes, las provisorias y el regalo

- 🔴 **El cierre del vie 16-oct (tarde) dio SOBRA $24.976 y la plata estaba bien.** El pedido web #7170
  (venta de GN del 5-oct) se cobró en efectivo ese día, 11 días después, y los cobros de GN se leían de
  ventas de los últimos **10** días ⇒ afuera del esperado. Con él, −$116. Ahora **45 días**
  (`DIAS_COBROS_GN`; ~4,5 s, 1 + 3 páginas medidas) y las propias de la Caja se buscan **por número de GN**
  (con 45 días la ventana pasaba las 1.000 filas que PostgREST corta callado). 📌 El turno del viernes
  quedó cerrado con el esperado viejo: ⛔ se reescribe.
- 🔴 **«Ventas en rojo» = el primer 429 de GN**: 16 de 180 ventas (13 al 19-oct) llegaron en el 2º o 3er
  intento, 2 a 9 min después, con el ticket ya impreso con número provisorio. Ninguna quedó colgada.
  Ahora `enviarVenta` espera el 429 adentro del cobro (1 a 3 s, hasta `REINTENTOS_429`). ⚠️ El error del
  primer intento ⛔ queda guardado (se pisa al llegar): que fue 429 sale del código, ⛔ de un log.
- 🔴 **Regalo: «sólo salió el de precios»** (reporte 14-oct). El de cambio lo lanza la página 1,5 s después
  y, si el navegador lo descarta (con el diálogo de imprimir abierto, sin `--kiosk-printing`), ⛔ avisa.
  La tarjeta de la última venta deja «Imprimir ticket de cambio» resaltado cuando fue regalo.
  🔑 Bruno: la PC del local imprime CON cuadro, y en GN el Enter del primero daba pie al segundo ⇒ el de
  cambio sale cuando la página recupera el foco (`finDeImpresion`); sin cuadro, a los 3 s. El botón
  «Ticket de cambio» está también en «Ventas» de la pestaña Caja.
