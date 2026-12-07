// Obiras (Gestión industrial › TPS): opciones de los desplegables, formatos y
// exportación a Excel. Sector, unidad y estado también están validados en la
// base (check constraints): si se cambian acá, hay que migrar la base también.
// Los status de las acciones son texto libre en la base y se pueden editar acá.

export const SECTORES = ["Locaciones", "Obras Públicas"];
export const UNIDADES = ["Horas", "Días", "Meses"];

// Estados (PO-MS-0XX, 5.9). Los dos primeros son del flujo de aprobación y los
// maneja la base: una obira nueva queda "En aprobación"; su responsable de
// aprobación la aprueba (pasa a "Sin iniciar") o la rechaza ("Rechazada", se
// corrige y se reenvía). Una vez aprobada se elige entre ESTADOS_GESTION.
export const ESTADOS = ["En aprobación", "Rechazada", "Sin iniciar", "En gestión", "Finalizada"];
export const ESTADOS_GESTION = ["Sin iniciar", "En gestión", "Finalizada"];
export const estaAprobada = (estado) => ESTADOS_GESTION.includes(estado);
export const ESTADO_PILL = {
  "En aprobación": "pill-blue",
  "Rechazada": "pill-red",
  "Sin iniciar": "pill-dim2",
  "En gestión": "pill-cream-gold",
  "Finalizada": "pill-green",
};

/** Último evento del historial de aprobación de una obira (enviada, aprobada, rechazada, reenviada). */
export function ultimoEvento(obira, ...eventos) {
  return (obira?.aprobaciones || [])
    .filter((a) => eventos.includes(a.evento))
    .reduce((ult, a) => (!ult || String(a.created_at) > String(ult.created_at) ? a : ult), null);
}

/** Fecha de un timestamp en hora local: "07/12/2026". */
export const fmtFechaHora = (ts) =>
  ts ? new Date(ts).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }) : "—";

export const STATUS_ANORMALIDAD = ["Pendiente", "En curso", "Acción implementada"];
export const STATUS_DEFINITIVA = ["Pendiente", "En curso", "CM implementada", "CM implementada y estandarizada"];

// Categorías del análisis de causa raíz (Ishikawa / 6M). key = columna en la tabla Obiras.
export const ISHIKAWA = [
  { key: "ishikawa_mano_obra", label: "Mano de Obra" },
  { key: "ishikawa_maquinas", label: "Máquinas" },
  { key: "ishikawa_materiales", label: "Materiales" },
  { key: "ishikawa_metodos", label: "Métodos" },
  { key: "ishikawa_medio_ambiente", label: "Medio Ambiente" },
  { key: "ishikawa_medicion", label: "Medición" },
];

// Etapas del flujo de una obira (PO-MS-0XX, 5.1): cada una es una sección del formulario.
export const ETAPAS = [
  { n: 1, etapa: "Alta del ítem", seccion: "Datos generales" },
  { n: 2, etapa: "Repeticiones", seccion: "Fechas de repetición del problema" },
  { n: 3, etapa: "Contención", seccion: "Acción inmediata" },
  { n: 4, etapa: "Análisis", seccion: "Análisis de causa raíz · Diagrama Ishikawa" },
  { n: 5, etapa: "Causa raíz", seccion: "Causa raíz preliminar" },
  { n: 6, etapa: "Respuesta rápida", seccion: "Gestión de anormalidades" },
  { n: 7, etapa: "Solución", seccion: "Acciones definitivas" },
];

// Campos obligatorios de la etapa 1 (datos generales).
export const OBLIGATORIOS = ["sector", "ubicacion", "fecha_ocurrencia", "responsable_id", "titulo", "etapa_constructiva", "cantidad", "unidad", "estado"];

const lleno = (v) => String(v ?? "").trim() !== "";
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// Etapas que se completan al detectar el problema; las demás se habilitan al aprobar la obira.
export const ETAPAS_INICIALES = 3;

/**
 * Cuánto se cargó de cada etapa. estado: "completa" | "parcial" | "pendiente" | "info" | "bloqueada"
 * ("info" = etapa 2, que puede quedar vacía si el problema no se repitió; "bloqueada" = etapas 4
 * a 7 de una obira que todavía no se aprobó).
 */
