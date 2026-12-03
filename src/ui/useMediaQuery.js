import { useSyncExternalStore } from 'react';

/** true mientras la media query coincida. Ej: useMediaQuery("(max-width: 639px)") */
export function useMediaQuery(query) {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
