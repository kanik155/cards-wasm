// 遊べるゲームの一覧。画面とセッションはゲームの中身を知らず、ここから定義を受け取るだけ
import { daifugo } from "@cards/daifugo";
import type { Action, GameDefinition } from "@cards/engine";
import { sevens } from "@cards/sevens";
import type { AreaId } from "./table/worldScene.ts";

export type AnyGame = GameDefinition<unknown, Action>;

export const GAMES: Record<string, AnyGame> = {
  daifugo: daifugo as unknown as AnyGame,
  sevens: sevens as unknown as AnyGame,
};

export const DEFAULT_GAME_ID = "daifugo";

// ゲームを選ぶ世界で、どの土地にどのゲームを置くか。置いていない土地は準備中として見せる
export const WORLD_GAMES: Partial<Record<AreaId, string>> = {
  castle: "daifugo",
  farm: "sevens",
};

export function gameById(id: string): AnyGame {
  const game = GAMES[id];
  if (!game) throw new Error(`Unknown game: ${id}`);
  return game;
}