export function progresoEtapas(o, { repeticiones = [], anormalidades = [], definitivas = [], aprobada = true } = {}) {
  const faltan = OBLIGATORIOS.filter((k) => !lleno(o[k])).length;
  const ishikawa = ISHIKAWA.filter((c) => lleno(o[c.key])).length;
  const porLista = (lista) => (lista.length ? ["completa", plural(lista.length, "acción", "acciones")] : ["pendiente", "Pendiente"]);
  const porCampo = (v) => (lleno(v) ? ["completa", "Completa"] : ["pendiente", "Pendiente"]);
  const estados = {
    1: faltan === 0 ? ["completa", "Completa"] : [faltan < OBLIGATORIOS.length ? "parcial" : "pendiente", `Faltan ${plural(faltan, "dato", "datos")}`],
    2: ["info", repeticiones.length ? plural(repeticiones.length, "repetición", "repeticiones") : "Sin repeticiones"],
    3: porCampo(o.accion_inmediata),
    4: ishikawa === ISHIKAWA.length ? ["completa", "Completa"] : [ishikawa ? "parcial" : "pendiente", `${ishikawa} de ${ISHIKAWA.length}`],
    5: porCampo(o.causa_raiz),
    6: porLista(anormalidades),
    7: porLista(definitivas),
  };
  return ETAPAS.map((e) => (!aprobada && e.n > ETAPAS_INICIALES
    ? { ...e, estado: "bloqueada", detalle: "Al aprobarse" }
    : { ...e, estado: estados[e.n][0], detalle: estados[e.n][1] }));
}

/* ── Repeticiones ──────────────────────────────────────────────────────── */

/** "2026-12-05" + 1 → "2026-12-06" */
export function sumarDias(iso, n) {
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/**
 * Una repetición tiene que ser posterior a la fecha de ocurrencia y no puede ser
 * futura (PO-MS-0XX, 5.3). La base controla lo mismo. Devuelve el error o null.
 */
export function errorFechaRepeticion(fecha, ocurrencia, hoy = hoyISO()) {
  if (!fecha) return null;
  if (ocurrencia && fecha <= ocurrencia) return `Tiene que ser posterior a la fecha de ocurrencia (${fmtFecha(ocurrencia)})`;
  if (fecha > hoy) return "No puede ser una fecha futura";
  return null;
}

/** Cantidad original + la de cada repetición, en la unidad de la obira. */
export const tiempoTotal = (cantidad, repeticiones = []) =>
  Number(cantidad || 0) + repeticiones.reduce((s, r) => s + (Number(r.cantidad) || 0), 0);

// Solo para ordenar las columnas Cantidad / Tiempo total entre unidades distintas.
const HORAS_POR_UNIDAD = { Horas: 1, Días: 24, Meses: 720 };
export const cantidadEnHoras = (o) => Number(o.cantidad || 0) * (HORAS_POR_UNIDAD[o.unidad] || 1);
export const tiempoTotalEnHoras = (o) => tiempoTotal(o.cantidad, o.repeticiones) * (HORAS_POR_UNIDAD[o.unidad] || 1);

const SINGULAR = { Horas: "hora", Días: "día", Meses: "mes" };
const nf = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });

/** 4 + "Días" → "4 días" · 1 + "Meses" → "1 mes" */
export function fmtCantidad(cantidad, unidad) {
  if (cantidad === null || cantidad === undefined || cantidad === "") return "—";
  const n = Number(cantidad);
  const u = unidad ? (n === 1 ? SINGULAR[unidad] : unidad.toLowerCase()) : "";
  return `${nf.format(n)} ${u}`.trim();
}

/** "2026-04-26" → "26/04/2026" */
export function fmtFecha(iso) {
  if (!iso) return "—";
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  return d && m && y ? `${d}/${m}/${y}` : iso;
}

export function hoyISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Clase de pill para el status de una acción. */
export function statusPill(status) {
  if (!status) return "pill-dim2";
  if (/implementada/i.test(status)) return "pill-green";
  if (/curso/i.test(status)) return "pill-cream-gold";
  return "pill-dim2";
}

