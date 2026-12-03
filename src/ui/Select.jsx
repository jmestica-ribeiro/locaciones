/* ============================================================
   Select · Combobox · MultiSelect — desplegables custom accesibles
   (patrón ARIA listbox / combobox), sin dependencias.

   Opciones: strings u objetos
     { value, label, description?, icon?, disabled?, group? }
     { type: "separator" }
   Las opciones con `group` se agrupan con encabezado, en el orden en que aparecen.

   <Select value={v} onChange={setV} options={["A", "B"]} placeholder="Elegí…" />
   <Select defaultValue="A" name="campo" options={opts} />          // no controlado + submit nativo
   <Select options={muchas} searchable />                           // = Combobox
   <Combobox value={v} onChange={setV} options={muchas} />
   <MultiSelect value={arr} onChange={setArr} options={opts} />
   <Select value={v} onChange={setV} options={fases} onCreate={async (txt) => (await crear(txt)).nombre} />
     // creatable: con texto que no coincide aparece "Crear “…”"; lo que devuelve onCreate queda seleccionado

   Props comunes: placeholder, disabled, invalid, size ("md" | "sm"), name, id,
   allowEmpty (agrega la opción vacía con el placeholder), emptyText, className,
   "aria-label", "aria-labelledby".
   El menú va en un portal (no lo corta ningún overflow), se abre hacia arriba
   si no hay lugar abajo y se reposiciona con scroll/resize. En pantallas < 640px
   se abre como bottom sheet con opciones grandes.
   ============================================================ */
import React from 'react';
import { createPortal } from 'react-dom';
import { Icon, clsx } from '../components.jsx';
import { useMediaQuery } from './useMediaQuery.js';

function normalize(options) {
  return (options || []).map((o) =>
    typeof o === "string" || typeof o === "number"
      ? { value: String(o), label: String(o) }
      : o.type === "separator" ? o : { ...o, value: o.value, label: o.label ?? String(o.value) });
}

const sameVal = (a, b) => String(a ?? "") === String(b ?? "");

/* ── Posicionamiento del popover ─────────────────────────────── */
function usePopoverPosition(open, triggerRef, menuRef, minWidth = 200, maxH = 320) {
  const [pos, setPos] = React.useState(null);
  React.useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const t = triggerRef.current?.getBoundingClientRect();
      if (!t) return;
      const vh = window.innerHeight, vw = window.innerWidth, gap = 6, margin = 8;
      const menuH = Math.min(menuRef.current?.scrollHeight || maxH, maxH);
      const below = vh - t.bottom - margin, above = t.top - margin;
      const up = below < Math.min(menuH, 220) && above > below;
      const width = Math.min(Math.max(t.width, minWidth), vw - margin * 2);
      const left = Math.min(Math.max(t.left, margin), vw - width - margin);
      setPos({
        left, width,
        top: up ? undefined : t.bottom + gap,
        bottom: up ? vh - t.top + gap : undefined,
        maxHeight: Math.max((up ? above : below) - gap, 140),
        up,
      });
    };
    place();
    const raf = () => requestAnimationFrame(place);
    window.addEventListener("resize", raf);
    window.addEventListener("scroll", raf, true);
    return () => { window.removeEventListener("resize", raf); window.removeEventListener("scroll", raf, true); };
  }, [open, triggerRef, menuRef, minWidth, maxH]);
  return open ? pos : null;
}

/* ── Núcleo compartido ───────────────────────────────────────── */
// Filtra por texto y, si `createLabel` existe, agrega al final la opción "Crear …"
function filterItems(all, query, createLabel) {
  const q = query.trim().toLowerCase();
  let list = q
    ? all.filter((o) => o.type !== "separator" && (`${o.label} ${o.description || ""} ${o.group || ""}`).toLowerCase().includes(q))
    : all;
  if (createLabel && q && !all.some((o) => o.type !== "separator" && !o.placeholder && String(o.label).toLowerCase() === q)) {
    list = [...list, { value: "__create__", label: createLabel(query.trim()), icon: "plus", create: true }];
  }
  return list;
}

