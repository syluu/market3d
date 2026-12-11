# Trang đấu giá `/auction` + đăng ký món — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trang `/auction` (không 3D) để xem và trả giá đấu giá, cập nhật tức thì qua SSE; người dùng đăng ký món đấu giá, admin duyệt / từ chối, theo dõi tiền trả chủ món.

**Architecture:** Món đăng ký nằm chung bảng `auction_lots` với hai trạng thái mới `pending` / `rejected` (không bao giờ công khai). SSE `GET /api/auctions/stream` đăng ký `onAuctionChanged` (world.ts) — cùng bản tin room nhận, hub không đổi. Trang `/auction` là entry Vite thứ tư, Preact + dùng lại `client/src/auction/{store,lotModal,listModal,payment}.ts` (DOM thuần, không kéo `three`).

**Tech Stack:** TypeScript, Express 5, postgres.js, Vitest (DB test: `npm run test:db` rồi `npm test`), Preact + htm, Vite.

**Spec:** `docs/superpowers/specs/2026-12-11-auction-page-submissions-design.md` (nền: `docs/superpowers/specs/2026-11-29-auction-design.md`).

## Global Constraints

- Chuỗi giao diện, thông báo lỗi, comment: tiếng Việt như code hiện có.
- `pending` / `rejected`, `submitted_by` (danh tính chủ món), `owner_payout` **không bao giờ** xuất hiện trong `LotPublic`, `AuctionPublic`, catalog, `GET /api/auctions/:id`, SSE hay room.
- Ai được đăng ký: đăng nhập **và** `canBid(email)` (server/auth.ts:109); không đạt → 403 `bidDeniedMessage()`.
- Tối đa **10** món `pending` mỗi người (`SUBMIT_PENDING_MAX = 10`); gửi / sửa 10 lần / phút mỗi người; vé ảnh 20 / phút mỗi người.
- Tài khoản nhận tiền (`payout`) **không bắt buộc**; có thì kiểm tra như `parseAuctionPayment` (shared/settings.ts:675).
- Lý do từ chối ≤ 200 ký tự (`REJECT_REASON_MAX = 200`).
- Món gửi lên: `step = suggestStep(startPrice)`, `durationSec = DURATION_SEC.default`, `extendWindowSec = extendSec = EXTEND_SEC.default`, `reservePrice = null`.
- Câu ghi chú trong form (giữ nguyên chữ): "ℹ Người thắng chuyển khoản cho chủ chợ. Chủ chợ trả bạn đúng giá khởi điểm; phần chênh lệch được quyên góp cho quỹ thiện nguyện."
- "Đã trả chủ món" chỉ khi `result = 'sold'`, `submitted_by is not null`, `pay_status in ('paid','delivered')`.
- Trang `/auction` không import `three` hay `client/src/main.ts` / scene.

## Khác với spec (cố ý)

- SSE đăng ký thẳng `onAuctionChanged` (world.ts) — hub giữ nguyên, không cần "phát tới nhiều nơi".
- Bỏ tin riêng trong chợ khi duyệt / từ chối (cần loại thông báo mới phía client); chủ món xem trên `/auction`.
- Badge tab Đấu giá của admin cộng cả món chờ duyệt (dùng lại `pendingCounts.auctions`, không thêm khóa mới).

## Review Focus

1. Món `pending` / `rejected` lọt ra API công khai hoặc trả giá được — test ở Task 2 duyệt mọi đường công khai.
2. Người dùng sửa / rút món của người khác, hoặc món đã duyệt — test ở Task 3 (403/404/409).
3. Người dùng gửi đường dẫn ảnh tùy ý (không phải `auction/{uuid}.webp`) — `parseSubmissionInput` dùng `AUCTION_IMAGE_RE`, test ở Task 1.
4. SSE bị nginx buffer hoặc rớt kết nối im lặng → trang đứng giá — header `X-Accel-Buffering: no`, ping 25 s, client tự đồng bộ lại khi nối lại; test ở Task 5.
5. Server từ chối SSE (quá giới hạn) → trang chuyển sang hỏi lại 3 s chứ không đứng — test ở Task 7 (`streamClient`).

