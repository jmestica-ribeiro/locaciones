import React from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useProjects } from '../context/ProjectsContext.jsx';
import { calcularTablero, planEnFecha, hoyISO, isoATs, tsAFecha } from '../tableroDatos.js';
import { agruparPorTipo, TIPOS_INSUMO } from '../insumoTipos.js';
import { DateRangePicker } from '../ui/DatePicker.jsx';
import { useToast } from '../ui/toastContext.js';
import {
  ResponsiveContainer, BarChart, Bar as RBar, AreaChart, Area,
  ComposedChart, Line, PieChart, Pie, Cell, RadialBarChart, RadialBar,
  XAxis, YAxis, CartesianGrid, Tooltip, PolarAngleAxis, ReferenceLine,
} from 'recharts';
import { Icon, fmt, clsx, ActividadHeatmap } from '../components.jsx';
import { AnimatedNumber } from '../ui/AnimatedNumber.jsx';
import { CurvasPlanDrawer } from '../drawers/CurvasPlanDrawer.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { getCurvasByProyecto, getMotivosNPT, setMotivoNPT, getInsumosByEtapas } from '../supabase.js';
import { cacheGet, cacheSet } from '../db.js';
import { fmtCorta } from '../ui/fechas.js';

const NPT_COLORS = { gestionable: "#e7b13a", no_gestionable: "#8f8878", sin_clasificar: "#5b9fd4" };
const NPT_LABELS = { gestionable: "Gestionable", no_gestionable: "No gestionable", sin_clasificar: "Sin clasificar" };

const CURVE_COLORS = ["#e7b13a", "#5b9fd4", "#a98bd6", "#74c074", "#5fb6a8", "#e2493b"];
const AXIS = { fontSize: 11, fontFamily: "Archivo, sans-serif", fill: "#948c7c" };
const GRID = "rgba(255,255,255,0.06)";

function ChartTip({ active, payload, label, unit, fmtLabel }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="rc-tip">
      <div className="t">{fmtLabel ? fmtLabel(label) : label}</div>
      {payload.filter((p) => p.value != null).map((p, i) => (
        <div className="r" key={i}>
          <span className="d" style={{ background: p.color || p.fill }} />
          {p.name}<b>{fmt(p.value)}{unit ? " " + unit : ""}</b>
        </div>
      ))}
    </div>
  );
}

// Tooltip de la curva de avance: mismos redondeos que las cards y desvío real − plan
function CurvaTip({ active, payload, label, planRef }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const f1 = (v) => (Math.round(v * 10) / 10).toLocaleString("es-AR");
  const real = row.Real, plan = planRef ? row[planRef] : undefined;
  const desv = real != null && plan != null ? Math.round((real - plan) * 10) / 10 : null;
  return (
    <div className="rc-tip">
      <div className="t">{tsAFecha(label)}{row._hoy && " · Hoy"}</div>
      {payload.filter((x) => x.value != null).map((x, i) => (
        <div className="r" key={i}>
          <span className="d" style={{ background: x.color || x.fill }} />
          {x.name}<b>{f1(x.value)} %</b>
        </div>
      ))}
      {desv != null && (
        <div className="r rc-tip-desv">
          Desvío<b style={{ color: desv >= 0 ? "var(--green)" : desv > -5 ? "var(--gold-2)" : "var(--red)" }}>
            {desv > 0 ? "+" : ""}{f1(desv)} pp
          </b>
        </div>
      )}
    </div>
  );
}

// Tooltip de "Aporte diario": % de obra por fase + cantidades reales con su unidad
function ProduccionTip({ active, payload, label, faseColor }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const det = row._det || {};
  return (
    <div className="rc-tip">
      <div className="t">{label}</div>
      {payload.filter((p) => p.value > 0 || det[p.dataKey]?.length).map((p) => (
        <div key={p.dataKey}>
          <div className="r"><span className="d" style={{ background: faseColor(p.dataKey) }} />{p.dataKey}<b>{fmt(p.value)}%</b></div>
          {(det[p.dataKey] || []).map((x, i) => (
            <div className="r rc-sub" key={i}><span className="d" style={{ background: "transparent" }} />{x.etapa}<b>{fmt(x.cant)} {x.unidad}</b></div>
          ))}
        </div>
      ))}
    </div>
  );
}

