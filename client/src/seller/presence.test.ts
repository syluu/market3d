import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SELLER_ONLINE_TTL_MS, SELLER_PING_MS } from "../../../shared/config.ts";
import { PING_MIN_GAP_MS, startPresencePing, type VisibilityDoc } from "./presence.ts";

function fakeDoc() {
  const fns = new Set<() => void>();
  const doc: VisibilityDoc & { set(v: DocumentVisibilityState): void; listeners: number } = {
    visibilityState: "visible",
    addEventListener: (_t, fn) => { fns.add(fn); },
    removeEventListener: (_t, fn) => { fns.delete(fn); },
    set(v) { this.visibilityState = v; for (const f of fns) f(); },
    get listeners() { return fns.size; },
  };
  return doc;
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("startPresencePing", () => {
  it("ping ngay khi mở, rồi mỗi 30 s; bỏ lỡ một lần vẫn còn trong hạn 75 s", () => {
    const send = vi.fn(() => Promise.resolve());
    const doc = fakeDoc();
    const stop = startPresencePing({ send, doc, now: () => Date.now() });
    expect(send).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(SELLER_PING_MS * 3);
    expect(send).toHaveBeenCalledTimes(4);
    expect(SELLER_PING_MS * 2).toBeLessThan(SELLER_ONLINE_TTL_MS);
    stop();
    vi.advanceTimersByTime(SELLER_PING_MS * 3);
    expect(send).toHaveBeenCalledTimes(4);
    expect(doc.listeners).toBe(0);
  });

  it("tab ẩn thì thôi ping; hiện lại thì ping ngay (nhưng không dày hơn 10 s một lần)", () => {
    const send = vi.fn(() => Promise.resolve());
    const doc = fakeDoc();
    startPresencePing({ send, doc, now: () => Date.now() });
    doc.set("hidden");
    vi.advanceTimersByTime(SELLER_PING_MS * 4);
    expect(send).toHaveBeenCalledTimes(1);
    doc.set("visible");
    expect(send).toHaveBeenCalledTimes(2);
    doc.set("hidden"); doc.set("visible"); // chuyển tab liên tục
    expect(send).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(PING_MIN_GAP_MS);
    doc.set("hidden"); doc.set("visible");
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("lỗi mạng không ném ra ngoài, nhịp sau vẫn ping", async () => {
    const send = vi.fn(() => Promise.reject(new Error("offline")));
    startPresencePing({ send, doc: fakeDoc(), now: () => Date.now() });
    await Promise.resolve();
    vi.advanceTimersByTime(SELLER_PING_MS);
    expect(send).toHaveBeenCalledTimes(2);
  });
});
