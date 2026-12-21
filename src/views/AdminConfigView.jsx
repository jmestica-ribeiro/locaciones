import { useState, useEffect, useCallback } from 'react';
import { Icon } from '../components.jsx';
import { Select } from '../ui/Select.jsx';
import {
  getUsuariosNotificables, getNotificacionesConfig,
  addNotificacionConfig, removeNotificacionConfig,
  getUbicacionesObiras, addUbicacionObira, deleteUbicacionObira,
} from '../supabase.js';
import { UsuariosCard } from './UsuariosCard.jsx';

/* Ubicaciones que se sugieren al cargar una obira (Gestión industrial › TPS › Obiras). */
function UbicacionesObirasCard() {
  const [lista, setLista] = useState([]);
  const [loading, setLoading] = useState(true);
  const [nombre, setNombre] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    getUbicacionesObiras()
      .then((d) => setLista(d || []))
      .catch((e) => setError(e.message || "No se pudieron cargar las ubicaciones"))
      .finally(() => setLoading(false));
  }, []);

  const agregar = async (e) => {
    e.preventDefault();
    const n = nombre.trim();
    if (!n) return;
    if (lista.some((u) => u.nombre.toLowerCase() === n.toLowerCase())) { setError(`"${n}" ya está en la lista`); return; }
    setSaving(true);
    setError(null);
    try {
      const nueva = await addUbicacionObira(n);
      setLista((prev) => [...prev, nueva].sort((a, b) => a.nombre.localeCompare(b.nombre, "es")));
      setNombre("");
    } catch (err) {
      setError(err.message || "No se pudo agregar la ubicación");
    } finally {
      setSaving(false);
    }
  };

  const quitar = async (u) => {
    setError(null);
    setLista((prev) => prev.filter((x) => x.id !== u.id));
    try { await deleteUbicacionObira(u.id); }
    catch (err) {
      setError(err.message || "No se pudo quitar la ubicación");
      setLista((prev) => [...prev, u].sort((a, b) => a.nombre.localeCompare(b.nombre, "es")));
    }
  };

  return (
    <section className="card" style={{ marginTop: 20 }}>
      <div className="card-head">
        <div className="ch-icon"><Icon name="pin" size={20} /></div>
        <div>
          <h2>Ubicaciones de obiras</h2>
          <div className="ch-sub">Se sugieren al completar la ubicación de una obira; igual se puede escribir otra</div>
        </div>
      </div>
      <div style={{ padding: "0 24px 22px" }}>
        <form onSubmit={agregar} style={{ display: "flex", gap: 10, maxWidth: 420, marginBottom: 14 }}>
          <input className="input" placeholder="Ej: LAJE48" value={nombre} onChange={(e) => setNombre(e.target.value)} style={{ padding: "8px 12px" }} />
          <button className="btn btn-gold btn-sm" type="submit" disabled={saving || !nombre.trim()}>
            <Icon name="plus" size={14} /> Agregar
          </button>
        </form>
        {error && <div style={{ color: "var(--red)", fontSize: 12.5, marginBottom: 10 }}>{error}</div>}
        {loading ? (
          <div style={{ fontSize: 13, color: "var(--ink-3)" }}>Cargando…</div>
        ) : lista.length === 0 ? (
          <div style={{ fontSize: 13, color: "var(--ink-3)" }}>Todavía no hay ubicaciones cargadas.</div>
        ) : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {lista.map((u) => (
              <span key={u.id} className="pill pill-dim" style={{ fontSize: 12, padding: "4px 6px 4px 10px" }}>
                {u.nombre}
                <button onClick={() => quitar(u)} title={`Quitar ${u.nombre}`} aria-label={`Quitar ${u.nombre}`}
                  style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: 2, display: "grid", placeItems: "center" }}>
                  <Icon name="x" size={12} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

const TIPOS = [
  { id: 'parte_cargado', label: 'Parte cargado', icon: 'report', canal: 'App y correo', hint: 'Aviso cada vez que se carga un parte diario nuevo, con sus etapas y fotos.' },
  { id: 'npt', label: 'Tiempo no productivo', icon: 'alert', canal: 'App y correo', hint: 'Aviso cuando un parte registra horas de NPT.' },
  { id: 'resumen_diario', label: 'Resumen diario', icon: 'calendar', canal: 'Correo', hint: 'Un correo por día con lo cargado el día anterior en todas las locaciones y el avance de cada obra.' },
  { id: 'obira_aprobacion', label: 'Obira para aprobar (copia)', icon: 'fishbone', canal: 'Correo', hint: 'Copia de cada obira enviada a aprobación, además del responsable de aprobación elegido en la obira.' },
];

/* Una tarjeta por notificación: quiénes la reciben y un buscador para sumar más. */
function NotifCard({ tipo, usuarios, ids, pending, onAdd, onRemove }) {
  const asignados = usuarios.filter((u) => ids.has(u.id));
  const libres = usuarios.filter((u) => !ids.has(u.id));
  const adminsFaltan = libres.filter((u) => u.rol === 'admin');
  const opciones = libres.map((u) => ({
    value: u.id,
    label: u.nombre || u.email,
    description: `${u.email}${u.rol === 'admin' ? ' · admin' : ''}`,
  }));
  return (
    <article className="nt-card">
      <header className="nt-head">
        <div className="ch-icon"><Icon name={tipo.icon} size={18} /></div>
        <div className="nt-titulo">
          <h3>{tipo.label}</h3>
          <span className="nt-canal">{tipo.canal}</span>
        </div>
        <span className={asignados.length ? 'nt-count' : 'nt-count nt-count-0'}>{asignados.length}</span>
      </header>
      <p className="nt-hint">{tipo.hint}</p>

      <div className="nt-chips">
        {asignados.length === 0 && <span className="nt-vacio">Nadie la recibe todavía.</span>}
        {asignados.map((u) => {
          const key = `${tipo.id}:${u.id}`;
          return (
            <span key={u.id} className="nt-chip" title={u.email}>
              <span className="nt-chip-nombre">{u.nombre || u.email}</span>
              {u.rol === 'admin' && <span className="nt-chip-rol">admin</span>}
              <button type="button" onClick={() => onRemove(tipo.id, u.id)} disabled={pending.has(key)}
                aria-label={`Quitar a ${u.nombre || u.email} de ${tipo.label}`}>
                <Icon name="x" size={12} />
              </button>
            </span>
          );
        })}
      </div>

      <div className="nt-add">
        <Select size="sm" searchable value="" options={opciones}
          placeholder={libres.length ? 'Agregar persona…' : 'Ya la reciben todos'}
          disabled={!libres.length} emptyText="Nadie coincide"
          aria-label={`Agregar destinatario a ${tipo.label}`}
          onChange={(id) => id && onAdd(tipo.id, [id])} />
        {adminsFaltan.length > 0 && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onAdd(tipo.id, adminsFaltan.map((u) => u.id))}>
            <Icon name="users" size={13} /> Sumar admins ({adminsFaltan.length})
          </button>
        )}
      </div>
    </article>
  );
}

export function AdminConfigView() {
  const [usuarios, setUsuarios] = useState([]);
  const [config, setConfig] = useState([]); // [{ tipo, destinatario_id }]
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(() => new Set()); // `${tipo}:${userId}` en vuelo

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [u, c] = await Promise.all([getUsuariosNotificables(), getNotificacionesConfig()]);
      setUsuarios(u || []);
      setConfig(c || []);
    } catch (e) {
      setError(e.message || 'No se pudo cargar la configuración');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const idsDe = (tipo) => new Set(config.filter((c) => c.tipo === tipo).map((c) => c.destinatario_id));

  const marcar = (keys, on) => setPending((prev) => {
    const n = new Set(prev);
    keys.forEach((k) => (on ? n.add(k) : n.delete(k)));
    return n;
  });

  const agregar = async (tipo, userIds) => {
    const nuevos = userIds.filter((id) => !config.some((c) => c.tipo === tipo && c.destinatario_id === id));
    if (!nuevos.length) return;
    const keys = nuevos.map((id) => `${tipo}:${id}`);
    marcar(keys, true);
    setConfig((prev) => [...prev, ...nuevos.map((id) => ({ tipo, destinatario_id: id }))]);
    try {
      await Promise.all(nuevos.map((id) => addNotificacionConfig(tipo, id)));
    } catch (e) {
      setError(e.message || 'No se pudo guardar el cambio');
      load();
    } finally {
      marcar(keys, false);
    }
  };

  const quitar = async (tipo, userId) => {
    const key = `${tipo}:${userId}`;
    marcar([key], true);
    setConfig((prev) => prev.filter((c) => !(c.tipo === tipo && c.destinatario_id === userId)));
    try {
      await removeNotificacionConfig(tipo, userId);
    } catch (e) {
      setError(e.message || 'No se pudo guardar el cambio');
      load();
    } finally {
      marcar([key], false);
    }
  };

  return (
    <div className="fade-in">
      <div className="home-head mb-5">
        <div>
          <h2 className="home-h2">Configuración</h2>
          <p className="home-sub">Usuarios, notificaciones de la app y listados de Gestión industrial</p>
        </div>
      </div>

      <UsuariosCard onChanged={load} />

      <section className="card">
        <div className="card-head">
          <div className="ch-icon"><Icon name="inbox" size={20} /></div>
          <div>
            <h2>Destinatarios</h2>
            <div className="ch-sub">Quién recibe cada aviso. Agregá personas con el buscador o quitalas con la ×</div>
          </div>
        </div>

        {error && (
          <div style={{ margin: "0 24px 4px", padding: "10px 14px", borderRadius: "var(--r-sm)", background: "rgba(226,73,59,0.1)", border: "1px solid rgba(226,73,59,0.3)", color: "var(--red)", fontSize: 13 }}>
            {error}
          </div>
        )}

        {loading ? (
          <div className="state-loading">
            <Icon className="spin" name="refresh" size={28} />
          </div>
        ) : usuarios.length === 0 ? (
          <div className="state-empty" style={{ padding: "0 24px 22px" }}>No hay usuarios para mostrar.</div>
        ) : (
          <div className="nt-grid">
            {TIPOS.map((t) => (
              <NotifCard key={t.id} tipo={t} usuarios={usuarios} ids={idsDe(t.id)}
                pending={pending} onAdd={agregar} onRemove={quitar} />
            ))}
          </div>
        )}
      </section>

      <UbicacionesObirasCard />
    </div>
  );
}
