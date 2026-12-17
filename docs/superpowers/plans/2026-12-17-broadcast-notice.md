# Phát thông báo tức thì cho cả chợ — kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admin / cộng tác viên bấm "Gửi" → mọi người đang mở chợ 3D hoặc trang /auction/ thấy popup kèm tiếng chuông ngay.

**Architecture:** `POST /api/admin/broadcast` (router admin sẵn có: requireStaff + audit) kiểm dữ liệu, giới hạn 1 lần / 10 giây toàn server, rồi gọi `shout(msg)` trong `world.ts`. `MarketRoom` đăng ký `onShout` → `broadcast("shout")`; `AuctionStream` đăng ký thêm nguồn này → gửi `{ shout }` qua SSE. Client hiện popup bằng `orderToast.ts` (kiểu `shout`) + `playShout()`.

**Tech Stack:** TypeScript, Express 5, Colyseus 0.18, Preact + htm, Vitest, Postgres (test DB qua `createTestDb`).

**Spec:** `docs/superpowers/specs/2026-12-17-broadcast-notice-design.md`

## Global Constraints

- Ai gửi được: admin và cộng tác viên (`requireStaff`); user thường 403, không token 401.
- `title` bắt buộc, sau trim 1–60 ký tự; `body` 0–200 ký tự; `url` rỗng, hoặc `http://` / `https://`, hoặc đường dẫn nội bộ bắt đầu `/` (không phải `//`); tối đa 500 ký tự.
- Giới hạn: 1 lần / 10 giây cho cả server → 429 `{ error: "Vừa gửi một thông báo, đợi 10 giây rồi gửi tiếp" }`. Yêu cầu bị 400 không tính vào giới hạn.
- Nội dung hiển thị luôn là text (`textContent` / htm), không HTML. Người nhận thấy "Ban quản lý chợ", không có email người gửi trong tin.
- Bấm popup có link → luôn mở tab mới (`noopener`) — kể cả link nội bộ, để người đang ở chợ 3D không bị rời chợ (quyết định của người lập kế hoạch).
- Không lưu tin vào DB (ngoài nhật ký admin_audit), không hẹn giờ, không Web Push.
- Chữ giao diện, thông điệp lỗi, chú thích code: tiếng Việt, theo giọng văn sẵn có.

## Review Focus

1. Bấm "Gửi" hai lần liên tiếp → lần hai 429, người dùng chỉ nhận 1 popup — test ở Task 3.
2. `url` dạng `javascript:alert(1)`, `//evil.com`, `data:` → 400 ở server, và client cũng không mở nếu lọt (dùng chung `shoutUrl`) — test ở Task 1 và Task 5.
3. Tiêu đề chỉ có khoảng trắng / chứa `<script>` → khoảng trắng: 400; `<script>`: hiện nguyên chữ, không chạy — test ở Task 1 (trim) và Task 5 (text).
4. Trang /auction/ đang ở chế độ poll (không SSE) → không nhận được tin; chấp nhận, ghi chú trong code, không cần test.
5. Người dùng chưa bấm gì trên trang → không có tiếng, popup vẫn hiện (`playShout` lặng lẽ bỏ qua như các hàm sfx khác) — test ở Task 5 (`shoutToast` không phụ thuộc âm thanh).

---

## File Structure

