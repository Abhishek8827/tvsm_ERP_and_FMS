import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
const ToastContext = createContext(null);
const toneClass = {
  // A solid card (the soft fills are see-through in dark mode) with a coloured edge and text.
  success: "border-success/40 bg-surface text-success",
  error: "border-danger/40 bg-surface text-danger",
  info: "border-brand/40 bg-surface text-brand-ink",
};
/**
 * Toasts report the real outcome of a real action (success after the API confirms, error with
 * the server's human-readable message). Never used as a placeholder for unbuilt features.
 */
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const timers = useRef(new Set());
  // Clear any pending timer when the provider goes away, so none fires on a torn-down page.
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((t) => window.clearTimeout(t));
  }, []);
  const notify = useCallback((message, tone = "info") => {
    const id = Date.now() + Math.random();
    setItems((cur) => [...cur, { id, tone, message }]);
    const timer = window.setTimeout(() => {
      timers.current.delete(timer);
      setItems((cur) => cur.filter((t) => t.id !== id));
    }, 5000);
    timers.current.add(timer);
  }, []);
  const api = useMemo(() => ({ notify }), [notify]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-[60] max-sm:bottom-auto max-sm:top-20 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2"
      >
        {items.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`rounded-menu border border-l-4 px-4 py-3 text-secondary font-medium shadow-lift ${toneClass[t.tone]}`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}
