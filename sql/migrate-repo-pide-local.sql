-- Reposición › «Pedir» (Bruno, 30-dic-2026): lo que el Local pide a mano, productos e insumos, para la próxima reposición de Zattia.
-- Correr SÓLO en el proyecto Supabase de ZATTIA, entero. Va DESPUÉS de `migrate-repo-armado.sql`.
--
-- 🔑 `estado` guarda sólo lo que ya se cerró. «Para preparar» ⛔ se guarda: es un pendiente con `armado_id`. Lo que pasó con ese
-- armado se LEE de `repo_armado` (`api/_repo-pide-local.js` › `asentar`): la transferencia ⛔ sabe que esta tabla existe.
-- Sin esta migración todo anda igual, salvo «Pedir», que avisa.
--
-- VERIFICACIÓN:
--   select count(*) from repo_pide_local;                                                                          -- 0, sin error
--   select has_table_privilege('motor', 'repo_pide_local', 'insert');                                              -- true
--   select column_name from information_schema.columns where table_name = 'repo_armado' and column_name = 'insumos'; -- 1 fila
--
-- ROLLBACK (⚠️ se lleva lo pedido):
--   drop table if exists repo_pide_local;
--   alter table repo_armado drop column if exists insumos;

create table if not exists repo_pide_local (
  id               uuid primary key default gen_random_uuid(),
  linea            text not null,
  tipo             text not null check (tipo in ('producto', 'insumo')),
  vid              text not null default '',   -- producto: `pid_sid`. Insumo: su id en la sección Insumos; '' = uno que ⛔ está cargado
  name             text not null,
  size             text not null default '',   -- insumo: la unidad
  sku              text not null default '',
  cant             integer not null check (cant between 1 and 99),
  entregada        integer not null default 0, -- lo que ya salió, en una o en varias reposiciones
  nro              bigint check (nro > 0),     -- el N° de orden de Tienda Nube; null = otro motivo
  texto            text not null default '',
  estado           text not null default 'pendiente' check (estado in ('pendiente', 'preparado', 'no_encontrado', 'sacado')),
  armado_id        text,                       -- con qué reposición está yendo; null = espera
  enviado_en       timestamptz,
  pedido_por       text,                       -- 🔑 sale de perfil.name, NUNCA del body
  creado_en        timestamptz not null default clock_timestamp(),
  cerrado_en       timestamptz,
  sacado_por       text,
  sacado_por_local boolean,
  check (entregada between 0 and cant),
  check (tipo = 'producto' or nro is null),
  -- El motivo es obligatorio en los productos (Bruno 30-dic-2026).
  check (tipo = 'insumo' or nro is not null or btrim(texto) <> '')
);
-- 🔴 La misma orden ⛔ se repite, aunque pidan dos compus a la vez.
create unique index if not exists repo_pide_local_misma_orden on repo_pide_local (linea, vid, nro) where estado = 'pendiente' and nro is not null;
create index if not exists repo_pide_local_vivos on repo_pide_local (linea, creado_en) where estado = 'pendiente';

-- Los insumos que van con una reposición: [{ id, nombre, unidad, cant, listo? }]. El Depósito los marca a mano (⛔ tienen código).
alter table repo_armado add column if not exists insumos jsonb;

-- El navegador nunca lee esta tabla derecho: todo pasa por `api/_repo-armado.js`.
alter table repo_pide_local enable row level security;

-- 🔴 El monitor entra con el rol `motor`: sin su permiso da «permission denied».
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'motor') then
    grant select, insert, update on repo_pide_local to motor;
  end if;
end $$;
