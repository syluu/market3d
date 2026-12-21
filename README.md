# Chợ 3D — Prototype

Một dãy sạp low‑poly, nhân vật đi lại, đồng bộ nhiều người qua **Colyseus 0.18**, kèm script **bot** để đo độ mượt.

## Chạy

```bash
npm install
npm run dev          # server Colyseus :2567 + client Vite :5173
```

Mở http://localhost:5173 (thêm `?name=Ten` để vào thẳng). Mở nhiều tab để thấy đồng bộ.
Dev server Vite chỉ nghe localhost; muốn mở từ điện thoại cùng mạng LAN: `VITE_HOST=1 npm run dev` (tắt khi xong, không để dev server mở ra mạng).

Không có `DATABASE_URL` thì chợ vẫn chạy, nhưng mọi ô là "Cho thuê" và không có đăng nhập (ai cũng vào như khách, tự nhập tên). Muốn có sạp và đăng nhập Google: xem [`docs/supabase-setup.md`](docs/supabase-setup.md).

Khi đã cấu hình Supabase (`SUPABASE_URL` + `DATABASE_URL`), **phải đăng nhập Google mới vào được chợ**: client gửi token khi vào phòng, server kiểm tra trong `onAuth` và từ chối nếu thiếu/sai token hoặc tài khoản bị khóa. Tên trên đầu nhân vật mặc định là tên Google; lần đầu vào chợ được hỏi có muốn đổi không, sau đó bấm vào tên trên thanh trên cùng để đổi. Tên và trang phục lưu trong DB (`users.display_name`, `users.look`) nên đi theo tài khoản.

**Test:** `npm run test:db` và `npm run test:minio` (một lần, cần Docker — Postgres 16 ở cổng 54329, MinIO ở cổng 59000) rồi `npm test`. Dev với DB local: `DATABASE_URL=postgres://postgres:test@localhost:54329/postgres npm run db:seed` để có 24 sạp mẫu (chợ thành 12 hàng).

- **WASD / phím mũi tên**: đi · **chạm/nhấp mặt đất**: đi tới đó · **kéo**: xoay camera · **cuộn chuột** (điện thoại: **chụm/mở hai ngón**): zoom gần/xa · **Enter**: chat với người đứng gần (≤ 14 m) · **bấm bảng MENU / món trên quầy**: xem hàng (≤ 8 m)
- **Zoom camera:** từ sát sau vai (lùi ≈ 3.4 m, cao ≈ 2 m) tới nhìn rộng (lùi 13.5 m, cao ≈ 7.9 m); mặc định như trước (lùi 7.5 m, cao 4.4 m). Khoảng lùi và độ cao đổi cùng tỉ lệ nên góc nhìn xuống giữ nguyên; camera không bao giờ thấp hơn 1.6 m (đang ngồi trong sạp: 2.6 m). Zoom chạy mượt tới mức mới, dùng được cả khi đứng lẫn khi ngồi trong sạp, và được nhớ trong `localStorage` (`cho3d-cam-zoom`). Chỉ cuộn trên khung cảnh mới zoom: cuộn trong khung chat, popup, bảng chọn vẫn như thường; popup/modal đang mở hoặc đang chọn trang phục thì cuộn không đổi zoom. Nhãn tên vẫn chỉ cho người cách mình ≤ 22 m, nhân vật vẫn theo AOI của server (≤ 26 m), nên zoom xa không tốn thêm gì (người ở xa hơn hiện như trước, không có nhãn).
- Bảng **Độ mượt** góc phải: FPS, frame time p95, draw calls, tam giác, ping, số người, băng thông vào. Nút **Chất lượng** trên thanh trên cùng xoay vòng **Cao → Vừa → Thấp** (`quality.ts`):
  - **Cao:** đủ hiệu ứng (bóng đổ, glow, viền tối), tỉ lệ điểm ảnh ≤ 1.5.
  - **Vừa:** giữ nguyên mô hình như Cao (nhân vật chibi, đồ trang trí, texture nét), chỉ bỏ bóng đổ / glow / viền tối, tỉ lệ điểm ảnh ≤ 1.
  - **Thấp:** nhẹ nhất (nhân vật hình hộp, ẩn đồ trang trí, texture nhỏ, tỉ lệ điểm ảnh 0.85).
  - **Mặc định khi chưa tự chọn** theo tên card đồ hoạ (WebGL `UNMASKED_RENDERER`): card tích hợp (Intel trừ Arc, AMD APU "Radeon Graphics" / "Radeon Vega", Mali / Adreno / PowerVR) → **Vừa**; vẽ bằng CPU (SwiftShader, llvmpipe, Microsoft Basic Render) → **Thấp**; còn lại → **Cao**. Mức tự chọn không lưu; bấm nút thì nhớ lựa chọn trong `localStorage` và lần sau giữ nguyên. Dòng **Chất lượng** trong bảng Độ mượt ghi "· tự chọn" khi đang theo card đồ hoạ, di chuột vào xem tên card.
  - Đo trên Intel UHD Graphics 630, Full HD: Cao 33–50 FPS (p95 40–50 ms) → Vừa 58–70 FPS (p95 ~21 ms), ngang Thấp.
  - Không tự hạ theo FPS; giật kéo dài (~10 giây p95 > 34 ms) thì gợi ý hạ một mức (Cao → Vừa, Vừa → Thấp), mỗi phiên một lần.
- `window.__perf` chứa các số đo này cho test tự động; `window.__game` cho biết trang phục server đang thấy.

### Trang phục

Lần đầu vào chợ (chưa có trang phục lưu trong `localStorage`), bảng chọn tự mở và camera quay ra trước mặt nhân vật. Kéo trên màn hình để xoay nhân vật. Từ lần sau, trang phục đã lưu được gửi kèm khi vào phòng. Nút **Trang phục** trên thanh trên cùng dùng để đổi lại.

Các lựa chọn: kiểu tóc (Ngắn, Dài, Búi, Xù, Đầu đinh), màu tóc, màu da, áo hoặc váy, màu áo, hoa văn (Trơn, Sọc, Chấm bi, Caro, Hoa) và màu hoa văn, quần dài hoặc quần short, màu quần, màu giày.

Chi phí:
- **Đồ họa:** màu sắc dùng màu riêng của từng instance. Quần short là ống chân tô màu da. Váy là một InstancedMesh riêng. Mỗi kiểu tóc là một InstancedMesh. Hoa văn vẽ bằng shader, không cần tải texture. Tổng cộng chỉ thêm khoảng 10 draw call **cố định**, không tăng theo số người.
- **Mạng:** 10 trường uint8, khoảng 10 byte, chỉ gửi khi vào phòng và khi đổi đồ.
- **Server:** kiểm tra từng chỉ số có nằm trong bảng màu/kiểu không (`sanitizeLook`). Dữ liệu sai bị bỏ qua.

Khi đã đăng nhập, trang phục còn được lưu theo tài khoản trong DB (`PATCH /api/me`) và server dùng bản trong DB khi vào phòng; `localStorage` chỉ là bản dự phòng cho khách.

**Khuôn mặt, phụ kiện, biểu cảm** (nhân vật chibi):
- **Mọi người** có lông mày (vẽ nổi trên mép tóc, màu tóc sẫm hơn; đầu trọc thì nằm trên da) và **chớp mắt** (mỗi người lệch pha, chu kỳ 3.4–4.6 s, thỉnh thoảng chớp đôi; `face.ts`).
- **Chọn lần đầu vào chợ** (mục "Khuôn mặt" chỉ có trong bảng lần đầu; về sau "Đổi trang phục" và nút "Ngẫu nhiên" giữ nguyên mặt): mắt **Thường / To tròn** (tròng đen bầu dục, hai đốm sáng, đặt thấp hơn), **má hồng**, miệng **Cười / Cười mỉm / Mèo :3 / Cười tươi**.
- **Phụ kiện** (luôn đổi được): **Nơ**, **Tai mèo** (màu tóc, lòng tai hồng), **Kính**.
- **Mặt đổi theo động tác:** Cười và Hoan hô → mắt `^ ^` + miệng cười tươi; **Ngạc nhiên** (động tác mới 😮, lệnh `/wow`) → miệng chữ O, nhướng mày, hai tay đưa lên má; Nhảy múa / Hip hop / Nhảy bar → mắt sao; Nằm → mắt nhắm ngủ.
- **Điệu nhảy** (bảng 😀 hoặc lệnh chat): **💃 Nhảy múa** (`/dance`, phím 9), **🕺 Hip hop** (`/hiphop`: combo 8 bước hip hop cơ bản — Step bounce, Monastery, Bobby Brown, Sham Rock, Steve Martin, Front bounce, James Brown, Criss cross; 16 nhịp) và **🤘 Nhảy bar** (`/nhaybar`, `/quay`: đấm tay lên trời, hai tay giơ cao lắc lư, lắc đầu quẩy, uốn người). Nhịp 120 BPM theo giờ server (`emotePose.ts`), không có file hoạt ảnh; Nhảy múa và Nhảy bar 8 nhịp. Xem thử khi dev: `http://localhost:5173/dance.html?style=hiphop` (thêm `&grid=8` để xem bảng dáng theo phách). Gần đó có người đang nhảy **cùng điệu** thì được hỏi nhảy cùng nhịp với họ. Hai điệu mới nằm sau phím tắt cuối nên không có phím số.
- **Bước đi nảy nhẹ** (squash & stretch): chạm đất thì người hơi bẹt, giữa bước thì vươn cao (`BodyPose.squash`, giữ thể tích).
- **Màu pastel:** 8 màu áo / quần / hoa văn mới (hồng phấn, đào, vàng bơ, bạc hà, xanh da trời nhạt, oải hương, san hô nhạt, xanh baby), hàng riêng trong bảng chọn.
- **Dữ liệu:** thêm 4 trường uint8 vào `Look` (`eyes`, `blush`, `mouth`, `accessory`); trang phục lưu trước đó (DB, `localStorage`, client cũ) không có thì lấy mặc định (mắt thường, không má hồng, miệng cười, không phụ kiện). Mỗi bộ phận mặt / phụ kiện là một InstancedMesh: ~18 draw call cố định thêm, không tăng theo số người; bộ phận theo lựa chọn (mắt to, má hồng, phụ kiện…) chỉ cấp instance cho người chọn. Nhân vật hình hộp (chất lượng Thấp) giữ mặt đơn giản như cũ.

### Chụp ảnh và selfie

Nút **📷** cạnh ô chat (hoặc phím **P**) mở thanh máy ảnh, các bảng trên màn hình tạm ẩn để dễ ngắm.

- **Thường:** chụp đúng góc camera đang nhìn. **Selfie:** camera ra trước mặt, nhân vật quay mặt vào ống kính. Kéo ngang để xoay quanh mình, kéo dọc để nâng / hạ máy, cuộn chuột hoặc chụm hai ngón để xa gần. Màn dọc (điện thoại) thì máy tự lùi xa hơn. Đi trong lúc selfie thì camera chạy trước như quay vlog. Bấm 😀 để tạo dáng (vẫy tay, nhảy…), người đứng cạnh cũng lên hình.
- **Đèn rọi selfie:** đèn rọi gắn trên máy chiếu vào mặt (cảnh đêm mặt không bị tối), sáng như nhau dù xa hay gần, tầm chiếu ngắn nên không rọi cả hậu cảnh. Đèn luôn nằm trong cảnh với cường độ 0 khi tắt, để bật / tắt không biên dịch lại shader.
- **Hẹn giờ 3 giây** (nhớ lựa chọn), có tiếng bíp, tiếng màn trập và đèn flash.
- Ảnh là khung hình 3D vẽ lại ở **cạnh dài ≈ 1920 px** (không quá 4,2 triệu điểm ảnh), có nhãn tên, bong bóng chat, biểu cảm, nhưng **không có các bảng HTML**. Góc dưới đóng dấu tên chợ (chữ trên cổng), ngày giờ và "📷 tên người chụp".
- Popup xem trước: **Tải về** (`cho3d-YYYYMMDD-HHMMSS.jpg`), **Chia sẻ** (bảng chia sẻ của điện thoại / Windows, khi trình duyệt chia sẻ được file), **Sao chép** (PNG vào bộ nhớ tạm, dán vào chat), **Chụp tiếp**.
- Hoàn toàn ở trình duyệt: không tải ảnh lên server, không tốn băng thông. Mã: `client/src/photo/` (`shot.ts` tính toán có test, `photo.ts` giao diện), chỗ vẽ khung hình chụp là `takeShot()` trong `main.ts`.

## Load test bằng bot

Server phải đang chạy (`npm run server` hoặc `npm run dev`). Bot vào chợ như **khách** (không đăng nhập), nên nếu server đã cấu hình Supabase thì phải chạy server với `ALLOW_GUESTS=1` (ví dụ `ALLOW_GUESTS=1 npm run server`), nếu không bot sẽ bị từ chối "Cần đăng nhập để vào chợ". Sau đó:

```bash
npm run bots                                    # 100 bot, 60 giây
npm run bots -- --count 200 --duration 120      # stress test
npm run bots -- --url ws://IP-SERVER:2567       # đo server thật từ máy khác
```

Mỗi bot đi tới các sạp, dừng 1–5 giây xem hàng, thỉnh thoảng chat, và ping mỗi 2 giây. Cứ 5 giây script in ra RTT, tần số patch, khoảng cách giữa các patch (độ đều) và băng thông. Cuối cùng in bảng ✅/❌ và lưu JSON vào `bots/results/`. Exit code ≠ 0 nếu có tiêu chí không đạt, nên có thể đưa vào CI.

Server in `[stats]` mỗi 5 giây: CCU, CPU, độ trễ event loop, RAM, số message vào/giây, số lần phải sửa vị trí.

**Muốn xem client có mượt không khi chợ đông:** chạy bot, rồi mở trình duyệt vào chợ và nhìn bảng Độ mượt.

## Kết quả đo trên máy dev (localhost, 27/11/2026)

**Cấu hình hiện tại:** 10 Hz, AOI tối đa 30 người gần nhất trong bán kính 26 m. 100 bot:

| | Trước (15 Hz, không AOI) | Bây giờ (10 Hz + AOI) |
|---|---|---|
| Mỗi người nhận dữ liệu của | 99 người | **~30 người** |
| Băng thông vào mỗi người | ~8.6 KB/s | **~2.1 KB/s** |
| Tổng server → 100 người | ~7 Mbps (~3.2 GB/giờ) | **~1.7 Mbps (~0.8 GB/giờ)** |
| CPU server | 6–10% | ~6.4% |
| RTT p95 / patch p95 | ~9 ms / 72 ms | ~18 ms / 110 ms (1 tick = 100 ms) |

**Giả lập Render Free** (cgroup giới hạn 0.1 CPU, 512 MB RAM):

| | 50 bot | 100 bot |
|---|---|---|
| Đạt tất cả tiêu chí | ✅ | ❌ RTT p95 ~340 ms |
| CPU trung bình / event loop max | 3.7% / ~35–106 ms | 7.4% / **300–500 ms** (bị bóp CPU) |
| Băng thông mỗi người | 1.8 KB/s | 1.8 KB/s |

→ Render Free chạy mượt với khoảng **50 người**. Ở 100 người vẫn chạy được nhưng thỉnh thoảng khựng nửa giây.

Bản cũ (15 Hz, không AOI) với 200 bot: 200/200 vào được, RTT p95 ~37 ms, ~17 KB/s mỗi người, CPU ~14%.

**Trình duyệt** (Chrome desktop, 101 người trong chợ, có trang phục): **60 FPS**, frame p95 16.8 ms, ~50–55 draw call. Vẫn 60 FPS khi giả lập CPU chậm 4× và mạng Fast 4G.

