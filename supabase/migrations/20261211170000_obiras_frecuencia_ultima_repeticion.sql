-- Gestión industrial › TPS › Obiras
-- Verificación de eficacia (PO-MS-0XX, 5.8.2), cambio a 20261211160000_obiras_verificacion_eficacia.sql:
--  · Frecuencia de repetición: días entre la fecha de ocurrencia y la fecha de la última repetición
--    (antes era el promedio entre repeticiones). Sin repeticiones, 0.
--  · Período de verificación: la frecuencia si es mayor a 3 meses; si es menor o igual (o 0),
--    3 meses. "Mayor a 3 meses" se mide en meses calendario sobre las fechas de la frecuencia: la
--    última repetición es posterior a la fecha de ocurrencia + 3 meses (01/06 → 01/09 son 3 meses,
--    y el período es 3 meses aunque se cuente desde un inicio en que 3 meses son menos días).
-- Misma firma (frecuencia_dias sigue numeric, ahora siempre entero). finalizar_obiras_verificadas no cambia.

begin;

create or replace function public.obira_verificacion(p_obira_id bigint)
returns table (frecuencia_dias numeric, implementadas_el date, inicio date, fin date, repetida_el date)
language sql
stable
set search_path to 'public'
as $function$
  select f.dias::numeric, cm.impl, v.inicio,
         case when f.ultima > (o.fecha_ocurrencia + interval '3 months')::date
              then v.inicio + f.dias
              else (v.inicio + interval '3 months')::date end,
         (select min(r.fecha) from "ObirasRepeticiones" r where r.obira_id = o.id and r.fecha > cm.impl)
  from "Obiras" o
  cross join lateral (
    select max(r.fecha) as ultima, coalesce(max(r.fecha) - o.fecha_ocurrencia, 0) as dias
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

commit;
