# Tin đấu giá công khai qua Google Chat — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gửi tin vào một Space Google Chat công khai khi món đấu giá mở và khi chốt (tag người thắng), admin bật/tắt được.

**Architecture:** Hai cài đặt private mới; hàm dựng tin + gửi trong `server/auctions/notify.ts`; `AuctionHub.tick()` gọi
hook mới `onStarted` / `onClosed` (mặc định gửi Chat). Admin UI thêm một thẻ có công tắc + `WebhookCard`, đổi tên thẻ cũ.

**Tech Stack:** TypeScript, Express 5, Postgres (`postgres` lib), Preact + htm, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-21-auction-public-chat-design.md`

## Global Constraints
- Mọi tin mở đầu bằng tên chợ trong cài đặt (`settings.gateTitle`) qua `plain()`; trống → "Chợ 3D". Tin Gửi thử cũng vậy.
- Tin công khai KHÔNG chứa email hay mã chuyển khoản (pay_code) người thắng.
- Chữ người dùng nhập (tên món, tên người) luôn qua `plain()`. Tag chỉ dạng `<users/{googleId}>` với googleId `^[0-9]{1,32}$`.
- Gửi kiểu fire-and-forget (`notifyChat`); lỗi chỉ `console.warn`, không bao giờ throw ra hub.
- Chỉ gửi khi `auctionPublicNotify === true` VÀ `auctionPublicWebhook` có link.
- Không gửi khi admin hủy món (đường hủy không đi qua `tick()` — giữ như vậy).
- Giờ hiển thị theo `Asia/Ho_Chi_Minh`, dạng `HH:mm`.
- Commit message tiếng Việt, kết thúc bằng `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus
- Người thắng chưa có google_id (đăng nhập Keycloak / tài khoản cũ) → tên in đậm, không có `<users/>` rỗng. (Task 1 test)
- Tên món chứa `<users/all>` / `*` / xuống dòng → không thành cú pháp tag/định dạng. (Task 1 test)
- Công tắc bật nhưng chưa có link, hoặc có link mà công tắc tắt → không gọi fetch. (Task 1 test)
- Chưa đặt PUBLIC_URL → tin mở không có link hỏng (`<|...>`). (Task 1 test)
- Một nhịp tick vừa chốt món A vừa mở món B → gửi đủ hai tin, theo thứ tự chốt trước mở sau. (Task 1 test)

---

### Task 1: Cài đặt + tin + gắn vào hub (server)

**Files:**
- Modify: `shared/settings.ts` (kiểu `MarketSettings`, `DEFAULT_SETTINGS` ~298, `PrivateSettingName` ~304, bảng key ~760)
- Modify: `shared/settings.test.ts:45` (thêm hai khóa mới vào phần destructure private)
- Modify: `server/notify/chat.ts` (export `head`/`tag` nếu cần dùng lại; `testText` nhận `where` như cũ)
- Modify: `server/auctions/notify.ts` (hàm dựng tin + gửi)
- Modify: `server/auctions/hub.ts` (`HubDeps.onStarted?`, `HubDeps.onClosed?`, gọi trong `tick()`)
- Modify: `server/api/admin.ts:215-229` (`/notify/test` nhận target `"auctionPublic"`)
- Test: `server/notify/chat.test.ts` hoặc test mới `server/auctions/notify.test.ts`; `server/auctions/auctions.test.ts`; `server/api/admin.test.ts`

**Interfaces:**
- Produces (settings): `auctionPublicWebhook: string | null` (key `auction_public_webhook`, `public: false`, parse `parseChatWebhook`), `auctionPublicNotify: boolean` (key `auction_public_notify`, `public: false`, parse `parseBool("Gửi tin đấu giá vào Space chung")`), mặc định `null` / `false`.
- Produces (notify.ts):
  - `interface LotStartInfo { id: number; title: string; startPrice: number; step: number; endsAt: Date }`
  - `lotStartedText(l: LotStartInfo, origin: string, market: string): string`
  - `interface LotEndInfo { id: number; title: string; result: LotResult; finalPrice: number | null; bidCount: number; winnerName: string | null; winnerGoogleId: string | null }`
  - `lotEndedText(l: LotEndInfo, market: string): string`
  - `notifyLotStarted(sql: Sql, lotId: number, fetchFn?: FetchFn): Promise<void>` và `notifyLotClosed(sql: Sql, lotId: number, fetchFn?: FetchFn): Promise<void>` — đọc settings + `getLotRow`, không throw.
