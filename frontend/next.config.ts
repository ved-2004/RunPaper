import type { NextConfig } from "next";

// Content-Security-Policy. The session token lives in localStorage, so the
// main job of this policy is to limit what injected script could do: load
// code from elsewhere, or send data to any host other than our own backend.
// 'unsafe-inline' scripts are still needed for Next.js's inline bootstrap
// (a nonce would force every page to render dynamically).
function contentSecurityPolicy(): string {
  const origin = (url: string | undefined) => {
    try {
      return url ? new URL(url).origin : "";
    } catch {
      return "";
    }
  };
  const api = origin(process.env.NEXT_PUBLIC_API_BASE_URL);
  const sentry = process.env.NEXT_PUBLIC_SENTRY_DSN ? "https://*.ingest.sentry.io https://*.ingest.us.sentry.io" : "";
  const directives: Record<string, string> = {
    "default-src": "'self'",
    "script-src": "'self' 'unsafe-inline'",
    "style-src": "'self' 'unsafe-inline'",
    "img-src": "'self' data: blob: https://lh3.googleusercontent.com",
    "font-src": "'self' data:",
    "connect-src": `'self' ${api} ${sentry}`,
    // The Paper tab shows the PDF from arXiv or from Supabase Storage.
    "frame-src": "https://arxiv.org https://*.arxiv.org https://*.supabase.co",
    "worker-src": "'self' blob:",
    "object-src": "'none'",
    "base-uri": "'self'",
    "form-action": "'self'",
    "frame-ancestors": "'none'",
  };
  return Object.entries(directives)
    .map(([k, v]) => `${k} ${v.replace(/\s+/g, " ").trim()}`)
    .join("; ");
}

const isProd = process.env.NODE_ENV === "production";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
    ],
  },
  // Silence workspace root warning caused by root package.json (concurrently)
  outputFileTracingRoot: require("path").join(__dirname, "../"),
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          // Dev mode needs eval for hot reload, so the policy applies to production builds only.
          ...(isProd ? [{ key: "Content-Security-Policy", value: contentSecurityPolicy() }] : []),
        ],
      },
    ];
  },
};

// Wrap with Sentry only when NEXT_PUBLIC_SENTRY_DSN is set,
// so local dev without Sentry stays fast and warning-free.
const sentryDsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (sentryDsn) {
  // Dynamic import so the build doesn't fail if @sentry/nextjs isn't installed
  const { withSentryConfig } = require("@sentry/nextjs");
  module.exports = withSentryConfig(nextConfig, {
    silent: true,
    org: process.env.SENTRY_ORG,
    project: process.env.SENTRY_PROJECT,
  });
} else {
  module.exports = nextConfig;
}
