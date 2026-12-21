// Resumen diario: todo lo cargado un día en todas las locaciones.
//
//  · "Cargado el día X" = partes cuya primera fila se insertó ese día, hora de Argentina
//    (Avance.created_at). Un parte del 18 cargado el 19 entra en el resumen del 19.
//  · Avance de obra = la misma cuenta que la app (src/tableroDatos.js): cada etapa aporta
//    su incidencia en proporción a lo ejecutado, con tope en su total. Se calcula al cierre
//    del día resumido y al cierre del anterior; la diferencia es lo que sumó ese día.
import { GOLD, DARK, esc, formatFecha, num, layout, infoCards, sectionTitle } from "./plantillas.ts";

const TZ = "America/Argentina/Buenos_Aires";
const OFFSET = "-03:00"; // Argentina no tiene horario de verano

const fechaFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const horaFmt = new Intl.DateTimeFormat("es-AR", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
const horaNum = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hour12: false });

/** Fecha (AAAA-MM-DD) y hora (0-23) actuales en Argentina. */
export function ahoraAR(d = new Date()) {
  return { fecha: fechaFmt.format(d), hora: Number(horaNum.format(d)) % 24 };
}

export function sumarDias(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Día anterior al de hoy en Argentina: el que resume el envío automático. */
export const ayerAR = () => sumarDias(ahoraAR().fecha, -1);

const inicioDia = (iso: string) => new Date(`${iso}T00:00:00${OFFSET}`).toISOString();
const horaAR = (ts: string) => horaFmt.format(new Date(ts));
const diaSemana = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("es-AR", { weekday: "long", timeZone: "UTC" });

// PostgREST devuelve como máximo 1000 filas por pedido: se pide por páginas.
async function todas(armar: (desde: number, hasta: number) => any) {
  const filas = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await armar(desde, desde + 999);
    if (error) throw error;
    filas.push(...(data || []));
    if (!data || data.length < 1000) return filas;
  }
}

