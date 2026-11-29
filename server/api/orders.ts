import express, { type Application, type Request, type Router } from "express";
import { requireStall, type Auth, type AuthedRequest } from "../auth.ts";
import type { Sql } from "../db/index.ts";
import { parseId } from "../validate.ts";
import { vnToday } from "../../shared/orders.ts";
import { createOrder, getOrder, listBuyerOrders, transition, type Action, type Scope } from "../orders/orders.ts";
import { cachedStallStock, getPayment, setPayment, setStock } from "../orders/payment.ts";
import { adminStats, listOrders, ordersCsv, sellerStats } from "../orders/reports.ts";
import {
  parseListQuery, parseOrderInput, parsePaymentInput, parseRange, parseReason, parseStock,
} from "../orders/validate.ts";
import { handle } from "./handle.ts";

export interface OrderDeps {
  auth: Auth;
  sql: Sql;
  /** Router /api/seller của sellerApiRoutes (đã có auth.required + requireStall + giới hạn ghi + express.json).
   *  Không truyền (test) → tự tạo router riêng. */
  seller?: Router;
  /** Vừa có đơn mới (người mua bấm đặt hàng): room phát tiếng thanh toán cho người đứng gần sạp. */
  onOrder?: (p: { stallId: number; buyerId: string }) => void;
}

const userOf = (req: Request) => (req as AuthedRequest).user;
const idOf = (req: Request) => parseId(String(req.params.id));
const queryOf = (req: Request) => req.query as Record<string, unknown>;

/** confirm / reject / complete — dùng chung cho người bán (scope = sạp) và admin. */
function staffActions(r: Router, sql: Sql, scopeOf: (req: Request) => Scope) {
  const act = (action: Action) => handle(async (req, res) => {
    const reason = action === "reject" ? parseReason(req.body) : undefined;
    res.json(await transition(sql, scopeOf(req), idOf(req), action, { actorId: userOf(req).id, reason }));
  });
  r.post("/orders/:id/confirm", act("confirm"));
  r.post("/orders/:id/reject", act("reject"));
  r.post("/orders/:id/complete", act("complete"));
}

export function orderApiRoutes(app: Application, d: OrderDeps) {
  // Công khai: tồn kho để popup hiện "Còn N". Trình duyệt không cache (đổi liên tục); server memo 2 giây.
  app.get("/api/stalls/:id/stock", handle(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ stock: await cachedStallStock(d.sql, idOf(req)) });
  }));

  // ---- Người mua ----
  const buyer = express.Router();
  buyer.use(d.auth.required, express.json({ limit: "16kb" }));
  const mine = (req: Request): Scope => ({ buyerId: userOf(req).id });
  buyer.post("/", handle(async (req, res) => {
    const buyerId = userOf(req).id;
    const order = await createOrder(d.sql, buyerId, parseOrderInput(req.body));
    d.onOrder?.({ stallId: order.stall.id, buyerId });
    res.status(201).json(order);
  }));
  buyer.get("/", handle(async (req, res) => { res.json({ orders: await listBuyerOrders(d.sql, userOf(req).id) }); }));
  buyer.get("/:id", handle(async (req, res) => { res.json(await getOrder(d.sql, mine(req), idOf(req))); }));
  buyer.post("/:id/claim", handle(async (req, res) => {
    res.json(await transition(d.sql, mine(req), idOf(req), "claim", { actorId: userOf(req).id }));
  }));
  buyer.post("/:id/cancel", handle(async (req, res) => {
    res.json(await transition(d.sql, mine(req), idOf(req), "cancel", { actorId: userOf(req).id, reason: "Người mua huỷ" }));
  }));
  app.use("/api/orders", buyer);

  // ---- Người bán ----
  const seller = d.seller ?? express.Router().use(d.auth.required, requireStall, express.json({ limit: "16kb" }));
  const stallOf = (req: Request) => userOf(req).stallId!;
  seller.get("/orders", handle(async (req, res) => {
    res.json({ orders: await listOrders(d.sql, { ...parseListQuery(queryOf(req), false), stallId: stallOf(req) }) });
  }));
  staffActions(seller, d.sql, (req) => ({ stallId: stallOf(req) }));
  seller.get("/payment", handle(async (req, res) => { res.json({ payment: await getPayment(d.sql, stallOf(req)) }); }));
  seller.put("/payment", handle(async (req, res) => {
    res.json({ payment: await setPayment(d.sql, stallOf(req), parsePaymentInput(req.body)) });
  }));
  seller.put("/products/:id/stock", handle(async (req, res) => {
    res.json(await setStock(d.sql, stallOf(req), idOf(req), parseStock(req.body)));
  }));
  seller.get("/stats", handle(async (req, res) => { res.json(await sellerStats(d.sql, stallOf(req), parseRange(queryOf(req)))); }));
  if (!d.seller) app.use("/api/seller", seller);
}

/** Gắn vào router /api/admin (router đó đã có auth.required + requireRole("admin") + express.json). */
export function adminOrderRoutes(r: Router, sql: Sql) {
  r.get("/orders", handle(async (req, res) => { res.json({ orders: await listOrders(sql, parseListQuery(queryOf(req), true)) }); }));
  r.get("/orders.csv", handle(async (req, res) => {
    const orders = await listOrders(sql, { ...parseListQuery(queryOf(req), true), limit: 5000 });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="don-hang-${vnToday()}.csv"`);
    res.send(ordersCsv(orders));
  }));
  staffActions(r, sql, () => ({ admin: true }));
  r.get("/stats", handle(async (req, res) => { res.json(await adminStats(sql, parseRange(queryOf(req)))); }));
}
