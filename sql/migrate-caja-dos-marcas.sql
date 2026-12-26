-- Caja · Zattia y Stunned en un solo cobro (`d59f1f3e`; Bruno, 25-dic: «Lo simple»). Correr en el Supabase de ZATTIA, después de
-- `migrate-caja-gift-uso.sql`. Es idempotente y ⛔ toca ninguna venta que ya esté.
--   SOLO=ZATTIA node scripts/aplicar-sql.mjs sql/migrate-caja-dos-marcas.sql caja_venta
--
-- 🔑 Un cobro de las dos son DOS filas de `caja_venta` que entran en el mismo insert. Cada una dice cuál es la otra en
-- `a_mano.junta` = { "id", "primera", "total" }. Con transferencia la clienta manda UNA, por el total: la PRIMERA lleva
-- `espera_monto` = el total de las dos y toma el pago (`mp_pago_id` sigue siendo único: un pago, un cobro). La segunda espera sin monto.
--
-- 🔑 POR QUÉ CON TRIGGER, como la gift card: la venta que espera sale por siete caminos (cruce solo, elegido, varios cobros, otra
-- cuenta, comprobante, PIN, admin) y se cae por uno (cancelar). La segunda acompaña a la primera en la MISMA transacción: ⛔ queda una
-- cobrada y la otra esperando, ni un camino que se olvide.
--
-- 🔑 `caja_dos_marcas()` es la LLAVE: la Caja lo ofrece sólo si contesta `true`. Sin esta migración, todo sigue como siempre.
--   APAGARLO sin publicar: create or replace function caja_dos_marcas() returns boolean language sql stable as $$ select false $$;
--   (lo ya cobrado junto se termina igual: los triggers quedan.)
--
-- VERIFICACIÓN:
--   select caja_dos_marcas();                                                                    -- true
--   select tgname from pg_trigger where tgname like 'caja_venta_junta%' order by 1;              -- 2
-- ROLLBACK (⛔ con un cobro de las dos esperando): drop trigger caja_venta_junta_sigue on caja_venta; drop trigger caja_venta_junta_sola on caja_venta;
--   drop function caja_junta_sigue(); drop function caja_junta_sola(); drop function caja_dos_marcas();

create or replace function caja_dos_marcas() returns boolean language sql stable as $$ select true $$;

/* La primera dejó de esperar (llegó, se confirmó o se canceló), o cambió su confirmación: la segunda queda igual. */
create or replace function caja_junta_sigue() returns trigger language plpgsql as $$
declare v_otra uuid := (new.a_mano #>> '{junta,id}')::uuid; v_n int;
begin
  if old.estado = 'esperando_pago' and new.estado <> 'esperando_pago' then
    update caja_venta set
      estado = new.estado, mp_cruce = new.mp_cruce, mp_pago_en = new.mp_pago_en,
      -- `pagos_junta`: con «Cambiar cuenta», los pagos de la segunda ya con la cuenta a la que fue la plata.
      pagos = coalesce(new.confirmacion -> 'pagos_junta', pagos),
      confirmacion = new.confirmacion - 'pagos_junta',
      a_mano = case when new.mp_pago_id is null then a_mano else jsonb_set(a_mano, '{junta,mp_pago_id}', to_jsonb(new.mp_pago_id)) end,
      cancelada_por = new.cancelada_por, cancelada_motivo = new.cancelada_motivo, actualizada_en = new.actualizada_en
    where id = v_otra and estado = 'esperando_pago';
    get diagnostics v_n = row_count;
    if v_n <> 1 then raise exception 'caja_junta: la otra venta del cobro ya no esperaba la transferencia'; end if;
  elsif new.estado <> 'esperando_pago' and new.confirmacion is distinct from old.confirmacion then
    -- El pago del comprobante que aparece después, o el mail: la segunda dice lo mismo.
    update caja_venta set
      confirmacion = new.confirmacion - 'pagos_junta',
      a_mano = case when new.mp_pago_id is null then a_mano else jsonb_set(a_mano, '{junta,mp_pago_id}', to_jsonb(new.mp_pago_id)) end
    where id = v_otra;
  end if;
  return null;
end $$;

/* La segunda ⛔ sale sola de la espera: el pago y las acciones son de la primera. */
create or replace function caja_junta_sola() returns trigger language plpgsql as $$
begin
  if exists (select 1 from caja_venta where id = (new.a_mano #>> '{junta,id}')::uuid and estado = 'esperando_pago') then
    raise exception 'caja_junta: esta venta se cobra junta con otra y espera la misma transferencia';
  end if;
  return new;
end $$;

drop trigger if exists caja_venta_junta_sigue on caja_venta;
create trigger caja_venta_junta_sigue after update of estado, confirmacion on caja_venta
  for each row when (new.a_mano #>> '{junta,primera}' = 'true') execute function caja_junta_sigue();

drop trigger if exists caja_venta_junta_sola on caja_venta;
create trigger caja_venta_junta_sola before update of estado on caja_venta
  for each row when (old.estado = 'esperando_pago' and new.estado <> 'esperando_pago' and new.a_mano #>> '{junta,primera}' = 'false')
  execute function caja_junta_sola();
