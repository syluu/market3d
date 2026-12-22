# Cộng tác viên quản lý hộ sạp — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admin và cộng tác viên mở được trang người bán (`/seller/`) của bất kỳ sạp nào và làm mọi việc chủ sạp làm được, có ghi nhật ký.

**Architecture:** Client gửi header `X-Manage-Stall: <id sạp>` với mọi request `/api/seller/*` và `/api/uploads/*`. Middleware `manageStall` (sau `auth.required`, trước `requireStall`) kiểm tra người gọi là staff và sạp tồn tại, rồi thay `req.user` bằng bản sao có `stallId` = sạp đó và `managing` = thông tin sạp. Mọi route hiện có giữ nguyên vì chúng đọc `req.user.stallId`. Thao tác ghi khi quản lý hộ được ghi vào bảng `admin_audit` sẵn có.

**Tech Stack:** Node + Express 5 + TypeScript (tsx), postgres.js, Preact + htm (client), Vitest (test cần Postgres: `npm run test:db`).

**Spec:** `docs/superpowers/specs/2026-12-22-staff-manage-stall-design.md`

## Global Constraints

- Không migration, không bảng mới. Nhật ký dùng `admin_audit` (`server/admin/audit.ts`: `logAudit`, `setAudit`, `auditMiddleware`, `auditAction`).
- "Staff" = `AuthUser.staff` khác null (`"admin"` hoặc `"collab"`), đúng như `requireStaff` (`server/auth.ts:312`).
- Quản lý hộ làm được mọi thứ, **kể cả** `PUT /api/seller/payment` và `PUT /api/seller/notify`.
- Quản lý hộ **không** ping presence (`POST /api/seller/presence` → 204, không gọi `sellerPing`), không đổi gì trong chợ 3D.
- URL webhook không được lưu vào nhật ký: trường `webhook` trong body thay bằng `"***"`.
- Không có header → hành vi y hệt hiện nay. Chữ hiển thị tiếng Việt, cùng giọng với giao diện hiện có.

## Review Focus

- Người không phải staff (kể cả chủ sạp khác) gửi `X-Manage-Stall` → phải 403, không được đọc/sửa sạp người khác.
- Sạp đã gỡ (`deleted_at` không null) hoặc id không tồn tại → 404; header không phải số nguyên dương → 400.
- Cộng tác viên vừa là chủ một sạp: có header thì làm trên sạp trong header, không header thì trên sạp của mình.
- Banner khi quản lý hộ: `lockOwnBanner` so `seller_id` với user id → phải dùng `seller_id` của sạp, không thì luôn báo "đã đổi người bán".
- Ghi nhật ký không được làm hỏng thao tác, và không ghi GET / presence / xin vé upload / gửi thử webhook.

---

### Task 1: Middleware quản lý hộ phía server

**Files:**
- Create: `server/seller/manage.ts`
- Modify: `server/auth.ts` (`AuthUser`, `requireStall` dòng 318–326)
- Modify: `server/api/seller.ts` (hai `r.use`/`u.use` dòng 58 và 126; route `/presence` dòng 67)
- Modify: `server/api/banners.ts:22` (`userOf`)
- Test: `server/api/manageStall.test.ts` (dựng app như `server/api/seller.test.ts` + gắn route đơn hàng như `server/index.ts:169` để có `/payment`, `/notify`; cộng tác viên tạo như `server/api/collab.test.ts:45` — PUT `/api/admin/settings` `{ collaborators: [...] }`, hoặc ghi thẳng cài đặt vào DB)

**Interfaces:**
- Produces: `AuthUser.managing?: { stallId: number; code: string; sellerId: string | null }`
- Produces: `export const MANAGE_STALL_HEADER = "x-manage-stall"` và `export function manageStall(sql: Sql): RequestHandler` trong `server/seller/manage.ts`
- Produces: header phía client tên `X-Manage-Stall` (Task 3 dùng)

