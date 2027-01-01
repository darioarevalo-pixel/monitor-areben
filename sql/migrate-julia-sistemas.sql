-- bases: bdi
-- JulIA en Telegram: quién responde por cada sistema (Bruno, 1-ene-2027: «sistemas responde ger o bruno o dario, dependiendo quien sea
-- el responsable del sistema»). Se carga desde Telegram con /sistemas; lo que ⛔ está cargado lo responde el responsable del tema.
--
-- ⚠️ Va ANTES de publicar el código: `contexto()` lee esta tabla en cada mensaje.
-- Correr con `SOLO=BDI node scripts/aplicar-sql.mjs sql/migrate-julia-sistemas.sql julia_sistemas`. Idempotente. ⛔ Borra nada.

create table if not exists julia_sistemas (
  sistema     text primary key,
  responsable bigint not null references julia_personas (telegram_id)
);
alter table julia_sistemas enable row level security;

alter table julia_preguntas add column if not exists sistema text;
