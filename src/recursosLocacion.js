/* Qué personal se ofrece como recurso al cargar un parte de una locación.
   Se ve quien tiene el centro de costo general de locaciones (MS YPF VMLOC) o el
   mismo centro de costo (CECO) que la locación. La comparación ignora mayúsculas,
   espacios de más y prefijos/sufijos (ej. "1234 - MS YPF VMLOC"). */
export const CECO_LOCACIONES = "MS YPF VMLOC";

const norm = (s) => String(s || "").toUpperCase().replace(/\s+/g, " ").trim();
const coincide = (cc, objetivo) => !!objetivo && (cc === objetivo || cc.includes(objetivo));

export function personalDeLocacion(personal = [], cecoLocacion = "") {
  const objetivos = [norm(CECO_LOCACIONES), norm(cecoLocacion)].filter(Boolean);
  return personal.filter((p) => {
    const cc = norm(p.centro_costo);
    return cc && objetivos.some((o) => coincide(cc, o));
  });
}
