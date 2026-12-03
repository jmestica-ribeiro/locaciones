/* Utilidades de fechas ISO "AAAA-MM-DD" en hora local (calendario y vistas). */

export const DIAS = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];
export const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

export const pad = (n) => String(n).padStart(2, "0");
export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromISO = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
};
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const addMonths = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);
export const startOfMonth = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
export const fmtCorta = (iso) => {
  const d = fromISO(iso);
  return d ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)}` : "";
};
export const fmtLarga = (iso) => {
  const d = fromISO(iso);
  return d ? d.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "";
};
export const nombreMes = (d) => `${MESES[d.getMonth()]} ${d.getFullYear()}`;

/** Celdas de la grilla de un mes (semanas de lunes a domingo, 6 filas). */
export function diasDelMes(month) {
  const first = startOfMonth(month);
  const offset = (first.getDay() + 6) % 7; // lunes = 0
  const start = addDays(first, -offset);
  return Array.from({ length: 42 }, (_, i) => {
    const d = addDays(start, i);
    return { date: d, iso: toISO(d), inMonth: d.getMonth() === month.getMonth() };
  });
}

export const todayISO = () => toISO(new Date());

export function rangoLabel(from, to) {
  if (!from && !to) return "";
  if (from && to && from === to) return fmtCorta(from);
  if (from && to) return `${fmtCorta(from)} – ${fmtCorta(to)}`;
  return from ? `Desde ${fmtCorta(from)}` : `Hasta ${fmtCorta(to)}`;
}
