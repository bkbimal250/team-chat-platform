import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearSession, saveSession } from "../lib/auth/session";

function mockJwt(did: string) {
  const payload = btoa(JSON.stringify({ sub: "user-1", did }));
  return `hdr.${payload}.sig`;
}

describe("clearSession E2EE lifecycle", () => {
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
    storage.set("gc_e2ee/v1/my-device", JSON.stringify({ registrationId: 1 }));
    saveSession({
      access_token: mockJwt("my-device"),
      refresh_token: null,
    });
  });

  it("normal logout keeps persisted encryption keys", () => {
    clearSession();
    expect(localStorage.getItem("gc_e2ee/v1/my-device")).not.toBeNull();
    expect(localStorage.getItem("globalchat.session")).toBeNull();
  });

  it("device revoke logout wipes encryption keys", () => {
    clearSession({ wipeLocalE2eeKeys: true });
    expect(localStorage.getItem("gc_e2ee/v1/my-device")).toBeNull();
  });
});
