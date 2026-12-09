import { describe, expect, it } from "vitest";
import {
  clockVn, dayLabel, dueAlerts, EVENT_MAX, joinLine, nextOccurrence, occurrencesBetween, occurrenceStatus, parseEvents, repeatLabel,
  scheduleByDay, untilShort, vnDayStart, type MarketEvent,
} from "./events.ts";
import { parseSettingsPatch, publicSettings, DEFAULT_SETTINGS } from "./settings.ts";

/** Giờ Việt Nam → ms: vn("2026-12-12T20:30") (thứ Bảy). */
const vn = (s: string) => Date.parse(s + ":00+07:00");
const ev = (p: Partial<MarketEvent>): MarketEvent => ({
  id: "e1", enabled: true, title: "Nhảy tập thể", note: "", repeat: "daily", date: "", weekdays: [], start: "20:30", minutes: 30,
  place: "stage", stall: "", ...p,
});

describe("parseEvents", () => {
  it("chuẩn hóa sự kiện hợp lệ", () => {
    const r = parseEvents([
      { id: "a1", title: "  Giờ  vàng ", repeat: "weekly", weekdays: [6, 0, 6], start: "21:00", minutes: 60, place: "stall", stall: " a03 " },
      { id: "a2", title: "Đêm nhạc", repeat: "once", date: "2026-12-24", start: "19:00", place: "stage" },
    ]);
    expect(r).toEqual({ ok: true, value: [
      { id: "a1", enabled: true, title: "Giờ vàng", note: "", repeat: "weekly", date: "", weekdays: [0, 6], start: "21:00", minutes: 60, place: "stall", stall: "A03" },
      { id: "a2", enabled: true, title: "Đêm nhạc", note: "", repeat: "once", date: "2026-12-24", weekdays: [], start: "19:00", minutes: 30, place: "stage", stall: "" },
    ] });
  });

  it.each([
    [[{ id: "a", title: "", repeat: "daily", start: "20:00" }], "cần tên"],
    [[{ id: "a", title: "X", repeat: "daily", start: "24:00" }], "HH:MM"],
    [[{ id: "a", title: "X", repeat: "once", date: "2026-02-30", start: "20:00" }], "chọn ngày"],
    [[{ id: "a", title: "X", repeat: "weekly", weekdays: [], start: "20:00" }], "ít nhất một thứ"],
    [[{ id: "a", title: "X", repeat: "daily", start: "20:00", minutes: 1 }], "thời lượng"],
    [[{ id: "a", title: "X", repeat: "daily", start: "20:00", place: "stall", stall: "C1" }], "mã ô sạp"],
    [[{ id: "a", title: "X", repeat: "daily", start: "20:00", place: "moon" }], "địa điểm"],
    [[{ id: "a", title: "X", repeat: "daily", start: "20:00", extra: 1 }], "không có trường"],
    [[{ id: "a", title: "X", repeat: "daily", start: "20:00" }, { id: "a", title: "Y", repeat: "daily", start: "21:00" }], "trùng"],
    [Array.from({ length: EVENT_MAX + 1 }, (_, i) => ({ id: "a" + i, title: "X", repeat: "daily", start: "20:00" })), "Tối đa"],
  ])("từ chối dữ liệu sai %#", (v, msg) => {
    const r = parseEvents(v);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(msg);
  });

  it("là cài đặt công khai, mặc định rỗng", () => {
    expect(DEFAULT_SETTINGS.events).toEqual([]);
    expect(publicSettings(DEFAULT_SETTINGS).events).toEqual([]);
    expect(parseSettingsPatch({ events: [{ id: "x", title: "X", repeat: "daily", start: "20:00" }] }).ok).toBe(true);
  });
});

