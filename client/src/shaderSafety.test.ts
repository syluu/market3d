import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * pow(x, y) trong GLSL không xác định khi x < 0 (NVIDIA / AMD trả NaN). Một điểm NaN trong shader cộng sáng đi qua glow
 * (UnrealBloomPass) bị làm mờ lan ra cả màn hình → chớp đen / trắng toàn màn hình. Mọi pow() trong shader viết tay phải
 * kẹp cơ số không âm (max(0.0, …) / clamp(…)) hoặc cơ số là biến đã kẹp ngay trước đó.
 */
const dir = new URL("./", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));

/** Lấy đối số thứ nhất của pow( … , …) (cân ngoặc). */
function powBases(src: string): string[] {
  const out: string[] = [];
  let i = 0;
  while ((i = src.indexOf("pow(", i)) !== -1) {
    let depth = 0, j = i + 4;
    for (; j < src.length; j++) {
      const c = src[j];
      if (c === "(") depth++;
      else if (c === ")") { if (depth === 0) break; depth--; }
      else if (c === "," && depth === 0) break;
    }
    const b = src.slice(i + 4, j).trim();
    if (b) out.push(b); // "pow()" trong chú thích
    i = j;
  }
  return out;
}

describe("shader: pow() không nhận cơ số âm", () => {
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), "utf8").replace(/Math\.pow\(/g, "");
    const bases = powBases(src);
    if (!bases.length) continue;
    it(f, () => {
      for (const b of bases) {
        const safe = /^(max\(0\.0,|clamp\()/.test(b) // kẹp ngay trong pow
          || new RegExp(`float ${b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} = (max\\(0\\.0,|clamp\\()`).test(src) // biến đã kẹp
          || /^\d/.test(b);
        expect(safe, `pow(${b}, …) trong ${f}`).toBe(true);
      }
    });
  }
});
