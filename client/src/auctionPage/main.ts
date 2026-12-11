import { render } from "preact";
import { html } from "../admin/html.ts";
import { App } from "./app.ts";
import { connectAuctionStream } from "./streamClient.ts";
import { getConfig, getMe } from "../api.ts";
import { initAuth, signIn } from "../auth.ts";
import { configureAuctionUi } from "../auction/lotModal.ts";
import { applyAuctionMessage, loadAuction, loadWon, onAuctionEvent } from "../auction/store.ts";
import { openWinModal } from "../auction/payment.ts";
import "./page.css";

const cfg = await getConfig();
try { await initAuth(cfg); } catch (e) { console.warn("[auction] Khởi tạo đăng nhập lỗi:", e); }
const me = await getMe();
const meId = me?.id ?? null;
configureAuctionUi({ imageBase: cfg.imageBaseUrl, meId: () => meId, signIn: () => { void signIn(); } });

// Mình thắng món vừa chốt → tải lại danh sách món thắng + popup chúc mừng (như trong chợ).
onAuctionEvent((e, s) => {
  if (e.type !== "end" && e.type !== "cancel") return;
  const l = s.lastResult;
  if (l && l.id === e.lotId && l.result === "sold" && meId && l.winner?.id === meId) { void loadWon(true); openWinModal(l); }
});

await Promise.all([loadAuction(), loadWon(!!me)]);
connectAuctionStream({ onMessage: applyAuctionMessage, onResync: () => { void loadAuction(); }, fetchState: loadAuction });
render(html`<${App} imageBase=${cfg.imageBaseUrl} meId=${meId} />`, document.getElementById("root")!);
