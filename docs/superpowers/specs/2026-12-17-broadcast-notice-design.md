# Phát thông báo tức thì cho cả chợ — thiết kế ngắn

## Mục đích
Admin / cộng tác viên bấm "Gửi" một thông báo ngắn (vd. "🔨 Đấu giá bắt đầu!", "Quầy X đang siêu giảm giá") và **mọi người đang
mở chợ 3D hoặc trang /auction/** thấy popup kèm tiếng chuông ngay (< 1 giây). Khác box 📢 (hiện lâu, xoay vòng): đây là tin báo "ngay lúc này".

## Mục tiêu / Không làm
- Mục tiêu: gửi tay, tức thì, có tiếng, bấm vào mở link (không bắt buộc), ghi nhật ký ai gửi.
- Không làm: người đang tắt web (Web Push), hẹn giờ, lưu để người vào sau xem lại (việc đó đã có box 📢), tự báo khi phiên đấu giá bắt đầu (làm sau nếu cần).
- Thất bại dù chạy được: spam được (bấm đúp gửi 2 lần), chèn được HTML / link `javascript:`.

## Các cách đã cân nhắc
- **A. Bấm Gửi → server đẩy qua room `broadcast` + SSE /auction** — **đã chọn**: nhanh, dựng trên hạ tầng sẵn có.
- B. A + hẹn giờ — cần lưu DB + bộ hẹn giờ; để sau.
- C. Lưu vào cài đặt như box 📢 — loại: không đảm bảo "mỗi người một lần", không hợp báo có tiếng.

## Cách làm (A)
- **API**: `POST /api/admin/broadcast` trong router admin sẵn có (`requireStaff` → admin và cộng tác viên; `auditMiddleware` ghi nhật ký).
  Body `{ title ≤ 60, body ≤ 200, url? }`; `url` chỉ nhận `http(s)://` hoặc đường dẫn nội bộ bắt đầu bằng `/`.
  Giới hạn: tối đa 1 lần / 10 giây cho cả server (chống bấm đúp, chống spam) → 429 kèm thông điệp tiếng Việt.
  Trả về số người đang online (để admin thấy đã tới bao nhiêu người).
- **Server**: thêm trong `world.ts` cặp `shout(msg)` / `onShout(fn)` (giống `onAuctionChanged`). Tin có `id`, `title`, `body`, `url`, `at`.
  `MarketRoom` đăng ký → `this.broadcast("shout", msg)`. `AuctionStream` gộp thêm nguồn này, gửi dạng `{ shout: msg }`.
- **Chợ 3D**: nhận tin `shout` → popup qua `orderToast.ts` với kiểu mới `shout` (màu riêng, nổi bật), tiêu đề "📣 …", giữ tới khi người dùng tắt / bấm;
  bấm → mở link (link ngoài thì tab mới). Phát tiếng chuông mới trong `sfx.ts` (`playShout`).
- **Trang /auction/**: `streamClient` chuyển tiếp `shout`; trang hiện popup tương tự + tiếng.
- **Trang quản trị**: trong tab "Thông báo", thêm thẻ "📣 Phát thông báo ngay" ở trên cùng: ô tiêu đề, nội dung, link, nút Gửi →
  hộp xác nhận "Gửi tới mọi người đang online?" → báo "Đã gửi tới N người lúc HH:MM".
- Nội dung luôn hiển thị dạng text (không HTML). Người nhận thấy là "Ban quản lý chợ", không lộ email người gửi.

## Ràng buộc / lưu ý
- Trình duyệt chỉ phát tiếng sau khi người dùng đã chạm / bấm trang một lần; tab mở mà chưa bấm gì thì chỉ thấy popup.
- Server chạy một tiến trình nên event emitter trong bộ nhớ là đủ; nếu sau này chạy nhiều tiến trình thì cần kênh chung (vd. Postgres LISTEN/NOTIFY) — ngoài phạm vi.

## Để người làm tự quyết
Màu / kiểu dáng popup và âm thanh cụ thể; cách viết test (server: route + giới hạn tần suất + room broadcast; client: hiển thị toast, kiểm URL).
