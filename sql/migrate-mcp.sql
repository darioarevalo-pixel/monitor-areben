-- El MCP de Areben: las claves por persona, lo preparado sin confirmar y el registro de quién hizo qué.
-- Sólo en la base de BDI (una persona no es de una marca). Correr con `node scripts/apply-mcp.mjs`. Idempotente.

create table if not exists mcp_clave (
  id            bigint generated always as identity primary key,
  persona       text not null,
  prefijo       text not null unique,               -- los primeros 12: para encontrarla y nombrarla
  hash          text not null,                      -- SHA-256. El valor no se guarda en ningún lado
  permisos      jsonb not null,                     -- cada permiso con sus marcas: {"stock:ver": ["bdi","zattia"], "fotos:crear": ["zattia"]}
  vence_en      timestamptz not null,
  revocada_en   timestamptz,
  ultimo_uso_en timestamptz,
  creada_por    text not null,
  creada_en     timestamptz not null default now()
);

-- Una solicitud preparada y mostrada. Confirmar guarda ESTO, no lo que diga Claude en ese momento.
create table if not exists mcp_borrador (
  id         uuid primary key default gen_random_uuid(),
  clave_id   bigint not null references mcp_clave(id),
  marca      text not null,
  solicitud  jsonb not null,
  vence_en   timestamptz not null,
  creado_en  timestamptz not null default now()
);

-- Una fila por cada herramienta usada, escrita ANTES de hacer nada. La persona queda copiada: es lo que se lee.
create table if not exists mcp_registro (
  id          bigint generated always as identity primary key,
  en          timestamptz not null default now(),
  clave_id    bigint not null references mcp_clave(id),
  persona     text not null,
  herramienta text not null,
  marca       text,
  pedido      jsonb,
  ok          boolean,                              -- null = empezó y no terminó
  resultado   text,
  ms          integer
);
create index if not exists idx_mcp_registro_en on mcp_registro (en desc);
create index if not exists idx_mcp_registro_clave on mcp_registro (clave_id, en desc);

-- Sólo el servidor (service key): con RLS prendido y sin políticas, la clave pública no lee ni escribe.
alter table mcp_clave enable row level security;
alter table mcp_borrador enable row level security;
alter table mcp_registro enable row level security;
