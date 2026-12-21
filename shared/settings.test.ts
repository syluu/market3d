import { describe, expect, it } from "vitest";
import {
  ANNOUNCE_MAX, BOTS_MAX, COLLAB_SETTINGS, DEFAULT_STREET_BANNERS, ANNOUNCE_SECONDS, ANNOUNCE_TITLE_MAX, DEFAULT_ANNOUNCEMENTS, DEFAULT_DONATION, DEFAULT_EFFECTS, DEFAULT_SETTINGS, DONATION_MESSAGE_MAX, DEFAULT_STAGE_MUSIC, EFFECT_FIELDS, GATE_THEMES, GATE_TITLE_MAX, STAGE_SLIDES_MAX, STAGE_URL_MAX,
  mergeTrackEdits, normalizeSettings, parseSettingsPatch, publicSettings, resolveStageMusic, stageMusicTrackProblem,
} from "./settings.ts";
import { STAGE_AUDIO_MAX_BYTES, STAGE_TRACKS_MAX } from "./stageAudio.ts";

describe("parseSettingsPatch", () => {
  it("nhận một phần cài đặt, chuẩn hóa tên cổng (khoảng trắng, NFC)", () => {
    expect(parseSettingsPatch({ gateTheme: "tet" })).toEqual({ ok: true, value: { gateTheme: "tet" } });
    expect(parseSettingsPatch({ gateTitle: "  CHỢ   TẾT \n 2027 " })).toEqual({ ok: true, value: { gateTitle: "CHỢ TẾT 2027" } });
    const decomposed = "CHỢ"; // "CHỢ" dạng tổ hợp
    expect(parseSettingsPatch({ gateTitle: decomposed })).toEqual({ ok: true, value: { gateTitle: "CHỢ" } });
  });
  it("đủ 4 chủ đề; chủ đề lạ → lỗi", () => {
    expect(GATE_THEMES.map((t) => t.id)).toEqual(["default", "christmas", "tet", "midautumn"]);
    for (const t of GATE_THEMES) expect(parseSettingsPatch({ gateTheme: t.id }).ok).toBe(true);
    expect(parseSettingsPatch({ gateTheme: "halloween" })).toEqual({ ok: false, error: "Chủ đề cổng không hợp lệ" });
    expect(parseSettingsPatch({ gateTheme: 1 }).ok).toBe(false);
  });
  it("tên cổng: không trống, ≤ 40 ký tự (đếm theo ký tự, không theo byte), không có NUL / ký tự điều khiển", () => {
    expect(parseSettingsPatch({ gateTitle: "   " }).ok).toBe(false);
    expect(parseSettingsPatch({ gateTitle: "Ợ".repeat(GATE_TITLE_MAX) }).ok).toBe(true);
    expect(parseSettingsPatch({ gateTitle: "a".repeat(GATE_TITLE_MAX + 1) }).ok).toBe(false);
    expect(parseSettingsPatch({ gateTitle: "CHỢ\u0000" }).ok).toBe(false);
    expect(parseSettingsPatch({ gateTitle: "CHỢ‮3D" }).ok).toBe(false);
    expect(parseSettingsPatch({ gateTitle: 42 }).ok).toBe(false);
  });
  it("trường lạ, body rỗng, không phải object → lỗi", () => {
    expect(parseSettingsPatch({ gateTheme: "tet", evil: 1 })).toEqual({ ok: false, error: 'Không có cài đặt "evil"' });
    expect(parseSettingsPatch({}).ok).toBe(false);
    expect(parseSettingsPatch([]).ok).toBe(false);
    expect(parseSettingsPatch(null).ok).toBe(false);
  });
});