function useSelectCore({ options, multiple, searchable, isSelected, onPick, onCreate, createLabel, open, setOpenRaw, triggerRef }) {
  const all = React.useMemo(() => normalize(options), [options]);
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(-1);
  const typeahead = React.useRef({ s: "", t: 0 });

  const items = React.useMemo(() => filterItems(all, query, onCreate ? createLabel : null), [all, query, onCreate, createLabel]);
  const selectable = items.map((o, i) => (o.type === "separator" || o.disabled ? -1 : i)).filter((i) => i >= 0);

  const move = (dir) => {
    if (!selectable.length) return;
    const pos = selectable.indexOf(active);
    const next = pos < 0 ? (dir > 0 ? 0 : selectable.length - 1) : Math.min(Math.max(pos + dir, 0), selectable.length - 1);
    setActive(selectable[next]);
  };

  // Abrir: la opción activa arranca en la seleccionada. Cerrar: limpia la búsqueda.
  const setOpen = (v) => {
    const next = typeof v === "function" ? v(open) : v;
    if (next && !open) {
      const sel = all.findIndex((o) => o.type !== "separator" && isSelected(o.value));
      const first = all.findIndex((o) => o.type !== "separator" && !o.disabled);
      setActive(sel >= 0 ? sel : first);
    }
    if (!next) setQuery("");
    setOpenRaw(next);
  };
  const search = (q) => {
    setQuery(q);
    const list = filterItems(all, q, onCreate ? createLabel : null);
    setActive(list.findIndex((o) => o.type !== "separator" && !o.disabled));
  };

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const choose = (o) => {
    if (!o || o.type === "separator" || o.disabled) return;
    if (o.create) { onCreate(query.trim()); close(); return; }
    onPick(o.value);
    if (!multiple) close();
  };

  const onKeyDown = (e) => {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); setOpen(true); }
      return;
    }
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); move(1); break;
      case "ArrowUp": e.preventDefault(); move(-1); break;
      case "Home": if (!searchable) { e.preventDefault(); setActive(selectable[0] ?? -1); } break;
      case "End": if (!searchable) { e.preventDefault(); setActive(selectable[selectable.length - 1] ?? -1); } break;
      case "Enter": e.preventDefault(); choose(items[active]); break;
      case " ": if (!searchable) { e.preventDefault(); choose(items[active]); } break;
      case "Escape": e.preventDefault(); e.stopPropagation(); close(); break;
      case "Tab": close(false); break;
      default:
        // type-ahead (solo sin buscador)
        if (!searchable && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const now = Date.now();
          const ta = typeahead.current;
          ta.s = now - ta.t > 600 ? e.key.toLowerCase() : ta.s + e.key.toLowerCase();
          ta.t = now;
          const start = selectable.indexOf(active);
          const order = [...selectable.slice(start + 1), ...selectable.slice(0, start + 1)];
          const hit = order.find((i) => items[i].label.toLowerCase().startsWith(ta.s));
          if (hit !== undefined) setActive(hit);
        }
    }
  };

  return { all, items, query, search, active, setActive, onKeyDown, choose, close, setOpen };
}

/* ── Lista de opciones ───────────────────────────────────────── */
function OptionList({ listId, items, active, setActive, isSelected, choose, multiple, emptyText, labelledBy }) {
  const listRef = React.useRef(null);
  React.useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  let lastGroup;
  const rendered = [];
  items.forEach((o, i) => {
    if (o.type === "separator") { rendered.push(<li key={`sep${i}`} role="separator" className="sel-sep" />); return; }
    if (o.group && o.group !== lastGroup) {
      rendered.push(<li key={`g${i}`} role="presentation" className="sel-group">{o.group}</li>);
    }
    lastGroup = o.group;
    const sel = isSelected(o.value);
    rendered.push(
      <li
        key={`${o.value}-${i}`}
        id={`${listId}-o${i}`}
        data-idx={i}
        role="option"
        aria-selected={sel}
        aria-disabled={o.disabled || undefined}
        className={clsx("sel-opt", sel && "sel", i === active && "active", o.disabled && "disabled", o.placeholder && "ph", o.create && "create")}
        onPointerMove={() => !o.disabled && i !== active && setActive(i)}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => choose(o)}
      >
        {multiple && <span className={clsx("sel-check-box", sel && "on")} aria-hidden="true">{sel && <Icon name="check" size={12} />}</span>}
        {o.icon && <span className="sel-opt-ic" aria-hidden="true">{typeof o.icon === "string" ? <Icon name={o.icon} size={16} /> : o.icon}</span>}
        <span className="sel-opt-text">
          <span className="sel-opt-label">{o.label}</span>
          {o.description && <span className="sel-opt-desc">{o.description}</span>}
        </span>
        {!multiple && sel && !o.placeholder && <Icon name="check" size={16} />}
      </li>
    );
  });

  return (
    <ul ref={listRef} id={listId} role="listbox" aria-multiselectable={multiple || undefined} aria-labelledby={labelledBy} className="sel-list">
      {rendered.length ? rendered : <li className="sel-empty" role="presentation">{emptyText}</li>}
    </ul>
  );
}

