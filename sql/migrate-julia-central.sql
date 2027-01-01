-- bases: bdi
-- JulIA en Telegram: un grupo por lugar y «Areben Trabajo», el de los responsables, que recibe las preguntas de todos (Bruno, 1-ene-2027).
--
-- `julia_temas` = dónde pregunta cada lugar · `julia_central` = en qué tema de Areben Trabajo se recibe. Al crearla se copian los temas
-- de hoy: mientras un lugar ⛔ tenga su grupo, pregunta y se responde en el mismo tema, como hasta ahora.
--
-- ⚠️ Va ANTES de publicar el código: `contexto()` lee esta tabla en cada mensaje.
-- Correr con `SOLO=BDI node scripts/aplicar-sql.mjs sql/migrate-julia-central.sql julia_central`. Idempotente. ⛔ Borra nada.

create table if not exists julia_central (
  tema    text primary key,
  chat_id bigint not null,
  hilo_id bigint not null,
  unique (chat_id, hilo_id)
);
alter table julia_central enable row level security;
insert into julia_central (tema, chat_id, hilo_id)
  select tema, chat_id, hilo_id from julia_temas where hilo_id > 0 and not exists (select 1 from julia_central);

-- La copia de la pregunta en Areben Trabajo. Vacías = se pregunta y se responde en el mismo lugar.
alter table julia_preguntas add column if not exists central_chat bigint;
alter table julia_preguntas add column if not exists central_hilo bigint;
alter table julia_preguntas add column if not exists central_id   bigint;
