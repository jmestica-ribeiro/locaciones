/* ============================================================
   Toasts — sistema global de feedback.

   <ToastProvider position="auto"> en la raíz y useToast() (ui/toastContext.js) donde haga falta:

     const toast = useToast();
     toast.show("Mensaje neutro");
     toast.success("Etapa guardada");
     toast.error("No se pudo guardar", { description: err.message });
     toast.info("Sincronizando…", { action: { label: "Ver", onClick: () => … } });
     const id = toast.loading("Subiendo fotos…");
     toast.update(id, { type: "success", title: "Fotos subidas" });
     toast.dismiss(id);
     toast.promise(guardar(), {
       loading: "Guardando…",
       success: (r) => `Guardado ${r.id}`,
       error: (e) => e.message,
     });

   Opciones: { description, action: { label, onClick }, duration (ms | Infinity), id }
   Duraciones: éxito/info 4s · warning 6s · error 8s · con acción 8s · loading persistente.
   Se pausa con hover, foco o pestaña oculta. Swipe para descartar en táctil.
   ============================================================ */
import React from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../components.jsx';
import { ToastCtx } from './toastContext.js';


const DURATION = { success: 4000, info: 4000, warning: 6000, error: 8000, loading: Infinity };
const MAX_VISIBLE = 3;
let seq = 0;

export function ToastProvider({ children, position = "auto" }) {
  const [toasts, setToasts] = React.useState([]);

  const dismiss = React.useCallback((id) => {
    setToasts((ts) => ts.map((t) => (id === undefined || t.id === id) ? { ...t, leaving: true } : t));
    setTimeout(() => setToasts((ts) => ts.filter((t) => !(id === undefined || t.id === id) || !t.leaving)), 220);
  }, []);

  const push = React.useCallback((type, title, opts = {}) => {
    const id = opts.id ?? `t${++seq}`;
    const t = {
      id, type, title,
      description: opts.description,
      action: opts.action,
      duration: opts.duration ?? (opts.action ? Math.max(DURATION[type], 8000) : DURATION[type]),
      createdAt: Date.now(),
    };
    setToasts((ts) => {
      const exists = ts.some((x) => x.id === id);
      return exists ? ts.map((x) => x.id === id ? { ...x, ...t, leaving: false } : x) : [...ts, t];
    });
    return id;
  }, []);

  const update = React.useCallback((id, patch) => {
    setToasts((ts) => ts.map((t) => {
      if (t.id !== id) return t;
      const type = patch.type ?? t.type;
      return { ...t, ...patch, type, duration: patch.duration ?? DURATION[type], createdAt: Date.now() };
    }));
  }, []);

  const api = React.useMemo(() => {
    const resolve = (m, v) => typeof m === "function" ? m(v) : m;
    return {
      show: (title, opts) => push("info", title, opts),
      success: (title, opts) => push("success", title, opts),
      error: (title, opts) => push("error", title, opts),
      warning: (title, opts) => push("warning", title, opts),
      info: (title, opts) => push("info", title, opts),
      loading: (title, opts) => push("loading", title, opts),
      update,
      dismiss,
      promise: (promise, msgs = {}) => {
        const id = push("loading", msgs.loading || "Procesando…");
        Promise.resolve(promise).then(
          (v) => update(id, { type: "success", title: resolve(msgs.success, v) || "Listo" }),
          (e) => update(id, { type: "error", title: resolve(msgs.error, e) || "Algo salió mal" }),
        );
        return promise;
      },
    };
  }, [push, update, dismiss]);

  return (
    <ToastCtx.Provider value={api}>
      {children}
      {createPortal(<ToastViewport toasts={toasts} dismiss={dismiss} position={position} />, document.body)}
    </ToastCtx.Provider>
  );
}

const ICONS = { success: "checkCircle", error: "alert", warning: "alert", info: "inbox", loading: "refresh" };

