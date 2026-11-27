import { defineConfig } from "vite";

export default defineConfig({
  server: { host: true, port: 5173, fs: { allow: [".."] } },
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 1500 },
});
