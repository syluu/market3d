import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

/** = SERVER_PORT trong shared/config.ts. Dev nhiều bản cùng lúc: SERVER_PORT=… npx vite (kèm VITE_SERVER_URL=ws://localhost:…). */
const SERVER_PORT = Number(process.env.SERVER_PORT ?? 2567);

export default defineConfig({
  server: {
    // Mặc định chỉ nghe localhost: dev server mở ra mạng là bề mặt tấn công (vd. CVE-2026-140097).
    // Cần thử trên điện thoại cùng mạng LAN: VITE_HOST=1 npm run dev (nhớ tắt khi xong).
    host: process.env.VITE_HOST === "1", port: 5173, fs: { allow: [".."] },
    // Dev: API cùng origin với trang → không cần CORS. Production: server phục vụ luôn client.
    // /auth: đăng nhập Google trực tiếp (GOOGLE_CLIENT_ID) — dev đặt GOOGLE_REDIRECT_URI=http://localhost:5173/auth/google/callback.
    proxy: { "/api": `http://localhost:${SERVER_PORT}`, "/auth": `http://localhost:${SERVER_PORT}` },
  },
  build: {
    outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        admin: fileURLToPath(new URL("./admin/index.html", import.meta.url)),
        seller: fileURLToPath(new URL("./seller/index.html", import.meta.url)),
        auction: fileURLToPath(new URL("./auction/index.html", import.meta.url)),
      },
    },
  },
});