---

### Task 1: Kiểu dữ liệu và kiểm tra đầu vào dùng chung

**Files:**
- Modify: `shared/auction.ts`
- Test: `shared/auction.test.ts`

**Interfaces:**
- Produces:
  - `type LotStatus = "pending" | "rejected" | "draft" | "scheduled" | "live" | "ended" | "cancelled"`; `LOT_STATUS_LABEL.pending = "Chờ duyệt"`, `.rejected = "Bị từ chối"`.
  - `SUBMIT_PENDING_MAX = 10`, `REJECT_REASON_MAX = 200`.
  - `interface SubmissionInput { title: string; description: string; images: string[]; startPrice: number; payout: PaymentInfo | null }`
  - `parseSubmissionInput(body: unknown, mode: "create" | "update"): ParseResult<Partial<SubmissionInput>>` — tên bắt buộc khi tạo (dùng `text()` như `parseLotInput`), 1–5 ảnh khớp `AUCTION_IMAGE_RE` khi tạo, `startPrice` nguyên 0…`PRICE_MAX`, `payout` = `null` / bỏ qua hoặc đối tượng hợp lệ theo `parseAuctionPayment` (import từ `shared/settings.ts`; nếu import vòng thì tách hàm kiểm tra tài khoản sang `shared/orders.ts`). Khóa lạ → lỗi.
  - `submissionDefaults(startPrice: number): Pick<LotInput, "step" | "reservePrice" | "durationSec" | "extendWindowSec" | "extendSec">`
  - `ownerSplit(finalPrice: number, startPrice: number): { owner: number; charity: number }` — `owner = min(startPrice, finalPrice)`, `charity = finalPrice - owner`.
  - `interface MySubmission { id: number; title: string; description: string; images: string[]; startPrice: number; payout: PaymentInfo | null; status: LotStatus; rejectReason: string | null; startsAt: string | null; result: LotResult | null; finalPrice: number | null; payStatus: PayStatus | null; ownerPaidAt: string | null; submittedAt: string }`
  - `AdminLot` thêm: `submittedBy: { id: string; name: string; email: string } | null; ownerPayout: PaymentInfo | null; rejectReason: string | null; submittedAt: string | null; ownerPaidAt: string | null`.

- [ ] **Step 1: Viết test hỏng** trong `shared/auction.test.ts`:

```ts
describe("parseSubmissionInput", () => {
  const img = "auction/0a1b2c3d-1111-2222-3333-444455556666.webp";
  it("tạo: đủ trường, payout không bắt buộc", () => {
    expect(parseSubmissionInput({ title: " Bình gốm ", description: "", images: [img], startPrice: 500_000 }, "create"))
      .toEqual({ ok: true, value: { title: "Bình gốm", description: "", images: [img], startPrice: 500_000, payout: null } });
  });
  it("từ chối ảnh ngoài thư mục auction/ và quá 5 ảnh, thiếu ảnh khi tạo", () => {
    expect(parseSubmissionInput({ title: "A", images: ["stalls/x.webp"], startPrice: 1 }, "create").ok).toBe(false);
    expect(parseSubmissionInput({ title: "A", images: Array(6).fill(img), startPrice: 1 }, "create").ok).toBe(false);
    expect(parseSubmissionInput({ title: "A", images: [], startPrice: 1 }, "create").ok).toBe(false);
  });
  it("payout sai ngân hàng → lỗi; khóa lạ → lỗi", () => {
    expect(parseSubmissionInput({ title: "A", images: [img], startPrice: 1, payout: { bank: "x", account: "1", name: "A" } }, "create").ok).toBe(false);
    expect(parseSubmissionInput({ title: "A", images: [img], startPrice: 1, step: 5000 }, "create").ok).toBe(false);
  });
  it("sửa: chỉ trường gửi kèm", () => {
    expect(parseSubmissionInput({ startPrice: 700_000 }, "update")).toEqual({ ok: true, value: { startPrice: 700_000 } });
  });
});
it("ownerSplit", () => {
  expect(ownerSplit(1_250_000, 500_000)).toEqual({ owner: 500_000, charity: 750_000 });
  expect(ownerSplit(300_000, 500_000)).toEqual({ owner: 300_000, charity: 0 });
});
it("submissionDefaults dùng bước giá gợi ý và thông số mặc định", () => {
  expect(submissionDefaults(500_000)).toEqual({ step: suggestStep(500_000), reservePrice: null,
    durationSec: DURATION_SEC.default, extendWindowSec: EXTEND_SEC.default, extendSec: EXTEND_SEC.default });
});
```

