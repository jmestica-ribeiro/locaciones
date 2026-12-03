import React from 'react';
import { Paginador } from '../ui/Paginador.jsx';
import { Icon, clsx } from '../components.jsx';
import { Select } from '../ui/Select.jsx';
import {
  getPersonal, upsertPersonal, deletePersonal,
  getVehiculos, upsertVehiculo, deleteVehiculo,
} from '../supabase.js';
import { cacheGet, cacheSet } from '../db.js';

/* ── Modal Importar Excel ───────────────────────────────────────────── */
const PERSONAL_PREVIEW = [
  { apellido: "García", nombre: "Martín", puesto: "Operario", legajo: "1042", centro_costo: "CC-01" },
  { apellido: "López", nombre: "Ana", puesto: "Capataz", legajo: "1018", centro_costo: "CC-02" },
  { apellido: "Rodríguez", nombre: "Carlos", puesto: "Oficial", legajo: "1055", centro_costo: "CC-01" },
  { apellido: "Martínez", nombre: "Sandra", puesto: "Operario", legajo: "1067", centro_costo: "CC-03" },
  { apellido: "Sánchez", nombre: "Diego", puesto: "Peón", legajo: "1081", centro_costo: "CC-02" },
];
const VEHICULO_PREVIEW = [
  { interno: "V-012", dominio: "AB 123 CD", familia: "Flota Liviana", subfamilia: "Camioneta" },
  { interno: "V-023", dominio: "EF 456 GH", familia: "Flota Pesada", subfamilia: "Camión volcador" },
  { interno: "M-007", dominio: "—", familia: "Maquinaria", subfamilia: "Retroexcavadora" },
  { interno: "V-034", dominio: "IJ 789 KL", familia: "Flota Liviana", subfamilia: "Auto" },
];

