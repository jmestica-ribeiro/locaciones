import { useMemo, useState } from 'react';
import { Icon, clsx } from '../components.jsx';

/* Lista para elegir personal o vehículos de un parte: ordenada, con buscador
   (nombre, puesto, legajo, interno, dominio, familia) y casilla por fila.
   Montala con key={tipo} para que el buscador se limpie al cambiar de pestaña.
   soloAgregar: los ya elegidos quedan marcados pero no se pueden destildar acá. */

// "ABELDAÑO FUENTES, FRANCO ALEXIS" → "Abeldaño Fuentes, Franco Alexis" (solo para mostrar)
const capitalizar = (s) => String(s || "").toLowerCase().replace(/(^|[\s,.'-])(\p{L})/gu, (_, sep, l) => sep + l.toUpperCase());

const datos = (tipo, r) => tipo === "vehiculo"
  ? {
    titulo: [r.interno, r.dominio].filter(Boolean).join(" · ") || "Sin identificar",
    meta: [r.familia, r.subfamilia].filter(Boolean).join(" / "),
    buscar: [r.interno, r.dominio, r.familia, r.subfamilia],
  }
  : {
    titulo: capitalizar([r.apellido, r.nombre].filter(Boolean).join(", ")),
    meta: [r.puesto && capitalizar(r.puesto), r.legajo && `Leg. ${r.legajo}`].filter(Boolean).join(" · "),
    buscar: [r.apellido, r.nombre, r.puesto, r.legajo],
  };

const sinTildes = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function RecursoPicker({ tipo, pool, seleccionados, onToggle, soloAgregar = false, vacio }) {
  const [q, setQ] = useState("");
  const [familia, setFamilia] = useState("");
  const [subfamilia, setSubfamilia] = useState("");
  const esVeh = tipo === "vehiculo";

  const items = useMemo(() => pool
    .map((r) => ({ r, ...datos(tipo, r) }))
    .map((x) => ({ ...x, texto: sinTildes(x.buscar.join(" ")) }))
    .sort((a, b) => a.titulo.localeCompare(b.titulo, "es")), [pool, tipo]);

  // Filtros de familia / subfamilia (solo equipos). Cada opción muestra cuántos equipos tiene;
  // las subfamilias dependen de la familia elegida.
  const SIN = "(Sin dato)";
  const fam = (r) => r.familia || SIN;
  const sub = (r) => r.subfamilia || SIN;
  const opciones = (lista, campo) => {
    const n = new Map();
    for (const r of lista) n.set(campo(r), (n.get(campo(r)) || 0) + 1);
    return [...n.entries()].sort((a, b) => (a[0] === SIN) - (b[0] === SIN) || a[0].localeCompare(b[0], "es"))
      .map(([v, c]) => ({ value: v, n: c }));
  };
  const optsFamilia = esVeh ? opciones(pool, fam) : [];
  const optsSubfamilia = esVeh ? opciones(familia ? pool.filter((r) => fam(r) === familia) : pool, sub) : [];

  const terminos = sinTildes(q).split(/\s+/).filter(Boolean);
  const filtrados = items.filter(({ r }) =>
    (!familia || fam(r) === familia) && (!subfamilia || sub(r) === subfamilia));
  const visibles = terminos.length ? filtrados.filter((x) => terminos.every((t) => x.texto.includes(t))) : filtrados;
  const hayFiltro = terminos.length > 0 || !!familia || !!subfamilia;
  const limpiar = () => { setQ(""); setFamilia(""); setSubfamilia(""); };
  const nSel = pool.filter((r) => seleccionados.has(r.id)).length;

  if (!pool.length) {
    return (
      <div className="rec-pool-empty">
        {vacio || `Todavía no hay ${tipo === "vehiculo" ? "vehículos" : "personal"} dados de alta en el sistema.`}
      </div>
    );
  }

  const chip = (activo, onClick, texto, n, key) => (
    <button key={key} type="button" className={clsx("rp-fchip", activo && "on")} aria-pressed={activo} onClick={onClick}>
      {texto}{n != null && <span className="rp-fn">{n}</span>}
    </button>
  );

  return (
    <div className="rp">
      {esVeh && optsFamilia.length > 1 && (
        <div className="rp-filtros">
          <div className="rp-frow">
            <span className="rp-flbl"><Icon name="filter" size={13} /> Familia</span>
            <div className="rp-fchips">
              {chip(!familia, () => { setFamilia(""); setSubfamilia(""); }, "Todas", pool.length, "_todas")}
              {optsFamilia.map((o) => chip(familia === o.value,
                () => { setFamilia(familia === o.value ? "" : o.value); setSubfamilia(""); }, o.value, o.n, o.value))}
            </div>
          </div>
          {familia && optsSubfamilia.length > 1 && (
            <div className="rp-frow rp-frow-sub">
              <span className="rp-flbl">Subfamilia</span>
              <div className="rp-fchips">
                {chip(!subfamilia, () => setSubfamilia(""), "Todas", null, "_todas")}
                {optsSubfamilia.map((o) => chip(subfamilia === o.value,
                  () => setSubfamilia(subfamilia === o.value ? "" : o.value), o.value, o.n, o.value))}
              </div>
            </div>
          )}
        </div>
      )}
      <div className="rp-head">
        <div className="rec-search-wrap rp-search">
          <Icon name="search" size={13} />
          <input
            className="rec-chip-search"
            placeholder={tipo === "vehiculo" ? "Buscar por interno, dominio o familia…" : "Buscar por apellido, nombre, puesto o legajo…"}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {q && (
            <button type="button" className="rp-clear" onClick={() => setQ("")} aria-label="Limpiar búsqueda">
              <Icon name="x" size={13} />
            </button>
          )}
        </div>
        <span className="rp-count">
          {hayFiltro ? `${visibles.length} de ${pool.length}` : `${pool.length} ${esVeh ? "equipos" : "personas"}`}
          {nSel > 0 && <b> · {nSel} elegido{nSel !== 1 ? "s" : ""}</b>}
        </span>
      </div>

      {visibles.length === 0 ? (
        <div className="rec-pool-empty">
          Ningún {esVeh ? "equipo" : "resultado"} coincide con {q ? `“${q}”` : "los filtros"}.{" "}
          <button type="button" className="link-btn" onClick={limpiar}>Limpiar</button>
        </div>
      ) : (
        <div className="rp-list" role="group" aria-label={tipo === "vehiculo" ? "Vehículos" : "Personal"}>
          {visibles.map(({ r, titulo, meta }) => {
            const on = seleccionados.has(r.id);
            return (
              <button
                key={r.id}
                type="button"
                role="checkbox"
                aria-checked={on}
                className={clsx("rp-item", on && "on")}
                disabled={soloAgregar && on}
                onClick={() => onToggle(r)}
              >
                <span className="rp-check">{on && <Icon name="check" size={12} />}</span>
                <span className="rp-txt">
                  <span className="rp-tit">{titulo}</span>
                  {meta && <span className="rp-meta">{meta}</span>}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