- [ ] **Step 2:** `npx vitest run shared/auction.test.ts` → FAIL (chưa có hàm).
- [ ] **Step 3:** Thêm các kiểu / hằng / hàm ở Interfaces vào `shared/auction.ts`.
- [ ] **Step 4:** `npx vitest run shared/auction.test.ts` → PASS; `npm run typecheck` → chỉ lỗi ở nơi dùng `LOT_STATUS_LABEL` / `AdminLot` (sửa ở Task 2).
- [ ] **Step 5:** Commit `Đấu giá: kiểu và kiểm tra đầu vào cho món người dùng đăng ký`.

### Task 2: Migration, hàng DB và chặn công khai

**Files:**
- Create: `server/db/migrations/020_auction_submissions.sql`
- Modify: `server/auctions/rows.ts`, `server/auctions/state.ts` (`loadLotPublic`), `server/auctions/bids.ts`, `server/auctions/admin.ts` (`relistLot`), `server/admin/pending.ts`
- Test: `server/auctions/auctions.test.ts`

**Interfaces:**
- Consumes: Task 1 types.
- Produces: `LotRow` thêm `submitted_by: string | null; owner_payout: PaymentInfo | null; reject_reason: string | null; submitted_at: Date | null; reviewed_at: Date | null; owner_paid_at: Date | null; submitter_name: string | null; submitter_email: string | null`. `lotSelect`/`lotJoin` join `users su on su.id = l.submitted_by`. `toAdmin` điền các trường mới. `toPublic` **không** đổi. Hằng `HIDDEN_STATUSES = ["draft","pending","rejected"]` trong `rows.ts`.

- [ ] **Step 1: Migration** đúng như spec mục Dữ liệu; ràng buộc trạng thái: `alter table auction_lots drop constraint if exists auction_lots_status_check;` rồi thêm lại với 7 trạng thái; thêm `check (status <> 'rejected' or reject_reason is not null)` (từ chối bắt buộc lý do).
- [ ] **Step 2: Viết test hỏng** (thêm helper `submitted(status)` chèn thẳng dòng `pending`/`rejected` với `submitted_by = AN`):

```ts
describe("món người dùng đăng ký không công khai", () => {
  it("pending / rejected không có trong trạng thái, catalog, chi tiết; không trả giá được", async () => {
    const p = await submitted("pending"), r = await submitted("rejected");
    const pub = await loadAuctionPublic(db.sql, 20, T0);
    const cat = await loadAuctionCatalog(db.sql);
    const ids = [pub.live, ...pub.upcoming, pub.lastResult, ...cat.upcoming, ...cat.past].map((l) => l?.id);
    expect(ids).not.toContain(p); expect(ids).not.toContain(r);
    expect(await loadLotPublic(db.sql, p)).toBeNull();
    expect(await loadLotPublic(db.sql, r)).toBeNull();
    await expect(placeBid(db.sql, p, BINH, 100_000, T0)).rejects.toThrow(/Không có món/);
  });
  it("LotPublic không bao giờ có danh tính chủ món / tài khoản nhận tiền", async () => {
    const id = await liveLotOwnedBy(AN); // món live có submitted_by + owner_payout
    expect(JSON.stringify(await loadLotPublic(db.sql, id))).not.toMatch(/owner|submitted|0011001234567|an@x\.vn/);
  });
  it("admin thấy món chờ duyệt kèm người gửi", async () => {
    const p = await submitted("pending");
    expect((await listAdminLots(db.sql)).find((l) => l.id === p))
      .toMatchObject({ status: "pending", submittedBy: { id: AN, name: "An", email: "an@x.vn" } });
  });
  it("đấu lại giữ chủ món và tài khoản nhận tiền", async () => { /* món owned → cancel → relistLot → copy.submittedBy.id === AN, ownerPayout === PAY */ });
  it("pendingCounts.auctions cộng món chờ duyệt", async () => { /* 1 pending + 0 claimed → auctions === 1 */ });
});
```

