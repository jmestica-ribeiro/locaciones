import React from 'react';
import { Icon, clsx, fmt } from '../components.jsx';
import { Select } from '../ui/Select.jsx';
import { getPersonal, getVehiculos } from '../supabase.js';
import { personalDeLocacion, vehiculosDeLocacion } from '../recursosLocacion.js';
import { cacheGet, cacheSet } from '../db.js';
import { FotosUploader } from '../components/FotosUploader.jsx';
import { DatePicker } from '../ui/DatePicker.jsx';
import { RecursoPicker } from '../ui/RecursoPicker.jsx';
import { RecursosElegidos } from '../ui/RecursosElegidos.jsx';
import { todayISO, toISO, addDays } from '../ui/fechas.js';

const NPT_MOTIVOS = [
  "Clima adverso", "Falta de materiales", "Rotura de equipo",
  "Falta de frente de trabajo", "Espera de inspección",
  "Permisos / habilitaciones", "Otro",
];

let _avId = 1;
const newAvance = () => ({
  id: "av" + _avId++,
  fase: "", etapaId: "", valor: "", desc: "",
  npt: null,
  recursos: [],   // array de { nombre, tipo: "vehiculo"|"personal" }
});

/* ── Selector de recursos por tipo ──────────────────────────── */
function RecursosSelector({ recursos, onChange, poolPersonal, poolVehiculos, ceco }) {
  const [tab, setTab] = React.useState("vehiculo");

  const pool = tab === "vehiculo" ? poolVehiculos : poolPersonal;

  const isOn = (id) => recursos.some((r) => r.id === id);

  const toggle = (item) => {
    if (isOn(item.id)) {
      onChange(recursos.filter((r) => r.id !== item.id));
    } else {
      const nombre = tab === "vehiculo"
        ? [item.interno, item.dominio].filter(Boolean).join(" · ")
        : `${item.apellido}, ${item.nombre}`;
      onChange([...recursos, {
        id: item.id, nombre, tipo: tab, horas: "",
        puesto: item.puesto || null,
        familia: item.familia || null,
        subfamilia: item.subfamilia || null,
      }]);
    }
  };

  const updHoras = (id, horas) => {
    onChange((prev) => prev.map((r) => r.id === id ? { ...r, horas } : r));
  };

  const countVehiculos = recursos.filter((r) => r.tipo === "vehiculo").length;
  const countPersonal  = recursos.filter((r) => r.tipo === "personal").length;


  return (
    <div className="rec-section">
      <div className="rec-header">
        <span className="rec-lbl">
          <Icon name="resources" size={14} />
          Recursos utilizados
          {recursos.length > 0 && (
            <span className="rec-total-badge">{recursos.length}</span>
          )}
        </span>
        <div className="rec-tabs">
          <button
            className={clsx("rec-tab", tab === "vehiculo" && "on")}
            onClick={() => setTab("vehiculo")}
          >
            <Icon name="truck" size={14} />
            Vehículos
            {countVehiculos > 0 && <span className="rec-tab-badge">{countVehiculos}</span>}
          </button>
          <button
            className={clsx("rec-tab", tab === "personal" && "on")}
            onClick={() => setTab("personal")}
          >
            <Icon name="user" size={14} />
            Personal
            {countPersonal > 0 && <span className="rec-tab-badge">{countPersonal}</span>}
          </button>
        </div>
      </div>

      <RecursoPicker
        key={tab}
        tipo={tab}
        pool={pool}
        seleccionados={new Set(recursos.map((r) => r.id))}
        onToggle={toggle}
        vacio={tab === "vehiculo"
          ? (ceco ? `No hay equipos activos asignados al centro de costo ${ceco}.` : "Esta locación no tiene centro de costo: sin él no se pueden ofrecer equipos.")
          : undefined}
      />

      <RecursosElegidos
        items={recursos.map((r) => ({
          key: r.id, tipo: r.tipo, nombre: r.nombre, horas: r.horas,
          meta: r.tipo === "personal" ? r.puesto : [r.familia, r.subfamilia].filter(Boolean).join(" / "),
        }))}
        onHoras={updHoras}
        onQuitar={(id) => onChange(recursos.filter((x) => x.id !== id))}
      />
    </div>
  );
}