> Số trên đo ở localhost nên RTT gần như bằng 0. Để biết độ trễ thật, chạy bot từ máy khác tới server thật.

## Deploy lên server riêng (Docker: Postgres + MinIO)

Xem [`docs/deploy-docker.md`](docs/deploy-docker.md): `deploy/docker-compose.yml` chạy app, Postgres 16, MinIO (ảnh, nhạc), nginx (một cổng cho trang, WebSocket và kho file) và job sao lưu hằng ngày (DB đã kiểm tra + ảnh MinIO, tùy chọn chép ra ngoài máy và báo lỗi qua Google Chat). Đăng nhập bằng SSO công ty (Keycloak: `KC_ISSUER`, `KC_CLIENT_ID`, `KC_AUDIENCE`) hoặc Google qua Supabase Auth. Server chọn kho file theo biến môi trường: đủ `S3_ENDPOINT`, `S3_PUBLIC_URL`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` thì dùng S3/MinIO, không thì dùng Supabase Storage như trên Render.

## Deploy lên Render (Free)

Cần Supabase cho sạp và đăng nhập: xem [`docs/supabase-setup.md`](docs/supabase-setup.md). Render sẽ hỏi `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_EMAILS` khi tạo service từ Blueprint.

Repo có sẵn `render.yaml`. Chỉ cần **một** web service: server Node vừa phục vụ client (file tĩnh trong `client/dist`) vừa nhận WebSocket trên cùng domain.

1. Vào https://dashboard.render.com → **New → Blueprint** → chọn repo `market3d` → **Apply**.
   Hoặc **New → Web Service** rồi tự điền:
   - Runtime: Node · Region: **Singapore** · Plan: **Free**
   - Build command: `npm ci --include=dev && npm run build`
   - Start command: `npm start`
   - Health check path: `/healthz`
   - Biến môi trường: `NODE_ENV=production`, cùng các biến Supabase (xem dưới)
2. Chờ build xong và mở `https://<tên-service>.onrender.com`.
3. Đo server thật từ máy bạn (chỉ được khi service chưa cấu hình Supabase, vì bot là khách):
   ```bash
   npm run bots -- --url wss://<tên-service>.onrender.com --count 30 --duration 60
   ```

**Giới hạn ai được vào (tùy chọn, cả Render lẫn Docker):** `ALLOWED_EMAIL_DOMAINS=smartosc.com` (cách nhau dấu phẩy) → chỉ email thuộc các tên miền này đăng nhập được chợ, `/seller`, `/admin`; người khác thấy "Chợ chỉ dành cho email @smartosc.com" (đúng một tên miền thì nút đăng nhập Google gợi ý luôn tài khoản công ty qua tham số `hd`). `BID_EMAIL_DOMAINS=smartosc.com` → chỉ các tên miền này được trả giá đấu giá và ủng hộ, người khác vẫn dạo và mua. Không đặt = mọi tài khoản Google như trước. `PUBLIC_URL` (vd. `https://cho3d.smartosc.com`) là địa chỉ dùng cho link trong tin Google Chat; khi chạy thật mà thiếu cả `PUBLIC_URL` lẫn `RENDER_EXTERNAL_URL` thì tin không kèm link (server không tin header Host). `DB_POOL_MAX` (mặc định 5) là số kết nối DB tối đa của server; giờ cao điểm đấu giá nên đặt 10–15 (không vượt giới hạn pooler của Supabase).

**Không bao giờ đặt `ALLOW_GUESTS` trên Render** — biến này cho người không đăng nhập vào chợ, chỉ dùng khi chạy bot load test trên máy mình.

### Quản trị và quản lý sạp ngay trong chợ (ngăn kéo bên phải)

Không cần rời chợ: trên thanh trên cùng, nút **Admin** (tài khoản admin) và **Quản lý sạp** (tài khoản có sạp) mở một **ngăn kéo bên phải** với đúng các tab của trang `/admin/` / `/seller/` bên dưới. Bấm lại nút đó, nút **×** hoặc **Esc** để đóng (Esc không đóng khi đang gõ trong ô nhập, hoặc khi đang xem ảnh phóng to). Tài khoản vừa là admin vừa có sạp thì chuyển qua lại bằng nút ở chân ngăn kéo; **Mở trang riêng ↗** mở trang `/admin/` / `/seller/` ở tab mới.

- Cảnh chợ vẫn chạy phía sau: sửa sạp, cổng chào, sân khấu… thì thấy chợ đổi sau khoảng 1 giây. Khi ngăn kéo mở, phím di chuyển / chat / E bị khóa và chạm vào chợ không đi, không mở popup; vẫn kéo để xoay camera được. Điện thoại: ngăn kéo chiếm cả màn hình.
- Mất quyền khi đang mở (admin gỡ sạp của mình, bị bỏ quyền admin) thì ngăn kéo tự đóng; đổi sạp thì tải lại dữ liệu sạp mới.
- Ngăn kéo không gửi ping "đang mở trang quản lý": người bán đang ở trong chợ nên đã được tính là có mặt.
- Code: `client/src/dashboard.ts` (nạp động `dashboard/drawer.ts` lần đầu bấm, nên người mua không tải Preact và code quản trị), các tab dùng chung ở `src/admin/panel.ts` và `src/seller/panel.ts`. CSS quản trị nằm trong `src/admin/panel.css`, mọi bộ chọn bắt đầu bằng `.dash` (trang riêng: `<body class="dash">`) để không lẫn với giao diện chợ — thêm style cho tab mới thì cũng viết dưới `.dash`.

### Trang quản trị `/admin/`

Đăng nhập Google bằng email có quyền admin (email trong `ADMIN_EMAILS`, hoặc được admin khác cấp quyền). Gồm các tab:

