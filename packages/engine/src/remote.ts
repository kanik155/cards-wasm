// 「メソッド名と JSON」で呼べるルール（WASM の中のルール）を、普通の GameRules に見せる
// 受け渡しの形は crates/cards-sdk の abi.rs
import type { Action, Decision, GameEvent, GameRules, GameState, MatchResult } from "./types.ts";
import type { Random, RandomState } from "./random.ts";

// random は、ルールが乱数を使ってよい呼び出し（setup と apply）のときだけ渡す
export type RulesCall = (method: string, payload: unknown, random: Random | null) => unknown;

export function rulesFromCall<Vars, A extends Action>(call: RulesCall): GameRules<Vars, A> {
  return {
    setup: (ctx) => call("setup", { info: { options: ctx.options, playerCount: ctx.playerCount } }, ctx.random) as GameState<Vars>,
    pending: (state, info) => call("pending", { state, info }, null) as Decision[],
    legalActions: (state, player, info) => call("legalActions", { state, player, info }, null) as A[],
    apply(state, player, action, ctx) {
      const info = { options: ctx.options, playerCount: ctx.playerCount };
      const next = call("apply", { state, player, action, info }, ctx.random) as { state: GameState<Vars>; events: GameEvent[] };
      // 札の移動（move）もイベントとして返ってくるので、置き場は丸ごと置き換え、イベントはそのまま流す
      state.zones = next.state.zones;
      state.vars = next.state.vars;
      for (const event of next.events) ctx.emit(event);
    },
    result: (state, info) => call("result", { state, info }, null) as MatchResult | null,
    search(view, player, info, settings, random) {
      const reply = call("search", { view, player, info, options: settings, rng: random.state() }, null) as { action: A; rng: RandomState };
      // 乱数の状態を渡して WASM の中で進め、使った分だけ呼び出し元の乱数を進める
      random.setState(reply.rng);
      return reply.action;
    },
  };
}
