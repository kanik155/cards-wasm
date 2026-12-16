// カードの移動と、apply に渡す道具
import type { CardId } from "@cards/cards";
import type { Random } from "./random.ts";
import type { ApplyContext, GameEvent, GameState, RulesInfo } from "./types.ts";

export class IllegalActionError extends Error {
  override name = "IllegalActionError";
}

export class RulesError extends Error {
  override name = "RulesError";
}

export function moveCards(zones: Record<string, CardId[]>, from: string, to: string, cards: readonly CardId[]): void {
  const source = zones[from];
  const target = zones[to];
  if (!source) throw new RulesError(`Unknown zone: ${from}`);
  if (!target) throw new RulesError(`Unknown zone: ${to}`);
  for (const card of cards) {
    const index = source.indexOf(card);
    if (index < 0) throw new RulesError(`Card ${card} is not in ${from}`);
    source.splice(index, 1);
  }
  target.push(...cards);
}

// apply に渡す道具。札の移動（move）もルールのイベントも events に記録する
export function createApplyContext(state: GameState<unknown>, info: RulesInfo, random: Random, events: GameEvent[]): ApplyContext {
  return {
    ...info,
    random,
    move(from, to, cards) {
      moveCards(state.zones, from, to, cards);
      events.push({ type: "move", from, to, cards: [...cards] });
    },
    emit(event) {
      events.push(event);
    },
  };
}
