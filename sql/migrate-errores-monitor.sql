-- bases: bdi
-- Errores del monitor, guardados solos (Bruno, 16-dic-2026: «los errores que aparezcan en el sistema no se pueden guardar? asi se
-- ve si se pueden registrar y tomar partida para arreglarlos»). Arranca por la Caja. Los lee el comando /bruno; ⛔ hay pantalla.
--
-- Una fila por vez que pasó. ⛔ Guarda el pedido, la clienta ni credenciales: sólo el texto del cartel, ya limpio
-- (`limpiarTexto`, lib/errores/core.core.js). El usuario sale de la sesión (⛔ del body). Base de BDI, como `reportes`.
--
-- Correr con `SOLO=BDI node scripts/aplicar-sql.mjs sql/migrate-errores-monitor.sql errores_monitor`. Idempotente.

create table if not exists errores_monitor (
  -- Lo genera el navegador: el reenvío de uno que ya entró ⛔ lo repite.
  id         uuid primary key,
  creado_en  timestamptz not null default now(),
  ocurrio_en timestamptz not null,
  usuario    text not null,
  marca      text,
  pantalla   text not null,
  tipo       text not null check (tipo in ('rechazo', 'caida', 'cartel', 'rota')),
  accion     text,
  estado     int,
  texto      text not null check (char_length(texto) between 1 and 400),
  huella     text not null,
  -- Lo que pasa trabajando bien (el PIN por falta de stock, un código que no existe): se guarda, pero ⛔ cuenta como falla.
  normal     boolean not null default false
);

create index if not exists errores_monitor_ocurrio on errores_monitor (ocurrio_en desc);

-- Entra todo por `api/_errores.js` con la llave de servicio. RLS prendido y sin políticas ⇒ la anon key ⛔ lee ni escribe nada.
alter table errores_monitor enable row level security;
