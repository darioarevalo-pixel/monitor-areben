# Parte de BDI (mail a Darío, ⛔ es pantalla)

Pedido de Darío el 10-dic-2026: «recibirlo 8 am… de lunes (que junta las ventas del finde) hasta el sábado».

- **Qué trae:** venta mayorista del día anterior (el lunes: sábado + domingo) contra el mismo día de la semana
  pasada, el mes contra el mismo tramo del mes pasado, quién compró (primera compra / volvió tras 45+ días, por
  teléfono), lo más pedido; y cada compra recibida en los últimos 120 días: % vendido contra el **ritmo de
  referencia** (`RITMO` en `lib/parte-bdi/core.js`, medido sobre las importaciones de ago/sep 2026), lo que queda
  al costo, mejores/lentos y los diseños sin ventas en 7 días.
- **Dónde:** armado puro en `lib/parte-bdi/core.js` (prueba `tests/parte-bdi.test.ts`); lecturas en
  `api/_parte-bdi.js` (pg del motor de BDI, ⛔ escribe nada). Reloj en `vercel.json` `0 11 * * 1-6` (8:00 AR).
- **A quién:** `MAIL_PARTE_BDI_A` (por coma; sin la variable, `darioarevalo@arebensrl.com`). Sale por Mailer, como todos.
- **Probar sin mandar:** `GET /api/datos?recurso=parte-bdi&tarea=correo&simulacro=1` con `Authorization: Bearer $CRON_SECRET`;
  `&hoy=AAAA-MM-DD` arma el de otro día (el stock y lo vendido son los de HOY: sirve para ver el período, ⛔ para reconstruir el pasado).
- ⚠️ «Vendido» de una compra = ventas − anulaciones − cambios de todos los canales desde que entró, por producto:
  si el mismo producto se repone en otra compra, cuenta en las dos.
- ⛔ No confundir con el **parte de la mañana** (`docs/secciones/parte-manana.md`, Bruno + Darío, GitHub Actions).
