-- Centro de costo de cada equipo (asignación vigente en dw_equipos_por_cc).
-- Lo completa sync-maestros; la carga de partes ofrece solo los equipos del
-- centro de costo de la locación, igual que con el personal.
alter table public."ListadoVehiculos"
  add column if not exists centro_costo text;
