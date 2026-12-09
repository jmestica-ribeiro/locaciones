-- Gestión industrial › TPS › Obiras
-- Aviso al responsable de aprobación cuando se lo asigna en una obira que ya existe
-- (un admin lo cambia o se lo pone a una obira que no tenía). Antes solo se avisaba
-- al crear la obira o al reenviarla: si se cambiaba el aprobador de una obira En
-- aprobación, el nuevo no se enteraba y era el único que podía aprobarla.
--  · Evento nuevo 'aprobador_asignado' en ObirasAprobaciones (bandeja de salida):
--    lo registra un trigger cuando cambia Obiras.aprobador_id a un usuario, así lo
--    cubre cualquier camino que lo cambie (hoy, guardar_obira).
--  · Al crear la obira no hace falta: el evento 'enviada' ya le avisa al aprobador.
--  · Quitar el aprobador no avisa a nadie.
-- La Edge Function send-notification-email (notificar_obira) le manda el correo al
-- aprobador vigente. Lo ya asignado antes de esta migración no se avisa.

begin;

alter table public."ObirasAprobaciones" drop constraint "ObirasAprobaciones_evento_check";
alter table public."ObirasAprobaciones" add constraint "ObirasAprobaciones_evento_check"
  check (evento = any (array['enviada'::text, 'aprobada'::text, 'rechazada'::text, 'reenviada'::text,
                             'finalizada'::text, 'reabierta'::text, 'aprobador_asignado'::text]));

create or replace function public.obira_aprobador_asignado()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  insert into "ObirasAprobaciones" (obira_id, evento, usuario_id) values (new.id, 'aprobador_asignado', auth.uid());
  return new;
end;
$function$;

revoke all on function public.obira_aprobador_asignado() from public, anon, authenticated;

create trigger "Obiras_aprobador_asignado"
  after update of aprobador_id on public."Obiras"
  for each row
  when (new.aprobador_id is distinct from old.aprobador_id and new.aprobador_id is not null)
  execute function public.obira_aprobador_asignado();

commit;