describe("normalizeSettings / publicSettings", () => {
  it("dữ liệu thiếu hoặc hỏng → mặc định từng trường", () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({ gateTheme: "christmas", gateTitle: "" })).toEqual({ ...DEFAULT_SETTINGS, gateTheme: "christmas" });
  });
  it("phần công khai có chủ đề và tên cổng; không có thư viện nhạc, cài đặt đấu giá, danh sách cộng tác viên", () => {
    const track = { path: "stage-audio/0b7a3c1e-1234-4abc-8def-0123456789ab.mp3", title: "Bài A", size: 10 };
    const all = { ...DEFAULT_SETTINGS, gateTheme: "tet" as const, gateTitle: "X", stageTracks: [track], collaborators: ["ctv@x.vn"] };
    const { stageTracks: _, auctionPayment: _p, auctionChain: _c, auctionResultSec: _r, auctionWebhook: _w, auctionPublicWebhook: _pw, auctionPublicNotify: _pn, sellerWebhooks: _sw, marketWebhook: _mw, donationWebhook: _dw, collaborators: _cv, tarotAiModel: _tm, tarotAiLimit: _tl, bots: _b, ...rest } = all;
    expect(publicSettings(all)).toEqual(rest);
    expect(normalizeSettings(publicSettings(all)).stageTracks).toEqual([]);
  });
});

const IMG = "stage/0b7a3c1e-1234-4abc-8def-0123456789ab.webp";

describe("cài đặt sân khấu: slide", () => {
  it("nhận ảnh đã upload hoặc URL http/https, chuẩn hóa chữ, trường thiếu = rỗng", () => {
    const r = parseSettingsPatch({ stageSlides: [
      { image: IMG, title: "  Đấu  giá ", caption: "iPhone 15\nPro" },
      { image: "https://cdn.example.com/a.png", title: "" },
      { title: "Chỉ có chữ" },
    ] });
    expect(r).toEqual({ ok: true, value: { stageSlides: [
      { image: IMG, title: "Đấu giá", caption: "iPhone 15 Pro" },
      { image: "https://cdn.example.com/a.png", title: "", caption: "" },
      { image: "", title: "Chỉ có chữ", caption: "" },
    ] } });
    expect(parseSettingsPatch({ stageSlides: [] }).ok).toBe(true);
  });
  it("từ chối: quá số slide, trường lạ, ảnh sai mẫu / scheme lạ, chữ quá dài, slide rỗng", () => {
    const one = { title: "A" };
    expect(parseSettingsPatch({ stageSlides: Array(STAGE_SLIDES_MAX).fill(one) }).ok).toBe(true);
    expect(parseSettingsPatch({ stageSlides: Array(STAGE_SLIDES_MAX + 1).fill(one) }).ok).toBe(false);
    expect(parseSettingsPatch({ stageSlides: [{ title: "A", evil: 1 }] }).ok).toBe(false);
    for (const image of ["stage/abc.webp", "stalls/1/menu/0b7a3c1e-1234-4abc-8def-0123456789ab.webp", "../stage/x.webp",
      "javascript:alert(1)", "data:image/png;base64,AAAA", "ftp://x/y.png", "https://u:p@x.com/a.png", "https://x.com/a b.png",
      "https://x.com/" + "a".repeat(STAGE_URL_MAX), 5]) {
      expect(parseSettingsPatch({ stageSlides: [{ image, title: "A" }] }).ok, String(image)).toBe(false);
    }
    expect(parseSettingsPatch({ stageSlides: [{ title: "x".repeat(61) }] }).ok).toBe(false);
    expect(parseSettingsPatch({ stageSlides: [{ title: "A", caption: "x".repeat(141) }] }).ok).toBe(false);
    expect(parseSettingsPatch({ stageSlides: [{ title: "A\u0000" }] }).ok).toBe(false);
    expect(parseSettingsPatch({ stageSlides: [{ image: "", title: "  " }] }).ok).toBe(false);
    expect(parseSettingsPatch({ stageSlides: "x" }).ok).toBe(false);
    expect(parseSettingsPatch({ stageSlides: [null] }).ok).toBe(false);
  });
  it("thời gian mỗi slide: số nguyên 3–60", () => {
    expect(parseSettingsPatch({ stageSlideSeconds: 3 }).ok).toBe(true);
    expect(parseSettingsPatch({ stageSlideSeconds: 60 }).ok).toBe(true);
    for (const v of [2, 61, 8.5, "8", null]) expect(parseSettingsPatch({ stageSlideSeconds: v }).ok).toBe(false);
  });
});

