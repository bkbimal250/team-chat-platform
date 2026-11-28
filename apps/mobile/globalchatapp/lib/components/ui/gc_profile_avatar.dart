import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../services/api/providers/api_providers.dart';
import 'gc_avatar.dart';

/// Resolves a short-lived private photo URL using the current signed-in session.
class GcProfileAvatar extends ConsumerStatefulWidget {
  const GcProfileAvatar({super.key, required this.label, this.mediaId});

  final String label;
  final String? mediaId;

  @override
  ConsumerState<GcProfileAvatar> createState() => _GcProfileAvatarState();
}

class _GcProfileAvatarState extends ConsumerState<GcProfileAvatar> {
  String? _url;
  Timer? _refresh;

  @override
  void initState() {
    super.initState();
    if (widget.mediaId != null) unawaited(_load(widget.mediaId!));
  }

  @override
  void didUpdateWidget(covariant GcProfileAvatar oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.mediaId == widget.mediaId) return;
    _refresh?.cancel();
    _url = null;
    if (widget.mediaId != null) unawaited(_load(widget.mediaId!));
  }

  Future<void> _load(String id) async {
    String? url;
    try {
      url = await ref.read(userApiProvider).photoUrl(id);
    } catch (_) {
      // An expired or newly private photo becomes initials.
    }
    if (!mounted || widget.mediaId != id) return;
    setState(() => _url = url);
    _refresh?.cancel();
    _refresh = Timer(const Duration(seconds: 30), () => _load(id));
  }

  @override
  void dispose() {
    _refresh?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) =>
      GcAvatar(label: widget.label, imageUrl: _url);
}
