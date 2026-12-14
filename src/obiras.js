// Obiras (Gestión industrial › TPS): opciones de los desplegables, formatos y
// exportación a Excel. Sector, unidad y estado también están validados en la
// base (check constraints): si se cambian acá, hay que migrar la base también.
// Los status de las acciones son texto libre en la base y se pueden editar acá.

export const SECTORES = ["Locaciones", "Obras Públicas"];
export const UNIDADES = ["Horas", "Días", "Meses"];

// Estados (Figura 7 del PO-MS-0XX). Los maneja la base (guardar_obira, cambiar_status_contramedida,
// resolver_aprobacion_obira, finalizar_obiras_verificadas); ninguno se elige a mano:
//  · una obira nueva queda "En aprobación"; su responsable de aprobación la aprueba (pasa directo
//    a "En proceso") o la rechaza ("Rechazada": queda cerrada, no se corrige ni se reenvía);
//  · con todas las contramedidas definitivas implementadas pasa a "En verificación" (verificación
//    de eficacia); si se agrega o se desmarca una contramedida, o el problema se repite después de
//    implementarlas, vuelve a "En proceso" (estadoGestion);
//  · pasa sola a "Finalizada" al cumplir el período de verificación sin repetirse; quien la cargó o
//    un admin la reabren, y una repetición nueva la vuelve a "En proceso".
export const ESTADOS = ["En aprobación", "Rechazada", "En proceso", "En verificación", "Finalizada"];
export const ESTADOS_GESTION = ["En proceso", "En verificación", "Finalizada"];
export const estaAprobada = (estado) => ESTADOS_GESTION.includes(estado);
export const ESTADO_PILL = {
  "En aprobación": "pill-blue",
  "Rechazada": "pill-red",
  "En proceso": "pill-cream-gold",
  "En verificación": "pill-violet",
  "Finalizada": "pill-green",
};

/**
 * Último evento del historial de una obira (enviada, aprobada, rechazada, reenviada,
 * finalizada, reabierta, aprobador_asignado).
 */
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

// Etapas del flujo de una obira (Figura 7 del PO-MS-0XX): cada una es una sección del formulario,
// en este orden. Contención (la acción inmediata) va antes que Repeticiones.
export const ETAPAS = [
  { n: 1, etapa: "Alta del ítem", seccion: "Datos generales" },
  { n: 2, etapa: "Contención", seccion: "Acción inmediata" },
  { n: 3, etapa: "Repeticiones", seccion: "Fechas de repetición del problema" },
  { n: 4, etapa: "Análisis", seccion: "Análisis de causa raíz · Diagrama Ishikawa" },
  { n: 5, etapa: "Causa raíz", seccion: "Causa raíz preliminar" },
  { n: 6, etapa: "Respuesta rápida", seccion: "Gestión de anormalidades" },
  { n: 7, etapa: "Solución", seccion: "Contramedidas definitivas" },
];

// Campos obligatorios de la etapa 1 (datos generales).
export const OBLIGATORIOS = ["sector", "ubicacion", "fecha_ocurrencia", "responsable_id", "titulo", "etapa_constructiva", "cantidad", "unidad", "estado"];

const lleno = (v) => String(v ?? "").trim() !== "";
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// Etapas que se completan al detectar el problema; las demás se habilitan al aprobar la obira.
export const ETAPAS_INICIALES = 3;

/**
 * Cuánto se cargó de cada etapa. estado: "completa" | "parcial" | "pendiente" | "info" | "bloqueada"
 * ("info" = etapa 3, que puede quedar vacía si el problema no se repitió; "bloqueada" = etapas 4
 * a 7 de una obira que todavía no se aprobó).
 */
