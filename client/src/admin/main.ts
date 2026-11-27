import { render } from "preact";
import { html } from "./html.ts";
import { App } from "./app.ts";
import { getConfig } from "../api.ts";
import { initAuth } from "../auth.ts";
import "./admin.css";

const cfg = await getConfig();
try { await initAuth(cfg); } catch (e) { console.warn("[admin] Khởi tạo đăng nhập lỗi:", e); }
render(html`<${App} />`, document.getElementById("root")!);
