# Hệ thống sạp – Bước 4: Người mua trong chợ 3D (đồ trên quầy, bảng menu, chọn bằng chuột/chạm, popup) – Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người mua đi trong chợ thấy hàng thật trên quầy: mỗi món người bán đã chọn "Bày trên quầy" hiện thành một mô hình low-poly theo loại, tối đa 5 món mỗi sạp. Mỗi sạp có người thuê có một bảng **MENU**. Khi đứng cách quầy ≤ 8 m, rê chuột lên bảng menu hoặc một món thì vật đó sáng lên và con trỏ thành bàn tay. Bấm (hoặc chạm trên điện thoại) mở popup: popup menu (ảnh menu và danh sách sản phẩm theo loại) hoặc popup sản phẩm (ảnh, giá, mô tả, ‹ ›, nút "Mua – Sắp có").

**Architecture:**
- Phần logic không đụng DOM nằm trong các module nhỏ, test được bằng vitest (môi trường node):
  - `client/src/counterLayout.ts`: vị trí bày hàng trên quầy, vị trí bảng menu, điểm đại diện của sạp, giữ thứ tự `rand()` cũ.
  - `client/src/counterModels.ts`: mô hình low-poly cho 8 loại. Mỗi mô hình gộp từ vài khối cơ bản, màu nằm trong màu đỉnh (vertex color).
  - `client/src/picking.ts`: hộp va chạm (`THREE.Box3`), chọn vật gần nhất trên tia (chỉ thử tia–hộp), tô sáng bằng màu instance.
  - `client/src/stallData.ts`: nhóm sản phẩm theo loại, thứ tự ‹ ›, ảnh nhỏ, cache chi tiết sạp theo `version`.
- `client/src/scene.ts` thay hộp giả bằng một InstancedMesh cho mỗi loại đang có hàng, thay bảng phấn bằng bảng menu (một InstancedMesh có texture "MENU"), và trả thêm `pickables` (hộp va chạm theo sạp).
- `client/src/stallPopup.ts` (DOM thuần) dựng popup menu, popup sản phẩm và lớp xem ảnh lớn. Phần nút ở chân popup sản phẩm là một điểm mở rộng (`setProductActions`), mặc định là nút "Mua – Sắp có" bị khóa. Bước 7 (mua hàng) thay bằng nút thật.
- `client/src/uiLock.ts` đếm số lớp UI đang mở. `main.ts` không nhận phím di chuyển và phím Enter (chat) khi còn lớp nào mở.
- `client/src/main.ts`: mỗi khung hình thử tia từ chuột vào hộp của các sạp gần (hover); khi bấm hoặc chạm (không kéo) vào vật thì mở popup thay vì đi tới. Chi tiết sạp tải qua `GET /api/stalls/:id` lần bấm đầu tiên, rồi giữ lại cho tới khi `version` của sạp trong catalog đổi.

**Tech Stack:** như bước 3. Không thêm package. Server không đổi gì: `GET /api/stalls` đã có `counter` (theo `sort_order`) và `version`, còn `GET /api/stalls/:id` đã có `menu` và `products[].images` dạng URL đầy đủ.

**Spec:** `docs/superpowers/specs/2026-11-27-stall-system-design.md` mục 1 ý 4 (người mua), 4 (loại sản phẩm, ảnh `<uuid>.webp` + `<uuid>_s.webp`), 7 (đồ trên quầy và bảng menu, chọn bằng chuột hoặc chạm, popup), 10 (popup lỗi: "Không tải được, thử lại"), 11 (kiểm thử trình duyệt), 12 (bước 4).

**Điều kiện trước:** bước 3 đã merge vào nhánh làm việc. Kế hoạch này dùng từ bước 3:
- `shared/seller.ts`: `COUNTER_MAX` (5), `thumbPath` (`a.webp` → `a_s.webp`, chuỗi không kết thúc bằng `.webp` thì giữ nguyên), `formatVnd` (`25000` → `"25.000 ₫"`).
- Migration `005_seller_limits.sql` (ràng buộc số ảnh, giá) và nút **Quản lý sạp** trên HUD (`#sellerLink`).

Kế hoạch này **không** định nghĩa lại hai hàm ảnh và giá.

**Khác spec:**
- **Vị trí bày hàng:** dùng 5 vị trí cách đều 0.95 m dọc quầy. Có ít hơn 5 món thì cả nhóm được căn vào giữa quầy, ví dụ 2 món nằm ở −0.475 m và +0.475 m, không dồn về một đầu. Thứ tự từ đầu dãy (z nhỏ) đến cuối dãy theo đúng thứ tự trong `counter`, tức `sort_order`.
- **Khoảng cách 8 m** tính từ người chơi tới **giữa quầy** của sạp, không tính tới tâm sạp. Tâm sạp cách giữa lối đi 8.6 m, nên nếu tính tới tâm thì người đứng giữa lối đi không bấm được sạp nào.
- **Khi catalog đổi:** vẫn dựng lại cả cảnh chợ như bước 2, không chỉ cập nhật ma trận instance của sạp vừa đổi. Hộp va chạm được dựng lại cùng lúc nên không bao giờ lệch với mô hình. Mỗi lần dựng lại tốn vài chục ms, và chỉ xảy ra khi có người sửa sạp.
- **Ô trống ("Cho thuê") không còn bảng phấn chữ A.** Trước đây bảng phấn chỉ để trang trí. Bảng menu chỉ có ở sạp có người thuê.
- **Bảng menu và đồ trên quầy không còn là `decor`:** vẫn hiện khi chất lượng là Thấp, vì người mua cần bấm vào. Bù lại có thêm draw call; xem mục "Draw call" ở Task 5.
- **Nhóm theo loại:** các nhóm xếp theo món đầu tiên của mỗi nhóm trong thứ tự người bán đặt (`sort_order`), không theo thứ tự cố định của `CATEGORIES`. Như vậy người bán quyết định loại nào đứng đầu menu. Nút ‹ › duyệt theo đúng thứ tự trong menu và quay vòng.
- **Thêm vài tiện ích nhỏ:**
  - Popup sản phẩm có nút **‹ Menu** để quay lại menu, kể cả khi mở từ món trên quầy.
  - Phím ← → chuyển sản phẩm. Phím mũi tên vốn đã bị khóa khi popup mở nên không xung đột với di chuyển.
- **Hover chỉ có với chuột.** Với cảm ứng hoặc bút, chạm là chọn ngay, đúng như spec.
- **Thêm `client/src/uiLock.ts`.** Nội dung giống hệt bản trong kế hoạch đơn hàng (bước 7), xem mục "Phối hợp" bên dưới.

**Phối hợp với kế hoạch đơn hàng** (`2026-11-28-orders-payment.md`, nhánh `feat/orders-payment`, Phần B cần bước 4):
- File `client/src/stallPopup.ts` do bước này tạo, đúng tên mà kế hoạch đó chờ.
- Phần nút ở chân popup sản phẩm nằm trong `<footer class="sp-footer">`. Footer được dựng lại mỗi lần đổi sản phẩm bằng ‹ ›, và lần nào cũng gọi `productActions(stall, product)`. `stall` là `StallDetail`, `product` là `ProductView`.
- **Task 11 của kế hoạch đơn hàng chỉ cần một dòng trong `main.ts`**, không phải sửa `stallPopup.ts`:

  ```ts
  setProductActions((stall, product) => buyButton({ id: stall.id, name: stall.name }, { id: product.id, name: product.name, price: product.price }));
  ```

  Ghi chú này cũng nằm trong comment của `setProductActions`. Nếu bên đó vẫn muốn sửa trực tiếp, đoạn tạo nút "Mua – Sắp có" là hàm `comingSoonActions()`.
- `client/src/uiLock.ts` giống từng byte với bản ở Task 9 Step 6 của kế hoạch đó: cùng `lockUi`, `uiLocked`, `onUiLockChange`. Hai nhánh cùng thêm một file giống hệt nhau thì git merge không báo xung đột. Popup đã gọi `lockUi()` khi mở, nên Task 11 Step 2 của kế hoạch đó không cần làm gì thêm.
- **Lưu ý khi merge:** Task 9 Step 13 của kế hoạch đơn hàng cũng sửa ba chỗ trong `main.ts` mà bước này đã sửa:
  - dòng import `uiLock`;
  - điều kiện `uiLocked()` trong `keydown`;
  - `onUiLockChange(...)`.

  Khi merge, giữ bản của bước này, vì nó còn xóa `moveTarget`. Không thêm import hoặc listener lần hai.

---

## Bản đồ file

| File | Tạo/Sửa | Trách nhiệm |
|---|---|---|
| `client/src/counterLayout.ts` (+ test) | Tạo | Kích thước sạp, vị trí 5 món trên quầy, vị trí bảng menu, điểm đại diện của sạp, `skipLegacyItemRand` |
| `client/src/counterModels.ts` (+ test) | Tạo | Mô hình low-poly 8 loại (màu đỉnh), vật liệu dùng chung, đếm tam giác |
| `client/src/picking.ts` (+ test) | Tạo | `Pickable`, `StallPicks`, `pickNearest` (tia–hộp, lọc 8 m), `instanceBox`, `setHighlight` |
| `client/src/stallData.ts` (+ test) | Tạo | `groupProducts`, `browseOrder`, `stepProduct`, `productThumb`, `StallDetailCache` |
| `client/src/uiLock.ts` | Tạo | Đếm lớp UI đang mở (giống hệt kế hoạch đơn hàng) |
| `client/src/stallPopup.ts` | Tạo | Popup menu, popup sản phẩm, xem ảnh lớn; `setProductActions` |
| `client/src/scene.ts` | Sửa | Đồ trên quầy theo loại, bảng menu, `MarketScene.pickables` |
| `client/src/main.ts` | Sửa | Hover, bấm/chạm mở popup, khóa phím khi popup mở, cache theo version, `__game` cho test |
| `client/src/style.css` | Sửa | Giao diện popup (`.sp-*`) |
| `client/index.html` | Sửa | Dòng gợi ý điều khiển |
| `README.md` | Sửa | Mục cho người mua, cấu trúc file |

Mọi lệnh dưới đây chạy từ thư mục gốc repo. Test của bước này **không cần Postgres** (chỉ là logic thuần, chạy trong node). Phần kiểm tra trên trình duyệt (Task 5 Step 1 và Task 9) cần Postgres test (`market3d-pg`, cổng 54329; chạy `npm run test:db` nếu chưa có) và **không dùng Supabase**: ảnh thử là data URI ghi thẳng vào DB test.

---

### Task 1: Bố cục quầy (`counterLayout.ts`)

**Files:** Tạo `client/src/counterLayout.ts`, `client/src/counterLayout.test.ts`

- [ ] **Step 1: Viết test trước** – `client/src/counterLayout.test.ts`

```ts
import { describe, expect, it } from "vitest";
import {
  COUNTER_GAP, COUNTER_TOP_Y, MODEL_SCALE, counterPlacements, counterX, menuBoardPlacement, pickAnchor, skipLegacyItemRand,
} from "./counterLayout.ts";

const A = { x: -8.6, z: 13, side: -1 as const }; // ô bên trái (A)
const B = { x: 8.6, z: 13, side: 1 as const }; // ô bên phải (B)
const goods = (n: number) => Array.from({ length: n }, (_, i) => ({ productId: i + 1, category: "phone" as const }));

describe("counterPlacements", () => {
  it("5 món: cách đều 0.95 m, căn giữa quầy, trên mặt quầy, quay ra lối đi", () => {
    const pl = counterPlacements(B, goods(5));
    expect(pl.map((p) => p.productId)).toEqual([1, 2, 3, 4, 5]);
    pl.forEach((p, i) => {
      expect(p.p[0]).toBeCloseTo(7.5);
      expect(p.p[1]).toBeCloseTo(COUNTER_TOP_Y);
      expect(p.p[2]).toBeCloseTo(13 + (i - 2) * COUNTER_GAP);
      expect(p.r[1]).toBeCloseTo(-Math.PI / 2); // mặt trước (+z) quay về −x, tức về lối đi
      expect(p.s).toEqual([MODEL_SCALE, MODEL_SCALE, MODEL_SCALE]);
      expect(p.index).toBe(i);
    });
  });

  it("bên trái: quầy ở x = −7.5, quay về +x", () => {
    const [p] = counterPlacements(A, goods(1));
    expect(p.p[0]).toBeCloseTo(-7.5);
    expect(p.r[1]).toBeCloseTo(Math.PI / 2);
    expect(counterX(A)).toBeCloseTo(-7.5);
  });

  it("ít món thì căn giữa; quá 5 món thì chỉ lấy 5 món đầu", () => {
    expect(counterPlacements(B, goods(1))[0].p[2]).toBeCloseTo(13);
    expect(counterPlacements(B, goods(2)).map((p) => p.p[2])).toEqual([
      expect.closeTo(13 - COUNTER_GAP / 2), expect.closeTo(13 + COUNTER_GAP / 2),
    ]);
    expect(counterPlacements(B, goods(7)).map((p) => p.productId)).toEqual([1, 2, 3, 4, 5]);
    expect(counterPlacements(B, [])).toEqual([]);
  });
});

describe("bảng menu và điểm đại diện", () => {
  it("bảng menu đứng ở góc quầy phía lối đi (đúng chỗ bảng phấn cũ)", () => {
    const b = menuBoardPlacement(B);
    expect(b.p[0]).toBeCloseTo(6.3);
    expect(b.p[2]).toBeCloseTo(13 + 5.4 / 2 - 0.6);
    expect(menuBoardPlacement(A).p[0]).toBeCloseTo(-6.3);
  });
  it("điểm đại diện là giữa quầy", () => {
    expect(pickAnchor(B)).toEqual({ x: expect.closeTo(7.5), z: 13 });
  });
});

describe("skipLegacyItemRand", () => {
  it("gọi rand() đúng số lần như vòng bày hộp giả cũ: 1 + 4n, n = 3 + floor(r·3)", () => {
    for (const first of [0, 0.4, 0.99]) {
      let calls = 0;
      const seq = [first, 0.5];
      const rand = () => seq[calls++ % seq.length];
      skipLegacyItemRand(rand);
      expect(calls).toBe(1 + 4 * (3 + Math.floor(first * 3)));
    }
  });
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run client/src/counterLayout.test.ts`
Expected: FAIL vì không tìm thấy `./counterLayout.ts`.

