export class GatewayCircuitOpenError extends Error {
  readonly status = 503;
  readonly code = "SERVICE_UNAVAILABLE";

  constructor() {
    super(
      "GlobalChat is temporarily unreachable. Ensure the local gateway is running on port 8008, then retry.",
    );
    this.name = "GatewayCircuitOpenError";
  }
}

const state = { openUntil: 0, failures: 0 };

export function assertGatewayAvailable() {
  if (Date.now() < state.openUntil) throw new GatewayCircuitOpenError();
}

export function recordGatewayResponse(status: number) {
  if (status < 502) {
    state.failures = 0;
    state.openUntil = 0;
    return;
  }
  if (status > 503) return;
  state.failures = Math.min(state.failures + 1, 8);
  const delay = Math.min(60_000, 2_000 * 2 ** (state.failures - 1));
  state.openUntil = Date.now() + delay;
}

export function resetGatewayCircuit() {
  state.failures = 0;
  state.openUntil = 0;
}
