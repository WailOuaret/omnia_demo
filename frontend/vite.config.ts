import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// OMNIA_API_TARGET lets the opt-in ICDE local demo point the proxy at its own backend port
// (e.g. http://127.0.0.1:8011) without touching the default (8000) used by the existing demo.
const apiProxy = {
  "/api": {
    target: process.env.OMNIA_API_TARGET || "http://127.0.0.1:8000",
    changeOrigin: true,
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    strictPort: true,
    proxy: apiProxy,
  },
  preview: {
    port: 4173,
    host: "127.0.0.1",
    strictPort: true,
    proxy: apiProxy,
  },
});
