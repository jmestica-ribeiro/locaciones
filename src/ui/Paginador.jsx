import { Icon, clsx } from '../components.jsx';

/* Paginador de tablas: "1–25 de 715", páginas cercanas y anterior/siguiente.
   `pagina` empieza en 1. Si hay una sola página no muestra nada. */
export function Paginador({ pagina, total, porPagina, onChange, className }) {
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  if (paginas <= 1) return null;
  const desde = (pagina - 1) * porPagina + 1;
  const hasta = Math.min(pagina * porPagina, total);

  // Primera, última y dos a cada lado de la actual; huecos con "…"
  const nums = [];
  for (let n = 1; n <= paginas; n++) {
    if (n === 1 || n === paginas || Math.abs(n - pagina) <= 2) nums.push(n);
    else if (nums.at(-1) !== "…") nums.push("…");
  }

  return (
    <nav className={clsx("pager", className)} aria-label="Paginación">
      <span className="pager-info">{desde.toLocaleString("es-AR")}–{hasta.toLocaleString("es-AR")} de {total.toLocaleString("es-AR")}</span>
      <div className="pager-btns">
        <button type="button" className="pager-btn" disabled={pagina <= 1} onClick={() => onChange(pagina - 1)} aria-label="Página anterior">
          <Icon name="chevL" size={15} />
        </button>
        {nums.map((n, i) => n === "…"
          ? <span key={`g${i}`} className="pager-gap">…</span>
          : (
            <button key={n} type="button" className={clsx("pager-btn", n === pagina && "on")}
              aria-current={n === pagina ? "page" : undefined} onClick={() => onChange(n)}>
              {n}
            </button>
          ))}
        <button type="button" className="pager-btn" disabled={pagina >= paginas} onClick={() => onChange(pagina + 1)} aria-label="Página siguiente">
          <Icon name="chevR" size={15} />
        </button>
      </div>
    </nav>
  );
}
