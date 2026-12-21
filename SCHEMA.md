# Esquema de base de datos — PD Obras

> Base de datos PostgreSQL alojada en Supabase. Todas las tablas tienen RLS (Row Level Security) habilitado.
> Documento generado el 2026-06-14 para facilitar la migración a otro sistema.

---

## Diagrama de relaciones

```
Proyectos (ID_Proyecto)
  ├── Etapas          (ID_Proyecto → Proyectos)
  │     └── InsumosPlanificados  (ID_Etapa → Etapas.ID)
  ├── Avance          (ID_Proyecto, nombre_etapa)
  │     └── Recursos  (ID_Avance → Avance.id)
  ├── CurvasPlan      (ID_Proyecto → Proyectos)
  │     ├── PuntosCurva      (ID_Curva → CurvasPlan.id)        — modo "porcentaje"
  │     └── PuntosCurvaItem  (ID_Curva → CurvasPlan.id,
  │                           ID_Etapa → Etapas.ID)            — modo "item"
  └── FotosPartes     (ID_Proyecto → Proyectos)

Maestros independientes:
  ├── ListadoPersonal
  ├── ListadoVehiculos
  ├── Fases
  └── profiles        (id → auth.users.id)
```

---

## Tablas

### `Proyectos`
Tabla raíz del sistema. Cada registro es una obra o proyecto de construcción.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `ID_Proyecto` | text | NO (PK) | Identificador único del proyecto (ej: `"ROT-AV-PERON"`) |
| `Cliente` | text | NO | Nombre del cliente o comitente |
| `Ubicación` | text | SÍ | Localización geográfica de la obra |
| `Descripción` | text | SÍ | Descripción libre del proyecto |
| `Estado` | text | SÍ | Estado actual: `"En curso"`, `"Finalizado"`, `"Pausado"`, etc. |
| `Tipo_Proyecto` | text | SÍ | Categoría del proyecto |
| `CECO` | text | SÍ | Centro de costos asociado |

**Notas:** `ID_Proyecto` es un texto libre definido por el usuario al crear el proyecto (no autoincremental). Es la clave de referencia usada por la mayoría del resto de las tablas.

---

### `Etapas`
Etapas o ítems contractuales de un proyecto. Cada proyecto tiene múltiples etapas, y el progreso total se calcula ponderando por `incidencia`.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `ID` | uuid | NO (PK) | Identificador único (autogenerado) |
| `ID_Proyecto` | text | NO (FK) | Referencia a `Proyectos.ID_Proyecto` |
| `nombre_etapa` | text | SÍ | Nombre descriptivo de la etapa |
| `fase` | text | SÍ | Tag de agrupación (ej: `"CONSTRUCCIÓN"`, `"SEÑALIZACIÓN"`) |
| `UM` | text | SÍ | Unidad de medida (`m`, `m²`, `m³`, `ml`, `tn`, `u`, etc.) |
| `total` | numeric | SÍ | Cantidad total planificada en la unidad `UM` |
| `incidencia` | numeric | SÍ | Peso porcentual de la etapa sobre el avance total del proyecto (0–100, deben sumar 100) |
| `costo_unitario` | numeric | NO (default 0) | Costo por unidad `UM`. Certificación actual = `min(ejecutado, total) × costo_unitario`; proyectada = `total × costo_unitario` |
| `created_at` | timestamptz | SÍ | Fecha de creación |

**Notas:** El progreso ejecutado de cada etapa se calcula sumando `Avance.total_avance` donde `Avance.nombre_etapa = Etapas.nombre_etapa`. No hay FK directa entre `Avance` y `Etapas` — la relación es por nombre de etapa.

---

### `Avance`
Registros diarios de avance de obra (también llamados "partes diarios"). Cada fila representa un reporte de trabajo de un día.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | uuid | NO (PK) | Identificador único |
| `ID_Proyecto` | text | SÍ | Referencia a `Proyectos.ID_Proyecto` |
| `ID_Parte` | uuid | SÍ | Agrupador lógico: todos los avances de un mismo parte diario comparten este ID |
| `fecha_avance` | date | SÍ | Fecha del parte |
| `nombre_etapa` | text | SÍ | Nombre de la etapa a la que corresponde este avance |
| `fase` | text | SÍ | Fase/tag (copiado de la etapa al momento del registro) |
| `total_avance` | numeric | SÍ | Cantidad ejecutada en esta entrada |
| `UM` | text | SÍ | Unidad de medida del avance |
| `descripcion` | text | SÍ | Descripción de los trabajos realizados |
| `observaciones_parte` | text | SÍ | Observaciones generales del parte |
| `estado_revision` | text | SÍ | Estado de revisión: `"SIN REVISAR"` (default), `"REVISADO"`, `"APROBADO"`, `"RECHAZADO"` |
| `motivo_npt` | text | SÍ | Motivo de tiempo no productivo (NPT), si aplica |
| `tiempo_npt` | bigint | SÍ | Horas de NPT |
| `detalle_npt` | text | SÍ | Descripción detallada del NPT |
| `created_at` | timestamptz | SÍ | Fecha de creación del registro |
| `created_by` | uuid | SÍ (FK) | Usuario que cargó el parte (`auth.users.id`, default `auth.uid()`). Null en los partes anteriores al 2026-12-17. Lo muestra el tooltip de "Actividad de carga" |