- Create `shared/shout.ts` — hằng số giới hạn, `ShoutMsg`, `shoutUrl()` (dùng cả server và client).
- Modify `server/validate.ts` — `parseShoutInput()`.
- Modify `server/world.ts` — `shout()` / `onShout()`.
- Modify `server/MarketRoom.ts` — đăng ký / hủy `onShout`.
- Create `server/api/broadcast.ts` — route `POST /broadcast` gắn vào router admin.
- Modify `server/api/admin.ts` — `AdminDeps.onShout`, `AdminDeps.limits.shout`, gọi route.
- Modify `server/auctions/stream.ts`, `server/api/auctions.ts` — nguồn tin shout cho SSE.
- Modify `server/index.ts` — nối `shout` / `onShout`.
- Create `client/src/shout.ts` — `shoutToast()` + `showShout()` (toast + tiếng).
- Create `client/src/toast.css` — tách các rule `.otoast*` từ `style.css`, thêm `.otoast-shout`; `orderToast.ts` import file này.
- Modify `client/src/orderToast.ts`, `client/src/sfx.ts`, `client/src/main.ts`, `client/src/auctionPage/streamClient.ts`, `client/src/auctionPage/main.ts`.
- Create `client/src/admin/broadcast.ts` — thẻ "📣 Phát thông báo ngay"; modify `client/src/admin/panel.ts`.

---

### Task 1: Kiểu dữ liệu chung + kiểm dữ liệu vào

**Files:**
- Create: `shared/shout.ts`, `shared/shout.test.ts`
- Modify: `server/validate.ts`, `server/validate.test.ts`

**Interfaces:**
- Produces (`shared/shout.ts`):
  - `SHOUT_TITLE_MAX = 60`, `SHOUT_BODY_MAX = 200`, `SHOUT_URL_MAX = 500`, `SHOUT_GAP_MS = 10_000`
  - `interface ShoutInput { title: string; body: string; url: string }`
  - `interface ShoutMsg extends ShoutInput { id: string; at: number }`
  - `shoutUrl(raw: string): string | null` — trim; `""` → `""`; `http(s)://…` hoặc `/…` (không `//`) → trả lại chuỗi đã trim; còn lại hoặc > 500 ký tự → `null`.
- Produces (`server/validate.ts`): `parseShoutInput(body: unknown): ShoutInput` — ném `ValidationError` (thông điệp tiếng Việt).

- [ ] **Step 1: Viết test hỏng** — `shared/shout.test.ts`:
  ```ts
  expect(shoutUrl("")).toBe("");
  expect(shoutUrl(" https://a.vn/x ")).toBe("https://a.vn/x");
  expect(shoutUrl("/auction/")).toBe("/auction/");
  for (const bad of ["javascript:alert(1)", "//evil.com", "data:text/html,x", "ftp://a", "a.vn", "/" + "x".repeat(500)]) expect(shoutUrl(bad)).toBeNull();
  ```
  `server/validate.test.ts` — `describe("parseShoutInput")`:
  ```ts
  expect(parseShoutInput({ title: "  Đấu giá bắt đầu ", body: "", url: "" })).toEqual({ title: "Đấu giá bắt đầu", body: "", url: "" });
  expect(parseShoutInput({ title: "A" })).toEqual({ title: "A", body: "", url: "" }); // body/url thiếu = rỗng
  for (const bad of [null, [], {}, { title: "   " }, { title: "x".repeat(61) }, { title: "A", body: "x".repeat(201) },
    { title: "A", url: "javascript:x" }, { title: 5 }, { title: "A\u0000" }, { title: "A", extra: 1 }])
    expect(() => parseShoutInput(bad)).toThrow(ValidationError);
  ```
- [ ] **Step 2:** `npx vitest run shared/shout.test.ts server/validate.test.ts` → FAIL (chưa có hàm).
- [ ] **Step 3:** Viết `shared/shout.ts` và `parseShoutInput` (dùng lại helper kiểm chuỗi / NUL / trường lạ sẵn có trong `validate.ts` nếu có).
- [ ] **Step 4:** Chạy lại lệnh trên → PASS.
- [ ] **Step 5:** Commit `Thông báo tức thì: kiểu ShoutMsg, kiểm link và dữ liệu vào`.

### Task 2: Kênh tin trong server + room phát cho mọi người

**Files:**
- Modify: `server/world.ts`, `server/MarketRoom.ts`, `server/MarketRoom.test.ts`

