-- Gestión industrial › TPS › Obiras
-- Aprobación de obiras (PO-MS-0XX):
--  · Cada obira tiene un responsable de aprobación (aprobador_id), un usuario de
--    la app que elige quien la carga. Solo un admin puede cambiarlo después.
--  · Una obira nueva queda "En aprobación". Solo su aprobador la aprueba
--    (pasa a "Sin iniciar") o la rechaza con motivo ("Rechazada"). Una rechazada
--    se corrige y se reenvía a aprobación.
--  · Hasta que se aprueba solo se completan las etapas 1 a 3: el análisis
--    (Ishikawa), la causa raíz y las acciones (etapas 4 a 7) quedan bloqueados.
--  · ObirasAprobaciones guarda el historial (envío, aprobación, rechazo, reenvío).
--  · Las escrituras pasan solo por guardar_obira y resolver_aprobacion_obira
--    (security definer), que aplican estas reglas. Borrar sigue siendo de admins.
-- Las obiras que ya existían (Sin iniciar, sin aprobador) quedan como aprobadas.

begin;

-- ── Estados y aprobador ────────────────────────────────────────────────────

alter table public."Obiras" drop constraint "Obiras_estado_check";
alter table public."Obiras" add constraint "Obiras_estado_check"
  check (estado = any (array['En aprobación'::text, 'Rechazada'::text, 'Sin iniciar'::text, 'En gestión'::text, 'Finalizada'::text]));
alter table public."Obiras" alter column estado set default 'En aprobación';

alter table public."Obiras" add column aprobador_id uuid;
alter table public."Obiras" add constraint "Obiras_aprobador_id_fkey"
  foreign key (aprobador_id) references public.profiles(id) on delete set null;
create index "Obiras_aprobador_id_idx" on public."Obiras" using btree (aprobador_id);

-- ── Historial de aprobación ────────────────────────────────────────────────

create table public."ObirasAprobaciones" (
  id         uuid not null default gen_random_uuid(),
  obira_id   bigint not null,
  evento     text not null,
  motivo     text,
  usuario_id uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint "ObirasAprobaciones_pkey" primary key (id),
  constraint "ObirasAprobaciones_evento_check"
    check (evento = any (array['enviada'::text, 'aprobada'::text, 'rechazada'::text, 'reenviada'::text])),
  constraint "ObirasAprobaciones_obira_id_fkey" foreign key (obira_id)
    references public."Obiras"(id) on delete cascade,
  constraint "ObirasAprobaciones_usuario_id_fkey" foreign key (usuario_id)
    references public.profiles(id) on delete set null
);
create index "ObirasAprobaciones_obira_id_idx" on public."ObirasAprobaciones" using btree (obira_id);

revoke all on table public."ObirasAprobaciones" from anon, authenticated;
grant select on table public."ObirasAprobaciones" to authenticated;
grant all on table public."ObirasAprobaciones" to service_role;
alter table public."ObirasAprobaciones" enable row level security;
create policy authenticated_select_obiras_aprobaciones on public."ObirasAprobaciones"
  for select to authenticated using (true);

-- ── Escrituras solo por funciones ──────────────────────────────────────────

drop policy authenticated_insert_obiras on public."Obiras";
drop policy authenticated_update_obiras on public."Obiras";
revoke insert, update on table public."Obiras" from anon, authenticated;

drop policy authenticated_all_obiras_repeticiones on public."ObirasRepeticiones";
create policy authenticated_select_obiras_repeticiones on public."ObirasRepeticiones"
  for select to authenticated using (true);
revoke insert, update, delete on table public."ObirasRepeticiones" from anon, authenticated;

drop policy authenticated_all_obiras_acciones on public."ObirasAcciones";
create policy authenticated_select_obiras_acciones on public."ObirasAcciones"
  for select to authenticated using (true);
revoke insert, update, delete on table public."ObirasAcciones" from anon, authenticated;

-- ── Guardado ───────────────────────────────────────────────────────────────
-- Igual que antes (obira + repeticiones + acciones en una transacción), más:
--   p_obira.aprobador_id  responsable de aprobación (obligatorio al crear)
--   p_obira.reenviar      true para reenviar a aprobación una obira rechazada
-- El estado lo maneja el flujo: al crear queda "En aprobación"; mientras no
-- está aprobada se ignora el estado que venga. Una aprobada solo puede pasar
-- entre Sin iniciar, En gestión y Finalizada.
create or replace function public.guardar_obira(p_obira jsonb, p_repeticiones jsonb, p_acciones jsonb)
returns bigint
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_id        bigint := nullif(p_obira->>'id', '')::bigint;
  v_uid       uuid := auth.uid();
  v_aprobador uuid := nullif(p_obira->>'aprobador_id', '')::uuid;
  v_reenviar  boolean := coalesce((p_obira->>'reenviar')::boolean, false);
  v_estado    text := nullif(p_obira->>'estado', '');
  v_actual    "Obiras"%rowtype;
  v_analisis  boolean;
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

  if v_id is null then
    if v_aprobador is null then
      raise exception 'Elegí el responsable de aprobación' using errcode = 'check_violation';
    end if;
    if v_analisis then
      raise exception 'Las etapas 4 a 7 se habilitan cuando la obira esté aprobada' using errcode = 'check_violation';
    end if;

    insert into "Obiras" (
      sector, ubicacion, fecha_ocurrencia, responsable, titulo, detalle,
      etapa_constructiva, cantidad, unidad, estado, aprobador_id, accion_inmediata
    ) values (
      p_obira->>'sector', nullif(trim(p_obira->>'ubicacion'), ''), (p_obira->>'fecha_ocurrencia')::date,
      nullif(trim(p_obira->>'responsable'), ''), nullif(trim(p_obira->>'titulo'), ''), nullif(trim(p_obira->>'detalle'), ''),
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
      responsable             = nullif(trim(p_obira->>'responsable'), ''),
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

revoke all on function public.guardar_obira(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.guardar_obira(jsonb, jsonb, jsonb) to authenticated, service_role;

-- ── Aprobar / rechazar ─────────────────────────────────────────────────────
-- Solo el responsable de aprobación de la obira. Rechazar exige motivo.
-- Devuelve el estado nuevo.
create or replace function public.resolver_aprobacion_obira(p_id bigint, p_aprobar boolean, p_motivo text default null)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_obira  "Obiras"%rowtype;
  v_uid    uuid := auth.uid();
  v_motivo text := nullif(trim(p_motivo), '');
  v_estado text := case when p_aprobar then 'Sin iniciar' else 'Rechazada' end;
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

revoke all on function public.resolver_aprobacion_obira(bigint, boolean, text) from public, anon;
grant execute on function public.resolver_aprobacion_obira(bigint, boolean, text) to authenticated, service_role;

commit;
