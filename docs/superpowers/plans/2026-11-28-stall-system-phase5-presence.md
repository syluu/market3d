# Hệ thống sạp – Bước 5: Người bán trong chợ 3D (ngồi trong sạp, online / đang dạo / vắng) – Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người bán (đăng nhập Google, có sạp) đứng gần quầy sạp mình thì bấm **"Ngồi vào sạp (E)"** để ngồi lên ghế sau quầy, quay mặt ra lối đi. Bấm phím di chuyển, chạm mặt đất hoặc bấm E lần nữa thì đứng dậy ở mép lối đi trước sạp. Mọi người trong chợ thấy trạng thái của từng người bán:
- **vắng** (không trong phòng): người ngồi tĩnh trong sạp, trang phục lấy từ catalog, nhãn mờ "Tên · Chủ sạp (vắng)";
- **đang dạo** (trong phòng, không ngồi): ghế trống và bảng nhỏ "Chủ sạp đang dạo chợ";
- **đang ngồi**: nhân vật thật ở tư thế ngồi nếu nằm trong AOI, nếu không thì người ngồi tĩnh không có "(vắng)".

Nhãn tên người bán có thêm "· Chủ sạp". Người bán mở tab thứ hai thì tab cũ bị ngắt và báo "Bạn đã vào chợ ở tab khác".

**Architecture:**
- **Hình học dùng chung** (`shared/seat.ts`): kích thước sạp (chuyển từ `client/src/counterLayout.ts` của bước 4 sang đây để server dùng được), điểm giữa mép trước quầy, vị trí ghế, vị trí đứng dậy (mép lối đi, trong `BOUNDS`), khoảng cách cho phép ngồi (client 3 m, server 3.5 m), độ hạ thân khi ngồi.
- **Schema:** `Player.stall: int16` (mặc định −1), `Player.pose: uint8`; `MarketState.presence: map<uint8>` **không** `.view()`, khóa là id sạp dạng chuỗi. Map chỉ chứa sạp có người bán đang trong phòng (1 = đang dạo, 2 = đang ngồi); không có khóa nghĩa là vắng (0). Đã đo bằng `Encoder` của `@colyseus/schema` 5: đổi một giá trị tốn 5 byte, xóa một khóa 4 byte, gán lại giá trị cũ 0 byte.
- **Logic thuần** (`server/presence.ts`): tính presence từ danh sách Player, áp vào MapSchema chỉ phần đổi, kiểm tra yêu cầu ngồi, tìm sạp của một user. Test bằng vitest, không cần mạng.
- **Chủ sạp theo catalog:** `loadCatalogAndOwners` đọc thêm `seller_id` (chỉ ở server, không vào JSON công khai). `world.stallOwners: Map<stallId, { slot, userId }>` được cập nhật mỗi lần nạp catalog; nếu chủ sạp đổi, room được báo như khi catalog đổi.
- **MarketRoom:** đặt `stall` lúc vào phòng theo `JoinIdentity.stallId`; message `sit`/`stand` (server tự tính vị trí, gửi `correct` kèm `pose`); bỏ qua `move` khi đang ngồi; khi catalog đổi thì đồng bộ lại `stall` của mọi người đã đăng nhập ngay tại chỗ (người bị gỡ sạp đang ngồi thì được đứng dậy); tab thứ hai của cùng người bán → `client.leave(4409)` cho tab cũ, kể cả khi tab cũ đang chờ kết nối lại.
- **Client:**
  - `avatars.ts`: thêm tư thế ngồi (chỉ đổi ma trận), `setPose`, `place`, tăng `CAPACITY` lên 400.
  - `labels.ts`: nhãn có kiểu (`self`, `other`, `faded`, `sign`) và độ cao riêng; vẽ lại khi chữ hoặc kiểu đổi.
  - `sellerSeats.ts`: hàm thuần `seatPlan` quyết định sạp nào có người ngồi tĩnh, sạp nào có bảng "đang dạo"; lớp `SellerSeats` giữ các avatar tĩnh trong `AvatarSystem` (không thêm draw call).
  - `scene.ts`: thêm ghế đẩu cho mọi sạp có người bán (một InstancedMesh, +1 draw call).
  - `main.ts`: nút và phím E, đứng dậy khi đi, camera khi ngồi, đặt thẳng vị trí người khác lúc ngồi/đứng, người ngồi tĩnh, nhãn "· Chủ sạp", thông báo tab khác.
- **Kiểm thử phòng thật không cần Google:** `server/test/roomServer.ts` dựng server Colyseus với `Auth` giả (token cố định → người dùng cố định). Dùng cho test tích hợp `server/MarketRoom.test.ts` và cho server demo `server/dev/presenceDemo.ts` (chỉ để thử trên trình duyệt, không nằm trong `server/index.ts`).

**Tech Stack:** như bước 4. Không thêm package. Test tích hợp dùng `@colyseus/sdk` (đã có, bot load test đang dùng trong Node).

**Spec:** `docs/superpowers/specs/2026-11-27-stall-system-design.md` mục 2 (dòng "Ngồi vào sạp"), 5 (`onAuth`/`JoinIdentity`, ý 9 về người bán bị bỏ khỏi sạp), 8 (toàn bộ), 11 (bot `--sellers`, kiểm thử trình duyệt ba trạng thái), 12 (bước 5).

**Điều kiện trước:** bước 4 đã merge vào `main` (các commit từ `340310f` "Bố cục quầy…" tới `0724ddb` "Tài liệu: người mua…"). Xem mục "Giả định về bước 4".

**Khác spec:**
- **Người bán bị admin gỡ khỏi sạp không bị ngắt kết nối** (spec §5 ý 9 nói "Kết nối trong chợ của họ bị ngắt"). Thay vào đó, khi catalog đổi, room đặt lại `stall` tại chỗ: người không còn sạp thành người thường (`stall = -1`); nếu đang ngồi thì được đứng dậy ở mép lối đi trước sạp cũ và nhận `correct`. Cùng đoạn code đó cũng xử lý chiều ngược lại: người vừa được gán sạp trong lúc đang ở chợ có `stall` ngay, không phải vào lại. Lý do:
  - Ngắt kết nối thì client hiện tại tự vào lại (nhánh `room.onLeave` → `rejoin()`), tức người dùng thấy "Server đang khởi động lại…" và cảnh bị dọn rồi dựng lại, chỉ để nhận đúng kết quả mà đặt lại tại chỗ cho ngay.
  - Muốn ngắt "cho đúng" phải thêm một mã đóng riêng và một nhánh xử lý ở client. Đặt lại tại chỗ chỉ khoảng 15 dòng ở server, client không cần gì thêm ngoài việc đọc `Player.stall` (vốn đã cần cho nút Ngồi).
  - Quyền thật sự vẫn ở server: `sit` kiểm tra lại chủ sạp trong `world.stallOwners` mỗi lần, nên người bị gỡ không ngồi được dù client cũ còn hiện nút.
  - Client thấy `Player.stall` của mình đổi thì gọi lại `/api/me` để ẩn/hiện nút **Quản lý sạp**.
- **`presence` chỉ chứa giá trị 1 và 2.** Không có khóa = vắng. Spec cho phép "0 hoặc không có"; bỏ hẳn số 0 thì map nhỏ hơn và room không cần nạp danh sách sạp vào map khi catalog đổi. Danh sách sạp có người bán (để vẽ người ngồi tĩnh) client đã có trong catalog (`seller !== null`).
- **Message `correct` có thêm trường `pose`** khi server đặt chỗ vì ngồi/đứng. Client đổi tư thế ngay khi nhận vị trí ghế, nên không bao giờ có khung hình nhân vật đã ở ghế (ngoài `BOUNDS`) mà vẫn bị client kéo về trong biên.
- **Thêm message `sitDenied`** (server → client, chuỗi lý do) để client ghi một dòng vào khung chat khi không ngồi được (xa quầy, không còn sạp…).
- **Phím E và nút HUD dùng cho cả ngồi lẫn đứng.** Khi đang ngồi, nút đổi thành **"Đứng dậy (E)"**. Phím di chuyển và chạm mặt đất vẫn làm đứng dậy như spec; nếu chạm mặt đất thì sau khi đứng dậy nhân vật đi tiếp tới điểm đã chạm.
- **Thêm ghế đẩu** (một InstancedMesh, +1 draw call cố định) cho mọi sạp có người bán. Spec nói "ghế trống" nhưng cảnh hiện tại chưa có ghế.
- **Camera khi ngồi** đứng ngoài lối đi, thấp hơn biển tên sạp, nhìn vào người bán. Camera bám phía sau như khi đi thì sẽ bị mái và kệ của sạp bên cạnh che.
- **Bảng "Chủ sạp đang dạo chợ"** dùng chung pool nhãn tên (`NameLabels`, 14 sprite) với kiểu `sign`, không thêm sprite riêng. Bảng xa hơn 22 m hoặc khi pool đầy thì không hiện, giống nhãn tên.
- **Người bán chưa lưu trang phục** (`seller.look = null`): người ngồi tĩnh dùng trang phục cố định suy ra từ id sạp (`fallbackLook`), để mọi client thấy giống nhau.
- **Kick tab cũ chỉ áp dụng cho người bán** (người vào phòng với `stall ≥ 0`), đúng như spec. Người dùng thường mở hai tab vẫn như trước. Nếu muốn áp dụng cho mọi người đã đăng nhập thì chỉ cần bỏ điều kiện `p.stall >= 0` trong `onJoin`.
- **Bot `--sellers N` không làm** (spec §11). Bot vào chợ như khách (`ALLOW_GUESTS=1`, không token). Muốn bot là người bán thì phải có JWT thật của N tài khoản Google, hoặc thêm một cửa sau đăng nhập vào server thật; cả hai đều không đáng. Thay vào đó:
  - Tiêu chí "băng thông mỗi người không tăng quá 5%" được kiểm bằng test `Encoder` (Task 2): mỗi lần người bán vào/ra/ngồi/đứng, mọi client nhận thêm 4–5 byte, so với khoảng 9 byte × 30 người × 10 Hz ≈ 2.7 KB/s mỗi người hiện nay. `Player` có thêm `stall` và `pose`: khoảng 4 byte mỗi lần một người vào tầm nhìn, `pose` chỉ gửi khi đổi.
  - Ai muốn đo thật thì chạy `npm run bots` vào server demo (Task 9). Server demo cho khách vào, có một bot người bán ngồi/đứng/rời theo chu kỳ 15 giây.
- **Thêm `?devToken=` chỉ ở Vite dev** (`import.meta.env.DEV`; bản build bỏ hẳn đoạn này) để thử luồng người bán trên trình duyệt với server demo mà không cần Google. Trên server thật, token này vẫn bị kiểm tra như JWT bình thường, nên không phải cửa sau.

**Giả định về bước 4** (đã đối chiếu với code trên `main` lúc viết kế hoạch):
- `client/src/counterLayout.ts` export `STALL_W` (5.4), `STALL_D` (3.2), `stallFront`, `counterX`, `faceAisle`; `scene.ts` import `STALL_D`, `STALL_W` từ đó. Task 1 đổi hai hằng này thành lấy từ `shared/seat.ts`, giữ nguyên tên export, nên `scene.ts` và test bước 4 không phải sửa.
- `client/src/scene.ts`: vòng `for (const st of slots)` dựng sạp; hàm `add(m, isDecor)`; `MarketScene` có `pickables`. Task 7 chỉ thêm mảng `stools`.
- `client/src/main.ts`: có `uiLocked()` trong `keydown`, `pickAt`/`openPick` trong `pointerup`, `updateHover()` trước `renderer.render`, `__game` có `myPos`, `goTo`, `faceTo`, `stallIdAt`. Popup bước 4 khóa phím, nên phím E cũng bị khóa khi popup mở (đúng ý).
- Bấm vào món trên quầy hoặc bảng menu khi đang ngồi vẫn mở popup (bước 4 lọc ≤ 8 m tính từ giữa quầy; ghế cách giữa quầy 1.25 m), và **không** làm đứng dậy, vì `pointerup` chỉ đặt `moveTarget` khi không trúng vật nào.

**Giả định khác:**
- Id sạp (`serial`) nhỏ hơn 32768, vừa `int16`. Chợ này có vài chục sạp.
- `JoinIdentity.stallId` (đọc từ DB lúc vào phòng) mới hơn `world.stallOwners` (đọc lúc nạp catalog), nên lúc vào phòng dùng `JoinIdentity.stallId`. Sau đó mỗi lần catalog đổi, room theo `world.stallOwners`.

---

## Bản đồ file

| File | Tạo/Sửa | Trách nhiệm |
|---|---|---|
| `shared/seat.ts` (+ test) | Tạo | Kích thước sạp, mép trước quầy, ghế, chỗ đứng dậy, khoảng cách ngồi, độ hạ thân |
| `shared/config.ts` | Sửa | `NO_STALL`, `POSE_*`, `PRESENCE_*`, `JOIN_REPLACED`, `MSG_REPLACED`, `CorrectMsg.pose` |
| `client/src/counterLayout.ts` | Sửa | `STALL_W`/`STALL_D` lấy từ `shared/seat.ts` |
| `server/schema.ts` | Sửa | `Player.stall`, `Player.pose`, `MarketState.presence` |
| `server/presence.ts` (+ test) | Tạo | `computePresence`, `applyPresence`, `checkSit`, `ownedStall`; test kích thước patch |
| `server/world.ts` (+ test) | Sửa | `StallOwner`, `world.stallOwners`, `setStallOwners` |
| `server/catalog.ts` (+ test) | Sửa | `loadCatalogAndOwners` (đọc `seller_id`, không lộ ra JSON) |
| `server/index.ts` | Sửa | Cập nhật `world.stallOwners` mỗi lần nạp catalog, báo room khi chủ sạp đổi |
| `server/MarketRoom.ts` | Sửa | `stall`/`pose`/`presence`, `sit`/`stand`, bỏ qua `move` khi ngồi, đồng bộ chủ sạp, kick tab cũ |
| `server/test/roomServer.ts` | Tạo | Server Colyseus thật với `Auth` giả (test và demo dùng chung) |
| `server/MarketRoom.test.ts` | Tạo | Test tích hợp qua `@colyseus/sdk` |
| `client/src/avatars.ts` (+ test) | Sửa | Tư thế ngồi, `setPose`, `place`, `hasRoom`, `CAPACITY` 400 |
| `client/src/labels.ts` | Sửa | Kiểu nhãn, độ cao riêng, vẽ lại khi chữ đổi |
| `client/src/sellerSeats.ts` (+ test) | Tạo | `seatPlan`, `fallbackLook`, lớp `SellerSeats` |
| `client/src/scene.ts` | Sửa | Ghế đẩu |
| `client/src/main.ts`, `client/index.html`, `client/src/style.css` | Sửa | Nút/phím E, ngồi/đứng, camera, người ngồi tĩnh, nhãn, tab khác, `devToken` |
| `server/dev/presenceDemo.ts`, `package.json` | Tạo/Sửa | Server demo + script `demo:presence` |
| `README.md` | Sửa | Mục "Người bán trong chợ", cấu trúc, server demo |

