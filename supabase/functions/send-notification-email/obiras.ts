// Correos de Gestión industrial › TPS › Obiras (PO-MS-0XX Carga y gestión de Obiras).
//
// La app llama a send-notification-email con action "notificar_obira" después de
// guardar, aprobar o rechazar una obira. Acá se reclama lo pendiente de avisar de
// esa obira (función obira_notificaciones_pendientes de la base) y se manda:
//   · enviada / reenviada → al responsable de aprobación, con copia a quienes estén
//     en NotificacionesConfig con tipo "obira_aprobacion".
//   · aprobada / rechazada → al responsable del ítem y a quien la envió.
//   · aprobador_asignado (un admin cambió o puso el responsable de aprobación de una obira
//     que ya existía) → al aprobador vigente. Si está En aprobación es el pedido de
//     aprobación; si no, un aviso de que figura como su responsable. Si en el mismo
//     guardado se reenvió, alcanza con el correo de reenviada.
//   · contramedida definitiva asignada o con fecha nueva → a su responsable (un correo
//     por persona con todas sus novedades), que la tiene que aceptar o rechazar. Las ya
//     implementadas no se avisan. Si se reprogramó, va el motivo.
//   · contramedida rechazada por la persona asignada → al responsable del ítem, con el
//     motivo, para que la reasigne o se la vuelva a enviar.
// Nunca se avisa a quien hizo el cambio. Si a nadie le llega un correo, la marca se
// libera para que el próximo guardado lo vuelva a intentar. Si quedaron varios
// eventos sin avisar, solo se avisa el último (los anteriores ya no corren).

import { DARK, esc, formatFecha, num, layout, infoCards, sectionTitle } from "./plantillas.ts";

const TAG = "Obiras · TPS";
const PAUSA_MS = 600; // Resend acepta pocos envíos por segundo

export const linkObira = (appUrl, id) => `${appUrl}/gestion-industrial/tps/obiras?obira=${encodeURIComponent(id)}`;

const FLUJO = ["enviada", "reenviada", "aprobada", "rechazada"];
const ASIGNACION = "aprobador_asignado";
const esEnvio = (evento) => evento === "enviada" || evento === "reenviada";
const implementada = (status) => /implementada/i.test(String(status || ""));
const unicos = (ids) => [...new Set(ids.filter(Boolean))];
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

function corto(s, n = 60) {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t;
}

export function fechaHora(ts) {
  if (!ts) return "";
  return new Date(ts).toLocaleString("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
  }).replace(",", "");
}

// ── Piezas de los correos ───────────────────────────────────────────────────

const parrafo = (html) => `<p style="margin:20px 0 0;font-size:13.5px;line-height:1.55;color:#444;">${html}</p>`;

const meta = (html) => `<p style="margin:-12px 0 18px;font-size:12.5px;color:#8a8a8a;">${html}</p>`;

function cita(texto, rojo = false) {
  const estilo = rojo
    ? "background:#fdf1ef;border-left:3px solid #e2493b;color:#5a2a24;"
    : "background:#faf9f4;border-left:3px solid #d9d6ca;color:#444;";
  return `<div style="padding:11px 14px;${estilo}border-radius:4px;font-size:13px;line-height:1.5;white-space:pre-wrap;">${esc(texto)}</div>`;
}

function resumenObira(o) {
  const unidad = String(o.unidad || "").toLowerCase();
  return `
    <div style="padding:14px 16px;margin-bottom:10px;background:#faf9f4;border:1px solid #e8e6de;border-radius:10px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:.04em;color:#8a8a8a;text-transform:uppercase;">
        Obira #${esc(o.id)}${o.etapa_constructiva ? ` · ${esc(o.etapa_constructiva)}` : ""}
      </div>
      <div style="font-size:15px;font-weight:700;line-height:1.4;color:${DARK};margin-top:4px;white-space:pre-wrap;">${esc(o.titulo)}</div>
      ${o.detalle ? `<div style="font-size:13px;line-height:1.5;color:#555;margin-top:6px;white-space:pre-wrap;">${esc(o.detalle)}</div>` : ""}
    </div>` + infoCards([
    { label: "Sector", value: o.sector || "-" },
    { label: "Ubicación", value: o.ubicacion || "-" },
    { label: "Ocurrencia", value: formatFecha(o.fecha_ocurrencia) },
    { label: "Tiempo", value: `${num(o.cantidad)} ${unidad}`.trim() },
  ]);
}

