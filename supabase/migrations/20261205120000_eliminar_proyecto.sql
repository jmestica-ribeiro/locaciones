-- Eliminar un proyecto con todo lo que cuelga de él (solo admin).
-- Se hace en una función para que sea todo o nada y para poder borrar también las
-- notificaciones, que el cliente no puede borrar por RLS.
-- Las fotos del bucket partes-fotos las borra el cliente después (ver deleteProyecto).

create or replace function public.eliminar_proyecto(p_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r jsonb := '{}'::jsonb;
  n int;
begin
  if not exists (select 1 from profiles where id = auth.uid() and rol = 'admin') then
    raise exception 'Solo un administrador puede eliminar proyectos' using errcode = '42501';
  end if;
  if not exists (select 1 from "Proyectos" where "ID_Proyecto" = p_id) then
    raise exception 'El proyecto % no existe', p_id using errcode = 'P0002';
  end if;

  delete from "Recursos"
    where "ID_Avance" in (select id from "Avance" where "ID_Proyecto" = p_id);
  get diagnostics n = row_count; r := r || jsonb_build_object('recursos', n);

  delete from "Avance" where "ID_Proyecto" = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('avances', n);

  -- InsumosPlanificados guarda el ID de la etapa como texto, sin FK
  delete from "InsumosPlanificados"
    where "ID_Etapa" in (select "ID"::text from "Etapas" where "ID_Proyecto" = p_id);
  get diagnostics n = row_count; r := r || jsonb_build_object('insumos', n);

  delete from "Notificaciones" where "ID_Proyecto" = p_id;

  -- Etapas, CurvasPlan (con sus puntos) y FotosPartes caen en cascada
  delete from "Proyectos" where "ID_Proyecto" = p_id;

  return r;
end;
$$;

revoke all on function public.eliminar_proyecto(text) from public, anon;
grant execute on function public.eliminar_proyecto(text) to authenticated;
