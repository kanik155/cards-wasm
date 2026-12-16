// 対戦の進行。シード、設定、手の列（MatchRecord）があれば、いつでも同じ対戦を再現できる
import { isCardId, type CardId } from "@cards/cards";
import { resolveOptions, type Options } from "./manifest.ts";
import { canonicalJson, cloneJson } from "./json.ts";
import { createApplyContext, IllegalActionError, RulesError } from "./moves.ts";
import { createRandom, type Random, type RandomState } from "./random.ts";
import type {
  Action,
  Decision,
  GameDefinition,
  GameEvent,
  GameState,
  MatchResult,
  PlayerId,
  PlayerView,
  RulesInfo,
} from "./types.ts";
import { viewOf } from "./view.ts";
import { zoneSlots } from "./zones.ts";

export interface RecordedAction<A extends Action> {
  player: PlayerId;
  action: A;
}

// 途中再開とリプレイに使う記録。ルール定義の版が変わったら再生できない
export interface MatchRecord<A extends Action> {
  gameId: string;
  version: string;
  seed: string;
  playerCount: number;
  options: Options;
  actions: RecordedAction<A>[];
}

export interface Match<Vars, A extends Action> {
  record: MatchRecord<A>;
  state: GameState<Vars>;
  rng: RandomState;
  universe: CardId[];
}

export interface MatchSetup {
  seed: string;
  playerCount?: number;
  options?: Options;
}

// ルールの関数に渡す、対戦の設定と人数
export function rulesInfo(record: Pick<MatchRecord<Action>, "options" | "playerCount">): RulesInfo {
  return { options: record.options, playerCount: record.playerCount };
}

export function createMatch<Vars, A extends Action>(
  def: GameDefinition<Vars, A>,
  setup: MatchSetup,
): Match<Vars, A> {
  const { manifest, rules } = def;
  const playerCount = setup.playerCount ?? manifest.players.default;
  if (!Number.isInteger(playerCount) || playerCount < manifest.players.min || playerCount > manifest.players.max) {
    throw new Error(`playerCount must be between ${manifest.players.min} and ${manifest.players.max}: ${playerCount}`);
  }
  const options = resolveOptions(manifest, setup.options);
  const random = createRandom(setup.seed);
  const state = rules.setup({ random, options, playerCount });
  const universe = checkZones(def, state, playerCount);
  return {
    record: { gameId: manifest.id, version: manifest.version, seed: setup.seed, playerCount, options, actions: [] },
    state,
    rng: random.state(),
    universe,
  };
}

// 宣言どおりのカード置き場がそろい、カードが重複していないかを確かめ、使っているカードを返す
function checkZones<Vars, A extends Action>(
  def: GameDefinition<Vars, A>,
  state: GameState<Vars>,
  playerCount: number,
): CardId[] {
  const expected = zoneSlots(def.manifest, playerCount).map((slot) => slot.key);
  const actual = Object.keys(state.zones);
  const missing = expected.filter((key) => !(key in state.zones));
  const extra = actual.filter((key) => !expected.includes(key));
  if (missing.length > 0 || extra.length > 0) {
    throw new RulesError(`Zones do not match the manifest (missing: ${missing.join(",")}, extra: ${extra.join(",")})`);
  }
  const cards = actual.flatMap((key) => state.zones[key] ?? []);
  for (const card of cards) {
    if (!isCardId(card)) throw new RulesError(`Unknown card id in zones: ${card}`);
  }
  if (new Set(cards).size !== cards.length) throw new RulesError("Duplicate cards in zones");
  return cards.sort();
}

export function pendingDecisions<Vars, A extends Action>(def: GameDefinition<Vars, A>, match: Match<Vars, A>): Decision[] {
  return def.rules.pending(match.state, rulesInfo(match.record));
}

