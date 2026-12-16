// Rust で書いたルールを WASM にして、ゲームのパッケージに置く。使い方: pnpm wasm
// 置いた WASM がどの Rust のソースから作られたかを、ソースのハッシュで記録する（古いままならテストで気づける）
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sourceHash } from "./hash.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

// ゲームごとの Rust のクレートと、WASM の置き場
const GAMES = [
  { crate: "daifugo-rules", dir: "games/daifugo/rust", artifact: "daifugo_rules.wasm", out: "games/daifugo/wasm/daifugo.wasm" },
  { crate: "sevens-rules", dir: "games/sevens/rust", artifact: "sevens_rules.wasm", out: "games/sevens/wasm/sevens.wasm" },
];

for (const game of GAMES) {
  execFileSync("cargo", ["build", "-p", game.crate, "--release", "--target", "wasm32-unknown-unknown"], { cwd: root, stdio: "inherit" });
  const out = join(root, game.out);
  mkdirSync(dirname(out), { recursive: true });
  copyFileSync(join(root, "target/wasm32-unknown-unknown/release", game.artifact), out);
  writeFileSync(`${out}.source-hash`, `${sourceHash(root, game.dir)}\n`);
  console.log(`built ${game.out}`);
}