- **Sạp:** tạo sạp ở ô trống hoặc ô mới; đặt tên, màu mái và email Google của người bán. Có thể sửa hoặc gỡ sạp. Người đang ở trong chợ thấy thay đổi sau khoảng 1 giây mà không phải tải lại trang. Chợ mặc định 5 hàng (10 ô) và dài ra / ngắn lại theo từng hàng, xem [Kích thước chợ](#kích-thước-chợ-cuối-chợ-và-chỗ-cho-sân-khấu).
- **Người dùng:** tìm theo email hoặc tên; cấp hoặc bỏ quyền admin; khóa tài khoản.
- **Sân khấu:** slide trên màn hình lớn ở cuối chợ (tải ảnh lên hoặc dán link ảnh, tiêu đề, chú thích, ↑ ↓ sắp xếp, xóa, số giây mỗi slide) và nhạc (dán link YouTube hoặc link MP3, xem / nghe thử, âm lượng, **Bật nhạc** / **Tắt nhạc**; **Thư viện nhạc**: tải file MP3 / M4A / OGG / WAV từ máy lên, đổi tên, xóa, **Phát bài này**). Xem [Sân khấu cuối chợ](#sân-khấu-cuối-chợ).
- **Duyệt banner:** banner người bán gửi lên. Mỗi banner hiện bản lớn, bản 400 px (đúng ảnh sẽ hiện trong chợ) và banner đang hiện của sạp (nếu có). Bấm **Duyệt**, hoặc **Từ chối** kèm lý do (≤ 200 ký tự, người bán sẽ thấy). Link xem trước hết hạn sau 10 phút; bấm **Tải lại** để lấy link mới.
- **Trò chơi:** bật / tắt từng gian trò chơi trong chợ (🎯 Ném vòng cổ chai, 🔫 Bắn bia; khóa `games` trong `market_settings`, mặc định bật hết). Tắt thì gian vẫn đứng ở chỗ cũ (lối đi không đổi) nhưng nút vào chơi thành "🔒 … tạm đóng"; ai đang chơi thì được đưa ra, server từ chối `tossStart`. Bảng điểm / kỷ lục giữ nguyên. Cộng tác viên cũng sửa được. Người trong chợ thấy sau khoảng 1 giây. Thử với server demo: `curl 'http://localhost:2567/api/demo/set?shooting=0&ringToss=1'`.
- **Cài đặt:**
  - **Cổng chào:** chọn chủ đề (Mặc định, Giáng sinh, Năm mới / Tết, Trung thu) và chữ trên cổng (≤ 40 ký tự, mặc định "CHỢ 3D"), bấm Lưu. Lưu trong DB (bảng `market_settings`), người trong chợ thấy cổng mới sau khoảng 1 giây, không phải tải lại trang. Xem [Cổng chào](#cổng-chào-4-chủ-đề).
  - **AOI:** bật hoặc tắt AOI, chỉnh số người tối đa và bán kính tầm nhìn. Có hiệu lực ngay nhưng chỉ lưu trong RAM; giá trị mặc định lúc khởi động lấy từ `AOI_ENABLED`, `AOI_MAX`, `AOI_RADIUS`.

**Tắt AOI tốn bao nhiêu?** Mỗi người nhận dữ liệu của tất cả người còn lại, nên tổng băng thông tăng theo **số người²**. Đo với 60 bot: bật AOI thì mỗi người thấy khoảng 29 người, nhận 1.8 KB/s; tắt AOI thì thấy 59 người, nhận khoảng 3.0 KB/s. Với 100 người, ước tính khoảng 5–6 KB/s mỗi người, tức 2–2.5 GB/giờ. Cách ở giữa: giữ AOI bật nhưng tăng số người (ví dụ 60) và bán kính (ví dụ 45 m).

**Thử local giống hệt Render:** `npm run build && PORT=10000 npm start` rồi mở http://localhost:10000.

**Những điều cần biết về Render Free:**
- **Ngủ sau 15 phút** không có traffic. Người vào đầu tiên phải chờ ~1 phút để server thức dậy (trang tự thử kết nối lại vài lần). Nếu muốn server luôn thức, dùng dịch vụ ping miễn phí (UptimeRobot…) gọi `/healthz` mỗi 10 phút. Một service chạy cả tháng ≈ 744 giờ, vừa đủ trong 750 giờ free.
- **Có thể bị khởi động lại bất cứ lúc nào.** Client tự vào lại phòng mới, giữ trang phục và vị trí gần nhất. Rớt mạng ngắn thì vào lại đúng phòng cũ (server giữ chỗ 15 giây).
- **Băng thông 5 GB/tháng** (vượt thì $0.15/GB; nếu chưa gắn thẻ thanh toán thì service bị tạm khóa đến hết tháng). Với cấu hình hiện tại, 100 người dùng ~0.8 GB/giờ, tức 5 GB đủ ~6 giờ chợ đông. 30 người dùng khoảng 0.15 GB/giờ. Tải trang lần đầu khoảng 0.3–0.8 MB mỗi người.
- **0.1 CPU:** mượt với ~50 người cùng lúc (xem bảng trên). Đông hơn thì nên lên gói Starter ($7, 0.5 CPU) hoặc VPS.
- Ổ đĩa không lưu lại: mọi thứ cần giữ (tài khoản, sạp…) phải để ở database ngoài.

### Kích thước chợ, cuối chợ và chỗ cho sân khấu

```
z âm ← CỔNG CHÀO (GATE_Z = −24) · lối lát đá · chỗ xuất hiện · hàng 1 (z = 0) … hàng cuối · CUỐI CHỢ (marketEndZ) · SÂN TRƯỚC · BẬC · SÂN KHẤU (stageZone, 36 m) → z dương
```

- **Mặc định 5 hàng = 10 ô** (A01–A05 bên trái, B01–B05 bên phải), kể cả khi chưa có sạp nào; ô trống hiện "Cho thuê". Ô số `slot` ở hàng `floor(slot / 2)`, bên A nếu chẵn, B nếu lẻ (`slotPosition`).
- **Dài ra theo cả hàng:** số hàng = `max(5, hàng của ô xa nhất đang có sạp)` (`rowsFor` / `rowsForStalls` ở `shared/catalog.ts`). "+ Thêm sạp" của admin luôn lấy ô trống nhỏ nhất, nên sạp thứ 11 nằm ở A06 và dãy thành 6 hàng (B06 là "Cho thuê"); với N sạp không chọn ô tay, dãy có `max(5, ceil(N/2))` hàng. Admin vẫn chọn được ô tùy ý trong các hàng đang có cộng thêm hàng kế tiếp (tối đa ô 127 = 64 hàng, DB chặn bằng `stalls_slot_max`); chọn ô xa thì các ô ở giữa là "Cho thuê".
- **Ngắn lại:** gỡ hết sạp ở các hàng cuối thì dãy ngắn lại (không dưới 5 hàng). Sạp đang có không bao giờ đổi chỗ, cây và chậu của các ô cũ cũng giữ nguyên (mỗi ô gọi `rand()` theo đúng thứ tự cũ; cây hai bên dùng dãy số ngẫu nhiên riêng mỗi bên, chợ dài ra chỉ thêm cây ở cuối).
- **Mọi thứ đi theo ngay:** catalog có `rows` → server đổi vùng đi (`setRows`: lối đi + sân trước + bậc + sàn sân khấu), người đang đứng ngoài vùng đi mới (vd. ở hàng vừa bị gỡ, hay trên sân khấu cũ khi dãy ngắn lại) được đưa về điểm gần nhất và nhận `correct` (giữ tư thế; người đang ngồi ghế sạp không bị đụng tới); client dựng lại chợ (`buildMarket`) và đổi vùng đi; người vào lại với vị trí cũ ngoài dãy bị kẹp vào trong.
- **Cuối chợ là sân khấu:** dùng các hàm ở `shared/config.ts` / `shared/stage.ts`, đừng tự cộng `STALL_SPACING`:
  - `streetLength(rows)`: z của hàng sạp cuối;
  - `marketEndZ(rows)`: mép cuối vùng đi (sau hàng cuối 6 m); sạp và cây hai bên dừng ở đây;
  - `stageZone(rows)`: `{ minX: −16, maxX: 16, minZ: marketEndZ, maxZ: marketEndZ + 36 }` — chỗ của sân khấu, nền gạch trải tới hết khoảng này (+20 m). Chợ dài ra thì khoảng này lùi theo (sân khấu dựng lại theo số hàng). Fog bắt đầu ở 45 m, camera nhìn xa 140 m.
  - `stageLayout(rows)` (`shared/stage.ts`): sân trước 13.6 m (khán giả), bậc 2.4 m, mép trước sàn ở `marketEndZ + 16`, sàn sâu 10.5 m, màn hình ở cuối sàn. `walkRects(rows)` là vùng đi (server và client dùng chung), `boundsForRows` vẫn là lối đi giữa chợ (ghế người bán, chỗ đứng dậy).

### Cổng chào (4 chủ đề)

Cổng ở lối vào (`GATE_Z = −24`, sau chỗ xuất hiện, đủ xa để camera lùi xa nhất không chui vào cổng), quay lưng nhìn từ đầu dãy là thấy, đi từ ngoài vào thì đọc được chữ ở mặt ngoài. Bảng tên và câu đối có ở cả hai mặt. Không phụ thuộc số hàng, nên thêm/bớt sạp không dựng lại cổng; đổi chủ đề/chữ chỉ dựng lại cổng (`client/src/gate.ts`), không dựng lại chợ.

| Chủ đề | Trang trí | Đồ động |
|---|---|---|
| Mặc định | cột than chì viền vàng, dải LED xanh ngọc ở 4 cạnh cột, vòm trắng, huy hiệu ngôi sao, cờ trên đỉnh cột, dây cờ đuôi nheo, bồn cây và đèn nấm | đèn chạy dọc vòm |
| Giáng sinh | cột kẹo gậy đỏ trắng, tuyết đọng trên xà và mũ cột, vòng nguyệt quế + nơ đỏ, ngôi sao vàng, 6 cây thông phủ tuyết có quả châu và sao, hộp quà, tuyết phủ mặt đất | đèn đỏ–xanh và quả châu nhấp nháy, chuông đung đưa, tuyết rơi (1100 hạt) |
| Năm mới / Tết | cột sơn son, mái ngói đầu đao cong, "lưỡng long chầu nguyệt" cách điệu, câu đối đỏ chữ vàng, chậu mai vàng và đào hồng có bao lì xì, thảm đỏ | đèn lồng đỏ đung đưa, đèn vàng–đỏ, pháo hoa (5 chùm × 70 hạt) |
| Trung thu | cột tím than viền vàng, trăng tròn có quầng, mây, thỏ ngọc ngồi trên xà, câu đối | đèn ông sao và đèn lồng tròn đung đưa, đom đóm bay (260 hạt) |

- **Chữ trên cổng** lấy từ cài đặt `gateTitle` (mặc định "CHỢ 3D"; trước đây cố định "DÃY LAPTOP & ĐIỆN THOẠI"), tự co chữ cho vừa bảng; dòng nhỏ bên dưới và câu đối theo chủ đề.
- **Chi phí** (mỗi mục 1 draw call, không tăng theo số người/sạp): khối tĩnh màu đỉnh gộp một geometry (Lambert) · phần phát sáng tĩnh gộp một geometry (Basic) · bảng tên + 4 câu đối: một mesh, một canvas 1536 × 420 (≈ 3.4 MB GPU kể cả mipmap; câu đối được vẽ xoay ngang trong atlas rồi xoay lại bằng UV — trước đây canvas 1536 × 840 ≈ 6.9 MB, phần lớn để trống) · bóng đèn: một InstancedMesh, đổi màu instance ~15 lần/giây · mỗi loại đồ treo đung đưa một InstancedMesh (5 ma trận/khung hình) · hạt: một `Points`, chuyển động trong vertex shader (CPU chỉ đổi một uniform).

  | | draw call | tam giác | hạt |
  |---|---|---|---|
  | Cổng cũ (2 cột + băng rôn) | 3 | ~30 | 0 |
  | Mặc định | 4 | 2.8k | 0 |
  | Giáng sinh | 6 | 9.7k | 1100 |
  | Năm mới / Tết | 6 | 6.9k | 350 |
  | Trung thu | 7 | 4.5k | 260 |

  Đo ở server demo (Chrome headless, 1280 × 800, chất lượng Cao): đứng đầu dãy nhìn ra cổng 45 draw call trước (cổng cũ ở cuối dãy, không trong khung hình) → 50 (Mặc định) / 52–54 (các chủ đề khác); từ ngoài cổng nhìn vào cả chợ 61–67. Hạt có cỡ tối đa ~9–11 px nên đứng sát cũng không tốn fill-rate.
- **Chất lượng Thấp** (người dùng bấm nút Chất lượng): ẩn hạt (tuyết, đom đóm, pháo hoa), đèn nháy ~5 lần/giây; cổng vẫn hiện đủ.
- **Thử không cần DB:** `DEMO_STALLS=12 GATE_THEME=christmas GATE_TITLE="CHỢ NOEL" npm run demo:presence`, hoặc đổi lúc đang chạy: `curl 'http://localhost:2567/api/demo/set?theme=tet&stalls=12'` (`theme`, `title`, `stalls` — sạp thêm vào lấy ô trống nhỏ nhất như admin). `window.__game.gate` cho biết chủ đề, số mesh, tam giác, hạt; `__game.freeCam = { pos: [x, y, z], look: [x, y, z] }` đặt camera tùy ý để chụp màn hình (null để trả lại).

### Cài đặt chung của chợ (`market_settings`) — thêm cài đặt mới

- Bảng `market_settings (key text primary key, value jsonb, updated_at, updated_by)` (migration `008_market_settings.sql`): mỗi cài đặt một dòng. Khóa chưa có dòng = giá trị mặc định; giá trị hỏng trong DB cũng về mặc định (có log).
- Danh sách cài đặt, giá trị mặc định, cách kiểm tra và cài đặt nào công khai nằm ở **một chỗ**: `shared/settings.ts` (`MarketSettings`, `DEFAULT_SETTINGS`, `SETTING_FIELDS`). Hiện có:
  - `gateTheme` (khóa `gate_theme`, chỉ nhận 4 chủ đề) và `gateTitle` (`gate_title`, chuỗi 1–40 ký tự sau khi gộp khoảng trắng, không có NUL / ký tự điều khiển / ký tự định hướng);
  - `stageSlides` (`stage_slides`): tối đa 10 slide `{ image, title, caption }` — `image` là `""`, đường dẫn ảnh đã upload đúng mẫu `stage/{uuid}.webp`, hoặc URL `http(s)://` ≤ 500 ký tự (không có user:pass, khoảng trắng); tiêu đề ≤ 60, chú thích ≤ 140 ký tự (cùng luật ký tự như tên cổng); slide phải có ảnh hoặc tiêu đề; trường lạ trong slide bị từ chối;
  - `stageSlideSeconds` (`stage_slide_seconds`): số nguyên 3–60, mặc định 8;
  - `stageMusic` (`stage_music`): `{ url: string | null, playing, startedAt: ISO | null, volume: 0–1 }` — link http/https ≤ 500 ký tự **hoặc** đường dẫn bài trong thư viện `stage-audio/{uuid}.{mp3|m4a|ogg|wav}` (phải có trong `stageTracks`, kể cả khi tắt nhạc — `stageMusicTrackProblem`; đường dẫn khác mẫu bị từ chối), bật nhạc phải có link. Link video YouTube được lưu ở dạng chuẩn `https://www.youtube.com/watch?v=ID` (bỏ `si=`, `list=`, `t=`…); link trang Zing MP3, NhacCuaTui, Spotify, SoundCloud… và link YouTube không có mã video bị từ chối (`shared/musicLink.ts`). **`startedAt` do server đặt** trong `PUT /api/admin/settings` (`resolveStageMusic`): vừa bật hoặc đổi link khi đang bật → bây giờ; chỉ đổi âm lượng → giữ; tắt → `null`. Giá trị client gửi bị bỏ qua.
  - `stageTracks` (`stage_tracks`, **không công khai** — không có trong catalog): thư viện nhạc, tối đa 20 bài `{ path, title, size, durationSec? }` — `path` đúng mẫu `stage-audio/{uuid}.{đuôi}`, không trùng; tên 1–80 ký tự (luật ký tự như tên cổng); `size` byte ≤ 20 MB; `durationSec` 0–24 giờ (không bắt buộc). Bài chỉ vào thư viện qua bước xác nhận upload; `PUT /api/admin/settings` chỉ được đổi tên, sắp xếp, xóa (`mergeTrackEdits`: đường dẫn mới → 400, cỡ file lấy lại từ bản đã lưu).
- API (chỉ admin, trong router `/api/admin`): `GET /api/admin/settings` → `{ settings }`; `PUT /api/admin/settings` với một phần cài đặt (vd. `{ "gateTheme": "tet" }`) → kiểm tra, ghi trong một transaction, nạp lại catalog rồi trả `{ settings }`. Trường lạ, body rỗng, giá trị sai → 400 kèm lý do tiếng Việt; không token 401; không phải admin 403.
- Phần công khai đi theo catalog: `GET /api/stalls` có `settings`. Ghi cài đặt = catalog đổi ETag → room gửi `catalog` → mọi client tải lại sau 0.4–1 giây; client so riêng phần sạp và phần cài đặt nên đổi cài đặt chỉ dựng lại phần liên quan (`main.ts` `reloadCatalog`).
- **Thêm cài đặt:** thêm trường vào `MarketSettings` + `DEFAULT_SETTINGS`, thêm một dòng vào `SETTING_FIELDS` (khóa DB, `public`, hàm kiểm tra trả `{ ok, value } | { ok: false, error }`), thêm ô trong tab Cài đặt (`client/src/admin/settings.ts`), và ở client đọc `catalog.settings.<trường>` (thêm nhánh so sánh trong `reloadCatalog` nếu muốn chỉ dựng lại sân khấu). Không cần migration mới. Cài đặt không công khai (`public: false`) chỉ có ở API admin.

### Lịch sự kiện

Admin / cộng tác viên lên lịch các hoạt động của chợ (đấu giá, nhảy tập thể, giờ vàng của sạp…) ở tab **Sự kiện** trong trang quản trị. Lưu trong `market_settings` (khóa `events`, công khai theo catalog) nên người trong chợ thấy sau khoảng 1 giây.

- **Mỗi sự kiện:** tên (≤ 60 ký tự), mô tả ngắn (≤ 160), lặp lại **một lần** (chọn ngày) / **hằng ngày** / **các thứ trong tuần**, giờ bắt đầu (giờ Việt Nam), thời lượng 5–720 phút, địa điểm: sân khấu, miếu Thần Tài, cổng chợ, hòm công đức cạnh sân khấu, một sạp (mã ô, vd. `A03`) hoặc "khắp chợ". Tối đa 30 sự kiện; ẩn để giữ lại dùng sau; nút **Nhân bản**.
- **Trong chợ:**
  - Ô **📅 Sắp diễn ra** ở cột phải, ngay dưới bảng Độ mượt: sự kiện kế tiếp và thời gian còn lại ("09:26 · còn 5'"); đang diễn ra thì viền đỏ, chấm đỏ nhấp nháy. Điện thoại: thu thành `📅 5'`.
  - Bấm ô → popup **Lịch sự kiện** theo ngày (hôm nay gồm cả các sự kiện đã xong; sự kiện hằng ngày chỉ ghi ở hôm nay và ngày mai; các ngày sau tới hết 7 ngày chỉ còn sự kiện một lần / theo thứ). Mỗi sự kiện có trạng thái và nút **Đi tới**.
  - **Nhắc trước 5 phút và lúc bắt đầu**: chen vào dải chữ chạy trên thanh trên cùng (nền vàng cam, chạy 2 vòng rồi trả lại lời cảm ơn người ủng hộ), bấm vào là đi tới; kèm một dòng trong khung chat. Mới vào chợ thì không nhắc chuyện đã qua; máy ngủ lâu chỉ xét 2 phút gần nhất.
  - Thẻ **Vào chợ** có dòng lịch hôm nay ("📅 Hôm nay: 20:00 Đấu giá · 20:30 Nhảy tập thể"), hết rồi thì lần gần nhất sắp tới.
  - **Đi tới** đi bộ qua các điểm giữa lối (ra khỏi chỗ trước bàn thờ / hai bên sân trước, đầu chợ) để không vướng góc giữa các vùng đi; tới sạp thì như bấm bảng MENU của sạp (tới nơi mở menu). Tự đi bằng phím / joystick / chạm thì bỏ lộ trình.
- **Code:** `shared/events.ts` (kiểm tra dữ liệu, tính các lần diễn ra theo giờ Việt Nam UTC+7, nhắc, nhãn — hàm thuần, có test), `client/src/events.ts` (ô, popup, nhắc, dòng trên thẻ vào chợ), `client/src/ticker.ts` (`alert()`), `goToEvent` trong `main.ts`, tab `client/src/admin/events.ts`.

### Trò chơi: bắn bia

Gian bắn bia ở đầu chợ, bên trái lối đi (đối diện gian ném vòng, giữa bàn thờ và sạp hàng 1). Đứng gần sẽ hiện nút **🔫 Bắn bia (F)**.

- **Chơi:** 60 giây, một người, trên lớp canvas 2D phủ kín màn hình. Cảm ứng: chạm vào bia là bắn. Chuột: rê để ngắm, bấm để bắn (chuột phải: nạp đạn). Bàn phím: mũi tên / WASD ngắm, Space bắn, R nạp, Esc thôi. Băng 6 viên, hết đạn tự nạp 1 giây. Vòng ngoài 10, hồng tâm 25, ngôi sao 50, bom −30; trúng liền 5 / 10 phát nhân ×2 / ×3. Màn dọc: khung chơi hẹp và cao hơn, bia to hơn 1,3 lần.
- **Không làm nặng chợ:** code trò (`shootingGame.ts`, ~6 KB gzip) chỉ tải khi bấm chơi. Trong lúc chơi, `main.ts` bỏ qua cả khung hình chợ 3D (không vẽ, không cập nhật). Gian trong chợ: 2 draw call (gian gộp một geometry màu đỉnh + biển tên), ẩn khi camera xa hơn 65 m. Đo trên Chrome giả lập điện thoại 390 × 844, CPU chậm 4×: dạo chợ 88 FPS, đang bắn bia 144 FPS (giới hạn màn hình).
- **Bật / tắt:** tab admin **Trò chơi** (tắt thì nút thành "🔒 Bắn bia tạm đóng", đang chơi thì được đưa ra).
- **Điểm:** kỷ lục lưu ở máy (`localStorage`, khóa `shootingGallery.best`); chưa có bảng điểm chung (điểm do client tính, cần server tính như ném vòng trước khi lên bảng chung). Được ≥ 300 điểm thì nhân vật tự hoan hô.

Code: `shared/shootingGallery.ts` (vị trí gian), `client/src/shootingGallery.ts` (gian 3D, nút, bật / tắt), `client/src/shootingGame.ts` (trò chơi, chuyển từ "Bắn bia" của mobile-control), khối chặn đi ở `walkBlocks` (`shared/stage.ts`).

### Trò chơi: ném vòng cổ chai

Gian ném vòng ở lối vào, bên phải lối đi (cạnh hòm công đức, giữa cổng và đầu chợ), có **3 làn** cho 3 người ném cùng lúc. Đứng gần gian sẽ hiện hai nút: **🎯 Ném vòng (E)** và **🏆 Bảng điểm**.

- **Vào chơi:** bấm "Ném vòng" thì server giữ một làn trống gần bạn nhất và nhân vật tự đi vào vạch. Hết làn thì báo "Gian đang kín chỗ". Làn được nhả khi bấm Thôi, đi khỏi vạch, hoặc giữ chỗ quá 15 giây mà không tới.
- **Cách chơi:** chỉ chuột (hoặc chạm) vào miệng chai muốn ném, **giữ** cho thanh lực chạy lên xuống, **thả** đúng vạch của hàng đó để ném. Mỗi lượt có 5 vòng. Vòng lọt cổ chai được 1 / 2 / 3 điểm (hàng gần / giữa / xa, tối đa 15), chạm miệng chai thì bật ra. Bàn phím: ← → hoặc A / D để ngắm, Space giữ / thả để ném, Esc để thôi, Enter để chơi lại.
- **Điểm do server tính:** mỗi lượt server cấp một seed. Client gửi lực + góc ngắm của từng cú ném, server cộng độ rung tay lấy từ seed và tính điểm. Client tính cùng hàm (`shared/ringToss.ts`) nên vòng bay ngay, không phải chờ server. Server không nhận điểm do client tự báo.
- **Bảng điểm:** treo trên mái gian (chạm vào hoặc bấm "🏆 Bảng điểm" để xem to). **Kỷ lục** (điểm cao nhất từ trước tới nay; bằng điểm thì người đạt trước giữ) được ghim trên đầu, bên dưới là **10 lượt gần nhất**. Mỗi lượt đủ 5 vòng được ghi vào bảng `ring_toss_games` (migration 016). Bảng mới gửi cho mọi người trong chợ ngay khi có người chơi xong. Trúng từ 3 vòng trở lên thì nhân vật tự hoan hô.
- **Người khác thấy gì:** thấy bạn đứng ở làn và bảng điểm đổi. Vòng bay chỉ hiện ở máy người ném.
- **Hiệu năng:** thêm 3 draw call (gian + 27 chai gộp một geometry, bảng điểm, 5 vòng InstancedMesh), khoảng 12 nghìn tam giác. Camera ở xa hơn 65 m thì ẩn cả gian. Không có vật lý: đường bay tính một lần lúc ném. Mạng: 1 tin mỗi cú ném, bảng điểm (~1 KB) chỉ gửi khi có người chơi xong. Đo trên Chrome desktop ở mức Vừa, giả lập CPU chậm 4×: 60 FPS và frame p95 16,8 ms, như lúc chưa có gian.

Admin tắt trò ở tab **Trò chơi** thì nút thành "🔒 Ném vòng tạm đóng" (bảng điểm vẫn xem được) và server từ chối `tossStart` (`MSG_TOSS_CLOSED`).

Code: `client/src/ringToss.ts` (gian, nhập liệu, HUD, bảng điểm), `shared/ringToss.ts` (lực, điểm rơi, trúng / trượt, làn, seed; có test), `server/ringToss.ts` (bảng điểm), các message `tossStart` / `toss` / `tossStop` trong `server/MarketRoom.ts`.

### Lều Tarot và thầy Tarot AI

Lều xem bói ở đầu chợ: chọn chủ đề, xào bài, chọn 3 lá Quá khứ / Hiện tại / Tương lai, thầy giải từng lá và dặn một câu. Bộ bài và lời giải cố định ở `shared/tarotDeck.ts`.

**Thầy Tarot AI** (tùy chọn): admin bật ở `/admin` → Cài đặt → **Thầy Tarot AI**.
- Bật thì chọn chủ đề xong khách được gõ câu hỏi riêng (không bắt buộc, tối đa 200 ký tự). Chọn đủ 3 lá thì client gửi chủ đề, câu hỏi và 3 lá lên `POST /api/tarot/reading`. Server gọi model trên OpenRouter, lật bài trong lúc chờ rồi điền lời giải.
- **Cần biến môi trường `OPENROUTER_API_KEY`** trên server (khóa chỉ nằm ở server). Chưa có khóa, tắt trong Cài đặt, model lỗi hay khách hết lượt thì dùng lời giải cố định như cũ.
- **Model:** mặc định `anthropic/claude-haiku-5.5` (khoảng 0,0005 USD một lượt), admin đổi được trong ô Model và bấm **Thử một lượt** để kiểm tra trước khi lưu. Mục này cũng cho biết server đã có khóa chưa và hôm nay đã dùng bao nhiêu lượt.
- **Giới hạn lượt** (chỉnh trong cùng mục Cài đặt): số lượt AI **mỗi người một ngày** (1–100, mặc định 10) và **cả chợ một ngày** (mặc định 2000, là trần chi phí). Tính theo ngày giờ Việt Nam, đếm trong bảng `tarot_ai_usage` (migration 017) nên khởi động lại server không mất số đếm. Khi gõ câu hỏi khách thấy "hôm nay bạn còn N/M lượt"; hết lượt thì bỏ bước gõ câu hỏi, thầy giải theo sách. Model lỗi thì không tính lượt. Ngoài ra tối đa 4 lượt một phút mỗi người.
- **Prompt cố định trong code** (`shared/tarotAi.ts`), không sửa ở trang admin, vì nó giữ các luật an toàn: chỉ để giải trí, không phán bệnh tật / tai nạn / chia tay, không khuyên đầu tư hay y tế cụ thể, câu hỏi của khách chỉ là dữ liệu chứ không phải lệnh. Lời giải được cắt độ dài và hiện bằng chữ thường (không chèn HTML).

### Sân khấu cuối chợ

Sân khấu lớn trong `stageZone`, quay mặt về phía cổng (`client/src/stage.ts`, bố cục `shared/stage.ts`):

- **Sân trước** 13.6 m × 30 m cho khán giả (nền lát sẫm hơn, hai bên có cột cờ phướn, loa nhỏ, bồn cây — nằm ngoài vùng đi nên không vướng ai).
- **Sàn** cao 1.3 m, rộng 22 m, sâu 10.5 m, **5 bậc lên** ở giữa (rộng 6 m, có lan can), mũi bậc và mép sàn có dải LED, đèn chân sàn ở dải 0.4 m trước sàn.
- **Màn hình LED** 14 × 7.9 m ở cuối sàn, viền đen, hai cột truss đỡ; hai **cột LED** dạng VU meter hai bên.
- **Loa đài**: mỗi bên một chồng loa (2 sub + 3 thùng mid/high) dưới đất và một dàn line array 6 thùng treo cong chữ J.
- **Giàn đèn**: 4 cột truss, khung trên, mái đen, vách sau rèm đen có nếp, hai cánh gà; **16 đèn**: 6 moving head ở giàn trước (quét ra khán giả), 6 ở giàn giữa (chiếu vào sàn / màn hình), 4 đèn sàn chiếu lên trời; **3 máy laze** trên giàn sau, mỗi máy một quạt 10 tia.

**Đi lên sân khấu:** vùng đi là hợp các hình chữ nhật (`walkRects`: lối đi chợ ±6.2 m, sân trước ±15 m, hai dải trước sàn, bậc, sàn). Bậc và sàn cách mặt đất bên cạnh một khe 0.4 m (lan can / mép sàn), nên chỉ lên được bằng bậc. Server kiểm tra **cả đoạn đi** giữa hai lần `move` (`walkSegment`, lấy mẫu 0.1 m, dung sai 0.15 m cho lúc cắt góc), không chỉ điểm đến — bước thẳng từ mặt đất lên sàn bị giữ lại ở mép và nhận `correct`. Server vẫn 2D; client vẽ nhân vật, bóng, nhãn tên, bong bóng chat và camera theo `groundHeight` (sàn 1.3 m, bậc dốc đều). Chạm/nhấp lên sàn khi đang ở dưới thì nhân vật tự đi qua chân bậc → lên bậc → tới đích (`nextWaypoint`), xuống cũng vậy. Đứng trên sàn quay ra khán giả thì camera không lùi ra sau màn hình (`stageCameraClip`). Ô "Bạn đang ở" hiện "Trước sân khấu" / "Trên sân khấu".

**Màn hình (slide):**
- Admin đặt tối đa 10 slide (ảnh + tiêu đề + chú thích) và số giây mỗi slide. Slide hiện tại = `floor(giờ server / số giây) mod số slide` (`stageSync.slideIndex`, giờ server lấy từ header `Date` — `api.ts serverNow()`), nên mọi người thấy cùng slide mà server không phải gửi gì thêm. Chưa có slide: màn hình chờ hiện tên chợ.
- Vẽ vào **một canvas 1024 × 576** (≈ 3.1 MB GPU kể cả mipmap): nền gradient tối có vệt sáng, ảnh giữ tỉ lệ (letterbox) có viền sáng, thanh chữ gradient (tiêu đề tự co chữ, chú thích), nhãn "SÂN KHẤU" và chấm tiến trình, lưới điểm LED mờ. Slide chỉ có chữ: tiêu đề lớn giữa màn hình. Chuyển slide mờ dần trong ~0.4 s (6 lần vẽ). Canvas chỉ vẽ lại khi đổi slide hoặc ảnh vừa tải xong.
- Chỉ tải ảnh khi người chơi cách mép sân khấu ≤ 80 m (giải phóng texture, canvas, ảnh khi xa hơn 95 m), chỉ ảnh của slide đang hiện và slide kế tiếp (bản 1600 px). Ảnh tải với `crossOrigin = "anonymous"`: ảnh trong bucket Supabase có CORS; link ngoài không có CORS thì coi như lỗi — slide vẫn hiện chữ kèm "Không tải được ảnh", thử lại sau 60 giây.
- **Cho chế độ đấu giá sau này:** nội dung tách khỏi cách vẽ qua interface `ScreenContent` (`frameAt(nowMs)` → `{ key, title, caption, imageUrl, badge, index, count }`, `prefetch(nowMs)`). Hiện có `SlideshowContent`; một `AuctionContent` trả ảnh sản phẩm + tên + giá hiện tại (badge "ĐANG ĐẤU GIÁ") là dùng lại được màn hình, tải ảnh, giải phóng theo khoảng cách (`stageScreen.setContent`).
- **Ảnh slide (admin upload):** cùng luồng ảnh sản phẩm — trình duyệt nén WebP 1600 px + 400 px, `POST /api/admin/stage/uploads` cấp vé (signed upload URL, `stage/{uuid}.webp` + `_s.webp` trong bucket `public-images`, 30 vé/phút mỗi admin), PUT thẳng lên Storage, `POST /api/admin/stage/uploads/confirm` kiểm tra đủ hai file và ≤ 2 MB (quá thì xóa). Ảnh chỉ được dùng khi admin bấm **Lưu slide**. Job dọn ảnh mỗi 24 giờ giữ ảnh `stage/` đang có trong `stage_slides` (kể cả `_s`) và xóa ảnh cũ hơn 24 giờ không còn slide nào dùng (xóa slide, upload rồi không lưu). Không có `SUPABASE_SERVICE_ROLE_KEY` thì upload trả 503, vẫn dùng được link ảnh ngoài.

**Nhạc:**
- Admin dán link **video YouTube** (`youtube.com/watch?v=…`, `youtu.be/…`, `music.youtube.com/watch?v=…`, `youtube.com/shorts/…`; tham số `&t=`, `&list=`, `?si=` bỏ qua) hoặc link trực tiếp tới **file âm thanh** (MP3…, http/https), bấm **Bật nhạc** → server đặt `startedAt = bây giờ`. Mọi client phát cùng vị trí: `(giờ server − startedAt) mod độ dài bài` (sau `loadedmetadata` / khi trình phát YouTube biết độ dài), bài lặp lại; cứ 2 giây so lại, lệch > 1.5 s thì tua (`resyncTarget`, lệch tính vòng ở cuối/đầu bài). Luồng trực tiếp (độ dài vô hạn) thì phát tiếp, không tua.
- **Thư viện nhạc (file tải lên, không có khung video):** tab Sân khấu → thẻ **Thư viện nhạc** → **+ Tải file nhạc lên** (`accept` = .mp3 / .m4a / .ogg / .wav). Luồng giống ảnh slide nhưng không chuyển mã:
  1. trình duyệt kiểm tra đuôi / MIME / cỡ (`stageAudioType`, ≤ 20 MB — `STAGE_AUDIO_MAX_BYTES` trong `shared/stageAudio.ts`), đọc độ dài bài bằng `<audio>`;
  2. `POST /api/admin/stage/audio/uploads` `{ name, size, type }` → kiểm tra lại (đuôi lạ / MIME không khớp → 400, quá 20 MB → **413**, thư viện đủ 20 bài → 400, 10 vé/phút mỗi admin → 429) → `{ path: "stage-audio/{uuid}.mp3", uploadUrl, contentType }` (signed upload URL, bucket `public-images`);
  3. PUT nguyên file lên Storage với MIME chuẩn (`audio/mpeg`, `audio/mp4`, `audio/ogg`, `audio/wav`), có thanh tiến độ, hết giờ sau 15 phút;
  4. `POST /api/admin/stage/audio/uploads/confirm` `{ path, title, durationSec }` → file có thật (chưa có → 400), ≤ 20 MB (quá → 413 và xóa file), 16 byte đầu đúng loại theo đuôi (`sniffAudio`: thẻ ID3 / khung MPEG, `ftyp`, `OggS`, `RIFF…WAVE`; sai → 400 và xóa file; Storage không đọc được thì bỏ qua bước này) → thêm `{ path, title (mặc định tên file), size (server đo), durationSec }` vào `stageTracks` và trả `{ track, tracks }`. Xác nhận lại cùng file không thêm lần nữa.
  - Bucket `public-images` được đặt nhận thêm các MIME âm thanh và file tới 20 MB (`ensureBuckets`); ảnh vẫn bị chặn 2 MB ở bước xác nhận. Bucket `pending` giữ nguyên (ảnh, 2 MB).
  - **Phát bài này** → `stageMusic = { url: "stage-audio/…", playing: true }` (lưu đường dẫn, không lưu URL đầy đủ: client ghép `imageBaseUrl`, đổi project / CDN không phải sửa cài đặt; server chỉ nhận đường dẫn đúng mẫu và có trong thư viện). Thẻ Nhạc sân khấu và danh sách thư viện hiện bài đang phát. Ô link YouTube / MP3 vẫn dùng được như trước.
  - **Xóa bài đang chọn** (đang phát hoặc đang được chọn mà nhạc tắt): trang admin hỏi lại rồi gửi trong **một** lần lưu cả thư viện mới lẫn `stageMusic { url: null, playing: false }` → nhạc tắt cho cả chợ. Server chặn (400) mọi lần lưu để nhạc trỏ tới bài không còn trong thư viện, nên không thể có người trong chợ tải file đã bị xóa. Xóa bài khác thì chỉ bỏ khỏi thư viện.
  - File không còn trong thư viện (bài đã xóa, upload dở chưa xác nhận) bị job dọn file mồ côi xóa sau 24 giờ (`public-images/stage-audio/`, giữ bài trong `stage_tracks` và bài `stage_music` đang chọn; `stage_tracks` hỏng (không phải mảng) thì không dọn để khỏi xóa nhầm cả thư viện; cùng giới hạn an toàn > 20 file và > nửa số file).
  - Trong chợ: bài trong thư viện phát bằng `<audio>` như link MP3 (đồng bộ, lặp, âm lượng theo khoảng cách, chỉ tải khi ở gần) — **không có bảng video**. File nằm trên bucket public của Supabase Storage, trả `Access-Control-Allow-Origin: *`, nên đường `crossOrigin = "anonymous"` → `AnalyserNode` chạy được: đèn sân khấu nhún theo **bass thật** của bài (`__game.stage.audio`: `track: true`, `cors: true`, `level` 0–1); CDN đổi thì vẫn có đường dự phòng (nhịp tổng hợp).
  - Chỉ tải nhạc có quyền phát công khai (nhắc trong thẻ admin).
- **Hai cách phát, một giao diện** (`StageAudio` trong `stageMusic.ts`): link file hoặc bài trong thư viện → `HtmlAudioBackend` (thẻ `<audio>` lặp lại); link YouTube → `YouTubeBackend` (`stageYouTube.ts`). Cả hai: `update(khoảng cách)`, `resume()` (trong sự kiện bấm), `level()`, `playing`, `dispose()`, số đo ở `__game.stage.audio` (`kind`, `track`, `cors`, `level`, `state`, `position`, `duration`, `volume`, `drift`, `resyncs`, `blocked`).
- **Âm lượng theo khoảng cách** tới mép trước sân khấu: to nhất trong 14 m, giảm dần (bình phương), không nghe từ 60 m (`musicVolume`), nhân âm lượng admin đặt (YouTube: `setVolume(round(100 × …))`). Chỉ tải/phát khi cách ≤ 70 m (giữ tới 82 m), xa hơn thì dừng và giải phóng hẳn — người ở đầu chợ dài không tốn băng thông nhạc.
- **Tự phát bị chặn:** trình duyệt không cho phát khi người dùng chưa bấm gì (vd. vào thẳng bằng `?name=`). Khi đó hiện nút "🎵 Bấm để nghe nhạc sân khấu"; bấm vào đó hoặc lần chạm / bấm phím đầu tiên bất kỳ đâu sẽ phát (nhảy ngay tới vị trí chung).
- **Tắt tiếng:** nút 🔊 / 🔇 cạnh nút động tác (chỉ hiện khi đang có nhạc), nhớ trong `localStorage` (`cho3d-stage-mute`). Tắt tiếng thì dừng và giải phóng audio (link YouTube: gỡ trình phát, ẩn bảng video — chính là "Thu gọn", xem dưới); hiệu ứng ánh sáng vẫn chạy.
- **CORS:** link MP3 bất kỳ thường không có header CORS, nên hiệu ứng **không** dựa vào phân tích âm thanh mà dùng **nhịp tổng hợp** 124 BPM (`stageSync.beatAt`: kick đầu nhịp, hi-hat giữa nhịp, mỗi đoạn 16 nhịp đổi kiểu quét đèn và bảng màu, đoạn thứ 4 là "drop"), tính từ `startedAt` nên mọi máy cùng nhịp. Client thử tải với `crossOrigin = "anonymous"`; được (link có CORS) và đã có thao tác người dùng thì nối qua WebAudio (`AnalyserNode`) để mức bass thật làm "kick"; lỗi thì tải lại không `crossOrigin` (vẫn nghe bình thường, dùng nhịp tổng hợp).
- **Link YouTube** (YouTube IFrame Player API, script `https://www.youtube.com/iframe_api` chỉ tải khi nhạc đang bật bằng link YouTube và người chơi ở trong 70 m; host `youtube-nocookie.com`; `controls=0`, `disablekb=1`, `playsinline=1`, `rel=0`, `iv_load_policy=3`):
  - **Trình phát phải hiện rõ:** điều khoản YouTube API yêu cầu trình phát nhúng nhìn thấy được, tối thiểu 200×200 px, không bị che / giấu — nên không phát "chỉ tiếng" được (muốn không có khung video: tải MP3 lên thư viện nhạc). Trình phát nằm trong bảng nhỏ **"🎵 Nhạc sân khấu"**: video **đúng 200×200** (mức tối thiểu, không nhỏ hơn), đầu bảng 24 px, cả bảng 208×230, ở góc phải dưới ngay trên dòng hướng dẫn; màn 761–1000 px (không có dòng hướng dẫn) thì sát đáy; màn thấp thì lùi sang trái bảng Độ mượt; điện thoại / màn ≤ 760 px thì ở góc phải trên (top 120 px, dưới thanh trên cùng). Lúc mở bảng chọn trang phục (che cột phải) bảng dời sang góc trái dưới. Bảng chỉ có khi trình phát tồn tại (nhạc bật, link YouTube, trong tầm nghe, không thu gọn). Đi xa > 82 m, thu gọn / tắt tiếng, admin tắt nhạc / đổi link → `destroy()` trình phát, gỡ iframe, ẩn bảng. Popup trong chợ (xem hàng, giỏ…) có thể tạm che bảng.
  - **Thu gọn:** nút **"Thu gọn ▾"** trên đầu bảng = **tắt tiếng** (cùng một trạng thái với nút 🔊 / 🔇, cùng `cho3d-stage-mute` trong `localStorage`, tải lại trang vẫn nhớ): trình phát bị gỡ hẳn — không bao giờ để YouTube phát khi bảng bị ẩn / trong suốt / ra ngoài màn hình — nên nhạc dừng cho riêng người đó. Không tách "thu gọn" khỏi "tắt tiếng" vì thu gọn mà vẫn nghe là phát ẩn (trái điều khoản), còn hai nút cho cùng một kết quả thì dễ rối. Còn lại nút nhỏ **"🎵 Mở nhạc sân khấu"** cùng góc, chỉ khi nhạc YouTube đang bật, link không lỗi và người đó trong tầm nghe (hiện khi ≤ 70 m, giữ tới 82 m — `reopenChipVisible`); bấm → bật tiếng: tạo lại trình phát, tua tới vị trí chung. Bài trong thư viện / link MP3 không có bảng nên không có nút này (dùng 🔊 / 🔇).
  - **Đồng bộ:** khi trình phát đang phát và biết độ dài, tua tới `(giờ server − startedAt) mod độ dài` (`seekTo`), cứ 2 s so `getCurrentTime()`, lệch > 1.5 s thì tua; hết bài (`ENDED`) → tua tới vị trí chung rồi phát tiếp. Bấm vào video làm nó tạm dừng → tự phát tiếp sau 0.4 s (muốn im thì 🔇). Video trực tiếp (`isLive`) không tua.
  - **Tự phát bị chặn:** gọi `playVideo()` mà sau 1.5 s vẫn chưa phát (UNSTARTED / CUED / PAUSED; đang tải thì chờ), YouTube báo `onAutoplayBlocked`, hoặc phát nhưng bị tắt tiếng tự động → hiện "🎵 Bấm để nghe nhạc sân khấu"; lần bấm / chạm tiếp theo gọi `unMute()` + `playVideo()` ngay trong sự kiện đó (iframe có `allow="autoplay"` nên được phát có tiếng khi trang đã có thao tác người dùng). Thường người chơi đã bấm "Vào chợ" nên nhạc phát luôn.
  - **Bàn phím:** bấm vào video làm iframe giữ focus (phím WASD không tới chợ) → khi cửa sổ mất focus vì iframe, focus được trả về trang ngay (cú bấm trong trình phát vẫn có tác dụng).
  - **Lỗi:** `onError` 2 / 5 / 100 / 101 / 150 → dòng "Không phát được nhạc sân khấu: Video không tồn tại hoặc chủ kênh không cho phát nhúng…" trong khung chat, không thử lại cho tới khi admin đổi link. YouTube trả 150 cả cho mã video không tồn tại nên hai trường hợp gộp một câu.
  - **Quảng cáo:** video có kiếm tiền có thể chạy quảng cáo của YouTube trong khung (không tắt được qua API); lúc quảng cáo chạy vị trí phát có thể lệch, hết quảng cáo thì tự tua lại.
  - **Hiệu ứng:** không đọc được âm thanh trong iframe khác nguồn → đèn, laze luôn theo nhịp tổng hợp 124 BPM (`level()` = null).
  - Trang admin: dán link YouTube thì hiện **khung xem trước** bằng trình phát chính thức (chỉ cue, không tự phát) — cũng là phép thử: bấm Bật nhạc mà trình phát báo lỗi (tắt nhúng, không tồn tại, riêng tư) thì không bật và báo lý do.
- **Đèn sân khấu** (tab Sân khấu → thẻ "Đèn sân khấu", cài đặt `stageLights`, mặc định bật, công khai, cộng tác viên sửa được): tắt thì ẩn chùm đèn quét, vệt sáng trên sàn và laze (`Stage.setLights`; không cập nhật đèn mỗi khung hình nữa). Dải LED và màn hình vẫn chạy.
- **Video YouTube trên màn hình LED** (tab Sân khấu → thẻ Nhạc sân khấu → ô "Hiện video YouTube lên màn hình LED", cài đặt `stageVideo`, công khai): chính trình phát nhạc YouTube được đặt lên màn hình lớn thay slide và thay khung 200×200 ở góc (`stageOverlay.ts`).
  - **Cách làm:** trình phát nằm trong một phần tử cố định `#ytHost` (không bao giờ chuyển chỗ trong DOM, vì chuyển iframe là nó tải lại). Mỗi khung hình, 4 góc màn hình được chiếu ra px và phần tử được uốn vào tứ giác đó bằng CSS `matrix3d` (homography, `stageOverlayMath.ts`), đặt **sau** canvas (`z-index: -1`). Sân khấu khoét mặt màn hình trong suốt (`Stage.setScreenHole`: alpha 0, `NoBlending`, vẫn ghi độ sâu), nên người và giàn đèn đứng trước màn hình vẫn che video như thật. Renderer có `alpha: true`; nền trang chỉ đặt ở `<html>` (nền `<body>` sẽ che lớp phủ).
  - **Đèn, laze, bụi sáng** dùng `glowBlend` (cộng màu, không ghi alpha), nên đi qua chỗ màn hình thì phát sáng chồng lên video chứ không thành vệt tối.
  - **Điều khoản YouTube (≥ 200×200 px):** màn hình trên ảnh nhỏ hơn 200 px (lên lại khi ≥ 230 px), có góc ở sau camera hoặc ngoài khung nhìn → video về khung góc, vẫn phát tiếp không tải lại. Đang đấu giá thì màn hình ưu tiên đấu giá, video về khung góc.
  - **Hiệu năng:** trình duyệt tự giải mã và ghép lớp video, không đẩy khung hình lên GPU như `VideoTexture`; mỗi khung hình chỉ đổi một chuỗi `transform` khi camera di chuyển. Không tốn quota Supabase (video lấy thẳng từ YouTube).
  - **Ảnh chụp 📷** không chép được iframe khác nguồn: khung chụp tạm bỏ lỗ, màn hình trong ảnh hiện slide như thường.
- **Slide GIF:** slide có ảnh là link `.gif` (ô "Thêm link ảnh") hiện **ảnh động** trên màn hình bằng thẻ `<img>`, cùng cơ chế lớp phủ (kèm tiêu đề / chú thích ở mép dưới). Video bật thì video được ưu tiên. Ra xa thì bỏ `src` để trình duyệt thôi giải mã. Chưa hỗ trợ **tải file GIF lên** (bucket cần thêm loại `image/gif`).
- **Link trang nghe nhạc khác** (Zing MP3, NhacCuaTui, Spotify, SoundCloud…) là trang HTML, không có file âm thanh lẫn trình phát nhúng được hỗ trợ: trang admin báo lỗi ngay (gợi ý dùng link YouTube hoặc .mp3) và server cũng từ chối. Link file thì khi bấm Bật nhạc trang admin thử tải thông tin bài trong trình duyệt của admin; tải không được thì không bật. Nếu trong chợ link vẫn lỗi, người chơi thấy dòng "Không phát được nhạc sân khấu" trong khung chat và client không thử lại cho tới khi admin đổi link. Đèn vẫn chạy theo nhịp tổng hợp nên đèn nháy không có nghĩa là nhạc đang phát.
- Admin bấm **Tắt nhạc**: mọi client dừng và giải phóng audio sau ~1 giây.

**Hiệu ứng** (chỉ đổi ma trận / màu instance / uniform, không cấp phát mỗi khung hình):

| | Tắt nhạc | Bật nhạc |
|---|---|---|
| Moving head | ánh sáng ấm đứng yên chiếu xuống sàn và hàng đầu khán giả | quét theo 4 kiểu (ngang, xòe quạt theo nhịp, bắt chéo, vẽ vòng), đổi màu theo đoạn, bùng lên ở kick, đoạn drop nháy xen kẽ |
| Đèn sàn chiếu trời | tắt | 4 chùm lên trời lắc theo nhịp |
| Vệt sáng trên sàn / mặt đất | theo đèn | theo đèn, đổi màu |
| Laze | tắt | 3 quạt × 10 tia: quét lên xuống, sóng, hai lớp xen kẽ, nón xoay; nháy theo nhịp |
| Dải LED, đèn chân sàn | ấm tĩnh | chạy màu, mũi bậc nháy ở kick, cột LED như VU meter |
| Loa | yên | màng loa sub nhún theo kick, loa mid theo kick + hi-hat |
| Màn hình | sáng đều | "đập" nhẹ theo nhịp |
| Trời | ban ngày | **"đêm nhạc"**: đứng gần sân khấu (≤ 40 m tối nhất, ≥ 70 m như ban ngày) thì nền trời, sương mù và 2 đèn chung tối dần trong ~1 s để chùm sáng, laze nổi lên (chỉ đổi màu nền và cường độ đèn) |

**Chi phí** (Chrome headless, 1280 × 800, chợ 5 hàng, so cùng chỗ đứng khi ẩn / hiện sân khấu bằng `__game.stageHidden = true / false`):

| Chỗ đứng | Tắt nhạc, Cao | Bật nhạc, Cao | Bật nhạc, Thấp |
|---|---|---|---|
| Đầu chợ nhìn về sân khấu | 55 → 62 draw call (+7) | 55 → 63 (+8) | 50 → 56 (+6) |
| Sân trước, nhìn sân khấu | 33 → 40 (+7) | 33 → 41 (+8) | 29 → 35 (+6) |
| Trên sân khấu nhìn ra chợ | 50 → 57 (+7) | 50 → 58 (+8) | 44 → 50 (+6) |
| Đầu chợ quay lưng (nhìn cổng) | 51 → 53 (+2) | 51 → 54 (+3) | 45 → 46 (+1) |
| Chợ 12 hàng, đầu chợ (sân khấu cách ~94 m) | — | 45 → 50 (+5, hiệu ứng tắt, màn hình chưa tải, không tải nhạc) | |

- Draw call: khối tĩnh (1) · màn hình (1) · màng loa (1) · thân đèn (1) · LED (1) · chùm sáng (1) · vệt sáng (1) · laze (1) — tối đa 8, không tăng theo số người. Cả sân khấu ≈ 14.7k tam giác (truss bằng lăng trụ tam giác hở, 6 tam giác mỗi thanh).
- Ở xa > 85 m (từ camera tới giữa sân khấu): ẩn chùm sáng, vệt sáng, laze, không cập nhật gì; > 125 m ẩn cả sân khấu. Chùm sáng / laze là mesh cộng màu (`AdditiveBlending`, không ghi depth, không fog), mờ dần từ 65 m tới 85 m.
- **Chất lượng Thấp:** không laze, không vệt sáng, chỉ 6 chùm đèn giàn trước, đèn đứng yên ánh sáng ấm (kể cả khi có nhạc), LED cập nhật thưa hơn; loa vẫn nhún.
- Tắt nhạc: đèn gần như đứng yên → chỉ cập nhật 4 lần/giây.
- Mạng: cài đặt sân khấu đi theo catalog (đổi slide / bật nhạc = mọi client tải lại `/api/stalls` một lần; sửa thư viện nhạc không đổi catalog); nhạc tải thẳng từ link admin dán, từ bucket Storage (bài trong thư viện, CDN cache 1 năm vì tên file là uuid) hoặc từ YouTube, chỉ khi ở gần.

**Thử không cần DB:** server demo có sẵn 4 slide giả (một ảnh cố ý lỗi 404), 6 giây mỗi slide, và nhạc WAV tự tạo 124 BPM:
`curl 'http://localhost:2567/api/demo/set?music=on'` (bật; `music=off` tắt; `cors=0` dùng bản không có CORS ở cổng PORT + 1 để thử đường dự phòng; `volume=0.5`; `url=<link đã mã hóa>` dùng link YouTube / file khác, vd. `music=on&url=https%3A%2F%2Fyoutu.be%2FdQw4w9WgXcQ`; `track=1` = "bài trong thư viện nhạc" `stage-audio/….wav` — demo đặt `imageBaseUrl` = `/api/` và phục vụ file ở `/api/stage-audio/…`, ảnh món trên quầy cũng là đường dẫn `demo-img/…` như ảnh trong bucket), `?slides=0` (màn hình chờ), `?seconds=4`. `window.__game.stage` cho biết số mesh / tam giác, bố cục, trạng thái màn hình (`screen`: đã vẽ lại mấy lần, ảnh đang giữ, ảnh lỗi) và nhạc (`audio`: đang phát, CORS, bị chặn, số lần tua, độ lệch so với vị trí chung).

### Trang quản lý sạp `/seller/`

Người bán đăng nhập Google bằng đúng email mà admin đã gán cho sạp. Thanh trên cùng của chợ có nút **Quản lý sạp**, chỉ hiện với tài khoản đang có sạp; nút này mở các tab dưới đây ở ngăn kéo bên phải, ngay trong chợ (xem [trên](#quản-trị-và-quản-lý-sạp-ngay-trong-chợ-ngăn-kéo-bên-phải)). Trang gồm:

- **Đơn hàng:** đơn của sạp, tự làm mới mỗi 15 giây; tiêu đề tab trình duyệt hiện số đơn đang mở. Có nút **Đã nhận tiền**, **Đã giao**, **Huỷ**.
- **Sạp của tôi:** tên sạp, mã ô, số sản phẩm, nút Vào chợ. Tên sạp, ô và màu mái do admin đặt.
- **Sản phẩm:** thêm, sửa, xóa; nút ↑ ↓ để sắp xếp. Mỗi sản phẩm gồm:
  - tên (≤ 80 ký tự), giá (đồng), mô tả (≤ 2000 ký tự), loại;
  - tối đa 10 ảnh, ảnh đầu tiên là ảnh chính;
  - ô **Bày trên quầy** (tối đa 5 món mỗi sạp).
- **Menu:** tối đa 5 ảnh. Người mua xem khi bấm vào bảng menu ở sạp.
- **Banner:** một ảnh quảng cáo, cắt giữa theo tỉ lệ 2:1. Admin duyệt rồi mới hiện trong chợ. Trang hiện banner đang hiện, bản chờ duyệt và lý do nếu bị từ chối; có nút **Hủy yêu cầu**, **Gỡ banner** và **Đã hiểu**.
- **Doanh thu:** doanh thu theo ngày và theo sản phẩm; sửa số **Còn bán được** của từng món.
- **Thanh toán:** khai tài khoản ngân hàng nhận tiền, xem trước mã VietQR.

Ảnh được nén ngay trên trình duyệt thành WebP (1600 px và 400 px), rồi upload thẳng lên Supabase Storage qua signed URL. Server chỉ kiểm tra file rồi ghi vào DB. Server cần `SUPABASE_SERVICE_ROLE_KEY` (xem [`docs/supabase-setup.md`](docs/supabase-setup.md) mục 4); thiếu khóa thì vẫn sửa được sản phẩm nhưng không upload được ảnh. Mỗi 24 giờ server xóa ảnh đã upload mà không gắn với sản phẩm, menu hay banner nào; đặt `IMAGE_CLEANUP=0` để tắt.

### Người mua: xem hàng trong chợ

- **Đồ trên quầy:** mỗi sạp có người thuê bày tối đa 5 món mà người bán đã chọn "Bày trên quầy" ở `/seller/`, theo thứ tự người bán sắp xếp. Mỗi loại có một mô hình riêng: điện thoại, tai nghe, laptop, bánh burger trên đĩa, ly trà sữa trân châu, gấu bông, áo thun trên giá, và hộp quà cho loại Khác.
- **Bảng menu:** giá vẽ chữ A (bảng đen chữ **MENU**, khung gỗ, khay phấn, hai chân sau) đứng trước góc quầy phía lối đi, ở đầu quầy không có chậu cây. Ô "Cho thuê" không có bảng.
- **Chậu cây / hoa** ở góc trước mỗi sạp (`plants.ts`): 7 loại (bụi tròn chậu đất nung, chậu sứ men có hoa, cây quất, cau cảnh, xương rồng, hộp tulip, lưỡi hổ). Loại theo số ô (7 ô liên tiếp đủ 7 loại, hai ô liền nhau không trùng); màu hoa, màu chậu, độ cao, góc xoay đổi theo ô nhưng cố định giữa các lần dựng chợ. Mọi chậu gộp một geometry màu đỉnh: **1 draw call**, ~300 tam giác mỗi chậu; ẩn ở chất lượng Thấp như cũ.
- **Thẻ ảnh sản phẩm:** món trên quầy có ảnh thì có một thẻ ảnh nhỏ (0.34 m, ảnh đầu tiên của sản phẩm, bản 400 px) lơ lửng ngay trên mô hình, ngả ra sau một chút, quay ra lối đi. Món chưa có ảnh hoặc ảnh lỗi thì không có thẻ. Xem chi phí bên dưới.
- **Biển tên sạp** dựng trên mép trước mái, cao hơn diềm mái, dây đèn và lồng đèn, nên đứng trong lối đi (gần, xa, nhìn chéo) luôn đọc được cả tên và mã ô.
- **Chọn:** đứng cách quầy ≤ 8 m, rê chuột lên bảng menu hoặc một món: con trỏ thành bàn tay và vật đó sáng lên. Bấm (trên điện thoại thì chạm) để mở popup. Bấm vào vật thì nhân vật không đi tới đó. Kéo để xoay camera vẫn như cũ và không mở popup.
- **Popup menu:** ảnh menu (vuốt ngang, bấm để phóng to) và danh sách sản phẩm theo loại (ảnh nhỏ, tên, giá). Bấm một sản phẩm để xem chi tiết.
- **Popup sản phẩm:**
  - ảnh (bản 400 px, bấm để xem bản 1600 px);
  - giá, mô tả;
  - nút ‹ › hoặc phím ← → để xem sản phẩm khác của sạp; nút **‹ Menu** để quay lại menu;
  - "Còn N" và hai nút **Thêm vào giỏ**, **Mua ngay** (xem mục Mua hàng và thanh toán).
- **Đóng:** Esc hoặc bấm ra ngoài popup. Khi popup mở, phím di chuyển và Enter (chat) bị khóa.
- **Dữ liệu:** `GET /api/stalls/:id` chỉ được tải khi bấm vào sạp lần đầu, rồi giữ lại cho tới khi `version` của sạp trong catalog đổi (người bán sửa gì thì version tăng). Tải lỗi thì popup hiện "Không tải được, thử lại" kèm nút Thử lại.
- **Chi phí đồ họa:**
  - Mỗi loại đang có hàng là một InstancedMesh (≤ 150 tam giác mỗi món), cộng một InstancedMesh cho mọi bảng menu. Giá vẽ (bảng, khung, chân) là một geometry 120 tam giác dùng chung một texture: mặt bảng lấy phần bảng đen, khung và chân lấy dải màu gỗ ở mép texture, nên chân không thêm draw call.
  - Ở chất lượng Cao, thêm tối đa 7 draw call so với trước; ở chất lượng Thấp, thêm tối đa 9, vì đồ trên quầy và bảng menu không bị ẩn. Số này không tăng theo số sạp.
  - Tô sáng chỉ đổi màu một instance.
  - Chọn vật chỉ thử tia với hộp của các sạp gần, không raycast vào mesh.
- **Chi phí thẻ ảnh sản phẩm:**
  - Chỉ sạp cách ≤ 15 m mới được tải ảnh, tối đa 6 sạp gần nhất; sạp đang hiện được giữ tới 18 m để đi qua lại ở ranh giới không tải đi tải lại.
  - Mỗi sạp vẽ mọi ảnh của mình vào **một** canvas atlas (128 × 128 px mỗi ảnh, có viền trắng) và **một** mesh gộp các thẻ (2 tam giác mỗi thẻ) → tối đa **6 draw call** ở cả hai mức chất lượng, chỉ sạp trong khung hình mới tính. Đo ở server demo, cùng góc nhìn: 45–53 draw call trước, 47–56 sau (+1 đến +3, phần còn lại bị frustum culling).
  - Bộ nhớ GPU: mỗi atlas 5 ảnh ≈ 437 KB (RGBA + mipmap), tối đa 6 atlas ≈ **2.6 MB**; canvas phía CPU cùng cỡ, giải phóng cùng lúc với texture.
  - Ảnh tải bất đồng bộ (`img.decode()`, không chặn khung hình), thẻ hiện dần khi ảnh về. Sạp ra khỏi tầm, đổi món hoặc đổi ảnh (catalog đổi) thì texture, geometry và canvas được giải phóng ngay. Ảnh lỗi thì thẻ đó không hiện, thử lại sau 60 giây.
  - Mạng: bản 400 px (WebP, thường 15–40 KB mỗi ảnh), trình duyệt tự cache. Catalog thêm đường dẫn ảnh đầu tiên cho mỗi món trên quầy (đường dẫn trong bucket, client tự ghép `imageBaseUrl`), khoảng 60–80 byte mỗi món.

### Người bán trong chợ

- **Ngồi vào sạp:** người bán đứng cách mép trước quầy sạp mình ≤ 3 m thì thấy nút **Ngồi vào sạp (E)**. Bấm nút hoặc phím E: nhân vật ngồi lên ghế sau quầy, quay mặt ra lối đi; camera ra lối đi nhìn vào người bán (thấy mình, quầy và biển tên). Đang ngồi, camera điều khiển y như khi đứng: kéo để xoay quanh nhân vật (vd. ra sau lưng nhìn qua vai ra lối đi để thấy khách xung quanh), cuộn chuột / chụm hai ngón để zoom. Khi ngồi, camera không xuống thấp hơn 2.6 m (zoom gần mà xoay ra sau lưng thì camera thấp chỉ thấy kệ hàng sau cao 1.6 m). Camera không bao giờ ở trên mái sạp nhìn xuống: xoay sang ngang (camera rơi vào sạp bên cạnh) thì camera tự lại gần, xuống dưới mái, như cần camera có va chạm (`clipCameraToRoofs`); nhìn thẳng vào sạp hay ra sau lưng thì không đổi. Quy tắc này áp dụng cả khi đứng (đứng sát mép lối đi quay chéo ra ngoài), đứng giữa lối đi ở zoom mặc định thì camera không bao giờ bị kéo lại. Kéo (hay vuốt, kể cả vuốt dọc) không làm đứng dậy; bấm phím di chuyển, chạm/nhấp mặt đất hoặc E lần nữa mới đứng dậy ở mép lối đi trước sạp, và camera giữ nguyên hướng. Đang ngồi vẫn chat và bấm món trên quầy được.
- **Server quyết định vị trí:** client chỉ gửi `sit`/`stand`. Server kiểm tra sạp có đúng của người gửi không (theo catalog mới nhất) và khoảng cách ≤ 3.5 m, rồi tự đặt ghế (ngoài vùng đi được) và gửi `correct` kèm tư thế. Khi đang ngồi, server bỏ qua `move`.
- **Người khác thấy gì** (`presence`, gửi cho mọi người, vài byte mỗi lần đổi):

  | Trạng thái người bán | `presence` | Người khác thấy |
  |---|---|---|
  | Không trong chợ, không mở trang `/seller` | (không có) | Người ngồi tĩnh trong sạp (trang phục của người bán), nhãn mờ "Tên · Chủ sạp (vắng)" |
  | Không trong chợ, đang mở trang `/seller` | 3 | Người ngồi tĩnh, nhãn "Tên · Chủ sạp" (không có "(vắng)") |
  | Trong chợ, không ngồi | 1 | Ghế trống và bảng "Chủ sạp đang dạo chợ" |
  | Đang ngồi | 2 | Nhân vật thật đang ngồi; nếu ở ngoài tầm nhìn AOI thì người ngồi tĩnh, không có "(vắng)" |

- **Đang mở trang quản lý = online:** trang `/seller` đang mở và đang hiện (tab không bị ẩn) gửi `POST /api/seller/presence` ngay khi mở, rồi mỗi 30 giây; tab hiện lại thì gửi ngay (không dày hơn 10 giây một lần). Route nằm trong router `/api/seller` nên cần đăng nhập và có sạp; giới hạn riêng 10 lần/phút, không tính vào giới hạn ghi. Server nhớ lần gửi cuối của mỗi sạp trong RAM (kèm user id: admin đổi người bán thì lần gửi của người cũ không còn tác dụng) và coi người bán online tới **75 giây** sau lần cuối (lỡ một lần vẫn còn online). Ở trong chợ (dạo hoặc ngồi) luôn thắng. Room báo ngay khi một sạp vừa online, và mỗi giây kiểm tra hết hạn (chỉ ghi vào state khi có thay đổi, vài byte).
- **Nhãn và chat của người ngồi luôn hiện, không che biển tên:** nhãn người bán ngồi trong sạp (người thật hoặc người ngồi tĩnh) và bảng "Chủ sạp đang dạo chợ" vẽ đè lên mọi thứ (không depth test), nên quầy, diềm, dây đèn hay biển tên không bao giờ che. Độ cao nhãn được chọn theo góc nhìn để tên sạp vẫn đọc được: nhìn thẳng từ lối đi thì nhãn ở ngay trên đầu người ngồi (đã nằm dưới mép dưới biển); camera đứng sát và nhìn chếch xuống biển thì nhãn hạ xuống dưới biển, nhưng không thấp hơn mặt quầy; nếu vẫn không đủ chỗ thì nhãn nâng lên trên mép trên biển (trước đây nhãn bị ẩn). Chỉ khi camera gần sát mặt biển (hiếm) nhãn mới đè lên biển. Bong bóng chat nằm ngay trên nhãn tên.
- **Bong bóng chat của mọi người vẽ đè lên cảnh** (không depth test, trên cả nhãn tên): lời chat chỉ hiện 5 giây, bị sạp, mái hay người khác che là mất. Người ngồi trong sạp chat thì bong bóng hiện trên nhãn của họ, đè lên sạp. Nhãn tên của người đang đứng vẫn có depth test như cũ (người khuất sau sạp thì nhãn cũng khuất), để chợ đông không rối mắt.

- **Nhãn "· Chủ sạp" chỉ khi ngồi trong sạp:** người bán đang ngồi (người thật hoặc người ngồi tĩnh) có nhãn "Tên · Chủ sạp". Người bán đứng dậy đi dạo trong chợ có nhãn tên bình thường như mọi người; ghế trống của họ vẫn có bảng "Chủ sạp đang dạo chợ".
- **Mở tab thứ hai:** áp dụng cho mọi tài khoản đã đăng nhập (không chỉ người bán): mỗi tài khoản chỉ có một nhân vật. Tab cũ bị ngắt, hiện "Bạn đã vào chợ ở tab khác" và nút **Vào chợ ở tab này**. Khách không đăng nhập không có danh tính nên mỗi tab vẫn là một người.
- **Admin đổi người bán của sạp:** người bán cũ đang trong chợ trở thành người thường ngay (đang ngồi thì đứng dậy), không bị ngắt kết nối. Người được gán sạp trong lúc đang ở chợ có sạp ngay, không cần vào lại.
- **Chi phí:** người ngồi tĩnh dùng chung các InstancedMesh của nhân vật (không thêm draw call). Ghế đẩu thêm 1 draw call. Bảng "đang dạo" dùng chung pool nhãn tên. Ping của trang `/seller`: 2 request/phút mỗi người bán đang mở trang, không đụng DB (chỉ kiểm tra token).
- **Thử không cần Google:** `npm run demo:presence` (server demo, cổng 2567, không DB; `DEMO_STALLS`, `GATE_THEME`, `GATE_TITLE` và `/api/demo/set` để đổi số sạp và cổng, xem mục Cổng chào) và `npm run client`. Mở `http://localhost:5173/?name=Khach` để xem các trạng thái (bot sạp B01 ngồi/đứng/rời theo chu kỳ 15 giây; A03 luôn vắng; B03 giả như người bán đang mở `/seller`), hoặc `?name=A&devToken=demo-a` để làm người bán sạp A01. Đồ trên quầy có ảnh SVG giả (một ảnh cố ý lỗi 404 ở B01) và sạp A01 có banner, để xem thẻ ảnh, bảng menu và banner. `devToken` chỉ có tác dụng khi chạy Vite dev. Thử popup báo đơn: mở `?name=A&devToken=demo-a` rồi `curl 'http://localhost:2567/api/demo/order?kind=new'` (hoặc `kind=claimed&id=101`). Chạy song song với một server khác: `PORT=2667 npm run demo:presence` và `cd client && SERVER_PORT=2667 VITE_SERVER_URL=ws://localhost:2667 npx vite --port 5273`.

### Băng rôn (5 chỗ treo cố định)

- **Admin / cộng tác viên** (tab **Thông báo** → thẻ **Băng rôn**): 5 chỗ treo, **bật / tắt từng chỗ**; mỗi chỗ có ảnh (tùy chọn, nên vuông), tiêu đề, dòng phụ, màu (đỏ chữ vàng, xanh dương, xanh lá, cam, trắng chữ đỏ) và ô xem trước đúng tỉ lệ trong chợ. Lưu trong `market_settings` (khóa `street_banners`, công khai theo catalog) → mọi người thấy sau ~1 giây.
- **Chỗ treo** (`streetBannerLayout.ts`, có test; trái / phải tính khi đứng trong chợ nhìn về sân khấu):
  - **Trên nóc sân khấu:** 16 × 2.4 m, đứng trên mép trước mái, nhìn thấy từ giữa chợ.
  - **Sân trước bên trái / bên phải:** 9.6 × 2.8 m treo trên hàng cột cờ (x = ±16 m), quay vào giữa sân; bật bên nào thì cờ phướn bên đó ẩn (`Stage.setPlazaFlags`).
  - **Trên nóc dãy sạp B (trái khi đi vào) / dãy A (phải):** **băng rôn vải** dài qua 3 sạp ở giữa dãy (19 m × 1.8 m), quay vào lối đi, mép dưới cao hơn đỉnh banner của sạp 0.6 m nên banner sạp không che. Treo trên 3 sào tre (hai đầu dựng từ đất ở khe giữa hai sạp, sào giữa đứng trên mái), có dây căng trên đầu, nút buộc dọc mép trên và dây buộc 4 góc. Vải võng giữa các sào, phồng theo gió, sóng chạy dọc và gợn ở mép dưới (vertex shader, `clothMaterial` trong `streetBanners.ts`); sáng / tối theo độ dốc nếp để thấy nếp vải dù chữ không phụ thuộc đèn. Chuyển động chạy trên GPU (~800 tam giác mỗi tấm), không tốn CPU hay mạng.
- **Dữ liệu cũ** (bản đầu dạng danh sách có băng rôn ngang lối đi): khi đọc, giữ băng rôn sân khấu, bỏ băng rôn ngang lối đi.
- **Chi phí:** mỗi tấm 2 mesh (mặt + lưng tối), chân đỡ gộp 1 mesh; texture rộng 2048 px (Cao) / 1280 px (Thấp), cao theo tỉ lệ tấm; ảnh tấm thấp dùng bản nhỏ `_s.webp`. Dựng lại khi admin đổi băng rôn, chợ đổi số hàng hoặc đổi chất lượng.
- **Thử không cần DB:** server demo bật sẵn đủ 5 băng rôn gây quỹ; `curl 'http://localhost:2567/api/demo/set?banners=0'` để tắt hết, `banners=1` để bật lại.

### Banner quảng cáo

- **Gửi** (người bán, tab **Banner**): trình duyệt cắt giữa ảnh theo tỉ lệ 2:1 rồi nén thành WebP 1600×800 và 400×200. Ảnh nhỏ hơn 1600 px chiều ngang thì giữ nguyên cỡ; nhỏ hơn 400×200 sau khi cắt thì báo lỗi. Ảnh vào bucket riêng tư `pending` và chờ duyệt. Gửi bản mới khi đã có banner: banner cũ vẫn hiện cho tới khi bản mới được duyệt.
- **Duyệt** (admin, tab **Duyệt banner**): server chép hai file sang `public-images` cùng đường dẫn, xóa bản chờ và banner cũ, rồi tăng `version` của sạp. Người đang ở trong chợ thấy banner mới sau khoảng 1 giây. Mỗi lần người bán gửi (kể cả gửi lại đúng đường dẫn cũ sau khi hủy) có thời điểm gửi riêng (`banner_pending_at`, đủ micro giây); nút Duyệt/Từ chối gửi kèm đường dẫn và thời điểm này. Nếu người bán vừa gửi bản khác trong lúc admin đang xem, server báo 409 "Banner đã thay đổi, hãy tải lại danh sách" và danh sách tải lại, nên không thể duyệt nhầm ảnh admin chưa xem. Người bán hủy/gỡ/gửi banner đúng lúc admin đổi người bán của sạp thì nhận 409 "Sạp đã đổi người bán".
- **Trong chợ:**
  - Banner là tấm bảng 2.8 × 1.4 m dựng ở vách sau sạp, nhô lên trên mép sau mái, quay ra lối đi, nên nhìn thấy từ xa.
  - Chỉ sạp cách ≤ 40 m mới được tải ảnh (bản 400 px), tối đa 8 banner gần nhất. Banner đang hiện được giữ tới 44 m để đi qua lại ở ranh giới không tải đi tải lại.
  - Banner ra khỏi tầm, bị thay hoặc bị gỡ thì texture được giải phóng ngay. Ảnh lỗi thì bỏ qua, thử lại sau 60 giây.
  - Mỗi banner là một mesh, nên thêm tối đa 8 draw call ở cả hai mức chất lượng. 8 texture 400×200 tốn khoảng 3 MB bộ nhớ GPU.
- **Đổi người bán / gỡ sạp:** banner thuộc về người bán, không thuộc về ô. Admin gán email người bán khác (kể cả bỏ trống) hoặc gỡ sạp thì banner đang hiện, bản chờ duyệt và lý do từ chối đều bị xóa, file trong Storage cũng bị xóa. Gán lại đúng người bán đang có, hoặc chỉ đổi tên/màu/ô, thì giữ banner.
- **Dọn file:** mỗi 24 giờ server cũng xóa file trong `pending/stalls/` cũ hơn 24 giờ mà không còn là bản chờ duyệt của sạp nào.

### Tên hiển thị (chọn một lần)

- Lần đầu đăng nhập, màn hình vào chợ cho chọn **Dùng tên Google** (giữ tên thật) hoặc **Tự đặt tên khác** (có cảnh báo và hỏi lại trước khi lưu). Chọn xong thì `users.name_confirmed = true` và tên **không đổi được nữa**: `PATCH /api/me` đổi tên → 409 (chặn ngay trong câu UPDATE `and not name_confirmed`, hai yêu cầu cùng lúc cũng chỉ một cái được). Menu tài khoản không còn mục đổi tên.

### Ủng hộ quỹ và bảng vinh danh

- **Admin** (Cài đặt → Hòm công đức): khai **tài khoản nhận ủng hộ** (nên là tài khoản riêng của quỹ), **mục tiêu** (0 = không có thanh tiến độ), tiêu đề, thông điệp, bật hòm; webhook Google Chat riêng cho ủng hộ ở thẻ ngay dưới. Không khai tài khoản thì hòm chỉ hiện ảnh QR tĩnh như trước.
- **Người ủng hộ** (đã đăng nhập) bấm vào hòm công đức: chọn số tiền (20k / 50k / 100k / 200k / 500k hoặc tự nhập, 1.000đ – 100 triệu), tùy chọn **ẩn danh** → **Tạo mã QR** (VietQR có sẵn số tiền, nội dung `UH<id>`) → chuyển khoản → **Tôi đã chuyển khoản** (tin Google Chat cho ban tổ chức). Tối đa 3 lượt chưa xác nhận mỗi người; danh sách "Lượt ủng hộ của bạn" để mở lại mã QR.
- **Admin / cộng tác viên** (tab **Ủng hộ**): lượt đã báo chuyển lên đầu (nền vàng); tìm theo mã / tên / email; **Xác nhận** (kể cả lượt người ủng hộ quên bấm "đã chuyển") hoặc **Từ chối** (kể cả lượt đã xác nhận nhầm, kèm lý do người ủng hộ thấy). Tổng đã quyên góp và số lượt ở đầu tab.
- **Mọi người thấy:** bảng **♥ Quỹ thiện nguyện** ở cột góc phải (tổng, thanh tiến độ nếu có mục tiêu, số lượt, 6 lượt gần nhất "Tên · số tiền", nút "Ủng hộ ngay"; màn hẹp là nút ♥), slide **"♥ Cảm ơn các nhà hảo tâm"** chạy cùng slide sân khấu trên màn hình LED, lời cảm ơn trong khung chat khi có lượt vừa được xác nhận, và **chữ chạy lặp liên tục trên thanh trên cùng** với 10 lượt gần nhất ("♥ Cảm ơn các nhà hảo tâm: Lan · 200.000đ ✦ Người ẩn danh · 500.000đ ✦ …"; có lượt mới thì chạy lại từ đầu, đổi nội dung khác thì đổi ở vòng kế tiếp; `ticker.ts`). Tên là tên đang dùng trong chợ lúc ủng hộ hoặc **"Người ẩn danh"**.
- **Ẩn / hiện số tiền** (Cài đặt → Hòm công đức, mặc định hiện cả hai): **tổng tiền đã quyên góp** (kèm thanh tiến độ) và **số tiền từng lượt** bên cạnh tên. Server lọc ngay trong `GET /api/donations/board` và tin room (ẩn tổng → `total: null`; ẩn từng lượt → `amount: null`), trang admin luôn thấy đủ.
- **Thanh trên cùng:** dòng trạng thái gọn 2 dòng chữ nhỏ ("● Đã kết nối" / "N người đang đi chợ"), phần trống ở giữa dành cho chữ chạy; màn hẹp: chữ chạy là dải mảnh ngay dưới thanh (các bảng phía dưới nhích xuống, `body.has-ticker`).
- **Kỹ thuật:** bảng `donations` (migration 013); `GET /api/donations/board` công khai (memo 2 giây); xác nhận / từ chối → room gửi tin `donations` (bảng mới + tên cần cảm ơn) cho mọi người, không cần hỏi lại. Server demo: `curl 'http://localhost:2567/api/demo/donate?name=Lan&amount=200000'` (anon=1: ẩn danh) giả lập admin xác nhận.

### Mua hàng và thanh toán (VietQR)

- Người mua thêm món vào giỏ (mỗi giỏ một sạp), đặt hàng rồi nhận **mã VietQR** có sẵn số tiền và nội dung là mã đơn (`M3D…`). Hàng được giữ **15 phút**; quá hạn mà chưa báo chuyển khoản thì đơn hết hạn và hàng về kho.
- Người bán khai **tài khoản nhận tiền** ở `/seller` → tab Thanh toán (quét thử QR xem trước để chắc đúng tên). Khi thấy tiền có đúng mã đơn trong app ngân hàng thì bấm **Đã nhận tiền** ở tab Đơn hàng.
- Tiền vào thẳng tài khoản người bán; server không giữ tiền. Admin xem và xử lý mọi đơn ở `/admin` → Đơn hàng (xuất CSV), và xem doanh thu ở tab Doanh thu.
- Tồn kho mặc định là 0: người bán nhập "Còn bán được" ở tab Doanh thu.
- **Thông báo cho người bán:**
  - **Trong chợ:** chủ sạp đang ở trong chợ nhận popup trên cùng giữa màn hình khi có đơn mới và khi người mua báo đã chuyển khoản (tin `order` của room, chỉ gửi cho tài khoản chủ sạp). Popup giữ tới khi bấm ×, vuốt ngang hoặc bấm vào; bấm vào thì mở ngăn kéo Quản lý sạp ở tab Đơn hàng (tab này tải lại ngay). Vừa vào chợ mà còn đơn đang mở thì hiện một popup tóm tắt.
  - **Google Chat:** `/seller` → tab Thanh toán → "Thông báo qua Google Chat": dán link Incoming Webhook của Space (cần Google Workspace), bấm **Gửi thử** rồi **Lưu**. Khi người mua bấm "Tôi đã chuyển khoản", server gửi tin (mã đơn, số tiền, món, link Quản lý sạp) vào Space và **tag chủ sạp** (`<users/ID Google>`; ID lấy từ `user_metadata.provider_id` mỗi lần đăng nhập, lưu ở `users.google_id` — người bán cần đăng nhập chợ ít nhất một lần sau khi có tính năng này). Nút Gửi thử tag chính người bấm. Admin có thể tắt **"Cho người bán tự khai webhook"** (Cài đặt → Đơn hàng: thông báo qua Google Chat): khi đó mọi sạp gửi vào **webhook chung** admin khai (một Space cho tất cả người bán, tin vẫn tag đúng chủ sạp); tab Thanh toán của người bán chỉ còn dòng thông báo, webhook riêng đã khai được giữ lại. Chỉ nhận link `https://chat.googleapis.com/v1/spaces/…` (chặn SSRF); gửi lỗi chỉ ghi log, không ảnh hưởng người mua. Link trong tin lấy từ `PUBLIC_URL` → `RENDER_EXTERNAL_URL` (chạy thật mà thiếu cả hai thì tin không kèm link; chỉ lúc dev mới lấy host của request). Tên, ghi chú người dùng nhập được lọc bỏ cú pháp của Google Chat (`*`, `<link|chữ>`, `<users/all>`…) trước khi đưa vào tin.

### Đấu giá

Thiết kế đầy đủ: [`docs/superpowers/specs/2026-11-29-auction-design.md`](docs/superpowers/specs/2026-11-29-auction-design.md). Đấu giá **nội bộ công ty**: món đấu giá là danh sách riêng do admin quản lý, không liên quan hàng của sạp.

- **Admin** (ngăn kéo Admin hoặc `/admin/` → tab **Đấu giá**): thêm món (ảnh ≤ 5, tên, mô tả, giá khởi điểm, bước giá, giá sàn ẩn, thời lượng, cộng giờ), đặt **giờ bắt đầu** (để trống = nháp). Món đã lên lịch **tự chạy đúng giờ**, mỗi lúc một món; **Bắt đầu ngay** = đặt giờ bắt đầu là bây giờ. Món đang đấu chỉ hủy được (không có người thắng, lượt trả giữ lại). Món không bán được / đã hủy có **Đấu lại** (bản sao ở nháp). Mục **Kết quả & thanh toán**: người thắng (tên, email), giá, mã `DG…`, trạng thái thanh toán (Chưa thanh toán → Báo đã chuyển khoản → Đã thanh toán → Đã giao, đổi qua lại được), lọc "Chưa thanh toán", xuất CSV.
- **Cài đặt → Đấu giá: thông báo qua Google Chat**: webhook của công ty; người thắng báo đã chuyển khoản → tin (mã `DG…`, món, số tiền, người thắng) vào Space. Không công khai.
- **Cài đặt → Đấu giá**: tài khoản công ty nhận tiền (VietQR), **nối tiếp tự động** (món chốt xong thì món kế tiếp mở sau N giây, không chờ giờ hẹn), thời gian hiện kết quả (món kế tiếp luôn chờ ít nhất chừng này sau khi món trước chốt, mặc định 20 s). Ba cài đặt này không công khai.
- **Luật:** lần đầu ≥ giá khởi điểm, sau đó ≥ giá hiện tại + 1 bước, mỗi lần tối đa 100 bước (chặn gõ thừa số 0). Người đang dẫn được trả đè lên giá của mình. Trả giá khi còn ≤ 60 giây thì giờ kết thúc **cộng thêm** 60 giây (cộng dồn; chỉnh được từng món, 0 = tắt). Hết giờ: không ai trả → không bán; có giá sàn mà chưa đạt → không bán; còn lại người dẫn thắng. **Giá sàn không bao giờ gửi xuống trình duyệt** (chỉ "đã đạt / chưa đạt"). Giờ là giờ server; lượt trả tới sau giờ kết thúc bị từ chối.
- **Người chơi:** bảng **🔨 Đấu giá** góc phải (dưới bảng Độ mượt; màn hẹp là nút 🔨) có món đang đấu (giá, người dẫn, đồng hồ) và các món sắp tới. Bấm vào món → popup (ảnh, mô tả, lượt trả, nút **+1 / +2 / +5 bước** hoặc tự nhập, luôn hỏi xác nhận). Trả giá được **ở bất kỳ đâu trong chợ**. Đứng ở **sân trước / sân khấu**: thêm thanh trả nhanh giữa phía dưới (**+1 bước** bấm hai lần mới gửi) và thông báo trong khung chat (lượt trả, cộng giờ, mở món, kết quả).
- **Màn hình LED** tự chuyển sang chế độ đấu giá khi có món đang đấu (ảnh, tên, giá, đồng hồ đỏ khi ≤ 60 s và nhấp nháy khi ≤ 10 s, "An vừa trả …" + hai lượt trước, trạng thái giá sàn), trong khoảng hiện kết quả (người thắng + món tiếp theo kèm giờ) và 5 phút trước giờ mở món kế tiếp ("Sắp đấu giá" + đếm ngược); còn lại là slide như cũ.
- **Người thắng:** popup chúc mừng; món vào **Giỏ** (mục "Đấu giá đã thắng", badge 🔨, tính vào số trên nút Giỏ) và "Đơn của tôi". **Thanh toán** riêng từng món: VietQR vào tài khoản công ty, nội dung `DG<id>`, bấm "Tôi đã chuyển khoản"; không có hạn, admin xác nhận ở tab Đấu giá.
- **Kỹ thuật:** bảng `auction_lots` + `auction_bids` (migration 009, index `auction_one_live` bảo đảm chỉ một món live). Trả giá trong một transaction khóa dòng của món (hai người bấm cùng lúc thì người sau nhận 409 kèm giá tối thiểu mới); 20 lượt trả / 10 giây mỗi người. Bộ lập lịch (`server/auctions/scheduler.ts`, mỗi giây nhưng chỉ đọc DB khi tới giờ: món live hết giờ, món kế tiếp tới giờ mở, hoặc 30 giây một lần) mở / chốt món; đọc lại DB mỗi nhịp nên khởi động lại server giữa phiên vẫn đúng. Mỗi thay đổi phát tin `auction` (~1–2 KB, trạng thái công khai + sự kiện) tới mọi room; client vào phòng thì tải `GET /api/auctions`. Giả định một process server (như rate limit, presence). Ảnh `auction/{uuid}.webp` trong bucket `public-images`, job dọn ảnh giữ ảnh của mọi món.
- API: `GET /api/auctions` (công khai: đang đấu, sắp tới ≤ 10, kết quả vừa chốt, `resultUntil`), `GET /api/auctions/:id`, `POST /api/auctions/:id/bids` `{ amount }`, `GET /api/auctions/won`, `POST /api/auctions/:id/claim`; admin dưới `/api/admin/auctions` (danh sách, tạo / sửa / xóa, `schedule` `{ startsAt }` hoặc `"now"`, `unschedule`, `cancel` `{ reason }`, `relist`, `order` `{ ids }`, `pay` `{ status }`, `bids`, `uploads` + `uploads/confirm`).

## Cấu trúc

```
shared/config.ts       hằng số dùng chung: tick rate, tốc độ đi, bố cục sạp, vùng được đi, cuối chợ / chỗ sân khấu, vị trí cổng
shared/settings.ts     cài đặt chung của chợ (chủ đề, chữ cổng, slide và nhạc sân khấu): mặc định, kiểm tra, phần công khai
shared/musicLink.ts    link nhạc sân khấu: mã video YouTube (parseYouTubeId), link trang nghe nhạc không phát được, lỗi trình phát YouTube
shared/stageAudio.ts   thư viện nhạc sân khấu: đường dẫn stage-audio/…, giới hạn (20 MB, 20 bài), loại file theo đuôi / MIME / byte đầu, tên bài
shared/stage.ts        bố cục sân khấu, vùng đi (hợp hình chữ nhật, kiểm tra đoạn đi), độ cao sàn/bậc, đường đi lên bậc
shared/catalog.ts      kiểu dữ liệu API, loại sản phẩm, công thức ô → vị trí (A01, B01…)
shared/orders.ts       kiểu đơn hàng, trạng thái và giới hạn dùng chung
shared/vietqr.ts       tạo nội dung và mã VietQR (số tiền, mã đơn M3D…)
shared/seat.ts         vị trí ghế người bán, chỗ đứng dậy, khoảng cách ngồi
server/
  env.ts               biến môi trường (DATABASE_URL, SUPABASE_URL, ADMIN_EMAILS, ALLOWED_EMAIL_DOMAINS, BID_EMAIL_DOMAINS…)
  db/                  kết nối Postgres, migration SQL, seed sạp mẫu
  catalog.ts           đọc sạp/sản phẩm từ DB, cache trong RAM (ETag, tự thử lại)
  auth.ts              kiểm tra JWT (Supabase: chỉ Google; Keycloak: iss + aud + azp, nhận user theo email), tạo user, vai trò, nối người bán
  api/public.ts        /api/config, /api/me, /api/stalls, /api/stalls/:id
  world.ts             vùng đi theo số hàng sạp
  settings.ts          đọc/ghi bảng market_settings
  schema.ts            state: players (lọc theo StateView), online, presence; Player { name, x, z: int16, look, stall, pose }
  MarketRoom.ts        vị trí + kiểm tra tốc độ/biên, AOI, chat theo bán kính, trang phục, reconnect, người bán ngồi/đứng
  presence.ts          presence người bán, ping từ trang /seller (SellerHeartbeats), kiểm tra ngồi (hàm thuần)
  aoiSettings.ts       cấu hình AOI đổi được lúc chạy (tab Cài đặt của /admin)
  admin/               hàm DB cho trang quản trị (stalls.ts, users.ts), ảnh slide sân khấu (stageImages.ts), thư viện nhạc sân khấu (stageAudio.ts: vé upload, xác nhận, file còn dùng)
  orders/              đơn hàng: giữ kho, chuyển trạng thái, thanh toán VietQR, số liệu doanh thu, kiểm tra đầu vào
  api/admin.ts         /api/admin/* — sạp, người dùng, duyệt banner, AOI, cài đặt chợ, upload ảnh slide sân khấu, đấu giá (chỉ admin)
  api/auctions.ts      /api/auctions/* (xem, trả giá, món đã thắng) + route admin /api/admin/auctions/*
  auctions/            đấu giá: trả giá (khóa dòng), bộ lập lịch mở / chốt, thao tác admin, món đã thắng, ảnh, hub (memo + phát tin "auction")
  api/banners.ts       route banner: người bán (hủy, gỡ) và admin (danh sách, duyệt, từ chối)
  seller/              hàm DB cho người bán (products, stall, uploads, banner, cleanup)
  api/seller.ts        /api/seller/* và /api/uploads/* (người bán có sạp)
  imageStore.ts        Supabase Storage (signed upload, xem trước bucket riêng tư, chép, xóa ảnh)
  rateLimit.ts         giới hạn tốc độ theo người dùng (429)
  validate.ts          kiểm tra dữ liệu đầu vào
  index.ts             defineServer + phục vụ client/dist + /healthz + log hiệu năng
  dev/presenceDemo.ts  server demo người bán (đăng nhập giả), chỉ để thử trên máy dev
render.yaml            Blueprint deploy Render Free
client/
  index.html, src/style.css
  src/scene.ts         dựng chợ từ catalog bằng InstancedMesh + biển tên dùng texture atlas
  src/gate.ts          cổng chào 4 chủ đề (khối gộp màu đỉnh, đèn nháy, đồ treo đung đưa, hạt bằng shader)
  src/gateTexture.ts   canvas bảng tên + câu đối của cổng
  src/meshParts.ts     gộp nhiều khối màu đỉnh thành một geometry (cổng, sân khấu)
  src/stage.ts         sân khấu: khối tĩnh, màn hình, loa, đèn, chùm sáng, laze, LED và hiệu ứng theo nhịp
  src/stageScreen.ts   màn hình LED: ScreenContent, slideshow, bố cục đấu giá, vẽ canvas, tải/giải phóng ảnh theo khoảng cách
  src/auction/         đấu giá phía người chơi: trạng thái, bảng góc phải, popup món, thanh trả nhanh, màn hình LED, thanh toán
  src/photo/           chụp ảnh / selfie: thanh máy ảnh, camera selfie, đóng dấu, xem trước, tải về / chia sẻ
  src/stageMusic.ts    nhạc sân khấu: StageAudio chọn cách phát (audio / YouTube), tầm tải, tự phát bị chặn, link lỗi; HtmlAudioBackend (đồng bộ, CORS)
  src/stageYouTube.ts  nhạc sân khấu từ link YouTube: trình phát trong bảng "🎵 Nhạc sân khấu" (200×200, thu gọn = gỡ trình phát), đồng bộ, lặp, âm lượng, phát hiện bị chặn
  src/stageOverlay.ts  lớp phủ HTML trên màn hình LED (video YouTube / slide GIF): uốn matrix3d theo 4 góc màn hình, sau canvas khoét trong suốt
  src/stageOverlayMath.ts  homography → CSS matrix3d, điều kiện ≥ 200 px, nhận link GIF
  src/glowBlend.ts     cộng sáng không ghi alpha (đèn / laze phát sáng chồng lên video trên màn hình)
  src/youtubeApi.ts    tải YouTube IFrame API khi cần, tham số trình phát, thử link YouTube cho trang admin
  src/stageSync.ts     hàm thuần: slide theo giờ server, nhịp tổng hợp, âm lượng, quyết định tua
  src/stallLayout.ts   hình học khung sạp (mái, diềm, biển tên, đèn), camera đi theo, độ cao nhãn người ngồi (hàm thuần)
  src/counterLayout.ts vị trí 5 món trên quầy, bảng menu (hàm thuần)
  src/menuBoard.ts     giá vẽ chữ A của bảng menu: một geometry + một texture
  src/cardLayout.ts    vị trí thẻ ảnh sản phẩm, ô atlas, chọn sạp gần (hàm thuần)
  src/counterCards.ts  tải ảnh, vẽ atlas mỗi sạp, giải phóng theo khoảng cách
  src/counterModels.ts mô hình low-poly 19 loại sản phẩm (màu đỉnh, ≤ 150 tam giác mỗi loại)
  src/face.ts          nét mặt chibi theo động tác (cười tít, ngạc nhiên, mắt sao, ngủ) + chớp mắt
  src/plants.ts        chậu cây / hoa trước sạp: 7 loại (bụi, hoa, quất, cau, xương rồng, tulip, lưỡi hổ), mỗi ô một kiểu, gộp 1 draw call
  src/picking.ts       hộp va chạm, chọn vật tia–hộp trong 8 m, tô sáng
  src/stallData.ts     nhóm sản phẩm, thứ tự ‹ ›, cache chi tiết sạp theo version
  src/stallPopup.ts    popup menu / sản phẩm (DOM thuần)
  src/bannerLayout.ts  vị trí banner sau mái sạp, chọn 8 banner gần nhất (hàm thuần)
  src/banners.ts       tải/giải phóng texture banner theo khoảng cách
  src/uiLock.ts        khóa phím di chuyển khi có popup/modal
  src/avatars.ts       mọi nhân vật = ~17 InstancedMesh cố định (kể cả trang phục), hoa văn bằng shader
  src/customizer.ts    bảng chọn trang phục + lưu localStorage
  src/labels.ts        bảng tên / bong bóng chat dạng sprite, chỉ cho người gần
  src/sellerSeats.ts   người ngồi tĩnh ở sạp vắng, bảng "đang dạo"
  src/main.ts          kết nối, nội suy (Predict), điều khiển, camera, bảng đo, nút đăng nhập
  src/api.ts           gọi /api kèm token, tải catalog (dự phòng localStorage)
  src/auth.ts          đăng nhập/đăng xuất: Google (supabase-js) hoặc SSO (src/keycloakAuth.ts, keycloak-js, PKCE, token trong bộ nhớ)
  src/ui/              nén ảnh và upload (dùng cho trang người bán)
client/src/dashboard.ts  ngăn kéo quản trị / quản lý sạp trong chợ (nạp động src/dashboard/drawer.ts, dùng src/admin/panel.ts + src/seller/panel.ts)
client/admin/ + src/admin/  trang /admin (Preact + htm; tab trong panel.ts, CSS gói trong .dash ở panel.css): tab Sạp, Đơn hàng, Doanh thu, Người dùng, Duyệt banner, Sân khấu (slide, nhạc, thư viện nhạc), Cài đặt (cổng chào, AOI)
client/seller/ + src/seller/  trang /seller (Preact + htm); src/seller/presence.ts gửi ping "đang mở trang"
bots/loadtest.ts       N bot + đo RTT / độ đều patch / băng thông
docs/                  report stack & lưu ý
```

## Các quyết định kỹ thuật chính

- **Số draw call không tăng theo số người.** Nhân vật dùng InstancedMesh, tay chân xoay bằng ma trận, không có skeleton. 100 hay 250 người vẫn là ~17 draw call, kể cả trang phục. Người ở xa hơn 32 m được cập nhật mỗi 3 khung hình và không vung tay chân. Người xa hơn 105 m bị ẩn.
- **Cảnh tĩnh khoảng 30 draw call.** Mỗi loại vật thể (cột, quầy, mái, sọc mái, cây, đèn…) là một InstancedMesh. Biển tên của mọi ô dùng chung một texture atlas trên một mesh. Cổng chào thêm 4–7 draw call tùy chủ đề, sân khấu tối đa 8 (khi đang nhìn thấy). Không có bóng đổ realtime, nhân vật dùng bóng tròn giả.
- **Gói tin nhỏ.** Vị trí dùng int16 tính theo cm. Hướng mặt và trạng thái đi/đứng do client tự suy ra, không gửi qua mạng. Patch gửi ở **10 Hz**.
- **AOI (interest management) bằng `StateView`.** `players` được đánh dấu `.view()`. Mỗi client chỉ nhận tối đa **30 người gần nhất** trong bán kính 26 m. Người đã thấy được giữ đến 31 m để không nhấp nháy ở ranh giới. Server tính lại 4 lần mỗi giây. Ai vừa vào tầm nhìn sẽ "mọc lên" trong 0.25 giây thay vì hiện đột ngột. Số "người đang dạo" là trường `online`, không bị lọc. Giá trị mặc định nằm trong `shared/config.ts` (`AOI_*`). Admin có thể **tắt AOI** hoặc đổi số người/bán kính lúc đang chạy qua `/admin` (xem phần Deploy).
- **Người khác được nội suy** bằng `Predict.get(room, { mode: "lerp", delay: 150 })` của Colyseus 0.18.
- **Nhân vật của mình di chuyển ngay** khi bấm phím (client gửi vị trí). Server kiểm tra tốc độ tối đa và biên lối đi. Nếu sai, server gửi `correct` để client đặt lại vị trí. Đây là mức đủ dùng cho chợ, không phải game đối kháng.
- **Chat gần** được lọc theo khoảng cách ngay trên server.
- **Rate limit** dùng `maxMessagesPerSecond = 60` (tính năng có sẵn từ Colyseus 0.17).
- Prototype dùng **Three.js thuần** thay vì React Three Fiber để vòng lặp render và nội suy rõ ràng, dễ đo. Khi làm sản phẩm thật, phần UI (danh sách món, tin nhắn, sạp của tôi) nên dùng React. Phần cảnh 3D có thể giữ nguyên hoặc bọc trong R3F.

## Bước tiếp theo khi lên sản phẩm

1. ~~AOI~~ (đã làm). Khi chợ có nhiều dãy, có thể chia thêm room theo dãy.
2. `defineInput()` + `setFixedTimestep()` trên server để có đồng hồ đồng bộ với server và reconciliation đầy đủ (console hiện đang cảnh báo về việc này; với nội suy cục bộ thì có thể bỏ qua).
3. Thay hình khối đơn giản bằng model GLB làm trong Blender (nén Draco/Meshopt + KTX2 bằng `gltf-transform`) và đưa lên CDN.
4. Đăng nhập, lưu sạp, sản phẩm, tin nhắn vào PostgreSQL qua API riêng. Redis presence khi chạy nhiều process.
5. Joystick ảo cho mobile, bản 2D cho SEO và máy yếu.
6. Load test từ máy khác tới VPS thật, xem CPU và băng thông ở mức 150–200 bot.
