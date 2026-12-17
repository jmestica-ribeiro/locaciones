/* Cargas de partes por día, para el tooltip de "Actividad de carga".
 *
 * Una fila de "Avance" es una etapa (o un NPT) de un parte; las filas de un mismo
 * parte comparten ID_Parte. Acá se juntan por parte y se agrupan por el día del
 * parte (fecha_avance), que es el mismo día que pinta el heatmap. */

/** Día del parte: fecha_avance o, si falta, el día en que se cargó. */
export const diaDelAvance = (a) => a.fecha_avance || a.created_at?.slice(0, 10) || null;

/**
 * @param avances filas de "Avance" (de uno o varios proyectos)
 * @returns Map<"AAAA-MM-DD", Array<{ id, idParte, proyecto, autorId, cargadoAt, etapas, npt }>>,
 *          cada lista ordenada por hora de carga (la más reciente primero).
 */
export function cargasPorDia(avances) {
  const partes = new Map();
  for (const a of avances || []) {
    const dia = diaDelAvance(a);
    if (!dia) continue;
    const id = a.ID_Parte || a.id;
    let p = partes.get(id);
    if (!p) {
      p = { id, idParte: a.ID_Parte || null, dia, proyecto: a.ID_Proyecto || "", autorId: a.created_by || null, cargadoAt: a.created_at || null, etapas: 0, npt: false };
      partes.set(id, p);
    }
    // La carga del parte es la primera fila insertada.
    if (a.created_at && (!p.cargadoAt || a.created_at < p.cargadoAt)) p.cargadoAt = a.created_at;
    if (!p.autorId && a.created_by) p.autorId = a.created_by;
    if (a.nombre_etapa) p.etapas += 1;
    if (a.motivo_npt || Number(a.tiempo_npt) > 0) p.npt = true;
  }

  const porDia = new Map();
  for (const p of partes.values()) {
    if (!porDia.has(p.dia)) porDia.set(p.dia, []);
    porDia.get(p.dia).push(p);
  }
  for (const lista of porDia.values()) {
    lista.sort((x, y) => String(y.cargadoAt || "").localeCompare(String(x.cargadoAt || "")));
  }
  return porDia;
}

/** Ruta al historial del proyecto, abierto en el día (y el parte, si tiene ID_Parte). */
export function rutaParte(carga) {
  const q = new URLSearchParams({ dia: carga.dia });
  if (carga.idParte) q.set("parte", carga.idParte);
  return `/proyectos/${encodeURIComponent(carga.proyecto)}/historial?${q}`;
}
