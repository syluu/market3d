import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connectAuctionStream } from "./streamClient.ts";
import { EMPTY_AUCTION, type AuctionMessage } from "../../../shared/auction.ts";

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
});
