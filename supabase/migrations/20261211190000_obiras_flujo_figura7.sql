-- Gestión industrial › TPS › Obiras
-- Flujo de estado de la Figura 7 (diagrama del PO-MS-0XX revisado):
--  · Etapas: 1 Alta del ítem, 2 Contención (acción inmediata), 3 Repeticiones; 4 a 7 sin cambios.
--    (Solo cambian textos y comentarios: las reglas por etapa son las mismas.)
--  · Sin "Sin iniciar": al aprobarla, la obira pasa directo a En proceso.
--  · "En verificación" es un estado: con todas las contramedidas definitivas implementadas y sin
--    repetirse después de implementarlas (obira_estado_gestion). Si se agrega o se desmarca una
--    contramedida, o se repite después de la implementación, vuelve a En proceso.
--  · finalizar_obiras_verificadas pasa a Finalizada las obiras En verificación que cumplieron el período.
-- guardar_obira: el mismo que 20261211180000_obiras_sin_finalizar_a_mano.sql, salvo el estado.

begin;

-- ── Estado de gestión ──────────────────────────────────────────────────────

-- Estado de una obira en gestión (aprobada y no Finalizada).
create or replace function public.obira_estado_gestion(p_obira_id bigint)
returns text
language sql
stable
set search_path to 'public'
as $function$
  select case when v.inicio is not null and v.repetida_el is null then 'En verificación' else 'En proceso' end
  from obira_verificacion(p_obira_id) v;
$function$;

revoke all on function public.obira_estado_gestion(bigint) from public, anon;
grant execute on function public.obira_estado_gestion(bigint) to authenticated, service_role;

-- ── Estados ────────────────────────────────────────────────────────────────

alter table public."Obiras" drop constraint "Obiras_estado_check";
update public."Obiras" set estado = 'En proceso' where estado = 'Sin iniciar';
update public."Obiras" o set estado = 'En verificación'
where o.estado = 'En proceso' and public.obira_estado_gestion(o.id) = 'En verificación';
alter table public."Obiras" add constraint "Obiras_estado_check"
  check (estado = any (array['En aprobación'::text, 'Rechazada'::text, 'En proceso'::text, 'En verificación'::text, 'Finalizada'::text]));

