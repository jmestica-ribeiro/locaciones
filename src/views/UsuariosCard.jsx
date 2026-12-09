import { useState, useEffect, useCallback } from 'react';
import { Icon, clsx } from '../components.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../ui/toastContext.js';
import { getUsuariosNotificables, crearUsuario, cambiarPasswordUsuario, cambiarRolUsuario, cambiarApruebaObiras } from '../supabase.js';

const ROLES = [
  { id: "operador", label: "Operador" },
  { id: "admin", label: "Admin" },
];

function RolToggle({ value, onChange, disabled }) {
  return (
    <div className={clsx("rol-toggle", disabled && "disabled")}>
      {ROLES.map((r) => (
        <button key={r.id} type="button" disabled={disabled}
          className={clsx(value === r.id && "on", r.id === "admin" && "adm")}
          onClick={() => value !== r.id && onChange(r.id)}>
          {r.label}
        </button>
      ))}
    </div>
  );
}

function Modal({ title, sub, children, onClose, busy, onSubmit, submitLabel }) {
  return (
    <div className="pb-scrim z-4" onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="pb-modal w-md" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
        <div className="pb-body pb-body-dialog">
          <h3 style={{ margin: 0, fontSize: 16, color: "var(--on-cream)" }}>{title}</h3>
          {sub && <p style={{ margin: "4px 0 18px", fontSize: 13, color: "var(--on-cream-2)" }}>{sub}</p>}
          {children}
        </div>
        <div className="pb-foot foot-end">
          <button type="button" className="btn btn-cream btn-sm" onClick={onClose} disabled={busy}>Cancelar</button>
          <button type="submit" className="btn btn-gold btn-sm" disabled={busy}>
            {busy ? <><Icon className="spin" name="refresh" size={14} /> Guardando…</> : submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
}

function PasswordInput({ value, onChange, placeholder, bad, autoFocus }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input className={clsx("input", bad && "bad")} type={show ? "text" : "password"} autoComplete="new-password"
        placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} autoFocus={autoFocus}
        style={{ paddingRight: 70 }} />
      <button type="button" onClick={() => setShow((s) => !s)} className="pw-show">{show ? "Ocultar" : "Ver"}</button>
    </div>
  );
}

function NuevoUsuarioModal({ onClose, onCreated }) {
  const [f, setF] = useState({ nombre: "", email: "", password: "", rol: "operador" });
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k, v) => { setF((p) => ({ ...p, [k]: v })); setErr((e) => ({ ...e, [k]: undefined, general: undefined })); };

  const submit = async () => {
    const e = {};
    if (!f.nombre.trim()) e.nombre = "Requerido";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = "Email inválido";
    if (f.password.length < 6) e.password = "Mínimo 6 caracteres";
    if (Object.keys(e).length) { setErr(e); return; }
    setBusy(true);
    try {
      const u = await crearUsuario({ ...f, nombre: f.nombre.trim(), email: f.email.trim() });
      onCreated(u);
    } catch (ex) {
      setErr({ general: ex.message || "No se pudo crear el usuario" });
      setBusy(false);
    }
  };

  return (
    <Modal title="Nuevo usuario" sub="Va a poder ingresar con este email y contraseña" onClose={onClose} busy={busy} onSubmit={submit}
      submitLabel={<><Icon name="plus" size={14} /> Crear usuario</>}>
      <div className="field">
        <label>Nombre <span className="req">*</span></label>
        <input className={clsx("input", err.nombre && "bad")} placeholder="Ej: Juan Pérez" value={f.nombre} onChange={(e) => set("nombre", e.target.value)} autoFocus />
        {err.nombre && <div className="err">{err.nombre}</div>}
      </div>
      <div className="field">
        <label>Email <span className="req">*</span></label>
        <input className={clsx("input", err.email && "bad")} type="email" autoComplete="off" placeholder="usuario@empresa.com" value={f.email} onChange={(e) => set("email", e.target.value)} />
        {err.email && <div className="err">{err.email}</div>}
      </div>
      <div className="field">
        <label>Contraseña <span className="req">*</span></label>
        <PasswordInput value={f.password} onChange={(v) => set("password", v)} placeholder="Mínimo 6 caracteres" bad={err.password} />
        {err.password && <div className="err">{err.password}</div>}
      </div>
      <div className="field">
        <label>Rol</label>
        <RolToggle value={f.rol} onChange={(v) => set("rol", v)} />
        <div className="hint">{f.rol === "admin" ? "Acceso total: configuración, usuarios y certificación" : "Carga partes y consulta proyectos"}</div>
      </div>
      {err.general && <div className="err" style={{ marginBottom: 12 }}>{err.general}</div>}
    </Modal>
  );
}

function PasswordModal({ usuario, onClose, onDone }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (pw.length < 6) { setErr("La contraseña debe tener al menos 6 caracteres"); return; }
    if (pw !== pw2) { setErr("Las contraseñas no coinciden"); return; }
    setBusy(true);
    try { await cambiarPasswordUsuario(usuario.id, pw); onDone(); }
    catch (ex) { setErr(ex.message || "No se pudo cambiar la contraseña"); setBusy(false); }
  };

  return (
    <Modal title="Cambiar contraseña" sub={`${usuario.nombre || "Usuario"} · ${usuario.email}`} onClose={onClose} busy={busy} onSubmit={submit}
      submitLabel={<><Icon name="check" size={14} /> Guardar contraseña</>}>
      <div className="field">
        <label>Nueva contraseña</label>
        <PasswordInput value={pw} onChange={(v) => { setPw(v); setErr(null); }} placeholder="Mínimo 6 caracteres" autoFocus />
      </div>
      <div className="field">
        <label>Repetir contraseña</label>
        <PasswordInput value={pw2} onChange={(v) => { setPw2(v); setErr(null); }} placeholder="Repetila para confirmar" bad={!!err && pw !== pw2} />
      </div>
      {err && <div className="err" style={{ marginBottom: 12 }}>{err}</div>}
    </Modal>
  );
}