describe("cài đặt sân khấu: nhạc", () => {
  const url = "https://example.com/nhac.mp3";
  it("nhận URL http/https, âm lượng 0–1; tắt nhạc thì startedAt = null", () => {
    expect(parseSettingsPatch({ stageMusic: { url, playing: true, volume: 0.5, startedAt: "2026-11-29T10:00:00Z" } }))
      .toEqual({ ok: true, value: { stageMusic: { url, playing: true, volume: 0.5, startedAt: "2026-11-29T10:00:00.000Z" } } });
    expect(parseSettingsPatch({ stageMusic: { url, playing: false, startedAt: "2026-11-29T10:00:00Z" } }))
      .toEqual({ ok: true, value: { stageMusic: { url, playing: false, volume: 0.8, startedAt: null } } });
    expect(parseSettingsPatch({ stageMusic: { url: "", playing: false } }))
      .toEqual({ ok: true, value: { stageMusic: { ...DEFAULT_STAGE_MUSIC } } });
  });
  it("từ chối: bật khi chưa có link, scheme lạ, link quá dài, âm lượng ngoài 0–1, trường lạ, startedAt hỏng", () => {
    for (const m of [
      { playing: true }, { url: "javascript:alert(1)" }, { url: "file:///etc/passwd" }, { url: "https://x.com/" + "a".repeat(STAGE_URL_MAX) },
      { url, volume: 1.5 }, { url, volume: -0.1 }, { url, volume: "1" }, { url, hack: true }, { url, playing: "yes" },
      { url, playing: true, startedAt: "hôm qua" }, null, [],
    ]) expect(parseSettingsPatch({ stageMusic: m }).ok, JSON.stringify(m)).toBe(false);
  });
  it("link YouTube: nhận, lưu dạng chuẩn watch?v=ID (bỏ si=, list=, t=); đổi cách viết cùng video không phát lại", () => {
    const want = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
    for (const yt of [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ?si=abc123",
      "https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVM", "https://www.youtube.com/shorts/dQw4w9WgXcQ",
      "https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
    ]) {
      const r = parseSettingsPatch({ stageMusic: { url: yt, playing: true } });
      expect(r.ok && r.value.stageMusic!.url, yt).toBe(want);
    }
    const on = resolveStageMusic(DEFAULT_STAGE_MUSIC, { ...DEFAULT_STAGE_MUSIC, url: want, playing: true }, "2026-11-29T12:00:00.000Z");
    expect(resolveStageMusic(on, { ...on, url: want }, "2026-11-29T12:05:00.000Z").startedAt).toBe(on.startedAt);
  });
  it("từ chối link trang nghe nhạc khác (Zing MP3, NhacCuaTui, Spotify) và link YouTube không có mã video", () => {
    for (const bad of [
      "https://zingmp3.vn/bai-hat/Abc/ZW123.html", "https://www.nhaccuatui.com/bai-hat/abc.xyz.html",
      "https://open.spotify.com/track/abc", "https://www.youtube.com/@kenh", "https://www.youtube.com/playlist?list=PL123",
      "https://www.youtube.com/watch?v=ngan",
    ]) {
      const r = parseSettingsPatch({ stageMusic: { url: bad, playing: true } });
      expect(r.ok, bad).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/^Link nhạc: /);
    }
  });
  it("resolveStageMusic: vừa bật hoặc đổi bài → bây giờ; chỉ đổi âm lượng → giữ; tắt → null", () => {
    const off = { ...DEFAULT_STAGE_MUSIC, url };
    const now = "2026-11-29T12:00:00.000Z";
    const on = resolveStageMusic(off, { ...off, playing: true, startedAt: "1999-01-01T00:00:00.000Z" }, now);
    expect(on.startedAt).toBe(now);
    const later = "2026-11-29T12:05:00.000Z";
    expect(resolveStageMusic(on, { ...on, volume: 0.3, startedAt: null }, later).startedAt).toBe(now);
    expect(resolveStageMusic(on, { ...on, url: "https://example.com/khac.mp3" }, later).startedAt).toBe(later);
    expect(resolveStageMusic(on, { ...on, playing: false }, later).startedAt).toBeNull();
  });
  it("giá trị hỏng (catalog cũ) → mặc định", () => {
    expect(normalizeSettings({ stageMusic: { url: "ftp://x" }, stageSlides: [{}], stageSlideSeconds: 0 }))
      .toEqual(DEFAULT_SETTINGS);
  });
});

