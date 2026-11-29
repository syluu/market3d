import { describe, expect, it } from "vitest";
import { isYouTubeHost, musicLinkProblem, musicSource, parseYouTubeId, youTubeErrorText, youTubeWatchUrl } from "./musicLink.ts";

const ID = "dQw4w9WgXcQ";

describe("parseYouTubeId", () => {
  it("nhận các dạng link video YouTube, bỏ qua tham số thêm", () => {
    for (const u of [
      `https://www.youtube.com/watch?v=${ID}`, `https://youtube.com/watch?v=${ID}&t=42s`, `http://www.youtube.com/watch?feature=share&v=${ID}`,
      `https://www.youtube.com/watch?v=${ID}&list=PLx&index=3`, `https://m.youtube.com/watch?v=${ID}`,
      `https://music.youtube.com/watch?v=${ID}&si=AbCd`, `https://youtu.be/${ID}`, `https://youtu.be/${ID}?si=AbCdEf&t=10`,
      `https://www.youtube.com/shorts/${ID}`, `https://youtube.com/shorts/${ID}?feature=share`, `https://www.youtube.com/embed/${ID}?start=5`,
      `https://www.youtube-nocookie.com/embed/${ID}`, `https://www.youtube.com/live/${ID}`, `  https://YOUTU.BE/${ID}  `,
    ]) expect(parseYouTubeId(u), u).toBe(ID);
    expect(parseYouTubeId("https://youtu.be/a-b_C1234Z9")).toBe("a-b_C1234Z9");
  });
  it("null: không có mã video, mã sai độ dài / ký tự, tên miền khác, scheme lạ", () => {
    for (const u of [
      "https://www.youtube.com/", "https://www.youtube.com/@kenh", "https://www.youtube.com/playlist?list=PL123",
      "https://www.youtube.com/watch?v=abc", `https://www.youtube.com/watch?v=${ID}x`, "https://www.youtube.com/watch?v=dQw4w9WgXc!",
      `https://youtu.be/`, `https://notyoutube.com/watch?v=${ID}`, `https://youtube.com.evil.vn/watch?v=${ID}`,
      `https://evil.vn/youtu.be/${ID}`, `javascript:alert("${ID}")`, `ftp://youtube.com/watch?v=${ID}`, "không phải link", "",
      `https://www.youtube.com/channel/${ID}`,
    ]) expect(parseYouTubeId(u), u).toBeNull();
  });
  it("tên miền YouTube và dạng chuẩn để lưu", () => {
    expect(isYouTubeHost("music.youtube.com")).toBe(true);
    expect(isYouTubeHost("youtu.be")).toBe(true);
    expect(isYouTubeHost("myyoutube.com")).toBe(false);
    expect(youTubeWatchUrl(ID)).toBe(`https://www.youtube.com/watch?v=${ID}`);
  });
  it("chọn cách phát: YouTube → trình phát YouTube, còn lại → <audio>", () => {
    expect(musicSource(`https://youtu.be/${ID}`)).toEqual({ kind: "youtube", id: ID });
    expect(musicSource("https://cdn.example.com/a.mp3")).toEqual({ kind: "audio", url: "https://cdn.example.com/a.mp3" });
    const track = "stage-audio/0b7a3c1e-1234-4abc-8def-0123456789ab.mp3";
    expect(musicSource(track, "https://x.supabase.co/storage/v1/object/public/public-images/"))
      .toEqual({ kind: "audio", url: `https://x.supabase.co/storage/v1/object/public/public-images/${track}`, track: true });
  });
});

describe("musicLinkProblem", () => {
  it("link YouTube có mã video: được", () => {
    expect(musicLinkProblem(`https://www.youtube.com/watch?v=${ID}&list=x`)).toBeNull();
    expect(musicLinkProblem(`https://youtu.be/${ID}?si=1`)).toBeNull();
  });
  it("link YouTube không có mã video: báo rõ", () => {
    expect(musicLinkProblem("https://www.youtube.com/watch?v=abc")).toMatch(/không có mã video/);
    expect(musicLinkProblem("https://www.youtube.com/@kenh")).toMatch(/không có mã video/);
  });
  it("chặn link trang nghe nhạc khác, gợi ý link YouTube hoặc .mp3", () => {
    expect(musicLinkProblem("https://zingmp3.vn/bai-hat/VO-TAY-EM-XINH-SAY-HI-Phuong-Ly/urmmAFzGHfNc.html")).toMatch(/Zing MP3.*YouTube.*\.mp3/);
    expect(musicLinkProblem("https://www.nhaccuatui.com/bai-hat/abc.html")).toMatch(/NhacCuaTui/);
    expect(musicLinkProblem("https://open.spotify.com/track/x")).toMatch(/Spotify/);
    expect(musicLinkProblem("https://example.com/nghe/bai.html")).toMatch(/không phải file nhạc/);
  });
  it("link file âm thanh: chưa thấy vấn đề (còn phải thử phát)", () => {
    expect(musicLinkProblem("https://cdn.example.com/nhac/bai-hat.mp3")).toBeNull();
    expect(musicLinkProblem("https://abc.supabase.co/storage/v1/object/public/x/a.mp3?v=1")).toBeNull();
  });
  it("link sai định dạng", () => {
    expect(musicLinkProblem("bai-hat.mp3")).toBe("Link không hợp lệ.");
    expect(musicLinkProblem("ftp://x.com/a.mp3")).toMatch(/http/);
  });
});

describe("youTubeErrorText", () => {
  it("mã lỗi của trình phát → lý do tiếng Việt", () => {
    expect(youTubeErrorText(100)).toMatch(/không tồn tại/);
    expect(youTubeErrorText(101)).toMatch(/không tồn tại hoặc chủ kênh không cho phát nhúng/);
    expect(youTubeErrorText(150)).toBe(youTubeErrorText(101));
    expect(youTubeErrorText(2)).toMatch(/không hợp lệ/);
    expect(youTubeErrorText(5)).toMatch(/HTML5/);
    expect(youTubeErrorText(999)).toMatch(/999/);
  });
});
