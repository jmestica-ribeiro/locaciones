import React from 'react';
import { Icon, clsx } from '../components.jsx';
import { subirEvidencia, eliminarEvidencia, urlsEvidencias } from '../supabase.js';
import { EVIDENCIA_ACCEPT, EVIDENCIA_MAX_MB, errorArchivoEvidencia, fmtTamano, fmtFechaHora } from '../obiras.js';

const esImagen = (e) => /^image\//.test(e.tipo || "") || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(e.nombre || "");

/** Mensaje entendible para los errores del bucket. */
function mensajeError(err) {
  const m = String(err?.message || err || "");
  if (/exceeded the maximum allowed size|payload too large|too large/i.test(m)) return `El archivo pesa más de ${EVIDENCIA_MAX_MB} MB`;
  if (/mime type|invalid_mime_type/i.test(m)) return "Ese tipo de archivo no se acepta: subí una imagen, un PDF, un Word o un Excel";
  if (/row-level security|violates row-level/i.test(m)) return "No tenés permiso para adjuntar evidencia a esta contramedida";
  return m || "No se pudo completar la operación";
}

/**
 * Evidencia de cumplimiento de una contramedida definitiva (PO-MS-0XX 5.8.1).
 * Se sube y se borra en el momento (no espera al Guardar de la obira).
 * puede: la persona asignada, el responsable del ítem o un admin.
 * onCambio(evidencias): la lista nueva, para actualizar la contramedida.
 */
export function EvidenciasContramedida({ obiraId, accion, puede, onCambio }) {
  const evidencias = React.useMemo(() => accion.evidencias || [], [accion.evidencias]);
  const [urls, setUrls] = React.useState({});
  const [subiendo, setSubiendo] = React.useState(0);
  const [error, setError] = React.useState(null);
  const [borrando, setBorrando] = React.useState(null); // id a confirmar
  const [ocupado, setOcupado] = React.useState(false);
  const inputRef = React.useRef(null);

  // Links temporales de los archivos que todavía no tienen.
  const faltan = evidencias.filter((e) => !urls[e.path]).map((e) => e.path);
  const clave = faltan.join("|");
  React.useEffect(() => {
    if (!clave) return;
    let vivo = true;
    urlsEvidencias(clave.split("|"))
      .then((u) => { if (vivo) setUrls((prev) => ({ ...prev, ...u })); })
      .catch(() => {});
    return () => { vivo = false; };
  }, [clave]);

  const elegir = async (files) => {
    const lista = [...files];
    if (inputRef.current) inputRef.current.value = "";
    if (!lista.length) return;
    const malos = lista.map(errorArchivoEvidencia).filter(Boolean);
    if (malos.length) { setError(malos.join(" · ")); return; }
    setError(null);
    setSubiendo(lista.length);
    let actuales = evidencias;
    try {
      for (const f of lista) {
        const ev = await subirEvidencia(obiraId, accion.id, f);
        actuales = [...actuales, ev];
        onCambio(actuales);
        setSubiendo((n) => n - 1);
      }
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setSubiendo(0);
    }
  };

  const borrar = async (id) => {
    setOcupado(true);
    setError(null);
    try {
      await eliminarEvidencia(id);
      onCambio(evidencias.filter((e) => e.id !== id));
      setBorrando(null);
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="obi-evid">
      <div className="obi-evid-head">
        <span className="obi-evid-titulo"><Icon name="paperclip" size={14} /> Evidencia de cumplimiento</span>
        {puede && (
          <>
            <input ref={inputRef} type="file" multiple hidden accept={EVIDENCIA_ACCEPT}
              onChange={(e) => elegir(e.target.files)} />
            <button type="button" className="btn btn-cream btn-sm" disabled={subiendo > 0}
              onClick={() => inputRef.current?.click()}>
              {subiendo > 0
                ? <><Icon className="spin" name="refresh" size={14} /> Subiendo{subiendo > 1 ? ` (${subiendo})` : ""}…</>
                : <><Icon name="upload" size={14} /> Adjuntar</>}
            </button>
          </>
        )}
      </div>

      {evidencias.length === 0 ? (
        <p className="obi-evid-vacio">
          {puede
            ? `Todavía no hay evidencia. Adjuntá el procedimiento emitido, la orden de compra, el registro de capacitación o fotos (hasta ${EVIDENCIA_MAX_MB} MB por archivo).`
            : "Todavía no hay evidencia adjunta."}
        </p>
      ) : (
        <ul className="obi-evid-lista">
          {evidencias.map((e) => (
            <li key={e.id} className={clsx(borrando === e.id && "is-borrando")}>
              <Icon name={esImagen(e) ? "camera" : "book"} size={15} />
              {urls[e.path]
                ? <a href={urls[e.path]} target="_blank" rel="noreferrer" className="obi-evid-nombre" title="Abrir en otra pestaña">{e.nombre}</a>
                : <span className="obi-evid-nombre">{e.nombre}</span>}
              <span className="obi-evid-meta">
                {e.tamano ? `${fmtTamano(e.tamano)} · ` : ""}{e.usuario?.nombre ? `${e.usuario.nombre} · ` : ""}{fmtFechaHora(e.created_at)}
              </span>
              {puede && (borrando === e.id ? (
                <span className="obi-evid-confirm">
                  ¿Borrar?
                  <button type="button" className="btn btn-cream btn-xs" onClick={() => setBorrando(null)} disabled={ocupado}>No</button>
                  <button type="button" className="btn btn-danger btn-xs" onClick={() => borrar(e.id)} disabled={ocupado}>
                    {ocupado ? "Borrando…" : "Sí, borrar"}
                  </button>
                </span>
              ) : (
                <button type="button" className="icon-btn icon-btn-red" title="Borrar evidencia" onClick={() => setBorrando(e.id)}>
                  <Icon name="trash" size={14} />
                </button>
              ))}
            </li>
          ))}
        </ul>
      )}
      {error && <div className="obi-note obi-note-err"><Icon name="alert" size={13} /> {error}</div>}
    </div>
  );
}
