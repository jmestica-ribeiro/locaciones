import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon, clsx } from '../components.jsx';
import { listaPartesCorreo, previewCorreoParte } from '../supabase.js';

const fmtFecha = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
};
const fmtHora = (iso) => iso ? new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" }) : "";

const EJEMPLO = "__ejemplo";

/* Vista previa del correo "Nuevo parte cargado". El HTML lo arma la misma
   Edge Function que envía el correo, así que lo que se ve acá es lo que llega. */
export function CorreosPreviewView() {
  const navigate = useNavigate();
  const [partes, setPartes] = useState([]);
  const [loadingLista, setLoadingLista] = useState(true);
  const [sel, setSel] = useState(null);
  const [preview, setPreview] = useState(null); // { subject, html, destinatarios, for }
  const [error, setError] = useState(null);
  const loading = !!sel && preview?.for !== sel && !error;

  useEffect(() => {
    listaPartesCorreo()
      .then((p) => { setPartes(p); setSel(p[0]?.parte_id || EJEMPLO); })
      .catch((e) => { setError(e.message || "No se pudieron cargar los partes"); setSel(EJEMPLO); })
      .finally(() => setLoadingLista(false));
  }, []);

  useEffect(() => {
    if (!sel) return;
    let vivo = true;
    previewCorreoParte(sel === EJEMPLO ? null : sel)
      .then((p) => { if (vivo) { setPreview({ ...p, for: sel }); setError(null); } })
      .catch((e) => vivo && setError(e.message || "No se pudo generar la vista previa"));
    return () => { vivo = false; };
  }, [sel]);

  return (
    <div className="fade-in">
      <div className="home-head mb-5">
        <div>
          <h2 className="home-h2">Correos de partes</h2>
          <p className="home-sub">Vista previa del correo que reciben los destinatarios al cargarse un nuevo parte</p>
        </div>
      </div>

      <div className="mail-grid">
        {/* ── Lista de partes ── */}
        <section className="card mail-list">
          <div className="card-head">
            <div className="ch-icon"><Icon name="report" size={20} /></div>
            <div><h2>Partes recientes</h2><div className="ch-sub">Elegí uno para ver su correo</div></div>
          </div>
          <div className="mail-items">
            <button className={clsx("mail-item", sel === EJEMPLO && "on")} onClick={() => { setError(null); setSel(EJEMPLO); }}>
              <div className="mi-top"><b>Ejemplo</b><span className="pill pill-dim pill-sm">demo</span></div>
              <div className="mi-sub">Datos de muestra con etapas, NPT y fotos</div>
            </button>
            {loadingLista && <div className="mail-empty">Cargando…</div>}
            {!loadingLista && partes.length === 0 && <div className="mail-empty">Todavía no hay partes cargados.</div>}
            {partes.map((p) => (
              <button key={p.parte_id} className={clsx("mail-item", sel === p.parte_id && "on")} onClick={() => { setError(null); setSel(p.parte_id); }}>
                <div className="mi-top"><b>{p.proyecto}</b><span>{fmtFecha(p.fecha)}</span></div>
                <div className="mi-sub">{p.etapas} etapa{p.etapas !== 1 ? "s" : ""} · cargado {fmtFecha(p.created_at)} {fmtHora(p.created_at)}</div>
              </button>
            ))}
          </div>
        </section>

        {/* ── Vista previa ── */}
        <section className="card mail-preview">
          <div className="mail-meta">
            <div className="mm-row"><span>Asunto</span><b>{preview?.subject || "—"}</b></div>
            <div className="mm-row">
              <span>Para</span>
              {preview?.destinatarios?.length
                ? <div className="mm-to">{preview.destinatarios.map((d) => <span key={d.email} className="pill pill-dim" title={d.email}>{d.nombre} · {d.email}</span>)}</div>
                : (
                  <div className="mm-none">
                    Nadie recibe este correo todavía.
                    <button className="btn btn-ghost btn-sm" onClick={() => navigate("/configuracion")}>
                      <Icon name="settings" size={13} /> Elegir destinatarios
                    </button>
                  </div>
                )}
            </div>
          </div>

          {error && <div className="usr-alert bad" style={{ margin: "14px 18px 0" }}>{error}</div>}

          <div className="mail-frame-wrap">
            {loading && (
              <div className="mail-loading"><Icon className="spin" name="refresh" size={26} /></div>
            )}
            {preview?.html && (
              <iframe title="Vista previa del correo" className="mail-frame" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={preview.html} />
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
