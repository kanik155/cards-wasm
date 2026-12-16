import { describe, expect, it } from "vitest";
import { createDeck } from "@cards/cards";
import { createMatch } from "@cards/engine";
import { daifugo, handKey } from "../src/index.ts";
import { act, eventTypes, legal, playOf, plays, scene } from "./helpers.ts";

const lead = (player: number, cards: string[], strength: number) => ({
  lead: { player, cards, combo: { kind: "single" as const, strength } },
  lastPlayer: player,
});

describe("setup", () => {
  it("全員に配り、ダイヤの3を持つ人から始める", () => {
    const match = createMatch(daifugo, { seed: "deal", playerCount: 4 });
    const sizes = [0, 1, 2, 3].map((p) => match.state.zones[handKey(p)]?.length);
    expect(sizes).toEqual([14, 13, 13, 13]);
    expect(match.state.zones[handKey(match.state.vars.turn)]).toContain("D3");
  });
});

describe("出せる手", () => {
  it("親はパスできず、何でも出せる", () => {
    const actions = legal(scene([["S3", "H3"], ["S4"], ["S5"]]));
    expect(actions.some((action) => action.type === "pass")).toBe(false);
    expect(actions).toHaveLength(3);
  });

  it("場と同じ形で強いものだけを出せる", () => {
    const s = scene([["S4", "S6", "H6"], ["S9"], ["SK"]], { field: ["D5"], vars: lead(2, ["D5"], 2) });
    expect(plays(s)).toEqual(["S6", "H6"]);
    expect(legal(s)).toContainEqual({ type: "pass" });
  });

  it("ジョーカー1枚には何も勝てず、ジョーカーは革命中も最強", () => {
    const onJoker = scene([["S2", "H2"], ["S9"], ["SK"]], { field: ["X1"], vars: lead(2, ["X1"], 13), rules: { spade3Return: false } });
    expect(plays(onJoker)).toEqual([]);
    const reversed = scene([["X1", "S6"], ["S9"], ["SK"]], { field: ["D5"], vars: { revolution: true, ...lead(2, ["D5"], 2) } });
    expect(plays(reversed)).toEqual(["X1"]);
  });

  it("階段には、同じ長さで、いちばん下の札が強い階段だけを出せる", () => {
    const run = { kind: "sequence" as const, low: 0, length: 3, suit: "D" as const };
    const s = scene([["H4", "H5", "H6", "S6", "S7", "S8", "S9"], ["C9"], ["CK"]], {
      field: ["D3", "D4", "D5"],
      vars: { lead: { player: 2, cards: ["D3", "D4", "D5"], combo: run }, lastPlayer: 2 },
    });
    expect(plays(s)).toEqual(["S6 S7 S8", "S7 S8 S9", "H4 H5 H6"]);
  });
});

describe("革命", () => {
  it("同じ数字4枚で強さが逆転し、もう一度起こすと戻る", () => {
    const s = scene([["S9", "H9", "D9", "C9", "S3"], ["S4"], ["S5"]]);
    const { scene: after, events } = act(s, playOf(s, ["S9", "H9", "D9", "C9"]));
    expect(after.state.vars.revolution).toBe(true);
    expect(eventTypes(events)).toContain("revolution");

    const again = scene([["S9", "H9", "D9", "C9", "S3"], ["S4"], ["S5"]], { vars: { revolution: true } });
    const { scene: back, events: backEvents } = act(again, playOf(again, ["S9", "H9", "D9", "C9"]));
    expect(back.state.vars.revolution).toBe(false);
    expect(eventTypes(backEvents)).toContain("counterRevolution");
  });

  it("革命中は弱い札で勝つ", () => {
    const s = scene([["S4", "S6"], ["S9"], ["SK"]], { field: ["D5"], vars: { revolution: true, ...lead(2, ["D5"], 2) } });
    expect(plays(s)).toEqual(["S4"]);
  });

  it("設定で切ると起きない", () => {
    const s = scene([["S9", "H9", "D9", "C9", "S3"], ["S4"], ["S5"]], { rules: { revolution: false } });
    expect(act(s, playOf(s, ["S9", "H9", "D9", "C9"])).scene.state.vars.revolution).toBe(false);
  });
});