export function progresoEtapas(o, { repeticiones = [], anormalidades = [], definitivas = [], aprobada = true } = {}) {
  const faltan = OBLIGATORIOS.filter((k) => !lleno(o[k])).length;
  const ishikawa = ISHIKAWA.filter((c) => lleno(o[c.key])).length;
  const porLista = (lista, uno, varios) => (lista.length ? ["completa", plural(lista.length, uno, varios)] : ["pendiente", "Pendiente"]);
  const porCampo = (v) => (lleno(v) ? ["completa", "Completa"] : ["pendiente", "Pendiente"]);
  const estados = {
    1: faltan === 0 ? ["completa", "Completa"] : [faltan < OBLIGATORIOS.length ? "parcial" : "pendiente", `Faltan ${plural(faltan, "dato", "datos")}`],
    2: porCampo(o.accion_inmediata),
    3: ["info", repeticiones.length ? plural(repeticiones.length, "repetición", "repeticiones") : "Sin repeticiones"],
    4: ishikawa === ISHIKAWA.length ? ["completa", "Completa"] : [ishikawa ? "parcial" : "pendiente", `${ishikawa} de ${ISHIKAWA.length}`],
    5: porCampo(o.causa_raiz),
    6: porLista(anormalidades, "acción", "acciones"),
    7: porLista(definitivas, "contramedida", "contramedidas"),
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

/** Fecha ("2026-12-09") y hora ("09:04") de Argentina de un timestamp; null si no hay. */
export function fechaHoraAR(ts) {
  if (!ts) return null;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  const tz = { timeZone: "America/Argentina/Buenos_Aires" };
  return {
    fecha: d.toLocaleDateString("en-CA", tz),
    hora: d.toLocaleTimeString("es-AR", { ...tz, hour: "2-digit", minute: "2-digit", hour12: false }),
  };
}

/**
 * Una repetición no puede ser anterior a la fecha de ocurrencia ni futura (PO-MS-0XX, 5.3).
 * Puede ser del mismo día de la ocurrencia si pasó después de la carga de la obira: por eso
 * se registra una vez guardada la obira, y solo si la obira se cargó ese día (o antes).
 * carga: { fecha, hora } de la carga de la obira (fechaHoraAR); null si todavía no se guardó.
 * La base controla lo mismo (validar_fechas_repeticiones). Devuelve el error o null.
 */
export function errorFechaRepeticion(fecha, ocurrencia, hoy = hoyISO(), carga = null) {
  if (!fecha) return null;
  if (ocurrencia && fecha < ocurrencia) return `No puede ser anterior a la fecha de ocurrencia (${fmtFecha(ocurrencia)})`;
  if (ocurrencia && fecha === ocurrencia) {
    if (!carga) return "Una repetición del mismo día de la ocurrencia se carga después de guardar la obira";
    if (carga.fecha > ocurrencia) {
      return `Tiene que ser posterior a la fecha de ocurrencia (${fmtFecha(ocurrencia)}): la obira se cargó el ${fmtFecha(carga.fecha)}`;
    }
  }
  if (fecha > hoy) return "No puede ser una fecha futura";
  return null;
}

/** Primera fecha posible para una repetición (ver errorFechaRepeticion); "" sin ocurrencia. */
export function primeraFechaRepeticion(ocurrencia, carga = null) {
  if (!ocurrencia) return "";
  return carga && carga.fecha <= ocurrencia ? ocurrencia : sumarDias(ocurrencia, 1);
}

/* ── Verificación de eficacia (PO-MS-0XX, 5.8.2) ───────────────────────── */

// Contramedida cumplida: status "CM implementada" o "CM implementada y estandarizada".
export const estaImplementada = (a) => /implementada/i.test(a?.status || "");

// Período mínimo de verificación.
export const MESES_VERIFICACION = 3;

/** "2026-11-30" + 3 → "2027-02-28": meses calendario; si el día no existe, el último del mes (como Postgres). */
export function sumarMeses(iso, n) {
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  const ultimo = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, ultimo))).toISOString().slice(0, 10);
}