**Notas:** Un "parte diario" puede tener múltiples etapas. Todos los registros de un mismo parte comparten el mismo `ID_Parte`. Los recursos utilizados (personal y vehículos) se registran en la tabla `Recursos` referenciando `id` de esta tabla.

---

### `Recursos`
Personal y vehículos utilizados en cada registro de avance. Cada fila es un recurso (una persona o un vehículo) asignado a un parte.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | uuid | NO (PK) | Identificador único |
| `ID_Avance` | uuid | SÍ (FK) | Referencia a `Avance.id` |
| `ID_Etapa` | text | SÍ | Nombre de la etapa a la que se asignó el recurso |
| `tipo_recurso` | text | SÍ | Tipo: `"personal"` o `"vehiculo"` |
| `detalle_recurso` | text | SÍ | Nombre del recurso (ej: nombre y apellido, o código interno del vehículo) |
| `categoria` | text | SÍ | Categoría libre |
| `puesto` | text | SÍ | Puesto del personal (copiado de `ListadoPersonal`) |
| `familia` | text | SÍ | Familia del vehículo: `"Flota Pesada"`, `"Flota Liviana"`, `"Maquinaria"` |
| `subfamilia` | text | SÍ | Subfamilia del vehículo (ej: `"Camioneta"`, `"Retroexcavadora"`) |
| `total_hs` | numeric | SÍ | Horas trabajadas por el recurso en ese parte |
| `observaciones` | text | SÍ | Notas adicionales |
| `ID_RecursoFuente` | uuid | SÍ | UUID del recurso origen en `ListadoPersonal` o `ListadoVehiculos` (referencia lógica, sin FK formal) |
| `created_at` | timestamptz | SÍ | Fecha de creación |

---

### `InsumosPlanificados`
Materiales e insumos planificados por etapa para gestión de compras. Permite estimar costos de adquisición.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | uuid | NO (PK) | Identificador único |
| `ID_Etapa` | text | NO | UUID de la etapa a la que pertenece (referencia a `Etapas.ID`) |
| `tipo` | text | NO | Tipo de recurso: `material` (default), `personal` o `maquina` |
| `nombre` | text | NO | Nombre del recurso: material (`"Hormigón H30"`), puesto (`"Oficial"`) o equipo (`"Retroexcavadora"`) |
| `unidad` | text | SÍ | Unidad de medida (`m³`, `tn`, `kg`, `u`, etc.) |
| `cantidad` | numeric | SÍ | Cantidad planificada a adquirir |
| `costo_unitario` | numeric | SÍ | Precio por unidad (en moneda local) |
| `observaciones` | text | SÍ | Especificaciones, proveedor sugerido, notas |
| `created_at` | timestamptz | SÍ | Fecha de creación |

**Notas:** El costo total estimado de un insumo se calcula como `cantidad × costo_unitario`. `ID_Etapa` almacena el UUID como texto (sin FK formal a `Etapas.ID`).

---

### `ListadoPersonal`
Catálogo maestro de personal de la empresa. Se usa para seleccionar recursos al cargar un parte.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | uuid | NO (PK) | Identificador único |
| `nombre` | text | SÍ | Nombre del empleado |
| `apellido` | text | SÍ | Apellido del empleado |
| `puesto` | text | SÍ | Cargo o función (ej: `"Operario"`, `"Capataz"`) |
| `legajo` | text | SÍ | Número de legajo interno |
| `centro_costo` | text | SÍ | Centro de costo al que pertenece |
| `origen_id` | text | SÍ (único) | id del registro en su proyecto de origen; lo completa la sincronización `sync-maestros`. Null = cargado a mano acá |
| `activo` | boolean | NO (default true) | false cuando el registro ya no existe en el origen. No se borra (lo referencian partes viejos); la carga de partes no lo ofrece |
| `sincronizado_at` | timestamptz | SÍ | Última vez que la sincronización lo vio en el origen |
| `created_at` | timestamptz | SÍ | Fecha de creación |

---

### `ListadoVehiculos`
Catálogo maestro de la flota de vehículos y maquinaria. Se usa para seleccionar recursos al cargar un parte.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | uuid | NO (PK) | Identificador único |
| `interno` | text | SÍ | Código interno del vehículo (ej: `"V-012"`) |
| `dominio` | text | SÍ | Patente/matrícula |
| `familia` | text | SÍ | Categoría: `"Flota Pesada"`, `"Flota Liviana"`, `"Maquinaria"` |
| `subfamilia` | text | SÍ | Subcategoría (ej: `"Camión volcador"`, `"Retroexcavadora"`) |
| `centro_costo` | text | SÍ | Centro de costo de la asignación vigente del equipo (sync desde `dw_equipos_por_cc`). La carga de partes ofrece solo los equipos de `MS YPF VMLOC` o del CECO de la locación |
| `origen_id` | text | SÍ (único) | id del registro en su proyecto de origen; lo completa la sincronización `sync-maestros`. Null = cargado a mano acá |
| `activo` | boolean | NO (default true) | false cuando el registro ya no existe en el origen. No se borra (lo referencian partes viejos); la carga de partes no lo ofrece |
| `sincronizado_at` | timestamptz | SÍ | Última vez que la sincronización lo vio en el origen |
| `created_at` | timestamptz | SÍ | Fecha de creación |

---

