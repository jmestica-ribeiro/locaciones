import React, { useState } from 'react';
import { Icon } from '../components.jsx';
import { Select } from '../ui/Select.jsx';

const ESTADOS = ["En curso", "Pausado", "Finalizado"];
const TIPOS = ["Locaciones"];
const CECOS = ["MS YPF VMLOC"];
const CLIENTES = ["YPF"];

const empty = () => ({
  ID_Proyecto: "",
  Cliente: "",
  Ubicación: "",
  Descripción: "",
  Estado: "En curso",
  Tipo_Proyecto: "",
  CECO: "",
});

export function NuevoProyecto({ onClose, onSave }) {
  const [form, setForm] = useState(empty());
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const validate = () => {
    const e = {};
    if (!form.ID_Proyecto.trim()) e.ID_Proyecto = "Requerido";
    if (!form.Cliente.trim()) e.Cliente = "Requerido";
    return e;
  };

  const handleSave = async () => {
    const e = validate();
    if (Object.keys(e).length) { setErrors(e); return; }
    setSaving(true);
    try {
      await onSave(form);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="scrim" onClick={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="drawer">
        <div className="drawer-head">
          <div className="ch-icon"><Icon name="plus" size={20} /></div>
          <div>
            <h2>Nuevo proyecto</h2>
            <p>Completá los datos para crear el proyecto</p>
          </div>
          <button className="btn btn-cream btn-sm ml-auto" onClick={onClose}>
            <Icon name="x" size={16} />
          </button>
        </div>

        <div className="drawer-body">
          <div className="field">
            <label>Código / ID del proyecto <span className="req">*</span></label>
            <input
              className={`input${errors.ID_Proyecto ? " bad" : ""}`}
              placeholder="Ej: RP69, PROMEBA-ACHA"
              value={form.ID_Proyecto}
              onChange={(e) => { set("ID_Proyecto", e.target.value); setErrors((er) => ({ ...er, ID_Proyecto: undefined })); }}
            />
            {errors.ID_Proyecto && <div className="err">{errors.ID_Proyecto}</div>}
          </div>

          <div className="field">
            <label>Cliente <span className="req">*</span></label>
            <Select
              allowEmpty
              aria-label="Cliente"
              options={CLIENTES}
              value={form.Cliente}
              bad={!!errors.Cliente}
              onChange={(v) => { set("Cliente", v); setErrors((er) => ({ ...er, Cliente: undefined })); }}
            />
            {errors.Cliente && <div className="err">{errors.Cliente}</div>}
          </div>

          <div className="field-row grid-2">
            <div className="field mb-0">
              <label>Ubicación</label>
              <input className="input" placeholder="Ej: Gral. Acha" value={form.Ubicación} onChange={(e) => set("Ubicación", e.target.value)} />
            </div>
            <div className="field mb-0">
              <label>CECO</label>
              <Select allowEmpty aria-label="CECO" options={CECOS} value={form.CECO} onChange={(v) => set("CECO", v)} />
            </div>
          </div>

          <div style={{ height: 20 }} />

          <div className="field-row grid-2">
            <div className="field mb-0">
              <label>Estado</label>
              <Select aria-label="Estado" options={ESTADOS} value={form.Estado} onChange={(v) => set("Estado", v)} />
            </div>
            <div className="field mb-0">
              <label>Tipo de proyecto</label>
              <Select allowEmpty aria-label="Tipo de proyecto" options={TIPOS} value={form.Tipo_Proyecto} onChange={(v) => set("Tipo_Proyecto", v)} />
            </div>
          </div>

          <div style={{ height: 20 }} />

          <div className="field">
            <label>Descripción</label>
            <textarea
              className="textarea"
              rows={3}
              placeholder="Breve descripción de la obra"
              value={form.Descripción}
              onChange={(e) => set("Descripción", e.target.value)}
            />
          </div>
        </div>

        <div className="drawer-foot" style={{ justifyContent: "flex-end" }}>
          <button className="btn btn-cream" onClick={onClose}>Cancelar</button>
          <button className="btn btn-gold" onClick={handleSave} disabled={saving}>
            {saving
              ? <><Icon className="spin" name="refresh" size={15} /> Guardando…</>
              : <><Icon name="plus" size={15} /> Crear proyecto</>}
          </button>
        </div>
      </div>
    </div>
  );
}
