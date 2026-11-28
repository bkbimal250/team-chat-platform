"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Eye,
  Image,
  Lock,
  MessageSquare,
  Phone,
  Radio,
  User,
  UserPlus,
  Users,
} from "lucide-react";
import { ProfilePhotoSettings } from "./profile-photo";
import { notify } from "@/components/ui/toast";
import { apiRequest } from "@/lib/api/client";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { DetailScaffold } from "@/components/ui/detail-scaffold";
import { Field, Input, TextArea } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { ActionBar } from "@/components/content/action-bar";
import { Section } from "@/components/content/section";
import { SettingRow } from "@/components/content/setting-row";
import { VisibilitySelect } from "@/components/content/visibility-select";
import { contactsApi, type Contact } from "@/features/contacts/api";
import { ExceptionPicker } from "@/features/privacy/exception-picker";
import {
  clearChatLock,
  hasChatLockPin,
  setChatLockPin,
} from "@/lib/privacy/chat-lock";
import { DISAPPEAR_OPTIONS, RETENTION_5_MONTHS } from "@/lib/privacy/disappear";

type PrivacyData = Record<string, string | boolean | Record<string, string[]>>;

const PRIVACY_KEYS = [
  "profile_photo_visibility",
  "about_visibility",
  "online_status_visibility",
  "last_seen_visibility",
  "group_invitation_visibility",
  "read_receipts_enabled",
  "discoverable",
  "privacy_exceptions",
] as const;

function snapshot(data: PrivacyData) {
  return JSON.stringify(data);
}