- [ ] **Step 1: Viết test thất bại** — `describe("quản lý hộ sạp")`, với `stall` của SELLER từ `seedSellers`:
  - `collab GET /api/seller/stall` kèm `X-Manage-Stall: <stall>` → 200, `body.stall.id === stall`
  - `collab PUT /api/seller/payment` kèm header → 200; đọc lại `GET /api/seller/payment` của SELLER (không header) thấy giá trị mới
  - `seller2 GET /api/seller/stall` kèm header `<stall>` → 403 (chủ sạp khác, không phải staff)
  - `user` kèm header → 403
  - `collab` kèm header `999999` → 404; kèm `abc` → 400; sạp đã xóa mềm (`update stalls set deleted_at=now()`) → 404
  - `collab` không header, không có sạp → 403 `"Bạn chưa có sạp"` (như cũ)
  - `seller GET /api/seller/stall` không header → 200 sạp của mình (như cũ)
  - `collab POST /api/seller/presence` kèm header → 204 và sạp **không** thành online (dùng hàm đọc heartbeat trong `server/presence.ts` / `SellerHeartbeats` mà `sellerPing` ghi vào)
  - `collab DELETE /api/seller/banner/pending` kèm header trên sạp có banner chờ duyệt → 200 (không báo đổi người bán)
- [ ] **Step 2: Chạy, thấy fail** — `npx vitest run server/api/manageStall.test.ts` → các ca có header fail (route chưa biết header).
- [ ] **Step 3: Cài đặt**
  - `manageStall(sql)`: không có header → `next()`. Có: `!user.staff` → 403 `"Không có quyền quản lý hộ sạp"`; không khớp `/^[1-9]\d{0,9}$/` → 400 `"Mã sạp không hợp lệ"`; `select id, slot, seller_id from stalls where id=… and deleted_at is null` không có → 404 `"Không tìm thấy sạp"`; có → `req.user = { ...user, stallId: id, managing: { stallId: id, code: slotPosition(slot).code, sellerId: seller_id } }`.
  - `requireStall`: cho qua nếu `u.managing` có giá trị (trước kiểm tra role/stallId).
  - Gắn `manageStall(d.sql)` ngay sau `d.auth.required` trong cả router `/api/seller` và `/api/uploads`.
  - `/presence`: `managing` có → `res.status(204).end()` không ping.
  - `banners.ts` `userOf`: `user.managing ? user.managing.sellerId ?? "" : user.id`.
