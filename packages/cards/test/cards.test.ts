import { describe, expect, it } from "vitest";
import { cardId, cardLabel, createDeck, isJoker, parseCard, rankOf, suitOf } from "../src/index.ts";

describe("createDeck", () => {
  it("52枚とジョーカーを重複なく作る", () => {
    for (const jokers of [0, 1, 2]) {
      const deck = createDeck({ jokers });
      expect(deck).toHaveLength(52 + jokers);
      expect(new Set(deck).size).toBe(deck.length);
    }
  });

  it("ジョーカーの枚数が範囲外ならエラーにする", () => {
    expect(() => createDeck({ jokers: 3 })).toThrow();
    expect(() => createDeck({ jokers: -1 })).toThrow();
  });
});

describe("parseCard", () => {
  it("ID からスートとランクを読み取る", () => {
    expect(parseCard("HT")).toEqual({ kind: "normal", id: "HT", suit: "H", rank: 10 });
    expect(suitOf("DA")).toBe("D");
    expect(rankOf("CK")).toBe(13);
    expect(cardId("S", 3)).toBe("S3");
  });

  it("ジョーカーを見分ける", () => {
    expect(isJoker("X1")).toBe(true);
    expect(isJoker("S3")).toBe(false);
    expect(suitOf("X2")).toBeNull();
  });

  it("知らない ID はエラーにする", () => {
    expect(() => parseCard("Z9")).toThrow();
    expect(() => parseCard("X3")).toThrow();
  });

  it("表示用の名前を返す", () => {
    expect(cardLabel("ST")).toBe("♠10");
    expect(cardLabel("X1")).toBe("JOKER");
  });
});
