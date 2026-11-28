import 'dart:io';

import 'package:flutter/services.dart';

class DeviceContact {
  const DeviceContact({required this.name, required this.phone});

  final String name;
  final String phone;

  factory DeviceContact.fromMap(Map<dynamic, dynamic> raw) {
    return DeviceContact(
      name: (raw['name'] as String?)?.trim().isNotEmpty == true
          ? raw['name'] as String
          : (raw['phone'] as String? ?? ''),
      phone: raw['phone'] as String? ?? '',
    );
  }
}

Future<List<DeviceContact>> loadDeviceContacts({MethodChannel? channel}) async {
  if (!Platform.isAndroid) return const [];
  try {
    final raw =
        await (channel ??
                const MethodChannel('com.bimalglobal.globalchat/permissions'))
            .invokeMethod<List<dynamic>>('deviceContacts');
    return (raw ?? const [])
        .whereType<Map<dynamic, dynamic>>()
        .map(DeviceContact.fromMap)
        .where((c) => c.phone.isNotEmpty)
        .toList();
  } catch (_) {
    return const [];
  }
}