### `SyncLog`
Una fila por corrida de la función Edge `sync-maestros` (sincronización diaria de `ListadoPersonal` y `ListadoVehiculos`, cada una desde su propio proyecto de Supabase). Migración: `20261204120000_sync_maestros.sql`; programación: `supabase/sync_maestros_cron.sql`. Solo la leen administradores.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | bigint | NO (PK) | Identificador |
| `inicio` / `fin` | timestamptz | — | Comienzo y fin de la corrida |
| `ok` | boolean | SÍ | true si las dos tablas se sincronizaron sin error |
| `detalle` | jsonb | SÍ | Por tabla: filas en el origen, nuevos, actualizados, desactivados o error |
| `error` | text | SÍ | Errores de la corrida |

---

### `Fases`
Catálogo de fases o tags usados para agrupar etapas dentro de un proyecto.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | uuid | NO (PK) | Identificador único |
| `nombre` | text | NO (único) | Nombre de la fase en mayúsculas (ej: `"CONSTRUCCIÓN"`, `"SEÑALIZACIÓN"`) |
| `created_at` | timestamptz | SÍ | Fecha de creación |

---

### `CurvasPlan`
Curvas de avance planificado (curva S) asociadas a un proyecto. Un proyecto puede tener múltiples curvas.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | uuid | NO (PK) | Identificador único |
| `ID_Proyecto` | text | NO (FK) | Referencia a `Proyectos.ID_Proyecto` |
| `nombre` | text | NO | Nombre de la curva (ej: `"Línea base"`, `"Revisión 1"`) |
| `modo` | text | NO | `"porcentaje"` (default): puntos de % global en `PuntosCurva`. `"item"`: cantidades acumuladas por ítem en `PuntosCurvaItem` |
| `created_at` | timestamptz | SÍ | Fecha de creación |

---

### `PuntosCurva`
Puntos que definen la curva de avance planificado. Cada punto es una fecha con su porcentaje acumulado.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | uuid | NO (PK) | Identificador único |
| `ID_Curva` | uuid | NO (FK) | Referencia a `CurvasPlan.id` |
| `fecha` | date | NO | Fecha del punto |
| `avance` | numeric | NO | Porcentaje de avance planificado (0–100) |
| `created_at` | timestamptz | SÍ | Fecha de creación |

**Restricción:** `avance` debe estar entre 0 y 100.

---

### `PuntosCurvaItem`
Planificación por ítem de las curvas en modo `"item"`. Cada fila es la cantidad **acumulada** planificada de una etapa a una fecha.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | uuid | NO (PK) | Identificador único |
| `ID_Curva` | uuid | NO (FK) | Referencia a `CurvasPlan.id` (on delete cascade) |
| `ID_Etapa` | uuid | NO (FK) | Referencia a `Etapas.ID` (on delete cascade) |
| `fecha` | date | NO | Fecha del punto |
| `cantidad` | numeric | NO | Cantidad acumulada planificada a la fecha, en la `UM` de la etapa (≥ 0) |
| `created_at` | timestamptz | SÍ | Fecha de creación |

**Restricción:** único por (`ID_Curva`, `ID_Etapa`, `fecha`).

**Cálculo:** el % de la curva a cada fecha es `Σ min(cantidad_acum / Etapas.total, 1) × Etapas.incidencia`, igual que el avance real. Entre dos puntos de un mismo ítem se interpola linealmente por días; antes del primer punto el ítem aporta 0 y después del último se mantiene. Ver `src/curvas.js`.

---

### `FotosPartes`
Fotos adjuntas a los partes diarios. Las imágenes se almacenan en Supabase Storage (bucket `partes-fotos`).

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | uuid | NO (PK) | Identificador único |
| `ID_Parte` | uuid | SÍ | Referencia al parte (`Avance.ID_Parte`) |
| `ID_Proyecto` | text | SÍ (FK) | Referencia a `Proyectos.ID_Proyecto` |
| `url` | text | NO | URL pública del archivo en Supabase Storage |
| `nombre` | text | SÍ | Nombre original del archivo |
| `orden` | smallint | SÍ | Orden de visualización (default: 0) |
| `created_at` | timestamptz | SÍ | Fecha de creación |

**Notas:** La ruta en el bucket sigue el patrón `{ID_Proyecto}/{ID_Parte}/{timestamp}.{ext}`.

---

### `profiles`
Perfiles de usuario vinculados al sistema de autenticación de Supabase Auth.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | uuid | NO (PK, FK) | Referencia a `auth.users.id` |
| `nombre` | text | SÍ | Nombre visible del usuario |
| `rol` | text | NO | Rol del usuario: `"admin"` o `"operador"` |
| `created_at` | timestamptz | SÍ | Fecha de creación |
| `aprueba_obiras` | boolean | NO | Gerente o supervisor que se puede elegir como responsable de aprobación de una obira (default `false`). Se marca en Configuración › Usuarios |

**Restricción:** `rol` solo acepta los valores `"admin"` u `"operador"`. El rol, `aprueba_obiras` y los accesos (`aluvional`, `partes_diarios`) los cambia solo un admin (trigger `prevent_self_role_escalation`).

---

## Resumen diario por correo

Correo con todo lo cargado un día en todas las locaciones: quién cargó cada parte, a qué hora y en qué locación, lo avanzado por etapa y el % de avance de cada obra (con lo que sumó ese día). Se configura en Configuración › Resumen diario. Migración: `20261221120000_resumen_diario.sql`.

