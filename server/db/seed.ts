import { connect, migrate } from "./index.ts";
import { AWNING_COLORS } from "../../shared/config.ts";

const NAMES = [
  "SẠP CỦA TRAVIS TRƯỜNG", "SẠP CỦA ANH NGÔ TUẤN", "IPHONE & ĐIỆN THOẠI", "DNIC STORE",
  "LAPTOP CŨ GIÁ TỐT", "PHỤ KIỆN MINH ANH", "TAI NGHE & LOA", "SẠP THANH NGỌC",
  "MÁY ẢNH CŨ", "ĐỒNG HỒ THÔNG MINH", "BÀN PHÍM CƠ", "SẠC & CÁP", "MACBOOK ZIN",
  "SẠP CHỊ HƯƠNG", "GAMING GEAR", "ỐP LƯNG XINH", "MÁY TÍNH BẢNG", "LINH KIỆN PC",
  "SẠP BẢO NAM", "MÀN HÌNH CŨ", "ĐIỆN THOẠI CỔ", "SẠP CÔ BA", "LOA BLUETOOTH", "CHUỘT & PAD",
];

const url = process.env.DATABASE_URL;
if (!url) { console.error("Cần DATABASE_URL"); process.exit(1); }
const sql = connect(url, { max: 1 });
await migrate(sql);
const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from stalls where deleted_at is null`;
if (n > 0) {
  console.log(`Đã có ${n} sạp, không tạo thêm.`);
} else {
  const rows = NAMES.map((name, slot) => ({ slot, name, awning_color: (slot * 7 + 3) % AWNING_COLORS.length }));
  await sql`insert into stalls ${sql(rows, "slot", "name", "awning_color")}`;
  console.log(`Đã tạo ${rows.length} sạp mẫu.`);
}
await sql.end();
