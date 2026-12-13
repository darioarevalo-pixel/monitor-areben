-- Los avisos de Mercado Pago (Tablero 2271 › CODIGO ítem 954, Bruno 13-dic): MP avisa «llegó un pago» y el monitor
-- lo lee por id (`api/_mp-aviso.js`), sin esperar a que la búsqueda lo muestre. `pagosDelDia` lo suma.
-- Correr en el proyecto Supabase de ZATTIA y en el de BDI (las dos tienen `mp_cuentas`). Es idempotente.
--
--   mp_cuentas.secreto_aviso → la clave secreta de la firma de los avisos de ESA cuenta (Bruno 13-dic: junto a la
--                              llave, ⛔ en Vercel). 🔴 Como `token`: el navegador ⛔ la lee nunca.
--   mp_aviso                 → un pago por fila, como lo leyó el monitor de MP. `recibido_en` = el PRIMER aviso;
--                              `en_busqueda_en` = cuándo la búsqueda lo mostró por primera vez (la medición).
--                              ⛔ Datos de quien pagó: lo mismo que muestra Pagos recibidos (monto, hora, origen).
--
-- VERIFICACIÓN (correr después):
--   select column_name from information_schema.columns where table_name = 'mp_cuentas' and column_name = 'secreto_aviso';
--   select relname, relrowsecurity from pg_class where relname = 'mp_aviso';   → una fila, relrowsecurity = true.
--
-- ROLLBACK (los avisos dejan de sumarse; la búsqueda sigue como antes):
--   drop table if exists mp_aviso; alter table mp_cuentas drop column if exists secreto_aviso;

alter table mp_cuentas add column if not exists secreto_aviso text;
alter table mp_cuentas add column if not exists aviso_cargado_en timestamptz;

create table if not exists mp_aviso (
  pago_id        text primary key,
  cuenta_id      bigint not null,
  store          text not null,
  monto          numeric not null,
  cuando         timestamptz not null,
  origen         text,
  estado         text not null check (estado in ('aprobado', 'devuelto')),
  recibido_en    timestamptz not null default now(),
  actualizado_en timestamptz,
  en_busqueda_en timestamptz
);

create index if not exists mp_aviso_cuenta_cuando on mp_aviso (cuenta_id, cuando);

alter table mp_aviso enable row level security;
revoke all on mp_aviso from anon, authenticated;