describe("cài đặt sân khấu: thư viện nhạc", () => {
  const P = (i: number) => `stage-audio/${i}b7a3c1e-1234-4abc-8def-0123456789ab.mp3`;
  const tr = (i: number, extra = {}) => ({ path: P(i), title: `Bài ${i}`, size: 1000 + i, ...extra });

  it("nhận mảng bài (tên chuẩn hóa, độ dài làm tròn 0.1 s, không bắt buộc)", () => {
    expect(parseSettingsPatch({ stageTracks: [{ ...tr(1), title: "  Lạc   trôi " }, tr(2, { durationSec: 215.345 })] }))
      .toEqual({ ok: true, value: { stageTracks: [{ ...tr(1), title: "Lạc trôi" }, tr(2, { durationSec: 215.3 })] } });
    expect(parseSettingsPatch({ stageTracks: [] })).toEqual({ ok: true, value: { stageTracks: [] } });
  });

  it("từ chối: không phải mảng, quá số bài, trùng, đường dẫn lạ, tên rỗng / quá dài, cỡ sai, trường lạ", () => {
    for (const stageTracks of [
      {}, Array.from({ length: STAGE_TRACKS_MAX + 1 }, (_, i) => tr(i)), [tr(1), tr(1)],
      [{ ...tr(1), path: "stage-audio/x.mp3" }], [{ ...tr(1), path: "https://x.co/a.mp3" }], [{ ...tr(1), path: P(1).replace(".mp3", ".flac") }],
      [{ ...tr(1), title: "  " }], [{ ...tr(1), title: "a".repeat(81) }], [{ ...tr(1), title: "A\u202eB" }],
      [{ ...tr(1), size: -1 }], [{ ...tr(1), size: STAGE_AUDIO_MAX_BYTES + 1 }], [{ ...tr(1), size: 1.5 }],
      [{ ...tr(1), durationSec: -3 }], [{ ...tr(1), url: "x" }],
    ]) {
      expect(parseSettingsPatch({ stageTracks }).ok, JSON.stringify(stageTracks).slice(0, 80)).toBe(false);
    }
  });

  it("nhạc trỏ tới bài trong thư viện: lưu nguyên đường dẫn; đường dẫn lạ không phải URL thì từ chối", () => {
    expect(parseSettingsPatch({ stageMusic: { url: P(1), playing: true } }))
      .toEqual({ ok: true, value: { stageMusic: { url: P(1), playing: true, startedAt: null, volume: 0.8 } } });
    for (const url of ["stage-audio/x.mp3", "stage/0b7a3c1e-1234-4abc-8def-0123456789ab.webp", "/stage-audio/a.mp3"]) {
      expect(parseSettingsPatch({ stageMusic: { url, playing: true } }).ok, url).toBe(false);
    }
  });

  it("stageMusicTrackProblem: bài đang chọn phải còn trong thư viện (kể cả khi tắt); link thường thì thôi", () => {
    const m = { ...DEFAULT_STAGE_MUSIC, url: P(1), playing: true };
    expect(stageMusicTrackProblem(m, [tr(1)])).toBeNull();
    expect(stageMusicTrackProblem(m, [tr(2)])).toMatch(/thư viện/);
    expect(stageMusicTrackProblem({ ...m, playing: false }, [])).toMatch(/thư viện/);
    expect(stageMusicTrackProblem({ ...m, url: "https://x.co/a.mp3" }, [])).toBeNull();
    expect(stageMusicTrackProblem(DEFAULT_STAGE_MUSIC, [])).toBeNull();
  });

  it("mergeTrackEdits: đổi tên / sắp xếp / xóa được; thêm bài mới thì không; cỡ / độ dài lấy từ bản đã lưu", () => {
    const saved = [tr(1, { durationSec: 60 }), tr(2), tr(3)];
    expect(mergeTrackEdits(saved, [{ ...tr(3), size: 1 }, { ...tr(1), title: "Mới" }]))
      .toEqual({ ok: true, value: [tr(3), { ...tr(1, { durationSec: 60 }), title: "Mới" }] });
    expect(mergeTrackEdits(saved, [tr(4)])).toMatchObject({ ok: false });
  });
});

