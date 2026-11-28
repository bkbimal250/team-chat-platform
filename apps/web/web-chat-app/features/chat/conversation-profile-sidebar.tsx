"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BellOff,
  FileText,
  ImageIcon,
  Link2,
  Search,
  ShieldBan,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { AlertBanner } from "@/components/ui/alert-banner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { IconButton, iconSize } from "@/components/ui/icon-button";
import { Switch } from "@/components/ui/switch";
import type { Attachment } from "@/features/media/api";
import { MediaContent } from "@/features/media/media-content";
import { apiRequest } from "@/lib/api/client";
import { contactsApi, type Contact } from "@/features/contacts/api";
import { contactSubtitle, contactTitle } from "@/features/contacts/use-contacts";
import { chatApi, ChatMessage, Conversation, ConversationMemberRow } from "./api";
import { ChatThemePicker } from "@/features/appearance/chat-theme-picker";
import { DISAPPEAR_OPTIONS, disappearLabel } from "@/lib/privacy/disappear";
import {
  hasChatLockPin,
  isChatLocked,
  lockChat,
  unlockChat,
} from "@/lib/privacy/chat-lock";

const URL_RE = /https?:\/\/[^\s<>"']+/gi;

type MediaTab = "media" | "docs" | "links";

export function ConversationProfileSidebar({
  conversation,
  contact,
  token,
  onClose,
  onSearchInChat,
}: {
  conversation: Conversation;
  contact: Contact | null;
  token: string | null;
  onClose: () => void;
  onSearchInChat?: () => void;
}) {
  const isGroup = conversation.type === "GROUP";
  const title = contact ? contactTitle(contact) : conversation.title || "Chat";
  const avatarId =
    contact?.matched_user?.avatar_media_id ?? conversation.avatar_media_id;
  const [detail, setDetail] = useState<Conversation | null>(null);
  const [members, setMembers] = useState<ConversationMemberRow[]>([]);
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [privacyError, setPrivacyError] = useState("");
  const [blockConfirm, setBlockConfirm] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const [mediaTab, setMediaTab] = useState<MediaTab>("media");
  const [comingSoon, setComingSoon] = useState("");
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addBusy, setAddBusy] = useState(false);
  const [chatLocked, setChatLocked] = useState(() => isChatLocked(conversation.id));

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!token) return;
    setLoading(true);
    setError("");
    try {
      const [row, memberRows, messages, contactPage] = await Promise.all([
        chatApi.getConversation(conversation.id, token),
        isGroup
          ? chatApi.listMembers(conversation.id, token)
          : Promise.resolve([]),
        chatApi.listMessages(conversation.id, token),
        contactsApi.list(),
      ]);
      if (signal?.aborted) return;
      setDetail(row);
      setMembers(memberRows);
      setHistory(messages);
      setContacts(contactPage.items);
    } catch (issue) {
      if (signal?.aborted) return;
      setError(
        issue instanceof Error
          ? issue.message
          : "Could not load conversation details.",
      );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [conversation.id, isGroup, token]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void load(controller.signal), 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [load]);

  const muted = Boolean(
    detail?.state?.is_muted_forever ||
      (detail?.state?.muted_until &&
        new Date(detail.state.muted_until) > new Date()),
  );

  async function toggleMute(next: boolean) {
    if (!token || privacyBusy) return;
    setPrivacyBusy(true);
    setPrivacyError("");
    try {
      await chatApi.updateMemberState(
        conversation.id,
        next
          ? { is_muted_forever: true, muted_until: null }
          : { is_muted_forever: false, muted_until: null },
        token,
      );
      setDetail((current) =>
        current
          ? {
              ...current,
              state: {
                ...(current.state ?? {
                  is_archived: false,
                  is_pinned: false,
                  muted_until: null,
                  notification_level: "ALL",
                }),
                is_muted_forever: next,
                muted_until: null,
              },
            }
          : current,
      );
    } catch (issue) {
      setPrivacyError(
        issue instanceof Error ? issue.message : "Mute setting failed.",
      );
    } finally {
      setPrivacyBusy(false);
    }
  }

  async function blockContact() {
    const userId = contact?.matched_user?.user_id;
    if (!token || !userId || blockBusy) return;
    setBlockBusy(true);
    setPrivacyError("");
    try {
      await apiRequest(`/api/v1/users/${userId}/block`, { method: "POST" }, token);
      setBlockConfirm(false);
    } catch (issue) {
      setPrivacyError(
        issue instanceof Error ? issue.message : "Could not block this user.",
      );
    } finally {
      setBlockBusy(false);
    }
  }

  const attachments = useMemo(() => {
    const items: { message: ChatMessage; attachment: Attachment }[] = [];
    for (const message of history) {
      if (!message.deleted_at && message.attachment)
        items.push({ message, attachment: message.attachment });
    }
    return items;
  }, [history]);

  const images = attachments.filter(
    (row) => row.attachment.media_type === "image",
  );
  const videos = attachments.filter(
    (row) => row.attachment.media_type === "video",
  );
  const docs = attachments.filter(
    (row) =>
      row.attachment.media_type !== "image" &&
      row.attachment.media_type !== "video" &&
      row.attachment.media_type !== "audio",
  );
  const audios = attachments.filter(
    (row) => row.attachment.media_type === "audio",
  );

  const links = useMemo(() => {
    const found: { url: string; messageId: string }[] = [];
    for (const message of history) {
      if (message.deleted_at || !message.text) continue;
      const matches = message.text.match(URL_RE) ?? [];
      for (const url of matches) found.push({ url, messageId: message.id });
    }
    return found;
  }, [history]);

  const about =
    conversation.description ||
    (contact ? contactSubtitle(contact) : null) ||
    "No status info";

  const memberLabel = useCallback(
    (member: ConversationMemberRow) => {
      if (member.user_id) {
        const matched = contacts.find(
          (row) => row.matched_user?.user_id === member.user_id,
        );
        if (matched) return contactTitle(matched);
      }
      return member.user_id
        ? `User ${member.user_id.slice(0, 8)}…`
        : `Member ${member.member_id.slice(0, 8)}…`;
    },
    [contacts],
  );

  const oldestSequence = history[0]?.sequence;
  const isPersonal =
    detail?.scope === "PERSONAL" || conversation.scope === "PERSONAL";

  async function loadOlderHistory() {
    if (!token || !oldestSequence || historyLoading) return;
    setHistoryLoading(true);
    try {
      const older = await chatApi.listMessages(
        conversation.id,
        token,
        oldestSequence,
      );
      const merged = [...older, ...history].filter(
        (row, index, all) => all.findIndex((item) => item.id === row.id) === index,
      );
      merged.sort((a, b) => a.sequence - b.sequence);
      setHistory(merged);
    } catch (issue) {
      setError(
        issue instanceof Error
          ? issue.message
          : "Could not load more shared media.",
      );
    } finally {
      setHistoryLoading(false);
    }
  }

  const addCandidates = useMemo(() => {
    if (!isGroup) return [];
    const memberUserIds = new Set(
      members.map((row) => row.user_id).filter(Boolean) as string[],
    );
    const memberIds = new Set(members.map((row) => row.member_id));
    if (isPersonal) {
      return contacts.filter(
        (row) =>
          row.matched_user &&
          !memberUserIds.has(row.matched_user.user_id) &&
          !memberIds.has(row.id),
      );
    }
    return [];
  }, [contacts, isGroup, isPersonal, members]);

  async function addMemberFromContact(contactRow: Contact) {
    if (!token || addBusy) return;
    setAddBusy(true);
    setComingSoon("");
    try {
      await chatApi.addMembers(conversation.id, [contactRow.id], token);
      setAddOpen(false);
      await load();
    } catch (issue) {
      setComingSoon(
        issue instanceof Error ? issue.message : "Could not add member.",
      );
    } finally {
      setAddBusy(false);
    }
  }

  async function removeGroupMember(member: ConversationMemberRow) {
    if (!token || privacyBusy) return;
    setPrivacyBusy(true);
    setComingSoon("");
    try {
      await chatApi.removeMember(conversation.id, member.member_id, token);
      await load();
    } catch (issue) {
      setComingSoon(
        issue instanceof Error ? issue.message : "Could not remove member.",
      );
    } finally {
      setPrivacyBusy(false);
    }
  }

  async function promoteGroupMember(member: ConversationMemberRow) {
    if (!token || privacyBusy) return;
    setPrivacyBusy(true);
    setComingSoon("");
    try {
      await chatApi.promoteMember(conversation.id, member.member_id, token);
      await load();
    } catch (issue) {
      setComingSoon(
        issue instanceof Error ? issue.message : "Could not promote member.",
      );
    } finally {
      setPrivacyBusy(false);
    }
  }

  return (
    <>
      <aside
        className="flex h-full w-full shrink-0 flex-col border-l border-[color:var(--chat-sidebar-header)] bg-[var(--chat-sidebar)] shadow-xl transition-transform duration-200 ease-out max-md:fixed max-md:inset-0 max-md:z-50 md:relative md:w-[min(100%,400px)]"
        aria-label={isGroup ? "Group info" : "Contact info"}
      >
        <header
          className="flex shrink-0 items-center gap-2 border-b border-[color:var(--chat-sidebar-header)] bg-[var(--chat-sidebar-header)] px-3 py-3"
        >
          <IconButton label="Close details" onClick={onClose}>
            <X className={iconSize} />
          </IconButton>
          <h2 className="text-base font-semibold text-aurora-text">
            {isGroup ? "Group info" : "Contact info"}
          </h2>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {loading && (
            <p role="status" className="p-6 text-sm text-aurora-muted">
              Loading…
            </p>
          )}
          <AlertBanner message={error} />
          <AlertBanner message={privacyError} />

          <div className="flex flex-col items-center px-6 pb-6 pt-8 text-center">
            <Avatar
              name={title}
              mediaId={avatarId}
              size="lg"
              className="!size-32 !text-3xl"
            />
            <p className="mt-4 text-xl font-semibold text-aurora-text">{title}</p>
            <p className="mt-2 max-w-xs text-sm text-aurora-muted">{about}</p>
            {contact?.phone_display && (
              <p className="mt-2 text-sm text-aurora-text">
                {contact.phone_display}
              </p>
            )}
            {contact?.matched_user && (
              <p className="mt-1 text-xs text-aurora-muted">
                GlobalChat · {contact.matched_user.display_name}
                {contact.matched_user.phone_verified ? " · Verified" : ""}
              </p>
            )}

            <div className="mt-6 flex flex-wrap justify-center gap-4">
              {onSearchInChat && (
                <button
                  type="button"
                  onClick={() => {
                    onSearchInChat();
                    onClose();
                  }}
                  className="flex flex-col items-center gap-1.5 text-xs text-aurora-muted transition-colors hover:text-[var(--chat-accent)]"
                >
                  <span
                    className="grid size-11 place-items-center rounded-full bg-[var(--chat-composer-bg)] text-aurora-text"
                  >
                    <Search className={iconSize} aria-hidden />
                  </span>
                  Search
                </button>
              )}
            </div>
          </div>

          <section className="border-t border-[color:var(--chat-sidebar-header)] px-4 py-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-aurora-muted">
              Media, links and docs
            </h3>
            <div
              className="mt-3 flex gap-2"
              role="tablist"
              aria-label="Shared content filters"
            >
              {(
                [
                  ["media", "Media", ImageIcon],
                  ["docs", "Docs", FileText],
                  ["links", "Links", Link2],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={mediaTab === id}
                  onClick={() => setMediaTab(id)}
                  className={`flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-medium transition-colors ${
                    mediaTab === id
                      ? "bg-[var(--chat-accent)] text-white"
                      : "bg-[var(--chat-composer-bg)] text-aurora-muted"
                  }`}
                >
                  <Icon className="size-3.5 shrink-0" aria-hidden />
                  {label}
                </button>
              ))}
            </div>
            <div className="mt-3" role="tabpanel">
              {mediaTab === "media" && (
                <>
                  {images.length + videos.length === 0 && (
                    <p className="text-sm text-aurora-muted">
                      No photos or videos in loaded history.
                    </p>
                  )}
                  <div className="grid grid-cols-3 gap-1">
                    {[...images, ...videos].slice(0, 12).map(({ attachment }) =>
                      token && attachment.media_type === "image" ? (
                        <SharedThumb
                          key={attachment.media_id}
                          token={token}
                          attachment={attachment}
                        />
                      ) : token ? (
                        <div
                          key={attachment.media_id}
                          className="col-span-3 rounded-lg bg-[var(--chat-composer-bg)] p-2"
                        >
                          <MediaContent
                            inBubble
                            attachment={attachment}
                            token={token}
                          />
                        </div>
                      ) : null,
                    )}
                  </div>
                  {audios.length > 0 && token && (
                    <ul className="mt-3 space-y-2">
                      {audios.map(({ attachment }) => (
                        <li key={attachment.media_id}>
                          <MediaContent
                            inBubble
                            attachment={attachment}
                            token={token}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
              {mediaTab === "docs" && (
                <>
                  {docs.length === 0 ? (
                    <p className="text-sm text-aurora-muted">
                      No documents in loaded history.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {docs.map(({ attachment }) =>
                        token ? (
                          <li key={attachment.media_id}>
                            <MediaContent
                              inBubble
                              attachment={attachment}
                              token={token}
                            />
                          </li>
                        ) : null,
                      )}
                    </ul>
                  )}
                </>
              )}
              {mediaTab === "links" && (
                <>
                  {links.length === 0 ? (
                    <p className="text-sm text-aurora-muted">
                      No links in loaded messages.
                    </p>
                  ) : (
                    <ul className="space-y-2 text-sm">
                      {links.slice(0, 20).map((row) => (
                        <li key={`${row.messageId}-${row.url}`}>
                          <a
                            href={row.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="break-all text-[var(--chat-accent)] underline"
                          >
                            {row.url}
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!oldestSequence || historyLoading}
                onClick={() => void loadOlderHistory()}
                className="rounded-full bg-[var(--chat-composer-bg)] px-3 py-1 text-xs font-medium text-[var(--chat-accent)] disabled:opacity-50"
              >
                {historyLoading ? "Loading…" : "Load more from chat history"}
              </button>
              <p className="text-[11px] text-aurora-muted">
                {history.length} messages scanned for media.
              </p>
            </div>
          </section>

          {isGroup && (
            <section className="border-t border-[color:var(--chat-sidebar-header)] px-4 py-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-aurora-text">
                  <Users className={iconSize} aria-hidden />
                  {members.length || conversation.member_count} members
                </h3>
                <button
                  type="button"
                  className="text-xs font-medium text-[var(--chat-accent)] disabled:opacity-50"
                  disabled={!isPersonal || addCandidates.length === 0}
                  onClick={() => setAddOpen(true)}
                >
                  <UserPlus className="inline size-3.5 mr-1" aria-hidden />
                  Add
                </button>
              </div>
              <ul className="mt-3 space-y-1">
                {members.map((member) => (
                  <li
                    key={member.member_id}
                    className="flex items-center justify-between gap-2 rounded-lg px-2 py-2 hover:bg-[var(--chat-list-hover)]"
                  >
                    <span className="min-w-0 truncate text-sm text-aurora-text">
                      {memberLabel(member)}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <span className="text-[10px] font-semibold uppercase text-aurora-muted">
                        {member.role}
                      </span>
                      {member.role === "MEMBER" && (
                        <button
                          type="button"
                          className="text-[10px] font-medium text-[var(--chat-accent)]"
                          onClick={() => void promoteGroupMember(member)}
                        >
                          Promote
                        </button>
                      )}
                      <button
                        type="button"
                        className="text-[10px] font-medium text-rose-600"
                        onClick={() => void removeGroupMember(member)}
                      >
                        Remove
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {comingSoon && (
                <p role="status" className="mt-2 text-xs text-aurora-muted">
                  {comingSoon}
                </p>
              )}
            </section>
          )}

          <ChatThemePicker conversationId={conversation.id} />

          <section className="border-t border-[color:var(--chat-sidebar-header)] px-4 py-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-aurora-muted">
              Disappearing messages
            </h3>
            <p className="mt-1 text-xs text-aurora-muted">
              New messages expire on the server after this timer (maximum 5 calendar months). Already-sent messages keep their original expiry. Groups require admin permission.
            </p>
            <select
              className="mt-3 w-full rounded-lg border border-aurora-border bg-aurora-surface px-2 py-2 text-sm"
              aria-label="Disappearing messages"
              value={String(detail?.disappear_after_seconds ?? conversation.disappear_after_seconds ?? "")}
              disabled={!token || privacyBusy}
              onChange={(event) => {
                const raw = event.target.value;
                if (!token || raw === "") return;
                const seconds = Number(raw);
                setPrivacyBusy(true);
                void chatApi
                  .setDisappearing(conversation.id, seconds, token)
                  .then((row) => setDetail(row))
                  .catch((issue) =>
                    setPrivacyError(
                      issue instanceof Error ? issue.message : "Could not update disappearing messages.",
                    ),
                  )
                  .finally(() => setPrivacyBusy(false));
              }}
            >
              {(detail?.disappear_after_seconds ?? conversation.disappear_after_seconds) == null && (
                <option value="">Not set — choose a timer</option>
              )}
              {DISAPPEAR_OPTIONS.map((row) => (
                <option key={row.label} value={row.seconds}>
                  {row.label}
                </option>
              ))}
            </select>
            <p className="mt-2 text-xs text-aurora-muted">
              Current: {disappearLabel(detail?.disappear_after_seconds ?? conversation.disappear_after_seconds)}
            </p>
            {hasChatLockPin() && (
              <button
                type="button"
                className="mt-3 text-sm font-medium text-[var(--chat-accent)]"
                onClick={() => {
                  if (chatLocked) unlockChat(conversation.id);
                  else lockChat(conversation.id);
                  setChatLocked(!chatLocked);
                }}
              >
                {chatLocked ? "Unlock this chat" : "Lock this chat"}
              </button>
            )}
          </section>

          <section className="border-t border-[color:var(--chat-sidebar-header)] px-4 py-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-aurora-muted">
              Privacy
            </h3>
            <div className="mt-3 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <BellOff className={`${iconSize} mt-0.5 text-aurora-muted`} />
                  <div>
                    <p className="text-sm font-medium text-aurora-text">
                      Mute notifications
                    </p>
                    <p className="text-xs text-aurora-muted">
                      Silence alerts for this chat
                    </p>
                  </div>
                </div>
                <Switch
                  label="Mute notifications"
                  checked={muted}
                  disabled={!token || privacyBusy}
                  onChange={(next) => void toggleMute(next)}
                />
              </div>
              {!isGroup && contact?.matched_user && (
                <button
                  type="button"
                  disabled={!token || blockBusy}
                  onClick={() => setBlockConfirm(true)}
                  className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm text-rose-600 transition-colors hover:bg-rose-50 dark:hover:bg-rose-950/30"
                >
                  <ShieldBan className={iconSize} aria-hidden />
                  Block contact
                </button>
              )}
            </div>
          </section>
        </div>
      </aside>
      {addOpen && (
        <div
          role="dialog"
          aria-labelledby="add-member-title"
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 p-4 sm:items-center"
        >
          <div
            className="flex max-h-[70vh] w-full max-w-md flex-col rounded-2xl bg-aurora-surface shadow-xl"
          >
            <header className="border-b border-aurora-border px-4 py-3">
              <h2 id="add-member-title" className="font-semibold">
                Add member
              </h2>
            </header>
            <ul className="flex-1 overflow-y-auto">
              {addCandidates.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    disabled={addBusy}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-aurora-surface-alt disabled:opacity-50"
                    onClick={() => void addMemberFromContact(row)}
                  >
                    <span className="font-medium">{contactTitle(row)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <footer className="border-t border-aurora-border p-3">
              <button
                type="button"
                className="w-full rounded-xl py-2 text-sm font-medium text-aurora-muted"
                onClick={() => setAddOpen(false)}
              >
                Cancel
              </button>
            </footer>
          </div>
        </div>
      )}
      {blockConfirm && (
        <ConfirmDialog
          title="Block this contact?"
          busy={blockBusy}
          onCancel={() => setBlockConfirm(false)}
          onConfirm={() => void blockContact()}
        >
          They will not be able to message you on GlobalChat.
        </ConfirmDialog>
      )}
    </>
  );
}

export function SharedThumb({ attachment, token }: { attachment: Attachment; token: string }) {
  return <div className="min-w-0 rounded-md bg-[var(--chat-composer-bg)] p-2"><MediaContent attachment={attachment} token={token} /></div>;
}
