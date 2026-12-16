// ランダムに打つ CPU どうしでエンジン経由の対戦を大量に回し、エラーや終わらない対戦がないかを確かめる
import { applyAction, checkConsistency, createMatch, createRandom, legalActionsFor, matchResult, pendingDecisions } from "@cards/engine";
import { randomOptions, type AnyGame } from "./games.ts";

const MAX_STEPS = 5000;

export function runRandomPlay(args: { game: AnyGame; games: number; seed: string; players: number | null }): boolean {
  const game = args.game;
  const { min, max } = game.manifest.players;
  const eventCounts = new Map<string, number>();
  const failures: { seed: string; error: string }[] = [];
  let totalSteps = 0;
  let maxLegalActions = 0;
  const started = performance.now();

  for (let i = 0; i < args.games; i++) {
    const seed = `${args.seed}-${i}`;
    const random = createRandom(`${seed}-choices`);
    const playerCount = args.players ?? min + random.int(max - min + 1);
    const options = randomOptions(game, random);
    try {
      let match = createMatch(game, { seed, playerCount, options });
      let step = 0;
      for (;;) {
        const decisions = pendingDecisions(game, match);
        if (decisions.length === 0) break;
        if (++step > MAX_STEPS) throw new Error(`Match did not end within ${MAX_STEPS} steps`);
        const decision = decisions[random.int(decisions.length)];
        if (!decision) throw new Error("unreachable");
        const actions = legalActionsFor(game, match, decision.player);
        if (actions.length === 0) throw new Error(`Player ${decision.player} has no legal action`);
        maxLegalActions = Math.max(maxLegalActions, actions.length);
        const action = actions[random.int(actions.length)];
        if (!action) throw new Error("unreachable");
        const applied = applyAction(game, match, decision.player, action);
        match = applied.match;
        checkConsistency(game, match);
        for (const event of applied.events) eventCounts.set(event.type, (eventCounts.get(event.type) ?? 0) + 1);
      }
      if (!matchResult(game, match)) throw new Error("Match ended without a result");
      totalSteps += step;
    } catch (error) {
      failures.push({ seed, error: error instanceof Error ? error.message : String(error) });
    }
  }

  const seconds = (performance.now() - started) / 1000;
  const perGame = (type: string) => ((eventCounts.get(type) ?? 0) / args.games).toFixed(2);

  console.log(`対戦数: ${args.games}（失敗 ${failures.length}）`);
  console.log(`所要時間: ${seconds.toFixed(1)} 秒（1局あたり ${((seconds / args.games) * 1000).toFixed(2)} ms）`);
  console.log(`1局あたりの手数: ${(totalSteps / Math.max(1, args.games - failures.length)).toFixed(1)}`);
  console.log(`1手で選べる手の最大数: ${maxLegalActions}`);
  const types = [...eventCounts.keys()].filter((type) => type !== "move").sort();
  console.log(`1局あたりのイベントの回数: ${types.map((type) => `${type} ${perGame(type)}`).join("、")}`);
  for (const failure of failures.slice(0, 10)) console.log(`失敗 ${failure.seed}: ${failure.error}`);
  return failures.length === 0;
}
