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

const sinTildes = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function RecursoPicker({ tipo, pool, seleccionados, onToggle, soloAgregar = false }) {
  const [q, setQ] = useState("");

  const items = useMemo(() => pool
    .map((r) => ({ r, ...datos(tipo, r) }))
    .map((x) => ({ ...x, texto: sinTildes(x.buscar.join(" ")) }))
    .sort((a, b) => a.titulo.localeCompare(b.titulo, "es")), [pool, tipo]);

  const terminos = sinTildes(q).split(/\s+/).filter(Boolean);
  const visibles = terminos.length ? items.filter((x) => terminos.every((t) => x.texto.includes(t))) : items;
  const nSel = pool.filter((r) => seleccionados.has(r.id)).length;

  if (!pool.length) {
    return (
      <div className="rec-pool-empty">
        Todavía no hay {tipo === "vehiculo" ? "vehículos" : "personal"} dados de alta en el sistema.
      </div>
    );
  }

  return (
    <div className="rp">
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
          {terminos.length ? `${visibles.length} de ${pool.length}` : `${pool.length} ${tipo === "vehiculo" ? "vehículos" : "personas"}`}
          {nSel > 0 && <b> · {nSel} elegido{nSel !== 1 ? "s" : ""}</b>}
        </span>
      </div>

      {visibles.length === 0 ? (
        <div className="rec-pool-empty">Sin resultados para “{q}”.</div>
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
