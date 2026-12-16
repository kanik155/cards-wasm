// CPU どうしを戦わせて強さを比べる。局ごとに席を入れ替え、席による有利不利を打ち消す
import { chooseAction, LEVEL_OPTIONS, LEVELS, type Level } from "@cards/ai";
import {
  applyAction,
  createMatch,
  createRandom,
  legalActionsFor,
  matchResult,
  pendingDecisions,
  playerView,
  rulesInfo,
  type SearchSettings,
} from "@cards/engine";
import type { AnyGame } from "./games.ts";

// 難易度の名前、random（合法手からランダム）、または試し打ちの回数（"3000" など。難易度を決めるときの比較用）
export type Agent = Level | "random" | `${number}`;

export function parseAgents(text: string): Agent[] {
  return text.split(",").map((name) => {
    if (name === "random" || (LEVELS as readonly string[]).includes(name) || /^[1-9]\d*$/.test(name)) return name as Agent;
    throw new Error(`Unknown agent: ${name}（random、${LEVELS.join("、")}、または試し打ちの回数）`);
  });
}

function settingsOf(agent: Exclude<Agent, "random">): SearchSettings {
  return (LEVELS as readonly string[]).includes(agent) ? LEVEL_OPTIONS[agent as Level] : { iterations: Number(agent) };
}

// 並べ替えた値の、割合 q の位置の値
function quantile(sorted: readonly number[], q: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
}

interface AgentStats {
  seats: number;
  points: number;
  firsts: number;
  // 1手ごとの思考時間（ms）
  thinks: number[];
}

export function runArena(args: { game: AnyGame; agents: Agent[]; games: number; seed: string; rounds: number }): void {
  const game = args.game;
  const n = args.agents.length;
  const stats = new Map<Agent, AgentStats>();
  for (const agent of args.agents) stats.set(agent, { seats: 0, points: 0, firsts: 0, thinks: [] });
  const started = performance.now();

  for (let index = 0; index < args.games; index++) {
    const seed = `${args.seed}-${index}`;
    const random = createRandom(`${seed}-agents`);
    // 席 p には args.agents[(p + index) % n] が座る
    const seating = Array.from({ length: n }, (_, p) => args.agents[(p + index) % n] as Agent);
    let match = createMatch(game, { seed, playerCount: n, options: { rounds: args.rounds } });
    const info = rulesInfo(match.record);

    for (;;) {
      const [decision] = pendingDecisions(game, match);
      if (!decision) break;
      const agent = seating[decision.player] as Agent;
      const begin = performance.now();
      const action =
        agent === "random"
          ? (() => {
              const actions = legalActionsFor(game, match, decision.player);
              return actions[random.int(actions.length)];
            })()
          : chooseAction(game, playerView(game, match, decision.player), decision.player, info, settingsOf(agent), random);
      if (!action) throw new Error("no action");
      const record = stats.get(agent);
      if (record && agent !== "random") {
        record.thinks.push(performance.now() - begin);
      }
      const applied = applyAction(game, match, decision.player, action);
      match = applied.match;
      // placements を持つイベントがラウンドの結果（ルール定義の形式の決まりごと）
      for (const event of applied.events) {
        const first = Array.isArray(event["placements"]) ? seating[event["placements"][0] as number] : undefined;
        const record = first ? stats.get(first) : undefined;
        if (record) record.firsts += 1;
      }
    }

    const result = matchResult(game, match);
    if (!result) throw new Error("no result");
    seating.forEach((agent, seat) => {
      const record = stats.get(agent);
      if (!record) return;
      record.seats += 1;
      record.points += result.scores[seat] ?? 0;
    });
    if ((index + 1) % 20 === 0) console.log(`  ${index + 1}/${args.games} 局`);
  }

  const seconds = (performance.now() - started) / 1000;
  console.log(`対戦: ${args.games} 局 × ${args.rounds} ラウンド、${n} 人、所要 ${seconds.toFixed(1)} 秒`);
  console.log(`1ラウンドの点は 1位 ${n - 1} 点〜最下位 0 点。全員同じ強さなら平均 ${((n - 1) / 2).toFixed(2)} 点`);
  for (const [agent, record] of stats) {
    const rounds = record.seats * args.rounds;
    const avg = (record.points / rounds).toFixed(2);
    const firstRate = ((record.firsts / rounds) * 100).toFixed(1);
    const thinks = [...record.thinks].sort((a, b) => a - b);
    const think =
      thinks.length > 0 ? `、1手 中央値 ${quantile(thinks, 0.5).toFixed(1)} ms / 上位10% ${quantile(thinks, 0.9).toFixed(1)} ms` : "";
    console.log(`  ${agent}: 平均 ${avg} 点/ラウンド、ラウンド1位の率 ${firstRate}%${think}`);
  }
}