- **Destinatarios**: `NotificacionesConfig` con tipo `resumen_diario`. Solo correo, sin notificación in-app.
- **Envío automático**: pg_cron (`resumen-diario-correo`, cada hora en punto) llama a la Edge Function `send-notification-email` con `{ action: "resumen_diario_cron" }` y el secreto del webhook (Vault `notif_webhook_secret`). La función manda el resumen del día anterior solo si está activo y la hora de Argentina coincide con la configurada, una sola vez por día.
- **"Cargado el día X"**: partes cuya primera fila de `Avance` se insertó ese día, hora de Argentina (`created_at`). Un parte del 18 cargado el 19 entra en el resumen del 19 (el correo lo marca con "parte del 18/12").
- **Avance de obra**: la misma cuenta que la app (`src/tableroDatos.js`), al cierre del día resumido; "en el día" es la diferencia con el cierre del día anterior.

### `ResumenDiarioConfig`
Una sola fila (`id = 1`).

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | smallint | NO (PK) | Siempre 1 |
| `activo` | boolean | NO (default true) | Si se manda automáticamente |
| `hora` | smallint | NO (default 7) | Hora de envío, hora de Argentina (0–23) |
| `updated_at` | timestamptz | NO | Último cambio |
| `updated_by` | uuid | SÍ (FK) | Usuario que lo cambió (`auth.users.id`) |

### `ResumenDiarioEnvios`
Un registro por envío (automático o manual).

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | bigint | NO (PK, identity) | |
| `fecha` | date | NO | Día resumido |
| `origen` | text | NO | `cron` (automático) o `manual` ("Enviar ahora"). Índice único parcial: un solo `cron` por `fecha` |
| `enviado_at` | timestamptz | NO | Cuándo se mandó |
| `enviado_por` | uuid | SÍ (FK) | Admin que lo mandó a mano (`auth.users.id`); null en los automáticos |
| `enviados` / `fallidos` | integer | NO | Correos aceptados / rechazados por Resend |
| `detalle` | text | SÍ | Errores, o "Sin destinatarios configurados" |

**Permisos (RLS)**: los admins leen las dos tablas y modifican `ResumenDiarioConfig`. `ResumenDiarioEnvios` lo escribe solo la Edge Function (service role).

---

## Consideraciones para la migración

### Relaciones sin FK formal
Las siguientes relaciones existen a nivel de aplicación pero **no tienen foreign key en la base de datos**:

| Relación | Descripción |
|---|---|
| `Avance.nombre_etapa` → `Etapas.nombre_etapa` | El avance se asocia a la etapa por nombre de texto, no por UUID |
| `Recursos.ID_RecursoFuente` → `ListadoPersonal.id` / `ListadoVehiculos.id` | Referencia lógica sin FK |
| `InsumosPlanificados.ID_Etapa` → `Etapas.ID` | Almacenado como text, sin FK |
| `FotosPartes.ID_Parte` → `Avance.ID_Parte` | Sin FK formal |

### Orden de carga de datos en migración
Para respetar dependencias, cargar en este orden:

1. `profiles` (requiere que los usuarios existan en `auth.users`)
2. `Fases`
3. `ListadoPersonal`
4. `ListadoVehiculos`
5. `Proyectos`
6. `Etapas`
7. `CurvasPlan`
8. `PuntosCurva`, `PuntosCurvaItem`
9. `Avance`
10. `Recursos`
11. `FotosPartes`
12. `InsumosPlanificados`

---

## Gestión industrial › TPS › Obiras

> Procedimiento: PO-MS-0XX "Carga y gestión de Obiras". Migraciones: `supabase/migrations/20261113134146_obiras.sql`, `20261119200520_obiras_ishikawa.sql`, `20261207120000_obiras_fechas_repeticion.sql`, `20261207150000_obiras_aprobacion.sql`, `20261207180000_obiras_correos.sql`, `20261207200000_obiras_estados_tiempo.sql`, `20261207230000_obiras_contramedidas.sql`, `20261209180000_obiras_permisos.sql`, `20261211120000_obiras_repeticiones_responsable.sql`, `20261211160000_obiras_verificacion_eficacia.sql`, `20261211170000_obiras_frecuencia_ultima_repeticion.sql`, `20261211180000_obiras_sin_finalizar_a_mano.sql`, `20261211190000_obiras_flujo_figura7.sql`, `20261214120000_obiras_rechazada_cerrada.sql`. Vista: `src/views/ObirasView.jsx`; formulario: `src/drawers/ObiraDrawer.jsx`; constantes y Excel: `src/obiras.js`; correos: `supabase/functions/send-notification-email/obiras.ts`.

```
Obiras (id)
  ├── ObirasRepeticiones      (obira_id → Obiras.id, on delete cascade)
  ├── ObirasAprobaciones      (obira_id → Obiras.id, on delete cascade) — historial de estado
  └── ObirasAcciones          (obira_id → Obiras.id, on delete cascade)
        ├── ObirasAccionesHistorial (accion_id → ObirasAcciones.id, on delete cascade)
        └── ObirasArchivos          (accion_id → ObirasAcciones.id, on delete cascade) — evidencia
Obiras.aprobador_id / responsable_id, ObirasAcciones.responsable_id → profiles.id (on delete set null)

Maestro independiente:
  └── ObirasUbicaciones
```

