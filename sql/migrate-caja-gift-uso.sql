-- Gift card de la Caja, parte 2: VENDER (activar), RECARGAR, PAGAR y DEVOLVER el saldo. Correr en el Supabase de ZATTIA, después de
-- `migrate-caja-gift-card.sql`, `migrate-caja-auditoria.sql` y `migrate-caja-erp.sql`. Es idempotente.
--
-- 🔑 POR QUÉ CON TRIGGERS EN `caja_venta`: la venta llega a «cobrada» por siete caminos (efectivo, cruce de la transferencia, varios
-- cobros, otra cuenta, comprobante, PIN, admin) y se cae por tres (cancelar, descartar, anular en el ERP). El saldo se mueve con el
-- ESTADO de la venta, en la MISMA transacción: ⛔ hay venta guardada sin su descuento, ni un camino que se olvide de la tarjeta.
--
-- `caja_venta.gift` = { "ventas": [{ "codigo", "monto" }], "canjes": [{ "codigo", "monto" }] } (⛔ sale al navegador: el código es plata).
--   Al GUARDAR la venta: lo que se paga con la tarjeta se descuenta YA (también si el resto espera una transferencia); la tarjeta que se
--     vende queda `pendiente` y ⛔ se puede usar.
--   Al COBRARSE (⛔ `esperando_pago`): la vendida pasa a `activa`; la que ya estaba activa se RECARGA. Las dos: 12 meses desde hoy.
--   Al CANCELAR, DESCARTAR o ANULAR: vuelve el saldo usado; la vendida queda como estaba. Si ya se gastó lo cargado, ERROR.
-- Los errores para la cajera empiezan con «caja_gift: ».
--
-- VERIFICACIÓN:
--   select tgname from pg_trigger where tgname like 'caja_venta_gift%' order by 1;            -- 2
--   select column_name from information_schema.columns where table_name = 'caja_venta' and column_name = 'gift';
-- ROLLBACK (⛔ con ventas con gift card): drop trigger caja_venta_gift_guardar on caja_venta; drop trigger caja_venta_gift_estado on caja_venta;

alter table caja_venta add column if not exists gift jsonb;
alter table caja_gift_mov add column if not exists vence_antes date;   -- el vencimiento de antes de una recarga, para poder volver
alter table caja_gift_mov drop constraint if exists caja_gift_mov_tipo_check;
alter table caja_gift_mov add constraint caja_gift_mov_tipo_check
  check (tipo in ('activacion', 'recarga', 'canje', 'reverso', 'anulacion', 'prorroga'));
-- Por venta y tarjeta, cada cosa UNA vez (el de `canje` ya está en la parte 1).
create unique index if not exists caja_gift_mov_una_vez on caja_gift_mov (codigo, venta_id, tipo) where venta_id is not null;

create or replace function caja_gift_hoy() returns date language sql stable as
$$ select (now() at time zone 'America/Argentina/Buenos_Aires')::date $$;

/* Lo vendido, ya cobrado: activa o recarga. Repetirla ⛔ suma dos veces. */
create or replace function caja_gift_acreditar(p_venta text, p_gift jsonb, p_por text) returns void language plpgsql as $$
declare x record; c caja_gift_card; vence date := (caja_gift_hoy() + interval '12 months')::date;
begin
  for x in select e ->> 'codigo' as codigo, (e ->> 'monto')::numeric as monto from jsonb_array_elements(coalesce(p_gift -> 'ventas', '[]')) e order by 1 loop
    select * into c from caja_gift_card where codigo = x.codigo for update;
    if exists (select 1 from caja_gift_mov where codigo = x.codigo and venta_id = p_venta and tipo in ('activacion', 'recarga')) then continue; end if;
    if c.estado = 'pendiente' and c.venta_id = p_venta then
      update caja_gift_card set estado = 'activa', saldo = x.monto, vence_en = vence, activada_en = now(), activada_por = p_por where codigo = x.codigo;
      insert into caja_gift_mov (codigo, tipo, monto, saldo_despues, venta_id, por) values (x.codigo, 'activacion', x.monto, x.monto, p_venta, p_por);
    elsif c.estado = 'activa' then
      update caja_gift_card set saldo = c.saldo + x.monto, vence_en = vence where codigo = x.codigo;
      insert into caja_gift_mov (codigo, tipo, monto, saldo_despues, venta_id, por, vence_antes) values (x.codigo, 'recarga', x.monto, c.saldo + x.monto, p_venta, p_por, c.vence_en);
    else
      raise exception 'caja_gift: La gift card ····% no se puede cargar.', right(x.codigo, 4);
    end if;
  end loop;
end $$;

