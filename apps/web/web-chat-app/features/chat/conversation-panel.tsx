"use client";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

import {
  KeyboardEvent,
  ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Check,
  CheckCheck,
  ChevronLeft,
  Copy,
  Forward,
  Info,
  Pencil,
  Phone,
  Reply,
  Search,
  Send,
  Share2,
  Smile,
  Trash2,
  Video,
  X,
} from "lucide-react";
import type { Contact } from "@/features/contacts/api";
import { contactsApi } from "@/features/contacts/api";
import { contactTitle } from "@/features/contacts/use-contacts";
import { Avatar } from "@/components/ui/avatar";
import { SearchField } from "@/components/ui/search-field";
import { AlertBanner } from "@/components/ui/alert-banner";
import { IconButton, iconSize } from "@/components/ui/icon-button";
import { OverflowMenu } from "@/components/ui/overflow-menu";
import { MessageHoverActions } from "./message-hover-actions";
import { VirtualMessageHistory, type MessageHistoryHandle } from "./virtual-message-history";
import { AttachmentComposer } from "@/features/media/attachment-composer";
import { MediaContent } from "@/features/media/media-content";
import { EncryptedMediaContent } from "@/features/media/encrypted-media-content";
import { isEncryptedAttachmentMeta, type EncryptedAttachmentMeta } from "@/lib/e2ee/attachment-crypto";
import { downloadMedia, type Attachment } from "@/features/media/api";
import {
  chatApi,
  ChatMessage,
  Conversation,
  ConversationMemberRow,
  MessageReactionRow,
  RealtimeFrame,
} from "./api";
import {
  formatDateSeparator,
  formatMessageTime,
  messageKey,
  messagesGrouped,
  mergeMessageLists,
  realtimeMessage,
} from "./message-utils";
import {
  headerStatusLine,
  typingLabel as formatTypingLabel,
  type PresenceSnapshot,
} from "./presence-status";
import { rememberListPreview } from "./conversation-preview-cache";
import { formatListPreview } from "./message-preview";
import {
  getDeviceId,
  getIdentityId,
} from "@/lib/auth/session";
import { fanOutGroupSenderKeyDistribution } from "@/lib/e2ee/group-distribution";
import { useE2eeBootstrap } from "@/features/e2ee/use-e2ee-bootstrap";
import {
  E2EE_BOOTSTRAP_ERROR,
  E2EE_MISSING_DEVICE_CLAIM,
  E2EE_UNAVAILABLE_DETAIL,
} from "@/lib/e2ee/messages";
import {
  decryptChatMessage,
  E2EE_ENCRYPTED_MEDIA_TEXT,
  E2EE_UNAVAILABLE_TEXT,
  getE2eeStatus,
  processSenderKeyDistribution,
  sendE2eeTextMessage,
} from "@/lib/e2ee/runtime";
import {
  APPEARANCE_EVENT,
  applyChatAppearance,
} from "@/lib/appearance/store";
import { ChatLockGate } from "@/features/privacy/chat-lock-gate";
import { isAbortError, safeAbort } from "@/workspace/lib/api/abort";
import {
  countIncomingAfter,
  firstMessageAfterSequence,
  isNearBottom,
  isNearTop,
  lastReadSequenceFromUnread,
  resolveIncomingScroll,
  shouldLoadOlderHistory,
} from "./chat-scroll";
import { ChatScrollNav } from "./chat-scroll-nav";
import {
  placeCaretAtEnd,
  shouldRestoreComposerFocus,
} from "./composer-focus";

const QUICK_EMOJIS = ["😀", "😂", "❤️", "👍", "🙏", "😢", "🎉", "🔥"];
const REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

function reactionSummary(
  reactions: MessageReactionRow[] | undefined,
  selfMemberId: string | null,
) {
  const map = new Map<string, { count: number; mine: boolean }>();
  for (const row of reactions ?? []) {
    const prev = map.get(row.reaction) ?? { count: 0, mine: false };
    map.set(row.reaction, {
      count: prev.count + 1,
      mine: prev.mine || row.member_id === selfMemberId,
    });
  }
  return [...map.entries()].map(([emoji, data]) => ({ emoji, ...data }));
}

function memberLabels(
  members: ConversationMemberRow[],
  contacts: Contact[],
): Record<string, string> {
  const byUser = new Map<string, string>();
  for (const contact of contacts ?? []) {
    if (contact.matched_user) {
      byUser.set(contact.matched_user.user_id, contactTitle(contact));
    }
  }
  const labels: Record<string, string> = {};
  for (const member of members ?? []) {
    labels[member.member_id] =
      (member.user_id && byUser.get(member.user_id)) ||
      `Member ${member.member_id.slice(0, 8)}`;
  }
  return labels;
}

