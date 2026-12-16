// ランダムな設定と手で最後まで対戦させ、どんな局面でも崩れない性質を確かめる
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  applyAction,
  canonicalJson,
  checkConsistency,
  createMatch,
  createRandom,
  legalActionsFor,
  matchResult,
  pendingDecisions,
  replayMatch,
  type Match,
} from "@cards/engine";
import { daifugo, type DaifugoAction, type DaifugoVars } from "../src/index.ts";

// 1局の手数の上限。これを超えたら終わらないルールの不具合とみなす
const MAX_STEPS = 5000;

function playRandomly(match: Match<DaifugoVars, DaifugoAction>, choiceSeed: string) {
  const random = createRandom(choiceSeed);
  let current = match;
  for (let step = 0; step < MAX_STEPS; step++) {
    const decisions = pendingDecisions(daifugo, current);
    if (decisions.length === 0) return current;
    for (const decision of decisions) {
      const actions = legalActionsFor(daifugo, current, decision.player);
      expect(actions.length).toBeGreaterThan(0);
    }
    const decision = decisions[random.int(decisions.length)];
    if (!decision) throw new Error("unreachable");
    const actions = legalActionsFor(daifugo, current, decision.player);
    const action = actions[random.int(actions.length)];
    if (!action) throw new Error("unreachable");
    current = applyAction(daifugo, current, decision.player, action).match;
    checkConsistency(daifugo, current);
  }
  throw new Error(`Match did not end within ${MAX_STEPS} steps`);
}

const setupArbitrary = fc.record({
  seed: fc.string(),
  choiceSeed: fc.string(),
  playerCount: fc.integer({ min: 3, max: 6 }),
  options: fc.record({
    rounds: fc.integer({ min: 1, max: 3 }),
    jokers: fc.integer({ min: 0, max: 2 }),
    exchange: fc.boolean(),
    sequences: fc.boolean(),
    revolution: fc.boolean(),
    sequenceRevolution: fc.boolean(),
    eightCut: fc.boolean(),
    lock: fc.boolean(),
    elevenBack: fc.boolean(),
    spade3Return: fc.boolean(),
    miyakoochi: fc.boolean(),
    forbiddenFinish: fc.boolean(),
    sevenPass: fc.boolean(),
    tenDiscard: fc.boolean(),
  }),
});

describe("ランダムな対戦", () => {
  it("カードの総数を保ったまま必ず終わり、全員に順位が付く", () => {
    fc.assert(
      fc.property(setupArbitrary, ({ seed, choiceSeed, playerCount, options }) => {
        const finished = playRandomly(createMatch(daifugo, { seed, playerCount, options }), choiceSeed);
        const result = matchResult(daifugo, finished);
        expect(result).not.toBeNull();
        expect([...(result?.placements ?? [])].sort()).toEqual(Array.from({ length: playerCount }, (_, p) => p));
      }),
      // 判定そのものの大量のランダム対戦は Rust の中で回している（rust/tests/random_play.rs）。ここはエンジンとのつなぎ目を確かめる
      { numRuns: 15 },
    );
  });

  it("記録から再生すると同じ局面になる", () => {
    fc.assert(
      fc.property(setupArbitrary, ({ seed, choiceSeed, playerCount, options }) => {
        const finished = playRandomly(createMatch(daifugo, { seed, playerCount, options }), choiceSeed);
        expect(canonicalJson(replayMatch(daifugo, finished.record))).toBe(canonicalJson(finished));
      }),
      { numRuns: 8 },
    );
  });
});