- [ ] **Step 3: Tạo `client/src/counterLayout.ts`**

```ts
import type { CategoryId } from "../../shared/catalog.ts";
import { COUNTER_MAX } from "../../shared/seller.ts";

/**
 * Bố cục đồ trên quầy và bảng menu của một sạp. Hàm thuần (không DOM, không three) để test được.
 * Toạ độ: sạp bên trái (A) có side = −1, bên phải (B) side = 1; lối đi ở giữa (x = 0).
 */

type V3 = [number, number, number];
export interface Placement { p: V3; r: V3; s: V3 }
export interface CounterPlacement extends Placement { productId: number; category: CategoryId; index: number }
export interface SlotLike { x: number; z: number; side: -1 | 1 }

/** Bề ngang sạp theo trục z và chiều sâu theo trục x (scene.ts dùng chung hai số này). */
export const STALL_W = 5.4;
export const STALL_D = 3.2;
/** Mặt trên tấm gỗ quầy (tops ở y = 1.03, dày 0.07). */
export const COUNTER_TOP_Y = 1.065;
/** Khoảng cách giữa hai vị trí bày hàng. 5 vị trí chiếm 3.8 m trên quầy dài 5.2 m. */
export const COUNTER_GAP = 0.95;
/** Mô hình trong counterModels.ts dựng theo cỡ thật; phóng to để nhìn rõ từ camera (~7 m sau lưng). */
export const MODEL_SCALE = 1.5;

/** Mép trước sạp (phía lối đi). */
export const stallFront = (s: SlotLike) => s.x - s.side * (STALL_D / 2);
/** Đường giữa quầy theo trục x. */
export const counterX = (s: SlotLike) => stallFront(s) + s.side * 0.5;
/** Góc xoay quanh trục Y để mặt trước (+z) của mô hình hoặc bảng quay ra lối đi. */
export const faceAisle = (s: SlotLike) => (-s.side * Math.PI) / 2;

/**
 * Vị trí các món trên quầy, theo đúng thứ tự `counter` (sort_order), tối đa COUNTER_MAX món.
 * Các vị trí cách đều COUNTER_GAP, cả nhóm căn vào giữa quầy.
 */
export function counterPlacements(
  s: SlotLike, counter: readonly { productId: number; category: CategoryId }[],
): CounterPlacement[] {
  const list = counter.slice(0, COUNTER_MAX);
  const cx = counterX(s);
  return list.map((c, i) => ({
    productId: c.productId,
    category: c.category,
    index: i,
    p: [cx, COUNTER_TOP_Y, s.z + (i - (list.length - 1) / 2) * COUNTER_GAP],
    r: [0, faceAisle(s), 0],
    s: [MODEL_SCALE, MODEL_SCALE, MODEL_SCALE],
  }));
}

/** Bảng menu: bảng chữ A ở góc quầy phía lối đi, đúng vị trí và góc của bảng phấn cũ. */
export function menuBoardPlacement(s: SlotLike): Placement {
  return {
    p: [stallFront(s) - s.side * 0.7, 0.55, s.z + STALL_W / 2 - 0.6],
    r: [0, faceAisle(s), s.side * 0.12],
    s: [0.7, 1.1, 0.06],
  };
}

/** Điểm đại diện của sạp khi lọc theo khoảng cách tới người chơi: giữa quầy. */
export const pickAnchor = (s: SlotLike) => ({ x: counterX(s), z: s.z });

/**
 * Từ bước 1 đến bước 3, mỗi ô bày 3–5 hộp giả và gọi rand() 1 + 4n lần (số món, rồi mỗi món: laptop?, z, góc, màu).
 * Bước 4 bỏ hộp giả nhưng vẫn gọi đủ số lần đó, để cây, chậu và đèn ở mọi ô giữ nguyên chỗ cũ.
 */
export function skipLegacyItemRand(rand: () => number): void {
  const n = 3 + Math.floor(rand() * 3);
  for (let i = 0; i < 4 * n; i++) rand();
}
```

- [ ] **Step 4: Chạy lại test**

Run: `npx vitest run client/src/counterLayout.test.ts`
Expected: PASS (6 test)

- [ ] **Step 5: Commit**

```bash
git add client/src/counterLayout.ts client/src/counterLayout.test.ts
git commit -m "Bố cục quầy: 5 vị trí bày hàng, vị trí bảng menu, giữ thứ tự rand() cũ"
```

---

### Task 2: Mô hình low-poly theo loại (`counterModels.ts`)

**Files:** Tạo `client/src/counterModels.ts`, `client/src/counterModels.test.ts`

Mỗi mô hình gộp từ vài khối cơ bản (hộp, trụ, nửa cầu, vòng xuyến, khối 20 mặt). Mặt trước quay về +z, đáy nằm ở y = 0, kích thước theo cỡ thật (scene phóng to `MODEL_SCALE`). Màu nằm trong thuộc tính `color` của đỉnh, nên mọi loại dùng chung một vật liệu và màu instance chỉ dùng để tô sáng. Giới hạn **150 tam giác mỗi mô hình**: 24 sạp × 5 món × 150 = 18 000 tam giác trong trường hợp xấu nhất.

- [ ] **Step 1: Viết test trước** – `client/src/counterModels.test.ts`

```ts
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CATEGORIES } from "../../shared/catalog.ts";
import { COUNTER_GAP, MODEL_SCALE } from "./counterLayout.ts";
import { MODEL_TRIS_MAX, counterModel, triangleCount } from "./counterModels.ts";

describe("counterModel", () => {
  for (const { id } of CATEGORIES) {
    it(`${id}: ít tam giác, có màu đỉnh, đứng trên mặt quầy, vừa một vị trí bày`, () => {
      const g = counterModel(id);
      expect(triangleCount(g)).toBeGreaterThan(0);
      expect(triangleCount(g)).toBeLessThanOrEqual(MODEL_TRIS_MAX);
      expect(g.getAttribute("color")?.itemSize).toBe(3);
      expect(g.getAttribute("normal")).toBeTruthy();
      const b = g.boundingBox!;
      expect(b.min.y).toBeGreaterThanOrEqual(-0.005);
      expect(b.min.y).toBeLessThan(0.02);
      const size = b.getSize(new THREE.Vector3());
      // Sau khi phóng to, bề ngang và bề sâu không lấn sang vị trí bên cạnh (và vừa quầy sâu 1.1 m).
      expect(Math.max(size.x, size.z) * MODEL_SCALE).toBeLessThan(COUNTER_GAP);
      expect(size.y).toBeLessThanOrEqual(0.4);
    });
  }
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run client/src/counterModels.test.ts`
Expected: FAIL vì không tìm thấy `./counterModels.ts`.

- [ ] **Step 3: Tạo `client/src/counterModels.ts`**

```ts
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { CategoryId } from "../../shared/catalog.ts";

/**
 * Mô hình low-poly cho đồ bày trên quầy, mỗi loại sản phẩm một mô hình (scene.ts vẽ mỗi loại bằng một InstancedMesh).
 * Quy ước: mặt trước quay về +z, đáy ở y = 0, đơn vị mét theo cỡ thật. Màu nằm trong màu đỉnh.
 */

export const MODEL_TRIS_MAX = 150;

type V3 = [number, number, number];
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _c = new THREE.Color();

/** Một khối của mô hình: đưa về non-indexed (để gộp được với khối 20 mặt), đặt vị trí, gắn màu đỉnh. */
function part(geo: THREE.BufferGeometry, color: number, p: V3, r: V3 = [0, 0, 0], s: V3 = [1, 1, 1]): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  g.applyMatrix4(_m.compose(new THREE.Vector3(...p), _q.setFromEuler(_e.set(...r)), new THREE.Vector3(...s)));
  _c.setHex(color);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

const box = () => new THREE.BoxGeometry(1, 1, 1);
const cyl = (top: number, bottom: number, h: number, seg: number) => new THREE.CylinderGeometry(top, bottom, h, seg);
const ico = () => new THREE.IcosahedronGeometry(1, 0);

const DARK = 0x2b2f36, SILVER = 0xc8ccd2, SCREEN = 0x5fa8e8, RED = 0xe0675a, YELLOW = 0xf2c14e, WHITE = 0xf4f1ea;

const BUILDERS: Record<CategoryId, () => THREE.BufferGeometry[]> = {
  // Điện thoại dựng trên đế, ngả ra sau.
  phone: () => [
    part(box(), 0x8a8f98, [0, 0.015, 0.02], [0, 0, 0], [0.16, 0.03, 0.12]),
    part(box(), DARK, [0, 0.17, 0], [-0.25, 0, 0], [0.15, 0.3, 0.02]),
    part(box(), SCREEN, [0, 0.173, 0.0116], [-0.25, 0, 0], [0.13, 0.26, 0.004]),
  ],
  // Tai nghe chụp tai: nửa vòng xuyến đứng + hai chụp tai.
  headphones: () => [
    part(new THREE.TorusGeometry(0.13, 0.018, 4, 10, Math.PI), DARK, [0, 0.07, 0]),
    part(cyl(0.055, 0.055, 0.05, 8), RED, [-0.13, 0.06, 0], [0, 0, Math.PI / 2]),
    part(cyl(0.055, 0.055, 0.05, 8), RED, [0.13, 0.06, 0], [0, 0, Math.PI / 2]),
  ],
  // Laptop mở, màn hình ngả ra sau.
  laptop: () => [
    part(box(), SILVER, [0, 0.012, 0.04], [0, 0, 0], [0.42, 0.024, 0.28]),
    part(box(), 0x3a3f47, [0, 0.026, 0.06], [0, 0, 0], [0.36, 0.004, 0.14]),
    part(box(), SILVER, [0, 0.14, -0.1], [-0.3, 0, 0], [0.42, 0.26, 0.016]),
    part(box(), SCREEN, [0, 0.143, -0.0905], [-0.3, 0, 0], [0.38, 0.22, 0.004]),
  ],
  // Đĩa bánh: đĩa + bánh nửa cầu + một quả cà chua.
  food: () => [
    part(cyl(0.17, 0.13, 0.025, 10), WHITE, [0, 0.0125, 0]),
    part(new THREE.SphereGeometry(1, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0xd99a4e, [0, 0.025, 0], [0, 0, 0], [0.12, 0.08, 0.09]),
    part(ico(), RED, [0.1, 0.05, 0.06], [0, 0, 0], [0.03, 0.03, 0.03]),
  ],
  // Ly trà sữa: ly, nắp, ống hút.
  drink: () => [
    part(cyl(0.06, 0.045, 0.2, 8), YELLOW, [0, 0.1, 0]),
    part(cyl(0.063, 0.063, 0.015, 8), 0xffffff, [0, 0.2075, 0]),
    part(cyl(0.008, 0.008, 0.12, 4), RED, [0.015, 0.27, 0], [0, 0, 0.15]),
  ],
  // Gấu bông: thân, đầu, hai tai, mõm.
  toy: () => [
    part(ico(), 0xc68b59, [0, 0.08, 0], [0, 0, 0], [0.085, 0.09, 0.075]),
    part(ico(), 0xc68b59, [0, 0.2, 0.01], [0, 0, 0], [0.07, 0.065, 0.065]),
    part(ico(), 0xc68b59, [-0.055, 0.255, 0], [0, 0, 0], [0.025, 0.025, 0.02]),
    part(ico(), 0xc68b59, [0.055, 0.255, 0], [0, 0, 0], [0.025, 0.025, 0.02]),
    part(ico(), 0xf1d3b3, [0, 0.19, 0.065], [0, 0, 0], [0.03, 0.022, 0.02]),
  ],
  // Chồng áo gấp ba màu.
  clothing: () => [
    part(box(), 0x3a7bd5, [0, 0.02, 0], [0, 0, 0], [0.3, 0.04, 0.24]),
    part(box(), RED, [0, 0.06, 0], [0, 0.08, 0], [0.3, 0.04, 0.24]),
    part(box(), 0xf2f2f2, [0, 0.1, 0], [0, -0.06, 0], [0.3, 0.04, 0.24]),
    part(box(), 0xd0d0d0, [0, 0.122, 0.09], [0, -0.06, 0], [0.12, 0.006, 0.05]),
  ],
  // "Khác": hộp quà có ruy băng và nơ.
  other: () => [
    part(box(), 0xe85d8a, [0, 0.1, 0], [0, 0, 0], [0.22, 0.2, 0.22]),
    part(box(), YELLOW, [0, 0.1, 0], [0, 0, 0], [0.04, 0.204, 0.224]),
    part(box(), YELLOW, [0, 0.1, 0], [0, 0, 0], [0.224, 0.204, 0.04]),
    part(new THREE.TorusGeometry(0.035, 0.012, 3, 6), YELLOW, [-0.03, 0.225, 0], [0, 0, 0.5]),
    part(new THREE.TorusGeometry(0.035, 0.012, 3, 6), YELLOW, [0.03, 0.225, 0], [0, 0, -0.5]),
  ],
};

/** Geometry đã gộp của một loại (có boundingBox để scene.ts tính hộp va chạm). */
export function counterModel(cat: CategoryId): THREE.BufferGeometry {
  const parts = BUILDERS[cat]();
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  if (!g) throw new Error(`Không gộp được mô hình ${cat}`);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** Vật liệu chung: màu đỉnh × màu instance (trắng, hoặc HOVER_COLOR khi rê chuột). */
export const counterMaterial = () => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

export const triangleCount = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
```

