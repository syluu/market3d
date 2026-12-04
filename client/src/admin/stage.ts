import { useEffect, useRef, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { fetchSettings, saveSettings, type SettingVersions } from "./settingsApi.ts";
import { useDirty } from "./dirty.ts";
import { uploadStageAudio, uploadStageImage } from "../ui/upload.ts";
import { musicLinkProblem, probeAudio } from "./musicLink.ts";
import { parseYouTubeId } from "../../../shared/musicLink.ts";
import { probeYouTube } from "../youtubeApi.ts";
import { thumbPath } from "../../../shared/seller.ts";
import {
  formatBytes, isStageAudioPath, STAGE_AUDIO_ACCEPT, STAGE_AUDIO_MAX_BYTES, STAGE_TRACK_TITLE_MAX, STAGE_TRACKS_MAX, type StageTrack,
} from "../../../shared/stageAudio.ts";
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
 * (dán link YouTube hoặc link MP3, hoặc phát bài trong thư viện nhạc đã tải lên; bật/tắt, âm lượng).
 * Lưu vào market_settings; người trong chợ thấy sau ~1 giây.
 */
export function StageTab({ imageBase }: { imageBase: string }) {
  const [loaded, setLoaded] = useState<{ settings: MarketSettings; versions: SettingVersions } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    fetchSettings().then(setLoaded, (e) => setErr(errMsg(e)));
  }, []);
  if (!loaded) return html`<p class=${err ? "err" : "muted"}>${err || "Đang tải…"}</p>`;
  const settings = loaded.settings;
  return html`
    <${LightsCard} initial=${settings} versions=${loaded.versions} />
    <${SlidesCard} initial=${settings} versions=${loaded.versions} imageBase=${imageBase} />
    <${MusicSection} initial=${settings} versions=${loaded.versions} />`;
}

/**
 * Bật / tắt đèn sân khấu (chùm đèn quét, vệt sáng trên sàn, laze): lưu ngay khi bấm.
 * Gửi kèm phiên bản đã tải: người khác vừa bật / tắt → 409 "hãy tải lại" (không bật ngược ý người kia).
 */
function LightsCard({ initial, versions }: { initial: MarketSettings; versions: SettingVersions }) {
  const [on, setOn] = useState(initial.stageLights);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const ver = useRef<SettingVersions>(versions);
  const toggle = async (e: Event) => {
    const next = (e.currentTarget as HTMLInputElement).checked;
    setBusy(true);
    try {
      const r = await saveSettings({ stageLights: next }, ver.current);
      ver.current = r.versions;
      setOn(r.settings.stageLights);
      setMsg({ text: savedAt(r.settings.stageLights ? " · đèn sân khấu bật" : " · đèn sân khấu tắt"), ok: true });
    } catch (er) { setMsg({ text: errMsg(er), ok: false }); }
    setBusy(false);
  };
  return html`
    <div class="card">
      <h3>Đèn sân khấu</h3>
      <label class="row">
        <input type="checkbox" checked=${on} disabled=${busy} onChange=${toggle} />
        <span>Bật đèn: chùm đèn quét, vệt sáng trên sàn và laze (nhún theo nhạc khi có nhạc)</span>
      </label>
      <p class="muted"><small>Tắt đèn: sân khấu chỉ còn dải LED và màn hình (slide / video vẫn chạy). Hợp khi chiếu video, phát biểu,
        hoặc máy người xem yếu.</small></p>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </div>`;
}

/** Nhạc hiện tại (lưu ở server) + thư viện: hai thẻ dùng chung để thư viện biết bài nào đang phát và ngược lại. */
interface MusicState {
  music: StageMusic;
  tracks: StageTrack[];
  volume: number;
  setVolume(v: number): void;
  /** Hiện video YouTube trên màn hình LED (cài đặt stageVideo). */
  video: boolean;
  /**
   * Gửi PUT /api/admin/settings kèm phiên bản đã tải của các khóa trong patch (người khác vừa đổi nhạc / thư viện
   * → 409 "hãy tải lại"); cập nhật nhạc + thư viện theo kết quả. Lỗi thì throw.
   */
  save(patch: { stageMusic?: StageMusic | Omit<StageMusic, "startedAt">; stageTracks?: StageTrack[]; stageVideo?: boolean }): Promise<MarketSettings>;
}

