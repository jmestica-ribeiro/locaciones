import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Icon, fmt } from '../components.jsx';
import { Select } from '../ui/Select.jsx';
import { TIPOS_INSUMO, tipoDe, insumoVacio, agruparPorTipo } from '../insumoTipos.js';
import { TipoInsumoPicker, AgregarRecursoBtns } from '../ui/InsumoTipo.jsx';
import { useToast } from '../ui/toastContext.js';
import { useProjects } from '../context/ProjectsContext.jsx';
import { getEtapasByProyecto, upsertEtapas, deleteEtapa, getFases, insertFase, getInsumosByEtapa, upsertInsumo, deleteInsumo } from '../supabase.js';
import { cacheGet, cacheSet } from '../db.js';
import { UMS, descargarPlantillaEtapas, parseEtapasXlsx } from '../etapasXlsx.js';

const emptyForm = () => ({ nombre_etapa: "", fase: "", UM: "", total: "", incidencia: "", costo_unitario: "" });

// ── Selector de fase con creación inline ─────────────────────────────────────
function FaseSelector({ value, onChange, fases, onFaseCreated }) {
  const toast = useToast();
  // Con texto que no coincide con ninguna fase aparece "Crear …" (se guarda en mayúsculas)
  const crear = async (texto) => {
    try {
      const nueva = await insertFase(texto.toUpperCase());
      onFaseCreated(nueva);
      return nueva.nombre;
    } catch (err) {
      toast.error("No se pudo crear la fase", { description: err.message });
      return null;
    }
  };
  return (
    <Select
      aria-label="Fase"
      value={value}
      onChange={onChange}
      allowEmpty
      placeholder="— Sin fase —"
      options={fases.map((f) => f.nombre)}
      onCreate={crear}
      createLabel={(q) => `Crear “${q.toUpperCase()}”`}
    />
  );
}

