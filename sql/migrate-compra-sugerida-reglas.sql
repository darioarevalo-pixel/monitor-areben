-- Compra sugerida: las reglas de cada proveedor (curva, si va con cantidad, mínimos, lo que ⛔ se pide), editables en su ficha.
--
-- 🔑 Sólo SUMA filas: manda la última de cada proveedor, y queda quién la cambió y cuándo.
-- 🔑 Sin fila vale la inicial de `lib/compra-sugerida/reglas.core.js`.

create table if not exists compra_flores_reglas (
  id            text primary key,                    -- `rg<epoch>_<rand>`, generado en el celular: reintentar ⛔ duplica
  marca         text not null,
  proveedor_erp_id text not null,                    -- `proveedor.id` del ERP de la marca, como texto: es otra base
  proveedor     text not null,                       -- su nombre ese día
  reglas        jsonb not null check (jsonb_typeof(reglas) = 'object'),
  creado_por    text,
  creado_en     timestamptz not null default now()
);

create index if not exists idx_compra_flores_reglas_proveedor on compra_flores_reglas (marca, proveedor_erp_id, creado_en);

-- Se lee y se escribe sólo por el servidor (`api/_compras-flores.js`).
alter table compra_flores_reglas enable row level security;
revoke all on compra_flores_reglas from anon, authenticated;
