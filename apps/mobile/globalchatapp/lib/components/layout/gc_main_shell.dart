import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/navigation/main_tab.dart';
import '../../core/permissions/app_permissions.dart';
import '../../features/chats/application/chats_controller.dart';
import '../../features/chats/application/chats_unread.dart';
import '../../theme/tokens/gc_colors.dart';

class GcMainShell extends ConsumerStatefulWidget {
  const GcMainShell({super.key, required this.navigationShell});

  final StatefulNavigationShell navigationShell;

  @override
  ConsumerState<GcMainShell> createState() => _GcMainShellState();
}

class _GcMainShellState extends ConsumerState<GcMainShell> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      AppPermissions.promptNotificationsAfterSignIn(context);
    });
  }

  void _onTap(int index) {
    widget.navigationShell.goBranch(
      index,
      initialLocation: index == widget.navigationShell.currentIndex,
    );
  }

  Widget _badgedIcon(Widget icon, int count) {
    if (count <= 0) return icon;
    final label = count > 99 ? '99+' : '$count';
    return Badge(
      label: Text(label),
      backgroundColor: GcColors.chatAccent,
      child: icon,
    );
  }

  @override
  Widget build(BuildContext context) {
    final navigationShell = widget.navigationShell;
    final chatsAsync = ref.watch(chatsControllerProvider);
    final chatsUnread = chatsAsync.maybeWhen(
      data: chatsUnreadTotal,
      orElse: () => 0,
    );

    return Scaffold(
      body: navigationShell,
      bottomNavigationBar: NavigationBar(
        selectedIndex: navigationShell.currentIndex,
        onDestinationSelected: _onTap,
        indicatorColor: GcColors.chatAccent.withValues(alpha: 0.14),
        destinations: [
          NavigationDestination(
            icon: _badgedIcon(
              const Icon(Icons.chat_bubble_outline_rounded),
              chatsUnread,
            ),
            selectedIcon: _badgedIcon(
              const Icon(Icons.chat_bubble_rounded),
              chatsUnread,
            ),
            label: MainTab.chats.label,
          ),
          NavigationDestination(
            icon: const Icon(Icons.notifications_none_rounded),
            selectedIcon: const Icon(Icons.notifications_rounded),
            label: MainTab.updates.label,
          ),
          NavigationDestination(
            icon: const Icon(Icons.people_outline_rounded),
            selectedIcon: const Icon(Icons.people_rounded),
            label: MainTab.contacts.label,
          ),
          NavigationDestination(
            icon: const Icon(Icons.apartment_outlined),
            selectedIcon: const Icon(Icons.apartment_rounded),
            label: MainTab.workspace.label,
          ),
          NavigationDestination(
            icon: const Icon(Icons.settings_outlined),
            selectedIcon: const Icon(Icons.settings_rounded),
            label: MainTab.settings.label,
          ),
        ],
      ),
    );
  }
}
