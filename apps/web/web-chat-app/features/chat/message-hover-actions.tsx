"use client";

import { ReactNode, useRef, useState } from "react";
import { Smile } from "lucide-react";
import { AnchoredPopover } from "@/components/ui/anchored-popover";
import { IconButton } from "@/components/ui/icon-button";
import { OverflowMenu } from "@/components/ui/overflow-menu";

export function MessageHoverActions({
  outgoing,
  menuItems,
  reactionEmojis,
  onReact,
  reacting,
  allowReact,
}: {
  outgoing: boolean;
  menuItems: {
    id: string;
    label: string;
    icon?: ReactNode;
    disabled?: boolean;
    onSelect: () => void;
  }[];
  reactionEmojis: string[];
  onReact: (emoji: string) => void;
  reacting: boolean;
  allowReact: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [reactOpen, setReactOpen] = useState(false);
  const reactAnchor = useRef<HTMLDivElement>(null);
  const open = menuOpen || reactOpen;
  const align = outgoing ? "end" : "start";

  return (
    <div
      className={`flex shrink-0 items-center self-start ${
        open
          ? "opacity-100"
          : "opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 group-focus-within:opacity-100"
      }`}
    >
      {allowReact && (
        <div ref={reactAnchor} className="inline-flex">
          <IconButton
            label="React"
            tooltip={!open}
            aria-expanded={reactOpen}
            aria-haspopup="listbox"
            disabled={reacting}
            className="size-7 p-1 text-aurora-muted"
            onClick={() => {
              setMenuOpen(false);
              setReactOpen((current) => !current);
            }}
          >
            <Smile className="size-4 shrink-0" />
          </IconButton>
          <AnchoredPopover
            open={reactOpen}
            anchorRef={reactAnchor}
            onClose={() => setReactOpen(false)}
            align={align}
            side="top"
            role="listbox"
            label="React"
            className="flex gap-0.5 rounded-full border border-aurora-border bg-aurora-surface px-1.5 py-1 text-aurora-text shadow-lg"
          >
            {reactionEmojis.map((emoji) => (
              <button
                key={emoji}
                type="button"
                role="option"
                aria-selected={false}
                disabled={reacting}
                className="rounded-full px-1.5 py-0.5 text-base hover:bg-aurora-surface-alt"
                aria-label={`React ${emoji}`}
                onClick={() => {
                  setReactOpen(false);
                  onReact(emoji);
                }}
              >
                {emoji}
              </button>
            ))}
          </AnchoredPopover>
        </div>
      )}
      {menuItems.length > 0 && (
        <OverflowMenu
          label="Message actions"
          items={menuItems}
          align={align}
          compact
          tooltip={!open}
          open={menuOpen}
          onOpenChange={(next) => {
            if (next) setReactOpen(false);
            setMenuOpen(next);
          }}
        />
      )}
    </div>
  );
}
