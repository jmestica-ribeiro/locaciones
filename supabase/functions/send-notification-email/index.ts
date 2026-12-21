import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.107.0";
import { GOLD, DARK, esc, formatFecha, num, layout, infoCards, sectionTitle } from "./plantillas.ts";
import { notificarObira } from "./obiras.ts";
import { datosResumen, datosResumenEjemplo, buildResumenHtml, resumenSubject, ahoraAR, ayerAR } from "./resumen.ts";

// Dos formas de invocar esta función:
//
//  1) Webhook desde la base (header x-webhook-secret):
//     - el trigger fn_notificar_parte() avisa de tiempo no productivo (NPT);
//     - pg_cron manda { action: "resumen_diario_cron" } cada hora en punto: si es la
//       hora configurada (ResumenDiarioConfig, hora de Argentina) envía el resumen
//       del día anterior, una sola vez por día.
//
//  2) Desde la app, con el JWT del usuario (header Authorization):
//     - action "send_parte":   la app lo llama cuando terminó de guardar un parte
//                              (todas las etapas + fotos). Manda el correo
//                              "Nuevo parte cargado" con el resumen de etapas y fotos.
//                              Se envía una sola vez por parte (PartesEmailEnviados); si el
//                              envío falla, la marca se borra para poder reintentar.
//                              Con force: true (solo admins) se reenvía aunque ya se haya mandado.
//     - action "preview_parte": solo admins. Devuelve el HTML exacto del correo
//                              para la vista previa (parte real o de ejemplo).
//     - action "lista_partes":  solo admins. Últimos partes para elegir en la vista previa.
//     - action "notificar_obira": la app lo llama después de guardar, aprobar o
//                              rechazar una obira. Manda los avisos pendientes de
//                              esa obira (ver obiras.ts).
//     - action "preview_resumen": solo admins. HTML del resumen diario de una fecha
//                              (por defecto ayer); con ejemplo: true, datos de muestra.
//     - action "send_resumen":  solo admins. Manda ya el resumen de una fecha.

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const WEBHOOK_SECRET = Deno.env.get("WEBHOOK_SECRET");
const FROM_EMAIL = Deno.env.get("NOTIF_FROM_EMAIL") || "onboarding@resend.dev";
const FROM_NAME = Deno.env.get("NOTIF_FROM_NAME") || "RIBEIRO - LOCACIONES";
// Dirección de la app para los links de los correos (partes, NPT y obiras). Antes se leía
// NOTIF_APP_URL, que llevaba a otra app (obras.ribeiro.ar): ya no se usa.
const APP_URL = Deno.env.get("NOTIF_LOCACIONES_URL") || "https://locaciones.vercel.app";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// Las fotos del bucket privado van al correo como links firmados.
const FOTO_TTL = 60 * 60 * 24 * 30; // 30 días
const MAX_FOTOS = 9;

