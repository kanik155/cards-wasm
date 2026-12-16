// 大富豪の状態とアクションの形。判定は Rust（rust/）にあり、ここには画面の文言とテストが読む型と小さな補助だけを置く
// 形は rust/src/json.rs の読み書きと同じにする
import type { CardId, Suit } from "@cards/cards";
import { zoneKey, type PlayerId } from "@cards/engine";

// 強さは 3 が 0、…、2 が 12、ジョーカーが 13
// ジョーカーを含む出し方でも、何として出したかを確定させる。例えば ♠4 ♠5 ジョーカー は「3-4-5」とも「4-5-6」とも出せる
export type Combo =
  | { kind: "single"; strength: number }
  | { kind: "group"; strength: number; count: number }
  | { kind: "sequence"; low: number; length: number; suit: Suit };

export interface Play {
  player: PlayerId;
  cards: CardId[];
  combo: Combo;
}

export type Title = "daifugo" | "fugo" | "heimin" | "hinmin" | "daihinmin";

// ラウンドの初めに、富者が貧者へ返す札の選択
export interface ExchangeTask {
  from: PlayerId;
  to: PlayerId;
  count: number;
}

// 7渡し、10捨てで、出した人がこのあと選ぶ札
export interface PlayTask {
  player: PlayerId;
  kind: "sevenPass" | "tenDiscard";
  count: number;
}

export interface DaifugoVars {
  phase: "exchange" | "play" | "over";
  round: number;
  turn: PlayerId;
  // 場で今いちばん上にある出し方。null なら親（何でも出せる）
  lead: Play | null;
  // 最後に出した人。全員がパスしたら、この人から再開する
  lastPlayer: PlayerId | null;
  // 最後に出されてから続いたパスの数
  passCount: number;
  lock: Suit[] | null;
  revolution: boolean;
  // イレブンバック中。場が流れると戻る
  elevenBack: boolean;
  // このラウンドで上がった順
  finished: PlayerId[];
  // 反則上がりと都落ちで最下位になった順。先になった人ほど下の順位
  losers: PlayerId[];
  exchanges: ExchangeTask[];
  tasks: PlayTask[];
  // 7渡し、10捨ての選択が終わったあとに、手番の続きを決めるための情報
  afterTasks: { player: PlayerId; clears: boolean } | null;
  // 前のラウンドの階級。1ラウンド目は null
  titles: (Title | null)[];
  // 累計点
  scores: number[];
  // 各ラウンドの順位（1位から順に並べた席）
  history: PlayerId[][];
}

export type DaifugoAction =
  | { type: "play"; cards: CardId[]; combo: Combo }
  | { type: "pass" }
  | { type: "give"; cards: CardId[] }
  | { type: "discard"; cards: CardId[] };

export const FIELD = "field";
export const DISCARD = "discard";
export const DECK = "deck";

export function handKey(player: PlayerId): string {
  return zoneKey("hand", player);
}

// このラウンドでまだ上がっていない席
export function isActive(vars: DaifugoVars, player: PlayerId): boolean {
  return !vars.finished.includes(player) && !vars.losers.includes(player);
}