Mọi lệnh chạy từ thư mục gốc repo. Test của bước này **không cần Postgres**, trừ `server/catalog.test.ts` (Postgres test `market3d-pg`, cổng 54329; chạy `npm run test:db` nếu chưa có). Không test nào gọi Supabase hay Google.

---

### Task 1: Hình học ghế dùng chung (`shared/seat.ts`) và hằng số

**Files:** Tạo `shared/seat.ts`, `shared/seat.test.ts`. Sửa `shared/config.ts`, `client/src/counterLayout.ts`.

Số đo (khớp `scene.ts` bước 4): tâm sạp |x| = 8.6, sâu 3.2 → mép trước |x| = 7.0, mép sau |x| = 10.2. Quầy ở |x| 7.05–7.95, mặt quầy cao ≈ 1.07. Kệ sau ở |x| 9.6–10.1. Ghế đặt ở |x| = 8.75, giữa mặt sau quầy (7.95) và mặt trước kệ (9.6). Đầu gối người ngồi nhô ra 0.32 m (|x| ≈ 8.43), mũi giày ≈ 8.24, vẫn sau quầy.

- [ ] **Step 1: Viết test trước** – `shared/seat.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { BOUNDS, STALL_OFFSET_X } from "./config.ts";
import {
  SEAT_INSET, SIT_RANGE, SIT_RANGE_SERVER, STALL_DEPTH, counterFrontMid, nearCounter, seatPosition, seatYawForX, standPosition,
} from "./seat.ts";

describe("shared/seat", () => {
  it("mép trước quầy: giữa sạp theo z, cách tâm sạp nửa chiều sâu về phía lối đi", () => {
    expect(counterFrontMid(3)).toEqual({ x: expect.closeTo(7.0), z: expect.closeTo(6.5) }); // B02
    expect(counterFrontMid(0)).toEqual({ x: expect.closeTo(-7.0), z: 0 }); // A01
  });

  it("ghế nằm giữa mặt sau quầy và mặt trước kệ, quay mặt ra lối đi", () => {
    const counterBack = STALL_OFFSET_X - STALL_DEPTH / 2 + 0.95;
    const shelfFront = STALL_OFFSET_X + STALL_DEPTH / 2 - 0.6;
    for (const slot of [0, 1, 6, 7]) {
      const s = seatPosition(slot);
      expect(Math.abs(s.x)).toBeGreaterThan(counterBack + 0.3); // còn chỗ cho đầu gối
      expect(Math.abs(s.x)).toBeLessThan(shelfFront - 0.2); // còn chỗ cho lưng
      expect(Math.abs(s.x)).toBeCloseTo(STALL_OFFSET_X + SEAT_INSET);
    }
    expect(seatPosition(0).yaw).toBeCloseTo(Math.PI / 2); // bên trái → nhìn về +x
    expect(seatPosition(1).yaw).toBeCloseTo(-Math.PI / 2); // bên phải → nhìn về −x
    expect(seatYawForX(-8.75)).toBeCloseTo(Math.PI / 2);
    expect(seatYawForX(8.75)).toBeCloseTo(-Math.PI / 2);
  });

  it("chỗ đứng dậy: mép lối đi trước sạp, luôn nằm trong BOUNDS", () => {
    expect(standPosition(0, BOUNDS)).toEqual({ x: BOUNDS.minX, z: 0 });
    expect(standPosition(3, BOUNDS)).toEqual({ x: BOUNDS.maxX, z: 6.5 });
    const far = standPosition(2 * 40, BOUNDS); // ô ngoài số hàng của BOUNDS
    expect(far.z).toBe(BOUNDS.maxZ);
  });

  it("nearCounter theo khoảng cách tới mép trước quầy", () => {
    expect(nearCounter(1, BOUNDS.maxX, 0, SIT_RANGE)).toBe(true); // mép lối đi: cách 0.8 m
    expect(nearCounter(1, BOUNDS.maxX, 3.1, SIT_RANGE)).toBe(false);
    expect(nearCounter(1, BOUNDS.maxX, 3.1, SIT_RANGE_SERVER)).toBe(true); // server dễ hơn 0.5 m cho lệch mạng
    expect(nearCounter(1, -6, 0, SIT_RANGE_SERVER)).toBe(false); // bên kia lối đi
  });
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run shared/seat.test.ts`
Expected: FAIL vì không tìm thấy `./seat.ts`.

- [ ] **Step 3: Tạo `shared/seat.ts`**

```ts
import { STALL_OFFSET_X, clamp, type Bounds } from "./config.ts";
import { slotPosition } from "./catalog.ts";

/**
 * Hình học ghế của người bán. Server và client dùng chung: server đặt vị trí ghế/chỗ đứng dậy,
 * client vẽ ghế, người ngồi và quyết định khi nào hiện nút "Ngồi vào sạp".
 */

/** Bề ngang sạp theo trục z và chiều sâu theo trục x (scene.ts và counterLayout.ts dùng chung). */
export const STALL_WIDTH = 5.4;
export const STALL_DEPTH = 3.2;
/** Ghế lùi về phía kệ so với tâm sạp, để đầu gối người ngồi không chạm quầy. */
export const SEAT_INSET = 0.15;
/** Client hiện nút "Ngồi vào sạp" khi cách mép trước quầy ≤ SIT_RANGE (m). */
export const SIT_RANGE = 3;
/** Server chấp nhận `sit` khi ≤ SIT_RANGE_SERVER: rộng hơn client cho vị trí lệch do mạng. */
export const SIT_RANGE_SERVER = 3.5;
/** Khi ngồi, cả thân hạ xuống chừng này (m): hông từ 0.7 xuống 0.55, vai vẫn cao hơn mặt quầy. */
export const SIT_DROP = 0.15;
/** Mặt ghế đẩu: ngay dưới đùi người ngồi (hông 0.55 − nửa bề dày đùi 0.1). */
export const SEAT_TOP = 0.45;

export interface SeatPos { x: number; z: number; yaw: number }

/** Góc quay mặt ra lối đi của người ngồi ở phía x (trái nhìn +x, phải nhìn −x). */
export const seatYawForX = (x: number) => (x < 0 ? Math.PI / 2 : -Math.PI / 2);

/** Điểm giữa mép trước quầy (phía lối đi) của ô `slot`. */
export function counterFrontMid(slot: number): { x: number; z: number } {
  const p = slotPosition(slot);
  return { x: p.side * (STALL_OFFSET_X - STALL_DEPTH / 2), z: p.z };
}

/** Ghế: giữa quầy và kệ sau, quay mặt ra lối đi. Nằm ngoài BOUNDS; chỉ server được đặt nhân vật vào đây. */
export function seatPosition(slot: number): SeatPos {
  const p = slotPosition(slot);
  return { x: p.side * (STALL_OFFSET_X + SEAT_INSET), z: p.z, yaw: seatYawForX(p.side) };
}

/** Chỗ đứng dậy: điểm gần ghế nhất bên trong BOUNDS (mép lối đi, cùng z với sạp). */
export function standPosition(slot: number, b: Bounds): { x: number; z: number } {
  const p = slotPosition(slot);
  return { x: p.side < 0 ? b.minX : b.maxX, z: clamp(p.z, b.minZ, b.maxZ) };
}

export function nearCounter(slot: number, x: number, z: number, range: number): boolean {
  const c = counterFrontMid(slot);
  return Math.hypot(x - c.x, z - c.z) <= range;
}
```

- [ ] **Step 4: Thêm hằng số vào `shared/config.ts`.**
  - Ngay trước dòng `// ---- Kiểu message ----`, thêm:

```ts
// ---- Người bán trong chợ ----
/** Player.stall của khách và người không có sạp. */
export const NO_STALL = -1;
export const POSE_STAND = 0;
export const POSE_SIT = 1;
/** Giá trị trong MarketState.presence (không có khóa = vắng). */
export const PRESENCE_AWAY = 1;
export const PRESENCE_SEATED = 2;
/** Mã đóng kết nối khi cùng người bán vào phòng ở tab khác → client không tự vào lại. */
export const JOIN_REPLACED = 4409;
export const MSG_REPLACED = "Bạn đã vào chợ ở tab khác";
```

  - Đổi dòng `export interface CorrectMsg { x: number; z: number }` thành:

```ts
/** pose có mặt khi server đặt chỗ vì ngồi/đứng; client đổi tư thế cùng lúc với vị trí. */
export interface CorrectMsg { x: number; z: number; pose?: number }
```

- [ ] **Step 5: `client/src/counterLayout.ts` dùng hằng chung.** Thay hai dòng

```ts
export const STALL_W = 5.4;
export const STALL_D = 3.2;
```

bằng:

```ts
export const STALL_W = STALL_WIDTH;
export const STALL_D = STALL_DEPTH;
```

và thêm import ở đầu file: `import { STALL_DEPTH, STALL_WIDTH } from "../../shared/seat.ts";`

- [ ] **Step 6: Chạy test**

Run: `npx vitest run shared/seat.test.ts client/src/counterLayout.test.ts && npm run typecheck`
Expected: PASS, typecheck sạch.

- [ ] **Step 7: Commit**

```bash
git add shared/seat.ts shared/seat.test.ts shared/config.ts client/src/counterLayout.ts
git commit -m "Ghế người bán: vị trí ghế, chỗ đứng dậy, khoảng cách ngồi dùng chung server/client"
```

---

### Task 2: Schema và logic presence thuần (`server/presence.ts`)

**Files:** Sửa `server/schema.ts`. Tạo `server/presence.ts`, `server/presence.test.ts`. Sửa `server/world.ts` (chỉ thêm kiểu `StallOwner`, phần còn lại ở Task 3).

- [ ] **Step 1: Schema** – trong `server/schema.ts`:
  - Thêm import: `import { NO_STALL } from "../shared/config.ts";`
  - Trong `Player`, sau `look: Look,` thêm:

```ts
  /** Id sạp của người bán; NO_STALL (−1) = khách / không có sạp. Chỉ gửi khi vào tầm nhìn và khi đổi. */
  stall: t.int16().default(NO_STALL),
  /** POSE_STAND (0) hoặc POSE_SIT (1). */
  pose: t.uint8(),
```

  - Trong `MarketState`, sau `online: t.uint16(),` thêm:

```ts
  /**
   * Trạng thái người bán theo sạp, gửi cho MỌI người (không .view()): khóa = id sạp (chuỗi),
   * 1 = đang dạo, 2 = đang ngồi; không có khóa = vắng. Chỉ đổi khi người bán vào/ra/ngồi/đứng (4–5 byte mỗi lần).
   */
  presence: t.map("uint8"),
```

  - Sửa comment của `Player` ("Hướng mặt và trạng thái đi/đứng…") thành: `Hướng mặt và đi/đứng yên được client tự suy ra từ chuyển động; chỉ tư thế ngồi (pose) là đồng bộ.`

- [ ] **Step 2: Kiểu `StallOwner` trong `server/world.ts`** – thêm (trước `export const world`):

```ts
/** Sạp đã có người bán: ô (để tính ghế) và user id của người bán. Chỉ ở server, không gửi ra ngoài. */
export interface StallOwner { slot: number; userId: string }
```

- [ ] **Step 3: Viết test trước** – `server/presence.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { Encoder } from "@colyseus/schema";
import { NO_STALL, POSE_SIT, POSE_STAND } from "../shared/config.ts";
import { seatPosition } from "../shared/seat.ts";
import {
  SIT_ALREADY, SIT_NOT_OWNER, SIT_NO_STALL, SIT_TOO_FAR, applyPresence, checkSit, computePresence, ownedStall,
} from "./presence.ts";
import { MarketState, Player } from "./schema.ts";
import type { StallOwner } from "./world.ts";

const owners = new Map<number, StallOwner>([[7, { slot: 1, userId: "u1" }], [9, { slot: 20, userId: "u2" }]]);

describe("computePresence", () => {
  it("bỏ qua khách; ngồi thắng đang dạo khi một sạp có hai phiên", () => {
    const m = computePresence([
      { stall: NO_STALL, pose: POSE_STAND },
      { stall: 7, pose: POSE_STAND },
      { stall: 7, pose: POSE_SIT },
      { stall: 9, pose: POSE_STAND },
    ]);
    expect([...m]).toEqual([["7", 2], ["9", 1]]);
  });
});

describe("applyPresence", () => {
  it("chỉ ghi phần đổi, xóa sạp không còn ai", () => {
    const target = new Map<string, number>([["7", 1], ["8", 2]]);
    expect(applyPresence(target, new Map([["7", 2], ["9", 1]]))).toBe(3);
    expect([...target].sort()).toEqual([["7", 2], ["9", 1]]);
    expect(applyPresence(target, new Map([["7", 2], ["9", 1]]))).toBe(0);
  });
});

describe("checkSit", () => {
  const near = { x: 6.2, z: 0 }; // mép lối đi trước B01 (slot 1)
  const base = { stall: 7, pose: POSE_STAND, userId: "u1", ...near };
  it("đúng sạp, đứng gần → ghế của ô", () => {
    const r = checkSit(base, owners.get(7));
    expect(r).toEqual({ ok: true, slot: 1, seat: seatPosition(1) });
  });
  it("các trường hợp bị từ chối", () => {
    expect(checkSit({ ...base, stall: NO_STALL }, undefined)).toEqual({ ok: false, reason: SIT_NO_STALL });
    expect(checkSit({ ...base, pose: POSE_SIT }, owners.get(7))).toEqual({ ok: false, reason: SIT_ALREADY });
    expect(checkSit(base, undefined)).toEqual({ ok: false, reason: SIT_NOT_OWNER }); // sạp đã gỡ / chưa nạp
    expect(checkSit({ ...base, userId: "u2" }, owners.get(7))).toEqual({ ok: false, reason: SIT_NOT_OWNER });
    expect(checkSit({ ...base, userId: null }, owners.get(7))).toEqual({ ok: false, reason: SIT_NOT_OWNER });
    expect(checkSit({ ...base, z: 4 }, owners.get(7))).toEqual({ ok: false, reason: SIT_TOO_FAR });
  });
});

describe("ownedStall", () => {
  it("tìm sạp theo user id", () => {
    expect(ownedStall("u2", owners)).toBe(9);
    expect(ownedStall("u3", owners)).toBe(NO_STALL);
    expect(ownedStall(null, owners)).toBe(NO_STALL);
  });
});

describe("băng thông (Encoder của @colyseus/schema)", () => {
  it("đổi presence của một sạp chỉ tốn vài byte cho mỗi client", () => {
    const s = new MarketState();
    for (let i = 1; i <= 24; i++) s.presence.set(String(i), 1);
    const enc = new Encoder(s);
    enc.encodeAll();
    enc.discardChanges();
    s.presence.set("5", 2);
    expect(enc.encode().byteLength).toBeLessThanOrEqual(8);
    enc.discardChanges();
    s.presence.delete("6");
    expect(enc.encode().byteLength).toBeLessThanOrEqual(8);
    enc.discardChanges();
    s.presence.set("5", 2); // gán lại giá trị cũ: không gửi gì
    expect(enc.encode().byteLength).toBe(0);
  });
  it("Player mới có stall = −1, pose = 0", () => {
    const p = new Player();
    expect(p.stall).toBe(NO_STALL);
    expect(p.pose).toBe(POSE_STAND);
  });
});
```

