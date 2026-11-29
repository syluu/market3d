import { html } from "../admin/html.ts";
import { COUNTER_MAX, type SellerView } from "../../../shared/seller.ts";

export function StallTab(p: { data: SellerView }) {
  const { stall, products } = p.data;
  const onCounter = products.filter((x) => x.onCounter).length;
  return html`
    <div class="card wide">
      <h3>${stall.name}</h3>
      <p>Ô <b>${stall.code}</b> · ${products.length} sản phẩm · ${onCounter}/${COUNTER_MAX} món bày (quầy trước + kệ sau) · ${stall.menuPaths.length} ảnh menu</p>
      <p class="muted"><small>
        Tên sạp, ô và màu mái do admin đặt. Tên hiển thị và trang phục của bạn đổi ngay trong chợ
        (bấm vào tên trên thanh trên cùng, nút Trang phục).
      </small></p>
      <div class="row"><a class="btn primary" href="/">Vào chợ</a></div>
    </div>`;
}
