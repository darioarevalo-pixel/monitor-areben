-- bases: bdi
-- «Reportar un problema»: la gravedad (Bruno, 24-dic-2026: «sumar la gravedad del problema, asi vemos que cosas son
-- urgentes, importantes o importancia media»). La elige quien reporta un problema; un admin la puede cambiar.
--
-- Vacía = sin gravedad: los reportes de antes, las propuestas de mejora y los del panel de WhatsApp.
-- ⚠️ Va ANTES de publicar el código: `api/_reportes.js` pide la columna al leer.
--
-- Correr con `SOLO=BDI node scripts/aplicar-sql.mjs sql/migrate-reportes-gravedad.sql reportes`. Idempotente.

alter table reportes add column if not exists gravedad text
  check (gravedad is null or gravedad in ('urgente', 'importante', 'media'));