describe("nhân vật và hiệu ứng", () => {
  it("mặc định: chibi, bật mọi hiệu ứng", () => {
    expect(DEFAULT_SETTINGS.avatarStyle).toBe("chibi");
    expect(DEFAULT_EFFECTS.period).toBe("auto");
    expect(EFFECT_FIELDS.every((f) => DEFAULT_EFFECTS[f.key] === true)).toBe(true);
  });

  it("kiểu nhân vật: chibi / box; khác → lỗi", () => {
    expect(parseSettingsPatch({ avatarStyle: "box" })).toEqual({ ok: true, value: { avatarStyle: "box" } });
    expect(parseSettingsPatch({ avatarStyle: "robot" }).ok).toBe(false);
  });

  it("hiệu ứng: khóa thiếu = bật; giá trị không phải boolean, khóa lạ → lỗi", () => {
    expect(parseSettingsPatch({ effects: { glow: false } })).toEqual({ ok: true, value: { effects: { ...DEFAULT_EFFECTS, glow: false } } });
    expect(parseSettingsPatch({ effects: { glow: "off" } }).ok).toBe(false);
    expect(parseSettingsPatch({ effects: { snow: true } }).ok).toBe(false);
    expect(parseSettingsPatch({ effects: { period: "night" } })).toEqual({ ok: true, value: { effects: { ...DEFAULT_EFFECTS, period: "night" } } });
    expect(parseSettingsPatch({ effects: { period: "dawn" } }).ok).toBe(false);
    expect(parseSettingsPatch({ effects: [] }).ok).toBe(false);
  });

  it("catalog cũ chưa có hai trường này → mặc định", () => {
    const s = normalizeSettings({ gateTheme: "tet" });
    expect(s.avatarStyle).toBe("chibi");
    expect(s.effects).toEqual(DEFAULT_EFFECTS);
    expect(publicSettings(s).effects).toEqual(DEFAULT_EFFECTS);
  });
});

