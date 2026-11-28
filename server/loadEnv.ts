/**
 * Nạp .env.local (nếu có) vào process.env. Phải là import ĐẦU TIÊN của server/index.ts để chạy
 * trước mọi module đọc process.env. Biến đã đặt sẵn (shell, Render) được giữ nguyên, file không ghi đè.
 * Test không import file này nên không bao giờ đọc nhầm DB/Supabase thật.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const file = fileURLToPath(new URL("../.env.local", import.meta.url));
if (existsSync(file)) {
  process.loadEnvFile(file);
  console.log("[env] Đã nạp .env.local");
}
