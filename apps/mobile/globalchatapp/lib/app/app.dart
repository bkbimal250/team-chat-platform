import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../features/appearance/appearance_controller.dart';
import '../theme/gc_theme.dart';
import 'navigation/app_router.dart';

class GlobalChatApp extends ConsumerWidget {
  const GlobalChatApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final themeMode = ref.watch(
      appearanceProvider.select((state) => state.themeMode),
    );
    final light = ref.watch(
      appearanceProvider.select((state) => state.paletteFor(Brightness.light)),
    );
    final dark = ref.watch(
      appearanceProvider.select((state) => state.paletteFor(Brightness.dark)),
    );
    final router = ref.watch(goRouterProvider);
    return MaterialApp.router(
      title: 'GlobalChat',
      debugShowCheckedModeBanner: false,
      themeMode: themeMode,
      theme: GcTheme.light(light),
      darkTheme: GcTheme.dark(dark),
      routerConfig: router,
    );
  }
}
