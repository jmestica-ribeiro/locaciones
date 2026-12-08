-- Gestión industrial › TPS › Obiras
-- Contramedidas definitivas según el PO-MS-0XX revisado (etapa 7 y 5.8.1):
--  · Aceptación: la persona asignada acepta o rechaza la contramedida (el rechazo con
--    motivo). Hasta que la acepta, su status queda en Pendiente. El rechazo le llega por
--    correo al responsable del ítem, que la reasigna (otro responsable) o se la vuelve a
--    enviar (p_acciones[].reenviar). Reasignar o reenviar la deja otra vez Pendiente.
--  · Reprogramación: cambiar la fecha de una contramedida que ya tenía fecha lo puede
--    hacer solo el responsable del ítem (o un administrador), con motivo
--    (p_acciones[].motivo_reprogramacion).
--  · Historial: ObirasAccionesHistorial registra aceptada, rechazada, reasignada,
--    reenviada y reprogramada (quién, cuándo, motivo, fechas). Los rechazos son la
--    bandeja de salida del correo (notificado_at).
--  · Evidencia: se reusan la tabla ObirasArchivos y el bucket privado obiras-archivos
--    (sin uso desde el Ishikawa), ahora por contramedida: path {obira_id}/{accion_id}/...
--    Adjuntan y borran la persona asignada, el responsable del ítem y los administradores;
--    todos los usuarios la ven. Hasta 10 MB: imágenes, PDF, Word y Excel.
--    Una contramedida con evidencia no se puede quitar sin borrar antes la evidencia.
-- Las contramedidas que ya existían quedan aceptadas.

begin;

-- ── Aceptación ─────────────────────────────────────────────────────────────

alter table public."ObirasAcciones"
  add column aceptacion        text,
  add column aceptacion_motivo text,
  add column aceptacion_at     timestamptz;
alter table public."ObirasAcciones" add constraint "ObirasAcciones_aceptacion_check"
  check (aceptacion is null or aceptacion = any (array['Pendiente'::text, 'Aceptada'::text, 'Rechazada'::text]));
-- Las contramedidas que ya existían quedan aceptadas: se asignaron antes de este paso y
-- dejarlas Pendiente bloquearía su status (y las que no tienen usuario no las podría aceptar nadie).
update public."ObirasAcciones" set aceptacion = 'Aceptada' where tipo = 'definitiva' and aceptacion is null;

-- ── Historial de cada contramedida ─────────────────────────────────────────

create table public."ObirasAccionesHistorial" (
  id             uuid not null default gen_random_uuid(),
  accion_id      uuid not null,
  obira_id       bigint not null,
  evento         text not null,
  motivo         text,
  fecha_anterior date,
  fecha_nueva    date,
  responsable_id uuid,          -- persona asignada en ese momento
  usuario_id     uuid,          -- quién lo hizo
  created_at     timestamptz not null default now(),
  notificado_at  timestamptz,   -- bandeja de salida: solo los rechazos mandan correo
  constraint "ObirasAccionesHistorial_pkey" primary key (id),
  constraint "ObirasAccionesHistorial_evento_check"
    check (evento = any (array['aceptada'::text, 'rechazada'::text, 'reasignada'::text, 'reenviada'::text, 'reprogramada'::text])),
  constraint "ObirasAccionesHistorial_accion_id_fkey" foreign key (accion_id)
    references public."ObirasAcciones"(id) on delete cascade,
  constraint "ObirasAccionesHistorial_obira_id_fkey" foreign key (obira_id)
    references public."Obiras"(id) on delete cascade,
  constraint "ObirasAccionesHistorial_responsable_id_fkey" foreign key (responsable_id)
    references public.profiles(id) on delete set null,
  constraint "ObirasAccionesHistorial_usuario_id_fkey" foreign key (usuario_id)
    references public.profiles(id) on delete set null
);
create index "ObirasAccionesHistorial_accion_id_idx" on public."ObirasAccionesHistorial" using btree (accion_id);
create index "ObirasAccionesHistorial_obira_id_idx" on public."ObirasAccionesHistorial" using btree (obira_id);

