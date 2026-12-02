import { describe, expect, it } from "vitest";
import { SupabaseImageStore } from "./imageStore.ts";

const BASE = "https://x.supabase.co";
interface Call { method: string; path: string; body: any }
type Reply = { status?: number; json: unknown };

/** fetch giả cho Storage API: ghi lại từng request, trả JSON theo hàm route. */
function fakeFetch(route: (c: Call) => Reply) {
  const calls: Call[] = [];
  const fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const c: Call = {
      method: init.method ?? "GET",
      path: url.pathname + url.search,
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(c);
    const r = route(c);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
  };
  return { calls, store: new SupabaseImageStore(BASE, "service-test-key", fetch as typeof globalThis.fetch) };
}

const ok = (json: unknown): Reply => ({ json });
const NOT_FOUND: Reply = { status: 404, json: { statusCode: "404", error: "not_found", message: "Object not found" } };

describe("SupabaseImageStore", () => {
  it("createSignedUpload: trả URL ký sẵn đầy đủ", async () => {
    const { store } = fakeFetch((c) =>
      c.method === "POST" && c.path === "/storage/v1/object/upload/sign/public-images/stalls/1/menu/a.webp"
        ? ok({ url: "/object/upload/sign/public-images/stalls/1/menu/a.webp?token=tok" })
        : NOT_FOUND);
    expect(await store.createSignedUpload("public-images", "stalls/1/menu/a.webp", { maxBytes: 100, contentType: "image/webp" }))
      .toEqual({ url: `${BASE}/storage/v1/object/upload/sign/public-images/stalls/1/menu/a.webp?token=tok` });
  });

  it("size: có file → số byte; không có → null; lỗi khác → throw", async () => {
    const { store } = fakeFetch((c) => {
      if (c.path === "/storage/v1/object/info/public-images/a.webp") return ok({ id: "1", name: "a.webp", size: 1234 });
      if (c.path === "/storage/v1/object/info/public-images/boom.webp") {
        return { status: 500, json: { statusCode: "500", error: "internal", message: "boom" } };
      }
      return NOT_FOUND;
    });
    expect(await store.size("public-images", "a.webp")).toBe(1234);
    expect(await store.size("public-images", "none.webp")).toBeNull();
    await expect(store.size("public-images", "boom.webp")).rejects.toThrow();
  });

  it("list: duyệt đệ quy các thư mục, trả đường dẫn đầy đủ", async () => {
    const tree: Record<string, unknown[]> = {
      stalls: [{ name: "1", id: null, created_at: null, metadata: null }],
      "stalls/1": [{ name: "menu", id: null, created_at: null, metadata: null }],
      "stalls/1/menu": [{ name: "a.webp", id: "f1", created_at: "2026-11-01T00:00:00Z", metadata: { size: 10 } }],
    };
    const { store } = fakeFetch((c) =>
      c.method === "POST" && c.path === "/storage/v1/object/list/public-images" ? ok(tree[c.body.prefix] ?? []) : NOT_FOUND);
    expect(await store.list("public-images", "stalls/"))
      .toEqual([{ path: "stalls/1/menu/a.webp", size: 10, createdAt: new Date("2026-11-01T00:00:00Z") }]);
  });

  it("remove: một lệnh DELETE, danh sách rỗng thì không gọi; copy sang bucket khác", async () => {
    const { store, calls } = fakeFetch(() => ok([]));
    await store.remove("public-images", []);
    expect(calls).toEqual([]);
    await store.remove("public-images", ["a.webp", "a_s.webp"]);
    await store.copy("pending", "x.webp", "public-images", "y.webp");
    expect(calls.map((c) => [c.method, c.path, c.body])).toEqual([
      ["DELETE", "/storage/v1/object/public-images", { prefixes: ["a.webp", "a_s.webp"] }],
      ["POST", "/storage/v1/object/copy", expect.objectContaining({
        bucketId: "pending", sourceKey: "x.webp", destinationKey: "y.webp", destinationBucket: "public-images",
      })],
    ]);
  });

  it("ensureBuckets: bucket có rồi thì cập nhật, chưa có thì tạo (pending: 2 MB ảnh; public-images: thêm nhạc tới 20 MB)", async () => {
    const { store, calls } = fakeFetch((c) =>
      c.method === "GET" && c.path === "/storage/v1/bucket/pending" ? NOT_FOUND : ok({ name: "x" }));
    await store.ensureBuckets();
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      "GET /storage/v1/bucket/public-images", "PUT /storage/v1/bucket/public-images",
      "GET /storage/v1/bucket/pending", "POST /storage/v1/bucket",
    ]);
    const limits = { file_size_limit: 2097152, allowed_mime_types: ["image/webp", "image/jpeg", "image/png"] };
    expect(calls[1].body).toMatchObject({ public: true, file_size_limit: 20 * 1024 * 1024 });
    expect(calls[1].body.allowed_mime_types).toEqual(expect.arrayContaining(["image/webp", "image/png", "audio/mpeg", "audio/mp4", "audio/ogg", "audio/wav"]));
    expect(calls[3].body).toMatchObject({ id: "pending", public: false, ...limits });
  });

  it("createSignedUrls: một request cho nhiều file, bỏ file lỗi; danh sách rỗng thì không gọi", async () => {
    const { store, calls } = fakeFetch((c) =>
      c.method === "POST" && c.path === "/storage/v1/object/sign/pending"
        ? ok([
            { path: "a.webp", signedURL: "/object/sign/pending/a.webp?token=t1", error: null },
            { path: "gone.webp", signedURL: null, error: "Either the object does not exist or you do not have access to it" },
          ])
        : NOT_FOUND);
    expect(await store.createSignedUrls("pending", [], 600)).toEqual(new Map());
    expect(calls).toEqual([]);
    const m = await store.createSignedUrls("pending", ["a.webp", "gone.webp"], 600);
    expect([...m]).toEqual([["a.webp", `${BASE}/storage/v1/object/sign/pending/a.webp?token=t1`]]);
    expect(calls[0].body).toEqual({ expiresIn: 600, paths: ["a.webp", "gone.webp"] });
  });

  it("readStart: GET có Range và khóa service, chỉ lấy n byte đầu; lỗi / không có file → null", async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      seen.push({ url, headers: init.headers as Record<string, string> });
      if (url.endsWith("/none.mp3")) return new Response("not found", { status: 404 });
      if (url.endsWith("/boom.mp3")) throw new Error("mạng");
      return new Response(new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9]), { status: 200 });
    };
    const store = new SupabaseImageStore(BASE, "service-test-key", fetch as typeof globalThis.fetch);
    const head = await store.readStart("public-images", "stage-audio/a b.mp3", 16);
    expect([...head!]).toEqual([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 9, 9, 9, 9, 9, 9, 9, 9]);
    expect(seen[0].url).toBe(`${BASE}/storage/v1/object/authenticated/public-images/stage-audio/a%20b.mp3`);
    expect(seen[0].headers).toMatchObject({ Range: "bytes=0-15", Authorization: "Bearer service-test-key" });
    expect(await store.readStart("public-images", "stage-audio/none.mp3", 16)).toBeNull();
    expect(await store.readStart("public-images", "stage-audio/boom.mp3", 16)).toBeNull();
  });
});
