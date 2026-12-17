-- Quién cargó cada parte: el tooltip de "Actividad de carga" lo muestra.
-- La columna toma auth.uid() sola al insertar, así la app no cambia el insert.
-- Los partes cargados antes de esta migración quedan en null ("sin registrar").
-- FK a auth.users (como Obiras.created_by): no exige que el usuario tenga fila en profiles.
begin;

alter table public."Avance"
  add column if not exists created_by uuid default auth.uid()
    constraint "Avance_created_by_fkey" references auth.users(id) on delete set null;

comment on column public."Avance".created_by is
  'Usuario que cargó el parte (default auth.uid()). Null en partes anteriores al 2026-12-17.';

commit;
