// トランプのカードを文字列 ID で表す。状態をそのまま JSON にでき、ログやテストでも読みやすい
// 通常のカードは「スート + ランク文字」（例: "S3"、"HT" は ♥10、"DA" は ◆A）、ジョーカーは "X1"、"X2"

export type Suit = "S" | "H" | "D" | "C";
export const SUITS: readonly Suit[] = ["S", "H", "D", "C"];

// 1 = A、11 = J、12 = Q、13 = K
export type Rank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;
export const RANKS: readonly Rank[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];

export type CardId = string;

export type Card =
  | { kind: "normal"; id: CardId; suit: Suit; rank: Rank }
  | { kind: "joker"; id: CardId; index: number };

export const MAX_JOKERS = 2;

const RANK_CHARS = "A23456789TJQK";
const SUIT_SYMBOLS: Record<Suit, string> = { S: "♠", H: "♥", D: "♦", C: "♣" };
const RANK_LABELS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;

// 表示用の記号（♠ など）と、ランクの表記（A、10、J など）
export function suitSymbol(suit: Suit): string {
  return SUIT_SYMBOLS[suit];
}

export function rankLabel(rank: Rank): string {
  return RANK_LABELS[rank - 1] as string;
}

export function cardId(suit: Suit, rank: Rank): CardId {
  return `${suit}${RANK_CHARS[rank - 1]}`;
}

export function jokerId(index: number): CardId {
  return `X${index}`;
}

// 解析はルールの判定で何度も呼ばれるので、取りうる ID を先に全部作っておく
const CARDS = new Map<CardId, Card>();
for (const suit of SUITS) {
  for (const rank of RANKS) {
    const id = cardId(suit, rank);
    CARDS.set(id, { kind: "normal", id, suit, rank });
  }
}
for (let index = 1; index <= MAX_JOKERS; index++) {
  const id = jokerId(index);
  CARDS.set(id, { kind: "joker", id, index });
}

export function parseCard(id: CardId): Card {
  const card = CARDS.get(id);
  if (!card) throw new Error(`Unknown card id: ${id}`);
  return card;
}

export function isCardId(id: string): boolean {
  return CARDS.has(id);
}

export function isJoker(id: CardId): boolean {
  return parseCard(id).kind === "joker";
}

export function suitOf(id: CardId): Suit | null {
  const card = parseCard(id);
  return card.kind === "normal" ? card.suit : null;
}

export function rankOf(id: CardId): Rank | null {
  const card = parseCard(id);
  return card.kind === "normal" ? card.rank : null;
}

// 52枚とジョーカーを、スート順・ランク順に並べて返す
export function createDeck(options: { jokers: number }): CardId[] {
  if (!Number.isInteger(options.jokers) || options.jokers < 0 || options.jokers > MAX_JOKERS) {
    throw new Error(`jokers must be an integer between 0 and ${MAX_JOKERS}: ${options.jokers}`);
  }
  const deck: CardId[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) deck.push(cardId(suit, rank));
  }
  for (let index = 1; index <= options.jokers; index++) deck.push(jokerId(index));
  return deck;
}

// ログやテストの表示用。画面の文言は各ゲームの messages で持つ
export function cardLabel(id: CardId): string {
  const card = parseCard(id);
  if (card.kind === "joker") return "JOKER";
  return `${suitSymbol(card.suit)}${rankLabel(card.rank)}`;
}
