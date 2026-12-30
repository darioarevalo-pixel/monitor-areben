# Compras en Flores — ficha de sección

Sección `compras-flores`, área `compras`, **sólo Zattia**. Lo que se compró en cada viaje a Flores: proveedor, total, cómo se
pagó, cuánto factura y las fotos; y las facturas pendientes, para reclamarlas. La pidió Bruno el 25-dic-2026 y la maqueta la
aprobó él ese día. No reemplaza nada: hasta acá vivía en WhatsApp.

## Dónde vive

`components/compras-flores/` · `lib/compras-flores/` (`core.core.js` son las reglas, también del servidor; `cola.ts`, lo que
falta subir) · `api/_compras-flores.js`, por `?recurso=compras-flores` · tabla `compra_flores` en la base de **BDI**, con el PRM
(`sql/migrate-compras-flores.sql`, `scripts/apply-compras-flores.mjs`) · carpeta `compras` del Blob · tests
`compras-flores` y `compras-flores-handler`.

## ⛔ Lo que comparte con otras secciones

- **Escribe en `proveedor_local`** (el PRM): el proveedor nuevo entra ahí con su WhatsApp, y aparece en Recorridas con zona
  Flores. Es el tercer lugar que da de alta un local, con `api/_prm.js` y `api/_oc-webhook.js`.
- Los productos, ventas y stock salen del **ERP** (`producto`, `variante`, `stock_movimiento`, `venta_ficha`), ⛔ del espejo.

## Reglas que el código no dice

- 🔴 **La compra de acá es la PLATA; los artículos y las unidades entran por Ingresos.** Marcar un producto dice «compré de
  éste»; las cantidades viajan sólo si salió de Compra sugerida o de Repartir, y ⛔ mueven stock. Por eso es optativo: Bruno no sabía si iba a ser molesto y lo decide usándolo.
- 🔑 **El porcentaje de factura es sobre el total que se paga** (Bruno), y se guarda como se cargó (pesos o porcentaje).
- 🔑 **Las vendidas van sin sale** (25% o más de descuento contra el precio de lista de ESE día), la regla de Bruno para
  comprar. Medido el 25-dic contra la planilla de reposición: 516 productos, 0 diferencias en vendidas y en stock.
- 🔑 **Todo se guarda primero en el celular y después sube.** En las galerías ⛔ hay señal. «Sin subir» en rojo es un rechazo
  del servidor (con el motivo en la compra); en índigo, espera señal. ⚠️ Sin señal anda si la pantalla ya estaba abierta: el
  monitor ⛔ se instala en el teléfono.
- 🔑 **El borrador se guarda mientras se escribe**: el teléfono cierra la pestaña al abrir la cámara.
- La compra guarda el **nombre** del proveedor y de cada producto marcado: el proveedor nuevo cambia de id cuando entra al ERP,
  y un producto puede salir del catálogo.
- El costo lo ve sólo quien tiene `costos` en el ERP: lo corta el servidor.
- La carpeta `compras` del Blob ⛔ está en `_blob-refs.js` a propósito: así Archivos nunca ofrece eliminar una factura.

## Compra sugerida

Qué y cuánto pedirle a cada proveedor. Maqueta aprobada por Bruno el 25-dic-2026. Vive en `lib/compra-sugerida/`
(`core.core.js` es la cuenta; `reglas.core.js`, las decisiones de Bruno como dato; `lista.ts`, lo que se va eligiendo),
`api/_compra-sugerida.js` (lo que lee del ERP), `Sugerida.tsx` y `Repartir.tsx`; tabla `compra_flores_respuesta` en la base de
**BDI** (`sql/migrate-compra-sugerida.sql`, `scripts/apply-compra-sugerida.mjs`); test `compra-sugerida`.