- [ ] **Step 3:** `npm run test:db` (nếu chưa chạy) rồi `npx vitest run server/auctions/auctions.test.ts` → FAIL.
- [ ] **Step 4:** Sửa `rows.ts`; `loadLotPublic` và `placeBid` dùng `HIDDEN_STATUSES.includes(status)` thay cho `=== "draft"`; `relistLot` chép thêm `submitted_by, owner_payout, submitted_at`; `pendingCounts.auctions` = `claimed` + `pending`. Sửa chỗ `LOT_STATUS_LABEL` / `AdminLot` cho `npm run typecheck` sạch.
- [ ] **Step 5:** `npx vitest run server/auctions` → PASS; `npm run typecheck` → sạch.
- [ ] **Step 6:** Commit `Đấu giá: trạng thái pending / rejected cho món người dùng gửi (không công khai)`.

### Task 3: Người dùng gửi / sửa / rút món

**Files:**
- Create: `server/auctions/submissions.ts`
- Modify: `server/api/auctions.ts`, `server/notify/chat.ts` (văn bản tin món mới), `client/src/ui/upload.ts`
- Test: `server/auctions/submissions.test.ts`, `server/api/auctions.test.ts`

**Interfaces:**
- Consumes: Task 1 `parseSubmissionInput`, `submissionDefaults`, `MySubmission`, `SUBMIT_PENDING_MAX`; Task 2 `LotRow`.
- Produces (server/auctions/submissions.ts):
  - `listMine(sql, userId): Promise<MySubmission[]>` (mới nhất trước, mọi trạng thái)
  - `createSubmission(sql, userId, input: SubmissionInput, nowMs?): Promise<MySubmission>` — đếm `pending` của người này trong transaction; ≥ 10 → `ConflictError("Bạn đang có 10 món chờ duyệt — đợi admin duyệt bớt")`.
  - `updateSubmission(sql, userId, id, patch: Partial<SubmissionInput>, nowMs?): Promise<MySubmission>` — `for update`; không phải của mình → `NotFoundError`; không còn `pending` → `ConflictError("Món đã được duyệt / từ chối, không sửa được nữa")`.
  - `deleteSubmission(sql, userId, id): Promise<void>` — chỉ `pending` / `rejected` của mình.
  - Routes (đăng ký **trước** `app.get("/api/auctions/:id")`): `GET /api/auctions/mine`, `POST /api/auctions/submissions`, `PATCH|DELETE /api/auctions/submissions/:id`, `POST /api/auctions/uploads` (+`/confirm`). Mọi route ghi dùng `canBid` → 403. `AuctionDeps` thêm `images?: ImageStore | null` và `limits.submit`, `limits.uploads`; `server/index.ts` truyền `images`.
  - Gửi thành công → `notifyChat(settings.auctionWebhook, lotSubmittedText({ id, title, startPrice, name, email }, origin, gateTitle))` (hàm mới trong `server/notify/chat.ts`, link tới `/admin`).
  - Client: `uploadSubmissionImage(file, onProgress): Promise<string>` trong `client/src/ui/upload.ts` (như `uploadAuctionImage`, vé ở `/api/auctions/uploads`).

