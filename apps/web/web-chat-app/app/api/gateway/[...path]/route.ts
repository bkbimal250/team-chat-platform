import { resolveGatewayBaseUrl } from "@/lib/api/gateway-url";

async function proxy(request: Request) {
  const base = resolveGatewayBaseUrl();
  if (!base)
    return Response.json(
      {
        message:
          "Gateway URL is not configured. Set GATEWAY_URL or NEXT_PUBLIC_API_URL (local: http://127.0.0.1:8008).",
        code: "GATEWAY_NOT_CONFIGURED",
      },
      { status: 503 },
    );
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/gateway/, "");
  if (!path.startsWith("/api/v1/") && !/^\/health\/(live|ready)$/.test(path))
    return Response.json({ message: "Route unavailable." }, { status: 404 });
  const headers = new Headers();
  for (const name of ["authorization", "content-type"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  try {
    const response = await fetch(
      `${base}${path}${url.search}`,
      {
        method: request.method,
        headers,
        body: ["GET", "HEAD"].includes(request.method)
          ? undefined
          : await request.text(),
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      },
    );
    if (response.status >= 300 && response.status < 400)
      return Response.json(
        { message: "Unexpected upstream redirect." },
        { status: 502 },
      );
    return new Response(
      response.status === 204 ? null : await response.text(),
      {
        status: response.status,
        headers: {
          "Content-Type":
            response.headers.get("content-type") ?? "application/json",
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    const detail =
      process.env.NODE_ENV === "development" && error instanceof Error
        ? error.message
        : undefined;
    return Response.json(
      {
        message:
          "Gateway is unavailable. Start local APIs (python scripts/local/dev.py start).",
        code: "GATEWAY_UNREACHABLE",
        ...(detail ? { detail } : {}),
      },
      { status: 502 },
    );
  }
}
export {
  proxy as GET,
  proxy as POST,
  proxy as PATCH,
  proxy as PUT,
  proxy as DELETE,
};