/* La venta se cayó: vuelve todo. Repetirla ⛔ devuelve dos veces. */
create or replace function caja_gift_revertir(p_venta text, p_gift jsonb, p_por text) returns void language plpgsql as $$
declare x record; c caja_gift_card; m caja_gift_mov; queda numeric;
begin
  for x in select e ->> 'codigo' as codigo, (e ->> 'monto')::numeric as monto, t.que
             from (values ('ventas'), ('canjes')) t(que), jsonb_array_elements(coalesce(p_gift -> t.que, '[]')) e order by 1 loop
    select * into c from caja_gift_card where codigo = x.codigo for update;
    if exists (select 1 from caja_gift_mov where codigo = x.codigo and venta_id = p_venta and tipo = 'reverso') then continue; end if;
    if x.que = 'canjes' then
      if not exists (select 1 from caja_gift_mov where codigo = x.codigo and venta_id = p_venta and tipo = 'canje') then continue; end if;
      update caja_gift_card set saldo = c.saldo + x.monto where codigo = x.codigo;
      insert into caja_gift_mov (codigo, tipo, monto, saldo_despues, venta_id, por) values (x.codigo, 'reverso', x.monto, c.saldo + x.monto, p_venta, p_por);
      continue;
    end if;
    -- Vendida y todavía sin cobrar: vuelve a estar sin vender.
    if c.estado = 'pendiente' and c.venta_id = p_venta then
      update caja_gift_card set estado = 'inactiva', monto = null, saldo = null, vence_en = null, venta_id = null, origen = null where codigo = x.codigo;
      continue;
    end if;
    select * into m from caja_gift_mov where codigo = x.codigo and venta_id = p_venta and tipo in ('activacion', 'recarga');
    if not found then continue; end if;
    if c.saldo < x.monto then
      raise exception 'caja_gift: La gift card ····% ya se usó: le quedan $%.', right(x.codigo, 4), trunc(c.saldo);
    end if;
    queda := c.saldo - x.monto;
    if m.tipo = 'activacion' and queda = 0 then
      update caja_gift_card set estado = 'inactiva', monto = null, saldo = null, vence_en = null, venta_id = null, origen = null, activada_en = null, activada_por = null where codigo = x.codigo;
    else
      -- El vencimiento vuelve al de antes sólo si ésta fue la última carga.
      update caja_gift_card set saldo = queda,
        vence_en = case when m.tipo = 'recarga' and not exists (select 1 from caja_gift_mov r where r.codigo = x.codigo and r.tipo = 'recarga' and r.id > m.id) then m.vence_antes else c.vence_en end
      where codigo = x.codigo;
    end if;
    insert into caja_gift_mov (codigo, tipo, monto, saldo_despues, venta_id, por) values (x.codigo, 'reverso', -x.monto, queda, p_venta, p_por);
  end loop;
end $$;

create or replace function caja_gift_al_guardar() returns trigger language plpgsql as $$
declare x record; c caja_gift_card; fin text;
begin
  -- En orden de código: dos ventas con las mismas tarjetas ⛔ se traban entre sí.
  for x in select e ->> 'codigo' as codigo, (e ->> 'monto')::numeric as monto, t.que
             from (values ('ventas'), ('canjes')) t(que), jsonb_array_elements(coalesce(new.gift -> t.que, '[]')) e order by 1 loop
    fin := right(x.codigo, 4);
    if x.monto is null or x.monto <= 0 then raise exception 'caja_gift: Falta el monto de la gift card ····%.', fin; end if;
    if (select count(*) from (values ('ventas'), ('canjes')) t(que), jsonb_array_elements(coalesce(new.gift -> t.que, '[]')) e where e ->> 'codigo' = x.codigo) > 1 then
      raise exception 'caja_gift: La gift card ····% está dos veces en la venta.', fin;
    end if;
    select * into c from caja_gift_card where codigo = x.codigo and store = new.store for update;
    if not found then raise exception 'caja_gift: La gift card ····% no existe.', fin; end if;
    if c.estado = 'anulada' then raise exception 'caja_gift: La gift card ····% está anulada.', fin; end if;
    if c.estado = 'pendiente' then raise exception 'caja_gift: La gift card ····% espera que se confirme el pago de su venta.', fin; end if;
    if c.estado = 'activa' and c.vence_en < caja_gift_hoy() then raise exception 'caja_gift: La gift card ····% venció el %.', fin, to_char(c.vence_en, 'DD/MM/YYYY'); end if;
    if x.que = 'ventas' then
      if c.estado = 'inactiva' then
        update caja_gift_card set estado = 'pendiente', monto = x.monto, saldo = 0, vence_en = (caja_gift_hoy() + interval '12 months')::date, venta_id = new.id::text, origen = 'venta' where codigo = x.codigo;
      end if;
    else
      if c.estado <> 'activa' then raise exception 'caja_gift: La gift card ····% no tiene saldo: todavía no se vendió.', fin; end if;
      if c.saldo < x.monto then raise exception 'caja_gift: La gift card ····% tiene $%.', fin, trunc(c.saldo); end if;
      update caja_gift_card set saldo = c.saldo - x.monto where codigo = x.codigo;
      insert into caja_gift_mov (codigo, tipo, monto, saldo_despues, venta_id, por) values (x.codigo, 'canje', -x.monto, c.saldo - x.monto, new.id::text, new.usuario);
    end if;
  end loop;
  if new.estado <> 'esperando_pago' then perform caja_gift_acreditar(new.id::text, new.gift, new.usuario); end if;
  return null;
end $$;

create or replace function caja_gift_al_cambiar() returns trigger language plpgsql as $$
begin
  if (new.estado in ('cancelada', 'descartada') and old.estado is distinct from new.estado) or (new.anulada is not null and old.anulada is null) then
    perform caja_gift_revertir(new.id::text, new.gift, coalesce(new.anulada ->> 'por', new.usuario));
  elsif old.estado = 'esperando_pago' and new.estado <> 'esperando_pago' then
    perform caja_gift_acreditar(new.id::text, new.gift, new.usuario);
  end if;
  return null;
end $$;

drop trigger if exists caja_venta_gift_guardar on caja_venta;
create trigger caja_venta_gift_guardar after insert on caja_venta
  for each row when (new.gift is not null) execute function caja_gift_al_guardar();
drop trigger if exists caja_venta_gift_estado on caja_venta;
create trigger caja_venta_gift_estado after update of estado, anulada on caja_venta
  for each row when (new.gift is not null) execute function caja_gift_al_cambiar();
