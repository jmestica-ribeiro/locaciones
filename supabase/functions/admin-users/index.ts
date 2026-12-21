// Gestión de usuarios para administradores: alta de usuarios y cambio de contraseña.
// Requiere la service role key (solo disponible en el servidor), por eso vive acá
// y no en el frontend. Verifica que quien llama sea admin antes de hacer nada.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.107.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const ROLES = ["admin", "operador"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  // ── Quien llama tiene que ser un admin ──
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "No autenticado" }, 401);
  const { data: who, error: whoErr } = await admin.auth.getUser(token);
  if (whoErr || !who?.user) return json({ error: "Sesión inválida" }, 401);
  const { data: perfil } = await admin.from("profiles").select("rol").eq("id", who.user.id).single();
  if (perfil?.rol !== "admin") return json({ error: "Solo un administrador puede gestionar usuarios" }, 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Cuerpo inválido" }, 400); }

  const action = body.action;

  if (action === "create") {
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const nombre = String(body.nombre || "").trim();
    const rol = ROLES.includes(String(body.rol)) ? String(body.rol) : "operador";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Email inválido" }, 400);
    if (password.length < 6) return json({ error: "La contraseña debe tener al menos 6 caracteres" }, 400);

    // handle_new_user() crea el perfil con nombre y rol desde user_metadata
    const { data, error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true,
      user_metadata: { nombre: nombre || email.split("@")[0], rol },
    });
    if (error) {
      const msg = /already|registered|exists/i.test(error.message) ? "Ya existe un usuario con ese email" : error.message;
      return json({ error: msg }, 400);
    }
    return json({ user: { id: data.user.id, email: data.user.email, nombre: nombre || email.split("@")[0], rol } });
  }

  if (action === "set_password") {
    const userId = String(body.user_id || "");
    const password = String(body.password || "");
    if (!userId) return json({ error: "Falta el usuario" }, 400);
    if (password.length < 6) return json({ error: "La contraseña debe tener al menos 6 caracteres" }, 400);
    const { error } = await admin.auth.admin.updateUserById(userId, { password });
    if (error) return json({ error: error.message }, 400);
    return json({ ok: true });
  }

  return json({ error: "Acción desconocida" }, 400);
});
