import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Thống nhất chính tả: "hủy / xóa / khóa" (không dùng "huỷ / xoá / khoá") trong mọi chữ hiện cho người dùng và chú thích. */
const ROOT = join(import.meta.dirname, "..");
const DIRS = ["shared", "server", "client/src"];
const OLD = /(?<!\p{L})(huỷ|xoá|khoá)(?!\p{L})/iu;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|html|css)$/.test(name)) out.push(p);
  }
  return out;
}

describe("chính tả", () => {
  it("không còn huỷ / xoá / khoá", () => {
    const files = [...DIRS.flatMap((d) => walk(join(ROOT, d))), join(ROOT, "client/index.html")];
    const bad: string[] = [];
    for (const f of files) {
      if (f.endsWith("spelling.test.ts")) continue;
      readFileSync(f, "utf8").split("\n").forEach((line, i) => {
        if (OLD.test(line)) bad.push(`${f.slice(ROOT.length + 1)}:${i + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });
});
