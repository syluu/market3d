import express, { type Application, type Request, type Router } from "express";
import { requireRole, requireStall, type Auth, type AuthedRequest } from "../auth.ts";
import type { Sql } from "../db/index.ts";
import { parseId } from "../validate.ts";
import { vnToday } from "../../shared/orders.ts";
import { createOrder, deleteOrder, getOrder, listBuyerOrders, transition, type Action, type Scope } from "../orders/orders.ts";
import { cachedStallStock, getPayment, setPayment, setStock } from "../orders/payment.ts";
import { adminStats, listOrders, ordersCsv, sellerStats } from "../orders/reports.ts";
import {
  parseListQuery, parseOrderInput, parsePaymentInput, parseRange, parseReason, parseStock,
} from "../orders/validate.ts";
import { handle } from "./handle.ts";
import { parseChatWebhook, type OrderNoticeMsg } from "../../shared/notify.ts";
import type { OrderView } from "../../shared/orders.ts";
import { notifyChat, orderClaimedText, publicOrigin, sendTest, type FetchFn } from "../notify/chat.ts";
import { getStallWebhook, setStallWebhook, stallNotifyTarget, userGoogleId } from "../notify/store.ts";
import { ForbiddenError } from "../admin/errors.ts";
import { setAudit } from "../admin/audit.ts";
import { loadSettings } from "../settings.ts";
import { ValidationError } from "../validate.ts";
import type { UserNotice } from "../../shared/userNotice.ts";
import { userNotice } from "../world.ts";

export interface OrderDeps {
  auth: Auth;
  sql: Sql;
  /** Router /api/seller của sellerApiRoutes (đã có auth.required + requireStall + giới hạn ghi + express.json).
   *  Không truyền (test) → tự tạo router riêng. */
  seller?: Router;
  /** Vừa có đơn mới (người mua bấm đặt hàng): room phát tiếng thanh toán cho người đứng gần sạp. */
  onOrder?: (p: { stallId: number; buyerId: string }) => void;
  /** Đơn mới / người mua báo đã chuyển khoản: room báo chủ sạp đang ở trong chợ (popup). */
  onNotice?: (m: OrderNoticeMsg) => void;
  /** Test thay fetch khi gửi Google Chat. */
  fetch?: FetchFn;
  /** Người bán / admin đổi trạng thái đơn → tin riêng cho người mua đang ở trong chợ. Mặc định: room gửi "notice"; test thay. */
  notifyBuyer?: BuyerNoticeFn;
  /** Người bán khai / xóa tài khoản nhận tiền → nạp lại catalog (cờ acceptsOrders của sạp đổi). index.ts gắn catalog.reload. */
  onPaymentChanged?: () => Promise<void> | void;
}

export type BuyerNoticeFn = (userId: string, m: UserNotice) => void;

/** Tin cho người mua khi đơn đổi trạng thái (popup "Đơn #12 đã được người bán xác nhận"). */
export function buyerNotice(o: OrderView): UserNotice {
  return { kind: "order", orderId: o.id, code: o.code, status: o.status, stall: o.stall.name, reason: o.cancelReason };
}

function notice(kind: OrderNoticeMsg["kind"], o: OrderView): OrderNoticeMsg {
  return {
    kind, orderId: o.id, code: o.code, stallId: o.stall.id, total: o.total, buyer: o.buyer.name,
    qty: o.items.reduce((n, i) => n + i.qty, 0),
  };
}

const userOf = (req: Request) => (req as AuthedRequest).user;
const idOf = (req: Request) => parseId(String(req.params.id));
const queryOf = (req: Request) => req.query as Record<string, unknown>;

