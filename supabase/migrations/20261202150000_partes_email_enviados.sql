-- Registro de partes cuyo correo "Nuevo parte cargado" ya se envió.
-- La Edge Function send-notification-email inserta acá antes de mandar,
-- así cada parte se notifica una sola vez aunque la app reintente.
-- Solo la usa la service role: RLS activo y sin políticas.
create table if not exists public."PartesEmailEnviados" (
  "ID_Parte"  uuid primary key,
  enviado_at  timestamptz not null default now()
);
alter table public."PartesEmailEnviados" enable row level security;
