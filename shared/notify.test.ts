import { describe, expect, it } from "vitest";
import { parseChatWebhook } from "./notify.ts";

const OK = "https://chat.googleapis.com/v1/spaces/AAAAb12_-x/messages?key=AIzaSy-abc&token=t0k3n%3D";

describe("parseChatWebhook", () => {
  it("rỗng / null = tắt", () => {
    for (const v of [null, undefined, "", "   "]) expect(parseChatWebhook(v)).toEqual({ ok: true, value: null });
  });
  it("nhận link Incoming Webhook của Google Chat (bỏ khoảng trắng hai đầu)", () => {
    expect(parseChatWebhook(` ${OK} `)).toEqual({ ok: true, value: OK });
  });
  it("từ chối host khác, http, đường dẫn lạ (chặn SSRF)", () => {
    for (const v of [
      OK.replace("https:", "http:"),
      OK.replace("chat.googleapis.com", "chat.googleapis.com.evil.vn"),
      OK.replace("chat.googleapis.com", "127.0.0.1"),
      "https://chat.googleapis.com/v1/spaces/AAA/members?key=x",
      "https://chat.googleapis.com/v1/spaces/AAA/messages",
      "https://chat.googleapis.com@evil.vn/v1/spaces/AAA/messages?key=x",
      "https://hooks.slack.com/services/x",
      OK + " extra",
      42,
    ]) expect(parseChatWebhook(v).ok, String(v)).toBe(false);
  });
  it("giới hạn độ dài", () => {
    expect(parseChatWebhook(OK + "&p=" + "a".repeat(700)).ok).toBe(false);
  });
});
