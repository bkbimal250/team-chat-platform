export function connectRealtime() {
  const url = new URL(
    "/api/v1/realtime",
    process.env.NEXT_PUBLIC_WS_URL ??
      process.env.NEXT_PUBLIC_REALTIME_URL ??
      "wss://ws.michat.in",
  );
  return new WebSocket(url);
}
