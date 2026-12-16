import { parseManifest, type GameDefinition } from "@cards/engine";
import { loadWasmRules } from "@cards/wasm-host";
import { describeHooks } from "./describe.ts";
import rawManifest from "./manifest.json" with { type: "json" };
import type { SevensAction, SevensVars } from "./types.ts";

// 投稿ゲームと同じく、宣言部は検証してから使う
const manifest = parseManifest(rawManifest);

// 判定と CPU の探索は、Rust で書いた WASM（rust/ を pnpm wasm で wasm/ に置いたもの）で行う。画面の文言だけは JS
const wasmRules = await loadWasmRules<SevensVars, SevensAction>(new URL("../wasm/sevens.wasm", import.meta.url));

export const sevens: GameDefinition<SevensVars, SevensAction> = {
  manifest,
  rules: { ...wasmRules, ...describeHooks },
};

export * from "./describe.ts";
export * from "./types.ts";
