import { createClient } from "@supabase/supabase-js";
import { resolverCurvas } from "./curvas.js";

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
);

// ── Fotos de partes ────────────────────────────────────────────────────────
// El bucket "partes-fotos" es privado: guardamos el path de storage en la
// columna `url` y generamos signed URLs de corta duración al leer, en vez de
// exponer URLs públicas permanentes.
const FOTO_URL_TTL = 60 * 60; // 1 hora, alcanza para revisar/exportar un parte

export async function uploadFoto(file, idParte, idProyecto) {
  const ext = file.name.split(".").pop();
  const path = `${idProyecto}/${idParte}/${Date.now()}.${ext}`;
  const { error: upErr } = await supabase.storage.from("partes-fotos").upload(path, file);
  if (upErr) throw upErr;
  const { data, error } = await supabase.from("FotosPartes")
    .insert({ ID_Parte: idParte, ID_Proyecto: idProyecto, url: path, nombre: file.name })
    .select();
  if (error) throw error;
  return data[0];
}

async function withSignedUrls(fotos) {
  if (!fotos?.length) return fotos;
  const { data, error } = await supabase.storage
    .from("partes-fotos")
    .createSignedUrls(fotos.map((f) => f.url), FOTO_URL_TTL);
  if (error) throw error;
  return fotos.map((f, i) => ({ ...f, url: data[i]?.signedUrl || null }));
}

export async function getFotosByParte(idParte) {
  const { data, error } = await supabase.from("FotosPartes")
    .select("*").eq("ID_Parte", idParte).order("orden");
  if (error) throw error;
  return withSignedUrls(data);
}

export async function getFotosByProyecto(idProyecto) {
  const { data, error } = await supabase.from("FotosPartes")
    .select("*").eq("ID_Proyecto", idProyecto).order("created_at", { ascending: false });
  if (error) throw error;
  return withSignedUrls(data);
}

export async function deleteFoto(id, url) {
  const path = decodeURIComponent(url.split("/partes-fotos/")[1]?.split("?")[0] || "");
  if (path) await supabase.storage.from("partes-fotos").remove([path]);
  const { error } = await supabase.from("FotosPartes").delete().eq("id", id);
  if (error) throw error;
}

// ── Auth ───────────────────────────────────────────────────────────────────
export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function getProfile(userId) {
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .single();
  if (error) throw error;
  return data;
}

/** { [id]: nombre } de todos los usuarios, para mostrar quién cargó cada parte. */
export async function getNombresUsuarios() {
  const { data, error } = await supabase.from("profiles").select("id, nombre");
  if (error) throw error;
  return Object.fromEntries((data || []).map((p) => [p.id, p.nombre || ""]));
}

export async function updateProfile(userId, patch) {
  const { data, error } = await supabase
    .from("profiles")
    .update(patch)
    .eq("id", userId)
    .select()
    .single();
  if (error) throw error;
  return data;
}

// ── Proyectos ──────────────────────────────────────────────────────────────
export async function getProyectos() {
  const { data, error } = await supabase.from("Proyectos").select("*");
  if (error) throw error;
  return data;
}

export async function upsertProyecto(proyecto) {
  const { data, error } = await supabase
    .from("Proyectos")
    .upsert(proyecto, { onConflict: "ID_Proyecto" })
    .select();
  if (error) throw error;
  return data[0];
}

// Elimina el proyecto y todo lo suyo (función eliminar_proyecto, solo admin) y
// después sus fotos del bucket. Si falla el borrado de fotos, el proyecto ya no
// existe igual: solo quedan archivos huérfanos.
export async function deleteProyecto(idProyecto) {
  const { data: fotos } = await supabase
    .from("FotosPartes").select("url").eq("ID_Proyecto", idProyecto);
  const { data, error } = await supabase.rpc("eliminar_proyecto", { p_id: idProyecto });
  if (error) throw error;
  const paths = (fotos || []).map((f) => f.url).filter(Boolean);
  for (let i = 0; i < paths.length; i += 100) {
    await supabase.storage.from("partes-fotos").remove(paths.slice(i, i + 100));
  }
  return { ...data, fotos: paths.length };
}