// ── Correos ─────────────────────────────────────────────────────────────────

/**
 * Obira enviada (o reenviada) a aprobación. paraAprobador: false = copia.
 * asignada: el aprobador se lo asignaron después, con la obira ya En aprobación.
 */
export function correoParaAprobar({ obira, nombre, paraAprobador, reenviada, asignada, autor, cuando, aprobador, motivoRechazo, link }) {
  const id = obira.id;
  const heading = !paraAprobador
    ? `La obira #${id} espera la aprobación de ${aprobador || "su responsable"}`
    : asignada ? `Te asignaron la obira #${id} para que la apruebes`
      : reenviada ? `Te reenviaron la obira #${id} corregida para que la apruebes` : `Tenés la obira #${id} para aprobar`;

  const accion = asignada ? "Asignada" : reenviada ? "Reenviada" : "Enviada";
  let body = autor ? meta(`${accion} por <b>${esc(autor)}</b> · ${esc(fechaHora(cuando))}`) : "";
  body += resumenObira(obira);
  if (obira.responsable) body += parrafo(`Responsable del ítem: <b>${esc(obira.responsable)}</b>`);
  if (reenviada && motivoRechazo) body += sectionTitle("Motivo del rechazo anterior") + cita(motivoRechazo, true);
  if (obira.accion_inmediata) body += sectionTitle("Acción inmediata") + cita(obira.accion_inmediata);
  body += paraAprobador
    ? parrafo("Revisá los datos generales, las repeticiones y la acción inmediata (etapas 1 a 3) y aprobala o rechazala desde la app. " +
      "Cuando la apruebes se habilitan el análisis, las acciones y las contramedidas (etapas 4 a 7).")
    : parrafo(`Te llega como copia: la aprueba o la rechaza <b>${esc(aprobador || "su responsable de aprobación")}</b>.`);

  const subject = paraAprobador
    ? `Obira #${id} ${reenviada ? "corregida, " : ""}para aprobar — ${corto(obira.titulo)}`
    : `Obira #${id} en aprobación — ${corto(obira.titulo)}`;
  return { subject, html: layout({ tag: TAG, nombre, heading, body, link }) };
}

/**
 * Le asignaron el responsable de aprobación a una obira que ya existía. En aprobación es
 * el pedido de aprobación; si está rechazada o ya aprobada, un aviso sin nada que hacer.
 */
export function correoAprobadorAsignado({ obira, nombre, autor, cuando, link }) {
  if (obira.estado === "En aprobación") {
    return correoParaAprobar({ obira, nombre, paraAprobador: true, asignada: true, autor, cuando, link });
  }
  const id = obira.id;
  let body = autor ? meta(`Asignada por <b>${esc(autor)}</b> · ${esc(fechaHora(cuando))}`) : "";
  body += resumenObira(obira);
  if (obira.responsable) body += parrafo(`Responsable del ítem: <b>${esc(obira.responsable)}</b>`);
  body += obira.estado === "Rechazada"
    ? parrafo("La obira está <b>rechazada</b>: cuando la corrijan y la reenvíen a aprobación, te llega para que la apruebes.")
    : parrafo(`La obira ya está aprobada (estado: <b>${esc(obira.estado)}</b>), así que no tenés nada para aprobar: ` +
      "figurás como su responsable de aprobación.");
  return {
    subject: `Obira #${id}: sos responsable de aprobación — ${corto(obira.titulo)}`,
    html: layout({ tag: TAG, nombre, heading: `Te asignaron como responsable de aprobación de la obira #${id}`, body, link }),
  };
}

/**
 * Obira aprobada o rechazada.
 * corrige: si quien recibe el correo no puede corregir la obira rechazada (solo quien la cargó o
 * un admin), quién la corrige: su nombre, o "" si no se sabe.
 */
