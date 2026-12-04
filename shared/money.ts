/**
 * Định dạng tiền Việt Nam dùng chung cho cả chợ: "50.000 đ" (số theo vi-VN + dấu cách + "đ").
 * Mọi nơi hiển thị giá đều đi qua hàm này; các tên cũ (formatVnd ở seller/orders/notify, vnd ở đấu giá) chỉ trỏ về đây.
 */
export function formatVnd(n: number): string {
  return n.toLocaleString("vi-VN") + " đ";
}