revoke all on table public."ObirasAccionesHistorial" from anon, authenticated;
grant select on table public."ObirasAccionesHistorial" to authenticated;
grant all on table public."ObirasAccionesHistorial" to service_role;
alter table public."ObirasAccionesHistorial" enable row level security;
create policy authenticated_select_obiras_acciones_historial on public."ObirasAccionesHistorial"
  for select to authenticated using (true);

-- ── Evidencia ──────────────────────────────────────────────────────────────

alter table public."ObirasArchivos"
  add column accion_id  uuid,
  add column tipo       text,
  add column usuario_id uuid;
alter table public."ObirasArchivos" add constraint "ObirasArchivos_accion_id_fkey"
  foreign key (accion_id) references public."ObirasAcciones"(id) on delete cascade;
alter table public."ObirasArchivos" add constraint "ObirasArchivos_usuario_id_fkey"
  foreign key (usuario_id) references public.profiles(id) on delete set null;
alter table public."ObirasArchivos" add constraint "ObirasArchivos_path_key" unique (path);
create index "ObirasArchivos_accion_id_idx" on public."ObirasArchivos" using btree (accion_id);

drop policy authenticated_all_obiras_archivos on public."ObirasArchivos";
create policy authenticated_select_obiras_archivos on public."ObirasArchivos"
  for select to authenticated using (true);
revoke all on table public."ObirasArchivos" from anon;
revoke insert, update, delete, truncate on table public."ObirasArchivos" from authenticated;

