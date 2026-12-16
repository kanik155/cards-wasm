import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["{packages,games,apps,tools}/*/test/**/*.test.ts"],
    // 対局を何十局も回すテストや QuickJS のテストは重く、マシンが混んでいると既定の 5 秒を超える
    testTimeout: 30_000,
  },
});