function MusicSection({ initial, versions }: { initial: MarketSettings; versions: SettingVersions }) {
  const [music, setMusic] = useState<StageMusic>(initial.stageMusic);
  const [tracks, setTracks] = useState<StageTrack[]>(initial.stageTracks);
  const [volume, setVolume] = useState(initial.stageMusic.volume);
  const [video, setVideo] = useState(initial.stageVideo);
  /** Phiên bản nhạc / thư viện / video đang hiện (cập nhật sau mỗi lần lưu, và sau khi chính mình tải bài lên). */
  const ver = useRef<SettingVersions>(versions);
  const save: MusicState["save"] = async (patch) => {
    // Kiểu patch cho phép nhạc chưa có startedAt: server tự đặt thời điểm bắt đầu (resolveStageMusic).
    const r = await saveSettings(patch as Partial<MarketSettings>, ver.current);
    ver.current = r.versions;
    setMusic(r.settings.stageMusic);
    setTracks(r.settings.stageTracks);
    setVideo(r.settings.stageVideo);
    return r.settings;
  };
  /** Chính mình vừa tải bài lên: thư viện mới + phiên bản mới của nó (không thì lần sửa kế tiếp bị 409 nhầm). */
  const uploaded = (r: { tracks: StageTrack[]; versions?: SettingVersions }) => {
    setTracks(r.tracks);
    if (r.versions?.stageTracks) ver.current = { ...ver.current, stageTracks: r.versions.stageTracks };
  };
  const st: MusicState = { music, tracks, volume, setVolume, video, save };
  return html`
    <${MusicCard} st=${st} />
    <${LibraryCard} st=${st} onUploaded=${uploaded} />`;
}

