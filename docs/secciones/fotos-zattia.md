# Aviso de fotos de Zattia (mail de lunes a viernes, ⛔ es pantalla)

Pedido de Darío el 31-dic-2026: alguien publicaba productos que sólo tenían la foto del proveedor (borde verde
fluorescente), y los colores nuevos salían a la venta sin foto propia (FALDA SASSY chocolate).

- **Qué trae:** publicados con borde verde, y colores con stock a la venta sin foto. Sin nada que avisar, ⛔ sale.
- **Dónde:** regla en `lib/fotos-zattia/core.js`, dibujo en `html.core.js`, lectura en `api/_fotos-zattia.js`.
  Reloj en `vercel.json` `5 11 * * 1-5` (8:05 AR, lunes a viernes). ⛔ Sólo lee: ⛔ oculta productos.
- **A quién:** `MAIL_FOTOS_ZATTIA_A` (por coma, sólo `@arebensrl.com`; sin la variable, Cande y Darío; Darío sale a mediados de enero de 2027).
- ⚠️ «Falta alguno»: la foto principal ⛔ dice de qué color es. Con un solo candidato se calla, así que algún
  faltante se escapa (TOP WINDSOR, FAJA LEVI); se eligió eso antes que avisar mal.
- ⚠️ Tope de 30 s: mira las fotos más nuevas primero y, si ⛔ llega a todas, el mail lo dice.
- **Probar sin mandar:** `&simulacro=1` con `Authorization: Bearer $CRON_SECRET`.
