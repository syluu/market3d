import { useEffect, useRef, useState } from "preact/hooks";
import { errMsg, html } from "./html.ts";
import { fetchSettings, saveSettings, type SettingVersions } from "./settingsApi.ts";
import { useDirty } from "./dirty.ts";
import { GAME_LIST, type GameToggles } from "../../../shared/settings.ts";

/**
 * Tab "Trò chơi": bật / tắt từng gian trò chơi trong chợ (market_settings, khóa games).
 * Tắt: gian vẫn đứng ở chỗ cũ (lối đi không đổi) nhưng nút vào chơi thành "tạm đóng"; ai đang chơi thì được đưa ra.
 * Server cũng từ chối vào chơi ném vòng khi tắt. Người trong chợ thấy sau khoảng 1 giây.
 */
export function GamesTab() {
  const [saved, setSaved] = useState<GameToggles | null>(null);
  const [form, setForm] = useState<GameToggles | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const ver = useRef<SettingVersions>({});
  useEffect(() => {
    fetchSettings().then(
      (r) => { ver.current = r.versions; setSaved(r.settings.games); setForm(r.settings.games); },
      (e) => setMsg({ text: errMsg(e), ok: false }),
    );
  }, []);
  const dirty = !!form && !!saved && GAME_LIST.some((g) => form[g.id] !== saved[g.id]);
  useDirty("games", dirty);
  if (!form) return html`<div class="card"><h3>Trò chơi</h3><p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p></div>`;

  const save = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await saveSettings({ games: form }, ver.current);
      ver.current = r.versions;
      setSaved(r.settings.games);
      setForm(r.settings.games);
      setMsg({ text: "Đã lưu lúc " + new Date().toLocaleTimeString("vi-VN") + " — người trong chợ thấy sau khoảng 1 giây", ok: true });
    } catch (err) { setMsg({ text: errMsg(err), ok: false }); }
    setBusy(false);
  };
  const on = GAME_LIST.filter((g) => form[g.id]).length;

  return html`
    <form class="card" onSubmit=${save}>
      <h3>Trò chơi trong chợ</h3>
      <p class="muted"><small>Đang bật ${on}/${GAME_LIST.length} trò. Tắt một trò thì gian vẫn đứng ở chỗ cũ nhưng nút vào chơi
        thành "tạm đóng": khách không vào chơi được, ai đang chơi thì được đưa ra. Bảng điểm và kỷ lục vẫn giữ nguyên.</small></p>
      ${GAME_LIST.map((g) => html`
        <label class="check">
          <input type="checkbox" checked=${form[g.id]}
            onChange=${(e: Event) => { const v = (e.currentTarget as HTMLInputElement).checked; setForm((f) => f && { ...f, [g.id]: v }); setMsg(null); }} />
          <span><b>${g.name}</b>${form[g.id] ? "" : html` <span class="err">· tạm đóng</span>`}<br /><small class="muted">${g.where}</small></span>
        </label>`)}
      <div class="row"><button class="primary" disabled=${busy || !dirty}>Lưu</button></div>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </form>`;
}
