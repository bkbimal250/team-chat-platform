import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveGatewayBaseUrl } from "@/lib/api/gateway-url";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("resolveGatewayBaseUrl", () => {
  it("uses GATEWAY_URL and normalizes localhost", () => {
    vi.stubEnv("GATEWAY_URL", "http://localhost:8008");
    vi.stubEnv("NODE_ENV", "development");
    expect(resolveGatewayBaseUrl()).toBe("http://127.0.0.1:8008");
  });

  it("falls back in development", () => {
    vi.stubEnv("GATEWAY_URL", "");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(resolveGatewayBaseUrl()).toBe("http://127.0.0.1:8008");
  });
});
