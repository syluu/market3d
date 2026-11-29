import { useEffect, useRef, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { api } from "../api.ts";
import { uploadStageImage } from "../ui/upload.ts";
import { musicLinkProblem, probeAudio } from "./musicLink.ts";
import { parseYouTubeId } from "../../../shared/musicLink.ts";
import { probeYouTube } from "../youtubeApi.ts";
import { thumbPath } from "../../../shared/seller.ts";
import {
  STAGE_SLIDES_MAX, STAGE_SLIDE_CAPTION_MAX, STAGE_SLIDE_SECONDS, STAGE_SLIDE_TITLE_MAX, STAGE_URL_MAX,
  type MarketSettings, type StageMusic, type StageSlide,
} from "../../../shared/settings.ts";

type Msg = { text: string; ok: boolean } | null;
const savedAt = (extra = "") => `Đã lưu lúc ${new Date().toLocaleTimeString("vi-VN")}${extra} — người trong chợ thấy sau khoảng 1 giây`;

/** Ảnh nhỏ để xem trước: ảnh đã upload dùng bản _s (400 px); link ngoài dùng nguyên link. */
const thumbOf = (image: string, imageBase: string) =>
  !image ? "" : /^https?:\/\//i.test(image) ? image : imageBase + thumbPath(image);

/**
 * Tab Sân khấu: slide trên màn hình lớn (ảnh + tiêu đề + chú thích, thứ tự, số giây mỗi slide) và nhạc
 * (dán link YouTube hoặc link MP3, bật/tắt, âm lượng). Lưu vào market_settings; người trong chợ thấy sau ~1 giây.
 */
export function StageTab({ imageBase }: { imageBase: string }) {
  const [settings, setSettings] = useState<MarketSettings | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    api<{ settings: MarketSettings }>("/api/admin/settings").then((r) => setSettings(r.settings), (e) => setErr(errMsg(e)));
  }, []);
  if (!settings) return html`<p class=${err ? "err" : "muted"}>${err || "Đang tải…"}</p>`;
  return html`
    <${SlidesCard} initial=${settings} imageBase=${imageBase} />
    <${MusicCard} initial=${settings.stageMusic} />`;
}