- [ ] **Step 4: Chạy lại test**

Run: `npx vitest run client/src/counterModels.test.ts`
Expected: PASS (8 test). Ước tính số tam giác: điện thoại 36, tai nghe 144, laptop 48, đồ ăn 109, đồ uống 80, đồ chơi 100, quần áo 48, khác 108. Nếu một kích thước nào vượt giới hạn trong test, chỉnh tham số `s` của khối đó, không nới giới hạn.

- [ ] **Step 5: Commit**

```bash
git add client/src/counterModels.ts client/src/counterModels.test.ts
git commit -m "Mô hình low-poly cho 8 loại sản phẩm (màu đỉnh, ≤ 150 tam giác)"
```

---

### Task 3: Chọn vật bằng tia–hộp (`picking.ts`)

**Files:** Tạo `client/src/picking.ts`, `client/src/picking.test.ts`

- [ ] **Step 1: Viết test trước** – `client/src/picking.test.ts`

```ts
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { HOVER_COLOR, instanceBox, pickNearest, setHighlight, type Pickable, type StallPicks } from "./picking.ts";

const cube = (x: number, y: number, z: number, h = 0.2) =>
  new THREE.Box3(new THREE.Vector3(x - h, y - h, z - h), new THREE.Vector3(x + h, y + h, z + h));
const item = (productId: number | null, box: THREE.Box3, stallId = 1): Pickable =>
  ({ kind: productId === null ? "menu" : "product", stallId, productId, box, mesh: null, index: 0 });
/** Tia từ (0, 1, 0) chạy theo +x. */
const ray = () => new THREE.Ray(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0));

describe("pickNearest", () => {
  const stall: StallPicks = { stallId: 1, ax: 7.5, az: 0, items: [item(2, cube(7.5, 1, 0)), item(null, cube(6.3, 1, 0))] };

  it("chọn hộp gần gốc tia nhất", () => {
    expect(pickNearest(ray(), [stall], 5, 0)?.kind).toBe("menu");
  });
  it("tia trượt → null", () => {
    const up = new THREE.Ray(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0));
    expect(pickNearest(up, [stall], 5, 0)).toBeNull();
  });
  it("bỏ qua sạp có giữa quầy cách người chơi hơn 8 m, kể cả khi tia trúng", () => {
    expect(pickNearest(ray(), [stall], -1, 0)).toBeNull(); // cách 8.5 m
    expect(pickNearest(ray(), [stall], -0.4, 0)).not.toBeNull(); // cách 7.9 m
  });
  it("nhiều sạp: chỉ xét sạp gần, lấy vật gần nhất", () => {
    const far: StallPicks = { stallId: 2, ax: 7.5, az: 30, items: [item(9, cube(3, 1, 0), 2)] };
    expect(pickNearest(ray(), [far, stall], 5, 0)?.stallId).toBe(1);
  });
});

describe("instanceBox", () => {
  const unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
  it("biến đổi theo ma trận instance rồi nới thêm pad", () => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(1, 2, 3), new THREE.Quaternion(), new THREE.Vector3(2, 2, 2));
    const b = instanceBox(unit, m, 0.1);
    [-0.1, 0.9, 1.9].forEach((v, i) => expect(b.min.getComponent(i)).toBeCloseTo(v));
    [2.1, 3.1, 4.1].forEach((v, i) => expect(b.max.getComponent(i)).toBeCloseTo(v));
  });
  it("xoay 90° quanh Y: bề sâu và bề ngang đổi chỗ", () => {
    const flat = new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.1), new THREE.Vector3(0.5, 1, 0.1));
    const m = new THREE.Matrix4().makeRotationY(Math.PI / 2);
    const b = instanceBox(flat, m, 0);
    expect(b.max.x).toBeCloseTo(0.1);
    expect(b.max.z).toBeCloseTo(0.5);
  });
});

describe("setHighlight", () => {
  it("đổi màu đúng instance, tắt thì về trắng", () => {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2);
    const white = new THREE.Color(1, 1, 1);
    mesh.setColorAt(0, white);
    mesh.setColorAt(1, white);
    const p: Pickable = { kind: "product", stallId: 1, productId: 5, box: new THREE.Box3(), mesh, index: 1 };
    const c = new THREE.Color();
    setHighlight(p, true);
    mesh.getColorAt(1, c);
    expect(c.r).toBeCloseTo(HOVER_COLOR.r);
    mesh.getColorAt(0, c);
    expect(c.r).toBeCloseTo(1);
    setHighlight(p, false);
    mesh.getColorAt(1, c);
    expect([c.r, c.g, c.b]).toEqual([1, 1, 1]);
  });
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run client/src/picking.test.ts`
Expected: FAIL vì không tìm thấy `./picking.ts`.

- [ ] **Step 3: Tạo `client/src/picking.ts`**

```ts
import * as THREE from "three";

/** Chỉ thử các sạp có giữa quầy cách người chơi ≤ 8 m (spec §7). */
export const PICK_RADIUS = 8;

/** Một vật chọn được trong sạp: bảng menu (productId = null) hoặc một món trên quầy. */
export interface Pickable {
  kind: "menu" | "product";
  stallId: number;
  productId: number | null;
  /** Hộp va chạm theo trục toạ độ thế giới. */
  box: THREE.Box3;
  /** Instance để tô sáng khi rê chuột (null trong test). */
  mesh: THREE.InstancedMesh | null;
  index: number;
}

/** Các vật chọn được của một sạp, kèm điểm đại diện (giữa quầy) để lọc theo khoảng cách. */
export interface StallPicks {
  stallId: number;
  ax: number;
  az: number;
  items: Pickable[];
}

const _hit = new THREE.Vector3();

/**
 * Vật gần gốc tia (camera) nhất mà tia trúng. Chỉ xét sạp cách người chơi (px, pz) ≤ radius,
 * và chỉ thử tia–hộp (rẻ: vài chục phép thử mỗi lần), không raycast vào mesh.
 */
export function pickNearest(
  ray: THREE.Ray, stalls: readonly StallPicks[], px: number, pz: number, radius = PICK_RADIUS,
): Pickable | null {
  const r2 = radius * radius;
  let best: Pickable | null = null;
  let bestD = Infinity;
  for (const s of stalls) {
    if ((s.ax - px) ** 2 + (s.az - pz) ** 2 > r2) continue;
    for (const it of s.items) {
      if (!ray.intersectBox(it.box, _hit)) continue;
      const d = ray.origin.distanceToSquared(_hit);
      if (d < bestD) { bestD = d; best = it; }
    }
  }
  return best;
}

/** Hộp va chạm của một instance: hộp cục bộ của geometry biến đổi theo ma trận instance, nới thêm pad cho dễ bấm. */
export function instanceBox(local: THREE.Box3, matrix: THREE.Matrix4, pad = 0.06): THREE.Box3 {
  return local.clone().applyMatrix4(matrix).expandByScalar(pad);
}

/** Màu instance khi rê chuột. Được nhân với màu đỉnh/texture, nên đặt > 1 để vật sáng lên. */
export const HOVER_COLOR = new THREE.Color(1.9, 1.9, 1.45);
/** Màu instance gốc của mọi vật chọn được. */
const BASE_COLOR = new THREE.Color(1, 1, 1);

export function setHighlight(p: Pickable, on: boolean): void {
  if (!p.mesh?.instanceColor) return;
  p.mesh.setColorAt(p.index, on ? HOVER_COLOR : BASE_COLOR);
  p.mesh.instanceColor.needsUpdate = true;
}
```

- [ ] **Step 4: Chạy lại test**

Run: `npx vitest run client/src/picking.test.ts`
Expected: PASS (7 test)

- [ ] **Step 5: Commit**

```bash
git add client/src/picking.ts client/src/picking.test.ts
git commit -m "Chọn vật trong sạp: tia–hộp, lọc sạp trong 8 m, tô sáng bằng màu instance"
```

---

### Task 4: Dữ liệu cho popup (`stallData.ts`)

**Files:** Tạo `client/src/stallData.ts`, `client/src/stallData.test.ts`

- [ ] **Step 1: Viết test trước** – `client/src/stallData.test.ts`

```ts
import { describe, expect, it, vi } from "vitest";
import type { CatalogStall, CategoryId, ProductView, StallDetail } from "../../shared/catalog.ts";
import { StallDetailCache, browseOrder, groupProducts, productThumb, stepProduct } from "./stallData.ts";

const P = (id: number, category: CategoryId, images: string[] = []): ProductView =>
  ({ id, name: `SP${id}`, price: id * 1000, description: "", category, images });
const detail = (id: number, version: number) => ({ id, version, menu: [], products: [] }) as unknown as StallDetail;
const stall = (id: number, version: number) => ({ id, version }) as CatalogStall;

describe("groupProducts / browseOrder", () => {
  const list = [P(1, "drink"), P(2, "food"), P(3, "drink"), P(4, "other")];

  it("nhóm theo loại, nhóm xếp theo món đầu tiên của nhóm, trong nhóm giữ thứ tự người bán", () => {
    expect(groupProducts(list).map((g) => [g.category, g.label, g.products.map((p) => p.id)])).toEqual([
      ["drink", "Đồ uống", [1, 3]],
      ["food", "Đồ ăn", [2]],
      ["other", "Khác", [4]],
    ]);
    expect(groupProducts([])).toEqual([]);
  });
  it("‹ › đi theo thứ tự trong menu", () => {
    expect(browseOrder(list).map((p) => p.id)).toEqual([1, 3, 2, 4]);
  });
});

describe("stepProduct", () => {
  const order = [P(1, "drink"), P(3, "drink"), P(2, "food")];
  it("tiến/lùi và quay vòng", () => {
    expect(stepProduct(order, 1, 1)?.id).toBe(3);
    expect(stepProduct(order, 2, 1)?.id).toBe(1);
    expect(stepProduct(order, 1, -1)?.id).toBe(2);
  });
  it("chỉ một món hoặc không tìm thấy → null", () => {
    expect(stepProduct([P(1, "food")], 1, 1)).toBeNull();
    expect(stepProduct(order, 99, 1)).toBeNull();
  });
});

describe("productThumb", () => {
  it("ảnh đầu tiên, bản _s; không có ảnh → null", () => {
    expect(productThumb(P(1, "food", ["https://x/p/a.webp", "https://x/p/b.webp"]))).toBe("https://x/p/a_s.webp");
    expect(productThumb(P(1, "food"))).toBeNull();
    expect(productThumb(P(1, "food", ["data:image/svg+xml,abc"]))).toBe("data:image/svg+xml,abc");
  });
});

describe("StallDetailCache", () => {
  it("cùng version → chỉ tải một lần, kể cả khi đang tải dở", async () => {
    const fetcher = vi.fn(async (id: number) => detail(id, 1));
    const c = new StallDetailCache(fetcher);
    const [a, b] = await Promise.all([c.get(5, 1), c.get(5, 1)]);
    await c.get(5, 1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
  });
  it("version đổi → tải lại", async () => {
    const fetcher = vi.fn(async (id: number) => detail(id, 1));
    const c = new StallDetailCache(fetcher);
    await c.get(5, 1);
    await c.get(5, 2);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("lỗi thì không giữ lại: lần sau tải lại", async () => {
    const fetcher = vi.fn()
      .mockRejectedValueOnce(new Error("mạng"))
      .mockResolvedValueOnce(detail(5, 1));
    const c = new StallDetailCache(fetcher);
    await expect(c.get(5, 1)).rejects.toThrow("mạng");
    await expect(c.get(5, 1)).resolves.toMatchObject({ id: 5 });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("prune: bỏ sạp đổi version hoặc đã bị gỡ, giữ sạp không đổi", async () => {
    const fetcher = vi.fn(async (id: number) => detail(id, 1));
    const c = new StallDetailCache(fetcher);
    await Promise.all([c.get(1, 1), c.get(2, 1), c.get(3, 1)]);
    c.prune([stall(1, 1), stall(2, 2)]); // 2 đổi version, 3 bị gỡ
    expect(c.size).toBe(1);
    await c.get(1, 1);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run client/src/stallData.test.ts`
