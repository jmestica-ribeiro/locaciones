// Etapas predefinidas que se cargan automáticamente al crear una nueva locación.
// fase · nombre de la etapa · unidad de medida (UMs de etapasXlsx.js) · cantidad total (arranca en 0, se carga por locación) ·
// incidencia (% sobre el avance total) · costo unitario ($/UM)
export const ETAPAS_LOCACION = [
  { fase: "Tareas Iniciales",           nombre_etapa: "Relevamiento topografico",         UM: "u", total: 0, incidencia: 1, costo_unitario: 0 },
  { fase: "Tareas Iniciales",           nombre_etapa: "Deteccion de interferencias",      UM: "u", total: 0, incidencia: 2, costo_unitario: 0 },
  { fase: "Tareas Iniciales",           nombre_etapa: "Acta de liberacion de locacion",   UM: "u", total: 0, incidencia: 2, costo_unitario: 0 },
  { fase: "Tareas Iniciales",           nombre_etapa: "Apertura de camino y locacion",    UM: "m³", total: 0, incidencia: 2, costo_unitario: 0 },
  { fase: "Terraplen B",                nombre_etapa: "Construccion Terraplen B",         UM: "m³", total: 0, incidencia: 39, costo_unitario: 0 },
  { fase: "Terraplen A",                nombre_etapa: "Enripiado de camino",              UM: "m³", total: 0, incidencia: 3, costo_unitario: 0 },
  { fase: "Terraplen A",                nombre_etapa: "Enripiado de Locacion-TA",         UM: "m³", total: 0, incidencia: 12, costo_unitario: 0 },
  { fase: "Terraplen A",                nombre_etapa: "Flowline",                         UM: "m²", total: 0, incidencia: 12, costo_unitario: 0 },
  { fase: "Cajon estructural y Bodega", nombre_etapa: "Construccion Cajon estructural",   UM: "m³", total: 0, incidencia: 5, costo_unitario: 0 },
  { fase: "Terraplen A",                nombre_etapa: "Construccion Sandbox",             UM: "m³", total: 0, incidencia: 3, costo_unitario: 0 },
  { fase: "Cajon estructural y Bodega", nombre_etapa: "Perforacion conductores profundas", UM: "ml", total: 0, incidencia: 4, costo_unitario: 0 },
  { fase: "Cajon estructural y Bodega", nombre_etapa: "Colocacion de cañeria y hormigon", UM: "u", total: 0, incidencia: 3, costo_unitario: 0 },
  { fase: "Cajon estructural y Bodega", nombre_etapa: "Excavacion Bodegas",               UM: "u", total: 0, incidencia: 4, costo_unitario: 0 },
  { fase: "Cajon estructural y Bodega", nombre_etapa: "Encof. Y Hormigonado Bodegas",     UM: "u", total: 0, incidencia: 3, costo_unitario: 0 },
  { fase: "Cajon estructural y Bodega", nombre_etapa: "Colocacion de tapas",              UM: "u", total: 0, incidencia: 1, costo_unitario: 0 },
  { fase: "Terminaciones y ensayos",    nombre_etapa: "Terminacion",                      UM: "u", total: 0, incidencia: 3, costo_unitario: 0 },
  { fase: "Terminaciones y ensayos",    nombre_etapa: "ensayos SPT",                      UM: "u", total: 0, incidencia: 2, costo_unitario: 0 },
];

export const FASES_LOCACION = [...new Set(ETAPAS_LOCACION.map((e) => e.fase))];
