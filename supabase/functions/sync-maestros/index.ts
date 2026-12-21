// Sincroniza ListadoPersonal (desde `empleados`) y ListadoVehiculos (desde `dw_equipos_por_cc`), cada una desde su propio proyecto
// de Supabase (personal y flota viven en sistemas distintos).
//
// Corre una vez por día (pg_cron, ver supabase/sync_maestros_cron.sql) y también se
// puede llamar a mano. Para cada tabla:
//   1. Lee todo el origen (paginado).
//   2. Busca cada registro acá por origen_id; si no lo encuentra, intenta enlazarlo con
//      uno cargado a mano por su clave natural (legajo / interno / dominio), así la
//      primera corrida no duplica lo que ya existe.
//   3. Actualiza lo que cambió, inserta lo nuevo y marca activo = false lo que ya no
//      está en el origen (no se borra: lo referencian partes viejos).
//
// Secretos (supabase secrets set ...):
//   ORIGEN_PERSONAL_URL / ORIGEN_PERSONAL_KEY     proyecto de origen del personal
//   ORIGEN_VEHICULOS_URL / ORIGEN_VEHICULOS_KEY   proyecto de origen de la flota
//     (la key: service role o una con permiso de lectura sobre esa tabla)
//   SYNC_SECRET   clave que tiene que mandar quien llama en el header x-sync-secret
//
// Si una tabla falla (o le faltan sus secretos), la otra se sincroniza igual.
//
// Body opcional: { "dryRun": true } calcula los cambios sin escribir nada.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.107.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SYNC_SECRET = Deno.env.get("SYNC_SECRET") || "";

type Fila = Record<string, unknown>;

// ── Qué se sincroniza ────────────────────────────────────────────────────────
// proyecto: prefijo de los secretos del proyecto de origen (<prefijo>_URL / <prefijo>_KEY)
// origen:   nombre de la tabla en el proyecto de origen
// destino:  nombre de la tabla acá
// columnas: columna de acá → columna del origen (cambialas si allá se llaman distinto)
// claves:   columnas de acá para enlazar en la primera corrida registros cargados a mano
// activoOrigen: (opcional) columna del origen que indica si está activo: booleana (false =
//               baja) o de texto si se indica valorActivo. Inactivo => queda inactivo acá y,
//               si todavía no existía, no se trae.
// unaPorClave:  (opcional) el origen trae varias filas por registro (historial): se queda
//               con la más reciente según `masReciente`.
type Cfg = {
  proyecto: string; origen: string; destino: string; idOrigen: string;
  columnas: Record<string, string>; claves: string[]; activoOrigen?: string; valorActivo?: string;
  unaPorClave?: { clave: string; masReciente: string };
  perfil?: string[]; // columnas del origen a resumir en el dryRun (valores más frecuentes)
};
const TABLAS: Cfg[] = [
  {
    proyecto: "ORIGEN_PERSONAL",
    origen: "empleados",
    destino: "ListadoPersonal",
    idOrigen: "id",
    columnas: { nombre: "nombre", apellido: "apellido", puesto: "puesto", legajo: "legajo", centro_costo: "centrocosto" },
    claves: ["legajo"],
    activoOrigen: "activo",
  },
  {
    proyecto: "ORIGEN_VEHICULOS",
    origen: "dw_equipos_por_cc",
    destino: "ListadoVehiculos",
    // La tabla es un historial de asignaciones a centros de costo (varias filas por equipo):
    // se toma la asignación vigente (fecha_desde más reciente) y el equipo se identifica por interno.
    idOrigen: "interno",
    unaPorClave: { clave: "interno", masReciente: "fecha_desde" },
    columnas: {
      interno: "interno", dominio: "patente",
      familia: "marca_nombre",      // Camiones, Flota Liviana, Maquinarias…
      subfamilia: "modelo_nombre",  // Camionetas, Tractor, Motoniveladoras…
      centro_costo: "centro_costo", // define en qué locación se ofrece
    },
    claves: ["interno", "dominio"],
    activoOrigen: "estado",
    valorActivo: "Activo",
    perfil: ["estado", "centro_costo", "marca_nombre", "modelo_nombre"],
  },
];