// ── Certificación estimada (solo administradores) ─────────────────────────
// Actual: cantidad ejecutada (con tope en el total contractual) × costo unitario.
// Proyectada: cantidad total de la etapa × costo unitario.
const money = (n) => n.toLocaleString("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });

const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const fmtMes = (ym) => { const [y, m] = String(ym).split("-"); return `${MESES_CORTOS[Number(m) - 1] || m} ${String(y).slice(2)}`; };
const moneyCorto = (n) => {
  const a = Math.abs(n);
  if (a >= 1e9) return `$${(n / 1e9).toLocaleString("es-AR", { maximumFractionDigits: 1 })} MM`;
  if (a >= 1e6) return `$${(n / 1e6).toLocaleString("es-AR", { maximumFractionDigits: 1 })} M`;
  if (a >= 1e3) return `$${(n / 1e3).toLocaleString("es-AR", { maximumFractionDigits: 0 })} k`;
  return `$${Math.round(n)}`;
};

function CertMensual({ datos }) {
  if (!datos?.length) return null;
  return (
    <section className="card col-12">
      <div className="card-head">
        <div className="ch-icon"><Icon name="chart" size={20} /></div>
        <div><h2>Certificación por mes</h2><div className="ch-sub">Monto ejecutado en cada mes (barras) y acumulado (línea)</div></div>
      </div>
      <div className="chart-box" style={{ height: 260 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={datos} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="mes" tickFormatter={fmtMes} tick={AXIS} axisLine={false} tickLine={false} />
            <YAxis yAxisId="m" tickFormatter={moneyCorto} tick={AXIS} axisLine={false} tickLine={false} width={64} />
            <YAxis yAxisId="a" orientation="right" tickFormatter={moneyCorto} tick={AXIS} axisLine={false} tickLine={false} width={64} />
            <Tooltip cursor={{ fill: "rgba(255,255,255,0.04)" }} content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const r = payload[0].payload;
              return (
                <div className="rc-tip">
                  <div className="t">{fmtMes(label)}</div>
                  <div className="r"><span className="d" style={{ background: "#e7b13a" }} />En el mes<b>{money(r.monto)}</b></div>
                  <div className="r"><span className="d" style={{ background: "#74c074" }} />Acumulado<b>{money(r.acumulado)}</b></div>
                </div>
              );
            }} />
            <RBar yAxisId="m" dataKey="monto" name="En el mes" fill="#e7b13a" barSize={28} />
            <Line yAxisId="a" type="monotone" dataKey="acumulado" name="Acumulado" stroke="#74c074" strokeWidth={2.5} dot={{ r: 3, fill: "#74c074" }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

function CertificacionCard({ etapas }) {
  const filas = etapas.map((e) => {
    const ejecutado = e.total > 0 ? Math.min(e.done, e.total) : e.done;
    return { ...e, actual: ejecutado * e.costo, proyectado: e.total * e.costo };
  });
  const actual = filas.reduce((s, f) => s + f.actual, 0);
  const proyectado = filas.reduce((s, f) => s + f.proyectado, 0);
  const saldo = Math.max(proyectado - actual, 0);
  const pct = proyectado > 0 ? Math.round((actual / proyectado) * 1000) / 10 : 0;
  const sinCosto = etapas.filter((e) => !e.costo).length;

  return (
    <section className="card col-12 cert-card">
      <div className="card-head">
        <div className="ch-icon"><Icon name="money" size={20} /></div>
        <div><h2>Certificación estimada</h2><div className="ch-sub">Cantidad ejecutada × costo unitario de cada etapa</div></div>
        <div className="ch-right">
          <span className="pill pill-dim pill-sm"><Icon name="user" size={12} /> Solo administradores</span>
        </div>
      </div>

      <div className="cert-body">
        <div className="cert-kpis">
          <div className="cert-kpi">
            <div className="cert-lbl">Certificación actual</div>
            <div className="cert-val cert-gold"><AnimatedNumber value={actual} format={money} /></div>
            <div className="cert-sub">{pct.toLocaleString("es-AR")}% del proyectado</div>
          </div>
          <div className="cert-kpi">
            <div className="cert-lbl">Proyectado a fin de obra</div>
            <div className="cert-val"><AnimatedNumber value={proyectado} format={money} /></div>
            <div className="cert-sub">Cantidad total × costo unitario</div>
          </div>
          <div className="cert-kpi">
            <div className="cert-lbl">Saldo a certificar</div>
            <div className="cert-val cert-dim"><AnimatedNumber value={saldo} format={money} /></div>
            <div className="cert-sub">Proyectado − actual</div>
          </div>
        </div>

        <div className="cert-bar"><span style={{ width: `${Math.min(pct, 100)}%` }} /></div>

        {sinCosto > 0 && (
          <div className="cert-warn">
            <Icon name="alert" size={13} />
            {sinCosto === etapas.length
              ? "Ninguna etapa tiene costo unitario cargado. Completalo en Configuración del proyecto."
              : `${sinCosto} etapa${sinCosto !== 1 ? "s" : ""} sin costo unitario: no suman a la certificación.`}
          </div>
        )}

        {etapas.length > 0 && (
          <div className="cert-table-wrap">
            <table className="cert-table tbl-cards">
              <thead>
                <tr>
                  <th>Etapa</th>
                  <th className="num">Ejecutado</th>
                  <th className="num">Costo unit.</th>
                  <th className="num">Actual</th>
                  <th className="num">Proyectado</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => (
                  <tr key={f.id}>
                    <td className="td-main">
                      <div className="cert-et">{f.name}</div>
                      {f.tag && <div className="cert-tag">{f.tag}</div>}
                    </td>
                    <td className="num" data-label="Ejecutado">{fmt(f.done)} / {f.total ? fmt(f.total) : "—"} {f.unit}</td>
                    <td className="num" data-label="Costo unit.">{f.costo ? money(f.costo) : "—"}</td>
                    <td className="num cert-gold" data-label="Actual">{money(f.actual)}</td>
                    <td className="num" data-label="Proyectado">{money(f.proyectado)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

export function ControlBoard() {
  const { pid } = useParams();
  const { projects, PALETTE, nombresUsuarios } = useProjects();
  const { isAdmin } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const project = projects.find((p) => p.id === pid);
  const [showCurvas, setShowCurvas] = React.useState(false);
  const [curvasPlan, setCurvasPlan] = React.useState([]);
  const [motivosNPT, setMotivosNPT] = React.useState([]); // [{ nombre, clasificacion }]
  const [savingMotivo, setSavingMotivo] = React.useState(null);
  const [insumos, setInsumos] = React.useState(null); // null = cargando / sin consultar

  // Pestaña y filtros viven en la URL: se pueden compartir y sobreviven al recargar.
  const [params, setParams] = useSearchParams();
  const setParam = React.useCallback((cambios) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      Object.entries(cambios).forEach(([k, v]) => { if (v) next.set(k, v); else next.delete(k); });
      return next;
    }, { replace: true });
  }, [setParams]);
  const tab = params.get("tab") || "resumen";
  const setTab = (t) => setParam({ tab: t === "resumen" ? "" : t });
  const fechaDesde = params.get("desde") || "";
  const fechaHasta = params.get("hasta") || "";
  const etapasParam = params.get("etapas") || "";
  const etapasActivas = React.useMemo(() => new Set(etapasParam ? etapasParam.split("|") : []), [etapasParam]);
  const [filtersOpen, setFiltersOpen] = React.useState(() => !!(fechaDesde || fechaHasta || etapasParam));

  React.useEffect(() => {
    if (!pid) return;
    async function load() {
      try {
        const data = await getCurvasByProyecto(pid);
        await cacheSet(`curvas_${pid}`, data);
        setCurvasPlan(data || []);
      } catch {
        const cached = await cacheGet(`curvas_${pid}`);
        setCurvasPlan(cached || []);
      }
    }
    load();
  }, [pid]);

  React.useEffect(() => {
    getMotivosNPT().then(setMotivosNPT).catch(() => {});
  }, []);

  // Recursos planificados de todas las etapas (solo al abrir la pestaña Recursos)
  const idsEtapas = (project?._raw?.etapas || []).map((e) => e.ID).filter(Boolean).join(",");
  React.useEffect(() => {
    if (tab !== "recursos" || !idsEtapas) return;
    let vivo = true;
    getInsumosByEtapas(idsEtapas.split(","))
      .then((data) => { if (vivo) setInsumos(data); })
      .catch(() => { if (vivo) setInsumos([]); });
    return () => { vivo = false; };
  }, [tab, idsEtapas]);

  const clasificacionMap = React.useMemo(() => {
    const m = {};
    motivosNPT.forEach((r) => { m[r.nombre] = r.clasificacion; });
    return m;
  }, [motivosNPT]);

  const clasificarMotivo = async (nombre, clasificacion) => {
    setSavingMotivo(nombre);
    const anterior = motivosNPT;
    setMotivosNPT((prev) => {
      const existe = prev.some((r) => r.nombre === nombre);
      return existe
        ? prev.map((r) => r.nombre === nombre ? { ...r, clasificacion } : r)
        : [...prev, { nombre, clasificacion }];
    });
    try {
      await setMotivoNPT(nombre, clasificacion);
    } catch (e) {
      console.error(e);
      setMotivosNPT(anterior);
      toast.error(`No se pudo guardar la clasificación de "${nombre}"`);
    } finally {
      setSavingMotivo(null);
    }
  };

  // Filtros activos
  const hasFilters = fechaDesde || fechaHasta || etapasActivas.size > 0;

  // Un solo cálculo (tableroDatos.js) sobre los datos del proyecto, que el
  // contexto mantiene al día; los filtros se aplican acá.
  const raw = project?._raw;
  const d = React.useMemo(() => {
    if (!project) return null;
    if (!raw) return project;
    return calcularTablero(raw.etapas, raw.avances, {
      colorDe: (j) => project.etapas[j]?.color || PALETTE[j % PALETTE.length],
      desde: fechaDesde, hasta: fechaHasta, etapasSel: etapasActivas,
    });
  }, [project, raw, fechaDesde, fechaHasta, etapasActivas, PALETTE]);

  if (!project || !d) return null;

  // Nombres de etapas para el filtro
  const etapaNombres = Array.from(new Set((raw?.etapas || []).map((e) => e.nombre_etapa).filter(Boolean)));
  const activeCount = [fechaDesde || fechaHasta, etapasActivas.size > 0].filter(Boolean).length;
  const filtroFechas = !!(fechaDesde || fechaHasta);
  const periodoTxt = fechaDesde && fechaHasta
    ? (fechaDesde === fechaHasta ? `el ${fmtCorta(fechaDesde)}` : `del ${fmtCorta(fechaDesde)} al ${fmtCorta(fechaHasta)}`)
    : fechaDesde ? `desde el ${fmtCorta(fechaDesde)}` : fechaHasta ? `hasta el ${fmtCorta(fechaHasta)}` : "";

  const toggleEtapa = (nombre) => {
    const next = new Set(etapasActivas);
    if (next.has(nombre)) next.delete(nombre); else next.add(nombre);
    setParam({ etapas: [...next].join("|") });
  };

  const clearFilters = () => setParam({ desde: "", hasta: "", etapas: "" });

  const diasConCargaProyecto = d.diasConCarga || new Set();

  // Datos de gráficos
  const stageData = d.etapas
    .filter((e) => e.total > 0 && (!etapasActivas.size || etapasActivas.has(e.name)))
    .map((e) => {
      const pct = Math.round((e.done / e.total) * 100);
      return { name: e.name.length > 22 ? e.name.slice(0, 20) + "…" : e.name, fullName: e.name, Ejecutado: pct, color: pct > 100 ? "#e2493b" : e.color, reprocesada: pct > 100, pct, periodo: e.donePeriodo, unit: e.unit };
    });

  const totalPct   = d.progress;
  const gaugeData  = [{ name: "avance", value: totalPct, fill: project.color }];
  const resTotal   = d.recursos.distrib.reduce((a, x) => a + x.value, 0);

  const TABS = [
    { id: "resumen",    label: "Resumen",    icon: "gauge"     },
    { id: "avance",     label: "Avance",     icon: "layers"    },
    { id: "produccion", label: "Producción", icon: "chart"     },
    { id: "recursos",   label: "Recursos",   icon: "resources" },
    { id: "npt",        label: "NPT",        icon: "alert"     },
    ...(isAdmin ? [{ id: "certificacion", label: "Certificación", icon: "money" }] : []),
  ];
  const tabActiva = TABS.some((t) => t.id === tab) ? tab : "resumen";

  // ── KPIs del resumen ──
  const hoy = hoyISO();
  const curvaRef = curvasPlan.find((c) => (c.PuntosCurva || []).length > 0) || null;
  const planHoy = curvaRef ? planEnFecha(curvaRef.PuntosCurva, hoy) : null;
  const desvio = planHoy != null ? Math.round((totalPct - planHoy) * 10) / 10 : null;
  const nptHsPeriodo = Math.round(d.npt.reduce((s, n) => s + n.horas, 0) * 10) / 10;
  const kpis = [
    { id: "avance", lbl: "Avance real", val: `${totalPct}%`, sub: `${d.etapasFin}/${d.etapasPlan} etapas completas`, onClick: () => setTab("avance") },
    planHoy != null
      ? { id: "plan", lbl: "Plan a hoy", val: `${Math.round(planHoy * 10) / 10}%`, sub: curvaRef.nombre, onClick: () => setShowCurvas(true) }
      : { id: "plan", lbl: "Plan a hoy", val: "—", sub: "Cargá una curva planificada", onClick: () => setShowCurvas(true) },
    desvio != null && {
      id: "desvio", lbl: "Desvío", val: `${desvio > 0 ? "+" : ""}${desvio.toLocaleString("es-AR")} pp`,
      sub: desvio >= 0 ? "Adelantada respecto al plan" : "Atrasada respecto al plan",
      tone: desvio >= 0 ? "ok" : desvio > -5 ? "warn" : "bad",
    },
    {
      id: "fin", lbl: "Fin estimado",
      val: d.diasRestantes === 0 ? "Completa" : d.fechaFin ? fmtCorta(d.fechaFin) : "—",
      sub: d.diasRestantes ? `~${d.diasRestantes} días corridos` : d.diasRestantes === 0 ? "Obra al 100%" : "Sin avances para proyectar",
      onClick: () => setTab("avance"),
    },
    {
      id: "ultima", lbl: "Última carga",
      val: d.ultimaCarga ? fmtCorta(d.ultimaCarga) : "—",
      sub: d.diasSinCarga == null ? "Sin partes" : d.diasSinCarga === 0 ? "Hoy" : `Hace ${d.diasSinCarga} día${d.diasSinCarga !== 1 ? "s" : ""}`,
      tone: d.diasSinCarga > 3 ? "warn" : undefined,
      onClick: () => navigate(`/proyectos/${encodeURIComponent(pid)}/historial`),
    },
    {
      id: "revisar", lbl: "Sin revisar", val: String(d.sinRevisar ?? 0),
      sub: d.sinRevisar ? "Partes pendientes de revisión" : "Todo revisado",
      tone: d.sinRevisar ? "warn" : "ok",
      onClick: () => navigate(`/proyectos/${encodeURIComponent(pid)}/historial?estado=${encodeURIComponent("SIN REVISAR")}`),
    },
    {
      id: "npt", lbl: hasFilters ? "NPT del filtro" : "NPT", val: `${nptHsPeriodo.toLocaleString("es-AR")} hs`,
      sub: d.npt.length ? `${d.npt.length} motivo${d.npt.length !== 1 ? "s" : ""}` : "Sin registros",
      tone: nptHsPeriodo > 0 ? "warn" : undefined,
      onClick: () => setTab("npt"),
    },
  ].filter(Boolean);

  return (
    <div className="fade-in">

      {/* ── Tabs + botón filtros ── */}
      <div className="board-tabs-row">
        <div className="board-tabs">
          {TABS.map((t) => (
            <button key={t.id} className={clsx("board-tab", tabActiva === t.id && "on")} onClick={() => setTab(t.id)}>
              <Icon name={t.icon} size={15} />{t.label}
            </button>
          ))}
        </div>
        <button
          className={clsx("btn btn-sm", filtersOpen || hasFilters ? "btn-dark" : "btn-cream")}
          onClick={() => setFiltersOpen((v) => !v)}
        >
          <Icon name="filter" size={15} />
          Filtros
          {activeCount > 0 && <span className="hf-badge">{activeCount}</span>}
        </button>
      </div>

      {/* ── Panel de filtros ── */}
      {filtersOpen && (
        <div className="board-filters">
          <div className="bf-row">
            {/* Período */}
            <div className="bf-group">
              <label className="bf-label">Período</label>
              <DateRangePicker size="sm" from={fechaDesde} to={fechaHasta} marks={diasConCargaProyecto}
                onChange={({ from, to }) => setParam({ desde: from, hasta: to })} />
            </div>

            {/* Etapas */}
            {etapaNombres.length > 0 && (
              <div className="bf-group bf-group-etapas">
                <label className="bf-label">Etapas</label>
                <div className="bf-chips">
                  {etapaNombres.map((nombre) => (
                    <button
                      key={nombre}
                      className={clsx("chip", etapasActivas.has(nombre) && "on")}
                      onClick={() => toggleEtapa(nombre)}
                    >
                      {nombre}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {hasFilters && (
              <button className="btn btn-ghost btn-sm bf-clear" onClick={clearFilters}>
                <Icon name="x" size={14} /> Limpiar
              </button>
            )}
          </div>

          {hasFilters && (
            <div className="bf-active-notice">
              <Icon name="filter" size={13} />
              Filtrando {[periodoTxt, etapasActivas.size > 0 && `${etapasActivas.size} etapa${etapasActivas.size !== 1 ? "s" : ""}`].filter(Boolean).join(" · ")}.
              El avance total de obra no cambia con los filtros: se muestra aparte lo del filtro.
            </div>
          )}
        </div>
      )}

      <div className="board-grid">
        {(tabActiva === "resumen" || tabActiva === "avance") && (d.etapasSinTotal > 0 || (d.sumIncidencias > 0 && Math.abs(d.sumIncidencias - 100) > 0.05)) && (
          <div className="board-alerts col-12" role="status">
            {d.etapasSinTotal > 0 && (
              <div className="board-alert">
                <Icon name="alert" size={16} />
                <div>
                  <b>{d.etapasSinTotal === d.etapasPlan ? "Ninguna etapa tiene cantidad total cargada." : `${d.etapasSinTotal} de ${d.etapasPlan} etapas no tienen cantidad total cargada.`}</b>
                  <span> No suman al avance, al pronóstico ni a la certificación hasta que se cargue su cantidad.</span>
                </div>
                {isAdmin && (
                  <button className="btn btn-cream btn-sm" onClick={() => navigate(`/proyectos/${encodeURIComponent(pid)}/config`)}>
                    <Icon name="settings" size={14} /> Completar cantidades
                  </button>
                )}
              </div>
            )}
            {d.sumIncidencias > 0 && Math.abs(d.sumIncidencias - 100) > 0.05 && (
              <div className="board-alert">
                <Icon name="alert" size={16} />
                <div>
                  <b>Las incidencias de las etapas suman {d.sumIncidencias.toLocaleString("es-AR")}%.</b>
                  <span> {d.sumIncidencias > 100 ? "El avance se muestra con tope en 100%." : "La obra no va a poder llegar al 100%."} Revisalas en Configuración del proyecto.</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── Tab: Resumen ── */}
        {tabActiva === "resumen" && <>
        <div className="board-kpis col-12">
          {kpis.map((k) => {
            const Tag = k.onClick ? "button" : "div";
            return (
              <Tag key={k.id} type={k.onClick ? "button" : undefined} className={clsx("board-kpi", k.tone && `bk-${k.tone}`, k.onClick && "bk-link")} onClick={k.onClick}>
                <span className="bk-lbl">{k.lbl}</span>
                <span className="bk-val">{k.val}</span>
                <span className="bk-sub" title={k.sub}>{k.sub}</span>
              </Tag>
            );
          })}
        </div>

        <section className="card col-4">
          <div className="card-head">
            <div className="ch-icon"><Icon name="gauge" size={20} /></div>
            <div><h2>Avance total de obra</h2><div className="ch-sub">Ponderado por incidencia{hasFilters ? " · sin filtros" : ""}</div></div>
          </div>
          <div className="chart-box gauge-wrap" style={{ height: 220 }}>
            <ResponsiveContainer width="100%" height="100%">
              <RadialBarChart innerRadius="74%" outerRadius="100%" data={gaugeData} startAngle={220} endAngle={-40}>
                <PolarAngleAxis type="number" domain={[0, 100]} angleAxisId={0} tick={false} />
                <RadialBar background={{ fill: "rgba(255,255,255,0.07)" }} dataKey="value" cornerRadius={20} angleAxisId={0} />
              </RadialBarChart>
            </ResponsiveContainer>
            <div className="gauge-center">
              <div className="gv"><AnimatedNumber value={totalPct} /><span className="gv-unit">%</span></div>
              <div className="gl">{d.etapasFin}/{d.etapasPlan} etapas</div>
            </div>
          </div>
          <div className="gauge-stats">
            <span><b className="gs-plan">{d.etapasPlan}</b> planificadas</span>
            <span><b className="gs-fin">{d.etapasFin}</b> finalizadas</span>
          </div>
          {hasFilters && (
            <div className="gauge-filtro">
              {filtroFechas && <span><b>+{(d.avancePeriodo ?? 0).toLocaleString("es-AR")}%</b> de obra {periodoTxt}</span>}
              {d.avanceSeleccion != null && <span><b>{d.avanceSeleccion.toLocaleString("es-AR")}%</b> completas las etapas elegidas</span>}
            </div>
          )}
        </section>

        {(() => {
          // Eje de tiempo real: la distancia entre puntos respeta los días transcurridos
          const iso10 = (v) => String(v || "").slice(0, 10);
          const realMap = Object.fromEntries((d.curve || []).filter((p) => isoATs(p.iso) != null).map((p) => [p.iso, p.real]));
          const planDates = new Set();
          curvasPlan.forEach((c) => (c.PuntosCurva || []).forEach((p) => { if (isoATs(iso10(p.fecha)) != null) planDates.add(iso10(p.fecha)); }));
          const allDates = Array.from(new Set([...Object.keys(realMap), ...planDates])).sort();
          const planMaps = curvasPlan.map((c) => Object.fromEntries((c.PuntosCurva || []).map((p) => [iso10(p.fecha), Number(p.avance)])));
          const mergedData = allDates.map((dt) => {
            const row = { t: isoATs(dt), Real: realMap[dt] ?? undefined };
            curvasPlan.forEach((c, i) => { row[c.nombre] = planMaps[i][dt] ?? undefined; });
            return row;
          });
          const hasData = mergedData.length > 0;
          const tHoy = isoATs(hoy);
          // Fila de hoy con el plan interpolado y el avance real actual: así el gráfico
          // muestra exactamente lo mismo que las cards "Plan a hoy" y "Desvío".
          if (hasData) {
            let filaHoy = mergedData.find((r) => r.t === tHoy);
            if (!filaHoy) { filaHoy = { t: tHoy }; mergedData.push(filaHoy); mergedData.sort((a, b) => a.t - b.t); }
            filaHoy._hoy = true;
            curvasPlan.forEach((c) => {
              if (filaHoy[c.nombre] == null && (c.PuntosCurva || []).length) {
                const v = planEnFecha(c.PuntosCurva, hoy);
                if (v != null) filaHoy[c.nombre] = Math.round(v * 100) / 100;
              }
            });
            if (d.curve.length && (!fechaHasta || fechaHasta >= hoy)) filaHoy.Real = totalPct;
          }
          const tMin = hasData ? Math.min(mergedData[0].t, tHoy) : tHoy;
          const tMax = hasData ? Math.max(mergedData.at(-1).t, tHoy) : tHoy;
          return (
            <section className="card col-8">
              <div className="card-head">
                <div className="ch-icon"><Icon name="chart" size={20} /></div>
                <div><h2>Curva de avance</h2><div className="ch-sub">Acumulado real vs. planificado · % de obra{etapasActivas.size ? " · solo etapas elegidas" : ""}</div></div>
                <div className="ch-right">
                  {curvasPlan.map((c, i) => (
                    <span key={c.id} className="pill pill-dim pill-sm">
                      <span className="status-dot" style={{ background: CURVE_COLORS[i % CURVE_COLORS.length] }} /> {c.nombre}
                    </span>
                  ))}
                  {d.curve.length > 0 && (
                    <span className="pill pill-green pill-sm">
                      <span className="status-dot" style={{ background: "var(--green)" }} /> Real
                    </span>
                  )}
                  <button className="btn btn-ghost btn-sm" onClick={() => setShowCurvas(true)}>
                    <Icon name="settings" size={14} /> Planificado
                  </button>
                </div>
              </div>
              <div className="chart-box" style={{ height: 230 }}>
                {!hasData ? (
                  <div className="chart-empty">
                    Sin datos. Cargá avances o agregá una curva planificada.
                    <button className="btn btn-ghost btn-sm" onClick={() => setShowCurvas(true)}>
                      <Icon name="plus" size={14} /> Agregar curva planificada
                    </button>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={mergedData} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}>
                      <defs>
                        <linearGradient id="gReal" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#74c074" stopOpacity={0.45} />
                          <stop offset="100%" stopColor="#74c074" stopOpacity={0.03} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke={GRID} vertical={false} />
                      <XAxis dataKey="t" type="number" scale="time" domain={[tMin, tMax]} tickFormatter={tsAFecha} tick={AXIS} axisLine={false} tickLine={false} minTickGap={24} />
                      <YAxis tick={AXIS} axisLine={false} tickLine={false} unit="%" width={42} domain={[0, 100]} />
                      <Tooltip content={<CurvaTip planRef={curvaRef?.nombre} />} />
                      <ReferenceLine x={tHoy} stroke="rgba(255,255,255,0.35)" strokeDasharray="3 3"
                        label={{
                          value: desvio != null ? `Hoy · ${desvio > 0 ? "+" : ""}${desvio.toLocaleString("es-AR")} pp` : "Hoy",
                          position: "insideTopLeft", fontSize: 11, offset: 6,
                          fill: desvio == null ? "#cfc7b6" : desvio >= 0 ? "#74c074" : desvio > -5 ? "#f2c451" : "#e2493b",
                        }} />
                      {curvasPlan.map((c, i) => (
                        <Area key={c.id} type="monotone" dataKey={c.nombre} stroke={CURVE_COLORS[i % CURVE_COLORS.length]} strokeWidth={2} strokeDasharray="5 4" fill="none" dot={{ r: 3, fill: CURVE_COLORS[i % CURVE_COLORS.length] }} connectNulls />
                      ))}
                      <Area type="monotone" dataKey="Real" name="Real" stroke="#74c074" strokeWidth={2.5} fill="url(#gReal)" dot={{ r: 3, fill: "#74c074" }} connectNulls />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </section>
          );
        })()}

        <ActividadHeatmap diasConCarga={diasConCargaProyecto} avances={raw?.avances} nombres={nombresUsuarios} mostrarObra={false} className="col-12" />
        </>}

        {/* ── Tab: Etapas ── */}
        {tabActiva === "avance" && <>
        <section className="card col-12">
          <div className="card-head">
            <div className="ch-icon"><Icon name="layers" size={20} /></div>
            <div><h2>Avance por etapa</h2><div className="ch-sub">% ejecutado sobre lo planificado{hasFilters ? " · filtrado" : ""}</div></div>
            <div className="ch-right">
              {stageData.some((d) => d.reprocesada) && (
                <span className="pill pill-sm pill-alert">
                  <Icon name="alert" size={12} /> {stageData.filter((d) => d.reprocesada).length} reprocesada{stageData.filter((d) => d.reprocesada).length > 1 ? "s" : ""}
                </span>
              )}
              <span className="pill pill-dim pill-sm">
                <span className="lg-dash" />
                100% planificado
              </span>
            </div>
          </div>
          <div className="chart-box" style={{ height: Math.max(260, stageData.length * 42 + 60) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stageData} layout="vertical" margin={{ top: 4, right: 60, left: 8, bottom: 0 }} barCategoryGap={10}>
                <CartesianGrid stroke={GRID} horizontal={false} />
                <XAxis type="number" domain={[0, (dataMax) => Math.max(dataMax * 1.05, 105)]} unit="%" tick={AXIS} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" tick={{ ...AXIS, fontSize: 11, fill: "#cfc7b6" }} width={150} axisLine={false} tickLine={false} />
                <Tooltip content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const d = payload[0].payload;
                  return (
                    <div className="rc-tip">
                      <div className="t">{d.fullName}</div>
                      <div className="r"><span className="d" style={{ background: d.color }} />Ejecutado<b>{d.pct}%</b></div>
                      {filtroFechas && <div className="r"><span className="d" style={{ background: "transparent" }} />En el período<b>{fmt(d.periodo)} {d.unit}</b></div>}
                      {d.reprocesada && <div className="r" style={{ color: "#e2493b" }}>⚠ Reprocesada (+{d.pct - 100}%)</div>}
                    </div>
                  );
                }} cursor={{ fill: "rgba(255,255,255,0.04)" }} />
                <ReferenceLine x={100} stroke="rgba(255,255,255,0.35)" strokeDasharray="5 3" strokeWidth={1.5}
                  label={{ value: "Meta 100%", position: "insideTopRight", fontSize: 11, fill: "#cfc7b6", offset: 6 }} />
                <RBar dataKey="Ejecutado" radius={[0, 6, 6, 0]} barSize={18} label={{ position: "right", fontSize: 11, fill: "#cfc7b6", formatter: (v) => `${v}%` }}>
                  {stageData.map((d, i) => <Cell key={i} fill={d.color} />)}
                </RBar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="card col-12">
          <div className="card-head">
            <div className="ch-icon"><Icon name="target" size={20} /></div>
            <div>
              <h2>Pronóstico de finalización</h2>
              <div className="ch-sub">
                {d.diasRestantes == null
                  ? "Sin avances suficientes para proyectar"
                  : d.diasRestantes === 0
                    ? "Obra completada"
                    : <>Fin estimado <b className="fc-fecha">{fmtCorta(d.fechaFin)}</b> · ~{d.diasRestantes} días corridos al ritmo de {(d.ritmoDiario ?? 0).toLocaleString("es-AR")}% por día</>}
              </div>
            </div>
          </div>
          <div className="card-pad-b">
            {d.etapas.filter((e) => e.total > 0 && (!etapasActivas.size || etapasActivas.has(e.name))).map((e) => {
              const pct = Math.min(100, Math.round((e.done / e.total) * 100));
              const eta = e.eta || {};
              return (
                <div key={e.id} className="forecast-row">
                  <div className="forecast-name" style={{ color: e.color }} title={e.name}>{e.name.length > 28 ? e.name.slice(0, 26) + "…" : e.name}</div>
                  <div className="forecast-bar-wrap">
                    <div className="forecast-bar-track"><div className="forecast-bar-fill" style={{ width: pct + "%", background: e.color }} /></div>
                    <span className="forecast-pct" style={{ color: e.color }}>{pct}%</span>
                  </div>
                  <div className="forecast-eta">
                    {eta.estado === "completa" ? <span className="fc-ok">✓ Completa</span>
                      : eta.estado === "proyectada" ? <span title={`~${eta.dias} días corridos a su ritmo actual`}>{fmtCorta(eta.fecha)}</span>
                      : <span className="text-muted">Sin avances</span>}
                  </div>
                </div>
              );
            })}
            <p className="fc-nota">Cada etapa se proyecta con su propio ritmo (cantidad ejecutada por día corrido desde su primer avance).</p>
          </div>
        </section>
        </>}

        {/* ── Tab: Recursos ── */}
        {tabActiva === "recursos" && <>
        <section className="card col-7">
          <div className="card-head">
            <div className="ch-icon"><Icon name="clock" size={20} /></div>
            <div><h2>Ranking por horas</h2><div className="ch-sub">Top 10 recursos · horas totales acumuladas{hasFilters ? " · filtrado" : ""}</div></div>
          </div>
          <div className="chart-box" style={{ height: 280 }}>
            {!d.recursos.recursosRanking?.length ? (
              <div className="chart-empty">Sin horas registradas{hasFilters ? " en el filtro" : " aún"}.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d.recursos.recursosRanking} layout="vertical" margin={{ top: 4, right: 50, left: 12, bottom: 0 }} barCategoryGap={10}>
                  <CartesianGrid stroke={GRID} horizontal={false} />
                  <XAxis type="number" tick={AXIS} axisLine={false} tickLine={false} unit=" hs" />
                  <YAxis type="category" dataKey="nombre" tick={{ ...AXIS, fontSize: 11, fill: "#cfc7b6" }} width={130} axisLine={false} tickLine={false} />
                  <Tooltip content={<ChartTip unit="hs" />} cursor={{ fill: "rgba(255,255,255,0.04)" }} />
                  <RBar dataKey="horas" name="Horas" radius={[0, 6, 6, 0]} barSize={16}>
                    {d.recursos.recursosRanking.map((r, i) => <Cell key={i} fill={r.tipo === "vehiculo" ? "#e7b13a" : "#5b9fd4"} />)}
                  </RBar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
          {d.recursos.recursosRanking?.length > 0 && (
            <div className="chart-legend-row">
              <span><span className="lg-sw" style={{ background: "#e7b13a" }} />Vehículos</span>
              <span><span className="lg-sw" style={{ background: "#5b9fd4" }} />Personal</span>
            </div>
          )}
        </section>
        <section className="card col-5">
          <div className="card-head">
            <div className="ch-icon"><Icon name="resources" size={20} /></div>
            <div><h2>Recursos registrados</h2><div className="ch-sub">Personas y equipos distintos que aparecen en los partes{hasFilters ? " · filtrado" : ""}</div></div>
          </div>
          <div className="gauge-split">
            <div className="chart-box gauge-wrap" style={{ height: 220 }}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={d.recursos.distrib} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="92%" paddingAngle={3} stroke="none">
                    {d.recursos.distrib.map((item, i) => <Cell key={i} fill={item.color} />)}
                  </Pie>
                  <Tooltip content={<ChartTip />} />
                </PieChart>
              </ResponsiveContainer>
              <div className="gauge-center">
                <div className="gv" style={{ fontSize: 32 }}><AnimatedNumber value={resTotal} /></div>
                <div className="gl">recursos</div>
              </div>
            </div>
            <div className="legend flex-1">
              {d.recursos.distrib.map((item, i) => (
                <div className="legend-item" key={i}>
                  <span className="sw" style={{ background: item.color }} />
                  <span className="ll">{item.name}</span>
                  <span className="lv">{item.value}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {(() => {
          const nombrePorId = Object.fromEntries((raw?.etapas || []).map((e) => [String(e.ID), e.nombre_etapa]));
          const lista = (insumos || []).filter((i) => !etapasActivas.size || etapasActivas.has(nombrePorId[String(i.ID_Etapa)]));
          const grupos = Object.fromEntries(agruparPorTipo(lista).map((g) => [g.tipo, g]));
          const registrado = {
            personal: { val: d.recursos.personas, txt: `${d.recursos.personas} persona${d.recursos.personas !== 1 ? "s" : ""} · ${fmt(d.recursos.horasPersonal)} hs` },
            maquina: { val: d.recursos.maquinas, txt: `${d.recursos.maquinas} equipo${d.recursos.maquinas !== 1 ? "s" : ""} · ${fmt(d.recursos.horasMaquinas)} hs` },
            material: null,
          };
          return (
            <section className="card col-12">
              <div className="card-head">
                <div className="ch-icon"><Icon name="inbox" size={20} /></div>
                <div><h2>Planificado vs. registrado</h2><div className="ch-sub">Recursos planificados en las etapas y lo que efectivamente aparece en los partes{hasFilters ? " · filtrado" : ""}</div></div>
              </div>
              {insumos == null ? (
                <div className="state-empty">Cargando planificación…</div>
              ) : (
                <div className="pvr-grid">
                  {["personal", "maquina", "material"].map((tipo) => {
                    const cfg = TIPOS_INSUMO[tipo];
                    const g = grupos[tipo];
                    const reg = registrado[tipo];
                    return (
                      <div key={tipo} className="pvr-col">
                        <div className="pvr-head"><Icon name={cfg.icon} size={15} /> {cfg.plural}</div>
                        <div className="pvr-row">
                          <span className="pvr-lbl">Planificado</span>
                          {g ? (
                            <ul className="pvr-items">
                              {g.items.slice(0, 6).map((i) => (
                                <li key={i.id}><span>{i.nombre}</span><b>{i.cantidad ? `${fmt(Number(i.cantidad))} ${i.unidad || ""}` : "—"}</b></li>
                              ))}
                              {g.items.length > 6 && <li className="pvr-mas">y {g.items.length - 6} más</li>}
                            </ul>
                          ) : <span className="pvr-vacio">Sin planificar</span>}
                        </div>
                        <div className="pvr-row">
                          <span className="pvr-lbl">Registrado en partes</span>
                          {reg ? <span className="pvr-reg">{reg.txt}</span> : <span className="pvr-vacio">Los partes no registran materiales</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })()}
        </>}

        {/* ── Tab: Certificación (solo administradores) ── */}
        {tabActiva === "certificacion" && isAdmin && <>
          <CertificacionCard etapas={d.etapas} />
          <CertMensual datos={d.certificacionMensual} />
        </>}

        {/* ── Tab: Producción ── */}
        {tabActiva === "produccion" && <>
        {(() => {
          const faseKeys = Array.from(new Set(d.daily.flatMap((item) => Object.keys(item).filter((k) => k !== "d" && k !== "iso" && k !== "_det"))));
          const faseColor = (key) => { const et = d.etapas.find((e) => e.tag === key || e.name === key); return et?.color || PALETTE[faseKeys.indexOf(key) % PALETTE.length]; };
          return (
            <section className="card col-12">
              <div className="card-head">
                <div className="ch-icon"><Icon name="report" size={20} /></div>
                <div><h2>Aporte diario al avance</h2><div className="ch-sub">% de obra aportado por fase · últimos 10 días con carga{hasFilters ? " · filtrado" : ""}</div></div>
                {faseKeys.length > 0 && (
                  <div className="ch-right gap-14">
                    {faseKeys.map((k) => <span className="legend-item text-caption" key={k}><span className="sw" style={{ background: faseColor(k) }} /><span className="ll">{k}</span></span>)}
                  </div>
                )}
              </div>
              <div className="chart-box" style={{ height: 250 }}>
                {d.daily.length === 0 ? (
                  <div className="chart-empty">Sin partes{hasFilters ? " en el filtro" : " cargados aún"}.</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={d.daily} margin={{ top: 4, right: 12, left: -10, bottom: 0 }} barCategoryGap="28%">
                      <CartesianGrid stroke={GRID} vertical={false} />
                      <XAxis dataKey="d" tick={AXIS} axisLine={false} tickLine={false} />
                      <YAxis tick={AXIS} axisLine={false} tickLine={false} width={42} unit="%" />
                      <Tooltip content={<ProduccionTip faseColor={faseColor} />} cursor={{ fill: "rgba(255,255,255,0.04)" }} />
                      {faseKeys.map((k, i) => <RBar key={k} dataKey={k} stackId="a" fill={faseColor(k)} radius={i === faseKeys.length - 1 ? [5, 5, 0, 0] : undefined} />)}
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </section>
          );
        })()}

        <section className="card col-12">
          <div className="card-head">
            <div className="ch-icon"><Icon name="gauge" size={20} /></div>
            <div>
              <h2>Velocidad de avance</h2>
              <div className="ch-sub">% de obra aportado por día corrido · los días sin carga quedan en cero · promedio {(d.promedioPorCarga ?? 0).toLocaleString("es-AR")}% por día con carga</div>
            </div>
          </div>
          <div className="chart-box" style={{ height: 230 }}>
            {d.velocidadDiaria.length === 0 ? (
              <div className="chart-empty">Sin datos suficientes.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d.velocidadDiaria} margin={{ top: 8, right: 16, left: -14, bottom: 0 }} barCategoryGap="18%">
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="d" tick={AXIS} axisLine={false} tickLine={false} minTickGap={16} />
                  <YAxis tick={AXIS} axisLine={false} tickLine={false} width={38} unit="%" />
                  <Tooltip cursor={{ fill: "rgba(255,255,255,0.04)" }} content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null;
                    const r = payload[0].payload;
                    return (
                      <div className="rc-tip">
                        <div className="t">{label}</div>
                        {r.conCarga
                          ? <div className="r"><span className="d" style={{ background: "#5b9fd4" }} />Aporte<b>{fmt(r.Velocidad)}%</b></div>
                          : <div className="r">Sin carga</div>}
                      </div>
                    );
                  }} />
                  {d.promedioPorCarga > 0 && (
                    <ReferenceLine y={d.promedioPorCarga} stroke="rgba(231,177,58,0.5)" strokeDasharray="4 3"
                      label={{ value: `Prom. ${d.promedioPorCarga}%`, position: "insideTopRight", fontSize: 11, fill: "#e7b13a" }} />
                  )}
                  <RBar dataKey="Velocidad" fill="#5b9fd4" radius={[3, 3, 0, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>
        </>}

        {/* ── Tab: NPT ── */}
        {tabActiva === "npt" && (() => {
          const totalHs = d.npt.reduce((s, n) => s + n.horas, 0);
          const peor = d.npt[0];
          const nptClasificado = d.npt.map((n) => ({ ...n, clasificacion: clasificacionMap[n.motivo] || "sin_clasificar" }));
          const totalPorClase = { gestionable: 0, no_gestionable: 0, sin_clasificar: 0 };
          nptClasificado.forEach((n) => { totalPorClase[n.clasificacion] += n.horas; });
          const pctGestionable = totalHs > 0 ? Math.round((totalPorClase.gestionable / totalHs) * 100) : 0;
          const pieData = ["gestionable", "no_gestionable", "sin_clasificar"]
            .map((k) => ({ key: k, horas: totalPorClase[k] }))
            .filter((p) => p.horas > 0);

          return (
            <>
              <div className="npt-kpis col-12">
                <div className="npt-kpi"><div className="npt-kpi-val"><AnimatedNumber value={totalHs} /></div><div className="npt-kpi-lbl"><Icon name="clock" size={13} /> Total horas NPT</div></div>
                <div className="npt-kpi"><div className="npt-kpi-val"><AnimatedNumber value={d.npt.length} /></div><div className="npt-kpi-lbl"><Icon name="alert" size={13} /> Factores distintos</div></div>
                <div className="npt-kpi"><div className="npt-kpi-val" style={{ fontSize: peor?.motivo?.length > 14 ? 18 : 24 }}>{peor ? peor.motivo : "—"}</div><div className="npt-kpi-lbl"><Icon name="target" size={13} /> Factor más impactante · {peor ? peor.horas + " hs" : ""}</div></div>
                <div className="npt-kpi"><div className="npt-kpi-val" style={{ color: totalHs > 0 ? "#e2493b" : "var(--ink)" }}>{d.diasConCargaPeriodo > 0 ? (Math.round((totalHs / d.diasConCargaPeriodo) * 10) / 10).toLocaleString("es-AR") : 0}</div><div className="npt-kpi-lbl"><Icon name="gauge" size={13} /> hs NPT por día con carga</div></div>
              </div>

              <section className="card col-12">
                <div className="card-head">
                  <div className="ch-icon ch-icon-alert"><Icon name="alert" size={20} /></div>
                  <div><h2>Análisis de NPT</h2><div className="ch-sub">Tiempo no productivo · {totalHs} hs totales{hasFilters ? " · filtrado" : ""}</div></div>
                </div>
                {d.nptSinHoras > 0 && (
                  <div className="npt-sin-horas">
                    <Icon name="alert" size={13} />
                    {d.nptSinHoras} registro{d.nptSinHoras !== 1 ? "s" : ""} de NPT sin horas cargadas: se cuentan como ocurrencia pero no suman horas.
                  </div>
                )}
                <div className="chart-box" style={{ height: 220 }}>
                  {nptClasificado.length === 0 ? (
                    <div className="chart-empty">Sin registros de NPT{hasFilters ? " en el filtro" : ""}.</div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={nptClasificado} layout="vertical" margin={{ top: 4, right: 40, left: 12, bottom: 0 }} barCategoryGap={12}>
                        <CartesianGrid stroke={GRID} horizontal={false} />
                        <XAxis type="number" tick={AXIS} axisLine={false} tickLine={false} unit=" hs" />
                        <YAxis type="category" dataKey="motivo" tick={{ ...AXIS, fontSize: 11, fill: "#cfc7b6" }} width={160} axisLine={false} tickLine={false} />
                        <Tooltip content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const row = payload[0].payload;
                          return (<div className="rc-tip"><div className="t">{row.motivo}</div><div className="r"><span className="d" style={{ background: NPT_COLORS[row.clasificacion] }} />{NPT_LABELS[row.clasificacion]}<b>{row.horas} hs</b></div><div className="r"><span className="d" style={{ background: "transparent" }} />Ocurrencias<b>{row.ocurrencias}</b></div></div>);
                        }} cursor={{ fill: "rgba(255,255,255,0.04)" }} />
                        <RBar dataKey="horas" name="Horas NPT" radius={[0, 0, 0, 0]} barSize={18} label={{ position: "right", fontSize: 11, fill: "#cfc7b6", formatter: (v) => `${v} hs` }}>
                          {nptClasificado.map((row, i) => <Cell key={i} fill={NPT_COLORS[row.clasificacion]} />)}
                        </RBar>
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </section>

              <section className="card col-12">
                <div className="card-head">
                  <div className="ch-icon ch-icon-gold"><Icon name="target" size={20} /></div>
                  <div><h2>Gestionables vs No gestionables</h2><div className="ch-sub">Qué parte del NPT era evitable con mejor planificación o control</div></div>
                </div>

                {nptClasificado.length === 0 ? (
                  <div className="state-empty">Sin registros de NPT{hasFilters ? " en el filtro" : ""}.</div>
                ) : (
                  <div className="npt-clasif-grid">
                    <div className="chart-box gauge-wrap" style={{ height: 190 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={pieData} dataKey="horas" nameKey="key" innerRadius={58} outerRadius={82} paddingAngle={pieData.length > 1 ? 3 : 0} startAngle={90} endAngle={-270}>
                            {pieData.map((p) => <Cell key={p.key} fill={NPT_COLORS[p.key]} />)}
                          </Pie>
                          <Tooltip content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const p = payload[0].payload;
                            return (<div className="rc-tip"><div className="t">{NPT_LABELS[p.key]}</div><div className="r"><span className="d" style={{ background: NPT_COLORS[p.key] }} />Horas<b>{p.horas} hs</b></div></div>);
                          }} />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="gauge-center">
                        <div className="gv" style={{ fontSize: 32, color: "var(--gold-2)" }}><AnimatedNumber value={pctGestionable} />%</div>
                        <div className="gl">Gestionable</div>
                      </div>
                    </div>

                    <div className="npt-clasif-list">
                      <div className="npt-clasif-legend">
                        <span><i style={{ background: NPT_COLORS.gestionable }} /> Gestionable · {totalPorClase.gestionable} hs</span>
                        <span><i style={{ background: NPT_COLORS.no_gestionable }} /> No gestionable · {totalPorClase.no_gestionable} hs</span>
                        {totalPorClase.sin_clasificar > 0 && (
                          <span><i style={{ background: NPT_COLORS.sin_clasificar }} /> Sin clasificar · {totalPorClase.sin_clasificar} hs</span>
                        )}
                      </div>

                      {nptClasificado.map((n) => (
                        <div key={n.motivo} className="npt-clasif-row">
                          <div className="ncr-info">
                            <span className="ncr-motivo">{n.motivo}</span>
                            <span className="ncr-meta">{n.horas} hs · {n.ocurrencias} ocurrencia{n.ocurrencias !== 1 ? "s" : ""}</span>
                          </div>
                          {isAdmin ? (
                            <div className="npt-clasif-seg">
                              <button
                                className={clsx("ncs-btn", n.clasificacion === "gestionable" && "on-gestionable")}
                                disabled={savingMotivo === n.motivo}
                                onClick={() => clasificarMotivo(n.motivo, "gestionable")}
                              >Gestionable</button>
                              <button
                                className={clsx("ncs-btn", n.clasificacion === "no_gestionable" && "on-no-gestionable")}
                                disabled={savingMotivo === n.motivo}
                                onClick={() => clasificarMotivo(n.motivo, "no_gestionable")}
                              >No gestionable</button>
                            </div>
                          ) : (
                            <span className="pill" style={{ background: NPT_COLORS[n.clasificacion] + "26", color: NPT_COLORS[n.clasificacion], borderColor: NPT_COLORS[n.clasificacion] + "66" }}>
                              {NPT_LABELS[n.clasificacion]}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            </>
          );
        })()}
      </div>

      {showCurvas && (
        <CurvasPlanDrawer project={project} realCurve={project.curve} onClose={() => setShowCurvas(false)} onUpdate={(updated) => setCurvasPlan(updated)} />
      )}
    </div>
  );
}