const diasEntre = (desde, hasta) => (Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400000;
const maxISO = (a, b) => (b > a ? b : a);

/**
 * Frecuencia de repetición: días entre la fecha de ocurrencia y la de la última repetición.
 * { dias, desde: ocurrencia, hasta: última repetición }; sin repeticiones, dias 0 y hasta null.
 */
export function frecuenciaRepeticion(ocurrencia, repeticiones = []) {
  const fechas = repeticiones.map((r) => r.fecha).filter(Boolean);
  if (!ocurrencia || !fechas.length) return { dias: 0, desde: ocurrencia || null, hasta: null };
  const hasta = fechas.reduce(maxISO);
  return { dias: Math.max(0, diasEntre(ocurrencia, hasta)), desde: ocurrencia, hasta };
}

/**
 * Período de verificación: la frecuencia si es mayor a 3 meses ({ dias, desde, hasta }); si es
 * menor o igual, o 0, 3 meses ({ meses: 3 }). Los 3 meses se miden en meses calendario sobre las
 * fechas de la frecuencia: 01/06 → 01/09 son 3 meses justos.
 */
export function periodoVerificacion(frecuencia) {
  return frecuencia.hasta && frecuencia.hasta > sumarMeses(frecuencia.desde, MESES_VERIFICACION)
    ? frecuencia : { meses: MESES_VERIFICACION };
}

/**
 * Verificación de eficacia de una obira: la misma cuenta que obira_verificacion en la base, que la
 * pasa sola a Finalizada (finalizar_obiras_verificadas, todos los días a las 00:10).
 *  · frecuencia y periodo: frecuenciaRepeticion y periodoVerificacion;
 *  · inicio: el día en que quedaron todas las contramedidas definitivas implementadas
 *    (implementadas), o el de la última reapertura si es posterior; fin: inicio + periodo;
 *  · repetidaEl: primera repetición posterior a la implementación (corta la verificación);
 *  · estado: "sin-contramedidas" | "pendiente" (falta implementar alguna: pendientes) |
 *    "repetida" | "en-curso" | "cumplida" (ya pasó el período sin repetirse).
 * definitivas: con status e implementada_at; una implementada sin implementada_at todavía no se
 * guardó (la base le pone la fecha del día). aprobaciones: historial de la obira (reaperturas).
 */
export function verificacionEficacia({ ocurrencia, repeticiones = [], definitivas = [], aprobaciones = [], hoy = hoyISO() }) {
  const frecuencia = frecuenciaRepeticion(ocurrencia, repeticiones);
  const periodo = periodoVerificacion(frecuencia);

  if (!definitivas.length) return { frecuencia, periodo, estado: "sin-contramedidas" };
  const pendientes = definitivas.filter((a) => !estaImplementada(a)).length;
  if (pendientes) return { frecuencia, periodo, estado: "pendiente", pendientes };

  const implementadas = definitivas.map((a) => fechaHoraAR(a.implementada_at)?.fecha || hoy).reduce(maxISO);
  const reapertura = aprobaciones.filter((x) => x.evento === "reabierta")
    .map((x) => fechaHoraAR(x.created_at)?.fecha).filter(Boolean).reduce(maxISO, "");
  const inicio = maxISO(implementadas, reapertura);
  const fin = periodo.meses ? sumarMeses(inicio, periodo.meses) : sumarDias(inicio, periodo.dias);
  const repetidaEl = repeticiones.map((r) => r.fecha).filter((f) => f && f > implementadas).sort()[0] || null;
  return {
    frecuencia, periodo, implementadas, inicio, fin, repetidaEl,
    estado: repetidaEl ? "repetida" : fin <= hoy ? "cumplida" : "en-curso",
  };
}

/**
 * Estado de una obira aprobada y no Finalizada según su verificación de eficacia: "En verificación"
 * con todas las contramedidas implementadas y sin repetirse después; si no, "En proceso". Es la
 * misma regla que obira_estado_gestion en la base, que es la que lo guarda.
 */
export const estadoGestion = (verif) =>
  verif.estado === "en-curso" || verif.estado === "cumplida" ? "En verificación" : "En proceso";

/** Datos para verificacionEficacia de una obira tal como viene de la base (getObiras). */
export const datosVerificacion = (o) => ({
  ocurrencia: o.fecha_ocurrencia,
  repeticiones: o.repeticiones || [],
  definitivas: (o.acciones || []).filter((a) => a.tipo === "definitiva"),
  aprobaciones: o.aprobaciones || [],
});

/** Días entre dos fechas y, desde un mes, en meses calendario: "96 días (3 meses y 4 días)". */
function fmtDiasYMeses({ dias, desde, hasta }) {
  let meses = 0;
  while (sumarMeses(desde, meses + 1) <= hasta) meses++;
  if (!meses) return fmtCantidad(dias, "Días");
  const resto = diasEntre(sumarMeses(desde, meses), hasta);
  return `${fmtCantidad(dias, "Días")} (${fmtCantidad(meses, "Meses")}${resto ? ` y ${fmtCantidad(resto, "Días")}` : ""})`;
}

/** Frecuencia para mostrar: "92 días (3 meses)"; "Sin repeticiones" si no se repitió. */
export function fmtFrecuencia(f) {
  if (!f?.hasta) return "Sin repeticiones";
  if (!f.dias) return "0 días (la última repetición fue el día de la ocurrencia)";
  return fmtDiasYMeses(f);
}

/** { meses: 3 } → "3 meses" · la frecuencia, si es el período → "120 días (3 meses y 29 días)". */
export function fmtPeriodo(p) {
  if (!p) return "—";
  return p.meses ? fmtCantidad(p.meses, "Meses") : fmtDiasYMeses(p);
}

/* ── Tiempos ───────────────────────────────────────────────────────────── */

// Para sumar tiempos cargados en unidades distintas (días y meses corridos).
const HORAS_POR_UNIDAD = { Horas: 1, Días: 24, Meses: 720 };
const enHoras = (cantidad, unidad) => (Number(cantidad) || 0) * (HORAS_POR_UNIDAD[unidad] || 1);
const sinValor = (v) => v === "" || v === null || v === undefined;

/**
 * Tiempo del problema más el de cada repetición (PO-MS-0XX, 5.3). Cada repetición tiene su
 * unidad; las que no tienen usan la de la obira. Devuelve { horas, cantidad, unidad }: si todo
 * está en la misma unidad, cantidad es la suma en esa unidad; si se mezclan, unidad es null.
 */
export function tiempoTotal(o, repeticiones = o.repeticiones || []) {
  const partes = [{ cantidad: o.cantidad, unidad: o.unidad }, ...repeticiones.map((r) => ({ cantidad: r.cantidad, unidad: r.unidad || o.unidad }))]
    .filter((p) => !sinValor(p.cantidad));
  const horas = partes.reduce((s, p) => s + enHoras(p.cantidad, p.unidad), 0);
  const unidades = [...new Set(partes.map((p) => p.unidad).filter(Boolean))];
  if (unidades.length > 1) return { horas, cantidad: null, unidad: null };
  return { horas, cantidad: partes.reduce((s, p) => s + (Number(p.cantidad) || 0), 0), unidad: unidades[0] || o.unidad || "" };
}

// Para ordenar las columnas Tiempo / Tiempo total entre unidades distintas.
export const cantidadEnHoras = (o) => enHoras(o.cantidad, o.unidad);
export const tiempoTotalEnHoras = (o) => tiempoTotal(o).horas;

const SINGULAR = { Horas: "hora", Días: "día", Meses: "mes" };
const nf = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });

/** Tiempo total para mostrar: "8 horas" si está en una sola unidad; si no, "1 día 2 horas". */
export const fmtTiempoTotal = (t) => (t.unidad !== null ? fmtCantidad(t.cantidad, t.unidad) : fmtHoras(t.horas));

/** Equivalencia en horas, para el título: "26 horas". */
export const fmtEnHoras = (horas) => fmtCantidad(Math.round(horas * 100) / 100, "Horas");

/** 26 → "1 día 2 horas" · 750 → "1 mes 1 día 6 horas" (días y meses corridos). */
export function fmtHoras(horas) {
  const r2 = (n) => Math.round(n * 100) / 100;
  let resto = r2(Number(horas) || 0);
  const meses = Math.floor(resto / 720);
  resto = r2(resto - meses * 720);
  const dias = Math.floor(resto / 24);
  resto = r2(resto - dias * 24);
  const partes = [];
  if (meses) partes.push(fmtCantidad(meses, "Meses"));
  if (dias) partes.push(fmtCantidad(dias, "Días"));
  if (resto || !partes.length) partes.push(fmtCantidad(resto, "Horas"));
  return partes.join(" ");
}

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
/** Aceptación de una contramedida por la persona asignada. */
export const ACEPTACION_PILL = { Pendiente: "pill-dim2", Aceptada: "pill-green", Rechazada: "pill-red" };