export function UsuariosCard({ onChanged }) {
  const { session } = useAuth();
  const myId = session?.user?.id;
  const [usuarios, setUsuarios] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const toast = useToast();
  const [modal, setModal] = useState(null); // { tipo: "nuevo" } | { tipo: "pw", usuario }
  const [savingRol, setSavingRol] = useState(null);
  const [savingAprueba, setSavingAprueba] = useState(null);

  const load = useCallback(async () => {
    try { setUsuarios(await getUsuariosNotificables() || []); setError(null); }
    catch (e) { setError(e.message || "No se pudieron cargar los usuarios"); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const flash = (t) => toast.success(t);

  const cambiarRol = async (u, rol) => {
    setSavingRol(u.id);
    setUsuarios((prev) => prev.map((x) => x.id === u.id ? { ...x, rol } : x));
    try {
      await cambiarRolUsuario(u.id, rol);
      flash(`${u.nombre || u.email} ahora es ${rol === "admin" ? "administrador" : "operador"}`);
      onChanged?.();
    } catch (e) {
      setUsuarios((prev) => prev.map((x) => x.id === u.id ? { ...x, rol: u.rol } : x));
      toast.error("No se pudo cambiar el rol", { description: e.message });
    } finally { setSavingRol(null); }
  };

  // Gerentes y supervisores que se pueden elegir como responsable de aprobación de una obira.
  const cambiarAprueba = async (u, aprueba) => {
    setSavingAprueba(u.id);
    setUsuarios((prev) => prev.map((x) => x.id === u.id ? { ...x, aprueba_obiras: aprueba } : x));
    try {
      await cambiarApruebaObiras(u.id, aprueba);
      flash(aprueba ? `${u.nombre || u.email} ya puede aprobar obiras` : `${u.nombre || u.email} ya no se puede elegir para aprobar obiras`);
      onChanged?.();
    } catch (e) {
      setUsuarios((prev) => prev.map((x) => x.id === u.id ? { ...x, aprueba_obiras: u.aprueba_obiras } : x));
      toast.error("No se pudo cambiar el permiso", { description: e.message });
    } finally { setSavingAprueba(null); }
  };

  const ordenados = [...usuarios].sort((a, b) => (a.nombre || a.email || "").localeCompare(b.nombre || b.email || "", "es"));

  return (
    <section className="card mb-5">
      <div className="card-head">
        <div className="ch-icon"><Icon name="users" size={20} /></div>
        <div>
          <h2>Usuarios</h2>
          <div className="ch-sub">Alta de usuarios, roles, aprobadores de obiras y contraseñas</div>
        </div>
        <div className="ch-right">
          <button className="btn btn-gold btn-sm" onClick={() => setModal({ tipo: "nuevo" })}>
            <Icon name="plus" size={14} /> Nuevo usuario
          </button>
        </div>
      </div>

      {error && <div className="usr-alert bad">{error}</div>}

      {loading ? (
        <div style={{ padding: "30px 24px", textAlign: "center", opacity: 0.5 }}>
          <Icon className="spin" name="refresh" size={26} />
        </div>
      ) : (
        <div className="table-scroll">
          <table className="tbl tbl-cards">
            <thead>
              <tr>
                <th>Usuario</th><th>Rol</th>
                <th className="text-center" title="Gerentes y supervisores: se pueden elegir como responsable de aprobación de una obira">Aprueba obiras</th>
                <th className="text-right">Contraseña</th>
              </tr>
            </thead>
            <tbody>
              {ordenados.length === 0 && (
                <tr><td colSpan={4} className="state-empty">No hay usuarios.</td></tr>
              )}
              {ordenados.map((u) => {
                const yo = u.id === myId;
                return (
                  <tr key={u.id}>
                    <td className="td-main">
                      <div className="cell-title">{u.nombre || "Sin nombre"}{yo && <span className="usr-you">vos</span>}</div>
                      <div className="text-caption text-muted truncate">{u.email}</div>
                    </td>
                    <td data-label="Rol">
                      <div>
                        <RolToggle value={u.rol} disabled={yo || savingRol === u.id} onChange={(r) => cambiarRol(u, r)} />
                        {yo && <div className="hint">No podés quitarte el rol a vos mismo</div>}
                      </div>
                    </td>
                    <td className="text-center" data-label="Aprueba obiras">
                      <label className="check-tap">
                        <input type="checkbox" checked={!!u.aprueba_obiras} disabled={savingAprueba === u.id}
                          onChange={(e) => cambiarAprueba(u, e.target.checked)}
                          aria-label={`${u.nombre || u.email} aprueba obiras`} />
                      </label>
                    </td>
                    <td className="text-right td-actions">
                      <button className="btn btn-cream btn-sm" onClick={() => setModal({ tipo: "pw", usuario: u })}
                        aria-label={`Cambiar contraseña de ${u.nombre || u.email}`}>
                        <Icon name="settings" size={14} /> Cambiar contraseña
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {modal?.tipo === "nuevo" && (
        <NuevoUsuarioModal onClose={() => setModal(null)}
          onCreated={(u) => { setModal(null); flash(`Usuario ${u.email} creado`); load(); onChanged?.(); }} />
      )}
      {modal?.tipo === "pw" && (
        <PasswordModal usuario={modal.usuario} onClose={() => setModal(null)}
          onDone={() => { const u = modal.usuario; setModal(null); flash(`Contraseña de ${u.nombre || u.email} actualizada`); }} />
      )}
    </section>
  );
}