export function legalActionsFor<Vars, A extends Action>(
  def: GameDefinition<Vars, A>,
  match: Match<Vars, A>,
  player: PlayerId,
): A[] {
  return def.rules.legalActions(match.state, player, rulesInfo(match.record));
}

export function matchResult<Vars, A extends Action>(def: GameDefinition<Vars, A>, match: Match<Vars, A>): MatchResult | null {
  return def.rules.result(match.state, rulesInfo(match.record));
}

export function playerView<Vars, A extends Action>(
  def: GameDefinition<Vars, A>,
  match: Match<Vars, A>,
  viewer: PlayerId | null,
): PlayerView<Vars> {
  return viewOf(def.manifest, match.state, { viewer, playerCount: match.record.playerCount, universe: match.universe });
}

// 決める番の人が、合法手のどれかを選んだときだけ進める。画面や通信から来た手はここを通す
export function applyAction<Vars, A extends Action>(
  def: GameDefinition<Vars, A>,
  match: Match<Vars, A>,
  player: PlayerId,
  action: A,
): { match: Match<Vars, A>; events: GameEvent[] } {
  const info = rulesInfo(match.record);
  if (!def.rules.pending(match.state, info).some((decision) => decision.player === player)) {
    throw new IllegalActionError(`Player ${player} has no pending decision`);
  }
  const key = canonicalJson(action);
  if (!def.rules.legalActions(match.state, player, info).some((legal) => canonicalJson(legal) === key)) {
    throw new IllegalActionError(`Illegal action for player ${player}: ${key}`);
  }
  const random = createRandom(match.rng);
  const { state, events } = simulateApply(def, match.state, player, action, random, info);
  return {
    match: {
      record: { ...match.record, actions: [...match.record.actions, { player, action: cloneJson(action) }] },
      state,
      rng: random.state(),
      universe: match.universe,
    },
    events,
  };
}

// 検証せずに1手進める。テストで場面を直接組み立てるときのように、正しさが分かっている呼び出しに使う
export function simulateApply<Vars, A extends Action>(
  def: GameDefinition<Vars, A>,
  state: GameState<Vars>,
  player: PlayerId,
  action: A,
  random: Random,
  info: RulesInfo,
): { state: GameState<Vars>; events: GameEvent[] } {
  const draft = cloneState(state);
  const events: GameEvent[] = [];
  def.rules.apply(draft, player, action, createApplyContext(draft, info, random, events));
  return { state: draft, events };
}

export function cloneState<Vars>(state: GameState<Vars>): GameState<Vars> {
  const zones: Record<string, CardId[]> = {};
  for (const [key, cards] of Object.entries(state.zones)) zones[key] = [...cards];
  return { zones, vars: cloneJson(state.vars) };
}

// 記録を最初から再生する。onStep には1手ごとの局面とイベントを渡す。ルール定義の版が違う記録は再生しない
export function replayMatch<Vars, A extends Action>(
  def: GameDefinition<Vars, A>,
  record: MatchRecord<A>,
  onStep?: (match: Match<Vars, A>, events: GameEvent[]) => void,
): Match<Vars, A> {
  if (record.gameId !== def.manifest.id || record.version !== def.manifest.version) {
    throw new Error(
      `Record is for ${record.gameId}@${record.version}, but the definition is ${def.manifest.id}@${def.manifest.version}`,
    );
  }
  let match = createMatch(def, record);
  for (const { player, action } of record.actions) {
    const applied = applyAction(def, match, player, action);
    match = applied.match;
    onStep?.(match, applied.events);
  }
  return match;
}

// カードが増えたり消えたりしていないかを確かめる。テストと自動対戦で毎手呼ぶ
export function checkConsistency<Vars, A extends Action>(def: GameDefinition<Vars, A>, match: Match<Vars, A>): void {
  const cards = checkZones(def, match.state, match.record.playerCount);
  if (canonicalJson(cards) !== canonicalJson(match.universe)) {
    throw new RulesError("Cards in zones differ from the cards dealt at setup");
  }
}