export function correoResolucion({ obira, nombre, aprobada, quien, cuando, motivo, corrige = null, link }) {
  const id = obira.id;
  let body = meta(`${aprobada ? "Aprobada" : "Rechazada"}${quien ? ` por <b>${esc(quien)}</b>` : ""} · ${esc(fechaHora(cuando))}`);
  body += resumenObira(obira);
  if (!aprobada && motivo) body += sectionTitle("Motivo del rechazo") + cita(motivo, true);
  body += aprobada
    ? parrafo("Ya se pueden completar las etapas 4 a 7: el análisis Ishikawa, la causa raíz, la gestión de anormalidades y las contramedidas definitivas.")
    : corrige === null ? parrafo("Corregí lo que haga falta y reenviala a aprobación desde la app.")
      : corrige ? parrafo(`La corrige y la reenvía a aprobación <b>${esc(corrige)}</b>, que la cargó.`)
        : parrafo("La corrige y la reenvía a aprobación quien la cargó.");
  return {
    subject: `Obira #${id} ${aprobada ? "aprobada" : "rechazada"} — ${corto(obira.titulo)}`,
    html: layout({ tag: TAG, nombre, heading: `La obira #${id} fue ${aprobada ? "aprobada" : "rechazada"}`, body, link }),
  };
}

/**
 * Contramedidas definitivas a cargo de una persona.
 * acciones: [{ descripcion, fecha, status, nueva, prev_fecha }]
 *   nueva: true si se la asignaron ahora; false si solo cambió la fecha.
 */
export function correoAcciones({ obira, nombre, acciones, link }) {
  const id = obira.id;
  const n = acciones.length;
  const nuevas = acciones.filter((a) => a.nueva).length;

  const heading = n === 1
    ? (nuevas ? `Tenés una contramedida a cargo en la obira #${id}` : `Cambió la fecha de tu contramedida en la obira #${id}`)
    : nuevas === n ? `Tenés ${n} contramedidas a cargo en la obira #${id}`
      : nuevas === 0 ? `Cambiaron las fechas de ${n} contramedidas tuyas en la obira #${id}`
        : `Hay novedades en ${n} contramedidas a tu cargo en la obira #${id}`;
  const subject = n === 1
    ? (nuevas ? `Obira #${id}: nueva contramedida a tu cargo` : `Obira #${id}: cambió la fecha de tu contramedida`)
    : `Obira #${id}: ${n} contramedidas a tu cargo`;

  const th = (t, right = false) =>
    `<th style="padding:9px 12px;text-align:${right ? "right" : "left"};font-size:11px;color:#8a8a8a;text-transform:uppercase;letter-spacing:.04em;">${t}</th>`;
  const badge = (t, color, fondo) =>
    `<span style="display:inline-block;margin-top:5px;padding:2px 8px;border-radius:99px;background:${fondo};color:${color};font-size:11px;font-weight:700;">${t}</span>`;

  const filas = acciones.map((a) => {
    const fecha = a.fecha ? formatFecha(a.fecha) : "Sin fecha";
    const cambioFecha = !a.nueva
      ? `<div style="font-size:11.5px;color:#aaa;text-decoration:line-through;">${a.prev_fecha ? formatFecha(a.prev_fecha) : "Sin fecha"}</div>`
      : "";
    return `
      <tr>
        <td style="padding:10px 12px;border-top:1px solid #eeece4;vertical-align:top;">
          <div style="font-size:13.5px;line-height:1.45;color:${DARK};white-space:pre-wrap;">${esc(a.descripcion)}</div>
          ${a.nueva ? badge("Nueva", "#2f6b2f", "#e6f2e1") : badge("Nueva fecha", "#7a5a10", "#fbf1d6")}
          ${!a.nueva && a.motivo_reprogramacion
            ? `<div style="font-size:12px;line-height:1.45;color:#7a5a10;margin-top:5px;">Motivo: ${esc(a.motivo_reprogramacion)}</div>`
            : ""}
        </td>
        <td style="padding:10px 12px;border-top:1px solid #eeece4;vertical-align:top;text-align:right;white-space:nowrap;">
          ${cambioFecha}
          <div style="font-size:13.5px;font-weight:700;color:${DARK};">${esc(fecha)}</div>
        </td>
        <td style="padding:10px 12px;border-top:1px solid #eeece4;vertical-align:top;font-size:12.5px;color:#555;white-space:nowrap;">${esc(a.status || "Pendiente")}</td>
      </tr>`;
  }).join("");

  let body = resumenObira(obira);
  body += sectionTitle(n === 1 ? "Contramedida definitiva a tu cargo" : "Contramedidas definitivas a tu cargo");
  body += `
    <table style="width:100%;border-collapse:collapse;border:1px solid #e8e6de;border-radius:10px;overflow:hidden;">
      <tr style="background:#faf9f4;">${th("Contramedida")}${th("Implementación", true)}${th("Status")}</tr>
      ${filas}
    </table>`;
  if (obira.causa_raiz) body += sectionTitle("Causa raíz") + cita(obira.causa_raiz);
  if (nuevas) {
    body += parrafo("Entrá a la obira para <b>aceptar o rechazar</b> " + (nuevas === 1 ? "la contramedida" : "las contramedidas nuevas") +
      ". Si la rechazás, indicá el motivo: le llega al responsable del ítem para que la reasigne. Hasta que la aceptes, su status queda en Pendiente.");
  }
  body += parrafo(obira.responsable
    ? `Si no podés cumplir la fecha, avisale a <b>${esc(obira.responsable)}</b>, responsable del ítem.`
    : "Si no podés cumplir la fecha, avisale al responsable del ítem.");

  return { subject, html: layout({ tag: TAG, nombre, heading, body, link }) };
}

