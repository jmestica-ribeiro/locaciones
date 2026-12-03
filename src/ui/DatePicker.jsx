import React from "react";
import { Icon, clsx } from "../components.jsx";
import { Dropdown } from "./Select.jsx";
import { useMediaQuery } from "./useMediaQuery.js";
import {
  DIAS, toISO, fromISO, addDays, addMonths, startOfMonth, todayISO,
  fmtLarga, fmtCorta, nombreMes, diasDelMes, rangoLabel,
} from "./fechas.js";

/* ═══════════════════════════════════════════════════════════════
   Calendario propio (reemplaza <input type="date">).
   Fechas como texto ISO "AAAA-MM-DD" en hora local, igual que el
   resto de la app (fecha_avance).
   - <Calendar>         grilla de un mes, navegable con teclado
   - <DateRangePicker>  rango desde/hasta con atajos
   - <DatePicker>       una sola fecha
   ═══════════════════════════════════════════════════════════════ */

/* ── Grilla de un mes ─────────────────────────────────────────── */
export function Calendar({ month, onMonth, from, to, preview, onHover, onPick, marks, min, max, label }) {
  const [focusIso, setFocusIso] = React.useState(() => from || toISO(startOfMonth(month)));
  const gridRef = React.useRef(null);
  const dias = diasDelMes(month);
  const hoy = todayISO();
  const lo = from && (preview || to) ? [from, preview || to].sort()[0] : from;
  const hi = from && (preview || to) ? [from, preview || to].sort()[1] : to;

  // Si el foco queda fuera del mes visible, se usa el día 1.
  const focusEnMes = dias.some((c) => c.iso === focusIso && c.inMonth);
  const tabIso = focusEnMes ? focusIso : toISO(startOfMonth(month));

  const mover = (iso) => {
    setFocusIso(iso);
    const d = fromISO(iso);
    if (d.getMonth() !== month.getMonth() || d.getFullYear() !== month.getFullYear()) onMonth(startOfMonth(d));
    requestAnimationFrame(() => gridRef.current?.querySelector(`[data-iso="${iso}"]`)?.focus());
  };

  const onKey = (e) => {
    const d = fromISO(tabIso);
    const k = e.key;
    let next = null;
    if (k === "ArrowLeft") next = addDays(d, -1);
    else if (k === "ArrowRight") next = addDays(d, 1);
    else if (k === "ArrowUp") next = addDays(d, -7);
    else if (k === "ArrowDown") next = addDays(d, 7);
    else if (k === "Home") next = addDays(d, -((d.getDay() + 6) % 7));
    else if (k === "End") next = addDays(d, 6 - ((d.getDay() + 6) % 7));
    else if (k === "PageUp") next = new Date(d.getFullYear(), d.getMonth() - 1, Math.min(d.getDate(), 28));
    else if (k === "PageDown") next = new Date(d.getFullYear(), d.getMonth() + 1, Math.min(d.getDate(), 28));
    else if (k === "Enter" || k === " ") { e.preventDefault(); onPick(tabIso); return; }
    if (next) { e.preventDefault(); mover(toISO(next)); }
  };

  return (
    <div className="dp-cal">
      <div className="dp-head">
        <button type="button" className="dp-nav" onClick={() => onMonth(addMonths(month, -1))} aria-label="Mes anterior">
          <Icon name="chevL" size={18} />
        </button>
        <div className="dp-month" aria-live="polite">{nombreMes(month)}</div>
        <button type="button" className="dp-nav" onClick={() => onMonth(addMonths(month, 1))} aria-label="Mes siguiente">
          <Icon name="chevR" size={18} />
        </button>
      </div>
      <div className="dp-grid" role="grid" aria-label={label || nombreMes(month)} ref={gridRef}
        onKeyDown={onKey} onPointerLeave={() => onHover?.(null)}>
        <div className="dp-row dp-dow" role="row">
          {DIAS.map((d) => <div key={d} role="columnheader" className="dp-dow-cell">{d}</div>)}
        </div>
        {Array.from({ length: 6 }, (_, w) => (
          <div className="dp-row" role="row" key={w}>
            {dias.slice(w * 7, w * 7 + 7).map((c) => {
              const disabled = (min && c.iso < min) || (max && c.iso > max);
              const start = lo && c.iso === lo;
              const end = hi && c.iso === hi;
              const inRange = lo && hi && c.iso > lo && c.iso < hi;
              const selected = start || end;
              return (
                <button key={c.iso} type="button" role="gridcell" data-iso={c.iso}
                  tabIndex={c.iso === tabIso ? 0 : -1}
                  aria-selected={!!selected} aria-disabled={disabled || undefined}
                  aria-label={fmtLarga(c.iso) + (marks?.has(c.iso) ? ", tiene partes" : "")}
                  className={clsx("dp-day", !c.inMonth && "out", c.iso === hoy && "today", inRange && "in-range",
                    start && "start", end && "end", selected && "sel", marks?.has(c.iso) && "marked", disabled && "disabled")}
                  onClick={() => { if (!disabled) { setFocusIso(c.iso); onPick(c.iso); } }}
                  onPointerEnter={() => onHover?.(c.iso)}
                  onFocus={() => setFocusIso(c.iso)}>
                  <span>{c.date.getDate()}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Al abrir, el foco va al día activo de la grilla (navegable con flechas). */
function useFocoAlAbrir(open) {
  React.useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() =>
      document.querySelector('.dp-pop .dp-day[tabindex="0"], .sel-sheet.dp-pop .dp-day[tabindex="0"]')?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);
}

/* ── Atajos de rango ──────────────────────────────────────────── */
function atajos() {
  const hoy = new Date();
  const h = toISO(hoy);
  const ini = startOfMonth(hoy);
  const iniAnt = addMonths(hoy, -1);
  return [
    { id: "hoy", label: "Hoy", from: h, to: h },
    { id: "ayer", label: "Ayer", from: toISO(addDays(hoy, -1)), to: toISO(addDays(hoy, -1)) },
    { id: "7", label: "Últimos 7 días", from: toISO(addDays(hoy, -6)), to: h },
    { id: "30", label: "Últimos 30 días", from: toISO(addDays(hoy, -29)), to: h },
    { id: "mes", label: "Este mes", from: toISO(ini), to: h },
    { id: "mesant", label: "Mes anterior", from: toISO(iniAnt), to: toISO(addDays(ini, -1)) },
  ];
}


/* ── Rango desde / hasta ──────────────────────────────────────── */
export function DateRangePicker({ from = "", to = "", onChange, marks, placeholder = "Todas las fechas", size = "md", className, "aria-label": ariaLabel = "Período" }) {
  const [open, setOpen] = React.useState(false);
  const [month, setMonth] = React.useState(() => startOfMonth(fromISO(to || from) || new Date()));
  const [anchor, setAnchor] = React.useState(null); // primer clic de un rango nuevo
  const [hover, setHover] = React.useState(null);
  const triggerRef = React.useRef(null);
  const isSheet = useMediaQuery("(max-width: 639px)");

  const abrir = () => {
    setMonth(startOfMonth(fromISO(to || from) || new Date()));
    setAnchor(null); setHover(null); setOpen(true);
  };
  const cerrar = (devolverFoco = true) => {
    setOpen(false); setAnchor(null); setHover(null);
    if (devolverFoco) triggerRef.current?.focus();
  };

  const pick = (iso) => {
    if (!anchor) {
      setAnchor(iso);
      onChange({ from: iso, to: iso });
    } else {
      const [a, b] = [anchor, iso].sort();
      setAnchor(null);
      onChange({ from: a, to: b });
      cerrar();
    }
  };

  useFocoAlAbrir(open);
  const lista = atajos();
  const activo = lista.find((p) => p.from === from && p.to === to)?.id;
  const label = rangoLabel(from, to);

  return (
    <>
      <button ref={triggerRef} type="button"
        className={clsx("dp-trigger", size === "sm" && "sm", label && "has-value", open && "open", className)}
        aria-haspopup="dialog" aria-expanded={open} aria-label={`${ariaLabel}: ${label || placeholder}`}
        onClick={() => (open ? cerrar() : abrir())}
        onKeyDown={(e) => { if (e.key === "ArrowDown" && !open) { e.preventDefault(); abrir(); } }}>
        <Icon name="calendar" size={16} />
        <span className="dp-trigger-txt">{label || placeholder}</span>
        {label && (
          <span className="dp-clear" role="button" tabIndex={-1} aria-label="Quitar fechas"
            onClick={(e) => { e.stopPropagation(); onChange({ from: "", to: "" }); }}>
            <Icon name="x" size={14} />
          </span>
        )}
      </button>
      <Dropdown open={open} triggerRef={triggerRef} onClose={cerrar} sheet={isSheet}
        title="Elegir período" minWidth={520} maxH={460} className="dp-pop">
        <div className="dp-body" role="dialog" aria-label="Elegir período"
          onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); cerrar(); } }}>
          <div className="dp-presets" role="group" aria-label="Atajos">
            {lista.map((p) => (
              <button key={p.id} type="button" className={clsx("dp-preset", activo === p.id && "on")}
                onClick={() => { onChange({ from: p.from, to: p.to }); cerrar(); }}>
                {p.label}
              </button>
            ))}
            <button type="button" className={clsx("dp-preset", !from && !to && "on")}
              onClick={() => { onChange({ from: "", to: "" }); cerrar(); }}>
              Todas
            </button>
          </div>
          <div className="dp-main">
            <Calendar month={month} onMonth={setMonth} from={anchor || from} to={anchor ? null : to}
              preview={anchor ? hover : null} onHover={anchor ? setHover : undefined}
              onPick={pick} marks={marks} />
            <div className="dp-foot">
              <span className="dp-hint">
                {anchor ? "Elegí el día final del período" : label ? `Período: ${label}` : "Elegí el primer día"}
              </span>
              <button type="button" className="btn btn-gold btn-sm" onClick={() => cerrar()}>Listo</button>
            </div>
          </div>
        </div>
      </Dropdown>
    </>
  );
}

/* ── Una sola fecha ───────────────────────────────────────────── */
export function DatePicker({ value = "", onChange, marks, min, max, placeholder = "Elegir fecha", className, "aria-label": ariaLabel = "Fecha" }) {
  const [open, setOpen] = React.useState(false);
  const [month, setMonth] = React.useState(() => startOfMonth(fromISO(value) || new Date()));
  const triggerRef = React.useRef(null);
  const isSheet = useMediaQuery("(max-width: 639px)");
  const cerrar = (foco = true) => { setOpen(false); if (foco) triggerRef.current?.focus(); };
  useFocoAlAbrir(open);

  return (
    <>
      <button ref={triggerRef} type="button" className={clsx("dp-trigger", value && "has-value", open && "open", className)}
        aria-haspopup="dialog" aria-expanded={open} aria-label={`${ariaLabel}: ${value ? fmtLarga(value) : placeholder}`}
        onClick={() => { if (open) cerrar(); else { setMonth(startOfMonth(fromISO(value) || new Date())); setOpen(true); } }}>
        <Icon name="calendar" size={16} />
        <span className="dp-trigger-txt">{value ? fmtCorta(value) : placeholder}</span>
      </button>
      <Dropdown open={open} triggerRef={triggerRef} onClose={cerrar} sheet={isSheet}
        title={ariaLabel} minWidth={300} maxH={420} className="dp-pop dp-single">
        <div className="dp-body" role="dialog" aria-label={ariaLabel}
          onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); cerrar(); } }}>
          <div className="dp-main">
            <Calendar month={month} onMonth={setMonth} from={value} to={value} marks={marks} min={min} max={max}
              onPick={(iso) => { onChange(iso); cerrar(); }} />
            <div className="dp-foot">
              <button type="button" className="btn btn-cream btn-sm" onClick={() => { onChange(todayISO()); cerrar(); }}>Hoy</button>
            </div>
          </div>
        </div>
      </Dropdown>
    </>
  );
}
