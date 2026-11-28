"use client";

import {
  ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

const SIDEBAR_WIDTH_KEY = "globalchat.chatSidebarWidth";
const SIDEBAR_MIN = 300;
const SIDEBAR_MAX = 520;
const SIDEBAR_DEFAULT = 393;
const DESKTOP_QUERY = "(min-width: 768px)";

function subscribeDesktop(callback: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(DESKTOP_QUERY);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

function isDesktop() {
  return typeof window.matchMedia === "function" && window.matchMedia(DESKTOP_QUERY).matches;
}

export function SecondaryPanel({
  title,
  actions,
  children,
  className = "",
  variant = "default",
  resizable = false,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  variant?: "default" | "chat";
  resizable?: boolean;
}) {
  const asideRef = useRef<HTMLElement>(null);
  const dragging = useRef(false);
  const [width, setWidth] = useState(() => {
    if (typeof window === "undefined" || !resizable) return SIDEBAR_DEFAULT;
    try {
      const stored = localStorage.getItem(SIDEBAR_WIDTH_KEY);
      const parsed = Number.parseInt(stored ?? "", 10);
      if (parsed >= SIDEBAR_MIN && parsed <= SIDEBAR_MAX) return parsed;
    } catch {
      /* Storage can be unavailable in private browsing. */
    }
    return SIDEBAR_DEFAULT;
  });
  const resizeEnabled = useSyncExternalStore(subscribeDesktop, isDesktop, () => false);

  const onResizeMove = useCallback((clientX: number) => {
    const aside = asideRef.current;
    if (!aside) return;
    const left = aside.getBoundingClientRect().left;
    const next = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, clientX - left));
    setWidth(next);
  }, []);

  const endResize = useCallback(() => {
    if (!dragging.current) return;
    dragging.current = false;
    try {
      localStorage.setItem(SIDEBAR_WIDTH_KEY, String(width));
    } catch {
      /* ignore */
    }
  }, [width]);

  useEffect(() => {
    if (!resizeEnabled) return;
    const onMove = (event: PointerEvent) => {
      if (!dragging.current) return;
      onResizeMove(event.clientX);
    };
    const onUp = () => endResize();
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [endResize, onResizeMove, resizeEnabled]);

  const isChat = variant === "chat";
  const widthStyle =
    resizable && resizeEnabled ? { width: `${width}px` } : undefined;

  return (
    <aside
      ref={asideRef}
      style={widthStyle}
      className={`relative flex w-full shrink-0 flex-col border-r ${
        !widthStyle ? "md:w-[min(100%,400px)] lg:w-[380px]" : "max-md:w-full"
      } ${
        isChat
          ? "border-[color:var(--chat-sidebar-header)] bg-chat-sidebar"
          : "border-aurora-border bg-aurora-surface"
      } ${className}`}
    >
      <header
        className={`flex items-center justify-between gap-2 px-4 py-3 ${
          isChat
            ? "border-b border-[color:var(--chat-sidebar-header)] bg-[var(--chat-sidebar-header)]"
            : "border-b border-aurora-border"
        }`}
      >
        <h2 className="text-lg font-semibold tracking-tight text-aurora-text">
          {title}
        </h2>
        {actions && <div className="flex items-center gap-0.5">{actions}</div>}
      </header>
      <div className={`flex min-h-0 flex-1 flex-col overflow-y-auto ${isChat ? "chat-list-scroll" : ""}`}>
        {children}
      </div>
      {resizable && resizeEnabled && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize chat list"
          title="Drag to resize"
          className="chat-sidebar-resize-handle absolute -right-1 top-0 z-10 hidden h-full w-2 cursor-col-resize md:block"
          onPointerDown={(event) => {
            dragging.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            onResizeMove(event.clientX);
          }}
        />
      )}
    </aside>
  );
}
