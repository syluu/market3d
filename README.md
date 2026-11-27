# Chợ 3D — Prototype

Một dãy sạp low‑poly, nhân vật đi lại, đồng bộ nhiều người qua **Colyseus 0.18**, kèm script **bot** để đo độ mượt.

## Chạy

```bash
npm install
npm run dev          # server Colyseus :2567 + client Vite :5173
```

Mở http://localhost:5173 (thêm `?name=Ten` để vào thẳng). Mở nhiều tab để thấy đồng bộ.

- **WASD / phím mũi tên**: đi · **chạm/nhấp mặt đất**: đi tới đó · **kéo**: xoay camera · **Enter**: chat với người đứng gần (≤ 14 m)
- Bảng **Độ mượt** góc phải: FPS, frame time p95, draw calls, tam giác, ping, số người, băng thông vào. Nút **Chất lượng** đổi Cao/Thấp (tự hạ khi FPS < 40 trong 3 giây).
- `window.__perf` chứa các số đo này cho test tự động; `window.__game` cho biết trang phục server đang thấy.

### Trang phục

Lần đầu vào chợ (chưa có trang phục lưu trong `localStorage`), bảng chọn tự mở và camera quay ra trước mặt nhân vật. Kéo trên màn hình để xoay nhân vật. Từ lần sau, trang phục đã lưu được gửi kèm khi vào phòng. Nút **Trang phục** trên thanh trên cùng dùng để đổi lại.

Các lựa chọn: kiểu tóc (Ngắn, Dài, Búi, Xù, Đầu đinh), màu tóc, màu da, áo hoặc váy, màu áo, hoa văn (Trơn, Sọc, Chấm bi, Caro, Hoa) và màu hoa văn, quần dài hoặc quần short, màu quần, màu giày.

Chi phí:
- **Đồ họa:** màu sắc dùng màu riêng của từng instance. Quần short là ống chân tô màu da. Váy là một InstancedMesh riêng. Mỗi kiểu tóc là một InstancedMesh. Hoa văn vẽ bằng shader, không cần tải texture. Tổng cộng chỉ thêm khoảng 10 draw call **cố định**, không tăng theo số người.
- **Mạng:** 10 trường uint8, khoảng 10 byte, chỉ gửi khi vào phòng và khi đổi đồ.
- **Server:** kiểm tra từng chỉ số có nằm trong bảng màu/kiểu không (`sanitizeLook`). Dữ liệu sai bị bỏ qua.

Khi lên sản phẩm, trang phục nên lưu theo tài khoản trong DB thay vì `localStorage`.

## Load test bằng bot

Server phải đang chạy (`npm run server` hoặc `npm run dev`), sau đó:

```bash
npm run bots                                    # 100 bot, 60 giây
npm run bots -- --count 200 --duration 120      # stress test
npm run bots -- --url ws://IP-SERVER:2567       # đo server thật từ máy khác
```

Mỗi bot đi tới các sạp, dừng 1–5 giây xem hàng, thỉnh thoảng chat, và ping mỗi 2 giây. Cứ 5 giây script in ra RTT, tần số patch, khoảng cách giữa các patch (độ đều) và băng thông. Cuối cùng in bảng ✅/❌ và lưu JSON vào `bots/results/`. Exit code ≠ 0 nếu có tiêu chí không đạt, nên có thể đưa vào CI.

Server in `[stats]` mỗi 5 giây: CCU, CPU, độ trễ event loop, RAM, số message vào/giây, số lần phải sửa vị trí.

**Muốn xem client có mượt không khi chợ đông:** chạy bot, rồi mở trình duyệt vào chợ và nhìn bảng Độ mượt.

## Kết quả đo trên máy dev (localhost, 27/11/2026)

| | 100 bot | 200 bot |
|---|---|---|
| Vào thành công / rớt kết nối | 100/100 · 0 | 200/200 · 0 |
| RTT p95 | ~7–16 ms | ~37 ms |
| Tần số patch (mục tiêu 15 Hz) | 15.0 Hz | 15–16 Hz |
| Khoảng cách giữa patch p95 (lý tưởng 67 ms) | ~71 ms | ~78 ms |
| Băng thông vào mỗi người | ~7–8 KB/s | ~17 KB/s |
| Tổng server → client | ~6–7 Mbps | ~29 Mbps |
| CPU server (1 process Node) | 6–10% | ~14% |
| RAM server | ~105 MB | ~113 MB |

