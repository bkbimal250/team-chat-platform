"use client";

import { memo, useSyncExternalStore } from "react";
import { BellOff, Check, CheckCheck, MessageSquarePlus, Pin, Users } from "lucide-react";
import { isConversationMuted } from "@/features/notifications/conversation-muted";
import { OverflowMenu } from "@/components/ui/overflow-menu";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { AlertBanner } from "@/components/ui/alert-banner";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton, iconSize } from "@/components/ui/icon-button";
import { SearchField } from "@/components/ui/search-field";
import { SecondaryPanel } from "@/components/layout/secondary-panel";
import { MessageCircle } from "lucide-react";
import { formatChatListTime } from "./message-utils";
import { Conversation } from "./api";
import {
  getListPreview,
  subscribeListPreviews,
} from "./conversation-preview-cache";
import { LIST_PREVIEW_UNAVAILABLE } from "./message-preview";
import {
  isChatLockSessionOpen,
  isChatLocked,
} from "@/lib/privacy/chat-lock";
import {
  CHAT_FILTERS,
  isConversationArchived,
  isConversationPinned,
  partitionByScope,
} from "./conversation-list";
import type { useChatController } from "./use-chat-controller";

type ChatState = ReturnType<typeof useChatController>;

export function ChatSecondaryPanel({
  chat,
  onNewChat,
  onNewGroup,
}: {
  chat: ChatState;
  onNewChat: () => void;
  onNewGroup?: () => void;
}) {
  const live = chat.connection === "Connected";
  const { personal, workspace } = partitionByScope(chat.conversations);
  const mixedScopes = personal.length > 0 && workspace.length > 0;

  return (
    <SecondaryPanel
      variant="chat"
      resizable
      title="GlobalChat"
      actions={
        <>
          <OverflowMenu
            label="Chat options"
            items={[
              {
                id: "new-group",
                label: "New group",
                icon: <Users className={iconSize} aria-hidden />,
                onSelect: () => onNewGroup?.(),
              },
            ]}
          />
          <IconButton
            label="New chat"
            onClick={onNewChat}
            className="text-[var(--chat-accent)] hover:bg-[var(--chat-list-hover)]"
          >
            <MessageSquarePlus className={iconSize} />
          </IconButton>
        </>
      }
    >
      <div className="sticky top-0 z-20 space-y-3 border-b border-[color:var(--chat-sidebar-header)] bg-[var(--chat-sidebar)] px-3 py-3 shadow-[0_1px_2px_rgb(0_0_0_/_0.04)]">
        <SearchField
          label="Search conversations"
          placeholder="Search chats and groups"
          value={chat.search}
          onChange={chat.setSearch}
          inputClassName="rounded-lg border-transparent bg-[var(--chat-sidebar)] py-2.5 shadow-sm focus-visible:outline-[var(--chat-accent)]"
        />
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter chats">
          {CHAT_FILTERS.map((filter) => (
            <button
              key={filter}
              type="button"
              aria-pressed={chat.filter === filter}
              onClick={() => chat.setFilter(filter)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium capitalize transition-colors focus-visible:outline-2 focus-visible:outline-[var(--chat-accent)] ${
                chat.filter === filter
                  ? "bg-[var(--chat-accent)] text-white"
                  : "bg-[var(--chat-sidebar)] text-aurora-muted hover:text-aurora-text"
              }`}
            >
              {filter}
            </button>
          ))}
        </div>
        {!live && (
          <p
            role="status"
            className="flex items-center gap-2 text-[11px] text-aurora-muted"
          >
            <span className="size-2 rounded-full bg-aurora-warning" aria-hidden />
            {chat.connection}
          </p>
        )}
      </div>
      {chat.loading && <ChatListSkeleton />}
      {chat.error && (
        <div className="p-3">
          <AlertBanner message={chat.error} />
          <button
            type="button"
            onClick={() => void chat.load()}
            className="mt-2 text-xs font-semibold text-[var(--chat-accent)]"
          >
            Retry
          </button>
        </div>
      )}
      {!chat.loading && !chat.error && chat.conversations.length === 0 && (
        <EmptyState
          icon={MessageCircle}
          title={
            chat.search.trim() || chat.filter !== "all"
              ? "No matching chats"
              : "No conversations yet"
          }
          detail={
            chat.search.trim() || chat.filter !== "all"
              ? "Try another search or chat filter."
              : chat.personal
                ? "Message a saved contact to start chatting."
                : "Workspace conversations appear here."
          }
        />
      )}
      {chat.filter === "archived" && chat.conversations.length > 0 && (
        <p className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-aurora-muted">
          Archived
        </p>
      )}
      {mixedScopes ? (
        <>
          {personal.length > 0 && (
            <ChatScopeList
              label="Personal"
              conversations={personal}
              chat={chat}
            />
          )}
          {workspace.length > 0 && (
            <ChatScopeList
              label="Workspace"
              conversations={workspace}
              chat={chat}
            />
          )}
        </>
      ) : (
        <ul className="py-1">
          {chat.conversations.map((conversation) => (
            <ConversationRow
              key={conversation.id}
              conversation={conversation}
              active={chat.selected?.id === conversation.id}
              typing={Object.keys(chat.typingByConversation[conversation.id] ?? {}).length > 0}
              onSelect={chat.choose}
              onPin={chat.togglePinned}
              onArchive={chat.toggleArchived}
              onMarkRead={chat.markConversationRead}
            />
          ))}
        </ul>
      )}
    </SecondaryPanel>
  );
}

function ChatScopeList({
  label,
  conversations,
  chat,
}: {
  label: string;
  conversations: Conversation[];
  chat: ChatState;
}) {
  return (
    <div>
      <p className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-aurora-muted">
        {label}
      </p>
      <ul className="py-1">
        {conversations.map((conversation) => (
          <ConversationRow
            key={conversation.id}
            conversation={conversation}
            active={chat.selected?.id === conversation.id}
            typing={Object.keys(chat.typingByConversation[conversation.id] ?? {}).length > 0}
            onSelect={chat.choose}
            onPin={chat.togglePinned}
            onArchive={chat.toggleArchived}
            onMarkRead={chat.markConversationRead}
          />
        ))}
      </ul>
    </div>
  );
}

function ChatListSkeleton() {
  return (
    <ul className="space-y-0 p-2" aria-hidden>
      {[1, 2, 3, 4, 5].map((n) => (
        <li key={n} className="flex gap-3 px-2 py-3">
          <div className="size-12 shrink-0 animate-pulse rounded-full bg-[var(--chat-list-hover)]" />
          <div className="min-w-0 flex-1 space-y-2 pt-1">
            <div className="h-3 w-2/5 animate-pulse rounded bg-[var(--chat-list-hover)]" />
            <div className="h-3 w-4/5 animate-pulse rounded bg-[var(--chat-list-hover)]" />
          </div>
        </li>
      ))}
    </ul>
  );
}

function conversationPreview(conversation: Conversation) {
  if (isChatLocked(conversation.id) && !isChatLockSessionOpen()) {
    return "Locked chat";
  }
  const overlay = getListPreview(conversation.id);
  const sequence = conversation.last_message_sequence ?? 0;
  if (overlay && overlay.sequence >= sequence) return overlay.preview;
  const server = conversation.last_message_preview;
  if (server && server !== "Encrypted message") return server;
  if (conversation.last_message_at) return LIST_PREVIEW_UNAVAILABLE;
  return "No messages yet";
}

function ListReceiptTicks({
  outgoing,
  status,
}: {
  outgoing?: boolean;
  status?: string;
}) {
  if (!outgoing || !status || status === "DELETED") return null;
  if (status === "READ") {
    return (
      <CheckCheck
        className="size-3.5 shrink-0 text-[var(--chat-accent)]"
        aria-label="Read"
      />
    );
  }
  if (status === "DELIVERED") {
    return (
      <CheckCheck
        className="size-3.5 shrink-0 text-aurora-muted"
        aria-label="Delivered"
      />
    );
  }
  return <Check className="size-3.5 shrink-0 text-aurora-muted" aria-label="Sent" />;
}

const ConversationRow = memo(function ConversationRow({
  conversation,
  active,
  typing,
  onSelect,
  onPin,
  onArchive,
  onMarkRead,
}: {
  conversation: Conversation;
  active: boolean;
  typing: boolean;
  onSelect: (conversation: Conversation) => void;
  onPin: (conversation: Conversation) => void;
  onArchive: (conversation: Conversation) => void;
  onMarkRead: (conversation: Conversation) => void;
}) {
  const overlay = useSyncExternalStore(
    subscribeListPreviews,
    () => getListPreview(conversation.id),
    () => undefined,
  );
  const title = conversation.title || "Direct conversation";
  const unread = conversation.unread_count ?? 0;
  const muted = isConversationMuted(conversation);
  const pinned = isConversationPinned(conversation);
  const archived = isConversationArchived(conversation);
  const preview = typing ? "typing…" : conversationPreview(conversation);
  const outgoing = overlay?.outgoing ?? conversation.last_message_outgoing;
  const status = overlay?.status ?? conversation.last_message_status;

  return (
    <li className="gc-conversation-row">
      <div
        className={`group relative flex w-full items-center transition-colors hover:bg-[var(--chat-list-hover)] ${
          active
            ? "bg-[var(--chat-list-active)] before:absolute before:bottom-2 before:left-0 before:top-2 before:w-[3px] before:rounded-r before:bg-[var(--chat-accent)]"
            : ""
        }`}
      >
        <button
          type="button"
          onClick={() => onSelect(conversation)}
          aria-current={active ? "true" : undefined}
          className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--chat-accent)]"
        >
          <Avatar
            name={title}
            mediaId={conversation.avatar_media_id}
            size="lg"
            className="size-12 text-base"
          />
          <span className="min-w-0 flex-1 border-b border-[color:var(--chat-sidebar-header)] py-2">
            <span className="flex items-baseline justify-between gap-2">
              <span
                className={`min-w-0 truncate text-[16px] leading-tight ${
                  unread > 0
                    ? "font-semibold text-aurora-text"
                    : "font-medium text-aurora-text"
                }`}
              >
                {title}
              </span>
              {conversation.last_message_at && (
                <time
                  className={`shrink-0 text-[12px] tabular-nums ${
                    unread > 0
                      ? "font-medium text-[var(--chat-accent)]"
                      : "text-aurora-muted"
                  }`}
                >
                  {formatChatListTime(conversation.last_message_at)}
                </time>
              )}
            </span>
            <span className="mt-0.5 flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1">
                {!typing && <ListReceiptTicks outgoing={outgoing} status={status} />}
                <span
                  className={`truncate text-[13px] leading-snug ${
                    typing ? "font-medium text-[var(--chat-accent)]" : unread > 0 ? "text-aurora-text" : "text-aurora-muted"
                  }`}
                >
                  {preview}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                {pinned && (
                  <Pin
                    className="size-3.5 text-aurora-muted"
                    aria-label="Pinned"
                  />
                )}
                {muted && (
                  <BellOff
                    className="size-3.5 text-aurora-muted"
                    aria-label="Notifications muted"
                  />
                )}
                {unread > 0 && (
                  <span aria-label={`${unread} unread messages`}>
                    <Badge tone="chat">{unread > 99 ? "99+" : unread}</Badge>
                  </span>
                )}
              </span>
            </span>
          </span>
        </button>
        <div className="absolute right-1 top-1 z-10 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
          <OverflowMenu
            label={`Chat actions for ${title}`}
            items={[
              {
                id: "pin",
                label: pinned ? "Unpin" : "Pin",
                onSelect: () => onPin(conversation),
              },
              {
                id: "archive",
                label: archived ? "Unarchive" : "Archive",
                onSelect: () => onArchive(conversation),
              },
              {
                id: "read",
                label: "Mark as read",
                onSelect: () => onMarkRead(conversation),
              },
            ]}
          />
        </div>
      </div>
    </li>
  );
});