// Estado de la configuración de envío (sin valores secretos)
function estadoEnvio() {
  const avisos: string[] = [];
  if (!RESEND_API_KEY) avisos.push("Falta el secreto RESEND_API_KEY: no se envía ningún correo.");
  if (/@resend\.dev$/i.test(FROM_EMAIL)) {
    avisos.push(`El remitente es ${FROM_EMAIL}, la dirección de prueba de Resend: solo entrega al dueño de la cuenta de Resend. ` +
      "Configurá NOTIF_FROM_EMAIL con una dirección de un dominio verificado en Resend.");
  }
  return { remitente: `${FROM_NAME} <${FROM_EMAIL}>`, listo: avisos.length === 0, avisos };
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// ── Correo NPT (webhook de la base) ─────────────────────────────────────────
function buildNptHtml({ nombre, proyecto, etapa, npt_horas, npt_motivo }) {
  return layout({
    tag: "Tiempo no productivo",
    nombre,
    heading: `Se registró tiempo no productivo en ${proyecto}`,
    body: infoCards([
      { label: "Etapa", value: etapa || "-" },
      { label: "NPT (hs)", value: `${npt_horas}${npt_motivo ? " · " + npt_motivo : ""}` },
    ]),
    link: `${APP_URL}/proyectos/${encodeURIComponent(proyecto)}`,
  });
}

// ── Correo "Nuevo parte cargado" con resumen de etapas y fotos ──────────────
// datos: { proyecto, fecha, etapas: [{ nombre, fase, avance, um, acumulado, total }],
//          npt: [{ etapa, horas, motivo, detalle }], observaciones, fotos: [{ url, nombre }], fotosTotal }
export function buildParteHtml(nombre, datos) {
  const { proyecto, fecha, etapas, npt, observaciones, fotos, fotosTotal } = datos;
  const totalNpt = npt.reduce((s, n) => s + (Number(n.horas) || 0), 0);

  let body = infoCards([
    { label: "Proyecto", value: proyecto },
    { label: "Fecha", value: formatFecha(fecha) },
    { label: "Etapas", value: String(etapas.length) },
    { label: "Fotos", value: String(fotosTotal) },
  ]);

  // Resumen de etapas
  body += sectionTitle("Resumen de etapas");
  if (!etapas.length) {
    body += `<p style="margin:0;font-size:13px;color:#8a8a8a;">El parte no registra avance de etapas.</p>`;
  } else {
    const rows = etapas.map((e) => {
      const pct = e.total > 0 ? Math.min(Math.round((e.acumulado / e.total) * 100), 100) : null;
      const bar = pct === null ? "" : `
        <div style="height:5px;background:#eeece4;border-radius:3px;margin-top:5px;overflow:hidden;">
          <div style="height:5px;width:${pct}%;background:${GOLD};border-radius:3px;"></div>
        </div>`;
      return `
      <tr>
        <td style="padding:10px 12px;border-top:1px solid #eeece4;vertical-align:top;">
          <div style="font-size:13.5px;font-weight:600;color:${DARK};">${esc(e.nombre)}</div>
          ${e.fase ? `<div style="font-size:11.5px;color:#8a8a8a;margin-top:2px;">${esc(e.fase)}</div>` : ""}
        </td>
        <td style="padding:10px 12px;border-top:1px solid #eeece4;vertical-align:top;text-align:right;white-space:nowrap;font-size:13.5px;font-weight:700;color:#3f8a3f;">
          +${num(e.avance)} ${esc(e.um)}
        </td>
        <td style="padding:10px 12px;border-top:1px solid #eeece4;vertical-align:top;text-align:right;white-space:nowrap;font-size:12.5px;color:#555;min-width:120px;">
          ${num(e.acumulado)}${e.total > 0 ? ` / ${num(e.total)}` : ""} ${esc(e.um)}${pct !== null ? ` · <b>${pct}%</b>` : ""}
          ${bar}
        </td>
      </tr>`;
    }).join("");
    body += `
      <table style="width:100%;border-collapse:collapse;border:1px solid #e8e6de;border-radius:10px;overflow:hidden;">
        <tr style="background:#faf9f4;">
          <th style="padding:9px 12px;text-align:left;font-size:11px;color:#8a8a8a;text-transform:uppercase;letter-spacing:.04em;">Etapa</th>
          <th style="padding:9px 12px;text-align:right;font-size:11px;color:#8a8a8a;text-transform:uppercase;letter-spacing:.04em;">Este parte</th>
          <th style="padding:9px 12px;text-align:right;font-size:11px;color:#8a8a8a;text-transform:uppercase;letter-spacing:.04em;">Acumulado</th>
        </tr>
        ${rows}
      </table>`;
  }

  // NPT
  if (npt.length) {
    body += sectionTitle(`Tiempo no productivo · ${num(totalNpt)} hs`);
    body += npt.map((n) => `
      <div style="padding:10px 14px;margin-bottom:6px;background:#fdf1ef;border-left:3px solid #e2493b;border-radius:4px;font-size:13px;color:#5a2a24;">
        <b>${num(n.horas)} hs</b> · ${esc(n.etapa || "Sin ítem")}${n.motivo ? ` — ${esc(n.motivo)}` : ""}
        ${n.detalle ? `<div style="font-size:12px;color:#8a5a54;margin-top:3px;">${esc(n.detalle)}</div>` : ""}
      </div>`).join("");
  }

  // Observaciones
  if (observaciones) {
    body += sectionTitle("Observaciones");
    body += `<div style="padding:12px 14px;background:#faf9f4;border:1px solid #e8e6de;border-radius:8px;font-size:13px;color:#444;line-height:1.5;white-space:pre-wrap;">${esc(observaciones)}</div>`;
  }

  // Fotos
  if (fotos.length) {
    body += sectionTitle(`Fotos del parte · ${fotosTotal}`);
    const celdas = fotos.map((f) => `
      <td style="padding:4px;width:33.33%;vertical-align:top;">
        <a href="${f.url}" style="display:block;text-decoration:none;">
          <img src="${f.url}" alt="${esc(f.nombre || "Foto")}" width="176"
               style="display:block;width:100%;max-width:176px;height:132px;object-fit:cover;border-radius:8px;border:1px solid #e8e6de;" />
        </a>
      </td>`);
    const filas = [];
    for (let i = 0; i < celdas.length; i += 3) {
      const fila = celdas.slice(i, i + 3);
      while (fila.length < 3) fila.push(`<td style="padding:4px;width:33.33%;"></td>`);
      filas.push(`<tr>${fila.join("")}</tr>`);
    }
    body += `<table style="width:100%;border-collapse:collapse;margin:0 -4px;">${filas.join("")}</table>`;
    if (fotosTotal > fotos.length) {
      body += `<p style="margin:8px 0 0;font-size:12px;color:#8a8a8a;">Y ${fotosTotal - fotos.length} foto${fotosTotal - fotos.length !== 1 ? "s" : ""} más en la app.</p>`;
    }
    body += `<p style="margin:6px 0 0;font-size:11px;color:#aaa;">Los links de las fotos vencen a los 30 días.</p>`;
  }

  return layout({
    tag: "Parte diario",
    nombre,
    heading: `Se cargó un nuevo parte en ${proyecto}`,
    body,
    link: `${APP_URL}/proyectos/${encodeURIComponent(proyecto)}/historial`,
  });
}

const parteSubject = (proyecto, fecha) => `Nuevo parte cargado — ${proyecto} · ${formatFecha(fecha)}`;

// ── Datos del parte desde la base ───────────────────────────────────────────
async function datosParte(db, parteId) {
  const { data: avances, error } = await db.from("Avance").select("*").eq("ID_Parte", parteId);
  if (error) throw error;
  if (!avances?.length) return null;

  const proyecto = avances[0].ID_Proyecto;
  const fecha = avances[0].fecha_avance;
  const observaciones = avances.find((a) => a.observaciones_parte)?.observaciones_parte || "";

  const conEtapa = avances.filter((a) => a.nombre_etapa && Number(a.total_avance));
  const nombres = [...new Set(conEtapa.map((a) => a.nombre_etapa))];

  const [{ data: etapasDB }, { data: acumDB }, { data: fotosDB }] = await Promise.all([
    db.from("Etapas").select("nombre_etapa, fase, UM, total").eq("ID_Proyecto", proyecto),
    nombres.length
      ? db.from("Avance").select("nombre_etapa, total_avance").eq("ID_Proyecto", proyecto).in("nombre_etapa", nombres)
      : Promise.resolve({ data: [] }),
    db.from("FotosPartes").select("url, nombre, orden").eq("ID_Parte", parteId).order("orden"),
  ]);

  const etapas = nombres.map((n) => {
    const et = (etapasDB || []).find((e) => e.nombre_etapa === n);
    const delParte = conEtapa.filter((a) => a.nombre_etapa === n);
    return {
      nombre: n,
      fase: et?.fase || delParte[0]?.fase || "",
      um: et?.UM || delParte[0]?.UM || "",
      avance: delParte.reduce((s, a) => s + (Number(a.total_avance) || 0), 0),
      acumulado: (acumDB || []).filter((a) => a.nombre_etapa === n).reduce((s, a) => s + (Number(a.total_avance) || 0), 0),
      total: Number(et?.total) || 0,
    };
  });

  const npt = avances.filter((a) => Number(a.tiempo_npt) > 0).map((a) => ({
    etapa: a.nombre_etapa || "", horas: Number(a.tiempo_npt), motivo: a.motivo_npt || "", detalle: a.detalle_npt || "",
  }));

  let fotos = [];
  const fotosTotal = fotosDB?.length || 0;
  if (fotosTotal) {
    const sel = fotosDB.slice(0, MAX_FOTOS);
    const { data: firmadas } = await db.storage.from("partes-fotos").createSignedUrls(sel.map((f) => f.url), FOTO_TTL);
    fotos = sel.map((f, i) => ({ nombre: f.nombre, url: firmadas?.[i]?.signedUrl })).filter((f) => f.url);
  }

  return { proyecto, fecha, etapas, npt, observaciones, fotos, fotosTotal };
}

function datosEjemplo() {
  return {
    proyecto: "LOC-EJEMPLO",
    fecha: new Date().toISOString().slice(0, 10),
    etapas: [
      { nombre: "Construccion Terraplen B", fase: "Terraplen B", um: "m³", avance: 1250, acumulado: 18400, total: 55151 },
      { nombre: "Enripiado de camino", fase: "Terraplen A", um: "m³", avance: 120, acumulado: 540, total: 813 },
      { nombre: "Flowline", fase: "Terraplen A", um: "m²", avance: 45, acumulado: 300, total: 300 },
    ],
    npt: [{ etapa: "Construccion Terraplen B", horas: 2, motivo: "Lluvia", detalle: "Se suspendió el movimiento de suelo hasta las 10 hs" }],
    observaciones: "Ingresó la segunda motoniveladora. Se coordina ensayo de compactación para mañana.",
    fotos: [1, 2, 3, 4].map((i) => ({ nombre: `Foto ${i}`, url: `https://placehold.co/352x264/e8e6de/8a8a8a?text=Foto+${i}` })),
    fotosTotal: 4,
  };
}

async function destinatariosParte(db, tipo = "parte_cargado") {
  const { data: cfg, error } = await db.from("NotificacionesConfig").select("destinatario_id").eq("tipo", tipo);
  if (error) throw error;
  const ids = [...new Set((cfg || []).map((c) => c.destinatario_id))];
  if (!ids.length) return [];
  const { data: perfiles } = await db.from("profiles").select("id, nombre").in("id", ids);
  const usuarios = await Promise.all(ids.map((id) => db.auth.admin.getUserById(id).then((r) => r.data?.user).catch(() => null)));
  return usuarios.filter((u) => u?.email).map((u) => ({
    email: u.email,
    nombre: (perfiles || []).find((p) => p.id === u.id)?.nombre || "Administrador",
  }));
}

async function enviar(destinatarios, subject, htmlFor) {
  return Promise.all(destinatarios.map(async (d) => {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: `${FROM_NAME} <${FROM_EMAIL}>`, to: [d.email], subject, html: htmlFor(d) }),
    });
    let error = "";
    if (!res.ok) {
      try { const b = await res.json(); error = b?.message || b?.error || ""; } catch { /* sin cuerpo */ }
    }
    return { email: d.email, ok: res.ok, status: res.status, ...(error ? { error } : {}) };
  }));
}

