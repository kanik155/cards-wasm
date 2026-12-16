// 自動対戦で選べるゲーム
import { daifugo } from "@cards/daifugo";
import type { Action, GameDefinition, Options, Random } from "@cards/engine";
import { sevens } from "@cards/sevens";

export type AnyGame = GameDefinition<unknown, Action>;

export const GAMES: Record<string, AnyGame> = {
  daifugo: daifugo as unknown as AnyGame,
  sevens: sevens as unknown as AnyGame,
};

export function gameById(id: string): AnyGame {
  const game = GAMES[id];
  if (!game) throw new Error(`Unknown game: ${id}（${Object.keys(GAMES).join("、")} のどれか）`);
  return game;
}

// 宣言部の設定をランダムに選ぶ。ラウンド数は時間がかかりすぎないよう 3 までにする
export function randomOptions(game: AnyGame, random: Random): Options {
  const options: Options = {};
  for (const option of game.manifest.options) {
    if (option.type === "boolean") options[option.id] = random.next() < 0.5;
    if (option.type === "integer") {
      const max = option.id === "rounds" ? Math.min(option.max, option.min + 2) : option.max;
      options[option.id] = option.min + random.int(max - option.min + 1);
    }
    if (option.type === "select") options[option.id] = option.choices[random.int(option.choices.length)]?.value ?? option.default;
  }
  return options;
}
