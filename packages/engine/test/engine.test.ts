import { describe, expect, it } from "vitest";
import {
  applyAction,
  canonicalJson,
  checkConsistency,
  createMatch,
  createRandom,
  eventFor,
  IllegalActionError,
  legalActionsFor,
  matchResult,
  parseManifest,
  pendingDecisions,
  playerView,
  replayMatch,
  resolveOptions,
  RulesError,
  type Match,
} from "../src/index.ts";
import { toyGame, toyManifest, type ToyAction, type ToyVars } from "./toy-game.ts";

function playToEnd(match: Match<ToyVars, ToyAction>): Match<ToyVars, ToyAction> {
  let current = match;
  for (;;) {
    const [decision] = pendingDecisions(toyGame, current);
    if (!decision) return current;
    const [action] = legalActionsFor(toyGame, current, decision.player);
    if (!action) throw new Error("no legal action");
    current = applyAction(toyGame, current, decision.player, action).match;
    checkConsistency(toyGame, current);
  }
}

describe("createRandom", () => {
  it("同じシードなら同じ列を返す", () => {
    const a = createRandom("seed");
    const b = createRandom("seed");
    expect(Array.from({ length: 5 }, () => a.next())).toEqual(Array.from({ length: 5 }, () => b.next()));
  });

  it("保存した状態から続きを再現できる", () => {
    const a = createRandom("seed");
    a.next();
    const b = createRandom(a.state());
    expect(b.next()).toBe(a.next());
  });

  it("並べ替えても要素は変わらない", () => {
    const items = Array.from({ length: 54 }, (_, i) => i);
    const shuffled = createRandom("x").shuffle(items);
    expect(shuffled).not.toEqual(items);
    expect([...shuffled].sort((a, b) => a - b)).toEqual(items);
  });
});

describe("parseManifest", () => {
  it("カード置き場の ID の重複を拒否する", () => {
    const zones = [...toyManifest.zones, toyManifest.zones[0]];
    expect(() => parseManifest({ ...toyManifest, zones })).toThrow(/duplicate id/);
  });

  it("人数の範囲の矛盾を拒否する", () => {
    expect(() => parseManifest({ ...toyManifest, players: { min: 3, max: 2, default: 2 } })).toThrow();
  });

  it("知らない公開範囲を拒否する", () => {
    const zones = [{ id: "hand", owner: "each-player", visibility: "secret", layout: "hand" }];
    expect(() => parseManifest({ ...toyManifest, zones })).toThrow();
  });
});

describe("resolveOptions", () => {
  it("指定のない設定を既定値で埋める", () => {
    expect(resolveOptions(toyGame.manifest)).toEqual({ handSize: 2 });
  });

  it("宣言にない設定と範囲外の値を拒否する", () => {
    expect(() => resolveOptions(toyGame.manifest, { unknown: true })).toThrow(/Unknown option/);
    expect(() => resolveOptions(toyGame.manifest, { handSize: 9 })).toThrow();
    expect(() => resolveOptions(toyGame.manifest, { handSize: "2" })).toThrow();
  });
});

describe("createMatch", () => {
  it("人数が範囲外ならエラーにする", () => {
    expect(() => createMatch(toyGame, { seed: "s", playerCount: 4 })).toThrow();
  });

  it("宣言と違うカード置き場を作るルールを拒否する", () => {
    const broken = {
      ...toyGame,
      rules: { ...toyGame.rules, setup: () => ({ zones: { table: [] }, vars: { turn: 0 } }) },
    };
    expect(() => createMatch(broken, { seed: "s" })).toThrow(RulesError);
  });
});

describe("applyAction", () => {
  it("番でない人の手と、合法手にない手を拒否する", () => {
    const match = createMatch(toyGame, { seed: "s" });
    const [action] = legalActionsFor(toyGame, match, 0);
    if (!action) throw new Error("no legal action");
    expect(() => applyAction(toyGame, match, 1, action)).toThrow(IllegalActionError);
    expect(() => applyAction(toyGame, match, 0, { type: "play", card: "X1" })).toThrow(IllegalActionError);
  });

  it("カードを動かすと move イベントが出る", () => {
    const match = createMatch(toyGame, { seed: "s" });
    const [action] = legalActionsFor(toyGame, match, 0);
    if (!action) throw new Error("no legal action");
    const { events } = applyAction(toyGame, match, 0, action);
    expect(events).toEqual([
      { type: "move", from: "hand:0", to: "table", cards: [action.card] },
      { type: "played", player: 0 },
    ]);
  });

  it("元の対戦を書き換えない", () => {
    const match = createMatch(toyGame, { seed: "s" });
    const before = canonicalJson(match);
    const [action] = legalActionsFor(toyGame, match, 0);
    if (!action) throw new Error("no legal action");
    applyAction(toyGame, match, 0, action);
    expect(canonicalJson(match)).toBe(before);
  });
});

describe("replayMatch", () => {
  it("記録から同じ対戦を再現する", () => {
    const finished = playToEnd(createMatch(toyGame, { seed: "replay", playerCount: 3, options: { handSize: 4 } }));
    expect(matchResult(toyGame, finished)).not.toBeNull();
    const replayed = replayMatch(toyGame, finished.record);
    expect(canonicalJson(replayed)).toBe(canonicalJson(finished));
  });

  it("版の違う記録は再生しない", () => {
    const match = createMatch(toyGame, { seed: "s" });
    expect(() => replayMatch(toyGame, { ...match.record, version: "0.9.0" })).toThrow(/Record is for/);
  });
});

describe("playerView", () => {
  it("持ち主以外には手札の枚数だけを見せ、hidden は誰にも見せない", () => {
    const match = createMatch(toyGame, { seed: "s" });
    const view = playerView(toyGame, match, 0);
    expect(view.zones["hand:0"]).toEqual({ visible: true, cards: match.state.zones["hand:0"] });
    expect(view.zones["hand:1"]).toEqual({ visible: false, count: 2 });
    expect(view.zones["stock"]).toEqual({ visible: false, count: 48 });
    expect(playerView(toyGame, match, null).zones["hand:0"]).toEqual({ visible: false, count: 2 });
  });

  it("move イベントは移動元か移動先が見える人にだけカードを見せる", () => {
    const event = { type: "move", from: "hand:0", to: "hand:1", cards: ["S3"] };
    expect(eventFor(toyGame.manifest, 3, event, 0)).toEqual(event);
    expect(eventFor(toyGame.manifest, 3, event, 1)).toEqual(event);
    expect(eventFor(toyGame.manifest, 3, event, 2)).toEqual({ type: "move", from: "hand:0", to: "hand:1", count: 1 });
  });
});
