-- Tipo de recurso planificado por etapa: material, personal o máquina.
-- Los insumos existentes quedan como "material".
alter table "InsumosPlanificados"
  add column if not exists tipo text not null default 'material';

alter table "InsumosPlanificados"
  drop constraint if exists insumos_planificados_tipo_check;

alter table "InsumosPlanificados"
  add constraint insumos_planificados_tipo_check
  check (tipo in ('material', 'personal', 'maquina'));