// ── Confirmación genérica ─────────────────────────────────────────────────────
function ConfirmModal({ title, message, confirmLabel = "Confirmar", danger, busy, onConfirm, onCancel }) {
  return (
    <div className="pb-scrim z-4" onClick={(e) => e.target === e.currentTarget && !busy && onCancel()}>
      <div className="pb-modal w-sm">
        <div className="pb-body pb-body-dialog">
          {title && <h3 className="dlg-title">{title}</h3>}
          <p className="dlg-msg">{message}</p>
        </div>
        <div className="pb-foot foot-end">
          <button className="btn btn-cream btn-sm" onClick={onCancel} disabled={busy}>Cancelar</button>
          <button
            className={`btn btn-sm${danger ? "" : " btn-gold"}`}
            style={danger ? { background: "var(--red)", color: "#fff" } : undefined}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? "…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Modal para agregar / editar una etapa ────────────────────────────────────
function EtapaModal({ initial, disponible, fases, onFaseCreated, onConfirm, onClose }) {
  const [form, setForm] = useState(initial || emptyForm());
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const incidenciaNum = parseFloat(form.incidencia) || 0;
  // disponible ya descuenta el valor original si es edición
  const restante = disponible + (parseFloat(initial?.incidencia) || 0);
  const excede = incidenciaNum > restante + 0.001;
  const incidColor = excede ? "var(--red)" : incidenciaNum > 0 ? "var(--green)" : "var(--on-cream-2)";

  const askConfirm = () => {
    const e = {};
    if (!form.nombre_etapa.trim()) e.nombre_etapa = "El nombre es requerido";
    if (excede) e.incidencia = `Máximo disponible: ${restante.toFixed(1)}%`;
    if (Object.keys(e).length) { setErrors(e); return; }
    setConfirming(true);
  };

  const doSave = async () => {
    setSaving(true);
    try {
      await onConfirm(form);
    } catch (err) {
      setErrors({ general: "Error al guardar: " + err.message });
      setSaving(false);
      setConfirming(false);
    }
  };

  return (
    <div className="pb-scrim z-2" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pb-modal w-md">
        <div className="pb-head">
          <div className="pb-title">
            <div className="ch-icon"><Icon name="layers" size={20} /></div>
            <div>
              <h2>{initial ? "Editar etapa" : "Nueva etapa"}</h2>
              <p>Completá los datos de la etapa</p>
            </div>
          </div>
          <button className="btn btn-cream btn-sm ml-auto" onClick={onClose}>
            <Icon name="x" size={16} />
          </button>
        </div>

        <div className="pb-body stack-4">
          <div className="field">
            <label>Nombre de la etapa <span className="req">*</span></label>
            <input
              className={`input${errors.nombre_etapa ? " bad" : ""}`}
              placeholder="Ej: Excavación para cajeo"
              value={form.nombre_etapa}
              onChange={(e) => { set("nombre_etapa", e.target.value); setErrors((er) => ({ ...er, nombre_etapa: undefined })); }}
              autoFocus
            />
            {errors.nombre_etapa && <div className="err">{errors.nombre_etapa}</div>}
          </div>

          <div className="field">
            <label>Fase</label>
            <FaseSelector
              value={form.fase}
              onChange={(v) => set("fase", v)}
              fases={fases}
              onFaseCreated={onFaseCreated}
            />
            <div className="hint">Agrupa las etapas por categoría · podés crear una nueva escribiendo</div>
          </div>

          <div className="grid-2">
            <div className="field mb-0">
              <label>Unidad de medida</label>
              <Select allowEmpty aria-label="Unidad de medida" value={form.UM} onChange={(v) => set("UM", v)} options={UMS} />
            </div>
            <div className="field mb-0">
              <label>Cantidad total</label>
              <input
                className="input"
                type="number"
                min="0"
                placeholder="0"
                value={form.total}
                onChange={(e) => set("total", e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label>Costo unitario <span className="lbl-aside">($ por {form.UM || "unidad"})</span></label>
            <input
              className="input"
              type="number"
              min="0"
              step="0.01"
              placeholder="0"
              value={form.costo_unitario}
              onChange={(e) => set("costo_unitario", e.target.value)}
            />
            {parseFloat(form.total) > 0 && parseFloat(form.costo_unitario) > 0 && (
              <div className="hint">
                Monto de la etapa: {(parseFloat(form.total) * parseFloat(form.costo_unitario)).toLocaleString("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 })}
              </div>
            )}
          </div>

          <div className="field">
            <label>Incidencia %</label>
            <div className="row-c gap-8">
              <input
                className={`input${errors.incidencia ? " bad" : ""}`}
                type="number"
                min="0"
                max={restante}
                step="0.1"
                placeholder="0"
                value={form.incidencia}
                onChange={(e) => { set("incidencia", e.target.value); setErrors((er) => ({ ...er, incidencia: undefined })); }}
              />
              <span className="unit-suffix">%</span>
            </div>
            {errors.incidencia
              ? <div className="err">{errors.incidencia}</div>
              : (
                <div className="hint" style={{ color: incidColor }}>
                  {restante <= 0
                    ? "No queda incidencia disponible (ya se asignó el 100%)"
                    : incidenciaNum > 0
                      ? `Disponible tras esta etapa: ${(restante - incidenciaNum).toFixed(1)}%`
                      : `Disponible: ${restante.toFixed(1)}%`}
                </div>
              )}
          </div>
          {errors.general && <div className="err">{errors.general}</div>}
        </div>

        <div className="pb-foot foot-end">
          <button className="btn btn-cream" onClick={onClose} disabled={saving}>Cancelar</button>
          <button className="btn btn-gold" onClick={askConfirm} disabled={saving}>
            <Icon name="check" size={15} /> {initial ? "Guardar cambios" : "Agregar etapa"}
          </button>
        </div>
      </div>

      {confirming && (
        <ConfirmModal
          title={initial ? "Guardar cambios" : "Agregar etapa"}
          message={initial
            ? `¿Confirmás guardar los cambios en "${form.nombre_etapa.trim()}"?`
            : `¿Confirmás agregar la etapa "${form.nombre_etapa.trim()}"?`}
          confirmLabel={saving ? "Guardando…" : "Confirmar"}
          busy={saving}
          onConfirm={doSave}
          onCancel={() => setConfirming(false)}
        />
      )}
    </div>
  );
}

// ── Panel de insumos por etapa ───────────────────────────────────────────────

function InsumoFormModal({ insumo, onClose, onSave, saving }) {
  const [form, setForm] = useState(() => ({ ...insumoVacio(), ...insumo, tipo: tipoDe(insumo) }));
  const cfg = TIPOS_INSUMO[form.tipo];
  const f = (k) => (e) => setForm((p) => ({ ...p, [k]: e.target.value }));
  const total = form.cantidad && form.costo_unitario
    ? (Number(form.cantidad) * Number(form.costo_unitario)).toLocaleString("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 })
    : null;

  return (
    <div className="pb-scrim z-3" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pb-modal w-md">
        <div className="pb-head">
          <div className="pb-title">
            <div className="ch-icon"><Icon name={cfg.icon} size={18} /></div>
            <div>
              <h2>{insumo?.id ? `Editar ${cfg.label.toLowerCase()}` : `Agregar ${cfg.label.toLowerCase()}`}</h2>
              <p>Recurso necesario para esta etapa</p>
            </div>
          </div>
          <button className="btn btn-cream btn-sm ml-auto" onClick={onClose}>
            <Icon name="x" size={16} />
          </button>
        </div>

        <div className="pb-body stack-14">
          <div className="field">
            <label>Tipo</label>
            <TipoInsumoPicker value={form.tipo} onChange={(tipo) => setForm((p) => ({
              ...p, tipo, unidad: TIPOS_INSUMO[tipo].unidades.includes(p.unidad) ? p.unidad : "",
            }))} />
          </div>
          <div className="field">
            <label>{cfg.nombreLabel} <span className="req">*</span></label>
            <input className="input" placeholder={cfg.placeholder} value={form.nombre} onChange={f("nombre")} autoFocus />
          </div>
          <div className="grid-2">
            <div className="field mb-0">
              <label>Unidad</label>
              <Select allowEmpty placeholder="Seleccionar…" aria-label="Unidad" value={form.unidad}
                onChange={(v) => setForm((p) => ({ ...p, unidad: v }))} options={cfg.unidades} />
            </div>
            <div className="field mb-0">
              <label>{cfg.cantidadLabel}</label>
              <input className="input" type="number" min="0" placeholder="0" value={form.cantidad} onChange={f("cantidad")} />
            </div>
          </div>
          <div className="field">
            <label>Costo unitario <span className="lbl-aside">(opcional)</span></label>
            <input className="input" type="number" min="0" placeholder="$ por unidad" value={form.costo_unitario} onChange={f("costo_unitario")} />
          </div>
          {total && (
            <div className="note-gold">
              Total estimado: <strong>{total}</strong>
            </div>
          )}
          <div className="field">
            <label>Observaciones</label>
            <textarea className="input resize-v" rows={2} placeholder={cfg.obsPlaceholder} value={form.observaciones} onChange={f("observaciones")} />
          </div>
        </div>

        <div className="pb-foot foot-end">
          <button className="btn btn-cream" onClick={onClose}>Cancelar</button>
          <button className="btn btn-gold" onClick={() => onSave(form)} disabled={saving || !form.nombre.trim()}>
            {saving ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </div>
    </div>
  );
}

function InsumosPanel({ row, onClose }) {
  const toast = useToast();
  const [insumos, setInsumos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [formModal, setFormModal] = useState(null);
  const [saving, setSaving] = useState(false);
  const [confirmDel, setConfirmDel] = useState(null);

  const noId = !row.ID;

  useEffect(() => {
    if (noId) { setLoading(false); return; }
    getInsumosByEtapa(row.ID)
      .then(setInsumos)
      .catch(() => setInsumos([]))
      .finally(() => setLoading(false));
  }, [row.ID]);

  const handleSave = async (form) => {
    setSaving(true);
    try {
      const payload = {
        ...(form.id ? { id: form.id } : {}),
        ID_Etapa: row.ID,
        tipo: form.tipo || "material",
        nombre: form.nombre.trim(),
        unidad: form.unidad || null,
        cantidad: form.cantidad ? Number(form.cantidad) : null,
        costo_unitario: form.costo_unitario ? Number(form.costo_unitario) : null,
        observaciones: form.observaciones?.trim() || null,
      };
      const saved = await upsertInsumo(payload);
      setInsumos((prev) => form.id ? prev.map((i) => i.id === form.id ? saved : i) : [...prev, saved]);
      setFormModal(null);
    } catch (e) { console.error(e); toast.error(e.message || "No se pudo guardar"); }
    setSaving(false);
  };

  const handleDelete = async (id) => {
    try {
      await deleteInsumo(id);
      setInsumos((prev) => prev.filter((i) => i.id !== id));
    } catch (e) { console.error(e); toast.error(e.message || "No se pudo eliminar"); }
    setConfirmDel(null);
  };

  const totalCosto = insumos.reduce((sum, i) =>
    i.cantidad && i.costo_unitario ? sum + i.cantidad * i.costo_unitario : sum, 0);

  return (
    <>
      <div className="pb-scrim z-2" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <div className="ins-panel">
          {/* Header */}
          <div className="ins-panel-head">
            <div className="stack-2">
              <div className="eyebrow-cream">
                Recursos planificados
              </div>
              <div className="title-cream">{row.nombre_etapa}</div>
              {row.fase && <span className="pill pill-gold pill-sm self-start">{row.fase}</span>}
            </div>
            <button className="icon-btn text-muted" onClick={onClose}><Icon name="x" size={18} /></button>
          </div>

          {/* Body */}
          <div className="ins-panel-body">
            {noId ? (
              <div className="empty-block">
                <div className="empty-emoji">💾</div>
                <div className="empty-title">Guardá las etapas primero</div>
                <div className="text-callout text-muted">Los recursos se asocian al ID de la etapa. Guardá los cambios y volvé a entrar.</div>
              </div>
            ) : loading ? (
              <div className="empty-block text-muted">
                <Icon className="spin" name="refresh" size={22} />
              </div>
            ) : insumos.length === 0 ? (
              <div className="empty-block empty-stack">
                <Icon name="box" size={28} className="o-25" />
                <div className="text-callout text-muted">No hay materiales, personal ni máquinas cargados para esta etapa.</div>
                <AgregarRecursoBtns onAdd={setFormModal} className="mt-2" />
              </div>
            ) : (
              <div className="stack-0">
                {agruparPorTipo(insumos).map((g) => (<React.Fragment key={g.tipo}>
                  <div className="ins-panel-group">
                    <span className="ins-group-lbl"><Icon name={g.cfg.icon} size={15} /> {g.cfg.plural}<span className="count-pill">{g.items.length}</span></span>
                    {g.subtotal > 0 && <span className="ins-cost">${g.subtotal.toLocaleString("es-AR", { maximumFractionDigits: 0 })}</span>}
                  </div>
                  {g.items.map((ins) => {
                  const subtotal = ins.cantidad && ins.costo_unitario ? ins.cantidad * ins.costo_unitario : null;
                  return (
                    <div key={ins.id} className="ins-panel-row">
                      <div className="flex-1">
                        <div className="ins-name">{ins.nombre}</div>
                        <div className="ins-meta">
                          {ins.cantidad != null && (
                            <span className="text-caption text-muted">
                              <b className="ink-cream">{fmt(ins.cantidad)}</b> {ins.unidad || ""}
                            </span>
                          )}
                          {ins.costo_unitario != null && (
                            <span className="text-caption text-muted">
                              ${Number(ins.costo_unitario).toLocaleString("es-AR")} / {ins.unidad || "u"}
                            </span>
                          )}
                          {subtotal && (
                            <span className="ins-cost">
                              = ${subtotal.toLocaleString("es-AR", { maximumFractionDigits: 0 })}
                            </span>
                          )}
                        </div>
                        {ins.observaciones && (
                          <div className="ins-obs-line">{ins.observaciones}</div>
                        )}
                      </div>
                      <div className="row-actions">
                        <button className="icon-btn text-muted" onClick={() => setFormModal(ins)} title="Editar" aria-label={`Editar ${ins.nombre}`}>
                          <Icon name="edit" size={14} />
                        </button>
                        <button className="icon-btn icon-btn-red" onClick={() => setConfirmDel(ins)} title="Eliminar" aria-label={`Eliminar ${ins.nombre}`}>
                          <Icon name="trash" size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
                </React.Fragment>))}

                {totalCosto > 0 && (
                  <div className="panel-foot">
                    <span className="foot-lbl">Total estimado</span>
                    <span className="foot-total">
                      ${totalCosto.toLocaleString("es-AR", { maximumFractionDigits: 0 })}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          {!noId && (
            <div className="panel-foot">
              <span className="text-caption text-muted">
                {insumos.length} recurso{insumos.length !== 1 ? "s" : ""}
              </span>
              <AgregarRecursoBtns onAdd={setFormModal} />
            </div>
          )}
        </div>
      </div>

      {formModal && (
        <InsumoFormModal
          insumo={formModal}
          onClose={() => setFormModal(null)}
          onSave={handleSave}
          saving={saving}
        />
      )}

      {confirmDel && (
        <div className="pb-scrim z-4" onClick={(e) => e.target === e.currentTarget && setConfirmDel(null)}>
          <div className="pb-modal w-sm">
            <div className="pb-body pb-body-dialog">
              <p className="dlg-msg">¿Eliminar <b>{confirmDel.nombre}</b>?</p>
            </div>
            <div className="pb-foot foot-end">
              <button className="btn btn-cream btn-sm" onClick={() => setConfirmDel(null)}>Cancelar</button>
              <button className="btn btn-sm btn-danger" onClick={() => handleDelete(confirmDel.id)}>Eliminar</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ── Importación masiva de etapas desde .xlsx ────────────────────────────────
function ImportEtapasModal({ existentes, fases, onImport, onClose }) {
  const [archivo, setArchivo] = useState(null);
  const [filas, setFilas] = useState(null);
  const [error, setError] = useState(null);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [descargando, setDescargando] = useState(false);
  const inputRef = useRef(null);

  const handleFile = async (file) => {
    if (!file) return;
    setArchivo(file.name);
    setFilas(null);
    setError(null);
    setParsing(true);
    try {
      const res = await parseEtapasXlsx(file, { existentes, fases });
      if (res.error) setError(res.error);
      else setFilas(res.filas);
    } catch (err) {
      setError("Error al leer el archivo: " + err.message);
    } finally {
      setParsing(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const descargar = async () => {
    setDescargando(true);
    try { await descargarPlantillaEtapas(fases); } finally { setDescargando(false); }
  };

  const conErrores = (filas || []).filter((f) => f.errores.length).length;
  const nuevas = (filas || []).filter((f) => !f.ID).length;
  const actualiza = (filas || []).length - nuevas;

  // Incidencia resultante: las etapas actualizadas toman el valor del archivo
  // (si viene vacío conservan el actual) y las nuevas se suman.
  const incidFinal = filas ? (() => {
    const porId = new Map(filas.filter((f) => f.ID).map((f) => [f.ID, f]));
    const base = existentes.reduce((s, e) => {
      const f = porId.get(e.ID);
      const v = f && f.incidencia !== null ? f.incidencia : parseFloat(e.incidencia) || 0;
      return s + v;
    }, 0);
    return base + filas.filter((f) => !f.ID).reduce((s, f) => s + (f.incidencia || 0), 0);
  })() : 0;
  const incidExcede = incidFinal > 100.01;
  const incidOk = Math.abs(incidFinal - 100) < 0.01;
  const puedeImportar = filas && !conErrores && !incidExcede && !importing;

  const doImport = async () => {
    setImporting(true);
    setError(null);
    try {
      await onImport(filas);
    } catch (err) {
      setError("Error al importar: " + err.message);
      setImporting(false);
    }
  };

  const th = { padding: "8px 10px", textAlign: "left", fontSize: 11.5, fontWeight: 600, color: "var(--on-cream-2)", whiteSpace: "nowrap", position: "sticky", top: 0, background: "var(--bg-2)" };
  const td = { padding: "8px 10px", fontSize: 13, borderTop: "1px solid var(--line-cream)", verticalAlign: "top" };

  return (
    <div className="pb-scrim z-2" onClick={(e) => e.target === e.currentTarget && !importing && onClose()}>
      <div className="pb-modal w-lg">
        <div className="pb-head">
          <div className="pb-title">
            <div className="ch-icon"><Icon name="upload" size={20} /></div>
            <div>
              <h2>Importar etapas</h2>
              <p>Cargá un archivo .xlsx con las etapas del contrato</p>
            </div>
          </div>
          <button className="btn btn-cream btn-sm ml-auto" onClick={onClose} disabled={importing}>
            <Icon name="x" size={16} />
          </button>
        </div>

        <div className="pb-body stack-14">
          <div className="row-wrap row-c gap-10">
            <button className="btn btn-cream btn-sm" onClick={descargar} disabled={descargando}>
              <Icon name="download" size={15} /> {descargando ? "Generando…" : "Descargar plantilla"}
            </button>
            <button className="btn btn-gold btn-sm" onClick={() => inputRef.current?.click()} disabled={parsing || importing}>
              <Icon name="paperclip" size={15} /> {archivo ? "Elegir otro archivo" : "Elegir archivo .xlsx"}
            </button>
            {archivo && <span className="text-callout text-muted">{archivo}</span>}
            <input ref={inputRef} type="file" accept=".xlsx,.xls" className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])} />
          </div>

          <div className="hint text-caption">
            Si una etapa del archivo tiene el mismo nombre que una existente, se actualizan sus datos (las celdas vacías conservan el valor actual).
            Las fases que no existan se crean automáticamente.
          </div>

          {parsing && (
            <div className="empty-block text-muted">
              <Icon className="spin" name="refresh" size={24} />
            </div>
          )}

          {error && <div className="err text-callout text-danger"><Icon name="alert" size={14} /> {error}</div>}

          {filas && (
            <>
              <div className="row-wrap row-c text-callout">
                <span className="pill pill-green">{nuevas} nueva{nuevas !== 1 ? "s" : ""}</span>
                {actualiza > 0 && <span className="pill pill-gold">{actualiza} a actualizar</span>}
                {conErrores > 0 && <span className="pill pill-red">{conErrores} con errores</span>}
                <span style={{ marginLeft: "auto", fontWeight: 600, color: incidExcede ? "var(--red)" : incidOk ? "var(--green)" : "var(--gold-deep)" }}>
                  Incidencia total resultante: {incidFinal.toFixed(1)}%
                </span>
              </div>
              {incidExcede && <div className="err text-callout text-danger">La incidencia total supera el 100%. Corregí el archivo antes de importar.</div>}
              {!incidExcede && !incidOk && <div className="hint text-caption">La incidencia no suma 100%: podés importar igual y ajustarla después.</div>}
              {conErrores > 0 && <div className="err text-callout text-danger">Corregí las filas con errores en el archivo y volvé a cargarlo.</div>}

              <div className="scroll-box">
                <table className="tbl">
                  <thead>
                    <tr>{["Fila", "Nombre de etapa", "Fase", "UM", "Total", "Incid.", "Estado"].map((h) => <th key={h} style={th}>{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {filas.map((f) => (
                      <tr key={f.fila} style={f.errores.length ? { background: "rgba(226,73,59,0.06)" } : undefined}>
                        <td style={{ ...td, color: "var(--on-cream-2)" }}>{f.fila}</td>
                        <td style={{ ...td, fontWeight: 500 }}>{f.nombre_etapa || "—"}</td>
                        <td style={td}>{f.fase || "—"}</td>
                        <td style={td}>{f.UM || "—"}</td>
                        <td style={td}>{f.total !== null ? Number(f.total).toLocaleString("es-AR") : "—"}</td>
                        <td style={td}>{f.incidencia !== null ? `${f.incidencia}%` : "—"}</td>
                        <td style={td}>
                          {f.errores.length
                            ? <span style={{ color: "var(--red)", fontSize: 12 }}>{f.errores.join(" · ")}</span>
                            : <span className="row-wrap gap-4">
                                <span className={`pill ${f.ID ? "pill-gold" : "pill-green"}`} style={{ fontSize: 11 }}>{f.ID ? "Actualiza" : "Nueva"}</span>
                                {f.avisos.map((a) => <span key={a} className="pill pill-dim2 pill-sm">{a}</span>)}
                              </span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <div className="pb-foot foot-end">
          <button className="btn btn-cream" onClick={onClose} disabled={importing}>Cancelar</button>
          <button className="btn btn-gold" onClick={doImport} disabled={!puedeImportar}>
            {importing
              ? <><Icon className="spin" name="refresh" size={15} /> Importando…</>
              : <><Icon name="check" size={15} /> Importar {filas ? filas.length : ""} etapa{filas?.length === 1 ? "" : "s"}</>}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Vista principal ──────────────────────────────────────────────────────────
export function ConfigProyecto() {
  const { pid } = useParams();
  const navigate = useNavigate();
  const { projects, refreshProject } = useProjects();
  const project = projects.find((p) => p.id === pid) || null;
  const onBack = async () => { await refreshProject(pid); navigate(`/proyectos/${pid}`); };
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [rowBusy, setRowBusy] = useState(null); // _key de la fila que se está eliminando
  const [confirmDelete, setConfirmDelete] = useState(null); // row pendiente de eliminar
  const toast = useToast();
  const [modal, setModal] = useState(null);
  const [fases, setFases] = useState([]);
  const [insumosPanel, setInsumosPanel] = useState(null); // row | null
  const [insumosCounts, setInsumosCounts] = useState({}); // { [rowID]: count }
  const [importOpen, setImportOpen] = useState(false);

  useEffect(() => {
    if (!pid) return;
    async function load() {
      try {
        const [etapas, fasesData] = await Promise.all([getEtapasByProyecto(pid), getFases()]);
        await Promise.all([cacheSet(`etapas_${pid}`, etapas), cacheSet('fases', fasesData)]);
        setRows((etapas || []).map((e) => ({ ...e, _key: e.ID })));
        setFases(fasesData || []);
        // Cargar conteos de insumos por etapa
        const counts = {};
        await Promise.all((etapas || []).map(async (e) => {
          try {
            const ins = await getInsumosByEtapa(e.ID);
            counts[e.ID] = ins.length;
          } catch { counts[e.ID] = 0; }
        }));
        setInsumosCounts(counts);
      } catch {
        const [etapas, fasesData] = await Promise.all([cacheGet(`etapas_${pid}`), cacheGet('fases')]);
        setRows((etapas || []).map((e) => ({ ...e, _key: e.ID })));
        setFases(fasesData || []);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [pid]);

  const etapaPayload = (form, row) => ({
    ...(row?.ID ? { ID: row.ID } : {}),
    ID_Proyecto: pid,
    nombre_etapa: form.nombre_etapa.trim(),
    fase: (form.fase || "").trim(),
    UM: form.UM || null,
    total: parseFloat(form.total) || null,
    incidencia: parseFloat(form.incidencia) || null,
    costo_unitario: parseFloat(form.costo_unitario) || 0,
  });

  const syncAfterChange = async (nextRows) => {
    await cacheSet(`etapas_${pid}`, nextRows);
    await refreshProject(pid);
  };

  const addEtapa = async (form) => {
    const [saved] = await upsertEtapas([etapaPayload(form)]);
    const nextRows = [...rows, { ...saved, _key: saved.ID }];
    setRows(nextRows);
    setInsumosCounts((prev) => ({ ...prev, [saved.ID]: 0 }));
    await syncAfterChange(nextRows);
    setModal(null);
    toast.success("Etapa agregada");
  };

  const editEtapa = async (form) => {
    const row = modal.row;
    const [saved] = await upsertEtapas([etapaPayload(form, row)]);
    const nextRows = rows.map((r) => r._key === row._key ? { ...saved, _key: saved.ID } : r);
    setRows(nextRows);
    await syncAfterChange(nextRows);
    setModal(null);
    toast.success("Etapa actualizada");
  };

  // Inserta las etapas nuevas y actualiza las existentes (match por nombre).
  // En las actualizaciones se conserva el nombre original —el avance se vincula
  // por nombre_etapa— y las celdas vacías mantienen el valor actual.
  const importEtapas = async (filas) => {
    const conocidas = new Set(fases.map((f) => f.nombre.toUpperCase()));
    const nuevasFases = [...new Set(filas.map((f) => f.fase).filter((f) => f && !conocidas.has(f)))];
    const creadas = [];
    for (const nombre of nuevasFases) {
      try { creadas.push(await insertFase(nombre)); } catch (err) { console.error(err); }
    }
    if (creadas.length) setFases((prev) => [...prev, ...creadas].sort((a, b) => a.nombre.localeCompare(b.nombre)));

    const porId = new Map(rows.map((r) => [r.ID, r]));
    const inserts = filas.filter((f) => !f.ID).map((f) => ({
      ID_Proyecto: pid,
      nombre_etapa: f.nombre_etapa,
      fase: f.fase,
      UM: f.UM,
      total: f.total,
      incidencia: f.incidencia,
    }));
    const updates = filas.filter((f) => f.ID).map((f) => {
      const r = porId.get(f.ID);
      return {
        ID: r.ID,
        ID_Proyecto: pid,
        nombre_etapa: r.nombre_etapa,
        fase: f.fase || r.fase || "",
        UM: f.UM ?? r.UM ?? null,
        total: f.total ?? r.total ?? null,
        incidencia: f.incidencia ?? r.incidencia ?? null,
      };
    });

    const [insertadas, actualizadas] = await Promise.all([
      inserts.length ? upsertEtapas(inserts) : [],
      updates.length ? upsertEtapas(updates) : [],
    ]);
    const actPorId = new Map(actualizadas.map((e) => [e.ID, e]));
    const nextRows = [
      ...rows.map((r) => actPorId.has(r.ID) ? { ...actPorId.get(r.ID), _key: r.ID } : r),
      ...insertadas.map((e) => ({ ...e, _key: e.ID })),
    ];
    setRows(nextRows);
    setInsumosCounts((prev) => ({ ...prev, ...Object.fromEntries(insertadas.map((e) => [e.ID, 0])) }));
    await syncAfterChange(nextRows);
    setImportOpen(false);
    toast.success(`${insertadas.length} etapa${insertadas.length !== 1 ? "s" : ""} importada${insertadas.length !== 1 ? "s" : ""}` +
      (actualizadas.length ? ` · ${actualizadas.length} actualizada${actualizadas.length !== 1 ? "s" : ""}` : ""));
  };

  const removeRow = async (row) => {
    setRowBusy(row._key);
    try {
      if (row.ID) await deleteEtapa(row.ID);
      const nextRows = rows.filter((r) => r._key !== row._key);
      setRows(nextRows);
      await syncAfterChange(nextRows);
      toast.success("Etapa eliminada");
    } catch (err) {
      toast.error("No se pudo eliminar la etapa", { description: err.message });
    } finally {
      setRowBusy(null);
    }
  };

  const totalIncid = rows.reduce((s, r) => s + (parseFloat(r.incidencia) || 0), 0);
  const incidOk = Math.abs(totalIncid - 100) < 0.01;
  const disponible = Math.max(0, 100 - totalIncid);


  if (!project) return null;

  return (
    <div className="fade-in">
      <div className="home-head mb-5">
        <div>
          <h2 className="home-h2">Configuración · {project.code}</h2>
          <p className="home-sub">Definí las etapas del contrato, unidades y porcentajes de incidencia</p>
        </div>
        <div className="row-c gap-8">
          <button className="btn btn-cream btn-sm" onClick={onBack}>
            <Icon name="chevR" size={15} className="flip-x" /> Volver
          </button>
        </div>
      </div>

      <section className="card">
        <div className="card-head">
          <div className="ch-icon"><Icon name="layers" size={20} /></div>
          <div>
            <h2>Etapas del contrato</h2>
            <div className="ch-sub">
              {rows.length} etapas · incidencia total:&nbsp;
              <span style={{ fontWeight: 700, color: incidOk ? "var(--green)" : totalIncid > 100 ? "var(--red)" : "var(--gold)" }}>
                {totalIncid.toFixed(1)}%
              </span>
              {!incidOk && totalIncid > 0 && <span className="text-caption text-muted"> (debe sumar 100%)</span>}
            </div>
          </div>
          <div className="ch-right row-wrap gap-6">
            <button className="btn btn-ghost btn-sm" onClick={() => descargarPlantillaEtapas(fases)} title="Descargar plantilla .xlsx">
              <Icon name="download" size={15} /> Plantilla
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setImportOpen(true)} disabled={loading}>
              <Icon name="upload" size={15} /> Importar xlsx
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setModal({ mode: "add" })}>
              <Icon name="plus" size={15} /> Agregar etapa
            </button>
          </div>
        </div>

        {loading ? (
          <div className="state-loading">
            <Icon className="spin" name="refresh" size={28} />
          </div>
        ) : (
          <div className="table-scroll">
            <table className="tbl tbl-cards etapas-tbl">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Nombre de etapa</th>
                  <th>Fase / Tag</th>
                  <th>UM</th>
                  <th className="num">Total</th>
                  <th className="num">Costo unit.</th>
                  <th className="num">Incidencia</th>
                  <th><span className="sr-only">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td className="state-empty" colSpan={8}>
                      No hay etapas todavía. Hacé clic en "Agregar etapa" o importalas desde un .xlsx con "Importar xlsx".
                    </td>
                  </tr>
                )}
                {rows.map((row, i) => (
                  <tr key={row._key}>
                    <td className="et-idx" data-label="#">{i + 1}</td>
                    <td className="td-main et-name">{row.nombre_etapa}</td>
                    <td data-label="Fase">
                      {row.fase ? <span className="pill pill-gold et-fase">{row.fase}</span> : <span className="text-muted">—</span>}
                    </td>
                    <td className="text-muted" data-label="UM">{row.UM || "—"}</td>
                    <td className="num" data-label="Total">{row.total ? Number(row.total).toLocaleString("es-AR") : "—"}</td>
                    <td className="num" data-label="Costo unit.">${Number(row.costo_unitario || 0).toLocaleString("es-AR", { maximumFractionDigits: 2 })}</td>
                    <td className="num et-incid" data-label="Incidencia">
                      {row.incidencia ? `${parseFloat(row.incidencia).toFixed(1)}%` : "—"}
                    </td>
                    <td className="td-actions">
                      <div className="row-actions">
                        <button
                          className="btn btn-ghost btn-sm icon-only relative"
                          onClick={() => setInsumosPanel(row)}
                          title="Materiales, personal y máquinas"
                          aria-label={`Recursos planificados de ${row.nombre_etapa}`}
                        >
                          <Icon name="box" size={16} />
                          {row.ID && insumosCounts[row.ID] > 0 && (
                            <span className="count-dot">{insumosCounts[row.ID]}</span>
                          )}
                        </button>
                        <button className="btn btn-ghost btn-sm icon-only"
                          onClick={() => setModal({ mode: "edit", row })} title="Editar" aria-label={`Editar ${row.nombre_etapa}`}>
                          <Icon name="edit" size={16} />
                        </button>
                        <button className="btn btn-ghost btn-sm icon-only text-danger"
                          onClick={() => setConfirmDelete(row)} disabled={rowBusy === row._key} title="Eliminar" aria-label={`Eliminar ${row.nombre_etapa}`}>
                          {rowBusy === row._key
                            ? <Icon className="spin" name="refresh" size={16} />
                            : <Icon name="trash" size={16} />}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="panel-foot">
          <button className="btn btn-ghost btn-sm" onClick={() => setModal({ mode: "add" })}>
            <Icon name="plus" size={15} /> Agregar etapa
          </button>
          {rows.length > 0 && (
            <span style={{ fontSize: 12.5, color: incidOk ? "var(--green)" : "var(--on-cream-2)" }}>
              {incidOk ? "✓ Incidencia completa al 100%" : `Faltan ${(100 - totalIncid).toFixed(1)}% por asignar`}
            </span>
          )}
        </div>
      </section>

      {modal?.mode === "add" && (
        <EtapaModal
          disponible={disponible}
          fases={fases}
          onFaseCreated={(f) => setFases((prev) => [...prev, f].sort((a, b) => a.nombre.localeCompare(b.nombre)))}
          onConfirm={addEtapa}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.mode === "edit" && (
        <EtapaModal
          initial={{ nombre_etapa: modal.row.nombre_etapa, fase: modal.row.fase || "", UM: modal.row.UM || "", total: modal.row.total ?? "", incidencia: modal.row.incidencia ?? "", costo_unitario: modal.row.costo_unitario ?? "" }}
          disponible={disponible}
          fases={fases}
          onFaseCreated={(f) => setFases((prev) => [...prev, f].sort((a, b) => a.nombre.localeCompare(b.nombre)))}
          onConfirm={editEtapa}
          onClose={() => setModal(null)}
        />
      )}

      {importOpen && (
        <ImportEtapasModal
          existentes={rows}
          fases={fases}
          onImport={importEtapas}
          onClose={() => setImportOpen(false)}
        />
      )}

      {insumosPanel && (
        <InsumosPanel
          row={insumosPanel}
          onClose={() => setInsumosPanel(null)}
        />
      )}

      {confirmDelete && (
        <ConfirmModal
          title="Eliminar etapa"
          message={`¿Eliminar la etapa "${confirmDelete.nombre_etapa}"? Esta acción no se puede deshacer.`}
          confirmLabel="Eliminar"
          danger
          busy={rowBusy === confirmDelete._key}
          onConfirm={async () => { await removeRow(confirmDelete); setConfirmDelete(null); }}
          onCancel={() => setConfirmDelete(null)}
        />
      )}

    </div>
  );
}