Expected: FAIL vì không tìm thấy `./stallData.ts`.

- [ ] **Step 3: Tạo `client/src/stallData.ts`**

```ts
import { CATEGORIES, type CatalogStall, type CategoryId, type ProductView, type StallDetail } from "../../shared/catalog.ts";
import { thumbPath } from "../../shared/seller.ts";

export interface ProductGroup { category: CategoryId; label: string; products: ProductView[] }

const LABELS = new Map<string, string>(CATEGORIES.map((c) => [c.id, c.label]));

/**
 * Nhóm sản phẩm theo loại cho popup menu. Các nhóm xếp theo món đầu tiên của mỗi nhóm
 * trong thứ tự người bán đặt (sort_order); trong mỗi nhóm giữ nguyên thứ tự đó.
 */
export function groupProducts(products: readonly ProductView[]): ProductGroup[] {
  const groups = new Map<CategoryId, ProductGroup>();
  for (const p of products) {
    let g = groups.get(p.category);
    if (!g) groups.set(p.category, (g = { category: p.category, label: LABELS.get(p.category) ?? p.category, products: [] }));
    g.products.push(p);
  }
  return [...groups.values()];
}

/** Thứ tự nút ‹ › trong popup sản phẩm: giống thứ tự trong menu. */
export const browseOrder = (products: readonly ProductView[]): ProductView[] =>
  groupProducts(products).flatMap((g) => g.products);

/** Sản phẩm trước hoặc sau (quay vòng). null nếu chỉ có một món hoặc không tìm thấy món đang xem. */
export function stepProduct(order: readonly ProductView[], currentId: number, dir: 1 | -1): ProductView | null {
  const i = order.findIndex((p) => p.id === currentId);
  if (i < 0 || order.length < 2) return null;
  return order[(i + dir + order.length) % order.length];
}

/** Ảnh nhỏ (400 px) của ảnh chính, null nếu chưa có ảnh. */
export const productThumb = (p: ProductView): string | null => (p.images.length ? thumbPath(p.images[0]) : null);

/**
 * Chi tiết sạp (GET /api/stalls/:id): chỉ tải khi bấm lần đầu, giữ lại theo version của sạp trong catalog.
 * Version khác thì tải lại. Tải lỗi thì không giữ, nên lần bấm sau thử lại.
 */
export class StallDetailCache {
  private entries = new Map<number, { version: number; detail: Promise<StallDetail> }>();

  constructor(private fetcher: (stallId: number) => Promise<StallDetail>) {}

  get(stallId: number, version: number): Promise<StallDetail> {
    const hit = this.entries.get(stallId);
    if (hit && hit.version === version) return hit.detail;
    const entry = { version, detail: this.fetcher(stallId) };
    this.entries.set(stallId, entry);
    entry.detail.catch(() => { if (this.entries.get(stallId) === entry) this.entries.delete(stallId); });
    return entry.detail;
  }

  /** Có catalog mới: bỏ các sạp đã đổi version hoặc đã bị gỡ. */
  prune(stalls: readonly CatalogStall[]): void {
    const versions = new Map(stalls.map((s) => [s.id, s.version]));
    for (const [id, e] of this.entries) if (versions.get(id) !== e.version) this.entries.delete(id);
  }

  get size(): number { return this.entries.size; }
}
```

- [ ] **Step 4: Chạy lại test**

Run: `npx vitest run client/src/stallData.test.ts`
Expected: PASS (9 test)

- [ ] **Step 5: Commit**

```bash
git add client/src/stallData.ts client/src/stallData.test.ts
git commit -m "Dữ liệu popup: nhóm sản phẩm theo loại, thứ tự ‹ ›, cache chi tiết sạp theo version"
```

---

### Task 5: Cảnh chợ: đồ trên quầy theo loại, bảng menu, hộp va chạm

**Files:** Sửa `client/src/scene.ts`

**Draw call:** trước bước này có 2 mesh `items` và `chalk`, cả hai là `decor`. Sau bước này có:
- 1 mesh bảng menu;
- tối đa 8 mesh đồ trên quầy, mỗi loại đang có hàng một mesh; loại không có món nào thì không tạo mesh.

So với trước:
- **Chất lượng Cao:** thêm tối đa **7** draw call.
- **Chất lượng Thấp:** thêm tối đa **9**, vì hai mesh cũ bị ẩn ở mức Thấp còn mesh mới thì luôn hiện.

Số này cố định, không tăng theo số sạp.

- [ ] **Step 1: Chuẩn bị dữ liệu thử và đo mốc draw call (trước khi sửa `scene.ts`)**

1. Tạo sạp mẫu và sản phẩm thử trong DB test. Ảnh là data URI SVG nên không cần Supabase. Không chạy lệnh này với `DATABASE_URL` thật.

```bash
DATABASE_URL=postgres://postgres:test@localhost:54329/postgres npm run db:seed
docker exec -i market3d-pg psql -U postgres -v ON_ERROR_STOP=1 <<'SQL'
create function pg_temp.img(c text, t text) returns text language sql as $$
  select 'data:image/svg+xml;utf8,' || replace(replace(replace(replace(replace(replace(
    '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="' || c ||
    '"/><text x="400" y="330" font-size="72" text-anchor="middle" fill="white">' || t || '</text></svg>',
    '%', '%25'), ' ', '%20'), '#', '%23'), '"', '%22'), '<', '%3C'), '>', '%3E')
$$;
begin;
delete from products where stall_id in (select id from stalls where slot in (0, 2));
insert into products (stall_id, name, price, description, category, image_paths, on_counter, sort_order)
select s.id, v.name, v.price, v.descr, v.cat, v.imgs, v.oc, v.ord
from (values
  (0, 'iPhone 12 cũ 128GB', 7500000, E'Máy đẹp 98%.\nPin 89%, bảo hành 3 tháng.', 'phone',
     array[pg_temp.img('#3aa0ff', 'iPhone 1'), pg_temp.img('#2b6cb0', 'iPhone 2'), pg_temp.img('#1a4a80', 'iPhone 3')], true, 1),
  (0, 'Tai nghe Bluetooth', 450000, 'Chống ồn, pin 20 giờ.', 'headphones', array[pg_temp.img('#e0675a', 'Tai nghe')], true, 2),
  (0, 'ThinkPad T480', 5200000, 'i5, 8GB RAM, SSD 256GB.', 'laptop', array[pg_temp.img('#3a3f47', 'Laptop')], true, 3),
  (0, 'Bánh mì thịt', 25000, '', 'food', array[]::text[], true, 4),
  (0, 'Trà sữa trân châu', 30000, 'Ít đá, ít đường.', 'drink', array[pg_temp.img('#f2c14e', 'Tra sua')], true, 5),
  (0, 'Gấu bông', 120000, '', 'toy', array[pg_temp.img('#c68b59', 'Gau')], false, 6),
  (0, 'Áo thun', 90000, '', 'clothing', array[]::text[], false, 7),
  (2, 'Đồ chơi lắp ráp', 150000, '', 'toy', array[pg_temp.img('#c68b59', 'Lap rap')], true, 1),
  (2, 'Áo khoác', 350000, '', 'clothing', array[pg_temp.img('#3a7bd5', 'Ao khoac')], true, 2),
  (2, 'Hộp quà', 60000, 'Gói quà miễn phí.', 'other', array[]::text[], true, 3),
  (2, '<img src=x onerror=alert(1)>', 1000, '<b>không được in đậm</b>', 'other', array[]::text[], false, 4)
) as v(slot, name, price, descr, cat, imgs, oc, ord)
join stalls s on s.slot = v.slot and s.deleted_at is null;
update stalls set menu_paths = array[pg_temp.img('#22262b', 'Menu 1'), pg_temp.img('#4caf6a', 'Menu 2')], version = version + 1
  where slot = 0 and deleted_at is null;
update stalls set version = version + 1 where slot = 2 and deleted_at is null;
commit;
SQL
```

   Kết quả là sạp A01 có 5 món trên quầy (phone, headphones, laptop, food, drink) và 2 ảnh menu. Sạp A02 có 3 món trên quầy (toy, clothing, other). Đủ 8 loại, các sạp còn lại không có món nào. Nếu sau đó có chạy `npx vitest run` và test server dọn bảng, thì chạy lại bước này.

2. Chạy chợ **không có Supabase**, để `imageBaseUrl` rỗng và data URI dùng được nguyên vẹn. Người vào là khách:

```bash
env -u SUPABASE_URL -u SUPABASE_ANON_KEY DATABASE_URL=postgres://postgres:test@localhost:54329/postgres npm run dev
```

3. Dùng Chrome DevTools MCP mở `http://localhost:5173/?name=Moc` và chờ 5 giây, nút Chất lượng để ở **Cao**. Chạy `evaluate_script` với `() => __perf.drawCalls`, rồi ghi lại số này làm **mốc** (ví dụ `DC0 = 38`). Sau đó tắt dev server.

- [ ] **Step 2: Import và kiểu trả về.** Trong `client/src/scene.ts`:
  - Đổi dòng `import { slotPosition, type Catalog, type CatalogStall } from "../../shared/catalog.ts";` thành:

```ts
import { slotPosition, type Catalog, type CatalogStall, type CategoryId } from "../../shared/catalog.ts";
import { STALL_D, STALL_W, counterPlacements, menuBoardPlacement, pickAnchor, skipLegacyItemRand } from "./counterLayout.ts";
import { counterMaterial, counterModel } from "./counterModels.ts";
import { instanceBox, type StallPicks } from "./picking.ts";
```

  - Trong `interface MarketScene`, thêm ngay sau trường `root: THREE.Group;`:

```ts
  /** Hộp va chạm (bảng menu + món trên quầy) của từng sạp có người thuê, để chọn bằng chuột/chạm. */
  pickables: StallPicks[];
```

- [ ] **Step 3: Texture bảng menu.** Thêm hàm này ngay sau hàm `bannerTexture`:

```ts
/** Mặt bảng menu: bảng đen viền gỗ, chữ "MENU" và vài dòng phấn. Mọi bảng dùng chung một texture. */
function menuBoardTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 200; // cùng tỉ lệ với mặt bảng 0.7 × 1.1 m
  const g = c.getContext("2d")!;
  g.fillStyle = "#8a5a32"; g.fillRect(0, 0, 128, 200);
  g.fillStyle = "#22262b"; g.fillRect(8, 8, 112, 184);
  g.fillStyle = "#f4f1ea"; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = `700 30px "Be Vietnam Pro", system-ui, sans-serif`;
  g.fillText("MENU", 64, 40);
  g.strokeStyle = "rgba(244, 241, 234, 0.55)"; g.lineWidth = 3;
  for (let i = 0; i < 5; i++) {
    g.beginPath(); g.moveTo(22, 80 + i * 22); g.lineTo(i % 2 ? 86 : 106, 80 + i * 22); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
```

- [ ] **Step 4: Danh sách trong vòng dựng sạp.**
  - Thay dòng

```ts
  const items: Xf[] = [], chalk: Xf[] = [], pots: Xf[] = [], bushes: Xf[] = [];
```

    bằng:

```ts
  const pots: Xf[] = [], bushes: Xf[] = [];
  // Bước 4: bảng menu và đồ trên quầy chỉ có ở sạp có người thuê; mỗi loại sản phẩm một InstancedMesh.
  const menuBoards: (Xf & { stallId: number })[] = [];
  const goods = new Map<CategoryId, (Xf & { stallId: number; productId: number })[]>();
  const picks = new Map<number, StallPicks>();
```

  - Thay hai dòng `const W = 5.4; // …` và `const D = 3.2; // …` bằng:

