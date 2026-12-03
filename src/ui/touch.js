/* Ayudas para pantallas táctiles (tablets y celulares).
   - Al enfocar un campo dentro de un drawer, modal o sheet, lo desplaza al
     centro para que el teclado en pantalla no lo tape.
   No toca la lógica de ningún componente: escucha eventos del documento. */

const CAMPO = "input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]), textarea, [contenteditable=true]";

export function installTouchHelpers() {
  const coarse = window.matchMedia?.("(pointer: coarse)");
  if (!coarse) return;

  let timer;
  document.addEventListener("focusin", (e) => {
    if (!coarse.matches) return;
    const el = e.target;
    if (!(el instanceof Element) || !el.matches(CAMPO)) return;
    clearTimeout(timer);
    // Esperar a que el teclado termine de abrir y la vista se achique.
    timer = setTimeout(() => {
      if (document.activeElement !== el) return;
      const r = el.getBoundingClientRect();
      const alto = window.visualViewport?.height ?? window.innerHeight;
      const tapado = r.bottom > alto - 16 || r.top < 8;
      if (tapado) el.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 320);
  });
}