update storage.buckets set
  file_size_limit = 10485760,
  allowed_mime_types = array[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif',
    'application/pdf',
    'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
where id = 'obiras-archivos';

/** ¿El usuario actual puede adjuntar o borrar evidencia de esta contramedida? */
create or replace function public.obira_puede_gestionar_evidencia(p_accion_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select exists (
    select 1
    from "ObirasAcciones" a
    join "Obiras" o on o.id = a.obira_id
    where a.id = p_accion_id and a.tipo = 'definitiva'
      and (a.responsable_id = auth.uid() or o.responsable_id = auth.uid()
           or exists (select 1 from profiles p where p.id = auth.uid() and p.rol = 'admin')));
$function$;

/** Subida al bucket: el path tiene que ser {obira_id}/{accion_id}/... de una contramedida que el usuario gestiona. */
create or replace function public.obira_evidencia_subida_permitida(p_path text)
returns boolean
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_obira  text := split_part(p_path, '/', 1);
  v_accion text := split_part(p_path, '/', 2);
begin
  if v_accion !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return exists (select 1 from "ObirasAcciones" a where a.id = v_accion::uuid and a.obira_id::text = v_obira)
     and obira_puede_gestionar_evidencia(v_accion::uuid);
end;
$function$;

/** Borrado del bucket: solo archivos que ya no son evidencia registrada (el registro lo borra eliminar_evidencia_contramedida). */
create or replace function public.obira_evidencia_sin_registro(p_path text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select not exists (select 1 from "ObirasArchivos" f where f.path = p_path);
$function$;

revoke all on function public.obira_puede_gestionar_evidencia(uuid) from public, anon;
revoke all on function public.obira_evidencia_subida_permitida(text) from public, anon;
revoke all on function public.obira_evidencia_sin_registro(text) from public, anon;
grant execute on function public.obira_puede_gestionar_evidencia(uuid) to authenticated, service_role;
grant execute on function public.obira_evidencia_subida_permitida(text) to authenticated, service_role;
grant execute on function public.obira_evidencia_sin_registro(text) to authenticated, service_role;

drop policy "Obiras archivos: subida autenticados" on storage.objects;
create policy "Obiras archivos: subida de evidencia" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'obiras-archivos'::text and public.obira_evidencia_subida_permitida(name));
drop policy "Obiras archivos: borrado autenticados" on storage.objects;
create policy "Obiras archivos: borrado sin registro" on storage.objects
  for delete to authenticated
  using (bucket_id = 'obiras-archivos'::text and public.obira_evidencia_sin_registro(name));

/** Registra un archivo ya subido al bucket como evidencia de la contramedida. Devuelve su id. */
create or replace function public.agregar_evidencia_contramedida(
  p_accion_id uuid, p_path text, p_nombre text, p_tamano bigint default null, p_tipo text default null)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_acc "ObirasAcciones"%rowtype;
  v_id  uuid;
begin
  if auth.uid() is null then
    raise exception 'Sesión no válida: volvé a iniciar sesión' using errcode = '42501';
  end if;
  select * into v_acc from "ObirasAcciones" where id = p_accion_id;
  if not found or v_acc.tipo <> 'definitiva' then
    raise exception 'La contramedida no existe: guardá la obira antes de adjuntar evidencia' using errcode = 'check_violation';
  end if;
  if not obira_puede_gestionar_evidencia(p_accion_id) then
    raise exception 'Solo la persona asignada, el responsable del ítem o un administrador pueden adjuntar evidencia' using errcode = '42501';
  end if;
  if split_part(coalesce(p_path, ''), '/', 1) <> v_acc.obira_id::text or split_part(p_path, '/', 2) <> p_accion_id::text then
    raise exception 'Ruta de archivo inválida' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'obiras-archivos' and name = p_path) then
    raise exception 'El archivo no se terminó de subir' using errcode = 'check_violation';
  end if;

  insert into "ObirasArchivos" (obira_id, accion_id, path, nombre, tamano, tipo, usuario_id)
  values (v_acc.obira_id, p_accion_id, p_path, coalesce(nullif(trim(p_nombre), ''), split_part(p_path, '/', 3)),
          p_tamano, nullif(trim(p_tipo), ''), auth.uid())
  returning id into v_id;
  return v_id;
end;
$function$;

/** Quita una evidencia. Devuelve el path, para que la app borre el archivo del bucket. */
create or replace function public.eliminar_evidencia_contramedida(p_id uuid)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_arch "ObirasArchivos"%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sesión no válida: volvé a iniciar sesión' using errcode = '42501';
  end if;
  select * into v_arch from "ObirasArchivos" where id = p_id;
  if not found then
    raise exception 'La evidencia ya no existe' using errcode = 'check_violation';
  end if;
  if v_arch.accion_id is null or not obira_puede_gestionar_evidencia(v_arch.accion_id) then
    raise exception 'Solo la persona asignada, el responsable del ítem o un administrador pueden borrar evidencia' using errcode = '42501';
  end if;
  delete from "ObirasArchivos" where id = p_id;
  return v_arch.path;
end;
$function$;

revoke all on function public.agregar_evidencia_contramedida(uuid, text, text, bigint, text) from public, anon;
revoke all on function public.eliminar_evidencia_contramedida(uuid) from public, anon;
grant execute on function public.agregar_evidencia_contramedida(uuid, text, text, bigint, text) to authenticated, service_role;
grant execute on function public.eliminar_evidencia_contramedida(uuid) to authenticated, service_role;

-- ── Aceptar o rechazar ─────────────────────────────────────────────────────

/** Solo la persona asignada, mientras está Pendiente. Rechazar requiere motivo. Devuelve la aceptación nueva. */
create or replace function public.responder_contramedida(p_accion_id uuid, p_aceptar boolean, p_motivo text default null)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid    uuid := auth.uid();
  v_acc    "ObirasAcciones"%rowtype;
  v_motivo text := nullif(trim(p_motivo), '');
  v_nueva  text := case when p_aceptar then 'Aceptada' else 'Rechazada' end;
begin
  if v_uid is null then
    raise exception 'Sesión no válida: volvé a iniciar sesión' using errcode = '42501';
  end if;
  select * into v_acc from "ObirasAcciones" where id = p_accion_id for update;
  if not found or v_acc.tipo <> 'definitiva' then
    raise exception 'La contramedida ya no existe' using errcode = 'check_violation';
  end if;
  if v_acc.responsable_id is distinct from v_uid then
    raise exception 'Solo la persona asignada puede aceptar o rechazar la contramedida' using errcode = '42501';
  end if;
  if coalesce(v_acc.aceptacion, 'Pendiente') <> 'Pendiente' then
    raise exception 'La contramedida ya fue %', lower(v_acc.aceptacion) using errcode = 'check_violation';
  end if;
  if not p_aceptar and v_motivo is null then
    raise exception 'Indicá el motivo del rechazo' using errcode = 'check_violation';
  end if;

  update "ObirasAcciones" set
    aceptacion        = v_nueva,
    aceptacion_motivo = case when p_aceptar then null else v_motivo end,
    aceptacion_at     = now()
  where id = p_accion_id;

  insert into "ObirasAccionesHistorial" (accion_id, obira_id, evento, motivo, responsable_id, usuario_id, notificado_at)
  values (p_accion_id, v_acc.obira_id, lower(v_nueva), case when p_aceptar then null else v_motivo end, v_uid, v_uid,
          case when p_aceptar then now() end);
  return v_nueva;
end;
$function$;

revoke all on function public.responder_contramedida(uuid, boolean, text) from public, anon;
grant execute on function public.responder_contramedida(uuid, boolean, text) to authenticated, service_role;

-- ── Guardado ───────────────────────────────────────────────────────────────
-- Igual que en 20261207200000_obiras_estados_tiempo.sql, más las reglas de las
-- contramedidas que ya existían (aceptación, reasignación, reenvío y reprogramación)
-- y el bloqueo de quitar una contramedida con evidencia.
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
  v_es_admin    boolean;
  v_desc        text;
  v_acept       text;
  c             record;
begin
  if v_uid is null then
    raise exception 'Sesión no válida: volvé a iniciar sesión' using errcode = '42501';
  end if;
  v_es_admin := exists (select 1 from profiles where id = v_uid and rol = 'admin');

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
      if not v_es_admin then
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

  -- Una contramedida con evidencia no se quita: primero hay que borrar la evidencia.
  select x.descripcion into v_desc
  from "ObirasAcciones" x
  where x.obira_id = v_id
    and x.id not in (
      select (a->>'id')::uuid from jsonb_array_elements(coalesce(p_acciones, '[]'::jsonb)) as t(a)
      where nullif(a->>'id', '') is not null)
    and exists (select 1 from "ObirasArchivos" f where f.accion_id = x.id)
  limit 1;
  if found then
    raise exception 'La contramedida «%» tiene evidencia adjunta: borrá la evidencia antes de quitarla', left(v_desc, 60)
      using errcode = 'check_violation';
  end if;

  -- Contramedidas: aceptación, reasignación, reenvío y reprogramación.
  for c in
    select nullif(a->>'id', '')::uuid                          as id,
           nullif(trim(a->>'descripcion'), '')                  as descripcion,
           nullif(a->>'fecha', '')::date                        as fecha,
           nullif(a->>'responsable_id', '')::uuid               as responsable_id,
           coalesce(nullif(trim(a->>'status'), ''), 'Pendiente') as status,
           nullif(trim(a->>'motivo_reprogramacion'), '')        as motivo,
           coalesce((a->>'reenviar')::boolean, false)           as reenviar,
           x.id is not null                                     as existe,
           x.fecha                                              as fecha_ant,
           x.responsable_id                                     as resp_ant,
           coalesce(x.aceptacion, 'Pendiente')                  as acept_ant
    from jsonb_array_elements(coalesce(p_acciones, '[]'::jsonb)) as t(a)
    left join "ObirasAcciones" x on x.id = nullif(a->>'id', '')::uuid and x.obira_id = v_id and x.tipo = 'definitiva'
    where a->>'tipo' = 'definitiva'
  loop
    v_acept := case
      when not c.existe then 'Pendiente'
      when c.responsable_id is distinct from c.resp_ant then 'Pendiente'
      when c.reenviar and c.acept_ant = 'Rechazada' then 'Pendiente'
      else c.acept_ant
    end;
    if v_acept <> 'Aceptada' and c.status <> 'Pendiente' then
      raise exception 'La contramedida «%» todavía no fue aceptada por su responsable: su status queda en Pendiente hasta que la acepte',
        left(c.descripcion, 60) using errcode = 'check_violation';
    end if;

    continue when not c.existe;

    if c.fecha_ant is not null and c.fecha is distinct from c.fecha_ant then
      if not (v_es_admin or v_actual.responsable_id = v_uid) then
        raise exception 'Solo el responsable del ítem puede reprogramar la contramedida «%»', left(c.descripcion, 60)
          using errcode = '42501';
      end if;
      if c.motivo is null then
        raise exception 'Indicá el motivo de la reprogramación de la contramedida «%»', left(c.descripcion, 60)
          using errcode = 'check_violation';
      end if;
      insert into "ObirasAccionesHistorial" (accion_id, obira_id, evento, motivo, fecha_anterior, fecha_nueva, responsable_id, usuario_id, notificado_at)
      values (c.id, v_id, 'reprogramada', c.motivo, c.fecha_ant, c.fecha, c.responsable_id, v_uid, now());
    end if;

    if c.responsable_id is distinct from c.resp_ant then
      update "ObirasAcciones" set aceptacion = 'Pendiente', aceptacion_motivo = null, aceptacion_at = null where id = c.id;
      insert into "ObirasAccionesHistorial" (accion_id, obira_id, evento, responsable_id, usuario_id, notificado_at)
      values (c.id, v_id, 'reasignada', c.responsable_id, v_uid, now());
    elsif c.reenviar and c.acept_ant = 'Rechazada' then
      -- Se le vuelve a mandar a la misma persona: el aviso de asignación sale de nuevo.
      update "ObirasAcciones" set aceptacion = 'Pendiente', aceptacion_motivo = null, aceptacion_at = null,
        notificado_responsable_id = null
      where id = c.id;
      insert into "ObirasAccionesHistorial" (accion_id, obira_id, evento, responsable_id, usuario_id, notificado_at)
      values (c.id, v_id, 'reenviada', c.responsable_id, v_uid, now());
    end if;
  end loop;

  -- Acciones: se borran las que ya no vienen y el resto se inserta o actualiza,
  -- así se conservan las marcas de aviso por correo y la aceptación.
  delete from "ObirasAcciones"
  where obira_id = v_id
    and id not in (
      select (a->>'id')::uuid from jsonb_array_elements(coalesce(p_acciones, '[]'::jsonb)) as t(a)
      where nullif(a->>'id', '') is not null);

  insert into "ObirasAcciones" (id, obira_id, tipo, descripcion, fecha, responsable, responsable_id, status, orden, aceptacion)
  select coalesce(nullif(a->>'id', '')::uuid, gen_random_uuid()), v_id,
         a->>'tipo', nullif(trim(a->>'descripcion'), ''), nullif(a->>'fecha', '')::date,
         coalesce((select nullif(trim(p.nombre), '') from profiles p where p.id = nullif(a->>'responsable_id', '')::uuid),
                  nullif(trim(a->>'responsable'), '')),
         nullif(a->>'responsable_id', '')::uuid, nullif(trim(a->>'status'), ''), ord::integer,
         case when a->>'tipo' = 'definitiva' then 'Pendiente' end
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
-- Igual que en 20261207180000_obiras_correos.sql, más:
--   acciones[].motivo_reprogramacion   el de la última reprogramación (para el aviso de fecha nueva)
--   rechazos                           contramedidas rechazadas sin avisar (al responsable del ítem)
create or replace function public.obira_notificaciones_pendientes(p_obira_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_eventos  jsonb;
  v_acciones jsonb;
  v_rechazos jsonb;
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
  select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('motivo_reprogramacion', (
           select h.motivo from "ObirasAccionesHistorial" h
           where h.accion_id = r.id and h.evento = 'reprogramada'
           order by h.created_at desc limit 1)) order by r.orden), '[]'::jsonb)
  into v_acciones from r;

  with r as (
    update "ObirasAccionesHistorial" h set notificado_at = now()
    where h.obira_id = p_obira_id and h.evento = 'rechazada' and h.notificado_at is null
    returning h.id, h.accion_id, h.motivo, h.usuario_id, h.created_at
  )
  select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('descripcion', a.descripcion, 'fecha', a.fecha)
           order by r.created_at), '[]'::jsonb)
  into v_rechazos
  from r join "ObirasAcciones" a on a.id = r.accion_id;

  return jsonb_build_object('eventos', v_eventos, 'acciones', v_acciones, 'rechazos', v_rechazos);
end;
$function$;

revoke all on function public.obira_notificaciones_pendientes(bigint) from public, anon, authenticated;
grant execute on function public.obira_notificaciones_pendientes(bigint) to service_role;

commit;
