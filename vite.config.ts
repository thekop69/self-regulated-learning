import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The front end is built to dist/ and served by the Worker as static assets.
// In development, run `npm run dev:api` (wrangler) and `npm run dev` (vite) side by side;
// vite forwards /api to the local Worker.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": "http://127.0.0.1:8787" } },
});
