import '../../services/api/models/conversation_models.dart';

bool isConversationMuted(ConversationDto conversation) {
  final state = conversation.memberState;
  if (state == null) return false;
  if (state.isMutedForever) return true;
  final until = state.mutedUntil;
  if (until != null && until.isAfter(DateTime.now().toUtc())) return true;
  return false;
}
