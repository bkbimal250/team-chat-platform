"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api/client";
import { isAbortError, safeAbort } from "@/workspace/lib/api/abort";
import {
  clearSession,
  getAccessToken,
  getDeviceId,
  getIdentityId,
  getMemberId,
} from "@/lib/auth/session";
import { connectRealtime } from "@/lib/websocket/connection";
import { freshAccessToken } from "@/workspace/lib/api/client";
import { refreshAdmin } from "@/workspace/lib/realtime/refresh";
import { chatApi, Conversation, RealtimeFrame } from "./api";
import { hydrateListPreviewFromMessage } from "./conversation-preview-cache";
import { realtimeMessage } from "./message-utils";
import {
  applyConversationView,
  applyMessageCreatedToList,
  isConversationArchived,
  isConversationPinned,
  type ChatFilter,
  withMemberState,
} from "./conversation-list";

export function useChatController({
  personal,
  onSignOut,
  requested,
}: {
  personal: boolean;
  onSignOut: () => void;
  requested: Conversation | null;
}) {
  const token = getAccessToken();
  const memberId = getMemberId();
  const identityId = getIdentityId();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [connection, setConnection] = useState("Connecting…");
  const [typingByConversation, setTypingByConversation] = useState<Record<string, Record<string, number>>>({});
  const [mobileOpen, setMobileOpen] = useState(false);
  const [filter, setFilter] = useState<ChatFilter>("all");
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);
  const [socketGeneration, setSocketGeneration] = useState(0);
  const selectedRef = useRef<string | null>(null);
  const conversationsRef = useRef<Conversation[]>([]);
  const requestRef = useRef<AbortController | null>(null);
  const scheduledLoadRef = useRef<number | undefined>(undefined);
  const loadSeq = useRef(0);
  const loaded = useRef(false);
  const signOutRef = useRef(onSignOut);
  useEffect(() => { signOutRef.current = onSignOut; }, [onSignOut]);
  const retryRef = useRef(0);
  const retryTimer = useRef<number | undefined>(undefined);
  const authRefreshAttemptedRef = useRef(false);
  const forceRefreshOnNextConnectRef = useRef(false);
  const subscribedRef = useRef(new Set<string>());

  const historyConversationId = useCallback((): string | null => {
    if (typeof window === "undefined") return null;
    const state = window.history.state as
      | { globalChatConversationId?: unknown }
      | null;
    return typeof state?.globalChatConversationId === "string"
      ? state.globalChatConversationId
      : null;
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.pathname === "/" && !url.search && !url.hash) return;
    window.history.replaceState(
      window.history.state,
      "",
      "/",
    );
  }, []);

  const subscribeConversation = useCallback((id: string, socket?: WebSocket | null) => {
    const ws = socket ?? socketRef.current;
    if (!id || !ws || ws.readyState !== WebSocket.OPEN) return;
    if (subscribedRef.current.has(id)) return;
    subscribedRef.current.add(id);
    ws.send(
      JSON.stringify({
        version: 1,
        type: "subscribe",
        conversation_id: id,
      }),
    );
  }, []);

  const load = useCallback(async () => {
    if (!token) return;
    const seq = ++loadSeq.current;
    safeAbort(requestRef.current);
    const request = new AbortController();
    requestRef.current = request;
    if (!loaded.current) setLoading(true);
    setError("");
    try {
      const rows = await chatApi.listConversations(token, request.signal);
      if (seq !== loadSeq.current || request.signal.aborted) return;
      loaded.current = true;
      setConversations(rows);
      for (const row of rows) subscribeConversation(row.id);
      const requestedId = historyConversationId();
      if (requestedId && rows.some((row) => row.id === requestedId))
        setMobileOpen(true);
      setSelected((current) => {
        const next =
          rows.find((row) => row.id === (current?.id ?? requestedId)) ?? null;
        selectedRef.current = next?.id ?? null;
        return next;
      });
    } catch (issue) {
      if (seq !== loadSeq.current || isAbortError(issue) || request.signal.aborted)
        return;
      if (issue instanceof ApiError && (issue.status === 401 || issue.code === "UNAUTHORIZED"))
        signOutRef.current();
      else
        setError(
          issue instanceof ApiError && (issue.status === 503 || issue.status === 502)
            ? issue.message
            : issue instanceof Error
              ? issue.message
              : "Unable to load conversations.",
        );
    } finally {
      if (seq === loadSeq.current && !request.signal.aborted) setLoading(false);
      if (requestRef.current === request) requestRef.current = null;
    }
  }, [historyConversationId, subscribeConversation, token]);

  const scheduleLoad = useCallback(() => {
    if (scheduledLoadRef.current !== undefined) return;
    scheduledLoadRef.current = window.setTimeout(() => {
      scheduledLoadRef.current = undefined;
      void load();
    }, 100);
  }, [load]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(scheduledLoadRef.current);
      scheduledLoadRef.current = undefined;
      loadSeq.current += 1;
      safeAbort(requestRef.current);
      requestRef.current = null;
      loaded.current = false;
    };
  }, [load]);

  useEffect(() => {
    if (!token) return;
    let closed = false;
    let preparing = false;
    let authenticationRejected = false;
    const reconciliation = setInterval(() => {
      if (!navigator.onLine) return;
      if (socketRef.current?.readyState === WebSocket.OPEN) return;
      scheduleLoad();
    }, 30_000);
    const heartbeat = setInterval(() => {
      if (socketRef.current?.readyState === WebSocket.OPEN)
        socketRef.current.send(
          JSON.stringify({ version: 1, type: "presence.heartbeat" }),
        );
    }, 30000);
    const reconnectDelay = () => {
      const cap = Math.min(30_000, 1_000 * 2 ** Math.min(retryRef.current++, 5));
      return Math.min(30_000, Math.round(cap * (0.8 + Math.random() * 0.4)));
    };
    const scheduleReconnect = (delay = reconnectDelay()) => {
      if (closed || !navigator.onLine) return;
      window.clearTimeout(retryTimer.current);
      retryTimer.current = window.setTimeout(() => {
        retryTimer.current = undefined;
        void open();
      }, delay);
    };
    const open = async () => {
      if (closed || preparing || authenticationRejected) return;
      const current = socketRef.current;
      if (current && (current.readyState === WebSocket.CONNECTING ||
          current.readyState === WebSocket.OPEN)) return;
      if (!navigator.onLine) { setConnection("Offline"); return; }
      window.clearTimeout(retryTimer.current);
      retryTimer.current = undefined;
      preparing = true;
      let accessToken: string;
      try {
        accessToken = await freshAccessToken(forceRefreshOnNextConnectRef.current);
        forceRefreshOnNextConnectRef.current = false;
      } catch {
        if (!closed) {
          if (!getAccessToken()) setConnection("Sign in again");
          else {
            setConnection("Reconnecting…");
            scheduleReconnect();
          }
        }
        preparing = false;
        return;
      }
      preparing = false;
      if (closed) return;
      let socket: WebSocket;
      try {
        socket = connectRealtime();
      } catch (issue) {
        if (!isAbortError(issue))
          setError("Realtime connection could not start. Check its configuration.");
        setConnection("Offline");
        return;
      }
      socketRef.current = socket;
      subscribedRef.current = new Set();
      socket.onopen = () => {
        if (closed || socketRef.current !== socket) return;
        socket.send(JSON.stringify({
          version: 1,
          type: "connection.authenticate.v1",
          access_token: accessToken,
        }));
      };
      socket.onmessage = (event) => {
        if (closed || socketRef.current !== socket) return;
        try {
          const frame = JSON.parse(event.data) as RealtimeFrame;
          if (frame.type === "connection.ready.v1") {
            const reconnecting = retryRef.current > 0;
            retryRef.current = 0;
            authRefreshAttemptedRef.current = false;
            forceRefreshOnNextConnectRef.current = false;
            subscribedRef.current = new Set();
            setConnection("Connected");
            setTypingByConversation((current) => Object.keys(current).length ? {} : current);
            refreshAdmin();
            if (reconnecting) scheduleLoad();
            setSocketGeneration((n) => n + 1);
            for (const conversation of conversationsRef.current)
              subscribeConversation(conversation.id, socket);
            if (selectedRef.current) subscribeConversation(selectedRef.current, socket);
            return;
          }
          if (
            frame.type === "connection.resync_required.v1" ||
            frame.type === "resync_required"
          ) {
            scheduleLoad();
            setSocketGeneration((n) => n + 1);
            return;
          }
          if (frame.type === "typing.updated.v1" && frame.payload?.conversation_id && frame.payload.member_id) {
            const { conversation_id: conversationId, member_id: typingMemberId, active, expires_at: expiresAt } = frame.payload;
            const expiry = Date.parse(expiresAt ?? "");
            setTypingByConversation((current) => {
              const previous = current[conversationId] ?? {};
              if (active && expiry > Date.now() && previous[typingMemberId] === expiry) return current;
              if ((!active || expiry <= Date.now()) && !(typingMemberId in previous)) return current;
              const members = { ...previous };
              if (active && expiry > Date.now()) members[typingMemberId] = expiry;
              else delete members[typingMemberId];
              return { ...current, [conversationId]: members };
            });
            return;
          }
          if (frame.type.startsWith("conversation.")) {
            scheduleLoad();
            return;
          }
          if (
            (frame.type === "message.created.v1" ||
              frame.type === "message.edited.v1" ||
              frame.type === "message.deleted.v1") &&
            frame.payload
          ) {
            if (frame.type !== "message.created.v1") {
              scheduleLoad();
              return;
            }
            const payload = frame.payload;
            const row = conversationsRef.current.find(
              (item) => item.id === payload.conversation_id,
            );
            if (row?.last_message_sequence != null && payload.sequence != null && payload.sequence > row.last_message_sequence + 1)
              scheduleLoad();
            if (!row) scheduleLoad();
            setConversations((rows) =>
              applyMessageCreatedToList(
                rows,
                payload,
                selectedRef.current,
                memberId,
                identityId,
              ),
            );
            const deviceId = getDeviceId();
            if (row && token && identityId && deviceId) {
              // Signal bootstrap/decryption can be costly; keep it off the WS event handler.
              window.setTimeout(() => {
                if (closed || socketRef.current !== socket) return;
                void hydrateListPreviewFromMessage(realtimeMessage(payload), {
                token,
                identityId,
                deviceId,
                actorMemberId: memberId,
                actorUserId: identityId,
                isGroup: row.type === "GROUP",
                disappearing: Boolean(row.disappear_after_seconds),
                }).catch((issue: unknown) => {
                  if (!closed && socketRef.current === socket && !isAbortError(issue))
                    setError("An encrypted conversation preview could not be updated.");
                });
              }, 0);
            }
          }
          if (
            (frame.type === "message.delivered.v1" ||
              frame.type === "message.read.v1") &&
            frame.payload?.conversation_id &&
            frame.payload.member_id !== memberId
          ) {
            const status =
              frame.type === "message.read.v1" ? "READ" : "DELIVERED";
            setConversations((rows) =>
              rows.map((row) =>
                row.id === frame.payload!.conversation_id &&
                row.last_message_outgoing
                  ? { ...row, last_message_status: status }
                  : row,
              ),
            );
          }
        } catch (issue) {
          if (!isAbortError(issue))
            setError("A realtime update could not be processed. Refresh to resync.");
        }
      };
      socket.onerror = () => { if (!closed && socketRef.current === socket) setConnection("Reconnecting…"); };
      socket.onclose = (event) => {
        if (closed || socketRef.current !== socket) return;
        socketRef.current = null;
        setTypingByConversation((current) => Object.keys(current).length ? {} : current);
        if (event.code === 4403) {
          clearSession();
          setConnection("Sign in again");
          return;
        }
        setConnection(navigator.onLine ? "Reconnecting…" : "Offline");
        if (!navigator.onLine) return;
        if (event.code === 4401) {
          if (authRefreshAttemptedRef.current) {
            authenticationRejected = true;
            setError("Realtime authentication was rejected after refreshing the session.");
            setConnection("Authentication failed");
            return;
          }
          authRefreshAttemptedRef.current = true;
          forceRefreshOnNextConnectRef.current = true;
          scheduleReconnect(0);
          return;
        }
        scheduleReconnect();
      };
    };
    // Defer connection creation so StrictMode's discarded setup never opens a socket.
    const initial = window.setTimeout(() => void open(), 0);
    const online = () => {
      window.clearTimeout(retryTimer.current);
      retryTimer.current = undefined;
      if (!socketRef.current || socketRef.current.readyState === WebSocket.CLOSED) void open();
      scheduleLoad();
    };
    const offline = () => {
      window.clearTimeout(retryTimer.current);
      retryTimer.current = undefined;
      setConnection("Offline");
    };
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    return () => {
      window.clearTimeout(initial);
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      closed = true;
      clearInterval(heartbeat);
      clearInterval(reconciliation);
      window.clearTimeout(retryTimer.current);
      subscribedRef.current = new Set();
      const socket = socketRef.current;
      socketRef.current = null;
      if (socket) {
        socket.onmessage = null; socket.onerror = null; socket.onclose = null;
        if (socket.readyState === WebSocket.CONNECTING) socket.onopen = () => socket.close();
        else { socket.onopen = null; socket.close(); }
      }
    };
  }, [identityId, memberId, scheduleLoad, subscribeConversation, token]);

  useEffect(() => {
    const expiries = Object.values(typingByConversation).flatMap((members) => Object.values(members));
    if (!expiries.length) return;
    const timer = window.setTimeout(() => {
      setTypingByConversation((current) =>
        Object.fromEntries(Object.entries(current).map(([conversationId, members]) => [
          conversationId,
          Object.fromEntries(Object.entries(members).filter(([, expiry]) => expiry > Date.now())),
        ])),
      );
    }, Math.max(0, Math.min(...expiries) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [typingByConversation]);

  useEffect(() => {
    if (!requested) return;
    const timer = setTimeout(() => {
      setSelected(requested);
      setMobileOpen(true);
      selectedRef.current = requested.id;
      subscribeConversation(requested.id);
    }, 0);
    return () => clearTimeout(timer);
  }, [requested, subscribeConversation]);

  const remember = useCallback(
    (row: Conversation) => {
      setConversations((rows) => {
        if (rows.some((item) => item.id === row.id)) {
          return rows.map((item) =>
            item.id === row.id ? { ...item, ...row } : item,
          );
        }
        return [row, ...rows];
      });
      subscribeConversation(row.id);
    },
    [subscribeConversation],
  );

  const choose = useCallback(
    (conversation: Conversation) => {
      if (historyConversationId() !== conversation.id) {
        window.history.pushState(
          {
            ...(window.history.state ?? {}),
            globalChatConversationId: conversation.id,
          },
          "",
          "/",
        );
      }
      setSelected(conversation);
      setConversations((rows) =>
        rows.map((row) =>
          row.id === conversation.id ? { ...row, unread_count: 0 } : row,
        ),
      );
      setMobileOpen(true);
      selectedRef.current = conversation.id;
      subscribeConversation(conversation.id);
    },
    [historyConversationId, subscribeConversation],
  );

  const patchLocal = useCallback(
    (conversationId: string, next: (row: Conversation) => Conversation) => {
      setConversations((rows) =>
        rows.map((row) => (row.id === conversationId ? next(row) : row)),
      );
    },
    [],
  );

  const togglePinned = useCallback(
    async (conversation: Conversation) => {
      if (!token) return;
      const next = !isConversationPinned(conversation);
      try {
        await chatApi.updateMemberState(
          conversation.id,
          { is_pinned: next },
          token,
        );
        patchLocal(conversation.id, (row) =>
          withMemberState(row, { is_pinned: next }),
        );
      } catch {
        setError("Could not update pin. Please retry.");
      }
    },
    [patchLocal, token],
  );

  const toggleArchived = useCallback(
    async (conversation: Conversation) => {
      if (!token) return;
      const next = !isConversationArchived(conversation);
      try {
        await chatApi.updateMemberState(
          conversation.id,
          { is_archived: next, ...(next ? { is_pinned: false } : {}) },
          token,
        );
        patchLocal(conversation.id, (row) =>
          withMemberState(row, {
            is_archived: next,
            is_pinned: next ? false : row.state?.is_pinned,
          }),
        );
      } catch {
        setError("Could not update archive. Please retry.");
      }
    },
    [patchLocal, token],
  );

  const markConversationRead = useCallback(
    async (conversation: Conversation) => {
      if (!token) return;
      const sequence = conversation.last_message_sequence;
      try {
        if (sequence) await chatApi.markRead(conversation.id, sequence, token);
        patchLocal(conversation.id, (row) => ({ ...row, unread_count: 0 }));
      } catch {
        setError("Could not mark the chat as read. Please retry.");
      }
    },
    [patchLocal, token],
  );

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    const onPopState = () => {
      const id = historyConversationId();
      const next = id
        ? conversationsRef.current.find((row) => row.id === id) ?? null
        : null;
      selectedRef.current = next?.id ?? null;
      setSelected(next);
      if (next) {
        setMobileOpen(true);
        subscribeConversation(next.id);
      } else setMobileOpen(false);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [historyConversationId, subscribeConversation]);

  const filtered = applyConversationView(conversations, filter, search);

  const unreadTotal = conversations.reduce(
    (sum, c) =>
      isConversationArchived(c) ? sum : sum + (c.unread_count || 0),
    0,
  );

  return {
    token,
    memberId,
    personal,
    conversations: filtered,
    allConversations: conversations,
    selected,
    loading,
    error,
    connection,
    typingByConversation,
    mobileOpen,
    setMobileOpen,
    search,
    setSearch,
    filter,
    setFilter,
    creating,
    setCreating,
    socketRef,
    socketGeneration,
    load,
    remember,
    choose,
    unreadTotal,
    togglePinned,
    toggleArchived,
    markConversationRead,
  };
}
