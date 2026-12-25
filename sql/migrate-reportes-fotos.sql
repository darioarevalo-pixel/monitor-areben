-- bases: bdi
-- «Reportar un problema»: las fotos que se adjuntan (Lorena, #39bf9fcd; Bruno 25-dic-2026). Se guardan las URLs del Blob, carpeta `reportes/`.
--
-- Vacío = sin fotos: los reportes de antes y los del panel de WhatsApp.
-- ⚠️ Va ANTES de publicar el código: `api/_reportes.js` pide la columna al leer.
--
-- Correr con `SOLO=BDI node scripts/aplicar-sql.mjs sql/migrate-reportes-fotos.sql reportes`. Idempotente.

alter table reportes add column if not exists fotos text[] not null default '{}';
