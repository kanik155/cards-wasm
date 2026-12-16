// エンジンのテスト用の小さなゲーム。手札を1枚ずつ場に出し、全員の手札がなくなったら終わる
import { createDeck, type CardId } from "@cards/cards";
import { parseManifest, zoneKey, type GameDefinition } from "../src/index.ts";

export interface ToyVars {
  turn: number;
}

export type ToyAction = { type: "play"; card: CardId };

export const toyManifest = {
  id: "toy",
  version: "1.0.0",
  players: { min: 2, max: 3, default: 2 },
  zones: [
    { id: "hand", owner: "each-player", visibility: "owner", layout: "hand" },
    { id: "table", owner: "table", visibility: "public", layout: "row" },
    { id: "stock", owner: "table", visibility: "hidden", layout: "pile" },
  ],
  options: [{ id: "handSize", type: "integer", min: 1, max: 5, default: 2, label: "option.handSize" }],
  effects: {},
  messages: { ja: { "option.handSize": "手札の枚数" } },
};

export const toyGame: GameDefinition<ToyVars, ToyAction> = {
  manifest: parseManifest(toyManifest),
  rules: {
    setup(ctx) {
      const deck = ctx.random.shuffle(createDeck({ jokers: 0 }));
      const handSize = Number(ctx.options["handSize"]);
      const zones: Record<string, CardId[]> = { table: [] };
      for (let player = 0; player < ctx.playerCount; player++) {
        zones[zoneKey("hand", player)] = deck.splice(0, handSize);
      }
      zones["stock"] = deck;
      return { zones, vars: { turn: 0 } };
    },
    pending(state) {
      const hand = state.zones[zoneKey("hand", state.vars.turn)] ?? [];
      return hand.length > 0 ? [{ player: state.vars.turn, kind: "play" }] : [];
    },
    legalActions(state, player) {
      if (player !== state.vars.turn) return [];
      return (state.zones[zoneKey("hand", player)] ?? []).map((card) => ({ type: "play", card }));
    },
    apply(state, player, action, ctx) {
      ctx.move(zoneKey("hand", player), "table", [action.card]);
      ctx.emit({ type: "played", player });
      state.vars.turn = (player + 1) % ctx.playerCount;
    },
    result(state, info) {
      const done = Array.from({ length: info.playerCount }, (_, p) => p).every(
        (p) => (state.zones[zoneKey("hand", p)] ?? []).length === 0,
      );
      if (!done) return null;
      const placements = Array.from({ length: info.playerCount }, (_, p) => p);
      return { placements, scores: placements.map(() => 0) };
    },
    // CPU は手札の先頭の札を出す
    search(view, player) {
      const hand = view.zones[zoneKey("hand", player)];
      const card = hand?.visible ? hand.cards[0] : undefined;
      if (!card) throw new Error(`Player ${player} has no card`);
      return { type: "play", card };
    },
  },
};
