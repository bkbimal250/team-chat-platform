import 'package:flutter_test/flutter_test.dart';
import 'package:globalchatapp/features/notifications/conversation_muted.dart';
import 'package:globalchatapp/services/api/models/conversation_models.dart';

ConversationDto conv({ConversationMemberStateDto? state}) => ConversationDto(
      id: 'c',
      scope: 'PERSONAL',
      type: 'DIRECT',
      memberState: state,
    );

void main() {
  test('muted forever', () {
    expect(
      isConversationMuted(
        conv(
          state: const ConversationMemberStateDto(isMutedForever: true),
        ),
      ),
      isTrue,
    );
  });

  test('muted until future', () {
    expect(
      isConversationMuted(
        conv(
          state: ConversationMemberStateDto(
            mutedUntil: DateTime.now().toUtc().add(const Duration(hours: 1)),
          ),
        ),
      ),
      isTrue,
    );
  });

  test('not muted when state absent', () {
    expect(isConversationMuted(conv()), isFalse);
  });
}
