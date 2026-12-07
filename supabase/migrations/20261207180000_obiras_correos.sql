-- Gestión industrial › TPS › Obiras
-- Correos de obiras (PO-MS-0XX):
--  · Responsable del ítem y responsable de cada acción definitiva pasan a ser
--    usuarios de la app (responsable_id). La columna de texto responsable queda
--    como nombre visible: guardar_obira la completa con el nombre del usuario
--    (y conserva el texto de las obiras y acciones anteriores sin usuario).
--  · Bandeja de salida: ObirasAprobaciones.notificado_at marca los eventos ya
--    avisados; en ObirasAcciones, notificado_responsable_id / notificado_fecha
--    guardan a quién y con qué fecha se avisó (cambiar el responsable o la fecha
--    genera un aviso nuevo). La Edge Function send-notification-email (action
--    notificar_obira) reclama lo pendiente con obira_notificaciones_pendientes.
--  · NotificacionesConfig tipo 'obira_aprobacion': quienes reciben copia del
--    aviso de obira para aprobar (además del aprobador).
--  · guardar_obira sincroniza las acciones con upsert (antes borraba y volvía a
--    insertar) para conservar las marcas de aviso.
-- Lo que ya existía se marca como avisado: no se mandan correos retroactivos.

begin;

-- ── Responsables como usuarios ─────────────────────────────────────────────

alter table public."Obiras" add column responsable_id uuid;
alter table public."Obiras" add constraint "Obiras_responsable_id_fkey"
  foreign key (responsable_id) references public.profiles(id) on delete set null;
create index "Obiras_responsable_id_idx" on public."Obiras" using btree (responsable_id);

-- Obiras existentes: se vinculan solo si el nombre coincide con un único usuario.
update public."Obiras" o set responsable_id = p.id
from public.profiles p
where o.responsable_id is null
  and lower(trim(p.nombre)) = lower(trim(o.responsable))
  and (select count(*) from public.profiles p2 where lower(trim(p2.nombre)) = lower(trim(o.responsable))) = 1;

alter table public."ObirasAcciones"
  add column responsable_id            uuid,
  add column notificado_responsable_id uuid,
  add column notificado_fecha          date,
  add column notificado_at             timestamptz;
alter table public."ObirasAcciones" add constraint "ObirasAcciones_responsable_id_fkey"
  foreign key (responsable_id) references public.profiles(id) on delete set null;
create index "ObirasAcciones_responsable_id_idx" on public."ObirasAcciones" using btree (responsable_id);

-- ── Bandeja de salida ──────────────────────────────────────────────────────

alter table public."ObirasAprobaciones" add column notificado_at timestamptz;

update public."ObirasAprobaciones" set notificado_at = created_at where notificado_at is null;
update public."ObirasAcciones"
  set notificado_responsable_id = responsable_id, notificado_fecha = fecha, notificado_at = now();

-- ── Copia del aviso de obira para aprobar ──────────────────────────────────

alter table public."NotificacionesConfig" drop constraint "NotificacionesConfig_tipo_check";
alter table public."NotificacionesConfig" add constraint "NotificacionesConfig_tipo_check"
  check (tipo = any (array['parte_cargado'::text, 'npt'::text, 'obira_aprobacion'::text]));

-- ── Guardado ───────────────────────────────────────────────────────────────
-- Igual que en 20261207150000_obiras_aprobacion.sql, más:
--   p_obira.responsable_id        responsable del ítem (usuario)
--   p_acciones[].responsable_id   responsable de la acción (usuario; se usa en las definitivas)
-- No se exigen en la base para no romper versiones anteriores de la app: los
-- pide el formulario.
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
  v_estado      text := nullif(p_obira->>'estado', '');
  v_actual      "Obiras"%rowtype;
  v_analisis    boolean;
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

    if v_actual.estado in ('Sin iniciar', 'En gestión', 'Finalizada') then
      v_estado := coalesce(v_estado, v_actual.estado);
      if v_estado not in ('Sin iniciar', 'En gestión', 'Finalizada') then
        raise exception 'Una obira aprobada solo puede estar Sin iniciar, En gestión o Finalizada' using errcode = 'check_violation';
      end if;
      if v_reenviar then
        raise exception 'La obira ya está aprobada' using errcode = 'check_violation';
      end if;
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
    end if;
  end if;

  delete from "ObirasRepeticiones" where obira_id = v_id;
  insert into "ObirasRepeticiones" (id, obira_id, fecha, cantidad, ubicacion, comentarios)
  select coalesce(nullif(r->>'id', '')::uuid, gen_random_uuid()), v_id,
         (r->>'fecha')::date, nullif(r->>'cantidad', '')::numeric,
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

-- ── Avisos pendientes ──────────────────────────────────────────────────────
-- Reclama (marca como avisado) lo pendiente de una obira y lo devuelve para que
-- la Edge Function mande los correos. Si un envío falla, la función libera la
-- marca (eventos: notificado_at = null; acciones: vuelve a los valores previos,
-- que se devuelven en prev_*). Dos llamadas simultáneas no reclaman lo mismo.
create or replace function public.obira_notificaciones_pendientes(p_obira_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_eventos  jsonb;
  v_acciones jsonb;
begin
  with r as (
    update "ObirasAprobaciones" set notificado_at = now()
    where obira_id = p_obira_id and notificado_at is null
    returning id, evento, motivo, usuario_id, created_at
  )
  select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at), '[]'::jsonb) into v_eventos from r;

  with pendientes as (
    select a.id, a.notificado_responsable_id, a.notificado_fecha, a.notificado_at
    from "ObirasAcciones" a
    where a.obira_id = p_obira_id and a.tipo = 'definitiva' and a.responsable_id is not null
      and (a.notificado_responsable_id is distinct from a.responsable_id or a.notificado_fecha is distinct from a.fecha)
    for update
  ), r as (
    update "ObirasAcciones" a set
      notificado_responsable_id = a.responsable_id,
      notificado_fecha          = a.fecha,
      notificado_at             = now()
    from pendientes p
    where a.id = p.id
      and (a.notificado_responsable_id is distinct from a.responsable_id or a.notificado_fecha is distinct from a.fecha)
    returning a.id, a.descripcion, a.fecha, a.status, a.responsable_id, a.orden,
              p.notificado_responsable_id as prev_responsable_id,
              p.notificado_fecha          as prev_fecha,
              p.notificado_at             as prev_at
  )
  select coalesce(jsonb_agg(to_jsonb(r) order by r.orden), '[]'::jsonb) into v_acciones from r;

  return jsonb_build_object('eventos', v_eventos, 'acciones', v_acciones);
end;
$function$;

revoke all on function public.obira_notificaciones_pendientes(bigint) from public, anon, authenticated;
grant execute on function public.obira_notificaciones_pendientes(bigint) to service_role;

commit;
