-- bases: bdi
-- Conteos pedidos (Darío 1-dic-2026): «quiero mandarle yo el trabajo que tienen que hacer».
--
-- Un admin elige QUÉ contar (unos modelos de funda, o lo que no se encontró en el armado) y se lo manda al depósito:
-- a Lorena y Agustina les aparece en el Conteo de depósito con SOLO esos productos. Se da por hecho solo cuando todos
-- sus productos se contaron (un conteo de depósito guardado después de mandarlo). ⛔ guarda lo contado: eso sigue en
-- `conteos_deposito` de cada marca, como siempre.
--
-- Sin columna de base aparte: base de BDI con `store`, como `alertas` (el monitor es uno).
--
-- Correr con `SOLO=BDI node scripts/aplicar-sql.mjs sql/migrate-conteo-pedidos.sql conteo_pedidos`. Idempotente.

create table if not exists conteo_pedidos (
  id          bigint generated always as identity primary key,
  store       text not null check (store in ('bdi', 'zattia')),
  titulo      text not null,
  -- Los productos a contar: [{ pid, name }]. El pid es el del Conteo de depósito (el mismo de las alertas).
  productos   jsonb not null default '[]'::jsonb,
  -- 'a-mano' (elegido en el Conteo de depósito) | 'alertas' (los «No encontrado»).
  origen      text not null default 'a-mano',
  estado      text not null default 'pendiente' check (estado in ('pendiente', 'hecho', 'cancelado')),
  creado_por  text,
  creado_en   timestamptz not null default now(),
  cerrado_en  timestamptz,
  cerrado_por text
);

create index if not exists conteo_pedidos_estado on conteo_pedidos (store, estado, creado_en desc);

-- El navegador ⛔ le pide filas a Supabase: entra todo por la API con la llave de servicio.
alter table conteo_pedidos enable row level security;
