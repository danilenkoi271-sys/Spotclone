import { defineConfig, type Plugin } from "vitest/config";
import react from "@vitejs/plugin-react-swc";

/**
 * Strict Content-Security-Policy, injected into index.html for production builds only
 * (the dev server needs inline scripts for hot reload). A <meta> CSP works on ANY static host,
 * including Lovable, where custom response headers can't be configured.
 * Hosts that support headers (Vercel / Netlify) additionally get public/_headers and vercel.json.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'", // framer-motion writes inline style attributes
  "img-src 'self' data: blob: https://*.supabase.co",
  "font-src 'self'",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "upgrade-insecure-requests",
].join("; ");

function productionCsp(): Plugin {
  return {
    name: "production-csp",
    apply: "build",
    transformIndexHtml: () => [
      { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" },
    ],
  };
}

// Port 8080 / host "::" matches what Lovable's preview expects.
export default defineConfig({
  server: { host: "::", port: 8080 },
  plugins: [react(), productionCsp()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom"],
          supabase: ["@supabase/supabase-js"],
          motion: ["framer-motion"],
        },
      },
    },
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}", "supabase/functions/**/*.test.ts"],
  },
});
