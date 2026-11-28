import { afterEach, describe, expect, it, vi } from "vitest";
import { apiRequest, freshAccessToken } from "@/workspace/lib/api/client";
import { clearSession, readSession, saveSession } from "@/workspace/lib/auth/session";
import { resetGatewayCircuit } from "@/lib/api/gateway-circuit";

function jwt(claims: Record<string, unknown>) {
  return `header.${btoa(JSON.stringify(claims))}.signature`;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const tokens = {
  access_token: jwt({ sub: "user", did: "device", sid: "session", exp: 9_999_999_999 }),
  refresh_token: "refresh",
  organization_id: null,
  member_id: null,
  device_id: "device",
  session_id: "session",
  expires_in: 3600,
};

afterEach(() => {
  clearSession();
  resetGatewayCircuit();
  vi.unstubAllGlobals();
});

describe("session restoration", () => {
  it("refreshes an access token before it expires for a realtime connection", async () => {
    const expiring = {
      ...tokens,
      access_token: jwt({ sub: "user", did: "device", sid: "session", exp: Math.floor(Date.now() / 1000) + 10 }),
    };
    const rotated = {
      ...tokens,
      access_token: jwt({ sub: "user", did: "device", sid: "session", exp: 9_999_999_999 }),
      refresh_token: "rotated-refresh",
    };
    saveSession(expiring);
    const fetch = vi.fn().mockResolvedValue(json(rotated));
    vi.stubGlobal("fetch", fetch);

    await expect(freshAccessToken()).resolves.toBe(rotated.access_token);
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0][0]).toContain("/auth/refresh");
    expect(readSession()?.refresh_token).toBe("rotated-refresh");
  });

  it("uses a still-valid access token without rotating its refresh token", async () => {
    saveSession(tokens);
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    await expect(freshAccessToken()).resolves.toBe(tokens.access_token);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refreshes once on 401 and retries with the rotated access token", async () => {
    saveSession(tokens);
    const rotated = jwt({ sub: "user", did: "device", sid: "session", exp: 9_999_999_999 });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json({ error: { code: "INVALID_TOKEN" } }, 401))
      .mockResolvedValueOnce(
        json({
          ...tokens,
          access_token: rotated,
          refresh_token: "rotated-refresh",
        }),
      )
      .mockResolvedValueOnce(json({ ok: true }));
    vi.stubGlobal("fetch", fetch);
    await expect(apiRequest("/api/v1/users/me")).resolves.toEqual({ ok: true });
    expect(fetch.mock.calls[1][0]).toContain("/auth/refresh");
    expect(new Headers(fetch.mock.calls[2][1].headers).get("Authorization")).toBe(
      `Bearer ${rotated}`,
    );
    expect(readSession()?.refresh_token).toBe("rotated-refresh");
  });

  it("clears credentials when refresh is rejected", async () => {
    saveSession(tokens);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ error: { code: "INVALID_TOKEN" } }, 401)));
    await expect(apiRequest("/api/v1/users/me")).rejects.toMatchObject({ status: 401 });
    expect(readSession()).toBeNull();
  });

  it("uses Retry-After for a 429 and does not automatically retry", async () => {
    const retryAt = new Date(Date.now() + 60_000).toUTCString();
    const fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ detail: "Too many requests" }), {
        status: 429,
        headers: { "Content-Type": "application/json", "Retry-After": retryAt },
      }),
    );
    vi.stubGlobal("fetch", fetch);
    await expect(apiRequest("/api/v1/conversations")).rejects.toMatchObject({
      status: 429,
      retryAfter: expect.any(Number),
    });
    expect(fetch).toHaveBeenCalledOnce();
  });
});
