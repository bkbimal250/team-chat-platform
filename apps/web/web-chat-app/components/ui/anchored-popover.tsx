"use client";

import {
  ReactNode,
  RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { createPortal } from "react-dom";

export type PopoverAlign = "start" | "end";
export type PopoverSide = "top" | "bottom";

export function computePopoverPosition(
  anchor: Pick<DOMRect, "top" | "bottom" | "left" | "right">,
  size: { width: number; height: number },
  opts: {
    align?: PopoverAlign;
    side?: PopoverSide;
    pad?: number;
    viewport?: { width: number; height: number };
  } = {},
): { top: number; left: number; side: PopoverSide } {
  const pad = opts.pad ?? 8;
  const align = opts.align ?? "end";
  const viewport = opts.viewport ?? {
    width: typeof window === "undefined" ? 1024 : window.innerWidth,
    height: typeof window === "undefined" ? 768 : window.innerHeight,
  };
  let side = opts.side ?? "bottom";
  let top = side === "bottom" ? anchor.bottom + 4 : anchor.top - size.height - 4;
  if (top + size.height > viewport.height - pad) {
    side = "top";
    top = anchor.top - size.height - 4;
  }
  if (top < pad) {
    side = "bottom";
    top = Math.min(anchor.bottom + 4, viewport.height - size.height - pad);
    top = Math.max(pad, top);
  }
  let left = align === "end" ? anchor.right - size.width : anchor.left;
  left = Math.min(left, viewport.width - size.width - pad);
  left = Math.max(pad, left);
  return { top, left, side };
}

export function AnchoredPopover({
  open,
  anchorRef,
  onClose,
  align = "end",
  side = "bottom",
  role = "dialog",
  label,
  className = "",
  children,
}: {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  align?: PopoverAlign;
  side?: PopoverSide;
  role?: string;
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  const popoverRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const anchor = anchorRef.current?.getBoundingClientRect();
      const popover = popoverRef.current;
      if (!anchor || !popover) return;
      const next = computePopoverPosition(
        anchor,
        { width: popover.offsetWidth, height: popover.offsetHeight },
        { align, side },
      );
      popover.style.top = `${next.top}px`;
      popover.style.left = `${next.left}px`;
      popover.style.visibility = "visible";
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, align, side, anchorRef]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, anchorRef]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={popoverRef}
      role={role}
      aria-label={label}
      className={className}
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        zIndex: 80,
        visibility: "hidden",
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
