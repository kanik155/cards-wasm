import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  worker: { format: "es" },
  // Three.js と React を含むので 1 本が大きい。ローカルで遊ぶ前提なので分割はしない
  build: { chunkSizeWarningLimit: 1200 },
  server: { port: 5181, strictPort: true },
  preview: { port: 5182, strictPort: true },
});
