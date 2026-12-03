-- Programa la sincronización diaria de maestros (función Edge `sync-maestros`).
-- NO es una migración: correlo una sola vez en el SQL Editor del proyecto de Locaciones,
-- después de reemplazar <SYNC_SECRET> por el mismo valor que cargaste con
-- `supabase secrets set SYNC_SECRET=...`. No lo commitees con la clave puesta.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- La clave queda guardada en Vault (no en texto plano dentro del job)
select vault.create_secret('<SYNC_SECRET>', 'sync_maestros_secret');

-- Todos los días a las 06:00 UTC = 03:00 hora de Argentina
select cron.schedule(
  'sync-maestros-diario',
  '0 6 * * *',
  $$
  select net.http_post(
    url     := 'https://glhnhfvdkhfgnrnbwlac.supabase.co/functions/v1/sync-maestros',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'sync_maestros_secret')
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);

-- Útil:
--   select * from cron.job;                                         -- ver el job
--   select * from cron.job_run_details order by start_time desc;    -- corridas del cron
--   select * from public."SyncLog" order by id desc limit 10;       -- resultado de cada sync
--   select cron.unschedule('sync-maestros-diario');                 -- darlo de baja
