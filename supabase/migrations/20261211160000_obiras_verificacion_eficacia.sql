-- Gestión industrial › TPS › Obiras
-- Verificación de eficacia (PO-MS-0XX, 5.8.2): una obira pasa sola a Finalizada cuando, cumplidas
-- sus contramedidas definitivas, el modo de falla no se repite durante el período de verificación.
--  · Frecuencia de repetición: días promedio entre ocurrencias consecutivas (la fecha de ocurrencia
--    y las repeticiones), o sea (última fecha − fecha de ocurrencia) / cantidad de repeticiones.
--    Sin repeticiones (o todas del día de la ocurrencia) es 0.
--  · Período de verificación: la frecuencia de repetición si es mayor a 3 meses; si no, 3 meses.
--  · Empieza el día en que la última contramedida definitiva pasó a implementada (status "CM
--    implementada" o "CM implementada y estandarizada"), o el día en que se reabrió la obira si es
--    posterior. ObirasAcciones.implementada_at guarda ese momento (lo pone un trigger).
--  · Una repetición posterior a la implementación corta la verificación: hay que revisar la causa
--    raíz y las contramedidas (5.5 y 5.8.2). Vuelve a empezar cuando las contramedidas quedan otra
--    vez todas implementadas después de esa repetición (una nueva, o una que se vuelve a marcar).
--  · Todos los días a las 00:10 de Argentina, pg_cron corre finalizar_obiras_verificadas: pasa a
--    Finalizada las obiras En proceso que cumplieron el período. Queda en ObirasAprobaciones
--    ('finalizada', sin usuario, con el período en motivo) y no manda correo.
-- src/obiras.js (verificacionEficacia) hace la misma cuenta para mostrarla en la app.

begin;

-- ── Cuándo se implementó cada contramedida ─────────────────────────────────

alter table public."ObirasAcciones" add column implementada_at timestamptz;

comment on column public."ObirasAcciones".implementada_at is
  'Definitivas: cuándo pasó a implementada (status con "implementada"). Null si no lo está. Lo pone el trigger ObirasAcciones_implementada_at.';

-- Pasar de "CM implementada" a "CM implementada y estandarizada" conserva la fecha; volver a
-- Pendiente o En curso la borra.
create or replace function public.obiras_acciones_implementada_at()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if new.tipo = 'definitiva' and coalesce(new.status, '') ~* 'implementada' then
    if tg_op = 'UPDATE' and coalesce(old.status, '') ~* 'implementada' then
      new.implementada_at := coalesce(old.implementada_at, now());
    else
      new.implementada_at := now();
    end if;
  else
    new.implementada_at := null;
  end if;
  return new;
end;
$function$;

create trigger "ObirasAcciones_implementada_at"
  before insert or update on public."ObirasAcciones"
  for each row execute function public.obiras_acciones_implementada_at();

-- Las que ya estaban implementadas: desde hoy (no hay registro de cuándo pasaron).
update public."ObirasAcciones" set status = status where tipo = 'definitiva' and status ~* 'implementada';

-- ── Cálculo ────────────────────────────────────────────────────────────────

-- Período de verificación de una obira. inicio y fin quedan en null mientras no tenga contramedidas
-- definitivas o alguna no esté implementada; repetida_el es la primera repetición posterior a la
-- implementación (si la hay, no se finaliza).
create or replace function public.obira_verificacion(p_obira_id bigint)
returns table (frecuencia_dias numeric, implementadas_el date, inicio date, fin date, repetida_el date)
language sql
stable
set search_path to 'public'
as $function$
  select f.frecuencia_dias, cm.impl, v.inicio,
         greatest((v.inicio + interval '3 months')::date, v.inicio + ceil(f.frecuencia_dias)::integer),
         (select min(r.fecha) from "ObirasRepeticiones" r where r.obira_id = o.id and r.fecha > cm.impl)
  from "Obiras" o
  cross join lateral (
    select case when count(*) = 0 then 0::numeric
                else (max(r.fecha) - o.fecha_ocurrencia)::numeric / count(*) end as frecuencia_dias
    from "ObirasRepeticiones" r where r.obira_id = o.id
  ) f
  cross join lateral (
    select case when count(*) > 0 and count(*) filter (where a.implementada_at is null) = 0
                then max((a.implementada_at at time zone 'America/Argentina/Buenos_Aires')::date) end as impl
    from "ObirasAcciones" a where a.obira_id = o.id and a.tipo = 'definitiva'
  ) cm
  cross join lateral (
    select case when cm.impl is not null
                then greatest(cm.impl, max((x.created_at at time zone 'America/Argentina/Buenos_Aires')::date)) end as inicio
    from "ObirasAprobaciones" x where x.obira_id = o.id and x.evento = 'reabierta'
  ) v
  where o.id = p_obira_id;
$function$;

revoke all on function public.obira_verificacion(bigint) from public, anon;
grant execute on function public.obira_verificacion(bigint) to authenticated, service_role;

-- ── Finalización automática ────────────────────────────────────────────────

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
    where o.estado = 'En proceso'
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

revoke all on function public.finalizar_obiras_verificadas() from public, anon, authenticated;
grant execute on function public.finalizar_obiras_verificadas() to service_role;

-- 03:10 UTC = 00:10 de Argentina. Con el mismo nombre, cron.schedule actualiza el job.
select cron.schedule('obiras-verificacion-eficacia', '10 3 * * *', $$select public.finalizar_obiras_verificadas()$$);

commit;
