import { defineConfig } from "vite";

// In dev, Vite serves the app and forwards /api to the Node server
// (npm run server). In production the Node server serves both.
export default defineConfig({
  server: {
    host: true,
    proxy: { "/api": "http://localhost:8787" },
  },
  build: { chunkSizeWarningLimit: 4000 },
});
