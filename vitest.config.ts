import { defineConfig } from "vitest/config";

const ignored = ["**/node_modules/**", "**/.venv/**"];

export default defineConfig({
  test: {
    projects: [
      {
        // Pure logic: runs anywhere (Linux CI).
        test: {
          name: "unit",
          include: ["packages/*/test/**/*.test.ts", "apps/*/test/**/*.test.ts"],
          exclude: [...ignored, "**/*.media.test.ts", "**/*.e2e.test.ts", "apps/web/**"],
          testTimeout: 30_000,
        },
      },
      {
        // Web components and pure UI models in a DOM.
        test: {
          name: "web",
          include: ["apps/web/test/**/*.test.{ts,tsx}", "packages/render/test/**/*.test.tsx"],
          exclude: ignored,
          environment: "jsdom",
          setupFiles: ["apps/web/test/setup.ts"],
        },
      },
      {
        // Needs the macOS media toolchain: ffmpeg 7.1+, auto-editor, `say`, VideoToolbox, mlx-whisper, Remotion.
        test: {
          name: "media",
          include: ["packages/*/test/**/*.media.test.ts"],
          exclude: ignored,
          testTimeout: 300_000,
        },
      },
      {
        test: {
          name: "e2e",
          include: ["**/*.e2e.test.ts"],
          exclude: ignored,
          testTimeout: 900_000,
        },
      },
    ],
  },
});