// ── Etapas ─────────────────────────────────────────────────────────────────
export async function getEtapasByProyecto(idProyecto) {
  const { data, error } = await supabase
    .from("Etapas")
    .select("*")
    .eq("ID_Proyecto", idProyecto);
  if (error) throw error;
  return data;
}

export async function upsertEtapas(etapas) {
  const { data, error } = await supabase
    .from("Etapas")
    .upsert(etapas)
    .select();
  if (error) throw error;
  return data;
}

// Los avances y sus recursos referencian la etapa por nombre: al renombrarla se
// actualizan también, para que los partes ya cargados no queden huérfanos.
export async function renombrarEtapaEnAvances(idProyecto, antes, despues) {
  const { data: avs, error } = await supabase
    .from("Avance").update({ nombre_etapa: despues })
    .eq("ID_Proyecto", idProyecto).eq("nombre_etapa", antes).select("id");
  if (error) throw error;
  const ids = (avs || []).map((a) => a.id);
  for (let i = 0; i < ids.length; i += 200) {
    const { error: e2 } = await supabase
      .from("Recursos").update({ ID_Etapa: despues })
      .in("ID_Avance", ids.slice(i, i + 200)).eq("ID_Etapa", antes);
    if (e2) throw e2;
  }
  return ids.length;
}

export async function deleteEtapa(id) {
  const { error } = await supabase.from("Etapas").delete().eq("ID", id);
  if (error) throw error;
}

// ── Insumos planificados por etapa ─────────────────────────────────────────
export async function getInsumosByEtapa(idEtapa) {
  const { data, error } = await supabase
    .from("InsumosPlanificados")
    .select("*")
    .eq("ID_Etapa", idEtapa)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data;
}

/** Insumos planificados de varias etapas a la vez (tablero). */
export async function getInsumosByEtapas(ids) {
  if (!ids?.length) return [];
  const { data, error } = await supabase
    .from("InsumosPlanificados")
    .select("*")
    .in("ID_Etapa", ids.map(String));
  if (error) throw error;
  return data || [];
}

export async function upsertInsumo(insumo) {
  const { data, error } = await supabase
    .from("InsumosPlanificados")
    .upsert(insumo)
    .select();
  if (error) {
    // Base sin la columna `tipo` (falta la migración 20261203120000_insumos_tipo)
    if (/tipo/.test(error.message || "") && /column|schema cache/i.test(error.message || "")) {
      throw new Error("Falta actualizar la base de datos para guardar el tipo (material, personal o máquina). Avisale a un administrador.");
    }
    throw error;
  }
  return data[0];
}

export async function deleteInsumo(id) {
  const { error } = await supabase.from("InsumosPlanificados").delete().eq("id", id);
  if (error) throw error;
}

// ── Avance (partes) ────────────────────────────────────────────────────────
export async function getAvanceByProyecto(idProyecto) {
  const { data, error } = await supabase
    .from("Avance")
    .select("*, Recursos(*)")
    .eq("ID_Proyecto", idProyecto)
    .order("fecha_avance", { ascending: false });
  if (error) throw error;
  return data;
}

export async function insertAvance(avance) {
  const { data, error } = await supabase
    .from("Avance")
    .insert(avance)
    .select();
  if (error) throw error;
  return data[0];
}

export async function updateEstadoRevision(idAvance, estado) {
  const { error } = await supabase
    .from("Avance")
    .update({ estado_revision: estado })
    .eq("id", idAvance);
  if (error) throw error;
}

export async function updateAvance(id, patch) {
  const { data, error } = await supabase
    .from("Avance")
    .update(patch)
    .eq("id", id)
    .select();
  if (error) throw error;
  return data[0];
}

export async function deleteAvance(id) {
  const { error } = await supabase.from("Avance").delete().eq("id", id);
  if (error) throw error;
}

export async function deleteRecursosByAvance(idAvance) {
  const { error } = await supabase.from("Recursos").delete().eq("ID_Avance", idAvance);
  if (error) throw error;
}

// ── Recursos ───────────────────────────────────────────────────────────────
export async function insertRecursos(recursos) {
  if (!recursos?.length) return [];
  const { data, error } = await supabase
    .from("Recursos")
    .insert(recursos)
    .select();
  if (error) throw error;
  return data;
}