-- ── Guardado ───────────────────────────────────────────────────────────────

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
  v_puede_todo  boolean := true;  -- quien la cargó o un admin (y quien crea una nueva)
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
    if not exists (select 1 from profiles where id = v_aprobador and aprueba_obiras) then
      raise exception 'El responsable de aprobación tiene que ser un gerente o supervisor habilitado para aprobar obiras'
        using errcode = 'check_violation';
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

    -- Quién la modifica: quien la cargó o un admin, todo; el responsable del ítem, las repeticiones
    -- (etapa 3) y las etapas 4 a 7.
    v_puede_todo := v_es_admin or v_actual.created_by = v_uid;
    if not v_puede_todo then
      if v_actual.responsable_id is distinct from v_uid then
        raise exception 'Solo quien cargó la obira #% o un administrador pueden modificarla', v_id using errcode = '42501';
      end if;
      if v_actual.estado not in ('En proceso', 'En verificación', 'Finalizada') then
        raise exception 'Hasta que la obira #% esté aprobada, solo quien la cargó o un administrador pueden modificarla', v_id
          using errcode = '42501';
      end if;
      if v_actual.estado = 'Finalizada' and coalesce(v_pedido, 'Finalizada') <> 'Finalizada' then
        raise exception 'Solo quien cargó la obira o un administrador pueden reabrirla' using errcode = '42501';
      end if;
      -- Los datos generales (etapa 1) y la acción inmediata (etapa 2) quedan como están.
      p_obira := p_obira || jsonb_build_object(
        'sector', v_actual.sector, 'ubicacion', v_actual.ubicacion, 'fecha_ocurrencia', v_actual.fecha_ocurrencia,
        'titulo', v_actual.titulo, 'detalle', v_actual.detalle, 'etapa_constructiva', v_actual.etapa_constructiva,
        'cantidad', v_actual.cantidad, 'unidad', v_actual.unidad, 'accion_inmediata', v_actual.accion_inmediata);
      v_responsable := v_actual.responsable_id;
      v_resp_nombre := v_actual.responsable;
      v_aprobador   := v_actual.aprobador_id;
    end if;

    if v_aprobador is distinct from v_actual.aprobador_id then
      if not v_es_admin then
        raise exception 'Solo un administrador puede cambiar el responsable de aprobación' using errcode = '42501';
      end if;
      if v_aprobador is null and v_actual.estado in ('En aprobación', 'Rechazada') then
        raise exception 'Elegí el responsable de aprobación' using errcode = 'check_violation';
      end if;
      if v_aprobador is not null and not exists (select 1 from profiles where id = v_aprobador and aprueba_obiras) then
        raise exception 'El responsable de aprobación tiene que ser un gerente o supervisor habilitado para aprobar obiras'
          using errcode = 'check_violation';
      end if;
    end if;

    if v_actual.estado in ('En proceso', 'En verificación', 'Finalizada') then
      if v_reenviar then
        raise exception 'La obira ya está aprobada' using errcode = 'check_violation';
      end if;
      -- Repetición nueva: sin id o con un id que esta obira todavía no tiene.
      v_rep_nueva := exists (
        select 1 from jsonb_array_elements(coalesce(p_repeticiones, '[]'::jsonb)) as t(r)
        where nullif(r->>'id', '') is null
           or not exists (select 1 from "ObirasRepeticiones" x where x.obira_id = v_id and x.id = (r->>'id')::uuid));

      -- Finalizada no se pide: la pone finalizar_obiras_verificadas (verificación de eficacia).
      if v_pedido = 'Finalizada' and v_actual.estado <> 'Finalizada' then
        raise exception 'La obira pasa sola a Finalizada al cumplir la verificación de eficacia: no se finaliza a mano'
          using errcode = 'check_violation';
      end if;

      -- Una Finalizada sigue Finalizada salvo con una repetición nueva o si se reabre. El resto queda
      -- En proceso por ahora: al final, con todo guardado, obira_estado_gestion decide si está En
      -- verificación.
      v_estado := case
        when v_actual.estado = 'Finalizada' and not v_rep_nueva and coalesce(v_pedido, 'Finalizada') = 'Finalizada'
          then 'Finalizada'
        else 'En proceso'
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
    elsif v_actual.estado = 'Finalizada' and v_estado <> 'Finalizada' then
      insert into "ObirasAprobaciones" (obira_id, evento, motivo, usuario_id, notificado_at)
      values (v_id, 'reabierta', case when v_rep_nueva then 'Nueva repetición' end, v_uid, now());
    end if;
  end if;

  -- Repeticiones (etapa 3): las cambia quien llega hasta acá, o sea quien cargó la obira, un admin
  -- o, con la obira aprobada, su responsable del ítem.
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
      if not (v_es_admin or v_actual.responsable_id = v_uid or v_actual.created_by = v_uid) then
        raise exception 'Solo el responsable del ítem o quien cargó la obira pueden reprogramar la contramedida «%»', left(c.descripcion, 60)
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

  -- En proceso o En verificación, según las contramedidas y las repeticiones ya guardadas.
  update "Obiras" set estado = obira_estado_gestion(v_id)
  where id = v_id and estado in ('En proceso', 'En verificación');

  -- Valida ya las fechas de repetición (ver validar_fechas_repeticiones).
  set constraints "ObirasRepeticiones_fecha_valida", "Obiras_fecha_ocurrencia_repeticiones" immediate;

  return v_id;
end;
$function$;


-- ── Aprobación: pasa directo a En proceso ──────────────────────────────────
-- La misma que 20261207150000_obiras_aprobacion.sql, salvo 'Sin iniciar' → 'En proceso'.

