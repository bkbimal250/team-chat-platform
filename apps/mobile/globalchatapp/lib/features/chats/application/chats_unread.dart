import '../../../services/api/models/conversation_models.dart';
import 'chat_list_query.dart';

int chatsUnreadTotal(List<ConversationDto> conversations) => conversations
    .where((c) => !isConversationArchived(c))
    .fold(0, (sum, c) => sum + c.unreadCount);