### `Obiras`
Registro de un problema (obira). El `id` es el número correlativo que se muestra en el tablero.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | bigint identity | NO (PK) | ID correlativo. `generated by default`: permite importar obiras históricas con su número (después, ajustar la secuencia con `setval`) |
| `sector` | text | NO | `"Locaciones"` u `"Obras Públicas"` (check) |
| `ubicacion` | text | NO | Texto libre (ej. `"LAJE48"`); se sugieren las de `ObirasUbicaciones` |
| `fecha_ocurrencia` | date | NO | Fecha de ocurrencia del problema |
| `responsable_id` | uuid | SÍ (FK) | Responsable del ítem (`profiles.id`). Recibe los avisos de rechazo de contramedidas y es quien las reprograma |
| `responsable` | text | SÍ | Nombre visible del responsable del ítem: `guardar_obira` lo completa con el nombre del usuario; en obiras viejas sin usuario queda el texto que se cargó |
| `aprobador_id` | uuid | SÍ (FK) | Responsable de aprobación (`profiles.id`): un usuario con `profiles.aprueba_obiras` (se valida al crear la obira y al cambiarlo). Obligatorio al crear; después solo lo cambia un admin |
| `titulo` | text | NO | Título del problema |
| `detalle` | text | SÍ | Detalle |
| `etapa_constructiva` | text | NO | Etapa constructiva (texto libre, ej. `"E10_TERRAP_A"`) |
| `cantidad` | numeric | NO | Tiempo perdido en la ocurrencia (≥ 0) |
| `unidad` | text | NO | `"Horas"`, `"Días"` o `"Meses"` (check) |
| `estado` | text | NO | `"En aprobación"` (default), `"Rechazada"`, `"En proceso"`, `"En verificación"` o `"Finalizada"` (check). Ver "Flujo de estado". "Sin iniciar" ya no existe: las que estaban pasaron a En proceso |
| `accion_inmediata` | text | SÍ | Acción inmediata tomada |
| `causa_raiz` | text | SÍ | Causa raíz preliminar / resumen de avance de la investigación (conclusión del análisis Ishikawa) |
| `ishikawa_mano_obra` | text | SÍ | Ishikawa (6M): causas relacionadas con mano de obra |
| `ishikawa_maquinas` | text | SÍ | Ishikawa: máquinas |
| `ishikawa_materiales` | text | SÍ | Ishikawa: materiales |
| `ishikawa_metodos` | text | SÍ | Ishikawa: métodos |
| `ishikawa_medio_ambiente` | text | SÍ | Ishikawa: medio ambiente |
| `ishikawa_medicion` | text | SÍ | Ishikawa: medición |
| `created_at`, `updated_at` | timestamptz | NO | Alta y última modificación |
| `created_by` | uuid | SÍ (FK) | Usuario que la cargó (`auth.users.id`, default `auth.uid()`). Con los admins, es quien puede modificarla (ver Permisos) |

#### Flujo de estado
Sigue la Figura 7 del PO-MS-0XX (diagrama revisado). Etapas, en este orden: 1 Alta del ítem, 2 Contención (acción inmediata), 3 Repeticiones, 4 Análisis, 5 Causa raíz, 6 Respuesta rápida, 7 Solución (contramedidas definitivas).
- Una obira nueva queda **En aprobación**. Solo su aprobador la aprueba (pasa directo a **En proceso**) o la rechaza con motivo (**Rechazada**). Una rechazada queda cerrada: nadie la modifica ni la reenvía a aprobación (`guardar_obira` lo rechaza); si el problema sigue, se carga una obira nueva. Un admin la puede eliminar.
- Hasta que se aprueba solo se completan las etapas 1 a 3: el análisis (Ishikawa), la causa raíz y las acciones (etapas 4 a 7) quedan bloqueados.
- **En proceso ↔ En verificación**, solo: pasa a En verificación cuando todas sus contramedidas definitivas están implementadas y el problema no se repitió después de implementarlas (`obira_estado_gestion`); vuelve a En proceso si se agrega una contramedida, se desmarca una implementada o se carga una repetición posterior a la implementación. Lo recalculan `guardar_obira` y `cambiar_status_contramedida`.
- **En verificación → Finalizada** sola, por la verificación de eficacia (PO-MS-0XX 5.8.2): si el modo de falla no se repite durante el período de verificación. Lo revisa todos los días `finalizar_obiras_verificadas` (ver Funciones). **Finalizada → En proceso** cuando se carga una repetición nueva posterior a la implementación.
  - **Frecuencia de repetición**: días entre la fecha de ocurrencia y la fecha de la última repetición. Sin repeticiones, 0.
  - **Período de verificación**: la frecuencia de repetición si es mayor a 3 meses; si es menor o igual (o 0), 3 meses. "Mayor a 3 meses" se mide en meses calendario sobre las fechas de la frecuencia (la última repetición es posterior a la ocurrencia + 3 meses: 01/06 → 01/09 son 3 meses justos, período 3 meses).
  - Empieza el día (hora de Argentina) en que la última contramedida definitiva pasó a implementada (`ObirasAcciones.implementada_at`), o el de la última reapertura si es posterior.
  - Una repetición posterior a esa implementación corta la verificación (hay que revisar la causa raíz y las contramedidas): vuelve a empezar cuando las contramedidas quedan otra vez todas implementadas después de la repetición.
  - `src/obiras.js` (`verificacionEficacia`) hace la misma cuenta para mostrarla en el formulario, el tablero y el Excel.