function SlidesCard({ initial, imageBase }: { initial: MarketSettings; imageBase: string }) {
  const [slides, setSlides] = useState<StageSlide[]>(initial.stageSlides);
  const [seconds, setSeconds] = useState(initial.stageSlideSeconds);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [upload, setUpload] = useState<{ pct: number } | null>(null);
  const [link, setLink] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const edit = (next: StageSlide[]) => { setSlides(next); setDirty(true); setMsg(null); };
  const patch = (i: number, p: Partial<StageSlide>) => edit(slides.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= slides.length) return;
    const next = [...slides];
    [next[i], next[j]] = [next[j], next[i]];
    edit(next);
  };
  const full = slides.length >= STAGE_SLIDES_MAX;

  const pick = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file || full) return;
    setUpload({ pct: 0 });
    setMsg(null);
    try {
      const path = await uploadStageImage(file, (f) => setUpload({ pct: Math.round(f * 100) }));
      edit([...slides, { image: path, title: "", caption: "" }]);
      setMsg({ text: "Đã tải ảnh lên — nhập tiêu đề rồi bấm Lưu slide", ok: true });
    } catch (er) { setMsg({ text: `Không tải được ảnh: ${errMsg(er)}`, ok: false }); }
    setUpload(null);
  };

  const addLink = () => {
    const url = link.trim();
    if (!/^https?:\/\//i.test(url)) { setMsg({ text: "Link ảnh phải bắt đầu bằng http:// hoặc https://", ok: false }); return; }
    edit([...slides, { image: url, title: "", caption: "" }]);
    setLink("");
  };

  const save = async () => {
    setBusy(true);
    try {
      const r = await api<{ settings: MarketSettings }>("/api/admin/settings", {
        method: "PUT", body: JSON.stringify({ stageSlides: slides, stageSlideSeconds: seconds }),
      });
      setSlides(r.settings.stageSlides);
      setSeconds(r.settings.stageSlideSeconds);
      setDirty(false);
      setMsg({ text: savedAt(), ok: true });
    } catch (er) { setMsg({ text: errMsg(er), ok: false }); }
    setBusy(false);
  };

  return html`
    <div class="card stage-card">
      <h3>Màn hình sân khấu</h3>
      <p class="muted"><small>Các slide chạy vòng, mọi người trong chợ thấy cùng một slide cùng lúc. Mỗi slide: ảnh (tải lên hoặc link)
        và/hoặc chữ. Tối đa ${STAGE_SLIDES_MAX} slide. Chưa có slide nào thì màn hình hiện tên chợ.</small></p>
      ${slides.length === 0 && html`<p class="muted">Chưa có slide.</p>`}
      <ol class="slides">
        ${slides.map((s, i) => html`<li key=${i + s.image}>
          <div class="slide-thumb">${s.image
            ? html`<img src=${thumbOf(s.image, imageBase)} alt="" loading="lazy" onError=${(e: Event) => { (e.currentTarget as HTMLImageElement).classList.add("broken"); }} />`
            : html`<span>Chữ</span>`}</div>
          <div class="slide-fields">
            <input placeholder="Tiêu đề (vd. tên sản phẩm)" value=${s.title} maxLength=${STAGE_SLIDE_TITLE_MAX}
              onInput=${(e: Event) => patch(i, { title: val(e) })} aria-label=${`Tiêu đề slide ${i + 1}`} />
            <input placeholder="Chú thích ngắn (vd. giá, giờ đấu giá)" value=${s.caption} maxLength=${STAGE_SLIDE_CAPTION_MAX}
              onInput=${(e: Event) => patch(i, { caption: val(e) })} aria-label=${`Chú thích slide ${i + 1}`} />
            ${s.image && /^https?:/i.test(s.image) && html`<small class="muted link">${s.image}</small>`}
          </div>
          <div class="slide-act">
            <button title="Lên" aria-label="Chuyển lên" disabled=${i === 0} onClick=${() => move(i, -1)}>↑</button>
            <button title="Xuống" aria-label="Chuyển xuống" disabled=${i === slides.length - 1} onClick=${() => move(i, 1)}>↓</button>
            <button class="danger" title="Xóa slide" aria-label="Xóa slide" onClick=${() => edit(slides.filter((_, j) => j !== i))}>✕</button>
          </div>
        </li>`)}
      </ol>
      <div class="row wrap">
        <button disabled=${full || !!upload} onClick=${() => fileRef.current?.click()}>
          ${upload ? `Đang tải ảnh… ${upload.pct}%` : "+ Slide ảnh (tải lên)"}</button>
        <input ref=${fileRef} type="file" accept="image/*" hidden onChange=${pick} />
        <button disabled=${full} onClick=${() => edit([...slides, { image: "", title: "Tiêu đề", caption: "" }])}>+ Slide chữ</button>
      </div>
      <div class="row">
        <input placeholder="hoặc dán link ảnh https://…" value=${link} maxLength=${STAGE_URL_MAX} onInput=${(e: Event) => setLink(val(e))} />
        <button disabled=${full || !link.trim()} onClick=${addLink}>Thêm</button>
      </div>
      <p class="muted"><small>Link ảnh ngoài phải cho phép CORS (vd. ảnh trên Supabase, Cloudinary, Imgur); không thì màn hình chỉ hiện chữ.</small></p>
      <label>Mỗi slide hiện (giây)
        <input type="number" min=${STAGE_SLIDE_SECONDS.min} max=${STAGE_SLIDE_SECONDS.max} step="1" value=${seconds}
          onInput=${(e: Event) => { setSeconds(Number(val(e))); setDirty(true); }} />
      </label>
      <div class="row"><button class="primary" disabled=${busy || !!upload} onClick=${save}>Lưu slide</button>
        ${dirty && html`<span class="muted"><small>Có thay đổi chưa lưu</small></span>`}</div>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </div>`;
}

/**
 * Xem trước link YouTube: trình phát nhúng chính thức (chỉ cue, không tự phát). Cũng là phép thử khi bấm Bật nhạc:
 * trình phát báo lỗi (tắt nhúng, không tồn tại, riêng tư…) thì không cho bật.
 */
function YouTubePreview({ id, onProbe }: { id: string; onProbe(id: string, result: Promise<string | null>): void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const p = probeYouTube(ref.current!, id);
    onProbe(id, p.result);
    return () => p.destroy();
  }, [id]);
  return html`<div class="yt-preview" ref=${ref}></div>`;
}

