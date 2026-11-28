import { afterEach, describe, expect, it } from "vitest";
import {
  assertGatewayAvailable,
  GatewayCircuitOpenError,
  recordGatewayResponse,
  resetGatewayCircuit,
} from "@/lib/api/gateway-circuit";

afterEach(() => {
  resetGatewayCircuit();
});

describe("gateway circuit", () => {
  it("opens after a 503 and recovers on a later success", () => {
    recordGatewayResponse(503);
    expect(() => assertGatewayAvailable()).toThrow(GatewayCircuitOpenError);
    recordGatewayResponse(200);
    expect(() => assertGatewayAvailable()).not.toThrow();
  });

  it("ignores ordinary 4xx failures", () => {
    recordGatewayResponse(401);
    recordGatewayResponse(404);
    expect(() => assertGatewayAvailable()).not.toThrow();
  });
});
