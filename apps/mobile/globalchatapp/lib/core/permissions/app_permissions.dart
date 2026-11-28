import 'dart:io';

import 'package:flutter/material.dart';
import 'package:permission_handler/permission_handler.dart';

import 'permission_policy.dart';
import 'sms_otp_autofill.dart';

enum AppPermissionKind { notifications, camera, microphone, photos, contacts }

class AppPermissions {
  static bool _askedNotificationsThisProcess = false;

  @visibleForTesting
  static void resetNotificationPrompt() =>
      _askedNotificationsThisProcess = false;

  static Permission permissionOf(AppPermissionKind kind, {int sdkInt = 0}) {
    switch (kind) {
      case AppPermissionKind.notifications:
        return Permission.notification;
      case AppPermissionKind.camera:
        return Permission.camera;
      case AppPermissionKind.microphone:
        return Permission.microphone;
      case AppPermissionKind.photos:
        return PermissionPolicy.requestLegacyStorage(sdkInt)
            ? Permission.storage
            : Permission.photos;
      case AppPermissionKind.contacts:
        return Permission.contacts;
    }
  }

  static String _key(AppPermissionKind kind) => kind.name;

  /// Request one permission after an in-app explanation. Never batches.
  static Future<bool> ensure(
    BuildContext context,
    AppPermissionKind kind, {
    bool promptSettingsIfPermanent = true,
  }) async {
    if (kind == AppPermissionKind.photos) {
      return ensurePhotos(context);
    }
    final permission = permissionOf(kind);
    var status = await permission.status;
    if (status.isGranted || status.isLimited || status.isProvisional) {
      return true;
    }
    if (!context.mounted) return false;
    if (status.isPermanentlyDenied) {
      if (promptSettingsIfPermanent) {
        await _openSettingsDialog(context, kind);
      }
      return false;
    }
    final proceed = await _rationale(context, kind);
    if (!proceed || !context.mounted) return false;
    status = await permission.request();
    if (status.isGranted || status.isLimited || status.isProvisional) {
      return true;
    }
    if (!context.mounted) return false;
    if (status.isPermanentlyDenied && promptSettingsIfPermanent) {
      await _openSettingsDialog(context, kind);
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(PermissionPolicy.denied(_key(kind)))),
      );
    }
    return false;
  }

  static Future<bool> ensurePhotos(BuildContext context) async {
    if (Platform.isIOS) {
      final status = await Permission.photos.status;
      if (status.isGranted || status.isLimited || status.isProvisional) {
        return true;
      }
      if (!context.mounted) return false;
      return ensureAfterStatus(context, AppPermissionKind.photos, status);
    }
    if (!Platform.isAndroid) return true;
    final sdk = await androidSdkInt();
    if (sdk == 0 || PermissionPolicy.usesSystemPhotoPicker(sdk)) {
      return true;
    }
    final permission = permissionOf(AppPermissionKind.photos, sdkInt: sdk);
    final status = await permission.status;
    if (status.isGranted || status.isLimited || status.isProvisional) {
      return true;
    }
    if (!context.mounted) return false;
    return ensureAfterStatus(
      context,
      AppPermissionKind.photos,
      status,
      permission: permission,
    );
  }

  @visibleForTesting
  static Future<bool> ensureAfterStatus(
    BuildContext context,
    AppPermissionKind kind,
    PermissionStatus status, {
    Permission? permission,
    bool promptSettingsIfPermanent = true,
  }) async {
    if (status.isGranted || status.isLimited || status.isProvisional) {
      return true;
    }
    if (status.isPermanentlyDenied) {
      if (promptSettingsIfPermanent) {
        await _openSettingsDialog(context, kind);
      }
      return false;
    }
    final proceed = await _rationale(context, kind);
    if (!proceed || !context.mounted) return false;
    final next = await (permission ?? permissionOf(kind)).request();
    if (next.isGranted || next.isLimited || next.isProvisional) return true;
    if (!context.mounted) return false;
    if (next.isPermanentlyDenied && promptSettingsIfPermanent) {
      await _openSettingsDialog(context, kind);
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(PermissionPolicy.denied(_key(kind)))),
      );
    }
    return false;
  }

  /// After sign-in, once per process. Skips permanently denied to avoid nagging.
  static Future<void> promptNotificationsAfterSignIn(
    BuildContext context,
  ) async {
    if (_askedNotificationsThisProcess) return;
    _askedNotificationsThisProcess = true;
    if (!Platform.isAndroid && !Platform.isIOS) return;
    final status = await Permission.notification.status;
    if (status.isGranted ||
        status.isLimited ||
        status.isProvisional ||
        status.isPermanentlyDenied) {
      return;
    }
    if (!context.mounted) return;
    await ensure(
      context,
      AppPermissionKind.notifications,
      promptSettingsIfPermanent: false,
    );
  }

  static Future<bool> _rationale(
    BuildContext context,
    AppPermissionKind kind,
  ) async {
    final key = _key(kind);
    final allowed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(PermissionPolicy.title(key)),
        content: Text(PermissionPolicy.rationale(key)),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Not now'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Continue'),
          ),
        ],
      ),
    );
    return allowed ?? false;
  }

  static Future<void> _openSettingsDialog(
    BuildContext context,
    AppPermissionKind kind,
  ) async {
    final key = _key(kind);
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(PermissionPolicy.title(key)),
        content: Text(PermissionPolicy.settings(key)),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Not now'),
          ),
          FilledButton(
            onPressed: () async {
              Navigator.pop(ctx);
              await openAppSettings();
            },
            child: const Text('Open Settings'),
          ),
        ],
      ),
    );
  }
}
