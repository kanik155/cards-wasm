import type { Action } from "@cards/engine";
import { describe, expect, it } from "vitest";
import { nextSelection, tappableCards } from "../src/game/selection.ts";

const play = (...cards: string[]): Action => ({ type: "play", cards }) as Action;
const pass: Action = { type: "pass" };

describe("札の選び方", () => {
  it("出し方が1通りに決まるときは、押した札と組になる札がまとめて選ばれる", () => {
    const actions = [play("S4", "H4", "D4"), play("SQ", "HQ", "DQ"), pass];
    expect(nextSelection(actions, [], "H4")).toEqual(["H4", "S4", "D4"]);
  });

  it("出し方が複数あるときは、押した札だけが選ばれる", () => {
    const actions = [play("S4", "H4"), play("S4", "X1"), play("H4", "X1"), pass];
    expect(nextSelection(actions, [], "S4")).toEqual(["S4"]);
    expect(nextSelection(actions, ["S4"], "H4")).toEqual(["S4", "H4"]);
  });

  it("今の選択に足せない札を押すと、その札から選び直す", () => {
    const actions = [play("S4"), play("H4"), play("S4", "H4"), play("C7"), pass];
    expect(nextSelection(actions, ["S4"], "C7")).toEqual(["C7"]);
  });

  it("どの手にも使えない札は選べない", () => {
    const actions = [play("SQ", "HQ", "DQ"), pass];
    expect(nextSelection(actions, [], "C7")).toBeNull();
    expect(nextSelection(actions, ["SQ", "HQ", "DQ"], "C7")).toBeNull();
  });

  it("選んだ札を押すとその札だけが外れる", () => {
    const actions = [play("S4", "H4", "D4"), pass];
    expect(nextSelection(actions, ["S4", "H4", "D4"], "H4")).toEqual(["S4", "D4"]);
  });

  it("押して意味のある札は、今の選択に足せる札と選び直せる札", () => {
    const actions = [play("S4"), play("S4", "H4"), play("C7"), pass];
    expect([...tappableCards(actions, ["S4"])].sort()).toEqual(["C7", "H4", "S4"]);
    expect(tappableCards([play("SQ", "HQ")], []).has("C7")).toBe(false);
  });
});
