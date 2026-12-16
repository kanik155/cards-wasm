// 場面を直接組み立てて、ルールの動きを確かめるための補助
import type { CardId } from "@cards/cards";
import { createRandom, resolveOptions, simulateApply, type GameState, type Options, type PlayerId, type RulesInfo } from "@cards/engine";
import { daifugo, DECK, DISCARD, FIELD, handKey, type DaifugoAction, type DaifugoVars } from "../src/index.ts";

// ラウンドの初めの値（Rust の initial_vars と同じ）
export function initialVars(playerCount: number, firstPlayer: PlayerId): DaifugoVars {
  return {
    phase: "play",
    round: 1,
    turn: firstPlayer,
    lead: null,
    lastPlayer: null,
    passCount: 0,
    lock: null,
    revolution: false,
    elevenBack: false,
    finished: [],
    losers: [],
    exchanges: [],
    tasks: [],
    afterTasks: null,
    titles: Array.from({ length: playerCount }, () => null),
    scores: Array.from({ length: playerCount }, () => 0),
    history: [],
  };
}

export interface Scene {
  state: GameState<DaifugoVars>;
  info: RulesInfo;
}

export function scene(
  hands: CardId[][],
  options: { vars?: Partial<DaifugoVars>; field?: CardId[]; discard?: CardId[]; rules?: Options } = {},
): Scene {
  const zones: Record<string, CardId[]> = {
    [FIELD]: options.field ?? [],
    [DISCARD]: options.discard ?? [],
    [DECK]: [],
  };
  hands.forEach((hand, player) => {
    zones[handKey(player)] = hand;
  });
  return {
    state: { zones, vars: { ...initialVars(hands.length, 0), ...options.vars } },
    info: { playerCount: hands.length, options: resolveOptions(daifugo.manifest, options.rules) },
  };
}

export function legal(s: Scene, player = s.state.vars.turn): DaifugoAction[] {
  return daifugo.rules.legalActions(s.state, player, s.info);
}

export function plays(s: Scene, player = s.state.vars.turn): string[] {
  return legal(s, player).flatMap((action) => (action.type === "play" ? [action.cards.join(" ")] : []));
}

// 指定の札で出す合法手を探す。同じ札で複数の出し方があるときは kind でしぼる
export function playOf(s: Scene, cards: CardId[], kind?: string): DaifugoAction {
  const key = [...cards].sort().join(",");
  const found = legal(s).find(
    (action) =>
      action.type === "play" &&
      [...action.cards].sort().join(",") === key &&
      (kind === undefined || action.combo.kind === kind),
  );
  if (!found) throw new Error(`Not a legal play: ${cards.join(" ")}`);
  return found;
}

export function act(s: Scene, action: DaifugoAction, player?: number) {
  const actor = player ?? daifugo.rules.pending(s.state, s.info)[0]?.player ?? s.state.vars.turn;
  const result = simulateApply(daifugo, s.state, actor, action, createRandom("test"), s.info);
  return { scene: { state: result.state, info: s.info }, events: result.events };
}

export function eventTypes(events: readonly { type: string }[]): string[] {
  return events.map((event) => event.type).filter((type) => type !== "move");
}

// 真偽のルールをランダムに混ぜた設定
export function randomOptions(seed: string): Options {
  const random = createRandom(seed);
  const options: Options = { rounds: 1 + random.int(3), jokers: random.int(3) };
  for (const option of daifugo.manifest.options) {
    if (option.type === "boolean") options[option.id] = random.int(2) === 1;
  }
  return options;
}
