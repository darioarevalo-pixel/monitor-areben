-- bases: bdi
-- Arebot: lo que el equipo le pregunta, lo que contestó, cuánto costó y las respuestas que corrige un admin (Bruno, 28 al 30-dic-2026).
--
-- Sin marca, base de BDI, igual que `manuales` y `reportes`: el monitor es uno solo.
-- ⚠️ Va ANTES de publicar el código: sin la tabla, Arebot contesta «Todavía no disponible.»
--
-- Correr con `SOLO=BDI node scripts/aplicar-sql.mjs sql/migrate-bot-preguntas.sql bot_preguntas`. Idempotente.

create table if not exists bot_preguntas (
  id                 uuid primary key default gen_random_uuid(),
  creado_en          timestamptz not null default now(),
  autor              text not null,
  seccion            text,
  pregunta           text not null check (char_length(pregunta) between 1 and 600),
  -- La fila se crea ANTES de llamar a la IA: si la base ⛔ anda, ⛔ se gasta sin anotarlo.
  estado             text not null default 'pendiente' check (estado in ('pendiente', 'contestada', 'falta_regla', 'no_corresponde', 'error')),
  respuesta          text,
  guias              jsonb not null default '[]'::jsonb,   -- [{ id, titulo }] de los manuales citados
  revisadas          uuid[] not null default '{}',          -- qué respuestas corregidas usó para contestar
  falta              text,
  tokens_entrada     integer not null default 0,
  tokens_salida      integer not null default 0,
  costo_usd          numeric(12, 6) not null default 0,
  util               boolean,                               -- «¿Fue útil?»; vacío = no contestó
  detalle            text,                                  -- «¿Qué está mal?»
  revision           text check (revision in ('pendiente', 'corregida', 'descartada')),
  respuesta_correcta text,
  revisado_por       text,
  revisado_en        timestamptz
);

create index if not exists bot_preguntas_creado on bot_preguntas (creado_en);
create index if not exists bot_preguntas_revision on bot_preguntas (revision, creado_en desc) where revision is not null;

-- El navegador ⛔ le pide filas a Supabase (Fase S): entra todo por `api/_preguntas.js` con la llave de servicio.
alter table bot_preguntas enable row level security;

-- El gasto se suma en la base: por PostgREST vienen 1.000 filas como mucho, y el tope quedaría corto callado.
create or replace function bot_gasto_desde(desde timestamptz) returns numeric
  language sql stable set search_path = public
  as $$ select coalesce(sum(costo_usd), 0) from bot_preguntas where creado_en >= desde $$;

revoke execute on function bot_gasto_desde(timestamptz) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke execute on function bot_gasto_desde(timestamptz) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke execute on function bot_gasto_desde(timestamptz) from authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function bot_gasto_desde(timestamptz) to service_role; end if;
end $$;
