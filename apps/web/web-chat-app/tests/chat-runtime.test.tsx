import { StrictMode } from "react";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useContacts } from "../features/contacts/use-contacts";
import { useNotifications } from "../features/notifications/use-notifications";
import { useChatController } from "../features/chat/use-chat-controller";
import { useMessageToasts } from "../features/notifications/use-message-toasts";
import { chatApi } from "../features/chat/api";
import * as sessionApi from "../workspace/lib/api/client";
import { SearchField } from "../components/ui/search-field";
import { saveSession, clearSession } from "../lib/auth/session";

afterEach(() => {
  clearSession();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

it("StrictMode contacts and notifications cancel fetches without unhandled rejections", async () => {
  const signals: AbortSignal[] = [];
  vi.stubGlobal("fetch", vi.fn((_url, options: RequestInit) => new Promise((_resolve, reject) => {
    const signal = options.signal!; signals.push(signal);
    signal.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError")), { once: true });
  })));
  const { unmount } = renderHook(() => { useContacts(); useNotifications(0); }, { wrapper: StrictMode });
  await waitFor(() => expect(signals).toHaveLength(2));
  unmount();
  await act(async () => { await Promise.resolve(); });
  expect(signals.every(signal => signal.aborted)).toBe(true);
});

it("search has an accessible clear action and Escape clears the query", () => {
  const change = vi.fn();
  render(<SearchField label="Search conversations" value="Alex" onChange={change}/>);
  fireEvent.click(screen.getByRole("button", { name: "Clear search conversations" }));
  expect(change).toHaveBeenCalledWith("");
  fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
  expect(change).toHaveBeenCalledTimes(2);
});

it("StrictMode opens only one realtime connection and ignores stale conversation responses", async () => {
  const sockets: Socket[] = [];
  class Socket {
    static OPEN = 1; static CONNECTING = 0; static CLOSED = 3;
    readyState = 1;
    onopen: (() => void) | null = null; onclose: ((event: CloseEvent) => void) | null = null;
    onmessage: ((event: MessageEvent) => void) | null = null; onerror = null;
    send = vi.fn(); close = vi.fn(() => { this.readyState = 3; });
    constructor() { sockets.push(this); }
  }
  vi.stubGlobal("WebSocket", Socket);
  saveSession({ access_token: `header.${btoa(JSON.stringify({ sub: "self" }))}.signature`, refresh_token: null });
  let resolveOld!: (rows: Awaited<ReturnType<typeof chatApi.listConversations>>) => void;
  const api = vi.spyOn(chatApi, "listConversations").mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; })).mockResolvedValue([]);
  const { result, unmount } = renderHook(() => useChatController({ personal: true, onSignOut: vi.fn(), requested: null }), { wrapper: StrictMode });
  await waitFor(() => { expect(sockets).toHaveLength(1); expect(api).toHaveBeenCalledOnce(); });
  await act(async () => { await result.current.load(); });
  await act(async () => { resolveOld([{ id: "stale", title: "Stale", type: "DIRECT", description: null, avatar_media_id: null, member_count: 2, status: "ACTIVE" }]); });
  expect(result.current.conversations).toEqual([]);
  unmount(); expect(sockets[0].close).toHaveBeenCalledOnce();
});

it("coalesces bursts of conversation events into one conversation refresh", async () => {
  const sockets: Socket[] = [];
  class Socket {
    static OPEN = 1; static CONNECTING = 0; static CLOSED = 3;
    readyState = 1;
    onopen: (() => void) | null = null; onclose: ((event: CloseEvent) => void) | null = null;
    onmessage: ((event: MessageEvent) => void) | null = null; onerror = null;
    send = vi.fn(); close = vi.fn(() => { this.readyState = 3; });
    constructor() { sockets.push(this); }
  }
  vi.stubGlobal("WebSocket", Socket);
  saveSession({ access_token: `header.${btoa(JSON.stringify({ sub: "self" }))}.signature`, refresh_token: null });
  const api = vi.spyOn(chatApi, "listConversations").mockResolvedValue([]);
  const { unmount } = renderHook(() => useChatController({ personal: true, onSignOut: vi.fn(), requested: null }));
  await waitFor(() => { expect(sockets).toHaveLength(1); expect(api).toHaveBeenCalledOnce(); });
  for (let i = 0; i < 20; i++)
    sockets[0].onmessage?.({ data: JSON.stringify({ type: "conversation.updated.v1" }) } as MessageEvent);
  await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(api).toHaveBeenCalledTimes(2);
  unmount();
});