export function ProfileSettings({ token, privacy = false }: { token: string; privacy?: boolean }) {
  const [data, setData] = useState<PrivacyData | null>(null);
  const [baseline, setBaseline] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [blocked, setBlocked] = useState<{ user_id: string; display_name: string }[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [pin, setPin] = useState("");
  const [retention, setRetention] = useState(RETENTION_5_MONTHS);
  const [retentionDirty, setRetentionDirty] = useState(false);
  const path = privacy ? "/api/v1/users/me/privacy" : "/api/v1/users/me";

  useEffect(() => {
    let active = true;
    apiRequest<PrivacyData>(path, {}, token)
      .then((row) => {
        if (active) {
          setData(row);
          setBaseline(snapshot(row));
        }
      })
      .catch(() => {
        if (active) setError("Settings could not be loaded.");
      });
    if (privacy) {
      apiRequest<{ users: { user_id: string; display_name: string }[] }>(
        "/api/v1/users/me/blocked",
        {},
        token,
      )
        .then((row) => {
          if (active) setBlocked(row.users ?? []);
        })
        .catch(() => {
          if (active) setBlocked([]);
        });
      contactsApi
        .list()
        .then((page) => {
          if (active) setContacts(page.items);
        })
        .catch(() => {
          if (active) setContacts([]);
        });
      apiRequest<{ message_retention_seconds?: number }>(
        "/api/v1/users/me/preferences",
        {},
        token,
      )
        .then((row) => {
          if (active)
            setRetention(row.message_retention_seconds || RETENTION_5_MONTHS);
        })
        .catch(() => {
          if (active) setRetention(RETENTION_5_MONTHS);
        });
    }
    return () => {
      active = false;
    };
  }, [path, token, retry, privacy]);

  const dirty = useMemo(
    () => !!data && baseline && snapshot(data) !== baseline,
    [data, baseline],
  );

  async function save() {
    if (!data || busy) return;
    setBusy(true);
    setSaved(false);
    setError("");
    const payload = privacy
      ? Object.fromEntries(
          PRIVACY_KEYS.map((key) => [
            key,
            key === "privacy_exceptions" ? data[key] || {} : data[key],
          ]),
        )
      : { display_name: data.display_name, about: data.about };
    try {
      const result = await apiRequest<PrivacyData>(path, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }, token);
      setData(result);
      setBaseline(snapshot(result));
      if (privacy && retentionDirty) {
        await apiRequest("/api/v1/users/me/preferences", {
          method: "PATCH",
          body: JSON.stringify({ message_retention_seconds: retention }),
        }, token);
        setRetentionDirty(false);
      }
      setSaved(true);
      notify("Settings saved.");
    } catch {
      setError("Changes were not saved. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  function patch(partial: PrivacyData) {
    if (!data) return;
    setSaved(false);
    setData({ ...data, ...partial });
  }

  function exceptionsFor(field: string): string[] {
    const raw = data?.privacy_exceptions;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
    const value = (raw as Record<string, string[]>)[field];
    return Array.isArray(value) ? value : [];
  }

  function setExceptions(field: string, ids: string[]) {
    const current =
      data?.privacy_exceptions && typeof data.privacy_exceptions === "object"
        ? { ...(data.privacy_exceptions as Record<string, string[]>) }
        : {};
    current[field] = ids;
    patch({ privacy_exceptions: current });
  }

  return (
    <DetailScaffold
      width="narrow"
      title={privacy ? "Privacy" : "Profile"}
      subtitle={
        privacy
          ? "Control who can see your profile, activity, and how others can find you."
          : "Your name and about text on GlobalChat."
      }
    >
      {!privacy && <ProfilePhotoSettings token={token}/>}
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
      {!data ? (
        <p role="status" className="animate-pulse text-sm text-aurora-muted">Loading…</p>
      ) : privacy ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Section title="Profile visibility">
            <SettingRow
              icon={Image}
              title="Profile photo"
              description="Who can see your profile picture."
              control={
                <VisibilitySelect
                  aria-label="Profile photo visibility"
                  value={String(data.profile_photo_visibility)}
                  onChange={(v) => patch({ profile_photo_visibility: v })}
                />
              }
            />
            <SettingRow
              icon={User}
              title="About"
              description="Who can read your about text."
              control={
                <VisibilitySelect
                  aria-label="About visibility"
                  value={String(data.about_visibility)}
                  onChange={(v) => patch({ about_visibility: v })}
                />
              }
            />
            <SettingRow
              icon={UserPlus}
              title="Group invitations"
              description="Who can add you to personal groups. Workspace groups still follow organization roles."
              control={
                <VisibilitySelect
                  aria-label="Group invitation visibility"
                  value={String(data.group_invitation_visibility || "EVERYONE")}
                  onChange={(v) => patch({ group_invitation_visibility: v })}
                />
              }
            />
          </Section>
          <Section title="Activity privacy">
            <SettingRow
              icon={Radio}
              title="Online status"
              description="Whether others see when you are online."
              control={
                <VisibilitySelect
                  aria-label="Online status visibility"
                  value={String(data.online_status_visibility)}
                  onChange={(v) => patch({ online_status_visibility: v })}
                />
              }
            />
            <SettingRow
              icon={Eye}
              title="Last seen"
              description="Who can see when you were last active. Last seen is hidden unless online status is also visible."
              control={
                <VisibilitySelect
                  aria-label="Last seen visibility"
                  value={String(data.last_seen_visibility)}
                  onChange={(v) => patch({ last_seen_visibility: v })}
                />
              }
            />
          </Section>
          <Section title="Exceptions">
            <p className="px-4 pt-3 text-xs text-aurora-muted">
              People you exclude cannot see this information even if the setting is Everyone or My contacts.
            </p>
            {(
              [
                ["last_seen_visibility", "Last seen except"],
                ["online_status_visibility", "Online except"],
                ["profile_photo_visibility", "Photo except"],
                ["about_visibility", "About except"],
                ["group_invitation_visibility", "Group-add except"],
              ] as const
            ).map(([field, label]) => (
              <div key={field} className="px-4 py-3">
                <p className="mb-2 text-sm font-medium">{label}</p>
                <ExceptionPicker
                  contacts={contacts}
                  selected={exceptionsFor(field)}
                  onChange={(ids) => setExceptions(field, ids)}
                />
              </div>
            ))}
          </Section>
          <Section title="Messaging privacy">
            <SettingRow
              icon={MessageSquare}
              title="Read receipts"
              description="In personal chats, receipts are shown only when both people have this on. Group chats always show receipts."
              control={
                <Switch
                  label="Read receipts"
                  checked={Boolean(data.read_receipts_enabled)}
                  onChange={(v) => patch({ read_receipts_enabled: v })}
                />
              }
            />
            <SettingRow
              icon={MessageSquare}
              title="Default message retention"
              description="New chats inherit this timer. Maximum is 5 calendar months. Existing chats keep their own setting until you change it."
              control={
                <select
                  aria-label="Default message retention"
                  className="rounded-lg border border-aurora-border bg-aurora-surface px-2 py-1 text-sm"
                  value={retention}
                  onChange={(event) => {
                    setSaved(false);
                    setRetentionDirty(true);
                    setRetention(Number(event.target.value));
                  }}
                >
                  {DISAPPEAR_OPTIONS.map((row) => (
                    <option key={row.seconds} value={row.seconds}>
                      {row.label}
                    </option>
                  ))}
                </select>
              }
            />
          </Section>
          <Section title="Blocked contacts">
            <SettingRow
              icon={Users}
              title="Blocked"
              description="Blocked contacts cannot message you. Unblocking restores personal chat."
              control={<span className="text-sm text-aurora-muted">{blocked.length}</span>}
            />
            {blocked.length === 0 ? (
              <p className="px-4 pb-3 text-sm text-aurora-muted">No blocked contacts.</p>
            ) : (
              <ul className="px-4 pb-3">
                {blocked.map((user) => (
                  <li key={user.user_id} className="flex items-center justify-between py-2 text-sm">
                    <span>{user.display_name || "Contact"}</span>
                    <button
                      type="button"
                      className="text-[var(--chat-accent)]"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await apiRequest(`/api/v1/users/${user.user_id}/block`, { method: "DELETE" }, token);
                          setBlocked((current) => current.filter((row) => row.user_id !== user.user_id));
                          notify("Contact unblocked.");
                        } catch {
                          setError("Could not unblock this contact.");
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Unblock
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Chat lock">
            <SettingRow
              icon={Lock}
              title="Lock PIN"
              description="PIN stays on this device. Unlock a locked chat with this PIN. Not synced and never sent to the server."
              control={<span className="text-xs text-aurora-muted">{hasChatLockPin() ? "Set" : "Off"}</span>}
            />
            <div className="flex flex-wrap items-end gap-2 px-4 pb-4">
              <label className="text-sm">
                4–8 digit PIN
                <input
                  type="password"
                  inputMode="numeric"
                  value={pin}
                  onChange={(event) => setPin(event.target.value)}
                  className="mt-1 block rounded-lg border border-aurora-border px-3 py-2"
                />
              </label>
              <Button
                type="button"
                onClick={() => {
                  void setChatLockPin(pin)
                    .then(() => {
                      setPin("");
                      notify("Chat lock PIN saved.");
                    })
                    .catch((issue) => setError(issue instanceof Error ? issue.message : "Could not save PIN."));
                }}
              >
                Save PIN
              </Button>
              {hasChatLockPin() && (
                <Button type="button" variant="danger" onClick={() => { clearChatLock(); notify("Chat lock cleared."); }}>
                  Remove lock
                </Button>
              )}
            </div>
          </Section>
          <Section title="Contact discovery">
            <SettingRow
              icon={Phone}
              title="Find me by phone"
              description="Allow contacts who know your number to discover your account."
              control={
                <Switch
                  label="Allow exact phone contact discovery"
                  checked={data.discoverable !== false}
                  onChange={(v) => patch({ discoverable: v })}
                />
              }
            />
          </Section>
          {(dirty || retentionDirty || saved) && (
            <ActionBar>
              <Button type="submit" variant="primary" disabled={busy || (!dirty && !retentionDirty)}>
                {busy ? "Saving…" : "Save changes"}
              </Button>
              {saved && !dirty && !retentionDirty && (
                <p role="status" className="text-sm text-aurora-muted">Changes saved.</p>
              )}
            </ActionBar>
          )}
        </form>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field label="Display name">
            <Input
              required
              maxLength={200}
              value={String(data.display_name || "")}
              onChange={(e) => patch({ display_name: e.target.value })}
            />
          </Field>
          <Field label="About">
            <TextArea
              maxLength={2000}
              value={String(data.about || "")}
              onChange={(e) => patch({ about: e.target.value })}
              rows={4}
              placeholder="A short line about you"
            />
          </Field>
          {(dirty || saved) && (
            <ActionBar>
              <Button type="submit" variant="primary" disabled={busy || !dirty}>
                {busy ? "Saving…" : "Save changes"}
              </Button>
              {saved && !dirty && (
                <p role="status" className="text-sm text-aurora-muted">Changes saved.</p>
              )}
            </ActionBar>
          )}
        </form>
      )}
    </DetailScaffold>
  );
}
