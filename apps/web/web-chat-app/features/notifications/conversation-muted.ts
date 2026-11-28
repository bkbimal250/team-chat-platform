import type { Conversation } from "@/features/chat/api";

export function isConversationMuted(conversation: Conversation): boolean {
  const state = conversation.state;
  if (!state) return false;
  if (state.is_muted_forever) return true;
  if (state.muted_until) {
    return new Date(state.muted_until) > new Date();
  }
  return false;
}
