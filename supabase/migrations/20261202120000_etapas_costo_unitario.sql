-- Costo unitario por etapa: permite estimar la certificación actual
-- (cantidad ejecutada × costo) y la proyectada (cantidad total × costo).
alter table public."Etapas"
  add column if not exists costo_unitario numeric not null default 0;
