import React from 'react';
import { Icon, clsx } from '../components.jsx';
import { Select } from '../ui/Select.jsx';
import {
  guardarObira, deleteObira, resolverAprobacionObira, responderContramedida, cambiarStatusContramedida, borrarArchivosObira,
} from '../supabase.js';
import { EvidenciasContramedida } from './EvidenciasContramedida.jsx';
// Los correos de aviso los manda ObirasView (notificarObira) cuando el drawer avisa que se guardó.
import {
  SECTORES, UNIDADES, ESTADO_PILL, ACEPTACION_PILL, STATUS_ANORMALIDAD, STATUS_DEFINITIVA, ISHIKAWA, ETAPAS,
  estaAprobada, ultimoEvento, progresoEtapas, errorFechaRepeticion, primeraFechaRepeticion, fechaHoraAR, tiempoTotal,
  fmtTiempoTotal, fmtEnHoras, fmtFecha, fmtFechaHora, hoyISO, porOrden, porFecha,
  verificacionEficacia, estaImplementada, fmtFrecuencia, fmtPeriodo, MESES_VERIFICACION,
} from '../obiras.js';

// Íconos de cada categoría del Ishikawa (las categorías viven en obiras.js).
const ISHIKAWA_ICON = {
  ishikawa_mano_obra: "users",
  ishikawa_maquinas: "settings",
  ishikawa_materiales: "box",
  ishikawa_metodos: "book",
  ishikawa_medio_ambiente: "cloud",
  ishikawa_medicion: "chart",
};

// responsable: nombre visible (en obiras anteriores, texto libre); responsable_id: el usuario.
const CAMPOS = [
  "sector", "ubicacion", "fecha_ocurrencia", "responsable", "responsable_id", "aprobador_id", "titulo", "detalle",
  "etapa_constructiva", "cantidad", "unidad", "estado", "accion_inmediata", "causa_raiz",
  ...ISHIKAWA.map((c) => c.key),
];

const REQUERIDOS = {
  sector: "Elegí el sector",
  ubicacion: "Indicá la ubicación",
  fecha_ocurrencia: "Indicá la fecha de ocurrencia",
  responsable_id: "Elegí el responsable del ítem",
  titulo: "Escribí el título del problema",
  etapa_constructiva: "Indicá la etapa constructiva",
  cantidad: "Indicá el tiempo",
  unidad: "Elegí la unidad",
};

const vacia = () => ({
  sector: "", ubicacion: "", fecha_ocurrencia: hoyISO(), responsable: "", responsable_id: "", aprobador_id: "", titulo: "", detalle: "",
  etapa_constructiva: "", cantidad: "", unidad: "", estado: "En aprobación", accion_inmediata: "", causa_raiz: "",
  ...Object.fromEntries(ISHIKAWA.map((c) => [c.key, ""])),
});

const desdeObira = (o) => Object.fromEntries(CAMPOS.map((k) => [k, o[k] ?? ""]));

let seq = 0;
const nuevaKey = () => `nueva-${++seq}`;

// Filas de las listas: se les agrega _key para React; las que vienen de la base usan su id.
const conKey = (filas) => filas.map((f) => ({ ...f, _key: f.id || nuevaKey() }));

const DL_UBICACIONES = "obi-dl-ubicaciones";
const DL_RESPONSABLES = "obi-dl-responsables";

/* ── Campo con label / error ───────────────────────────────────────────── */
function Campo({ label, req, error, hint, span, children }) {
  return (
    <div className={`${clsx("field", span && `obi-span-${span}`)} mb-0`}>
      <label>{label}{req && <> <span className="req">*</span></>}</label>
      {children}
      {hint && <div className="hint">{hint}</div>}
      {error && <div className="err">{error}</div>}
    </div>
  );
}

function Control({ col, value, onChange, bad, disabled }) {
  const common = { value: value ?? "", onChange: (e) => onChange(e.target.value), disabled };
  if (col.type === "select") {
    return (
      <Select allowEmpty searchable={col.searchable} placeholder={col.placeholder} invalid={bad} aria-label={col.label}
        value={value ?? ""} onChange={onChange} options={col.options} disabled={disabled} />
    );
  }
  if (col.type === "textarea") {
    return <textarea className={clsx("textarea", bad && "bad")} rows={2} style={{ minHeight: 60 }} placeholder={col.placeholder} {...common} />;
  }
  return (
    <input
      className={clsx("input", bad && "bad")}
      type={col.type === "number" ? "number" : col.type === "date" ? "date" : "text"}
      min={col.type === "number" ? 0 : col.min}
      max={col.max}
      step={col.type === "number" ? "any" : undefined}
      list={col.list}
      placeholder={col.placeholder}
      {...common}
    />
  );
}

/* ── Etapas del flujo (PO-MS-0XX) ──────────────────────────────────────── */