describe("8切り", () => {
  it("8を出すと場が流れ、出した人からもう一度出す", () => {
    const s = scene([["S8", "S3"], ["S4"], ["S5"]]);
    const { scene: after, events } = act(s, playOf(s, ["S8"]));
    expect(eventTypes(events)).toEqual(["play", "eightCut", "fieldCleared"]);
    expect(after.state.vars.turn).toBe(0);
    expect(after.state.vars.lead).toBeNull();
    expect(after.state.zones["discard"]).toEqual(["S8"]);
  });

  it("8を含む階段でも流れる", () => {
    const s = scene([["S7", "S8", "S9", "S3"], ["S4"], ["S5"]]);
    expect(act(s, playOf(s, ["S7", "S8", "S9"], "sequence")).scene.state.vars.lead).toBeNull();
  });
});

describe("しばり", () => {
  it("同じスートが続くと、そのスートしか出せなくなる", () => {
    const s = scene([["S3", "D4"], ["S7", "HK"], ["S9", "H9", "X1"]]);
    const first = act(s, playOf(s, ["S3"])).scene;
    const second = act(first, playOf(first, ["S7"]));
    expect(eventTypes(second.events)).toContain("lock");
    expect(plays(second.scene)).toEqual(["S9", "X1"]);
  });

  it("ジョーカーを含む出し方ではしばりにならない", () => {
    const s = scene([["S3", "D4"], ["X1", "HK"], ["S9", "H9"]]);
    const first = act(s, playOf(s, ["S3"])).scene;
    expect(act(first, playOf(first, ["X1"])).scene.state.vars.lock).toBeNull();
  });

  it("しばり中も、ジョーカーはどのスートの代わりにもなる", () => {
    const pair = { kind: "group" as const, strength: 2, count: 2 };
    const s = scene([["S7", "H7", "D7", "X1"], ["C9"], ["CK"]], {
      field: ["S5", "H5"],
      vars: { lead: { player: 2, cards: ["S5", "H5"], combo: pair }, lastPlayer: 2, lock: ["S", "H"] },
    });
    expect(plays(s)).toEqual(["S7 X1", "H7 X1", "S7 H7"]);
  });
});

describe("イレブンバック", () => {
  it("J を出すと場が流れるまで強さが逆転する", () => {
    const s = scene([["SJ", "S3"], ["S4", "HK"], ["S5", "H6"]]);
    const after = act(s, playOf(s, ["SJ"])).scene;
    expect(after.state.vars.elevenBack).toBe(true);
    expect(plays(after)).toEqual(["S4"]);
    let cleared = act(after, { type: "pass" }).scene;
    cleared = act(cleared, { type: "pass" }).scene;
    expect(cleared.state.vars.elevenBack).toBe(false);
  });
});

describe("スペ3返し", () => {
  it("ジョーカー1枚にはスペードの3で勝て、場が流れて出した人が親になる", () => {
    const s = scene([["X1", "D4"], ["S3", "H5"], ["S9"]]);
    const first = act(s, playOf(s, ["X1"])).scene;
    expect(plays(first)).toEqual(["S3"]);
    const { scene: after, events } = act(first, playOf(first, ["S3"]));
    expect(eventTypes(events)).toEqual(["play", "spade3", "fieldCleared"]);
    expect(after.state.vars.turn).toBe(1);
  });

  it("設定で切ると返せない", () => {
    const s = scene([["X1", "D4"], ["S3", "H5"], ["S9"]], { rules: { spade3Return: false } });
    expect(plays(act(s, playOf(s, ["X1"])).scene)).toEqual([]);
  });
});