describe("giờ diễn ra (giờ Việt Nam)", () => {
  const sat = vn("2026-12-12T12:00"); // thứ Bảy

  it("ngày Việt Nam bắt đầu lúc 00:00 +07", () => {
    expect(vnDayStart(vn("2026-12-12T00:30"))).toBe(vn("2026-12-12T00:00"));
    expect(vnDayStart(vn("2026-12-11T23:59"))).toBe(vn("2026-12-11T00:00"));
    expect(clockVn(vn("2026-12-12T07:05"))).toBe("07:05");
  });

  it("hằng ngày, một lần, các thứ trong tuần", () => {
    const list = [
      ev({ id: "d", title: "D", start: "20:30" }),
      ev({ id: "o", title: "O", repeat: "once", date: "2026-12-13", start: "09:00" }),
      ev({ id: "w", title: "W", repeat: "weekly", weekdays: [1], start: "18:00" }), // thứ Hai
      ev({ id: "off", title: "Off", enabled: false }),
    ];
    const got = occurrencesBetween(list, sat, sat + 3 * 86_400_000).map((o) => `${o.ev.id}@${new Date(o.start).toISOString()}`);
    expect(got).toEqual([
      `d@${new Date(vn("2026-12-12T20:30")).toISOString()}`,
      `o@${new Date(vn("2026-12-13T09:00")).toISOString()}`,
      `d@${new Date(vn("2026-12-13T20:30")).toISOString()}`,
      `w@${new Date(vn("2026-12-14T18:00")).toISOString()}`,
      `d@${new Date(vn("2026-12-14T20:30")).toISOString()}`,
    ]);
  });

  it("sự kiện qua nửa đêm vẫn đang diễn ra sáng hôm sau", () => {
    const late = [ev({ start: "23:30", minutes: 120 })];
    const now = vn("2026-12-13T00:45");
    const o = nextOccurrence(late, now)!;
    expect(o.start).toBe(vn("2026-12-12T23:30"));
    expect(occurrenceStatus(o, now)).toBe("live");
    expect(scheduleByDay(late, now)[0].day).toBe(vn("2026-12-13T00:00"));
  });

  it("trạng thái: sắp (≤ 5 phút), đang diễn ra, đã xong", () => {
    const o = occurrencesBetween([ev({})], sat, sat + 86_400_000)[0];
    expect(occurrenceStatus(o, vn("2026-12-12T20:00"))).toBe("later");
    expect(occurrenceStatus(o, vn("2026-12-12T20:26"))).toBe("soon");
    expect(occurrenceStatus(o, vn("2026-12-12T20:30"))).toBe("live");
    expect(occurrenceStatus(o, vn("2026-12-12T21:00"))).toBe("done");
  });

  it("lịch theo ngày giữ cả sự kiện đã xong hôm nay", () => {
    const g = scheduleByDay([ev({ start: "09:00" })], vn("2026-12-12T15:00"), 2);
    expect(g.map((x) => x.day)).toEqual([vn("2026-12-12T00:00"), vn("2026-12-13T00:00")]);
    expect(dayLabel(g[0].day, sat)).toBe("Hôm nay");
    expect(dayLabel(g[1].day, sat)).toBe("Ngày mai");
    expect(dayLabel(vn("2026-12-14T00:00"), sat)).toBe("Thứ Hai 14/12");
  });

  it("nhắc trước 5 phút và lúc bắt đầu, mỗi lời nhắc một lần", () => {
    const list = [ev({})];
    const t = (s: string) => Date.parse("2026-12-12T" + s + "+07:00");
    expect(dueAlerts(list, t("20:24:59"), t("20:25:00")).map((a) => a.kind)).toEqual(["soon"]);
    expect(dueAlerts(list, t("20:25:00"), t("20:25:01"))).toEqual([]);
    expect(dueAlerts(list, t("20:29:59"), t("20:30:00")).map((a) => a.kind)).toEqual(["start"]);
    // Máy ngủ một lúc rồi chạy lại: vẫn ra cả hai, theo thứ tự.
    expect(dueAlerts(list, t("20:20:00"), t("20:31:00")).map((a) => a.kind)).toEqual(["soon", "start"]);
    expect(dueAlerts(list, t("20:31:00"), t("20:31:00"))).toEqual([]);
  });

  it("dòng lịch trên thẻ vào chợ", () => {
    const list = [ev({ id: "a", title: "Đấu giá", start: "20:00" }), ev({ id: "b", title: "Nhảy tập thể", start: "20:30" })];
    expect(joinLine(list, vn("2026-12-12T19:00"))).toBe("📅 Hôm nay: 20:00 Đấu giá · 20:30 Nhảy tập thể");
    expect(joinLine(list, vn("2026-12-12T20:10"))).toBe("📅 Hôm nay: đang diễn ra Đấu giá · 20:30 Nhảy tập thể");
    expect(joinLine(list, vn("2026-12-12T22:00"))).toBe("📅 Sắp tới: Ngày mai 20:00 Đấu giá");
    expect(joinLine([], sat)).toBeNull();
  });

  it("nhãn ngắn", () => {
    expect(untilShort(12 * 60_000)).toBe("12'");
    expect(untilShort(65 * 60_000)).toBe("1g05'");
    expect(untilShort(2 * 86_400_000)).toBe("2 ngày");
    expect(repeatLabel(ev({ repeat: "weekly", weekdays: [2, 4, 6] }))).toBe("T3, T5, T7");
    expect(repeatLabel(ev({ repeat: "once", date: "2026-12-24" }))).toBe("Thứ Năm 24/12/2026");
  });
});
