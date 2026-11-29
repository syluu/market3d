import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { publicRoutes } from "./public.ts";
import { CatalogStore } from "../catalog.ts";
import { DEFAULT_SETTINGS } from "../../shared/settings.ts";

/** /api/stalls trả 503 tới khi catalog tải thành công lần đầu (client dùng bản lưu thay vì chợ rỗng). */
describe("/api/stalls khi catalog chưa sẵn sàng", () => {
  let server: Server, base = "", release: () => void = () => {};
  const store = new CatalogStore(() => new Promise((resolve) => {
    release = () => resolve({ rows: 13, stalls: [], settings: DEFAULT_SETTINGS });
  }));

  beforeAll(() => {
    const app = express();
    publicRoutes(app, { auth: null, catalog: store, sql: null, config: { supabaseUrl: "", supabaseAnonKey: "", imageBaseUrl: "" } });
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => { server.close(); store.stop(); });

  it("503 khi đang tải, 200 sau khi tải xong", async () => {
    expect(store.ready).toBe(false);
    const loading = store.start();
    const r = await fetch(base + "/api/stalls");
    expect(r.status).toBe(503);
    expect(r.headers.get("retry-after")).toBe("5");
    release();
    await loading;
    expect(store.ready).toBe(true);
    expect((await (await fetch(base + "/api/stalls")).json()).rows).toBe(13);
  });

  it("không có DB (loader null) → luôn sẵn sàng", () => {
    expect(new CatalogStore(null).ready).toBe(true);
  });
});