```ts
  const W = STALL_W; // bề ngang sạp theo trục z
  const D = STALL_D; // chiều sâu theo trục x
```

- [ ] **Step 5: Thay hộp giả và bảng phấn.** Trong vòng `for (const st of slots)`, thay toàn bộ đoạn từ comment `// Hàng hóa trên quầy (bước 4 sẽ thay bằng mô hình theo loại sản phẩm).` đến hết dòng `chalk.push({ … });` (gồm vòng `for` bày `items` và comment `// Bảng phấn chữ A trước sạp`) bằng:

```ts
    // Hộp giả của bước 1–3 đã bỏ, nhưng vẫn gọi rand() đủ số lần như cũ để cây, chậu, đèn ở mọi ô không đổi chỗ.
    skipLegacyItemRand(rand);
    if (st.stall) {
      const stallId = st.stall.id;
      const a = pickAnchor(st);
      picks.set(stallId, { stallId, ax: a.x, az: a.z, items: [] });
      // Đồ trên quầy: mỗi món là một instance trong mesh của loại đó, theo thứ tự trong catalog (sort_order).
      for (const c of counterPlacements(st, st.stall.counter)) {
        let list = goods.get(c.category);
        if (!list) goods.set(c.category, (list = []));
        list.push({ p: c.p, r: c.r, s: c.s, c: 0xffffff, stallId, productId: c.productId });
      }
      // Bảng menu ở góc quầy phía lối đi (đúng chỗ bảng phấn cũ).
      menuBoards.push({ ...menuBoardPlacement(st), c: 0xffffff, stallId });
    }
```

  Chỗ này có hai điểm cần giữ:
  - `c: 0xffffff` bắt buộc phải có, vì nhờ nó `instanced()` mới tạo `instanceColor`, thứ dùng để tô sáng.
  - Dòng `// Chậu cây ở góc` và các lệnh `rand()` của chậu nằm ngay sau đoạn này. Giữ nguyên.

- [ ] **Step 6: Tạo mesh và hộp va chạm.** Thay hai dòng

```ts
  add(instanced(box, lambert(0xffffff), items), true);
  add(instanced(box, lambert(0x22262b), chalk), true);
```

bằng:

```ts
  // ---- Bảng menu + đồ trên quầy: chọn được bằng chuột/chạm ----
  // Không phải decor: vẫn hiện ở chất lượng Thấp vì người mua cần bấm vào.
  const m4 = new THREE.Matrix4();
  if (menuBoards.length) {
    const unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
    const boardMesh = add(instanced(box, new THREE.MeshLambertMaterial({ map: menuBoardTexture() }), menuBoards));
    menuBoards.forEach((b, i) => {
      boardMesh.getMatrixAt(i, m4);
      picks.get(b.stallId)!.items.push({
        kind: "menu", stallId: b.stallId, productId: null, box: instanceBox(unit, m4), mesh: boardMesh, index: i,
      });
    });
  }
  const goodsMat = counterMaterial(); // một vật liệu cho mọi loại; màu nằm trong màu đỉnh
  for (const [cat, list] of goods) {
    const geo = counterModel(cat);
    const mesh = add(instanced(geo, goodsMat, list));
    list.forEach((g, i) => {
      mesh.getMatrixAt(i, m4);
      picks.get(g.stallId)!.items.push({
        kind: "product", stallId: g.stallId, productId: g.productId, box: instanceBox(geo.boundingBox!, m4), mesh, index: i,
      });
    });
  }
```

- [ ] **Step 7: Trả `pickables`.** Đổi dòng `return { decor, slots, root };` cuối hàm `buildMarket` thành:

```ts
  return { decor, slots, root, pickables: [...picks.values()] };
```

  `disposeMarket` không cần sửa. Nó duyệt `root` và giải phóng mọi geometry, vật liệu và texture. Vật liệu `goodsMat` dùng chung nên bị `dispose()` nhiều lần, nhưng việc này vô hại, giống `box` hiện nay.

- [ ] **Step 8: Kiểm tra**

Run: `npx vitest run client/src && npm run typecheck && npm run build`
Expected: test PASS. Typecheck chỉ báo lỗi ở `main.ts` nếu có chỗ dùng `MarketScene` theo cách khác; hiện tại không có, nên phải sạch. Build sạch.

- [ ] **Step 9: Commit**

```bash
git add client/src/scene.ts
git commit -m "Chợ 3D: đồ trên quầy theo loại sản phẩm, bảng menu, hộp va chạm cho từng sạp"
```

---

### Task 6: Khóa UI và popup sạp (`uiLock.ts`, `stallPopup.ts`)

**Files:** Tạo `client/src/uiLock.ts`, `client/src/stallPopup.ts`. Sửa `client/src/style.css`

Không có unit test cho DOM, vì repo chạy vitest trong node và không có jsdom. Logic đã được tách ra `stallData.ts` (Task 4). Popup được kiểm tra trên trình duyệt ở Task 9.

- [ ] **Step 1: Tạo `client/src/uiLock.ts`** (giống hệt Task 9 Step 6 của kế hoạch đơn hàng, đừng sửa chữ nào)

```ts
/** Đếm số lớp UI đang mở (modal, popup). Còn ít nhất một lớp thì chợ không nhận phím di chuyển. */
let count = 0;
const listeners = new Set<(locked: boolean) => void>();

/** Khóa; trả về hàm mở khóa (gọi nhiều lần cũng chỉ mở một lần). */
export function lockUi(): () => void {
  if (++count === 1) for (const fn of listeners) fn(true);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--count === 0) for (const fn of listeners) fn(false);
  };
}

export const uiLocked = () => count > 0;

export function onUiLockChange(fn: (locked: boolean) => void) { listeners.add(fn); }
```

- [ ] **Step 2: Tạo `client/src/stallPopup.ts`**

```ts
import type { ProductView, StallDetail } from "../../shared/catalog.ts";
import { formatVnd, thumbPath } from "../../shared/seller.ts";
import { browseOrder, groupProducts, productThumb, stepProduct } from "./stallData.ts";
import { lockUi } from "./uiLock.ts";

/**
 * Popup trong chợ: menu của sạp và chi tiết sản phẩm, viết bằng DOM thuần. Mọi chữ do người bán nhập
 * (tên sạp, tên, mô tả) đều đặt bằng textContent, không bao giờ dùng innerHTML.
 * Mỗi lúc chỉ có một popup. Khi popup mở, chợ không nhận phím di chuyển và Enter (lockUi).
 */

/** Phần nút ở chân popup sản phẩm. Mặc định: nút "Mua – Sắp có" bị khóa. */
export type ProductActions = (stall: StallDetail, product: ProductView) => HTMLElement;

export function comingSoonActions(): HTMLElement {
  const b = el("button", "sp-buy", "Mua – Sắp có");
  b.type = "button";
  b.disabled = true;
  b.title = "Tính năng mua hàng sắp có";
  return b;
}

let productActions: ProductActions = comingSoonActions;

/**
 * Thay phần nút ở chân popup sản phẩm. Hàm này được gọi lại mỗi lần đổi sản phẩm (‹ ›).
 * Bước 7 (mua hàng) gọi trong main.ts:
 *   setProductActions((stall, product) => buyButton({ id: stall.id, name: stall.name },
 *     { id: product.id, name: product.name, price: product.price }));
 */
export function setProductActions(fn: ProductActions): void { productActions = fn; }

export interface OpenStallPopup {
  stallId: number;
  /** Có: mở thẳng sản phẩm (bấm món trên quầy). Không: mở menu (bấm bảng menu). */
  productId?: number;
  /** Tên sạp lấy từ catalog, hiện trong lúc tải. */
  title?: string;
  /** Tải chi tiết sạp. main.ts truyền hàm có cache theo version. */
  load: (stallId: number) => Promise<StallDetail>;
}

interface Popup {
  root: HTMLElement;
  card: HTMLElement;
  unlock: () => void;
  zoom: HTMLElement | null;
  /** Chuyển sản phẩm bằng phím ← → (chỉ khi đang xem sản phẩm). */
  nav: ((dir: 1 | -1) => void) | null;
}

let cur: Popup | null = null;

export const stallPopupOpen = () => cur !== null;

export function openStallPopup(o: OpenStallPopup): void {
  closeStallPopup();
  const root = el("div", "sp-backdrop");
  const card = el("div", "sp-card");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.tabIndex = -1;
  root.append(card);
  // Chỉ bấm đúng nền tối mới đóng; bấm trong thẻ thì không.
  root.addEventListener("click", (e) => { if (e.target === root) closeStallPopup(); });
  document.body.append(root);
  const p: Popup = { root, card, unlock: lockUi(), zoom: null, nav: null };
  cur = p;
  addEventListener("keydown", onKey, true);
  void load(p, o);
}

export function closeStallPopup(): void {
  const p = cur;
  if (!p) return;
  cur = null;
  removeEventListener("keydown", onKey, true);
  p.root.remove();
  p.unlock();
}

function onKey(e: KeyboardEvent) {
  const p = cur;
  if (!p) return;
  if (e.key === "Escape") {
    e.preventDefault();
    if (p.zoom) closeZoom(p); else closeStallPopup(); // Esc lần đầu đóng ảnh lớn, lần sau đóng popup
  } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && p.nav && !p.zoom) {
    e.preventDefault();
    p.nav(e.key === "ArrowLeft" ? -1 : 1);
  }
}

async function load(p: Popup, o: OpenStallPopup) {
  p.nav = null;
  const { body } = frame(p, o.title ?? "Sạp hàng", null);
  body.append(el("p", "sp-status", "Đang tải…"));
  let stall: StallDetail;
  try {
    stall = await o.load(o.stallId);
  } catch {
    if (cur !== p) return; // đã đóng, hoặc đã mở popup khác trong lúc tải
    const retry = el("button", "sp-retry", "Thử lại");
    retry.type = "button";
    retry.addEventListener("click", () => void load(p, o));
    const box = el("div", "sp-status");
    box.append(el("p", "", "Không tải được, thử lại"), retry);
    body.replaceChildren(box);
    return;
  }
  if (cur !== p) return;
  if (o.productId === undefined) renderMenu(p, stall);
  else renderProduct(p, stall, o.productId);
}

/** Khung popup: đầu (‹ Menu, tiêu đề, ×), thân cuộn được, chân (nút). Vẽ lại mỗi lần đổi nội dung. */
function frame(p: Popup, title: string, back: (() => void) | null) {
  closeZoom(p);
  const head = el("header", "sp-head");
  if (back) {
    const b = el("button", "sp-back", "‹ Menu");
    b.type = "button";
    b.addEventListener("click", back);
    head.append(b);
  }
  const h = el("h2", "sp-title", title);
  h.id = "spTitle";
  const x = el("button", "sp-close", "×");
  x.type = "button";
  x.setAttribute("aria-label", "Đóng");
  x.addEventListener("click", () => closeStallPopup());
  head.append(h, x);
  const body = el("div", "sp-body");
  const footer = el("footer", "sp-footer");
  p.card.setAttribute("aria-labelledby", "spTitle");
  p.card.replaceChildren(head, body, footer);
  p.card.focus({ preventScroll: true });
  return { body, footer };
}

function renderMenu(p: Popup, stall: StallDetail) {
  p.nav = null;
  const { body } = frame(p, stall.name, null);
  // Ảnh menu: dải ảnh vuốt ngang (bản 400 px), bấm để phóng to (bản 1600 px).
  if (stall.menu.length) {
    const strip = el("div", "sp-strip");
    stall.menu.forEach((url, i) => {
      const b = el("button", "sp-strip-item");
      b.type = "button";
      b.setAttribute("aria-label", `Phóng to ảnh menu ${i + 1}`);
      b.append(img(thumbPath(url), `Ảnh menu ${i + 1}`));
      b.addEventListener("click", () => openZoom(p, stall.menu, i));
      strip.append(b);
    });
    body.append(strip);
  }
  const groups = groupProducts(stall.products);
  if (!groups.length) body.append(el("p", "sp-status", "Sạp chưa có sản phẩm."));
  for (const g of groups) {
    const list = el("ul", "sp-list");
    for (const prod of g.products) {
      const row = el("button", "sp-row");
      row.type = "button";
      const th = productThumb(prod);
      row.append(
        th ? img(th, "") : el("span", "sp-noimg", "Chưa có ảnh"),
        el("span", "sp-name", prod.name),
        el("span", "sp-price", formatVnd(prod.price)),
      );
      row.addEventListener("click", () => renderProduct(p, stall, prod.id));
      const li = el("li");
      li.append(row);
      list.append(li);
    }
    body.append(el("h3", "sp-cat", g.label), list);
  }
}

function renderProduct(p: Popup, stall: StallDetail, productId: number) {
  const order = browseOrder(stall.products);
  const prod = order.find((x) => x.id === productId);
  const { body, footer } = frame(p, prod?.name ?? stall.name, () => renderMenu(p, stall));
  p.nav = null;
  if (!prod) { body.append(el("p", "sp-status", "Sản phẩm này không còn bán.")); return; }
  const go = (dir: 1 | -1) => { const q = stepProduct(order, prod.id, dir); if (q) renderProduct(p, stall, q.id); };
  if (order.length > 1) p.nav = go;

  // Ảnh: bản 400 px (_s) trong popup, bấm ảnh lớn để xem bản 1600 px.
  if (prod.images.length) {
    let shown = 0;
    const main = el("button", "sp-main");
    main.type = "button";
    main.setAttribute("aria-label", "Phóng to ảnh");
    const mainImg = img(thumbPath(prod.images[0]), prod.name);
    main.append(mainImg);
    main.addEventListener("click", () => openZoom(p, prod.images, shown));
    body.append(main);
    if (prod.images.length > 1) {
      const thumbs = el("div", "sp-thumbs");
      prod.images.forEach((url, i) => {
        const t = el("button", i === 0 ? "sp-thumb on" : "sp-thumb");
        t.type = "button";
        t.setAttribute("aria-label", `Ảnh ${i + 1}`);
        t.append(img(thumbPath(url), ""));
        t.addEventListener("click", () => {
          shown = i;
          mainImg.src = thumbPath(url);
          [...thumbs.children].forEach((c, j) => c.classList.toggle("on", j === i));
        });
        thumbs.append(t);
      });
      body.append(thumbs);
    }
  } else {
    body.append(el("div", "sp-noimg big", "Chưa có ảnh"));
  }
  body.append(el("p", "sp-price big", formatVnd(prod.price)));
  if (prod.description) body.append(el("p", "sp-desc", prod.description)); // chỉ text; CSS giữ xuống dòng

  if (order.length > 1) {
    const nav = el("div", "sp-nav");
    const prev = el("button", "", "‹");
    prev.type = "button";
    prev.setAttribute("aria-label", "Sản phẩm trước");
    prev.addEventListener("click", () => go(-1));
    const next = el("button", "", "›");
    next.type = "button";
    next.setAttribute("aria-label", "Sản phẩm sau");
    next.addEventListener("click", () => go(1));
    nav.append(prev, el("span", "sp-count", `${order.indexOf(prod) + 1}/${order.length}`), next);
    footer.append(nav);
  }
  footer.append(productActions(stall, prod));
}

/** Xem ảnh lớn: hiện bản 400 px ngay, đổi sang bản 1600 px khi tải xong. */
function openZoom(p: Popup, urls: string[], start: number) {
  closeZoom(p);
  let i = start;
  const z = el("div", "sp-zoom");
  z.setAttribute("role", "dialog");
  z.setAttribute("aria-label", "Ảnh phóng to");
  const im = el("img");
  im.alt = "";
  im.decoding = "async";
  im.referrerPolicy = "no-referrer";
  const count = el("span", "sp-count");
  const show = () => {
    const full = urls[i];
    im.src = thumbPath(full);
    count.textContent = `${i + 1}/${urls.length}`;
    const pre = new Image();
    pre.referrerPolicy = "no-referrer";
    pre.onload = () => { if (urls[i] === full && p.zoom === z) im.src = full; };
    pre.src = full;
  };
  const close = el("button", "sp-close sp-zoom-close", "×");
  close.type = "button";
  close.setAttribute("aria-label", "Đóng ảnh");
  close.addEventListener("click", () => closeZoom(p));
  z.append(im, close);
  if (urls.length > 1) {
    const prev = el("button", "sp-zoom-prev", "‹");
    prev.type = "button";
    prev.setAttribute("aria-label", "Ảnh trước");
    prev.addEventListener("click", () => { i = (i - 1 + urls.length) % urls.length; show(); });
    const next = el("button", "sp-zoom-next", "›");
    next.type = "button";
    next.setAttribute("aria-label", "Ảnh sau");
    next.addEventListener("click", () => { i = (i + 1) % urls.length; show(); });
    z.append(prev, next, count);
  }
  // Bấm vào ảnh hoặc nền tối thì đóng ảnh, quay lại popup.
  z.addEventListener("click", (e) => { if (e.target === z || e.target === im) closeZoom(p); });
  p.root.append(z);
  p.zoom = z;
  show();
}

function closeZoom(p: Popup) {
  p.zoom?.remove();
  p.zoom = null;
}

function img(src: string, alt: string): HTMLImageElement {
  const i = el("img");
  i.alt = alt;
  i.loading = "lazy";
  i.decoding = "async";
  i.referrerPolicy = "no-referrer";
  i.addEventListener("error", () => i.classList.add("broken"), { once: true });
  i.src = src;
  return i;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
```

