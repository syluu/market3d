import type { ParseResult } from "./settings.ts";

/**
 * Lịch sự kiện của chợ (tab admin "Sự kiện", cài đặt `events`): mỗi sự kiện một lần (ngày cụ thể), hằng ngày hoặc các thứ
 * trong tuần, giờ bắt đầu theo giờ Việt Nam, kéo dài N phút, diễn ra ở một chỗ trong chợ (nút "Đi tới").
 * Client hiện ô "Sắp diễn ra" ở cột phải, nhắc bằng dòng chữ chạy trước 5 phút và lúc bắt đầu, và ghi lịch trên thẻ vào chợ.
 * Mọi phép tính giờ ở đây là hàm thuần (giờ server truyền vào) để test được.
 */

export const EVENT_MAX = 30;
export const EVENT_TITLE_MAX = 60;
export const EVENT_NOTE_MAX = 160;
export const EVENT_MINUTES = { min: 5, max: 720, default: 30 } as const;
/** Nhắc trước khi bắt đầu chừng này (dòng chữ chạy + khung chat). */
export const EVENT_SOON_MS = 5 * 60_000;
/** Id (client tạo khi thêm): chữ thường + số. */
export const EVENT_ID_RE = /^[a-z0-9]{1,16}$/;

export const EVENT_PLACES = [
  { id: "none", label: "Khắp chợ (không có nút Đi tới)" },
  { id: "stage", label: "Sân khấu" },
  { id: "altar", label: "Miếu Thần Tài (cạnh cổng)" },
  { id: "gate", label: "Cổng chợ" },
  { id: "donation", label: "Hòm công đức cạnh sân khấu" },
  { id: "stall", label: "Một sạp (nhập mã ô)" },
] as const;
export type EventPlace = (typeof EVENT_PLACES)[number]["id"];

export const EVENT_REPEATS = [
  { id: "once", label: "Một lần" },
  { id: "daily", label: "Hằng ngày" },
  { id: "weekly", label: "Các thứ trong tuần" },
] as const;
export type EventRepeat = (typeof EVENT_REPEATS)[number]["id"];

/** Thứ trong tuần theo Date.getUTCDay() của giờ Việt Nam: 0 = Chủ nhật. */
export const WEEKDAY_SHORT = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;
const WEEKDAY_LONG = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];

export interface MarketEvent {
  id: string;
  /** false = tạm ẩn (giữ lại để bật sau). */
  enabled: boolean;
  title: string;
  /** Dòng mô tả ngắn (có thể rỗng). */
  note: string;
  repeat: EventRepeat;
  /** "YYYY-MM-DD" (giờ Việt Nam) khi repeat = "once"; các kiểu khác để "". */
  date: string;
  /** Các thứ (0 = CN … 6 = T7) khi repeat = "weekly"; các kiểu khác để []. */
  weekdays: number[];
  /** "HH:MM" giờ Việt Nam. */
  start: string;
  minutes: number;
  place: EventPlace;
  /** Mã ô sạp ("A03") khi place = "stall"; các chỗ khác để "". */
  stall: string;
}

// ---------------------------------------------------------------------------------------------------------------------
// Kiểm tra dữ liệu admin gửi lên
// ---------------------------------------------------------------------------------------------------------------------

const BAD_CHARS = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const STALL_RE = /^[AB]\d{2}$/;

function line(v: unknown, what: string, max: number): ParseResult<string> {
  if (typeof v !== "string") return { ok: false, error: `${what} phải là chuỗi` };
  if (BAD_CHARS.test(v.replace(/[\t\n\r]/g, " "))) return { ok: false, error: `${what} có ký tự không hợp lệ` };
  const t = v.normalize("NFC").replace(/\s+/g, " ").trim();
  if ([...t].length > max) return { ok: false, error: `${what} tối đa ${max} ký tự` };
  return { ok: true, value: t };
}

/** Ngày có thật (vd. 2026-02-30 thì không). */
function realDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

