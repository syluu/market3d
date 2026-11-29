import { describe, expect, it } from "vitest";
import { musicLinkProblem } from "./musicLink.ts";

describe("musicLinkProblem", () => {
  it("chặn link trang nghe nhạc / video", () => {
    expect(musicLinkProblem("https://zingmp3.vn/bai-hat/VO-TAY-EM-XINH-SAY-HI-Phuong-Ly/urmmAFzGHfNc.html")).toMatch(/Zing MP3/);
    expect(musicLinkProblem("https://www.youtube.com/watch?v=abc")).toMatch(/YouTube/);
    expect(musicLinkProblem("https://youtu.be/abc")).toMatch(/YouTube/);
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
