import { Icon, clsx } from '../components.jsx';

/* Recursos elegidos en un avance, con la carga de horas.
   items: [{ key, tipo: "vehiculo"|"personal", nombre, meta, horas }]
   - Botones rápidos de horas por recurso y un campo para cualquier otro valor.
   - "Completar los que faltan" / "Aplicar a todos" carga las mismas horas de una vez.
   - Los recursos sin horas quedan marcados. */

const HORAS_RAPIDAS = [4, 8, 9, 12];

const vacio = (h) => h === "" || h == null;

export function RecursosElegidos({ items, onHoras, onQuitar }) {
  if (!items.length) return null;

  const faltan = items.filter((it) => vacio(it.horas));
  const aplicar = (h) => (faltan.length ? faltan : items).forEach((it) => onHoras(it.key, String(h)));

  return (
    <div className="re">
      <div className="re-head">
        <span className="re-tit">
          Recursos elegidos <b>{items.length}</b>
          {faltan.length > 0 && <span className="re-faltan">{faltan.length} sin horas</span>}
        </span>
        {items.length > 1 && (
          <div className="re-todos">
            <span>{faltan.length ? "Completar los que faltan:" : "Aplicar a todos:"}</span>
            {HORAS_RAPIDAS.map((h) => (
              <button key={h} type="button" className="re-chip" onClick={() => aplicar(h)}>{h} hs</button>
            ))}
          </div>
        )}
      </div>

      <div className="re-list">
        {items.map((it) => {
          const falta = vacio(it.horas);
          return (
            <div key={it.key} className={clsx("re-row", it.tipo === "vehiculo" ? "veh" : "per", falta && "falta")}>
              <span className="re-ico"><Icon name={it.tipo === "vehiculo" ? "truck" : "user"} size={15} /></span>
              <div className="re-info">
                <span className="re-nombre">{it.nombre}</span>
                {it.meta && <span className="re-meta">{it.meta}</span>}
                {falta && <span className="re-aviso">Falta cargar horas</span>}
              </div>

              <div className="re-horas">
                <div className="re-rapidas" role="group" aria-label={`Horas de ${it.nombre}`}>
                  {HORAS_RAPIDAS.map((h) => (
                    <button key={h} type="button"
                      className={clsx("re-chip", Number(it.horas) === h && !falta && "on")}
                      onClick={() => onHoras(it.key, String(h))}>{h}</button>
                  ))}
                </div>
                <label className="re-input">
                  <input
                    inputMode="decimal"
                    placeholder="—"
                    value={it.horas ?? ""}
                    aria-label={`Horas de ${it.nombre}`}
                    onChange={(e) => onHoras(it.key, e.target.value.replace(",", ".").replace(/[^\d.]/g, ""))}
                    onFocus={(e) => e.target.select()}
                  />
                  <span>hs</span>
                </label>
              </div>

              <button type="button" className="re-quitar" onClick={() => onQuitar(it.key)} aria-label={`Quitar ${it.nombre}`} title="Quitar">
                <Icon name="x" size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
