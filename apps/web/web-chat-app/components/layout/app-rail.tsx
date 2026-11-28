"use client";

import { MessageCircle } from "lucide-react";
import { AppSection, RailItem } from "../navigation/app-nav-config";
import { Badge } from "../ui/badge";
import { IconButton, iconSize } from "../ui/icon-button";
import { Avatar } from "../ui/avatar";

export function AppRail({
  active,
  onSelect,
  visible,
  displayName,
  mediaId,
  hasOrg,
  notificationCount = 0,
  chatsUnreadCount = 0,
}: {
  active: AppSection;
  onSelect: (id: AppSection) => void;
  visible: RailItem[];
  displayName: string;
  mediaId?: string | null;
  hasOrg: boolean;
  notificationCount?: number;
  chatsUnreadCount?: number;
}) {
  const groups = {
    primary: visible.filter((i) => i.group === "primary"),
    workspace: visible.filter((i) => i.group === "workspace"),
    bottom: visible.filter((i) => i.group === "bottom"),
  };
  function item(item: RailItem) {
    const isActive =
      active === item.id ||
      (item.id === "profile" && active === "settings");
    return (
      <IconButton
        key={item.id}
        label={item.label}
        onClick={() => onSelect(item.id)}
        className={`relative rounded-xl transition-colors ${
          isActive
            ? "bg-[var(--chat-rail-hover)] text-[var(--chat-accent-muted)]"
            : "text-[#aebac1] hover:bg-[var(--chat-rail-hover)] hover:text-[#e9edef]"
        }`}
      >
        <item.icon className={iconSize} />
        {item.id === "chats" && chatsUnreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5">
            <Badge tone="chat">
              {chatsUnreadCount > 9 ? "9+" : chatsUnreadCount}
            </Badge>
          </span>
        )}
        {item.id === "notifications" && notificationCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5">
            <Badge tone="chat">
              {notificationCount > 9 ? "9+" : notificationCount}
            </Badge>
          </span>
        )}
      </IconButton>
    );
  }
  return (
    <nav
      aria-label="Application"
      className="flex w-[4.25rem] shrink-0 flex-col items-center border-r border-[#2a3942] bg-chat-rail py-3"
    >
      <div
        className="mb-4 grid size-10 place-items-center rounded-xl bg-[var(--chat-accent)] text-white shadow-sm"
        title="GlobalChat"
      >
        <MessageCircle className="size-5" aria-hidden />
        <span className="sr-only">GlobalChat</span>
      </div>
      <div className="flex flex-col gap-1">{groups.primary.map(item)}</div>
      {hasOrg && groups.workspace.length > 0 && (
        <>
          <div className="my-3 h-px w-8 bg-[#2a3942]" />
          <div className="flex flex-col gap-1">{groups.workspace.map(item)}</div>
        </>
      )}
      <div className="mt-auto flex flex-col gap-1 pt-3">
        {groups.bottom.map((row) =>
          row.id === "profile" ? (
            <button
              key={row.id}
              type="button"
              title="Profile"
              aria-label="Profile"
              onClick={() => onSelect("profile")}
              className={`rounded-lg p-1.5 transition-shadow ${
                active === "profile"
                  ? "ring-2 ring-[var(--chat-accent)]/60"
                  : "hover:ring-2 hover:ring-[#3b4a54]"
              }`}
            >
              <Avatar name={displayName} mediaId={mediaId} size="sm" />
            </button>
          ) : (
            item(row)
          ),
        )}
      </div>
    </nav>
  );
}