**Interfaces:**
- Consumes: `ShoutMsg` (Task 1).
- Produces: `onShout(fn: (m: ShoutMsg) => void): () => void`, `shout(m: ShoutMsg): void` trong `world.ts` (cùng mẫu `onDonationsChanged` / `donationsChanged`). Room phát tin Colyseus tên `"shout"`, dữ liệu là `ShoutMsg`.

- [ ] **Step 1: Test hỏng** — trong `MarketRoom.test.ts` thêm `"shout"` vào danh sách type của `join()`, rồi:
  `it("shout: mọi người trong chợ nhận cùng một tin")` — 2 client join; `shout({ id: "s1", title: "Đấu giá", body: "", url: "", at: 1 })`; chờ ngắn; mỗi client có đúng 1 msg `{ type: "shout", data: { id: "s1", title: "Đấu giá", … } }`.
- [ ] **Step 2:** `npx vitest run server/MarketRoom.test.ts -t shout` → FAIL.
- [ ] **Step 3:** Thêm emitter trong `world.ts`; trong `MarketRoom.onCreate` thêm `this.offShout = onShout((m) => this.broadcast("shout", m))`, hủy trong `onDispose`.
- [ ] **Step 4:** Chạy lại → PASS; chạy cả file `server/MarketRoom.test.ts` → PASS.
- [ ] **Step 5:** Commit `Thông báo tức thì: room phát tin shout cho cả chợ`.

### Task 3: Route `POST /api/admin/broadcast`

**Files:**
- Create: `server/api/broadcast.ts`, `server/api/broadcast.test.ts`
- Modify: `server/api/admin.ts`, `server/index.ts`

**Interfaces:**
- Consumes: `parseShoutInput`, `SHOUT_GAP_MS`, `ShoutMsg` (Task 1); `shout` (Task 2, nối ở index.ts).
- Produces:
  - `export function adminBroadcastRoutes(r: Router, d: { onShout?: (m: ShoutMsg) => void; limiter: RateLimiter; stats: () => Promise<{ online: number }>; now?: () => number }): void`
  - `AdminDeps` thêm `onShout?: (m: ShoutMsg) => void` và `limits.shout?: RateLimiter` (mặc định `new RateLimiter(1, SHOUT_GAP_MS)`).
  - Phản hồi 200: `{ shout: ShoutMsg, online: number }`. Không truyền `onShout` → 503 `{ error: "Server chưa bật phát thông báo" }`.
  - Nhật ký: `setAudit(res, { action: "broadcast.send", target: title, detail: { body, url } })`.
  - `id`: `crypto.randomUUID()`; `at`: `now()`.

- [ ] **Step 1: Test hỏng** — `broadcast.test.ts` dựng app giống `admin.test.ts` (Auth + test DB + signer), truyền `onShout: (m) => sent.push(m)`, `limits: { shout: new RateLimiter(1, 10_000, () => clock) }`, `stats: async () => ({ online: 7, visibleAvg: 0 })`, thêm một cộng tác viên (lưu `collaborators` trong market_settings như `collab.test.ts`). Các `it`:
  - `"không token 401, user thường 403; không gửi gì"` → `sent.length === 0`.
  - `"admin gửi → 200 { shout, online: 7 }, onShout nhận đúng tin, có dòng admin_audit action broadcast.send"`.
  - `"cộng tác viên gửi được"`.
  - `"gửi lần hai trong 10 giây → 429 với thông điệp 'Vừa gửi một thông báo, đợi 10 giây rồi gửi tiếp'; sau 10 giây gửi lại được"` (tăng `clock` 10_000).
  - `"400 (tiêu đề rỗng, link javascript:) không tính vào giới hạn: gửi hợp lệ ngay sau vẫn 200"`.