function ToastViewport({ toasts, dismiss, position }) {
  const [expanded, setExpanded] = React.useState(false);
  const [hidden, setHidden] = React.useState(document.hidden);
  React.useEffect(() => {
    const h = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", h);
    return () => document.removeEventListener("visibilitychange", h);
  }, []);

  const visible = toasts.slice(-MAX_VISIBLE);
  const paused = expanded || hidden;
  const polite = visible.filter((t) => t.type !== "error");
  const assertive = visible.filter((t) => t.type === "error");

  const render = (list) => list.map((t) => {
    const depth = visible.length - 1 - visible.indexOf(t); // 0 = el más nuevo
    return <ToastItem key={t.id} t={t} depth={depth} expanded={expanded} paused={paused} onDismiss={() => dismiss(t.id)} />;
  });

  return (
    <div
      className={`toast-viewport pos-${position}${expanded ? " expanded" : ""}`}
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      onFocus={() => setExpanded(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setExpanded(false); }}
    >
      <ol className="toast-stack" aria-live="polite" aria-relevant="additions text" role="region" aria-label="Notificaciones">{render(polite)}</ol>
      <ol className="toast-stack" aria-live="assertive" role="region" aria-label="Errores">{render(assertive)}</ol>
    </div>
  );
}

function ToastItem({ t, depth, expanded, paused, onDismiss }) {
  const ref = React.useRef(null);
  const [focused, setFocused] = React.useState(false);
  const remaining = React.useRef(t.duration);
  const startedAt = React.useRef(0);
  const drag = React.useRef(null);
  const [dx, setDx] = React.useState(0);
  const [dragging, setDragging] = React.useState(false);

  // Reinicia el contador cuando el toast se actualiza (p. ej. loading → success)
  React.useEffect(() => { remaining.current = t.duration; startedAt.current = Date.now(); }, [t.createdAt, t.duration]);

  React.useEffect(() => {
    if (t.leaving || !isFinite(remaining.current)) return;
    if (paused || focused) return; // el cleanup anterior ya descontó lo transcurrido
    startedAt.current = Date.now();
    const timer = setTimeout(onDismiss, Math.max(remaining.current, 0));
    return () => { clearTimeout(timer); remaining.current -= Date.now() - startedAt.current; };
  }, [paused, focused, t.leaving, t.createdAt, onDismiss]);

  // Swipe horizontal para descartar
  const onPointerDown = (e) => {
    if (e.pointerType === "mouse" || e.target.closest("button")) return;
    drag.current = { x: e.clientX, t: Date.now() };
    setDragging(true);
    ref.current?.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e) => { if (drag.current) setDx(e.clientX - drag.current.x); };
  const onPointerUp = (e) => {
    if (!drag.current) return;
    const dist = e.clientX - drag.current.x;
    const vel = Math.abs(dist) / Math.max(Date.now() - drag.current.t, 1);
    drag.current = null;
    setDragging(false);
    if (Math.abs(dist) > 90 || vel > 0.6) { setDx(Math.sign(dist) * 420); onDismiss(); }
    else setDx(0);
  };

  const stacked = !expanded && depth > 0;
  const style = {
    "--depth": depth,
    transform: dx ? `translateX(${dx}px)` : undefined,
    opacity: dx ? Math.max(1 - Math.abs(dx) / 260, 0) : undefined,
    transition: dragging ? "none" : undefined,
  };

  return (
    <li
      ref={ref}
      className={`toast-item t-${t.type}${t.leaving ? " leaving" : ""}${stacked ? " stacked" : ""}`}
      style={style}
      role={t.type === "error" ? "alert" : "status"}
      tabIndex={0}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onKeyDown={(e) => { if (e.key === "Escape") onDismiss(); }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => { drag.current = null; setDragging(false); setDx(0); }}
    >
      <span className="toast-ic" aria-hidden="true">
        <Icon name={ICONS[t.type]} size={20} style={t.type === "loading" ? { animation: "spin 0.8s linear infinite" } : undefined} />
      </span>
      <div className="toast-text">
        <div className="toast-title">{t.title}</div>
        {t.description && <div className="toast-desc">{t.description}</div>}
      </div>
      {t.action && (
        <button type="button" className="toast-action" onClick={() => { t.action.onClick?.(); onDismiss(); }}>
          {t.action.label}
        </button>
      )}
      <button type="button" className="toast-close" aria-label="Cerrar" onClick={onDismiss}>
        <Icon name="x" size={16} />
      </button>
    </li>
  );
}
