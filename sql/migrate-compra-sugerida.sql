-- Compra sugerida (dentro de Compras en Flores): lo que contestó el proveedor de un producto.
--
-- 🔑 Va aparte de `compra_flores` porque se anota aunque ese día ⛔ se compre nada, y una compra pide total mayor a cero.
-- 🔑 Sólo SUMA filas: manda la última de cada producto o variante. «Volver a sugerir» es una fila `repone`, ⛔ un borrado:
-- así queda escrito cuándo dejó de tener y cuándo volvió.
-- 🔑 `variante` vacía = todo el producto. `producto_id` es `producto.id` del ERP de la marca, como texto: es otra base.

create table if not exists compra_flores_respuesta (
  id            text primary key,                    -- `cr<epoch>_<rand>`, generado en el celular: reintentar ⛔ duplica
  marca         text not null,
  proveedor     text not null,
  proveedor_erp_id   text,
  proveedor_local_id text,
  producto_id   text not null,
  producto      text not null,
  variante      text,
  respuesta     text not null check (respuesta in ('sin_stock', 'discontinuado', 'repone')),
  fecha         date not null,
  compra_id     text,                                -- si salió de una compra a la que le faltó
  creado_por    text,
  creado_en     timestamptz not null default now()
);

create index if not exists idx_compra_flores_respuesta_producto on compra_flores_respuesta (marca, producto_id, fecha);

-- Se lee y se escribe sólo por el servidor (`api/_compras-flores.js`).
alter table compra_flores_respuesta enable row level security;
revoke all on compra_flores_respuesta from anon, authenticated;