export function ConversationPanel({
  conversation,
  conversations,
  token,
  memberId,
  socket,
  socketGeneration,
  connection = "Connected",
  onBack,
  onOpenProfile,
  profileAside,
  registerSearchOpener,
}: {
  conversation: Conversation;
  conversations: Conversation[];
  token: string | null;
  memberId: string | null;
  socket: React.MutableRefObject<WebSocket | null>;
  socketGeneration: number;
  connection?: string;
  onBack: () => void;
  onOpenProfile?: () => void;
  profileAside?: ReactNode;
  registerSearchOpener?: (open: () => void) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const apply = () => applyChatAppearance(conversation.id, scroller.current);
    apply();
    window.addEventListener(APPEARANCE_EVENT, apply);
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    media?.addEventListener?.("change", apply);
    return () => {
      window.removeEventListener(APPEARANCE_EVENT, apply);
      media?.removeEventListener?.("change", apply);
    };
  }, [conversation.id]);
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const nearBottom = useRef(true);
  const previousLatest = useRef(0);
  const unreadLastReadSeq = useRef<number | null>(null);
  const separatorBeforeIdRef = useRef<string | null>(null);
  const scrollContent = useRef<HTMLDivElement>(null);
  const historyView = useRef<MessageHistoryHandle>(null);
  const [atTop, setAtTop] = useState(true);
  const [atBottom, setAtBottom] = useState(true);
  const [pendingNewCount, setPendingNewCount] = useState(0);
  const [firstNewId, setFirstNewId] = useState<string | null>(null);
  const [separatorBeforeId, setSeparatorBeforeId] = useState<string | null>(
    null,
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const loadingOlderRef = useRef(false);
  const [historyComplete, setHistoryComplete] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ChatMessage | null>(null);
  const [deleteScope, setDeleteScope] = useState<"me" | "everyone">("me");
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionStatus, setActionStatus] = useState("");
  const [receiptError, setReceiptError] = useState("");
  const [forwardingMessage, setForwardingMessage] = useState<ChatMessage | null>(
    null,
  );
  const [forwarding, setForwarding] = useState(false);
  const [typers, setTypers] = useState<Record<string, number>>({});
  const [searchOpen, setSearchOpen] = useState(false);
  const [messageSearch, setMessageSearch] = useState("");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [callNotice, setCallNotice] = useState("");
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [infoMessage, setInfoMessage] = useState<ChatMessage | null>(null);
  const [infoLoading, setInfoLoading] = useState(false);
  const [reactingId, setReactingId] = useState<string | null>(null);
  const [members, setMembers] = useState<ConversationMemberRow[]>([]);
  const [contactRows, setContactRows] = useState<Contact[]>([]);
  const [presence, setPresence] = useState<PresenceSnapshot | null>(null);
  const [presenceSource, setPresenceSource] = useState<{ identityId: string; generation: number } | null>(null);
  const typingLastSent = useRef(0);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readSequence = useRef(0);
  const readInFlight = useRef(new Set<number>());
  const historyInFlight = useRef(false);
  const historySeq = useRef(0);
  const historyAbort = useRef<AbortController | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const emojiRoot = useRef<HTMLDivElement>(null);
  const identityId = getIdentityId();
  const deviceId = getDeviceId();
  const e2eeBootstrap = useE2eeBootstrap(Boolean(token));
  const e2eeSetupBanner =
    token && !deviceId
      ? E2EE_MISSING_DEVICE_CLAIM
      : token && e2eeBootstrap === "error"
        ? E2EE_BOOTSTRAP_ERROR
        : "";
  const [decrypted, setDecrypted] = useState<
    Record<
      string,
      {
        body?: string;
        failed?: boolean;
        code?: "missing_keys" | "failed";
        encryptedMedia?: boolean;
        media?: EncryptedAttachmentMeta;
        loading?: boolean;
      }
    >
  >({});

  const merge = useCallback(
    (rows: ChatMessage[]) =>
      setMessages((current) => mergeMessageLists(current, rows)),
    [],
  );
  const decryptingIds = useRef(new Set<string>());
  const retryDecrypt = useCallback((messageId: string) => {
    decryptingIds.current.delete(messageId);
    setDecrypted((current) => {
      const next = { ...current };
      delete next[messageId];
      return next;
    });
  }, []);
  const load = useCallback(
    async (before?: number, after?: number) => {
      if (!token) return;
      if ((before || after) && historyInFlight.current) return;
      const seq = ++historySeq.current;
      safeAbort(historyAbort.current);
      const request = new AbortController();
      historyAbort.current = request;
      historyInFlight.current = true;
      if (!before && !after) setLoading(true);
      try {
        const rows = await chatApi.listMessages(
          conversation.id,
          token,
          before,
          after,
          request.signal,
        );
        if (seq !== historySeq.current) return;
        if (rows.length < 50 && !after) setHistoryComplete(true);
        merge(rows);
        return rows;
      } catch (issue) {
        if (seq !== historySeq.current || isAbortError(issue)) return;
        setError(
          issue instanceof Error ? issue.message : "Unable to load messages.",
        );
      } finally {
        if (seq === historySeq.current) {
          historyInFlight.current = false;
          setLoading(false);
        }
      }
    },
    [conversation.id, merge, token],
  );

  const messageDisplayText = useCallback(
    (message: ChatMessage): string | null => {
      if (message.deleted_at) return null;
      if (message.type === "E2EE" || message.e2ee) {
        const row = decrypted[message.id];
        if (row?.encryptedMedia) return E2EE_ENCRYPTED_MEDIA_TEXT;
        if (row?.body) return row.body;
        if (row?.failed) return E2EE_UNAVAILABLE_TEXT;
        return "…";
      }
      return message.text;
    },
    [decrypted],
  );

  useEffect(() => {
    if (!token || !identityId || !deviceId) return;
    for (const message of messages) {
      if (message.hidden_for_me || message.deleted_at || (message.type !== "E2EE" && !message.e2ee)) {
        continue;
      }
      if (decryptingIds.current.has(message.id)) continue;
      const existing = decrypted[message.id];
      if (existing?.body || existing?.encryptedMedia || existing?.failed) continue;
      decryptingIds.current.add(message.id);
      void decryptChatMessage(message, token, identityId, deviceId).then(
        (outcome) => {
          setDecrypted((current) => {
            const prior = current[message.id];
            if ((prior?.body || prior?.encryptedMedia) && !outcome.ok) {
              return current;
            }
            return {
              ...current,
              [message.id]: outcome.ok
                ? {
                    body: outcome.encryptedMedia
                      ? undefined
                      : outcome.body,
                    encryptedMedia: outcome.encryptedMedia,
                    media: isEncryptedAttachmentMeta(outcome.media)
                      ? outcome.media
                      : undefined,
                  }
                : {
                    failed: true,
                    code:
                      outcome.code === "not_encrypted"
                        ? "failed"
                        : outcome.code,
                  },
            };
          });
        },
        (issue: unknown) => {
          decryptingIds.current.delete(message.id);
          if (isAbortError(issue)) return;
          setDecrypted((current) => ({
            ...current,
            [message.id]: { failed: true, code: "failed" },
          }));
          setError("An encrypted message could not be opened on this device.");
        },
      );
    }
  }, [decrypted, messages, token, identityId, deviceId]);

  const markReadThrough = useCallback(
    async (sequence: number) => {
      if (
        !token ||
        sequence <= readSequence.current ||
        readInFlight.current.has(sequence)
      )
        return;
      readInFlight.current.add(sequence);
      try {
        await chatApi.markDelivered(conversation.id, sequence, token);
        await chatApi.markRead(conversation.id, sequence, token);
        readSequence.current = Math.max(readSequence.current, sequence);
        setReceiptError("");
      } catch {
        setReceiptError(
          "Unread messages could not be marked as read. Please retry.",
        );
      } finally {
        readInFlight.current.delete(sequence);
      }
    },
    [conversation.id, token],
  );

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const initialUnreadSequence = useEffectEvent(() => lastReadSequenceFromUnread(
    conversation.last_message_sequence,
    conversation.unread_count,
  ));
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setMessages([]);
      setDecrypted({});
      decryptingIds.current.clear();
      setError("");
      setReplyTo(null);
      setEditing(null);
      setHistoryComplete(false);
      previousLatest.current = 0;
      nearBottom.current = true;
      setAtTop(true);
      setAtBottom(true);
      setPendingNewCount(0);
      setFirstNewId(null);
      setSeparatorBeforeId(null);
      separatorBeforeIdRef.current = null;
      readSequence.current = 0;
      unreadLastReadSeq.current = initialUnreadSequence();
      void load();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      historySeq.current += 1;
      historyInFlight.current = false;
      safeAbort(historyAbort.current);
      historyAbort.current = null;
    };
  }, [load]);

  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);
  useEffect(() => {
    if (!socketGeneration) return;
    let active = true;
    let after = messagesRef.current.reduce(
      (max, row) => Math.max(max, row.sequence || 0),
      0,
    );
    if (after > 0) {
      void (async () => {
        while (active) {
          const rows = await loadRef.current(undefined, after);
          if (!active || !rows || rows.length < 50) return;
          const next = rows.reduce(
            (max, row) => Math.max(max, row.sequence || 0),
            after,
          );
          if (next <= after) return;
          after = next;
        }
      })();
    }
    return () => {
      active = false;
    };
  }, [socketGeneration]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    void (async () => {
      try {
        const [memberRows, contactPage] = await Promise.all([
          chatApi.listMembers(conversation.id, token),
          contactsApi.list(),
        ]);
        if (!active) return;
        setMembers(Array.isArray(memberRows) ? memberRows : []);
        setContactRows(contactPage?.items ?? []);
      } catch {
        if (active) {
          setMembers([]);
          setContactRows([]);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [conversation.id, token]);

  const memberNameById = useMemo(
    () => memberLabels(members, contactRows),
    [members, contactRows],
  );
  const peerUserId = useMemo(() => {
    if (conversation.type !== "DIRECT") return null;
    const other = members.find(
      (member) => member.user_id && member.user_id !== identityId,
    );
    return other?.user_id ?? null;
  }, [conversation.type, identityId, members]);
  const peerUserIdRef = useRef<string | null>(null);
  useEffect(() => {
    peerUserIdRef.current = peerUserId;
  }, [peerUserId]);

  useEffect(() => {
    const last = messages[messages.length - 1];
    if (!last) return;
    const decryptedRow = decrypted[last.id];
    const pending =
      (last.type === "E2EE" || last.e2ee) &&
      !last.deleted_at &&
      !decryptedRow?.body &&
      !decryptedRow?.encryptedMedia &&
      !decryptedRow?.failed;
    if (pending) return;
    const mine = last.sender_member_id === memberId;
    rememberListPreview({
      conversationId: conversation.id,
      sequence: last.sequence,
      preview: formatListPreview({
        type: last.type,
        text: last.text,
        deleted: Boolean(last.deleted_at),
        localBody: decryptedRow?.body ?? last.text,
        localFailed: Boolean(decryptedRow?.failed),
        encryptedMedia: Boolean(decryptedRow?.encryptedMedia),
        mediaType:
          decryptedRow?.media?.media_type ?? last.attachment?.media_type,
        fromSelf: mine,
        group: conversation.type === "GROUP",
        senderLabel: memberNameById[last.sender_member_id],
        disappearing: Boolean(conversation.disappear_after_seconds),
      }),
      outgoing: mine,
      status: last.status,
    });
  }, [
    conversation.disappear_after_seconds,
    conversation.id,
    conversation.type,
    decrypted,
    memberId,
    memberNameById,
    messages,
  ]);

  const replaceMessage = useCallback((row: ChatMessage) => {
    setMessages((current) =>
      mergeMessageLists(current, [row]),
    );
  }, []);

  const refreshMessage = useCallback(
    async (messageId: string) => {
      if (!token) return;
      try {
        replaceMessage(await chatApi.getMessage(messageId, token));
      } catch {
        void load();
      }
    },
    [load, replaceMessage, token],
  );
  useEffect(() => {
    const current = socket.current;
    if (!current) return;
    const handler = (event: MessageEvent) => {
      try {
        const frame = JSON.parse(event.data) as RealtimeFrame;
        if (frame.type === "presence.snapshot.v1") {
          const target = peerUserIdRef.current;
          const row = frame.identities?.find(
            (item) => item.identity_id === target,
          );
          if (row) setPresence(row);
          setPresenceSource({ identityId: target ?? "", generation: socketGeneration });
          return;
        }
        if (frame.type === "presence.updated.v1") {
          const target = peerUserIdRef.current;
          const watchedId = frame.payload?.identity_id;
          if (!target || watchedId !== target) return;
          setPresence({
            identity_id: watchedId,
            online: Boolean(frame.payload?.online),
            last_seen_at: frame.payload?.last_seen_at ?? null,
          });
          setPresenceSource({ identityId: target, generation: socketGeneration });
          return;
        }
        const payload = frame.payload;
        if (!payload || payload.conversation_id !== conversation.id) return;
        if (frame.type === "typing.updated.v1" && payload.member_id) {
          const member = payload.member_id;
          const expiry = Date.parse(payload.expires_at || "");
          setTypers((current) => {
            if (payload.active && expiry > Date.now() && current[member] === expiry) return current;
            if ((!payload.active || expiry <= Date.now()) && !(member in current)) return current;
            const next = { ...current };
            if (payload.active && expiry > Date.now()) next[member] = expiry;
            else delete next[member];
            return next;
          });
          return;
        }
        if (
          frame.type === "message.created.v1" ||
          frame.type === "message.edited.v1"
        )
          merge([realtimeMessage(payload)]);
        if (frame.type === "message.deleted.v1")
          setMessages((rows) =>
            rows.map((row) =>
              row.id === (payload.message_id ?? payload.id)
                ? realtimeMessage(payload)
                : row,
            ),
          );
        if (
          (frame.type === "message.delivered.v1" ||
            frame.type === "message.read.v1") &&
          payload.sequence &&
          payload.member_id !== memberId
        )
          setMessages((rows) =>
            rows.map((row) =>
              row.sender_member_id === memberId &&
              row.sequence <= payload.sequence
                ? {
                    ...row,
                    status:
                      frame.type === "message.read.v1" ? "READ" : "DELIVERED",
                  }
                : row,
            ),
          );
        if (
          frame.type === "message.reaction_added.v1" ||
          frame.type === "message.reaction_removed.v1"
        ) {
          const messageId = payload.message_id ?? payload.id;
          if (messageId) void refreshMessage(messageId);
        }
        if (
          frame.type === "e2ee.sender_key_distribution.v1" &&
          token &&
          identityId &&
          deviceId
        ) {
          const map = frame.payload as Record<string, unknown> | undefined;
          const target = map?.target_device_id as string | undefined;
          if (!target || target === deviceId) {
            void processSenderKeyDistribution({
            senderUserId: String(map?.sender_user_id ?? ""),
            senderBackendDeviceId: String(map?.sender_device_id ?? ""),
            distributionId: String(map?.distribution_id ?? ""),
            messageType: Number(map?.message_type),
            ciphertextB64: String(map?.ciphertext ?? ""),
            backendDeviceId: deviceId,
            token,
            identityId,
          }).then(() => {
            decryptingIds.current.clear();
            setDecrypted((current) => {
              const next = { ...current };
              for (const id of Object.keys(next)) {
                if (next[id]?.failed && next[id]?.code !== "missing_keys") {
                  delete next[id];
                }
              }
              return next;
            });
          }).catch((issue: unknown) => {
            if (!isAbortError(issue))
              setError("An encrypted group update could not be processed.");
          });
          }
        }
      } catch (issue) {
        if (!isAbortError(issue))
          setError("A realtime message could not be processed. Refresh to resync.");
      }
    };
    current.addEventListener("message", handler);
    return () => current.removeEventListener("message", handler);
  }, [
    conversation.id,
    deviceId,
    identityId,
    memberId,
    merge,
    refreshMessage,
    socket,
    socketGeneration,
    token,
  ]);
  useEffect(() => {
    if (conversation.type !== "DIRECT" || !peerUserId) {
      return;
    }
    const ws = socket.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(
      JSON.stringify({
        version: 1,
        type: "presence.subscribe",
        identity_ids: [peerUserId],
      }),
    );
  }, [conversation.type, peerUserId, socket, socketGeneration]);
  useEffect(() => {
    const expiries = Object.values(typers);
    if (!expiries.length) return;
    const timer = setTimeout(
      () =>
        setTypers((current) =>
          Object.fromEntries(
            Object.entries(current).filter(([, expiry]) => expiry > Date.now()),
          ),
        ),
      Math.max(0, Math.min(...expiries) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [typers]);
  useEffect(
    () => () => {
      if (typingTimer.current) clearTimeout(typingTimer.current);
      if (socket.current?.readyState === WebSocket.OPEN)
        socket.current.send(
          JSON.stringify({
            version: 1,
            type: "typing.stop",
            conversation_id: conversation.id,
          }),
        );
    },
    [conversation.id, socket],
  );
  useEffect(() => {
    registerSearchOpener?.(() => {
      setSearchOpen(true);
      setMessageSearch("");
    });
  }, [registerSearchOpener]);

  useEffect(() => {
    if (!emojiOpen) return;
    const close = (event: MouseEvent) => {
      if (!emojiRoot.current?.contains(event.target as Node)) setEmojiOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [emojiOpen]);

  function notifyTyping(value: string, timestamp = 0) {
    const ws = socket.current;
    if (ws?.readyState !== WebSocket.OPEN) return;
    if (typingTimer.current) clearTimeout(typingTimer.current);
    if (!value.trim()) {
      if (typingLastSent.current) ws.send(JSON.stringify({ version: 1, type: "typing.stop", conversation_id: conversation.id }));
      typingLastSent.current = 0;
      typingTimer.current = null;
      return;
    }
    if (!typingLastSent.current || timestamp - typingLastSent.current > 3000) {
      ws.send(
        JSON.stringify({
          version: 1,
          type: "typing.start",
          conversation_id: conversation.id,
        }),
      );
      typingLastSent.current = timestamp;
    }
    typingTimer.current = setTimeout(() => {
      if (ws.readyState === WebSocket.OPEN)
        ws.send(
          JSON.stringify({
            version: 1,
            type: "typing.stop",
            conversation_id: conversation.id,
          }),
        );
      typingLastSent.current = 0;
      typingTimer.current = null;
    }, 3500);
  }
  async function send() {
    const text = draft.trim();
    if (!token || !text || sending) return;
    if (
      conversation.e2ee_required !== false &&
      !editing &&
      (getE2eeStatus() !== "ready" || !identityId || !deviceId)
    ) {
      setSendError(
        "End-to-end encryption is still setting up on this browser. Wait a moment and try again.",
      );
      return;
    }
    setSending(true);
    setSendError("");
    const clientMessageId = crypto.randomUUID();
    const active = document.activeElement;
    const restoreComposer = () => {
      if (!shouldRestoreComposerFocus(active, draftRef.current)) return;
      draftRef.current?.focus();
      if (draftRef.current) placeCaretAtEnd(draftRef.current);
    };
    try {
      if (editing) {
        const updated = await chatApi.editMessage(editing.id, text, token);
        replaceMessage(updated);
        setEditing(null);
        setDraft("");
        requestAnimationFrame(restoreComposer);
        return;
      }
      const created = conversation.e2ee_required === false
        ? await chatApi.sendMessage(
            conversation.id,
            text,
            clientMessageId,
            token,
            replyTo?.id,
          )
        : await sendE2eeTextMessage({
        token,
        identityId: identityId!,
        backendDeviceId: deviceId!,
        conversationId: conversation.id,
        isGroup: conversation.type === "GROUP",
        text,
        clientMessageId,
        replyToMessageId: replyTo?.id,
        replyPreview: replyTo
          ? messageDisplayText(replyTo) ?? undefined
          : undefined,
          });
      merge([created]);
      if (created.type === "E2EE" && created.id) {
        decryptingIds.current.add(created.id);
        if (created.client_message_id) {
          decryptingIds.current.add(created.client_message_id);
        }
        setDecrypted((current) => ({
          ...current,
          [created.id]: { body: text },
        }));
      }
      if (
        conversation.type === "GROUP" &&
        created.e2ee &&
        socket.current?.readyState === WebSocket.OPEN
      ) {
        fanOutGroupSenderKeyDistribution(
          conversation.id,
          created.e2ee,
          (frame) => socket.current?.send(JSON.stringify(frame)),
        );
      }
      setDraft("");
      notifyTyping("");
      setReplyTo(null);
      nearBottom.current = true;
      setAtBottom(true);
      setPendingNewCount(0);
      setFirstNewId(null);
      requestAnimationFrame(() => {
        historyView.current?.scrollToLatest();
        restoreComposer();
      });
    } catch (issue) {
      setSendError(
        issue instanceof Error
          ? issue.message
          : "Message was not sent. Try again.",
      );
      requestAnimationFrame(restoreComposer);
    } finally {
      setSending(false);
    }
  }

  const readScroller = useCallback(() => {
    const node = scroller.current;
    if (!node) return { scrollTop: 0, clientHeight: 0, scrollHeight: 0 };
    return {
      scrollTop: node.scrollTop,
      clientHeight: node.clientHeight,
      scrollHeight: node.scrollHeight,
    };
  }, []);

  const syncScrollFlags = useCallback(() => {
    const metrics = readScroller();
    nearBottom.current = isNearBottom(metrics);
    setAtTop(isNearTop(metrics));
    setAtBottom(isNearBottom(metrics));
    if (isNearBottom(metrics)) {
      setPendingNewCount(0);
      setFirstNewId(null);
      const latest = messagesRef.current.at(-1)?.sequence;
      if (latest) void markReadThrough(latest);
    }
  }, [markReadThrough, readScroller]);

  const jumpToLatest = useCallback(() => {
    const node = scroller.current;
    if (!node) return;
    nearBottom.current = true;
    setAtBottom(true);
    setPendingNewCount(0);
    setFirstNewId(null);
    historyView.current?.scrollToLatest();
    const latest = messagesRef.current.at(-1)?.sequence;
    if (latest) void markReadThrough(latest);
  }, [markReadThrough]);

  const jumpToFirstNew = useCallback(() => {
    const node = scroller.current;
    if (!node) return;
    const targetId =
      firstNewId ??
      firstMessageAfterSequence(
        messagesRef.current,
        unreadLastReadSeq.current,
      )?.id;
    if (!targetId) {
      jumpToLatest();
      return;
    }
    if (historyView.current?.scrollToMessage(targetId)) return;
    jumpToLatest();
  }, [firstNewId, jumpToLatest]);

  const loadOlder = useCallback(async () => {
    if (historyComplete || loading || loadingOlderRef.current) return;
    const oldestSeq = messagesRef.current[0]?.sequence;
    if (!oldestSeq) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    const node = scroller.current;
    let restoreScheduled = false;
    const finishLoading = () => {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    };
    try {
      const rows = await load(oldestSeq);
      if (!rows?.length || !node) return;
      restoreScheduled = true;
      requestAnimationFrame(() => {
        try {
          // TanStack anchors the existing message key across prepends and
          // corrects estimates as newly mounted rows are measured.
          syncScrollFlags();
        } finally {
          finishLoading();
        }
      });
    } finally {
      if (!restoreScheduled) finishLoading();
    }
  }, [historyComplete, load, loading, syncScrollFlags]);

  const handleScrollerScroll = useCallback(() => {
    const metrics = readScroller();
    syncScrollFlags();
    if (
      shouldLoadOlderHistory(
        metrics,
        loading || loadingOlder || historyInFlight.current,
        historyComplete,
      )
    ) {
      void loadOlder();
    }
  }, [
    historyComplete,
    loadOlder,
    loading,
    loadingOlder,
    readScroller,
    syncScrollFlags,
  ]);

  const scrollToOldest = useCallback(async () => {
    const node = scroller.current;
    if (!node) return;
    if (!historyComplete && !loading) {
      const oldestSeq = messagesRef.current[0]?.sequence;
      if (oldestSeq) await load(oldestSeq);
    }
    requestAnimationFrame(() => {
      node.scrollTo({ top: 0, behavior: "smooth" });
      syncScrollFlags();
    });
  }, [historyComplete, load, loading, syncScrollFlags]);

  const deleteMessage = useCallback(async (message: ChatMessage) => {
    if (!token || deleting) return;
    setDeleting(true);
    setActionError("");
    try {
      const tombstone = await chatApi.deleteMessage(message.id, token, deleteScope);
      replaceMessage(tombstone);
      setActionStatus("Message deleted.");
      setDeleteTarget(null);
    } catch (issue) {
      setActionError(
        issue instanceof Error ? issue.message : "Could not delete message.",
      );
    }
    finally { setDeleting(false); }
  }, [token, deleteScope, deleting, replaceMessage]);

  const toggleReaction = useCallback(async (message: ChatMessage, emoji: string) => {
    if (!token || message.deleted_at) return;
    setReactingId(message.id);
    setActionError("");
    try {
      const mine = (message.reactions ?? []).some(
        (row) => row.member_id === memberId && row.reaction === emoji,
      );
      if (mine) await chatApi.removeReaction(message.id, emoji, token);
      else await chatApi.addReaction(message.id, emoji, token);
      await refreshMessage(message.id);
    } catch (issue) {
      setActionError(
        issue instanceof Error ? issue.message : "Could not update reaction.",
      );
    } finally {
      setReactingId(null);
    }
  }, [token, memberId, refreshMessage]);

  const openMessageInfo = useCallback(async (message: ChatMessage) => {
    if (!token) return;
    setInfoMessage(message);
    setInfoLoading(true);
    try {
      setInfoMessage(await chatApi.getMessage(message.id, token));
    } catch {
      setActionError("Could not load message info.");
      setInfoMessage(null);
    } finally {
      setInfoLoading(false);
    }
  }, [token]);

  const startReply = useCallback((message: ChatMessage) => {
    setReplyTo(message);
    setEditing(null);
    draftRef.current?.focus();
  }, []);

  const startEdit = useCallback((message: ChatMessage) => {
    if (message.type === "E2EE" || message.e2ee) return;
    setEditing(message);
    setReplyTo(null);
    setDraft(message.text ?? "");
    draftRef.current?.focus();
  }, []);

  const copyMessage = useCallback(async (message: ChatMessage) => {
    const text =
      messageDisplayText(message) || message.attachment?.filename;
    setActionError("");
    setActionStatus("");
    if (!text) {
      setActionError("This message has no text to copy.");
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setActionStatus("Copied to clipboard.");
    } catch {
      setActionError(
        "Could not copy this message. Check clipboard permissions.",
      );
    }
  }, [messageDisplayText]);

  const shareMessage = useCallback(async (message: ChatMessage) => {
    setActionError("");
    setActionStatus("");
    const text =
      messageDisplayText(message) || message.attachment?.filename || "";
    try {
      if (message.attachment) {
        if (!token)
          throw new Error("Sign in again before sharing attachments.");
        if (!navigator.share || !navigator.canShare)
          throw new Error(
            "This browser cannot share files. Download the attachment to share it.",
          );
        if (message.attachment.size_bytes > 100 * 1024 * 1024)
          throw new Error(
            "This attachment is too large to share here. Download it first.",
          );
        const url = await downloadMedia(message.attachment.media_id, token);
        const response = await fetch(url);
        if (!response.ok)
          throw new Error(
            "The attachment could not be downloaded for sharing.",
          );
        const file = new File(
          [await response.blob()],
          message.attachment.filename,
          {
            type: message.attachment.mime_type,
          },
        );
        if (!navigator.canShare({ files: [file] }))
          throw new Error(
            "This browser cannot share this file type. Download it to share it.",
          );
        await navigator.share({
          title: conversation.title || "GlobalChat message",
          text: messageDisplayText(message) || undefined,
          files: [file],
        });
      } else if (navigator.share) {
        await navigator.share({
          title: conversation.title || "GlobalChat message",
          text,
        });
      } else {
        await navigator.clipboard.writeText(text);
        setActionStatus(
          "Sharing is not supported here. Message text copied instead.",
        );
      }
    } catch (issue) {
      if (issue instanceof DOMException && issue.name === "AbortError") return;
      setActionError(
        issue instanceof Error
          ? issue.message
          : "Could not share this message.",
      );
    }
  }, [token, conversation.title, messageDisplayText]);

  async function forwardMessage(message: ChatMessage, target: Conversation) {
    if (!token || forwarding) return;
    setForwarding(true);
    setActionError("");
    setActionStatus("");
    try {
      await chatApi.forwardMessage(target.id, message.id, token);
      setForwardingMessage(null);
      setActionStatus(`Forwarded to ${target.title || "conversation"}.`);
    } catch (issue) {
      setActionError(
        issue instanceof Error
          ? issue.message
          : "Could not forward this message.",
      );
    } finally {
      setForwarding(false);
    }
  }

  function insertEmoji(emoji: string) {
    const field = draftRef.current;
    if (!field) {
      setDraft((value) => value + emoji);
      return;
    }
    const start = field.selectionStart ?? draft.length;
    const end = field.selectionEnd ?? draft.length;
    const next = draft.slice(0, start) + emoji + draft.slice(end);
    setDraft(next);
    const caret = start + emoji.length;
    window.requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(caret, caret);
    });
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  }
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
    const latest = messages.at(-1)?.sequence ?? 0;
    if (latest > previousLatest.current && previousLatest.current > 0) {
      const incoming = countIncomingAfter(
        messages,
        previousLatest.current,
        memberId,
      );
      const action = resolveIncomingScroll(
        nearBottom.current,
        incoming.length,
      );
      if (action.autoScroll) {
        historyView.current?.scrollToLatest();
        setPendingNewCount(0);
        setFirstNewId(null);
        if (latest) void markReadThrough(latest);
      } else if (action.showBadge && incoming[0]) {
        setPendingNewCount((count) => count + incoming.length);
        setFirstNewId((current) => current ?? incoming[0].id);
        if (!separatorBeforeIdRef.current) {
          separatorBeforeIdRef.current = incoming[0].id;
          setSeparatorBeforeId(incoming[0].id);
        }
      }
    } else if (latest > 0 && nearBottom.current) {
      void markReadThrough(latest);
    }
    previousLatest.current = latest;
    if (unreadLastReadSeq.current != null && !separatorBeforeIdRef.current) {
      const firstUnread = firstMessageAfterSequence(
        messages,
        unreadLastReadSeq.current,
      );
      if (firstUnread) {
        separatorBeforeIdRef.current = firstUnread.id;
        setSeparatorBeforeId(firstUnread.id);
      }
    }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [markReadThrough, memberId, messages]);


  const visibleMessages = useMemo(
    () =>
      messages.filter(
        (row) =>
          !row.hidden_for_me && (!messageSearch.trim() ||
          (!row.deleted_at &&
            (messageDisplayText(row) ?? "")
              .toLowerCase()
              .includes(messageSearch.trim().toLowerCase()))),
      ),
    [messageDisplayText, messageSearch, messages],
  );
  const galleryImages = useMemo(
    () =>
      messages.flatMap((row) =>
        !row.hidden_for_me && row.type !== "E2EE" && row.attachment?.media_type === "image" && !row.deleted_at
          ? [row.attachment]
          : [],
      ),
    [messages],
  );
  const oldest = messages[0]?.sequence;
  const title = conversation.title || "Direct conversation";
  const isGroup = conversation.type === "GROUP";
  const currentPresence = presence?.identity_id === peerUserId && presenceSource?.generation === socketGeneration ? presence : null;
  const headerStatus = headerStatusLine({
    typingLabel: formatTypingLabel(
      Object.keys(typers),
      memberNameById,
      isGroup,
    ),
    isGroup,
    memberCount: conversation.member_count,
    connection,
    presence: currentPresence,
    presenceReady: isGroup || (presenceSource?.identityId === peerUserId && presenceSource?.generation === socketGeneration),
  });

  const forwardTargets = conversations.filter(
    (row) => row.id !== conversation.id,
  );

  const historyHeader = useMemo(() => (<>
            {oldest && !historyComplete && (
              <button
                type="button"
                disabled={loading || loadingOlder}
                aria-busy={loadingOlder}
                onClick={() => void loadOlder()}
                className="mx-auto mb-3 block rounded-full bg-[var(--chat-sidebar)] px-4 py-1.5 text-xs font-medium text-[var(--chat-accent)] shadow-sm disabled:cursor-wait disabled:opacity-70"
              >
                {loadingOlder ? "Loading older messages…" : "Load older messages"}
              </button>
            )}
            {loading && (
              <p
                role="status"
                className="py-8 text-center text-sm text-aurora-muted"
              >
                Loading messages…
              </p>
            )}
            <AlertBanner message={error} />
            <AlertBanner message={receiptError} />
            {e2eeSetupBanner ? (
              <AlertBanner message={e2eeSetupBanner} />
            ) : null}
            </>), [oldest, historyComplete, loading, loadingOlder, loadOlder, error, receiptError, e2eeSetupBanner]);

  const renderMessage = useCallback((row: ChatMessage, index: number) => {
              const prev = visibleMessages[index - 1];
              const next = visibleMessages[index + 1];
              const groupedWithPrev = messagesGrouped(prev, row);
              const groupedWithNext = messagesGrouped(row, next);
              const outgoing = row.sender_member_id === memberId;
              const dateLabel = formatDateSeparator(row.created_at);
              const showDate =
                Boolean(dateLabel) &&
                (!groupedWithPrev ||
                  new Date(row.created_at).toDateString() !==
                    new Date(prev.created_at).toDateString());
              return (
                <div
                  className="flow-root"
                  key={messageKey(row)}
                  data-message-id={row.id}
                >
                  {separatorBeforeId === row.id && (
                    <p
                      role="separator"
                      aria-label="Unread messages"
                      className="my-3 flex justify-center"
                    >
                      <span className="rounded-lg bg-[var(--chat-sidebar)]/90 px-3 py-1 text-[11px] font-medium uppercase tracking-wide text-[var(--chat-accent)] shadow-sm">
                        Unread messages
                      </span>
                    </p>
                  )}
                  {showDate && (
                    <p className="my-3 flex justify-center">
                      <span
                        className="rounded-lg bg-[var(--chat-sidebar)]/90 px-3 py-1 text-[11px] font-medium uppercase tracking-wide text-aurora-muted shadow-sm"
                      >
                        {dateLabel}
                      </span>
                    </p>
                  )}
                  <MessageBubble
                    message={row}
                    displayText={messageDisplayText(row)}
                    resolveText={messageDisplayText}
                    outgoing={outgoing}
                    groupedWithPrev={groupedWithPrev}
                    groupedWithNext={groupedWithNext}
                    token={token}
                    memberId={memberId}
                    senderName={
                      isGroup && !outgoing
                        ? memberNameById[row.sender_member_id]
                        : undefined
                    }
                    allMessages={messages}
                    galleryImages={galleryImages}
                    encryptedMedia={decrypted[row.id]?.media}
                    historicalDecrypt={
                      decrypted[row.id]?.failed &&
                      decrypted[row.id]?.code === "missing_keys"
                    }
                    onRetryDecrypt={() => retryDecrypt(row.id)}
                    reacting={reactingId === row.id}
                    onCopy={() => void copyMessage(row)}
                    onShare={() => void shareMessage(row)}
                    onForward={() => setForwardingMessage(row)}
                    onReply={() => startReply(row)}
                    onEdit={() => startEdit(row)}
                    onDelete={() => { setDeleteScope("me"); setDeleteTarget(row); }}
                    onInfo={() => void openMessageInfo(row)}
                    onReact={(emoji) => void toggleReaction(row, emoji)}
                  />
                </div>
              );
            }, [visibleMessages, memberId, separatorBeforeId, messageDisplayText, token, isGroup, memberNameById, messages, galleryImages, decrypted, retryDecrypt, reactingId, copyMessage, shareMessage, startReply, startEdit, openMessageInfo, toggleReaction]);

  return (
    <ChatLockGate conversationId={conversation.id}>
    <div className="relative flex min-h-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--chat-panel-bg)]">
        <header
          className="sticky top-0 z-20 flex shrink-0 items-center gap-2 border-b border-[color:var(--chat-sidebar-header)] bg-[var(--chat-sidebar-header)] px-2 py-2 sm:gap-3 sm:px-3"
        >
          <IconButton
            label="Back to conversations"
            onClick={onBack}
            className="text-aurora-text md:hidden"
          >
            <ChevronLeft className={iconSize} />
          </IconButton>
          <button
            type="button"
            onClick={onOpenProfile}
            disabled={!onOpenProfile}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-0.5 text-left transition-colors hover:bg-black/[0.04] focus-visible:outline-2 focus-visible:outline-[var(--chat-accent)] disabled:hover:bg-transparent dark:hover:bg-white/[0.04]"
          >
            <span className="relative shrink-0">
              <Avatar
                name={title}
                mediaId={conversation.avatar_media_id}
                size="md"
              />
              {currentPresence?.online && !isGroup && (
                <span
                  className="absolute bottom-0 right-0 size-2.5 rounded-full border-2 border-[var(--chat-sidebar-header)] bg-[#25d366]"
                  aria-hidden
                />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[16px] font-medium leading-tight text-aurora-text">
                {title}
              </span>
              {headerStatus.text ? (
                <span
                  className={`mt-0.5 block truncate text-[13px] leading-tight ${
                    headerStatus.tone === "typing"
                      ? "font-medium text-[var(--chat-accent)]"
                      : headerStatus.tone === "online"
                        ? "text-[var(--chat-accent)]"
                        : "text-aurora-muted"
                  }`}
                >
                  {headerStatus.text}
                </span>
              ) : null}
            </span>
          </button>
          <div className="flex shrink-0 items-center gap-0.5">
            <IconButton
              label="Voice call (coming soon)"
              onClick={() =>
                setCallNotice("Voice calls are coming soon to GlobalChat.")
              }
              className="text-aurora-muted hover:text-aurora-text"
            >
              <Phone className={iconSize} />
            </IconButton>
            <IconButton
              label="Video call (coming soon)"
              onClick={() =>
                setCallNotice("Video calls are coming soon to GlobalChat.")
              }
              className="text-aurora-muted hover:text-aurora-text"
            >
              <Video className={iconSize} />
            </IconButton>
            <IconButton
              label="Search messages"
              onClick={() => {
                setSearchOpen(!searchOpen);
                setMessageSearch("");
              }}
              className="text-aurora-muted hover:text-aurora-text"
            >
              <Search className={iconSize} />
            </IconButton>
            <OverflowMenu
              label="Conversation options"
              items={[
                {
                  id: "profile",
                  label: isGroup ? "Group info" : "Contact info",
                  onSelect: () => onOpenProfile?.(),
                },
                {
                  id: "search",
                  label: "Search messages",
                  onSelect: () => {
                    setSearchOpen(true);
                    setMessageSearch("");
                  },
                },
              ]}
            />
          </div>
        </header>
        {callNotice && (
          <p
            role="status"
            className="border-b border-[color:var(--chat-sidebar-header)] bg-[var(--chat-sidebar)] px-4 py-2 text-center text-xs text-aurora-muted"
          >
            {callNotice}
            <button
              type="button"
              className="ml-2 font-semibold text-[var(--chat-accent)]"
              onClick={() => setCallNotice("")}
            >
              Dismiss
            </button>
          </p>
        )}
        {searchOpen && (
          <div className="border-b border-[color:var(--chat-sidebar-header)] bg-[var(--chat-sidebar)] p-3">
            <SearchField
              label="Search loaded messages"
              value={messageSearch}
              onChange={setMessageSearch}
              inputClassName="rounded-lg border-transparent bg-[var(--chat-composer-bg)]"
            />
            <p role="status" className="mt-1 text-xs text-aurora-muted">
              {visibleMessages.length} matches in loaded messages. Load older
              messages to search more history.
            </p>
          </div>
        )}
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={(node) => {
              scroller.current = node;
              applyChatAppearance(conversation.id, node);
            }}
            onScroll={handleScrollerScroll}
            className={`chat-panel-wallpaper chat-message-scroll flex-1 overflow-y-auto px-3 py-2 sm:px-6 sm:py-4 ${
              !atTop || !atBottom || pendingNewCount > 0 ? "pb-14" : ""
            }`}
          >
            <div ref={scrollContent}>
            <VirtualMessageHistory ref={historyView} messages={visibleMessages} scroller={scroller} header={historyHeader}>{renderMessage}</VirtualMessageHistory>
            </div>
          </div>
          <ChatScrollNav
            showTop={!atTop}
            showLatest={!atBottom}
            pendingCount={pendingNewCount}
            onTop={() => void scrollToOldest()}
            onLatest={jumpToLatest}
            onFirstNew={jumpToFirstNew}
          />
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
          className="shrink-0 border-t border-[color:var(--chat-sidebar-header)] bg-[var(--chat-composer-bg)] px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4"
        >
          {replyTo && !editing && (
            <div
              className="mb-2 flex items-start gap-2 rounded-xl bg-[var(--chat-sidebar)] px-3 py-2 text-sm"
            >
              <Reply className={`${iconSize} mt-0.5 shrink-0 text-[var(--chat-accent)]`} />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[var(--chat-accent)]">
                  Reply
                </p>
                <p className="truncate text-aurora-muted">
                  {replyTo.deleted_at
                    ? "Deleted message"
                    : messageDisplayText(replyTo) ||
                      replyTo.text ||
                      replyTo.attachment?.filename ||
                      "Media"}
                </p>
              </div>
              <IconButton
                label="Cancel reply"
                type="button"
                onClick={() => setReplyTo(null)}
              >
                <X className={iconSize} />
              </IconButton>
            </div>
          )}
          {editing && (
            <div
              className="mb-2 flex items-center gap-2 rounded-xl bg-[var(--chat-sidebar)] px-3 py-2 text-sm"
            >
              <Pencil className={`${iconSize} shrink-0 text-[var(--chat-accent)]`} />
              <span className="flex-1 font-medium text-aurora-text">
                Editing message
              </span>
              <IconButton
                label="Cancel edit"
                type="button"
                onClick={() => {
                  setEditing(null);
                  setDraft("");
                }}
              >
                <X className={iconSize} />
              </IconButton>
            </div>
          )}
          <AlertBanner message={sendError} />
          {deleteTarget && <ConfirmDialog title="Delete message?" busy={deleting} onCancel={() => setDeleteTarget(null)} onConfirm={() => void deleteMessage(deleteTarget)}>
            <label className="flex gap-2"><input type="radio" name="delete-scope" checked={deleteScope === "me"} onChange={() => setDeleteScope("me")} />Delete for me</label>
            {deleteTarget.sender_member_id === memberId && !deleteTarget.deleted_at && <label className="mt-3 flex gap-2"><input type="radio" name="delete-scope" checked={deleteScope === "everyone"} onChange={() => setDeleteScope("everyone")} />Delete for everyone</label>}
            <p className="mt-3">{deleteScope === "me" ? "Removed from your history only." : "Removes the message for all participants. Saved downloads cannot be recalled."}</p>
            <AlertBanner message={actionError} />
          </ConfirmDialog>}
          <AlertBanner message={actionError} />
          {actionStatus && (
            <p role="status" className="mb-1 text-xs text-aurora-muted">
              {actionStatus}
            </p>
          )}
          <div
            className="rounded-3xl bg-[var(--chat-sidebar)] px-2 py-1 shadow-sm"
          >
            {token ? (
              <AttachmentComposer
                compact
                conversationId={conversation.id}
                token={token}
                e2eeRequired={conversation.e2ee_required !== false}
                identityId={identityId}
                deviceId={deviceId}
                isGroup={conversation.type === "GROUP"}
                onSent={(message) => {
                  merge([message]);
                  if (conversation.type === "GROUP" && message.e2ee && socket.current?.readyState === WebSocket.OPEN) {
                    fanOutGroupSenderKeyDistribution(conversation.id, message.e2ee, (frame) => socket.current?.send(JSON.stringify(frame)));
                  }
                }}
              >
                <div ref={emojiRoot} className="relative">
                  <IconButton
                    label="Insert emoji"
                    type="button"
                    onClick={() => setEmojiOpen((open) => !open)}
                    className="text-aurora-muted hover:text-aurora-text"
                    aria-expanded={emojiOpen}
                  >
                    <Smile className={iconSize} />
                  </IconButton>
                  {emojiOpen && (
                    <div
                      className="absolute bottom-full left-0 z-30 mb-2 flex max-w-[14rem] flex-wrap gap-1 rounded-xl border border-aurora-border bg-aurora-surface p-2 shadow-lg"
                      role="listbox"
                      aria-label="Quick emoji"
                    >
                      {QUICK_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          role="option"
                          aria-selected={false}
                          className="rounded-lg p-1.5 text-lg hover:bg-aurora-surface-alt"
                          onClick={() => {
                            insertEmoji(emoji);
                            setEmojiOpen(false);
                          }}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <textarea
                  ref={draftRef}
                  value={draft}
                  onChange={(event) => {
                    setDraft(event.target.value);
                    notifyTyping(event.target.value, event.timeStamp);
                  }}
                  onKeyDown={keyDown}
                  maxLength={10000}
                  rows={1}
                  aria-label="Write a message"
                  placeholder={
                    editing ? "Edit message" : replyTo ? "Reply" : "Write a message"
                  }
                  aria-busy={sending}
                  className="max-h-32 min-h-10 min-w-0 flex-1 resize-none border-0 bg-transparent px-2 py-2 text-sm text-aurora-text placeholder:text-aurora-muted focus-visible:outline-none"
                />
                {sending ? (
                  <span
                    role="status"
                    className="grid min-w-10 place-items-center px-2 py-2 text-xs font-medium text-[var(--chat-accent)]"
                  >
                    …
                  </span>
                ) : draft.trim() ? (
                  <IconButton
                    label="Send"
                    type="submit"
                    className="text-[var(--chat-accent)]"
                  >
                    <Send className={iconSize} />
                  </IconButton>
                ) : null}
              </AttachmentComposer>
            ) : (
              <textarea
                ref={draftRef}
                value={draft}
                disabled
                aria-label="Write a message"
                placeholder="Write a message"
                className="w-full resize-none border-0 bg-transparent px-2 py-2 text-sm"
              />
            )}
          </div>
        </form>
      </div>
      {profileAside}
      {infoMessage && (
        <div
          role="dialog"
          aria-labelledby="message-info-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
        >
          <div
            className="flex max-h-[70vh] w-full max-w-md flex-col rounded-2xl bg-aurora-surface shadow-xl"
          >
            <header className="border-b border-aurora-border px-4 py-3">
              <h2 id="message-info-title" className="font-semibold">
                Message info
              </h2>
            </header>
            <div className="flex-1 overflow-y-auto px-4 py-3 text-sm">
              {infoLoading ? (
                <p className="text-aurora-muted">Loading…</p>
              ) : (
                <>
                  <p>
                    <span className="text-aurora-muted">Sent</span>
                    <br />
                    {infoMessage.created_at
                      ? new Date(infoMessage.created_at).toLocaleString()
                      : "—"}
                  </p>
                  {infoMessage.edited_at && (
                    <p className="mt-3">
                      <span className="text-aurora-muted">Edited</span>
                      <br />
                      {new Date(infoMessage.edited_at).toLocaleString()}
                    </p>
                  )}
                  <p className="mt-3">
                    <span className="text-aurora-muted">Status</span>
                    <br />
                    {infoMessage.deleted_at ? "Deleted" : infoMessage.status}
                  </p>
                  {(infoMessage.reactions?.length ?? 0) > 0 && (
                    <div className="mt-3">
                      <p className="text-aurora-muted">Reactions</p>
                      <ul className="mt-1 space-y-1">
                        {infoMessage.reactions?.map((row) => (
                          <li key={`${row.member_id}-${row.reaction}`}>
                            {row.reaction}{" "}
                            <span className="text-aurora-muted">
                              ·{" "}
                              {memberNameById[row.member_id] ??
                                row.member_id.slice(0, 8)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </div>
            <footer className="border-t border-aurora-border p-3">
              <button
                type="button"
                className="w-full rounded-xl py-2 text-sm font-medium text-aurora-muted"
                onClick={() => setInfoMessage(null)}
              >
                Close
              </button>
            </footer>
          </div>
        </div>
      )}
      {forwardingMessage && (
        <div
          role="dialog"
          aria-labelledby="forward-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
        >
          <div
            className="flex max-h-[70vh] w-full max-w-md flex-col rounded-2xl bg-aurora-surface shadow-xl"
          >
            <header className="border-b border-aurora-border px-4 py-3">
              <h2 id="forward-title" className="font-semibold">
                Forward message
              </h2>
              <p className="mt-1 text-sm text-aurora-muted">
                Choose a conversation
              </p>
            </header>
            <ul className="flex-1 overflow-y-auto">
              {forwardTargets.length === 0 ? (
                <li className="p-4 text-sm text-aurora-muted">
                  No other conversations available.
                </li>
              ) : (
                forwardTargets.map((target) => (
                  <li key={target.id}>
                    <button
                      type="button"
                      disabled={forwarding}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-aurora-surface-alt disabled:opacity-50"
                      onClick={() =>
                        void forwardMessage(forwardingMessage, target)
                      }
                    >
                      <Avatar
                        name={target.title || "Chat"}
                        mediaId={target.avatar_media_id}
                        size="sm"
                      />
                      <span className="truncate font-medium">
                        {target.title || "Conversation"}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
            <footer className="border-t border-aurora-border p-3">
              <button
                type="button"
                className="w-full rounded-xl py-2 text-sm font-medium text-aurora-muted"
                onClick={() => setForwardingMessage(null)}
              >
                Cancel
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
    </ChatLockGate>
  );
}

function MessageBubble({
  message,
  displayText,
  resolveText,
  outgoing,
  groupedWithPrev,
  groupedWithNext,
  token,
  memberId,
  senderName,
  allMessages,
  galleryImages,
  encryptedMedia,
  historicalDecrypt,
  onRetryDecrypt,
  reacting,
  onCopy,
  onShare,
  onForward,
  onReply,
  onEdit,
  onDelete,
  onInfo,
  onReact,
}: {
  message: ChatMessage;
  displayText: string | null;
  resolveText: (message: ChatMessage) => string | null;
  outgoing: boolean;
  groupedWithPrev: boolean;
  groupedWithNext: boolean;
  token: string | null;
  memberId: string | null;
  senderName?: string;
  allMessages: ChatMessage[];
  galleryImages: Attachment[];
  encryptedMedia?: EncryptedAttachmentMeta;
  historicalDecrypt?: boolean;
  onRetryDecrypt: () => void;
  reacting: boolean;
  onCopy: () => void;
  onShare: () => void;
  onForward: () => void;
  onReply: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onInfo: () => void;
  onReact: (emoji: string) => void;
}) {
  const deleted = Boolean(message.deleted_at);
  const radius = bubbleRadius(outgoing, groupedWithPrev, groupedWithNext);
  const replySource = message.reply_to_message_id
    ? allMessages.find((row) => !row.hidden_for_me && row.id === message.reply_to_message_id)
    : undefined;
  const reactions = reactionSummary(message.reactions, memberId);
  const menuItems = deleted
    ? [
        { id: "delete", label: "Delete for me", icon: <Trash2 className={iconSize} aria-hidden />, onSelect: onDelete },
        {
          id: "info",
          label: "Info",
          icon: <Info className={iconSize} aria-hidden />,
          onSelect: onInfo,
        },
      ]
    : [
        {
          id: "reply",
          label: "Reply",
          icon: <Reply className={iconSize} aria-hidden />,
          onSelect: onReply,
        },
        ...(outgoing && message.type !== "E2EE" && !message.e2ee
          ? [
              {
                id: "edit",
                label: "Edit",
                icon: <Pencil className={iconSize} aria-hidden />,
                onSelect: onEdit,
              },

            ]
          : []),
        { id: "delete", label: "Delete", icon: <Trash2 className={iconSize} aria-hidden />, onSelect: onDelete },
        {
          id: "copy",
          label: "Copy",
          icon: <Copy className={iconSize} aria-hidden />,
          onSelect: onCopy,
        },
        {
          id: "forward",
          label: "Forward",
          icon: <Forward className={iconSize} aria-hidden />,
          onSelect: onForward,
        },
        {
          id: "share",
          label: "Share",
          icon: <Share2 className={iconSize} aria-hidden />,
          onSelect: onShare,
        },
        {
          id: "info",
          label: "Info",
          icon: <Info className={iconSize} aria-hidden />,
          onSelect: onInfo,
        },
      ];

  return (
    <div
      className={`group flex mb-0.5 ${outgoing ? "justify-end" : "justify-start"} ${
        groupedWithPrev ? "mt-0.5" : "mt-2"
      }`}
    >
      <div
        className={`relative flex max-w-[min(100%,32rem)] items-start gap-1 sm:max-w-[65%] ${
          outgoing ? "flex-row-reverse" : "flex-row"
        }`}
      >
        <div
          className={`min-w-[4.5rem] px-2 py-1.5 text-sm shadow-sm ${radius} ${
            outgoing
              ? "bg-[var(--chat-bubble-out)] text-[var(--chat-bubble-out-text)]"
              : "bg-[var(--chat-bubble-in)] text-[var(--chat-bubble-in-text)]"
          }`}
        >
          {senderName && !groupedWithPrev && !deleted && (
            <p className="mb-0.5 text-[11px] font-semibold text-[var(--chat-accent)]">
              {senderName}
            </p>
          )}
          {!deleted && replySource && (
            <div
              className="mb-1 rounded-md border-l-2 border-[var(--chat-accent)] bg-black/5 px-2 py-1 text-[11px] dark:bg-white/10"
            >
              <p className="font-semibold text-[var(--chat-accent)]">Reply</p>
              <p className="truncate opacity-80">
                {replySource.deleted_at
                  ? "Deleted message"
                  : resolveText(replySource) ||
                    replySource.text ||
                    replySource.attachment?.filename ||
                    "Media"}
              </p>
            </div>
          )}
          {!deleted && message.forward_from_message_id && (
            <p className="mb-1 text-[11px] font-medium italic text-[var(--chat-accent)]">
              Forwarded
            </p>
          )}
          {!deleted && encryptedMedia && token && (
            <EncryptedMediaContent media={encryptedMedia} token={token} timestamp={message.created_at} />
          )}
          {!deleted && message.type !== "E2EE" && message.attachment && token && (
            <div className="mb-1">
              <MediaContent
                timestamp={message.created_at}
                inBubble
                attachment={message.attachment}
                token={token}
                images={galleryImages}
              />
            </div>
          )}
          <p
            className={`whitespace-pre-wrap break-words ${
              deleted ? "italic text-aurora-muted" : ""
            }`}
          >
            {deleted ? "This message was deleted" : encryptedMedia && displayText === E2EE_ENCRYPTED_MEDIA_TEXT ? null : displayText}
          </p>
          {!deleted &&
            displayText === E2EE_UNAVAILABLE_TEXT &&
            historicalDecrypt && (
            <div className="mt-1 text-[11px] opacity-80">
              <p>
                {message.e2ee?.unavailable_reason === "MISSING_DEVICE_COPY"
                  ? "This device has no encrypted copy of this message. Another linked device may still be able to read it."
                  : E2EE_UNAVAILABLE_DETAIL}
              </p>
              <button
                type="button"
                className="mt-1 font-semibold text-[var(--chat-accent)]"
                onClick={onRetryDecrypt}
              >
                Retry decryption
              </button>
            </div>
          )}
          {!deleted && reactions.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {reactions.map((row) => (
                <button
                  key={row.emoji}
                  type="button"
                  disabled={reacting}
                  onClick={() => onReact(row.emoji)}
                  className={`rounded-full px-2 py-0.5 text-xs ${
                    row.mine
                      ? "bg-[var(--chat-accent)]/20 ring-1 ring-[var(--chat-accent)]"
                      : "bg-black/5 dark:bg-white/10"
                  }`}
                >
                  {row.emoji} {row.count}
                </button>
              ))}
            </div>
          )}
          <div
            className={`mt-0.5 flex items-center justify-end gap-1 text-[10px] tabular-nums ${
              outgoing ? "text-[var(--chat-bubble-out-text)]/70" : "text-aurora-muted"
            }`}
          >
            {message.edited_at && !deleted && (
              <span className="italic">Edited</span>
            )}
            <time dateTime={message.created_at}>
              {formatMessageTime(message.created_at)}
            </time>
            {outgoing && !deleted && (
              <ReceiptTicks status={message.status} />
            )}
          </div>
        </div>
        {menuItems.length > 0 && (
          <MessageHoverActions
            outgoing={outgoing}
            menuItems={menuItems}
            reactionEmojis={REACTION_EMOJIS}
            onReact={onReact}
            reacting={reacting}
            allowReact={!deleted}
          />
        )}
      </div>
    </div>
  );
}

function bubbleRadius(
  outgoing: boolean,
  groupedWithPrev: boolean,
  groupedWithNext: boolean,
) {
  const base = "rounded-lg";
  if (outgoing) {
    if (!groupedWithPrev && !groupedWithNext) return `${base} rounded-br-sm`;
    if (!groupedWithPrev && groupedWithNext)
      return `${base} rounded-br-md rounded-tr-lg`;
    if (groupedWithPrev && groupedWithNext)
      return `${base} rounded-r-md rounded-l-lg`;
    return `${base} rounded-tr-sm rounded-br-lg`;
  }
  if (!groupedWithPrev && !groupedWithNext) return `${base} rounded-bl-sm`;
  if (!groupedWithPrev && groupedWithNext)
    return `${base} rounded-bl-md rounded-tl-lg`;
  if (groupedWithPrev && groupedWithNext)
    return `${base} rounded-l-md rounded-r-lg`;
  return `${base} rounded-tl-sm rounded-bl-lg`;
}

function ReceiptTicks({ status }: { status: string }) {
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
        className="size-3.5 shrink-0 opacity-60"
        aria-label="Delivered"
      />
    );
  }
  return <Check className="size-3.5 shrink-0 opacity-60" aria-label="Sent" />;
}
