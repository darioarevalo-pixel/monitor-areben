-- Reposición: el pedido «Para preparar» (Bruno 12-dic-2026). Correr en el proyecto Supabase de ZATTIA y en el de BDI,
-- entero, en el SQL Editor de cada uno. Va DESPUÉS de `migrate-repo-armado.sql`.
--
-- 🔑 POR QUÉ. Administración define la lista y aprieta «Enviar a preparar»; quien prepara (Depósito, Local) aprieta Preparar
-- desde «Para preparar». El pedido es la MISMA fila de `repo_armado` con estado `para_preparar`, que pasa a `en_curso` al
-- empezar. `enviado` guarda quién lo mandó, cuándo y la lista COMO SE MANDÓ: descartar la preparación lo devuelve a
-- «Para preparar» con esa lista, y el historial sabe quién la definió (hasta hoy la base no lo decía).
--
-- PRECONDICIONES: la tabla `repo_armado` existe.
-- ⚠️ Sin esta migración la pantalla sigue andando, salvo «Enviar a preparar», que avisa que falta correrla.
--
-- VERIFICACIÓN:
--   select column_name from information_schema.columns where table_name = 'repo_armado' and column_name = 'enviado';  -- 1 fila
--   select indexname from pg_indexes where indexname = 'repo_armado_uno_para_preparar';                                -- 1 fila
--
-- ROLLBACK (los pedidos sin empezar dejan de verse; los armados no cambian):
--   drop index if exists repo_armado_uno_para_preparar;
--   alter table repo_armado drop column if exists enviado;

-- { por, en, pedido }: quién mandó el pedido, cuándo, y la lista tal como se mandó. Null = la preparación se abrió sin pedido.
alter table repo_armado add column if not exists enviado jsonb;

-- 🔴 Un pedido sin empezar por lista: uno nuevo REEMPLAZA al anterior («se pide sobre el stock no sobre lo pendiente a
-- transferir»). El servidor lo pasa a `cancelado` antes de insertar; el índice frena dos «Enviar» al mismo tiempo.
create unique index if not exists repo_armado_uno_para_preparar
  on repo_armado (store, linea, sentido)
  where estado = 'para_preparar';
