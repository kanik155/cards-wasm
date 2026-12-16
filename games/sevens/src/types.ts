// 七並べの状態とアクションの形。判定は Rust（rust/）にあり、ここには画面の文言とテストが読む型と小さな補助だけを置く
// 形は rust/src/json.rs の読み書きと同じにする
import type { CardId } from "@cards/cards";
import { zoneKey, type PlayerId } from "@cards/engine";

export interface SevensVars {
  phase: "play" | "over";
  round: number;
  turn: PlayerId;
  // このラウンドで席ごとにパスした回数
  passes: number[];
  // このラウンドで上がった順
  finished: PlayerId[];
  // パスの上限を超えて失格になった順。先に失格した人ほど下の順位
  outs: PlayerId[];
  // 累計点
  scores: number[];
  // 各ラウンドの順位（1位から順に並べた席）
  history: PlayerId[][];
}

// 出すのは1枚ずつ。画面が札を選んで決める手として扱えるよう、cards の配列で持つ
export type SevensAction = { type: "play"; cards: [CardId] } | { type: "pass" };

export const BOARD = "board";
export const DECK = "deck";

export function handKey(player: PlayerId): string {
  return zoneKey("hand", player);
}