function SlidesCard({ initial, versions, imageBase }: { initial: MarketSettings; versions: SettingVersions; imageBase: string }) {
  const [slides, setSlides] = useState<StageSlide[]>(initial.stageSlides);
  const [seconds, setSeconds] = useState(initial.stageSlideSeconds);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [upload, setUpload] = useState<{ pct: number } | null>(null);
  const [link, setLink] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  /** Phiên bản slide lúc tải: người khác lưu slide trong lúc đang sửa → server trả 409 "hãy tải lại". */
  const ver = useRef<SettingVersions>(versions);
  useDirty("stageSlides", dirty || upload !== null);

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
      const r = await saveSettings({ stageSlides: slides, stageSlideSeconds: seconds }, ver.current);
      ver.current = r.versions;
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

const fmtDuration = (sec?: number) => (sec === undefined ? "" : `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`);

function MusicCard({ st }: { st: MusicState }) {
  const { music, tracks, volume } = st;
  const playingTrack = isStageAudioPath(music.url) ? tracks.find((t) => t.path === music.url) ?? null : null;
  // Ô link chỉ cho link YouTube / link file; đang chọn bài trong thư viện thì để trống.
  const [url, setUrl] = useState(isStageAudioPath(music.url) ? "" : music.url ?? "");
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

  /** playing=true: phát link trong ô; false: tắt nhạc (giữ bài đang chọn). */
  const put = async (playing: boolean) => {
    setBusy(true);
    const target = playing ? url.trim() || null : music.url;
    // Bật nhạc / đổi link: thử link ngay trong trình duyệt admin. YouTube: dùng kết quả của trình phát xem trước
    // (tắt nhúng / không tồn tại → chặn); link file: thử tải metadata bằng <audio>. Link trang Zing MP3… chặn từ đây.
    if (playing && target && target !== (music.playing ? music.url : null)) {
      setMsg({ text: "Đang thử link nhạc…", ok: true });
      let problem = musicLinkProblem(target);
      if (!problem && ytId) problem = probe.current?.id === ytId ? await probe.current.result : "Trình phát xem trước chưa sẵn sàng, thử lại sau giây lát.";
      else if (!problem) problem = await probeAudio(target);
      if (problem) { setMsg({ text: problem, ok: false }); setBusy(false); return; }
    }
    try {
      const s = await st.save({ stageMusic: { url: target, playing, volume } });
      if (!isStageAudioPath(s.stageMusic.url)) setUrl(s.stageMusic.url ?? "");
      setMsg({ text: savedAt(playing ? " · nhạc đang bật" : " · nhạc đã tắt"), ok: true });
    } catch (er) { setMsg({ text: errMsg(er), ok: false }); }
    setBusy(false);
  };

  /** Chỉ lưu âm lượng (giữ bài và thời điểm bắt đầu). */
  const saveVolume = async () => {
    setBusy(true);
    try {
      await st.save({ stageMusic: { url: music.url, playing: music.playing, volume } });
      setMsg({ text: savedAt(" · âm lượng"), ok: true });
    } catch (er) { setMsg({ text: errMsg(er), ok: false }); }
    setBusy(false);
  };

  /** Bật / tắt video trên màn hình LED: lưu ngay (không đổi bài, không phát lại từ đầu). */
  const toggleVideo = async (e: Event) => {
    const on = (e.currentTarget as HTMLInputElement).checked;
    setBusy(true);
    try {
      await st.save({ stageVideo: on });
      setMsg({ text: savedAt(on ? " · video hiện trên màn hình sân khấu" : " · video về khung nhỏ ở góc"), ok: true });
    } catch (er) { setMsg({ text: errMsg(er), ok: false }); }
    setBusy(false);
  };

  const since = music.playing && music.startedAt ? new Date(music.startedAt).toLocaleTimeString("vi-VN") : "";
  const what = playingTrack ? html` — <b>${playingTrack.title}</b> <span class="muted">(thư viện nhạc)</span>`
    : music.url && parseYouTubeId(music.url) ? html` — <span class="muted">video YouTube</span>`
    : music.url ? html` — <span class="muted">link file</span>` : "";
  return html`
    <div class="card">
      <h3>Nhạc sân khấu</h3>
      <p>${music.playing ? html`<b class="ok">● Đang phát</b>${what} <span class="muted">từ ${since}</span>` : html`<span class="muted">○ Đang tắt</span>`}</p>
      <label>Link YouTube hoặc link trực tiếp tới file .mp3 (hoặc chọn bài trong <b>Thư viện nhạc</b> bên dưới). Link trang Zing MP3,
        NhacCuaTui, Spotify… không phát được
        <input type="url" placeholder="https://www.youtube.com/watch?v=… hoặc https://…/bai-hat.mp3" value=${url} maxLength=${STAGE_URL_MAX}
          onInput=${(e: Event) => setUrl(val(e))} />
      </label>
      ${linkProblem && html`<p class="err"><small>${linkProblem}</small></p>`}
      ${ytId && html`<${YouTubePreview} key=${ytId} id=${ytId} onProbe=${onProbe} />`}
      ${ytId && ytProblem?.id === ytId && ytProblem.text && html`<p class="err"><small>${ytProblem.text}</small></p>`}
      ${url.trim() && !linkProblem && !ytId && html`<audio class="preview" controls preload="none" src=${url.trim()}></audio>`}
      <label>Âm lượng: ${Math.round(volume * 100)}%
        <input type="range" min="0" max="1" step="0.05" value=${volume} onInput=${(e: Event) => st.setVolume(Number(val(e)))} />
      </label>
      <label class="row">
        <input type="checkbox" checked=${st.video} disabled=${busy} onChange=${toggleVideo} />
        <span>Hiện video YouTube lên <b>màn hình LED của sân khấu</b> (thay slide, thay khung nhỏ ở góc)</span>
      </label>
      <div class="row wrap">
        <button class="primary" disabled=${busy || !url.trim()} onClick=${() => put(true)}>${music.playing ? "Phát link này" : "Bật nhạc"}</button>
        <button disabled=${busy || !music.playing} onClick=${() => put(false)}>Tắt nhạc</button>
        ${music.playing && volume !== music.volume && html`<button disabled=${busy} onClick=${saveVolume}>Lưu âm lượng</button>`}
      </div>
      <p class="muted"><small>Bật nhạc: mọi người phát cùng một vị trí trong bài (lặp lại), to nhất ở gần sân khấu, xa hơn 60 m thì không nghe.
        Đèn, laze, loa nhún theo nhịp khi nhạc bật. Đổi bài khi đang phát thì phát lại từ đầu; chỉ đổi âm lượng thì không.
        Trình duyệt chặn tự phát nhạc cho tới khi người chơi bấm vào trang; ai muốn có thể tắt tiếng bằng nút 🔊 trong chợ.</small></p>
      <p class="muted"><small>Link YouTube: người ở gần sân khấu thấy một khung video nhỏ 200×200 "🎵 Nhạc sân khấu" ở góc màn hình (điều khoản
        của YouTube bắt buộc trình phát phải hiện rõ, nên không phát ẩn được; ai bấm "Thu gọn" thì không nghe nhạc nữa cho tới khi mở lại);
        video có thể có quảng cáo của YouTube. Nhiều video ca nhạc của hãng đĩa tắt phát nhúng — khung xem trước ở trên báo lỗi thì chọn
        video khác. Hiệu ứng đèn dùng nhịp giả lập 124 BPM. Muốn không có khung video: tải file MP3 lên thư viện nhạc.</small></p>
      <p class="muted"><small>Bật "video lên màn hình LED": người đứng trước sân khấu thấy chính video đó chiếu trên màn hình lớn (đồng bộ
        cùng một vị trí cho mọi người, người đứng trên sân khấu che video như thật). Màn hình còn quá nhỏ trên màn hình người xem (đứng xa,
        nhìn chéo) thì video quay về khung nhỏ ở góc. Đang đấu giá thì màn hình ưu tiên đấu giá.</small></p>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </div>`;
}

/**
 * Thư viện nhạc: tải file MP3 / M4A / OGG / WAV từ máy (≤ 20 MB, không chuyển mã) lên Storage; đổi tên, xóa, "Phát bài này".
 * Bài vào thư viện ngay khi tải xong (server xác nhận). Xóa bài đang chọn cho sân khấu → hỏi lại rồi tắt nhạc cùng lúc
 * (server không cho nhạc trỏ tới bài đã xóa). File bị xóa khỏi Storage bởi job dọn file mồ côi sau 24 giờ.
 */
function LibraryCard({ st, onUploaded }: { st: MusicState; onUploaded(r: { tracks: StageTrack[]; versions?: SettingVersions }): void }) {
  const { music, tracks, volume } = st;
  const [upload, setUpload] = useState<{ name: string; pct: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  /** Tên đang sửa (theo đường dẫn), chưa lưu. */
  const [titles, setTitles] = useState<Record<string, string>>({});
  const fileRef = useRef<HTMLInputElement>(null);
  const full = tracks.length >= STAGE_TRACKS_MAX;
  // Tên bài đang sửa chưa lưu, hoặc đang tải nhạc lên → đóng ngăn kéo / chuyển tab thì hỏi lại.
  useDirty("stageTracks", upload !== null || tracks.some((t) => titles[t.path] !== undefined && titles[t.path].trim() !== t.title));

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try { setMsg({ text: await fn(), ok: true }); } catch (er) { setMsg({ text: errMsg(er), ok: false }); }
    setBusy(false);
  };

  const pick = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file || full) return;
    setMsg(null);
    setUpload({ name: file.name, pct: 0 });
    try {
      const r = await uploadStageAudio(file, (f) => setUpload({ name: file.name, pct: Math.round(f * 100) }));
      onUploaded(r);
      setMsg({ text: `Đã thêm "${r.track.title}" vào thư viện — bấm "Phát bài này" để phát cho cả chợ`, ok: true });
    } catch (er) { setMsg({ text: `Không tải được file nhạc: ${errMsg(er)}`, ok: false }); }
    setUpload(null);
  };

  const play = (t: StageTrack) => run(async () => {
    await st.save({ stageMusic: { url: t.path, playing: true, volume } });
    return savedAt(` · đang phát "${t.title}"`);
  });

  const rename = (t: StageTrack) => {
    const title = titles[t.path]?.trim();
    if (title === undefined || title === t.title) return;
    if (!title) { setMsg({ text: "Tên bài không được để trống", ok: false }); return; }
    void run(async () => {
      await st.save({ stageTracks: tracks.map((x) => (x.path === t.path ? { ...x, title } : x)) });
      setTitles(({ [t.path]: _, ...rest }) => rest);
      return `Đã đổi tên thành "${title}"`;
    });
  };

  const remove = (t: StageTrack) => {
    const selected = music.url === t.path;
    const ask = selected
      ? `"${t.title}" đang được chọn cho sân khấu${music.playing ? " và đang phát" : ""}. Xóa bài này sẽ tắt nhạc cho cả chợ. Xóa?`
      : `Xóa "${t.title}" khỏi thư viện nhạc?`;
    if (!confirm(ask)) return;
    void run(async () => {
      const stageTracks = tracks.filter((x) => x.path !== t.path);
      await st.save(selected ? { stageTracks, stageMusic: { url: null, playing: false, volume } } : { stageTracks });
      return selected ? `Đã xóa "${t.title}" và tắt nhạc` : `Đã xóa "${t.title}"`;
    });
  };

  return html`
    <div class="card">
      <h3>Thư viện nhạc</h3>
      <p class="muted"><small>Tải file nhạc từ máy lên (MP3, cũng nhận M4A, OGG, WAV; tối đa ${formatBytes(STAGE_AUDIO_MAX_BYTES)} mỗi file,
        ${STAGE_TRACKS_MAX} bài). Bài trong thư viện phát bằng trình phát âm thanh của trình duyệt: <b>không có khung video</b>, đồng bộ cùng
        một vị trí cho mọi người, đèn sân khấu nhún theo tiếng bass thật của bài. Link YouTube (ở trên) thì hiện một khung video nhỏ 200×200
        gần góc màn hình. Chỉ tải nhạc bạn có quyền phát công khai.</small></p>
      ${tracks.length === 0 && html`<p class="muted">Chưa có bài nào.</p>`}
      <ol class="tracks">
        ${tracks.map((t) => {
          const selected = music.url === t.path;
          const title = titles[t.path] ?? t.title;
          return html`<li key=${t.path} class=${selected && music.playing ? "on" : ""}>
            <div class="track-fields">
              <input value=${title} maxLength=${STAGE_TRACK_TITLE_MAX} aria-label="Tên bài"
                onInput=${(e: Event) => setTitles({ ...titles, [t.path]: val(e) })}
                onBlur=${() => rename(t)} onKeyDown=${(e: KeyboardEvent) => { if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur(); }} />
              <small class="muted">${formatBytes(t.size)}${t.durationSec !== undefined ? ` · ${fmtDuration(t.durationSec)}` : ""}
                ${selected && (music.playing ? html` · <b class="ok">● Đang phát</b>` : " · đang chọn (nhạc tắt)")}</small>
            </div>
            <div class="track-act">
              <button class="primary" disabled=${busy || (selected && music.playing)} onClick=${() => play(t)}>▶ Phát bài này</button>
              <button class="danger" disabled=${busy} title="Xóa bài" aria-label=${`Xóa bài ${t.title}`} onClick=${() => remove(t)}>✕</button>
            </div>
          </li>`;
        })}
      </ol>
      <div class="row wrap">
        <button disabled=${full || !!upload} onClick=${() => fileRef.current?.click()}>
          ${upload ? `Đang tải "${upload.name}"… ${upload.pct}%` : "+ Tải file nhạc lên"}</button>
        <input ref=${fileRef} type="file" accept=${STAGE_AUDIO_ACCEPT} hidden onChange=${pick} />
        ${full && html`<span class="muted"><small>Thư viện đã đủ ${STAGE_TRACKS_MAX} bài — xóa bớt để tải thêm</small></span>`}
      </div>
      ${upload && html`<progress class="upload-progress" max="100" value=${upload.pct}></progress>`}
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </div>`;
}