describe("hòm công đức và bảng độ mượt", () => {
  const IMG = "stage/0b7a3c1e-1234-4abc-8def-0123456789ab.webp";
  it("mặc định tắt; bật cần ảnh QR; ảnh upload hoặc URL http(s)", () => {
    expect(DEFAULT_SETTINGS.donation).toEqual(DEFAULT_DONATION);
    expect(DEFAULT_SETTINGS.showPerf).toBe(true);
    expect(parseSettingsPatch({ donation: { enabled: true, image: "", title: "A", message: "" } }).ok).toBe(false);
    expect(parseSettingsPatch({ donation: { enabled: true, image: "stage/x.webp", title: "A", message: "" } }).ok).toBe(false);
    expect(parseSettingsPatch({ donation: { enabled: true, image: "javascript:alert(1)" } }).ok).toBe(false);
    expect(parseSettingsPatch({ donation: { enabled: true, image: IMG, extra: 1 } }).ok).toBe(false);
    const r = parseSettingsPatch({ donation: { enabled: true, image: IMG, title: "  Quỹ   ấm áp ", message: "Dòng 1  \r\n\n\n\nDòng   2 " } });
    expect(r).toEqual({ ok: true, value: { donation: { enabled: true, image: IMG, title: "Quỹ ấm áp", message: "Dòng 1\n\nDòng 2", payment: null, goal: 0, showTotal: true, showAmounts: true } } });
    expect(parseSettingsPatch({ donation: { enabled: false, image: "https://cdn.example.com/qr.png" } })).toMatchObject({ ok: true });
  });
  it("tài khoản nhận ủng hộ (thay cho ảnh QR) và mục tiêu", () => {
    const pay = { bank: "970436", account: "0011001234567", name: "Quỹ Thiện Nguyện" };
    const r = parseSettingsPatch({ donation: { enabled: true, payment: pay, goal: 200_000_000 } });
    expect(r.ok && r.value.donation).toMatchObject({ enabled: true, image: "", payment: { ...pay, name: "QUY THIEN NGUYEN" }, goal: 200_000_000 });
    expect(parseSettingsPatch({ donation: { enabled: true, payment: { ...pay, account: "1" } } }).ok).toBe(false);
    expect(parseSettingsPatch({ donation: { enabled: true, payment: { ...pay, account: "3806" } } }).ok).toBe(true); // số tài khoản ngắn (tài khoản công ty)
    expect(parseSettingsPatch({ donation: { enabled: true, payment: { ...pay, account: "1".repeat(20) } } }).ok).toBe(false);
    expect(parseSettingsPatch({ donation: { enabled: true, payment: pay, goal: -1 } }).ok).toBe(false);
    expect(parseSettingsPatch({ donation: { enabled: true, payment: pay, goal: 1.5 } }).ok).toBe(false);
    expect(parseSettingsPatch({ donation: { enabled: true, payment: null } }).ok).toBe(false); // không ảnh, không tài khoản
    expect(normalizeSettings({ donation: { enabled: false, image: "", title: "Cũ", message: "" } }).donation)
      .toMatchObject({ payment: null, goal: 0, showTotal: true, showAmounts: true }); // dữ liệu cũ: mặc định hiện số tiền
    expect(parseSettingsPatch({ donation: { enabled: true, payment: pay, showTotal: false, showAmounts: false } })).toMatchObject({
      ok: true, value: { donation: { showTotal: false, showAmounts: false } } });
    expect(parseSettingsPatch({ donation: { enabled: true, payment: pay, showTotal: "no" } }).ok).toBe(false);
  });
  it("tiêu đề trống → mặc định; thông điệp quá dài bị từ chối; showPerf phải là boolean", () => {
    expect(parseSettingsPatch({ donation: { image: IMG, title: "" } })).toMatchObject({ ok: true, value: { donation: { title: DEFAULT_DONATION.title } } });
    expect(parseSettingsPatch({ donation: { message: "x".repeat(DONATION_MESSAGE_MAX + 1) } }).ok).toBe(false);
    expect(parseSettingsPatch({ showPerf: false })).toEqual({ ok: true, value: { showPerf: false } });
    expect(parseSettingsPatch({ showPerf: "no" }).ok).toBe(false);
    expect(normalizeSettings({ donation: 5 }).donation).toEqual(DEFAULT_DONATION);
    expect(publicSettings(DEFAULT_SETTINGS)).toMatchObject({ showPerf: true, nameTagBox: true, donation: DEFAULT_DONATION });
    expect(parseSettingsPatch({ nameTagBox: false })).toEqual({ ok: true, value: { nameTagBox: false } });
    expect(parseSettingsPatch({ nameTagBox: 0 }).ok).toBe(false);
  });
  it("đèn sân khấu và video trên màn hình: mặc định đèn bật, video tắt; công khai; cộng tác viên sửa được; phải là boolean", () => {
    expect(publicSettings(DEFAULT_SETTINGS)).toMatchObject({ stageLights: true, stageVideo: false });
    expect(parseSettingsPatch({ stageLights: false, stageVideo: true })).toEqual({ ok: true, value: { stageLights: false, stageVideo: true } });
    expect(parseSettingsPatch({ stageLights: "off" }).ok).toBe(false);
    expect(COLLAB_SETTINGS).toEqual(expect.arrayContaining(["stageLights", "stageVideo"]));
  });
});

