import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";

/**
 * A deliberately permissive Content Security Policy.
 *
 * Next.js injects inline bootstrap scripts, and the app uses inline styles
 * (Tailwind/Recharts), so `'unsafe-inline'` is required. `'unsafe-eval'` is
 * kept because the development bundler relies on it. The policy still blocks
 * third-party scripts, frames and objects, which is the main goal here. A
 * stricter nonce-based policy would require moving script handling into a
 * custom document/proxy and is left as a separate, deliberate change.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // Development needs the HMR websocket; a production build only talks to
  // its own API on the same origin.
  isProduction ? "connect-src 'self'" : "connect-src 'self' ws: wss:",
  "worker-src 'self' blob:",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), geolocation=(), microphone=(), payment=()",
  },
  ...(isProduction
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=31536000; includeSubDomains",
        },
      ]
    : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  reactStrictMode: true,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        // Keep staff-only pages out of search indexes. The meta tag on the
        // login page covers crawlers that read HTML; this header also covers
        // the rest of /admin and non-HTML responses.
        source: "/admin",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
        ],
      },
      {
        source: "/admin/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
        ],
      },
      {
        source: "/api/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
    ];
  },
};

export default nextConfig;
