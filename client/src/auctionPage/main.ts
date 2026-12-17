import { render } from "preact";
import { html } from "../admin/html.ts";
import { App } from "./app.ts";
import { connectAuctionStream } from "./streamClient.ts";
import { getConfig, getMe } from "../api.ts";
import { configureUploads } from "../ui/upload.ts";
import { initAuth, onAuthChange, signIn } from "../auth.ts";
import { configureAuctionUi } from "../auction/lotModal.ts";
import { applyAuctionMessage, emitAuctionEvent, loadAuction, loadWon, onAuctionEvent } from "../auction/store.ts";
import { openWinModal } from "../auction/payment.ts";
import { showShout } from "../shout.ts";
import "./page.css";

async function start() {
  const cfg = await getConfig();
  configureUploads(cfg.supabaseAnonKey);
  try { await initAuth(cfg); } catch (e) { console.warn("[auction] Khởi tạo đăng nhập lỗi:", e); }
  const me = await getMe();
  const meId = me?.id ?? null;
  // Đổi tài khoản (kể cả ở tab khác) → tải lại. SIGNED_IN còn phát khi làm mới phiên / quay lại tab: chỉ tải lại nếu người đổi.
  onAuthChange(async (ev) => {
    if (ev === "SIGNED_OUT") { if (meId !== null) location.reload(); return; }
    const m = await getMe().catch(() => null);
    if ((m?.id ?? null) !== meId) location.reload();
  });
  configureAuctionUi({ imageBase: cfg.imageBaseUrl, meId: () => meId, signIn: () => { void signIn(); } });

  // Mình thắng món vừa chốt → tải lại danh sách món thắng + popup chúc mừng (như trong chợ).
  onAuctionEvent((e, s) => {
    if (e.type !== "end" && e.type !== "cancel") return;
    const l = s.lastResult;
    if (l && l.id === e.lotId && l.result === "sold" && meId && l.winner?.id === meId) { void loadWon(true); openWinModal(l); }
  });

  await Promise.all([loadAuction(), loadWon(!!me)]);
  connectAuctionStream({ onMessage: applyAuctionMessage, onResync: () => { void loadAuction(); }, fetchState: loadAuction, onEvent: emitAuctionEvent, onShout: showShout }); // đang ở chế độ poll thì không nhận tin báo (chấp nhận)
  render(html`<${App} imageBase=${cfg.imageBaseUrl} meId=${meId} />`, document.getElementById("root")!);
}

try { await start(); } catch (e) {
  console.error("[auction] Khởi động lỗi:", e);
  const root = document.getElementById("root")!;
  const btn = document.createElement("button");
  btn.textContent = "Thử lại";
  btn.onclick = () => location.reload();
  const p = document.createElement("p");
  p.textContent = "Không tải được trang đấu giá. Kiểm tra kết nối rồi thử lại.";
  root.replaceChildren(p, btn);
}
