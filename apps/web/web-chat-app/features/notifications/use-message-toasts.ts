"use client";

import { useEffect, useRef } from "react";
import { notify } from "@/components/ui/toast";
import type { Conversation, RealtimeFrame } from "@/features/chat/api";
import { formatListPreview } from "@/features/chat/message-preview";
import { isConversationMuted } from "./conversation-muted";

/** In-app alerts for new messages on non-active chats (realtime). */
export function useMessageToasts({
  enabled,
  conversations,
  selectedConversationId,
  socketRef,
  socketGeneration,
}: {
  enabled: boolean;
  conversations: Conversation[];
  selectedConversationId: string | null | undefined;
  socketRef: React.MutableRefObject<WebSocket | null>;
  socketGeneration: number;
}) {
  const conversationsRef = useRef(conversations);
  const selectedConversationIdRef = useRef(selectedConversationId);
  useEffect(() => {
    conversationsRef.current = conversations;
    selectedConversationIdRef.current = selectedConversationId;
  }, [conversations, selectedConversationId]);

  useEffect(() => {
    if (!enabled) return;
    const socket = socketRef.current;
    if (!socket) return;
    const handler = (event: MessageEvent) => {
      try {
        const frame = JSON.parse(String(event.data)) as RealtimeFrame;
        if (frame.type !== "message.created.v1" || !frame.payload) return;
        const conversationId = frame.payload.conversation_id;
        if (
          !conversationId ||
          conversationId === selectedConversationIdRef.current
        )
          return;
        const row = conversationsRef.current.find(
          (conversation) => conversation.id === conversationId,
        );
        if (row && isConversationMuted(row)) return;
        const title = row?.title || "New message";
        const preview =
          formatListPreview({
            type: frame.payload.type,
            text: frame.payload.text,
            deleted: Boolean(frame.payload.deleted_at),
            group: row?.type === "GROUP",
            disappearing: Boolean(row?.disappear_after_seconds),
          }) ||
          row?.last_message_preview ||
          "New message";
        notify(`${title}: ${preview}`, { duration: 4500 });
      } catch {
        // ignore malformed frames
      }
    };
    socket.addEventListener("message", handler);
    return () => socket.removeEventListener("message", handler);
  }, [enabled, socketGeneration, socketRef]);
}
