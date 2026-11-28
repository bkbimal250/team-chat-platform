export type NotificationPreferences = {
  push_enabled: boolean;
  preview: string;
  message_notifications: boolean;
  group_notifications: boolean;
  sound_enabled: boolean;
  vibration_enabled: boolean;
};

type ApiPreferencesRow = {
  push_enabled?: boolean;
  preview?: string;
  notification_preview?: string;
  message_notifications?: boolean;
  group_notifications?: boolean;
  sound_enabled?: boolean;
  vibration_enabled?: boolean;
};

export function normalizePreferences(row: ApiPreferencesRow): NotificationPreferences {
  return {
    push_enabled: row.push_enabled ?? true,
    preview: row.preview ?? row.notification_preview ?? "FULL",
    message_notifications: row.message_notifications ?? true,
    group_notifications: row.group_notifications ?? true,
    sound_enabled: row.sound_enabled ?? true,
    vibration_enabled: row.vibration_enabled ?? true,
  };
}

export function preferencesPatchBody(prefs: NotificationPreferences) {
  return {
    push_enabled: prefs.push_enabled,
    notification_preview: prefs.preview,
    message_notifications: prefs.message_notifications,
    group_notifications: prefs.group_notifications,
    sound_enabled: prefs.sound_enabled,
    vibration_enabled: prefs.vibration_enabled,
  };
}
