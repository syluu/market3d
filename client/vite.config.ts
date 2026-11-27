import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

/** = SERVER_PORT trong shared/config.ts */
const SERVER_PORT = 2567;

export default defineConfig({
  server: {
    host: true, port: 5173, fs: { allow: [".."] },
    // Dev: API cùng origin với trang → không cần CORS. Production: server phục vụ luôn client.
    proxy: { "/api": `http://localhost:${SERVER_PORT}` },
  },
  build: {
    outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        admin: fileURLToPath(new URL("./admin/index.html", import.meta.url)),
        seller: fileURLToPath(new URL("./seller/index.html", import.meta.url)),
      },
    },
  },
});
