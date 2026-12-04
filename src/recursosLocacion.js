/* Qué personal y qué equipos se ofrecen como recurso al cargar un parte de una locación.
   - Personal: el que tiene el centro de costo general de locaciones (MS YPF VMLOC) o el
     mismo centro de costo (CECO) que la locación.
   - Equipos: solo los que tienen el mismo CECO que la locación (asignación vigente,
     sincronizada desde dw_equipos_por_cc). Sin CECO en la locación no se ofrece ninguno.
   La comparación ignora mayúsculas, espacios de más y prefijos/sufijos (ej. "1234 - MS YPF VMLOC"). */
export const CECO_LOCACIONES = "MS YPF VMLOC";

const norm = (s) => String(s || "").toUpperCase().replace(/\s+/g, " ").trim();
const coincide = (cc, objetivo) => !!objetivo && (cc === objetivo || cc.includes(objetivo));

function conCeco(lista, objetivos) {
  const objs = objetivos.map(norm).filter(Boolean);
  if (!objs.length) return [];
  return (lista || []).filter((p) => {
    const cc = norm(p.centro_costo);
    return cc && objs.some((o) => coincide(cc, o));
  });
}

export const personalDeLocacion = (personal = [], cecoLocacion = "") =>
  conCeco(personal, [CECO_LOCACIONES, cecoLocacion]);

// Familias que no se asignan como recurso en un parte (no son equipos que trabajen solos)
export const FAMILIAS_EXCLUIDAS = ["Genérico", "Implementos de Camiones", "Implementos de Tractor", "Estáticos"];
const sinTildes = (v) => norm(v).normalize("NFD").replace(/\p{M}/gu, "");
const excluidas = new Set(FAMILIAS_EXCLUIDAS.map(sinTildes));

export const vehiculosDeLocacion = (vehiculos = [], cecoLocacion = "") =>
  conCeco(vehiculos, [cecoLocacion]).filter((v) => !excluidas.has(sinTildes(v.familia)));