- [ ] **Step 4: Chạy, phải thất bại**

Run: `npx vitest run server/presence.test.ts`
Expected: FAIL vì không tìm thấy `./presence.ts`.

- [ ] **Step 5: Tạo `server/presence.ts`**

```ts
import { NO_STALL, POSE_SIT, PRESENCE_AWAY, PRESENCE_SEATED } from "../shared/config.ts";
import { SIT_RANGE_SERVER, nearCounter, seatPosition, type SeatPos } from "../shared/seat.ts";
import type { StallOwner } from "./world.ts";

/** Hàm thuần cho trạng thái người bán trong MarketRoom (test không cần mạng). */

export const SIT_NO_STALL = "Bạn chưa có sạp trong chợ";
export const SIT_NOT_OWNER = "Sạp này không còn là của bạn";
export const SIT_ALREADY = "Bạn đang ngồi rồi";
export const SIT_TOO_FAR = "Hãy đến gần quầy sạp của bạn rồi ngồi";

export interface SeatState { stall: number; pose: number }

/** id sạp (chuỗi) → 1 (đang dạo) hoặc 2 (đang ngồi). Sạp không có ai trong phòng thì không có khóa. */
export function computePresence(players: Iterable<SeatState>): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of players) {
    if (p.stall < 0) continue;
    const key = String(p.stall);
    const v = p.pose === POSE_SIT ? PRESENCE_SEATED : PRESENCE_AWAY;
    if ((out.get(key) ?? 0) < v) out.set(key, v);
  }
  return out;
}

/** Phần dùng tới của MapSchema (Map thường cũng khớp, để test). */
export interface NumberMap {
  get(key: string): number | undefined;
  set(key: string, value: number): unknown;
  delete(key: string): unknown;
  keys(): Iterable<string>;
}

/** Áp `next` vào `target`, chỉ ghi khóa đổi giá trị và xóa khóa không còn → patch nhỏ nhất. Trả số thay đổi. */
export function applyPresence(target: NumberMap, next: ReadonlyMap<string, number>): number {
  let n = 0;
  for (const key of [...target.keys()]) {
    if (!next.has(key)) { target.delete(key); n++; }
  }
  for (const [key, v] of next) {
    if (target.get(key) !== v) { target.set(key, v); n++; }
  }
  return n;
}

export type SitCheck = { ok: true; slot: number; seat: SeatPos } | { ok: false; reason: string };

/**
 * Yêu cầu ngồi của một người: phải có sạp, sạp vẫn thuộc về họ (theo catalog mới nhất),
 * đang đứng, và đứng cách mép trước quầy ≤ SIT_RANGE_SERVER. Vị trí ghế do server tính.
 */
export function checkSit(
  p: SeatState & { userId: string | null; x: number; z: number },
  owner: StallOwner | undefined,
): SitCheck {
  if (p.stall < 0) return { ok: false, reason: SIT_NO_STALL };
  if (p.pose === POSE_SIT) return { ok: false, reason: SIT_ALREADY };
  if (!owner || !p.userId || owner.userId !== p.userId) return { ok: false, reason: SIT_NOT_OWNER };
  if (!nearCounter(owner.slot, p.x, p.z, SIT_RANGE_SERVER)) return { ok: false, reason: SIT_TOO_FAR };
  return { ok: true, slot: owner.slot, seat: seatPosition(owner.slot) };
}

/** Sạp của user theo catalog (NO_STALL nếu không có). */
export function ownedStall(userId: string | null, owners: ReadonlyMap<number, StallOwner>): number {
  if (!userId) return NO_STALL;
  for (const [id, o] of owners) if (o.userId === userId) return id;
  return NO_STALL;
}
```

- [ ] **Step 6: Chạy test**

Run: `npx vitest run server/presence.test.ts && npm run typecheck`
Expected: PASS (7 test), typecheck sạch.

- [ ] **Step 7: Commit**

```bash
git add server/schema.ts server/presence.ts server/presence.test.ts server/world.ts
git commit -m "Schema: Player.stall/pose, MarketState.presence; logic presence thuần và test kích thước patch"
```

---

### Task 3: Chủ sạp trong catalog (`seller_id` chỉ ở server)

**Files:** Sửa `server/catalog.ts`, `server/catalog.test.ts`, `server/world.ts`, `server/world.test.ts`, `server/index.ts`.

- [ ] **Step 1: Test cho `world`** – thêm vào `server/world.test.ts` (sửa dòng import thành `import { catalogChanged, onCatalogChanged, setRows, setStallOwners, world } from "./world.ts";`):

```ts
  it("setStallOwners: báo có đổi hay không theo nội dung", () => {
    const a = new Map([[1, { slot: 0, userId: "u1" }]]);
    expect(setStallOwners(a)).toBe(true);
    expect(setStallOwners(new Map([[1, { slot: 0, userId: "u1" }]]))).toBe(false);
    expect(setStallOwners(new Map([[1, { slot: 0, userId: "u2" }]]))).toBe(true);
    expect(world.stallOwners.get(1)?.userId).toBe("u2");
    setStallOwners(new Map());
  });
```

- [ ] **Step 2: Test cho catalog** – trong `server/catalog.test.ts`, đổi import thành `import { CatalogStore, loadCatalog, loadCatalogAndOwners, loadStallDetail } from "./catalog.ts";` và thêm:

```ts
describe("loadCatalogAndOwners", () => {
  it("trả chủ sạp (chỉ sạp đã có seller_id), không đưa user id vào catalog công khai", async () => {
    const { catalog, owners } = await loadCatalogAndOwners(db.sql, IMG);
    expect([...owners]).toEqual([[stallA, { slot: 0, userId: "11111111-1111-1111-1111-111111111111" }]]);
    expect(owners.has(stallB)).toBe(false); // mới có seller_email, chưa có seller_id
    expect(JSON.stringify(catalog)).not.toContain("11111111-1111");
    expect(catalog).toEqual(await loadCatalog(db.sql, IMG));
  });
});
```

- [ ] **Step 3: Chạy, phải thất bại**

Run: `npx vitest run server/world.test.ts server/catalog.test.ts`
Expected: FAIL (`setStallOwners`, `loadCatalogAndOwners` chưa có).

- [ ] **Step 4: `server/world.ts`**
  - Đổi khai báo `world` thành:

```ts
export const world: { bounds: Bounds; auth: Auth | null; allowGuests: boolean; stallOwners: Map<number, StallOwner> } = {
  bounds: { ...BOUNDS }, auth: null, allowGuests: false, stallOwners: new Map(),
};
```

  - Thêm sau `setRows`:

```ts
/** Cập nhật chủ sạp (sau mỗi lần nạp catalog). Trả true nếu nội dung đổi → room cần đồng bộ lại người bán. */
export function setStallOwners(next: Map<number, StallOwner>): boolean {
  const cur = world.stallOwners;
  const same = cur.size === next.size &&
    [...next].every(([id, o]) => cur.get(id)?.slot === o.slot && cur.get(id)?.userId === o.userId);
  world.stallOwners = next;
  return !same;
}
```

- [ ] **Step 5: `server/catalog.ts`**
  - `StallRow`: thêm trường `seller_id: string | null;`.
  - `stallColumns`: đổi dòng đầu thành `s.id, s.slot, s.name, s.awning_color, s.banner_path, s.version, s.seller_id,`. (`toStall` dựng object từng trường nên `seller_id` không lọt vào JSON, kể cả `loadStallDetail`.)
  - Thêm import: `import type { StallOwner } from "./world.ts";`
  - Đổi tên hàm `export async function loadCatalog(sql: Sql, imageBase: string): Promise<Catalog> {` thành `export async function loadCatalogAndOwners(sql: Sql, imageBase: string): Promise<{ catalog: Catalog; owners: Map<number, StallOwner> }> {`, và thay khối `return { rows: …, stalls: … };` cuối hàm bằng:

```ts
  const owners = new Map<number, StallOwner>();
  for (const r of rows) if (r.seller_id) owners.set(r.id, { slot: r.slot, userId: r.seller_id });
  return {
    catalog: {
      rows: rowsFor(maxSlot),
      stalls: rows.map((r) => toStall(r, imageBase, counters.get(r.id) ?? [])),
    },
    owners,
  };
}

/** Catalog công khai (không có user id). */
export async function loadCatalog(sql: Sql, imageBase: string): Promise<Catalog> {
  return (await loadCatalogAndOwners(sql, imageBase)).catalog;
```

  (dấu `}` đóng hàm cũ giữ nguyên, giờ đóng `loadCatalog`.)

- [ ] **Step 6: `server/index.ts`**
  - Đổi import: `import { CatalogStore, loadCatalogAndOwners } from "./catalog.ts";` và `import { catalogChanged, setRows, setStallOwners, world } from "./world.ts";`; thêm `import type { StallOwner } from "./world.ts";`
  - Thay khối `const loader = sql ? async () => { … return loadCatalog(sql, IMG_BASE); } : null;` bằng:

```ts
/** Chủ sạp của lần nạp gần nhất; áp vào world trong onChange (cùng lúc với catalog). */
let loadedOwners = new Map<number, StallOwner>();
const loader = sql
  ? async () => {
      if (!migrated) {
        const applied = await migrate(sql);
        if (applied.length) console.log(`[db] Đã chạy migration: ${applied.join(", ")}`);
        migrated = true;
      }
      const r = await loadCatalogAndOwners(sql, IMG_BASE);
      loadedOwners = r.owners;
      return r.catalog;
    }
  : null;
```

  - Thay khối `catalog.onChange((c) => { … });` bằng:

```ts
// Chỉ báo room khi nội dung thật sự đổi (reload sau lỗi hoặc sau khi admin ghi không gây tải lại hàng loạt).
// Chủ sạp đổi mà catalog công khai không đổi (vd. người bán mới trùng tên và trang phục) vẫn phải báo.
catalog.onChange((c) => {
  setRows(c.rows);
  const ownersChanged = setStallOwners(loadedOwners);
  if (catalog.current.etag !== lastEtag || ownersChanged) { lastEtag = catalog.current.etag; catalogChanged(); }
});
```

- [ ] **Step 7: Chạy test**

Run: `npx vitest run server/world.test.ts server/catalog.test.ts && npm run typecheck`
Expected: PASS, typecheck sạch.

- [ ] **Step 8: Commit**

```bash
git add server/world.ts server/world.test.ts server/catalog.ts server/catalog.test.ts server/index.ts
git commit -m "Catalog: đọc chủ sạp (seller_id) cho room, không đưa ra API; báo room khi chủ sạp đổi"
```

---

### Task 4: MarketRoom – ngồi, đứng, presence, đồng bộ chủ sạp, kick tab cũ

**Files:** Sửa `server/MarketRoom.ts`. (Test ở Task 5.)

- [ ] **Step 1: Import.** Đổi khối import đầu file thành:

```ts
import { Room, ServerError, type Client } from "colyseus";
import { StateView } from "@colyseus/schema";
import { Look, MarketState, Player } from "./schema.ts";
import {
  AOI_HZ, CHAT_MAX_LEN, CHAT_RADIUS, JOIN_AUTH_REJECTED, JOIN_AUTH_UNAVAILABLE, JOIN_REPLACED, MAX_CLIENTS, MAX_SPEED,
  NAME_MAX_LEN, NO_STALL, POSE_SIT, POSE_STAND, POS_SCALE, RECONNECT_SECONDS, TICK_HZ, clamp, randomLook, randomSpawn,
  sanitizeLook, type CorrectMsg, type MoveMsg,
} from "../shared/config.ts";
import { standPosition } from "../shared/seat.ts";
import { AOI_HYSTERESIS, aoiSettings } from "./aoiSettings.ts";
import { onCatalogChanged, world } from "./world.ts";
import { authorizeJoin, JoinRejectedError, type JoinIdentity } from "./joinAuth.ts";
import { applyPresence, checkSit, computePresence, ownedStall } from "./presence.ts";
```

- [ ] **Step 2: `Track` và trường mới của room.** Thay `interface Track { x: number; z: number; t: number }` bằng:

```ts
interface Track {
  x: number; z: number; t: number;
  /** null = khách */
  userId: string | null;
  /** Ô của ghế đang ngồi (−1 = không ngồi). Giữ lại để đứng dậy đúng chỗ kể cả khi sạp vừa bị gỡ. */
  seatSlot: number;
}
```

  Thêm sau `private offCatalog …;`:

```ts
  /** Phiên bị thay bởi tab mới của cùng người bán: không giữ chỗ kết nối lại. */
  private replaced = new Set<string>();
  /** Phiên đang chờ kết nối lại (để hủy khi bị tab mới thay). */
  private reconnecting = new Map<string, { reject: (reason?: unknown) => void }>();
```

- [ ] **Step 3: Catalog đổi → đồng bộ người bán.** Trong `onCreate`, thay dòng `this.offCatalog = onCatalogChanged(() => this.broadcast("catalog", 1));` bằng:

```ts
    this.offCatalog = onCatalogChanged(() => {
      this.broadcast("catalog", 1);
      this.syncSellers();
    });
```

- [ ] **Step 4: Bỏ qua `move` khi ngồi.** Trong handler `move`, ngay sau `if (!tr || !p) return;` thêm:

```ts
      // Đang ngồi (ghế ngoài BOUNDS): chỉ "stand" mới đưa nhân vật ra; move đến muộn bị bỏ qua.
      if (p.pose === POSE_SIT) return;
```

- [ ] **Step 5: Handler `sit` và `stand`.** Thêm trong `onCreate`, ngay trước handler `ping`:

```ts
    // Người bán ngồi vào ghế sạp mình. Server tự tính ghế; chỉ bước chuyển này được bỏ qua kiểm tra biên/tốc độ.
    this.onMessage("sit", (client) => {
      roomStats.msgsIn++;
      const p = this.state.players.get(client.sessionId);
      const tr = this.tracks.get(client.sessionId);
      if (!p || !tr) return;
      const r = checkSit({ stall: p.stall, pose: p.pose, userId: tr.userId, x: tr.x, z: tr.z }, world.stallOwners.get(p.stall));
      if (!r.ok) { client.send("sitDenied", r.reason); return; }
      tr.seatSlot = r.slot;
      this.teleport(client.sessionId, p, tr, r.seat.x, r.seat.z, POSE_SIT);
      this.refreshPresence();
    });

    this.onMessage("stand", (client) => {
      roomStats.msgsIn++;
      const p = this.state.players.get(client.sessionId);
      const tr = this.tracks.get(client.sessionId);
      if (p && tr && p.pose === POSE_SIT) { this.standUp(client.sessionId, p, tr); this.refreshPresence(); }
    });
```

- [ ] **Step 6: `onJoin`.** Thay dòng `this.tracks.set(client.sessionId, { x: spawn.x, z: spawn.z, t: performance.now() });` bằng:

```ts
    // Sạp theo DB lúc vào phòng (mới hơn catalog trong RAM nếu sạp vừa được nối khi đăng nhập lần đầu).
    p.stall = id?.stallId ?? NO_STALL;
    p.pose = POSE_STAND;
    this.tracks.set(client.sessionId, { x: spawn.x, z: spawn.z, t: performance.now(), userId: id?.userId ?? null, seatSlot: -1 });
    // Người bán vào lần nữa (tab khác): ngắt các phiên cũ của cùng tài khoản.
    if (id && p.stall >= 0) this.replaceOlderSessions(client.sessionId, id.userId);
```

  và ngay sau dòng `this.state.online = this.state.players.size;` trong `onJoin`, thêm `this.refreshPresence();`.

