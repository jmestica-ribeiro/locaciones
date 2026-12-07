-- Gestión industrial › TPS › Obiras
-- Cambios del PO-MS-0XX revisado (Figura 7: flujo de estado de las obiras):
--  · "En gestión" pasa a llamarse "En proceso".
--  · El estado de una obira aprobada se actualiza solo:
--      Sin iniciar → En proceso   cuando se carga análisis (Ishikawa o causa raíz) o una acción.
--      Finalizada  → En proceso   cuando se carga una repetición nueva.
--    Finalizada la decide el usuario (p_obira.estado = 'Finalizada') desde Sin iniciar o En
--    proceso, y la puede reabrir (cualquier otro estado). En proceso no vuelve a Sin iniciar.
--  · ObirasAprobaciones registra también 'finalizada' y 'reabierta' (quién y cuándo). Se
--    guardan ya marcadas como avisadas: no mandan correo.
--  · Cada repetición tiene su unidad de tiempo (antes se asumía la de la obira).
-- Compatible con la versión anterior de la app: si no manda la unidad de la repetición se
-- usa la de la obira, y "En gestión" / "Sin iniciar" se toman como "calculalo solo".

begin;

-- ── Estados ────────────────────────────────────────────────────────────────

alter table public."Obiras" drop constraint "Obiras_estado_check";
update public."Obiras" set estado = 'En proceso' where estado = 'En gestión';
-- Aprobadas que ya tienen análisis o acciones: según el flujo nuevo están En proceso.
update public."Obiras" o set estado = 'En proceso'
where o.estado = 'Sin iniciar'
  and (coalesce(nullif(trim(o.ishikawa_mano_obra), ''), nullif(trim(o.ishikawa_maquinas), ''),
                nullif(trim(o.ishikawa_materiales), ''), nullif(trim(o.ishikawa_metodos), ''),
                nullif(trim(o.ishikawa_medio_ambiente), ''), nullif(trim(o.ishikawa_medicion), ''),
                nullif(trim(o.causa_raiz), '')) is not null
       or exists (select 1 from public."ObirasAcciones" a where a.obira_id = o.id));
alter table public."Obiras" add constraint "Obiras_estado_check"
  check (estado = any (array['En aprobación'::text, 'Rechazada'::text, 'Sin iniciar'::text, 'En proceso'::text, 'Finalizada'::text]));

alter table public."ObirasAprobaciones" drop constraint "ObirasAprobaciones_evento_check";
alter table public."ObirasAprobaciones" add constraint "ObirasAprobaciones_evento_check"
  check (evento = any (array['enviada'::text, 'aprobada'::text, 'rechazada'::text, 'reenviada'::text,
                             'finalizada'::text, 'reabierta'::text]));

-- ── Unidad de cada repetición ──────────────────────────────────────────────

alter table public."ObirasRepeticiones" add column unidad text;
update public."ObirasRepeticiones" r set unidad = o.unidad from public."Obiras" o where o.id = r.obira_id and r.unidad is null;
alter table public."ObirasRepeticiones" add constraint "ObirasRepeticiones_unidad_check"
  check (unidad is null or unidad = any (array['Horas'::text, 'Días'::text, 'Meses'::text]));

-- ── Guardado ───────────────────────────────────────────────────────────────
-- Igual que en 20261207180000_obiras_correos.sql, salvo el estado de las obiras
-- aprobadas (ver arriba) y la unidad de las repeticiones (p_repeticiones[].unidad).
create or replace function public.guardar_obira(p_obira jsonb, p_repeticiones jsonb, p_acciones jsonb)
returns bigint
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_id          bigint := nullif(p_obira->>'id', '')::bigint;
  v_uid         uuid := auth.uid();
  v_aprobador   uuid := nullif(p_obira->>'aprobador_id', '')::uuid;
  v_responsable uuid := nullif(p_obira->>'responsable_id', '')::uuid;
  v_resp_nombre text := nullif(trim(p_obira->>'responsable'), '');
  v_reenviar    boolean := coalesce((p_obira->>'reenviar')::boolean, false);
  v_pedido      text := nullif(p_obira->>'estado', '');
  v_estado      text;
  v_actual      "Obiras"%rowtype;
  v_analisis    boolean;
  v_rep_nueva   boolean := false;
