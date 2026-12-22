# Cộng tác viên quản lý hộ sạp — thiết kế ngắn

## Vì sao

Có một cộng tác viên đang được nhờ quản lý nhiều sạp của người khác. Hiện chỉ chủ sạp vào được trang người bán
(`/seller/`); cộng tác viên chỉ sửa được tên / màu / ô của sạp trong admin. Cần cách nhanh để người đó làm hộ.

## Cách đã cân nhắc

- **A. Người phụ quản lý cho từng sạp** (danh sách email mỗi sạp): đúng nhất, nhưng phải thêm bảng + chọn sạp ở mọi nơi.
- **B. Một người làm chủ nhiều sạp:** chủ cũ mất sạp; đổi người bán còn xóa tài khoản nhận tiền / webhook / banner.
- **C. Admin và cộng tác viên vào trang người bán của bất kỳ sạp nào.** ← **đã chọn**: nhanh nhất, người được nhờ đã là
  cộng tác viên. Chấp nhận: mọi cộng tác viên đều quản lý được mọi sạp.

## Thiết kế (C)

- **Ai:** người có quyền vào `/api/admin` (admin + cộng tác viên — `requireStaff`).
- **Vào:** tab Sạp trong admin, mỗi sạp có nút "Quản lý sạp" → mở `/seller/?stall=<id>`. Trang người bán hiện dải
  "Bạn đang quản lý hộ sạp <mã> · <tên>" và link về Admin.
- **Server:** trang người bán gửi số sạp kèm mọi request `/api/seller/*` và `/api/uploads/*` (header). Một middleware
  đặt trước `requireStall`: có header + người gọi là staff + sạp tồn tại (chưa xóa) → request được xử lý như của sạp
  đó (thay `stallId` cho riêng request này). Không phải staff mà gửi header → 403. Không có header → như cũ.
  Route hiện có không đổi.
- **Làm được:** mọi thứ trang người bán làm được, **kể cả tài khoản nhận tiền và webhook** (theo yêu cầu).
- **Không làm:** ngồi vào sạp trong chợ 3D; ping "người bán đang online" bị bỏ qua khi quản lý hộ (khách không tưởng
  chủ sạp đang có mặt).
- **Nhật ký:** dùng bảng `admin_audit` sẵn có (không migration): mọi thao tác ghi thành công khi quản lý hộ ghi một dòng,
  action dạng `seller.<…>`, target là mã sạp. URL webhook không ghi vào nhật ký (chứa token). Xem ở tab Nhật ký như cũ.
- **Không đổi DB, không migration.** Không làm: quyền theo từng sạp, chủ sạp tự thêm người phụ, một người nhiều sạp.

## Để người làm quyết

Tên header, cách client gắn header (một chỗ chung nếu có), vị trí nút trong tab Sạp, chữ trên dải báo.

## Đưa lên production

Như lần 2026-12-22: gói phần thay đổi bằng git bundle (dán qua clipboard Guacamole), build image `cho3d-app` trên máy
dev, server tải qua HTTP từ máy dev rồi `docker load` + `docker compose up -d app`.
