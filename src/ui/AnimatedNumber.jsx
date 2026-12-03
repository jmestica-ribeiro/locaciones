import { useEffect, useRef, useState } from "react";

const reduce = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

/* Número que cuenta desde el valor anterior (o desde 0 al montar) hasta el
   nuevo. `format` decide cómo se muestra; el valor real nunca cambia. */
export function AnimatedNumber({ value, format, duration = 700 }) {
  const target = Number(value) || 0;
  const dec = Number.isInteger(target) ? 0 : 1;
  const fmtNum = format || ((n) => n.toLocaleString("es-AR", { minimumFractionDigits: dec, maximumFractionDigits: dec }));
  const [shown, setShown] = useState(reduce() ? target : 0);
  const fromRef = useRef(reduce() ? target : 0);

  useEffect(() => {
    if (reduce()) { fromRef.current = target; return; }
    const from = fromRef.current;
    if (from === target) return;
    let raf;
    const t0 = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / duration);
      const v = from + (target - from) * easeOut(p);
      fromRef.current = v;
      setShown(v);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  return <span className="num-anim"><span className="sr-only">{fmtNum(target)}</span><span aria-hidden="true">{fmtNum(reduce() ? target : shown)}</span></span>;
}
