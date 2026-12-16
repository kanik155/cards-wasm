// CPU の思考を画面とは別のスレッドで行う。数百ミリ秒かかっても画面は止まらない
import { chooseAction, LEVEL_OPTIONS, type Level } from "@cards/ai";
import { createRandom, type PlayerId, type PlayerView, type RulesInfo } from "@cards/engine";

export interface CpuRequest {
  id: number;
  gameId: string;
  view: PlayerView<unknown>;
  player: PlayerId;
  info: RulesInfo;
  level: Level;
  seed: string;
}

export type CpuResponse = { id: number; action: unknown } | { id: number; error: string };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<CpuRequest>) => void) | null;
  postMessage(message: CpuResponse): void;
};

// ゲームの定義は WASM の読み込みを待つ。静的に import すると、読み込みが終わるまで下の受け付け口が用意されず、
// その間に届いた依頼は捨てられてしまう（対局を始めた直後の CPU の最初の手が返ってこなくなる）。
// そこで受け付け口を先に用意し、依頼ごとに読み込みの完了を待つ
const games = import("../games.ts");

scope.onmessage = async (event) => {
  const request = event.data;
  try {
    const { gameById } = await games;
    const action = chooseAction(
      gameById(request.gameId),
      request.view,
      request.player,
      request.info,
      LEVEL_OPTIONS[request.level],
      createRandom(request.seed),
    );
    scope.postMessage({ id: request.id, action });
  } catch (error) {
    scope.postMessage({ id: request.id, error: error instanceof Error ? error.message : String(error) });
  }
};
