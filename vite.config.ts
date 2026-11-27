import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";

// Port 8080 / host "::" matches what Lovable's preview expects.
export default defineConfig({
  server: { host: "::", port: 8080 },
  plugins: [react()],
  test: {
    include: ["src/**/*.test.ts", "supabase/functions/_shared/**/*.test.ts"],
  },
});