it("keeps one toast message listener while chat selection and list rows change", () => {
  const socket = new EventTarget();
  const socketRef = { current: socket as WebSocket };
  const addListener = vi.spyOn(socket, "addEventListener");
  const removeListener = vi.spyOn(socket, "removeEventListener");
  const row = {
    id: "one", title: "One", type: "DIRECT", description: null,
    avatar_media_id: null, member_count: 2, status: "ACTIVE",
  };
  type ToastProps = {
    conversations: typeof row[];
    selectedConversationId: string | null;
  };
  const initialProps: ToastProps = {
    conversations: [row],
    selectedConversationId: null,
  };
  const { rerender, unmount } = renderHook(
    ({ conversations, selectedConversationId }: ToastProps) =>
      useMessageToasts({
        enabled: true,
        conversations,
        selectedConversationId,
        socketRef,
        socketGeneration: 1,
      }),
    { initialProps },
  );

  rerender({
    conversations: [{ ...row, title: "Renamed" }, { ...row, id: "two" }],
    selectedConversationId: "two",
  });
  expect(addListener.mock.calls.filter(([type]) => type === "message")).toHaveLength(1);
  expect(removeListener.mock.calls.filter(([type]) => type === "message")).toHaveLength(0);

  unmount();
  expect(removeListener.mock.calls.filter(([type]) => type === "message")).toHaveLength(1);
});

it("tracks typing per conversation, expires stale indicators, and clears them on disconnect", async () => {
  const sockets: Socket[] = [];
  class Socket {
    static OPEN = 1; static CONNECTING = 0; static CLOSED = 3;
    readyState = 1;
    onopen: (() => void) | null = null; onclose: ((event: CloseEvent) => void) | null = null;
    onmessage: ((event: MessageEvent) => void) | null = null; onerror = null;
    send = vi.fn(); close = vi.fn(() => { this.readyState = 3; });
    constructor() { sockets.push(this); }
  }
  vi.stubGlobal("WebSocket", Socket);
  saveSession({ access_token: `header.${btoa(JSON.stringify({ sub: "self" }))}.signature`, refresh_token: null });
  vi.spyOn(chatApi, "listConversations").mockResolvedValue([]);
  const { result, unmount } = renderHook(() => useChatController({ personal: true, onSignOut: vi.fn(), requested: null }));
  await waitFor(() => expect(sockets).toHaveLength(1));
  const typingFrame = { data: JSON.stringify({
    type: "typing.updated.v1",
    payload: { conversation_id: "direct", member_id: "peer", active: true, expires_at: new Date(Date.now() + 80).toISOString() },
  }) } as MessageEvent;
  act(() => sockets[0].onmessage?.(typingFrame));
  expect(result.current.typingByConversation.direct).toHaveProperty("peer");
  const firstTypingState = result.current.typingByConversation;
  act(() => sockets[0].onmessage?.(typingFrame));
  expect(result.current.typingByConversation).toBe(firstTypingState);
  await waitFor(() => expect(result.current.typingByConversation.direct).toEqual({}));
  act(() => sockets[0].onmessage?.({ data: JSON.stringify({
    type: "typing.updated.v1",
    payload: { conversation_id: "group", member_id: "peer", active: true, expires_at: new Date(Date.now() + 5000).toISOString() },
  }) } as MessageEvent));
  act(() => sockets[0].onclose?.({ code: 1006 } as CloseEvent));
  expect(result.current.typingByConversation).toEqual({});
  unmount();
});

it("subscribes all loaded chats when the socket opens after the list loads", async () => {
  const sockets: Socket[] = [];
  class Socket {
    static OPEN = 1; static CONNECTING = 0; static CLOSED = 3;
    readyState = 0;
    onopen: (() => void) | null = null; onclose: ((event: CloseEvent) => void) | null = null;
    onmessage: ((event: MessageEvent) => void) | null = null; onerror = null;
    send = vi.fn(); close = vi.fn(() => { this.readyState = 3; });
    constructor() { sockets.push(this); }
  }
  vi.stubGlobal("WebSocket", Socket);
  saveSession({ access_token: `header.${btoa(JSON.stringify({ sub: "self" }))}.signature`, refresh_token: null });
  vi.spyOn(chatApi, "listConversations").mockResolvedValue([
    { id: "direct", title: "Direct", type: "DIRECT", description: null, avatar_media_id: null, member_count: 2, status: "ACTIVE" },
    { id: "group", title: "Group", type: "GROUP", description: null, avatar_media_id: null, member_count: 3, status: "ACTIVE" },
  ]);
  const { result, unmount } = renderHook(() => useChatController({ personal: true, onSignOut: vi.fn(), requested: null }));
  await waitFor(() => expect(result.current.conversations).toHaveLength(2));
  await waitFor(() => expect(sockets).toHaveLength(1));
  act(() => { sockets[0].readyState = 1; sockets[0].onopen?.(); });
  act(() => sockets[0].onmessage?.({ data: JSON.stringify({ type: "connection.ready.v1" }) } as MessageEvent));
  expect(sockets[0].send.mock.calls.map(([frame]) => JSON.parse(frame as string).conversation_id).filter(Boolean)).toEqual(["direct", "group"]);
  unmount();
});

