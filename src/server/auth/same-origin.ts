import type { IncomingMessage } from "node:http";

export function isSameOriginRequest(request: IncomingMessage): boolean {
  const origin = request.headers.origin ?? request.headers.referer;
  const host = request.headers.host;

  if (!origin || !host || Array.isArray(origin)) {
    return false;
  }

  try {
    const source = new URL(origin);
    const requiresHttps = process.env.NODE_ENV === "production";

    if (requiresHttps && source.protocol !== "https:") {
      return false;
    }

    return source.host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}
