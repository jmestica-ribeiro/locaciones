/* Qué personal y qué equipos se ofrecen como recurso al cargar un parte de una locación.
   Se ve lo que tiene el centro de costo general de locaciones (MS YPF VMLOC) o el
   mismo centro de costo (CECO) que la locación. La comparación ignora mayúsculas,
   espacios de más y prefijos/sufijos (ej. "1234 - MS YPF VMLOC"). */
export const CECO_LOCACIONES = "MS YPF VMLOC";

const norm = (s) => String(s || "").toUpperCase().replace(/\s+/g, " ").trim();
const coincide = (cc, objetivo) => !!objetivo && (cc === objetivo || cc.includes(objetivo));

function deLocacion(lista = [], cecoLocacion = "") {
  const objetivos = [norm(CECO_LOCACIONES), norm(cecoLocacion)].filter(Boolean);
  return lista.filter((p) => {
    const cc = norm(p.centro_costo);
    return cc && objetivos.some((o) => coincide(cc, o));
  });
}

export const personalDeLocacion = deLocacion;
// Equipos: centro de costo de su asignación vigente (sync-maestros, dw_equipos_por_cc)
export const vehiculosDeLocacion = deLocacion;
