import { createContext, useContext } from 'react';

export const ToastCtx = createContext(null);

/** API de toasts: show, success, error, warning, info, loading, update, dismiss, promise. Ver ui/Toast.jsx. */
export function useToast() {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error("useToast() debe usarse dentro de <ToastProvider>");
  return ctx;
}