/** Indicador de avance: una casilla por etapa; al tocarla lleva a su sección. */
function EtapasNav({ etapas, onIr }) {
  return (
    <nav className="obi-etapas" aria-label="Etapas de la obira">
      <ol>
        {etapas.map((e) => (
          <li key={e.n}>
            <button type="button" className={`obi-etapa is-${e.estado}`} onClick={() => onIr(e.n)}
              title={`Etapa ${e.n} · ${e.etapa}: ${e.seccion}`}>
              <span className="obi-etapa-num">{e.n}</span>
              <span className="obi-etapa-txt">
                <span className="obi-etapa-nombre">{e.etapa}</span>
                <span className="obi-etapa-det">
                  {e.estado === "completa" && <Icon name="check" size={11} />}
                  {e.estado === "bloqueada" && <Icon name="lock" size={11} />}
                  {e.detalle}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/**
 * Encabezado de sección: número y nombre de la etapa, y la sección del formulario.
 * bloqueada: etapa 4 a 7 de una obira sin aprobar (se muestra solo el encabezado).
 */
function EtapaBand({ n, descripcion, bloqueada, children }) {
  const e = ETAPAS[n - 1];
  return (
    <div className={clsx("obi-sec-band", bloqueada && "is-bloqueada")}>
      <span className="obi-sec-num" aria-hidden="true">{n}</span>
      <div className="min-w-0">
        <div className="obi-sec-eyebrow">Etapa {n} · {e.etapa}</div>
        <h3>{e.seccion}</h3>
        {bloqueada
          ? <p>Se habilita cuando la obira esté aprobada.</p>
          : descripcion && <p>{descripcion}</p>}
      </div>
      {bloqueada
        ? <div className="obi-sec-right"><span className="obi-lock"><Icon name="lock" size={14} /> Bloqueada</span></div>
        : children && <div className="obi-sec-right">{children}</div>}
    </div>
  );
}

/**
 * Texto de una celda de la tabla. col.fallback (select de usuarios): muestra el nombre del usuario
 * y, si no hay o no está en la lista, el texto de ese campo (el nombre guardado, o el responsable
 * escrito a mano en acciones anteriores a que fuera un usuario).
 */
function textoCelda(col, fila) {
  const v = fila[col.key];
  if (col.type === "date") return fmtFecha(v);
  if (v === "" || v == null) return (col.fallback && fila[col.fallback]) || "—";
  if (col.type === "select" && col.fallback) {
    // Opciones { value, label } (usuarios): si no está en la lista, el nombre guardado.
    return col.options?.find((o) => o.value === v)?.label || fila[col.fallback] || "—";
  }
  return String(v);
}

/*
 * ── Lista editable (repeticiones / anormalidades / contramedidas definitivas) ──
 * Columnas: { key, label, type, required, validate, ... } y, opcionales:
 *   th                      título más corto para la tabla (en el formulario va label)
 *   render(fila)            contenido propio de la celda de la tabla
 *   soloTabla               no se edita (no aparece en el formulario de la fila)
 *   disabled(draft) / hint(draft)   bloquea el campo o le agrega una aclaración
 * Para las contramedidas, además:
 *   extraEditor({ draft, setDraft, errs })   campos y avisos debajo del formulario de la fila
 *   validarFila(draft) → { key: true | "mensaje" }
 *   alConfirmar(draft) → la fila que se guarda en la lista
 *   puedeBorrar(fila) → true | "motivo por el que no"
 *   detalleFila(fila) → contenido de una fila extra debajo (o null)
 * soloLectura: sin agregar, editar ni quitar filas (lo que dibujan render y detalleFila sigue andando).
 */
function ListaEditable({
  etapa, bloqueada, soloLectura, descripcion, extraHead, nota, notaError, addLabel, addDisabled, columnas, filas, onChange, errorFila, vacio,
  extraEditor, validarFila, alConfirmar, puedeBorrar, detalleFila,
}) {
  const [edit, setEdit] = React.useState(null); // { key: string|null (null = nueva), draft, errs }

  if (bloqueada) {
    return <section className="obi-sec" data-etapa={etapa}><EtapaBand n={etapa} bloqueada /></section>;
  }

  const editables = columnas.filter((c) => !c.soloTabla);
  const abrirNueva = () => setEdit({ key: null, draft: Object.fromEntries(editables.map((c) => [c.key, c.default ?? ""])), errs: {} });
  const abrirEdicion = (fila) => setEdit({ key: fila._key, draft: { ...fila }, errs: {} });
  const setDraft = (k, v) => setEdit((e) => ({ ...e, draft: { ...e.draft, [k]: v }, errs: { ...e.errs, [k]: false } }));

  // errs[key]: true (marca el campo) o un texto (además se muestra debajo).
  const confirmar = () => {
    const errs = {};
    editables.forEach((c) => {
      if (c.disabled?.(edit.draft)) return;
      const v = String(edit.draft[c.key] ?? "").trim();
      if (c.required && !v) errs[c.key] = true;
      else if (c.type === "number" && v && !(Number(v) >= 0)) errs[c.key] = true;
      else if (v && c.validate) errs[c.key] = c.validate(v) || false;
    });
    Object.assign(errs, validarFila?.(edit.draft) || {});
    if (Object.values(errs).some(Boolean)) { setEdit((e) => ({ ...e, errs })); return; }
    const fila = alConfirmar ? alConfirmar(edit.draft) : edit.draft;
    if (edit.key === null) onChange([...filas, { ...fila, _key: nuevaKey() }]);
    else onChange(filas.map((f) => (f._key === edit.key ? { ...f, ...fila } : f)));
    setEdit(null);
  };

  const borrar = (key) => {
    onChange(filas.filter((f) => f._key !== key));
    if (edit?.key === key) setEdit(null);
  };

  return (
    <section className="obi-sec" data-etapa={etapa}>
      <EtapaBand n={etapa} descripcion={descripcion}>
        {extraHead}
        {!soloLectura && (
          <button type="button" className="btn btn-cream btn-sm" onClick={abrirNueva} disabled={edit?.key === null || !!addDisabled}>
            <Icon name="plus" size={14} /> {addLabel}
          </button>
        )}
      </EtapaBand>
      {notaError
        ? <div className="obi-note obi-note-err"><Icon name="alert" size={13} /> {notaError}</div>
        : ((!soloLectura && addDisabled) || nota) && (
          <div className="obi-note"><Icon name="alert" size={13} /> {(!soloLectura && addDisabled) || nota}</div>
        )}

      {edit && !soloLectura && (
        <div className="obi-subform">
          <div className="obi-grid">
            {editables.map((c) => (
              <Campo key={c.key} label={c.label} req={c.required && !c.disabled?.(edit.draft)} span={c.span}
                hint={c.hint?.(edit.draft) || null}
                error={typeof edit.errs[c.key] === "string" ? edit.errs[c.key] : null}>
                <Control col={c} value={edit.draft[c.key]} onChange={(v) => setDraft(c.key, v)} bad={!!edit.errs[c.key]}
                  disabled={!!c.disabled?.(edit.draft)} />
              </Campo>
            ))}
          </div>
          {extraEditor?.({ draft: edit.draft, setDraft, errs: edit.errs })}
          <div className="obi-subform-actions">
            <button type="button" className="btn btn-cream btn-sm" onClick={() => setEdit(null)}>Cancelar</button>
            <button type="button" className="btn btn-gold btn-sm" onClick={confirmar}>
              <Icon name="check" size={14} /> {edit.key === null ? "Agregar" : "Aplicar cambios"}
            </button>
          </div>
        </div>
      )}

      {filas.length === 0 ? (
        !edit && <div className="obi-subempty">{vacio}</div>
      ) : (
        <div className="obi-subtable-wrap">
          <table className="rec-table obi-subtable">
            <thead>
              <tr>
                {columnas.map((c) => <th key={c.key}>{c.th ?? c.label}</th>)}
                {!soloLectura && <th />}
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => {
                const err = errorFila?.(f);
                const borrable = puedeBorrar ? puedeBorrar(f) : true;
                const detalle = detalleFila?.(f);
                return (
                  <React.Fragment key={f._key}>
                    <tr className={clsx(edit?.key === f._key && "obi-editing", detalle && "obi-con-detalle")}>
                      {columnas.map((c) => (
                        <td key={c.key} className={clsx(c.wrap && "obi-wrap", !c.wrap && "obi-nowrap", err && c.type === "date" && "obi-cell-err")}
                          title={err && c.type === "date" ? err : undefined}>
                          {err && c.type === "date" && <Icon name="alert" size={13} />}
                          {c.render ? c.render(f) : textoCelda(c, f)}
                        </td>
                      ))}
                      {!soloLectura && (
                        <td className="rec-actions">
                          <button type="button" className="icon-btn" title="Editar" onClick={() => abrirEdicion(f)}><Icon name="edit" size={15} /></button>
                          <button type="button" className="icon-btn icon-btn-red" disabled={borrable !== true}
                            title={borrable === true ? "Quitar" : borrable} onClick={() => borrar(f._key)}>
                            <Icon name="trash" size={15} />
                          </button>
                        </td>
                      )}
                    </tr>
                    {detalle && (
                      <tr className="obi-detalle">
                        <td colSpan={columnas.length + (soloLectura ? 0 : 1)}>{detalle}</td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const COLS_ANORMALIDAD = [
  { key: "descripcion", label: "Acciones a tomar para minimizar el impacto", type: "textarea", required: true, span: 4, wrap: true },
  { key: "fecha", label: "Fecha de finalización", type: "date" },
  { key: "responsable", label: "Responsable", list: DL_RESPONSABLES },
  { key: "status", label: "Status", type: "select", options: STATUS_ANORMALIDAD },
];

/* ── Contramedidas definitivas (etapa 7) ────────────────────────────────── */
// El responsable de cada contramedida es un usuario: le llega un correo cuando se la asignan o
// cambia la fecha, y la acepta o la rechaza (con motivo). Hasta que la acepta, su status queda en
// Pendiente. Una fecha ya cargada la cambia solo el responsable del ítem, quien cargó la obira o
// un admin, con motivo.
// La evidencia se adjunta en el momento. La base aplica las mismas reglas (guardar_obira).

const nombreDe = (p) => p?.nombre?.trim() || "—";

function textoHistorial(h) {
  switch (h.evento) {
    case "aceptada": return <>Aceptada por <b>{nombreDe(h.usuario)}</b></>;
    case "rechazada": return <>Rechazada por <b>{nombreDe(h.usuario)}</b>{h.motivo && <>: «{h.motivo}»</>}</>;
    case "reasignada": return <>Asignada a <b>{nombreDe(h.responsable)}</b> por {nombreDe(h.usuario)}</>;
    case "reenviada": return <>Reenviada a <b>{nombreDe(h.responsable)}</b> por {nombreDe(h.usuario)}</>;
    case "reprogramada":
      return (
        <>
          Reprogramada del {fmtFecha(h.fecha_anterior)} al {h.fecha_nueva ? fmtFecha(h.fecha_nueva) : "(sin fecha)"} por{" "}
          <b>{nombreDe(h.usuario)}</b>{h.motivo && <>: «{h.motivo}»</>}
        </>
      );
    default: return h.evento;
  }
}

function HistorialContramedida({ historial = [] }) {
  if (!historial.length) return null;
  const lista = [...historial].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return (
    <div className="obi-cm-hist">
      <div className="obi-evid-titulo"><Icon name="clock" size={14} /> Historial</div>
      <ul>
        {lista.map((h) => (
          <li key={h.id}><span className="obi-cm-hist-fecha">{fmtFechaHora(h.created_at)}</span> {textoHistorial(h)}</li>
        ))}
      </ul>
    </div>
  );
}

/* ── Verificación de eficacia (PO-MS-0XX, 5.8.2) ───────────────────────── */

/** Qué pasa con la verificación (v: verificacionEficacia de obiras.js). */
function textoVerificacion(v) {
  switch (v.estado) {
    case "sin-contramedidas":
      return "Empieza cuando haya contramedidas definitivas y estén todas implementadas.";
    case "pendiente":
      return `Empieza cuando estén todas las contramedidas definitivas implementadas (${v.pendientes === 1 ? "falta 1" : `faltan ${v.pendientes}`}).`;
    case "repetida":
      return `Se repitió el ${fmtFecha(v.repetidaEl)}, después de implementar las contramedidas: revisá la causa raíz y las contramedidas. ` +
        "La verificación vuelve a empezar cuando estén otra vez todas implementadas.";
    case "cumplida":
      return "Cumplió el período sin repetirse: pasa sola a Finalizada en la revisión diaria (00:10).";
    default:
      return `Si no se repite hasta el ${fmtFecha(v.fin)}, pasa sola a Finalizada.`;
  }
}

function VerificacionEficacia({ v, finalizada }) {
  const alerta = !finalizada && v.estado === "repetida";
  return (
    <section className="obi-sec" data-etapa="verificacion">
      <div className="obi-sec-band">
        <span className="obi-sec-num" aria-hidden="true"><Icon name="target" size={17} /></span>
        <div className="min-w-0">
          <div className="obi-sec-eyebrow">Cierre</div>
          <h3>Verificación de eficacia</h3>
          <p>
            Empieza cuando quedan todas las contramedidas definitivas implementadas. Si el modo de falla no se repite
            durante el período de verificación, la obira pasa sola a Finalizada. Frecuencia de repetición: días entre la
            fecha de ocurrencia y la última repetición. Período: la frecuencia si es mayor a {MESES_VERIFICACION} meses;
            si es menor o igual, o si no se repitió, {MESES_VERIFICACION} meses.
          </p>
        </div>
      </div>
      <dl className="obi-verif">
        <div>
          <dt>Frecuencia de repetición</dt>
          <dd title={v.frecuencia.hasta
            ? `Del ${fmtFecha(v.frecuencia.desde)} (ocurrencia) al ${fmtFecha(v.frecuencia.hasta)} (última repetición)` : undefined}>
            {fmtFrecuencia(v.frecuencia)}
          </dd>
        </div>
        <div><dt>Período de verificación</dt><dd>{fmtPeriodo(v.periodo)}</dd></div>
        <div><dt>Desde</dt><dd>{v.inicio ? fmtFecha(v.inicio) : "—"}</dd></div>
        <div><dt>Hasta</dt><dd>{v.fin ? fmtFecha(v.fin) : "—"}</dd></div>
      </dl>
      <div className={clsx("obi-note", alerta && "obi-note-err")}>
        <Icon name={alerta ? "alert" : "clock"} size={13} />{" "}
        {finalizada ? "La obira está Finalizada: si el problema se repite, vuelve a En proceso." : textoVerificacion(v)}
      </div>
    </section>
  );
}

/* ── Drawer ─────────────────────────────────────────────────────────────── */
export function ObiraDrawer({ obira, ubicaciones = [], responsables = [], usuarios = [], miId, isAdmin, onClose, onSaved, onDeleted, onActualizada }) {
  const esNueva = !obira?.id;

  // Flujo de aprobación: se mira el estado guardado, no el del formulario.
  const aprobada = !esNueva && estaAprobada(obira.estado);
  const pendiente = !esNueva && obira.estado === "En aprobación";
  const rechazada = !esNueva && obira.estado === "Rechazada";
  const soyAprobador = pendiente && !!miId && obira.aprobador_id === miId;
  const puedeCambiarAprobador = esNueva || isAdmin;
  const envio = ultimoEvento(obira, "enviada", "reenviada");
  const rechazo = ultimoEvento(obira, "rechazada");
  const aprobacion = ultimoEvento(obira, "aprobada");
  const finalizada = !esNueva && obira.estado === "Finalizada";
  const finalizacion = ultimoEvento(obira, "finalizada");
  const opcionesUsuario = React.useMemo(
    () => usuarios.map((u) => ({ value: u.id, label: u.nombre?.trim() || "(sin nombre)" })), [usuarios]);
  // Aprobadores: los gerentes y supervisores habilitados (Configuración › Usuarios), y el ya asignado.
  const opcionesAprobador = React.useMemo(
    () => usuarios.filter((u) => u.aprueba_obiras || u.id === obira?.aprobador_id)
      .map((u) => ({ value: u.id, label: u.nombre?.trim() || "(sin nombre)" })), [usuarios, obira]);
  // Contramedidas tal como están guardadas: para saber qué cambió en el formulario.
  const guardadas = React.useMemo(
    () => new Map((obira?.acciones || []).filter((a) => a.tipo === "definitiva").map((a) => [a.id, a])), [obira]);
  const soyRespItem = !esNueva && !!miId && obira.responsable_id === miId;
  /*
   * Quién modifica qué (guardar_obira aplica lo mismo en la base):
   *  · quien la cargó o un admin, todo;
   *  · el responsable del ítem, con la obira aprobada, las repeticiones (etapa 2) y las etapas 4 a 7
   *    (y reprograma contramedidas);
   *  · la persona asignada a una contramedida, la acepta o la rechaza, sube evidencia y, una vez
   *    aceptada, cambia su status;
   *  · el resto, solo mira.
   */
  const esCreador = !esNueva && !!miId && obira.created_by === miId;
  const puedeTodo = esNueva || esCreador || !!isAdmin;
  const puedeAnalisis = puedeTodo || (soyRespItem && aprobada);
  const puedeRepeticiones = puedeAnalisis;
  const puedeReprogramar = soyRespItem || esCreador || !!isAdmin;
  const creador = !esNueva && obira.created_by
    ? usuarios.find((u) => u.id === obira.created_by)?.nombre?.trim() || null : null;
  const quienCargo = creador ? `quien la cargó (${creador})` : "quien la cargó";

  // En una obira nueva, el responsable del ítem es por defecto quien la carga.
  const [form, setForm] = React.useState(() => (obira ? desdeObira(obira) : { ...vacia(), responsable_id: miId || "" }));
  // Las repeticiones anteriores a que tuvieran unidad propia usan la de la obira.
  const [reps, setReps] = React.useState(() => conKey([...(obira?.repeticiones || [])].sort(porFecha)
    .map((r) => ({ ...r, unidad: r.unidad || obira.unidad || "" }))));
  const [anorm, setAnorm] = React.useState(() => conKey((obira?.acciones || []).filter((a) => a.tipo === "anormalidad").sort(porOrden)));
  const [defin, setDefin] = React.useState(() => conKey((obira?.acciones || []).filter((a) => a.tipo === "definitiva").sort(porOrden)));

  const [errores, setErrores] = React.useState({});
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [errorGuardar, setErrorGuardar] = React.useState(null);
  const [confirm, setConfirm] = React.useState(null); // "cerrar" | "eliminar"
  const [eliminando, setEliminando] = React.useState(false);
  const [rechazando, setRechazando] = React.useState(false);
  const [motivo, setMotivo] = React.useState("");
  const [errMotivo, setErrMotivo] = React.useState(false);
  const [cmAbiertas, setCmAbiertas] = React.useState(() => new Set()); // contramedidas con el detalle abierto (_key)
  const [respondiendo, setRespondiendo] = React.useState(null);       // rechazo en curso: { key, motivo, err }
  const [cambiandoStatus, setCambiandoStatus] = React.useState(null); // contramedida (_key) cuyo status se está guardando

  const bodyRef = React.useRef(null);

  const set = (k, v) => {
    setForm((f) => ({ ...f, [k]: v }));
    setDirty(true);
    if (errores[k]) setErrores((e) => ({ ...e, [k]: undefined }));
  };
  const cambiarLista = (setter) => (filas) => { setter(filas); setDirty(true); };

  const irAEtapa = (n) => bodyRef.current?.querySelector(`[data-etapa="${n}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });

  const progreso = progresoEtapas(form, { repeticiones: reps, anormalidades: anorm, definitivas: defin, aprobada });

  /*
   * Estado general: no se elige, lo calcula la base al guardar (guardar_obira) con la misma regla:
   * aprobada → Sin iniciar; con análisis o acciones cargadas → En proceso (no vuelve atrás);
   * Finalizada solo a mano, y una repetición nueva la vuelve a En proceso.
   */
  const hayAnalisis = ISHIKAWA.some((c) => String(form[c.key] || "").trim())
    || !!String(form.causa_raiz || "").trim() || anorm.length > 0 || defin.length > 0;
  const repNueva = reps.some((r) => !r.id);
  const estadoGuardado = obira?.estado || "En aprobación";
  const estadoAlGuardar = !aprobada ? estadoGuardado
    : finalizada ? (repNueva ? "En proceso" : "Finalizada")
      : (estadoGuardado === "En proceso" || hayAnalisis) ? "En proceso" : "Sin iniciar";
  const total = tiempoTotal(form, reps);
  const contramedidasPendientes = defin.filter((a) => !/implementada/i.test(a.status || "")).length;

  /* ── Repeticiones: no anteriores a la ocurrencia ni futuras; del mismo día, después de la carga ── */
  const hoy = hoyISO();
  const ocurrencia = form.fecha_ocurrencia;
  // Verificación de eficacia con lo que hay en el formulario (la base hace la misma cuenta).
  const verif = verificacionEficacia({ ocurrencia, repeticiones: reps, definitivas: defin, aprobaciones: obira?.aprobaciones || [], hoy });
  const carga = esNueva ? null : fechaHoraAR(obira.created_at);
  const primeraFechaRep = primeraFechaRepeticion(ocurrencia, carga);
  const errorRep = (r) => errorFechaRepeticion(r.fecha, ocurrencia, hoy, carga);
  const repsFueraDeRango = reps.filter(errorRep).length;
  const sinFechaPosible = !ocurrencia
    ? "Primero indicá la fecha de ocurrencia del problema."
    : primeraFechaRep <= hoy ? null
      : esNueva && ocurrencia <= hoy
        ? "Las repeticiones del mismo día de la ocurrencia se cargan después de guardar la obira."
        : `Las repeticiones se pueden cargar a partir del ${fmtFecha(primeraFechaRep)}` +
          `${primeraFechaRep !== ocurrencia ? ", el día siguiente a la ocurrencia" : ""}.`;
  const reglaFechaRep = !ocurrencia ? null
    : carga && carga.fecha <= ocurrencia
      ? `La fecha de repetición no puede ser anterior a la fecha de ocurrencia (${fmtFecha(ocurrencia)}) ni futura. ` +
        `Si es del mismo día, tiene que haber pasado después de la carga de la obira (${fmtFecha(carga.fecha)} ${carga.hora}).`
      : esNueva
        ? `La fecha de repetición no puede ser anterior a la fecha de ocurrencia (${fmtFecha(ocurrencia)}) ni futura. ` +
          "Las del mismo día de la ocurrencia se cargan después de guardar la obira."
        : `La fecha de repetición tiene que ser posterior a la fecha de ocurrencia (${fmtFecha(ocurrencia)}) y no puede ser futura.`;

  const colsRepeticion = [
    {
      key: "fecha", label: "Fecha de repetición", type: "date", required: true,
      min: primeraFechaRep || undefined, max: hoy,
      validate: (v) => errorFechaRepeticion(v, ocurrencia, hoy, carga),
    },
    { key: "cantidad", label: "Tiempo de la repetición", type: "number", required: true },
    { key: "unidad", label: "Unidad", type: "select", options: UNIDADES, required: true, default: form.unidad },
    { key: "ubicacion", label: "Ubicación", list: DL_UBICACIONES },
    { key: "comentarios", label: "Comentarios", type: "textarea", span: 4, wrap: true },
  ];

  const validar = () => {
    const e = {};
    Object.entries(REQUERIDOS).forEach(([k, msg]) => { if (!String(form[k] ?? "").trim()) e[k] = msg; });
    if (!e.cantidad && !(Number(form.cantidad) >= 0)) e.cantidad = "Tiene que ser un número mayor o igual a 0";
    if (!aprobada && !form.aprobador_id) e.aprobador_id = "Elegí quién aprueba la obira";
    return e;
  };

  /** Valida el formulario y lleva a donde está el problema. Devuelve true si se puede guardar. */
  const listoParaGuardar = () => {
    const e = validar();
    setErrores(e);
    if (Object.keys(e).length) {
      bodyRef.current?.scrollTo({ top: 0, behavior: "smooth" });
      return false;
    }
    // A quien no puede modificar las repeticiones no se le traba el guardado por ellas.
    if (puedeRepeticiones && repsFueraDeRango) {
      setErrorGuardar("Hay repeticiones con la fecha fuera de rango");
      irAEtapa(2);
      return false;
    }
    return true;
  };

  // Contramedidas: el motivo si se reprogramó y reenviar si se le vuelve a mandar una rechazada.
  const accionPayload = (tipo) => (a) => ({
    id: a.id || null, tipo, descripcion: a.descripcion, fecha: a.fecha || null,
    responsable: a.responsable, responsable_id: a.responsable_id || null, status: a.status,
    ...(tipo === "definitiva" ? { motivo_reprogramacion: a.motivo_reprogramacion || null, reenviar: !!a._reenviar } : {}),
  });

  // estado: solo "Finalizada" (finalizar) o "En proceso" (reabrir); si no, el guardado y la base lo calcula.
  const guardar = ({ reenviar = false, estado } = {}) => guardarObira(
    {
      ...form, id: obira?.id ?? null, cantidad: Number(form.cantidad),
      responsable_id: form.responsable_id || null, aprobador_id: form.aprobador_id || null, reenviar,
      estado: estado ?? estadoGuardado,
    },
    reps.map((r) => ({
      id: r.id || null, fecha: r.fecha,
      cantidad: r.cantidad === "" || r.cantidad == null ? null : Number(r.cantidad),
      unidad: r.unidad || null,
      ubicacion: r.ubicacion, comentarios: r.comentarios,
    })),
    // Hasta que se aprueba, las etapas 6 y 7 están bloqueadas (la base tampoco las acepta).
    aprobada ? [...anorm.map(accionPayload("anormalidad")), ...defin.map(accionPayload("definitiva"))] : [],
  );

  const handleGuardar = async ({ reenviar = false, estado } = {}) => {
    if (!listoParaGuardar()) { setConfirm(null); return; }
    setSaving(true);
    setErrorGuardar(null);
    const final = estado ?? estadoAlGuardar;
    try {
      const id = await guardar({ reenviar, estado });
      onSaved(id, {
        mensaje: esNueva ? `Obira #${id} creada y enviada a aprobación`
          : reenviar ? `Obira #${id} reenviada a aprobación`
            : finalizada && final !== "Finalizada" ? `Obira #${id} guardada: vuelve a En proceso`
              : !finalizada && final === "Finalizada" ? `Obira #${id} finalizada`
                : `Obira #${id} guardada`,
      });
    } catch (err) {
      setErrorGuardar(err.message || "No se pudo guardar la obira");
      setConfirm(null);
      setSaving(false);
    }
  };

  /** Aprobar o rechazar (solo el responsable de aprobación). Si hay cambios sin guardar, se guardan antes. */
  const resolver = async (aprobar) => {
    if (!aprobar && !motivo.trim()) { setErrMotivo(true); return; }
    if (dirty && !listoParaGuardar()) return;
    setSaving(true);
    setErrorGuardar(null);
    try {
      if (dirty) await guardar();
      await resolverAprobacionObira(obira.id, aprobar, aprobar ? null : motivo.trim());
      onSaved(obira.id, { mensaje: `Obira #${obira.id} ${aprobar ? "aprobada" : "rechazada"}` });
    } catch (err) {
      setErrorGuardar(err.message || "No se pudo registrar la aprobación");
      setSaving(false);
    }
  };

  /* ── Contramedidas definitivas ── */

  /** Aceptación con la que queda al guardar: Pendiente si es nueva, se reasignó o se le reenvía. */
  const aceptacionDe = (f) => {
    const g = f.id && guardadas.get(f.id);
    if (!g || (f.responsable_id || "") !== (g.responsable_id || "") || f._reenviar) return { valor: "Pendiente", alGuardar: true };
    return { valor: f.aceptacion || "Pendiente", alGuardar: false };
  };
  /** El status se habilita cuando la persona asignada (la guardada) ya la aceptó. */
  const aceptadaEn = (d) => {
    const g = d.id && guardadas.get(d.id);
    return !!g && g.aceptacion === "Aceptada" && (d.responsable_id || "") === (g.responsable_id || "");
  };
  /** Le toca al usuario actual aceptarla o rechazarla. */
  const meToca = (f) => {
    const g = f.id && guardadas.get(f.id);
    return !!g && !!miId && g.responsable_id === miId && (g.aceptacion || "Pendiente") === "Pendiente" && !aceptacionDe(f).alGuardar;
  };
  const puedeEvidencia = (f) => {
    const g = f.id && guardadas.get(f.id);
    return !!g && (!!isAdmin || soyRespItem || (!!miId && g.responsable_id === miId));
  };
  const misPendientes = aprobada ? defin.filter(meToca) : [];

  const toggleCm = (key) => setCmAbiertas((s) => {
    const n = new Set(s);
    if (n.has(key)) n.delete(key); else n.add(key);
    return n;
  });

  // La evidencia se sube en el momento: no marca el formulario como modificado.
  const cambiarEvidencias = (key, evidencias) => {
    setDefin((filas) => filas.map((f) => (f._key === key ? { ...f, evidencias } : f)));
    onActualizada?.(obira.id);
  };

  /** Aceptar o rechazar (solo la persona asignada). Si hay cambios sin guardar, se guardan antes. */
  const responderCm = async (f, aceptar) => {
    const motivoRechazo = respondiendo?.key === f._key ? respondiendo.motivo.trim() : "";
    if (!aceptar && !motivoRechazo) { setRespondiendo((r) => ({ ...r, err: true })); return; }
    if (dirty && !listoParaGuardar()) return;
    setSaving(true);
    setErrorGuardar(null);
    try {
      if (dirty) await guardar();
      await responderContramedida(f.id, aceptar, aceptar ? null : motivoRechazo);
      onSaved(obira.id, {
        mensaje: aceptar ? "Contramedida aceptada" : "Contramedida rechazada: le avisamos al responsable del ítem",
      });
    } catch (err) {
      setErrorGuardar(err.message || "No se pudo registrar la respuesta");
      setSaving(false);
    }
  };

  /**
   * La persona asignada que no puede editar la obira cambia el status de su contramedida (ya aceptada)
   * en el momento, sin el botón Guardar. Quien puede editarla lo hace desde el formulario de la fila.
   */
  const puedoStatus = (f) => {
    const g = f.id && guardadas.get(f.id);
    return !puedeAnalisis && !!g && !!miId && g.responsable_id === miId && g.aceptacion === "Aceptada";
  };
  const cambiarStatusCm = async (f, status) => {
    if (!status || status === (f.status || "Pendiente")) return;
    setCambiandoStatus(f._key);
    setErrorGuardar(null);
    try {
      const nuevo = await cambiarStatusContramedida(f.id, status);
      // implementada_at, como el trigger de la base: se pone al pasar a implementada y se borra al salir.
      const implementadaAt = (x) => (!estaImplementada({ status: nuevo }) ? null
        : estaImplementada(x) ? x.implementada_at : new Date().toISOString());
      setDefin((filas) => filas.map((x) => (x._key === f._key ? { ...x, status: nuevo, implementada_at: implementadaAt(x) } : x)));
      onActualizada?.(obira.id);
    } catch (err) {
      setErrorGuardar(err.message || "No se pudo cambiar el status");
    } finally {
      setCambiandoStatus(null);
    }
  };

  const colsDefinitiva = [
    { key: "descripcion", label: "Contramedida", type: "textarea", required: true, span: 4, wrap: true },
    {
      key: "fecha", label: "Fecha de implementación de contramedida", th: "Fecha de implementación", type: "date",
      disabled: (d) => !puedeReprogramar && !!guardadas.get(d.id)?.fecha,
      hint: (d) => (!puedeReprogramar && guardadas.get(d.id)?.fecha
        ? "Solo el responsable del ítem o quien cargó la obira pueden reprogramarla" : null),
    },
    {
      key: "responsable_id", label: "Responsable", type: "select", options: opcionesUsuario, required: true,
      searchable: true, placeholder: "Elegir un usuario", fallback: "responsable",
      hint: (d) => {
        const g = guardadas.get(d.id);
        return g && d.responsable_id && d.responsable_id !== g.responsable_id ? "Al guardar le llega un correo para que la acepte" : null;
      },
    },
    {
      key: "aceptacion", label: "Aceptación", soloTabla: true,
      render: (f) => {
        if (meToca(f)) {
          return (
            <div className="obi-cm-responder">
              <button type="button" className="btn btn-gold btn-xs" onClick={() => responderCm(f, true)} disabled={saving}>
                <Icon name="check" size={12} /> Aceptar
              </button>
              <button type="button" className="btn btn-xs obi-btn-danger" disabled={saving}
                onClick={() => setRespondiendo({ key: f._key, motivo: "", err: false })}>
                <Icon name="x" size={12} /> Rechazar
              </button>
            </div>
          );
        }
        const a = aceptacionDe(f);
        return (
          <>
            <span className={clsx("pill", ACEPTACION_PILL[a.valor])}>{a.valor}</span>
            {a.alGuardar && aprobada && <div className="obi-cell-sub">se avisa al guardar</div>}
          </>
        );
      },
    },
    {
      key: "status", label: "Status contramedida", th: "Status", type: "select", options: STATUS_DEFINITIVA, default: "Pendiente",
      disabled: (d) => !aceptadaEn(d),
      hint: (d) => (aceptadaEn(d) ? null : "Se habilita cuando la persona asignada la acepte"),
      render: (f) => (puedoStatus(f) ? (
        <Select size="sm" aria-label="Status de tu contramedida" value={f.status || "Pendiente"} options={STATUS_DEFINITIVA}
          disabled={saving || cambiandoStatus === f._key} onChange={(v) => cambiarStatusCm(f, v)} />
      ) : (f.status || "—")),
    },
    {
      key: "evidencias", label: "Evidencia", soloTabla: true,
      render: (f) => {
        const abierta = cmAbiertas.has(f._key);
        return (
          <button type="button" className={clsx("obi-evid-btn", abierta && "is-open")} onClick={() => toggleCm(f._key)}
            aria-expanded={abierta} title={abierta ? "Ocultar evidencia e historial" : "Ver evidencia e historial"}>
            <Icon name="paperclip" size={14} /> {f.evidencias?.length || 0}
            <Icon name={abierta ? "chevUp" : "chevDown"} size={12} />
          </button>
        );
      },
    },
  ];

  const validarCm = (d) => {
    const g = d.id && guardadas.get(d.id);
    if (g?.fecha && (d.fecha || "") !== g.fecha && !String(d.motivo_reprogramacion || "").trim()) {
      return { motivo_reprogramacion: "Indicá el motivo de la reprogramación" };
    }
    return {};
  };

  const alConfirmarCm = (d) => {
    const g = d.id && guardadas.get(d.id);
    const fila = { ...d };
    if (!aceptadaEn(d)) fila.status = "Pendiente";
    // Editar una rechazada sin cambiarle el responsable es volver a enviársela.
    if (g?.aceptacion === "Rechazada" && (d.responsable_id || "") === (g.responsable_id || "")) fila._reenviar = true;
    if (!g?.fecha || (d.fecha || "") === g.fecha) delete fila.motivo_reprogramacion;
    return fila;
  };

  const editorCm = ({ draft, setDraft, errs }) => {
    const g = draft.id && guardadas.get(draft.id);
    const reenvio = g?.aceptacion === "Rechazada" && (draft.responsable_id || "") === (g.responsable_id || "");
    const reprograma = !!g?.fecha && (draft.fecha || "") !== g.fecha;
    return (
      <>
        {reenvio && (
          <div className="obi-note obi-note-aviso">
            <Icon name="alert" size={13} />
            {nombreDe({ nombre: g.responsable })} la rechazó{g.aceptacion_motivo ? `: «${g.aceptacion_motivo}»` : ""}.
            Al aplicar los cambios se la volvemos a enviar para que la acepte. Si no, elegí otro responsable.
          </div>
        )}
        {reprograma && (
          <div className="obi-grid obi-cm-reprog">
            <Campo label="Motivo de la reprogramación" req span={4}
              error={typeof errs.motivo_reprogramacion === "string" ? errs.motivo_reprogramacion : null}
              hint={`Pasa del ${fmtFecha(g.fecha)} al ${draft.fecha ? fmtFecha(draft.fecha) : "(sin fecha)"}. Queda en el historial y le avisamos por correo a la persona asignada.`}>
              <textarea className={clsx("textarea", errs.motivo_reprogramacion && "bad")} rows={2}
                placeholder="Qué se acordó con los involucrados"
                value={draft.motivo_reprogramacion || ""} onChange={(e) => setDraft("motivo_reprogramacion", e.target.value)} />
            </Campo>
          </div>
        )}
      </>
    );
  };

  const detalleCm = (f) => {
    const abierta = cmAbiertas.has(f._key);
    const rechazandoEsta = respondiendo?.key === f._key;
    const rechazadaSinReenvio = f.aceptacion === "Rechazada" && !aceptacionDe(f).alGuardar;
    if (!abierta && !rechazandoEsta && !rechazadaSinReenvio) return null;
    const ultRechazo = (f.historial || []).filter((h) => h.evento === "rechazada")
      .reduce((u, h) => (!u || String(h.created_at) > String(u.created_at) ? h : u), null);
    return (
      <div className="obi-cm-detalle">
        {rechazandoEsta && (
          <div className="obi-rechazo obi-cm-rechazo">
            <Campo label="Motivo del rechazo" req error={respondiendo.err && "Indicá el motivo del rechazo"}>
              <textarea className={clsx("textarea", respondiendo.err && "bad")} rows={2} autoFocus
                placeholder="Por qué no podés hacerte cargo: le llega al responsable del ítem para que la reasigne"
                value={respondiendo.motivo} onChange={(e) => setRespondiendo((r) => ({ ...r, motivo: e.target.value, err: false }))} />
            </Campo>
            <div className="obi-subform-actions">
              <button type="button" className="btn btn-cream btn-sm" disabled={saving} onClick={() => setRespondiendo(null)}>Cancelar</button>
              <button type="button" className="btn btn-sm btn-danger" disabled={saving} onClick={() => responderCm(f, false)}>
                <Icon name="x" size={14} /> Confirmar rechazo
              </button>
            </div>
          </div>
        )}
        {rechazadaSinReenvio && (
          <div className="obi-note obi-note-err">
            <Icon name="alert" size={13} />
            Rechazada{ultRechazo ? ` por ${nombreDe(ultRechazo.usuario)} el ${fmtFechaHora(ultRechazo.created_at)}` : ""}
            {f.aceptacion_motivo ? `: «${f.aceptacion_motivo}»` : ""}.{" "}
            {puedeAnalisis ? "Editala para reasignarla o volver a enviársela." : "El responsable del ítem tiene que reasignarla."}
          </div>
        )}
        {abierta && (
          <>
            {f.id
              ? <EvidenciasContramedida obiraId={obira.id} accion={f} puede={puedeEvidencia(f)} onCambio={(evs) => cambiarEvidencias(f._key, evs)} />
              : <p className="obi-evid-vacio">Guardá la obira para adjuntar evidencia a esta contramedida.</p>}
            <HistorialContramedida historial={f.historial} />
          </>
        )}
      </div>
    );
  };

  const handleEliminar = async () => {
    setEliminando(true);
    try {
      await deleteObira(obira.id);
      // Los registros de evidencia se borran con la obira; los archivos del bucket, desde acá.
      const archivos = (obira.acciones || []).flatMap((a) => (a.evidencias || []).map((e) => e.path));
      if (archivos.length) borrarArchivosObira(archivos).catch(() => {});
      onDeleted(obira.id);
    } catch (err) {
      setErrorGuardar(err.message || "No se pudo eliminar la obira");
      setConfirm(null);
      setEliminando(false);
    }
  };

  const pedirCerrar = () => (dirty ? setConfirm("cerrar") : onClose());

  const nErrores = Object.values(errores).filter(Boolean).length;

  return (
    <div className="scrim">
      <div className="drawer obi-drawer" role="dialog" aria-modal="true" aria-label={esNueva ? "Nueva obira" : `Obira ${obira.id}`}>
        <div className="drawer-head">
          <div className="ch-icon"><Icon name={esNueva ? "plus" : "layers"} size={20} /></div>
          <div className="min-w-0">
            <h2>{esNueva ? "Nueva obira" : `Obira #${obira.id}`}</h2>
            <p className="obi-head-sub">{esNueva ? "Completá la información del problema" : obira.titulo}</p>
          </div>
          <button className="btn btn-cream btn-sm ml-auto" onClick={pedirCerrar} title="Cerrar">
            <Icon name="x" size={16} />
          </button>
        </div>

        <EtapasNav etapas={progreso} onIr={irAEtapa} />

        <div className="drawer-body" ref={bodyRef}>
          <datalist id={DL_UBICACIONES}>{ubicaciones.map((u) => <option key={u} value={u} />)}</datalist>
          <datalist id={DL_RESPONSABLES}>{responsables.map((r) => <option key={r} value={r} />)}</datalist>

          {nErrores > 0 && (
            <div className="obi-alert">
              <Icon name="alert" size={15} /> Faltan completar {nErrores} campo{nErrores !== 1 ? "s" : ""} obligatorio{nErrores !== 1 ? "s" : ""}.
            </div>
          )}

          {/* ── Estado de la aprobación ── */}
          {esNueva && (
            <div className="obi-banner">
              <Icon name="lock" size={16} />
              <div className="obi-banner-txt">
                Al guardar, la obira queda <b>En aprobación</b> y le llega un correo al responsable de aprobación.
                Las etapas 4 a 7 se habilitan cuando la apruebe.
              </div>
            </div>
          )}
          {pendiente && (
            <div className="obi-banner is-pendiente">
              <Icon name="clock" size={16} />
              <div className="obi-banner-txt">
                <b>Pendiente de aprobación</b> de {obira.aprobador?.nombre || "—"}
                {envio && <> desde el {fmtFechaHora(envio.created_at)}</>}.{" "}
                {soyAprobador
                  ? "Revisá las etapas 1 a 3 y aprobala o rechazala."
                  : "Las etapas 4 a 7 se habilitan cuando la apruebe."}
              </div>
              {soyAprobador && !rechazando && (
                <div className="obi-banner-actions">
                  <button type="button" className="btn btn-sm obi-btn-danger" onClick={() => setRechazando(true)} disabled={saving}>
                    <Icon name="x" size={14} /> Rechazar
                  </button>
                  <button type="button" className="btn btn-gold btn-sm" onClick={() => resolver(true)} disabled={saving}>
                    <Icon name="check" size={14} /> Aprobar
                  </button>
                </div>
              )}
            </div>
          )}
          {soyAprobador && rechazando && (
            <div className="obi-rechazo">
              <Campo label="Motivo del rechazo" req error={errMotivo && "Indicá el motivo del rechazo"}>
                <textarea className={clsx("textarea", errMotivo && "bad")} rows={2} autoFocus
                  placeholder="Qué hay que corregir para poder aprobarla"
                  value={motivo} onChange={(e) => { setMotivo(e.target.value); setErrMotivo(false); }} />
              </Campo>
              <div className="obi-subform-actions">
                <button type="button" className="btn btn-cream btn-sm" disabled={saving}
                  onClick={() => { setRechazando(false); setMotivo(""); setErrMotivo(false); }}>Cancelar</button>
                <button type="button" className="btn btn-sm btn-danger" onClick={() => resolver(false)} disabled={saving}>
                  <Icon name="x" size={14} /> Confirmar rechazo
                </button>
              </div>
            </div>
          )}
          {rechazada && (
            <div className="obi-banner is-rechazada">
              <Icon name="alert" size={16} />
              <div className="obi-banner-txt">
                <b>Rechazada</b>
                {rechazo && <> por {rechazo.usuario?.nombre || "—"} el {fmtFechaHora(rechazo.created_at)}</>}
                {rechazo?.motivo && <>: «{rechazo.motivo}»</>}.{" "}
                {puedeTodo ? "Corregí lo que haga falta y reenviala a aprobación." : `La corrige y la reenvía a aprobación ${quienCargo}.`}
              </div>
            </div>
          )}
          {misPendientes.length > 0 && (
            <div className="obi-banner is-pendiente">
              <Icon name="clock" size={16} />
              <div className="obi-banner-txt">
                <b>{misPendientes.length === 1 ? "Tenés una contramedida para aceptar o rechazar" : `Tenés ${misPendientes.length} contramedidas para aceptar o rechazar`}</b>{" "}
                en la etapa 7. Hasta que la aceptes, su status queda en Pendiente.
              </div>
              <div className="obi-banner-actions">
                <button type="button" className="btn btn-cream btn-sm" onClick={() => irAEtapa(7)}>Ver</button>
              </div>
            </div>
          )}
          {aprobada && !finalizada && (
            <div className="obi-banner is-aprobada">
              <Icon name="checkCircle" size={16} />
              <div className="obi-banner-txt">
                {aprobacion
                  ? <>Aprobada por {aprobacion.usuario?.nombre || "—"} el {fmtFechaHora(aprobacion.created_at)}. </>
                  : <>Aprobada. </>}
                {verif.estado === "en-curso"
                  ? <>En verificación de eficacia: si no se repite, pasa sola a Finalizada el <b>{fmtFecha(verif.fin)}</b>.</>
                  : verif.estado === "repetida"
                    ? <>Se repitió el {fmtFecha(verif.repetidaEl)}, después de implementar las contramedidas: revisá la causa raíz y las contramedidas.</>
                    : verif.estado === "cumplida"
                      ? "Cumplió la verificación de eficacia: pasa sola a Finalizada en la revisión diaria."
                      : "Pasa sola a Finalizada cuando, con las contramedidas definitivas implementadas, el problema no se repite durante el período de verificación."}
              </div>
              {puedeTodo && (
                <div className="obi-banner-actions">
                  <button type="button" className="btn btn-cream btn-sm" onClick={() => setConfirm("finalizar")} disabled={saving}>
                    <Icon name="checkCircle" size={14} /> Finalizar obira
                  </button>
                </div>
              )}
            </div>
          )}
          {finalizada && (
            <div className="obi-banner is-aprobada">
              <Icon name="checkCircle" size={16} />
              <div className="obi-banner-txt">
                <b>Finalizada</b>
                {/* La finalización automática (finalizar_obiras_verificadas) no tiene usuario y lleva el período en motivo. */}
                {finalizacion && (finalizacion.motivo
                  ? <> automáticamente el {fmtFechaHora(finalizacion.created_at)}. {finalizacion.motivo}</>
                  : <> por {finalizacion.usuario?.nombre || "—"} el {fmtFechaHora(finalizacion.created_at)}</>)}.{" "}
                {puedeRepeticiones
                  ? "Si el problema se repite, cargá la repetición y vuelve a En proceso al guardar."
                  : `Si el problema se repite, ${quienCargo} o el responsable del ítem cargan la repetición y vuelve a En proceso.`}
              </div>
              {puedeTodo && (
                <div className="obi-banner-actions">
                  <button type="button" className="btn btn-cream btn-sm" onClick={() => setConfirm("reabrir")} disabled={saving}>
                    <Icon name="refresh" size={14} /> Reabrir
                  </button>
                </div>
              )}
            </div>
          )}
          {!puedeTodo && (
            <div className="obi-note">
              <Icon name="lock" size={13} />
              {puedeAnalisis
                ? `Como responsable del ítem cargás las repeticiones y completás las etapas 4 a 7. Los datos generales y la acción inmediata los modifica ${quienCargo} o un administrador.`
                : `Solo lectura: la obira la modifica ${quienCargo} o un administrador` +
                  `${aprobada ? ", y las repeticiones y las etapas 4 a 7 también su responsable del ítem" : ""}.` +
                  `${defin.some(puedoStatus) ? " Vos podés cambiar el status de tus contramedidas en la etapa 7." : ""}`}
            </div>
          )}

          {/* ── Etapa 1 · Datos generales ── */}
          <section className="obi-sec obi-sec-first" data-etapa={1}>
            <EtapaBand n={1} />
            <div className="obi-grid obi-sec-body">
              <Campo label="Sector" req error={errores.sector}>
                <Select allowEmpty invalid={!!errores.sector} aria-label="Sector" value={form.sector} onChange={(v) => set("sector", v)}
                  options={SECTORES} disabled={!puedeTodo} />
              </Campo>
              <Campo label="Ubicación" req error={errores.ubicacion}>
                <input className={clsx("input", errores.ubicacion && "bad")} list={DL_UBICACIONES} placeholder="Ej: LAJE48"
                  value={form.ubicacion} onChange={(e) => set("ubicacion", e.target.value)} disabled={!puedeTodo} />
              </Campo>
              <Campo label="Fecha de ocurrencia del problema" req error={errores.fecha_ocurrencia}>
                <input type="date" className={clsx("input", errores.fecha_ocurrencia && "bad")}
                  value={form.fecha_ocurrencia} onChange={(e) => set("fecha_ocurrencia", e.target.value)} disabled={!puedeTodo} />
              </Campo>
              <Campo label="Responsable ítem" req error={errores.responsable_id}
                hint={puedeTodo && !form.responsable_id && obira?.responsable ? `Cargado antes como «${obira.responsable}»: elegí el usuario` : null}>
                <Select allowEmpty searchable invalid={!!errores.responsable_id} aria-label="Responsable ítem"
                  placeholder="Elegir un usuario" value={form.responsable_id} onChange={(v) => set("responsable_id", v)}
                  options={opcionesUsuario} disabled={!puedeTodo} />
              </Campo>

              <Campo label="Título del problema" req error={errores.titulo}>
                <textarea className={clsx("textarea", errores.titulo && "bad")} rows={3}
                  value={form.titulo} onChange={(e) => set("titulo", e.target.value)} disabled={!puedeTodo} />
              </Campo>
              <Campo label="Detalle" span={2}>
                <textarea className="textarea" rows={3}
                  value={form.detalle} onChange={(e) => set("detalle", e.target.value)} disabled={!puedeTodo} />
              </Campo>
              <Campo label="Responsable aprobación" req={!aprobada} error={errores.aprobador_id}
                hint={!puedeCambiarAprobador ? "Solo un administrador puede cambiarlo"
                  : !opcionesAprobador.length ? "No hay gerentes ni supervisores habilitados: un administrador los marca en Configuración › Usuarios"
                    : "Gerentes y supervisores habilitados para aprobar obiras"}>
                {puedeCambiarAprobador ? (
                  <Select allowEmpty searchable invalid={!!errores.aprobador_id} aria-label="Responsable aprobación"
                    placeholder="Elegir un gerente o supervisor" value={form.aprobador_id} onChange={(v) => set("aprobador_id", v)}
                    options={opcionesAprobador} />
                ) : (
                  <div className="input obi-input-ro">{obira.aprobador?.nombre || "—"}</div>
                )}
              </Campo>

              <Campo label="Etapa constructiva" req error={errores.etapa_constructiva}>
                <input className={clsx("input", errores.etapa_constructiva && "bad")} placeholder="Ej: E10_TERRAP_A"
                  value={form.etapa_constructiva} onChange={(e) => set("etapa_constructiva", e.target.value)} disabled={!puedeTodo} />
              </Campo>
              <Campo label="Tiempo" req error={errores.cantidad}>
                <input type="number" min={0} step="any" className={clsx("input", errores.cantidad && "bad")}
                  value={form.cantidad} onChange={(e) => set("cantidad", e.target.value)} disabled={!puedeTodo} />
              </Campo>
              <Campo label="Unidad" req error={errores.unidad}>
                <Select allowEmpty invalid={!!errores.unidad} aria-label="Unidad" value={form.unidad} onChange={(v) => set("unidad", v)}
                  options={UNIDADES} disabled={!puedeTodo} />
              </Campo>
              <Campo label="Estado general"
                hint={estadoAlGuardar !== estadoGuardado ? "Cambia al guardar" : null}>
                <div className="input obi-input-ro"
                  title={aprobada
                    ? "Se actualiza solo según lo cargado; pasa a Finalizada al cumplir la verificación de eficacia (o a mano)"
                    : "Lo cambia la aprobación"}>
                  <span className={clsx("pill", ESTADO_PILL[estadoGuardado])}>{estadoGuardado}</span>
                  {estadoAlGuardar !== estadoGuardado && <>
                    <Icon name="chevR" size={13} />
                    <span className={clsx("pill", ESTADO_PILL[estadoAlGuardar])}>{estadoAlGuardar}</span>
                  </>}
                </div>
              </Campo>
            </div>
          </section>

          {/* ── Etapa 2 · Fechas de repetición ── */}
          <ListaEditable
            etapa={2}
            descripcion="Cada vez que el mismo modo de falla vuelve a ocurrir. Si es otro modo de falla, cargalo como un ítem nuevo."
            extraHead={<>
              <span>Cantidad total: <b>{reps.length}</b></span>
              <span title={`Tiempo del problema más el de cada repetición${total.unidad === null ? ` (${fmtEnHoras(total.horas)})` : ""}`}>
                Tiempo total: <b>{fmtTiempoTotal(total)}</b>
              </span>
            </>}
            soloLectura={!puedeRepeticiones}
            nota={!puedeRepeticiones ? null : [
              reglaFechaRep,
              finalizada && "Si cargás una repetición nueva, la obira vuelve a En proceso al guardar.",
            ].filter(Boolean).join(" ") || null}
            notaError={puedeRepeticiones && repsFueraDeRango > 0 && (
              `${repsFueraDeRango === 1 ? "Hay 1 repetición" : `Hay ${repsFueraDeRango} repeticiones`} con la fecha fuera de rango. ` +
              `${reglaFechaRep || ""} Corregila antes de guardar.`
            )}
            addLabel="Agregar repetición"
            addDisabled={sinFechaPosible}
            columnas={colsRepeticion}
            filas={reps}
            onChange={cambiarLista(setReps)}
            errorFila={errorRep}
            vacio="Sin repeticiones registradas."
          />

          {/* ── Etapa 3 · Acción inmediata ── */}
          <section className="obi-sec" data-etapa={3}>
            <EtapaBand n={3}
              descripcion="Qué se hizo en el momento para contener el problema, quién lo hizo y cuándo. Si no hubo, escribí «Sin acción inmediata» y el motivo." />
            <div className="obi-sec-body">
              <textarea className="textarea" rows={2} aria-label="Acción inmediata" placeholder="Describir la acción inmediata tomada"
                value={form.accion_inmediata} onChange={(e) => set("accion_inmediata", e.target.value)} disabled={!puedeTodo} />
            </div>
          </section>

          {/* ── Etapas 4 a 7: se habilitan cuando la obira está aprobada ── */}

          {/* ── Etapa 4 · Análisis Ishikawa (6M) ── */}
          <section className="obi-sec" data-etapa={4}>
            <EtapaBand n={4} bloqueada={!aprobada}
              descripcion="Analizá las causas por categoría. Si una categoría no tiene relación con el problema, escribí «No aplica»." />
            {aprobada && (
              <div className="obi-grid obi-sec-body obi-ishikawa">
                {ISHIKAWA.map((c) => (
                  <Campo key={c.key} span={2}
                    label={<span className="obi-ishikawa-label"><Icon name={ISHIKAWA_ICON[c.key]} size={14} /> {c.label}</span>}>
                    <textarea className="textarea" rows={3} placeholder={`Causas relacionadas con ${c.label.toLowerCase()}…`}
                      value={form[c.key]} onChange={(e) => set(c.key, e.target.value)} disabled={!puedeAnalisis} />
                  </Campo>
                ))}
              </div>
            )}
          </section>

          {/* ── Etapa 5 · Causa raíz ── */}
          <section className="obi-sec" data-etapa={5}>
            <EtapaBand n={5} bloqueada={!aprobada}
              descripcion="Volcá acá la causa raíz que surge del análisis Ishikawa o el resumen de avance de la investigación." />
            {aprobada && (
              <div className="obi-sec-body">
                <textarea className="textarea" rows={2} aria-label="Causa raíz preliminar" placeholder="Describir la causa raíz preliminar"
                  value={form.causa_raiz} onChange={(e) => set("causa_raiz", e.target.value)} disabled={!puedeAnalisis} />
              </div>
            )}
          </section>

          {/* ── Etapas 6 y 7 · Acciones ── */}
          <ListaEditable
            etapa={6}
            bloqueada={!aprobada}
            soloLectura={!puedeAnalisis}
            descripcion="Acciones tendientes a mejorar el tiempo de resolución la próxima vez que se presente el mismo modo de falla"
            addLabel="Agregar"
            columnas={COLS_ANORMALIDAD}
            filas={anorm}
            onChange={cambiarLista(setAnorm)}
            vacio="Sin acciones de gestión de anormalidades."
          />
          <ListaEditable
            etapa={7}
            bloqueada={!aprobada}
            soloLectura={!puedeAnalisis}
            descripcion="Contramedidas tendientes a eliminar definitivamente las causas raíz del modo de falla"
            nota={puedeAnalisis
              ? "El responsable de cada contramedida recibe un correo y la acepta o la rechaza: hasta que la acepta, su status queda en Pendiente. " +
                "Una fecha ya cargada la reprograma solo el responsable del ítem o quien cargó la obira, con motivo."
              : defin.some(puedoStatus) ? "Podés cambiar el status de las contramedidas a tu cargo: se guarda en el momento." : null}
            addLabel="Agregar"
            columnas={colsDefinitiva}
            filas={defin}
            onChange={cambiarLista(setDefin)}
            vacio="Sin contramedidas definitivas."
            extraEditor={editorCm}
            validarFila={validarCm}
            alConfirmar={alConfirmarCm}
            puedeBorrar={(f) => (f.evidencias?.length ? "Tiene evidencia adjunta: borrala antes de quitar la contramedida" : true)}
            detalleFila={detalleCm}
          />

          {/* ── Verificación de eficacia: cuándo pasa sola a Finalizada ── */}
          {aprobada && <VerificacionEficacia v={verif} finalizada={finalizada} />}
        </div>

        <div className="drawer-foot obi-foot">
          {isAdmin && !esNueva && (
            <button className="btn btn-sm obi-btn-danger" onClick={() => setConfirm("eliminar")} disabled={saving}>
              <Icon name="trash" size={14} /> Eliminar
            </button>
          )}
          {errorGuardar && <span className="obi-foot-err"><Icon name="alert" size={14} /> {errorGuardar}</span>}
          <div className="obi-foot-right">
            <button className="btn btn-cream" onClick={pedirCerrar} disabled={saving}>{puedeAnalisis ? "Cancelar" : "Cerrar"}</button>
            {puedeAnalisis && (
              <button className={rechazada ? "btn btn-cream" : "btn btn-gold"} onClick={() => handleGuardar()} disabled={saving}>
                {saving
                  ? <><Icon className="spin" name="refresh" size={15} /> Guardando…</>
                  : <><Icon name="check" size={15} /> Guardar</>}
              </button>
            )}
            {rechazada && puedeTodo && (
              <button className="btn btn-gold" onClick={() => handleGuardar({ reenviar: true })} disabled={saving}>
                <Icon name="refresh" size={15} /> Reenviar a aprobación
              </button>
            )}
          </div>
        </div>
      </div>

      {confirm && (
        <div className="scrim scrim-center z-modal"
          onMouseDown={(e) => e.target === e.currentTarget && !eliminando && !saving && setConfirm(null)}>
          <div className="rec-confirm">
            {confirm === "cerrar" ? (
              <p>Hay cambios sin guardar. ¿Querés descartarlos?</p>
            ) : confirm === "finalizar" ? (
              <>
                <p>¿Finalizar la obira <b>#{obira.id}</b>? Queda como mitigada; si el problema se repite, vuelve a En proceso.</p>
                {contramedidasPendientes > 0 && (
                  <p className="obi-confirm-aviso">
                    <Icon name="alert" size={14} />{" "}
                    {contramedidasPendientes === 1 ? "Hay 1 contramedida definitiva" : `Hay ${contramedidasPendientes} contramedidas definitivas`} sin implementar.
                  </p>
                )}
                {dirty && <p className="obi-confirm-aviso">Se guardan también los cambios que hiciste.</p>}
              </>
            ) : confirm === "reabrir" ? (
              <>
                <p>¿Reabrir la obira <b>#{obira.id}</b>? Vuelve a En proceso.</p>
                {dirty && <p className="obi-confirm-aviso">Se guardan también los cambios que hiciste.</p>}
              </>
            ) : (
              <p>¿Eliminar la obira <b>#{obira.id}</b>? Se van a borrar también sus repeticiones, acciones y contramedidas. Esta acción no se puede deshacer.</p>
            )}
            <div className="form-actions">
              <button className="btn btn-cream btn-sm" onClick={() => setConfirm(null)} disabled={eliminando || saving}>
                {confirm === "cerrar" ? "Seguir editando" : "Cancelar"}
              </button>
              {confirm === "cerrar" ? (
                <button className="btn btn-sm btn-danger" onClick={onClose}>Descartar cambios</button>
              ) : confirm === "finalizar" || confirm === "reabrir" ? (
                <button className="btn btn-sm btn-gold" disabled={saving}
                  onClick={() => handleGuardar({ estado: confirm === "finalizar" ? "Finalizada" : "En proceso" })}>
                  {saving ? "Guardando…" : confirm === "finalizar" ? "Finalizar" : "Reabrir"}
                </button>
              ) : (
                <button className="btn btn-sm btn-danger" onClick={handleEliminar} disabled={eliminando}>
                  {eliminando ? "Eliminando…" : "Eliminar"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
