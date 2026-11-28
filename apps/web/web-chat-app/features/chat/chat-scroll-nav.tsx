"use client";

import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronsDown } from "lucide-react";

function NavButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="pointer-events-auto relative grid size-10 place-items-center rounded-full border border-aurora-border bg-aurora-surface text-aurora-text shadow-md hover:bg-aurora-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--chat-accent)]"
    >
      {children}
    </button>
  );
}

export function ChatScrollNav({
  showTop,
  showLatest,
  pendingCount,
  onTop,
  onLatest,
  onFirstNew,
}: {
  showTop: boolean;
  showLatest: boolean;
  pendingCount: number;
  onTop: () => void;
  onLatest: () => void;
  onFirstNew: () => void;
}) {
  if (!showTop && !showLatest && pendingCount <= 0) return null;
  return (
    <div className="pointer-events-none absolute right-3 bottom-3 z-10 flex flex-col items-end gap-2">
      {showTop && (
        <NavButton label="Scroll to oldest messages" onClick={onTop}>
          <ArrowUp className="size-4" aria-hidden />
        </NavButton>
      )}
      {pendingCount > 0 && (
        <NavButton
          label={`${pendingCount} new messages, jump to first unread`}
          onClick={onFirstNew}
        >
          <ArrowDown className="size-4" aria-hidden />
          <span className="absolute -top-1 -right-1 min-w-4 rounded-full bg-[var(--chat-accent)] px-1 text-[10px] font-semibold leading-4 text-white">
            {pendingCount > 99 ? "99+" : pendingCount}
          </span>
        </NavButton>
      )}
      {showLatest && (
        <NavButton label="Scroll to latest messages" onClick={onLatest}>
          <ChevronsDown className="size-4" aria-hidden />
        </NavButton>
      )}
    </div>
  );
}
