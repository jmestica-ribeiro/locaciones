-- Resumen diario por correo: lo cargado el día anterior en todas las locaciones
-- (quién, a qué hora y dónde), con lo avanzado y el % de avance de cada obra.
--
--  · Destinatarios: NotificacionesConfig con tipo 'resumen_diario' (se eligen en Configuración).
--  · ResumenDiarioConfig: una sola fila. activo + hora de envío (hora de Argentina, 0-23).
--  · ResumenDiarioEnvios: registro de cada envío. El automático se manda una sola vez por día
--    resumido (índice único parcial); los manuales ("Enviar ahora") no tienen límite.
--  · pg_cron llama a la Edge Function send-notification-email cada hora en punto con el
--    secreto del webhook (Vault: notif_webhook_secret). La función compara la hora de
--    Argentina con la configurada y, si coincide, manda el resumen del día anterior.
begin;

-- ── Tipo de destinatario ────────────────────────────────────────────────────
alter table public."NotificacionesConfig" drop constraint "NotificacionesConfig_tipo_check";
alter table public."NotificacionesConfig" add constraint "NotificacionesConfig_tipo_check"
  check (tipo = any (array['parte_cargado'::text, 'npt'::text, 'obira_aprobacion'::text, 'resumen_diario'::text]));

-- ── Configuración (una sola fila) ───────────────────────────────────────────
create table if not exists public."ResumenDiarioConfig" (
  id          smallint primary key default 1 constraint "ResumenDiarioConfig_una_fila" check (id = 1),
  activo      boolean  not null default true,
  hora        smallint not null default 7 constraint "ResumenDiarioConfig_hora_check" check (hora between 0 and 23),
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid() references auth.users(id) on delete set null
);
insert into public."ResumenDiarioConfig" (id) values (1) on conflict (id) do nothing;

alter table public."ResumenDiarioConfig" enable row level security;
create policy resumen_config_admin_select on public."ResumenDiarioConfig" for select to authenticated
  using (exists (select 1 from profiles where profiles.id = auth.uid() and profiles.rol = 'admin'));
create policy resumen_config_admin_update on public."ResumenDiarioConfig" for update to authenticated
  using (exists (select 1 from profiles where profiles.id = auth.uid() and profiles.rol = 'admin'))
  with check (exists (select 1 from profiles where profiles.id = auth.uid() and profiles.rol = 'admin'));

-- ── Registro de envíos ──────────────────────────────────────────────────────
create table if not exists public."ResumenDiarioEnvios" (
  id          bigint generated always as identity primary key,
  fecha       date not null,                 -- día resumido (el día anterior al envío)
  origen      text not null default 'cron' constraint "ResumenDiarioEnvios_origen_check" check (origen in ('cron', 'manual')),
  enviado_at  timestamptz not null default now(),
  enviado_por uuid references auth.users(id) on delete set null, -- null en los automáticos
  enviados    integer not null default 0,
  fallidos    integer not null default 0,
  detalle     text
);
create unique index if not exists "ResumenDiarioEnvios_cron_una_vez"
  on public."ResumenDiarioEnvios" (fecha) where origen = 'cron';
create index if not exists "ResumenDiarioEnvios_enviado_at_idx"
  on public."ResumenDiarioEnvios" (enviado_at desc);

-- Lo escribe solo la Edge Function (service role); los admins lo leen.
alter table public."ResumenDiarioEnvios" enable row level security;
create policy resumen_envios_admin_select on public."ResumenDiarioEnvios" for select to authenticated
  using (exists (select 1 from profiles where profiles.id = auth.uid() and profiles.rol = 'admin'));

grant select, update on table public."ResumenDiarioConfig" to authenticated;
grant select on table public."ResumenDiarioEnvios" to authenticated;
grant all on table public."ResumenDiarioConfig", public."ResumenDiarioEnvios" to service_role;

-- ── Cron: cada hora en punto (la función decide si es la hora configurada) ──
select cron.schedule(
  'resumen-diario-correo',
  '0 * * * *',
  $$
  select net.http_post(
    url     := 'https://glhnhfvdkhfgnrnbwlac.supabase.co/functions/v1/send-notification-email',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'notif_webhook_secret')
    ),
    body    := '{"action":"resumen_diario_cron"}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);

commit;