/* ── ParteBuilder principal ──────────────────────────────────── */
export function ParteBuilder({ project, onClose, onSave }) {
  const hoy = todayISO();
  const ayer = toISO(addDays(new Date(), -1));
  const [fecha, setFecha] = React.useState(hoy);
  const listaRef = React.useRef(null);
  const [avances, setAvances] = React.useState([newAvance()]);
  const [plegados, setPlegados] = React.useState(() => new Set()); // ids de avances colapsados
  const [obs, setObs] = React.useState("");
  const [fotos, setFotos] = React.useState([]);
  const [step, setStep] = React.useState(1);
  const [showErr, setShowErr] = React.useState(false);
  const [poolPersonal, setPoolPersonal] = React.useState([]);
  const [poolVehiculos, setPoolVehiculos] = React.useState([]);

  React.useEffect(() => {
    async function loadRecursos() {
      try {
        const [personal, vehiculos] = await Promise.all([getPersonal({ soloActivos: true }), getVehiculos({ soloActivos: true })]);
        setPoolPersonal(personalDeLocacion(personal, project.ceco));
        setPoolVehiculos(vehiculosDeLocacion(vehiculos, project.ceco));
        await cacheSet('personal', personal);
        await cacheSet('vehiculos', vehiculos);
      } catch {
        // Offline: cargar desde caché
        const [personal, vehiculos] = await Promise.all([
          cacheGet('personal'),
          cacheGet('vehiculos'),
        ]);
        if (personal) setPoolPersonal(personalDeLocacion(personal, project.ceco));
        if (vehiculos) setPoolVehiculos(vehiculosDeLocacion(vehiculos, project.ceco));
      }
    }
    loadRecursos();
  }, [project.ceco]);

  const fases = Array.from(new Set(project.etapas.map((e) => e.tag))).filter(Boolean);
  const etapasDe = (fase) => fase ? project.etapas.filter((e) => e.tag === fase) : project.etapas;
  const etapaById = (id) => project.etapas.find((e) => e.id === id);

  const upd = (id, patch) => setAvances((a) => a.map((x) => x.id === id ? { ...x, ...patch } : x));
  const togglePlegado = (id) => setPlegados((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const addAvance = () => {
    // Los anteriores se colapsan y queda abierto solo el nuevo
    setPlegados(new Set(avances.map((a) => a.id)));
    setAvances((a) => [...a, newAvance()]);
    // Llevar la vista a la tarjeta nueva
    requestAnimationFrame(() => {
      const ult = listaRef.current?.lastElementChild;
      ult?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };
  const delAvance = (id) => setAvances((a) => a.length > 1 ? a.filter((x) => x.id !== id) : a);

  const toggleNPT = (id) => {
    const av = avances.find((x) => x.id === id);
    upd(id, { npt: av.npt ? null : { motivo: "", horas: "", detalle: "" } });
  };
  const updNPT = (id, patch) => {
    const av = avances.find((x) => x.id === id);
    upd(id, { npt: { ...av.npt, ...patch } });
  };

  // Una fila es válida con etapa + avance > 0, o como "solo NPT" (motivo y horas
  // cargados) sin avance: así se puede reportar un día parado sin ítems.
  const nptCompleto = (av) => av.npt && av.npt.motivo && Number(av.npt.horas) > 0;
  const avValid = (av) => {
    const v = Number(av.valor) || 0;
    if (av.etapaId && v > 0) return true;
    return nptCompleto(av) && v === 0;
  };
  const allValid = avances.every(avValid);

  const next = () => {
    if (!allValid) {
      setShowErr(true);
      // Abrir los avances incompletos para que se vea qué falta
      setPlegados((s) => new Set([...s].filter((id) => avValid(avances.find((a) => a.id === id) || {}))));
      return;
    }
    setShowErr(false);
    setStep(2);
  };

  const guardar = () => {
    onSave({
      fecha, obs, fotos,
      avances: avances.map((av) => {
        const et = etapaById(av.etapaId);
        return {
          etapaId: et ? av.etapaId : null,
          etapaName: et ? et.name : null,
          fase: et ? av.fase : null,
          unit: et ? et.unit : null,
          valor: Number(av.valor) || 0,
          desc: av.desc,
          npt: av.npt,
          recursos: av.recursos.map((r) => r.nombre),
          recursosDetalle: av.recursos,
        };
      }),
    });
  };

  const fmtFecha = (s) => {
    try {
      return new Date(s + "T00:00:00").toLocaleDateString("es-AR", {
        day: "numeric", month: "long", year: "numeric",
      });
    } catch { return s; }
  };

  return (
    <div className="pb-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pb-modal">
        {/* ── Header ── */}
        <div className="pb-head">
          <div className="pb-title">
            <div className="ch-icon" style={{ background: "rgba(231,177,58,0.16)", color: "var(--gold-deep)" }}>
              <Icon name="report" size={20} />
            </div>
            <div>
              <h2>Cargar parte diario</h2>
              <p>{project.code} · {project.location}</p>
            </div>
          </div>
          <div className="pb-steps">
            <span className={clsx("pb-step", step === 1 && "on")}>1 · Avances</span>
            <span className="pb-step-sep" />
            <span className={clsx("pb-step", step === 2 && "on")}>2 · Cierre del día</span>
            <span className="pb-step-sep" />
            <span className={clsx("pb-step", step === 3 && "on")}>3 · Resumen</span>
          </div>
          <button className="icon-btn" onClick={onClose}><Icon name="x" size={18} /></button>
        </div>

        {/* ── Paso 1: Avances ── */}
        {step === 1 && (
          <>
            <div className="pb-body">
              {/* Fecha */}
              <div className="pb-date">
                <label>Fecha del parte</label>
                <div className="pb-date-row">
                  <DatePicker value={fecha} max={hoy} onChange={(v) => v && setFecha(v)} aria-label="Fecha del parte" />
                  <div className="pb-date-quick">
                    <button type="button" className={clsx("chip", fecha === hoy && "on")} onClick={() => setFecha(hoy)}>Hoy</button>
                    <button type="button" className={clsx("chip", fecha === ayer && "on")} onClick={() => setFecha(ayer)}>Ayer</button>
                  </div>
                </div>
              </div>

              <div className="pb-sec-title">
                <span>Avances del día</span>
                <span className="pb-sec-count">{avances.length}</span>
              </div>

              {/* Avances */}
              <div className="av-list" ref={listaRef}>
                {avances.map((av, i) => {
                  const et = etapaById(av.etapaId);
                  const invalid = showErr && !avValid(av);
                  // Proyección de la etapa con lo cargado en este parte (incluye otros avances
                  // del mismo parte sobre la misma etapa). Se muestra siempre, aunque el campo esté vacío.
                  const esteValor = Number(av.valor) || 0;
                  const otrosEnParte = et ? avances.filter((x) => x.id !== av.id && x.etapaId === av.etapaId)
                    .reduce((acc, x) => acc + (Number(x.valor) || 0), 0) : 0;
                  const quedaria = et ? (Number(et.done) || 0) + otrosEnParte + esteValor : 0;
                  const falta = et && et.total > 0 ? et.total - quedaria : null;
                  const pct = (v) => (et && et.total > 0 ? Math.round((v / et.total) * 1000) / 10 : null);
                  const plegado = plegados.has(av.id);
                  const nVeh = av.recursos.filter((r) => r.tipo === "vehiculo").length;
                  const nPer = av.recursos.filter((r) => r.tipo === "personal").length;
                  const sinHoras = av.recursos.filter((r) => r.horas === "" || r.horas == null).length;
                  return (
                    <div className={clsx("av-card", invalid && "bad", plegado && "plegado")} key={av.id}>
                      {/* Encabezado: número, qué se está cargando, plegar y quitar */}
                      <div className="av-card-head">
                        <button type="button" className="av-head-btn" onClick={() => togglePlegado(av.id)}
                          aria-expanded={!plegado} title={plegado ? "Mostrar el avance" : "Colapsar el avance"}>
                          <span className="av-num">{i + 1}</span>
                          <div className="av-card-title">
                            <b>{et ? et.name : av.npt ? "Solo tiempo no productivo" : "Elegí la etapa"}</b>
                            {plegado ? (
                              <div className="av-resumen">
                                {et && Number(av.valor) > 0 && <span className="av-rs av-rs-cant">+{fmt(Number(av.valor))} {et.unit}</span>}
                                {av.npt && <span className="av-rs av-rs-npt"><Icon name="alert" size={12} /> NPT {av.npt.horas ? `${fmt(Number(av.npt.horas))} hs` : ""}{av.npt.motivo ? ` · ${av.npt.motivo}` : ""}</span>}
                                {nVeh > 0 && <span className="av-rs"><Icon name="truck" size={12} /> {nVeh} equipo{nVeh !== 1 ? "s" : ""}</span>}
                                {nPer > 0 && <span className="av-rs"><Icon name="user" size={12} /> {nPer} persona{nPer !== 1 ? "s" : ""}</span>}
                                {sinHoras > 0 && <span className="av-rs av-rs-warn">{sinHoras} sin horas</span>}
                                {!avValid(av) && <span className="av-rs av-rs-bad">Incompleto</span>}
                                {av.desc && <span className="av-rs av-rs-desc">{av.desc}</span>}
                              </div>
                            ) : et
                              ? <span>{[av.fase, et.total > 0 ? `${fmt(et.done)} de ${fmt(et.total)} ${et.unit} ejecutado` : null].filter(Boolean).join(" · ")}</span>
                              : <span>Fase y etapa del trabajo realizado</span>}
                          </div>
                          <Icon name={plegado ? "chevDown" : "chevUp"} size={16} className="av-chev" />
                        </button>
                        {avances.length > 1 && (
                          <button type="button" className="av-del" onClick={() => delAvance(av.id)} title="Quitar este avance" aria-label={`Quitar avance ${i + 1}`}>
                            <Icon name="trash" size={15} />
                          </button>
                        )}
                      </div>

                      {!plegado && <div className="av-body">
                        <div className="av-grid">
                          <div className="av-field">
                            <label>Fase</label>
                            <Select allowEmpty placeholder="Todas las fases" aria-label="Fase" value={av.fase}
                              onChange={(v) => upd(av.id, { fase: v, etapaId: "" })} options={fases} />
                          </div>
                          <div className="av-field">
                            <label>Etapa{av.npt && !av.etapaId ? " (opcional)" : ""}</label>
                            <Select allowEmpty placeholder="Seleccionar…" aria-label="Etapa" value={av.etapaId}
                              onChange={(v) => {
                                const etapa = etapaById(v);
                                upd(av.id, { etapaId: v, fase: etapa?.tag || av.fase });
                              }}
                              options={etapasDe(av.fase).map((e) => ({ value: e.id, label: e.name, description: e.unit ? `Unidad: ${e.unit}` : undefined }))} />
                          </div>
                          <div className="av-field">
                            <label>Cantidad ejecutada</label>
                            <div className={clsx("av-input-unit", !et && "disabled")}>
                              <input
                                className="input"
                                inputMode="decimal"
                                placeholder={et ? "0" : "Elegí la etapa"}
                                disabled={!et}
                                value={av.valor}
                                onChange={(e) => upd(av.id, { valor: e.target.value.replace(",", ".") })}
                              />
                              {et?.unit && <span className="av-unit">{et.unit}</span>}
                            </div>
                          </div>
                          <div className="av-field">
                            <label>Descripción <span className="av-opc">(opcional)</span></label>
                            <input
                              className="input"
                              placeholder="Qué se hizo, dónde…"
                              value={av.desc}
                              onChange={(e) => upd(av.id, { desc: e.target.value })}
                            />
                          </div>
                        </div>

                        {et && (
                          <div className={clsx("av-proy", falta != null && falta < -0.0001 && "over", falta != null && Math.abs(falta) < 0.0001 && "full")}>
                            {et.total > 0 && (
                              <div className="av-proy-bar" aria-hidden="true">
                                <span className="b-done" style={{ width: `${Math.min(100, pct(Number(et.done) || 0))}%` }} />
                                <span className="b-otros" style={{ width: `${Math.max(0, Math.min(100, pct((Number(et.done) || 0) + otrosEnParte)) - Math.min(100, pct(Number(et.done) || 0)))}%` }} />
                                <span className="b-este" style={{ width: `${Math.max(0, Math.min(100, pct(quedaria)) - Math.min(100, pct((Number(et.done) || 0) + otrosEnParte)))}%` }} />
                              </div>
                            )}
                            <div className="av-proy-stats">
                              <div>
                                <span>Ejecutado hasta hoy</span>
                                <b>{fmt(Number(et.done) || 0)} {et.unit}</b>
                                {et.total > 0 && <small>{pct(Number(et.done) || 0)}%</small>}
                              </div>
                              <div className="st-quedaria">
                                <span>Con este parte quedaría en</span>
                                <b>{fmt(quedaria)} {et.unit}</b>
                                {et.total > 0 && <small>{pct(quedaria)}% de {fmt(et.total)} {et.unit}</small>}
                              </div>
                              <div className="st-falta">
                                {falta == null ? (
                                  <><span>Total de la etapa</span><b>Sin total cargado</b></>
                                ) : falta < -0.0001 ? (
                                  <><span>Excede el total por</span><b>{fmt(-falta)} {et.unit}</b></>
                                ) : Math.abs(falta) < 0.0001 ? (
                                  <><span>Falta</span><b>✓ Etapa completa</b></>
                                ) : (
                                  <><span>Falta</span><b>{fmt(falta)} {et.unit}</b>{et.total > 0 && <small>{pct(falta)}%</small>}</>
                                )}
                              </div>
                            </div>
                            {otrosEnParte > 0 && (
                              <p className="av-proy-nota">Incluye {fmt(otrosEnParte)} {et.unit} de otro avance de este mismo parte.</p>
                            )}
                          </div>
                        )}

                        {/* NPT */}
                        <button
                          type="button"
                          className={clsx("av-toggle", av.npt && "on")}
                          onClick={() => toggleNPT(av.id)}
                          aria-pressed={!!av.npt}
                        >
                          <Icon name="alert" size={15} />
                          <span className="av-toggle-txt">
                            <b>Hubo tiempo no productivo</b>
                            <span>Lluvia, falta de materiales, rotura de equipo…</span>
                          </span>
                          <span className="av-switch" aria-hidden="true" />
                        </button>

                        {av.npt && (
                          <div className="npt-panel">
                            <div className="npt-grid">
                              <div className="av-field">
                                <label>Motivo</label>
                                <Select allowEmpty placeholder="Seleccionar…" aria-label="Motivo NPT" value={av.npt.motivo}
                                  onChange={(v) => updNPT(av.id, { motivo: v })} options={NPT_MOTIVOS} />
                              </div>
                              <div className="av-field">
                                <label>Horas perdidas</label>
                                <div className="av-input-unit">
                                  <input className="input" inputMode="decimal" placeholder="0" value={av.npt.horas} onChange={(e) => updNPT(av.id, { horas: e.target.value.replace(",", ".") })} />
                                  <span className="av-unit">hs</span>
                                </div>
                              </div>
                              <div className="av-field npt-detalle">
                                <label>Detalle <span className="av-opc">(opcional)</span></label>
                                <input className="input" placeholder="Qué pasó" value={av.npt.detalle} onChange={(e) => updNPT(av.id, { detalle: e.target.value })} />
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Selector de recursos */}
                        <RecursosSelector
                          recursos={av.recursos}
                          onChange={(r) => setAvances((lista) => lista.map((x) => x.id === av.id
                            ? { ...x, recursos: typeof r === "function" ? r(x.recursos) : r } : x))}
                          poolPersonal={poolPersonal}
                          poolVehiculos={poolVehiculos}
                          ceco={project.ceco}
                        />
                      </div>}
                    </div>
                  );
                })}
              </div>

              <button type="button" className="add-av-btn" onClick={addAvance}>
                <Icon name="plus" size={16} /> Agregar otro avance
              </button>
            </div>

            <div className="pb-foot">
              {showErr && !allValid && (
                <span className="foot-err">
                  <Icon name="alert" size={15} /> Completá Etapa y un avance &gt; 0 en cada fila, o marcá NPT con motivo y horas para un día sin ítems
                </span>
              )}
              <div className="pb-foot-actions">
                <button className="btn btn-cream" onClick={onClose}>Cancelar</button>
                <button className="btn btn-gold" onClick={next}>
                  Siguiente <Icon name="chevR" size={16} />
                </button>
              </div>
            </div>
          </>
        )}

        {/* ── Paso 2: Cierre del día ── */}
        {step === 2 && (
          <>
            <div className="pb-body">
              <div className="pb-sec-title">
                <span>Cierre del día</span>
              </div>
              <p className="pb-paso-ayuda">Ambos son opcionales: si no hay nada para agregar, seguí al resumen.</p>

              <div className="pb-cierre">
                <div className="pb-obs">
                  <label>Observaciones <span className="av-opc">(opcional)</span></label>
                  <textarea
                    className="textarea"
                    placeholder="Tareas fuera de itemizado, comentarios, observaciones del día"
                    value={obs}
                    onChange={(e) => setObs(e.target.value)}
                  />
                </div>

                <div className="pb-obs">
                  <label>Fotos <span className="av-opc">(máx. 4)</span></label>
                  <FotosUploader fotos={fotos} onChange={setFotos} />
                </div>
              </div>
            </div>

            <div className="pb-foot">
              <div className="pb-foot-actions">
                <button className="btn btn-cream" onClick={() => setStep(1)}>
                  <Icon name="chevL" size={16} /> Volver
                </button>
                <button className="btn btn-gold" onClick={() => setStep(3)}>
                  {obs.trim() || fotos.length ? "Siguiente" : "Omitir y seguir"} <Icon name="chevR" size={16} />
                </button>
              </div>
            </div>
          </>
        )}

        {/* ── Paso 3: Resumen ── */}
        {step === 3 && (
          <>
            <div className="pb-body">
              <div className="resumen-head">
                <div>
                  <div className="ch-sub">Parte del</div>
                  <div className="resumen-fecha">{fmtFecha(fecha)}</div>
                </div>
                <span className="pill pill-cream-gold">
                  {avances.length} avance{avances.length > 1 ? "s" : ""}
                </span>
              </div>

              <div className="resumen-list">
                {avances.map((av, i) => {
                  const et = etapaById(av.etapaId);
                  const vehiculos = av.recursos.filter((r) => r.tipo === "vehiculo");
                  const personal  = av.recursos.filter((r) => r.tipo === "personal");
                  return (
                    <div className="resumen-item" key={av.id}>
                      <div className="ri-num" style={{ background: (et?.color || "#e7b13a") + "22", color: et?.color }}>{i + 1}</div>
                      <div className="ri-main">
                        <div className="ri-fase">{av.fase}</div>
                        <div className="ri-etapa">{et ? et.name : "Solo NPT"}</div>
                        {av.desc && <div className="ri-desc">{av.desc}</div>}
                        <div className="ri-tags">
                          {av.npt && (
                            <span className="pill pill-red">
                              <Icon name="alert" size={12} /> NPT: {av.npt.motivo || "s/motivo"} · {av.npt.horas || 0} hs
                            </span>
                          )}
                          {vehiculos.length > 0 && (
                            <span className="pill pill-dim2">
                              <Icon name="truck" size={12} /> {vehiculos.length} vehículo{vehiculos.length > 1 ? "s" : ""}
                            </span>
                          )}
                          {personal.length > 0 && (
                            <span className="pill pill-dim2">
                              <Icon name="user" size={12} /> {personal.length} persona{personal.length > 1 ? "s" : ""}
                            </span>
                          )}
                        </div>
                        {av.recursos.length > 0 && (
                          <div className="ri-recursos">
                            {av.recursos.map((r) => (
                              <span key={r.nombre} className={clsx("ri-rec-chip", r.tipo === "vehiculo" ? "veh" : "per")}>
                                <Icon name={r.tipo === "vehiculo" ? "truck" : "user"} size={11} />
                                {r.nombre}
                                {r.horas ? <b style={{ marginLeft: 4 }}>{r.horas} hs</b> : null}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      {et && (
                        <div className="ri-val" style={{ color: et.color }}>
                          +{fmt(Number(av.valor) || 0)} <small>{et.unit}</small>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {obs && (
                <div className="resumen-obs">
                  <div className="ch-sub text-muted">Observaciones</div>
                  {obs}
                </div>
              )}
              {fotos.length > 0 && (
                <div className="resumen-obs">
                  <div className="ch-sub text-muted">Fotos</div>
                  {fotos.length} foto{fotos.length !== 1 ? "s" : ""} adjunta{fotos.length !== 1 ? "s" : ""}
                </div>
              )}

              <div className="resumen-note">
                <Icon name="cloud" size={16} /> Al guardar, el parte queda en el <b>buzón sin conexión</b> hasta sincronizar.
              </div>
            </div>

            <div className="pb-foot">
              <div className="pb-foot-actions">
                <button className="btn btn-cream" onClick={() => setStep(2)}>
                  <Icon name="chevL" size={16} /> Volver
                </button>
                <button className="btn btn-gold" onClick={guardar}>
                  <Icon name="upload" size={16} /> Guardar parte
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
