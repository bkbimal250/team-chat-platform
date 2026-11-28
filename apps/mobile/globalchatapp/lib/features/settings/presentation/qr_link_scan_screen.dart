import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../../../core/permissions/app_permissions.dart';
import '../../../services/api/providers/api_providers.dart';
import '../../auth/data/phone_number.dart';
import '../../../theme/tokens/gc_spacing.dart';

class QrLinkScanScreen extends ConsumerStatefulWidget {
  const QrLinkScanScreen({super.key});

  @override
  ConsumerState<QrLinkScanScreen> createState() => _QrLinkScanScreenState();
}

class _QrLinkScanScreenState extends ConsumerState<QrLinkScanScreen> {
  final _controller = MobileScannerController(autoStart: false);
  QrLinkPayload? _scanned;
  var _busy = false;
  var _cameraReady = false;
  String _message = 'Point your camera at the new device’s QR code.';

  @override
  void initState() {
    super.initState();
    Future.microtask(_prepareCamera);
  }

  Future<void> _prepareCamera() async {
    final allowed = await AppPermissions.ensure(
      context,
      AppPermissionKind.camera,
    );
    if (!mounted) return;
    if (!allowed) {
      setState(() {
        _cameraReady = false;
        _message = 'Camera access is needed to scan a linking QR code.';
      });
      return;
    }
    setState(() => _cameraReady = true);
    await _controller.start();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _onDetect(BarcodeCapture capture) {
    if (_scanned != null || _busy) return;
    for (final barcode in capture.barcodes) {
      final raw = barcode.rawValue;
      if (raw == null) continue;
      final parsed = parseQrPayload(raw);
      if (parsed != null) {
        setState(() {
          _scanned = parsed;
          _message = 'Review this device link before approving.';
        });
        _controller.stop();
        return;
      }
    }
  }

  Future<void> _approve() async {
    final scanned = _scanned;
    if (scanned == null || _busy) return;
    setState(() => _busy = true);
    try {
      await ref
          .read(devicesApiProvider)
          .authorizeQr(challengeId: scanned.id, secret: scanned.secret);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Device approved. Complete sign-in on the new device.'),
        ),
      );
      context.pop(true);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _scanned = null;
        _message = authErrorMessage(
          e,
          'Unable to approve. The QR may be expired or already used.',
        );
      });
      await _controller.start();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Link a device')),
      body: Padding(
        padding: const EdgeInsets.all(GcSpacing.md),
        child: Column(
          children: [
            Expanded(
              child: ClipRRect(
                borderRadius: BorderRadius.circular(24),
                child: _cameraReady
                    ? MobileScanner(
                        controller: _controller,
                        onDetect: _onDetect,
                      )
                    : Center(
                        child: TextButton(
                          onPressed: _prepareCamera,
                          child: const Text('Allow camera and scan'),
                        ),
                      ),
              ),
            ),
            const SizedBox(height: GcSpacing.md),
            Text(_message, textAlign: TextAlign.center),
            if (_scanned != null) ...[
              const SizedBox(height: GcSpacing.md),
              FilledButton(
                onPressed: _busy ? null : _approve,
                child: Text(_busy ? 'Approving…' : 'Approve device link'),
              ),
              TextButton(
                onPressed: _busy
                    ? null
                    : () async {
                        setState(() {
                          _scanned = null;
                          _message =
                              'Point your camera at the new device’s QR code.';
                        });
                        await _controller.start();
                      },
                child: const Text('Scan again'),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
