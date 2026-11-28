import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearE2eeLocalStorage,
  wipeE2eeForLogout,
} from "../lib/e2ee/lifecycle";
import { resetE2eeRuntime, getE2eeStatus } from "../lib/e2ee/runtime";

describe("E2EE logout lifecycle", () => {
  beforeEach(() => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
      key: (i: number) => [...storage.keys()][i] ?? null,
      get length() {
        return storage.size;
      },
    });
    storage.set(
      "gc_e2ee/v1/device-a",
      JSON.stringify({ identityKeyPair: "x", registrationId: 1 }),
    );
    storage.set("gc_auth/signal_device_map", "{}");
  });

  it("wipeE2eeForLogout clears persisted keys for the active device", () => {
    wipeE2eeForLogout("device-a");
    expect(localStorage.getItem("gc_e2ee/v1/device-a")).toBeNull();
    expect(localStorage.getItem("gc_auth/signal_device_map")).toBeNull();
    expect(getE2eeStatus()).toBe("idle");
  });

  it("clearE2eeLocalStorage without id removes all gc_e2ee entries", () => {
    localStorage.setItem("gc_e2ee/v1/device-b", "{}");
    clearE2eeLocalStorage();
    expect(localStorage.getItem("gc_e2ee/v1/device-a")).toBeNull();
    expect(localStorage.getItem("gc_e2ee/v1/device-b")).toBeNull();
  });

  it("resetE2eeRuntime drops ready state", () => {
    resetE2eeRuntime();
    expect(getE2eeStatus()).toBe("idle");
  });
});
