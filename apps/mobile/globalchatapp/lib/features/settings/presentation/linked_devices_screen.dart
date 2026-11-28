import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../components/ui/gc_loading.dart';
import '../../../services/api/models/device_list_entry.dart';
import '../../../services/api/models/e2ee_models.dart';
import '../../../services/api/providers/api_providers.dart';
import '../../auth/application/auth_controller.dart';
import 'linked_device_format.dart';

class LinkedDevicesScreen extends ConsumerStatefulWidget {
  const LinkedDevicesScreen({super.key});

  @override
  ConsumerState<LinkedDevicesScreen> createState() =>
      _LinkedDevicesScreenState();
}

class _LinkedDevicesScreenState extends ConsumerState<LinkedDevicesScreen> {
  var _loading = true;
  bool _revoking = false;
  String? _error;
  List<DeviceListEntryDto> _devices = const [];
  Map<String, PublicDeviceE2eeDto> _keyBundles = const {};

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final devices = await ref.read(devicesApiProvider).listDevices();
      devices.sort((a, b) {
        if (a.isCurrent != b.isCurrent) return a.isCurrent ? -1 : 1;
        final aSeen = a.lastSeenAt ?? DateTime.fromMillisecondsSinceEpoch(0);
        final bSeen = b.lastSeenAt ?? DateTime.fromMillisecondsSinceEpoch(0);
        return bSeen.compareTo(aSeen);
      });
      final identityId = ref.read(authControllerProvider).user?.identityId;
      var keyBundles = <String, PublicDeviceE2eeDto>{};
      if (identityId != null) {
        try {
          final bundles = await ref
              .read(e2eeApiProvider)
              .listUserDevices(identityId);
          keyBundles = {for (final bundle in bundles) bundle.deviceId: bundle};
        } catch (_) {
          // Key metadata is optional; registered devices still need to appear.
        }
      }
      if (!mounted) return;
      setState(() {
        _devices = devices;
        _keyBundles = keyBundles;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Could not load devices.';
      });
    }
  }

  Widget? _deviceAction(DeviceListEntryDto device) {
    if (device.isCurrent || device.status.toUpperCase() != 'ACTIVE') {
      return null;
    }
    return TextButton(
      onPressed: _revoking ? null : () => _revoke(device),
      child: const Text('Log out'),
    );
  }

  Future<void> _revokeOthers() async {
    final others = _devices
        .where(
          (d) => !d.isCurrent && d.status.toUpperCase() != 'REVOKED',
        )
        .toList();
    if (others.isEmpty || _revoking) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Log out all other devices?'),
        content: Text(
          '${others.length} device${others.length == 1 ? '' : 's'} will be '
          'signed out and will stop receiving new encrypted messages.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Log out others'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() => _revoking = true);
    try {
      for (final device in others) {
        await ref.read(devicesApiProvider).revoke(device.id);
      }
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Other devices were logged out.')),
        );
        await _load();
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Could not log out every device. Please retry.'),
          ),
        );
        await _load();
      }
    } finally {
      if (mounted) setState(() => _revoking = false);
    }
  }

  Future<void> _revoke(DeviceListEntryDto device) async {
    if (_revoking) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text('Log out ${device.deviceName}?'),
        content: Text(
          '${device.deviceName} will be signed out and will stop receiving '
          'new end-to-end encrypted messages. They will need to sign in or '
          'link again to read new chats.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Log out'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() => _revoking = true);
    try {
      await ref.read(devicesApiProvider).revoke(device.id);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('${device.deviceName} was logged out.')),
        );
        await _load();
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Could not log out device. Please retry.'),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _revoking = false);
    }
  }

  List<DeviceListEntryDto> _section(bool current) =>
      _devices.where((d) => d.isCurrent == current).toList();

  Widget _deviceTile(DeviceListEntryDto d) {
    final isCurrent = d.isCurrent;
    final bundle = _keyBundles[d.id];
    final hasKeys = bundle?.registrationId != null;
    final revoked = d.status.toUpperCase() == 'REVOKED';
    return ListTile(
      leading: Icon(
        d.platform.toUpperCase() == 'WEB'
            ? Icons.computer_rounded
            : Icons.phone_android_rounded,
      ),
      title: Row(
        children: [
          Expanded(child: Text(d.deviceName)),
          if (isCurrent)
            const Padding(
              padding: EdgeInsets.only(left: 8),
              child: Chip(
                label: Text('This device'),
                visualDensity: VisualDensity.compact,
              ),
            ),
        ],
      ),
      subtitle: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            '${formatLinkedDevicePlatform(d.platform, model: d.deviceModel)} · '
            '${revoked ? 'Logged out' : 'Active'}',
          ),
          Text(
            formatLastActive(d.lastSeenAt),
            style: Theme.of(context).textTheme.labelSmall,
          ),
          Text(
            e2eeDeviceLabel(d.status, hasKeys),
            style: Theme.of(context).textTheme.labelSmall,
          ),
        ],
      ),
      trailing: isCurrent ? null : _deviceAction(d),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Linked devices'),
        actions: [
          IconButton(
            tooltip: 'Scan QR to link a device',
            onPressed: _loading
                ? null
                : () async {
                    final linked = await context.push<bool>('/qr-scan');
                    if (linked == true && mounted) await _load();
                  },
            icon: const Icon(Icons.qr_code_scanner_rounded),
          ),
          IconButton(
            tooltip: 'Log out other devices',
            onPressed: _loading || _revoking ? null : _revokeOthers,
            icon: const Icon(Icons.logout_rounded),
          ),
          IconButton(
            onPressed: _loading ? null : _load,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: _loading
          ? const GcLoading()
          : _error != null
          ? Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(_error!),
                  TextButton(onPressed: _load, child: const Text('Retry')),
                ],
              ),
            )
          : _devices.isEmpty
          ? const Center(child: Text('No devices registered'))
          : ListView(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
                  child: Text(
                    'To link a browser or tablet, open GlobalChat there and '
                    'choose Link with QR, then scan that code here.',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ),
                if (_section(true).isNotEmpty) ...[
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                    child: Text(
                      'This device',
                      style: Theme.of(context).textTheme.titleSmall,
                    ),
                  ),
                  ..._section(true).map(_deviceTile),
                ],
                if (_section(false).isNotEmpty) ...[
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
                    child: Text(
                      'Other devices',
                      style: Theme.of(context).textTheme.titleSmall,
                    ),
                  ),
                  ..._section(false).map(_deviceTile),
                ],
              ],
            ),
    );
  }
}