function parseEvent(v: unknown, i: number): ParseResult<MarketEvent> {
  const what = `Sự kiện ${i + 1}`;
  if (!isObj(v)) return { ok: false, error: `${what} không hợp lệ` };
  const keys = ["id", "enabled", "title", "note", "repeat", "date", "weekdays", "start", "minutes", "place", "stall"];
  const bad = Object.keys(v).find((k) => !keys.includes(k));
  if (bad !== undefined) return { ok: false, error: `${what}: không có trường "${bad.slice(0, 40)}"` };
  if (typeof v.id !== "string" || !EVENT_ID_RE.test(v.id)) return { ok: false, error: `${what}: id không hợp lệ` };
  const enabled = v.enabled ?? true;
  if (typeof enabled !== "boolean") return { ok: false, error: `${what}: bật / tắt phải là true/false` };
  const title = line(v.title, `${what}: tên`, EVENT_TITLE_MAX);
  if (!title.ok) return title;
  if (!title.value) return { ok: false, error: `${what}: cần tên sự kiện` };
  const name = `Sự kiện "${title.value}"`;
  const note = line(v.note ?? "", `${name}: mô tả`, EVENT_NOTE_MAX);
  if (!note.ok) return note;
  const repeat = v.repeat;
  if (!EVENT_REPEATS.some((r) => r.id === repeat)) return { ok: false, error: `${name}: kiểu lặp lại không hợp lệ` };
  let date = "";
  let weekdays: number[] = [];
  if (repeat === "once") {
    if (typeof v.date !== "string" || !realDate(v.date)) return { ok: false, error: `${name}: cần chọn ngày diễn ra` };
    date = v.date;
  } else if (repeat === "weekly") {
    const w = v.weekdays;
    if (!Array.isArray(w) || !w.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) {
      return { ok: false, error: `${name}: thứ trong tuần không hợp lệ` };
    }
    weekdays = [...new Set(w as number[])].sort((a, b) => a - b);
    if (!weekdays.length) return { ok: false, error: `${name}: chọn ít nhất một thứ trong tuần` };
  }
  if (typeof v.start !== "string" || !TIME_RE.test(v.start)) return { ok: false, error: `${name}: giờ bắt đầu phải dạng HH:MM` };
  const minutes = v.minutes ?? EVENT_MINUTES.default;
  const { min, max } = EVENT_MINUTES;
  if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < min || minutes > max) {
    return { ok: false, error: `${name}: thời lượng phải là số nguyên ${min}–${max} phút` };
  }
  const place = v.place ?? "none";
  if (!EVENT_PLACES.some((p) => p.id === place)) return { ok: false, error: `${name}: địa điểm không hợp lệ` };
  let stall = "";
  if (place === "stall") {
    stall = typeof v.stall === "string" ? v.stall.trim().toUpperCase() : "";
    if (!STALL_RE.test(stall)) return { ok: false, error: `${name}: mã ô sạp phải dạng A03 / B12` };
  }
  return {
    ok: true,
    value: { id: v.id, enabled, title: title.value, note: note.value, repeat: repeat as EventRepeat, date, weekdays, start: v.start,
      minutes, place: place as EventPlace, stall },
  };
}

export function parseEvents(v: unknown): ParseResult<MarketEvent[]> {
  if (!Array.isArray(v)) return { ok: false, error: "Lịch sự kiện phải là mảng" };
  if (v.length > EVENT_MAX) return { ok: false, error: `Tối đa ${EVENT_MAX} sự kiện` };
  const out: MarketEvent[] = [];
  for (const [i, x] of v.entries()) {
    const r = parseEvent(x, i);
    if (!r.ok) return r;
    if (out.some((e) => e.id === r.value.id)) return { ok: false, error: `Sự kiện ${i + 1}: id bị trùng` };
    out.push(r.value);
  }
  return { ok: true, value: out };
}

// ---------------------------------------------------------------------------------------------------------------------
// Giờ diễn ra (giờ Việt Nam, UTC+7, không đổi giờ mùa hè)
// ---------------------------------------------------------------------------------------------------------------------

const VN_OFFSET = 7 * 3_600_000;
export const DAY_MS = 86_400_000;

/** Một lần diễn ra của sự kiện: [start, end) tính bằng ms (giờ server). */
export interface Occurrence { ev: MarketEvent; start: number; end: number }
export type OccurrenceStatus = "live" | "soon" | "later" | "done";

/** 00:00 giờ Việt Nam của ngày chứa t (ms UTC). */
export const vnDayStart = (t: number): number => Math.floor((t + VN_OFFSET) / DAY_MS) * DAY_MS - VN_OFFSET;
const vnParts = (t: number) => {
  const d = new Date(t + VN_OFFSET);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay(), h: d.getUTCHours(), mi: d.getUTCMinutes() };
};
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (t: number) => { const p = vnParts(t); return `${p.y}-${pad(p.mo)}-${pad(p.d)}`; };

function occursOn(ev: MarketEvent, day: number): boolean {
  if (ev.repeat === "daily") return true;
  if (ev.repeat === "weekly") return ev.weekdays.includes(vnParts(day).wd);
  return ev.date === ymd(day);
}

/** Các lần diễn ra (sự kiện đang bật) giao với [from, to), theo giờ bắt đầu. */
export function occurrencesBetween(events: readonly MarketEvent[], from: number, to: number): Occurrence[] {
  const out: Occurrence[] = [];
  // Bắt đầu từ hôm trước: sự kiện tối qua kéo dài qua nửa đêm (tối đa 12 giờ) vẫn đang diễn ra.
  for (let day = vnDayStart(from) - DAY_MS; day < to; day += DAY_MS) {
    for (const ev of events) {
      if (!ev.enabled || !occursOn(ev, day)) continue;
      const [h, m] = ev.start.split(":").map(Number);
      const start = day + h * 3_600_000 + m * 60_000;
      const end = start + ev.minutes * 60_000;
      if (end > from && start < to) out.push({ ev, start, end });
    }
  }
  return out.sort((a, b) => a.start - b.start || a.ev.title.localeCompare(b.ev.title));
}

/** Lần diễn ra đang diễn ra (bắt đầu sớm nhất) hoặc sắp tới gần nhất trong 8 ngày; không có thì null. */
export function nextOccurrence(events: readonly MarketEvent[], now: number): Occurrence | null {
  return occurrencesBetween(events, now, now + 8 * DAY_MS)[0] ?? null;
}