- **Finalizada** no se marca a mano: `guardar_obira` rechaza `p_obira.estado = 'Finalizada'` en una obira que no lo está. Una Finalizada la reabren quien la cargó o un admin: queda En proceso, o En verificación (con el período empezando de nuevo ese día) si las contramedidas siguen todas implementadas. Las finalizadas a mano antes de este cambio quedan en el historial con su usuario.

### `ObirasRepeticiones`
Fechas en las que se repitió el problema. La fecha no puede ser anterior a la de ocurrencia ni futura (hora de Argentina). Puede ser del mismo día de la ocurrencia si pasó después de la carga de la obira: se registra una vez guardada la obira (no en el guardado que la crea) y solo si la obira se cargó ese día o antes (`Obiras.created_at`). Lo controlan constraint triggers diferidos (`validar_fechas_repeticiones`) en `Obiras` y `ObirasRepeticiones`, que `guardar_obira` fuerza al final.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | uuid | NO (PK) | |
| `obira_id` | bigint | NO (FK) | `Obiras.id` |
| `fecha` | date | NO | Fecha de repetición |
| `cantidad` | numeric | SÍ | Tiempo perdido en la repetición (≥ 0) |
| `unidad` | text | SÍ | `"Horas"`, `"Días"` o `"Meses"` (check). Si no viene, `guardar_obira` usa la de la obira. El tiempo total suma ocurrencia y repeticiones convirtiendo unidades (`src/obiras.js`) |
| `ubicacion` | text | SÍ | Ubicación de la repetición |
| `comentarios` | text | SÍ | |

### `ObirasAprobaciones`
Historial de estado de cada obira y bandeja de salida de sus correos.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | uuid | NO (PK) | |
| `obira_id` | bigint | NO (FK) | `Obiras.id` |
| `evento` | text | NO | `"enviada"`, `"aprobada"`, `"rechazada"`, `"reenviada"`, `"finalizada"`, `"reabierta"` o `"aprobador_asignado"` (check). `reenviada` es de cuando una rechazada se podía corregir y reenviar (antes de `20261214120000`): ya no se genera. `aprobador_asignado` lo registra el trigger `Obiras_aprobador_asignado` cuando cambia `Obiras.aprobador_id` a un usuario en una obira que ya existía: el correo le llega al aprobador vigente |
| `motivo` | text | SÍ | Motivo del rechazo. En `reabierta` por una repetición, `"Nueva repetición"`; en `finalizada` automática, el período verificado (`"Verificación de eficacia: no se repitió del … al …"`) |
| `usuario_id` | uuid | SÍ (FK) | Quién (`profiles.id`, default `auth.uid()`). Null en la finalización automática |
| `created_at` | timestamptz | NO | Cuándo |
| `notificado_at` | timestamptz | SÍ | Cuándo se mandó el correo (null = pendiente). `finalizada` y `reabierta` se guardan ya marcadas: no mandan correo |

### `ObirasAcciones`
Acciones de cada obira. `tipo = 'anormalidad'`: gestión de anormalidades (minimizar el impacto la próxima vez). `tipo = 'definitiva'`: contramedidas definitivas (eliminar la causa raíz); alimentan el "Listado de acciones definitivas".

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | uuid | NO (PK) | |
| `obira_id` | bigint | NO (FK) | `Obiras.id` |
| `tipo` | text | NO | `"anormalidad"` o `"definitiva"` (check) |
| `descripcion` | text | NO | Acción / contramedida |
| `fecha` | date | SÍ | Fecha de finalización (anormalidad) o de implementación (definitiva) |
| `responsable_id` | uuid | SÍ (FK) | Persona asignada (`profiles.id`); se usa en las definitivas |
| `responsable` | text | SÍ | Nombre visible del responsable (lo completa `guardar_obira` si hay `responsable_id`) |
| `status` | text | SÍ | Opciones en `src/obiras.js`. Una definitiva queda en `"Pendiente"` hasta que la persona asignada la acepta |
| `orden` | integer | NO | Orden dentro de la obira |
| `aceptacion` | text | SÍ | Solo definitivas: `"Pendiente"`, `"Aceptada"` o `"Rechazada"` (check). Vuelve a Pendiente al reasignarla o reenviarla |
| `aceptacion_motivo` | text | SÍ | Motivo del rechazo |
| `aceptacion_at` | timestamptz | SÍ | Cuándo la aceptó o la rechazó |
| `implementada_at` | timestamptz | SÍ | Solo definitivas: cuándo pasó a implementada (status con "implementada": `CM implementada` o `CM implementada y estandarizada`); null si no lo está. Lo pone el trigger `ObirasAcciones_implementada_at`: pasar de una implementada a la otra conserva la fecha, volver a Pendiente o En curso la borra. Es el inicio de la verificación de eficacia |
| `notificado_responsable_id`, `notificado_fecha` | uuid, date | SÍ | A quién y con qué fecha se avisó la asignación: si cambia el responsable o la fecha se manda un aviso nuevo |
| `notificado_at` | timestamptz | SÍ | Cuándo se mandó el último aviso |

