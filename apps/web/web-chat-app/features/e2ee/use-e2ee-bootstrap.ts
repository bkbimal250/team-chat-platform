"use client";

import { useEffect, useState } from "react";
import {
  getDeviceId,
  getIdentityId,
  getAccessToken,
} from "@/lib/auth/session";
import {
  ensureE2eeBootstrap,
  getE2eeStatus,
  type E2eeStatus,
} from "@/lib/e2ee/runtime";

export function useE2eeBootstrap(enabled: boolean) {
  const [status, setStatus] = useState<E2eeStatus>(() => getE2eeStatus());

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const timer = window.setTimeout(() => {
    const token = getAccessToken();
    const identityId = getIdentityId();
    const deviceId = getDeviceId();
    if (!token || !identityId || !deviceId) {
      setStatus("error");
      return;
    }
    setStatus("loading");
    void ensureE2eeBootstrap({ token, identityId, backendDeviceId: deviceId })
      .then(() => { if (active) setStatus(getE2eeStatus()); })
      .catch(() => { if (active) setStatus("error"); });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [enabled]);

  return status;
}
