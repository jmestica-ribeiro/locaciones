import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Icon, fmt } from '../components.jsx';
import { Select } from '../ui/Select.jsx';
import { TIPOS_INSUMO, tipoDe, insumoVacio, agruparPorTipo } from '../insumoTipos.js';
import { TipoInsumoPicker, AgregarRecursoBtns } from '../ui/InsumoTipo.jsx';
import { useToast } from '../ui/toastContext.js';
import { useProjects } from '../context/ProjectsContext.jsx';
import { getEtapasByProyecto, upsertEtapas, deleteEtapa, renombrarEtapaEnAvances, getFases, insertFase, getInsumosByEtapa, upsertInsumo, deleteInsumo } from '../supabase.js';
import { cacheGet, cacheSet } from '../db.js';
import { descargarPlantillaEtapas, parseEtapasXlsx } from '../etapasXlsx.js';
import { EtapasGrid } from './EtapasGrid.jsx';

// ── Eliminar proyecto: hay que escribir el código para confirmar ──────────────
function EliminarProyectoModal({ code, onConfirm, onCancel }) {
  const [texto, setTexto] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const coincide = texto.trim() === code;

  const eliminar = async () => {
    setBusy(true); setError("");
    try { await onConfirm(); }
    catch (e) { setError(e.message || "No se pudo eliminar el proyecto"); setBusy(false); }
  };

  return (
    <div className="pb-scrim z-4" onClick={(e) => e.target === e.currentTarget && !busy && onCancel()}>
      <div className="pb-modal w-sm">
        <div className="pb-body pb-body-dialog stack-4">
          <h3 className="dlg-title">Eliminar proyecto {code}</h3>
          <p className="dlg-msg">
            Se borran el proyecto, sus etapas, partes diarios, recursos, curvas de plan y fotos.
            <b> Esta acción no se puede deshacer.</b>
          </p>
          <div className="field">
            <label>Escribí <b>{code}</b> para confirmar</label>
            <input className="input" value={texto} onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && coincide && !busy && eliminar()}
              autoFocus disabled={busy} autoComplete="off" />
          </div>
          {error && <div className="err">{error}</div>}
        </div>
        <div className="pb-foot foot-end">
          <button className="btn btn-cream btn-sm" onClick={onCancel} disabled={busy}>Cancelar</button>
          <button className="btn btn-sm btn-danger" onClick={eliminar} disabled={!coincide || busy}>
            {busy ? "Eliminando…" : "Eliminar proyecto"}
          </button>
        </div>
      </div>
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
  const { projects, refreshProject, deleteProject } = useProjects();
  const project = projects.find((p) => p.id === pid) || null;
  const [eliminando, setEliminando] = useState(false);
  const [gridDirty, setGridDirty] = useState(false);
  const [gridVersion, setGridVersion] = useState(0); // remonta la grilla cuando cambian las etapas guardadas
  const onBack = async () => {
    if (gridDirty && !window.confirm("Hay cambios sin guardar en las etapas. ¿Salir igual?")) return;
    await refreshProject(pid);
    navigate(`/proyectos/${pid}`);
  };
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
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
        setGridVersion((v) => v + 1);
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
        setGridVersion((v) => v + 1);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [pid]);

  const syncAfterChange = async (nextRows) => {
    await cacheSet(`etapas_${pid}`, nextRows);
    await refreshProject(pid);
  };

  // Guarda todo lo editado en la grilla: fases nuevas, altas, cambios, renombres y bajas
  const guardarEtapas = async ({ nuevas, modificadas, eliminadas, renombres }) => {
    try {
      // Fases escritas que no existen: se crean (en mayúsculas, como el selector anterior)
      const porNombre = new Map(fases.map((f) => [f.nombre.toUpperCase(), f.nombre]));
      const faltan = [...new Set([...nuevas, ...modificadas]
        .map((f) => f.fase.trim().toUpperCase()).filter((f) => f && !porNombre.has(f)))];
      const creadas = [];
      for (const nombre of faltan) { const f = await insertFase(nombre); creadas.push(f); porNombre.set(nombre, f.nombre); }
      if (creadas.length) setFases((prev) => [...prev, ...creadas].sort((a, b) => a.nombre.localeCompare(b.nombre)));

      const num = (v) => {
        let t = String(v ?? "").replace(/[\s$%]/g, "");
        if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
        else if ((t.match(/\./g) || []).length > 1) t = t.replace(/\./g, "");
        return t ? Number(t) : null;
      };
      const payload = (f) => ({
        ...(f.ID != null ? { ID: f.ID } : {}),
        ID_Proyecto: pid,
        nombre_etapa: f.nombre_etapa.trim(),
        fase: f.fase.trim() ? porNombre.get(f.fase.trim().toUpperCase()) : "",
        UM: f.UM.trim() || null,
        total: num(f.total),
        incidencia: num(f.incidencia),
        costo_unitario: num(f.costo_unitario) || 0,
      });

      for (const f of eliminadas) await deleteEtapa(f.ID);
      const [insertadas, actualizadas] = await Promise.all([
        nuevas.length ? upsertEtapas(nuevas.map(payload)) : [],
        modificadas.length ? upsertEtapas(modificadas.map(payload)) : [],
      ]);
      let avancesRenombrados = 0;
      for (const r of renombres) avancesRenombrados += await renombrarEtapaEnAvances(pid, r.antes, r.despues);

      const fuera = new Set(eliminadas.map((f) => f.ID));
      const actPorId = new Map(actualizadas.map((e) => [e.ID, e]));
      const nextRows = [
        ...rows.filter((r) => !fuera.has(r.ID)).map((r) => actPorId.has(r.ID) ? { ...actPorId.get(r.ID), _key: r.ID } : r),
        ...insertadas.map((e) => ({ ...e, _key: e.ID })),
      ];
      setRows(nextRows);
      setInsumosCounts((prev) => ({ ...prev, ...Object.fromEntries(insertadas.map((e) => [e.ID, 0])) }));
      setGridVersion((v) => v + 1);
      await syncAfterChange(nextRows);
      const partes = [
        insertadas.length && `${insertadas.length} agregada${insertadas.length !== 1 ? "s" : ""}`,
        actualizadas.length && `${actualizadas.length} actualizada${actualizadas.length !== 1 ? "s" : ""}`,
        eliminadas.length && `${eliminadas.length} eliminada${eliminadas.length !== 1 ? "s" : ""}`,
      ].filter(Boolean).join(" · ");
      toast.success(`Etapas guardadas: ${partes}`,
        avancesRenombrados ? { description: `${avancesRenombrados} avance${avancesRenombrados !== 1 ? "s" : ""} actualizado${avancesRenombrados !== 1 ? "s" : ""} con el nombre nuevo` } : undefined);
    } catch (err) {
      toast.error("No se pudieron guardar las etapas", { description: err.message });
      // Puede haber quedado guardado una parte: se recarga lo que hay en la base
      try {
        const etapas = await getEtapasByProyecto(pid);
        setRows((etapas || []).map((e) => ({ ...e, _key: e.ID })));
        setGridVersion((v) => v + 1);
      } catch { /* sin conexión: queda el borrador */ }
      throw err;
    }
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
    setGridVersion((v) => v + 1);
    await syncAfterChange(nextRows);
    setImportOpen(false);
    toast.success(`${insertadas.length} etapa${insertadas.length !== 1 ? "s" : ""} importada${insertadas.length !== 1 ? "s" : ""}` +
      (actualizadas.length ? ` · ${actualizadas.length} actualizada${actualizadas.length !== 1 ? "s" : ""}` : ""));
  };

  const totalIncid = rows.reduce((s, r) => s + (parseFloat(r.incidencia) || 0), 0);
  const incidOk = Math.abs(totalIncid - 100) < 0.01;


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
            <button className="btn btn-ghost btn-sm" onClick={() => setImportOpen(true)} disabled={loading || gridDirty}
              title={gridDirty ? "Guardá o descartá los cambios antes de importar" : undefined}>
              <Icon name="upload" size={15} /> Importar xlsx
            </button>
          </div>
        </div>

        {loading ? (
          <div className="state-loading">
            <Icon className="spin" name="refresh" size={28} />
          </div>
        ) : (
          <EtapasGrid
            key={gridVersion}
            rows={rows}
            fases={fases}
            insumosCounts={insumosCounts}
            onSave={guardarEtapas}
            onRecursos={(id) => setInsumosPanel(rows.find((r) => r.ID === id))}
            onDirtyChange={setGridDirty}
          />
        )}
      </section>

      <section className="card danger-zone">
        <div>
          <h3>Eliminar proyecto</h3>
          <p>Borra el proyecto con todas sus etapas, partes diarios y fotos. No se puede deshacer.</p>
        </div>
        <button className="btn btn-sm btn-danger" onClick={() => setEliminando(true)}>
          <Icon name="trash" size={15} /> Eliminar proyecto
        </button>
      </section>

      {eliminando && (
        <EliminarProyectoModal
          code={project.code}
          onCancel={() => setEliminando(false)}
          onConfirm={async () => {
            const res = await deleteProject(pid);
            toast.success(`Proyecto ${project.code} eliminado` + (res?.avances ? ` (${res.avances} registros de avance)` : ""));
            navigate("/proyectos", { replace: true });
          }}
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

    </div>
  );
}