### `ObirasAccionesHistorial`
Historial de cada contramedida definitiva y bandeja de salida de los correos de rechazo.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | uuid | NO (PK) | |
| `accion_id` | uuid | NO (FK) | `ObirasAcciones.id` (on delete cascade) |
| `obira_id` | bigint | NO (FK) | `Obiras.id` (on delete cascade) |
| `evento` | text | NO | `"aceptada"`, `"rechazada"`, `"reasignada"`, `"reenviada"` o `"reprogramada"` (check) |
| `motivo` | text | SÍ | Motivo del rechazo o de la reprogramación |
| `fecha_anterior`, `fecha_nueva` | date | SÍ | Fechas de una reprogramación |
| `responsable_id` | uuid | SÍ (FK) | Persona asignada en ese momento (`profiles.id`) |
| `usuario_id` | uuid | SÍ (FK) | Quién (`profiles.id`) |
| `created_at` | timestamptz | NO | Cuándo |
| `notificado_at` | timestamptz | SÍ | Solo los rechazos quedan en null hasta que se manda el correo al responsable del ítem; el resto se guarda ya marcado |

### `ObirasArchivos`
Evidencia de cumplimiento de cada contramedida definitiva (PO-MS-0XX 5.8.1). Los archivos van al bucket privado `obiras-archivos` (hasta 10 MB; imágenes, PDF, Word y Excel), con ruta `{obira_id}/{accion_id}/{timestamp}-{nombre}`; la app los muestra con links firmados de 1 hora. La evidencia es opcional para marcar la contramedida como implementada. Una contramedida con evidencia no se puede quitar sin borrar antes la evidencia.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `id` | uuid | NO (PK) | |
| `obira_id` | bigint | NO (FK) | `Obiras.id` |
| `accion_id` | uuid | SÍ (FK) | `ObirasAcciones.id` (on delete cascade) |
| `path` | text | NO (único) | Ruta en el bucket |
| `nombre` | text | NO | Nombre original del archivo |
| `tamano` | bigint | SÍ | Bytes |
| `tipo` | text | SÍ | MIME type |
| `usuario_id` | uuid | SÍ (FK) | Quién lo subió (`profiles.id`) |
| `created_at` | timestamptz | NO | |

### `ObirasUbicaciones`
Catálogo de ubicaciones que mantiene un admin (Configuración). Nombre único.

### Funciones
Las escrituras de obiras, repeticiones, acciones, historial y evidencia pasan solo por estas funciones (`security definer`), que aplican las reglas del procedimiento.

- **`guardar_obira(p_obira jsonb, p_repeticiones jsonb, p_acciones jsonb) → bigint`**: crea (sin `id`) o actualiza la obira y reemplaza sus repeticiones en una sola transacción; sincroniza las acciones con upsert (conserva los `id` y las marcas de aviso). Aplica los permisos (ver abajo) y el flujo de estado. Cuando la guarda el responsable del ítem (sin ser quien la cargó ni admin), los datos generales y la acción inmediata (etapas 1 y 2) quedan como estaban; las repeticiones sí se guardan. En las contramedidas, además:
  - una que no fue aceptada no puede tener un status distinto de Pendiente;
  - cambiar la fecha de una que ya tenía fecha lo hace solo el responsable del ítem, quien cargó la obira o un admin, con `motivo_reprogramacion` (queda en el historial);
  - cambiar el responsable o mandar `reenviar` en una rechazada la deja otra vez Pendiente y genera un aviso nuevo;
  - no se puede quitar una con evidencia.
- **`resolver_aprobacion_obira(p_id bigint, p_aprobar boolean, p_motivo text default null) → text`**: el aprobador aprueba (pasa a En proceso) o rechaza (con motivo) una obira En aprobación.
- **`responder_contramedida(p_accion_id uuid, p_aceptar boolean, p_motivo text default null) → text`**: la persona asignada acepta o rechaza (con motivo) una contramedida Pendiente.
- **`cambiar_status_contramedida(p_accion_id uuid, p_status text) → text`**: la persona asignada cambia el status de su contramedida definitiva, una vez aceptada (valores de `STATUS_DEFINITIVA` en `src/obiras.js`). Es lo único que puede cambiar quien no puede editar la obira. Después recalcula el estado (En proceso ↔ En verificación).
- **`agregar_evidencia_contramedida(p_accion_id uuid, p_path text, p_nombre text, p_tamano bigint, p_tipo text) → uuid`** y **`eliminar_evidencia_contramedida(p_id uuid) → text`** (devuelve el path para borrar el archivo): registran y borran evidencia. Primero se sube el archivo al bucket y después se registra.
- **`obira_verificacion(p_obira_id bigint) → table (frecuencia_dias, implementadas_el, inicio, fin, repetida_el)`**: la verificación de eficacia de una obira (ver Flujo de estado). `inicio` y `fin` quedan en null mientras no tenga contramedidas definitivas o falte implementar alguna; `repetida_el` es la primera repetición posterior a la implementación.
- **`obira_estado_gestion(p_obira_id bigint) → text`**: `En verificación` si `obira_verificacion` tiene `inicio` y no tiene `repetida_el`; si no, `En proceso`. Es el estado de una obira aprobada y no Finalizada (`estadoGestion` en `src/obiras.js`).
- **`finalizar_obiras_verificadas() → integer`** (solo `service_role`): pasa a Finalizada las obiras En verificación con `fin` cumplido y sin `repetida_el`, y lo registra en `ObirasAprobaciones` (`finalizada`, sin usuario, con el período en `motivo`, sin correo). La corre pg_cron todos los días a las 00:10 de Argentina (job `obiras-verificacion-eficacia`, `10 3 * * *` UTC).
- **`obira_puede_gestionar_evidencia(uuid)`**, **`obira_evidencia_subida_permitida(text)`**, **`obira_evidencia_sin_registro(text)`**: ayudas de las políticas del bucket.
- **`obira_notificaciones_pendientes(p_obira_id bigint) → jsonb`** (solo `service_role`): reclama los avisos pendientes de una obira (`eventos` de aprobación y de aprobador asignado, `acciones` asignadas o reprogramadas, `rechazos` de contramedidas). La usa la Edge Function `send-notification-email` (action `notificar_obira`), que libera lo reclamado si el envío falla.

