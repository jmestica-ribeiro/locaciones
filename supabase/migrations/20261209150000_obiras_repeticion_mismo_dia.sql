-- Gestión industrial › TPS › Obiras
-- Fecha de repetición (PO-MS-0XX, etapa 2): ya no tiene que ser posterior a la fecha de
-- ocurrencia; no puede ser anterior. Puede ser del mismo día si la repetición pasó después
-- de la carga de la obira. Como la repetición guarda solo la fecha, eso se controla así:
--  · no se puede cargar en el mismo guardado que crea la obira (Obiras.created_at es el
--    momento de esa transacción): se registra una vez guardada la obira;
--  · la obira tiene que haberse cargado ese día (o antes): si se cargó días después de la
--    ocurrencia, una repetición de ese día no puede ser posterior a la carga.
-- Sigue sin poder ser futura (hora de Argentina). Mismos constraint triggers diferidos
-- (ver 20261207120000_obiras_fechas_repeticion.sql); la app aplica la misma regla.

begin;

create or replace function public.validar_fechas_repeticiones()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
declare
  v_obira_id   bigint;
  v_ocurrencia date;
  v_carga      timestamptz;
  v_fecha      date;
  v_hoy        date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if tg_table_name = 'Obiras' then
    v_obira_id := new.id;
  else
    v_obira_id := new.obira_id;
  end if;

  select o.fecha_ocurrencia, o.created_at into v_ocurrencia, v_carga from "Obiras" o where o.id = v_obira_id;
  if not found then
    return null;
  end if;

  select min(r.fecha) into v_fecha
  from "ObirasRepeticiones" r
  where r.obira_id = v_obira_id and r.fecha < v_ocurrencia;
  if v_fecha is not null then
    raise exception 'La fecha de repetición % no puede ser anterior a la fecha de ocurrencia (%)',
      to_char(v_fecha, 'DD/MM/YYYY'), to_char(v_ocurrencia, 'DD/MM/YYYY')
      using errcode = 'check_violation';
  end if;

  -- Del mismo día de la ocurrencia: solo si pasó después de la carga de la obira.
  if exists (select 1 from "ObirasRepeticiones" r where r.obira_id = v_obira_id and r.fecha = v_ocurrencia) then
    if v_carga >= now() then
      raise exception 'Una repetición del mismo día de la ocurrencia (%) se carga después de guardar la obira',
        to_char(v_ocurrencia, 'DD/MM/YYYY')
        using errcode = 'check_violation';
    end if;
    if (v_carga at time zone 'America/Argentina/Buenos_Aires')::date > v_ocurrencia then
      raise exception 'La fecha de repetición % tiene que ser posterior a la fecha de ocurrencia: la obira se cargó el %',
        to_char(v_ocurrencia, 'DD/MM/YYYY'), to_char(v_carga at time zone 'America/Argentina/Buenos_Aires', 'DD/MM/YYYY')
        using errcode = 'check_violation';
    end if;
  end if;

  select max(r.fecha) into v_fecha
  from "ObirasRepeticiones" r
  where r.obira_id = v_obira_id and r.fecha > v_hoy;
  if v_fecha is not null then
    raise exception 'La fecha de repetición % no puede ser futura', to_char(v_fecha, 'DD/MM/YYYY')
      using errcode = 'check_violation';
  end if;

  return null;
end;
$function$;

commit;
