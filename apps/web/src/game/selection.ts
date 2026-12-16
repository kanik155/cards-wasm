// 手札の札の選び方。ゲームの中身は知らず、合法手の cards だけを見る
import type { CardId } from "@cards/cards";
import type { Action } from "@cards/engine";

export function cardsOf(action: Action): CardId[] | null {
  const cards = (action as { cards?: unknown }).cards;
  return Array.isArray(cards) ? (cards as CardId[]) : null;
}

function sameCards(a: readonly CardId[], b: readonly CardId[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((card) => set.has(card));
}

// 選んだ札とちょうど同じ札を使う手
export function matchingActions(actions: readonly Action[], selected: readonly CardId[]): Action[] {
  return actions.filter((action) => {
    const cards = cardsOf(action);
    return cards !== null && sameCards(cards, selected);
  });
}

// 今の選択に足しても、まだどれかの手になりうる札。選択済みの札は外せるように含める
export function selectableCards(actions: readonly Action[], selected: readonly CardId[]): Set<CardId> {
  const result = new Set<CardId>(selected);
  for (const action of actions) {
    const cards = cardsOf(action);
    if (!cards || !selected.every((card) => cards.includes(card))) continue;
    for (const card of cards) result.add(card);
  }
  return result;
}

// クリックして意味のある札。今の選択に足せる札と、選び直せる札（どれかの手に使える札）
export function tappableCards(actions: readonly Action[], selected: readonly CardId[]): Set<CardId> {
  const result = selectableCards(actions, selected);
  for (const card of selectableCards(actions, [])) result.add(card);
  return result;
}

// 選んだ札を含む手がどれも使う札は、まとめて選ぶ（出し方が1通りに決まるなら全部選ばれる）
function complete(actions: readonly Action[], selected: CardId[]): CardId[] {
  const candidates = actions
    .map(cardsOf)
    .filter((cards): cards is CardId[] => cards !== null && selected.every((card) => cards.includes(card)));
  const [first, ...rest] = candidates;
  if (!first) return selected;
  const common = first.filter((card) => !selected.includes(card) && rest.every((cards) => cards.includes(card)));
  return [...selected, ...common];
}

// 札をクリックしたあとの選択。どの手にも使えない札なら null
// 選択済みの札は外す。今の選択に足せる札は足し、足せない札はその札から選び直す
export function nextSelection(actions: readonly Action[], selected: readonly CardId[], card: CardId): CardId[] | null {
  if (selected.includes(card)) return selected.filter((c) => c !== card);
  if (selectableCards(actions, selected).has(card)) return complete(actions, [...selected, card]);
  if (selectableCards(actions, []).has(card)) return complete(actions, [card]);
  return null;
}