- [ ] **Step 7: `onDrop`, `onLeave`.** Thay `onDrop` và `onLeave` bằng:

```ts
  /** Rớt mạng (không chủ động thoát): giữ nhân vật thêm RECONNECT_SECONDS giây để client vào lại. */
  async onDrop(client: Client) {
    // Bị tab mới thay: không giữ chỗ. Trả về luôn thì Colyseus gọi onLeave ngay.
    if (this.replaced.has(client.sessionId)) return;
    const r = this.allowReconnection(client, RECONNECT_SECONDS);
    this.reconnecting.set(client.sessionId, r);
    try { await r; } finally { this.reconnecting.delete(client.sessionId); }
  }

  onReconnect(client: Client) {
    if (!client.view) this.initView(client);
  }

  onLeave(client: Client) {
    this.state.players.delete(client.sessionId);
    this.tracks.delete(client.sessionId);
    this.replaced.delete(client.sessionId);
    this.visible.delete(client.sessionId);
    for (const set of this.visible.values()) set.delete(client.sessionId);
    this.state.online = this.state.players.size;
    this.refreshPresence();
  }
```

  (`onReconnect` giữ nguyên, chép lại cho đủ khối.) Người bán đang ngồi mà rớt mạng thì vẫn ngồi (presence 2) trong lúc chờ kết nối lại; hết giờ thì `onLeave` xóa và presence về vắng.

- [ ] **Step 8: Các hàm riêng.** Thêm ngay trước dòng `// ---------- AOI ----------`:

```ts
  // ---------- Người bán ----------

  /** Đặt vị trí do server quyết định (ghế / chỗ đứng dậy) và báo client kèm tư thế. */
  private teleport(sessionId: string, p: Player, tr: Track, x: number, z: number, pose: number) {
    tr.x = x; tr.z = z; tr.t = performance.now(); // mốc mới cho kiểm tra tốc độ
    p.x = Math.round(x * POS_SCALE);
    p.z = Math.round(z * POS_SCALE);
    p.pose = pose;
    const msg: CorrectMsg = { x, z, pose };
    this.clients.getById(sessionId)?.send("correct", msg);
  }

  /** Đứng dậy ở mép lối đi trước ghế (trong BOUNDS). Người gọi tự refreshPresence. */
  private standUp(sessionId: string, p: Player, tr: Track) {
    const pos = standPosition(Math.max(tr.seatSlot, 0), world.bounds);
    tr.seatSlot = -1;
    this.teleport(sessionId, p, tr, pos.x, pos.z, POSE_STAND);
  }

  private refreshPresence() {
    applyPresence(this.state.presence, computePresence(this.state.players.values()));
  }

  /**
   * Catalog đổi: đặt lại sạp của mọi người đã đăng nhập theo chủ sạp mới nhất, ngay tại chỗ (không ngắt kết nối).
   * Người không còn sạp mà đang ngồi thì đứng dậy; người vừa được gán sạp thì có sạp luôn.
   */
  private syncSellers() {
    for (const [sid, tr] of this.tracks) {
      if (!tr.userId) continue;
      const p = this.state.players.get(sid);
      if (!p) continue;
      const next = ownedStall(tr.userId, world.stallOwners);
      if (next === p.stall) continue;
      if (p.pose === POSE_SIT) this.standUp(sid, p, tr);
      p.stall = next;
    }
    this.refreshPresence();
  }

  /** Ngắt các phiên khác của cùng user: đang kết nối → đóng với JOIN_REPLACED; đang chờ kết nối lại → hủy chỗ. */
  private replaceOlderSessions(sessionId: string, userId: string) {
    for (const [sid, tr] of this.tracks) {
      if (sid === sessionId || tr.userId !== userId) continue;
      this.replaced.add(sid);
      const c = this.clients.getById(sid);
      if (c) c.leave(JOIN_REPLACED);
      else this.reconnecting.get(sid)?.reject(false); // như khi hết giờ chờ: Colyseus gọi onLeave
    }
  }
```

  Ghi chú cho người làm: `client.leave(code)` đóng WebSocket; server nhận sự kiện close với mã client trả lại (thường là 4409, có thể 1005). Mã nào cũng vào `onDrop` (vì khác `CONSENTED`), và `onDrop` dựa vào tập `replaced` chứ không dựa vào mã, nên không phụ thuộc trình duyệt. Phía trình duyệt, SDK chỉ tự kết nối lại với các mã 1001/1005/1006/4010; mã 4409 đi thẳng vào `room.onLeave(code)` (đã đọc `node_modules/@colyseus/sdk/build/Room.mjs`).

- [ ] **Step 9: Kiểm tra**

Run: `npx vitest run && npm run typecheck`
Expected: PASS, sạch.

- [ ] **Step 10: Commit**

```bash
git add server/MarketRoom.ts
git commit -m "MarketRoom: người bán ngồi/đứng (server đặt chỗ), presence, đồng bộ chủ sạp khi catalog đổi, tab mới ngắt tab cũ"
```

---

### Task 5: Test tích hợp MarketRoom (server Colyseus thật, `Auth` giả)

**Files:** Tạo `server/test/roomServer.ts`, `server/MarketRoom.test.ts`.

- [ ] **Step 1: Helper** – `server/test/roomServer.ts`

```ts
import { defineRoom, defineServer } from "colyseus";
import type { Application } from "express";
import { ROOM_NAME } from "../../shared/config.ts";
import { AuthError, type Auth, type AuthUser } from "../auth.ts";
import { MarketRoom } from "../MarketRoom.ts";
import { setStallOwners, world, type StallOwner } from "../world.ts";

/** Người dùng giả: token cố định → tài khoản cố định. Chỉ dùng cho test và server demo, không bao giờ trong server/index.ts. */
export interface FakeUser { token: string; userId: string; name: string; stallId: number | null; look?: AuthUser["look"] }

export function fakeAuth(users: FakeUser[]): Auth {
  const stub = {
    async userFromToken(token: string): Promise<AuthUser> {
      const u = users.find((x) => x.token === token);
      if (!u) throw new AuthError("Token giả không đúng");
      return {
        id: u.userId, email: `${u.userId}@test.local`, displayName: u.name, role: u.stallId ? "seller" : "user",
        disabled: false, look: u.look ?? null, stallId: u.stallId, nameConfirmed: true,
      };
    },
  };
  return stub as unknown as Auth; // authorizeJoin chỉ gọi userFromToken
}

/** Dựng server Colyseus thật (room "market") với Auth giả; khách không token vẫn vào được. */
export async function startRoomServer(opts: {
  port: number; users: FakeUser[]; owners: Map<number, StallOwner>; express?: (app: Application) => void;
}) {
  world.auth = fakeAuth(opts.users);
  world.allowGuests = true;
  setStallOwners(opts.owners);
  const server = defineServer({ rooms: { [ROOM_NAME]: defineRoom(MarketRoom) }, express: opts.express });
  await server.listen(opts.port);
  return { url: `ws://localhost:${opts.port}`, stop: () => server.gracefullyShutdown(false) };
}
```

  Nếu `defineServer` không nhận `express: undefined` (lỗi typecheck), chỉ truyền khóa `express` khi có.

- [ ] **Step 2: Viết test** – `server/MarketRoom.test.ts`

```ts
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@colyseus/sdk";
import { BOUNDS, JOIN_REPLACED, NO_STALL, POSE_SIT, POSE_STAND, POS_SCALE, ROOM_NAME } from "../shared/config.ts";
import { seatPosition, standPosition } from "../shared/seat.ts";
import { SIT_NOT_OWNER, SIT_NO_STALL, SIT_TOO_FAR } from "./presence.ts";
import { startRoomServer } from "./test/roomServer.ts";
import { catalogChanged, setStallOwners, type StallOwner } from "./world.ts";

const PORT = 25681;
// Sạp 1 ở ô 1 (B01: x = 8.6, z = 0); sạp 2 ở ô 20 (A11, z = 65).
const OWNERS = (): Map<number, StallOwner> => new Map([[1, { slot: 1, userId: "u1" }], [2, { slot: 20, userId: "u2" }]]);
const USERS = [
  { token: "tok1", userId: "u1", name: "Chị Một", stallId: 1 },
  { token: "tok2", userId: "u2", name: "Anh Hai", stallId: 2 },
  { token: "tok3", userId: "u3", name: "Khách Ba", stallId: null },
];

let srv: Awaited<ReturnType<typeof startRoomServer>>;
const open: any[] = [];

beforeAll(async () => { srv = await startRoomServer({ port: PORT, users: USERS, owners: OWNERS() }); });
afterEach(async () => {
  for (const r of open.splice(0)) await r.leave().catch(() => {});
  setStallOwners(OWNERS());
});
afterAll(async () => { await srv.stop(); });

