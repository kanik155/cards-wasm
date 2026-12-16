import { createDeck } from "@cards/cards";
import { createMatch } from "@cards/engine";
import { describe, expect, it } from "vitest";
import { BOARD, handKey, sevens } from "../src/index.ts";
import { act, eventTypes, legal, PASS, play, playable, scene, SEVENS } from "./helpers.ts";

describe("setup", () => {
  it("全部の札を配り、7 を4枚とも場に並べて、♦7 を持っていた人から始める", () => {
    for (const seed of ["a", "b", "c", "d"]) {
      const match = createMatch(sevens, { seed, playerCount: 4 });
      const { zones, vars } = match.state;
      expect([...(zones[BOARD] ?? [])].sort()).toEqual([...SEVENS].sort());
      const cards = [0, 1, 2, 3].flatMap((p) => zones[handKey(p)] ?? []);
      expect(cards.length + 4).toBe(52);
      expect([...cards, ...SEVENS].sort()).toEqual(createDeck({ jokers: 0 }).sort());
      expect(cards.some((card) => card.endsWith("7"))).toBe(false);
      expect(vars.turn).toBeGreaterThanOrEqual(0);
    }
  });

  it("3人でも、7 を除いた 48 枚が手札に残る", () => {
    const match = createMatch(sevens, { seed: "deal", playerCount: 3 });
    const sizes = [0, 1, 2].map((p) => match.state.zones[handKey(p)]?.length ?? 0);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(48);
  });
});

describe("出せる札", () => {
  it("場に並んだ札の隣（同じマークで数字が1つ違う札）だけを出せ、パスはいつでもできる", () => {
    const s = scene([["S6", "S8", "S5", "H9", "DA"], ["CK"]]);
    expect(playable(s)).toEqual(["S6", "S8"]);
    expect(legal(s)).toContainEqual(PASS);
  });

  it("出した札の隣が、続けて出せるようになる", () => {
    const s = scene([["S6", "C2"], ["S5", "HK"]]);
    const after = act(s, play("S6")).scene;
    expect(after.state.vars.turn).toBe(1);
    expect(playable(after)).toEqual(["S5"]);
  });

  it("トンネルがあれば、A が出ているときに K を、K が出ているときに A を出せる", () => {
    const board = [...SEVENS, "S6", "S5", "S4", "S3", "S2", "SA"];
    expect(playable(scene([["SK", "C2"], ["H2"]], { board }))).toEqual([]);
    expect(playable(scene([["SK", "C2"], ["H2"]], { board, rules: { tunnel: true } }))).toEqual(["SK"]);
    const fromKing = [...SEVENS, "H8", "H9", "HT", "HJ", "HQ", "HK"];
    expect(playable(scene([["HA", "C2"], ["S2"]], { board: fromKing, rules: { tunnel: true } }))).toEqual(["HA"]);
  });
});

describe("パスと失格", () => {
  it("パスの回数を数え、上限を超えてパスすると失格して、手札を場に並べる", () => {
    const s = scene([["S9", "D3"], ["C8", "CQ"], ["H5", "HJ"]], { rules: { passes: 1 } });
    const once = act(s, PASS);
    expect(eventTypes(once.events)).toEqual(["pass"]);
    expect(once.scene.state.vars.passes).toEqual([1, 0, 0]);

    const again = act({ ...once.scene, state: { ...once.scene.state, vars: { ...once.scene.state.vars, turn: 0 } } }, PASS);
    expect(eventTypes(again.events)).toEqual(["pass", "out"]);
    expect(again.scene.state.vars.outs).toEqual([0]);
    expect(again.scene.state.zones[handKey(0)]).toEqual([]);
    expect(again.scene.state.zones[BOARD]).toEqual(expect.arrayContaining(["S9", "D3"]));
    expect(again.scene.state.vars.turn).toBe(1);
  });

  it("失格した人の札が離れて並ぶと、その隣にも出せる", () => {
    const s = scene([["S9", "D3"], ["ST", "S8"], ["H5", "HJ"]], { rules: { passes: 0 } });
    const out = act(s, PASS).scene;
    expect(playable(out)).toEqual(["ST", "S8"]);
  });
});

describe("ラウンドと点", () => {
  it("手札がなくなった順に上がり、残り1人になったらラウンドが終わって点が付く", () => {
    const s = scene([["S8"], ["S9"], ["H8", "CA"]], { rules: { rounds: 1 } });
    const first = act(s, play("S8"));
    expect(eventTypes(first.events)).toEqual(["play", "finish"]);
    const second = act(first.scene, play("S9"));
    expect(eventTypes(second.events)).toEqual(["play", "finish", "finish", "roundEnd", "matchEnd"]);
    expect(sevens.rules.result(second.scene.state, s.info)).toEqual({ placements: [0, 1, 2], scores: [2, 1, 0] });
  });

  it("失格した人は、上がった人より下の順位になる", () => {
    const s = scene([["S9", "D3"], ["S8"], ["H8", "CA"]], { rules: { rounds: 1, passes: 0 } });
    const out = act(s, PASS).scene;
    const end = act(out, play("S8"));
    expect(end.scene.state.vars.history).toEqual([[1, 2, 0]]);
  });

  it("次のラウンドは配り直し、7 を並べ直す", () => {
    const s = scene([["S8"], ["S9"], ["H8", "CA"]], { rules: { rounds: 2 } });
    const end = act(act(s, play("S8")).scene, play("S9"));
    expect(eventTypes(end.events)).toContain("roundStart");
    const { state } = end.scene;
    expect(state.vars.round).toBe(2);
    expect([...(state.zones[BOARD] ?? [])].sort()).toEqual([...SEVENS].sort());
    expect(state.vars.passes).toEqual([0, 0, 0]);
  });

  it("ラウンドの結果の表に、そのラウンドの点と累計の点を並べる", () => {
    const s = scene([["S8"], ["S9"], ["H8", "CA"]], { rules: { rounds: 1 }, vars: { scores: [1, 5, 0] } });
    const { events } = act(act(s, play("S8")).scene, play("S9"));
    const roundEnd = events.find((event) => event.type === "roundEnd");
    if (!roundEnd) throw new Error("roundEnd が出ていない");
    expect(sevens.rules.describeSummary?.(roundEnd, s.info)?.rows).toEqual([
      { seat: 0, cells: [{ key: "summary.points", params: { points: 2 } }, { key: "summary.total", params: { score: 3 } }] },
      { seat: 1, cells: [{ key: "summary.points", params: { points: 1 } }, { key: "summary.total", params: { score: 6 } }] },
      { seat: 2, cells: [{ key: "summary.points", params: { points: 0 } }, { key: "summary.total", params: { score: 0 } }] },
    ]);
  });
});

describe("画面の文言", () => {
  it("残りのパスの回数を案内し、もう後がないときは知らせる", () => {
    const s = scene([["S8"], ["S9"]], { rules: { passes: 2 }, vars: { passes: [1, 0] } });
    const view = { viewer: 0, playerCount: 2, zones: {}, vars: s.state.vars, universe: [] };
    expect(sevens.rules.describeDecision?.({ player: 0, kind: "play" }, view, s.info)).toEqual({ key: "decision.play", params: { left: 1 } });
    const last = { ...view, vars: { ...s.state.vars, passes: [2, 0] } };
    expect(sevens.rules.describeDecision?.({ player: 0, kind: "play" }, last, s.info)).toEqual({ key: "decision.lastPass" });
  });
});
