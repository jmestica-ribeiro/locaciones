-- Gestión industrial › TPS › Obiras
-- Fecha de repetición (PO-MS-0XX, etapa 2): tiene que ser posterior a la fecha
-- de ocurrencia de la obira y no puede ser futura (hora de Argentina).
--
-- Se controla con constraint triggers diferidos en las dos tablas, para que
-- guardar_obira pueda cambiar la fecha de ocurrencia y reemplazar las
-- repeticiones en la misma transacción: se valida el estado final, no los pasos
-- intermedios. guardar_obira los fuerza al final (set constraints ... immediate)
-- para que el error salga de la propia llamada con un mensaje claro.

begin;

create or replace function public.validar_fechas_repeticiones()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
declare
  v_obira_id   bigint;
  v_ocurrencia date;
  v_fecha      date;
  v_hoy        date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if tg_table_name = 'Obiras' then
    v_obira_id := new.id;
  else
    v_obira_id := new.obira_id;
  end if;

  select o.fecha_ocurrencia into v_ocurrencia from "Obiras" o where o.id = v_obira_id;
  if not found then
    return null;
  end if;

  select min(r.fecha) into v_fecha
  from "ObirasRepeticiones" r
  where r.obira_id = v_obira_id and r.fecha <= v_ocurrencia;
  if v_fecha is not null then
    raise exception 'La fecha de repetición % tiene que ser posterior a la fecha de ocurrencia (%)',
      to_char(v_fecha, 'DD/MM/YYYY'), to_char(v_ocurrencia, 'DD/MM/YYYY')
      using errcode = 'check_violation';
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

revoke all on function public.validar_fechas_repeticiones() from public, anon, authenticated;

create constraint trigger "ObirasRepeticiones_fecha_valida"
  after insert or update of fecha, obira_id on public."ObirasRepeticiones"
  deferrable initially deferred
  for each row execute function public.validar_fechas_repeticiones();

create constraint trigger "Obiras_fecha_ocurrencia_repeticiones"
  after update of fecha_ocurrencia on public."Obiras"
  deferrable initially deferred
  for each row execute function public.validar_fechas_repeticiones();

-- Igual que en 20261119200520_obiras_ishikawa.sql, más el set constraints final.
create or replace function public.guardar_obira(p_obira jsonb, p_repeticiones jsonb, p_acciones jsonb)
returns bigint
language plpgsql
security invoker
set search_path to 'public'
as $function$
declare
  v_id bigint := nullif(p_obira->>'id', '')::bigint;
begin
  -- Diferidos hasta el final aunque una llamada anterior de la misma transacción los haya forzado.
  set constraints "ObirasRepeticiones_fecha_valida", "Obiras_fecha_ocurrencia_repeticiones" deferred;

  if v_id is null then
    insert into "Obiras" (
      sector, ubicacion, fecha_ocurrencia, responsable, titulo, detalle,
      etapa_constructiva, cantidad, unidad, estado, accion_inmediata, causa_raiz,
      ishikawa_mano_obra, ishikawa_maquinas, ishikawa_materiales,
      ishikawa_metodos, ishikawa_medio_ambiente, ishikawa_medicion
    ) values (
      p_obira->>'sector', nullif(trim(p_obira->>'ubicacion'), ''), (p_obira->>'fecha_ocurrencia')::date,
      nullif(trim(p_obira->>'responsable'), ''), nullif(trim(p_obira->>'titulo'), ''), nullif(trim(p_obira->>'detalle'), ''),
      nullif(trim(p_obira->>'etapa_constructiva'), ''), (p_obira->>'cantidad')::numeric, p_obira->>'unidad',
      coalesce(p_obira->>'estado', 'Sin iniciar'), nullif(trim(p_obira->>'accion_inmediata'), ''), nullif(trim(p_obira->>'causa_raiz'), ''),
      nullif(trim(p_obira->>'ishikawa_mano_obra'), ''), nullif(trim(p_obira->>'ishikawa_maquinas'), ''),
      nullif(trim(p_obira->>'ishikawa_materiales'), ''), nullif(trim(p_obira->>'ishikawa_metodos'), ''),
      nullif(trim(p_obira->>'ishikawa_medio_ambiente'), ''), nullif(trim(p_obira->>'ishikawa_medicion'), '')
    )
    returning id into v_id;
  else
    update "Obiras" set
      sector                  = p_obira->>'sector',
      ubicacion               = nullif(trim(p_obira->>'ubicacion'), ''),
      fecha_ocurrencia        = (p_obira->>'fecha_ocurrencia')::date,
      responsable             = nullif(trim(p_obira->>'responsable'), ''),
      titulo                  = nullif(trim(p_obira->>'titulo'), ''),
      detalle                 = nullif(trim(p_obira->>'detalle'), ''),
      etapa_constructiva      = nullif(trim(p_obira->>'etapa_constructiva'), ''),
      cantidad                = (p_obira->>'cantidad')::numeric,
      unidad                  = p_obira->>'unidad',
      estado                  = coalesce(p_obira->>'estado', 'Sin iniciar'),
      accion_inmediata        = nullif(trim(p_obira->>'accion_inmediata'), ''),
      causa_raiz              = nullif(trim(p_obira->>'causa_raiz'), ''),
      ishikawa_mano_obra      = nullif(trim(p_obira->>'ishikawa_mano_obra'), ''),
      ishikawa_maquinas       = nullif(trim(p_obira->>'ishikawa_maquinas'), ''),
      ishikawa_materiales     = nullif(trim(p_obira->>'ishikawa_materiales'), ''),
      ishikawa_metodos        = nullif(trim(p_obira->>'ishikawa_metodos'), ''),
      ishikawa_medio_ambiente = nullif(trim(p_obira->>'ishikawa_medio_ambiente'), ''),
      ishikawa_medicion       = nullif(trim(p_obira->>'ishikawa_medicion'), ''),
      updated_at              = now()
    where id = v_id;
    if not found then
      raise exception 'La obira % no existe', v_id;
    end if;
  end if;

  delete from "ObirasRepeticiones" where obira_id = v_id;
  insert into "ObirasRepeticiones" (id, obira_id, fecha, cantidad, ubicacion, comentarios)
  select coalesce(nullif(r->>'id', '')::uuid, gen_random_uuid()), v_id,
         (r->>'fecha')::date, nullif(r->>'cantidad', '')::numeric,
         nullif(trim(r->>'ubicacion'), ''), nullif(trim(r->>'comentarios'), '')
  from jsonb_array_elements(coalesce(p_repeticiones, '[]'::jsonb)) as t(r);

  delete from "ObirasAcciones" where obira_id = v_id;
  insert into "ObirasAcciones" (id, obira_id, tipo, descripcion, fecha, responsable, status, orden)
  select coalesce(nullif(a->>'id', '')::uuid, gen_random_uuid()), v_id,
         a->>'tipo', nullif(trim(a->>'descripcion'), ''), nullif(a->>'fecha', '')::date,
         nullif(trim(a->>'responsable'), ''), nullif(trim(a->>'status'), ''), ord::integer
  from jsonb_array_elements(coalesce(p_acciones, '[]'::jsonb)) with ordinality as t(a, ord);

  -- Valida ya las fechas de repetición (ver validar_fechas_repeticiones).
  set constraints "ObirasRepeticiones_fecha_valida", "Obiras_fecha_ocurrencia_repeticiones" immediate;

  return v_id;
end;
$function$;

commit;