- [ ] **Step 3: CSS.** Thêm vào cuối `client/src/style.css`:

```css
/* ---- Popup sạp: menu, sản phẩm, ảnh lớn (bước 4) ---- */
.sp-backdrop { position: fixed; inset: 0; z-index: 8; display: grid; place-items: center; padding: 16px; background: rgba(20, 24, 30, 0.45); }
.sp-card { width: min(520px, 100%); max-height: min(86vh, 760px); display: flex; flex-direction: column; background: rgba(22, 24, 28, 0.96); border: 1px solid var(--panel-line); border-radius: 14px; overflow: hidden; outline: none; }
.sp-head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--panel-line); }
.sp-title { flex: 1; min-width: 0; margin: 0; font-size: 17px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sp-close, .sp-back, .sp-nav button, .sp-retry, .sp-zoom-prev, .sp-zoom-next { background: rgba(255, 255, 255, 0.1); color: var(--text); border: 0; border-radius: 8px; padding: 6px 12px; font: inherit; cursor: pointer; }
.sp-close { font-size: 20px; line-height: 1; padding: 4px 10px; }
.sp-body { overflow-y: auto; overscroll-behavior: contain; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.sp-footer { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-top: 1px solid var(--panel-line); }
.sp-footer:empty { display: none; }
.sp-footer > :last-child { margin-left: auto; }
.sp-status { color: var(--muted); text-align: center; margin: 24px 0; }
.sp-strip { display: flex; gap: 8px; overflow-x: auto; scroll-snap-type: x mandatory; }
.sp-strip-item { flex: 0 0 72%; aspect-ratio: 4 / 3; scroll-snap-align: start; padding: 0; border: 0; border-radius: 10px; overflow: hidden; background: #111; cursor: zoom-in; }
.sp-strip-item img, .sp-main img { width: 100%; height: 100%; object-fit: cover; display: block; }
.sp-cat { margin: 6px 0 0; font-size: 13px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
.sp-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.sp-row { width: 100%; display: grid; grid-template-columns: 56px 1fr auto; align-items: center; gap: 10px; padding: 6px; background: rgba(255, 255, 255, 0.04); color: var(--text); border: 0; border-radius: 10px; font: inherit; text-align: left; cursor: pointer; }
.sp-row:hover, .sp-row:focus-visible { background: rgba(255, 255, 255, 0.1); }
.sp-row img, .sp-noimg { width: 56px; height: 56px; border-radius: 8px; object-fit: cover; background: #2a2e35; }
.sp-noimg { display: grid; place-items: center; font-size: 10px; color: var(--muted); text-align: center; }
.sp-noimg.big { width: 100%; height: auto; aspect-ratio: 4 / 3; font-size: 14px; }
.sp-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sp-price { color: var(--warn); font-weight: 700; white-space: nowrap; }
.sp-price.big { font-size: 20px; margin: 0; }
.sp-main { aspect-ratio: 4 / 3; padding: 0; border: 0; border-radius: 10px; overflow: hidden; background: #111; cursor: zoom-in; }
.sp-thumbs { display: flex; gap: 6px; overflow-x: auto; }
.sp-thumb { flex: 0 0 56px; height: 56px; padding: 0; border: 2px solid transparent; border-radius: 8px; overflow: hidden; background: #111; cursor: pointer; }
.sp-thumb.on { border-color: var(--accent); }
.sp-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.sp-desc { margin: 0; white-space: pre-line; overflow-wrap: anywhere; color: #d9dde3; line-height: 1.5; }
.sp-nav { display: flex; align-items: center; gap: 8px; }
.sp-count { color: var(--muted); font-size: 13px; }
.sp-buy { padding: 10px 16px; border: 0; border-radius: 10px; background: var(--accent); color: #fff; font: inherit; font-weight: 700; cursor: pointer; }
.sp-buy:disabled { opacity: 0.45; cursor: not-allowed; }
.sp-zoom { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; padding: 16px; background: rgba(0, 0, 0, 0.88); }
.sp-zoom img { max-width: 100%; max-height: 100%; object-fit: contain; }
.sp-zoom-close { position: absolute; top: 12px; right: 12px; }
.sp-zoom-prev, .sp-zoom-next { position: absolute; top: 50%; transform: translateY(-50%); font-size: 24px; }
.sp-zoom-prev { left: 8px; }
.sp-zoom-next { right: 8px; }
.sp-zoom .sp-count { position: absolute; bottom: 14px; left: 50%; transform: translateX(-50%); }
img.broken { visibility: hidden; }
/* Điện thoại: popup thành tấm trượt từ dưới lên, chiếm hết bề ngang. */
@media (max-width: 560px) {
  .sp-backdrop { padding: 0; place-items: end stretch; }
  .sp-card { width: 100%; max-height: 88vh; border-radius: 14px 14px 0 0; }
}
```

- [ ] **Step 4: Kiểm tra**

Run: `npm run typecheck && npm run build`
Expected: sạch.

- [ ] **Step 5: Commit**

```bash
git add client/src/uiLock.ts client/src/stallPopup.ts client/src/style.css
git commit -m "Popup sạp (DOM thuần): menu, sản phẩm, ảnh lớn, nút Mua – Sắp có qua setProductActions; uiLock"
```

---

### Task 7: Nối vào `main.ts`: hover, bấm/chạm, khóa phím, cache

**Files:** Sửa `client/src/main.ts`, `client/index.html`

- [ ] **Step 1: Import.**
  - Đổi `import type { MeView } from "../../shared/catalog.ts";` thành:

```ts
import type { MeView, StallDetail } from "../../shared/catalog.ts";
```

  - Thêm ngay sau dòng `import { loadLook, loadName, openCustomizer, saveLook, saveName } from "./customizer.ts";`:

```ts
import { pickNearest, setHighlight, type Pickable } from "./picking.ts";
import { openStallPopup, stallPopupOpen } from "./stallPopup.ts";
import { StallDetailCache } from "./stallData.ts";
import { onUiLockChange, uiLocked } from "./uiLock.ts";
```

- [ ] **Step 2: Cache chi tiết sạp.**
  - Ngay sau dòng `applyQuality();` (dòng đứng ngay sau `const bubbles = new ChatBubbles(scene);`), thêm:

```ts
/** Chi tiết sạp cho popup: tải khi bấm lần đầu, giữ theo version của sạp trong catalog. */
const stallCache = new StallDetailCache((id) => api<StallDetail>(`/api/stalls/${id}`, { auth: false }));
```

  - Trong hàm `reloadCatalog`, ngay sau dòng `catalogJson = json;`, thêm:

```ts
  stallCache.prune(next.stalls); // sạp đổi version hoặc bị gỡ → lần bấm sau tải lại
  forgetHover();
```

- [ ] **Step 3: Khóa phím khi popup mở.**
  - Trong listener `keydown` ở khối `// ---------- Điều khiển ----------`, đổi dòng `if (isTyping() || customizing) return;` thành:

```ts
  if (isTyping() || customizing || uiLocked()) return; // popup đang mở: không đi, không mở chat
```

  - Ngay sau dòng `addEventListener("blur", () => keys.clear());`, thêm:

```ts
// Mở popup giữa lúc đang giữ phím hoặc đang đi tới điểm đã chạm → dừng lại.
onUiLockChange((locked) => { if (locked) { keys.clear(); moveTarget = null; } });
```

- [ ] **Step 4: Chọn vật bằng chuột/chạm.** Thay toàn bộ listener `canvas.addEventListener("pointerup", …)` (từ `canvas.addEventListener("pointerup", (e) => {` đến `});` ngay trước dòng `$("perfToggle")…`) bằng:

```ts
canvas.addEventListener("pointerup", (e) => {
  if (drag && drag.moved <= 6 && !customizing) {
    // Bấm/chạm (không kéo) vào bảng menu hoặc món trên quầy: mở popup, không đi tới đó.
    const pick = pickAt(e.clientX, e.clientY);
    if (pick) openPick(pick);
    else {
      const ndc = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const hit = raycaster.ray.intersectPlane(groundPlane, new THREE.Vector3());
      if (hit) moveTarget = { x: clamp(hit.x, bounds.minX, bounds.maxX), z: clamp(hit.z, bounds.minZ, bounds.maxZ) };
    }
  }
  drag = null;
});

// ---------- Chọn bảng menu / món trên quầy (bước 4) ----------
/** Vị trí chuột trên canvas. Chỉ chuột mới có hover; với cảm ứng thì chạm là chọn. */
const pointer = { x: 0, y: 0, hover: false };
canvas.addEventListener("pointermove", (e) => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.hover = e.pointerType === "mouse";
});
canvas.addEventListener("pointerleave", () => { pointer.hover = false; });

const pickNdc = new THREE.Vector2();
/** Vật dưới điểm (clientX, clientY): chỉ thử hộp của các sạp có giữa quầy cách người chơi ≤ 8 m. */
function pickAt(clientX: number, clientY: number): Pickable | null {
  if (!me || customizing || uiLocked()) return null;
  pickNdc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
  raycaster.setFromCamera(pickNdc, camera);
  return pickNearest(raycaster.ray, market.pickables, my.x, my.z);
}

let hovered: Pickable | null = null;
function setHovered(p: Pickable | null) {
  if (p === hovered) return;
  if (hovered) setHighlight(hovered, false);
  hovered = p;
  if (p) setHighlight(p, true);
  canvas.style.cursor = p ? "pointer" : "";
}
/**
 * Gọi mỗi khung hình: camera và người chơi di chuyển nên vật dưới chuột có thể đổi dù chuột đứng yên.
 * Mỗi lần chỉ vài chục phép thử tia–hộp. Đang kéo xoay camera thì không tô sáng.
 */
function updateHover() {
  setHovered(pointer.hover && !(drag && drag.moved > 6) ? pickAt(pointer.x, pointer.y) : null);
}
/** Chợ vừa dựng lại: vật đang sáng thuộc cảnh cũ (đã giải phóng), chỉ cần quên nó đi, không đổi màu. */
function forgetHover() {
  hovered = null;
  canvas.style.cursor = "";
}

const catalogStall = (id: number) => catalog.stalls.find((s) => s.id === id);
function openPick(p: Pickable) {
  setHovered(null);
  openStallPopup({
    stallId: p.stallId,
    productId: p.productId ?? undefined,
    title: catalogStall(p.stallId)?.name,
    load: (id) => stallCache.get(id, catalogStall(id)?.version ?? 0),
  });
}
```

- [ ] **Step 5: Hover mỗi khung hình.** Trong hàm `frame(now)`, ngay trước dòng `renderer.render(scene, camera);`, thêm:

```ts
  updateHover();
```

- [ ] **Step 6: Trợ giúp cho test tự động.** Trong object `(window as any).__game = { … }`, thêm các trường sau ngay sau `remoteLook: …,` (trước dấu `};`):

```ts
  get popupOpen() { return stallPopupOpen(); },
  get myPos() { return { x: my.x, z: my.z }; },
  /** Số vật chọn được trong cảnh (bảng menu + món trên quầy). */
  get pickables() { return market.pickables.reduce((n, s) => n + s.items.length, 0); },
  stallIdAt: (code: string) => market.slots.find((s) => s.code === code)?.stall?.id ?? null,
  /** Đi tới điểm (x, z) như khi chạm mặt đất. */
  goTo: (x: number, z: number) => {
    moveTarget = { x: clamp(x, bounds.minX, bounds.maxX), z: clamp(z, bounds.minZ, bounds.maxZ) };
  },
  /** Quay camera nhìn về điểm (x, z). */
  faceTo: (x: number, z: number) => { camYaw = Math.atan2(x - my.x, z - my.z); },
  /** Toạ độ màn hình (px) của bảng menu (productId = null) hoặc món trên quầy; null nếu không có hoặc ở sau camera. */
  pickPoint: (stallId: number, productId: number | null = null) => {
    const it = market.pickables.find((s) => s.stallId === stallId)?.items.find((i) => i.productId === productId);
    if (!it) return null;
    const v = it.box.getCenter(new THREE.Vector3()).project(camera);
    if (v.z > 1) return null;
    return { x: Math.round(((v.x + 1) / 2) * innerWidth), y: Math.round(((1 - v.y) / 2) * innerHeight) };
  },
```

- [ ] **Step 7: Dòng gợi ý.** Trong `client/index.html`, đổi nội dung `<div class="hint" id="hint">…</div>` thành:

```html
  <div class="hint" id="hint">WASD / phím mũi tên để đi · Chạm/nhấp mặt đất để đi tới · Kéo để xoay camera · Bấm bảng MENU hoặc món trên quầy để xem hàng</div>
```

- [ ] **Step 8: Kiểm tra**

Run: `npx vitest run && npm run typecheck && npm run build`
Expected: tất cả PASS, sạch.

- [ ] **Step 9: Commit**

```bash
git add client/src/main.ts client/index.html
git commit -m "Chợ 3D: rê chuột tô sáng, bấm/chạm bảng menu hoặc món trên quầy mở popup; khóa phím khi popup mở"
```

---

### Task 8: Tài liệu

**Files:** Sửa `README.md`

- [ ] **Step 1: Mục cho người mua.** Thêm mục mới ngay **sau** mục "Trang quản lý sạp `/seller/`" (tiêu đề `###`, do bước 3 thêm), trước đoạn tiếp theo cùng cấp:

```markdown
### Người mua: xem hàng trong chợ

- **Đồ trên quầy:** mỗi sạp có người thuê bày tối đa 5 món mà người bán đã chọn "Bày trên quầy" ở `/seller/`, theo thứ tự người bán sắp xếp. Mỗi loại có một mô hình riêng: điện thoại, tai nghe, laptop, đĩa bánh, ly trà sữa, gấu bông, chồng áo, và hộp quà cho loại Khác.
- **Bảng menu:** bảng đen chữ **MENU** ở góc quầy phía lối đi. Ô "Cho thuê" không có bảng.
- **Chọn:** đứng cách quầy ≤ 8 m, rê chuột lên bảng menu hoặc một món: con trỏ thành bàn tay và vật đó sáng lên. Bấm (trên điện thoại thì chạm) để mở popup. Bấm vào vật thì nhân vật không đi tới đó. Kéo để xoay camera vẫn như cũ và không mở popup.
- **Popup menu:** ảnh menu (vuốt ngang, bấm để phóng to) và danh sách sản phẩm theo loại (ảnh nhỏ, tên, giá). Bấm một sản phẩm để xem chi tiết.
- **Popup sản phẩm:**
  - ảnh (bản 400 px, bấm để xem bản 1600 px);
  - giá, mô tả;
  - nút ‹ › hoặc phím ← → để xem sản phẩm khác của sạp; nút **‹ Menu** để quay lại menu;
  - nút **Mua – Sắp có** (chưa bấm được).
- **Đóng:** Esc hoặc bấm ra ngoài popup. Khi popup mở, phím di chuyển và Enter (chat) bị khóa.
- **Dữ liệu:** `GET /api/stalls/:id` chỉ được tải khi bấm vào sạp lần đầu, rồi giữ lại cho tới khi `version` của sạp trong catalog đổi (người bán sửa gì thì version tăng). Tải lỗi thì popup hiện "Không tải được, thử lại" kèm nút Thử lại.
- **Chi phí đồ họa:**
  - Mỗi loại đang có hàng là một InstancedMesh (≤ 150 tam giác mỗi món), cộng một InstancedMesh cho mọi bảng menu.
  - Ở chất lượng Cao, thêm tối đa 7 draw call so với trước; ở chất lượng Thấp, thêm tối đa 9, vì đồ trên quầy và bảng menu không bị ẩn. Số này không tăng theo số sạp.
  - Tô sáng chỉ đổi màu một instance.
  - Chọn vật chỉ thử tia với hộp của các sạp gần, không raycast vào mesh.
```

- [ ] **Step 2: Dòng điều khiển.** Ở mục "Chạy", trong dòng bắt đầu bằng `- **WASD / phím mũi tên**: đi`, thêm vào cuối dòng: ` · **bấm bảng MENU / món trên quầy**: xem hàng (≤ 8 m)`.

- [ ] **Step 3: Cấu trúc.** Trong khối "Cấu trúc", thêm các dòng sau ngay sau dòng `src/scene.ts …` (giữ cách căn cột như các dòng xung quanh):
  - `src/counterLayout.ts vị trí 5 món trên quầy, bảng menu (hàm thuần)`
  - `src/counterModels.ts mô hình low-poly 8 loại sản phẩm (màu đỉnh)`
  - `src/picking.ts       hộp va chạm, chọn vật tia–hộp trong 8 m, tô sáng`
  - `src/stallData.ts     nhóm sản phẩm, thứ tự ‹ ›, cache chi tiết sạp theo version`
  - `src/stallPopup.ts    popup menu / sản phẩm (DOM thuần)`
  - `src/uiLock.ts        khóa phím di chuyển khi có popup/modal`

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "Tài liệu: người mua xem hàng trong chợ (đồ trên quầy, bảng menu, popup)"
```

---

### Task 9: Kiểm tra tổng thể và trên trình duyệt

**Files:** không tạo mới. Chỉ sửa nếu phát hiện lỗi; sửa thì commit riêng và nêu rõ lỗi.

- [ ] **Step 1: Toàn bộ test, typecheck, build**

Run: `npx vitest run && npm run typecheck && npm run build`
Expected: tất cả PASS, sạch.

- [ ] **Step 2: Không có innerHTML với dữ liệu**

Run: `grep -n "innerHTML\|insertAdjacentHTML\|outerHTML" client/src/stallPopup.ts client/src/stallData.ts client/src/picking.ts`
Expected: không in gì.

- [ ] **Step 3: Dữ liệu và server.** Chạy lại khối SQL ở Task 5 Step 1 (mục 1) để chắc chắn dữ liệu thử còn nguyên, rồi chạy server như Task 5 Step 1 (mục 2), tức không có `SUPABASE_URL`. Dùng Chrome DevTools MCP mở `http://localhost:5173/?name=Mua` và chờ 5 giây.

- [ ] **Step 4: Nhìn cảnh**
  - `evaluate_script`: `() => ({ picks: __game.pickables, a01: __game.stallIdAt("A01"), a02: __game.stallIdAt("A02") })`. Có 24 sạp mẫu, nên `picks` = 24 bảng menu + 5 + 3 món = **32**.
  - `evaluate_script` với `async () => { __game.goTo(-5.6, 1); await new Promise(r => setTimeout(r, 3000)); __game.faceTo(-7.5, 0); await new Promise(r => setTimeout(r, 800)); }`, rồi `take_screenshot`. Phải thấy:
    - 5 mô hình khác nhau trên quầy A01, cách đều nhau, đứng trên mặt quầy, quay ra lối đi;
    - bảng MENU ở góc quầy.

    Làm tương tự với A02 (`goTo(-5.6, 7.5)`, `faceTo(-7.5, 6.5)`): có gấu bông, chồng áo, hộp quà. Ô B01 (`faceTo(7.5, 0)`): có bảng menu nhưng không có món. Cây, chậu và đèn nằm ở cùng chỗ như ảnh chụp trước bước 4 (nếu có).

- [ ] **Step 5: Rê chuột, bấm, kéo.** Dùng `evaluate_script`. Chuột thật có `pointerId` 1, nên `setPointerCapture` vẫn chạy với sự kiện giả:

```js
async () => {
  const g = __game, id = g.stallIdAt("A01");
  const c = document.querySelector("#app canvas");
  const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const at = (pt, type, extra = {}) => c.dispatchEvent(new PointerEvent(type, {
    clientX: pt.x, clientY: pt.y, pointerId: 1, pointerType: "mouse", isPrimary: true, bubbles: true, ...extra }));
  g.goTo(-5.6, 1); await new Promise((r) => setTimeout(r, 3000));
  g.faceTo(-7.5, 0); await new Promise((r) => setTimeout(r, 800));
  const pt = g.pickPoint(id, null);
  at(pt, "pointermove"); await frames();
  const hoverCursor = c.style.cursor;
  // Kéo từ bảng menu sang ngang 40 px: xoay camera, KHÔNG mở popup.
  at(pt, "pointerdown"); at({ x: pt.x + 40, y: pt.y }, "pointermove"); at({ x: pt.x + 40, y: pt.y }, "pointerup");
  await frames();
  const afterDrag = g.popupOpen;
  g.faceTo(-7.5, 0); await new Promise((r) => setTimeout(r, 800));
  const pt2 = g.pickPoint(id, null);
  const before = g.myPos;
  at(pt2, "pointermove"); at(pt2, "pointerdown"); at(pt2, "pointerup");
  await new Promise((r) => setTimeout(r, 800));
  return { hoverCursor, afterDrag, open: g.popupOpen, moved: g.myPos.x !== before.x || g.myPos.z !== before.z,
    title: document.querySelector(".sp-title")?.textContent, rows: document.querySelectorAll(".sp-row").length,
    cats: [...document.querySelectorAll(".sp-cat")].map((e) => e.textContent), menuImgs: document.querySelectorAll(".sp-strip-item").length };
}
```

  Kết quả mong đợi:
  - `hoverCursor: "pointer"`, `afterDrag: false`, `open: true`, `moved: false`;
  - `title` là tên sạp A01, `rows: 7`, `menuImgs: 2`;
  - `cats` bắt đầu bằng `"Điện thoại"` (theo `sort_order`).

  Chụp ảnh popup.