/** confirm / reject / complete — dùng chung cho người bán (scope = sạp) và admin. Đổi xong → báo người mua (nếu đang trong chợ). */
function staffActions(r: Router, sql: Sql, scopeOf: (req: Request) => Scope, notifyBuyer: BuyerNoticeFn = userNotice) {
  const act = (action: Action) => handle(async (req, res) => {
    const reason = action === "reject" ? parseReason(req.body) : undefined;
    const order = await transition(sql, scopeOf(req), idOf(req), action, { actorId: userOf(req).id, reason });
    notifyBuyer(order.buyer.id, buyerNotice(order));
    res.json(order);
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
    d.onNotice?.(notice("new", order));
    res.status(201).json(order);
  }));
  buyer.get("/", handle(async (req, res) => { res.json({ orders: await listBuyerOrders(d.sql, userOf(req).id) }); }));
  buyer.get("/:id", handle(async (req, res) => { res.json(await getOrder(d.sql, mine(req), idOf(req))); }));
  buyer.post("/:id/claim", handle(async (req, res) => {
    // transition chỉ thành công khi đơn đang pending → mỗi đơn báo đúng một lần.
    const order = await transition(d.sql, mine(req), idOf(req), "claim", { actorId: userOf(req).id });
    d.onNotice?.(notice("claimed", order));
    const origin = publicOrigin(req);
    void (async () => {
      const settings = await loadSettings(d.sql);
      const t = await stallNotifyTarget(d.sql, order.stall.id, settings);
      notifyChat(t.url, orderClaimedText(order, origin, settings.gateTitle, t.mention), d.fetch);
    })().catch((e) => console.warn("[notify] Không đọc được webhook của sạp:", (e as Error).message));
    res.json(order);
  }));
  buyer.post("/:id/cancel", handle(async (req, res) => {
    res.json(await transition(d.sql, mine(req), idOf(req), "cancel", { actorId: userOf(req).id, reason: "Người mua hủy" }));
  }));
  app.use("/api/orders", buyer);

  // ---- Người bán ----
  const seller = d.seller ?? express.Router().use(d.auth.required, requireStall, express.json({ limit: "16kb" }));
  const stallOf = (req: Request) => userOf(req).stallId!;
  seller.get("/orders", handle(async (req, res) => {
    res.json({ orders: await listOrders(d.sql, { ...parseListQuery(queryOf(req), false), stallId: stallOf(req) }) });
  }));
  staffActions(seller, d.sql, (req) => ({ stallId: stallOf(req) }), d.notifyBuyer);
  seller.get("/payment", handle(async (req, res) => { res.json({ payment: await getPayment(d.sql, stallOf(req)) }); }));
  seller.put("/payment", handle(async (req, res) => {
    const payment = await setPayment(d.sql, stallOf(req), parsePaymentInput(req.body));
    await d.onPaymentChanged?.(); // chờ catalog mới: người mua thấy nút mua ngay khi người bán vừa khai xong
    res.json({ payment });
  }));
  // Webhook Google Chat: người mua báo đã chuyển khoản → gửi tin vào Space của người bán (tag chủ sạp).
  // Admin tắt "cho người bán tự khai webhook" → mọi sạp dùng webhook chung của chợ, người bán chỉ xem (allowed: false).
  const sellerHooksAllowed = async () => {
    if (!(await loadSettings(d.sql)).sellerWebhooks) throw new ForbiddenError("Admin đang dùng webhook chung cho mọi sạp");
  };
  seller.get("/notify", handle(async (req, res) => {
    const settings = await loadSettings(d.sql);
    res.json({ webhook: await getStallWebhook(d.sql, stallOf(req)), allowed: settings.sellerWebhooks, shared: !!settings.marketWebhook });
  }));
  seller.put("/notify", handle(async (req, res) => {
    await sellerHooksAllowed();
    const r = parseChatWebhook((req.body as { webhook?: unknown } | undefined)?.webhook);
    if (!r.ok) throw new ValidationError(r.error);
    res.json({ webhook: await setStallWebhook(d.sql, stallOf(req), r.value) });
  }));
  seller.post("/notify/test", handle(async (req, res) => {
    await sellerHooksAllowed();
    const r = parseChatWebhook((req.body as { webhook?: unknown } | undefined)?.webhook);
    if (!r.ok) throw new ValidationError(r.error);
    const url = r.value ?? await getStallWebhook(d.sql, stallOf(req));
    if (!url) throw new ValidationError("Chưa có link webhook");
    const mention = await userGoogleId(d.sql, userOf(req).id);
    await sendTest(url, "sạp của bạn", (await loadSettings(d.sql)).gateTitle, mention, d.fetch);
    res.status(204).end();
  }));
  seller.put("/products/:id/stock", handle(async (req, res) => {
    res.json(await setStock(d.sql, stallOf(req), idOf(req), parseStock(req.body)));
  }));
  seller.get("/stats", handle(async (req, res) => { res.json(await sellerStats(d.sql, stallOf(req), parseRange(queryOf(req)))); }));
  if (!d.seller) app.use("/api/seller", seller);
}

/** Gắn vào router /api/admin (router đó đã có auth.required + requireStaff — admin và cộng tác viên — + express.json). */
export function adminOrderRoutes(r: Router, sql: Sql, notifyBuyer?: BuyerNoticeFn) {
  r.get("/orders", handle(async (req, res) => { res.json({ orders: await listOrders(sql, parseListQuery(queryOf(req), true)) }); }));
  r.get("/orders.csv", handle(async (req, res) => {
    const orders = await listOrders(sql, { ...parseListQuery(queryOf(req), true), limit: 5000 });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="don-hang-${vnToday()}.csv"`);
    res.send(ordersCsv(orders));
  }));
  staffActions(r, sql, () => ({ admin: true }), notifyBuyer);
  // Xóa hẳn đơn (dọn đơn thử): chỉ admin, mọi trạng thái; đơn còn giữ hàng thì trả kho.
  r.delete("/orders/:id", requireRole("admin"), handle(async (req, res) => {
    const o = await deleteOrder(sql, idOf(req));
    setAudit(res, { target: o.code, detail: { status: o.status } });
    res.status(204).end();
  }));
  r.get("/stats", handle(async (req, res) => { res.json(await adminStats(sql, parseRange(queryOf(req)))); }));
}