### Permisos (RLS)
- Usuarios autenticados: ven obiras, repeticiones, acciones, historiales y evidencia; crean y editan solo con `guardar_obira` y las funciones de arriba.
- Quién hace qué (lo aplican esas funciones):
  - **Cargar** una obira: cualquier usuario.
  - **Aprobarla o rechazarla**: solo su responsable de aprobación (`aprobador_id`), que se elige entre los usuarios con `profiles.aprueba_obiras` (gerentes y supervisores).
  - **Modificarla**: quien la cargó (`created_by`) o un admin, todo, salvo una Rechazada, que nadie modifica. Con la obira aprobada, el responsable del ítem carga las repeticiones (etapa 3; una nueva vuelve a En proceso una obira Finalizada), completa las etapas 4 a 7 (Ishikawa, causa raíz, acciones y contramedidas) y reprograma contramedidas; no cambia los datos generales ni la acción inmediata (etapas 1 y 2), y no la reabre. Nadie la finaliza a mano (ver Flujo de estado). El responsable de aprobación lo cambia solo un admin.
  - **Contramedida definitiva**: la persona asignada la acepta o la rechaza, sube la evidencia y, una vez aceptada, cambia su status (`cambiar_status_contramedida`).
  - El resto solo la ve.
- Bucket `obiras-archivos`: suben archivos la persona asignada a la contramedida, el responsable del ítem y los admins (solo en `{obira_id}/{accion_id}/...` de una contramedida definitiva). Se puede borrar un archivo cuando ya no tiene registro en `ObirasArchivos`.
- Solo admins: eliminar obiras (la app borra después sus archivos del bucket) y administrar `ObirasUbicaciones` (todos pueden leerlas).
- `NotificacionesConfig` tipo `obira_aprobacion`: quienes reciben copia del aviso de obira para aprobar (además del aprobador).

## Gestión industrial › Toyota Well › Cronograma (Locaciones / Obras Públicas)

> Migración: `supabase/migrations/20261113163214_toyota_well_cronograma.sql`. Vista: `src/views/CronogramaToyotaWellView.jsx`; cálculos (días hábiles, proyección, desvíos, curvas): `src/toyotaWell.js`.

El cronograma se importó una vez desde MS Project (XML). Desde entonces el avance se carga en la app.

```
ToyotaWellTareas (id)
  ├── parent_id → ToyotaWellTareas (jerarquía; las que tienen hijas son resúmenes)
  ├── predecesoras bigint[] → ToyotaWellTareas.id (vínculo fin-comienzo)
  └── ToyotaWellAvances (tarea_id)   historial de avances y justificaciones
```

### `ToyotaWellTareas`
| Columna | Tipo | Notas |
|---|---|---|
| `id` | bigint identity | PK |
| `sector` | text | `Locaciones` / `Obras Públicas` |
| `parent_id` | bigint | Tarea resumen padre (cascade) |
| `orden` | integer | "Id" visible, único por sector (como en Project) |
| `nombre` | text | |
| `inicio`, `fin` | date | **Línea base** (plan ideal). Solo admins la modifican (trigger) |
| `avance` | smallint | 0–100. En resúmenes no se usa: se calcula ponderado por duración |
| `inicio_real`, `fin_real` | date | Ejecución |
| `predecesoras` | bigint[] | Ids de tareas que deben terminar antes |
| `notas` | text | |
| `updated_at`, `updated_by` | | Los completa el trigger |

### `ToyotaWellAvances`
Un registro por cada actualización: `fecha` (día al que corresponde el avance), `avance`, `inicio_real`, `fin_real`, `justificacion`, `origen` (`app` / `importacion`), `created_at`, `created_by` → `profiles`. No se edita ni se borra.

### Función `registrar_avance_toyota_well(p_tarea_id, p_avance, p_inicio_real, p_fin_real, p_fecha, p_justificacion)`
Actualiza la tarea y agrega el registro al historial en una transacción (`security invoker`). Valida coherencia (avance > 0 exige comienzo real, 100 % exige fin real, sin fechas futuras, no aplica a resúmenes) y **exige justificación** cuando la tarea está atrasada respecto de la línea base: `coalesce(inicio_real, fecha) > inicio` o `coalesce(fin_real, fecha) > fin`.

### Permisos (RLS)
- Usuarios autenticados: ven el cronograma, registran avance (vía la función) y editan notas.
- Solo admins: crear/borrar tareas y cambiar la línea base, nombre, estructura o predecesoras (lo bloquea el trigger `toyota_well_tareas_before_update`).
- El historial solo admite inserts propios (`created_by = auth.uid()`, `origen = 'app'`).
