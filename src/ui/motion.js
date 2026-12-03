/* Animaciones de salida genéricas.
   React desmonta modales, drawers y sheets de golpe. En vez de tocar cada
   componente, observamos el DOM: cuando se quita una capa superpuesta,
   ponemos en su lugar una copia inerte, le reproducimos la animación de
   salida y la borramos al terminar. La lógica de cada componente no cambia. */

const OVERLAY = ".scrim, .pb-scrim, .sheet-scrim, .sel-pop";
const reduce = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function ghost(node, parent, next) {
  const clone = node.cloneNode(true);
  clone.classList.add("is-leaving");
  clone.setAttribute("aria-hidden", "true");
  clone.inert = true;
  clone.style.pointerEvents = "none";
  // Una sola capa con id duplicado confunde a lectores de pantalla y tests.
  clone.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  clone.removeAttribute("id");
  try {
    parent.insertBefore(clone, next && next.parentNode === parent ? next : null);
  } catch {
    return;
  }
  let done = false;
  const quitar = () => { if (!done) { done = true; clone.remove(); } };
  clone.addEventListener("animationend", (e) => { if (e.target === clone) quitar(); });
  setTimeout(quitar, 420); // por si la animación no corre
}

export function installExitAnimations() {
  if (typeof MutationObserver === "undefined") return;
  const obs = new MutationObserver((muts) => {
    if (reduce()) return;
    for (const m of muts) {
      if (!m.target.isConnected) continue; // se fue el padre entero: no hay donde mostrarlo
      m.removedNodes.forEach((n) => {
        if (n.nodeType !== 1 || n.classList.contains("is-leaving")) return;
        if (n.matches(OVERLAY)) ghost(n, m.target, m.nextSibling);
      });
    }
  });
  obs.observe(document.body, { childList: true, subtree: true });
}