export function occurrenceStatus(o: Occurrence, now: number): OccurrenceStatus {
  if (now >= o.end) return "done";
  if (now >= o.start) return "live";
  return o.start - now <= EVENT_SOON_MS ? "soon" : "later";
}

/** Lịch theo ngày, từ hôm nay (kể cả các sự kiện đã xong hôm nay) tới hết `days` ngày; ngày trống bỏ qua. */
export function scheduleByDay(events: readonly MarketEvent[], now: number, days = 7): { day: number; items: Occurrence[] }[] {
  const today = vnDayStart(now);
  const all = occurrencesBetween(events, today, today + days * DAY_MS);
  const out: { day: number; items: Occurrence[] }[] = [];
  for (const o of all) {
    // Sự kiện tối qua còn kéo dài sang hôm nay: xếp vào hôm nay.
    const day = Math.max(today, vnDayStart(o.start));
    const g = out.find((x) => x.day === day);
    if (g) g.items.push(o); else out.push({ day, items: [o] });
  }
  return out;
}

/**
 * Các lời nhắc tới hạn trong (prev, now]: "soon" khi còn EVENT_SOON_MS tới giờ bắt đầu, "start" lúc bắt đầu.
 * Client gọi mỗi giây với prev = lần gọi trước, nên mỗi lời nhắc chỉ ra một lần; mới vào chợ thì không nhắc chuyện đã qua.
 */
export function dueAlerts(events: readonly MarketEvent[], prev: number, now: number): { kind: "soon" | "start"; o: Occurrence }[] {
  if (now <= prev) return [];
  const out: { kind: "soon" | "start"; o: Occurrence }[] = [];
  for (const o of occurrencesBetween(events, prev, now + EVENT_SOON_MS + 1)) {
    const soonAt = o.start - EVENT_SOON_MS;
    if (soonAt > prev && soonAt <= now) out.push({ kind: "soon", o });
    if (o.start > prev && o.start <= now) out.push({ kind: "start", o });
  }
  return out;
}

/** "20:30" giờ Việt Nam. */
export function clockVn(t: number): string {
  const p = vnParts(t);
  return `${pad(p.h)}:${pad(p.mi)}`;
}

/** "Hôm nay" / "Ngày mai" / "Thứ Bảy 14/12" cho ngày bắt đầu lúc `day` (vnDayStart). */
export function dayLabel(day: number, now: number): string {
  const diff = Math.round((day - vnDayStart(now)) / DAY_MS);
  if (diff === 0) return "Hôm nay";
  if (diff === 1) return "Ngày mai";
  const p = vnParts(day);
  return `${WEEKDAY_LONG[p.wd]} ${pad(p.d)}/${pad(p.mo)}`;
}

/** Thời gian còn lại ngắn gọn: "12'", "1g05'", "2 ngày". */
export function untilShort(ms: number): string {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  if (min < 60) return `${min}'`;
  if (min < 24 * 60) return `${Math.floor(min / 60)}g${pad(min % 60)}'`;
  return `${Math.round(min / (24 * 60))} ngày`;
}

/** Mô tả lặp lại cho admin / popup: "Hằng ngày", "T2, T4, T6", "Thứ Bảy 14/12/2026". */
export function repeatLabel(ev: MarketEvent): string {
  if (ev.repeat === "daily") return "Hằng ngày";
  if (ev.repeat === "weekly") return ev.weekdays.length === 7 ? "Hằng ngày" : ev.weekdays.map((d) => WEEKDAY_SHORT[d]).join(", ");
  const m = DATE_RE.exec(ev.date);
  if (!m) return ev.date;
  const wd = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay();
  return `${WEEKDAY_LONG[wd]} ${m[3]}/${m[2]}/${m[1]}`;
}

export const placeLabel = (ev: MarketEvent): string =>
  ev.place === "stall" ? `Sạp ${ev.stall}` : ev.place === "none" ? "Khắp chợ" : EVENT_PLACES.find((p) => p.id === ev.place)!.label;

/**
 * Dòng lịch trên thẻ vào chợ: các sự kiện còn lại hôm nay ("📅 Hôm nay: 20:00 Đấu giá · 20:30 Nhảy tập thể"), hết rồi thì
 * lần gần nhất sắp tới. Không có gì trong 7 ngày → null.
 */
export function joinLine(events: readonly MarketEvent[], now: number, max = 3): string | null {
  const today = vnDayStart(now);
  const rest = occurrencesBetween(events, now, today + DAY_MS).slice(0, max);
  if (rest.length) {
    return "📅 Hôm nay: " + rest.map((o) => (o.start <= now ? `đang diễn ra ${o.ev.title}` : `${clockVn(o.start)} ${o.ev.title}`)).join(" · ");
  }
  const next = occurrencesBetween(events, today + DAY_MS, today + 8 * DAY_MS)[0];
  return next ? `📅 Sắp tới: ${dayLabel(vnDayStart(next.start), now)} ${clockVn(next.start)} ${next.ev.title}` : null;
}