// ── Webhook (NPT) ───────────────────────────────────────────────────────────
async function handleWebhook(req) {
  if (!RESEND_API_KEY) return new Response("RESEND_API_KEY no configurada", { status: 500 });
  const payload = await req.json();
  if (payload?.action === "resumen_diario_cron") return json(await resumenCron());
  const { proyecto, etapa, npt_horas, npt_motivo, hay_npt, destinatarios } = payload;

  // El correo de "parte cargado" ahora lo dispara la app al terminar de guardar
  // el parte (con etapas y fotos). Por compatibilidad, el webhook solo maneja NPT.
  if (!hay_npt) return new Response("Ignorado: el correo de parte lo envía la app", { status: 200 });
  if (!Array.isArray(destinatarios) || destinatarios.length === 0) return new Response("Sin destinatarios", { status: 200 });

  const results = await enviar(destinatarios, `NPT registrado — ${proyecto}`,
    (d) => buildNptHtml({ nombre: d.nombre, proyecto, etapa, npt_horas, npt_motivo }));
  const failed = results.filter((r) => !r.ok);
  if (failed.length) return new Response(JSON.stringify({ failed }), { status: 502 });
  return new Response("OK", { status: 200 });
}

// ── Resumen diario ──────────────────────────────────────────────────────────
const esFecha = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

