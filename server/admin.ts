import express, { type Application, type NextFunction, type Request, type Response } from "express";
import { timingSafeEqual } from "node:crypto";
import { matchMaker } from "colyseus";
import { roomStats } from "./MarketRoom.ts";
import { AOI_LIMITS, aoiSettings, updateAoiSettings } from "./aoiSettings.ts";
import { ROOM_NAME } from "../shared/config.ts";

/**
 * Trang admin tối giản:
 *   GET  /admin       → trang HTML (nhập token, bật/tắt AOI, chỉnh số người/bán kính)
 *   GET  /admin/aoi   → cấu hình hiện tại + số liệu
 *   POST /admin/aoi   → đổi cấu hình, body JSON: { enabled?, max?, radius? }
 * API cần header `Authorization: Bearer <ADMIN_TOKEN>`. Không đặt ADMIN_TOKEN thì admin bị tắt hẳn.
 */
export function adminRoutes(app: Application) {
  const token = process.env.ADMIN_TOKEN ?? "";
  if (token.length < 12) {
    if (token) console.warn("[admin] ADMIN_TOKEN quá ngắn (cần ≥ 12 ký tự) — trang admin bị tắt");
    app.use("/admin", (_req, res) => { res.status(404).send("Admin chưa bật (đặt biến môi trường ADMIN_TOKEN)"); });
    return;
  }
  const expected = Buffer.from(token);

  const auth = (req: Request, res: Response, next: NextFunction) => {
    const got = Buffer.from((req.get("authorization") ?? "").replace(/^Bearer\s+/i, ""));
    if (got.length === expected.length && timingSafeEqual(got, expected)) return next();
    res.status(401).json({ error: "Sai token" });
  };

  const status = async () => {
    const rooms = await matchMaker.query({ name: ROOM_NAME });
    return {
      settings: { ...aoiSettings },
      limits: AOI_LIMITS,
      online: rooms.reduce((s, r) => s + r.clients, 0),
      visibleAvg: Math.round(roomStats.aoiVisibleAvg * 10) / 10,
    };
  };

  app.get("/admin", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.type("html").send(ADMIN_HTML);
  });
  app.get("/admin/aoi", auth, async (_req, res) => { res.json(await status()); });
  app.post("/admin/aoi", auth, express.json({ limit: "1kb" }), async (req, res) => {
    const r = updateAoiSettings(req.body);
    if (!r.ok) { res.status(400).json({ error: r.error }); return; }
    console.log(`[admin] AOI → ${JSON.stringify(r.settings)}`);
    res.json(await status());
  });
}

const ADMIN_HTML = /* html */ `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Admin chợ 3D</title>
<style>
  body{font:15px/1.5 system-ui,sans-serif;max-width:520px;margin:32px auto;padding:0 16px;background:#f6f5f2;color:#222}
  fieldset{border:1px solid #ccc;border-radius:8px;padding:12px 16px;margin:0 0 16px;background:#fff}
  label{display:block;margin:8px 0}
  input[type=number],input[type=password]{width:100%;box-sizing:border-box;padding:6px 8px;font:inherit}
  button{padding:8px 16px;font:inherit;cursor:pointer}
  small{color:#666} #msg{min-height:1.5em} .err{color:#b00020} .ok{color:#1b7d3a}
  #stats b{font-variant-numeric:tabular-nums}
</style></head><body>
<h1>Admin chợ 3D</h1>
<fieldset><legend>Token</legend>
  <input id="token" type="password" autocomplete="off" placeholder="ADMIN_TOKEN">
  <button id="load" style="margin-top:8px">Tải cấu hình</button>
</fieldset>
<fieldset id="form" disabled><legend>AOI (tầm nhìn)</legend>
  <label><input id="enabled" type="checkbox"> Bật AOI — mỗi người chỉ nhận dữ liệu người ở gần</label>
  <small>Tắt: ai cũng thấy cả chợ, nhưng băng thông tăng theo số người² (100 người ≈ 4× so với bật).</small>
  <label>Số người tối đa mỗi người thấy <input id="max" type="number" step="1"></label>
  <label>Bán kính tầm nhìn (m) <input id="radius" type="number" step="1"></label>
  <button id="save">Lưu</button>
  <p><small>Có hiệu lực sau ≤ 0.25 giây. Chỉ lưu trong RAM: server khởi động lại sẽ về giá trị biến môi trường AOI_*.</small></p>
</fieldset>
<p id="stats"></p>
<p id="msg"></p>
<script>
const $ = (id) => document.getElementById(id);
try { $("token").value = sessionStorage.getItem("adminToken") || ""; } catch {}
function msg(text, cls) { $("msg").textContent = text; $("msg").className = cls || ""; }
async function call(method, body) {
  const t = $("token").value.trim();
  try { sessionStorage.setItem("adminToken", t); } catch {}
  const res = await fetch("/admin/aoi", {
    method, headers: { "Authorization": "Bearer " + t, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
  return data;
}
function show(d) {
  $("form").disabled = false;
  $("enabled").checked = d.settings.enabled;
  $("max").value = d.settings.max; $("max").min = d.limits.max.min; $("max").max = d.limits.max.max;
  $("radius").value = d.settings.radius; $("radius").min = d.limits.radius.min; $("radius").max = d.limits.radius.max;
  $("stats").textContent = "";
  const add = (k, v) => { const b = document.createElement("b"); b.textContent = v; $("stats").append(k, b, "  "); };
  add("Đang online: ", d.online); add("· Mỗi người thấy TB: ", d.visibleAvg);
}
$("load").onclick = async () => {
  try { show(await call("GET")); msg("Đã tải", "ok"); } catch (e) { msg(e.message, "err"); }
};
$("save").onclick = async () => {
  try {
    show(await call("POST", { enabled: $("enabled").checked, max: Number($("max").value), radius: Number($("radius").value) }));
    msg("Đã lưu lúc " + new Date().toLocaleTimeString(), "ok");
  } catch (e) { msg(e.message, "err"); }
};
setInterval(() => { if (!$("form").disabled) call("GET").then(show).catch(() => {}); }, 5000);
if ($("token").value) $("load").click();
</script></body></html>`;