- [ ] **Step 6: Trong popup**
  - Đếm request: `list_network_requests` lọc theo `/api/stalls/`. Có đúng **1** request `/api/stalls/<id A01>`.
  - Bấm ảnh menu thứ nhất (`click` vào `.sp-strip-item`): lớp ảnh lớn hiện ra với "1/2", và ‹ › đổi được ảnh.
  - Nhấn `Escape` (`press_key`): lớp ảnh đóng, popup vẫn mở. Nhấn `Escape` lần nữa: popup đóng (`__game.popupOpen === false`).
  - Mở lại bảng menu A01 như ở Step 5: popup hiện ngay, và `list_network_requests` vẫn chỉ có **1** request (dùng cache).
  - Bấm dòng "iPhone 12 cũ 128GB". Phải thấy:
    - ảnh lớn và 3 ảnh nhỏ; bấm ảnh nhỏ thứ hai thì ảnh lớn đổi theo;
    - giá `7.500.000 ₫`;
    - mô tả xuống dòng đúng chỗ `\n`;
    - footer có `‹ 1/7 ›` và nút "Mua – Sắp có" bị khóa (`disabled`).
  - Bấm › hai lần, rồi nhấn phím `ArrowLeft`: số đếm lần lượt là 2/7, 3/7, rồi 2/7.
  - Bấm "‹ Menu": quay về danh sách.
  - Khi popup đang mở, `press_key` `w` trong 1 giây: `__game.myPos` không đổi. Nhấn `Enter`: ô chat **không** được focus (`document.activeElement.id !== "chatInput"`).
  - Bấm vào nền tối ngoài thẻ (`evaluate_script`: `document.querySelector(".sp-backdrop").click()`): popup đóng.

- [ ] **Step 7: Món trên quầy và dữ liệu độc hại**
  - Lấy `productId` của món thứ ba trên quầy A01: `evaluate_script`: `async () => (await (await fetch("/api/stalls")).json()).stalls.find(s => s.slot === 0).counter[2].productId`. Bấm vào `pickPoint(idA01, productId)` như Step 5. Popup sản phẩm "ThinkPad T480" mở thẳng, có nút ‹ Menu.
  - Mở menu A02 và bấm dòng `<img src=x onerror=alert(1)>`. Tên hiện **nguyên văn** như chữ, mô tả hiện chữ `<b>không được in đậm</b>` không in đậm, và không có hộp thoại `alert` (`list_console_messages` không có lỗi, MCP không báo dialog).

- [ ] **Step 8: Lỗi tải và thử lại.** Với một sạp chưa mở lần nào (B02, chưa có trong cache):

```js
() => { const orig = window.fetch; window.__origFetch = orig;
  window.fetch = (u, i) => String(u).startsWith("/api/stalls/") ? Promise.reject(new TypeError("offline")) : orig(u, i); }
```

  - Bấm bảng menu B02 (`goTo(5.6, 7.5)`, `faceTo(7.5, 6.5)`, `pickPoint(stallIdAt("B02"), null)`). Popup hiện "Không tải được, thử lại" và nút **Thử lại**.
  - Khôi phục `window.fetch = window.__origFetch`, rồi bấm **Thử lại**: menu B02 hiện ra ("Sạp chưa có sản phẩm.").

- [ ] **Step 9: Cache mất hiệu lực khi version đổi**

```bash
docker exec -i market3d-pg psql -U postgres -v ON_ERROR_STOP=1 -c \
  "update products set name = 'iPhone 12 (đã giảm giá)' where name = 'iPhone 12 cũ 128GB'; update stalls set version = version + 1 where slot = 0 and deleted_at is null;"
touch server/index.ts   # tsx watch khởi động lại server → catalog đọc lại từ DB
```

  - Client hiện "Server đang khởi động lại…", tự vào lại, rồi tải lại catalog. Chờ khoảng 10 giây.
  - Mở lại menu A01: `list_network_requests` có thêm **1** request `/api/stalls/<id A01>` mới, và danh sách hiện "iPhone 12 (đã giảm giá)".

- [ ] **Step 10: Hiệu năng.** Đưa người chơi về chỗ đứng lúc vào chợ (tải lại trang `?name=Mua`), chờ 5 giây, nút Chất lượng ở **Cao**. `evaluate_script`: `() => ({ ...__perf })`.
  - `drawCalls` − `DC0` (mốc ở Task 5 Step 1) phải **≤ 7**. Có thể lệch ±2 do nhãn tên hoặc nhân vật; khi đó đo lại.
  - FPS không thấp hơn lúc đo mốc, và ≥ 55 trên máy dev.
  - Bấm nút Chất lượng sang **Thấp**: bảng menu và đồ trên quầy vẫn hiện (chụp ảnh).
  - Đi dọc dãy bằng `goTo(0, 70)` trong 10 giây, rồi đọc `__perf.frameP95`. Số này không tăng rõ so với trước, vì hover chỉ thử vài chục hộp mỗi khung hình.

- [ ] **Step 11: Điện thoại.** `resize_page` 375×740, tải lại trang.
  - Chạm bằng sự kiện giả `pointerType: "touch"` (giống Step 5 nhưng không gửi `pointermove` trước). Popup mở thành tấm trượt từ dưới lên, chiếm hết bề ngang. Chụp ảnh.
  - Không có con trỏ hay tô sáng nào còn lại sau khi chạm.
  - Dải ảnh menu cuộn ngang được.
  - Xong thì `resize_page` về kích thước cũ.

- [ ] **Step 12: Console.** `list_console_messages`: không có lỗi nào từ `stallPopup`, `picking` hoặc `scene`. Lỗi `TypeError: offline` cố ý gây ra ở Step 8 không tính.

- [ ] **Step 13: Commit (chỉ khi có sửa)**

```bash
git add <các file đã sửa>
git commit -m "Sửa lỗi phát hiện khi kiểm tra tổng thể bước 4: <mô tả ngắn>"
```

---

## Tự rà soát (đã làm khi viết)

- **Phủ spec bước 4 (§7):**
  - Đồ trên quầy theo loại (tối đa 5 món, theo `sort_order`, mỗi loại một InstancedMesh, loại `other` là hộp quà): Task 1, 2, 5.
  - Bảng menu ở góc quầy phía lối đi, mọi bảng dùng chung một InstancedMesh: Task 1 và 5.
  - Hộp va chạm `THREE.Box3` cho bảng menu và từng món, chỉ thử với sạp trong 8 m, hover có `cursor: pointer` và đổi màu instance, chạm là chọn: Task 3, 5, 7.
  - Popup menu (ảnh vuốt và phóng to, sản phẩm theo loại có ảnh nhỏ, tên, giá) và popup sản phẩm (400 px → 1600 px, giá `vi-VN`, mô tả chỉ là text, ‹ ›, Mua "Sắp có"): Task 6.
  - Esc hoặc bấm nền để đóng, khóa phím di chuyển và chat: Task 6 và 7.
  - Tải khi bấm lần đầu, cache theo `version`: Task 4 và 7.
  - "Không tải được, thử lại" (§10): Task 6.
  - Kiểm tra trên trình duyệt (§11): Task 9.
- **Test logic thuần (node, không DOM):**
  - vị trí 5 món, căn giữa, quay ra lối đi, bên trái và bên phải;
  - giữ đúng số lần gọi `rand()`;
  - giới hạn tam giác và kích thước của 8 mô hình;
  - chọn hộp gần nhất, lọc theo 8 m, tia trượt;
  - `instanceBox` với tỉ lệ và với xoay;
  - tô sáng rồi trả màu;
  - nhóm theo loại, thứ tự ‹ ›, quay vòng, ảnh `_s`;
  - cache: cùng version, đổi version, lỗi rồi thử lại, `prune`.
- **Thứ tự `rand()`:** `skipLegacyItemRand` gọi đúng 1 + 4n lần như vòng bày hộp giả cũ, và vị trí trong vòng lặp vẫn như cũ (sau biển tên, trước chậu cây). Nhờ vậy chậu, cây và đèn ở mọi ô giữ nguyên chỗ, kể cả khi một ô đổi từ "Cho thuê" sang có sạp.
- **An toàn:**
  - Mọi chữ của người bán đi qua `textContent`. Task 9 Step 2 grep để chặn `innerHTML`, Step 7 thử với tên chứa thẻ HTML.
  - Ảnh chỉ được gán vào `img.src` từ URL do server tạo (`imageBaseUrl` + đường dẫn trong DB).
  - Popup không gửi token: `GET /api/stalls/:id` là API công khai, gọi với `auth: false`.
- **Hiệu năng:**
  - Số draw call thêm vào là cố định (Cao ≤ 7, Thấp ≤ 9), không tăng theo số sạp.
  - Mỗi món ≤ 150 tam giác.
  - Hover mỗi khung hình chỉ thử khoảng 3 sạp × 6 hộp, không raycast mesh.
  - Đổi màu instance chỉ tải lại một buffer nhỏ.
- **Rà placeholder:** không có TBD. Mọi đoạn sửa `scene.ts` và `main.ts` đều neo vào dòng code hiện có, sau khi bước 3 đã merge (`main.ts` khi đó có `ApiError`, `meBlocked`, `#sellerLink`; các neo ở đây không đụng tới những chỗ đó).
- **Tên dùng nhất quán:**
  - Bố cục: `STALL_W`, `STALL_D`, `COUNTER_TOP_Y`, `COUNTER_GAP`, `MODEL_SCALE`, `counterPlacements`, `menuBoardPlacement`, `pickAnchor`, `counterX`, `skipLegacyItemRand`.
  - Mô hình: `counterModel`, `counterMaterial`, `triangleCount`, `MODEL_TRIS_MAX`.
  - Chọn vật: `Pickable`, `StallPicks`, `PICK_RADIUS`, `pickNearest`, `instanceBox`, `setHighlight`, `HOVER_COLOR`.
  - Dữ liệu: `groupProducts`, `browseOrder`, `stepProduct`, `productThumb`, `StallDetailCache` (`get`, `prune`, `size`).
  - Popup: `openStallPopup`, `closeStallPopup`, `stallPopupOpen`, `setProductActions`, `comingSoonActions`, `ProductActions`.
  - Khóa UI: `lockUi`, `uiLocked`, `onUiLockChange`.
  - `main.ts`: `pickAt`, `setHovered`, `updateHover`, `forgetHover`, `openPick`, `stallCache`.
  - Từ bước 3: `thumbPath`, `formatVnd`, `COUNTER_MAX`.
- **Rủi ro còn lại:**
  - **Không có che khuất:** tia không bị cột sạp hay nhân vật chặn, nên có thể chọn được món nằm sau một nhân vật khác. Trong bán kính 8 m thì chấp nhận được. Cần thì sau này thêm phép thử với hộp của cột.
  - **Màu tô sáng lớn hơn 1:** cần `instanceColor` dạng Float32 (mặc định của three r187). Nếu bản three sau này đổi kiểu, tô sáng chỉ còn trắng, không sáng hơn.
  - **Mô hình chỉ được kiểm tra bằng số đo:** test chỉ kiểm tra kích thước và số tam giác. Hình dáng cần một người nhìn ảnh chụp ở Task 9 Step 4 và có thể chỉnh tham số `part(...)`.
  - **Popup mở trong lúc catalog đổi** vẫn hiện dữ liệu cũ cho tới khi đóng rồi mở lại. Cache đã được `prune`, nên lần mở sau có dữ liệu mới.
  - **Ảnh thử là data URI**, không phải `.webp`, nên `thumbPath` giữ nguyên URL và bản nhỏ trùng bản lớn. Luồng thật `a.webp` → `a_s.webp` đã có unit test, còn trên trình duyệt chỉ thử được khi có Supabase và ảnh thật do người bán upload (bước 3).
  - **Sự kiện chuột giả trong Task 9:** nếu Chrome từ chối `setPointerCapture(1)`, console có `NotFoundError` từ listener `pointerdown`. Lỗi này chỉ do cách test. Biến `drag` đã được gán trước lệnh đó, nên luồng bấm vẫn chạy.
  - **Merge với kế hoạch đơn hàng:** xem mục "Phối hợp". Xung đột chỉ có thể xảy ra ở ba dòng của Task 9 Step 13 bên đó trong `main.ts`.