it("sends the access token only in the first frame and resubscribes after authentication", async () => {
  const sockets: Socket[] = [];
  const accessToken = `header.${btoa(JSON.stringify({ sub: "self", exp: 9_999_999_999 }))}.signature`;
  class Socket {
    static OPEN = 1; static CONNECTING = 0; static CLOSED = 3;
    readyState = 0;
    onopen: (() => void) | null = null; onclose = null;
    onmessage: ((event: MessageEvent) => void) | null = null; onerror = null;
    send = vi.fn(); close = vi.fn(() => { this.readyState = 3; });
    constructor(readonly url: URL) { sockets.push(this); }
  }
  vi.stubGlobal("WebSocket", Socket);
  saveSession({ access_token: accessToken, refresh_token: null });
  vi.spyOn(chatApi, "listConversations").mockResolvedValue([
    { id: "direct", title: "Direct", type: "DIRECT", description: null, avatar_media_id: null, member_count: 2, status: "ACTIVE" },
  ]);
  const { result, unmount } = renderHook(() => useChatController({ personal: true, onSignOut: vi.fn(), requested: null }));
  await waitFor(() => expect(sockets).toHaveLength(1));
  expect(sockets[0].url.searchParams.has("token")).toBe(false);
  act(() => {
    sockets[0].readyState = 1;
    sockets[0].onopen?.();
  });
  expect(JSON.parse(sockets[0].send.mock.calls[0][0] as string)).toEqual({
    version: 1,
    type: "connection.authenticate.v1",
    access_token: accessToken,
  });
  expect(result.current.connection).not.toBe("Connected");
  act(() => sockets[0].onmessage?.({ data: JSON.stringify({ type: "connection.ready.v1" }) } as MessageEvent));
  expect(result.current.connection).toBe("Connected");
  expect(sockets[0].send.mock.calls.map(([frame]) => JSON.parse(frame as string).type)).toContain("subscribe");
  unmount();
});

