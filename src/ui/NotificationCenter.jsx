/* ============================================================
   Centro de notificaciones in-app.

   <NotificationCenter source={useNotifications(userId)} onOpenItem={(n) => …} />

   `source` es la interfaz de datos (hoy: hooks/useNotifications.js, conectado
   a la tabla Notificaciones con realtime). Cualquier fuente que exponga
   { items, unreadCount, loading, error, refresh, markRead(id), markAllRead() }
   sirve; cada item: { id, titulo, mensaje, tipo, created_at, leida }.

   Desktop: popover anclado a la campana. Móvil (< 640px): bottom sheet.
   ============================================================ */
import React from 'react';
import { createPortal } from 'react-dom';
import { Icon, clsx, timeAgo } from '../components.jsx';
import { useMediaQuery } from './useMediaQuery.js';

const TIPO_ICON = { npt: "alert", parte_cargado: "report" };

function groupByDay(items) {
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const ayer = new Date(hoy); ayer.setDate(ayer.getDate() - 1);
  const groups = { Hoy: [], Ayer: [], Anteriores: [] };
  items.forEach((n) => {
    const d = new Date(n.created_at);
    (d >= hoy ? groups.Hoy : d >= ayer ? groups.Ayer : groups.Anteriores).push(n);
  });
  return Object.entries(groups).filter(([, list]) => list.length);
}

export function NotificationCenter({ source, onOpenItem }) {
  const { items = [], unreadCount = 0, loading, error, refresh, markRead, markAllRead } = source || {};
  const [open, setOpen] = React.useState(false);
  const isSheet = useMediaQuery("(max-width: 639px)");
  const btnRef = React.useRef(null);
  const panelRef = React.useRef(null);

  // Animación sutil del badge cuando llega una nueva
  const [bump, setBump] = React.useState(false);
  const prev = React.useRef(unreadCount);
  React.useEffect(() => {
    if (unreadCount > prev.current) { setBump(true); const t = setTimeout(() => setBump(false), 600); prev.current = unreadCount; return () => clearTimeout(t); }
    prev.current = unreadCount;
  }, [unreadCount]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === "Escape") { setOpen(false); btnRef.current?.focus(); } };
    const onDown = (e) => {
      if (isSheet) return;
      if (panelRef.current?.contains(e.target) || btnRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    requestAnimationFrame(() => panelRef.current?.focus());
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown); };
  }, [open, isSheet]);

  const openItem = (n) => {
    if (!n.leida) markRead?.(n.id);
    if (onOpenItem) { setOpen(false); onOpenItem(n); }
  };

  const panel = (
    <div ref={panelRef} tabIndex={-1} className={clsx("nc-panel", isSheet && "sheet")} role="dialog" aria-label="Notificaciones">
      {isSheet && <div className="sheet-grab" aria-hidden="true" />}
      <div className="nc-head">
        <div className="nc-title">Notificaciones{unreadCount > 0 && <span className="nc-count">{unreadCount}</span>}</div>
        {unreadCount > 0 && <button type="button" className="nc-link" onClick={markAllRead}>Marcar todas como leídas</button>}
        {isSheet && <button type="button" className="nc-close" aria-label="Cerrar" onClick={() => setOpen(false)}><Icon name="x" size={18} /></button>}
      </div>
      <div className="nc-body">
        {loading && items.length === 0 ? (
          <div className="nc-skel" aria-busy="true" aria-label="Cargando">
            {[0, 1, 2].map((i) => <div key={i} className="nc-skel-row"><span /><div><i /><i /></div></div>)}
          </div>
        ) : error && items.length === 0 ? (
          <div className="nc-state">
            <Icon name="alert" size={28} />
            <b>No se pudieron cargar</b>
            <span>{error}</span>
            <button type="button" className="btn btn-cream btn-sm" onClick={refresh}><Icon name="refresh" size={14} /> Reintentar</button>
          </div>
        ) : items.length === 0 ? (
          <div className="nc-state">
            <Icon name="inbox" size={28} />
            <b>Estás al día</b>
            <span>Acá vas a ver los partes cargados y los tiempos no productivos.</span>
          </div>
        ) : (
          groupByDay(items).map(([label, list]) => (
            <section key={label} className="nc-group" aria-label={label}>
              <div className="nc-group-label">{label}</div>
              <ul>
                {list.map((n) => (
                  <li key={n.id}>
                    <button type="button" className={clsx("nc-item", !n.leida && "unread")} onClick={() => openItem(n)}>
                      <span className={clsx("nc-ic", n.tipo === "npt" && "npt")} aria-hidden="true"><Icon name={TIPO_ICON[n.tipo] || "inbox"} size={16} /></span>
                      <span className="nc-text">
                        <span className="nc-item-title">{n.titulo}</span>
                        <span className="nc-item-msg">{n.mensaje}</span>
                        <span className="nc-item-time">{timeAgo(n.created_at)}</span>
                      </span>
                      {!n.leida && <span className="nc-dot" aria-label="No leída" />}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  );

  return (
    <div className="nc">
      <button
        ref={btnRef}
        type="button"
        className="icon-btn"
        aria-label={unreadCount ? `Notificaciones, ${unreadCount} sin leer` : "Notificaciones"}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="bell" size={19} />
        {unreadCount > 0 && <span className={clsx("nc-badge", bump && "bump")}>{unreadCount > 9 ? "9+" : unreadCount}</span>}
      </button>
      {open && (isSheet
        ? createPortal(
            <div className="sheet-scrim" onPointerDown={(e) => e.target === e.currentTarget && setOpen(false)}>{panel}</div>,
            document.body)
        : panel)}
    </div>
  );
}
