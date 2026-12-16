// CPU（WASM の中の ISMCTS）が、見え方だけから筋のよい手を選ぶか
import { createMatch, createRandom, legalActionsFor, playerView, resolveOptions, rulesInfo, viewOf, type GameState } from "@cards/engine";
import { describe, expect, it } from "vitest";
import { daifugo, DECK, DISCARD, FIELD, handKey, type DaifugoVars } from "../src/index.ts";
import { initialVars } from "./helpers.ts";

describe("CPU", () => {
  it("合法手のどれかを返す", () => {
    const match = createMatch(daifugo, { seed: "c", playerCount: 4 });
    const player = match.state.vars.turn;
    const view = playerView(daifugo, match, player);
    const action = daifugo.rules.search(view, player, rulesInfo(match.record), { iterations: 30 }, createRandom("a"));
    const legal = legalActionsFor(daifugo, match, player).map((a) => JSON.stringify(a));
    expect(legal).toContain(JSON.stringify(action));
  });

  it("2で上がると反則になる場面では、2を先に出して場を流してから上がる", () => {
    const state: GameState<DaifugoVars> = {
      zones: { [handKey(0)]: ["S4", "S2"], [handKey(1)]: ["H3"], [handKey(2)]: ["D3"], [FIELD]: [], [DISCARD]: [], [DECK]: [] },
      vars: initialVars(3, 0),
    };
    const info = { playerCount: 3, options: resolveOptions(daifugo.manifest, { rounds: 1 }) };
    const view = viewOf(daifugo.manifest, state, { viewer: 0, playerCount: 3, universe: ["S4", "S2", "H3", "D3"] });
    const action = daifugo.rules.search(view, 0, info, { iterations: 200 }, createRandom("s"));
    expect(action).toEqual({ type: "play", cards: ["S2"], combo: { kind: "single", strength: 12 } });
  });
});