begin
  if v_uid is null then
    raise exception 'Sesión no válida: volvé a iniciar sesión' using errcode = '42501';
  end if;

  -- Diferidos hasta el final aunque una llamada anterior de la misma transacción los haya forzado.
  set constraints "ObirasRepeticiones_fecha_valida", "Obiras_fecha_ocurrencia_repeticiones" deferred;

  -- ¿Trae contenido de las etapas 4 a 7?
  v_analisis := coalesce(
      nullif(trim(p_obira->>'ishikawa_mano_obra'), ''), nullif(trim(p_obira->>'ishikawa_maquinas'), ''),
      nullif(trim(p_obira->>'ishikawa_materiales'), ''), nullif(trim(p_obira->>'ishikawa_metodos'), ''),
      nullif(trim(p_obira->>'ishikawa_medio_ambiente'), ''), nullif(trim(p_obira->>'ishikawa_medicion'), ''),
      nullif(trim(p_obira->>'causa_raiz'), '')) is not null
    or jsonb_array_length(coalesce(p_acciones, '[]'::jsonb)) > 0;

  if v_aprobador is not null and not exists (select 1 from profiles where id = v_aprobador) then
    raise exception 'El responsable de aprobación tiene que ser un usuario de la app' using errcode = 'check_violation';
  end if;
  if v_responsable is not null then
    select coalesce(nullif(trim(nombre), ''), v_resp_nombre) into v_resp_nombre from profiles where id = v_responsable;
    if not found then
      raise exception 'El responsable del ítem tiene que ser un usuario de la app' using errcode = 'check_violation';
    end if;
  end if;

  if v_id is null then
    if v_aprobador is null then
      raise exception 'Elegí el responsable de aprobación' using errcode = 'check_violation';
    end if;
    if v_analisis then
      raise exception 'Las etapas 4 a 7 se habilitan cuando la obira esté aprobada' using errcode = 'check_violation';
    end if;

    insert into "Obiras" (
      sector, ubicacion, fecha_ocurrencia, responsable, responsable_id, titulo, detalle,
      etapa_constructiva, cantidad, unidad, estado, aprobador_id, accion_inmediata
    ) values (
      p_obira->>'sector', nullif(trim(p_obira->>'ubicacion'), ''), (p_obira->>'fecha_ocurrencia')::date,
      v_resp_nombre, v_responsable, nullif(trim(p_obira->>'titulo'), ''), nullif(trim(p_obira->>'detalle'), ''),
      nullif(trim(p_obira->>'etapa_constructiva'), ''), (p_obira->>'cantidad')::numeric, p_obira->>'unidad',
      'En aprobación', v_aprobador, nullif(trim(p_obira->>'accion_inmediata'), '')
    )
    returning id into v_id;

    insert into "ObirasAprobaciones" (obira_id, evento, usuario_id) values (v_id, 'enviada', v_uid);
  else
    select * into v_actual from "Obiras" where id = v_id for update;
    if not found then
      raise exception 'La obira % no existe', v_id;
    end if;

    if v_aprobador is distinct from v_actual.aprobador_id then
      if not exists (select 1 from profiles where id = v_uid and rol = 'admin') then
        raise exception 'Solo un administrador puede cambiar el responsable de aprobación' using errcode = '42501';
      end if;
      if v_aprobador is null and v_actual.estado in ('En aprobación', 'Rechazada') then
        raise exception 'Elegí el responsable de aprobación' using errcode = 'check_violation';
      end if;
    end if;

    if v_actual.estado in ('Sin iniciar', 'En proceso', 'Finalizada') then
      if v_reenviar then
        raise exception 'La obira ya está aprobada' using errcode = 'check_violation';
      end if;
      -- Repetición nueva: sin id o con un id que esta obira todavía no tiene.
      v_rep_nueva := exists (
        select 1 from jsonb_array_elements(coalesce(p_repeticiones, '[]'::jsonb)) as t(r)
        where nullif(r->>'id', '') is null
           or not exists (select 1 from "ObirasRepeticiones" x where x.obira_id = v_id and x.id = (r->>'id')::uuid));

      v_estado := case
        when v_actual.estado = 'Finalizada' then
          case when v_rep_nueva or coalesce(v_pedido, 'Finalizada') <> 'Finalizada' then 'En proceso' else 'Finalizada' end
        when v_pedido = 'Finalizada' then 'Finalizada'
        when v_actual.estado = 'En proceso' or v_analisis then 'En proceso'
        else 'Sin iniciar'
      end;
    else
      if v_analisis then
        raise exception 'Las etapas 4 a 7 se habilitan cuando la obira esté aprobada' using errcode = 'check_violation';
      end if;
      v_estado := v_actual.estado;
      if v_reenviar then
        if v_actual.estado <> 'Rechazada' then
          raise exception 'Solo se puede reenviar a aprobación una obira rechazada' using errcode = 'check_violation';
        end if;
        v_estado := 'En aprobación';
      end if;
    end if;

    update "Obiras" set
      sector                  = p_obira->>'sector',
      ubicacion               = nullif(trim(p_obira->>'ubicacion'), ''),
      fecha_ocurrencia        = (p_obira->>'fecha_ocurrencia')::date,
      responsable             = v_resp_nombre,
      responsable_id          = v_responsable,
      titulo                  = nullif(trim(p_obira->>'titulo'), ''),
      detalle                 = nullif(trim(p_obira->>'detalle'), ''),
      etapa_constructiva      = nullif(trim(p_obira->>'etapa_constructiva'), ''),
      cantidad                = (p_obira->>'cantidad')::numeric,
      unidad                  = p_obira->>'unidad',
      estado                  = v_estado,
      aprobador_id            = v_aprobador,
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

    if v_reenviar then
      insert into "ObirasAprobaciones" (obira_id, evento, usuario_id) values (v_id, 'reenviada', v_uid);
    elsif v_estado = 'Finalizada' and v_actual.estado <> 'Finalizada' then
      insert into "ObirasAprobaciones" (obira_id, evento, usuario_id, notificado_at) values (v_id, 'finalizada', v_uid, now());
    elsif v_actual.estado = 'Finalizada' and v_estado <> 'Finalizada' then
      insert into "ObirasAprobaciones" (obira_id, evento, motivo, usuario_id, notificado_at)
      values (v_id, 'reabierta', case when v_rep_nueva then 'Nueva repetición' end, v_uid, now());
    end if;
  end if;

  delete from "ObirasRepeticiones" where obira_id = v_id;
  insert into "ObirasRepeticiones" (id, obira_id, fecha, cantidad, unidad, ubicacion, comentarios)
  select coalesce(nullif(r->>'id', '')::uuid, gen_random_uuid()), v_id,
         (r->>'fecha')::date, nullif(r->>'cantidad', '')::numeric,
         coalesce(nullif(r->>'unidad', ''), p_obira->>'unidad'),
         nullif(trim(r->>'ubicacion'), ''), nullif(trim(r->>'comentarios'), '')
  from jsonb_array_elements(coalesce(p_repeticiones, '[]'::jsonb)) as t(r);

  -- Acciones: se borran las que ya no vienen y el resto se inserta o actualiza,
  -- así se conservan las marcas de aviso por correo.
  delete from "ObirasAcciones"
  where obira_id = v_id
    and id not in (
      select (a->>'id')::uuid from jsonb_array_elements(coalesce(p_acciones, '[]'::jsonb)) as t(a)
      where nullif(a->>'id', '') is not null);

  insert into "ObirasAcciones" (id, obira_id, tipo, descripcion, fecha, responsable, responsable_id, status, orden)
  select coalesce(nullif(a->>'id', '')::uuid, gen_random_uuid()), v_id,
         a->>'tipo', nullif(trim(a->>'descripcion'), ''), nullif(a->>'fecha', '')::date,
         coalesce((select nullif(trim(p.nombre), '') from profiles p where p.id = nullif(a->>'responsable_id', '')::uuid),
                  nullif(trim(a->>'responsable'), '')),
         nullif(a->>'responsable_id', '')::uuid, nullif(trim(a->>'status'), ''), ord::integer
  from jsonb_array_elements(coalesce(p_acciones, '[]'::jsonb)) with ordinality as t(a, ord)
  on conflict (id) do update set
    tipo           = excluded.tipo,
    descripcion    = excluded.descripcion,
    fecha          = excluded.fecha,
    responsable    = excluded.responsable,
    responsable_id = excluded.responsable_id,
    status         = excluded.status,
    orden          = excluded.orden
  where "ObirasAcciones".obira_id = excluded.obira_id;

  -- Valida ya las fechas de repetición (ver validar_fechas_repeticiones).
  set constraints "ObirasRepeticiones_fecha_valida", "Obiras_fecha_ocurrencia_repeticiones" immediate;

  return v_id;
end;
$function$;

revoke all on function public.guardar_obira(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.guardar_obira(jsonb, jsonb, jsonb) to authenticated, service_role;

commit;
