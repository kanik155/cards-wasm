// 自動対戦。--game でゲームを選ぶ（既定は daifugo）
//   pnpm sim -- --games 10000                         ランダムに打つ CPU どうしで不具合を探す
//   pnpm sim -- --arena strong,random,random,random    CPU どうしを戦わせて強さを比べる（試し打ちの回数を数で書いてもよい）
import { parseArgs } from "node:util";
import { parseAgents, runArena } from "./arena.ts";
import { gameById } from "./games.ts";
import { runRandomPlay } from "./random-play.ts";

const { values } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  options: {
    game: { type: "string", default: "daifugo" },
    games: { type: "string" },
    seed: { type: "string", default: "sim" },
    players: { type: "string" },
    arena: { type: "string" },
    rounds: { type: "string", default: "1" },
  },
});

const game = gameById(values.game);

if (values.arena) {
  runArena({
    game,
    agents: parseAgents(values.arena),
    games: Number(values.games ?? "100"),
    seed: values.seed,
    rounds: Number(values.rounds),
  });
} else {
  const ok = runRandomPlay({
    game,
    games: Number(values.games ?? "10000"),
    seed: values.seed,
    players: values.players === undefined ? null : Number(values.players),
  });
  if (!ok) process.exitCode = 1;
}