- [ ] **Step 2:** `npx vitest run server/api/broadcast.test.ts` (cần Postgres test: `npm run test:db`) → FAIL.
- [ ] **Step 3:** Viết route: parse trước, rồi `limiter.take("all")`, rồi phát. Gọi `adminBroadcastRoutes(r, …)` trong `adminApiRoutes`; trong `server/index.ts` truyền `onShout: shout`.
- [ ] **Step 4:** Chạy lại → PASS; `npx vitest run server/api/admin.test.ts` vẫn PASS.
- [ ] **Step 5:** Commit `Thông báo tức thì: API POST /api/admin/broadcast (admin + cộng tác viên, 1 lần / 10 giây, ghi nhật ký)`.

### Task 4: Đẩy tin qua SSE của trang /auction

**Files:**
- Modify: `server/auctions/stream.ts`, `server/auctions/stream.test.ts`, `server/api/auctions.ts`, `server/index.ts`

**Interfaces:**
- Consumes: `onShout`, `ShoutMsg`.
- Produces: `AuctionStreamOptions.shouts?: (fn: (m: ShoutMsg) => void) => () => void`; `AuctionApiDeps` (deps của `auctionApiRoutes`) thêm `subscribeShout?` truyền vào `shouts`. Khung SSE: `data: {"shout":{…ShoutMsg}}`. Tin shout gửi ngay khi kết nối đã gửi khung state đầu (trước đó thì bỏ — tin cũ không phát lại).

- [ ] **Step 1: Test hỏng** — `stream.test.ts`: `it("shout: chuyển tin dạng { shout }, đóng kết nối thì hủy đăng ký")` theo mẫu test đầu tiên của file (đọc luồng, kiểm có dòng `{"shout":{"id":"s1",…}}`, sau khi đóng số listener shout về 0).
- [ ] **Step 2:** `npx vitest run server/auctions/stream.test.ts` → FAIL.
- [ ] **Step 3:** Cài đặt; trong `server/index.ts` truyền `subscribeShout: onShout`.
- [ ] **Step 4:** Chạy lại → PASS.
- [ ] **Step 5:** Commit `Thông báo tức thì: trang /auction nhận tin qua SSE`.

### Task 5: Client — popup + tiếng ở chợ và trang /auction

**Files:**
- Create: `client/src/shout.ts`, `client/src/shout.test.ts`, `client/src/toast.css`
- Modify: `client/src/orderToast.ts`, `client/src/style.css`, `client/src/sfx.ts`, `client/src/main.ts`, `client/src/auctionPage/streamClient.ts`, `client/src/auctionPage/streamClient.test.ts`, `client/src/auctionPage/main.ts`

**Interfaces:**
- Consumes: `ShoutMsg`, `shoutUrl` (Task 1); tin room `"shout"` (Task 2); khung SSE `{ shout }` (Task 4).
- Produces:
  - `ToastItem.tone` thêm `"shout"`.
  - `shoutToast(m: ShoutMsg): ToastItem` — `key: "sh" + m.id`, `tone: "shout"`, `title: "📣 " + m.title`, `body: m.body || "Ban quản lý chợ"` (có body thì kèm dòng "— Ban quản lý chợ" theo cách hiển thị sẵn có của toast); có `shoutUrl(m.url)` khác rỗng → `open` mở tab mới bằng `window.open(url, "_blank", "noopener")`; không có link → `open` chỉ tắt popup.
  - `showShout(m: ShoutMsg): void` — `showToast(shoutToast(m))` + `playShout()`.
  - `playShout(): void` trong `sfx.ts` — một hồi chuông ngắn (~1,5 s), khác `playAuctionStart`; không có AudioContext đang chạy → bỏ qua.
  - `StreamOptions.onShout?: (m: ShoutMsg) => void` — khung có `shout` → gọi `onShout`, không đụng tới `onMessage`; khung shout vẫn tính là "có tin" cho watchdog.

