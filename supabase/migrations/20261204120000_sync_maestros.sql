-- Sincronización diaria de ListadoPersonal y ListadoVehiculos desde otro proyecto
-- de Supabase (función Edge `sync-maestros`).
--
--  origen_id        id del registro en el proyecto de origen (clave de la sincronización)
--  activo           false cuando el registro ya no existe en el origen. No se borra para
--                   no romper los partes viejos que lo referencian (Recursos.ID_RecursoFuente).
--  sincronizado_at  última vez que la sincronización lo vio en el origen
--
-- Los registros creados a mano acá (origen_id null) no los toca la sincronización.

alter table public."ListadoPersonal"
  add column if not exists origen_id text,
  add column if not exists activo boolean not null default true,
  add column if not exists sincronizado_at timestamptz;

alter table public."ListadoVehiculos"
  add column if not exists origen_id text,
  add column if not exists activo boolean not null default true,
  add column if not exists sincronizado_at timestamptz;

create unique index if not exists "ListadoPersonal_origen_id_key"  on public."ListadoPersonal"  (origen_id);
create unique index if not exists "ListadoVehiculos_origen_id_key" on public."ListadoVehiculos" (origen_id);

-- Registro de cada corrida (para ver si anduvo y qué cambió)
create table if not exists public."SyncLog" (
  id          bigint generated always as identity primary key,
  inicio      timestamptz not null default now(),
  fin         timestamptz,
  ok          boolean,
  detalle     jsonb,
  error       text
);

alter table public."SyncLog" enable row level security;

-- Solo administradores pueden leer el registro; escribe la función con service role.
drop policy if exists "SyncLog lectura admin" on public."SyncLog";
create policy "SyncLog lectura admin" on public."SyncLog"
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.rol = 'admin'));
