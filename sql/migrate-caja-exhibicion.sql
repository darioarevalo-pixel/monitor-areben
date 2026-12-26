-- Caja · «Exhibido» y «Pendiente de exhibición» (Bruno, 26-dic-2026). Correr en el Supabase de ZATTIA. Es idempotente y ⛔ toca ninguna venta.
--   SOLO=ZATTIA node scripts/aplicar-sql.mjs sql/migrate-caja-exhibicion.sql caja_exhibicion
--
-- Una fila = «se vendió el exhibido de esta variante» (origen `venta`) o «hay que exhibirla» (origen `manual`). Abierta mientras
-- `cerrado_en` es null. ⛔ Hay índice único: dos ventas del mismo exhibido son dos filas y la Caja las muestra juntas; al cerrar se cierran las dos.
--
-- 🔑 La venta que ⛔ se cobró, se canceló o se anuló ⛔ se borra de acá: la Caja mira `caja_venta` al leer (por eso la clave foránea) y ⛔ la muestra.
-- 🔑 Es la LLAVE de la función: sin la tabla la Caja ⛔ muestra el botón ni la lista, y todo sigue como siempre.
--
-- RLS sin políticas: sólo la toca el handler con la service key.
--
-- VERIFICACIÓN: select rowsecurity from pg_tables where tablename = 'caja_exhibicion';   -- true
-- ROLLBACK: drop table caja_exhibicion;

create table if not exists caja_exhibicion (
  id           uuid primary key default gen_random_uuid(),
  store        text not null default 'zattia',
  product_id   bigint not null,
  size_id      bigint not null,
  sku          text,
  nombre       text,
  talle        text,
  origen       text not null check (origen in ('venta', 'manual')),
  venta_id     uuid references caja_venta (id) on delete cascade,
  creado_en    timestamptz not null default now(),
  creado_por   text,
  cerrado_en   timestamptz,
  cerrado_por  text,
  cierre       text check (cierre in ('lector', 'tilde')),
  check ((origen = 'venta') = (venta_id is not null)),
  check ((cerrado_en is null) = (cierre is null))
);
create index if not exists idx_caja_exhibicion_abiertas on caja_exhibicion (store, creado_en) where cerrado_en is null;
create index if not exists idx_caja_exhibicion_venta on caja_exhibicion (venta_id);
alter table caja_exhibicion enable row level security;
notify pgrst, 'reload schema';