- 🔴 **Es la cuenta de `/reposicion`** (`visita.mjs`, en la Mac de Bruno), que la define. Medido el 25-dic: 367 productos a 7,
  15 y 20 días, las mismas unidades; un solo nivel distinto, en un producto agotado que ⛔ se sugiere (TOP ARIES: su fecha de
  alta vive sólo en Gestión Nube).
- 🔑 El servidor manda el **ritmo** y el celular saca la cantidad: cambiar los días ⛔ pide señal.
- 🔑 **Se pide lo que se sugiere; si el proveedor ⛔ tiene, ⛔ se pide** (Bruno). ⛔ Pasar esa cantidad a otro modelo. Repartir por
  variante es sólo para un modelo nuevo o un proveedor nuevo.
- 🔑 Sin ventas en 30 días ⛔ se sugiere, salvo el ganador agotado.
- 🔑 El súper ganador se elige entre 35 y 45 días: Bruno teme que el proveedor se quede sin stock.
- 🔑 **Las reglas de cada proveedor se editan en su ficha** (Reglas de compra: con o sin cantidad, repone siempre, curva,
  mínimo, variantes nuevas, no se pide), sólo admin y con señal: el ritmo se calcula de nuevo en el servidor. Tabla
  `compra_flores_reglas`, sólo suma filas y manda la última; van por el id del ERP. Sin nada guardado valen las `INICIALES`
  de `reglas.core.js`: cambiarlas ahí ⛔ mueve al que ya guardó.
- 🔑 Una **semana fuerte** (Navidad) y un día cerrado se agregan en `reglas.core.js`. Sin agregarla, sus ventas cuentan como
  demanda de todos los días y todo parece ganador.
- 🔑 Lo que contestó el proveedor **sólo suma filas**. «Proveedor sin stock» se cae solo cuando esa variante vuelve a entrar;
  «Discontinuado», ⛔.
- 🔑 **En camino** = una compra con cantidades de la que ⛔ entró nada, hasta 45 días. Al entrar algo del producto, el resto es
  faltante. Lo pedido por fuera de esta pantalla ⛔ se ve y se vuelve a sugerir.
- 🔑 **«Llevar» siempre suma; para sacarlo, «Sacar»** (reporte del 26-dic). Cambiar la cantidad ya lo marca, y con un solo botón
  tocar «Llevar» después lo sacaba.
- 🔑 **El total sigue a los productos** (`conProductos`): al pasarlos, al sacar uno y al cambiar de proveedor. Escrito a mano ⛔ se
  toca. El costo ⛔ se guarda con la compra: al editarla se toma el de hoy (`conCostos`); si cambió, el total queda como estaba.
- 🔑 Lo que se saca de la compra sale también de Compra sugerida: si no, volvía a entrar.
- El proceso entero se prueba en `tests/compras-flores-proceso.test.tsx`.
- La web de Natural y de Contamina ⛔ se lee: a veces muestra stock que no hay.

## Pendiente

- Lo que ⛔ se pide a ningún proveedor, la curva general y las semanas fuertes siguen en `reglas.core.js`.
- Palabras de Compra sugerida a confirmar con Darío: Compra sugerida · Días a cubrir · Poco stock · No se sugieren · Llevar ·
  Sugerido · Faltan · Proveedor sin stock · Discontinuado · Volver a sugerir · Compradas / Ingresadas · Lanzamiento · Último
  reingreso · Súper ganador · Repartir por variante · Variante nueva · Curva general · Reglas de compra · Repone siempre · No se pide · Desactivada.

- Ningún proveedor tenía WhatsApp cargado al 25-dic (0 de 46 en el PRM): sin número, WhatsApp deja elegir el contacto.
- Palabras a confirmar con Darío: Reclamar · Factura entregada / pendiente · Productos comprados · Captura del WhatsApp ·
  Sin subir.
- Sin el encabezado común (título, descripción y ⓘ): lo pidió Bruno el 25-dic. Se corta en `components/layout/SeccionHeader.tsx`.
