// ルールと CPU の動きが意図せず変わっていないかを、記録しておいた結果（golden/ の JSON）と比べて確かめる
// 共通部品（cards-sdk）を直したときに、大富豪の配り方、判定、CPU の手が変わらないことを守る
// ルールを意図して変えたときは pnpm test -- -u で記録を作り直し、manifest.json の version を上げる
import {
  applyAction,
  canonicalJson,
  createMatch,
  createRandom,
  legalActionsFor,
  matchResult,
  pendingDecisions,
  playerView,
  rulesInfo,
} from "@cards/engine";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { sourceHash } from "../../../tools/wasm/hash.ts";
import { daifugo } from "../src/index.ts";
import { randomOptions } from "./helpers.ts";

// 1行に1つずつ並べた JSON。変わったときに、どの対局が変わったかを差分で読めるようにする
function jsonLines(items: readonly unknown[]): string {
  return `[\n${items.map((item) => JSON.stringify(item)).join(",\n")}\n]\n`;
}

describe("ゴールデン", () => {
  it("置いてある WASM は、今の Rust のソースから作ったもの（違えば pnpm wasm を実行する）", () => {
    const root = fileURLToPath(new URL("../../..", import.meta.url));
    const recorded = readFileSync(new URL("../wasm/daifugo.wasm.source-hash", import.meta.url), "utf8").trim();
    expect(recorded).toBe(sourceHash(root, "games/daifugo/rust"));
  });

  it("ルールを混ぜた対局で、毎手の局面、イベント、決める人、合法手、乱数が記録と同じ", async () => {
    const games = [];
    for (let game = 0; game < 40; game++) {
      const setup = { seed: `golden-${game}`, playerCount: 3 + (game % 4), options: randomOptions(`golden-options-${game}`) };
      let match = createMatch(daifugo, setup);
      const random = createRandom(`golden-moves-${game}`);
      // 1手ごとの中身は数が多いので、まとめてハッシュにして記録する
      const digest = createHash("sha256").update(canonicalJson(match.state));
      let steps = 0;
      for (;;) {
        const pending = pendingDecisions(daifugo, match);
        const decision = pending[random.int(Math.max(1, pending.length))];
        if (!decision) break;
        const legal = legalActionsFor(daifugo, match, decision.player);
        const action = legal[random.int(legal.length)];
        if (!action) throw new Error("no legal action");
        const next = applyAction(daifugo, match, decision.player, action);
        digest.update(canonicalJson([pending, legal, next.events, next.match.state, next.match.rng]));
        match = next.match;
        steps++;
      }
      games.push({ ...setup, steps, result: matchResult(daifugo, match), digest: digest.digest("hex").slice(0, 16) });
    }
    await expect(jsonLines(games)).toMatchFileSnapshot("./golden/matches.json");
  }, 120_000);

  it("CPU は同じ局面と同じ乱数から、記録と同じ手を選び、乱数も同じだけ進める", async () => {
    const choices = [];
    for (let game = 0; game < 6; game++) {
      const setup = { seed: `golden-cpu-${game}`, playerCount: 3 + (game % 4), options: randomOptions(`golden-cpu-options-${game}`) };
      let match = createMatch(daifugo, setup);
      const random = createRandom(`golden-cpu-moves-${game}`);
      for (let step = 0; step < 120; step++) {
        const decision = pendingDecisions(daifugo, match)[0];
        if (!decision) break;
        if (step % 5 === 0) {
          const iterations = step % 15 === 0 ? 200 : 20;
          const cpuRandom = createRandom(`${setup.seed}:${step}`);
          const view = playerView(daifugo, match, decision.player);
          const action = daifugo.rules.search(view, decision.player, rulesInfo(match.record), { iterations }, cpuRandom);
          choices.push({ game, step, iterations, action, rng: cpuRandom.state() });
        }
        const legal = legalActionsFor(daifugo, match, decision.player);
        const action = legal[random.int(legal.length)];
        if (!action) break;
        match = applyAction(daifugo, match, decision.player, action).match;
      }
    }
    expect(choices.length).toBeGreaterThan(80);
    await expect(jsonLines(choices)).toMatchFileSnapshot("./golden/cpu.json");
  }, 120_000);
});
