import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { auditAction, auditMiddleware, listAudit, logAudit, setAudit } from "./audit.ts";
import { createTestDb, type TestDb } from "../test/db.ts";

const ADMIN = "00000000-0000-0000-0000-0000000000a9";
let db: TestDb, server: Server, base = "";

beforeAll(async () => {
  db = await createTestDb();
  await db.sql`insert into users (id, email, display_name, role) values (${ADMIN}, 'boss@x.vn', 'Boss', 'admin')`;
  // Router giả giống /api/admin: người dùng gắn sẵn, router con (như đấu giá) gắn vào router chính.
  const r = express.Router();
  r.use((req, _res, next) => { (req as unknown as { user: unknown }).user = { id: ADMIN, email: "boss@x.vn" }; next(); },
    express.json(), auditMiddleware(db.sql));
  const a = express.Router();
  a.post("/:id/start", (_req, res) => { res.json({ ok: true }); });
  a.post("/uploads", (_req, res) => { res.status(201).json({}); });
  r.use("/auctions", a);
  r.post("/orders/:id/confirm", (_req, res) => { res.json({ code: "M3DABCDEF" }); });
  r.post("/custom", (_req, res) => { setAudit(res, { action: "x.custom", target: "T", detail: { a: 1 } }); res.status(204).end(); });
  r.post("/skip", (_req, res) => { setAudit(res, false); res.status(204).end(); });
  r.post("/fail", (_req, res) => { res.status(409).json({ error: "x" }); });
  r.get("/read", (_req, res) => { res.json({}); });
  const app = express();
  app.use("/api/admin", r);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { server.close(); await db.drop(); });

const post = (path: string, body: unknown = {}) =>
  fetch(base + "/api/admin" + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

describe("auditAction", () => {
  it("đặt tên thao tác theo route", () => {
    expect(auditAction("POST", "/orders/:id/confirm")).toBe("order.confirm");
    expect(auditAction("PATCH", "/stalls/:id")).toBe("stall.update");
    expect(auditAction("DELETE", "/stalls/:id")).toBe("stall.remove");
    expect(auditAction("POST", "/stalls")).toBe("stall.create");
    expect(auditAction("POST", "/rent-requests/:id/approve")).toBe("rental.approve");
    expect(auditAction("POST", "/auctions/:id/start")).toBe("auction.start");
  });
});

describe("auditMiddleware", () => {
  it("ghi thao tác ghi thành công (cả router con), bỏ qua GET, lỗi, vé upload, setAudit(false)", async () => {
    await post("/auctions/7/start", { note: "hi" });
    await post("/auctions/uploads");
    await post("/orders/5/confirm");
    await post("/custom");
    await post("/skip");
    await post("/fail");
    await fetch(base + "/api/admin/read");
    await logAudit(db.sql, null, "system.test", "", {});
    await vi.waitFor(async () => {
      const { entries } = await listAudit(db.sql, {});
      expect(entries.map((e) => [e.action, e.target, e.actor])).toEqual([
        ["system.test", "", ""],
        ["x.custom", "T", "boss@x.vn"],
        ["order.confirm", "M3DABCDEF", "boss@x.vn"],
        ["auction.start", "#7", "boss@x.vn"],
      ]);
    });
    const { entries, actions } = await listAudit(db.sql, { action: "auction." });
    expect(entries[0].detail).toEqual({ params: { id: "7" }, body: { note: "hi" } });
    expect(actions).toEqual(["auction.start", "order.confirm", "system.test", "x.custom"]);
  });

  it("chi tiết quá dài chỉ giữ tên khóa", async () => {
    await logAudit(db.sql, null, "big.one", "", { slides: "x".repeat(5000), n: 1 });
    const { entries } = await listAudit(db.sql, { action: "big.one" });
    expect(entries[0].detail).toEqual({ truncated: true, keys: ["slides", "n"] });
  });
});