- [ ] **Step 1: Test hỏng (đơn vị)** `server/auctions/submissions.test.ts`: tạo → `status "pending"`, `step = suggestStep(startPrice)`, `payout null`; món thứ 11 → lỗi `/10 món/`; Bình sửa món của An → `NotFoundError`; sửa sau khi admin đổi sang `draft` → `/không sửa được/`; rút `pending` → dòng biến mất; xóa `draft` qua `deleteSubmission` → lỗi.
- [ ] **Step 2: Test hỏng (API)** trong `server/api/auctions.test.ts`: khách → 401; email ngoài domain (dựng `Auth` test với `bidEmailDomains` — xem cách test 403 trả giá hiện có) → 403; `GET /api/auctions/mine` trả món vừa gửi kèm `payout`; `GET /api/auctions/<id món pending>` → 404; gửi xong có một tin Google Chat khi đã cài `auctionWebhook`; `POST /api/auctions/uploads` khi không có `images` → 503.
- [ ] **Step 3:** `npx vitest run server/auctions/submissions.test.ts server/api/auctions.test.ts` → FAIL.
- [ ] **Step 4:** Cài đặt theo Interfaces.
- [ ] **Step 5:** Chạy lại → PASS; `npm run typecheck` sạch.
- [ ] **Step 6:** Commit `Đấu giá: người dùng đăng ký món (gửi / sửa / rút khi chờ duyệt)`.

### Task 4: Admin duyệt / từ chối / đã trả chủ món

**Files:**
- Modify: `server/auctions/admin.ts`, `server/api/auctions.ts` (`adminAuctionRoutes`)
- Test: `server/auctions/auctions.test.ts`, `server/api/auctions.test.ts`

**Interfaces:**
- Produces:
  - `approveSubmission(sql, id, actor, nowMs?): Promise<AdminLot>` — `pending` → `draft`, `reviewed_at/by`, `sort = max+1`; khác `pending` → `ConflictError`.
  - `rejectSubmission(sql, id, reason: string, actor, nowMs?): Promise<AdminLot>`; `parseRejectReason(body): string` (bắt buộc, ≤ 200).
  - `setOwnerPaid(sql, id, paid: boolean, actor, nowMs?): Promise<AdminLot>` — điều kiện ở Global Constraints, sai → `ConflictError("Chỉ đánh dấu được khi người thắng đã thanh toán")`.
  - `updateLot` cho phép sửa khi `pending` (thêm vào `EDITABLE`); `scheduleLot` vẫn chỉ `draft`/`scheduled`.
  - Routes: `POST /api/admin/auctions/:id/approve`, `POST …/:id/reject` `{ reason }`, `PUT …/:id/owner-paid` `{ paid }`; mỗi route `setAudit(res, { target: auditTarget(lot), detail })`. Không gọi `hub.changed()` (món chưa công khai).

- [ ] **Step 1: Test hỏng:** duyệt → `draft`, rồi `scheduleLot` được; duyệt hai lần → 409; từ chối không lý do → 400, có lý do → `rejected` + `rejectReason`, `listMine` của An thấy lý do; `setOwnerPaid` khi `pay_status = 'unpaid'` → lỗi, sau `setPayStatus(…, "paid")` → `ownerPaidAt` có giá trị, `paid:false` → null; món admin tự tạo (không chủ) → lỗi; sau khi đã `paid`, `voidResult` vẫn bị chặn như cũ (kiểm tra không hồi quy). API: cộng tác viên / admin gọi được, người thường → 403.
- [ ] **Step 2:** `npx vitest run server/auctions server/api/auctions.test.ts` → FAIL.
- [ ] **Step 3:** Cài đặt.
- [ ] **Step 4:** Chạy lại → PASS.
- [ ] **Step 5:** Commit `Đấu giá: admin duyệt / từ chối món đăng ký, đánh dấu đã trả chủ món`.

### Task 5: SSE `GET /api/auctions/stream` + nginx

**Files:**
- Create: `server/auctions/stream.ts`
- Modify: `server/api/auctions.ts`, `server/index.ts`, `deploy/nginx.conf.template`
- Test: `server/auctions/stream.test.ts`

