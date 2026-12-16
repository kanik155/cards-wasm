// WASM の元になる Rust のソース（共通部品とゲームのクレート、Cargo の設定）のハッシュ。ゲームごとに求める
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// テストや計測用のプログラム（tests、examples）は WASM の中身に関係しないので含めない
const COMMON_SOURCES = ["Cargo.toml", "Cargo.lock", "crates/cards-sdk/Cargo.toml", "crates/cards-sdk/src"];

function files(root: string, path: string): string[] {
  const full = join(root, path);
  if (statSync(full).isFile()) return [path];
  return readdirSync(full)
    .filter((name) => name !== "target")
    .flatMap((name) => files(root, join(path, name)));
}

// crate はゲームのクレートの場所（"games/daifugo/rust" など）
export function sourceHash(root: string, crate: string): string {
  const hash = createHash("sha256");
  const sources = [...COMMON_SOURCES, `${crate}/Cargo.toml`, `${crate}/src`];
  for (const path of sources.flatMap((source) => files(root, source)).sort()) {
    hash.update(relative(root, join(root, path)).split("\\").join("/"));
    hash.update("\0");
    hash.update(readFileSync(join(root, path)));
    hash.update("\0");
  }
  return hash.digest("hex");
}