it("keeps chat selection out of the URL and restores in-tab history navigation", async () => {
  window.history.replaceState(null, "", "/contacts?conversation=legacy-id#chat");
  class Socket {
    static OPEN = 1; static CONNECTING = 0; static CLOSED = 3;
    readyState = 1;
    onopen = null; onclose = null; onmessage = null; onerror = null;
    send = vi.fn(); close = vi.fn();
  }
  vi.stubGlobal("WebSocket", Socket);
  saveSession({ access_token: `header.${btoa(JSON.stringify({ sub: "self" }))}.signature`, refresh_token: null });
  const rows = [
    { id: "first", title: "First", type: "DIRECT", description: null, avatar_media_id: null, member_count: 2, status: "ACTIVE" },
    { id: "second", title: "Second", type: "GROUP", description: null, avatar_media_id: null, member_count: 3, status: "ACTIVE" },
  ] as const;
  vi.spyOn(chatApi, "listConversations").mockResolvedValue([...rows]);
  const { result, unmount } = renderHook(() => useChatController({ personal: true, onSignOut: vi.fn(), requested: null }));
  await waitFor(() => expect(result.current.conversations).toHaveLength(2));
  await waitFor(() => expect(window.location.search).toBe(""));
  expect(window.location.pathname + window.location.hash).toBe("/");
  expect(result.current.selected).toBeNull();

  act(() => result.current.choose(rows[0]));
  act(() => result.current.choose(rows[1]));
  expect(window.location.pathname + window.location.search).toBe("/");
  expect(window.history.state.globalChatConversationId).toBe("second");

  await act(async () => {
    window.history.back();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  await waitFor(() => expect(result.current.selected?.id).toBe("first"));
  await act(async () => {
    window.history.back();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  await waitFor(() => expect(result.current.selected).toBeNull());
  unmount();
});

it("refreshes once after auth rejection and then stops instead of looping", async () => {
  const sockets: Socket[] = [];
  const accessToken = `header.${btoa(JSON.stringify({ sub: "self", exp: 9_999_999_999 }))}.signature`;
  class Socket {
    static OPEN = 1; static CONNECTING = 0; static CLOSED = 3;
    readyState = 1;
    onopen: (() => void) | null = null;
    onclose: ((event: CloseEvent) => void) | null = null;
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror = null;
    send = vi.fn(); close = vi.fn(() => { this.readyState = 3; });
    constructor() { sockets.push(this); }
  }
  const refresh = vi.spyOn(sessionApi, "freshAccessToken").mockResolvedValue(accessToken);
  vi.stubGlobal("WebSocket", Socket);
  saveSession({ access_token: accessToken, refresh_token: "refresh" });
  vi.spyOn(chatApi, "listConversations").mockResolvedValue([]);
  const { result, unmount } = renderHook(() => useChatController({ personal: true, onSignOut: vi.fn(), requested: null }));
  await waitFor(() => expect(sockets).toHaveLength(1));
  act(() => sockets[0].onopen?.());
  act(() => sockets[0].onclose?.({ code: 4401 } as CloseEvent));
  await waitFor(() => expect(sockets).toHaveLength(2));
  expect(refresh).toHaveBeenCalledWith(true);
  act(() => sockets[1].onopen?.());
  act(() => sockets[1].onclose?.({ code: 4401 } as CloseEvent));
  expect(result.current.connection).toBe("Authentication failed");
  act(() => window.dispatchEvent(new Event("online")));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(sockets).toHaveLength(2);
  refresh.mockRestore();
  unmount();
});

it("cancels an obsolete conversation request before starting a replacement", async () => {
  class Socket {
    static OPEN = 1; static CONNECTING = 0; static CLOSED = 3;
    readyState = 1;
    onopen = null; onclose = null; onmessage = null; onerror = null;
    send = vi.fn(); close = vi.fn();
  }
  vi.stubGlobal("WebSocket", Socket);
  saveSession({ access_token: `header.${btoa(JSON.stringify({ sub: "self" }))}.signature`, refresh_token: null });
  const signals: AbortSignal[] = [];
  vi.spyOn(chatApi, "listConversations").mockImplementation((_token, signal) => {
    signals.push(signal!);
    if (signals.length > 1) return Promise.resolve([]);
    return new Promise((_resolve, reject) => signal?.addEventListener("abort", () => reject(signal.reason), { once: true }));
  });
  const { result, unmount } = renderHook(() => useChatController({ personal: true, onSignOut: vi.fn(), requested: null }));
  await waitFor(() => expect(signals).toHaveLength(1));
  await act(async () => { await result.current.load(); });
  expect(signals[0].aborted).toBe(true);
  expect(result.current.error).toBe("");
  unmount();
});

it("does not reconnect twice when online returns during a close backoff", async () => {
  const sockets: Socket[] = [];
  class Socket {
    static OPEN = 1; static CONNECTING = 0; static CLOSED = 3;
    readyState = 1;
    onopen: (() => void) | null = null;
    onclose: ((event: CloseEvent) => void) | null = null;
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror = null;
    send = vi.fn(); close = vi.fn(() => { this.readyState = 3; });
    constructor() { sockets.push(this); }
  }
  vi.stubGlobal("WebSocket", Socket);
  saveSession({ access_token: `header.${btoa(JSON.stringify({ sub: "self" }))}.signature`, refresh_token: null });
  vi.spyOn(chatApi, "listConversations").mockResolvedValue([]);
  const { result, unmount } = renderHook(() => useChatController({ personal: true, onSignOut: vi.fn(), requested: null }));
  await waitFor(() => expect(sockets).toHaveLength(1));
  const staleClose = sockets[0].onclose;
  act(() => { sockets[0].readyState = Socket.CLOSED; staleClose?.({ code: 1006 } as CloseEvent); });
  act(() => window.dispatchEvent(new Event("online")));
  await waitFor(() => expect(sockets).toHaveLength(2));
  act(() => sockets[1].onopen?.());
  act(() => sockets[1].onmessage?.({ data: JSON.stringify({ type: "connection.ready.v1" }) } as MessageEvent));
  act(() => staleClose?.({ code: 1006 } as CloseEvent));
  expect(result.current.connection).not.toBe("Reconnecting…");
  await new Promise((resolve) => setTimeout(resolve, 1100));
  expect(sockets).toHaveLength(2);
  unmount();
  expect(sockets[1].close).toHaveBeenCalledOnce();
});
