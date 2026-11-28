/// Play-compliant permission policy. Runtime prompts stay contextual.
class PermissionPolicy {
  static const androidTiramisu = 33;

  static const contextual = <String>{
    'notifications',
    'camera',
    'microphone',
    'photos',
    'contacts',
  };

  /// Must remain empty. Never prompt the full permission set at process start.
  static const startupRequests = <String>{};

  /// Calling and location stay undeclared until those features ship.
  static const deferredUntilShipped = <String>{
    'calling',
    'location',
    'precise_location',
    'bluetooth_connect',
  };

  static bool requestLegacyStorage(int sdkInt) => sdkInt < androidTiramisu;

  /// Android 13+ shares media through the system photo picker.
  static bool usesSystemPhotoPicker(int sdkInt) => sdkInt >= androidTiramisu;

  static bool requestNotificationsRuntime(int sdkInt) =>
      sdkInt >= androidTiramisu;

  static String title(String permission) {
    switch (permission) {
      case 'notifications':
        return 'Allow notifications';
      case 'camera':
        return 'Allow camera';
      case 'microphone':
        return 'Allow microphone';
      case 'photos':
        return 'Allow photos';
      case 'contacts':
        return 'Allow contacts';
      default:
        return 'Allow access';
    }
  }

  static String rationale(String permission) {
    switch (permission) {
      case 'notifications':
        return 'GlobalChat can notify you about new messages while the app is in the background.';
      case 'camera':
        return 'The camera is used to scan a linking QR code or take a photo to send.';
      case 'microphone':
        return 'The microphone is used only when you record a voice note.';
      case 'photos':
        return 'Photo access lets you choose an image from your gallery to send or set as a profile photo.';
      case 'contacts':
        return 'GlobalChat can read names and numbers saved on this device. They stay on the device unless you save a contact in GlobalChat.';
      default:
        return 'This permission is used only for the action you started.';
    }
  }

  static String denied(String permission) {
    switch (permission) {
      case 'notifications':
        return 'Notifications are off. You can enable them later in Settings.';
      case 'camera':
        return 'Camera access is needed to scan QR codes or take a photo.';
      case 'microphone':
        return 'Microphone access is needed to record a voice note.';
      case 'photos':
        return 'Photo access is needed to pick an image from the gallery.';
      case 'contacts':
        return 'Contacts stay unused until you allow phone-book access.';
      default:
        return 'Permission was not granted.';
    }
  }

  static String settings(String permission) {
    return '${denied(permission)} Open Settings to allow it.';
  }
}
