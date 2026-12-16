// 記録を再生して、ラウンドごとの結果（placements を持つイベント）を数える。戦績に使う
import { replayMatch, type Action, type MatchRecord, type PlayerId } from "@cards/engine";
import type { AnyGame } from "../games.ts";

export function countRoundWins(game: AnyGame, record: MatchRecord<Action>, seat: PlayerId): { rounds: number; roundWins: number } {
  let rounds = 0;
  let roundWins = 0;
  replayMatch(game, record, (_match, events) => {
    for (const event of events) {
      const placements = event["placements"];
      if (!Array.isArray(placements)) continue;
      rounds += 1;
      if (placements[0] === seat) roundWins += 1;
    }
  });
  return { rounds, roundWins };
}
