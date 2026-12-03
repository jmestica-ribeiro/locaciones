/* Tipos de recurso que se planifican por etapa (tabla InsumosPlanificados,
   columna `tipo`). Los registros viejos sin tipo se tratan como material. */
export const TIPOS_INSUMO = {
  material: {
    label: "Material", plural: "Materiales", icon: "box",
    nombreLabel: "Material / insumo",
    placeholder: "ej: Hormigón H30, Asfalto, Caños Ø300…",
    unidades: ["m³", "m²", "ml", "tn", "kg", "lt", "u", "gl", "m", "bolsa", "rollo", "juego"],
    cantidadLabel: "Cantidad planificada",
    obsPlaceholder: "Especificaciones, proveedor sugerido…",
  },
  personal: {
    label: "Personal", plural: "Personal", icon: "users",
    nombreLabel: "Puesto / rol",
    placeholder: "ej: Oficial, Ayudante, Operador, Capataz…",
    unidades: ["persona", "jornal", "hs", "día", "semana", "mes"],
    cantidadLabel: "Cantidad (personas u horas)",
    obsPlaceholder: "Turno, especialidad, contratista…",
  },
  maquina: {
    label: "Máquina", plural: "Máquinas y equipos", icon: "truck",
    nombreLabel: "Equipo / máquina",
    placeholder: "ej: Retroexcavadora, Motoniveladora, Camión volcador…",
    unidades: ["u", "hs", "día", "semana", "mes"],
    cantidadLabel: "Cantidad (equipos u horas)",
    obsPlaceholder: "Modelo, propio o alquilado, proveedor…",
  },
};

export const TIPO_KEYS = Object.keys(TIPOS_INSUMO);

export const tipoDe = (ins) => (TIPOS_INSUMO[ins?.tipo] ? ins.tipo : "material");

export const insumoVacio = (tipo = "material") => ({
  tipo, nombre: "", unidad: "", cantidad: "", costo_unitario: "", observaciones: "",
});

/** Agrupa los insumos por tipo, en orden fijo, con subtotal de costo. */
export function agruparPorTipo(insumos) {
  return TIPO_KEYS.map((tipo) => {
    const items = insumos.filter((i) => tipoDe(i) === tipo);
    const subtotal = items.reduce((s, i) => (i.cantidad && i.costo_unitario ? s + i.cantidad * i.costo_unitario : s), 0);
    return { tipo, cfg: TIPOS_INSUMO[tipo], items, subtotal };
  }).filter((g) => g.items.length > 0);
}
