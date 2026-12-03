/* ═══════════════════════════════════════════════════════════════
   Cálculo único de los indicadores de una obra.
   Lo usan el contexto (avance en listados) y el tablero (con filtros),
   así los números coinciden en toda la app.

   Convenciones
   - Todos los porcentajes de avance son "% de obra": cada etapa aporta
     su incidencia, con tope en su cantidad total (lo reprocesado no suma).
   - Los filtros no cambian el avance total de la obra: se informa aparte
     lo aportado en el período y el avance de las etapas elegidas.
   - Los plazos se calculan en días corridos (calendario), no en días con carga.
   ═══════════════════════════════════════════════════════════════ */

const DIA_MS = 86400000;
const pad = (n) => String(n).padStart(2, "0");
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromISO = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
};
export const hoyISO = () => toISO(new Date());
export const fmtD = (s) => {
  const d = fromISO(s);
  return d ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}` : "";
};
const diasEntre = (a, b) => Math.round((fromISO(b) - fromISO(a)) / DIA_MS);
const sumarDias = (iso, n) => {
  const d = fromISO(iso);
  return toISO(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
};
const r1 = (n) => Math.round(n * 10) / 10;

/** Aporte (en % de obra) de un avance, con tope en el total de su etapa. */
export function cappedContrib(acumEtapa, a, etDB) {
  const total = Number(etDB.total);
  const prev = acumEtapa[a.nombre_etapa] || 0;
  const next = prev + (Number(a.total_avance) || 0);
  acumEtapa[a.nombre_etapa] = next;
  const dentro = Math.min(Math.max(next, 0), total) - Math.min(Math.max(prev, 0), total);
  return (dentro / total) * (Number(etDB.incidencia) || 0);
}

const fechaDe = (a) => {
  const f = a.fecha_avance || a.created_at?.slice(0, 10) || "";
  return fromISO(f) ? f.slice(0, 10) : "";
};

/** % planificado de una curva en una fecha (interpolación lineal entre puntos). */
export function planEnFecha(puntos = [], iso = hoyISO()) {
  const pts = puntos
    .map((p) => ({ f: String(p.fecha || "").slice(0, 10), v: Number(p.avance) }))
    .filter((p) => fromISO(p.f) && Number.isFinite(p.v))
    .sort((a, b) => a.f.localeCompare(b.f));
  if (!pts.length) return null;
  if (iso <= pts[0].f) return iso === pts[0].f ? pts[0].v : 0;
  if (iso >= pts.at(-1).f) return pts.at(-1).v;
  for (let i = 1; i < pts.length; i++) {
    if (iso <= pts[i].f) {
      const a = pts[i - 1], b = pts[i];
      const k = diasEntre(a.f, iso) / Math.max(diasEntre(a.f, b.f), 1);
      return a.v + (b.v - a.v) * k;
    }
  }
  return pts.at(-1).v;
}

/** Milisegundos de una fecha ISO (para ejes de tiempo reales). */
export const isoATs = (iso) => fromISO(iso)?.getTime() ?? null;
export const tsAFecha = (ts) => { const d = new Date(ts); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`; };

export const REC_LABEL ={ vehiculo: "Vehículos", personal: "Personal", material: "Materiales", Otro: "Otros" };
const REC_COLORS = { vehiculo: "#e7b13a", personal: "#5b9fd4", material: "#74c074", Otro: "#a98bd6" };

/**
 * @param etapasDB  filas de "Etapas" (nombre_etapa, total, UM, fase, incidencia, costo_unitario, ID)
 * @param avancesDB filas de "Avance" (con Recursos)
 * @param opts { colorDe(j), desde, hasta, etapasSel:Set<nombre_etapa>, hoy }
 */
