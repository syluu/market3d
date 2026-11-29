import { render } from "preact";
import { html } from "./html.ts";
import { App } from "./app.ts";
import { getConfig } from "../api.ts";
import { initAuth } from "../auth.ts";
import { configureUploads } from "../ui/upload.ts";
import "./admin.css";

const cfg = await getConfig();
try { await initAuth(cfg); } catch (e) { console.warn("[admin] Khởi tạo đăng nhập lỗi:", e); }
configureUploads(cfg.supabaseAnonKey); // ảnh slide sân khấu upload thẳng lên Storage
render(html`<${App} imageBase=${cfg.imageBaseUrl} />`, document.getElementById("root")!);