/* ── Contenedor: popover (desktop) o sheet (móvil) ───────────── */
/** Popover anclado a un disparador (o sheet en móvil). Exportado para otros controles, como el calendario. */
export function Dropdown({ open, triggerRef, onClose, children, title, sheet, minWidth, maxH, className }) {
  const menuRef = React.useRef(null);
  const pos = usePopoverPosition(open && !sheet, triggerRef, menuRef, minWidth, maxH);

  React.useEffect(() => {
    if (!open || sheet) return;
    const h = (e) => {
      if (menuRef.current?.contains(e.target) || triggerRef.current?.contains(e.target)) return;
      onClose(false);
    };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, [open, sheet, onClose, triggerRef]);

  if (!open) return null;
  if (sheet) {
    return createPortal(
      <div className="sheet-scrim sel-sheet-scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose(true)}>
        <div className={clsx("sheet sel-sheet", className)} role="dialog" aria-modal="true" aria-label={title || "Elegir opción"}>
          <div className="sheet-grab" aria-hidden="true" />
          {title && <div className="sheet-title">{title}</div>}
          {children}
        </div>
      </div>,
      document.body
    );
  }
  return createPortal(
    <div
      ref={menuRef}
      className={clsx("sel-pop", pos?.up && "up", className)}
      style={pos ? { left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxHeight } : { visibility: "hidden", top: 0, left: 0 }}
    >
      {children}
    </div>,
    document.body
  );
}

/* ── Select (y Combobox con `searchable`) ────────────────────── */
export function Select({
  value: valueProp, defaultValue = "", onChange, options, placeholder = "— Seleccionar —",
  allowEmpty = false, searchable, disabled, invalid, bad, size = "md", name, id, className,
  emptyText = "Sin resultados", title, onCreate, createLabel = (q) => `Crear “${q}”`, ...aria
}) {
  const controlled = valueProp !== undefined;
  const [inner, setInner] = React.useState(defaultValue);
  const value = controlled ? valueProp : inner;
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef(null);
  const listId = React.useId();
  const isSheet = useMediaQuery("(max-width: 639px)");

  const opts = React.useMemo(() => {
    const n = normalize(options);
    return allowEmpty ? [{ value: "", label: placeholder, placeholder: true }, ...n] : n;
  }, [options, allowEmpty, placeholder]);
  const isSearch = !!onCreate || (searchable ?? opts.filter((o) => o.type !== "separator").length > 8);
  const [creating, setCreating] = React.useState(false);

  const pick = (v) => { if (!controlled) setInner(v); onChange?.(v); };
  // onCreate(texto) puede ser async y devolver el valor a seleccionar
  const create = async (text) => {
    setCreating(true);
    try { const v = await onCreate(text); if (v !== undefined && v !== null) pick(v); }
    finally { setCreating(false); }
  };
  const core = useSelectCore({
    options: opts, searchable: isSearch, isSelected: (v) => sameVal(v, value),
    onPick: pick, onCreate: onCreate ? create : null, createLabel, open, setOpenRaw: setOpen, triggerRef,
  });
  const current = core.all.find((o) => o.type !== "separator" && sameVal(o.value, value) && !o.placeholder);
  const activeId = core.active >= 0 ? `${listId}-o${core.active}` : undefined;

  const list = (
    <OptionList listId={listId} items={core.items} active={core.active} setActive={core.setActive}
      isSelected={(v) => sameVal(v, value)} choose={core.choose} emptyText={emptyText} labelledBy={aria["aria-labelledby"]} />
  );

  return (
    <div className={clsx("sel", `sel-${size}`, open && "open", disabled && "disabled", className)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={clsx("sel-trigger", (invalid || bad) && "bad", !current && "ph")}
        disabled={disabled || creating}
        aria-busy={creating || undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && !isSearch && !isSheet ? activeId : undefined}
        aria-invalid={invalid || bad || undefined}
        aria-label={aria["aria-label"]}
        aria-labelledby={aria["aria-labelledby"]}
        onClick={() => core.setOpen(!open)}
        onKeyDown={isSearch && open ? undefined : core.onKeyDown}
      >
        {current?.icon && <span className="sel-opt-ic">{typeof current.icon === "string" ? <Icon name={current.icon} size={16} /> : current.icon}</span>}
        <span className="sel-value">{creating ? "Creando…" : current ? current.label : placeholder}</span>
        <Icon name={creating ? "refresh" : "chevDown"} size={16} className={creating ? "spin" : undefined} />
      </button>
      {name && <input type="hidden" name={name} value={value ?? ""} />}
      <Dropdown open={open} triggerRef={triggerRef} onClose={core.close} sheet={isSheet} title={title || aria["aria-label"]}>
        {isSearch && <SearchBox core={core} listId={listId} activeId={activeId} />}
        {list}
      </Dropdown>
    </div>
  );
}

export const Combobox = (props) => <Select searchable {...props} />;

function SearchBox({ core, listId, activeId }) {
  return (
    <div className="sel-search">
      <Icon name="search" size={16} />
      <input
        autoFocus
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        placeholder="Buscar…"
        value={core.query}
        onChange={(e) => core.search(e.target.value)}
        onKeyDown={core.onKeyDown}
      />
    </div>
  );
}

/* ── MultiSelect ─────────────────────────────────────────────── */
export function MultiSelect({
  value: valueProp, defaultValue = [], onChange, options, placeholder = "— Seleccionar —",
  searchable, disabled, invalid, size = "md", name, id, className, emptyText = "Sin resultados", title, ...aria
}) {
  const controlled = valueProp !== undefined;
  const [inner, setInner] = React.useState(defaultValue);
  const value = (controlled ? valueProp : inner) || [];
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef(null);
  const listId = React.useId();
  const isSheet = useMediaQuery("(max-width: 639px)");
  const opts = React.useMemo(() => normalize(options), [options]);
  const isSearch = searchable ?? opts.length > 8;
  const has = (v) => value.some((x) => sameVal(x, v));

  const set = (next) => { if (!controlled) setInner(next); onChange?.(next); };
  const toggle = (v) => set(has(v) ? value.filter((x) => !sameVal(x, v)) : [...value, v]);
  const core = useSelectCore({ options: opts, multiple: true, searchable: isSearch, isSelected: has, onPick: toggle, open, setOpenRaw: setOpen, triggerRef });
  const chosen = opts.filter((o) => o.type !== "separator" && has(o.value));
  const activeId = core.active >= 0 ? `${listId}-o${core.active}` : undefined;

  return (
    <div className={clsx("sel", "msel", `sel-${size}`, open && "open", disabled && "disabled", className)}>
      <div
        ref={triggerRef}
        id={id}
        role="button"
        tabIndex={disabled ? -1 : 0}
        className={clsx("sel-trigger", invalid && "bad", !chosen.length && "ph")}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && !isSearch && !isSheet ? activeId : undefined}
        aria-disabled={disabled || undefined}
        aria-label={aria["aria-label"]}
        aria-labelledby={aria["aria-labelledby"]}
        onClick={() => !disabled && core.setOpen(!open)}
        onKeyDown={(e) => {
          if (disabled || (isSearch && open)) return;
          if (e.key === "Backspace" && chosen.length) { set(value.slice(0, -1)); return; }
          core.onKeyDown(e);
        }}
      >
        <span className="msel-chips">
          {chosen.length === 0 && <span className="sel-value">{placeholder}</span>}
          {chosen.map((o) => (
            <span key={o.value} className="msel-chip">
              {o.label}
              <button type="button" tabIndex={-1} aria-label={`Quitar ${o.label}`}
                onClick={(e) => { e.stopPropagation(); toggle(o.value); }}>
                <Icon name="x" size={12} />
              </button>
            </span>
          ))}
        </span>
        <Icon name="chevDown" size={16} />
      </div>
      {name && value.map((v) => <input key={v} type="hidden" name={name} value={v} />)}
      <Dropdown open={open} triggerRef={triggerRef} onClose={core.close} sheet={isSheet} title={title || aria["aria-label"]}>
        {isSearch && <SearchBox core={core} listId={listId} activeId={activeId} />}
        <OptionList listId={listId} items={core.items} active={core.active} setActive={core.setActive}
          isSelected={has} choose={core.choose} multiple emptyText={emptyText} labelledBy={aria["aria-labelledby"]} />
        {isSheet && (
          <div className="sheet-foot">
            <button type="button" className="btn btn-gold btn-block" onClick={() => core.close()}>Listo</button>
          </div>
        )}
      </Dropdown>
    </div>
  );
}
