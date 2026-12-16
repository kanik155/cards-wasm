// 場面を直接組み立てて、ルールの動きを確かめるための補助
import type { CardId } from "@cards/cards";
import { createRandom, resolveOptions, simulateApply, type GameState, type Options, type PlayerId, type RulesInfo } from "@cards/engine";
import { BOARD, DECK, handKey, sevens, type SevensAction, type SevensVars } from "../src/index.ts";

export interface Scene {
  state: GameState<SevensVars>;
  info: RulesInfo;
}

// ラウンドの初めの値（Rust の initial_vars と同じ）
export function initialVars(playerCount: number, firstPlayer: PlayerId): SevensVars {
  return {
    phase: "play",
    round: 1,
    turn: firstPlayer,
    passes: Array.from({ length: playerCount }, () => 0),
    finished: [],
    outs: [],
    scores: Array.from({ length: playerCount }, () => 0),
    history: [],
  };
}

export const SEVENS: CardId[] = ["S7", "H7", "D7", "C7"];

// board を省くと、7 が4枚だけ並んだ場にする
export function scene(hands: CardId[][], options: { vars?: Partial<SevensVars>; board?: CardId[]; rules?: Options } = {}): Scene {
  const zones: Record<string, CardId[]> = { [BOARD]: options.board ?? SEVENS, [DECK]: [] };
  hands.forEach((hand, player) => {
    zones[handKey(player)] = hand;
  });
  return {
    state: { zones, vars: { ...initialVars(hands.length, 0), ...options.vars } },
    info: { playerCount: hands.length, options: resolveOptions(sevens.manifest, options.rules) },
  };
}

export function legal(s: Scene, player = s.state.vars.turn): SevensAction[] {
  return sevens.rules.legalActions(s.state, player, s.info);
}

// 出せる札
export function playable(s: Scene, player = s.state.vars.turn): CardId[] {
  return legal(s, player).flatMap((action) => (action.type === "play" ? action.cards : []));
}

export function act(s: Scene, action: SevensAction, player = s.state.vars.turn) {
  const result = simulateApply(sevens, s.state, player, action, createRandom("test"), s.info);
  return { scene: { state: result.state, info: s.info }, events: result.events };
}

export function play(card: CardId): SevensAction {
  return { type: "play", cards: [card] };
}

export const PASS: SevensAction = { type: "pass" };

export function eventTypes(events: readonly { type: string }[]): string[] {
  return events.map((event) => event.type).filter((type) => type !== "move");
}

// 設定をランダムに混ぜる
export function randomOptions(seed: string): Options {
  const random = createRandom(seed);
  return { rounds: 1 + random.int(3), passes: random.int(6), tunnel: random.int(2) === 1 };
}