async function enviarResumen(db, fecha, origen, enviadoPor = null) {
  const destinatarios = await destinatariosParte(db, "resumen_diario");
  // El automático se reserva antes de mandar: el índice único evita duplicados.
  const { data: fila, error: insErr } = await db.from("ResumenDiarioEnvios")
    .insert({ fecha, origen, enviado_por: enviadoPor }).select("id").single();
  if (insErr) {
    if (insErr.code === "23505") return { skipped: true, reason: "ya enviado" };
    throw insErr;
  }
  if (!destinatarios.length) {
    await db.from("ResumenDiarioEnvios").update({ detalle: "Sin destinatarios configurados" }).eq("id", fila.id);
    return { error: "No hay destinatarios configurados para el resumen diario", status: 409 };
  }
  let results;
  try {
    const datos = await datosResumen(db, fecha);
    results = await enviar(destinatarios, resumenSubject(fecha), (d) => buildResumenHtml(d.nombre, datos, APP_URL));
  } catch (e) {
    await db.from("ResumenDiarioEnvios").update({ fallidos: destinatarios.length, detalle: String(e?.message || e) }).eq("id", fila.id);
    throw e;
  }
  const failed = results.filter((r) => !r.ok);
  await db.from("ResumenDiarioEnvios").update({
    enviados: results.length - failed.length,
    fallidos: failed.length,
    detalle: failed.length ? failed.map((f) => `${f.email}: ${f.error || "HTTP " + f.status}`).join("; ") : null,
  }).eq("id", fila.id);
  if (failed.length) console.error("resumen diario: envíos rechazados", JSON.stringify(failed));
  if (failed.length === results.length) {
    return { error: `Resend rechazó el envío: ${failed[0].error || "HTTP " + failed[0].status}`, failed, status: 502 };
  }
  return { ok: true, fecha, enviados: results.length - failed.length, failed };
}

