import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { connect, migrate, type Sql } from "../db/index.ts";

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres:test@localhost:54329/postgres";

export interface TestDb { sql: Sql; drop: () => Promise<void> }

export async function createTestDb(): Promise<TestDb> {
  const schema = "t_" + randomBytes(6).toString("hex");
  const admin = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create schema ${schema}`);
  await admin.end();
  const sql = connect(TEST_DATABASE_URL, { max: 2, connection: { search_path: schema } });
  await migrate(sql);
  return {
    sql,
    drop: async () => {
      await sql.unsafe(`drop schema ${schema} cascade`);
      await sql.end();
    },
  };
}
