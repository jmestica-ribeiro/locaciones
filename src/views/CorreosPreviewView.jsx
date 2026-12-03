import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon, clsx } from '../components.jsx';
import { listaPartesCorreo, previewCorreoParte, reenviarCorreoParte } from '../supabase.js';
import { useToast } from '../ui/toastContext.js';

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
  const [envio, setEnvio] = useState(null); // { remitente, listo, avisos }
  const [enviando, setEnviando] = useState(false);
  const toast = useToast();
  const loading = !!sel && preview?.for !== sel && !error;

  useEffect(() => {
    listaPartesCorreo()
      .then(({ partes: p, envio: e }) => { setPartes(p); setEnvio(e); setSel(p[0]?.parte_id || EJEMPLO); })
      .catch((e) => { setError(e.message || "No se pudieron cargar los partes"); setSel(EJEMPLO); })
      .finally(() => setLoadingLista(false));
  }, []);

  useEffect(() => {
    if (!sel) return;
    let vivo = true;
    previewCorreoParte(sel === EJEMPLO ? null : sel)
      .then((p) => { if (vivo) { setPreview({ ...p, for: sel }); setError(null); if (p.envio) setEnvio(p.envio); } })
      .catch((e) => vivo && setError(e.message || "No se pudo generar la vista previa"));
    return () => { vivo = false; };
  }, [sel]);

  const parteSel = partes.find((p) => p.parte_id === sel) || null;

  const reenviar = async () => {
    setEnviando(true);
    try {
      const r = await reenviarCorreoParte(sel);
      const fallidos = (r.failed || []).length;
      toast.success(`Correo enviado a ${r.enviados} destinatario${r.enviados !== 1 ? "s" : ""}`,
        fallidos ? { description: `${fallidos} rechazado${fallidos !== 1 ? "s" : ""}: ${r.failed.map((f) => f.email).join(", ")}` } : undefined);
      setPartes((prev) => prev.map((p) => p.parte_id === sel ? { ...p, enviado_at: new Date().toISOString() } : p));
    } catch (e) {
      toast.error("No se pudo enviar el correo", { description: e.message });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="fade-in">
      <div className="home-head mb-5">
        <div>
          <h2 className="home-h2">Correos de partes</h2>
          <p className="home-sub">Vista previa del correo que reciben los destinatarios al cargarse un nuevo parte</p>
        </div>
      </div>

      {envio && !envio.listo && (
        <div className="usr-alert bad mail-aviso">
          <Icon name="alert" size={15} />
          <div>
            <b>Los correos de partes no se pueden entregar con la configuración actual.</b>
            {envio.avisos.map((a) => <div key={a}>{a}</div>)}
          </div>
        </div>
      )}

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
                <div className={clsx("mi-envio", p.enviado_at ? "ok" : "no")}>
                  {p.enviado_at ? `✓ Correo enviado ${fmtFecha(p.enviado_at)} ${fmtHora(p.enviado_at)}` : "Correo no enviado"}
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* ── Vista previa ── */}
        <section className="card mail-preview">
          <div className="mail-meta">
            <div className="mm-row"><span>Asunto</span><b>{preview?.subject || "—"}</b></div>
            {envio?.remitente && <div className="mm-row"><span>De</span><span className="mm-from">{envio.remitente}</span></div>}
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

          {parteSel && (
            <div className="mail-acciones">
              <button className="btn btn-gold btn-sm" onClick={reenviar} disabled={enviando || !preview?.destinatarios?.length}>
                <Icon name={enviando ? "refresh" : "bell"} size={14} className={enviando ? "spin" : undefined} />
                {enviando ? "Enviando…" : parteSel.enviado_at ? "Reenviar correo" : "Enviar correo"}
              </button>
            </div>
          )}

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