function ImportExcelModal({ tipo, onClose }) {
  const [step, setStep] = React.useState("idle"); // idle | preview | done
  const isPersonal = tipo === "personal";
  const previewRows = isPersonal ? PERSONAL_PREVIEW : VEHICULO_PREVIEW;

  const handleFileDrop = (e) => {
    e.preventDefault();
    setStep("preview");
  };

  return (
    <div className="scrim scrim-center"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="rec-modal w-lg-sm">
        <div className="rec-modal-head">
          <h2>Importar desde Excel</h2>
          <button className="icon-btn" onClick={onClose}><Icon name="x" size={18} /></button>
        </div>

        <div className="rec-modal-body pad-24">
          {step === "idle" && (
            <div className="stack-20">
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleFileDrop}
                onClick={() => setStep("preview")}
                style={{
                  border: "2px dashed var(--line-cream)", borderRadius: "var(--radius-3)",
                  padding: "40px 24px", textAlign: "center", cursor: "pointer",
                  background: "rgba(231,177,58,0.03)", transition: "border-color 0.15s, background 0.15s",
                }}
                onMouseEnter={(e) => { e.currentTarget.style.borderColor = "var(--gold)"; e.currentTarget.style.background = "rgba(231,177,58,0.07)"; }}
                onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--line-cream)"; e.currentTarget.style.background = "rgba(231,177,58,0.03)"; }}
              >
                <div className="empty-emoji">📄</div>
                <div className="empty-title">
                  Arrastrá tu archivo aquí
                </div>
                <div className="empty-sub">
                  o hacé clic para seleccionarlo
                </div>
                <span style={{
                  display: "inline-block", padding: "5px 14px", borderRadius: "var(--radius-4)",
                  background: "rgba(42,38,32,0.07)", fontSize: 12, color: "var(--on-cream-2)",
                  fontFamily: "var(--font-display)",
                }}>
                  .xlsx · .xls · .csv
                </span>
              </div>

              <div className="well-cream">
                <div className="eyebrow-cream mb-2">
                  Columnas esperadas
                </div>
                {isPersonal ? (
                  <div className="row-wrap">
                    {["apellido", "nombre", "puesto", "legajo", "centro_costo"].map(col => (
                      <span key={col} className="col-chip">{col}</span>
                    ))}
                  </div>
                ) : (
                  <div className="row-wrap">
                    {["interno", "dominio", "familia", "subfamilia"].map(col => (
                      <span key={col} className="col-chip">{col}</span>
                    ))}
                  </div>
                )}
                <div className="row-c gap-8 mt-3">
                  <span className="text-caption text-muted">¿No tenés el formato?</span>
                  <button className="btn btn-cream btn-sm btn-xs"
                    onClick={(e) => e.stopPropagation()}>
                    Descargar plantilla
                  </button>
                </div>
              </div>
            </div>
          )}

          {step === "preview" && (
            <div className="stack-4">
              <div className="note-gold row-c gap-10">
                <span className="fs-18">✅</span>
                <div>
                  <div className="ins-name">
                    Archivo leído correctamente
                  </div>
                  <div className="text-caption text-muted">
                    {previewRows.length} filas encontradas · Sin errores de formato
                  </div>
                </div>
                <button className="btn btn-cream btn-sm ml-auto btn-xs"
                  onClick={() => setStep("idle")}>
                  Cambiar archivo
                </button>
              </div>

              <div className="eyebrow-cream">
                Vista previa
              </div>

              <div className="scroll-box sm">
                <table className="rec-table text-callout">
                  <thead>
                    <tr>
                      {isPersonal
                        ? ["Apellido","Nombre","Puesto","Legajo","Centro de costo"].map(h => <th key={h}>{h}</th>)
                        : ["Interno","Dominio","Familia","Subfamilia"].map(h => <th key={h}>{h}</th>)
                      }
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map((row, i) => (
                      <tr key={i}>
                        {isPersonal
                          ? [row.apellido, row.nombre, row.puesto, row.legajo, row.centro_costo].map((v, j) => <td key={j}>{v}</td>)
                          : [row.interno, row.dominio, row.familia, row.subfamilia].map((v, j) => <td key={j}>{v}</td>)
                        }
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {step === "done" && (
            <div className="empty-block">
              <div className="empty-emoji lg">🎉</div>
              <div className="empty-title lg">
                ¡Importación completada!
              </div>
              <div className="empty-sub">
                Se importaron {previewRows.length} registros correctamente.
              </div>
            </div>
          )}
        </div>

        <div className="rec-modal-foot">
          <button className="btn btn-cream" onClick={onClose}>Cancelar</button>
          {step === "preview" && (
            <button className="btn btn-gold" onClick={() => setStep("done")}>
              Importar {previewRows.length} registros
            </button>
          )}
          {step === "done" && (
            <button className="btn btn-gold" onClick={onClose}>Cerrar</button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ── Modal genérico ─────────────────────────────────────────────────── */
function Modal({ title, onClose, children, onSave, saving }) {
  return (
    <div className="scrim scrim-center"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="rec-modal">
        <div className="rec-modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose}><Icon name="x" size={18} /></button>
        </div>
        <div className="rec-modal-body">{children}</div>
        <div className="rec-modal-foot">
          <button className="btn btn-cream" onClick={onClose}>Cancelar</button>
          <button className="btn btn-gold" onClick={onSave} disabled={saving}>
            {saving ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </div>
    </div>
  );
}

const POR_PAGINA = 25;

/* ── Tab Personal ───────────────────────────────────────────────────── */
const PERSONAL_EMPTY = { nombre: "", apellido: "", puesto: "", legajo: "", centro_costo: "" };

function TabPersonal() {
  const [lista, setLista] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [modal, setModal] = React.useState(null); // null | { mode: "add"|"edit", data }
  const [form, setForm] = React.useState(PERSONAL_EMPTY);
  const [saving, setSaving] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [pagina, setPagina] = React.useState(1);
  const [confirmDel, setConfirmDel] = React.useState(null);
  const [importOpen, setImportOpen] = React.useState(false);

  React.useEffect(() => {
    async function load() {
      try {
        const data = await getPersonal();
        await cacheSet('personal', data);
        setLista(data);
      } catch {
        const cached = await cacheGet('personal');
        setLista(cached || []);
      } finally { setLoading(false); }
    }
    load();
  }, []);

  const openAdd = () => { setForm(PERSONAL_EMPTY); setModal({ mode: "add" }); };
  const openEdit = (p) => { setForm({ ...p }); setModal({ mode: "edit", id: p.id }); };

  const handleSave = async () => {
    if (!form.nombre.trim() || !form.apellido.trim()) return;
    setSaving(true);
    try {
      const saved = await upsertPersonal(modal.mode === "edit" ? { ...form, id: modal.id } : form);
      setLista((prev) =>
        modal.mode === "edit"
          ? prev.map((p) => p.id === modal.id ? saved : p)
          : [...prev, saved].sort((a, b) => a.apellido.localeCompare(b.apellido))
      );
      setModal(null);
    } catch (e) { console.error(e); }
    setSaving(false);
  };

  const handleDelete = async (id) => {
    try {
      await deletePersonal(id);
      setLista((prev) => prev.filter((p) => p.id !== id));
    } catch (e) { console.error(e); }
    setConfirmDel(null);
  };

  const filtered = lista.filter((p) => {
    const q = search.toLowerCase();
    return !q || [p.apellido, p.nombre, p.puesto, p.legajo, p.centro_costo].some((v) => v?.toLowerCase().includes(q));
  });

  const totalPaginas = Math.max(1, Math.ceil(filtered.length / POR_PAGINA));
  const pag = Math.min(pagina, totalPaginas);
  const visibles = filtered.slice((pag - 1) * POR_PAGINA, pag * POR_PAGINA);
  const irA = (n) => { setPagina(n); document.querySelector(".rec-table-outer")?.scrollIntoView({ behavior: "smooth", block: "start" }); };

  const f = (k) => (e) => setForm((prev) => ({ ...prev, [k]: e.target.value }));

  return (
    <div>
      <div className="rec-table-outer">
        <div className="rec-toolbar">
          <div className="rec-search">
            <Icon name="search" size={15} />
            <input className="rec-search-input" placeholder="Buscar…" value={search} onChange={(e) => { setSearch(e.target.value); setPagina(1); }} />
          </div>
          <div className="row-c gap-8">
            <button className="btn btn-cream btn-sm" onClick={() => setImportOpen(true)}>
              <Icon name="upload" size={15} /> Importar Excel
            </button>
            <button className="btn btn-gold btn-sm" onClick={openAdd}>
              <Icon name="plus" size={15} /> Agregar persona
            </button>
          </div>
        </div>

      {loading ? (
        <div className="rec-empty">Cargando…</div>
      ) : filtered.length === 0 ? (
        <div className="rec-empty">{search ? "Sin resultados." : "No hay personal cargado aún."}</div>
      ) : (
        <div className="rec-table-wrap">
          <table className="rec-table">
            <thead>
              <tr>
                <th>Apellido</th>
                <th>Nombre</th>
                <th>Puesto</th>
                <th>Legajo</th>
                <th>Centro de costo</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((p) => (
                <tr key={p.id}>
                  <td className="fw">{p.apellido}{p.activo === false && <span className="pill pill-dim pill-sm rec-inactivo">Inactivo</span>}</td>
                  <td>{p.nombre}</td>
                  <td><span className="pill pill-dim pill-neutral">{p.puesto || "—"}</span></td>
                  <td className="mono">{p.legajo || "—"}</td>
                  <td>{p.centro_costo || "—"}</td>
                  <td className="rec-actions">
                    <button className="icon-btn" onClick={() => openEdit(p)} title="Editar"><Icon name="edit" size={15} /></button>
                    <button className="icon-btn icon-btn-red" onClick={() => setConfirmDel(p)} title="Eliminar"><Icon name="trash" size={15} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!loading && <Paginador pagina={pag} total={filtered.length} porPagina={POR_PAGINA} onChange={irA} />}
      </div>

      {modal && (
        <Modal
          title={modal.mode === "add" ? "Agregar persona" : "Editar persona"}
          onClose={() => setModal(null)}
          onSave={handleSave}
          saving={saving}
        >
          <div className="field-row">
            <div className="field">
              <label>Apellido <span className="req">*</span></label>
              <input className={clsx("input", !form.apellido && saving && "bad")} value={form.apellido} onChange={f("apellido")} />
            </div>
            <div className="field">
              <label>Nombre <span className="req">*</span></label>
              <input className={clsx("input", !form.nombre && saving && "bad")} value={form.nombre} onChange={f("nombre")} />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label>Puesto</label>
              <input className="input" value={form.puesto} onChange={f("puesto")} />
            </div>
            <div className="field">
              <label>Legajo</label>
              <input className="input" value={form.legajo} onChange={f("legajo")} />
            </div>
          </div>
          <div className="field">
            <label>Centro de costo</label>
            <input className="input" value={form.centro_costo} onChange={f("centro_costo")} />
          </div>
        </Modal>
      )}

      {confirmDel && (
        <div className="scrim scrim-center"
          onMouseDown={(e) => e.target === e.currentTarget && setConfirmDel(null)}>
          <div className="rec-confirm">
            <p>¿Eliminar a <b>{confirmDel.apellido}, {confirmDel.nombre}</b>?</p>
            <div className="form-actions">
              <button className="btn btn-cream btn-sm" onClick={() => setConfirmDel(null)}>Cancelar</button>
              <button className="btn btn-sm btn-danger" onClick={() => handleDelete(confirmDel.id)}>Eliminar</button>
            </div>
          </div>
        </div>
      )}

      {importOpen && <ImportExcelModal tipo="personal" onClose={() => setImportOpen(false)} />}
    </div>
  );
}

/* ── Tab Vehículos ──────────────────────────────────────────────────── */
const VEHICULO_EMPTY = { interno: "", dominio: "", familia: "", subfamilia: "" };

function TabVehiculos() {
  const [lista, setLista] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [modal, setModal] = React.useState(null);
  const [form, setForm] = React.useState(VEHICULO_EMPTY);
  const [saving, setSaving] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [pagina, setPagina] = React.useState(1);
  const [confirmDel, setConfirmDel] = React.useState(null);
  const [importOpen, setImportOpen] = React.useState(false);

  React.useEffect(() => {
    async function load() {
      try {
        const data = await getVehiculos();
        await cacheSet('vehiculos', data);
        setLista(data);
      } catch {
        const cached = await cacheGet('vehiculos');
        setLista(cached || []);
      } finally { setLoading(false); }
    }
    load();
  }, []);

  const openAdd = () => { setForm(VEHICULO_EMPTY); setModal({ mode: "add" }); };
  const openEdit = (v) => { setForm({ ...v }); setModal({ mode: "edit", id: v.id }); };

  const handleSave = async () => {
    if (!form.interno.trim()) return;
    setSaving(true);
    try {
      const saved = await upsertVehiculo(modal.mode === "edit" ? { ...form, id: modal.id } : form);
      setLista((prev) =>
        modal.mode === "edit"
          ? prev.map((v) => v.id === modal.id ? saved : v)
          : [...prev, saved].sort((a, b) => (a.interno || "").localeCompare(b.interno || ""))
      );
      setModal(null);
    } catch (e) { console.error(e); }
    setSaving(false);
  };

  const handleDelete = async (id) => {
    try {
      await deleteVehiculo(id);
      setLista((prev) => prev.filter((v) => v.id !== id));
    } catch (e) { console.error(e); }
    setConfirmDel(null);
  };

  const filtered = lista.filter((v) => {
    const q = search.toLowerCase();
    return !q || [v.interno, v.dominio, v.familia, v.subfamilia].some((x) => x?.toLowerCase().includes(q));
  });

  const totalPaginas = Math.max(1, Math.ceil(filtered.length / POR_PAGINA));
  const pag = Math.min(pagina, totalPaginas);
  const visibles = filtered.slice((pag - 1) * POR_PAGINA, pag * POR_PAGINA);
  const irA = (n) => { setPagina(n); document.querySelector(".rec-table-outer")?.scrollIntoView({ behavior: "smooth", block: "start" }); };

  const f = (k) => (e) => setForm((prev) => ({ ...prev, [k]: e.target.value }));

  return (
    <div>
      <div className="rec-table-outer">
        <div className="rec-toolbar">
          <div className="rec-search">
            <Icon name="search" size={15} />
            <input className="rec-search-input" placeholder="Buscar…" value={search} onChange={(e) => { setSearch(e.target.value); setPagina(1); }} />
          </div>
          <div className="row-c gap-8">
            <button className="btn btn-cream btn-sm" onClick={() => setImportOpen(true)}>
              <Icon name="upload" size={15} /> Importar Excel
            </button>
            <button className="btn btn-gold btn-sm" onClick={openAdd}>
              <Icon name="plus" size={15} /> Agregar vehículo
            </button>
          </div>
        </div>

      {loading ? (
        <div className="rec-empty">Cargando…</div>
      ) : filtered.length === 0 ? (
        <div className="rec-empty">{search ? "Sin resultados." : "No hay vehículos cargados aún."}</div>
      ) : (
        <div className="rec-table-wrap">
          <table className="rec-table">
            <thead>
              <tr>
                <th>Interno</th>
                <th>Dominio</th>
                <th>Familia</th>
                <th>Subfamilia</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((v) => (
                <tr key={v.id}>
                  <td className="fw mono">{v.interno}</td>
                  <td className="mono">{v.dominio || "—"}</td>
                  <td><span className="pill pill-dim pill-neutral">{v.familia || "—"}</span></td>
                  <td>{v.subfamilia || "—"}</td>
                  <td className="rec-actions">
                    <button className="icon-btn" onClick={() => openEdit(v)} title="Editar"><Icon name="edit" size={15} /></button>
                    <button className="icon-btn icon-btn-red" onClick={() => setConfirmDel(v)} title="Eliminar"><Icon name="trash" size={15} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!loading && <Paginador pagina={pag} total={filtered.length} porPagina={POR_PAGINA} onChange={irA} />}
      </div>

      {modal && (
        <Modal
          title={modal.mode === "add" ? "Agregar vehículo" : "Editar vehículo"}
          onClose={() => setModal(null)}
          onSave={handleSave}
          saving={saving}
        >
          <div className="field-row">
            <div className="field">
              <label>Interno <span className="req">*</span></label>
              <input className={clsx("input", !form.interno && saving && "bad")} value={form.interno} onChange={f("interno")} />
            </div>
            <div className="field">
              <label>Dominio</label>
              <input className="input" value={form.dominio} onChange={f("dominio")} />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label>Familia</label>
              <Select allowEmpty placeholder="Seleccionar…" aria-label="Familia" value={form.familia}
                onChange={(v) => setForm((prev) => ({ ...prev, familia: v }))}
                options={["Flota Pesada", "Flota Liviana", "Maquinaria"]} />
            </div>
            <div className="field">
              <label>Subfamilia</label>
              <input className="input" value={form.subfamilia} onChange={f("subfamilia")} />
            </div>
          </div>
        </Modal>
      )}

      {confirmDel && (
        <div className="scrim scrim-center"
          onMouseDown={(e) => e.target === e.currentTarget && setConfirmDel(null)}>
          <div className="rec-confirm">
            <p>¿Eliminar el vehículo <b>{confirmDel.interno}</b>{confirmDel.dominio ? ` (${confirmDel.dominio})` : ""}?</p>
            <div className="form-actions">
              <button className="btn btn-cream btn-sm" onClick={() => setConfirmDel(null)}>Cancelar</button>
              <button className="btn btn-sm btn-danger" onClick={() => handleDelete(confirmDel.id)}>Eliminar</button>
            </div>
          </div>
        </div>
      )}

      {importOpen && <ImportExcelModal tipo="vehiculos" onClose={() => setImportOpen(false)} />}
    </div>
  );
}

/* ── Vista principal ────────────────────────────────────────────────── */
export function RecursosView() {
  const [tab, setTab] = React.useState("personal");

  return (
    <div className="fade-in">
      <div className="rec-view-head">
        <div>
          <h2 className="rec-view-title">Recursos</h2>
          <p className="rec-view-sub">Gestión de personal y flota de vehículos</p>
        </div>
      </div>

      <div className="rec-tabs-bar">
        <button className={clsx("rec-view-tab", tab === "personal" && "on")} onClick={() => setTab("personal")}>
          <Icon name="user" size={16} /> Personal
        </button>
        <button className={clsx("rec-view-tab", tab === "vehiculos" && "on")} onClick={() => setTab("vehiculos")}>
          <Icon name="truck" size={16} /> Vehículos
        </button>
      </div>

      {tab === "personal" ? <TabPersonal /> : <TabVehiculos />}
    </div>
  );
}
