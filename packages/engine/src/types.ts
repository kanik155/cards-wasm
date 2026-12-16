import type { CardId } from "@cards/cards";
import type { GameManifest, Options } from "./manifest.ts";
import type { Random } from "./random.ts";

// 席の番号。0 から playerCount - 1
export type PlayerId = number;

export interface GameState<Vars> {
  // カード置き場ごとのカード。キーは "hand:0" や "field" のような zoneKey
  zones: Record<string, CardId[]>;
  // ルール固有の値。全員に公開されるので、隠したい情報はカード置き場に置く
  vars: Vars;
}

export interface Action {
  type: string;
}

// 今だれが何を決めるか。カード交換のように、同時に複数人が決める場面もある
export interface Decision {
  player: PlayerId;
  kind: string;
}

// ルールが出すイベントは全員に公開される。move だけはエンジンが見え方に応じて伏せる
export interface GameEvent {
  readonly type: string;
  readonly [key: string]: unknown;
}

export interface RulesInfo {
  options: Options;
  playerCount: number;
}

// CPU の探索の設定
export interface SearchSettings {
  // 試し打ちの回数。多いほど強く、遅い
  iterations: number;
  // 探索と活用の釣り合い。大きいほど、まだ試していない手を多く試す
  exploration?: number;
  // 1回の試し打ちの手数の上限。超えたら引き分け扱いにする
  maxRolloutSteps?: number;
}

export interface SetupContext extends RulesInfo {
  random: Random;
}

export interface ApplyContext extends RulesInfo {
  random: Random;
  // カードを動かし、move イベントを出す
  move(from: string, to: string, cards: readonly CardId[]): void;
  emit(event: GameEvent): void;
}

export interface MatchResult {
  // 1位から順に並べた席
  placements: PlayerId[];
  // 席ごとの点
  scores: number[];
}

export type ZoneView = { visible: true; cards: CardId[] } | { visible: false; count: number };

export interface PlayerView<Vars> {
  // null は観戦者
  viewer: PlayerId | null;
  playerCount: number;
  zones: Record<string, ZoneView>;
  vars: Vars;
  // この対戦で使っているカードすべて。見えていない札を推測するときの母集団になる
  universe: CardId[];
}

// 画面に出す文言。key は manifest の messages のキーで、{name} の部分を params で埋める
// { seat } は席の名前に、{ cards } はカードの表記に、画面側で置き換える
export type TextParam = string | number | { seat: PlayerId } | { cards: CardId[] };

export interface Text {
  key: string;
  params?: Record<string, TextParam>;
}

export interface TableStatus {
  // 卓全体の状態（「革命中」など）
  banners: Text[];
  // 席ごとの状態（階級、点、順位など）
  seats: Text[][];
}

// ラウンドの結果の表。summary の演出で見せる
export interface SummaryTable {
  title: Text;
  // 1位から順に並べた行。席の名前のあとに cells を並べる（そのラウンドの点、累計の点など）
  rows: { seat: PlayerId; cells: Text[] }[];
}

// 判定部。apply に渡す state は呼び出しごとの複製なので、そのまま書き換えてよい
// どの関数も同じ入力から同じ結果を返すこと。乱数は ctx.random だけを使う
export interface GameRules<Vars, A extends Action> {
  setup(ctx: SetupContext): GameState<Vars>;
  pending(state: GameState<Vars>, info: RulesInfo): Decision[];
  legalActions(state: GameState<Vars>, player: PlayerId, info: RulesInfo): A[];
  apply(state: GameState<Vars>, player: PlayerId, action: A, ctx: ApplyContext): void;
  result(state: GameState<Vars>, info: RulesInfo): MatchResult | null;
  // CPU の思考。見え方だけから手を選ぶ。WASM のルールは cards-sdk の ISMCTS を WASM の中で回す
  // 使った分だけ random を進める（1つの乱数を使い回しても、同じ種から同じ対戦になる）
  search(view: PlayerView<Vars>, player: PlayerId, info: RulesInfo, settings: SearchSettings, random: Random): A;

  // ここから下は任意。なくても遊べる

  // 画面の文言。同じカードで複数の出し方があるときの選択肢や、ログに使う
  describeAction?(action: A, info: RulesInfo): Text;
  describeDecision?(decision: Decision, view: PlayerView<Vars>, info: RulesInfo): Text;
  describeEvent?(event: GameEvent, info: RulesInfo): Text | null;
  describeTable?(view: PlayerView<Vars>, info: RulesInfo): TableStatus;
  // ラウンドの結果（placements を持つイベント）の表。ない場合は順位だけを並べる
  describeSummary?(event: GameEvent, info: RulesInfo): SummaryTable;
}

export interface GameDefinition<Vars, A extends Action> {
  manifest: GameManifest;
  rules: GameRules<Vars, A>;
}
