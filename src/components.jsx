import React from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import { GESTION_INDUSTRIAL, giPath, giGroupOf } from './gestionIndustrial.js';
import { NotificationCenter } from './ui/NotificationCenter.jsx';
import { cargasPorDia, rutaParte } from './cargasDiarias.js';

/* ============================================================
   Iconos (SVG inline, stroke) + primitivos compartidos
   ============================================================ */
export const Icon = ({ name, size = 22, style, className }) => {
  const p = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round", style, className, "aria-hidden": true, focusable: false };
  const paths = {
    home: <><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h14V9.5" /><path d="M9.5 21v-6h5v6" /></>,
    projects: <><rect x="3" y="4" width="7" height="7" rx="1.5" /><rect x="14" y="4" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
    report: <><path d="M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" /><path d="M9.5 8h5M9.5 12h5M9.5 16h3" /></>,
    resources: <><path d="M14.7 6.3a4 4 0 0 0-5.6 5.6l-6 6 2 2 6-6a4 4 0 0 0 5.6-5.6l-2.3 2.3-1.7-1.7Z" /></>,
    chart: <><path d="M3 3v18h18" /><path d="M7 14v4M12 9v9M17 5v13" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    refresh: <><path d="M3 12a9 9 0 0 1 15-6.7L21 8" /><path d="M21 4v4h-4" /><path d="M21 12a9 9 0 0 1-15 6.7L3 16" /><path d="M3 20v-4h4" /></>,
    inbox: <><path d="M3 12h5l2 3h4l2-3h5" /><path d="M5 6h14l2 6v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6Z" /></>,
    pin: <><path d="M12 21s7-5.7 7-11a7 7 0 1 0-14 0c0 5.3 7 11 7 11Z" /><circle cx="12" cy="10" r="2.5" /></>,
    user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
    folder: <><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" /></>,
    sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
    chevL: <path d="M15 6l-6 6 6 6" />,
    chevR: <path d="M9 6l6 6-6 6" />,
    chevDown: <path d="M6 9l6 6 6-6" />,
    chevUp: <path d="M18 15l-6-6-6 6" />,
    wifiOff: <><line x1="1" y1="1" x2="23" y2="23" /><path d="M16.7 16.7A8 8 0 0 0 5.3 5.3M10.7 5.1A12 12 0 0 1 22.6 9M1.4 9a12 12 0 0 1 5.3-3.7M10.7 13A4 4 0 0 1 16 18M5 12.9A8 8 0 0 0 8 15" /></>,
    plus: <path d="M12 5v14M5 12h14" />,
    minus: <path d="M5 12h14" />,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.2-3.2" /></>,
    bell: <><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></>,
    check: <path d="M20 6 9 17l-5-5" />,
    lock: <><rect x="5" y="11" width="14" height="10" rx="1.5" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>,
    checkCircle: <><circle cx="12" cy="12" r="9" /><path d="m8.5 12 2.5 2.5 4.5-5" /></>,
    x: <path d="M18 6 6 18M6 6l12 12" />,
    alert: <><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /></>,
    truck: <><path d="M3 6h11v9H3z" /><path d="M14 9h4l3 3v3h-7" /><circle cx="7" cy="18" r="1.8" /><circle cx="17" cy="18" r="1.8" /></>,
    box: <><path d="M21 8 12 3 3 8v8l9 5 9-5V8Z" /><path d="M3 8l9 5 9-5M12 13v8" /></>,
    filter: <path d="M3 5h18l-7 8v6l-4 2v-8L3 5Z" />,
    sort: <><path d="M7 4v16M3 8l4-4 4 4" /><path d="M17 20V4M13 16l4 4 4-4" /></>,
    calendar: <><rect x="3" y="4.5" width="18" height="17" rx="2" /><path d="M3 9h18M8 2.5v4M16 2.5v4" /></>,
    paperclip: <path d="M21 11.5 12.5 20a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L10 17.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" />,
    layers: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 13 9 5 9-5M3 17l9 5 9-5" /></>,
    target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.5" /></>,
    gauge: <><path d="M12 14 18 8" /><circle cx="12" cy="14" r="1.6" /><path d="M5 18a8 8 0 1 1 14 0" /></>,
    cloud: <path d="M7 18a4 4 0 0 1-.5-7.97A6 6 0 0 1 18 9.5a3.5 3.5 0 0 1-.5 8.5H7Z" />,
    upload: <><path d="M12 16V4M8 8l4-4 4 4" /><path d="M5 20h14" /></>,
    download: <><path d="M12 4v12M8 12l4 4 4-4" /><path d="M5 20h14" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 13a7.5 7.5 0 0 0 0-2l2-1.5-2-3.4-2.3 1a7.5 7.5 0 0 0-1.7-1l-.4-2.6h-4l-.4 2.6a7.5 7.5 0 0 0-1.7 1l-2.3-1-2 3.4L4.6 11a7.5 7.5 0 0 0 0 2l-2 1.5 2 3.4 2.3-1a7.5 7.5 0 0 0 1.7 1l.4 2.6h4l.4-2.6a7.5 7.5 0 0 0 1.7-1l2.3 1 2-3.4-2-1.5Z" /></>,
    edit: <><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5Z" /></>,
    trash: <><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /></>,
    camera: <><path d="M4 8h3l1.5-2h7L17 8h3a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 4 8Z" /><circle cx="12" cy="14" r="3.5" /></>,
    users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14a6.5 6.5 0 0 1 3.5 6" /></>,
    book: <><path d="M12 6.5C10.3 5 7.8 4.5 4 4.5V18c3.8 0 6.3.5 8 2 1.7-1.5 4.2-2 8-2V4.5c-3.8 0-6.3.5-8 2Z" /><path d="M12 6.5V20" /></>,
    money: <><rect x="2.5" y="6" width="19" height="12" rx="2" /><circle cx="12" cy="12" r="2.6" /><path d="M6 12h.01M18 12h.01" /></>,
    fishbone: <><path d="M3 12h15" /><path d="m18 8.5 3.5 3.5-3.5 3.5" /><path d="M6 6l3 6M11 6l3 6M6 18l3-6M11 18l3-6" /></>,
  };
  return <svg {...p}>{paths[name] || null}</svg>;
};

