import { afterEach, expect, it, vi } from "vitest";
import {
  QUALITY_KEY, SlowWatch, defaultQuality, detailOf, effectsOn, gpuName, loadQuality, lowerQuality, nextQuality, parseQuality, pixelRatioCap,
} from "./quality.ts";

afterEach(() => vi.unstubAllGlobals());

it("parseQuality: chỉ nhận high / medium / low; chưa lưu hoặc hỏng → null (tự chọn theo card đồ hoạ)", () => {
  expect(parseQuality("low")).toBe("low");
  expect(parseQuality("medium")).toBe("medium");
  expect(parseQuality("high")).toBe("high");
  expect(parseQuality(null)).toBeNull();
  expect(parseQuality("xyz")).toBeNull();
});

it("defaultQuality: card tích hợp → Vừa, vẽ bằng CPU → Thấp, card rời / không rõ → Cao", () => {
  const medium = [
    "ANGLE (Intel, Mesa Intel(R) UHD Graphics 630 (CML GT2), OpenGL ES 3.2 Mesa 25.2.8-0ubuntu0.24.04.2)",
    "ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "Intel(R) HD Graphics 4000",
    "ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "ANGLE (AMD, AMD Radeon Vega 8 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "Mali-G78", "Adreno (TM) 650", "PowerVR Rogue GE8320",
  ];
  for (const g of medium) expect(defaultQuality(g), g).toBe("medium");
  const high = [
    "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "ANGLE (AMD, AMD Radeon RX 6600 Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "Apple GPU", "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)",
  ];
  for (const g of high) expect(defaultQuality(g), g).toBe("high");
  expect(defaultQuality(null)).toBe("high");
  expect(defaultQuality("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)")).toBe("low");
  expect(defaultQuality("llvmpipe (LLVM 15.0.7, 256 bits)")).toBe("low");
  expect(defaultQuality("Microsoft Basic Render Driver")).toBe("low");
});

it("loadQuality: đã chọn thì giữ lựa chọn; chưa chọn thì tự chọn theo card đồ hoạ (không lưu)", () => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  const intel = "ANGLE (Intel, Mesa Intel(R) UHD Graphics 630 (CML GT2))";
  expect(loadQuality(intel)).toEqual({ quality: "medium", auto: true });
  expect(loadQuality(null)).toEqual({ quality: "high", auto: true });
  store.set(QUALITY_KEY, "high"); // người dùng đã chọn Cao trên máy Intel: tôn trọng
  expect(loadQuality(intel)).toEqual({ quality: "high", auto: false });
  store.set(QUALITY_KEY, "low");
  expect(loadQuality(null)).toEqual({ quality: "low", auto: false });
});

it("ba mức: nút xoay vòng Cao → Vừa → Thấp; Vừa giữ chi tiết như Cao nhưng tắt hiệu ứng, điểm ảnh ≤ 1", () => {
  expect([nextQuality("high"), nextQuality("medium"), nextQuality("low")]).toEqual(["medium", "low", "high"]);
  expect([lowerQuality("high"), lowerQuality("medium"), lowerQuality("low")]).toEqual(["medium", "low", null]);
  expect([detailOf("high"), detailOf("medium"), detailOf("low")]).toEqual(["high", "high", "low"]);
  expect([effectsOn("high"), effectsOn("medium"), effectsOn("low")]).toEqual([true, false, false]);
  expect(pixelRatioCap("high")).toBeGreaterThan(pixelRatioCap("medium"));
  expect(pixelRatioCap("medium")).toBe(1);
  expect(pixelRatioCap("medium")).toBeGreaterThan(pixelRatioCap("low"));
});

it("gpuName: đọc tên thật qua WEBGL_debug_renderer_info, không có thì RENDERER; lỗi → null", () => {
  const gl = (ext: object | null, names: Record<number, unknown>) =>
    ({ RENDERER: 1, getExtension: () => ext, getParameter: (p: number) => names[p] }) as unknown as WebGLRenderingContext;
  expect(gpuName(gl({ UNMASKED_RENDERER_WEBGL: 2 }, { 1: "WebKit WebGL", 2: "Intel UHD 630" }))).toBe("Intel UHD 630");
  expect(gpuName(gl(null, { 1: "Mali-G78" }))).toBe("Mali-G78");
  expect(gpuName(gl(null, { 1: "" }))).toBeNull();
  expect(gpuName({ getExtension: () => { throw new Error("x"); } } as unknown as WebGLRenderingContext)).toBeNull();
});

it("SlowWatch: báo một lần sau đủ số giây chậm liên tiếp; một giây mượt thì đếm lại", () => {
  const w = new SlowWatch(34, 3);
  expect(w.push(40)).toBe(false);
  expect(w.push(40)).toBe(false);
  expect(w.push(20)).toBe(false); // mượt lại → đếm lại
  expect(w.push(40)).toBe(false);
  expect(w.push(50)).toBe(false);
  expect(w.push(35)).toBe(true);
  expect(w.push(60)).toBe(false); // chỉ báo một lần
});

it("SlowWatch: đúng ngưỡng chưa tính là chậm", () => {
  const w = new SlowWatch(34, 1);
  expect(w.push(34)).toBe(false);
  expect(w.push(34.1)).toBe(true);
});