describe("box thông báo (nhiều thông báo, tự chuyển)", () => {
  const IMG = "stage/0b7a3c1e-1234-4abc-8def-0123456789ab.webp";
  const item = (over: Record<string, unknown> = {}) => ({ id: "a1", enabled: true, title: "Sự kiện", image: "", description: "", url: "", ...over });
  it("mặc định rỗng, công khai; chuẩn hóa chữ; ẩn thì được để trống", () => {
    expect(DEFAULT_SETTINGS.announcements).toEqual(DEFAULT_ANNOUNCEMENTS);
    expect(publicSettings(DEFAULT_SETTINGS).announcements).toEqual(DEFAULT_ANNOUNCEMENTS);
    const r = parseSettingsPatch({ announcements: { seconds: 5, items: [
      item({ title: " Đêm  nhạc ", description: "a\r\nb", url: "https://x.vn/e" }),
      item({ id: "b2", title: "", image: IMG }),
      item({ id: "c3", enabled: false, title: "" }),
    ] } });
    expect(r).toEqual({ ok: true, value: { announcements: { seconds: 5, items: [
      { id: "a1", enabled: true, title: "Đêm nhạc", image: "", description: "a\nb", url: "https://x.vn/e" },
      { id: "b2", enabled: true, title: "", image: IMG, description: "", url: "" },
      { id: "c3", enabled: false, title: "", image: "", description: "", url: "" },
    ] } } });
  });
  it("từ chối: đang hiện mà trống, id sai / trùng, quá nhiều, số giây sai, link / ảnh lạ, trường lạ", () => {
    const bad = (v: unknown) => expect(parseSettingsPatch({ announcements: v }).ok).toBe(false);
    bad({ items: [item({ title: "" })] });
    bad({ items: [item({ id: "A B" })] });
    bad({ items: [item(), item()] });
    bad({ items: Array.from({ length: ANNOUNCE_MAX + 1 }, (_, i) => item({ id: `x${i}` })) });
    bad({ items: [], seconds: ANNOUNCE_SECONDS.min - 1 });
    bad({ items: [], seconds: 2.5 });
    bad({ items: [item({ url: "javascript:alert(1)" })] });
    bad({ items: [item({ image: "data:image/png;base64,xx" })] });
    bad({ items: [item({ x: 1 })] });
    bad({ items: [item({ title: "x".repeat(ANNOUNCE_TITLE_MAX + 1) })] });
    bad({ items: [], extra: 1 });
    expect(normalizeSettings({ announcements: "bad" }).announcements).toEqual(DEFAULT_ANNOUNCEMENTS);
  });
});

