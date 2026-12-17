import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// @ts-expect-error type error without @types/node package
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react()],
  // One React, also while @paulbayfield/ui is linked from a local folder (it has its own node_modules).
  resolve: { dedupe: ["react", "react-dom"] },

  // The web build is served under Outline's own origin (e.g. https://notes.bayfield.dev/app/),
  // so it can use the browser's Outline session. Set with VITE_BASE=/app/ when building it.
  base: process.env.VITE_BASE || "/",

  build: {
    target: "es2022",
    // The app, and the public pages the server fills in (src/share/).
    rolldownOptions: { input: ["index.html", "share.html"] },
    chunkSizeWarningLimit: 1500,
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1430,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1431 } : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