**Interfaces:**
- Produces: `class AuctionStream { constructor(o: { state: () => Promise<AuctionPublic>; subscribe: (fn: (m: AuctionMessage) => void) => () => void; maxPerIp?: number /* 20 */; maxTotal?: number /* 2000 */; pingMs?: number /* 25_000 */ }); handler(proxyHops?: number): RequestHandler; get size(): number }`. Route: `app.get("/api/auctions/stream", stream.handler(d.proxyHops))`, đăng ký trước `/:id`. Mặc định `subscribe = onAuctionChanged`, `state = () => hub.state()`.
- Định dạng: header `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`, `Connection: keep-alive`; ngay lập tức `data: {"state": <state>, "seq": <state.seq>}\n\n`; mỗi tin `data: <AuctionMessage JSON>\n\n`; ping `: ping\n\n`. Vượt giới hạn → 503 JSON `{ error }`. Client đóng → hủy đăng ký + clearInterval.

- [ ] **Step 1: Test hỏng** (dựng express + `AuctionStream` với `subscribe` giả và `pingMs: 50`, đọc bằng `fetch` + `res.body.getReader()`): nhận đúng tin đầu có `state`; gọi listener giả → nhận tin đó; nhận được `: ping`; mở kết nối thứ `maxPerIp+1` → 503; đóng (`AbortController`) → `stream.size` về 0 và listener đã hủy.
- [ ] **Step 2:** `npx vitest run server/auctions/stream.test.ts` → FAIL.
- [ ] **Step 3:** Cài đặt `AuctionStream`, gắn route; nginx thêm trước `location /`:

```nginx
location = /api/auctions/stream {
  proxy_pass http://app;
  proxy_http_version 1.1;
  proxy_set_header Connection "";
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $fwd_proto;
  proxy_buffering off;
  gzip off;
  proxy_read_timeout 3600s;
}
```

- [ ] **Step 4:** Chạy lại → PASS; `npm run typecheck` sạch.
- [ ] **Step 5:** Commit `Đấu giá: luồng cập nhật SSE cho trang ngoài chợ`.

### Task 6: Tab Đấu giá trong admin

**Files:**
- Modify: `client/src/admin/auctions.ts`, `client/src/admin/admin.css` (nếu cần)

**Interfaces:**
- Consumes: Task 4 routes; `AdminLot` mới; `ownerSplit`, `bankName` (`shared/orders.ts`).
- Produces: trong `AuctionsTab`:
  - Mục **"Chờ duyệt (n)"** đầu tab (lọc `status === "pending"`): ảnh, tên, giá khởi điểm, "Của: Tên (email)", tài khoản nhận tiền hoặc "chưa có tài khoản"; nút **Sửa** (mở `LotForm` với `fromLot`), **Duyệt**, **Từ chối** (ô lý do ≤ 200, bắt buộc).
  - Mọi dòng món có `submittedBy`: nhãn "Của: Tên (email)".
  - Món `sold` có `submittedBy`: "Trả chủ món: {owner} → {bankName · số TK · tên | chưa có tài khoản, liên hệ chủ món}" · "Quyên góp: {charity}" · nút **Đã trả chủ món** / **Bỏ đánh dấu** (ẩn khi `payStatus` ∉ paid/delivered).
  - Món `rejected`: ô chọn "Hiện món bị từ chối" (mặc định tắt), mỗi dòng có lý do + nút Xóa (`DELETE /api/admin/auctions/:id`).
  - CSV kết quả (`downloadResults`) thêm cột Chủ món, Email chủ món, Trả chủ món, Quyên góp, Đã trả chủ món lúc.

- [ ] **Step 1:** Cài đặt.
- [ ] **Step 2:** `npm run typecheck` sạch; `npm run dev`, vào `/admin` → tab Đấu giá: tạo món chờ duyệt bằng `curl`/trang `/auction` (sau Task 8) hoặc chèn DB, bấm Duyệt / Từ chối / Đã trả chủ món, xem đúng trạng thái và điện thoại (DevTools 390 px) không tràn.
- [ ] **Step 3:** Commit `Admin: duyệt món đấu giá đăng ký, tiền trả chủ món và quyên góp`.

### Task 7: Trang `/auction` — xem và trả giá

