import { Icon, clsx } from '../components.jsx';
import { TIPOS_INSUMO, TIPO_KEYS, insumoVacio } from '../insumoTipos.js';

/** Selector segmentado de tipo (dentro del formulario). */
export function TipoInsumoPicker({ value, onChange }) {
  return (
    <div className="tipo-picker" role="radiogroup" aria-label="Tipo de recurso">
      {TIPO_KEYS.map((k) => {
        const t = TIPOS_INSUMO[k];
        const on = value === k;
        return (
          <button key={k} type="button" role="radio" aria-checked={on}
            className={clsx("tipo-opt", on && "on")} onClick={() => onChange(k)}>
            <Icon name={t.icon} size={16} /> {t.label}
          </button>
        );
      })}
    </div>
  );
}

/** Botones "+ Material / + Personal / + Máquina". */
export function AgregarRecursoBtns({ onAdd, className }) {
  return (
    <div className={clsx("add-recurso", className)}>
      {TIPO_KEYS.map((k) => (
        <button key={k} type="button" className="btn btn-gold btn-sm" onClick={() => onAdd(insumoVacio(k))}>
          <Icon name="plus" size={14} /> {TIPOS_INSUMO[k].label}
        </button>
      ))}
    </div>
  );
}
