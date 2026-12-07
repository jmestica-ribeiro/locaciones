// Piezas comunes de los correos (partes, NPT y obiras).

export const GOLD = "#e7b13a";
export const DARK = "#1a1a2e";

export function esc(v: unknown) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

export function formatFecha(fecha) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(fecha || "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (fecha || "-");
}

export const num = (n) => Number(n || 0).toLocaleString("es-AR", { maximumFractionDigits: 2 });

// ── Estructura común de los correos ─────────────────────────────────────────
export function layout({ tag, nombre, heading, body, link }) {
  return `
  <div style="background:#f4f2ea;padding:32px 16px;font-family:Segoe UI, Arial, sans-serif;">
    <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e8e6de;">
      <div style="background:${DARK};padding:22px 26px;">
        <table style="width:100%;border-collapse:collapse;"><tr>
          <td style="padding:0;"><span style="font-size:17px;font-weight:800;color:${GOLD};letter-spacing:.02em;">RIBEIRO</span>
            <span style="font-size:13px;font-weight:600;color:#cfcfd8;margin-left:8px;">LOCACIONES</span></td>
          <td style="padding:0;text-align:right;font-size:11px;color:#8a8a97;">${esc(tag)}</td>
        </tr></table>
      </div>
      <div style="padding:28px 26px 8px;">
        <p style="margin:0 0 6px;font-size:13px;color:#6b6b6b;">Hola, <b>${esc(nombre)}</b></p>
        <h1 style="margin:0 0 20px;font-size:19px;line-height:1.35;color:${DARK};">${esc(heading)}</h1>
        ${body}
        <div style="margin:26px 0 8px;">
          <a href="${link}"
             style="display:inline-block;background:${GOLD};color:${DARK};font-weight:700;font-size:13.5px;text-decoration:none;padding:12px 22px;border-radius:8px;">
            Ver en Locaciones →
          </a>
        </div>
      </div>
      <div style="padding:16px 26px 22px;border-top:1px solid #eeece4;">
        <p style="margin:0;font-size:11.5px;color:#9a9a9a;line-height:1.5;">
          Este email fue generado automáticamente por RIBEIRO - LOCACIONES.<br/>
          Si creés que fue un error, contactá al área correspondiente.
        </p>
      </div>
    </div>
  </div>`;
}

export function infoCards(cols) {
  const tds = cols.map((c, i) => `
      <td style="padding:14px 18px;${i > 0 ? "border-left:1px solid #e8e6de;" : ""}">
        <div style="font-size:11px;font-weight:700;letter-spacing:.04em;color:#8a8a8a;text-transform:uppercase;">${esc(c.label)}</div>
        <div style="font-size:14px;font-weight:700;color:${DARK};margin-top:3px;">${esc(c.value)}</div>
      </td>`).join("");
  return `<table style="width:100%;border-collapse:collapse;background:#faf9f4;border:1px solid #e8e6de;border-radius:10px;overflow:hidden;"><tr>${tds}</tr></table>`;
}

export const sectionTitle = (t) =>
  `<div style="margin:26px 0 10px;font-size:12px;font-weight:800;letter-spacing:.06em;color:#8a8a8a;text-transform:uppercase;">${esc(t)}</div>`;