**Files:**
- Create: `client/auction/index.html`, `client/src/auctionPage/main.ts`, `client/src/auctionPage/app.ts`, `client/src/auctionPage/streamClient.ts`, `client/src/auctionPage/streamClient.test.ts`, `client/src/auctionPage/page.css`
- Modify: `client/vite.config.ts` (input `auction`), `client/src/auction/listModal.ts` hoặc `board.ts` (liên kết "Mở trang đấu giá ↗" tới `/auction/`), `deploy/env.example` (thêm `/auction/` vào redirect URI Keycloak), `docs/limits.md` (giới hạn SSE, 10 món chờ duyệt)

**Interfaces:**
- Consumes: `client/src/auction/store.ts` (`loadAuction`, `applyAuctionMessage`, `onAuctionChange`, `auctionState`, `loadWon`, `onWonChange`, `wonLots`, `loadCatalog`, `clock`, `startLabel`, `price`, `vnd`, `outcomeText`), `lotModal.ts` (`configureAuctionUi`, `openLot`), `listModal.ts` (`openAuctionList`), `payment.ts` (`wonRows`, `openAuctionPayment`, `openWinModal`), `api.ts`, `auth.ts`.
- Produces: `connectAuctionStream(o: { url?: string; onMessage: (m: AuctionMessage) => void; onResync: () => void; pollMs?: number /* 3000 */; EventSourceImpl?: typeof EventSource; fetchState?: () => Promise<void> }): { close(): void; mode(): "sse" | "poll" }` — mở `EventSource`; tin đầu tiên có `state` không `event` → `applyAuctionMessage({ state, event: { type: "update" }, seq })`; mỗi lần `open` sau lần đầu → `onResync()` (gọi `loadAuction()`); lỗi trước khi từng mở được (503 / không hỗ trợ) → đóng và chuyển sang hỏi `fetchState` mỗi `pollMs`.

- [ ] **Step 1: Test hỏng** `streamClient.test.ts` (EventSource giả): tin đến → `onMessage`; mở lại lần hai → `onResync` gọi đúng 1 lần; lỗi ngay từ đầu → `mode() === "poll"` và `fetchState` gọi lại sau `pollMs` (fake timers).
- [ ] **Step 2:** `npx vitest run client/src/auctionPage` → FAIL.
- [ ] **Step 3:** Cài `streamClient.ts` → PASS.
- [ ] **Step 4:** Trang: `index.html` như `client/seller/index.html` (`<body class="auction-page">`, tiêu đề "Đấu giá – Chợ 3D"); `main.ts`: `getConfig` → `initAuth` → `getMe` → `configureAuctionUi({ imageBase, meId, signIn })` → `loadAuction()`, `loadWon(!!me)` → `connectAuctionStream` → render `App`. `onAuctionEvent` (end) mà mình thắng → `loadWon(true)` + `openWinModal(lot)` như main.ts:893. `App` (Preact) theo sketch spec: thẻ món đang đấu (ảnh, giá, đồng hồ theo `serverNow`, người dẫn / "Bạn đang dẫn", 5 lượt gần nhất, nút **Trả giá** → `openLot(id)`; khách → nút "Đăng nhập {loginName()} để trả giá"), khoảng hiện kết quả (`outcomeText`), "Sắp đấu" (≤ 10, "Xem tất cả" → `openAuctionList("upcoming")`), "Đã xong" (`openAuctionList("past")`), "Món tôi thắng" (`wonRows`), nút "Vào chợ 3D" (`/`). Khung trống cho Task 8 ("Đăng ký món", "Món tôi đăng ký").
- [ ] **Step 5: CSS:** `page.css` import `../style.css` cho modal / nút; ghi đè `html:has(body.auction-page), body.auction-page { height: auto; overflow: auto; }` và nền sáng; một cột trên điện thoại, nút trả giá ≥ 44 px.
- [ ] **Step 6: Kiểm tra:** `npm run typecheck`; `npm run build` → có `client/dist/auction/index.html`; `grep -l "WebGLRenderer" client/dist/assets/auction-*.js` → không có kết quả (không kéo three). `npm run dev`: mở `http://localhost:5173/auction/`, mở `/admin` ở tab khác, "Bắt đầu ngay" một món → trang `/auction` hiện món live trong ≤ 1 s; trả giá ở tab khác → giá đổi ngay; tắt server rồi bật lại → trang tự nối lại.
- [ ] **Step 7:** Commit `Trang /auction: xem và trả giá đấu giá không cần vào chợ 3D`.

