import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, clsx } from '../components.jsx';
import { UMS } from '../etapasXlsx.js';

/* Grilla de etapas editable como una planilla.
   - Todas las celdas se editan en el lugar; los cambios quedan en borrador hasta "Guardar".
   - Enter / ↑ ↓ cambian de fila, ← → cambian de columna en los bordes del texto, Esc deshace la celda.
   - Pegar varias celdas copiadas de Excel completa desde la celda actual y agrega filas si hacen falta.
   - Ctrl+S guarda.
   El padre la vuelve a montar (key) cuando cambian las etapas guardadas. */

const COLS = [
  { k: "nombre_etapa",   label: "Nombre de etapa", cls: "eg-nombre" },
  { k: "fase",           label: "Fase / Tag",      cls: "eg-fase", list: "eg-fases" },
  { k: "UM",             label: "UM",              cls: "eg-um", list: "eg-ums" },
  { k: "total",          label: "Total",           cls: "eg-num", num: true },
  { k: "costo_unitario", label: "Costo unit.",     cls: "eg-num", num: true },
  { k: "incidencia",     label: "Incid. %",        cls: "eg-num", num: true },
];
const CAMPOS = COLS.map((c) => c.k);

// "1.234,5" / "1234.5" / "12,5 %" / "$ 3.000" → número (NaN si no es número; null si está vacío)
function parseNum(v) {
  let s = String(v ?? "").replace(/[\s$%]/g, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

const aTexto = (v) => (v == null ? "" : String(v));
const filaDesde = (r) => ({
  _key: r._key, ID: r.ID,
  nombre_etapa: aTexto(r.nombre_etapa), fase: aTexto(r.fase), UM: aTexto(r.UM),
  total: aTexto(r.total), costo_unitario: r.costo_unitario ? aTexto(r.costo_unitario) : "", incidencia: aTexto(r.incidencia),
});
let seq = 0;
const filaNueva = () => ({ _key: `nueva-${++seq}`, nombre_etapa: "", fase: "", UM: "", total: "", costo_unitario: "", incidencia: "" });
const vacia = (f) => CAMPOS.every((k) => !String(f[k]).trim());

// Compara por valor (los números se comparan ya parseados: "1.000" == "1000")
const mismoValor = (col, a, b) => (col.num ? parseNum(a) === parseNum(b) : String(a).trim() === String(b).trim());

export function EtapasGrid({ rows, fases, insumosCounts, onSave, onRecursos, onDirtyChange }) {
  const originales = useMemo(() => new Map(rows.map((r) => [r._key, filaDesde(r)])), [rows]);
  const [draft, setDraft] = useState(() => {
    const filas = rows.map(filaDesde);
    return filas.length ? filas : [filaNueva()];
  });
  const [borrar, setBorrar] = useState(() => new Set()); // _key de filas guardadas marcadas para eliminar
  const [saving, setSaving] = useState(false);
  const [confirmar, setConfirmar] = useState(null); // cambios pendientes de confirmar (hay eliminaciones)
  const gridRef = useRef(null);
  const enfocarLuego = useRef(null);

  const celda = (r, c) => gridRef.current?.querySelector(`[data-r="${r}"][data-c="${c}"]`);

  // ── Estado derivado: cambios, errores, totales ───────────────────────────
  const sucia = (f, col) => {
    const o = originales.get(f._key);
    return o ? !mismoValor(col, f[col.k], o[col.k]) : !!String(f[col.k]).trim();
  };
  const activas = draft.filter((f) => !borrar.has(f._key) && !(f.ID == null && vacia(f)));

  const errores = new Map(); // `${_key}:${campo}` → mensaje
  {
    const e = errores;
    const nombres = new Map();
    for (const f of activas) {
      const n = f.nombre_etapa.trim().toUpperCase();
      if (!n) e.set(`${f._key}:nombre_etapa`, "Falta el nombre");
      else if (nombres.has(n)) { e.set(`${f._key}:nombre_etapa`, "Nombre repetido"); e.set(`${nombres.get(n)}:nombre_etapa`, "Nombre repetido"); }
      else nombres.set(n, f._key);
      for (const col of COLS.filter((c) => c.num)) {
        const v = parseNum(f[col.k]);
        if (Number.isNaN(v)) e.set(`${f._key}:${col.k}`, "No es un número");
        else if (v != null && v < 0) e.set(`${f._key}:${col.k}`, "No puede ser negativo");
      }
    }
  }

  const totalIncid = activas.reduce((s, f) => s + (parseNum(f.incidencia) || 0), 0);
  const totalImporte = activas.reduce((s, f) => s + (parseNum(f.total) || 0) * (parseNum(f.costo_unitario) || 0), 0);
  const incidExcede = totalIncid > 100.001;
  const estadoIncid = incidExcede
    ? { cls: "eg-tot-bad", texto: `Excede por ${(totalIncid - 100).toLocaleString("es-AR", { maximumFractionDigits: 2 })}%` }
    : Math.abs(totalIncid - 100) < 0.01
      ? { cls: "eg-tot-ok", texto: "✓ Incidencia completa" }
      : { cls: "eg-tot-warn", texto: `Faltan ${(100 - totalIncid).toLocaleString("es-AR", { maximumFractionDigits: 2 })}% por asignar` };

  const nuevas = activas.filter((f) => f.ID == null);
  const modificadas = activas.filter((f) => f.ID != null && COLS.some((c) => sucia(f, c)));
  const eliminadas = draft.filter((f) => borrar.has(f._key) && f.ID != null);
  const nCambios = nuevas.length + modificadas.length + eliminadas.length;
  const dirty = nCambios > 0;
  const puedeGuardar = dirty && errores.size === 0 && !incidExcede && !saving;

  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (!dirty) return;
    const avisar = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [dirty]);

  // Foco pendiente después de agregar filas (el input recién existe en el próximo render)
  useEffect(() => {
    if (!enfocarLuego.current) return;
    const [r, c] = enfocarLuego.current;
    enfocarLuego.current = null;
    celda(r, c)?.focus();
  });

  // ── Edición ──────────────────────────────────────────────────────────────
  const setCelda = (r, k, v) => setDraft((d) => d.map((f, i) => (i === r ? { ...f, [k]: v } : f)));

  const agregarFila = (enfocar = true) => {
    setDraft((d) => [...d, filaNueva()]);
    if (enfocar) enfocarLuego.current = [draft.length, 0];
  };

  const quitarFila = (f) => {
    if (f.ID == null) {
      setDraft((d) => { const n = d.filter((x) => x._key !== f._key); return n.length ? n : [filaNueva()]; });
    } else {
      setBorrar((s) => { const n = new Set(s); if (n.has(f._key)) n.delete(f._key); else n.add(f._key); return n; });
    }
  };

  const mover = (r, c) => {
    if (c < 0 || c >= COLS.length) return false;
    if (r >= draft.length) { agregarFila(false); enfocarLuego.current = [r, c]; return true; }
    if (r < 0) return false;
    celda(r, c)?.focus();
    return true;
  };

  const onKeyDown = (e, r, c) => {
    const el = e.target;
    const enInicio = el.selectionStart === 0 && el.selectionEnd === 0;
    const enFin = el.selectionStart === el.value.length && el.selectionEnd === el.value.length;
    const todo = el.selectionStart === 0 && el.selectionEnd === el.value.length;
    if (e.key === "Enter") { e.preventDefault(); mover(e.shiftKey ? r - 1 : r + 1, c); }
    else if (e.key === "ArrowDown" && !e.altKey) { e.preventDefault(); mover(r + 1, c); }
    else if (e.key === "ArrowUp" && !e.altKey) { e.preventDefault(); mover(r - 1, c); }
    else if (e.key === "ArrowLeft" && (enInicio || todo)) { if (mover(r, c - 1)) e.preventDefault(); }
    else if (e.key === "ArrowRight" && (enFin || todo)) { if (mover(r, c + 1)) e.preventDefault(); }
    else if (e.key === "Escape") {
      const o = originales.get(draft[r]._key);
      setCelda(r, COLS[c].k, o ? o[COLS[c].k] : "");
    }
  };

  // Pegar un bloque de Excel: filas separadas por salto de línea, columnas por tabulación
  const onPaste = (e, r, c) => {
    const texto = e.clipboardData.getData("text/plain");
    if (!/[\t\n]/.test(texto.replace(/\r?\n$/, ""))) return; // un solo valor: pegado normal
    e.preventDefault();
    const bloque = texto.replace(/\r/g, "").replace(/\n$/, "").split("\n").map((l) => l.split("\t"));
    setDraft((d) => {
      const n = [...d];
      bloque.forEach((vals, i) => {
        const ri = r + i;
        if (ri >= n.length) n.push(filaNueva());
        const f = { ...n[ri] };
        vals.forEach((v, j) => { if (c + j < COLS.length) f[COLS[c + j].k] = v.trim(); });
        n[ri] = f;
      });
      return n;
    });
  };

  // ── Guardar ──────────────────────────────────────────────────────────────
  const guardar = async (confirmado = false) => {
    if (!puedeGuardar) return;
    if (eliminadas.length && !confirmado) { setConfirmar(true); return; }
    setConfirmar(null);
    setSaving(true);
    try {
      await onSave({
        nuevas, modificadas, eliminadas,
        renombres: modificadas
          .filter((f) => f.nombre_etapa.trim() !== originales.get(f._key).nombre_etapa.trim())
          .map((f) => ({ antes: originales.get(f._key).nombre_etapa, despues: f.nombre_etapa.trim() })),
      });
    } catch {
      setSaving(false); // el padre ya avisó el error; el borrador queda como estaba
    }
  };

  const descartar = () => {
    setDraft(rows.length ? rows.map(filaDesde) : [filaNueva()]);
    setBorrar(new Set());
  };

  const onGridKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); guardar(); }
  };

  const fmtNum = (n, dec = 2) => n.toLocaleString("es-AR", { maximumFractionDigits: dec });

  return (
    <div className="eg" ref={gridRef} onKeyDown={onGridKeyDown}>
      <datalist id="eg-fases">{fases.map((f) => <option key={f.id ?? f.nombre} value={f.nombre} />)}</datalist>
      <datalist id="eg-ums">{UMS.map((u) => <option key={u} value={u} />)}</datalist>

      <div className="table-scroll">
        <table className="eg-tbl">
          <thead>
            <tr>
              <th className="eg-idx">#</th>
              {COLS.map((c) => <th key={c.k} className={c.cls}>{c.label}</th>)}
              <th className="eg-num eg-calc">Importe</th>
              <th className="eg-acc"><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            {draft.map((f, r) => {
              const del = borrar.has(f._key);
              const importe = (parseNum(f.total) || 0) * (parseNum(f.costo_unitario) || 0);
              return (
                <tr key={f._key} className={clsx(del && "eg-del", f.ID == null && !vacia(f) && "eg-new")}>
                  <td className="eg-idx">{r + 1}</td>
                  {COLS.map((col, c) => {
                    const err = errores.get(`${f._key}:${col.k}`);
                    return (
                      <td key={col.k} className={clsx(col.cls, sucia(f, col) && !del && "eg-dirty", err && "eg-bad")} title={err}>
                        <input
                          data-r={r} data-c={c}
                          value={f[col.k]}
                          list={col.list}
                          inputMode={col.num ? "decimal" : undefined}
                          disabled={del || saving}
                          aria-label={`${col.label}, fila ${r + 1}`}
                          aria-invalid={!!err}
                          onChange={(e) => setCelda(r, col.k, e.target.value)}
                          onKeyDown={(e) => onKeyDown(e, r, c)}
                          onPaste={(e) => onPaste(e, r, c)}
                          onFocus={(e) => e.target.select()}
                        />
                      </td>
                    );
                  })}
                  <td className="eg-num eg-calc">{importe ? `$${fmtNum(importe)}` : ""}</td>
                  <td className="eg-acc">
                    <div className="row-actions">
                      {f.ID != null && !del && (
                        <button type="button" className="btn btn-ghost btn-sm icon-only relative" onClick={() => onRecursos(f.ID)}
                          title="Materiales, personal y máquinas" aria-label={`Recursos planificados de ${f.nombre_etapa}`}>
                          <Icon name="box" size={16} />
                          {insumosCounts[f.ID] > 0 && <span className="count-dot">{insumosCounts[f.ID]}</span>}
                        </button>
                      )}
                      <button type="button" className={clsx("btn btn-ghost btn-sm icon-only", !del && "text-danger")}
                        onClick={() => quitarFila(f)} disabled={saving}
                        title={del ? "Restaurar" : "Eliminar fila"} aria-label={del ? `Restaurar ${f.nombre_etapa}` : `Eliminar ${f.nombre_etapa || "fila"}`}>
                        <Icon name={del ? "refresh" : "trash"} size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="eg-add-row">
              <td className="eg-idx" />
              <td colSpan={COLS.length + 2}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => agregarFila()} disabled={saving}>
                  <Icon name="plus" size={15} /> Agregar fila
                </button>
              </td>
            </tr>
            <tr className="eg-total-row">
              <td className="eg-idx" />
              <td colSpan={COLS.length - 1} className="eg-total-lbl">
                Total · {activas.length} etapa{activas.length !== 1 ? "s" : ""}
                <span className={clsx("eg-total-estado", estadoIncid.cls)}>{estadoIncid.texto}</span>
              </td>
              <td className={clsx("eg-num eg-tot", estadoIncid.cls)}>{fmtNum(totalIncid, 2)}%</td>
              <td className="eg-num eg-tot">{totalImporte ? `$${fmtNum(totalImporte)}` : "—"}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      <p className="eg-ayuda">
        Escribí directo en las celdas. <kbd>Enter</kbd> baja a la fila siguiente (y agrega una al final), <kbd>Esc</kbd> deshace la celda,
        y podés pegar un bloque copiado de Excel. <kbd>Ctrl</kbd>+<kbd>S</kbd> guarda.
      </p>

      <div className={clsx("eg-bar", dirty && "on")} aria-live="polite">
        <span className="eg-bar-info">
          {!dirty ? "Sin cambios"
            : [
              nuevas.length && `${nuevas.length} nueva${nuevas.length !== 1 ? "s" : ""}`,
              modificadas.length && `${modificadas.length} modificada${modificadas.length !== 1 ? "s" : ""}`,
              eliminadas.length && `${eliminadas.length} a eliminar`,
            ].filter(Boolean).join(" · ")}
          {errores.size > 0 && <span className="eg-bar-err"> · Corregí las celdas en rojo</span>}
          {incidExcede && <span className="eg-bar-err"> · La incidencia supera el 100%</span>}
        </span>
        <button type="button" className="btn btn-cream btn-sm" onClick={descartar} disabled={!dirty || saving}>Descartar</button>
        <button type="button" className="btn btn-gold btn-sm" onClick={() => guardar()} disabled={!puedeGuardar}>
          {saving ? "Guardando…" : "Guardar cambios"}
        </button>
      </div>

      {confirmar && (
        <div className="pb-scrim z-4" onClick={(e) => e.target === e.currentTarget && setConfirmar(null)}>
          <div className="pb-modal w-sm">
            <div className="pb-body pb-body-dialog">
              <h3 className="dlg-title">Eliminar {eliminadas.length} etapa{eliminadas.length !== 1 ? "s" : ""}</h3>
              <p className="dlg-msg">
                Se eliminan <b>{eliminadas.map((f) => originales.get(f._key).nombre_etapa).join(", ")}</b> junto con los demás cambios.
                Esta acción no se puede deshacer.
              </p>
            </div>
            <div className="pb-foot foot-end">
              <button className="btn btn-cream btn-sm" onClick={() => setConfirmar(null)}>Cancelar</button>
              <button className="btn btn-sm btn-danger" onClick={() => guardar(true)}>Guardar y eliminar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