// Ejecutado por etapa → % de obra (igual que tableroDatos.js: tope en el total de la etapa).
function avanceObra(etapas, ejecutado: Map<string, number>) {
  let s = 0;
  for (const e of etapas) {
    const total = Number(e.total) || 0;
    if (total <= 0) continue;
    s += Math.min((ejecutado.get(e.nombre_etapa) || 0) / total, 1) * (Number(e.incidencia) || 0);
  }
  return Math.min(s, 100);
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export async function datosResumen(db, fecha: string) {
  const desde = inicioDia(fecha);
  const hasta = inicioDia(sumarDias(fecha, 1));

  const [proyectos, etapas, avances, perfiles] = await Promise.all([
    todas((a, b) => db.from("Proyectos").select("*").order("ID_Proyecto").range(a, b)),
    todas((a, b) => db.from("Etapas").select("ID_Proyecto, nombre_etapa, UM, total, incidencia").order("ID").range(a, b)),
    // Todo lo cargado hasta el cierre del día (para el avance acumulado) — sin columnas pesadas.
    todas((a, b) => db.from("Avance")
      .select("id, ID_Parte, ID_Proyecto, fecha_avance, nombre_etapa, total_avance, UM, tiempo_npt, motivo_npt, created_at, created_by")
      .lt("created_at", hasta).order("created_at").order("id").range(a, b)),
    todas((a, b) => db.from("profiles").select("id, nombre").order("id").range(a, b)),
  ]);

  const nombreDe = new Map(perfiles.map((p) => [p.id, p.nombre || ""]));
  const delDia = avances.filter((a) => a.created_at >= desde);

  // ── Partes del día (una fila por parte) ──
  const partesMap = new Map();
  for (const a of delDia) {
    const id = a.ID_Parte || a.id;
    let p = partesMap.get(id);
    if (!p) {
      p = { id, proyecto: a.ID_Proyecto || "", fechaParte: a.fecha_avance || fecha, cargadoAt: a.created_at, autorId: a.created_by || null, etapas: new Set(), nptHs: 0 };
      partesMap.set(id, p);
    }
    if (a.created_at < p.cargadoAt) p.cargadoAt = a.created_at;
    if (!p.autorId && a.created_by) p.autorId = a.created_by;
    if (a.nombre_etapa && Number(a.total_avance)) p.etapas.add(a.nombre_etapa);
    p.nptHs += Number(a.tiempo_npt) || 0;
  }
  const partes = [...partesMap.values()]
    .sort((x, y) => x.cargadoAt.localeCompare(y.cargadoAt))
    .map((p) => ({
      proyecto: p.proyecto,
      fechaParte: p.fechaParte,
      hora: horaAR(p.cargadoAt),
      autor: p.autorId ? (nombreDe.get(p.autorId) || "Usuario sin nombre") : null,
      etapas: p.etapas.size,
      nptHs: p.nptHs,
    }));

  // ── Locaciones: avance de obra al cierre del día y del día anterior ──
  const locaciones = proyectos.map((pr) => {
    const id = pr.ID_Proyecto;
    const etP = etapas.filter((e) => e.ID_Proyecto === id);
    const avP = avances.filter((a) => a.ID_Proyecto === id);
    const ejecHoy = new Map<string, number>();
    const ejecAntes = new Map<string, number>();
    for (const a of avP) {
      if (!a.nombre_etapa) continue;
      const v = Number(a.total_avance) || 0;
      ejecHoy.set(a.nombre_etapa, (ejecHoy.get(a.nombre_etapa) || 0) + v);
      if (a.created_at < desde) ejecAntes.set(a.nombre_etapa, (ejecAntes.get(a.nombre_etapa) || 0) + v);
    }
    const avance = avanceObra(etP, ejecHoy);
    const avanceAntes = avanceObra(etP, ejecAntes);

    const delDiaP = delDia.filter((a) => a.ID_Proyecto === id);
    const cantDia = new Map<string, number>();
    for (const a of delDiaP) {
      if (a.nombre_etapa && Number(a.total_avance)) cantDia.set(a.nombre_etapa, (cantDia.get(a.nombre_etapa) || 0) + Number(a.total_avance));
    }
    const etapasDia = [...cantDia.entries()].map(([nombre, cantidad]) => {
      const et = etP.find((e) => e.nombre_etapa === nombre);
      const total = Number(et?.total) || 0;
      const acumulado = ejecHoy.get(nombre) || 0;
      return {
        nombre, cantidad, acumulado, total,
        um: et?.UM || delDiaP.find((a) => a.nombre_etapa === nombre)?.UM || "",
        pct: total > 0 ? Math.min(Math.round((acumulado / total) * 100), 100) : null,
      };
    });

    return {
      id,
      cliente: pr.Cliente || "",
      ubicacion: pr["Ubicación"] || "",
      estado: pr.Estado || "En curso",
      avance: r1(avance),
      delta: r1(avance - avanceAntes),
      partes: partes.filter((p) => p.proyecto === id).length,
      nptHs: delDiaP.reduce((s, a) => s + (Number(a.tiempo_npt) || 0), 0),
      etapas: etapasDia,
    };
  }).filter((l) => l.partes > 0 || l.estado !== "Finalizado");

  return { fecha, partes, locaciones };
}

export function datosResumenEjemplo(fecha: string) {
  return {
    fecha,
    partes: [
      { proyecto: "LANW5", fechaParte: fecha, hora: "07:42", autor: "Carlos Gómez", etapas: 3, nptHs: 0 },
      { proyecto: "LANW4", fechaParte: sumarDias(fecha, -1), hora: "09:15", autor: "María Pérez", etapas: 2, nptHs: 2 },
      { proyecto: "LANW5", fechaParte: fecha, hora: "18:05", autor: "Carlos Gómez", etapas: 1, nptHs: 0 },
    ],
    locaciones: [
      { id: "LANW5", cliente: "YPF", ubicacion: "Añelo", estado: "En curso", avance: 79.4, delta: 1.8, partes: 2, nptHs: 0, etapas: [
        { nombre: "Construcción Terraplén B", cantidad: 1250, acumulado: 41800, total: 55151, um: "m³", pct: 76 },
        { nombre: "Enripiado de camino", cantidad: 120, acumulado: 660, total: 813, um: "m³", pct: 81 },
      ] },
      { id: "LANW4", cliente: "YPF", ubicacion: "La Angostura Norte", estado: "En curso", avance: 37.2, delta: 0.6, partes: 1, nptHs: 2, etapas: [
        { nombre: "Flowline", cantidad: 45, acumulado: 210, total: 300, um: "m²", pct: 70 },
      ] },
      { id: "LAJE28", cliente: "YPF", ubicacion: "Laje", estado: "En curso", avance: 5.1, delta: 0, partes: 0, nptHs: 0, etapas: [] },
    ],
  };
}

export const resumenSubject = (fecha: string) => `Resumen diario de cargas — ${formatFecha(fecha)}`;

const TH = "padding:8px 10px;font-size:10.5px;color:#8a8a8a;text-transform:uppercase;letter-spacing:.04em;font-weight:700;";
const TD = "padding:9px 10px;border-top:1px solid #eeece4;font-size:13px;vertical-align:top;";

function barra(pct: number) {
  const w = Math.max(0, Math.min(100, pct));
  return `<div style="height:6px;background:#eeece4;border-radius:3px;margin-top:5px;overflow:hidden;">
    <div style="height:6px;width:${w}%;background:${GOLD};border-radius:3px;"></div></div>`;
}

const deltaTxt = (d: number) => d > 0
  ? `<span style="color:#3f8a3f;font-weight:700;">+${num(d)} pts</span>`
  : `<span style="color:#9a9a9a;">sin cambios</span>`;

export function buildResumenHtml(nombre: string, datos, appUrl: string) {
  const { fecha, partes, locaciones } = datos;
  const conCarga = locaciones.filter((l) => l.partes > 0);
  const sinCarga = locaciones.filter((l) => l.partes === 0 && l.estado === "En curso");
  const usuarios = new Set(partes.map((p) => p.autor || "—"));

  let body = infoCards([
    { label: "Día", value: formatFecha(fecha) },
    { label: "Partes", value: String(partes.length) },
    { label: "Locaciones", value: `${conCarga.length} de ${locaciones.length}` },
    { label: "Cargaron", value: String(partes.length ? usuarios.size : 0) },
  ]);

  if (sinCarga.length) {
    body += `<div style="margin-top:14px;padding:10px 14px;background:#fdf6e6;border-left:3px solid ${GOLD};border-radius:4px;font-size:13px;color:#6b5320;">
      <b>Sin partes cargados:</b> ${sinCarga.map((l) => esc(l.id)).join(", ")}</div>`;
  }

  // ── Quién cargó, a qué hora y dónde ──
  body += sectionTitle("Partes cargados");
  if (!partes.length) {
    body += `<p style="margin:0;font-size:13px;color:#8a8a8a;">No se cargó ningún parte este día.</p>`;
  } else {
    const filas = partes.map((p) => {
      const det = [
        p.etapas ? `${p.etapas} etapa${p.etapas !== 1 ? "s" : ""}` : "",
        p.nptHs ? `<span style="color:#e2493b;font-weight:700;">NPT ${num(p.nptHs)} hs</span>` : "",
        p.fechaParte !== fecha ? `<span style="color:#9a9a9a;">parte del ${formatFecha(p.fechaParte).slice(0, 5)}</span>` : "",
      ].filter(Boolean).join(" · ") || `<span style="color:#9a9a9a;">sin avance</span>`;
      return `<tr>
        <td style="${TD}font-weight:700;color:${DARK};white-space:nowrap;">${esc(p.hora)}</td>
        <td style="${TD}font-weight:700;color:#b8852a;white-space:nowrap;">${esc(p.proyecto)}</td>
        <td style="${TD}color:${p.autor ? DARK : "#9a9a9a"};${p.autor ? "" : "font-style:italic;"}">${esc(p.autor || "No registrado")}</td>
        <td style="${TD}font-size:12px;color:#555;">${det}</td>
      </tr>`;
    }).join("");
    body += `<table style="width:100%;border-collapse:collapse;border:1px solid #e8e6de;">
      <tr style="background:#faf9f4;">
        <th style="${TH}text-align:left;">Hora</th><th style="${TH}text-align:left;">Locación</th>
        <th style="${TH}text-align:left;">Cargó</th><th style="${TH}text-align:left;">Detalle</th>
      </tr>${filas}</table>`;
  }

  // ── Avance de todas las locaciones ──
  body += sectionTitle("Avance de obra por locación");
  body += `<table style="width:100%;border-collapse:collapse;border:1px solid #e8e6de;">
    <tr style="background:#faf9f4;">
      <th style="${TH}text-align:left;">Locación</th><th style="${TH}text-align:left;width:45%;">Avance total</th>
      <th style="${TH}text-align:right;">En el día</th>
    </tr>
    ${locaciones.map((l) => `<tr>
      <td style="${TD}"><div style="font-weight:700;color:${DARK};">${esc(l.id)}</div>
        <div style="font-size:11.5px;color:#8a8a8a;">${esc([l.ubicacion, l.cliente].filter(Boolean).join(" · "))}${l.estado !== "En curso" ? ` · ${esc(l.estado)}` : ""}</div></td>
      <td style="${TD}"><b style="color:${DARK};">${num(l.avance)}%</b>${barra(l.avance)}</td>
      <td style="${TD}text-align:right;white-space:nowrap;font-size:12.5px;">${deltaTxt(l.delta)}
        <div style="font-size:11.5px;color:#8a8a8a;margin-top:2px;">${l.partes} parte${l.partes !== 1 ? "s" : ""}</div></td>
    </tr>`).join("")}
  </table>`;

  // ── Lo cargado en cada locación ──
  for (const l of conCarga) {
    body += sectionTitle(`${l.id} · ${num(l.avance)}% de avance`);
    if (!l.etapas.length) {
      body += `<p style="margin:0;font-size:13px;color:#8a8a8a;">Sin avance de etapas${l.nptHs ? ` · NPT ${num(l.nptHs)} hs` : ""}.</p>`;
      continue;
    }
    body += `<table style="width:100%;border-collapse:collapse;border:1px solid #e8e6de;">
      <tr style="background:#faf9f4;">
        <th style="${TH}text-align:left;">Etapa</th><th style="${TH}text-align:right;">Cargado</th><th style="${TH}text-align:right;">Acumulado</th>
      </tr>
      ${l.etapas.map((e) => `<tr>
        <td style="${TD}font-weight:600;color:${DARK};">${esc(e.nombre)}</td>
        <td style="${TD}text-align:right;white-space:nowrap;font-weight:700;color:#3f8a3f;">+${num(e.cantidad)} ${esc(e.um)}</td>
        <td style="${TD}text-align:right;white-space:nowrap;font-size:12.5px;color:#555;min-width:120px;">
          ${num(e.acumulado)}${e.total > 0 ? ` / ${num(e.total)}` : ""} ${esc(e.um)}${e.pct !== null ? ` · <b>${e.pct}%</b>${barra(e.pct)}` : ""}</td>
      </tr>`).join("")}
    </table>`;
    if (l.nptHs) body += `<p style="margin:6px 0 0;font-size:12px;color:#e2493b;font-weight:600;">NPT del día: ${num(l.nptHs)} hs</p>`;
  }

  return layout({
    tag: "Resumen diario",
    nombre,
    heading: `Lo cargado el ${diaSemana(fecha)} ${formatFecha(fecha)} en las locaciones`,
    body,
    link: `${appUrl}/proyectos`,
  });
}
