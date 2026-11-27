import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // .worktrees/ chứa bản checkout của nhánh khác (git worktree) — không chạy test của nhánh đó ở đây.
    exclude: [...configDefaults.exclude, ".worktrees/**"],
  },
});
