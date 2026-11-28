"use client";

import { useEffect, useMemo, useState } from "react";
import { Bell, Eye, MessageCircle, Users, Volume2, Vibrate } from "lucide-react";
import { notify } from "@/components/ui/toast";
import { apiRequest } from "@/lib/api/client";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { DetailScaffold } from "@/components/ui/detail-scaffold";
import { Switch } from "@/components/ui/switch";
import { ActionBar } from "@/components/content/action-bar";
import { Section } from "@/components/content/section";
import { SettingRow } from "@/components/content/setting-row";
import { previewModeLabel } from "@/components/content/labels";
import {
  normalizePreferences,
  preferencesPatchBody,
  type NotificationPreferences,
} from "./preferences-model";

export function NotificationSettings({ token }: { token: string }) {
  const [preferences, setPreferences] = useState<NotificationPreferences | null>(
    null,
  );
  const [baseline, setBaseline] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [permission, setPermission] = useState<string>("checking");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const timer = setTimeout(
      () =>
        setPermission(
          typeof Notification === "undefined" ? "unsupported" : Notification.permission,
        ),
      0,
    );
    let active = true;
    apiRequest<Record<string, unknown>>(
      "/api/v1/notifications/preferences",
      {},
      token,
    )
      .then((row) => {
        if (active) {
          const normalized = normalizePreferences(row);
          setPreferences(normalized);
          setBaseline(JSON.stringify(normalized));
        }
      })
      .catch(() => {
        if (active) setError("Notification preferences unavailable.");
      });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [token, retry]);

  const dirty = useMemo(
    () => !!preferences && baseline && JSON.stringify(preferences) !== baseline,
    [preferences, baseline],
  );

  async function requestPermission() {
    try {
      setPermission(await Notification.requestPermission());
    } catch {
      setError("Notification permission could not be requested.");
    }
  }

  async function save() {
    if (!preferences || busy) return;
    setBusy(true);
    setSaved(false);
    setError("");
    try {
      const row = await apiRequest<Record<string, unknown>>(
        "/api/v1/notifications/preferences",
        {
          method: "PATCH",
          body: JSON.stringify(preferencesPatchBody(preferences)),
        },
        token,
      );
      const normalized = normalizePreferences(row);
      setPreferences(normalized);
      setBaseline(JSON.stringify(normalized));
      setSaved(true);
      notify("Settings saved.");
    } catch {
      setError("Preferences were not saved. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  function update(patch: Partial<NotificationPreferences>) {
    if (!preferences) return;
    setSaved(false);
    setPreferences({ ...preferences, ...patch });
  }

  return (
    <DetailScaffold
      width="narrow"
      title="Notifications"
      subtitle="Message alerts, groups, sounds, and preview privacy."
    >
      <Section title="This browser">
        <SettingRow
          icon={Bell}
          title="Browser permission"
          description={
            permission === "denied"
              ? "Notifications are blocked in your browser settings."
              : permission === "granted"
                ? "This browser can show notifications when push is enabled."
                : "Allow notifications when prompted."
          }
          control={
            permission === "default" ? (
              <Button type="button" variant="outline" onClick={() => void requestPermission()}>
                Allow notifications
              </Button>
            ) : (
              <span className="text-sm capitalize text-aurora-muted">{permission}</span>
            )
          }
        />
        <p className="px-4 pb-3 text-xs text-aurora-muted">
          Per-chat mute is in the chat profile drawer. Workspace delivery still depends on
          your organization push configuration.
        </p>
      </Section>
      {error && (
        <div className="mb-4">
          <AlertBanner message={error} />
          <button
            type="button"
            className="mt-2 text-sm underline"
            onClick={() => {
              setError("");
              setRetry((v) => v + 1);
            }}
          >
            Retry loading
          </button>
        </div>
      )}
      {!preferences ? (
        <p role="status" className="animate-pulse text-sm text-aurora-muted">
          Loading preferences…
        </p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Section title="Message alerts">
            <SettingRow
              icon={Bell}
              title="Push notifications"
              description="Master switch for push alerts on this account."
              control={
                <Switch
                  label="Push notifications"
                  checked={preferences.push_enabled}
                  onChange={(v) => update({ push_enabled: v })}
                />
              }
            />
            <SettingRow
              icon={MessageCircle}
              title="Direct messages"
              description="Alerts for one-to-one chats."
              control={
                <Switch
                  label="Direct messages"
                  checked={preferences.message_notifications}
                  disabled={!preferences.push_enabled}
                  onChange={(v) => update({ message_notifications: v })}
                />
              }
            />
            <SettingRow
              icon={Users}
              title="Group messages"
              description="Alerts for group chats."
              control={
                <Switch
                  label="Group messages"
                  checked={preferences.group_notifications}
                  disabled={!preferences.push_enabled}
                  onChange={(v) => update({ group_notifications: v })}
                />
              }
            />
          </Section>
          <Section title="Sounds">
            <SettingRow
              icon={Volume2}
              title="Notification sounds"
              description="Play a sound for push alerts when the OS allows it."
              control={
                <Switch
                  label="Notification sounds"
                  checked={preferences.sound_enabled}
                  disabled={!preferences.push_enabled}
                  onChange={(v) => update({ sound_enabled: v })}
                />
              }
            />
            <SettingRow
              icon={Vibrate}
              title="Vibration"
              description="Available on mobile apps only."
              control={
                <Switch
                  label="Vibration"
                  checked={preferences.vibration_enabled}
                  disabled
                  onChange={() => {}}
                />
              }
            />
            <p className="px-4 pb-2 text-xs text-aurora-muted">
              Custom tones per chat — coming soon.
            </p>
          </Section>
          <Section title="Preview">
            <SettingRow
              icon={Eye}
              title="Content visibility"
              description="How much of a message appears in banners and the Updates tab."
              control={
                <select
                  aria-label="Content visibility"
                  className="min-w-[10rem] rounded-lg border border-aurora-border bg-aurora-background px-2.5 py-1.5 text-sm"
                  value={preferences.preview}
                  onChange={(e) => update({ preview: e.target.value })}
                >
                  {["FULL", "SENDER_ONLY", "NONE"].map((value) => (
                    <option key={value} value={value}>
                      {previewModeLabel(value)}
                    </option>
                  ))}
                </select>
              }
            />
          </Section>
          {(dirty || saved) && (
            <ActionBar>
              <Button type="submit" variant="primary" disabled={busy || !dirty}>
                {busy ? "Saving…" : "Save preferences"}
              </Button>
              {saved && !dirty && (
                <p role="status" className="text-sm text-aurora-muted">
                  Preferences saved.
                </p>
              )}
            </ActionBar>
          )}
        </form>
      )}
    </DetailScaffold>
  );
}
