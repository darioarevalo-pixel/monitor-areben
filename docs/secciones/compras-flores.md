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
  éste», ⛔ cuántos, y ⛔ mueve stock. Por eso es optativo: Bruno no sabía si iba a ser molesto y lo decide usándolo.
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

## Pendiente

- Ningún proveedor tenía WhatsApp cargado al 25-dic (0 de 46 en el PRM): sin número, WhatsApp deja elegir el contacto.
- Palabras a confirmar con Darío: Reclamar · Factura entregada / pendiente · Productos comprados · Captura del WhatsApp ·
  Sin subir.
- ¿? Pasarle novedades a la reposición («pedí y no les queda más»): Bruno lo pidió el 25-dic, va en un registro aparte.
- Sin el encabezado común (título, descripción y ⓘ): lo pidió Bruno el 25-dic. Se corta en `components/layout/SeccionHeader.tsx`.
