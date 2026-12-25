-- Compras en Flores: lo que se compró en cada viaje, cuánto factura el proveedor y sus fotos.
--
-- 🔑 Vive en la base de BDI, con el PRM (`proveedor_local`): es donde está la ficha del proveedor. `marca` dice para quién
-- se compró.
-- 🔑 Es plata comprometida con el proveedor, ⛔ mercadería: los artículos y las unidades siguen entrando por Ingresos.
-- 🔑 El proveedor va con su NOMBRE además de los dos ids: uno recién cargado tiene sólo el del PRM, y cuando entra su
-- primera orden aparece también en el ERP. Sin claves foráneas: la compra ⛔ se pierde si una ficha se une con otra.

create table if not exists compra_flores (
  id            text primary key,                    -- `cf<epoch>_<rand>`, generado en el celular: reintentar ⛔ duplica
  marca         text not null,
  proveedor     text not null,
  proveedor_erp_id   text,                           -- `proveedor.id` del ERP
  proveedor_local_id text,                           -- `proveedor_local.id` del PRM
  fecha         date not null,
  total         numeric(14,2) not null check (total > 0),
  pagos         jsonb not null,                      -- [{ medio, monto }], la suma es el total
  -- Se guarda como se cargó. El porcentaje es sobre el total que se paga.
  factura_modo  text not null check (factura_modo in ('pesos', 'porcentaje')),
  factura_valor numeric not null check (factura_valor >= 0),
  factura_estado text not null check (factura_estado in ('entregada', 'pendiente', 'sin')),
  factura_para  date,                                -- fecha comprometida, opcional
  fotos         jsonb not null default '[]',         -- urls del Blob
  facturas      jsonb not null default '[]',
  capturas      jsonb not null default '[]',
  productos     jsonb not null default '[]',         -- [{ id, nombre, foto }], los que se marcaron
  creado_por    text,
  creado_en     timestamptz not null default now(),
  actualizado_por text,
  actualizado_en timestamptz not null default now()
);

create index if not exists idx_compra_flores_fecha on compra_flores (marca, fecha desc);

-- Se lee y se escribe sólo por el servidor (`api/_compras-flores.js`).
alter table compra_flores enable row level security;
revoke all on compra_flores from anon, authenticated;