- [ ] **Step 4: Chạy lại test + test cũ** — `npx vitest run server/api/manageStall.test.ts server/api/seller.test.ts server/api/banners.test.ts server/api/orders.test.ts server/api/notify.test.ts` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "Quản lý hộ sạp: admin / cộng tác viên dùng API người bán của sạp bất kỳ qua X-Manage-Stall"`

### Task 2: Ghi nhật ký khi quản lý hộ

**Files:**
- Modify: `server/seller/manage.ts`
- Test: `server/api/manageStall.test.ts`

**Interfaces:**
- Consumes: `manageStall`, `AuthUser.managing` (Task 1); `auditMiddleware`, `setAudit`, `auditAction` từ `server/admin/audit.ts`

- [ ] **Step 1: Viết test thất bại** — đọc `select actor_email, action, target, detail from admin_audit order by id`:
  - collab `PATCH /api/seller/products/:id` kèm header → đúng 1 dòng: `actor_email` = email collab, `action === "seller.products.update"`, `target` = mã ô của sạp (`slotPosition(slot).code`)
  - collab `PUT /api/seller/notify` `{ webhook: "https://chat.googleapis.com/v1/spaces/X/messages?key=k&token=t" }` (bật `sellerWebhooks` trong cài đặt nếu cần, như `notify.test.ts`) → dòng có `detail.body.webhook === "***"`, chuỗi `token=t` không xuất hiện trong `JSON.stringify(detail)`
  - collab GET bất kỳ, `POST /presence`, `POST /api/uploads` (xin vé) → không thêm dòng
  - seller chủ sạp tự `PATCH` sản phẩm (không header) → không thêm dòng
  - request lỗi (vd. PATCH sản phẩm không tồn tại → 404) → không thêm dòng
- [ ] **Step 2: Chạy, thấy fail** — `npx vitest run server/api/manageStall.test.ts`
- [ ] **Step 3: Cài đặt** — trong `manageStall`, sau khi gán `managing`, với method ghi: đường dẫn `p = (req.baseUrl + req.path).replace(/^\/api(\/seller)?/, "")` bỏ đoạn số; bỏ qua `/presence`, `/notify/test`, `/uploads`; còn lại `setAudit(res, { action: "seller." + auditAction(req.method, p), target: code, detail: { method, path: req.baseUrl + req.path, body: <body đã thay webhook> } })` rồi chuyển cho một `auditMiddleware(sql)` tạo một lần trong `manageStall`. Lưu ý `express.json` chạy sau middleware này: body chỉ có lúc `res.end` → đặt `detail` trong lúc `res.end` (vd. bọc: gọi `setAudit` trong một hook `res.on`/ghi đè lúc kết thúc) hoặc gắn `manageStall` sau `express.json`; chọn cách nào cũng được miễn test qua.
- [ ] **Step 4: Chạy lại** — như Task 1 Step 4 + `server/admin/audit.test.ts` nếu có → PASS.
- [ ] **Step 5: Commit** — `git commit -m "Quản lý hộ sạp: ghi nhật ký admin (ẩn link webhook)"`

### Task 3: Giao diện

**Files:**
- Modify: `client/src/api.ts` (`api()` thêm header)
- Modify: `client/src/orders/api.ts:67` (fetch CSV thêm header)
- Modify: `client/src/seller/app.ts` (đọc `?stall`, dải báo, khóa key, bỏ chặn "chưa gán sạp")
- Modify: `client/src/seller/presence.ts` (không ping khi quản lý hộ)
- Modify: `client/src/admin/stalls.ts` (nút "Quản lý sạp" ở hàng sạp có người)
- Test: `client/src/api.test.ts` nếu đã có file test cho `api.ts`; nếu không, kiểm bằng typecheck + chạy thật (Task 4)

**Interfaces:**
- Produces trong `client/src/api.ts`: `export function setManagedStall(id: number | null): void`, `export function managedStall(): number | null`, `export function manageHeaders(path: string): Record<string, string>` (trả `{ "X-Manage-Stall": String(id) }` khi đang quản lý hộ và `path` bắt đầu bằng `/api/seller` hoặc `/api/uploads`, ngược lại `{}`)

- [ ] **Step 1: Cài `setManagedStall` / `managedStall` / `manageHeaders`**, gọi `manageHeaders(path)` trong `api()` và trong fetch CSV.
- [ ] **Step 2: Trang người bán** — `app.ts`: nếu URL có `?stall=<số>` và `me.staff` → `setManagedStall(n)` trước khi render panel; key = `` `${me.id}:m${n}` ``; không hiện thông báo "chưa được gán sạp"; trên cùng hiện dải: `Bạn đang quản lý hộ sạp <code> · <name>` + link `Về Admin` (`/admin/`), lấy code/name từ dữ liệu `/api/seller/stall` đã tải. `?stall` mà không phải staff → báo `Chỉ admin / cộng tác viên quản lý hộ sạp được.` `presence.ts`: `managedStall() !== null` → không ping.
- [ ] **Step 3: Admin** — `stalls.ts`: ô hành động của hàng có sạp thêm `<a class="button" href=${"/seller/?stall=" + s.id} target="_blank" rel="noopener">Quản lý sạp</a>` (dùng class nút sẵn có trong file).
- [ ] **Step 4: Kiểm** — `npm run typecheck` và `npm run build` → không lỗi.
- [ ] **Step 5: Commit** — `git commit -m "Quản lý hộ sạp: nút trong tab Sạp, trang người bán gửi X-Manage-Stall và hiện dải báo"`

### Task 4: Kiểm tra toàn bộ và chạy thật

- [ ] **Step 1:** `npm run typecheck && npm test` → toàn bộ PASS (cần Postgres test: `npm run test:db`).
- [ ] **Step 2:** Chạy app (skill `run`), đăng nhập bằng tài khoản cộng tác viên (dev), vào `/admin/` tab Sạp → "Quản lý sạp" của một sạp người khác → thấy dải báo; sửa một sản phẩm, lưu tài khoản nhận tiền; tab Nhật ký thấy dòng `seller.…`.
- [ ] **Step 3:** Commit nếu có sửa.
