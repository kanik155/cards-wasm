// 出し方（1枚、同じ数字の複数枚、階段）の列挙。親の番の合法手は、手札から作れる出し方すべてになる
import { createDeck, isJoker, parseCard, SUITS, type CardId, type Rank } from "@cards/cards";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Combo } from "../src/index.ts";
import { legal, scene } from "./helpers.ts";

type PlayOption = { cards: CardId[]; combo: Combo };

// 3 → 0、…、K → 10、A → 11、2 → 12
const strengthOfRank = (rank: Rank) => (rank + 10) % 13;
const JOKER_STRENGTH = 13;
const MAX_NATURAL_STRENGTH = 12;
const MIN_SEQUENCE_LENGTH = 3;

// 素直に書いた出し方の列挙。Rust の高速な実装と、出し方の中身と並び順が同じであることを確かめる基準にする
function referenceCompare(a: CardId, b: CardId): number {
  const ca = parseCard(a);
  const cb = parseCard(b);
  if (ca.kind === "joker" || cb.kind === "joker") {
    if (ca.kind === "joker" && cb.kind === "joker") return ca.index - cb.index;
    return ca.kind === "joker" ? 1 : -1;
  }
  return strengthOfRank(ca.rank) - strengthOfRank(cb.rank) || SUITS.indexOf(ca.suit) - SUITS.indexOf(cb.suit);
}

const referenceSort = (cards: readonly CardId[]) => [...cards].sort(referenceCompare);

function referenceStrength(id: CardId): number {
  const card = parseCard(id);
  return card.kind === "joker" ? JOKER_STRENGTH : strengthOfRank(card.rank);
}

function referenceCombinations<T>(items: readonly T[], size: number): T[][] {
  if (size === 0) return [[]];
  const result: T[][] = [];
  const walk = (start: number, picked: T[]): void => {
    if (picked.length === size) {
      result.push([...picked]);
      return;
    }
    for (let i = start; i <= items.length - (size - picked.length); i++) {
      picked.push(items[i] as T);
      walk(i + 1, picked);
      picked.pop();
    }
  };
  walk(0, []);
  return result;
}

function referencePlays(hand: readonly CardId[], allowSequences: boolean): PlayOption[] {
  const jokers = hand.filter(isJoker).sort();
  const byStrength = new Map<number, CardId[]>();
  for (const card of referenceSort(hand)) {
    if (isJoker(card)) continue;
    const strength = referenceStrength(card);
    byStrength.set(strength, [...(byStrength.get(strength) ?? []), card]);
  }
  const plays: PlayOption[] = [];
  for (const [strength, naturals] of byStrength) {
    for (const card of naturals) plays.push({ cards: [card], combo: { kind: "single", strength } });
  }
  if (jokers.length > 0) plays.push({ cards: [jokers[0] as CardId], combo: { kind: "single", strength: JOKER_STRENGTH } });
  for (const [strength, naturals] of byStrength) {
    for (let m = 1; m <= naturals.length; m++) {
      for (const subset of referenceCombinations(naturals, m)) {
        for (let j = 0; j <= jokers.length; j++) {
          const count = m + j;
          if (count < 2) continue;
          plays.push({ cards: referenceSort([...subset, ...jokers.slice(0, j)]), combo: { kind: "group", strength, count } });
        }
      }
    }
  }
  if (jokers.length >= 2) plays.push({ cards: [...jokers], combo: { kind: "group", strength: JOKER_STRENGTH, count: jokers.length } });
  if (allowSequences) {
    for (const suit of SUITS) {
      const owned = new Map<number, CardId>();
      for (const card of hand) {
        const parsed = parseCard(card);
        if (parsed.kind === "normal" && parsed.suit === suit) owned.set(referenceStrength(card), card);
      }
      if (owned.size === 0) continue;
      for (let low = 0; low + MIN_SEQUENCE_LENGTH - 1 <= MAX_NATURAL_STRENGTH; low++) {
        for (let length = MIN_SEQUENCE_LENGTH; low + length - 1 <= MAX_NATURAL_STRENGTH; length++) {
          const positions = Array.from({ length }, (_, i) => low + i);
          const missing = positions.filter((position) => !owned.has(position));
          if (missing.length > jokers.length) break;
          const present = positions.filter((position) => owned.has(position));
          const spare = jokers.length - missing.length;
          for (let k = 0; k <= spare; k++) {
            if (present.length - k < 1) break;
            for (const replaced of referenceCombinations(present, k)) {
              const naturals = present.filter((position) => !replaced.includes(position)).map((position) => owned.get(position) as CardId);
              plays.push({ cards: referenceSort([...naturals, ...jokers.slice(0, missing.length + k)]), combo: { kind: "sequence", low, length, suit } });
            }
          }
        }
      }
    }
  }
  return plays;
}

const DECK = createDeck({ jokers: 2 });
const handArbitrary = fc.uniqueArray(fc.constantFrom(...DECK), { maxLength: 22 }).map((cards) => fc.shuffledSubarray(cards, { minLength: cards.length }));

// 親の番に、手札 hand から出せる出し方
function leadPlays(hand: CardId[], sequences = true): PlayOption[] {
  return legal(scene([hand, []], { rules: { sequences } })).flatMap((action) =>
    action.type === "play" ? [{ cards: action.cards, combo: action.combo }] : [],
  );
}

const cardsOf = (plays: PlayOption[]) => plays.map((play) => play.cards.join(" "));

describe("出し方の列挙", () => {
  it("どの手札でも、出し方の中身と並び順が素直な実装と同じ", () => {
    fc.assert(
      fc.property(handArbitrary.chain((a) => a), fc.boolean(), (hand, sequences) => {
        expect(leadPlays(hand, sequences)).toEqual(referencePlays(hand, sequences));
      }),
      { numRuns: 300 },
    );
  });

  it("ジョーカーを含む組を、手元の札の代わりに使う出し方も含めて挙げる", () => {
    expect(cardsOf(leadPlays(["S5", "H5", "X1"])).sort()).toEqual(["H5", "H5 X1", "S5", "S5 H5", "S5 H5 X1", "S5 X1", "X1"].sort());
  });

  it("ジョーカー入りの階段は、何として出すかを区別して挙げる", () => {
    const sequences = leadPlays(["S4", "S5", "X1"]).filter((play) => play.combo.kind === "sequence");
    expect(sequences.map((play) => play.combo)).toEqual([
      { kind: "sequence", low: 0, length: 3, suit: "S" },
      { kind: "sequence", low: 1, length: 3, suit: "S" },
    ]);
  });

  it("階段は 2 から 3 へつながらない", () => {
    const sequencesOf = (hand: CardId[]) => leadPlays(hand).filter((play) => play.combo.kind === "sequence");
    expect(sequencesOf(["CA", "C2", "C3"])).toHaveLength(0);
    expect(sequencesOf(["CK", "CA", "C2"])).toHaveLength(1);
  });

  it("階段なしの設定では階段を挙げない", () => {
    expect(leadPlays(["S3", "S4", "S5"], false).some((play) => play.combo.kind === "sequence")).toBe(false);
  });

  it("ジョーカー2枚は組として出せる", () => {
    expect(leadPlays(["X1", "X2"])).toContainEqual({ cards: ["X1", "X2"], combo: { kind: "group", strength: 13, count: 2 } });
  });
});