- [ ] **Step 1: Test hỏng**
  - `shout.test.ts`: `shoutToast({ id: "a", title: "<b>Hi</b>", body: "", url: "javascript:x", at: 0 })` → `title === "📣 <b>Hi</b>"`, `tone === "shout"`, `key === "sha"`; gọi `open()` thì `window.open` (stub `vi.fn`) **không** được gọi. Với `url: "/auction/"` → `open()` gọi `window.open("/auction/", "_blank", "noopener")`.
  - `streamClient.test.ts`: theo mẫu EventSource giả sẵn có, gửi `{"shout":{…}}` → `onShout` được gọi 1 lần, `onMessage` không được gọi.
- [ ] **Step 2:** `npx vitest run client/src/shout.test.ts client/src/auctionPage/streamClient.test.ts` → FAIL.
- [ ] **Step 3:** Cài đặt:
  - Chuyển các rule `.otoast*` (quanh `style.css:758`) sang `client/src/toast.css`, `orderToast.ts` thêm `import "./toast.css"`; biến CSS dùng giá trị dự phòng (`var(--accent, #f5a623)`…) để trang /auction (không có biến của `style.css`) vẫn đẹp. Thêm `.otoast-shout` nổi bật (viền trái màu đỏ cam).
  - Toast hiện bằng `textContent` — kiểm lại `orderToast.ts` không dùng `innerHTML` cho title/body.
  - `main.ts`: `room.onMessage("shout", (m: ShoutMsg) => showShout(m))` cạnh các handler ở ~dòng 1160.
  - `auctionPage/main.ts`: truyền `onShout: showShout` vào `connectAuctionStream`. Ghi chú: đang ở chế độ poll thì không nhận tin (chấp nhận).
- [ ] **Step 4:** Chạy lại → PASS; `npm run typecheck` → không lỗi.
- [ ] **Step 5:** Commit `Thông báo tức thì: popup + tiếng chuông ở chợ 3D và trang /auction`.

### Task 6: Thẻ "📣 Phát thông báo ngay" trong trang quản trị

**Files:**
- Create: `client/src/admin/broadcast.ts`
- Modify: `client/src/admin/panel.ts` (case `"announcements"`, ~dòng 44), `client/src/admin/admin.css` (nếu cần)

**Interfaces:**
- Consumes: `POST /api/admin/broadcast` → `{ shout, online }` (Task 3); `SHOUT_*_MAX` (Task 1); `api`, `errMsg`, `html`, `val` sẵn có.
- Produces: `export function BroadcastCard(): VNode` — đặt **trước** `AnnouncementsTab` trong case `"announcements"`.

- [ ] **Step 1:** Viết `BroadcastCard`: `<div class="card">` tiêu đề "📣 Phát thông báo ngay", mô tả ngắn ("Hiện popup kèm tiếng chuông cho mọi người đang ở chợ 3D và trang Đấu giá ngay lúc gửi. Người vào sau sẽ không thấy — muốn hiện lâu thì dùng box bên dưới."); ô Tiêu đề (`maxLength=60`, bắt buộc), Nội dung (textarea `maxLength=200`), Link (placeholder `/auction/ hoặc https://…`); nút "Gửi ngay" (tắt khi tiêu đề rỗng hoặc đang gửi) → `confirm("Gửi thông báo này tới mọi người đang online?")` → gọi API → thành công: `"Đã gửi tới N người lúc HH:MM:SS"` và xóa form; lỗi (400/429): hiện `errMsg`.
- [ ] **Step 2:** `npm run typecheck` → không lỗi.
- [ ] **Step 3: Kiểm tay** — `npm run dev`, đăng nhập admin, mở chợ ở tab khác và /auction/ ở tab thứ ba (đã bấm vào trang một lần); gửi thông báo có link `/auction/`: cả hai tab hiện popup + có tiếng; bấm popup mở tab mới; gửi lại ngay → thấy lỗi 10 giây; tab Nhật ký có dòng `broadcast.send`.
- [ ] **Step 4:** `npm test` → toàn bộ PASS.
- [ ] **Step 5:** Commit `Thông báo tức thì: thẻ Phát thông báo ngay trong tab Thông báo`.
