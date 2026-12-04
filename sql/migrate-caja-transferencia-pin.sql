-- Caja: la transferencia que el sistema ⛔ conecta (Bruno, 3-dic, tanda del ítem 769 de Tablero).
-- Correr en las DOS bases (ZATTIA y BDI), ANTES de publicar: el handler nuevo escribe `mp_cruce = 'pin'`.
--   node scripts/aplicar-sql.mjs sql/migrate-caja-transferencia-pin.sql   (sin SOLO: las dos; desde el checkout con .env)
--
-- ACEPTAR CON PIN: la plata llegó y el sistema ⛔ la conectó (transferencia mal hecha, monto erróneo, el cruce ⛔ la
-- vio). Autoriza la encargada con su PIN y sale el ticket. `mp_cruce = 'pin'`; quién, motivo y nº de operación van en
-- `confirmacion`. Si en la cuenta de MP en uso había un pago para atar, va en `mp_pago_id` como cualquier cruce.
--
-- INTENTOS DE CRUCE: `mp_intentos` = qué vio cada vuelta del cruce (cuántos pagos leyó, los del monto, el resultado),
-- para explicar al día siguiente una venta que ⛔ entró sola. ⛔ Datos de la clienta. Sin la columna, el cruce anda
-- igual (⛔ anota).
--
-- VERIFICACIÓN (tiene que dar: la columna · el check con los 7 valores, con 'comprobante'):
--   select column_name from information_schema.columns where table_name = 'caja_venta' and column_name = 'mp_intentos';
--   select pg_get_constraintdef(oid) from pg_constraint where conname = 'caja_venta_mp_cruce_check';

alter table caja_venta add column if not exists mp_intentos jsonb;


-- 4-dic (Bruno: «no pueden esperar pq tienen el cliente ahí»): «Me mostró el comprobante» ⇒ `mp_cruce = 'comprobante'`; el
-- pago se ata después (`api/_caja-atar.js`). Va en el MISMO check: 7 valores.
alter table caja_venta drop constraint if exists caja_venta_mp_cruce_check;
alter table caja_venta add constraint caja_venta_mp_cruce_check
  check (mp_cruce in ('solo', 'cajera', 'admin', 'varios', 'otra_cuenta', 'pin', 'comprobante'));
-- Las que esperan su pago (el cron las busca cada 5 min).
create index if not exists caja_venta_comprobante_sin_pago on caja_venta (store, creada_en) where mp_cruce = 'comprobante' and mp_pago_id is null;