/**
 * Contramedidas rechazadas por la persona asignada (al responsable del ítem).
 * rechazos: [{ descripcion, fecha, motivo, quien, cuando }]
 */
export function correoRechazoContramedidas({ obira, nombre, rechazos, link }) {
  const id = obira.id;
  const n = rechazos.length;
  const heading = n === 1
    ? `${rechazos[0].quien || "La persona asignada"} rechazó una contramedida de la obira #${id}`
    : `Rechazaron ${n} contramedidas de la obira #${id}`;
  const subject = n === 1 ? `Obira #${id}: contramedida rechazada` : `Obira #${id}: ${n} contramedidas rechazadas`;

  let body = resumenObira(obira);
  body += sectionTitle(n === 1 ? "Contramedida rechazada" : "Contramedidas rechazadas");
  body += rechazos.map((r) => `
    <div style="margin-bottom:12px;">
      ${cita(r.descripcion || "")}
      <p style="margin:6px 0 6px;font-size:12.5px;color:#8a8a8a;">
        Rechazada${r.quien ? ` por <b>${esc(r.quien)}</b>` : ""} · ${esc(fechaHora(r.cuando))}${r.fecha ? ` · Implementación prevista: ${esc(formatFecha(r.fecha))}` : ""}
      </p>
      ${r.motivo ? cita(`Motivo: ${r.motivo}`, true) : ""}
    </div>`).join("");
  body += parrafo("Desde la app, reasignala a otra persona o acordá los cambios y volvé a enviársela (editándola sin cambiar el responsable).");
  return { subject, html: layout({ tag: TAG, nombre, heading, body, link }) };
}

// ── Envío ───────────────────────────────────────────────────────────────────

/** Nombre y correo de cada usuario: Map id → { id, nombre, email }. */
async function usuarios(db, ids) {
  const lista = unicos(ids);
  if (!lista.length) return new Map();
  const [{ data: perfiles, error }, emails] = await Promise.all([
    db.from("profiles").select("id, nombre").in("id", lista),
    Promise.all(lista.map((id) => db.auth.admin.getUserById(id).then((r) => r.data?.user?.email || null).catch(() => null))),
  ]);
  if (error) throw error;
  return new Map(lista.map((id, i) => [id, {
    id,
    nombre: (perfiles || []).find((p) => p.id === id)?.nombre?.trim() || "",
    email: emails[i],
  }]));
}

/**
 * Manda los avisos pendientes de una obira.
 * enviar(destinatarios, subject, htmlFor) es el de index.ts (Resend).
 * Devuelve { ok, enviados, avisados (nombres de quienes recibieron correo), fallidos, sinCorreo }.
 */
