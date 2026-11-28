/** Server-side gateway target for the Next.js /api/gateway proxy. */
export function resolveGatewayBaseUrl(): string | undefined {
  const configured =
    process.env.GATEWAY_URL?.trim() ||
    process.env.NEXT_PUBLIC_API_URL?.trim() ||
    "";
  const raw =
    configured ||
    (process.env.NODE_ENV === "development" ? "http://127.0.0.1:8008" : "");
  if (!raw) return undefined;
  try {
    const url = new URL(raw.replace(/\/$/, ""));
    if (url.hostname === "localhost") url.hostname = "127.0.0.1";
    return url.toString().replace(/\/$/, "");
  } catch {
    return raw.replace(/\/$/, "");
  }
}
