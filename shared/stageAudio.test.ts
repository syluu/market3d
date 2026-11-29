import { describe, expect, it } from "vitest";
import {
  cleanTrackTitle, formatBytes, isStageAudioPath, sniffAudio, STAGE_AUDIO_ACCEPT, STAGE_AUDIO_MIMES, STAGE_TRACK_TITLE_MAX,
  stageAudioType, trackTitleFromFilename,
} from "./stageAudio.ts";

const U = "0b7a3c1e-1234-4abc-8def-0123456789ab";
const bytes = (...xs: (number | string)[]) =>
  new Uint8Array(xs.flatMap((x) => (typeof x === "string" ? [...x].map((c) => c.charCodeAt(0)) : [x])));

describe("thư viện nhạc: hàm thuần", () => {
  it("isStageAudioPath: chỉ stage-audio/{uuid}.{mp3|m4a|ogg|wav}", () => {
    for (const ext of ["mp3", "m4a", "ogg", "wav"]) expect(isStageAudioPath(`stage-audio/${U}.${ext}`)).toBe(true);
    for (const p of [`stage-audio/${U}.flac`, `stage-audio/${U}.MP3`, `stage/${U}.mp3`, `stage-audio/../${U}.mp3`, "stage-audio/x.mp3",
      `https://x.co/stage-audio/${U}.mp3`, `stage-audio/${U}.mp3?x`, null, 1]) {
      expect(isStageAudioPath(p), String(p)).toBe(false);
    }
  });

  it("stageAudioType: theo đuôi; MIME rỗng thì theo đuôi, có MIME thì phải khớp", () => {
    expect(stageAudioType("Bài hát.mp3", "audio/mpeg")).toEqual({ ext: "mp3", mime: "audio/mpeg" });
    expect(stageAudioType("a.MP3", "audio/mp3")).toEqual({ ext: "mp3", mime: "audio/mpeg" });
    expect(stageAudioType("a.mp3", "")).toEqual({ ext: "mp3", mime: "audio/mpeg" });
    expect(stageAudioType("a.m4a", "audio/x-m4a")).toEqual({ ext: "m4a", mime: "audio/mp4" });
    expect(stageAudioType("a.ogg", "audio/ogg; codecs=opus")).toEqual({ ext: "ogg", mime: "audio/ogg" });
    expect(stageAudioType("a.wav", "audio/x-wav")).toEqual({ ext: "wav", mime: "audio/wav" });
    expect(stageAudioType("a.mp3", "image/png")).toBeNull();
    expect(stageAudioType("a.mp4", "video/mp4")).toBeNull();
    expect(stageAudioType("a.flac", "audio/flac")).toBeNull();
    expect(stageAudioType("mp3", "audio/mpeg")).toBeNull();
    expect(STAGE_AUDIO_MIMES).toContain("audio/mpeg");
    expect(STAGE_AUDIO_ACCEPT).toContain(".mp3");
  });

  it("tên bài từ tên file: bỏ đuôi / thư mục, _ thành khoảng trắng, cắt 80 ký tự, rỗng → Bài hát", () => {
    expect(trackTitleFromFilename("Lac_Troi__Remix.mp3")).toBe("Lac Troi Remix");
    expect(trackTitleFromFilename("C:\\nhac\\Mùa xuân.m4a")).toBe("Mùa xuân");
    expect(trackTitleFromFilename(".mp3")).toBe("Bài hát");
    expect([...trackTitleFromFilename("ạ".repeat(200) + ".mp3")]).toHaveLength(STAGE_TRACK_TITLE_MAX);
    expect(cleanTrackTitle("  A\u202eB\u0000C  ")).toBe("A B C");
  });

  it("sniffAudio: nhận dạng từ vài byte đầu", () => {
    expect(sniffAudio(bytes("ID3", 4, 0, 0, 0, 0, 0))).toBe("mp3");
    expect(sniffAudio(bytes(0xff, 0xfb, 0x90, 0x64))).toBe("mp3");
    expect(sniffAudio(bytes(0, 0, 0, 0x20, "ftypM4A ", 0, 0))).toBe("m4a");
    expect(sniffAudio(bytes("OggS", 0, 2, 0, 0))).toBe("ogg");
    expect(sniffAudio(bytes("RIFF", 1, 2, 3, 4, "WAVEfmt "))).toBe("wav");
    expect(sniffAudio(bytes("RIFF", 1, 2, 3, 4, "AVI LIST"))).toBeNull();
    expect(sniffAudio(bytes(0x89, "PNG", 13, 10, 26, 10))).toBeNull();
    expect(sniffAudio(bytes("<!DOCTYPE html>"))).toBeNull();
    expect(sniffAudio(new Uint8Array())).toBeNull();
  });

  it("formatBytes", () => {
    expect(formatBytes(20 * 1024 * 1024)).toBe("20 MB");
    expect(formatBytes(3.45 * 1024 * 1024)).toMatch(/^3[,.]5 MB$/);
    expect(formatBytes(820 * 1024)).toBe("820 KB");
  });
});