export async function notificarObira({ db, obiraId, callerId, enviar, appUrl, pausa = PAUSA_MS }) {
  const { data: pend, error } = await db.rpc("obira_notificaciones_pendientes", { p_obira_id: obiraId });
  if (error) throw error;
  const eventos = pend?.eventos || [];
  const acciones = pend?.acciones || [];
  const rechazos = pend?.rechazos || [];
  const vacio = { ok: true, enviados: 0, avisados: [], fallidos: [], sinCorreo: [] };
  if (!eventos.length && !acciones.length && !rechazos.length) return vacio;

  const liberarEventos = async (ids) => {
    if (!ids.length) return;
    const { error: e } = await db.from("ObirasAprobaciones").update({ notificado_at: null }).in("id", ids);
    if (e) console.error("notificar_obira: no se pudo liberar el aviso", e.message);
  };
  const liberarRechazos = async (ids) => {
    if (!ids.length) return;
    const { error: e } = await db.from("ObirasAccionesHistorial").update({ notificado_at: null }).in("id", ids);
    if (e) console.error("notificar_obira: no se pudo liberar el aviso de rechazo", e.message);
  };
  const liberarAcciones = async (lista) => {
    for (const a of lista) {
      const { error: e } = await db.from("ObirasAcciones")
        .update({ notificado_responsable_id: a.prev_responsable_id, notificado_fecha: a.prev_fecha, notificado_at: a.prev_at })
        .eq("id", a.id);
      if (e) console.error("notificar_obira: no se pudo liberar el aviso de la acción", a.id, e.message);
    }
  };

  // ── Qué hay que mandar ──
  let trabajos, gente;
  try {
    const [{ data: obira, error: e1 }, { data: historial, error: e2 }] = await Promise.all([
      db.from("Obiras")
        .select("id, titulo, detalle, sector, ubicacion, fecha_ocurrencia, etapa_constructiva, cantidad, unidad, estado, " +
          "accion_inmediata, causa_raiz, responsable, responsable_id, aprobador_id, created_by")
        .eq("id", obiraId).maybeSingle(),
      // Solo los eventos del flujo de aprobación: finalizada / reabierta no mandan correo.
      db.from("ObirasAprobaciones").select("id, evento, motivo, usuario_id, created_at")
        .eq("obira_id", obiraId).in("evento", FLUJO).order("created_at", { ascending: false }),
    ]);
    if (e1) throw e1;
    if (e2) throw e2;
    if (!obira) return vacio; // se borró: no hay nada que avisar

    const link = linkObira(appUrl, obira.id);
    const ultimo = (historial || [])[0];
    const ev = ultimo ? eventos.find((e) => e.id === ultimo.id) : null;
    const pideAprobacion = !!ev && esEnvio(ev.evento) && obira.estado === "En aprobación";
    const resuelta = !!ev && (ev.evento === "aprobada" || ev.evento === "rechazada");

    let copias = [];
    if (pideAprobacion) {
      const { data: cfg, error: e3 } = await db.from("NotificacionesConfig").select("destinatario_id").eq("tipo", "obira_aprobacion");
      if (e3) throw e3;
      copias = (cfg || []).map((c) => c.destinatario_id);
    }
    // Aprobador asignado: si se cambió varias veces sin avisar, se le avisa al vigente.
    const asignacion = pideAprobacion || !obira.aprobador_id
      ? null
      : eventos.filter((e) => e.evento === ASIGNACION).at(-1) || null;
    const anteriores = ev ? historial.slice(1) : []; // ev es el último del historial (orden descendente)
    const envio = resuelta ? anteriores.find((h) => esEnvio(h.evento)) : null;
    const rechazo = ev?.evento === "reenviada" ? anteriores.find((h) => h.evento === "rechazada") : null;

    const accionesAvisar = acciones.filter((a) => a.responsable_id && a.responsable_id !== callerId && !implementada(a.status));
    // Si quien rechazó es el mismo responsable del ítem, no hay a quién avisarle.
    const rechazosAvisar = rechazos.filter((r) => obira.responsable_id && r.usuario_id !== obira.responsable_id);

    gente = await usuarios(db, [
      obira.aprobador_id, obira.responsable_id, obira.created_by, ev?.usuario_id, envio?.usuario_id, asignacion?.usuario_id, ...copias,
      ...accionesAvisar.map((a) => a.responsable_id), ...rechazosAvisar.map((r) => r.usuario_id),
    ]);
    const nombre = (id) => gente.get(id)?.nombre || "";

    trabajos = [];
    if (pideAprobacion) {
      trabajos.push({
        tipo: ev.evento,
        destinatarios: unicos([obira.aprobador_id, ...copias]).filter((id) => id !== ev.usuario_id),
        correo: (u) => correoParaAprobar({
          obira, nombre: u.nombre || "equipo", paraAprobador: u.id === obira.aprobador_id, reenviada: ev.evento === "reenviada",
          autor: nombre(ev.usuario_id), cuando: ev.created_at, aprobador: nombre(obira.aprobador_id),
          motivoRechazo: rechazo?.motivo, link,
        }),
        liberar: () => liberarEventos([ev.id]),
      });
    } else if (resuelta) {
      trabajos.push({
        tipo: ev.evento,
        destinatarios: unicos([obira.responsable_id, envio?.usuario_id]).filter((id) => id !== ev.usuario_id),
        // Una rechazada la corrigen quien la cargó o un admin (quien la envió lo es).
        correo: (u) => correoResolucion({
          obira, nombre: u.nombre || "equipo", aprobada: ev.evento === "aprobada",
          quien: nombre(ev.usuario_id), cuando: ev.created_at, motivo: ev.motivo, link,
          corrige: u.id === obira.created_by || u.id === envio?.usuario_id ? null : nombre(obira.created_by),
        }),
        liberar: () => liberarEventos([ev.id]),
      });
    }

    if (asignacion) {
      trabajos.push({
        tipo: ASIGNACION,
        destinatarios: [obira.aprobador_id].filter((id) => id !== asignacion.usuario_id),
        correo: (u) => correoAprobadorAsignado({
          obira, nombre: u.nombre || "equipo", autor: nombre(asignacion.usuario_id), cuando: asignacion.created_at, link,
        }),
        liberar: () => liberarEventos([asignacion.id]),
      });
    }

    if (rechazosAvisar.length) {
      trabajos.push({
        tipo: "rechazo",
        destinatarios: [obira.responsable_id].filter((id) => id !== callerId),
        correo: (u) => correoRechazoContramedidas({
          obira, nombre: u.nombre || "equipo", link,
          rechazos: rechazosAvisar.map((r) => ({
            descripcion: r.descripcion, fecha: r.fecha, motivo: r.motivo, quien: nombre(r.usuario_id), cuando: r.created_at,
          })),
        }),
        liberar: () => liberarRechazos(rechazosAvisar.map((r) => r.id)),
      });
    }

    const porResponsable = new Map();
    for (const a of accionesAvisar) {
      if (!porResponsable.has(a.responsable_id)) porResponsable.set(a.responsable_id, []);
      porResponsable.get(a.responsable_id).push(a);
    }
    for (const [rid, lista] of porResponsable) {
      trabajos.push({
        tipo: "accion",
        destinatarios: [rid],
        correo: (u) => correoAcciones({
          obira, nombre: u.nombre || "equipo", link,
          acciones: lista.map((a) => ({ ...a, nueva: a.prev_responsable_id !== a.responsable_id })),
        }),
        liberar: () => liberarAcciones(lista),
      });
    }
  } catch (e) {
    await liberarEventos(eventos.map((x) => x.id));
    await liberarAcciones(acciones);
    await liberarRechazos(rechazos.map((x) => x.id));
    throw e;
  }

  // ── Envío: uno por vez, para no pasar el límite de Resend ──
  let enviados = 0, primero = true;
  const fallidos = [], sinCorreo = [], avisados = [];
  for (const t of trabajos) {
    const dest = t.destinatarios.map((id) => gente.get(id)).filter(Boolean);
    sinCorreo.push(...dest.filter((u) => !u.email).map((u) => u.nombre || u.id));
    let ok = 0;
    for (const u of dest.filter((x) => x.email)) {
      if (!primero) await esperar(pausa);
      primero = false;
      const c = t.correo(u);
      let r;
      try {
        [r] = await enviar([u], c.subject, () => c.html);
        if (r.status === 429) { await esperar(pausa * 2); [r] = await enviar([u], c.subject, () => c.html); }
      } catch (e) {
        r = { email: u.email, ok: false, error: String(e?.message || e) };
      }
      if (r.ok) { ok++; avisados.push(u.nombre || u.email); }
      else fallidos.push({ ...r, aviso: t.tipo });
    }
    enviados += ok;
    if (!ok && dest.some((u) => u.email)) await t.liberar();
  }
  return { ok: fallidos.length === 0, enviados, avisados: unicos(avisados), fallidos, sinCorreo: unicos(sinCorreo) };
}
