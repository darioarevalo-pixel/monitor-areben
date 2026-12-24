-- bases: bdi
-- Exhibición de BDI: la pared de fundas del local (151 lugares), qué hay en cada uno y los cambios.
-- Correr en el proyecto Supabase de BDI (la sección `exhibicion` es `brands: ['bdi']`). Es idempotente.
--
-- 🔑 El STOCK ⛔ vive acá: la ubicación `exhibicion` es del motor (areben-motor sql/135) y sus unidades se suman del libro.
-- Estas tablas dicen DÓNDE va cada funda. Lo que mueve stock son las transferencias y los ajustes del motor.
--
-- · exhibicion_lugar  un renglón por lugar (A1 a H19; A19 ⛔ existe). `product_id` null = el lugar está vacío.
-- · exhibicion_cambio un cambio por lugar a la vez: pendiente → en_reposicion → preparada → retirada → exhibida (o descartada).
--                     `sale_*` null = no hay nada que retirar (lugar vacío o un ajuste). `retiro_ref` = la transferencia en que se fue
--                     la retirada; null con `sale_*` cargado y estado retirada/exhibida = la retirada sigue en el local.
-- · exhibicion_diseno lo que el stock ⛔ sabe de cada diseño: color, estilo, si es de la colección nueva y si es importado. Sin color
--                     ⛔ se propone solo (se puede elegir a mano).
-- · exhibicion_config un renglón: con cuánto stock se cambia el diseño y el nombre de la colección nueva.
--
-- VERIFICACIÓN:
--   select count(*) from exhibicion_lugar;                                   -- 151
--   select stock_minimo, coleccion from exhibicion_config;                   -- 50 · Summer Trip
--   select relname, relrowsecurity from pg_class where relname like 'exhibicion_%' and relkind = 'r';   -- 4, todas en true
--
--   select has_table_privilege('motor', 'public.exhibicion_cambio', 'update');   -- true
--
-- ROLLBACK (se lleva la pared cargada y el historial de cambios; ⛔ toca el stock):
--   drop table if exists exhibicion_cambio, exhibicion_lugar, exhibicion_diseno, exhibicion_config;

create table if not exists exhibicion_lugar (
  lugar       text primary key check (lugar ~ '^[A-H]([1-9]|1[0-9])$' and lugar <> 'A19'),
  product_id  bigint,
  size_id     bigint,
  desde       timestamptz,
  por         text,
  check ((product_id is null) = (size_id is null))
);
insert into exhibicion_lugar (lugar)
  select f || c from unnest(array['A','B','C','D','E','F','G','H']) f, generate_series(1, 19) c where f || c <> 'A19'
  on conflict do nothing;

create table if not exists exhibicion_cambio (
  id               uuid primary key default gen_random_uuid(),
  lugar            text not null references exhibicion_lugar(lugar),
  sale_product_id  bigint,
  sale_size_id     bigint,
  entra_product_id bigint,
  entra_size_id    bigint,
  motivo           text not null check (motivo in ('armado', 'diseno', 'modelo', 'manual', 'fallado', 'faltante')),
  estado           text not null default 'pendiente' check (estado in ('pendiente', 'en_reposicion', 'preparada', 'retirada', 'exhibida', 'descartada')),
  creado_en        timestamptz not null default now(),
  creado_por       text not null,
  enviado_en       timestamptz,
  enviado_por      text,
  preparado_en     timestamptz,
  preparado_por    text,
  retirado_en      timestamptz,
  retirado_por     text,
  exhibido_en      timestamptz,
  exhibido_por     text,
  retiro_ref       uuid,
  check ((sale_product_id is null) = (sale_size_id is null)),
  check ((entra_product_id is null) = (entra_size_id is null)),
  -- Lo que ya salió de Pendientes tiene una funda elegida.
  check (estado in ('pendiente', 'descartada') or entra_product_id is not null)
);
-- 🔴 Un solo cambio abierto por lugar: dos personas eligiendo a la vez ⛔ dejan dos fundas para el mismo gancho.
create unique index if not exists exhibicion_cambio_abierto on exhibicion_cambio (lugar) where estado not in ('exhibida', 'descartada');
create index if not exists exhibicion_cambio_retiro on exhibicion_cambio (retirado_en) where sale_product_id is not null and retiro_ref is null;
create index if not exists exhibicion_cambio_exhibido on exhibicion_cambio (exhibido_en) where estado = 'exhibida';

create table if not exists exhibicion_diseno (
  product_id bigint primary key,
  color      text,
  estilo     text,
  nueva      boolean not null default false,
  importada  boolean not null default false
);

create table if not exists exhibicion_config (
  id           integer primary key default 1 check (id = 1),
  stock_minimo integer not null default 50 check (stock_minimo between 0 and 999),
  coleccion    text not null default 'Summer Trip'
);
insert into exhibicion_config (id) values (1) on conflict do nothing;

-- El navegador nunca lee estas tablas derecho: todo pasa por `api/_exhibicion-bdi.js`.
alter table exhibicion_lugar enable row level security;
alter table exhibicion_cambio enable row level security;
alter table exhibicion_diseno enable row level security;
alter table exhibicion_config enable row level security;

-- 🔴 El monitor entra a esta base con el rol `motor`: sin su permiso la sección da «permission denied» (los tests, como superusuario, ⛔ lo ven).
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'motor') then
    grant select, insert, update, delete on exhibicion_lugar, exhibicion_cambio, exhibicion_diseno, exhibicion_config to motor;
  end if;
end $$;