### Task 8: Trang `/auction` — đăng ký món và "Món tôi đăng ký"

**Files:**
- Create: `client/src/auctionPage/submitForm.ts`, `client/src/auctionPage/mySubmissions.ts`, `client/src/auctionPage/submissionStatus.ts`, `client/src/auctionPage/submissionStatus.test.ts`
- Modify: `client/src/auctionPage/app.ts`

**Interfaces:**
- Consumes: Task 3 routes + `uploadSubmissionImage`; `MySubmission`, `ownerSplit`, `parseSubmissionInput` (kiểm tra trước khi gửi), `BANKS`.
- Produces: `submissionStatus(s: MySubmission, nowMs: number): string` — đúng các nhãn của spec: "Chờ duyệt", "Bị từ chối: {lý do}", "Đã duyệt, chờ lên lịch" (`draft`), "Đấu lúc {startLabel}" (`scheduled`), "Đang đấu", "Đã bán {giá} — bạn nhận {owner}, quyên góp {charity}" (`sold`, chưa trả), "Đã nhận tiền {owner}" (`ownerPaidAt`), "Không bán được" (`no_bids` / `reserve_not_met` / `cancelled`), "Đang xử lý kết quả" (`result === "void"`).

- [ ] **Step 1: Test hỏng** `submissionStatus.test.ts`: một case cho mỗi nhãn trên với giá 1.250.000 / khởi điểm 500.000 → "Đã bán 1.250.000 đ — bạn nhận 500.000 đ, quyên góp 750.000 đ".
- [ ] **Step 2:** `npx vitest run client/src/auctionPage` → FAIL; cài `submissionStatus.ts` → PASS.
- [ ] **Step 3:** Form (`submitForm.ts`, Preact, cùng kiểu `LotForm` của admin): tên (≤ 80), mô tả (≤ 1000), 1–5 ảnh (`uploadSubmissionImage`, hiện tiến độ), giá khởi điểm (gõ "1.200.000" được), "Nhận tiền về" (ngân hàng / số TK / tên TK — không bắt buộc, nhưng đã nhập một ô thì phải đủ ba), câu ghi chú đúng chữ ở Global Constraints. Dùng cho cả tạo và sửa (`PATCH`). Lỗi server hiện dưới form.
- [ ] **Step 4:** `mySubmissions.ts`: tải `GET /api/auctions/mine` khi mở và sau mỗi lần gửi / sửa / rút, và khi `onAuctionChange` báo (trạng thái món có thể đổi); thẻ mỗi món: ảnh, tên, giá khởi điểm, `submissionStatus`; `pending` có nút Sửa / Rút (hàng xác nhận "✓ Rút món" / "Hủy"), `rejected` có nút Xóa.
- [ ] **Step 5:** `app.ts`: nút "+ Đăng ký món" và mục "Món tôi đăng ký" chỉ hiện khi đã đăng nhập; gọi API mà nhận 403 → ẩn nút và hiện lý do từ server.
- [ ] **Step 6: Kiểm tra:** `npm run typecheck && npm test`; `npm run dev`: đăng nhập, gửi món có ảnh → admin thấy trong "Chờ duyệt"; sửa, rút; gửi lại → admin từ chối → thấy lý do; gửi → duyệt → lên lịch → thấy "Đấu lúc …" → chạy xong có người thắng → "Đã bán … quyên góp …" → admin xác nhận thanh toán + "Đã trả chủ món" → "Đã nhận tiền". Thử ở khung 390 px.
- [ ] **Step 7:** Commit `Trang /auction: đăng ký món đấu giá và theo dõi món đã đăng ký`.
