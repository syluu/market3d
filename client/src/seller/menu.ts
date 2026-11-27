import { html } from "../admin/html.ts";
import { api } from "../api.ts";
import { MENU_IMAGES_MAX, type SellerView, type UploadTarget } from "../../../shared/seller.ts";
import { ImageManager } from "./images.ts";

const MENU: UploadTarget = { kind: "menu" };

export function MenuTab(p: { data: SellerView; imageBase: string; reload: () => Promise<void> }) {
  const put = async (body: object) => {
    await api("/api/seller/menu", { method: "PUT", body: JSON.stringify(body) });
    await p.reload();
  };
  return html`
    <div class="card wide">
      <h3>Ảnh menu</h3>
      <p class="muted"><small>Tối đa ${MENU_IMAGES_MAX} ảnh, theo thứ tự ở đây. Người mua bấm vào bảng menu ở sạp để xem.</small></p>
      <${ImageManager} paths=${p.data.stall.menuPaths} max=${MENU_IMAGES_MAX} target=${MENU}
        imageBase=${p.imageBase} uploadsEnabled=${p.data.uploads}
        onReorder=${(paths: string[]) => put({ paths })} onRemove=${(path: string) => put({ remove: [path] })} onUploaded=${() => { void p.reload(); }} />
    </div>`;
}