/** Evidencia de las contramedidas: lo mismo que acepta el bucket obiras-archivos. */
export const EVIDENCIA_MAX_MB = 10;
export const EVIDENCIA_ACCEPT = "image/*,.pdf,.doc,.docx,.xls,.xlsx";
const EVIDENCIA_TIPOS = new Set([
  "image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif",
  "application/pdf",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);
const EVIDENCIA_EXT = /\.(jpe?g|png|webp|gif|heic|heif|pdf|docx?|xlsx?)$/i;

/** Motivo por el que no se puede subir el archivo, o null si está bien. */
export function errorArchivoEvidencia(file) {
  if (file.size > EVIDENCIA_MAX_MB * 1024 * 1024) return `«${file.name}» pesa más de ${EVIDENCIA_MAX_MB} MB`;
  if (file.type ? !EVIDENCIA_TIPOS.has(file.type) : !EVIDENCIA_EXT.test(file.name)) {
    return `«${file.name}» no es una imagen, un PDF, un Word ni un Excel`;
  }
  return null;
}

/** 2048 → "2 KB" · 3_500_000 → "3,3 MB". */
export function fmtTamano(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${nf.format(Math.round(n / 1024))} KB`;
  return `${nf.format(Math.round((n / 1024 / 1024) * 10) / 10)} MB`;
}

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

  XLSX.utils.book_append_sheet(wb, hoja(XLSX, obiras.map((o) => {
    const total = tiempoTotal(o);
    const verif = verificacionEficacia(datosVerificacion(o));
    return {
      "ID": o.id,
      "Fecha de ocurrencia": xlDate(o.fecha_ocurrencia),
      "Sector": o.sector,
      "Ubicación": o.ubicacion,
      "Etapa constructiva": o.etapa_constructiva,
      "Título del problema": o.titulo,
      "Detalle": o.detalle || "",
      "Tiempo": Number(o.cantidad),
      "Unidad": o.unidad,
      "Repeticiones": o.repeticiones?.length || 0,
      "Tiempo total": fmtTiempoTotal(total),
      "Tiempo total (horas)": Math.round(total.horas * 100) / 100,
      "Frecuencia de repetición (días)": verif.frecuencia.hasta ? verif.frecuencia.dias : "",
      "Período de verificación": fmtPeriodo(verif.periodo),
      "Verificación hasta": xlDate(verif.fin),
      "Estado general": o.estado,
      "Responsable": o.responsable || "",
      "Responsable aprobación": o.aprobador?.nombre || "",
      "Acción inmediata": o.accion_inmediata || "",
      ...Object.fromEntries(ISHIKAWA.map((c) => [`Ishikawa · ${c.label}`, o[c.key] || ""])),
      "Causa raíz preliminar": o.causa_raiz || "",
    };
  }), [6, 12, 15, 14, 20, 45, 45, 8, 9, 12, 18, 12, 14, 20, 13, 14, 22, 22, 40, ...ISHIKAWA.map(() => 35), 40]), "Obiras");

  const reps = obiras.flatMap((o) => [...(o.repeticiones || [])].sort(porFecha).map((r) => ({
    "ID obira": o.id,
    "Fecha de repetición": xlDate(r.fecha),
    "Tiempo": r.cantidad === null ? "" : Number(r.cantidad),
    "Unidad": r.unidad || o.unidad || "",
    "Ubicación": r.ubicacion || "",
    "Comentarios": r.comentarios || "",
  })));
  XLSX.utils.book_append_sheet(wb, hoja(XLSX, reps, [9, 12, 8, 9, 14, 60]), "Repeticiones");

  const acciones = (tipo) => obiras.flatMap((o) =>
    (o.acciones || []).filter((a) => a.tipo === tipo).sort(porOrden).map((a) => ({ o, a })));

  XLSX.utils.book_append_sheet(wb, hoja(XLSX, acciones("anormalidad").map(({ o, a }) => ({
    "ID obira": o.id,
    "Acción para minimizar el impacto": a.descripcion,
    "Fecha de finalización": xlDate(a.fecha),
    "Responsable": a.responsable || "",
    "Status": a.status || "",
  })), [9, 60, 12, 22, 22]), "Gestión de anormalidades");

  XLSX.utils.book_append_sheet(wb, hoja(XLSX, accionesDefinitivasRows(acciones("definitiva")), [9, 40, 60, 14, 22, 12, 30, 22, 10, 10]), "Contramedidas definitivas");

  XLSX.writeFile(wb, `obiras_${hoyISO()}.xlsx`);
}

// Las contramedidas definitivas son las ObirasAcciones de tipo "definitiva".
function accionesDefinitivasRows(items) {
  return items.map(({ o, a }) => ({
    "ID obira": o.id,
    "Título del problema": o.titulo,
    "Contramedida": a.descripcion,
    "Fecha de implementación": xlDate(a.fecha),
    "Responsable": a.responsable || "",
    "Aceptación": a.aceptacion || "",
    "Motivo del rechazo": a.aceptacion === "Rechazada" ? a.aceptacion_motivo || "" : "",
    "Status contramedida": a.status || "",
    "Reprogramaciones": (a.historial || []).filter((h) => h.evento === "reprogramada").length,
    "Evidencias": (a.evidencias || []).length,
  }));
}

/** Exporta el listado de contramedidas definitivas ([{ o: obira, a: accion }]). */
export async function exportarAccionesDefinitivasXlsx(items) {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, hoja(XLSX, accionesDefinitivasRows(items), [9, 40, 60, 14, 22, 12, 30, 22, 10, 10]), "Contramedidas definitivas");
  XLSX.writeFile(wb, `contramedidas_definitivas_${hoyISO()}.xlsx`);
}
