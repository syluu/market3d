import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connectAuctionStream } from "./streamClient.ts";
import { EMPTY_AUCTION, type AuctionMessage, type AuctionPublic } from "../../../shared/auction.ts";

class FakeES {
  static last: FakeES;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(readonly url: string) { FakeES.last = this; }
  close() { this.closed = true; this.readyState = 2; }
  open() { this.readyState = 1; this.onopen?.(); }
  send(d: unknown) { this.onmessage?.({ data: JSON.stringify(d) }); }
}
const ES = FakeES as unknown as typeof EventSource;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("connectAuctionStream", () => {
  it("tin đầu (chỉ có state) thành tin update; tin sau chuyển nguyên; lần mở thứ hai gọi onResync đúng 1 lần", () => {
    const got: AuctionMessage[] = [];
    const onResync = vi.fn();
    const c = connectAuctionStream({ onMessage: (m) => got.push(m), onResync, EventSourceImpl: ES });
    const es = FakeES.last;
    es.open();
    expect(onResync).not.toHaveBeenCalled(); // lần mở đầu: không cần đồng bộ lại
    es.send({ state: EMPTY_AUCTION, seq: 5 });
    expect(got).toEqual([{ state: EMPTY_AUCTION, event: { type: "update" }, seq: 5 }]);
    const m: AuctionMessage = { state: EMPTY_AUCTION, event: { type: "update" }, seq: 6 };
    es.send(m);
    expect(got[1]).toEqual(m);
    es.onerror?.(); es.readyState = 0; // tự nối lại
    es.open();
    expect(onResync).toHaveBeenCalledTimes(1);
    es.send({ state: EMPTY_AUCTION, seq: 6 }); // tin đầu của lần nối lại cũng chỉ là update
    expect(got).toHaveLength(3);
    expect(c.mode()).toBe("sse");
    c.close();
    expect(es.closed).toBe(true);
  });

  it("lỗi trước khi mở được → đóng, chuyển sang hỏi fetchState mỗi pollMs", async () => {
    const fetchState = vi.fn(async () => {});
    const c = connectAuctionStream({ onMessage: () => {}, onResync: () => {}, EventSourceImpl: ES, fetchState, pollMs: 3000 });
    FakeES.last.onerror?.();
    expect(FakeES.last.closed).toBe(true);
    expect(c.mode()).toBe("poll");
    expect(fetchState).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3000);
    expect(fetchState).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(6000);
    expect(fetchState).toHaveBeenCalledTimes(3);
    c.close();
    await vi.advanceTimersByTimeAsync(9000);
    expect(fetchState).toHaveBeenCalledTimes(3);
  });

  it("không có EventSource (trình duyệt cũ) → hỏi định kỳ ngay", async () => {
    const fetchState = vi.fn(async () => {});
    const c = connectAuctionStream({ onMessage: () => {}, onResync: () => {}, EventSourceImpl: null, fetchState, pollMs: 1000 });
    expect(c.mode()).toBe("poll");
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchState).toHaveBeenCalledTimes(1);
    c.close();
  });

  it("CLOSED sau khi đã mở được (vd. 502 khi deploy) → chuyển sang poll", () => {
    const c = connectAuctionStream({ onMessage: () => {}, onResync: () => {}, EventSourceImpl: ES, fetchState: async () => {} });
    const es = FakeES.last;
    es.open();
    es.readyState = 2; es.onerror?.();
    expect(c.mode()).toBe("poll");
    c.close();
  });

  it("đang poll: thử mở lại SSE sau retryMs; có tin đầu thì ngừng poll và onResync", async () => {
    const fetchState = vi.fn(async () => {});
    const onResync = vi.fn();
    const c = connectAuctionStream({ onMessage: () => {}, onResync, EventSourceImpl: ES, fetchState, pollMs: 3000, retryMs: 30_000 });
    const first = FakeES.last;
    first.open(); first.readyState = 2; first.onerror?.();
    expect(c.mode()).toBe("poll");
    await vi.advanceTimersByTimeAsync(30_000);
    const probe = FakeES.last;
    expect(probe).not.toBe(first);
    probe.onerror?.(); // lần thử đầu vẫn lỗi → vẫn poll
    expect(c.mode()).toBe("poll");
    expect(probe.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    const probe2 = FakeES.last;
    expect(probe2).not.toBe(probe);
    probe2.open();
    expect(c.mode()).toBe("poll"); // mở được chưa đủ: đợi tin đầu
    probe2.send({ state: EMPTY_AUCTION, seq: 1 });
    expect(c.mode()).toBe("sse");
    expect(onResync).toHaveBeenCalledTimes(1);
    const n = fetchState.mock.calls.length;
    await vi.advanceTimersByTimeAsync(9000);
    expect(fetchState).toHaveBeenCalledTimes(n);
    c.close();
  });

  it("poll: seq đổi → tin giả update; món đang đấu chuyển sang lastResult → tin giả end", async () => {
    const lot = (id: number, status: string) => ({ id, status }) as unknown as AuctionPublic["live"];
    const s1 = { ...EMPTY_AUCTION, seq: 1, live: lot(7, "live") } as AuctionPublic;
    const s2 = { ...s1, seq: 2 } as AuctionPublic;
    const s3 = { ...EMPTY_AUCTION, seq: 3, live: null, lastResult: lot(7, "ended") } as AuctionPublic;
    const seq = [s1, s1, s2, s3];
    const onEvent = vi.fn();
    const c = connectAuctionStream({
      onMessage: () => {}, onResync: () => {}, EventSourceImpl: null, pollMs: 1000, onEvent,
      fetchState: async () => seq.shift() ?? s3,
    });
    await vi.advanceTimersByTimeAsync(1000); // s1: chưa có bản trước
    await vi.advanceTimersByTimeAsync(1000); // s1 lặp: không đổi
    expect(onEvent).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(onEvent).toHaveBeenLastCalledWith({ type: "update" }, s2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(onEvent).toHaveBeenLastCalledWith({ type: "end", lotId: 7 }, s3);
    expect(onEvent).toHaveBeenCalledTimes(2);
    c.close();
  });

  it("mở được nhưng không có tin đầu sau firstMs (proxy đệm luồng) → đóng, chuyển sang poll", async () => {
    const fetchState = vi.fn(async () => {});
    const c = connectAuctionStream({ onMessage: () => {}, onResync: () => {}, EventSourceImpl: ES, fetchState, pollMs: 3000, firstMs: 10_000 });
    const es = FakeES.last;
    es.open();
    await vi.advanceTimersByTimeAsync(9_999);
    expect(c.mode()).toBe("sse");
    await vi.advanceTimersByTimeAsync(1);
    expect(c.mode()).toBe("poll");
    expect(es.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(fetchState).toHaveBeenCalledTimes(1);
    c.close();
  });

  it("đang SSE: ping giữ luồng; im quá stallMs → poll; lần thử mở lại im thì đóng, vẫn poll", async () => {
    const got: AuctionMessage[] = [];
    const c = connectAuctionStream({
      onMessage: (m) => got.push(m), onResync: () => {}, EventSourceImpl: ES, fetchState: async () => {},
      firstMs: 10_000, stallMs: 40_000, retryMs: 30_000,
    });
    const es = FakeES.last;
    es.open();
    es.send({ state: EMPTY_AUCTION, seq: 1 });
    for (let i = 0; i < 4; i++) { await vi.advanceTimersByTimeAsync(15_000); es.send({ ping: 1 }); }
    expect(c.mode()).toBe("sse");
    expect(got).toHaveLength(1); // ping không phải tin trạng thái
    await vi.advanceTimersByTimeAsync(40_000);
    expect(c.mode()).toBe("poll");
    expect(es.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    const probe = FakeES.last;
    expect(probe).not.toBe(es);
    probe.open();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(probe.closed).toBe(true);
    expect(c.mode()).toBe("poll");
    c.close();
  });

  it("khung shout: gọi onShout, không gọi onMessage, vẫn tính là có tin", () => {
    const onMessage = vi.fn(), onShout = vi.fn();
    const c = connectAuctionStream({ onMessage, onResync: vi.fn(), onShout, EventSourceImpl: ES });
    const es = FakeES.last;
    es.open();
    const shout = { id: "x", at: 1, title: "T", body: "", url: "" };
    es.send({ shout });
    expect(onShout).toHaveBeenCalledTimes(1);
    expect(onShout).toHaveBeenCalledWith(shout);
    expect(onMessage).not.toHaveBeenCalled();
    vi.advanceTimersByTime(30_000); // dưới stallMs (40 giây) tính từ tin shout
    expect(c.mode()).toBe("sse");
    c.close();
  });
});