export const Logo = ({ size = 26 }) => (
  <img src="/assets/ribeiro-logo.png" alt="RIBEIRO" width={size} height={size}
    style={{ display: "block", objectFit: "contain" }} />
);

export function clsx(...a) { return a.filter(Boolean).join(" "); }
export function abbr(code) { return (code || "").split("-")[0].slice(0, 4); }
export function fmt(n) {
  return new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(n);
}

export const NAV = [
  { id: "projects", path: "/proyectos", icon: "projects", label: "Proyectos" },
  { id: "novedades", path: "/novedades", icon: "clock", label: "Novedades" },
  { id: "recursos", path: "/recursos",  icon: "resources", label: "Recursos"  },
];

/* ---------------------------------------------------------- Sidebar */
export function Sidebar({ compact, outbox, isOnline, lastSync, onToggle, isAdmin }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const active = (path) => pathname === path || (path === "/proyectos" && pathname.startsWith("/proyectos"));

  // Grupos desplegados: lo que eligió el usuario manda; si no tocó el grupo,
  // queda abierto el que contiene la ruta actual.
  const activeGroup = giGroupOf(pathname);
  const [groupChoice, setGroupChoice] = React.useState({});
  const isGroupOpen = (id) => groupChoice[id] ?? id === activeGroup;
  const toggleGroup = (id) => {
    // En modo compacto no hay lugar para el submenú: se expande la barra y se abre el grupo.
    if (compact) { onToggle?.(); setGroupChoice((c) => ({ ...c, [id]: true })); return; }
    setGroupChoice((c) => ({ ...c, [id]: !isGroupOpen(id) }));
  };
  return (
    <aside className={clsx("sidebar", compact && "compact")}>
      <button className="brand" onClick={() => navigate("/proyectos")} style={{ background: "none", border: "none", cursor: "pointer", textAlign: "left", color: "inherit", font: "inherit" }}>
        <div className="brand-logo"><Logo /></div>
        <div className="brand-name">RIBEIRO<small>LOCACIONES</small></div>
      </button>
      <button className="sb-toggle" onClick={onToggle} title="Contraer / expandir">
        <Icon name="chevL" size={15} />
      </button>

      <div className="nav-label">Operación</div>
      <nav className="nav">
        {NAV.filter((n) => !n.wip).map((n) => (
          <button key={n.id} className={clsx("nav-item", active(n.path) && "active")} onClick={() => navigate(n.path)}>
            <Icon name={n.icon} size={21} />
            <span className="label">{n.label}</span>
            {n.path === "/proyectos" && outbox > 0 && <span className="nav-badge alert">{outbox}</span>}
          </button>
        ))}
      </nav>

      <div className="nav-label">Gestión industrial</div>
      <nav className="nav">
        {GESTION_INDUSTRIAL.map((g) => {
          const open = !compact && isGroupOpen(g.id);
          const groupActive = activeGroup === g.id;
          return (
            <div key={g.id} className="nav-group">
              <button
                className={clsx("nav-item", "nav-group-head", groupActive && "group-active")}
                onClick={() => toggleGroup(g.id)}
                aria-expanded={open}
                title={compact ? g.label : undefined}
              >
                <Icon name={g.icon} size={21} />
                <span className="label">{g.label}</span>
                <span className={clsx("nav-caret", open && "open")}><Icon name="chevDown" size={15} /></span>
              </button>
              {open && (
                <div className="nav-sub">
                  {g.items.map((s) => {
                    const path = giPath(g.id, s.id);
                    return (
                      <button key={s.id} className={clsx("nav-item", "nav-sub-item", pathname === path && "active")} onClick={() => navigate(path)}>
                        <span className="label">{s.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {isAdmin && (
        <>
          <div className="nav-label">Administración</div>
          <nav className="nav">
            <button className={clsx("nav-item", active("/configuracion") && "active")} onClick={() => navigate("/configuracion")}>
              <Icon name="settings" size={21} /><span className="label">Configuración</span>
            </button>
            <button className={clsx("nav-item", active("/configuracion/correos") && "active")} onClick={() => navigate("/configuracion/correos")}>
              <Icon name="inbox" size={21} /><span className="label">Correos de partes</span>
            </button>
            <button className={clsx("nav-item", active("/configuracion/resumen-diario") && "active")} onClick={() => navigate("/configuracion/resumen-diario")}>
              <Icon name="report" size={21} /><span className="label">Resumen diario</span>
            </button>
          </nav>
        </>
      )}

      <div className="sidebar-foot">
        <div className={clsx("conn", !isOnline && "conn-offline")}>
          <span className="dot"></span>
          <div className="txt">
            <b>{isOnline ? "CONECTADO" : "SIN CONEXIÓN"}</b>
            <span>
              {isOnline
                ? lastSync ? `Sync · ${lastSync}` : "En línea"
                : outbox > 0 ? `${outbox} parte${outbox !== 1 ? "s" : ""} pendiente${outbox !== 1 ? "s" : ""}` : "Datos en caché"}
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
}

/* ---------------------------------------------------------- Notificaciones */
export function timeAgo(iso) {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return "ahora";
  if (diff < 3600) return `hace ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `hace ${Math.floor(diff / 3600)} h`;
  return `hace ${Math.floor(diff / 86400)} d`;
}

/* ---------------------------------------------------------- Topbar */
export function Topbar({ crumbs, title, outbox, meta, onOutbox, isOnline, profile, onSignOut, projects, notif }) {
  const navigate = useNavigate();
  const backCrumb = crumbs && [...crumbs].reverse().find((c) => c.to);
  const [showMenu, setShowMenu] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [showResults, setShowResults] = React.useState(false);
  const searchRef = React.useRef(null);

  const results = React.useMemo(() => {
    if (!query.trim() || !projects?.length) return [];
    const q = query.toLowerCase();
    const out = [];
    projects.forEach((p) => {
      if (p.code?.toLowerCase().includes(q) || p.location?.toLowerCase().includes(q) || p.client?.toLowerCase().includes(q)) {
        out.push({ type: "proyecto", label: p.code, sub: `${p.location} · ${p.client}`, to: `/proyectos/${p.id}`, color: p.color });
      }
      p.etapas?.forEach((e) => {
        if (e.name?.toLowerCase().includes(q) || e.tag?.toLowerCase().includes(q)) {
          out.push({ type: "etapa", label: e.name, sub: `${p.code} · ${e.tag || "Sin fase"}`, to: `/proyectos/${p.id}/etapas/${e.id}`, color: e.color });
        }
      });
    });
    return out.slice(0, 8);
  }, [query, projects]);

  const handleSelect = (to) => {
    navigate(to);
    setQuery("");
    setShowResults(false);
  };

  React.useEffect(() => {
    const handler = (e) => { if (!searchRef.current?.contains(e.target)) setShowResults(false); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const initials = profile?.nombre
    ? profile.nombre.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase()
    : "??";

  return (
    <header className="topbar">
      <div className="min-w-0">
        {crumbs && crumbs.length > 0 && (
          <div className="crumbs">
            {backCrumb && (
              <button className="back-btn" onClick={() => navigate(backCrumb.to)}>
                <Icon name="chevL" size={15} />
                <span>Volver a {backCrumb.label}</span>
              </button>
            )}
            {crumbs.map((c, i) => (
              <React.Fragment key={i}>
                {i > 0 && <span className="crumb-sep">/</span>}
                <button className="crumb" onClick={() => c.to && navigate(c.to)}>{c.label}</button>
              </React.Fragment>
            ))}
          </div>
        )}
        <div className="title-row">
          <h1 className="page-title">{title}</h1>
          {meta && meta.length > 0 && (
            <div className="title-meta">
              {meta.map((m, i) => (
                <span className="tm-item" key={i} style={m.accent ? { color: m.accent } : null}>
                  {m.dot ? <span className="status-dot" style={{ background: m.dot }} /> : <Icon name={m.icon} size={14} />}
                  <span className="tm-lbl">{m.label}</span>
                  <b>{m.value}</b>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="topbar-spacer" />
      <div className="search relative" ref={searchRef}>
        <Icon name="search" size={17} />
        <input
          placeholder="Buscar proyecto, etapa…"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setShowResults(true); }}
          onFocus={() => query && setShowResults(true)}
          onKeyDown={(e) => { if (e.key === "Escape") { setQuery(""); setShowResults(false); } }}
        />
        {query && (
          <button style={{ border: "none", background: "none", cursor: "pointer", padding: 0, color: "var(--ink-3)", display: "grid", placeItems: "center" }}
            onClick={() => { setQuery(""); setShowResults(false); }}>
            <Icon name="x" size={14} />
          </button>
        )}
        {showResults && results.length > 0 && (
          <div className="search-dropdown">
            {results.map((r, i) => (
              <button key={i} className="search-result" onClick={() => handleSelect(r.to)}>
                <span className="sr-dot" style={{ background: r.color }} />
                <div className="sr-body">
                  <span className="sr-label">{r.label}</span>
                  <span className="sr-sub">{r.sub}</span>
                </div>
                <span className="sr-type">{r.type}</span>
              </button>
            ))}
          </div>
        )}
        {showResults && query.trim() && results.length === 0 && (
          <div className="search-dropdown">
            <div style={{ padding: "14px 16px", fontSize: 13, color: "var(--on-cream-2)", textAlign: "center" }}>Sin resultados</div>
          </div>
        )}
      </div>
      <button
        className="icon-btn"
        title={
          !isOnline
            ? `Sin conexión${outbox > 0 ? ` — ${outbox} parte(s) pendiente(s)` : " — trabajando offline"}`
            : outbox > 0
              ? `Sincronizar ${outbox} parte(s) pendiente(s)`
              : "Todo sincronizado"
        }
        onClick={outbox > 0 && isOnline ? onOutbox : undefined}
        style={!(outbox > 0 && isOnline) ? { opacity: 0.55, cursor: "default" } : undefined}
      >
        <Icon name={!isOnline ? "wifiOff" : outbox > 0 ? "cloud" : "checkCircle"} size={19} />
        {outbox > 0 && <span className={clsx("ping", !isOnline && "ping-offline")} />}
      </button>

      {notif && (
        <NotificationCenter
          source={notif}
          onOpenItem={(n) => n.ID_Proyecto && navigate(`/proyectos/${encodeURIComponent(n.ID_Proyecto)}/historial`)}
        />
      )}

      {/* Avatar + menú de usuario */}
      <div className="relative">
        <button
          className="avatar"
          title={profile?.nombre || "Usuario"}
          onClick={() => setShowMenu((v) => !v)}
          style={{ cursor: "pointer" }}
        >
          {initials}
        </button>

        {showMenu && (
          <>
            <div style={{ position: "fixed", inset: 0, zIndex: 39 }} onClick={() => setShowMenu(false)} />
            <div className="user-menu">
              <div className="user-menu-head">
                <div className="user-menu-name">{profile?.nombre || "Usuario"}</div>
                <span className={clsx("pill", profile?.rol === "admin" ? "pill-gold" : "pill-dim")} style={{ fontSize: 11 }}>
                  {profile?.rol || "operador"}
                </span>
              </div>
              <button className="user-menu-item" onClick={() => { setShowMenu(false); onSignOut?.(); }}>
                <Icon name="x" size={15} /> Cerrar sesión
              </button>
            </div>
          </>
        )}
      </div>
    </header>
  );
}

/* ---------------------------------------------------------- Heatmap de actividad */
const pad2 = (n) => String(n).padStart(2, "0");
const isoLocal = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** "08:42" si se cargó el mismo día del parte; "18/12 08:42" si se cargó otro día. */
function fmtCargado(ts, diaParte) {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  const hora = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  return isoLocal(d) === diaParte ? hora : `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)} ${hora}`;
}

const MAX_PARTES_TIP = 6;

const HeatmapTooltip = React.forwardRef(function HeatmapTooltip({ dia, cargas, nombres, mostrarObra, anchor, fijo, onIr }, refExterno) {
  const ref = React.useRef(null);
  React.useImperativeHandle(refExterno, () => ref.current);
  const [pos, setPos] = React.useState(null);

  React.useLayoutEffect(() => {
    if (!anchor || !ref.current) return;
    const r = anchor.getBoundingClientRect();
    const t = ref.current.getBoundingClientRect();
    const margen = 8;
    let left = r.left + r.width / 2 - t.width / 2;
    left = Math.max(margen, Math.min(left, window.innerWidth - t.width - margen));
    const arriba = r.top - t.height - 10;
    const top = arriba >= margen ? arriba : r.bottom + 10;
    setPos({ left, top, abajo: arriba < margen, flecha: r.left + r.width / 2 - left });
  }, [anchor, dia.iso, cargas]);

  const obras = new Set(cargas.map((c) => c.proyecto).filter(Boolean));
  const visibles = cargas.slice(0, MAX_PARTES_TIP);
  const fecha = new Date(`${dia.iso}T00:00:00`).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });

  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      className={clsx("hm-tip", pos?.abajo && "hm-tip-abajo", fijo && "hm-tip-fijo")}
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, "--hm-tip-flecha": `${pos?.flecha ?? 0}px` }}
    >
      <div className="hm-tip-head">
        <span className="hm-tip-fecha">{fecha}</span>
        {cargas.length > 0 && (
          <span className="hm-tip-resumen">
            {cargas.length} parte{cargas.length !== 1 ? "s" : ""}
            {mostrarObra && ` · ${obras.size} obra${obras.size !== 1 ? "s" : ""}`}
          </span>
        )}
      </div>
      {cargas.length === 0 ? (
        <div className="hm-tip-vacio">{dia.active ? "Hubo carga de partes" : "Sin carga de partes"}</div>
      ) : (
        <ul className="hm-tip-lista">
          {visibles.map((c) => {
            const autor = c.autorId ? (nombres?.[c.autorId] || "Usuario sin nombre") : null;
            return (
              <li key={c.id} className="hm-tip-item">
                <button type="button" className="hm-tip-link" tabIndex={fijo ? 0 : -1} onClick={() => onIr(c)} disabled={!c.proyecto}>
                {mostrarObra && <div className="hm-tip-obra">{c.proyecto || "Sin obra"}</div>}
                <div className="hm-tip-linea">
                  <Icon name="user" size={12} />
                  <span className={clsx("hm-tip-autor", !autor && "hm-tip-dim")}>{autor || "Autor no registrado"}</span>
                  {c.cargadoAt && <span className="hm-tip-hora">{fmtCargado(c.cargadoAt, dia.iso)}</span>}
                </div>
                <div className="hm-tip-det">
                  {c.etapas > 0 && `${c.etapas} etapa${c.etapas !== 1 ? "s" : ""}`}
                  {c.etapas > 0 && c.npt && " · "}
                  {c.npt && <span className="hm-tip-npt">NPT</span>}
                </div>
                </button>
              </li>
            );
          })}
          {cargas.length > MAX_PARTES_TIP && (
            <li className="hm-tip-mas">y {cargas.length - MAX_PARTES_TIP} parte{cargas.length - MAX_PARTES_TIP !== 1 ? "s" : ""} más</li>
          )}
        </ul>
      )}
      {cargas.length > 0 && (
        <div className="hm-tip-pie">
          {fijo
            ? (new Set(cargas.map((c) => c.proyecto)).size > 1 ? "Elegí un parte para verlo" : "Tocá de nuevo el día para ver el parte")
            : (new Set(cargas.map((c) => c.proyecto)).size > 1 ? "Click para elegir el parte" : "Click para ver el parte")}
        </div>
      )}
    </div>,
    document.body
  );
});

/**
 * Últimos 14 días de carga de partes. Con `avances` (filas de "Avance") el tooltip
 * detalla cada parte del día: obra, quién lo cargó y a qué hora.
 */
export function ActividadHeatmap({ diasConCarga, avances, nombres, mostrarObra = true, title = "Actividad de carga", subtitle = "Últimos 14 días · partes diarios", className, style }) {
  const cargas = React.useMemo(() => (avances ? cargasPorDia(avances) : null), [avances]);
  const days = React.useMemo(() => {
    const arr = [];
    const today = new Date();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const iso = isoLocal(d);
      arr.push({
        iso,
        dayNum: d.getDate(),
        weekday: d.toLocaleDateString("es-AR", { weekday: "short" }).replace(".", ""),
        active: !!(diasConCarga?.has(iso) || cargas?.has(iso)),
      });
    }
    return arr;
  }, [diasConCarga, cargas]);

  // Día abierto: por hover/foco o fijado con un toque (tablet).
  const [abierto, setAbierto] = React.useState(null); // { iso, el, fijo }
  const gridRef = React.useRef(null);
  const tipRef = React.useRef(null);
  const ultimoPuntero = React.useRef("mouse");
  const navigate = useNavigate();
  const ir = (carga) => { setAbierto(null); navigate(rutaParte(carga)); };

  // Click en un día: con partes de una sola obra va directo; con varias, fija el
  // tooltip para elegir. En pantalla táctil el primer toque solo muestra el tooltip.
  const clickDia = (d, el, tactil) => {
    const lista = cargas?.get(d.iso) || [];
    const obras = new Set(lista.map((c) => c.proyecto).filter(Boolean));
    const yaFijo = abierto?.iso === d.iso && abierto.fijo;
    if (obras.size === 1 && (!tactil || yaFijo)) {
      const unica = lista.length === 1 ? lista[0] : { ...lista[0], idParte: null };
      return ir(unica);
    }
    setAbierto(yaFijo && !obras.size ? null : { iso: d.iso, el, fijo: true });
  };

  React.useEffect(() => {
    if (!abierto) return;
    const cerrar = () => setAbierto(null);
    const fuera = (e) => { if (!gridRef.current?.contains(e.target) && !tipRef.current?.contains(e.target)) cerrar(); };
    const esc = (e) => { if (e.key === "Escape") cerrar(); };
    window.addEventListener("scroll", cerrar, true);
    window.addEventListener("resize", cerrar);
    document.addEventListener("pointerdown", fuera);
    document.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("scroll", cerrar, true);
      window.removeEventListener("resize", cerrar);
      document.removeEventListener("pointerdown", fuera);
      document.removeEventListener("keydown", esc);
    };
  }, [abierto]);

  const diaAbierto = abierto && days.find((d) => d.iso === abierto.iso);

  return (
    <section className={clsx("card", className)} style={style}>
      <div className="card-head">
        <div className="ch-icon"><Icon name="calendar" size={20} /></div>
        <div><h2>{title}</h2><div className="ch-sub">{subtitle}</div></div>
      </div>
      <div className="heatmap-14" ref={gridRef}>
        {days.map((d) => {
          const n = cargas?.get(d.iso)?.length || 0;
          return (
            <div
              key={d.iso}
              className={clsx("hm-cell", abierto?.iso === d.iso && "hm-cell-open")}
              tabIndex={0}
              aria-label={`${d.iso}: ${d.active ? (n ? `${n} parte${n !== 1 ? "s" : ""}` : "hubo carga de partes") : "sin carga de partes"}`}
              onPointerEnter={(e) => { if (e.pointerType === "mouse") setAbierto((a) => (a?.fijo ? a : { iso: d.iso, el: e.currentTarget })); }}
              onPointerLeave={(e) => { if (e.pointerType === "mouse") setAbierto((a) => (a?.fijo ? a : null)); }}
              onFocus={(e) => setAbierto((a) => (a?.iso === d.iso ? a : { iso: d.iso, el: e.currentTarget }))}
              onBlur={() => setAbierto((a) => (a?.fijo ? a : null))}
              onPointerDown={(e) => { ultimoPuntero.current = e.pointerType; }}
              onClick={(e) => clickDia(d, e.currentTarget, ultimoPuntero.current === "touch")}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); clickDia(d, e.currentTarget, false); } }}
            >
              <div className={clsx("hm-box", d.active ? "hm-on" : "hm-off")}>
                {n > 1 && <span className="hm-count">{n}</span>}
              </div>
              <div className="hm-wd">{d.weekday}</div>
              <div className="hm-day">{d.dayNum}</div>
            </div>
          );
        })}
      </div>
      {diaAbierto && (
        <HeatmapTooltip
          dia={diaAbierto}
          cargas={cargas?.get(diaAbierto.iso) || []}
          nombres={nombres}
          mostrarObra={mostrarObra}
          anchor={abierto.el}
          fijo={!!abierto.fijo}
          onIr={ir}
          ref={tipRef}
        />
      )}
    </section>
  );
}

/* ---------------------------------------------------------- Small bits */
export function Bar({ pct, color }) {
  return (
    <div className="bar-track">
      <div className="bar-fill" style={{ width: Math.min(100, pct) + "%", background: color ? `linear-gradient(90deg, ${color}, ${color})` : undefined }} />
    </div>
  );
}

export function SyncPrompt({ outbox, onSync, onDismiss }) {
  const [syncing, setSyncing] = React.useState(false);
  const handleSync = async () => {
    setSyncing(true);
    await onSync();
  };
  return (
    <>
      <div className="sync-prompt-scrim" onClick={onDismiss} />
      <div className="sync-prompt">
        <div className="sp-icon">
          <Icon name="cloud" size={24} />
        </div>
        <div className="sp-body">
          <h3>Conexión restaurada</h3>
          <p>Tenés <b>{outbox} parte{outbox !== 1 ? "s" : ""}</b> guardado{outbox !== 1 ? "s" : ""} sin sincronizar. ¿Querés enviarlo{outbox !== 1 ? "s" : ""} ahora?</p>
        </div>
        <div className="sp-actions">
          <button className="btn btn-cream btn-sm" onClick={onDismiss} disabled={syncing}>
            Más tarde
          </button>
          <button className="btn btn-gold btn-sm" onClick={handleSync} disabled={syncing}>
            <Icon name="refresh" size={15} style={{ animation: syncing ? "spin 0.7s linear infinite" : "none" }} />
            {syncing ? "Sincronizando…" : `Sincronizar ${outbox} parte${outbox !== 1 ? "s" : ""}`}
          </button>
        </div>
      </div>
    </>
  );
}

export function Kpi({ icon, tint, val, suffix, label, trend }) {
  return (
    <div className="kpi">
      <div className="kpi-ic" style={{ background: tint + "26", color: tint }}><Icon name={icon} size={19} /></div>
      <div className="kpi-val">{val}{suffix && <small>{suffix}</small>}</div>
      <div className="kpi-lbl">{label}</div>
      {trend && <div className="kpi-trend" style={{ color: "#74c074" }}>{trend}</div>}
    </div>
  );
}