function MusicCard({ initial }: { initial: StageMusic }) {
  const [music, setMusic] = useState<StageMusic>(initial);
  const [url, setUrl] = useState(initial.url ?? "");
  const [volume, setVolume] = useState(initial.volume);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  /** Kết quả thử của trình phát xem trước (theo mã video), và lỗi của nó để hiện ngay dưới khung. */
  const probe = useRef<{ id: string; result: Promise<string | null> } | null>(null);
  const [ytProblem, setYtProblem] = useState<{ id: string; text: string | null } | null>(null);
  const linkProblem = url.trim() ? musicLinkProblem(url) : null;
  const ytId = url.trim() && !linkProblem ? parseYouTubeId(url) : null;

  const onProbe = (id: string, result: Promise<string | null>) => {
    probe.current = { id, result };
    setYtProblem(null);
    void result.then((text) => { if (probe.current?.id === id && text !== "Đã hủy") setYtProblem({ id, text }); });
  };

  const put = async (playing: boolean) => {
    setBusy(true);
    // Bật nhạc / đổi link: thử link ngay trong trình duyệt admin. YouTube: dùng kết quả của trình phát xem trước
    // (tắt nhúng / không tồn tại → chặn); link file: thử tải metadata bằng <audio>. Link trang Zing MP3… chặn từ đây.
    if (playing && url.trim() && url.trim() !== (music.playing ? music.url : null)) {
      setMsg({ text: "Đang thử link nhạc…", ok: true });
      let problem = musicLinkProblem(url);
      if (!problem && ytId) problem = probe.current?.id === ytId ? await probe.current.result : "Trình phát xem trước chưa sẵn sàng, thử lại sau giây lát.";
      else if (!problem) problem = await probeAudio(url.trim());
      if (problem) { setMsg({ text: problem, ok: false }); setBusy(false); return; }
    }
    try {
      const body = { stageMusic: { url: url.trim() || null, playing, volume } };
      const r = await api<{ settings: MarketSettings }>("/api/admin/settings", { method: "PUT", body: JSON.stringify(body) });
      setMusic(r.settings.stageMusic);
      setUrl(r.settings.stageMusic.url ?? "");
      setMsg({ text: savedAt(playing ? " · nhạc đang bật" : " · nhạc đã tắt"), ok: true });
    } catch (er) { setMsg({ text: errMsg(er), ok: false }); }
    setBusy(false);
  };

  const since = music.playing && music.startedAt ? new Date(music.startedAt).toLocaleTimeString("vi-VN") : "";
  return html`
    <div class="card">
      <h3>Nhạc sân khấu</h3>
      <p>${music.playing ? html`<b class="ok">● Đang phát</b> <span class="muted">từ ${since}</span>` : html`<span class="muted">○ Đang tắt</span>`}</p>
      <label>Link YouTube hoặc link trực tiếp tới file .mp3. Link trang Zing MP3, NhacCuaTui, Spotify… không phát được
        <input type="url" placeholder="https://www.youtube.com/watch?v=… hoặc https://…/bai-hat.mp3" value=${url} maxLength=${STAGE_URL_MAX}
          onInput=${(e: Event) => setUrl(val(e))} />
      </label>
      ${linkProblem && html`<p class="err"><small>${linkProblem}</small></p>`}
      ${ytId && html`<${YouTubePreview} key=${ytId} id=${ytId} onProbe=${onProbe} />`}
      ${ytId && ytProblem?.id === ytId && ytProblem.text && html`<p class="err"><small>${ytProblem.text}</small></p>`}
      ${url.trim() && !linkProblem && !ytId && html`<audio class="preview" controls preload="none" src=${url.trim()}></audio>`}
      <label>Âm lượng: ${Math.round(volume * 100)}%
        <input type="range" min="0" max="1" step="0.05" value=${volume} onInput=${(e: Event) => setVolume(Number(val(e)))} />
      </label>
      <div class="row wrap">
        <button class="primary" disabled=${busy || !url.trim()} onClick=${() => put(true)}>${music.playing ? "Lưu / phát bài này" : "Bật nhạc"}</button>
        <button disabled=${busy || !music.playing} onClick=${() => put(false)}>Tắt nhạc</button>
      </div>
      <p class="muted"><small>Bật nhạc: mọi người phát cùng một vị trí trong bài (lặp lại), to nhất ở gần sân khấu, xa hơn 60 m thì không nghe.
        Đèn, laze, loa nhún theo nhịp khi nhạc bật. Đổi link khi đang phát thì phát lại từ đầu; chỉ đổi âm lượng thì không.
        Trình duyệt chặn tự phát nhạc cho tới khi người chơi bấm vào trang; ai muốn có thể tắt tiếng bằng nút 🔊 trong chợ.</small></p>
      <p class="muted"><small>Link YouTube: người ở gần sân khấu thấy một khung video nhỏ "🎵 Nhạc sân khấu" ở góc màn hình (điều khoản
        của YouTube bắt buộc trình phát phải hiện rõ, nên không phát ẩn được); video có thể có quảng cáo của YouTube. Nhiều video ca nhạc
        của hãng đĩa tắt phát nhúng — khung xem trước ở trên báo lỗi thì chọn video khác. Hiệu ứng đèn dùng nhịp giả lập 124 BPM.</small></p>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </div>`;
}
