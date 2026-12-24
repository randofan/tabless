import { useEffect, useRef, type ReactNode } from "react";

/** Something to sink into, over the whole window: a video or a paper. Close or Escape goes back to the page as it was. */
export function View({ label, title, actions, closeText = "Close", onClose, children, bare = false }: { label: string; title: string; actions?: ReactNode; closeText?: string; onClose: () => void; children: ReactNode; bare?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) close.current(); };
    addEventListener("keydown", key);
    return () => { removeEventListener("keydown", key); before?.isConnected && before.focus({ preventScroll: true }); };
  }, []);
  return (
    <section ref={ref} className="view" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
      {!bare && (
        <header className="view-head">
          <div className="view-name"><p className="small muted clip">{label}</p><h2 className="title clip">{title}</h2></div>
          {actions}
          <button className="btn btn-secondary button" onClick={onClose}>{closeText}</button>
        </header>
      )}
      {children}
    </section>
  );
}

/** Opens a site that won't be shown inside another page in a window of its own. */
export function openWindow(url: string, at: { left: number; top: number; width: number; height: number }) {
  window.open(url, "_blank", `popup,noopener,noreferrer,${Object.entries(at).map(([k, v]) => `${k}=${Math.round(v)}`).join(",")}`);
}
