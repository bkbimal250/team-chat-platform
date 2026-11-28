import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../chats/application/chats_controller.dart';
import '../../contacts/application/contacts_controller.dart';
import '../../../services/api/models/conversation_models.dart';

class SearchScreen extends ConsumerStatefulWidget {
  const SearchScreen({super.key});

  @override
  ConsumerState<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends ConsumerState<SearchScreen> {
  String _query = '';

  @override
  Widget build(BuildContext context) {
    ref.watch(chatsControllerProvider);
    final chats =
        ref.read(chatsControllerProvider.notifier).allConversations;
    final contacts = ref.watch(contactsControllerProvider).value ?? [];
    final q = _query.trim().toLowerCase();
    final allChats = chats;
    bool match(ConversationDto c) {
      if (q.isEmpty) return false;
      return [
        c.listTitle,
        c.type,
        c.lastMessagePreview ?? '',
      ].join(' ').toLowerCase().contains(q);
    }

    final chatHits = allChats.where((c) => !c.isGroup && match(c)).toList();
    final groupHits = allChats.where((c) => c.isGroup && match(c)).toList();
    final previewHits = allChats
        .where(
          (c) =>
              q.isNotEmpty &&
              (c.lastMessagePreview ?? '').toLowerCase().contains(q),
        )
        .toList();
    final contactHits = contacts
        .where(
          (c) =>
              q.isNotEmpty &&
              [
                c.title,
                c.subtitle ?? '',
              ].join(' ').toLowerCase().contains(q),
        )
        .toList();
    final personalHits = [...chatHits, ...groupHits]
        .where((c) => c.isPersonal)
        .toList();
    final workspaceHits = [...chatHits, ...groupHits]
        .where((c) => c.isWorkspace)
        .toList();

    return Scaffold(
      appBar: AppBar(
        title: TextField(
          autofocus: true,
          decoration: const InputDecoration(
            hintText: 'Search chats, groups, and contacts',
            border: InputBorder.none,
          ),
          onChanged: (value) => setState(() => _query = value),
        ),
      ),
      body: q.isEmpty
          ? const Center(
              child: Text('Search chats, groups, contacts, and previews.'),
            )
          : ListView(
              children: [
                if (personalHits.isNotEmpty) ...[
                  const ListTile(title: Text('Personal chats')),
                  ...personalHits.map(_chatTile),
                ],
                if (workspaceHits.isNotEmpty) ...[
                  const ListTile(title: Text('Workspace chats')),
                  ...workspaceHits.map(_chatTile),
                ],
                if (groupHits.isNotEmpty &&
                    personalHits.isEmpty &&
                    workspaceHits.isEmpty) ...[
                  const ListTile(title: Text('Groups')),
                  ...groupHits.map(_chatTile),
                ],
                if (contactHits.isNotEmpty) ...[
                  const ListTile(title: Text('Contacts')),
                  ...contactHits.map(
                    (c) => ListTile(
                      leading: const Icon(Icons.person_outline),
                      title: Text(c.title),
                      subtitle: Text(c.subtitle ?? ''),
                      onTap: () => context.push('/new-chat'),
                    ),
                  ),
                ],
                if (previewHits.isNotEmpty) ...[
                  const ListTile(title: Text('Messages')),
                  ...previewHits.map(
                    (c) => ListTile(
                      leading: const Icon(Icons.chat_bubble_outline),
                      title: Text(c.listTitle),
                      subtitle: Text(c.lastMessagePreview ?? ''),
                      onTap: () => context.push('/chat/${c.id}'),
                    ),
                  ),
                ],
                if (personalHits.isEmpty &&
                    workspaceHits.isEmpty &&
                    contactHits.isEmpty &&
                    previewHits.isEmpty)
                  const ListTile(
                    title: Text('No results'),
                    subtitle: Text(
                      'Full message history search is not available yet.',
                    ),
                  ),
              ],
            ),
    );
  }

  Widget _chatTile(ConversationDto c) => ListTile(
        leading: Icon(c.isGroup ? Icons.groups_outlined : Icons.chat_outlined),
        title: Text(c.listTitle),
        subtitle: Text(
          [
            if (c.isGroup) 'Group',
            if (c.isPersonal) 'Personal' else 'Workspace',
            c.lastMessagePreview ?? '',
          ].where((part) => part.isNotEmpty).join(' · '),
        ),
        onTap: () => context.push('/chat/${c.id}'),
      );
}