describe("パスと場の流れ", () => {
  it("自分以外の全員がパスすると流れ、最後に出した人が親になる", () => {
    const start = scene([["S5", "S3"], ["S4"], ["H4"]]);
    let s = act(start, playOf(start, ["S5"])).scene;
    s = act(s, { type: "pass" }).scene;
    const { scene: after, events } = act(s, { type: "pass" });
    expect(eventTypes(events)).toEqual(["pass", "fieldCleared"]);
    expect(after.state.vars.turn).toBe(0);
  });

  it("最後に出した人が上がっていたら、残り全員のパスで流れ、その次の人が親になる", () => {
    const start = scene([["SK"], ["S4", "S6"], ["H4", "H6"], ["D4", "D6"]]);
    let s = act(start, playOf(start, ["SK"])).scene;
    expect(s.state.vars.finished).toEqual([0]);
    expect(s.state.vars.turn).toBe(1);
    s = act(s, { type: "pass" }).scene;
    s = act(s, { type: "pass" }).scene;
    expect(s.state.vars.lead).not.toBeNull();
    s = act(s, { type: "pass" }).scene;
    expect(s.state.vars.lead).toBeNull();
    expect(s.state.vars.turn).toBe(1);
  });

  it("パスしても、場が流れる前に番が来れば出せる", () => {
    const start = scene([["S5", "S3"], ["S6", "S9"], ["S7", "SJ"]]);
    let s = act(start, playOf(start, ["S5"])).scene;
    s = act(s, { type: "pass" }).scene;
    s = act(s, playOf(s, ["S7"])).scene;
    s = act(s, { type: "pass" }).scene;
    expect(s.state.vars.turn).toBe(1);
    expect(plays(s)).toContain("S9");
  });
});

describe("反則上がり", () => {
  it("2で上がると最下位になる", () => {
    const s = scene([["S2"], ["S4", "H4"], ["S5", "H5"], ["S6", "H6"]]);
    const { scene: after, events } = act(s, playOf(s, ["S2"]));
    expect(eventTypes(events)).toContain("foul");
    expect(after.state.vars.losers).toEqual([0]);
    expect(after.state.vars.finished).toEqual([]);
  });

  it("革命中は3で上がると反則になり、2では反則にならない", () => {
    const three = scene([["H3"], ["S4", "H4"], ["S5", "H5"]], { vars: { revolution: true } });
    expect(act(three, playOf(three, ["H3"])).scene.state.vars.losers).toEqual([0]);
    const two = scene([["S2"], ["S4", "H4"], ["S5", "H5"]], { vars: { revolution: true } });
    expect(act(two, playOf(two, ["S2"])).scene.state.vars.finished).toEqual([0]);
  });

  it("ジョーカーと8で上がっても反則になる", () => {
    for (const card of ["X1", "H8"]) {
      const s = scene([[card], ["S4", "H4"], ["S5", "H5"]]);
      expect(act(s, playOf(s, [card])).scene.state.vars.losers).toEqual([0]);
    }
  });
});

describe("都落ち", () => {
  it("大富豪より先に誰かが上がると、大富豪はその時点で最下位になる", () => {
    const s = scene([["HK"], ["S4", "H4"], ["S5", "H5"], ["S6", "H6"]], {
      vars: { round: 2, titles: ["hinmin", "fugo", "daifugo", "daihinmin"] },
    });
    const { scene: after, events } = act(s, playOf(s, ["HK"]));
    expect(eventTypes(events)).toEqual(["play", "finish", "miyakoochi"]);
    expect(after.state.vars.losers).toEqual([2]);
    expect(after.state.vars.turn).toBe(1);
  });
});

describe("7渡しと10捨て", () => {
  const rules = { sevenPass: true, tenDiscard: true };

  it("7を出すと、出した枚数だけ次の人に札を渡す", () => {
    const s = scene([["S7", "D4", "D9"], ["S5"], ["S6"]], { rules });
    const after = act(s, playOf(s, ["S7"])).scene;
    expect(daifugo.rules.pending(after.state, after.info)).toEqual([{ player: 0, kind: "sevenPass" }]);
    expect(legal(after, 0)).toEqual([
      { type: "give", cards: ["D4"] },
      { type: "give", cards: ["D9"] },
    ]);
    const given = act(after, { type: "give", cards: ["D9"] }).scene;
    expect(given.state.zones[handKey(1)]).toEqual(["S5", "D9"]);
    expect(given.state.vars.turn).toBe(1);
  });

  it("10を出すと、出した枚数だけ札を捨てる。捨てて手札がなくなれば上がり", () => {
    const s = scene([["ST", "D4"], ["S5", "H5"], ["S6", "H6"]], { rules });
    const after = act(s, playOf(s, ["ST"])).scene;
    const { scene: done, events } = act(after, { type: "discard", cards: ["D4"] });
    expect(eventTypes(events)).toEqual(["tenDiscard", "finish"]);
    expect(done.state.vars.finished).toEqual([0]);
    expect(done.state.zones["discard"]).toEqual(["D4"]);
  });
});

