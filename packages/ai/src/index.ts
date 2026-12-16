// CPU の難易度と、手を選ぶ入り口。探索そのものはルール（WASM）の search が行う
import type { Action, GameDefinition, PlayerId, PlayerView, Random, RulesInfo, SearchSettings } from "@cards/engine";

export type Level = "weak" | "normal" | "strong";

export const LEVELS: readonly Level[] = ["weak", "normal", "strong"];

// 難易度ごとの試し打ちの回数。値は tools/sim の自動対戦で勝率を測って決めた
export const LEVEL_OPTIONS: Record<Level, SearchSettings> = {
  weak: { iterations: 20 },
  normal: { iterations: 200 },
  strong: { iterations: 1000 },
};

export function chooseAction<Vars, A extends Action>(
  def: GameDefinition<Vars, A>,
  view: PlayerView<Vars>,
  player: PlayerId,
  info: RulesInfo,
  settings: SearchSettings,
  random: Random,
): A {
  return def.rules.search(view, player, info, settings, random);
}
