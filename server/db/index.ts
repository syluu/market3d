import postgres from "postgres";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export type Sql = postgres.Sql;

const MIGRATIONS_DIR = fileURLToPath(new URL("./migrations", import.meta.url));

export function connect(url: string, options: postgres.Options<{}> = {}): Sql {
  // prepare:false: an toàn với pooler của Supabase. DB_POOL_MAX: số kết nối tối đa (mặc định 5; giờ cao điểm đấu giá nên 10–15,
  // không vượt giới hạn pooler).
  const max = Math.max(1, Math.min(50, Number(process.env.DB_POOL_MAX) || 5));
  return postgres(url, { max, idle_timeout: 20, connect_timeout: 10, prepare: false, onnotice: () => {}, ...options });
}

/** Chạy các file .sql chưa chạy, theo thứ tự tên. Mỗi file chạy trong một transaction. */
export async function migrate(sql: Sql, dir = MIGRATIONS_DIR): Promise<string[]> {
  await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
  const done = new Set((await sql<{ name: string }[]>`select name from schema_migrations`).map((r) => r.name));
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const f of files) {
    if (done.has(f)) continue;
    const text = await readFile(join(dir, f), "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(text);
      await tx`insert into schema_migrations (name) values (${f})`;
    });
    applied.push(f);
  }
  return applied;
}