async function join(opts: Record<string, unknown> = {}) {
  const room: any = await new Client(srv.url).joinOrCreate(ROOM_NAME, { name: "T", ...opts });
  const msgs: { type: string; data: any }[] = [];
  for (const type of ["correct", "sitDenied", "catalog", "pong", "chat"]) room.onMessage(type, (data: any) => msgs.push({ type, data }));
  let leftCode: number | null = null;
  room.onLeave((code: number) => { leftCode = code; });
  open.push(room);
  return { room, msgs, me: () => room.state.players.get(room.sessionId), left: () => leftCode };
}
async function until(cond: () => unknown, ms = 3000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error("Hết giờ chờ điều kiện");
    await new Promise((r) => setTimeout(r, 20));
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const presence = (room: any, id: number) => room.state.presence.get(String(id));
const last = (msgs: { type: string; data: any }[], type: string) => [...msgs].reverse().find((m) => m.type === type)?.data;

describe("MarketRoom: người bán", () => {
  it("người bán vào: stall = id sạp, presence 1; khách: stall −1", async () => {
    const s = await join({ token: "tok1" });
    await until(() => s.me()?.stall === 1 && presence(s.room, 1) === 1);
    const g = await join();
    await until(() => g.me());
    expect(g.me().stall).toBe(NO_STALL);
    expect(presence(g.room, 1)).toBe(1); // presence gửi cho mọi người, không lọc theo AOI
  });

  it("xa quầy: bị từ chối, vẫn đứng", async () => {
    const s = await join({ token: "tok1", x: -6, z: 30 });
    await until(() => s.me());
    s.room.send("sit");
    await until(() => last(s.msgs, "sitDenied"));
    expect(last(s.msgs, "sitDenied")).toBe(SIT_TOO_FAR);
    expect(s.me().pose).toBe(POSE_STAND);
  });

  it("gần quầy: ngồi vào ghế, move bị bỏ qua; đứng dậy ở mép lối đi", async () => {
    const s = await join({ token: "tok1", x: 6, z: 0.5 });
    await until(() => s.me());
    s.room.send("sit");
    await until(() => last(s.msgs, "correct")?.pose === POSE_SIT);
    const seat = seatPosition(1);
    expect(last(s.msgs, "correct")).toEqual({ x: seat.x, z: seat.z, pose: POSE_SIT });
    await until(() => s.me().pose === POSE_SIT && presence(s.room, 1) === 2);
    expect(s.me().x).toBe(Math.round(seat.x * POS_SCALE));

    s.room.send("move", { x: 6, z: 0.5 });
    await sleep(300);
    expect(s.me().x).toBe(Math.round(seat.x * POS_SCALE));

    s.room.send("stand");
    await until(() => last(s.msgs, "correct")?.pose === POSE_STAND);
    const st = standPosition(1, BOUNDS);
    expect(last(s.msgs, "correct")).toEqual({ x: st.x, z: st.z, pose: POSE_STAND });
    expect(st.x).toBeLessThanOrEqual(BOUNDS.maxX);
    await until(() => s.me().pose === POSE_STAND && presence(s.room, 1) === 1);

    // Đã trong BOUNDS: đi bình thường, không bị sửa vị trí.
    const before = s.msgs.length;
    s.room.send("move", { x: st.x - 0.3, z: st.z });
    await sleep(300);
    expect(s.msgs.slice(before).some((m) => m.type === "correct")).toBe(false);
  });

  it("khách và người không có sạp không ngồi được; sạp không còn của mình cũng không", async () => {
    const g = await join({ x: 6, z: 0 });
    const u = await join({ token: "tok3", x: 6, z: 0 });
    await until(() => g.me() && u.me());
    g.room.send("sit"); u.room.send("sit");
    await until(() => last(g.msgs, "sitDenied") && last(u.msgs, "sitDenied"));
    expect(last(g.msgs, "sitDenied")).toBe(SIT_NO_STALL);
    expect(last(u.msgs, "sitDenied")).toBe(SIT_NO_STALL);

    const s = await join({ token: "tok1", x: 6, z: 0 });
    await until(() => s.me()?.stall === 1);
    setStallOwners(new Map([[1, { slot: 1, userId: "u9" }]])); // chưa báo room: chỉ sit kiểm tra lại
    s.room.send("sit");
    await until(() => last(s.msgs, "sitDenied"));
    expect(last(s.msgs, "sitDenied")).toBe(SIT_NOT_OWNER);
  });

  it("tab thứ hai của cùng người bán ngắt tab cũ (mã 4409), presence vẫn 1", async () => {
    const a = await join({ token: "tok1", x: 6, z: 0 });
    await until(() => a.me());
    a.room.send("sit");
    await until(() => a.me()?.pose === POSE_SIT);
    const b = await join({ token: "tok1" });
    await until(() => a.left() !== null);
    expect(a.left()).toBe(JOIN_REPLACED);
    await until(() => presence(b.room, 1) === 1); // tab cũ (đang ngồi) đã ra, tab mới đang đứng
    expect(b.room.state.online).toBe(1);
  });

  it("rời phòng → presence của sạp bị xóa", async () => {
    const g = await join();
    const s = await join({ token: "tok2" });
    await until(() => presence(g.room, 2) === 1);
    await s.room.leave();
    await until(() => presence(g.room, 2) === undefined);
  });

  it("catalog đổi: người bị gỡ sạp đang ngồi thì đứng dậy, mất sạp; gán lại thì có sạp ngay", async () => {
    const s = await join({ token: "tok1", x: 6, z: 0 });
    await until(() => s.me());
    s.room.send("sit");
    await until(() => s.me()?.pose === POSE_SIT);

    setStallOwners(new Map([[2, { slot: 20, userId: "u2" }]]));
    catalogChanged();
    await until(() => last(s.msgs, "correct")?.pose === POSE_STAND);
    await until(() => s.me().stall === NO_STALL && presence(s.room, 1) === undefined);
    expect(last(s.msgs, "catalog")).toBe(1);

    setStallOwners(OWNERS());
    catalogChanged();
    await until(() => s.me().stall === 1 && presence(s.room, 1) === 1);
  });
});
```

- [ ] **Step 3: Chạy**

Run: `npx vitest run server/MarketRoom.test.ts`
Expected: PASS (7 test). Nếu test treo ở `afterAll`, xem `gracefullyShutdown(false)` có trả promise không; nếu không, đặt timeout cho hook (`afterAll(…, 10_000)`) và ghi lại trong báo cáo. Nếu cổng 25681 bận, đổi `PORT`.

- [ ] **Step 4: Toàn bộ test**

Run: `npx vitest run && npm run typecheck`
Expected: PASS, sạch.

- [ ] **Step 5: Commit**

```bash
git add server/test/roomServer.ts server/MarketRoom.test.ts
git commit -m "Test tích hợp MarketRoom: ngồi/đứng, từ chối, tab thứ hai, rời phòng, catalog đổi (server Colyseus thật, Auth giả)"
```

---

### Task 6: Tư thế ngồi trong `avatars.ts`

**Files:** Sửa `client/src/avatars.ts`. Tạo `client/src/avatars.test.ts`.

Hình học (toạ độ local của avatar, đứng: hông y = 0.7, đùi dài 0.32 từ hông xuống, ống chân ở −0.32…−0.60, giày tâm −0.65 cao 0.1):
- Cả thân hạ `SIT_DROP` = 0.15 → hông 0.55.
- Đùi xoay −90° quanh X → chĩa về phía trước (+z local), đầu gối ở (±0.12, 0.7, 0.32) trước khi hạ.
- Ống chân và giày thẳng đứng từ đầu gối: dịch `(±0.12, 0.7 + 0.32, 0.32)`, không xoay. Mặt dưới giày ở y = 1.02 − 0.70 − 0.15 = 0.17 (gác lên thanh ghế đẩu, bị quầy che).
- Tay đưa ra trước 0.6 rad, như đặt lên quầy.

- [ ] **Step 1: Viết test trước** – `client/src/avatars.test.ts`

```ts
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { POSE_SIT, POSE_STAND, randomLook } from "../../shared/config.ts";
import { SEAT_TOP, SIT_DROP } from "../../shared/seat.ts";
import { AvatarSystem } from "./avatars.ts";

/** Toạ độ thế giới của điểm local `v` theo ma trận instance `i` của phần `part` (truy cập nội bộ cho test). */
function world(sys: AvatarSystem, part: string, i: number, v: [number, number, number]) {
  const m = new THREE.Matrix4();
  (sys as any)[part].mesh.getMatrixAt(i, m);
  return new THREE.Vector3(...v).applyMatrix4(m);
}

describe("AvatarSystem: tư thế ngồi", () => {
  it("đùi nằm ngang về phía trước, ống chân thẳng đứng, thân hạ SIT_DROP, giày trên mặt đất", () => {
    const sys = new AvatarSystem(new THREE.Scene());
    const a = sys.add(0, 0, randomLook());
    a.grow = 1;
    sys.setPose(a, POSE_SIT, 0); // yaw 0: mặt nhìn +z
    sys.update(0, 0, 0);
    const k = a.slot * 2;
    const hip = world(sys, "thighs", k, [0, 0, 0]);
    const knee = world(sys, "thighs", k, [0, -0.32, 0]);
    expect(hip.y).toBeCloseTo(0.7 - SIT_DROP);
    expect(knee.y).toBeCloseTo(0.7 - SIT_DROP);
    expect(knee.z).toBeCloseTo(0.32);
    const shinTop = world(sys, "shins", k, [0, -0.32, 0]);
    const shinBottom = world(sys, "shins", k, [0, -0.60, 0]);
    expect(shinTop.distanceTo(knee)).toBeLessThan(1e-6);
    expect(shinBottom.z).toBeCloseTo(shinTop.z); // thẳng đứng
    expect(world(sys, "shoes", k, [0, -0.70, 0]).y).toBeGreaterThan(0);
    expect(hip.y - 0.1).toBeCloseTo(SEAT_TOP); // mặt dưới đùi chạm mặt ghế
    expect(world(sys, "head", a.slot, [0, 1.56, 0]).y).toBeCloseTo(1.56 - SIT_DROP);
  });

  it("moveTo khi ngồi đặt thẳng vị trí, không đổi hướng, không chạy animation; đứng lại thì như cũ", () => {
    const sys = new AvatarSystem(new THREE.Scene());
    const a = sys.add(0, 0, randomLook());
    sys.moveTo(a, 0, 0, 0.016);
    sys.setPose(a, POSE_SIT, Math.PI / 2);
    sys.moveTo(a, 8.75, 3, 0.016);
    expect([a.x, a.z, a.yaw, a.speed]).toEqual([8.75, 3, Math.PI / 2, 0]);
    sys.setPose(a, POSE_STAND);
    sys.moveTo(a, 8.75, 4, 0.1);
    expect(a.speed).toBeGreaterThan(0);
  });

  it("hasRoom báo hết chỗ thay vì ném lỗi", () => {
    const sys = new AvatarSystem(new THREE.Scene());
    expect(sys.hasRoom()).toBe(true);
  });
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run client/src/avatars.test.ts`
Expected: FAIL (`setPose`, `hasRoom` chưa có). Nếu lỗi do `three/addons` không nạp được trong node, thêm `// @vitest-environment node` không giúp được; khi đó báo lại và chuyển test này sang kiểm tra trên trình duyệt (Task 11), không đổi cấu hình vitest.

- [ ] **Step 3: Sửa `client/src/avatars.ts`.**
  - Import: thêm `POSE_SIT, POSE_STAND` vào import từ `../../shared/config.ts`; thêm `import { SIT_DROP } from "../../shared/seat.ts";`
  - Đổi `const CAPACITY = 300;` thành:

```ts
/** MAX_CLIENTS (250, khi tắt AOI) + người ngồi tĩnh ở các sạp vắng. */
const CAPACITY = 400;
/** Hông (gốc chân) và chiều dài đùi trong toạ độ local, khớp geometry bên dưới. */
const HIP_Y = 0.7;
const THIGH_LEN = 0.32;
/** Tay đưa ra trước khi ngồi (rad), như đặt lên quầy. */
const SEATED_ARM = -0.6;
```

  - Trong `interface Avatar`, thêm sau `initialized: boolean;`:

```ts
  /** POSE_STAND hoặc POSE_SIT. Khi ngồi: không đi, hướng cố định, thân hạ SIT_DROP. */
  pose: number;
```

  - Trong `add`, thêm `pose: POSE_STAND` vào object `a`.
  - Thêm sau `get drawCalls()`:

```ts
  hasRoom(): boolean { return this.free.length > 0 || this.used < CAPACITY; }

  /** Đổi tư thế; khi ngồi thì đứng yên và quay theo `yaw` (hướng ra lối đi). */
  setPose(a: Avatar, pose: number, yaw?: number) {
    a.pose = pose;
    if (pose === POSE_SIT) { a.speed = 0; if (yaw !== undefined) a.yaw = yaw; }
    this.writeAvatar(a, a.dist > FAR_DIST);
    this.markDirty();
  }

  /** Đặt thẳng vị trí (ngồi xuống, đứng dậy, người ngồi tĩnh): không nội suy, không tính tốc độ. */
  place(a: Avatar, x: number, z: number) {
    a.x = x; a.z = z; a.speed = 0; a.initialized = true;
  }
```

  - Đầu hàm `moveTo`, thêm: `if (a.pose === POSE_SIT) { this.place(a, x, z); return; }`
  - Đầu hàm `writeAvatar`, thêm: `if (a.pose === POSE_SIT) { this.writeSeated(a); return; }`; trong phần chân của `writeAvatar`, đổi `0.7` thành `HIP_Y`.
  - Thêm hàm riêng sau `writeAvatar`:

```ts
  /** Ngồi: thân hạ SIT_DROP, đùi xoay 90° về trước, ống chân thẳng đứng từ đầu gối, tay đặt lên quầy. */
  private writeSeated(a: Avatar) {
    const dress = a.look.topType === 1;
    _root.makeRotationY(a.yaw);
    if (a.grow < 1) { const g = 1 - (1 - a.grow) ** 3; _root.scale(_scale.set(g, g, g)); }
    _root.setPosition(a.x, -SIT_DROP, a.z);
    for (const p of [this.torso, this.head, this.eyes, this.bag, this.hair[a.look.hairStyle]]) p.mesh.setMatrixAt(a.slot, _root);
    this.skirt.mesh.setMatrixAt(a.slot, dress ? _root : ZERO);
    _m.makeRotationY(a.yaw).setPosition(a.x, 0, a.z);
    this.shadow.mesh.setMatrixAt(a.slot, _m);

    for (let k = 0; k < 2; k++) {
      const sgn = k === 0 ? 1 : -1;
      const i = a.slot * 2 + k;
      _local.makeTranslation(sgn * 0.12, HIP_Y, 0).multiply(_rot.makeRotationX(-Math.PI / 2));
      _m.multiplyMatrices(_root, _local);
      this.thighs.mesh.setMatrixAt(i, _m);
      // Geometry ống chân/giày tính từ hông; dịch lên THIGH_LEN để bắt đầu từ đầu gối.
      _local.makeTranslation(sgn * 0.12, HIP_Y + THIGH_LEN, THIGH_LEN);
      _m.multiplyMatrices(_root, _local);
      this.shins.mesh.setMatrixAt(i, _m);
      this.shoes.mesh.setMatrixAt(i, _m);
      _local.makeTranslation(sgn * 0.33, 1.22, 0).multiply(_rot.makeRotationX(SEATED_ARM));
      _m.multiplyMatrices(_root, _local);
      this.sleeves.mesh.setMatrixAt(i, _m);
      this.forearms.mesh.setMatrixAt(i, _m);
    }
  }
```

  - Cập nhật comment đầu file: thêm dòng ` * Tư thế ngồi (người bán) chỉ đổi ma trận các phần, không thêm mesh.`

- [ ] **Step 4: Chạy test**

Run: `npx vitest run client/src/avatars.test.ts && npm run typecheck`
Expected: PASS (3 test), sạch.

- [ ] **Step 5: Commit**

```bash
git add client/src/avatars.ts client/src/avatars.test.ts
git commit -m "Avatar: tư thế ngồi (chỉ đổi ma trận), setPose/place/hasRoom, CAPACITY 400"
```

---

### Task 7: Nhãn có kiểu, người ngồi tĩnh (`sellerSeats.ts`), ghế đẩu

**Files:** Sửa `client/src/labels.ts`, `client/src/scene.ts`. Tạo `client/src/sellerSeats.ts`, `client/src/sellerSeats.test.ts`.

- [ ] **Step 1: `labels.ts` – kiểu nhãn và độ cao.** Thay toàn bộ phần `interface Slot …` và lớp `NameLabels` bằng:

```ts
/** self: chính mình · other: người khác · faded: người bán vắng (người ngồi tĩnh) · sign: bảng "Chủ sạp đang dạo chợ". */
export type LabelStyle = "self" | "other" | "faded" | "sign";

export interface LabelEntry {
  key: string;
  name: string;
  x: number;
  z: number;
  dist: number;
  self?: boolean;
  /** Độ cao tâm nhãn (mặc định 2.25 m, trên đầu người đứng). */
  y?: number;
  style?: LabelStyle;
}

const LABEL_Y = 2.25;

interface Slot { s: ReturnType<typeof makeCanvasSprite>; key: string | null; drawn: string }

export class NameLabels {
  private slots: Slot[] = [];
  constructor(scene: THREE.Scene, private max = 14, private radius = 22) {
    for (let i = 0; i < max; i++) {
      const s = makeCanvasSprite(256, 56);
      s.sprite.scale.set(1.9, 0.42, 1);
      scene.add(s.sprite);
      this.slots.push({ s, key: null, drawn: "" });
    }
  }

  /** people: danh sách đã có khoảng cách; selfKey luôn được hiển thị. */
  update(people: LabelEntry[]) {
    const near = people
      .filter((p) => p.self || p.dist < this.radius)
      .sort((a, b) => (a.self ? -1 : b.self ? 1 : a.dist - b.dist))
      .slice(0, this.max);
    const wanted = new Map(near.map((p) => [p.key, p]));

    // giữ slot của người vẫn còn gần (tránh vẽ lại canvas)
    for (const sl of this.slots) {
      if (sl.key && !wanted.has(sl.key)) { sl.key = null; sl.s.sprite.visible = false; }
    }
    for (const p of near) {
      let sl = this.slots.find((x) => x.key === p.key);
      if (!sl) { sl = this.slots.find((x) => x.key === null)!; sl.key = p.key; sl.drawn = ""; }
      const style: LabelStyle = p.style ?? (p.self ? "self" : "other");
      const sig = `${style}|${p.name}`;
      if (sl.drawn !== sig) { this.draw(sl, p.name, style); sl.drawn = sig; } // chữ đổi (vd. thêm "· Chủ sạp") → vẽ lại
      sl.s.sprite.visible = true;
      sl.s.sprite.position.set(p.x, p.y ?? LABEL_Y, p.z);
    }
  }

  private draw(sl: Slot, name: string, style: LabelStyle) {
    const { ctx: g, canvas, tex } = sl.s;
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.font = `600 ${style === "sign" ? 22 : 26}px "Be Vietnam Pro", system-ui, sans-serif`;
    const w = Math.min(canvas.width - 8, g.measureText(name).width + 28);
    const x = (canvas.width - w) / 2;
    roundRect(g, x, 8, w, 40, style === "sign" ? 8 : 20);
    g.fillStyle = { self: "rgba(58,160,255,0.95)", other: "rgba(28,52,96,0.88)", faded: "rgba(70,78,92,0.55)", sign: "rgba(242,179,61,0.95)" }[style];
    g.fill();
    g.strokeStyle = style === "sign" ? "rgba(120,80,20,0.9)" : style === "faded" ? "rgba(200,210,225,0.5)" : "rgba(140,200,255,0.9)";
    g.lineWidth = 2; g.stroke();
    g.fillStyle = style === "sign" ? "#3a2a10" : style === "faded" ? "rgba(255,255,255,0.75)" : "#fff";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(name, canvas.width / 2, 29, canvas.width - 30);
    tex.needsUpdate = true;
  }
}
```

  (`makeCanvasSprite`, `roundRect` và `ChatBubbles` giữ nguyên.)

- [ ] **Step 2: Viết test trước** – `client/src/sellerSeats.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { sanitizeLook } from "../../shared/config.ts";
import { AWAY_SUFFIX, SELLER_SUFFIX, fallbackLook, planKey, seatPlan } from "./sellerSeats.ts";

const LOOK = { hairStyle: 1, hairColor: 2, skin: 3, topType: 0, topColor: 4, pattern: 0, patternColor: 5, bottomType: 1, bottomColor: 6, shoeColor: 2 };
const stalls = [
  { id: 1, slot: 0, seller: { name: "Chị Ba", look: LOOK } },
  { id: 2, slot: 1, seller: { name: "Anh Tư", look: null } },
  { id: 3, slot: 2, seller: null },
  { id: 4, slot: 3, seller: { name: "Cô Năm", look: LOOK } },
];

describe("seatPlan", () => {
  it("vắng → người ngồi tĩnh (vắng); đang dạo → bảng; đang ngồi ngoài tầm nhìn → người ngồi tĩnh; trong tầm nhìn → không vẽ gì", () => {
    const pres: Record<number, number> = { 2: 1, 4: 2 };
    const plan = seatPlan({ stalls, presence: (id) => pres[id] ?? 0, seatedInView: new Set() });
    expect(plan.dolls.map((d) => [d.stallId, d.away])).toEqual([[1, true], [4, false]]);
    expect(plan.signs.map((s) => s.stallId)).toEqual([2]);
    expect(plan.dolls[0].look).toEqual(LOOK);

    const inView = seatPlan({ stalls, presence: (id) => pres[id] ?? 0, seatedInView: new Set([4]) });
    expect(inView.dolls.map((d) => d.stallId)).toEqual([1]);
  });

  it("sạp không có người bán thì không có gì; planKey đổi khi kế hoạch đổi", () => {
    const a = seatPlan({ stalls, presence: () => 0, seatedInView: new Set() });
    const b = seatPlan({ stalls, presence: (id) => (id === 1 ? 1 : 0), seatedInView: new Set() });
    expect(a.dolls.some((d) => d.stallId === 3)).toBe(false);
    expect(planKey(a)).not.toBe(planKey(b));
    expect(planKey(a)).toBe(planKey(seatPlan({ stalls, presence: () => 0, seatedInView: new Set() })));
  });

  it("fallbackLook: hợp lệ và cố định theo id sạp", () => {
    expect(sanitizeLook(fallbackLook(7))).toEqual(fallbackLook(7));
    expect(fallbackLook(7)).toEqual(fallbackLook(7));
    expect(fallbackLook(7)).not.toEqual(fallbackLook(8));
    expect(SELLER_SUFFIX).toBe(" · Chủ sạp");
    expect(AWAY_SUFFIX).toBe(" (vắng)");
  });
});
```

- [ ] **Step 3: Chạy, phải thất bại**

Run: `npx vitest run client/src/sellerSeats.test.ts`
Expected: FAIL vì không tìm thấy `./sellerSeats.ts`.

- [ ] **Step 4: Tạo `client/src/sellerSeats.ts`**

```ts
import { LOOK_KEYS, LOOK_LIMITS, POSE_SIT, PRESENCE_AWAY, PRESENCE_SEATED, type Look } from "../../shared/config.ts";
import type { CatalogStall } from "../../shared/catalog.ts";
import { SIT_DROP, seatPosition } from "../../shared/seat.ts";
import type { Avatar, AvatarSystem } from "./avatars.ts";
import type { LabelEntry } from "./labels.ts";

/**
 * Người bán không có mặt (hoặc ở ngoài tầm nhìn AOI) vẫn được vẽ đang ngồi trong sạp.
 * Người ngồi tĩnh là avatar bình thường trong AvatarSystem (không thêm draw call), chỉ không nhận dữ liệu mạng;
 * xa hơn 105 m thì AvatarSystem tự ẩn như mọi nhân vật khác.
 */

export const SELLER_SUFFIX = " · Chủ sạp";
export const AWAY_SUFFIX = " (vắng)";
export const AWAY_SIGN = "Chủ sạp đang dạo chợ";

export interface SeatDoll { stallId: number; slot: number; name: string; look: Look; away: boolean }
export interface SeatSign { stallId: number; slot: number }
export interface SeatPlan { dolls: SeatDoll[]; signs: SeatSign[] }
export interface SeatInputs {
  stalls: readonly Pick<CatalogStall, "id" | "slot" | "seller">[];
  /** presence của sạp (0 = vắng / không có khóa) */
  presence: (stallId: number) => number;
  /** Sạp có người bán thật đang ngồi và đang được vẽ (trong AOI, hoặc chính mình) */
  seatedInView: ReadonlySet<number>;
}

/** Trang phục cố định theo id sạp khi người bán chưa lưu trang phục: mọi client thấy giống nhau. */
export function fallbackLook(stallId: number): Look {
  const look = {} as Look;
  LOOK_KEYS.forEach((k, i) => { look[k] = (stallId * 7 + i * 13) % LOOK_LIMITS[k]; });
  look.pattern = 0;
  return look;
}

/** Bảng spec §8: 0 → người ngồi tĩnh "(vắng)"; 1 → ghế trống + bảng; 2 → người thật nếu thấy, không thì người ngồi tĩnh. */
export function seatPlan(i: SeatInputs): SeatPlan {
  const dolls: SeatDoll[] = [], signs: SeatSign[] = [];
  for (const st of i.stalls) {
    if (!st.seller) continue;
    const p = i.presence(st.id);
    if (p === PRESENCE_AWAY) { signs.push({ stallId: st.id, slot: st.slot }); continue; }
    if (p === PRESENCE_SEATED && i.seatedInView.has(st.id)) continue;
    dolls.push({
      stallId: st.id, slot: st.slot, name: st.seller.name,
      look: st.seller.look ?? fallbackLook(st.id), away: p !== PRESENCE_SEATED,
    });
  }
  return { dolls, signs };
}

export const planKey = (p: SeatPlan) => JSON.stringify(p);

interface Doll { avatar: Avatar; sig: string; d: SeatDoll }

export class SellerSeats {
  private dolls = new Map<number, Doll>();
  private signs: SeatSign[] = [];
  private key = "";

  constructor(private avatars: AvatarSystem) {}

  /** Áp kế hoạch mới; không đổi gì thì không làm gì (gọi 4 lần/giây). */
  sync(plan: SeatPlan) {
    const key = planKey(plan);
    if (key === this.key) return;
    this.key = key;
    const next = new Map(plan.dolls.map((d) => [d.stallId, d]));
    for (const [id, doll] of this.dolls) {
      const d = next.get(id);
      if (!d || JSON.stringify(d) !== doll.sig) { this.avatars.remove(doll.avatar); this.dolls.delete(id); }
    }
    for (const d of plan.dolls) {
      if (this.dolls.has(d.stallId) || !this.avatars.hasRoom()) continue; // hết chỗ: bỏ qua người ngồi tĩnh, không ném lỗi
      const seat = seatPosition(d.slot);
      const avatar = this.avatars.add(seat.x, seat.z, d.look);
      this.avatars.place(avatar, seat.x, seat.z);
      this.avatars.setPose(avatar, POSE_SIT, seat.yaw);
      this.dolls.set(d.stallId, { avatar, sig: JSON.stringify(d), d });
    }
    this.signs = plan.signs;
  }

  /** Nhãn cho người ngồi tĩnh và bảng "đang dạo" (dùng chung pool NameLabels). */
  labelEntries(cx: number, cz: number): LabelEntry[] {
    const out: LabelEntry[] = [];
    for (const { avatar, d } of this.dolls.values()) {
      out.push({
        key: `doll:${d.stallId}`, name: d.name + SELLER_SUFFIX + (d.away ? AWAY_SUFFIX : ""),
        x: avatar.x, z: avatar.z, dist: avatar.dist, y: 2.25 - SIT_DROP, style: d.away ? "faded" : "other",
      });
    }
    for (const s of this.signs) {
      const seat = seatPosition(s.slot);
      out.push({ key: `sign:${s.stallId}`, name: AWAY_SIGN, x: seat.x, z: seat.z, dist: Math.hypot(seat.x - cx, seat.z - cz), y: 1.5, style: "sign" });
    }
    return out;
  }

  /** Cho test tự động: sạp → "doll" | "doll-away" | "sign". */
  summary(): Record<number, string> {
    const out: Record<number, string> = {};
    for (const { d } of this.dolls.values()) out[d.stallId] = d.away ? "doll-away" : "doll";
    for (const s of this.signs) out[s.stallId] = "sign";
    return out;
  }
}
```

- [ ] **Step 5: Ghế đẩu trong `scene.ts`.**
  - Import: thêm `import { SEAT_TOP, seatPosition } from "../../shared/seat.ts";`
  - Trong khai báo các mảng `Xf[]` đầu phần "Sạp hàng", thêm `const stools: Xf[] = [];`
  - Trong vòng `for (const st of slots)`, ngay sau dòng `shelves.push(...)`, thêm:

```ts
    // Ghế đẩu cho người bán (bước 5): có người bán mới có ghế; người ngồi ở đây khi ngồi trong sạp.
    if (st.stall?.seller) {
      const seat = seatPosition(st.slot);
      stools.push({ p: [seat.x, SEAT_TOP / 2, seat.z], s: [1, SEAT_TOP, 1] });
    }
```

  - Sau dòng `add(instanced(box, lambert(0xa47a4f), shelves));`, thêm:

```ts
  add(instanced(new THREE.CylinderGeometry(0.22, 0.18, 1, 8), lambert(0x8a5a2b), stools)); // +1 draw call, luôn hiện
```

  Không gọi `rand()` thêm, nên cây/chậu/đèn giữ nguyên chỗ.

- [ ] **Step 6: Chạy test**

Run: `npx vitest run client/src && npm run typecheck`
Expected: PASS, sạch. (`main.ts` vẫn gọi `labels.update(people)` với mảng không khai kiểu; nếu typecheck báo lỗi ở đó thì khai `const people: LabelEntry[] = [];` và import `type LabelEntry` từ `./labels.ts` ngay trong bước này.)

- [ ] **Step 7: Commit**

```bash
git add client/src/labels.ts client/src/sellerSeats.ts client/src/sellerSeats.test.ts client/src/scene.ts
git commit -m "Người ngồi tĩnh ở sạp vắng, bảng 'Chủ sạp đang dạo chợ', nhãn có kiểu, ghế đẩu cho sạp có người bán"
```

---

### Task 8: Nối vào `main.ts`, HUD

**Files:** Sửa `client/src/main.ts`, `client/index.html`, `client/src/style.css`.

- [ ] **Step 1: Import.**
  - Trong import từ `../../shared/config.ts`, thêm `JOIN_REPLACED, MSG_REPLACED, NO_STALL, POSE_SIT, POSE_STAND`.
  - Đổi `import { ChatBubbles, NameLabels } from "./labels.ts";` thành `import { ChatBubbles, NameLabels, type LabelEntry } from "./labels.ts";`
  - Thêm sau import `uiLock`:

```ts
import { SIT_DROP, SIT_RANGE, counterFrontMid, seatYawForX } from "../../shared/seat.ts";
import { SELLER_SUFFIX, SellerSeats, seatPlan } from "./sellerSeats.ts";
```

- [ ] **Step 2: Đối tượng và trạng thái.**
  - Ngay sau `const bubbles = new ChatBubbles(scene);`, thêm `const sellerSeats = new SellerSeats(avatars);`
  - Đổi `interface Remote { key: string; name: string; state: any; avatar: Avatar }` thành:

```ts
interface Remote {
  key: string; name: string; state: any; avatar: Avatar;
  /** Tới lúc này thì đặt thẳng vị trí (vừa ngồi/đứng: nhảy qua quầy, không được nội suy xuyên quầy). */
  snapUntil: number;
}
```

  và trong `cb.onAdd("players", …)`, đổi `remotes.set(key, { key, name: p.name, state: p, avatar: a });` thành `remotes.set(key, { key, name: p.name, state: p, avatar: a, snapUntil: 0 });`.
  - Ngay sau `let pingMs = NaN;`, thêm:

```ts
// ---------- Người bán: ngồi trong sạp ----------
/** Sạp của mình theo server (Player.stall); NO_STALL = không có sạp. */
let myStall = NO_STALL;
/** Đang ngồi: đổi khi nhận "correct" kèm pose (server quyết định). */
let sitting = false;
let lastSeatReq = 0;
let lastCorrectT = 0;
const MOVE_KEYS = ["w", "s", "a", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"];

function setSitting(v: boolean) {
  sitting = v;
  if (me) avatars.setPose(me, v ? POSE_SIT : POSE_STAND, seatYawForX(my.x));
  renderSeatBtn();
}
/** Gửi sit/stand, tối đa 1 lần mỗi 0.4 s (giữ phím đi thì không gửi dồn). */
function requestSeat(kind: "sit" | "stand") {
  const now = performance.now();
  if (!room || now - lastSeatReq < 400) return;
  lastSeatReq = now;
  room.send(kind);
}
/** Đứng cách mép trước quầy sạp mình ≤ 3 m (server cho tới 3.5 m). */
function canSitHere(): boolean {
  if (sitting || myStall < 0 || !me) return false;
  const slot = catalog.stalls.find((s) => s.id === myStall)?.slot;
  if (slot === undefined) return false;
  const c = counterFrontMid(slot);
  return Math.hypot(my.x - c.x, my.z - c.z) <= SIT_RANGE;
}
let seatBtnState = "";
function renderSeatBtn() {
  const s = !me || customizing ? "" : sitting ? "stand" : canSitHere() ? "sit" : "";
  if (s === seatBtnState) return;
  seatBtnState = s;
  $("seatBtn").classList.toggle("hidden", !s);
  $("seatBtn").textContent = s === "stand" ? "Đứng dậy (E)" : "Ngồi vào sạp (E)";
}
$("seatBtn").addEventListener("click", () => requestSeat(sitting ? "stand" : "sit"));

/**
 * 4 lần/giây: theo dõi sạp của mình (admin có thể gán/gỡ lúc đang chơi), tự sửa tư thế nếu lỡ mất "correct",
 * cập nhật người ngồi tĩnh theo presence và theo người bán thật đang thấy, cập nhật nút Ngồi.
 */
let lastSeatTick = 0;
function seatTick(now: number) {
  const st = room?.state.players.get(myKey);
  if (st) {
    if (st.stall !== myStall) {
      myStall = st.stall;
      if (meInfo) void loadMe().then(renderUserBox); // nút Quản lý sạp theo quyền mới
    }
    if ((st.pose === POSE_SIT) !== sitting && now - lastCorrectT > 1000) {
      my.x = st.x / POS_SCALE; my.z = st.z / POS_SCALE;
      setSitting(st.pose === POSE_SIT);
    }
  }
  const seatedInView = new Set<number>();
  for (const r of remotes.values()) if (r.state.pose === POSE_SIT && r.state.stall >= 0) seatedInView.add(r.state.stall);
  if (sitting && myStall >= 0) seatedInView.add(myStall);
  const presence = room?.state.presence;
  sellerSeats.sync(seatPlan({ stalls: catalog.stalls, presence: (id) => presence?.get(String(id)) ?? 0, seatedInView }));
  renderSeatBtn();
}
const sellerLabel = (name: string, stall: number) => (stall >= 0 ? name + SELLER_SUFFIX : name);
```

- [ ] **Step 3: Vào phòng.** Trong `join()`:
  - Ngay sau khối `if (authEnabled()) { … }`, thêm:

```ts
  // Chỉ khi chạy Vite dev: ?devToken=… để thử người bán với server demo (npm run demo:presence).
  // Bản build bỏ hẳn nhánh này; server thật vẫn kiểm tra token như JWT bình thường.
  if (import.meta.env.DEV && !opts.token) {
    const dt = new URLSearchParams(location.search).get("devToken");
    if (dt) opts.token = dt;
  }
```

  - Trong `cb.onAdd("players", …)`, nhánh `if (key === myKey) {`, thêm sau `myName = p.name || myName;`:

```ts
      myStall = p.stall ?? NO_STALL;
      sitting = false;
```

  - Thay dòng `room.onMessage("correct", (m: CorrectMsg) => { my.x = m.x; my.z = m.z; });` bằng:

```ts
  room.onMessage("correct", (m: CorrectMsg) => {
    my.x = m.x; my.z = m.z;
    lastCorrectT = performance.now();
    if (m.pose !== undefined) setSitting(m.pose === POSE_SIT); // ngồi/đứng: vị trí và tư thế đổi cùng lúc
  });
  room.onMessage("sitDenied", (reason: string) => note(reason));
```

  - Thay khối `room.onLeave(() => { if (room !== thisRoom) return; resetWorld(); void rejoin(); });` bằng:

```ts
  room.onLeave((code: number) => {
    if (room !== thisRoom) return;
    resetWorld();
    // Cùng tài khoản người bán vừa vào chợ ở tab khác: không tự vào lại (sẽ giành qua giành lại).
    if (code === JOIN_REPLACED) { setConn("bad", MSG_REPLACED); showJoin("replaced"); return; }
    void rejoin();
  });
```

  - Trong `resetWorld()`, thêm trước `room = null;`:

```ts
  sitting = false;
  myStall = NO_STALL;
  renderSeatBtn();
```

- [ ] **Step 4: Thẻ "Vào chợ" cho trường hợp tab khác.**
  - Đổi `type JoinView = "guest" | "checking" | "login" | "blocked" | "confirm" | "joining";` thành thêm `| "replaced"`, và thêm vào comment phía trên: ` * replaced: tài khoản người bán vừa vào chợ ở tab khác → mời vào lại ở tab này.`
  - Trong `showJoin`, thêm `replaced: MSG_REPLACED,` vào object `status`; thay hai dòng `$("joinBtn").textContent = …` và `$("joinBtn").classList.toggle("hidden", !askName);` bằng:

```ts
  $("joinBtn").textContent = view === "confirm" ? "Vào chợ" : view === "replaced" ? "Vào chợ ở tab này" : "Đi dạo";
  $("joinBtn").classList.toggle("hidden", !askName && view !== "replaced");
```

  - Trong listener `submit` của `#joinForm`, ngay sau `e.preventDefault();` thêm:

```ts
  if (joinView === "replaced") { void startJoin(); return; } // vào lại ở tab này (tab kia sẽ bị ngắt)
```

  - Trong `startJoin`, đổi dòng `showJoin(view === "guest" ? "guest" : "confirm", …)` thành `showJoin(view === "guest" ? "guest" : view === "replaced" ? "replaced" : "confirm", "Không kết nối được server. Thử tải lại trang sau ít phút.");`

- [ ] **Step 5: Phím E.** Trong listener `keydown`, ngay sau dòng `if (e.key === "Enter") { … }`, thêm:

```ts
  if (e.key.toLowerCase() === "e") {
    if (!e.repeat) { if (sitting) requestSeat("stand"); else if (canSitHere()) requestSeat("sit"); }
    return;
  }
```

- [ ] **Step 6: Vòng lặp – chính mình.** Trong `frame`, đổi `} else if (me) {` (nhánh di chuyển) thành hai nhánh:

```ts
  } else if (me && sitting) {
    // Ngồi: không tự đi, không gửi move. Bấm phím đi hoặc chạm mặt đất → xin đứng dậy;
    // server đặt nhân vật ra mép lối đi rồi nhân vật đi tiếp (phím vẫn giữ / moveTarget vẫn còn).
    if (moveTarget || MOVE_KEYS.some((k) => keys.has(k))) requestSeat("stand");
    avatars.moveTo(me, my.x, my.z, dt); // tư thế ngồi: đặt thẳng vào ghế
  } else if (me) {
```

  (phần thân nhánh `else if (me)` cũ giữ nguyên.)

- [ ] **Step 7: Vòng lặp – người khác.** Thay vòng `for (const r of remotes.values()) { … avatars.moveTo(r.avatar, x, z, dt); }` ở mục 2 bằng:

```ts
  for (const r of remotes.values()) {
    const pose = r.state.pose ?? POSE_STAND;
    if (pose !== r.avatar.pose) {
      avatars.setPose(r.avatar, pose, seatYawForX(r.state.x / POS_SCALE));
      r.snapUntil = now + INTERP_DELAY_MS + 150;
    }
    // Ngồi hoặc vừa đổi tư thế: dùng vị trí thô và đặt thẳng (nội suy sẽ kéo nhân vật xuyên qua quầy).
    const snap = pose === POSE_SIT || now < r.snapUntil;
    const raw = snap || !predict;
    const x = (raw ? r.state.x : predict.value(r.state, "x")) / POS_SCALE;
    const z = (raw ? r.state.z : predict.value(r.state, "z")) / POS_SCALE;
    if (snap) avatars.place(r.avatar, x, z);
    else avatars.moveTo(r.avatar, x, z, dt);
  }
```

- [ ] **Step 8: Camera khi ngồi.** Ở mục 3, đổi `} else {` (camera bám sau lưng) thành:

```ts
  } else if (sitting && me) {
    // Ngồi: camera đứng ngoài lối đi nhìn vào người bán, thấp hơn biển tên sạp (biển treo ở 1.9–3.0 m).
    const s = Math.sign(my.x) || 1;
    camPos.set(my.x - s * 5, 2.0, my.z);
    camera.position.lerp(camPos, 1 - Math.exp(-6 * dt));
    lookAt.set(my.x, 1.2, my.z);
    camera.lookAt(lookAt);
  } else {
```

- [ ] **Step 9: Nhãn.** Thay khối mục 4 từ `const people = [];` tới `labels.update(customizing ? [] : people);` bằng:

```ts
  if (now - lastSeatTick > 250) { lastSeatTick = now; seatTick(now); }
  const seatedY = 2.25 - SIT_DROP;
  const people: LabelEntry[] = [];
  if (me && !customizing) {
    people.push({ key: myKey, name: sellerLabel(myName, myStall), x: me.x, z: me.z, dist: 0, self: true, y: sitting ? seatedY : undefined });
  }
  for (const r of remotes.values()) {
    people.push({
      key: r.key, name: sellerLabel(r.name, r.state.stall ?? NO_STALL), x: r.avatar.x, z: r.avatar.z, dist: r.avatar.dist,
      y: r.avatar.pose === POSE_SIT ? seatedY : undefined,
    });
  }
  people.push(...sellerSeats.labelEntries(my.x, my.z));
  labels.update(customizing ? [] : people);
```

- [ ] **Step 10: `__game` cho test tự động.** Thêm vào object `__game` (sau `pickPoint`):

```ts
  get sitting() { return sitting; },
  get myStall() { return myStall; },
  /** presence đã đồng bộ: { "id sạp": 1 | 2 } */
  get presence() { return room ? Object.fromEntries(room.state.presence.entries()) : {}; },
  /** Người ngồi tĩnh / bảng đang dạo: { id sạp: "doll" | "doll-away" | "sign" } */
  get seats() { return sellerSeats.summary(); },
  get seatButton() { return seatBtnState; },
  sit: () => requestSeat("sit"),
  stand: () => requestSeat("stand"),
```

- [ ] **Step 11: HUD.**
  - `client/index.html`: ngay sau dòng `<div class="where">…</div>`, thêm:

```html
  <button type="button" class="seat-btn hidden" id="seatBtn">Ngồi vào sạp (E)</button>
```

  và trong `#hint`, thêm ` · E: ngồi/đứng ở sạp của bạn` vào cuối nội dung.
  - `client/src/style.css`: thêm cuối file:

```css
/* Nút ngồi vào / đứng dậy khỏi sạp (chỉ người bán, khi đứng gần quầy sạp mình hoặc đang ngồi) */
.seat-btn { position: fixed; left: 50%; bottom: 76px; transform: translateX(-50%); z-index: 6; padding: 10px 18px; border: 0; border-radius: 999px; background: #3aa0ff; color: #fff; font: 600 15px "Be Vietnam Pro", system-ui, sans-serif; box-shadow: 0 4px 14px rgba(0, 0, 0, .18); cursor: pointer; }
body.customizing .seat-btn { display: none; }
```

  Kiểm tra ở Task 11 rằng nút không đè ô chat ở màn 375 px; nếu đè thì tăng `bottom`.

- [ ] **Step 12: Kiểm tra**

Run: `npx vitest run && npm run typecheck && npm run build`
Expected: PASS, sạch. `grep -c devToken client/dist/assets/*.js` in toàn số 0 (nhánh DEV đã bị bỏ khi build).

- [ ] **Step 13: Commit**

```bash
git add client/src/main.ts client/index.html client/src/style.css
git commit -m "Chợ 3D: người bán ngồi/đứng (nút + phím E), camera khi ngồi, người ngồi tĩnh, nhãn '· Chủ sạp', báo vào ở tab khác"
```

---

### Task 9: Server demo để thử trên trình duyệt (không cần Google, không cần DB)

**Files:** Tạo `server/dev/presenceDemo.ts`. Sửa `package.json`.

- [ ] **Step 1: Tạo `server/dev/presenceDemo.ts`**

```ts
/**
 * Server demo cho bước 5 (KHÔNG dùng trên Render): room thật + catalog cố định + đăng nhập giả.
 *   npm run demo:presence   (cổng 2567)   +   npm run client   (Vite 5173)
 *   http://localhost:5173/?name=Khach                 → khách xem ba trạng thái người bán
 *   http://localhost:5173/?name=A&devToken=demo-a     → làm người bán sạp A01 (ngồi/đứng, tab thứ hai)
 * Bot "demo-b" (sạp B01) lặp lại: ngồi 15 s → đứng (đang dạo) 15 s → rời chợ (vắng) 15 s.
 * Sạp A03 (demo-c) luôn vắng. Có thể chạy `npm run bots` vào server này để đo băng thông.
 */
import { Client } from "@colyseus/sdk";
import { ROOM_NAME, SERVER_PORT, type Look } from "../../shared/config.ts";
import type { Catalog } from "../../shared/catalog.ts";
import { apiFallbacks, publicRoutes } from "../api/public.ts";
import { CatalogStore } from "../catalog.ts";
import { startRoomServer } from "../test/roomServer.ts";

const LOOK_A: Look = { hairStyle: 1, hairColor: 2, skin: 1, topType: 1, topColor: 10, pattern: 4, patternColor: 0, bottomType: 0, bottomColor: 8, shoeColor: 3 };
const LOOK_C: Look = { hairStyle: 4, hairColor: 0, skin: 3, topType: 0, topColor: 5, pattern: 1, patternColor: 0, bottomType: 1, bottomColor: 1, shoeColor: 1 };

const catalog: Catalog = {
  rows: 12,
  stalls: [
    { id: 1, slot: 0, name: "SẠP CHỊ BA", awningColor: 0, seller: { name: "Chị Ba", look: LOOK_A }, bannerUrl: null, counter: [], version: 1 },
    { id: 2, slot: 1, name: "SẠP BOT B", awningColor: 1, seller: { name: "Bot B", look: null }, bannerUrl: null, counter: [], version: 1 },
    { id: 3, slot: 4, name: "SẠP CHÚ TƯ", awningColor: 2, seller: { name: "Chú Tư", look: LOOK_C }, bannerUrl: null, counter: [], version: 1 },
    { id: 4, slot: 3, name: "CHƯA CÓ NGƯỜI BÁN", awningColor: 3, seller: null, bannerUrl: null, counter: [], version: 1 },
  ],
};

const store = new CatalogStore(async () => catalog);
await store.start();
await startRoomServer({
  port: Number(process.env.PORT ?? SERVER_PORT),
  users: [
    { token: "demo-a", userId: "u-a", name: "Chị Ba", stallId: 1, look: LOOK_A },
    { token: "demo-b", userId: "u-b", name: "Bot B", stallId: 2 },
    { token: "demo-c", userId: "u-c", name: "Chú Tư", stallId: 3, look: LOOK_C },
  ],
  owners: new Map([[1, { slot: 0, userId: "u-a" }], [2, { slot: 1, userId: "u-b" }], [3, { slot: 4, userId: "u-c" }]]),
  express: (app) => {
    publicRoutes(app, { auth: null, catalog: store, sql: null, config: { supabaseUrl: "", supabaseAnonKey: "", imageBaseUrl: "" } });
    apiFallbacks(app);
  },
});
console.log(`[demo] Server demo người bán đang chạy trên cổng ${process.env.PORT ?? SERVER_PORT}`);

// Bot người bán sạp B01: vào ở mép lối đi trước quầy (cách mép quầy 0.8 m) rồi lặp chu kỳ.
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
for (;;) {
  try {
    const room = await new Client(`ws://localhost:${process.env.PORT ?? SERVER_PORT}`)
      .joinOrCreate(ROOM_NAME, { token: "demo-b", x: 6.2, z: 0 });
    room.onMessage("*", () => {});
    await wait(1000);
    room.send("sit"); console.log("[demo] Bot B: ngồi");
    await wait(15_000);
    room.send("stand"); console.log("[demo] Bot B: đứng dậy (đang dạo)");
    await wait(15_000);
    await room.leave(); console.log("[demo] Bot B: rời chợ (vắng)");
  } catch (e) {
    console.warn("[demo] Bot B lỗi:", (e as Error).message);
  }
  await wait(15_000);
}
```

  Nếu SDK không nhận `room.onMessage("*", …)`, thay bằng đăng ký riêng `correct`, `pong`, `chat`, `catalog`, `sitDenied` với hàm rỗng (để SDK không cảnh báo message chưa đăng ký).

- [ ] **Step 2: Script.** Trong `package.json`, thêm vào `scripts` sau `"db:seed"`: `"demo:presence": "tsx server/dev/presenceDemo.ts"` (nhớ thêm dấu phẩy cho dòng trước).

- [ ] **Step 3: Chạy thử nhanh**

Run: `timeout 8 npm run demo:presence; true`
Expected: in `[demo] Server demo người bán đang chạy trên cổng 2567` và `[demo] Bot B: ngồi`, không có stack trace. (Không chạy cùng lúc với `npm run dev` vì trùng cổng 2567.)

- [ ] **Step 4: Typecheck và commit**

Run: `npm run typecheck`
Expected: sạch.

```bash
git add server/dev/presenceDemo.ts package.json
git commit -m "Server demo người bán (đăng nhập giả, catalog cố định, bot ngồi/đứng/rời) để thử trên trình duyệt"
```

---

### Task 10: Tài liệu

**Files:** Sửa `README.md`

- [ ] **Step 1: Mục mới.** Thêm ngay sau mục `### Người mua: xem hàng trong chợ` (trước `## Cấu trúc`):

```markdown
### Người bán trong chợ

- **Ngồi vào sạp:** người bán đứng cách mép trước quầy sạp mình ≤ 3 m thì thấy nút **Ngồi vào sạp (E)**. Bấm nút hoặc phím E: nhân vật ngồi lên ghế sau quầy, quay mặt ra lối đi, camera chuyển ra lối đi nhìn vào. Bấm phím di chuyển, chạm mặt đất hoặc E lần nữa để đứng dậy ở mép lối đi trước sạp. Đang ngồi vẫn chat và bấm món trên quầy được.
- **Server quyết định vị trí:** client chỉ gửi `sit`/`stand`. Server kiểm tra sạp có đúng của người gửi không (theo catalog mới nhất) và khoảng cách ≤ 3.5 m, rồi tự đặt ghế (ngoài vùng đi được) và gửi `correct` kèm tư thế. Khi đang ngồi, server bỏ qua `move`.
- **Người khác thấy gì** (`presence`, gửi cho mọi người, vài byte mỗi lần đổi):

  | Trạng thái người bán | Người khác thấy |
  |---|---|
  | Không trong chợ | Người ngồi tĩnh trong sạp (trang phục của người bán), nhãn mờ "Tên · Chủ sạp (vắng)" |
  | Trong chợ, không ngồi | Ghế trống và bảng "Chủ sạp đang dạo chợ" |
  | Đang ngồi | Nhân vật thật đang ngồi; nếu ở ngoài tầm nhìn AOI thì người ngồi tĩnh, không có "(vắng)" |

- Nhãn tên người bán có thêm "· Chủ sạp".
- **Mở tab thứ hai:** tab cũ bị ngắt, hiện "Bạn đã vào chợ ở tab khác" và nút **Vào chợ ở tab này**.
- **Admin đổi người bán của sạp:** người bán cũ đang trong chợ trở thành người thường ngay (đang ngồi thì đứng dậy), không bị ngắt kết nối. Người được gán sạp trong lúc đang ở chợ có sạp ngay, không cần vào lại.
- **Chi phí:** người ngồi tĩnh dùng chung các InstancedMesh của nhân vật (không thêm draw call). Ghế đẩu thêm 1 draw call. Bảng "đang dạo" dùng chung pool nhãn tên.
- **Thử không cần Google:** `npm run demo:presence` (server demo, cổng 2567, không DB) và `npm run client`. Mở `http://localhost:5173/?name=Khach` để xem ba trạng thái (bot sạp B01 ngồi/đứng/rời theo chu kỳ 15 giây), hoặc `?name=A&devToken=demo-a` để làm người bán sạp A01. `devToken` chỉ có tác dụng khi chạy Vite dev.
```

- [ ] **Step 2: Cấu trúc.** Trong khối `## Cấu trúc`:
  - Đổi dòng `schema.ts` thành `  schema.ts            state: players (lọc theo StateView), online, presence; Player { name, x, z: int16, look, stall, pose }`
  - Đổi dòng `MarketRoom.ts` thành `  MarketRoom.ts        vị trí + kiểm tra tốc độ/biên, AOI, chat theo bán kính, trang phục, reconnect, người bán ngồi/đứng`
  - Thêm dưới dòng `MarketRoom.ts`: `  presence.ts          presence người bán, kiểm tra ngồi (hàm thuần)`
  - Thêm dưới dòng `shared/catalog.ts`: `shared/seat.ts         vị trí ghế người bán, chỗ đứng dậy, khoảng cách ngồi`
  - Thêm dòng `  dev/presenceDemo.ts  server demo người bán (đăng nhập giả), chỉ để thử trên máy dev` trong nhóm `server/`.
  - Nếu khối có liệt kê file client, thêm `src/sellerSeats.ts   người ngồi tĩnh ở sạp vắng, bảng "đang dạo"`.

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "Tài liệu: người bán trong chợ (ngồi/đứng, presence, tab khác, server demo)"
```

---

### Task 11: Kiểm tra tổng thể

**Files:** không tạo mới. Chỉ sửa nếu phát hiện lỗi; sửa thì commit riêng, nêu rõ lỗi.

- [ ] **Step 1: Toàn bộ test, typecheck, build**

Run: `npx vitest run && npm run typecheck && npm run build && (grep -l devToken client/dist/assets/*.js || echo "build không có devToken")`
Expected: tất cả PASS, sạch, in `build không có devToken`.

- [ ] **Step 2: Trình duyệt với server demo** (Chrome DevTools MCP). Hai terminal: `npm run demo:presence` và `npm run client`.
  1. **Khách, ba trạng thái.** `new_page` `http://localhost:5173/?name=Khach`. Chờ `__game.myPos`.
     - `evaluate_script`: `__game.goTo(-4, 13)` (trước sạp A03, `stallIdAt("A03")` = 3), chờ 3 giây. `__game.seats[3]` = `"doll-away"`. Chụp ảnh: người ngồi trên ghế sau quầy, chỉ thấy vai và đầu trên mặt quầy, nhãn mờ "Chú Tư · Chủ sạp (vắng)".
     - `__game.goTo(3, 0)` (trước B01). Theo dõi `__game.presence["2"]` qua một chu kỳ 45 giây (`wait_for`/`evaluate_script` mỗi vài giây):
       - khi là `2`: `__game.seats[2]` là `undefined` (bot thật đang ngồi, trong AOI). Chụp ảnh: nhân vật ngồi, nhãn "Bot B · Chủ sạp".
       - khi là `1`: `__game.seats[2] === "sign"`. Chụp ảnh: ghế trống + bảng vàng "Chủ sạp đang dạo chợ".
       - khi không có khóa: `__game.seats[2] === "doll-away"`.
     - Đi xa khỏi AOI nhưng vẫn trong 105 m: `__game.goTo(0, 60)`, chờ tới lúc `presence["2"] === 2`. `__game.seats[2] === "doll"` (người ngồi tĩnh, không "(vắng)").
     - Ngồi/đứng của bot không làm nhân vật trượt xuyên quầy: quay `screencast` vài giây quanh lúc bot đứng dậy, hoặc chụp liên tiếp 3 ảnh.
  2. **Người bán.** `new_page` `http://localhost:5173/?name=A&devToken=demo-a`. `__game.myStall === 1`; nhãn của mình "A… · Chủ sạp" (tên lấy từ tài khoản giả: "Chị Ba · Chủ sạp").
     - `__game.goTo(-6, 0)`, chờ 2 giây: `__game.seatButton === "sit"`, nút hiện ở HUD. `press_key` `e`. Sau ≤ 0.5 giây: `__game.sitting === true`, `__game.myPos.x ≈ -8.75`, `__game.presence["1"] === 2`. Chụp ảnh góc camera khi ngồi: thấy người bán sau quầy, không bị biển tên che.
     - Trang khách (trang 1): `__game.seats[1]` là `undefined` khi đứng gần (thấy nhân vật thật), nhân vật ngồi đúng ghế.
     - Trang người bán: `press_key` `w` → `__game.sitting === false`, `__game.myPos.x ≈ -6.2`, nhân vật đi tiếp về phía trước. `presence["1"] === 1`, trang khách thấy bảng "đang dạo".
     - Bấm nút "Ngồi vào sạp" bằng `click` (không dùng phím) → ngồi. Bấm mặt đất ở lối đi → đứng dậy rồi đi tới điểm đó.
     - Đi xa quầy (`goTo(-4, 20)`): nút ẩn. Gửi thẳng `__game.sit()` → khung chat có dòng "Hãy đến gần quầy sạp của bạn rồi ngồi".
     - Mở popup món trên quầy khi đang ngồi (bước 4) → popup mở, nhân vật vẫn ngồi; E bị khóa khi popup mở.
  3. **Tab thứ hai.** `new_page` `…/?name=A&devToken=demo-a` lần nữa. Trang người bán cũ hiện thẻ "Bạn đã vào chợ ở tab khác" và nút "Vào chợ ở tab này"; `list_console_messages` không có lỗi; không tự vào lại sau 15 giây. Bấm nút đó → trang mới nhất lại bị ngắt với cùng thông báo.
  4. **Hiệu năng.** Trang khách: ghi `__perf.drawCalls` ở chất lượng Cao. So với bước 4 trên cùng cảnh: chỉ +1 (ghế đẩu). `__perf.fps` ≥ 55. Chạy `npm run bots -- --count 100 --duration 30` vào server demo trong lúc trang khách mở: FPS vẫn đạt, tổng KB/s mỗi bot trong báo cáo của bot không khác lần chạy không có bot người bán quá 5%.
  5. **Màn hẹp.** `resize_page` 375×740 ở trang người bán đứng gần quầy: nút "Ngồi vào sạp (E)" không đè ô chat, không tràn màn hình. Chụp ảnh.

- [ ] **Step 3: Server thật, không Supabase** — `DATABASE_URL=postgres://postgres:test@localhost:54329/postgres npm run dev`, mở `http://localhost:5173/?name=T`:
  - Chợ chạy như trước; các sạp có người bán (seed + `seller_id`, nếu DB test có) hiện người ngồi tĩnh "(vắng)"; sạp chưa có người bán không có ghế.
  - Log server không có lỗi; `npm run bots -- --count 50 --duration 20` (server không cấu hình Supabase nên bot vào như khách) chạy như trước.

- [ ] **Step 4: Supabase thật – người dùng tự thử** (cần đăng nhập Google bằng tài khoản người bán, agent không làm được). Đưa người dùng danh sách:
  1. Đăng nhập tài khoản đã được gán sạp, vào chợ: nhãn của bạn có "· Chủ sạp".
  2. Đi tới trước quầy sạp mình: nút **Ngồi vào sạp (E)** hiện. Bấm E: ngồi vào ghế. Bấm W: đứng dậy ở mép lối đi.
  3. Ở máy/trình duyệt khác (tài khoản khác): thấy ba trạng thái vắng / đang dạo / đang ngồi đúng như bảng trong README.
  4. Mở tab thứ hai bằng cùng tài khoản người bán: tab đầu báo "Bạn đã vào chợ ở tab khác".
  5. Trong `/admin/`, đổi email người bán của sạp sang người khác trong lúc người bán cũ đang ngồi: người bán cũ đứng dậy, mất "· Chủ sạp", nút Quản lý sạp biến mất; sạp hiện người ngồi tĩnh của người bán mới.

- [ ] **Step 5: Commit (chỉ khi có sửa)**

```bash
git add <các file đã sửa>
git commit -m "Sửa lỗi phát hiện khi kiểm tra tổng thể bước 5: <mô tả ngắn>"
```

---

## Tự rà soát (đã làm khi viết)

- **Phủ spec §8 và bước 5:**
  - Schema `stall`/`pose`/`presence` (không `.view()`): Task 2.
  - `onAuth` đã có từ bước 1 (`JoinIdentity`); `onJoin` gán `stall` theo `stallId`: Task 4.
  - Ngồi/đứng: kiểm tra sạp và ≤ 3.5 m, ghế do server tính, `correct`, bỏ qua `move` khi ngồi, chỗ đứng dậy trong `BOUNDS`, chỉ hai bước chuyển này bỏ qua kiểm tra biên/tốc độ: Task 1, 2, 4; test ở Task 2 và 5.
  - Nút "Ngồi vào sạp (E)" khi ≤ 3 m, đứng dậy khi bấm phím đi: Task 8.
  - Bảng hiển thị theo presence (0 / 1 / 2 trong và ngoài AOI): Task 7 (`seatPlan`, có test), Task 8, kiểm tra trình duyệt Task 11.
  - Người ngồi tĩnh là avatar trong `AvatarSystem`, ẩn quá 105 m như người khác: Task 7 (dùng `avatars.add`, `update` tự ẩn).
  - Tư thế ngồi chỉ đổi ma trận: Task 6 (có test hình học).
  - Nhãn "· Chủ sạp": Task 8.
  - Tab thứ hai ngắt tab cũ: Task 4, test Task 5, client Task 8.
  - Chat không đổi: handler `chat` không đụng tới; lọc 14 m dùng `tracks` (ghế cách lối đi ~3 m nên người bán ngồi vẫn chat với người đứng trước sạp).
  - Bot `--sellers`: ghi trong "Khác spec", thay bằng test `Encoder` + `npm run bots` vào server demo.
- **Băng thông:** đã chạy thử `Encoder` (`@colyseus/schema` 5.0.52) trên bản sao schema: đổi giá trị 5 byte, xóa khóa 4 byte, gán lại giá trị cũ 0 byte, `t.int16().default(-1)` hoạt động. Test Task 2 khóa các con số này (≤ 8 byte). Không có gì gửi theo tick.
- **Colyseus đã đối chiếu với `node_modules`:**
  - `client.leave(code)` (ws-transport) đóng socket; `_onLeave` gọi `onDrop` với mã khác 4000; `onDrop` trả về mà không gọi `allowReconnection` thì `_onAfterLeave` gọi `onLeave`.
  - `allowReconnection` trả `Deferred` có `reject`; hết giờ cũng gọi `reject(false)`, nên hủy chỗ bằng `reject(false)` đi đúng đường cũ.
  - `this.clients.getById` có trong `ClientArray`.
  - SDK: chỉ mã 1001/1005/1006/4010 tự kết nối lại; mã khác (4409) đi vào `onLeave(code)`.
- **Nhất quán tên:** `NO_STALL`, `POSE_STAND`, `POSE_SIT`, `PRESENCE_AWAY`, `PRESENCE_SEATED`, `JOIN_REPLACED`, `MSG_REPLACED`, `STALL_WIDTH`, `STALL_DEPTH`, `SEAT_INSET`, `SEAT_TOP`, `SIT_DROP`, `SIT_RANGE`, `SIT_RANGE_SERVER`, `counterFrontMid`, `seatPosition`, `standPosition`, `nearCounter`, `seatYawForX`, `computePresence`, `applyPresence`, `checkSit`, `ownedStall`, `StallOwner`, `setStallOwners`, `loadCatalogAndOwners`, `startRoomServer`, `fakeAuth`, `seatPlan`, `planKey`, `fallbackLook`, `SellerSeats`, `LabelEntry`, `LabelStyle`. Tên bước 4 giữ nguyên (`STALL_W`, `STALL_D`, `pickables`, `uiLocked`).
- **Rà placeholder:** không có TBD. Phần cần người dùng tự làm là thử với tài khoản Google thật (Task 11 Step 4).
- **Rủi ro còn lại:**
  - `AvatarSystem` trong vitest (môi trường node) dựa vào việc `three` và `three/addons` nạp được không cần DOM. Nếu không, Task 6 chuyển phần hình học sang kiểm tra trên trình duyệt (đã ghi trong Task 6 Step 2).
  - `server.gracefullyShutdown(false)` trong test tích hợp: nếu treo, đặt timeout cho `afterAll`. Test dùng cổng cố định 25681.
  - Tranh chấp khi người bán vừa được nối sạp lúc đăng nhập lần đầu: một lần nạp catalog bắt đầu **trước** khi nối có thể xong **sau** khi họ vào phòng, `syncSellers` tạm đặt `stall = -1`; lần nạp xếp hàng ngay sau đó (`CatalogStore.reload` luôn có một lần nạp bắt đầu sau lời gọi) đặt lại đúng. Người dùng có thể thấy nút Ngồi ẩn trong chưa tới 1 giây.
  - Ghế người bán ở |x| = 8.75 nằm ngoài vùng AOI tính theo lối đi nhưng AOI tính theo khoảng cách thật nên không ảnh hưởng. Vị trí `int16` theo cm: 875, trong giới hạn.
  - Camera khi ngồi cố định (kéo chuột không xoay). Nếu người dùng muốn xoay, thêm sau.
  - `CAPACITY` 400: 250 người (khi tắt AOI) + tối đa 150 người ngồi tĩnh. Vượt quá thì người ngồi tĩnh bị bỏ qua (`hasRoom`), không lỗi.
