import { afterEach, describe, expect, it } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { AuctionStream } from "./stream.ts";
import type { AuctionMessage, AuctionPublic } from "../../shared/auction.ts";
import type { ShoutMsg } from "../../shared/shout.ts";

const state = { seq: 7, live: null } as unknown as AuctionPublic;

function setup(o: { maxPerIp?: number; state?: () => Promise<AuctionPublic> } = {}) {
  const listeners = new Set<(m: AuctionMessage) => void>();
  const shoutListeners = new Set<(m: ShoutMsg) => void>();
  const stream = new AuctionStream({
    shouts: (fn) => { shoutListeners.add(fn); return () => { shoutListeners.delete(fn); }; },
    state: o.state ?? (async () => state),
    subscribe: (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    maxPerIp: o.maxPerIp,
    pingMs: 50,
  });
  const app = express();
  app.get("/api/auctions/stream", stream.handler(0));
  return new Promise<{ url: string; stream: AuctionStream; listeners: typeof listeners; shoutListeners: typeof shoutListeners }>((resolve) => {
    server = app.listen(0, () => resolve({ url: `http://127.0.0.1:${(server!.address() as AddressInfo).port}/api/auctions/stream`, stream, listeners, shoutListeners }));
  });
}

let server: Server | undefined;
afterEach(() => new Promise<void>((r) => { server?.closeAllConnections(); server ? server.close(() => r()) : r(); server = undefined; }));

async function readUntil(reader: ReadableStreamDefaultReader<Uint8Array>, re: RegExp) {
  const dec = new TextDecoder();
  let buf = "";
  while (!re.test(buf)) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value);
  }
  return buf;
}
const until = async (f: () => boolean) => { for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 10)); };

describe("AuctionStream", () => {
  it("đệm đầu, gửi state ngay, chuyển tin, ping (dạng data); đóng thì hủy đăng ký", async () => {
    const { url, stream, listeners } = await setup();
    const ac = new AbortController();
    const res = await fetch(url, { signal: ac.signal });
    expect(res.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
    expect(res.headers.get("x-accel-buffering")).toBe("no");
    const reader = res.body!.getReader();
    const head = await readUntil(reader, /data: .*\n\n/);
    expect(head).toMatch(/^: {2048}\n\n/); // dòng chú thích dài đẩy qua proxy
    expect(head.slice(2051)).toBe(`data: ${JSON.stringify({ state, seq: 7 })}\n\n`);
    expect(stream.size).toBe(1);
    const msg = { state, event: { type: "x" }, seq: 8 } as unknown as AuctionMessage;
    [...listeners].forEach((f) => f(msg));
    expect(await readUntil(reader, /\n\n/)).toContain(`data: ${JSON.stringify(msg)}\n\n`);
    expect(await readUntil(reader, /data: \{"ping":1\}\n\n/)).toContain(`data: {"ping":1}`);
    ac.abort();
    await until(() => stream.size === 0);
    expect(stream.size).toBe(0);
    expect(listeners.size).toBe(0);
  });

  it("shout: chuyển tin dạng { shout }, đóng kết nối thì hủy đăng ký", async () => {
    const { url, stream, shoutListeners } = await setup();
    const ac = new AbortController();
    const res = await fetch(url, { signal: ac.signal });
    const reader = res.body!.getReader();
    await readUntil(reader, /data: .*\n\n/);
    expect(shoutListeners.size).toBe(1);
    const shout: ShoutMsg = { id: "s1", at: 1, title: "Đấu giá", body: "Bắt đầu rồi", url: "/auction" };
    [...shoutListeners].forEach((f) => f(shout));
    expect(await readUntil(reader, /"shout"/)).toContain(`data: ${JSON.stringify({ shout })}\n\n`);
    ac.abort();
    await until(() => stream.size === 0);
    expect(shoutListeners.size).toBe(0);
  });

  it("vượt maxPerIp → 503 JSON", async () => {
    const { url } = await setup({ maxPerIp: 1 });
    const ac = new AbortController();
    await fetch(url, { signal: ac.signal });
    const res = await fetch(url);
    expect(res.status).toBe(503);
    expect(await res.json()).toHaveProperty("error");
    ac.abort();
  });

  it("state() lỗi → đóng kết nối, không giữ chỗ / listener", async () => {
    const { url, stream, listeners } = await setup({ state: async () => { throw new Error("db"); } });
    const res = await fetch(url);
    await res.text().catch(() => "");
    await until(() => stream.size === 0);
    expect(stream.size).toBe(0);
    expect(listeners.size).toBe(0);
  });

  it("tin phát trong lúc state() đang đọc không bị mất (chỉ gửi tin có seq mới hơn state)", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const { url, listeners } = await setup({ state: async () => { await gate; return { ...state, seq: 7 } as AuctionPublic; } });
    const ac = new AbortController();
    const pending = fetch(url, { signal: ac.signal });
    await until(() => listeners.size === 1);
    const mk = (seq: number) => ({ state, event: { type: "x" }, seq }) as unknown as AuctionMessage;
    [...listeners].forEach((f) => { f(mk(7)); f(mk(8)); });
    release();
    const reader = (await pending).body!.getReader();
    const got = await readUntil(reader, /"seq":8\}\n\n/);
    expect(got).toContain(`data: ${JSON.stringify({ state: { ...state, seq: 7 }, seq: 7 })}\n\n`);
    expect(got).toContain(`data: ${JSON.stringify(mk(8))}\n\n`);
    expect(got).not.toContain(`data: ${JSON.stringify(mk(7))}\n\n`);
    ac.abort();
  });
});
