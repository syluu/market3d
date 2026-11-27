/**
 * Payload VietQR (chuẩn EMVCo, quy định của NAPAS) để chuyển khoản qua app ngân hàng.
 * Chỉ dùng ký tự ASCII; nội dung là mã đơn (chữ và số).
 */

function tlv(id: string, value: string): string {
  if (value.length > 99) throw new Error(`VietQR: trường ${id} quá dài`);
  return id + String(value.length).padStart(2, "0") + value;
}

/** CRC-16/CCITT-FALSE: khởi tạo 0xFFFF, đa thức 0x1021. Trả về 4 ký tự HEX in hoa. */
export function crc16(s: string): string {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export interface VietQrInput {
  /** Mã BIN ngân hàng (6 số) */
  bin: string;
  account: string;
  /** VND; bỏ trống = QR tĩnh (người chuyển tự nhập số tiền) */
  amount?: number;
  /** Nội dung chuyển khoản */
  content?: string;
}

export function vietQrPayload(i: VietQrInput): string {
  const merchant = tlv("00", "A000000727") + tlv("01", tlv("00", i.bin) + tlv("01", i.account)) + tlv("02", "QRIBFTTA");
  let s = tlv("00", "01") + tlv("01", i.amount ? "12" : "11") + tlv("38", merchant) + tlv("53", "704");
  if (i.amount) s += tlv("54", String(i.amount));
  s += tlv("58", "VN");
  if (i.content) s += tlv("62", tlv("08", i.content));
  s += "6304";
  return s + crc16(s);
}
