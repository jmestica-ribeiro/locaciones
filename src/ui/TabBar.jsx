/* Navegación inferior para móvil (< 768px). En tablet/desktop la reemplaza la sidebar.
   Las secciones secundarias (Gestión industrial, Administración) viven en la hoja "Más". */
import React from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import { Icon, clsx, NAV } from '../components.jsx';
import { GESTION_INDUSTRIAL, giPath } from '../gestionIndustrial.js';

export function TabBar({ isAdmin, outbox, isOnline, lastSync }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [more, setMore] = React.useState(false);

  const isOn = (path) => pathname === path || (path === "/proyectos" && pathname.startsWith("/proyectos"));
  const moreActive = pathname.startsWith("/gestion-industrial") || pathname.startsWith("/configuracion");
  const go = (path) => { setMore(false); navigate(path); };

  React.useEffect(() => {
    if (!more) return;
    const h = (e) => e.key === "Escape" && setMore(false);
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [more]);

  return (
    <>
      <nav className="tabbar" aria-label="Navegación principal">
        {NAV.filter((n) => !n.wip).map((n) => (
          <button key={n.id} type="button" className={clsx("tab-item", isOn(n.path) && "on")}
            aria-current={isOn(n.path) ? "page" : undefined} onClick={() => go(n.path)}>
            <Icon name={n.icon} size={22} />
            <span>{n.label}</span>
            {n.path === "/proyectos" && outbox > 0 && <span className="tab-badge">{outbox}</span>}
          </button>
        ))}
        <button type="button" className={clsx("tab-item", (moreActive || more) && "on")} aria-expanded={more} onClick={() => setMore(true)}>
          <Icon name="layers" size={22} />
          <span>Más</span>
        </button>
      </nav>

      {more && createPortal(
        <div className="sheet-scrim" onPointerDown={(e) => e.target === e.currentTarget && setMore(false)}>
          <div className="sheet more-sheet" role="dialog" aria-modal="true" aria-label="Más secciones">
            <div className="sheet-grab" aria-hidden="true" />
            <div className="more-body">
              <div className="more-label">Gestión industrial</div>
              {GESTION_INDUSTRIAL.flatMap((g) => g.items.map((s) => {
                const path = giPath(g.id, s.id);
                return (
                  <button key={path} type="button" className={clsx("more-item", pathname === path && "on")} onClick={() => go(path)}>
                    <Icon name={g.icon} size={20} /> {s.label} <small>{g.label}</small>
                  </button>
                );
              }))}
              {isAdmin && (
                <>
                  <div className="more-label">Administración</div>
                  <button type="button" className={clsx("more-item", pathname === "/configuracion" && "on")} onClick={() => go("/configuracion")}>
                    <Icon name="settings" size={20} /> Configuración
                  </button>
                  <button type="button" className={clsx("more-item", pathname === "/configuracion/correos" && "on")} onClick={() => go("/configuracion/correos")}>
                    <Icon name="inbox" size={20} /> Correos de partes
                  </button>
                  <button type="button" className={clsx("more-item", pathname === "/configuracion/resumen-diario" && "on")} onClick={() => go("/configuracion/resumen-diario")}>
                    <Icon name="report" size={20} /> Resumen diario
                  </button>
                </>
              )}
              <div className={clsx("more-status", !isOnline && "off")}>
                <span className="dot" />
                {isOnline ? (lastSync ? `Conectado · sync ${lastSync}` : "Conectado") : `Sin conexión${outbox ? ` · ${outbox} pendiente${outbox !== 1 ? "s" : ""}` : ""}`}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
