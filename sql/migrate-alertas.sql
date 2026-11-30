-- bases: bdi
-- Alertas: la bandeja de ADMINISTRACIÓN del monitor (Bruno 28-nov y 30-nov-2026).
--
-- Una alerta es un problema que alguien tiene que mirar, guardado (⛔ calculado al abrir la pantalla):
-- Abierta → Resuelta (A mano / Se corrigió) y, si el problema vuelve, Reabierta (la MISMA fila: `clave`
-- es estable por caso). «No avisar» la deja Sin aviso. La 1ª: «No encontrado» (el armado de la reposición
-- marcó una prenda que el sistema dice que hay en el Depósito y no estaba) ⇒ revisión de stock.
--
-- Sin columna de base aparte: base de BDI con `store`, como `reportes` y `novedades` (el monitor es uno).
--
-- Correr con `SOLO=BDI node scripts/aplicar-sql.mjs sql/migrate-alertas.sql alertas`. Idempotente.

create table if not exists alertas (
  id             uuid primary key default gen_random_uuid(),
  -- El caso, estable: «no-encontrado:zattia:707680_76580». Si vuelve, se reabre esta fila.
  clave          text not null unique,
  tipo           text not null,
  store          text not null check (store in ('bdi', 'zattia')),
  -- La línea (zattia / stunned / bdi): Stunned vive en la base de Zattia.
  linea          text,
  titulo         text not null,
  -- Lo que hace falta para mostrarla y resolverla (producto, talle, sku, veces, armado…).
  datos          jsonb not null default '{}'::jsonb,
  estado         text not null default 'abierta' check (estado in ('abierta', 'reabierta', 'resuelta', 'sin_aviso')),
  abierta_en     timestamptz not null default now(),
  actualizada_en timestamptz not null default now(),
  resuelta_en    timestamptz,
  resuelta_por   text,
  -- Cómo se cerró: 'a_mano' | 'se_corrigio'.
  como           text check (como in ('a_mano', 'se_corrigio')),
  nota           text,
  -- Lo que le pasó, del más viejo al más nuevo: [{ cuando, que, quien?, nota? }].
  historial      jsonb not null default '[]'::jsonb
);

create index if not exists alertas_estado_tipo on alertas (estado, tipo, store);

-- El navegador ⛔ le pide filas a Supabase (Fase S): entra todo por la API con la llave de servicio.
alter table alertas enable row level security;
