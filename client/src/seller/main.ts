import { render } from "preact";
import { html } from "../admin/html.ts";
import { App } from "./app.ts";
import { getConfig } from "../api.ts";
import { initAuth } from "../auth.ts";
import { configureUploads } from "../ui/upload.ts";
import "../admin/admin.css";
import "./seller.css";

const cfg = await getConfig();
try { await initAuth(cfg); } catch (e) { console.warn("[seller] Khởi tạo đăng nhập lỗi:", e); }
configureUploads(cfg.supabaseAnonKey);
render(html`<${App} imageBase=${cfg.imageBaseUrl} />`, document.getElementById("root")!);