describe("băng rôn", () => {
  const ok = { enabled: true, image: "", title: "  Chung tay   vì trẻ em ", text: "STK 0123", color: 2 };
  it("theo chỗ treo: chuẩn hóa chữ, chỗ thiếu = tắt", () => {
    const r = parseSettingsPatch({ streetBanners: { rowA: ok } });
    expect(r.ok && r.value.streetBanners).toEqual({ ...DEFAULT_STREET_BANNERS, rowA: { ...ok, title: "Chung tay vì trẻ em" } });
  });
  it("từ chối chỗ treo / màu lạ, ảnh không hợp lệ, đang bật mà không có chữ lẫn ảnh", () => {
    expect(parseSettingsPatch({ streetBanners: { roof: ok } }).ok).toBe(false);
    for (const bad of [{ ...ok, color: 9 }, { ...ok, title: "", image: "" }, { ...ok, image: "javascript:x" }, { ...ok, extra: 1 }]) {
      expect(parseSettingsPatch({ streetBanners: { stage: bad } }).ok).toBe(false);
    }
    expect(parseSettingsPatch({ streetBanners: { stage: { ...ok, title: "", enabled: false } } }).ok).toBe(true);
  });
  it("dạng cũ (danh sách): giữ băng rôn sân khấu đầu tiên, bỏ băng rôn ngang lối đi", () => {
    const old = { items: [
      { id: "a1", enabled: true, place: "street", image: "", title: "Ngang lối đi", text: "", color: 0 },
      { id: "s1", enabled: true, place: "stage", image: "", title: "Sân khấu", text: "x", color: 1 },
    ] };
    expect(normalizeSettings({ streetBanners: old }).streetBanners).toEqual({
      ...DEFAULT_STREET_BANNERS, stage: { enabled: true, image: "", title: "Sân khấu", text: "x", color: 1 },
    });
    expect(normalizeSettings({ streetBanners: { items: [] } }).streetBanners).toEqual(DEFAULT_STREET_BANNERS);
  });
  it("công khai (đi theo catalog) và cộng tác viên sửa được", () => {
    expect(publicSettings(DEFAULT_SETTINGS)).toHaveProperty("streetBanners");
    expect(COLLAB_SETTINGS).toContain("streetBanners");
  });
});

describe("cài đặt bot", () => {
  it("mặc định tắt; nhận số nguyên 0–BOTS_MAX", () => {
    expect(DEFAULT_SETTINGS.bots.enabled).toBe(false);
    expect(parseSettingsPatch({ bots: { enabled: true, count: BOTS_MAX } })).toEqual({ ok: true, value: { bots: { enabled: true, count: BOTS_MAX } } });
    expect(parseSettingsPatch({ bots: { enabled: false, count: 0 } }).ok).toBe(true);
  });
  it("từ chối số bot ngoài khoảng, số lẻ, thiếu trường hoặc trường lạ", () => {
    for (const bots of [{ enabled: true, count: BOTS_MAX + 1 }, { enabled: true, count: -1 }, { enabled: true, count: 2.5 },
      { enabled: "yes", count: 3 }, { count: 3 }, { enabled: true, count: 3, x: 1 }, null]) {
      expect(parseSettingsPatch({ bots }).ok).toBe(false);
    }
  });
  it("không công khai", () => {
    expect("bots" in publicSettings(DEFAULT_SETTINGS)).toBe(false);
  });
});

describe("cài đặt trò chơi", () => {
  it("mặc định bật mọi trò, công khai, cộng tác viên sửa được", () => {
    expect(DEFAULT_SETTINGS.games).toEqual({ ringToss: true, shooting: true });
    expect(publicSettings(DEFAULT_SETTINGS).games).toEqual({ ringToss: true, shooting: true });
    expect(COLLAB_SETTINGS).toContain("games");
  });
  it("nhận bật / tắt từng trò; trò thiếu (thêm sau lần lưu trước) thì bật", () => {
    expect(parseSettingsPatch({ games: { ringToss: false, shooting: true } })).toEqual({ ok: true, value: { games: { ringToss: false, shooting: true } } });
    expect(parseSettingsPatch({ games: { shooting: false } })).toEqual({ ok: true, value: { games: { ringToss: true, shooting: false } } });
  });
  it("từ chối giá trị không phải true/false, trò lạ hoặc không phải object", () => {
    for (const games of [{ ringToss: "no" }, { shooting: 0 }, { darts: true }, null, [], true]) {
      expect(parseSettingsPatch({ games }).ok).toBe(false);
    }
  });
});