/** Minúsculas y sin acentos, para buscar. */
export const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export const porOrden = (a, b) => (a.orden ?? 0) - (b.orden ?? 0);
export const porFecha = (a, b) => String(a.fecha || "").localeCompare(String(b.fecha || ""));

/* ── Excel ─────────────────────────────────────────────────────────────── */

// Fecha ISO → Date local, para que Excel la guarde como fecha real (filtrable).
const xlDate = (iso) => {
  if (!iso) return null;
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
};

function hoja(XLSX, rows, widths) {
  const ws = XLSX.utils.json_to_sheet(rows, { cellDates: true, dateNF: "dd/mm/yyyy" });
  ws["!cols"] = widths.map((wch) => ({ wch }));
  return ws;
}

/** Exporta las obiras (con repeticiones y acciones) a un .xlsx de 4 hojas. */
export async function exportarObirasXlsx(obiras) {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();

  XLSX.utils.book_append_sheet(wb, hoja(XLSX, obiras.map((o) => ({
    "ID": o.id,
    "Fecha de ocurrencia": xlDate(o.fecha_ocurrencia),
    "Sector": o.sector,
    "Ubicación": o.ubicacion,
    "Etapa constructiva": o.etapa_constructiva,
    "Título del problema": o.titulo,
    "Detalle": o.detalle || "",
    "Cantidad": Number(o.cantidad),
    "Unidad": o.unidad,
    "Repeticiones": o.repeticiones?.length || 0,
    "Tiempo total": tiempoTotal(o.cantidad, o.repeticiones),
    "Estado general": o.estado,
    "Responsable": o.responsable || "",
    "Responsable aprobación": o.aprobador?.nombre || "",
    "Acción inmediata": o.accion_inmediata || "",
    ...Object.fromEntries(ISHIKAWA.map((c) => [`Ishikawa · ${c.label}`, o[c.key] || ""])),
    "Causa raíz preliminar": o.causa_raiz || "",
  })), [6, 12, 15, 14, 20, 45, 45, 10, 9, 12, 12, 14, 22, 22, 40, ...ISHIKAWA.map(() => 35), 40]), "Obiras");

  const reps = obiras.flatMap((o) => [...(o.repeticiones || [])].sort(porFecha).map((r) => ({
    "ID obira": o.id,
    "Fecha de repetición": xlDate(r.fecha),
    "Cantidad": r.cantidad === null ? "" : Number(r.cantidad),
    "Ubicación": r.ubicacion || "",
    "Comentarios": r.comentarios || "",
  })));
  XLSX.utils.book_append_sheet(wb, hoja(XLSX, reps, [9, 12, 10, 14, 60]), "Repeticiones");

  const acciones = (tipo) => obiras.flatMap((o) =>
    (o.acciones || []).filter((a) => a.tipo === tipo).sort(porOrden).map((a) => ({ o, a })));

  XLSX.utils.book_append_sheet(wb, hoja(XLSX, acciones("anormalidad").map(({ o, a }) => ({
    "ID obira": o.id,
    "Acción para minimizar el impacto": a.descripcion,
    "Fecha de finalización": xlDate(a.fecha),
    "Responsable": a.responsable || "",
    "Status": a.status || "",
  })), [9, 60, 12, 22, 22]), "Gestión de anormalidades");

  XLSX.utils.book_append_sheet(wb, hoja(XLSX, accionesDefinitivasRows(acciones("definitiva")), [9, 40, 60, 14, 22, 30]), "Acciones definitivas");

  XLSX.writeFile(wb, `obiras_${hoyISO()}.xlsx`);
}

function accionesDefinitivasRows(items) {
  return items.map(({ o, a }) => ({
    "ID obira": o.id,
    "Título del problema": o.titulo,
    "Contramedida": a.descripcion,
    "Fecha de implementación": xlDate(a.fecha),
    "Responsable": a.responsable || "",
    "Status acción definitiva": a.status || "",
  }));
}

/** Exporta el listado de acciones definitivas ([{ o: obira, a: accion }]). */
export async function exportarAccionesDefinitivasXlsx(items) {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, hoja(XLSX, accionesDefinitivasRows(items), [9, 40, 60, 14, 22, 30]), "Acciones definitivas");
  XLSX.writeFile(wb, `acciones_definitivas_${hoyISO()}.xlsx`);
}