async function resumenCron() {
  const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const { data: cfg, error } = await db.from("ResumenDiarioConfig").select("activo, hora").eq("id", 1).maybeSingle();
  if (error) throw error;
  if (!cfg?.activo) return { skipped: true, reason: "desactivado" };
  const { hora } = ahoraAR();
  if (hora !== Number(cfg.hora)) return { skipped: true, reason: `son las ${hora} hs; se envía a las ${cfg.hora} hs` };
  const r = await enviarResumen(db, ayerAR(), "cron");
  const { status: _s, ...resto } = r as any;
  return resto;
}

// ── Llamadas desde la app ───────────────────────────────────────────────────
async function handleApp(req) {
  const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "No autenticado" }, 401);
  const { data: who, error: whoErr } = await db.auth.getUser(token);
  if (whoErr || !who?.user) {
    console.error("send-notification-email: token rechazado", whoErr?.message);
    return json({ error: `Sesión inválida${whoErr?.message ? ": " + whoErr.message : ""}. Cerrá sesión y volvé a entrar.` }, 401);
  }
  const { data: perfil } = await db.from("profiles").select("rol").eq("id", who.user.id).single();
  const esAdmin = perfil?.rol === "admin";

  let body;
  try { body = await req.json(); } catch { return json({ error: "Cuerpo inválido" }, 400); }
  const { action, parte_id, force } = body || {};

  if (action === "lista_partes") {
    if (!esAdmin) return json({ error: "Solo administradores" }, 403);
    const { data, error } = await db.from("Avance")
      .select("ID_Parte, ID_Proyecto, fecha_avance, created_at, nombre_etapa")
      .not("ID_Parte", "is", null)
      .order("created_at", { ascending: false })
      .limit(400);
    if (error) return json({ error: error.message }, 500);
    const map = new Map();
    for (const a of data || []) {
      if (!map.has(a.ID_Parte)) map.set(a.ID_Parte, { parte_id: a.ID_Parte, proyecto: a.ID_Proyecto, fecha: a.fecha_avance, created_at: a.created_at, etapas: 0 });
      if (a.nombre_etapa) map.get(a.ID_Parte).etapas++;
    }
    const partes = [...map.values()].slice(0, 40);
    const { data: enviados } = await db.from("PartesEmailEnviados").select("ID_Parte, enviado_at")
      .in("ID_Parte", partes.map((p) => p.parte_id));
    const env = new Map((enviados || []).map((e) => [e.ID_Parte, e.enviado_at]));
    return json({ partes: partes.map((p) => ({ ...p, enviado_at: env.get(p.parte_id) || null })), envio: estadoEnvio() });
  }

  if (action === "preview_parte") {
    if (!esAdmin) return json({ error: "Solo administradores" }, 403);
    const datos = parte_id ? await datosParte(db, parte_id) : datosEjemplo();
    if (!datos) return json({ error: "No se encontró el parte" }, 404);
    const destinatarios = await destinatariosParte(db);
    const nombre = destinatarios[0]?.nombre || "Administrador";
    return json({ subject: parteSubject(datos.proyecto, datos.fecha), html: buildParteHtml(nombre, datos), destinatarios, envio: estadoEnvio() });
  }

  if (action === "send_parte") {
    if (!parte_id) return json({ error: "Falta el parte" }, 400);
    if (!RESEND_API_KEY) return json({ error: "RESEND_API_KEY no configurada" }, 500);
    const datos = await datosParte(db, parte_id);
    if (!datos) return json({ error: "No se encontró el parte" }, 404);

    const destinatarios = await destinatariosParte(db);
    if (!destinatarios.length) return json({ error: "No hay destinatarios configurados para los correos de partes" }, 409);

    // Una sola vez por parte: se reserva antes de mandar para que dos llamadas
    // simultáneas no dupliquen el correo. Un admin puede forzar el reenvío.
    if (force && esAdmin) await db.from("PartesEmailEnviados").delete().eq("ID_Parte", parte_id);
    const { error: dupErr } = await db.from("PartesEmailEnviados").insert({ ID_Parte: parte_id });
    if (dupErr) {
      if (dupErr.code === "23505") return json({ skipped: true, reason: "ya enviado" });
      return json({ error: dupErr.message }, 500);
    }

    let results;
    try {
      results = await enviar(destinatarios, parteSubject(datos.proyecto, datos.fecha), (d) => buildParteHtml(d.nombre, datos));
    } catch (e) {
      await db.from("PartesEmailEnviados").delete().eq("ID_Parte", parte_id);
      throw e;
    }
    const failed = results.filter((r) => !r.ok);
    if (failed.length === results.length) {
      // No salió ninguno: se libera la marca para poder reintentar
      await db.from("PartesEmailEnviados").delete().eq("ID_Parte", parte_id);
      console.error("send_parte: Resend rechazó todos los envíos", JSON.stringify(failed));
      return json({ error: `Resend rechazó el envío: ${failed[0].error || "HTTP " + failed[0].status}`, failed }, 502);
    }
    if (failed.length) console.error("send_parte: envíos rechazados", JSON.stringify(failed));
    return json({ ok: true, enviados: results.length - failed.length, failed });
  }

  if (action === "preview_resumen") {
    if (!esAdmin) return json({ error: "Solo administradores" }, 403);
    const fecha = esFecha(body?.fecha) ? body.fecha : ayerAR();
    const datos = body?.ejemplo ? datosResumenEjemplo(fecha) : await datosResumen(db, fecha);
    const destinatarios = await destinatariosParte(db, "resumen_diario");
    const nombre = destinatarios[0]?.nombre || "Administrador";
    return json({ fecha, subject: resumenSubject(fecha), html: buildResumenHtml(nombre, datos, APP_URL), destinatarios, envio: estadoEnvio(), ahora: ahoraAR() });
  }

  if (action === "send_resumen") {
    if (!esAdmin) return json({ error: "Solo administradores" }, 403);
    if (!RESEND_API_KEY) return json({ error: "RESEND_API_KEY no configurada" }, 500);
    const fecha = esFecha(body?.fecha) ? body.fecha : ayerAR();
    const r = await enviarResumen(db, fecha, "manual", who.user.id);
    if (r.error) return json({ error: r.error, failed: r.failed }, r.status || 500);
    return json(r);
  }

  if (action === "notificar_obira") {
    const obiraId = Number(body?.obira_id);
    if (!Number.isInteger(obiraId) || obiraId <= 0) return json({ error: "Falta la obira" }, 400);
    // Sin la clave no se reclama nada: los avisos quedan pendientes para cuando se configure.
    if (!RESEND_API_KEY) return json({ error: "RESEND_API_KEY no configurada" }, 500);
    const r = await notificarObira({ db, obiraId, callerId: who.user.id, enviar, appUrl: APP_URL });
    if (r.fallidos.length) console.error("notificar_obira: envíos rechazados", JSON.stringify(r.fallidos));
    return json(r);
  }

  return json({ error: "Acción desconocida" }, 400);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    if (req.headers.get("x-webhook-secret")) {
      if (req.headers.get("x-webhook-secret") !== WEBHOOK_SECRET) return new Response("Unauthorized", { status: 401 });
      return await handleWebhook(req);
    }
    return await handleApp(req);
  } catch (e) {
    console.error(e);
    return json({ error: e?.message || "Error interno" }, 500);
  }
});