- Produces (hub): `HubDeps.onStarted?: (lotId: number) => void`, `HubDeps.onClosed?: (lotId: number) => void`; mặc định gọi hai hàm trên với `d.fetch`.
- Admin test endpoint: body `{ webhook, target: "auctionPublic" }` → dùng link đã lưu `auctionPublicWebhook` khi trống; `where` = `"tin đấu giá cho mọi người"`.

- [ ] **Step 1: Viết test hỏng**
  - `lotStartedText`: với market `"Chợ Tết"`, origin `"https://cho.vn"`, lot `{id: 12, title: "Bình gốm", startPrice: 200000, step: 10000, endsAt: 2026-12-21T08:30:00Z}` → chứa `"*Chợ Tết*"`, `"DG12"`, `"Bình gốm"`, `formatVnd(200000)`, `formatVnd(10000)`, `"15:30"`, `"<https://cho.vn/auction/|"`. market `""` → chứa `"*Chợ 3D*"`. origin `""` → không chứa `"<"`.
  - `lotEndedText` sold, googleId `"123"` → chứa `"<users/123>"`, `formatVnd(final)`, số lượt trả; googleId `null`, winnerName `"An"` → chứa `"*An*"` và không chứa `"<users/"`; title `"<users/all> *x*"` → kết quả không chứa `"<users/all>"`.
  - `lotEndedText` result `"no_bids"` và `"reserve_not_met"` (dùng giá trị thật của `LotResult` trong `shared/auction.ts`) → chứa `"không có người thắng"`, không chứa `"<users/"`.
  - `notifyLotStarted` / `notifyLotClosed` với fetch giả: (notify=false, link có) → 0 lần gọi; (notify=true, link null) → 0; (notify=true, link có) → 1 lần, body JSON `text` không chứa email người thắng hay pay_code.
  - Hub (`auctions.test.ts`, theo mẫu test `onWon` ~343): một nhịp chốt món live hết giờ và mở món scheduled kế tiếp → `closed` ghi `[A]`, `started` ghi `[B]`, và thứ tự gọi là closed trước started; món không ai trả cũng gọi `onClosed`.
  - `admin.test.ts`: `POST /api/admin/settings` nhận/ trả hai khóa mới cho admin, không có trong settings public; `/notify/test` với `target: "auctionPublic"` dùng link đã lưu.
- [ ] **Step 2:** `npx vitest run server/auctions server/notify server/api/admin.test.ts shared/settings.test.ts` → FAIL.
- [ ] **Step 3:** Cài đặt mới trong `shared/settings.ts`; hàm tin + gửi trong `server/auctions/notify.ts` (lấy googleId người thắng bằng `userGoogleId` từ `server/notify/store.ts`; tên từ `winner_name`); hook trong `hub.ts` (vòng `closed` gọi `onClosed(c.id)` cho mọi kết quả, giữ `onWon` cho sold; vòng `started` gọi `onStarted(s.id)`); endpoint test.
- [ ] **Step 4:** Chạy lại lệnh Step 2 → PASS; `npm run typecheck` sạch.
- [ ] **Step 5:** Commit `Tin đấu giá công khai: cài đặt, nội dung tin, gửi khi món mở/chốt`.

### Task 2: Admin UI — hai thẻ webhook đấu giá

**Files:**
- Modify: `client/src/admin/settings.ts` (~36-46 và ~236)

**Interfaces:**
- Consumes: khóa `auctionPublicWebhook`, `auctionPublicNotify` qua `useSettingKey`; `testHook` thêm target `"auctionPublic"`.

- [ ] **Step 1:** Đổi `AuctionWebhookCard` tiêu đề thành `"Webhook theo dõi thanh toán đấu giá (Space admin)"`, hint nêu: người thắng báo đã chuyển khoản, món chốt có người thắng, món mới chờ duyệt.
- [ ] **Step 2:** Thêm `AuctionPublicWebhookCard` theo mẫu `OrderWebhookCard`: thẻ tiêu đề `"Webhook thông tin đấu giá (Space cho mọi người trong chợ)"`, checkbox `"Bật gửi tin đấu giá"` (lưu `auctionPublicNotify`), chú thích "Khi món bắt đầu: tin kèm link vào trả giá. Khi món chốt: giá cuối và tag người thắng (người thắng cần đã đăng nhập chợ bằng Google và ở trong Space).", và một `WebhookCard` cho link (test=`testHook("auctionPublic")`). Đặt thẻ này trước thẻ thanh toán ở `auction:`.
- [ ] **Step 3:** `npm run typecheck && npm test` → sạch / pass.
- [ ] **Step 4:** Commit `Tin đấu giá công khai: thẻ cài đặt Space chung và đổi tên webhook thanh toán`.