**Trình duyệt** (Chrome desktop, 101 người trong cảnh, có trang phục): **60 FPS**, frame p95 16.8 ms, **~50–55 draw call**, ~107k tam giác. Vẫn 60 FPS khi giả lập CPU chậm 4× và mạng Fast 4G.

> Số trên đo ở localhost nên RTT gần như bằng 0. Để biết độ trễ thật, chạy bot từ máy khác tới server đặt ở VN/SG.

## Cấu trúc

```
shared/config.ts       hằng số dùng chung: tick rate, tốc độ đi, bố cục sạp, vùng được đi
server/
  schema.ts            state: Player { name, x:int16, z:int16, shirt:uint8, hair:uint8 }
  MarketRoom.ts        nhận vị trí + kiểm tra tốc độ/biên, chat theo bán kính, ping
  index.ts             defineServer + log hiệu năng
client/
  index.html, src/style.css
  src/scene.ts         dựng chợ bằng InstancedMesh + biển tên dùng texture atlas
  src/avatars.ts       mọi nhân vật = ~17 InstancedMesh cố định (kể cả trang phục), hoa văn bằng shader
  src/customizer.ts    bảng chọn trang phục + lưu localStorage
  src/labels.ts        bảng tên / bong bóng chat dạng sprite, chỉ cho người gần
  src/main.ts          kết nối, nội suy (Predict), điều khiển, camera, bảng đo
bots/loadtest.ts       N bot + đo RTT / độ đều patch / băng thông
docs/                  report stack & lưu ý
```

## Các quyết định kỹ thuật chính

- **Số draw call không tăng theo số người.** Nhân vật dùng InstancedMesh, tay chân xoay bằng ma trận, không có skeleton. 100 hay 250 người vẫn là ~17 draw call, kể cả trang phục. Người ở xa hơn 32 m được cập nhật mỗi 3 khung hình và không vung tay chân. Người xa hơn 105 m bị ẩn.
- **Cảnh tĩnh khoảng 30 draw call.** Mỗi loại vật thể (cột, quầy, mái, sọc mái, cây, đèn…) là một InstancedMesh. Biển tên của 24 sạp dùng chung một texture atlas trên một mesh. Không có bóng đổ realtime, nhân vật dùng bóng tròn giả.
- **Gói tin nhỏ.** Vị trí dùng int16 tính theo cm. Hướng mặt và trạng thái đi/đứng do client tự suy ra, không gửi qua mạng. Patch gửi ở 15 Hz.
- **Người khác được nội suy** bằng `Predict.get(room, { mode: "lerp", delay: 100 })` của Colyseus 0.18.
- **Nhân vật của mình di chuyển ngay** khi bấm phím (client gửi vị trí). Server kiểm tra tốc độ tối đa và biên lối đi. Nếu sai, server gửi `correct` để client đặt lại vị trí. Đây là mức đủ dùng cho chợ, không phải game đối kháng.
- **Chat gần** được lọc theo khoảng cách ngay trên server.
- **Rate limit** dùng `maxMessagesPerSecond = 60` (tính năng có sẵn từ Colyseus 0.17).
- Prototype dùng **Three.js thuần** thay vì React Three Fiber để vòng lặp render và nội suy rõ ràng, dễ đo. Khi làm sản phẩm thật, phần UI (danh sách món, tin nhắn, sạp của tôi) nên dùng React. Phần cảnh 3D có thể giữ nguyên hoặc bọc trong R3F.

## Bước tiếp theo khi lên sản phẩm

1. **AOI (interest management)**: dùng `StateView` của Colyseus để mỗi client chỉ nhận người trong bán kính hoặc cùng dãy. Băng thông 200 người sẽ giảm từ ~17 KB/s xuống còn vài KB/s.
2. `defineInput()` + `setFixedTimestep()` trên server để có đồng hồ đồng bộ với server và reconciliation đầy đủ (console hiện đang cảnh báo về việc này; với nội suy cục bộ thì có thể bỏ qua).
3. Thay hình khối đơn giản bằng model GLB làm trong Blender (nén Draco/Meshopt + KTX2 bằng `gltf-transform`) và đưa lên CDN.
4. Đăng nhập, lưu sạp, sản phẩm, tin nhắn vào PostgreSQL qua API riêng. Redis presence khi chạy nhiều process.
5. Joystick ảo cho mobile, bản 2D cho SEO và máy yếu.
6. Load test từ máy khác tới VPS thật, xem CPU và băng thông ở mức 150–200 bot.
