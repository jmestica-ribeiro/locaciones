-- Borra proyectos de prueba y todo lo que cuelga de ellos.
-- Correr en el SQL Editor de Supabase. Paso 1 solo muestra; paso 2 borra.

-- ── Paso 1: qué se va a borrar ─────────────────────────────────────────────
with p(id) as (values ('123'), ('LACH-123'), ('LACH-001'))
select 'Proyectos' as tabla, count(*) from "Proyectos" where "ID_Proyecto" in (select id from p)
union all select 'Etapas', count(*) from "Etapas" where "ID_Proyecto" in (select id from p)
union all select 'InsumosPlanificados', count(*) from "InsumosPlanificados"
  where "ID_Etapa" in (select "ID"::text from "Etapas" where "ID_Proyecto" in (select id from p))
union all select 'Avance', count(*) from "Avance" where "ID_Proyecto" in (select id from p)
union all select 'Recursos', count(*) from "Recursos"
  where "ID_Avance" in (select id from "Avance" where "ID_Proyecto" in (select id from p))
union all select 'CurvasPlan', count(*) from "CurvasPlan" where "ID_Proyecto" in (select id from p)
union all select 'FotosPartes', count(*) from "FotosPartes" where "ID_Proyecto" in (select id from p)
union all select 'Notificaciones', count(*) from "Notificaciones" where "ID_Proyecto" in (select id from p);

-- ── Paso 2: borrar (todo o nada) ───────────────────────────────────────────
begin;

create temp table _borrar(id text) on commit drop;
insert into _borrar values ('123'), ('LACH-123'), ('LACH-001');

delete from "Recursos"
  where "ID_Avance" in (select id from "Avance" where "ID_Proyecto" in (select id from _borrar));
delete from "Avance" where "ID_Proyecto" in (select id from _borrar);
delete from "InsumosPlanificados"
  where "ID_Etapa" in (select "ID"::text from "Etapas" where "ID_Proyecto" in (select id from _borrar));
delete from "Notificaciones" where "ID_Proyecto" in (select id from _borrar);
-- Etapas, CurvasPlan (y sus puntos) y FotosPartes se borran en cascada con el proyecto
delete from "Proyectos" where "ID_Proyecto" in (select id from _borrar);

commit;