export function calcularTablero(etapasDB = [], avancesDB = [], opts = {}) {
  const { colorDe = () => "#e7b13a", desde = "", hasta = "", etapasSel = null, hoy = hoyISO() } = opts;
  const filtroEtapas = etapasSel && etapasSel.size > 0;
  const enPeriodo = (f) => (!desde || f >= desde) && (!hasta || f <= hasta);
  const enEtapas = (a) => !filtroEtapas || etapasSel.has(a.nombre_etapa);

  // Sin duplicados y en orden cronológico
  const vistos = new Set();
  const avances = (avancesDB || []).filter((a) => {
    if (a.id != null) { if (vistos.has(a.id)) return false; vistos.add(a.id); }
    return true;
  });
  const ordenados = avances
    .map((a) => ({ a, f: fechaDe(a) }))
    .filter((x) => x.f)
    .sort((x, y) => x.f.localeCompare(y.f) || String(x.a.created_at || "").localeCompare(String(y.a.created_at || "")));

  const etDBPorNombre = {};
  (etapasDB || []).forEach((e) => { if (e.nombre_etapa) etDBPorNombre[e.nombre_etapa] = e; });

  // ── Pasada cronológica: aporte de cada avance (toda la historia) ──
  const acum = {};
  const conAporte = ordenados.map(({ a, f }) => {
    const etDB = etDBPorNombre[a.nombre_etapa];
    const aporte = etDB && Number(etDB.total) > 0 ? cappedContrib(acum, a, etDB) : 0;
    return { a, f, aporte, etDB };
  });

  // ── Etapas ──
  const etapas = (etapasDB || []).map((e, j) => {
    const propios = conAporte.filter((x) => x.a.nombre_etapa === e.nombre_etapa);
    const done = avances.filter((a) => a.nombre_etapa === e.nombre_etapa).reduce((s, a) => s + (Number(a.total_avance) || 0), 0);
    const donePeriodo = propios.filter((x) => enPeriodo(x.f)).reduce((s, x) => s + (Number(x.a.total_avance) || 0), 0);
    const primera = propios.find((x) => (Number(x.a.total_avance) || 0) > 0)?.f || null;
    const total = Number(e.total) || 0;
    // Pronóstico propio de la etapa: su ritmo en días corridos desde su primer avance
    let eta;
    if (total > 0 && done >= total) eta = { estado: "completa" };
    else if (!total) eta = { estado: "sin_total" };
    else if (!primera || done <= 0) eta = { estado: "sin_avance" };
    else {
      const dias = Math.max(diasEntre(primera, hoy) + 1, 1);
      const ritmo = done / dias;
      const faltan = Math.ceil((total - done) / ritmo);
      eta = { estado: "proyectada", dias: faltan, fecha: sumarDias(hoy, faltan), ritmo };
    }
    return {
      id: e.ID, name: e.nombre_etapa || "", tag: e.fase || "", unit: e.UM || "",
      total, done, donePeriodo, incidencia: Number(e.incidencia) || 0,
      costo: Number(e.costo_unitario) || 0, color: colorDe(j), eta,
    };
  });

  const conTotal = etapas.filter((e) => e.total > 0);
  const sumIncidencias = r1(etapas.reduce((s, e) => s + e.incidencia, 0));
  const aporteEtapa = (e) => (e.total > 0 ? Math.min(e.done / e.total, 1) * e.incidencia : 0);
  const avanceObra = etapas.reduce((s, e) => s + aporteEtapa(e), 0);
  const progress = Math.round(Math.min(avanceObra, 100));

  // Avance de las etapas elegidas (relativo a su propia incidencia)
  let avanceSeleccion = null;
  if (filtroEtapas) {
    const sel = etapas.filter((e) => etapasSel.has(e.name));
    const inc = sel.reduce((s, e) => s + (e.total > 0 ? e.incidencia : 0), 0);
    avanceSeleccion = inc > 0 ? r1((sel.reduce((s, e) => s + aporteEtapa(e), 0) / inc) * 100) : 0;
  }

  // ── Curva real acumulada (no se reinicia con el filtro de fechas) ──
  const porFecha = {};
  conAporte.forEach((x) => {
    if (!enEtapas(x.a)) return;
    porFecha[x.f] = (porFecha[x.f] || 0) + x.aporte;
  });
  let acc = 0;
  const curve = [];
  Object.keys(porFecha).sort().forEach((f) => {
    acc += porFecha[f];
    if (enPeriodo(f)) curve.push({ d: fmtD(f), iso: f, real: r1(Math.min(acc, 100)) });
  });
  const avancePeriodo = r1(conAporte.filter((x) => enPeriodo(x.f) && enEtapas(x.a)).reduce((s, x) => s + x.aporte, 0));

  // ── Velocidad: aporte por día con carga (período) ──
  const velocity = Object.keys(porFecha).sort().filter(enPeriodo)
    .map((f) => ({ d: fmtD(f), iso: f, Velocidad: r1(porFecha[f]) }));
  const promedioPorCarga = velocity.length ? r1(velocity.reduce((s, v) => s + v.Velocidad, 0) / velocity.length) : 0;

  // ── Ritmo y pronóstico de obra en días corridos (toda la historia) ──
  const primeraObra = conAporte.find((x) => x.aporte > 0)?.f || null;
  const meta = Math.min(sumIncidencias || 100, 100);
  let ritmoDiario = 0, diasRestantes = null, fechaFin = null;
  if (primeraObra && avanceObra > 0) {
    const dias = Math.max(diasEntre(primeraObra, hoy) + 1, 1);
    ritmoDiario = avanceObra / dias;
    if (avanceObra >= meta) { diasRestantes = 0; fechaFin = null; }
    else {
      diasRestantes = Math.ceil((meta - avanceObra) / ritmoDiario);
      fechaFin = sumarDias(hoy, diasRestantes);
    }
  }

  // ── Producción diaria: aporte por fase (% de obra) + cantidades reales ──
  const prodPorFecha = {};
  conAporte.forEach((x) => {
    if (!x.a.nombre_etapa || !enPeriodo(x.f) || !enEtapas(x.a)) return;
    const fase = x.a.fase || x.etDB?.fase || x.a.nombre_etapa;
    const row = (prodPorFecha[x.f] ||= { d: fmtD(x.f), iso: x.f, _det: {} });
    row[fase] = r1((row[fase] || 0) + x.aporte);
    (row._det[fase] ||= []).push({ etapa: x.a.nombre_etapa, cant: Number(x.a.total_avance) || 0, unidad: x.a.UM || x.etDB?.UM || "" });
  });
  const daily = Object.keys(prodPorFecha).sort().slice(-10).map((f) => prodPorFecha[f]);

  // ── NPT (período; los registros sin etapa no se excluyen por el filtro de etapas) ──
  const nptGrouped = {};
  let nptSinHoras = 0;
  conAporte.forEach(({ a, f }) => {
    if (!a.motivo_npt || !enPeriodo(f)) return;
    if (a.nombre_etapa && !enEtapas(a)) return;
    const hs = Number(a.tiempo_npt) || 0;
    if (!hs) nptSinHoras += 1;
    const g = (nptGrouped[a.motivo_npt] ||= { horas: 0, ocurrencias: 0 });
    g.horas = r1(g.horas + hs);
    g.ocurrencias += 1;
  });
  const npt = Object.entries(nptGrouped).map(([motivo, v]) => ({ motivo, ...v })).sort((a, b) => b.horas - a.horas || b.ocurrencias - a.ocurrencias);
  const diasConCargaPeriodo = new Set(conAporte.filter((x) => enPeriodo(x.f)).map((x) => x.f)).size;

  // ── Recursos (período y etapas) ──
  const recursosFiltrados = conAporte.filter((x) => enPeriodo(x.f) && enEtapas(x.a)).flatMap((x) => x.a.Recursos || []);
  const unicos = (tipo) => new Set(recursosFiltrados.filter((r) => r.tipo_recurso === tipo).map((r) => r.detalle_recurso)).size;
  const recGrouped = { vehiculo: unicos("vehiculo"), personal: unicos("personal") };
  const distrib = Object.entries(recGrouped).filter(([, v]) => v > 0)
    .map(([key, value]) => ({ key, name: REC_LABEL[key] || key, value, color: REC_COLORS[key] }));
  const rank = {};
  recursosFiltrados.forEach((r) => {
    const k = r.detalle_recurso || "Sin nombre";
    (rank[k] ||= { nombre: k, horas: 0, tipo: r.tipo_recurso || "Otro" }).horas += Number(r.total_hs) || 0;
  });
  const recursosRanking = Object.values(rank).filter((r) => r.horas > 0)
    .map((r) => ({ ...r, horas: r1(r.horas) })).sort((a, b) => b.horas - a.horas).slice(0, 10);

  // ── Partes sin revisar y última carga ──
  const sinRevisar = conAporte.filter((x) => enPeriodo(x.f) && (!x.a.nombre_etapa || enEtapas(x.a))
    && (!x.a.estado_revision || x.a.estado_revision === "SIN REVISAR")).length;
  const fechasCarga = [...new Set(conAporte.map((x) => x.f))].sort();
  const ultimaCarga = fechasCarga.at(-1) || null;
  const diasSinCarga = ultimaCarga ? Math.max(diasEntre(ultimaCarga, hoy), 0) : null;

  // ── Velocidad por día corrido: los días sin carga quedan en 0 (se ven los huecos) ──
  const velocidadDiaria = [];
  if (velocity.length) {
    const ini = velocity[0].iso;
    const fin = velocity.at(-1).iso;
    const mapa = Object.fromEntries(velocity.map((v) => [v.iso, v.Velocidad]));
    for (let f = ini, n = 0; f <= fin && n < 400; f = sumarDias(f, 1), n++) {
      velocidadDiaria.push({ d: fmtD(f), iso: f, Velocidad: mapa[f] || 0, conCarga: f in mapa });
    }
  }

  // ── Certificación por mes (sin filtros): cantidad con tope × costo unitario ──
  const acumCert = {};
  const porMes = {};
  conAporte.forEach(({ a, f, etDB }) => {
    const costo = Number(etDB?.costo_unitario) || 0;
    if (!etDB || !costo) return;
    const total = Number(etDB.total) || 0;
    const tope = (v) => (total > 0 ? Math.min(Math.max(v, 0), total) : Math.max(v, 0));
    const prev = acumCert[a.nombre_etapa] || 0;
    const next = prev + (Number(a.total_avance) || 0);
    acumCert[a.nombre_etapa] = next;
    const mes = f.slice(0, 7);
    porMes[mes] = (porMes[mes] || 0) + (tope(next) - tope(prev)) * costo;
  });
  let accCert = 0;
  const certificacionMensual = Object.keys(porMes).sort().map((mes) => {
    accCert += porMes[mes];
    return { mes, monto: Math.round(porMes[mes]), acumulado: Math.round(accCert) };
  });

  return {
    sinRevisar,
    ultimaCarga,
    diasSinCarga,
    velocidadDiaria,
    certificacionMensual,
    etapas,
    etapasPlan: etapas.length,
    etapasFin: conTotal.filter((e) => e.done >= e.total).length,
    etapasSinTotal: etapas.length - conTotal.length,
    sumIncidencias,
    progress,
    avancePeriodo,
    avanceSeleccion,
    curve,
    velocity,
    promedioPorCarga,
    ritmoDiario: r1(ritmoDiario),
    avgDailyPct: r1(ritmoDiario),
    diasRestantes,
    fechaFin,
    daily,
    npt,
    nptSinHoras,
    diasConCargaPeriodo,
    recursos: {
      distrib, recursosRanking,
      maquinas: recGrouped.vehiculo, personas: recGrouped.personal, materiales: 0,
      horasMaquinas: r1(recursosFiltrados.filter((r) => r.tipo_recurso === "vehiculo").reduce((s, r) => s + (Number(r.total_hs) || 0), 0)),
      horasPersonal: r1(recursosFiltrados.filter((r) => r.tipo_recurso === "personal").reduce((s, r) => s + (Number(r.total_hs) || 0), 0)),
    },
    diasConCarga: new Set(conAporte.map((x) => x.f)),
  };
}