create or replace function public.resolver_aprobacion_obira(p_id bigint, p_aprobar boolean, p_motivo text default null::text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_obira  "Obiras"%rowtype;
  v_uid    uuid := auth.uid();
  v_motivo text := nullif(trim(p_motivo), '');
  v_estado text := case when p_aprobar then 'En proceso' else 'Rechazada' end;
begin
  select * into v_obira from "Obiras" where id = p_id for update;
  if not found then
    raise exception 'La obira % no existe', p_id;
  end if;
  if v_obira.estado <> 'En aprobación' then
    raise exception 'La obira #% no está pendiente de aprobación (está %)', p_id, v_obira.estado using errcode = 'check_violation';
  end if;
  if v_uid is null or v_uid is distinct from v_obira.aprobador_id then
    raise exception 'Solo el responsable de aprobación de la obira puede aprobarla o rechazarla' using errcode = '42501';
  end if;
  if not p_aprobar and v_motivo is null then
    raise exception 'Indicá el motivo del rechazo' using errcode = 'check_violation';
  end if;

  update "Obiras" set estado = v_estado, updated_at = now() where id = p_id;
  insert into "ObirasAprobaciones" (obira_id, evento, motivo, usuario_id)
  values (p_id, case when p_aprobar then 'aprobada' else 'rechazada' end, case when p_aprobar then null else v_motivo end, v_uid);

  return v_estado;
end;
$function$;

-- ── Status de una contramedida: puede pasar la obira a En verificación ─────
-- La misma que 20261209180000_obiras_permisos.sql, salvo los estados y el recálculo del final.

create or replace function public.cambiar_status_contramedida(p_accion_id uuid, p_status text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid    uuid := auth.uid();
  v_status text := nullif(trim(p_status), '');
  v_obira  bigint;
  v_estado text;
  a        "ObirasAcciones"%rowtype;
begin
  if v_uid is null then
    raise exception 'Sesión no válida: volvé a iniciar sesión' using errcode = '42501';
  end if;
  -- Las mismas opciones que STATUS_DEFINITIVA (src/obiras.js).
  if v_status is null or not (v_status = any (array['Pendiente', 'En curso', 'CM implementada', 'CM implementada y estandarizada'])) then
    raise exception 'Status no válido: %', coalesce(p_status, '(vacío)') using errcode = 'check_violation';
  end if;

  -- Primero la obira y después la contramedida, en el mismo orden que guardar_obira.
  select obira_id into v_obira from "ObirasAcciones" where id = p_accion_id and tipo = 'definitiva';
  if not found then
    raise exception 'La contramedida no existe';
  end if;
  select estado into v_estado from "Obiras" where id = v_obira for update;
  select * into a from "ObirasAcciones" where id = p_accion_id for update;

  if a.responsable_id is distinct from v_uid then
    raise exception 'Solo la persona asignada puede cambiar el status de su contramedida' using errcode = '42501';
  end if;
  if v_estado not in ('En proceso', 'En verificación', 'Finalizada') then
    raise exception 'La obira #% todavía no está aprobada', v_obira using errcode = 'check_violation';
  end if;
  if coalesce(a.aceptacion, 'Pendiente') <> 'Aceptada' and v_status <> 'Pendiente' then
    raise exception 'Primero aceptá la contramedida: hasta que la aceptes, su status queda en Pendiente'
      using errcode = 'check_violation';
  end if;

  update "ObirasAcciones" set status = v_status where id = p_accion_id;

  -- Con todas implementadas pasa a En verificación; si deja de estarlo, vuelve a En proceso.
  update "Obiras" set estado = obira_estado_gestion(v_obira), updated_at = now()
  where id = v_obira and estado in ('En proceso', 'En verificación') and estado <> obira_estado_gestion(v_obira);

  return v_status;
end;
$function$;

-- ── Finalización automática: desde En verificación ─────────────────────────
-- La misma que 20261211160000_obiras_verificacion_eficacia.sql, salvo el estado de partida.

create or replace function public.finalizar_obiras_verificadas()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_n   integer := 0;
  r     record;
begin
  for r in
    select o.id, v.inicio, v.fin
    from "Obiras" o
    cross join lateral obira_verificacion(o.id) v
    where o.estado = 'En verificación'
      and v.fin <= v_hoy
      and v.repetida_el is null
    order by o.id
    for update of o skip locked
  loop
    update "Obiras" set estado = 'Finalizada', updated_at = now() where id = r.id;
    insert into "ObirasAprobaciones" (obira_id, evento, motivo, usuario_id, notificado_at)
    values (r.id, 'finalizada',
            format('Verificación de eficacia: no se repitió del %s al %s',
                   to_char(r.inicio, 'DD/MM/YYYY'), to_char(r.fin, 'DD/MM/YYYY')),
            null, now());
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$function$;

commit;
