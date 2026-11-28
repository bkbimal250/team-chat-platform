"use client";

import { ReactNode, useRef, useState } from "react";
import { MoreVertical } from "lucide-react";
import { AnchoredPopover, type PopoverAlign } from "./anchored-popover";
import { IconButton, iconSize } from "./icon-button";

export function OverflowMenu({
  label,
  items,
  align = "end",
  compact = false,
  tooltip,
  open: openProp,
  onOpenChange,
}: {
  label: string;
  items: {
    id: string;
    label: string;
    icon?: ReactNode;
    disabled?: boolean;
    onSelect: () => void;
  }[];
  align?: PopoverAlign;
  compact?: boolean;
  tooltip?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [uncontrolled, setUncontrolled] = useState(false);
  const open = openProp ?? uncontrolled;
  const setOpen = (next: boolean) => {
    onOpenChange?.(next);
    if (openProp === undefined) setUncontrolled(next);
  };
  const anchorRef = useRef<HTMLDivElement>(null);

  return (
    <div ref={anchorRef} className="relative inline-flex">
      <IconButton
        label={label}
        tooltip={tooltip ?? !open}
        onClick={() => setOpen(!open)}
        className={`text-aurora-muted ${compact ? "size-7 p-1" : ""}`}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <MoreVertical className={compact ? "size-4 shrink-0" : iconSize} />
      </IconButton>
      <AnchoredPopover
        open={open}
        anchorRef={anchorRef}
        onClose={() => setOpen(false)}
        align={align}
        side="bottom"
        role="menu"
        label={label}
        className="min-w-[11rem] rounded-xl border border-aurora-border bg-aurora-surface py-1 text-aurora-text shadow-lg"
      >
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-aurora-surface-alt disabled:cursor-not-allowed disabled:opacity-50"
            onClick={() => {
              if (item.disabled) return;
              setOpen(false);
              item.onSelect();
            }}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </AnchoredPopover>
    </div>
  );
}