describe("ラウンドとカード交換", () => {
  it("残り1人になったらラウンドが終わり、上がった順に点が付く", () => {
    const start = scene([["H3"], ["S4"], ["S5", "S6"]], { rules: { rounds: 1 } });
    let s = act(start, playOf(start, ["H3"])).scene;
    s = act(s, playOf(s, ["S4"])).scene;
    expect(s.state.vars.phase).toBe("over");
    expect(daifugo.rules.pending(s.state, s.info)).toEqual([]);
    expect(daifugo.rules.result(s.state, s.info)).toEqual({ placements: [0, 1, 2], scores: [2, 1, 0] });
  });

  it("ラウンドの結果の表に、そのラウンドの点と累計の点を並べる", () => {
    const start = scene([["H3"], ["S4"], ["S5", "S6"]], { rules: { rounds: 1 }, vars: { scores: [1, 5, 0] } });
    const first = act(start, playOf(start, ["H3"])).scene;
    const { events } = act(first, playOf(first, ["S4"]));
    const roundEnd = events.find((event) => event.type === "roundEnd");
    if (!roundEnd) throw new Error("roundEnd が出ていない");
    expect(daifugo.rules.describeSummary?.(roundEnd, start.info)).toEqual({
      title: { key: "summary.round", params: { round: 1 } },
      rows: [
        { seat: 0, cells: [{ key: "summary.points", params: { points: 2 } }, { key: "summary.total", params: { score: 3 } }] },
        { seat: 1, cells: [{ key: "summary.points", params: { points: 1 } }, { key: "summary.total", params: { score: 6 } }] },
        { seat: 2, cells: [{ key: "summary.points", params: { points: 0 } }, { key: "summary.total", params: { score: 0 } }] },
      ],
    });
  });

  it("次のラウンドは配り直し、大貧民の強い札を大富豪へ渡してから、富者が返す札を選ぶ", () => {
    // 52 枚すべてを場面に置き、配り直しで 13 枚ずつになるようにする
    const rest = createDeck({ jokers: 0 }).filter((card) => !["H3", "S4", "S5"].includes(card));
    const start = scene([["H3"], ["S4"], ["S5"], rest], { rules: { rounds: 2, jokers: 0 } });
    let s = act(start, playOf(start, ["H3"])).scene;
    s = act(s, playOf(s, ["S4"])).scene;
    const { scene: next, events } = act(s, playOf(s, ["S5"]));
    // ♠4 のあとの ♠5 なので、しばりも発動する
    expect(eventTypes(events)).toEqual([
      "play",
      "lock",
      "finish",
      "finish",
      "roundEnd",
      "roundStart",
      "tribute",
      "tribute",
    ]);

    const vars = next.state.vars;
    expect(vars.round).toBe(2);
    expect(vars.titles).toEqual(["daifugo", "fugo", "hinmin", "daihinmin"]);
    expect(vars.phase).toBe("exchange");
    expect(daifugo.rules.pending(next.state, next.info)).toEqual([
      { player: 0, kind: "exchange" },
      { player: 1, kind: "exchange" },
    ]);
    // 大富豪は 13 + 2 枚、大貧民は 13 - 2 枚になる
    expect(next.state.zones[handKey(0)]).toHaveLength(15);
    expect(next.state.zones[handKey(3)]).toHaveLength(11);

    const king = next.state.zones[handKey(0)] ?? [];
    let s2 = act(next, { type: "give", cards: king.slice(0, 2) }, 0).scene;
    const prince = s2.state.zones[handKey(1)] ?? [];
    s2 = act(s2, { type: "give", cards: prince.slice(0, 1) }, 1).scene;
    expect(s2.state.vars.phase).toBe("play");
    expect(s2.state.vars.turn).toBe(3);
    expect([0, 1, 2, 3].map((p) => s2.state.zones[handKey(p)]?.length)).toEqual([13, 13, 13, 13]);
  });

  it("全ラウンドが終わると累計点の高い順に並ぶ", () => {
    const s = scene([["H3"], ["S4"], ["S5", "S6"]], {
      rules: { rounds: 2 },
      vars: { round: 2, scores: [0, 2, 1], history: [[1, 2, 0]] },
    });
    let after = act(s, playOf(s, ["H3"])).scene;
    after = act(after, playOf(after, ["S4"])).scene;
    expect(daifugo.rules.result(after.state, after.info)).toEqual({ placements: [1, 0, 2], scores: [2, 3, 1] });
  });
});