export async function getRecursosByAvance(idAvance) {
  const { data, error } = await supabase
    .from("Recursos")
    .select("*")
    .eq("ID_Avance", idAvance);
  if (error) throw error;
  return data;
}

// ── Fases ──────────────────────────────────────────────────────────────────
export async function getFases() {
  const { data, error } = await supabase.from("Fases").select("*").order("nombre");
  if (error) throw error;
  return data;
}

export async function insertFase(nombre) {
  const { data, error } = await supabase.from("Fases").insert({ nombre }).select();
  if (error) throw error;
  return data[0];
}

// ── Curvas planificadas ────────────────────────────────────────────────────
// Las curvas en modo "item" vuelven con PuntosCurva ya calculados a partir
// de PuntosCurvaItem y las etapas (total + incidencia) del proyecto.
export async function getCurvasByProyecto(idProyecto) {
  const [curvas, etapas] = await Promise.all([
    supabase
      .from("CurvasPlan")
      .select("*, PuntosCurva(*), PuntosCurvaItem(*)")
      .eq("ID_Proyecto", idProyecto)
      .order("created_at"),
    getEtapasByProyecto(idProyecto),
  ]);
  if (curvas.error) throw curvas.error;
  return resolverCurvas(curvas.data, etapas);
}

export async function insertCurva(idProyecto, nombre, modo = "porcentaje") {
  const { data, error } = await supabase
    .from("CurvasPlan")
    .insert({ ID_Proyecto: idProyecto, nombre, modo })
    .select();
  if (error) throw error;
  return data[0];
}

export async function updateCurva(id, nombre) {
  const { error } = await supabase.from("CurvasPlan").update({ nombre }).eq("id", id);
  if (error) throw error;
}

export async function deleteCurva(id) {
  const { error } = await supabase.from("CurvasPlan").delete().eq("id", id);
  if (error) throw error;
}

export async function insertPunto(idCurva, fecha, avance) {
  const { data, error } = await supabase
    .from("PuntosCurva")
    .insert({ ID_Curva: idCurva, fecha, avance })
    .select();
  if (error) throw error;
  return data[0];
}

export async function updatePunto(id, fecha, avance) {
  const { data, error } = await supabase
    .from("PuntosCurva")
    .update({ fecha, avance })
    .eq("id", id)
    .select();
  if (error) throw error;
  return data[0];
}

export async function deletePunto(id) {
  const { error } = await supabase.from("PuntosCurva").delete().eq("id", id);
  if (error) throw error;
}

// Puntos por ítem: cantidad acumulada planificada de una etapa a una fecha.
export async function insertPuntoItem(idCurva, idEtapa, fecha, cantidad) {
  const { data, error } = await supabase
    .from("PuntosCurvaItem")
    .insert({ ID_Curva: idCurva, ID_Etapa: idEtapa, fecha, cantidad })
    .select();
  if (error) throw error;
  return data[0];
}

export async function updatePuntoItem(id, fecha, cantidad) {
  const { data, error } = await supabase
    .from("PuntosCurvaItem")
    .update({ fecha, cantidad })
    .eq("id", id)
    .select();
  if (error) throw error;
  return data[0];
}

export async function deletePuntoItem(id) {
  const { error } = await supabase.from("PuntosCurvaItem").delete().eq("id", id);
  if (error) throw error;
}

// ── Notificaciones ─────────────────────────────────────────────────────────
export async function getNotificaciones(userId) {
  const { data, error } = await supabase
    .from("Notificaciones")
    .select("*")
    .eq("destinatario_id", userId)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw error;
  return data;
}

export async function marcarNotificacionLeida(id) {
  const { error } = await supabase.from("Notificaciones").update({ leida: true }).eq("id", id);
  if (error) throw error;
}

export async function marcarTodasNotificacionesLeidas(userId) {
  const { error } = await supabase
    .from("Notificaciones")
    .update({ leida: true })
    .eq("destinatario_id", userId)
    .eq("leida", false);
  if (error) throw error;
}