const PAGINA = 1000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function leerTodo(cli: SupabaseClient, tabla: string): Promise<Fila[]> {
  const filas: Fila[] = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await cli.from(tabla).select("*").range(desde, desde + PAGINA - 1);
    if (error) throw new Error(`${tabla}: ${error.message}`);
    filas.push(...(data || []));
    if (!data || data.length < PAGINA) return filas;
  }
}

// Tipo de la clave del origen (nunca el valor), para diagnosticar lecturas vacías
function tipoClave(key: string) {
  if (key.startsWith("sb_secret_")) return "secret";
  if (key.startsWith("sb_publishable_")) return "publishable (no alcanza: la RLS no deja leer)";
  try {
    const rol = JSON.parse(atob(key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")))?.role;
    return rol === "service_role" ? "service_role (JWT)" : `JWT con rol "${rol}" (no alcanza si hay RLS)`;
  } catch { return "desconocido"; }
}

// Tablas que expone la API del origen y cuántas filas ve esta clave en cada una
async function tablasDelOrigen(url: string, key: string) {
  const headers: Record<string, string> = { apikey: key, ...(key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }) };
  const base = url.replace(/\/$/, "");
  const res = await fetch(`${base}/rest/v1/`, { headers });
  if (!res.ok) return { error: `HTTP ${res.status} al listar tablas` };
  const spec = await res.json().catch(() => null);
  const nombres = Object.keys(spec?.definitions || {}).sort();
  const filas: Record<string, number | string> = {};
  await Promise.all(nombres.slice(0, 60).map(async (t) => {
    const r = await fetch(`${base}/rest/v1/${encodeURIComponent(t)}?select=*&limit=1`, { headers: { ...headers, Prefer: "count=exact" } });
    filas[t] = r.ok ? Number(r.headers.get("content-range")?.split("/")[1] ?? 0) : `HTTP ${r.status}`;
  }));
  return { filas };
}

const esActivo = (cfg: Cfg, r: Fila) => {
  if (!cfg.activoOrigen) return true;
  const v = r[cfg.activoOrigen];
  return cfg.valorActivo != null
    ? String(v ?? "").trim().toLowerCase() === cfg.valorActivo.toLowerCase()
    : v !== false;
};

const norm = (v: unknown) => (v == null ? "" : String(v).trim().toUpperCase());
const igual = (a: unknown, b: unknown) => (a ?? null) === (b ?? null) || String(a ?? "") === String(b ?? "");

async function sincronizarTabla(origen: SupabaseClient, local: SupabaseClient, cfg: Cfg, dryRun: boolean, url: string, key: string) {
  const ahora = new Date().toISOString();
  const [leidas, locales] = await Promise.all([
    leerTodo(origen, cfg.origen).catch(async (e) => {
      // Tabla inexistente en el origen: se informan las que sí hay, para corregir `origen`
      if (!/could not find the table/i.test(String(e?.message))) throw e;
      const diag = await tablasDelOrigen(url, key).catch(() => null) as { filas?: Record<string, unknown> } | null;
      const lista = diag?.filas ? Object.entries(diag.filas).map(([t, n]) => `${t} (${n})`).join(", ") : "no se pudieron listar";
      throw new Error(`en el proyecto de origen no existe la tabla "${cfg.origen}". Tablas disponibles (filas): ${lista}`);
    }),
    leerTodo(local, cfg.destino),
  ]);

  // Historial en el origen: una fila por clave, la más reciente
  let remotas = leidas;
  if (cfg.unaPorClave && leidas.length) {
    const { clave, masReciente } = cfg.unaPorClave;
    const porClave = new Map<string, Fila>();
    for (const r of leidas) {
      const k = String(r[clave] ?? "").trim();
      if (!k) continue;
      const prev = porClave.get(k);
      if (!prev || String(r[masReciente] ?? "") >= String(prev[masReciente] ?? "")) porClave.set(k, r);
    }
    remotas = [...porClave.values()];
  }

  // Si el origen viene vacío lo más probable es un error de configuración o permisos:
  // no se desactiva nada.
  if (leidas.length === 0) {
    let diagnostico: unknown = null;
    try { diagnostico = await tablasDelOrigen(url, key); } catch (e) { diagnostico = { error: String(e) }; }
    return {
      tabla: cfg.destino, origen: 0, nuevos: 0, actualizados: 0, desactivados: 0,
      aviso: `"${cfg.origen}" no devolvió filas: no se modificó nada.`,
      clave: tipoClave(key), tablasOrigen: diagnostico,
    };
  }

  // Si alguna columna configurada no existe en el origen, no se escribe nada: se pisarían
  // datos de acá con vacíos. Se informan las columnas reales para ajustar `columnas`.
  const columnasOrigen = Object.keys(leidas[0]);
  const faltantes = [cfg.idOrigen, ...Object.values(cfg.columnas), ...(cfg.activoOrigen ? [cfg.activoOrigen] : [])]
    .filter((c) => !columnasOrigen.includes(c));
  if (faltantes.length) {
    throw new Error(`en "${cfg.origen}" no existen las columnas ${faltantes.join(", ")}. Columnas del origen: ${columnasOrigen.join(", ")}`);
  }

  const porOrigenId = new Map<string, Fila>();
  const sueltosPorClave = new Map<string, Fila>(); // cargados a mano, sin origen_id
  for (const f of locales) {
    if (f.origen_id) porOrigenId.set(String(f.origen_id), f);
    else for (const c of cfg.claves) { const k = norm(f[c]); if (k) sueltosPorClave.set(`${c}:${k}`, f); }
  }

  const vistos = new Set<string>();
  const actualizar: Fila[] = [];
  const insertar: Fila[] = [];
  let omitidosInactivos = 0;

  for (const r of remotas) {
    const oid = String(r[cfg.idOrigen] ?? "");
    if (!oid) continue;
    vistos.add(oid);

    const datos: Fila = {};
    for (const [dest, orig] of Object.entries(cfg.columnas)) {
      const v = r[orig];
      // Las columnas de acá son texto: objetos o listas del origen se guardan como JSON
      datos[dest] = v == null ? null : typeof v === "object" ? JSON.stringify(v) : String(v);
    }
    const activoRem = esActivo(cfg, r);

    let actual = porOrigenId.get(oid);
    if (!actual) {
      for (const c of cfg.claves) {
        const k = norm(datos[c]);
        const m = k ? sueltosPorClave.get(`${c}:${k}`) : undefined;
        if (m) { actual = m; sueltosPorClave.delete(`${c}:${k}`); break; }
      }
    }

    if (actual) {
      const cambia = !actual.origen_id || (actual.activo !== false) !== activoRem
        || Object.keys(datos).some((k) => !igual(actual![k], datos[k]));
      if (cambia) actualizar.push({ ...datos, id: actual.id, origen_id: oid, activo: activoRem, sincronizado_at: ahora });
    } else if (activoRem) {
      insertar.push({ ...datos, origen_id: oid, activo: true, sincronizado_at: ahora });
    } else {
      omitidosInactivos++;
    }
  }

  const desactivar = locales
    .filter((f) => f.origen_id && f.activo !== false && !vistos.has(String(f.origen_id)))
    .map((f) => f.id);

  if (!dryRun) {
    for (let i = 0; i < actualizar.length; i += 500) {
      const { error } = await local.from(cfg.destino).upsert(actualizar.slice(i, i + 500), { onConflict: "id" });
      if (error) throw new Error(`${cfg.destino} (actualizar): ${error.message}`);
    }
    for (let i = 0; i < insertar.length; i += 500) {
      const { error } = await local.from(cfg.destino).insert(insertar.slice(i, i + 500));
      if (error) throw new Error(`${cfg.destino} (insertar): ${error.message}`);
    }
    for (let i = 0; i < desactivar.length; i += 500) {
      const { error } = await local.from(cfg.destino).update({ activo: false }).in("id", desactivar.slice(i, i + 500));
      if (error) throw new Error(`${cfg.destino} (desactivar): ${error.message}`);
    }
  }

  // Tipo de dato de cada columna del origen (sin valores), para revisar el mapeo
  const tipos: Record<string, string> = {};
  for (const [dest, orig] of Object.entries(cfg.columnas)) {
    const v = remotas.find((r) => r[orig] != null)?.[orig];
    tipos[`${dest} ← ${orig}`] = v == null ? "siempre vacío" : Array.isArray(v) ? "lista" : typeof v;
  }
  const activosOrigen = remotas.filter((r) => esActivo(cfg, r)).length;

  // Perfil de datos (solo dryRun): valores más frecuentes y repetidos, para ajustar el mapeo
  let perfil: Record<string, unknown> | undefined;
  if (dryRun && cfg.perfil?.length) {
    const top = (col: string) => {
      const m = new Map<string, number>();
      for (const r of remotas) { const k = r[col] == null || r[col] === "" ? "(vacío)" : String(r[col]); m.set(k, (m.get(k) || 0) + 1); }
      const orden = [...m.entries()].sort((a, b) => b[1] - a[1]);
      return { distintos: orden.length, top: Object.fromEntries(orden.slice(0, 15)) };
    };
    const repetidos = (col: string) => {
      const m = new Map<string, number>();
      for (const r of remotas) if (r[col] != null && r[col] !== "") m.set(String(r[col]), (m.get(String(r[col])) || 0) + 1);
      return { distintos: m.size, conRepeticion: [...m.values()].filter((n) => n > 1).length };
    };
    perfil = {
      filasLeidas: leidas.length,
      registrosUnicos: remotas.length,
      [cfg.idOrigen]: repetidos(cfg.idOrigen),
      ...Object.fromEntries(cfg.claves.map((k) => [cfg.columnas[k], repetidos(cfg.columnas[k])])),
      ...Object.fromEntries(cfg.perfil.map((c) => [c, top(c)])),
    };
  }

  return {
    tabla: cfg.destino, origen: remotas.length, activosOrigen,
    nuevos: insertar.length, actualizados: actualizar.length,
    desactivados: desactivar.length + actualizar.filter((f) => f.activo === false).length,
    omitidosInactivos, tipos,
    ...(perfil ? { perfil } : {}),
  };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const local = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  // ── Autorización: el cron manda x-sync-secret; un admin logueado también puede correrla ──
  let autorizado = !!SYNC_SECRET && req.headers.get("x-sync-secret") === SYNC_SECRET;
  if (!autorizado) {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (token) {
      const { data: who } = await local.auth.getUser(token);
      if (who?.user) {
        const { data: perfil } = await local.from("profiles").select("rol").eq("id", who.user.id).single();
        autorizado = perfil?.rol === "admin";
      }
    }
  }
  if (!autorizado) return json({ error: "No autorizado" }, 401);

  let dryRun = false;
  try { dryRun = !!(await req.json())?.dryRun; } catch { /* sin body */ }

  let logId: number | null = null;
  if (!dryRun) {
    const { data } = await local.from("SyncLog").insert({}).select("id").single();
    logId = data?.id ?? null;
  }

  // Cada tabla con su propio proyecto de origen; un error en una no frena a la otra.
  const detalle: Fila[] = [];
  const errores: string[] = [];
  for (const cfg of TABLAS) {
    const url = Deno.env.get(`${cfg.proyecto}_URL`) || "";
    const key = Deno.env.get(`${cfg.proyecto}_KEY`) || "";
    try {
      if (!url || !key) throw new Error(`faltan los secretos ${cfg.proyecto}_URL / ${cfg.proyecto}_KEY`);
      const origen = createClient(url, key, { auth: { persistSession: false } });
      detalle.push(await sincronizarTabla(origen, local, cfg, dryRun, url, key));
    } catch (e) {
      const msg = `${cfg.destino}: ${e instanceof Error ? e.message : String(e)}`;
      console.error("sync-maestros:", msg);
      errores.push(msg);
      detalle.push({ tabla: cfg.destino, error: msg });
    }
  }

  const ok = errores.length === 0;
  if (logId) {
    await local.from("SyncLog")
      .update({ fin: new Date().toISOString(), ok, detalle, error: ok ? null : errores.join(" | ") })
      .eq("id", logId);
  }
  return json({ ok, dryRun, detalle, errores }, ok ? 200 : 500);
});
