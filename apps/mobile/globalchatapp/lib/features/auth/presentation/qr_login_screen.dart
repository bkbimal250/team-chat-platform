import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../../theme/tokens/gc_spacing.dart';
import '../application/auth_controller.dart';
import '../data/phone_number.dart';
import 'widgets/auth_scaffold.dart';

class QrLoginScreen extends ConsumerStatefulWidget {
  const QrLoginScreen({super.key});

  @override
  ConsumerState<QrLoginScreen> createState() => _QrLoginScreenState();
}

class _QrLoginScreenState extends ConsumerState<QrLoginScreen> {
  var _generation = 0;
  var _ready = false;
  var _busy = false;
  String _status = 'Creating secure QR…';
  String? _payload;
  String? _challengeId;
  String? _secret;
  DateTime? _expiresAt;
  Timer? _poll;
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    Future.microtask(_start);
  }

  @override
  void dispose() {
    _poll?.cancel();
    _tick?.cancel();
    super.dispose();
  }

  Future<void> _start() async {
    final generation = ++_generation;
    _poll?.cancel();
    _tick?.cancel();
    setState(() {
      _ready = false;
      _status = 'Creating secure QR…';
      _payload = null;
    });
    try {
      final challenge =
          await ref.read(authRepositoryProvider).createQrChallenge();
      if (!mounted || generation != _generation) return;
      final parsed = parseQrPayload(challenge.payload) ??
          parseQrPayload('globalchat-link:${challenge.payload}');
      if (parsed == null || parsed.id != challenge.challengeId) {
        setState(() => _status = 'QR link is unavailable. Use phone login.');
        return;
      }
      setState(() {
        _challengeId = parsed.id;
        _secret = parsed.secret;
        _payload = 'globalchat-link:${parsed.id}.${parsed.secret}';
        _expiresAt = challenge.expiresAt;
        _ready = true;
        _status = 'Scan from an authenticated GlobalChat device.';
      });
      _tick = Timer.periodic(const Duration(seconds: 1), (_) {
        final expires = _expiresAt;
        if (!mounted || expires == null) return;
        if (DateTime.now().isAfter(expires)) {
          _poll?.cancel();
          _tick?.cancel();
          setState(() {
            _ready = false;
            _status = 'QR expired. Generate a new code.';
          });
        } else {
          setState(() {});
        }
      });
      _poll = Timer.periodic(const Duration(seconds: 2), (_) => _check());
    } catch (e) {
      if (!mounted || generation != _generation) return;
      setState(() {
        _ready = false;
        _status = authErrorMessage(e, 'QR unavailable.');
      });
    }
  }

  Future<void> _check() async {
    final id = _challengeId;
    final secret = _secret;
    if (id == null || secret == null || _busy) return;
    try {
      final status =
          await ref.read(authRepositoryProvider).qrChallengeStatus(id);
      if (!mounted) return;
      if (status == 'AUTHORIZED') {
        _poll?.cancel();
        _tick?.cancel();
        setState(() => _busy = true);
        final ok = await ref
            .read(authControllerProvider.notifier)
            .consumeQrLogin(challengeId: id, secret: secret);
        if (!mounted) return;
        if (ok) {
          context.go('/device-setup');
          return;
        }
        setState(() {
          _busy = false;
          _ready = false;
          _status = 'Could not finish linking. Generate a new code.';
        });
        return;
      }
      if (status != 'PENDING') {
        _poll?.cancel();
        _tick?.cancel();
        setState(() {
          _ready = false;
          _status = 'QR ${status.toLowerCase()}. Generate a new code.';
        });
      }
    } catch (_) {
      if (!mounted) return;
      setState(() => _status = 'Connection lost. Waiting to reconnect…');
    }
  }

  @override
  Widget build(BuildContext context) {
    final remaining = _expiresAt == null
        ? 0
        : _expiresAt!.difference(DateTime.now()).inSeconds.clamp(0, 9999);
    return AuthScaffold(
      title: 'Link with QR',
      subtitle:
          'Scan this code from GlobalChat on your existing device, then approve the link.',
      footer: TextButton(
        onPressed: () => context.go('/login'),
        child: const Text('Back to sign in'),
      ),
      child: Column(
        children: [
          if (_ready && _payload != null)
            QrImageView(
              data: _payload!,
              size: 220,
            ),
          const SizedBox(height: GcSpacing.md),
          Text(_status, textAlign: TextAlign.center),
          if (_ready)
            Padding(
              padding: const EdgeInsets.only(top: GcSpacing.sm),
              child: Text('Expires in ${remaining}s'),
            ),
          const SizedBox(height: GcSpacing.md),
          OutlinedButton(
            onPressed: _busy ? null : _start,
            child: const Text('Refresh QR'),
          ),
        ],
      ),
    );
  }
}