// ── Correo de partes (Edge Function send-notification-email) ───────────────
async function notifFn(payload, reintento = true) {
  const { data, error } = await supabase.functions.invoke("send-notification-email", { body: payload });
  // Token vencido o invalidado: se renueva la sesión y se reintenta una vez
  if (error && reintento && error.context?.status === 401) {
    const { error: refErr } = await supabase.auth.refreshSession();
    if (!refErr) return notifFn(payload, false);
  }
  if (error) {
    let msg = error.message;
    try { const b = await error.context?.json?.(); if (b?.error) msg = b.error; } catch {}
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

// Se llama cuando el parte terminó de guardarse (etapas + fotos).
export const enviarCorreoParte = (parteId) => notifFn({ action: "send_parte", parte_id: parteId });
// Solo admins: HTML exacto del correo. Sin parteId devuelve un ejemplo.
export const previewCorreoParte = (parteId) => notifFn({ action: "preview_parte", parte_id: parteId || null });
export const listaPartesCorreo = () => notifFn({ action: "lista_partes" }).then((d) => ({ partes: d.partes || [], envio: d.envio || null }));
// Solo admins: vuelve a mandar el correo de un parte aunque ya se haya enviado.
export const reenviarCorreoParte = (parteId) => notifFn({ action: "send_parte", parte_id: parteId, force: true });

// ── Resumen diario por correo (solo admins) ────────────────────────────────
// HTML del resumen de una fecha (por defecto ayer); con ejemplo, datos de muestra.
export const previewResumenDiario = (fecha, ejemplo = false) => notifFn({ action: "preview_resumen", fecha: fecha || null, ejemplo });
// Manda ya el resumen de una fecha a los destinatarios configurados.
export const enviarResumenDiario = (fecha) => notifFn({ action: "send_resumen", fecha });

export async function getResumenDiarioConfig() {
  const { data, error } = await supabase.from("ResumenDiarioConfig").select("activo, hora, updated_at").eq("id", 1).maybeSingle();
  if (error) throw error;
  return data;
}

export async function updateResumenDiarioConfig(patch) {
  const { data, error } = await supabase.from("ResumenDiarioConfig")
    .update({ ...patch, updated_at: new Date().toISOString() }).eq("id", 1)
    .select("activo, hora, updated_at").single();
  if (error) throw error;
  return data;
}

export async function getResumenDiarioEnvios(limit = 15) {
  const { data, error } = await supabase.from("ResumenDiarioEnvios")
    .select("id, fecha, origen, enviado_at, enviado_por, enviados, fallidos, detalle")
    .order("enviado_at", { ascending: false }).limit(limit);
  if (error) throw error;
  return data || [];
}

// ── Gestión de usuarios (admin) ────────────────────────────────────────────
// Alta y cambio de contraseña pasan por la Edge Function admin-users (necesitan
// la service role key). El rol se cambia directo: la base lo permite a admins.
async function adminUsers(payload) {
  const { data, error } = await supabase.functions.invoke("admin-users", { body: payload });
  if (error) {
    let msg = error.message;
    try { const b = await error.context?.json?.(); if (b?.error) msg = b.error; } catch {}
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function crearUsuario({ email, password, nombre, rol }) {
  const { user } = await adminUsers({ action: "create", email, password, nombre, rol });
  return user;
}

export async function cambiarPasswordUsuario(userId, password) {
  await adminUsers({ action: "set_password", user_id: userId, password });
}

export async function cambiarRolUsuario(userId, rol) {
  return updateProfile(userId, { rol });
}

/** Solo admins (lo exige la base): gerente o supervisor que se puede elegir para aprobar obiras. */
export async function cambiarApruebaObiras(userId, aprueba) {
  return updateProfile(userId, { aprueba_obiras: !!aprueba });
}

// ── Configuración de destinatarios de notificaciones (admin) ───────────────
export async function getUsuariosNotificables() {
  const { data, error } = await supabase.rpc("get_usuarios_notificables");
  if (error) throw error;
  return data;
}

export async function getNotificacionesConfig() {
  const { data, error } = await supabase.from("NotificacionesConfig").select("tipo, destinatario_id");
  if (error) throw error;
  return data;
}

export async function addNotificacionConfig(tipo, destinatarioId) {
  const { error } = await supabase.from("NotificacionesConfig").insert({ tipo, destinatario_id: destinatarioId });
  if (error) throw error;
}

export async function removeNotificacionConfig(tipo, destinatarioId) {
  const { error } = await supabase
    .from("NotificacionesConfig")
    .delete()
    .eq("tipo", tipo)
    .eq("destinatario_id", destinatarioId);
  if (error) throw error;
}

// ── Clasificación de motivos de NPT (gestionable / no gestionable) ─────────
export async function getMotivosNPT() {
  const { data, error } = await supabase.from("MotivosNPT").select("nombre, clasificacion");
  if (error) throw error;
  return data;
}

export async function setMotivoNPT(nombre, clasificacion) {
  const { error } = await supabase
    .from("MotivosNPT")
    .upsert({ nombre, clasificacion }, { onConflict: "nombre" });
  if (error) throw error;
}

// ── Personal ───────────────────────────────────────────────────────────────
export async function getPersonal({ soloActivos = false } = {}) {
  const { data, error } = await supabase
    .from("ListadoPersonal")
    .select("*")
    .order("apellido");
  if (error) throw error;
  // `activo` lo maneja la sincronización (sync-maestros); sin la columna, todo cuenta como activo
  return soloActivos ? (data || []).filter((r) => r.activo !== false) : data;
}

export async function upsertPersonal(persona) {
  const { data, error } = await supabase
    .from("ListadoPersonal")
    .upsert(persona)
    .select();
  if (error) throw error;
  return data[0];
}

export async function deletePersonal(id) {
  const { error } = await supabase.from("ListadoPersonal").delete().eq("id", id);
  if (error) throw error;
}

// ── Vehículos ──────────────────────────────────────────────────────────────
export async function getVehiculos({ soloActivos = false } = {}) {
  const { data, error } = await supabase
    .from("ListadoVehiculos")
    .select("*")
    .order("interno");
  if (error) throw error;
  // `activo` lo maneja la sincronización (sync-maestros); sin la columna, todo cuenta como activo
  return soloActivos ? (data || []).filter((r) => r.activo !== false) : data;
}

export async function upsertVehiculo(vehiculo) {
  const { data, error } = await supabase
    .from("ListadoVehiculos")
    .upsert(vehiculo)
    .select();
  if (error) throw error;
  return data[0];
}

export async function deleteVehiculo(id) {
  const { error } = await supabase.from("ListadoVehiculos").delete().eq("id", id);
  if (error) throw error;
}

// ── Obiras (Gestión industrial › TPS) ──────────────────────────────────────
// Ver supabase/migrations/20261113134146_obiras.sql y las siguientes de obiras
// (ishikawa, fechas de repetición, aprobación, correos).

/**
 * Todas las obiras con sus repeticiones, acciones, aprobador e historial de aprobación.
 * Cada contramedida trae su evidencia y su historial (aceptación, reasignación, reprogramación).
 */
export async function getObiras() {
  const { data, error } = await supabase
    .from("Obiras")
    .select(`*, repeticiones:ObirasRepeticiones(*),
      acciones:ObirasAcciones(*,
        evidencias:ObirasArchivos(id, path, nombre, tamano, tipo, created_at, usuario:profiles(nombre)),
        historial:ObirasAccionesHistorial(id, evento, motivo, fecha_anterior, fecha_nueva, created_at,
          usuario:profiles!ObirasAccionesHistorial_usuario_id_fkey(nombre),
          responsable:profiles!ObirasAccionesHistorial_responsable_id_fkey(nombre))),
      aprobador:profiles!Obiras_aprobador_id_fkey(nombre),
      aprobaciones:ObirasAprobaciones(id, evento, motivo, created_at, usuario:profiles(nombre))`)
    .order("id", { ascending: true });
  if (error) throw error;
  return data;
}

/**
 * Crea (obira.id vacío) o actualiza una obira con sus listas, en una sola transacción. Devuelve el id.
 * La base aplica el flujo de aprobación: una obira nueva queda "En aprobación" y, hasta que se
 * aprueba, no acepta análisis, causa raíz ni acciones. obira.reenviar = true reenvía una rechazada.
 */
export async function guardarObira(obira, repeticiones, acciones) {
  const { data, error } = await supabase.rpc("guardar_obira", {
    p_obira: obira,
    p_repeticiones: repeticiones,
    p_acciones: acciones,
  });
  if (error) throw error;
  return data;
}

/** Solo el responsable de aprobación de la obira (lo exige la base). Rechazar requiere motivo. */
export async function resolverAprobacionObira(id, aprobar, motivo = null) {
  const { data, error } = await supabase.rpc("resolver_aprobacion_obira", { p_id: id, p_aprobar: aprobar, p_motivo: motivo });
  if (error) throw error;
  return data;
}

/**
 * Solo la persona asignada, mientras la contramedida está Pendiente (lo exige la base).
 * Rechazar requiere motivo; el rechazo le llega por correo al responsable del ítem.
 */
export async function responderContramedida(accionId, aceptar, motivo = null) {
  const { data, error } = await supabase.rpc("responder_contramedida", { p_accion_id: accionId, p_aceptar: aceptar, p_motivo: motivo });
  if (error) throw error;
  return data;
}

/** Solo la persona asignada, con la contramedida ya aceptada (lo exige la base). Devuelve el status. */
export async function cambiarStatusContramedida(accionId, status) {
  const { data, error } = await supabase.rpc("cambiar_status_contramedida", { p_accion_id: accionId, p_status: status });
  if (error) throw error;
  return data;
}

// Evidencia de las contramedidas: bucket privado "obiras-archivos", path {obira}/{contramedida}/{archivo}.
// Adjuntan y borran la persona asignada, el responsable del ítem y los admins (lo exige la base).
const BUCKET_OBIRAS = "obiras-archivos";
const EVIDENCIA_URL_TTL = 60 * 60;

// Las claves del bucket no admiten cualquier carácter: el nombre real queda en la tabla.
const nombreArchivoSeguro = (nombre) => String(nombre || "archivo")
  .normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(-80) || "archivo";

/** Sube un archivo y lo registra como evidencia de la contramedida. Devuelve la evidencia. */
export async function subirEvidencia(obiraId, accionId, file) {
  const path = `${obiraId}/${accionId}/${Date.now()}-${nombreArchivoSeguro(file.name)}`;
  const { error: upErr } = await supabase.storage.from(BUCKET_OBIRAS)
    .upload(path, file, { contentType: file.type || undefined });
  if (upErr) throw upErr;
  const { data: id, error } = await supabase.rpc("agregar_evidencia_contramedida", {
    p_accion_id: accionId, p_path: path, p_nombre: file.name, p_tamano: file.size, p_tipo: file.type || null,
  });
  if (error) {
    await supabase.storage.from(BUCKET_OBIRAS).remove([path]).catch(() => {});
    throw error;
  }
  return { id, path, nombre: file.name, tamano: file.size, tipo: file.type || null, created_at: new Date().toISOString() };
}

/** Quita la evidencia y borra el archivo del bucket. */
export async function eliminarEvidencia(id) {
  const { data: path, error } = await supabase.rpc("eliminar_evidencia_contramedida", { p_id: id });
  if (error) throw error;
  if (path) {
    const { error: e } = await supabase.storage.from(BUCKET_OBIRAS).remove([path]);
    if (e) console.warn("No se pudo borrar el archivo de la evidencia", path, e.message);
  }
}

/** Links temporales (1 hora) para ver o descargar la evidencia: { path: url }. */
export async function urlsEvidencias(paths) {
  if (!paths.length) return {};
  const { data, error } = await supabase.storage.from(BUCKET_OBIRAS).createSignedUrls(paths, EVIDENCIA_URL_TTL);
  if (error) throw error;
  return Object.fromEntries((data || []).filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
}

/** Borra archivos que ya no son evidencia registrada (por ejemplo, de una obira eliminada). */
export async function borrarArchivosObira(paths) {
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await supabase.storage.from(BUCKET_OBIRAS).remove(paths.slice(i, i + 100));
    if (error) console.warn("No se pudieron borrar archivos de la obira", error.message);
  }
}

/**
 * Manda por correo lo pendiente de avisar de la obira: pedido de aprobación (al aprobador y a la
 * lista "obira_aprobacion" de Configuración), aprobador asignado a una obira que ya existía
 * (al nuevo aprobador), aprobación o rechazo (al responsable del ítem), contramedidas
 * definitivas asignadas o con fecha nueva (a su responsable) y contramedidas rechazadas
 * (al responsable del ítem). Lo ya avisado no se repite;
 * si un correo no sale, queda pendiente para el próximo guardado.
 * Devuelve { ok, enviados, avisados: [nombre], fallidos: [{ email, error }], sinCorreo: [nombre] }.
 */
export const notificarObira = (id) => notifFn({ action: "notificar_obira", obira_id: id });

/** Usuarios de la app (responsables de obiras). aprueba_obiras: se pueden elegir como aprobadores. */
export async function getUsuariosApp() {
  const { data, error } = await supabase.from("profiles").select("id, nombre, aprueba_obiras").order("nombre");
  if (error) throw error;
  return data;
}

/** Solo admins (lo exige RLS). Borra la obira y sus listas (cascade). */
export async function deleteObira(id) {
  const { data, error } = await supabase.from("Obiras").delete().eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("No tenés permiso para eliminar obiras");
}

export async function getUbicacionesObiras() {
  const { data, error } = await supabase.from("ObirasUbicaciones").select("*").order("nombre");
  if (error) throw error;
  return data;
}

export async function addUbicacionObira(nombre) {
  const { data, error } = await supabase.from("ObirasUbicaciones").insert({ nombre }).select().single();
  if (error) throw error;
  return data;
}

export async function deleteUbicacionObira(id) {
  const { error } = await supabase.from("ObirasUbicaciones").delete().eq("id", id);
  if (error) throw error;
}

/** Nombres para sugerir como responsable: usuarios de la app + listado de personal. */
export async function getResponsablesSugeridos() {
  const [perfiles, personal] = await Promise.all([
    supabase.from("profiles").select("nombre"),
    supabase.from("ListadoPersonal").select("nombre, apellido"),
  ]);
  const nombres = new Set();
  perfiles.data?.forEach((p) => p.nombre?.trim() && nombres.add(p.nombre.trim()));
  personal.data?.forEach((p) => {
    const n = [p.nombre, p.apellido].filter(Boolean).join(" ").trim();
    if (n) nombres.add(n);
  });
  return [...nombres];
}

/* ============================================================
   Gestión industrial › Toyota Well › cronograma (Locaciones / Obras Públicas)
   ============================================================ */
// Ver supabase/migrations/20261113163214_toyota_well_cronograma.sql.

/** Tareas del cronograma de un sector, con su historial de avances. */
export async function getCronogramaToyotaWell(sector) {
  const { data, error } = await supabase
    .from("ToyotaWellTareas")
    .select("*, avances:ToyotaWellAvances(id, fecha, avance, inicio_real, fin_real, justificacion, origen, created_at, autor:profiles(nombre))")
    .eq("sector", sector)
    .order("orden", { ascending: true });
  if (error) throw error;
  return data;
}

/**
 * Registra el avance de una tarea (y lo deja en el historial). La base exige
 * justificación si la tarea está atrasada respecto de la línea base.
 */
export async function registrarAvanceToyotaWell(tareaId, { avance, inicio_real, fin_real, fecha, justificacion }) {
  const { data, error } = await supabase.rpc("registrar_avance_toyota_well", {
    p_tarea_id: tareaId,
    p_avance: avance,
    p_inicio_real: inicio_real || null,
    p_fin_real: fin_real || null,
    p_fecha: fecha || null,
    p_justificacion: justificacion || null,
  });
  if (error) throw error;
  return data;
}

/** Notas (cualquier usuario) o línea base: inicio/fin/nombre (solo admins, lo controla la base). */
export async function updateTareaToyotaWell(id, patch) {
  const { data, error } = await supabase.from("ToyotaWellTareas").update(patch).eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("No se pudo actualizar la tarea");
}
