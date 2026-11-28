"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { deviceApi, LinkedDevice } from "./api";
import { QRScanner } from "./qr-scanner";
import { Check, LogOut, Monitor, QrCode, Smartphone } from "lucide-react";
import { IconButton, iconSize } from "@/components/ui/icon-button";
import { DetailScaffold } from "@/components/ui/detail-scaffold";
import { SectionGroup } from "@/components/workspace/section-group";
import { ActionToolbar } from "@/components/workspace/action-toolbar";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { clearSession, getIdentityId } from "@/lib/auth/session";
import { E2EE_LOGOUT_KEYS_PERSIST_HINT } from "@/lib/e2ee/messages";
import { e2eeApi } from "@/lib/e2ee/e2ee-api";
import {
  e2eeDeviceLabel,
  formatDeviceStatus,
  formatLastActive,
  formatPlatformLabel,
  sortLinkedDevices,
} from "@/lib/devices/display";

function DeviceIcon({ platform }: { platform: string }) {
  const key = platform.toUpperCase();
  if (key === "WEB" || key === "DESKTOP") {
    return <Monitor className={iconSize} aria-hidden />;
  }
  return <Smartphone className={iconSize} aria-hidden />;
}

export function LinkedDevices({
  token,
  onSignedOut,
}: {
  token: string;
  onSignedOut: () => void;
}) {
  const [devices, setDevices] = useState<LinkedDevice[]>([]);
  const [keyDeviceIds, setKeyDeviceIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [scanner, setScanner] = useState(false);
  const [confirm, setConfirm] = useState<LinkedDevice | "others" | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await deviceApi.list(token);
      setDevices(sortLinkedDevices(result));
      const identityId = getIdentityId();
      if (identityId) {
        try {
          const bundles = await e2eeApi.listUserDevices(identityId, token);
          setKeyDeviceIds(
            new Set(
              bundles
                .filter((d) => d.registration_id != null)
                .map((d) => d.device_id),
            ),
          );
        } catch {
          setKeyDeviceIds(new Set());
        }
      }
    } catch (issue) {
      setError(
        issue instanceof Error ? issue.message : "Unable to load devices.",
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const others = useMemo(
    () =>
      devices.filter((d) => !d.is_current && d.status.toUpperCase() !== "REVOKED"),
    [devices],
  );

  async function revoke() {
    if (!confirm || busy) return;
    setBusy(true);
    try {
      const rows =
        confirm === "others"
          ? others
          : [confirm];
      for (const device of rows) await deviceApi.revoke(device.id, token);
      if (rows.some((d) => d.is_current)) {
        clearSession({ wipeLocalE2eeKeys: true });
        onSignedOut();
        return;
      }
      setConfirm(null);
      setToast(
        rows.length > 1
          ? "Other devices were logged out. They will no longer receive new encrypted messages."
          : `${rows[0].device_name} was logged out.`,
      );
      await load();
    } catch (issue) {
      setError(
        issue instanceof Error
          ? issue.message
          : "Revocation failed. Refresh to check device status.",
      );
      setConfirm(null);
      await load();
    } finally {
      setBusy(false);
    }
  }

  function confirmTitle(): string {
    if (confirm === "others") return "Log out all other devices?";
    if (confirm && typeof confirm === "object") {
      return `Log out ${confirm.device_name}?`;
    }
    return "Log out device?";
  }

  if (scanner) {
    return (
      <QRScanner
        token={token}
        onCancel={() => setScanner(false)}
        onSuccess={() => {
          setScanner(false);
          setToast("Device approved. Complete sign-in on the new device.");
          void load();
        }}
      />
    );
  }

  return (
    <DetailScaffold
      width="narrow"
      title="Linked devices"
      subtitle="Link phones, tablets, and browsers to your GlobalChat account."
    >
      <p className="mb-2 text-sm text-aurora-muted">{E2EE_LOGOUT_KEYS_PERSIST_HINT}</p>
      <p className="mb-4 text-sm text-aurora-muted">
        To link a new screen: open GlobalChat there, choose{" "}
        <strong>Link with QR</strong>, then scan that code here.
      </p>
      <ActionToolbar className="mb-4 border-0 pt-0">
        <IconButton
          label="Link a device"
          onClick={() => setScanner(true)}
          className="text-aurora-primary"
        >
          <QrCode className={iconSize} />
        </IconButton>
        <IconButton
          label="Log out other devices"
          disabled={others.length === 0}
          onClick={() => setConfirm("others")}
          className="text-aurora-muted"
        >
          <LogOut className={iconSize} />
        </IconButton>
      </ActionToolbar>
      {toast && (
        <p
          role="status"
          className="mb-4 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100"
        >
          {toast}
        </p>
      )}
      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl bg-rose-50 p-4 text-sm text-rose-800"
        >
          {error}
          <button type="button" onClick={() => void load()} className="ml-4 underline">
            Retry
          </button>
        </div>
      )}
      {loading && (
        <div className="h-36 animate-pulse rounded-2xl bg-slate-200" />
      )}
      {!loading &&
        [true, false].map((current) => {
          const section = devices.filter((d) => d.is_current === current);
          if (!section.length) return null;
          return (
            <SectionGroup
              key={String(current)}
              title={current ? "This device" : "Other devices"}
            >
              <ul className="divide-y divide-aurora-border">
                {section.map((device) => {
                  const revoked = device.status.toUpperCase() === "REVOKED";
                  const hasKeys = keyDeviceIds.has(device.id);
                  return (
                    <li
                      key={device.id}
                      className="flex flex-wrap items-start justify-between gap-3 py-3"
                    >
                      <div className="flex min-w-0 gap-3">
                        <span className="mt-0.5 text-aurora-muted">
                          <DeviceIcon platform={device.platform} />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-semibold">{device.device_name}</h3>
                            {device.is_current && (
                              <span
                                className="inline-flex items-center gap-1 rounded-full bg-[var(--chat-accent)]/15 px-2 py-0.5 text-[11px] font-medium text-[var(--chat-accent)]"
                              >
                                <Check className="h-3 w-3" aria-hidden />
                                This device
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-aurora-muted">
                            {formatPlatformLabel(device.platform, device.device_model)}
                            {" · "}
                            {formatDeviceStatus(device.status)}
                          </p>
                          <p className="mt-0.5 text-xs text-aurora-muted">
                            {formatLastActive(device.last_seen_at)}
                          </p>
                          <p className="mt-1 text-xs text-aurora-muted">
                            {e2eeDeviceLabel(device.status, hasKeys)}
                          </p>
                        </div>
                      </div>
                      {!device.is_current && !revoked && (
                        <IconButton
                          label={`Log out ${device.device_name}`}
                          onClick={() => setConfirm(device)}
                          className="text-rose-600"
                        >
                          <LogOut className={iconSize} />
                        </IconButton>
                      )}
                    </li>
                  );
                })}
              </ul>
            </SectionGroup>
          );
        })}
      {!loading && devices.length === 0 && (
        <EmptyState
          icon={Smartphone}
          title="No linked devices"
          detail="Link a device with QR to sign in on another screen."
        />
      )}
      {confirm && (
        <ConfirmDialog
          title={confirmTitle()}
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void revoke()}
        >
          {confirm === "others" ? (
            <>
              {others.length} device{others.length === 1 ? "" : "s"} will be signed
              out and will stop receiving new end-to-end encrypted messages.
            </>
          ) : (
            <>
              {confirm.device_name} will be signed out and will stop receiving new
              encrypted messages.{" "}
              {confirm.is_current
                ? "Local encryption keys on this browser will be removed."
                : "They will need to link or sign in again to read new chats."}
            </>
          )}
        </ConfirmDialog>
      )}
    </DetailScaffold>
  );
}
