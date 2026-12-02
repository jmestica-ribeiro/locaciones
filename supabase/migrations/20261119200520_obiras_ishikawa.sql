-- Gestión industrial › TPS › Obiras
-- Análisis de causa raíz con diagrama Ishikawa (6M): reemplaza a los archivos
-- adjuntos en el formulario. Cada categoría es texto libre; la conclusión
-- sigue siendo la columna causa_raiz ("Causa raíz preliminar").
-- La tabla ObirasArchivos y el bucket obiras-archivos quedan en la base pero
-- la app ya no los usa.

begin;

alter table public."Obiras"
  add column ishikawa_mano_obra      text,
  add column ishikawa_maquinas       text,
  add column ishikawa_materiales     text,
  add column ishikawa_metodos        text,
  add column ishikawa_medio_ambiente text,
  add column ishikawa_medicion       text;

create or replace function public.guardar_obira(p_obira jsonb, p_repeticiones jsonb, p_acciones jsonb)
returns bigint
language plpgsql
security invoker
set search_path to 'public'
as $function$
declare
  v_id bigint := nullif(p_obira->>'id', '')::bigint;
begin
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

  return v_id;
end;
$function$;

commit;
