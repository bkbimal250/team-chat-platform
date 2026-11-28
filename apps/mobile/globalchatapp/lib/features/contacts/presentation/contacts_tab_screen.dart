import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../components/ui/gc_empty_state.dart';
import '../../../components/ui/gc_loading.dart';
import '../../../components/ui/gc_profile_avatar.dart';
import '../../../core/permissions/app_permissions.dart';
import '../../../core/permissions/device_contacts.dart';
import '../application/contacts_controller.dart';

class ContactsTabScreen extends ConsumerStatefulWidget {
  const ContactsTabScreen({super.key});

  @override
  ConsumerState<ContactsTabScreen> createState() => _ContactsTabScreenState();
}

class _ContactsTabScreenState extends ConsumerState<ContactsTabScreen> {
  String _query = '';

  Future<void> _importPhoneContacts() async {
    final allowed = await AppPermissions.ensure(
      context,
      AppPermissionKind.contacts,
    );
    if (!allowed || !mounted) return;
    final device = await loadDeviceContacts();
    if (!mounted) return;
    if (device.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('No phone numbers found on this device.')),
      );
      return;
    }
    await showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: ListView(
          children: [
            const ListTile(
              title: Text('Phone contacts'),
              subtitle: Text(
                'Names stay on this device. Start a chat from New chat for people already on GlobalChat.',
              ),
            ),
            ...device.map(
              (c) => ListTile(title: Text(c.name), subtitle: Text(c.phone)),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final contacts = ref.watch(contactsControllerProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Contacts'),
        actions: [
          IconButton(
            onPressed: () =>
                ref.read(contactsControllerProvider.notifier).refresh(),
            icon: const Icon(Icons.refresh_rounded),
            tooltip: 'Refresh',
          ),
          IconButton(
            onPressed: _importPhoneContacts,
            icon: const Icon(Icons.import_contacts_rounded),
            tooltip: 'Phone contacts',
          ),
        ],
      ),
      body: contacts.when(
        loading: () => const GcLoading(),
        error: (e, _) => GcEmptyState(
          icon: Icons.cloud_off_outlined,
          title: 'Could not load contacts',
          message: e.toString(),
          actionLabel: 'Retry',
          onAction: () =>
              ref.read(contactsControllerProvider.notifier).refresh(),
        ),
        data: (items) {
          final q = _query.trim().toLowerCase();
          final filtered = q.isEmpty
              ? items
              : items
                    .where(
                      (c) =>
                          c.title.toLowerCase().contains(q) ||
                          (c.subtitle ?? '').toLowerCase().contains(q),
                    )
                    .toList();
          if (items.isEmpty) {
            return const GcEmptyState(
              icon: Icons.people_outline_rounded,
              title: 'No contacts yet',
              message: 'Saved contacts with registered users appear here for chat and groups.',
            );
          }
          return Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
                child: TextField(
                  decoration: const InputDecoration(
                    hintText: 'Search contacts',
                    prefixIcon: Icon(Icons.search_rounded),
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                  onChanged: (value) => setState(() => _query = value),
                ),
              ),
              Expanded(
                child: filtered.isEmpty
                    ? const GcEmptyState(
                        icon: Icons.search_off_rounded,
                        title: 'No matching contacts',
                        message: 'Try a different name.',
                      )
                    : ListView.separated(
                        itemCount: filtered.length,
                        separatorBuilder: (_, _) => const Divider(height: 1),
                        itemBuilder: (context, index) {
                          final contact = filtered[index];
                          return ListTile(
                            leading: GcProfileAvatar(
                              label: contact.title,
                              mediaId: contact.avatarMediaId,
                            ),
                            title: Text(contact.title),
                            subtitle: contact.contactIdentityId == null
                                ? const Text('Not on GlobalChat')
                                : Text(contact.subtitle ?? 'Registered'),
                            onTap: contact.contactIdentityId == null
                                ? null
                                : () => context.push('/new-chat'),
                          );
                        },
                      ),
              ),
            ],
          );
        },
      ),
    );
  }
}
