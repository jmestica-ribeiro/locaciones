import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon, clsx } from '../components.jsx';
import { Select } from '../ui/Select.jsx';
import { DatePicker } from '../ui/DatePicker.jsx';
import { useToast } from '../ui/toastContext.js';
import { useProjects } from '../context/ProjectsContext.jsx';
import {
  previewResumenDiario, enviarResumenDiario,
  getResumenDiarioConfig, updateResumenDiarioConfig, getResumenDiarioEnvios,
} from '../supabase.js';

const pad = (n) => String(n).padStart(2, "0");
const fmtFecha = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
};
const fmtFechaHora = (ts) => ts ? new Date(ts).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
const ayerLocal = () => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const HORAS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${pad(h)}:00` }));

/* Resumen diario por correo: configuración (activo + hora), vista previa por fecha,
   envío manual y registro de envíos. El HTML lo arma la misma Edge Function que
   lo envía, así que lo que se ve acá es lo que llega. */
export function ResumenDiarioView() {
  const navigate = useNavigate();
  const toast = useToast();
  const { nombresUsuarios } = useProjects();

  const [cfg, setCfg] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [envios, setEnvios] = useState([]);
  const [fecha, setFecha] = useState(ayerLocal);
  const [ejemplo, setEjemplo] = useState(false);
  const [preview, setPreview] = useState(null); // { subject, html, destinatarios, envio, key }
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);

  const previewKey = ejemplo ? `ej:${fecha}` : fecha;
  const loading = preview?.key !== previewKey && !error;

  const cargarEnvios = useCallback(() => {
    getResumenDiarioEnvios().then(setEnvios).catch(() => {});
  }, []);

  useEffect(() => {
    getResumenDiarioConfig()
      .then((c) => setCfg(c || { activo: false, hora: 7, faltaMigracion: !c }))
      .catch((e) => {
        // Sin la tabla (migración sin aplicar) PostgREST responde PGRST205 / 42P01.
        if (/PGRST205|42P01/.test(`${e.code} ${e.message}`)) setCfg({ activo: false, hora: 7, faltaMigracion: true });
        else setError(e.message || "No se pudo leer la configuración");
      });
    cargarEnvios();
  }, [cargarEnvios]);

  useEffect(() => {
    let vivo = true;
    previewResumenDiario(fecha, ejemplo)
      .then((p) => { if (vivo) { setPreview({ ...p, key: previewKey }); setError(null); } })
      .catch((e) => vivo && setError(e.message || "No se pudo generar la vista previa"));
    return () => { vivo = false; };
  }, [fecha, ejemplo, previewKey]);

  const guardar = async (patch) => {
    const antes = cfg;
    setCfg((c) => ({ ...c, ...patch }));
    setGuardando(true);
    try {
      setCfg(await updateResumenDiarioConfig(patch));
      toast.success(patch.activo === false ? "Resumen diario desactivado" : "Configuración guardada");
    } catch (e) {
      setCfg(antes);
      toast.error("No se pudo guardar", { description: e.message });
    } finally {
      setGuardando(false);
    }
  };

  const enviar = async () => {
    setConfirmar(false);
    setEnviando(true);
    try {
      const r = await enviarResumenDiario(fecha);
      const fallidos = (r.failed || []).length;
      toast.success(`Resumen del ${fmtFecha(fecha)} enviado a ${r.enviados} destinatario${r.enviados !== 1 ? "s" : ""}`,
        fallidos ? { description: `${fallidos} rechazado${fallidos !== 1 ? "s" : ""}: ${r.failed.map((f) => f.email).join(", ")}` } : undefined);
    } catch (e) {
      toast.error("No se pudo enviar el resumen", { description: e.message });
    } finally {
      setEnviando(false);
      cargarEnvios();
    }
  };

  const destinatarios = preview?.destinatarios || [];
  const envio = preview?.envio;

  return (
    <div className="fade-in">
      <div className="home-head mb-5">
        <div>
          <h2 className="home-h2">Resumen diario</h2>
          <p className="home-sub">Correo con todo lo cargado el día anterior en las locaciones: quién, a qué hora, dónde, y el avance de cada obra</p>
        </div>
      </div>

      {envio && !envio.listo && (
        <div className="usr-alert bad mail-aviso">
          <Icon name="alert" size={15} />
          <div>
            <b>Los correos no se pueden entregar con la configuración actual.</b>
            {envio.avisos.map((a) => <div key={a}>{a}</div>)}
          </div>
        </div>
      )}
      {cfg?.faltaMigracion && (
        <div className="usr-alert bad mail-aviso">
          <Icon name="alert" size={15} />
          <div><b>Falta aplicar la migración del resumen diario</b> (20261221120000_resumen_diario.sql) en la base.</div>
        </div>
      )}

      <div className="mail-grid">
        <div className="rd-side">
          {/* ── Envío automático ── */}
          <section className="card">
            <div className="card-head">
              <div className="ch-icon"><Icon name="clock" size={20} /></div>
              <div><h2>Envío automático</h2><div className="ch-sub">Todos los días, con lo cargado el día anterior</div></div>
            </div>
            <div className="rd-body">
              <div className="seg rd-seg" role="radiogroup" aria-label="Envío automático">
                {[[true, "Activo"], [false, "Desactivado"]].map(([v, lbl]) => (
                  <button key={lbl} type="button" role="radio" aria-checked={!!cfg?.activo === v}
                    className={clsx(!!cfg?.activo === v && "on")} disabled={!cfg || cfg.faltaMigracion || guardando}
                    onClick={() => !!cfg?.activo !== v && guardar({ activo: v })}>
                    {lbl}
                  </button>
                ))}
              </div>
              <label className="rd-label">Hora de envío (Argentina)</label>
              <Select size="sm" aria-label="Hora de envío" value={cfg ? String(cfg.hora) : ""} options={HORAS}
                disabled={!cfg || cfg.faltaMigracion || guardando}
                onChange={(v) => v !== String(cfg?.hora) && guardar({ hora: Number(v) })} />
              <p className="rd-hint">
                {cfg?.activo
                  ? `Sale todos los días a las ${pad(cfg.hora)}:00 con el resumen del día anterior.`
                  : "No se envía automáticamente. Igual se puede mandar a mano desde acá."}
              </p>
              <div className="rd-dest">
                <span className="rd-label">Destinatarios</span>
                {destinatarios.length
                  ? <div className="mm-to">{destinatarios.map((d) => <span key={d.email} className="pill pill-dim" title={d.email}>{d.nombre}</span>)}</div>
                  : <div className="mm-none">Nadie recibe el resumen todavía.</div>}
                <button className="btn btn-ghost btn-sm" onClick={() => navigate("/configuracion")}>
                  <Icon name="settings" size={13} /> Elegir destinatarios
                </button>
              </div>
            </div>
          </section>

          {/* ── Últimos envíos ── */}
          <section className="card" style={{ marginTop: 20 }}>
            <div className="card-head">
              <div className="ch-icon"><Icon name="inbox" size={20} /></div>
              <div><h2>Últimos envíos</h2><div className="ch-sub">Automáticos y manuales</div></div>
            </div>
            <div className="mail-items">
              {envios.length === 0 && <div className="mail-empty">Todavía no se envió ningún resumen.</div>}
              {envios.map((e) => (
                <button key={e.id} className={clsx("mail-item", !ejemplo && fecha === e.fecha && "on")}
                  onClick={() => { setEjemplo(false); setFecha(e.fecha); }} title={e.detalle || undefined}>
                  <div className="mi-top"><b>Resumen del {fmtFecha(e.fecha)}</b><span>{e.origen === "cron" ? "automático" : "manual"}</span></div>
                  <div className="mi-sub">
                    {fmtFechaHora(e.enviado_at)}
                    {e.origen === "manual" && e.enviado_por ? ` · ${nombresUsuarios?.[e.enviado_por] || "admin"}` : ""}
                  </div>
                  <div className={clsx("mi-envio", e.enviados > 0 && !e.fallidos ? "ok" : "no")}>
                    {e.enviados > 0
                      ? `✓ ${e.enviados} enviado${e.enviados !== 1 ? "s" : ""}${e.fallidos ? ` · ${e.fallidos} rechazado${e.fallidos !== 1 ? "s" : ""}` : ""}`
                      : (e.detalle || "No se envió")}
                  </div>
                </button>
              ))}
            </div>
          </section>
        </div>

        {/* ── Vista previa ── */}
        <section className="card mail-preview">
          <div className="mail-meta">
            <div className="mm-row">
              <span>Día</span>
              <div className="rd-fecha">
                <DatePicker value={fecha} onChange={(v) => v && setFecha(v)} aria-label="Día del resumen" />
                <label className="rd-ejemplo">
                  <input type="checkbox" checked={ejemplo} onChange={(e) => setEjemplo(e.target.checked)} /> Datos de ejemplo
                </label>
              </div>
            </div>
            <div className="mm-row"><span>Asunto</span><b>{preview?.subject || "—"}</b></div>
            {envio?.remitente && <div className="mm-row"><span>De</span><span className="mm-from">{envio.remitente}</span></div>}
          </div>

          <div className="mail-acciones">
            {confirmar ? (
              <div className="rd-confirmar">
                <span>¿Mandar el resumen del {fmtFecha(fecha)} a {destinatarios.length} destinatario{destinatarios.length !== 1 ? "s" : ""}?</span>
                <button className="btn btn-cream btn-sm" onClick={() => setConfirmar(false)}>Cancelar</button>
                <button className="btn btn-gold btn-sm" onClick={enviar}>Enviar</button>
              </div>
            ) : (
              <button className="btn btn-gold btn-sm" onClick={() => setConfirmar(true)}
                disabled={enviando || ejemplo || !destinatarios.length || cfg?.faltaMigracion}
                title={ejemplo ? "Desmarcá 'Datos de ejemplo' para enviar" : !destinatarios.length ? "Elegí destinatarios primero" : undefined}>
                <Icon name={enviando ? "refresh" : "bell"} size={14} className={enviando ? "spin" : undefined} />
                {enviando ? "Enviando…" : "Enviar ahora"}
              </button>
            )}
          </div>

          {error && <div className="usr-alert bad" style={{ margin: "14px 18px 0" }}>{error}</div>}

          <div className="mail-frame-wrap">
            {loading && <div className="mail-loading"><Icon className="spin" name="refresh" size={26} /></div>}
            {preview?.html && (
              <iframe title="Vista previa del resumen diario" className="mail-frame" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={preview.html} />
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
