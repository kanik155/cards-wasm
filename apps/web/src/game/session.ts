// 対戦の進行役。ゲームの中身は知らず、エンジンとルール定義の任意フックだけを使う
// 1手ごとに画面側（Presenter）の演出が終わるのを待ってから次へ進む
import type { Level } from "@cards/ai";
import type { CardId } from "@cards/cards";
import {
  applyAction,
  createMatch,
  eventFor,
  legalActionsFor,
  matchResult,
  pendingDecisions,
  playerView,
  replayMatch,
  rulesInfo,
  zoneSlots,
  type Action,
  type Decision,
  type GameEvent,
  type Match,
  type MatchRecord,
  type MatchResult,
  type Options,
  type PlayerId,
  type PlayerView,
  type RulesInfo,
  type SummaryTable,
  type TableStatus,
  type Text,
} from "@cards/engine";
import { gameById, type AnyGame } from "../games.ts";
import type { Speed } from "../storage.ts";
import { CpuClient } from "./cpu.ts";
import { nextSelection } from "./selection.ts";

export interface Presenter {
  present(events: GameEvent[], view: PlayerView<unknown>): Promise<void>;
  reset(view: PlayerView<unknown>): void;
  setSpeed(speed: Speed): void;
}

export interface Awaiting {
  decision: Decision;
  actions: Action[];
  prompt: Text;
}

export interface LogEntry {
  id: number;
  text: Text;
}

export interface SessionSnapshot {
  view: PlayerView<unknown>;
  status: TableStatus | null;
  turnSeats: PlayerId[];
  awaiting: Awaiting | null;
  selected: CardId[];
  log: LogEntry[];
  thinking: PlayerId | null;
  bubbles: (Text | null)[];
  summary: SummaryTable | null;
  result: MatchResult | null;
}

export type SessionStart = { seed: string; playerCount: number; options: Options } | { record: MatchRecord<Action> };

export interface SessionConfig {
  gameId: string;
  // null なら全員 CPU（自動対戦の確認用）
  humanSeat: PlayerId | null;
  level: Level;
  speed: Speed;
  start: SessionStart;
  onProgress?(record: MatchRecord<Action>): void;
  onFinish?(match: Match<unknown, Action>, result: MatchResult): void;
}

// CPU の番で「考え中」を見せる最低の時間。思考そのものは前の手の演出のあいだに始めておく
const THINK_MS: Record<Speed, number> = { normal: 400, fast: 200, instant: 0 };
const MAX_LOG = 200;

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class GameSession {
  readonly game: AnyGame;
  readonly humanSeat: PlayerId | null;
  readonly viewer: PlayerId;
  readonly info: RulesInfo;
  private match: Match<unknown, Action>;
  private snapshot: SessionSnapshot;
  private listeners = new Set<() => void>();
  private presenter: Presenter | null = null;
  private prefetch: { at: number; player: PlayerId; action: Promise<Action> } | null = null;
  private cpu = new CpuClient();
  private speed: Speed;
  private disposed = false;
  private running = false;
  private logId = 0;
  private humanResolve: ((action: Action) => void) | null = null;
  private summaryResolve: (() => void) | null = null;
  private config: SessionConfig;
  // 場（pile-top）の置き場。ここから札が出ていったら、場が流れたとみなす
  private pileTops: Set<string>;

  constructor(config: SessionConfig) {
    this.config = config;
    this.game = gameById(config.gameId);
    this.humanSeat = config.humanSeat;
    this.viewer = config.humanSeat ?? 0;
    this.speed = config.speed;
    this.match = "record" in config.start ? replayMatch(this.game, config.start.record) : createMatch(this.game, config.start);
    this.info = rulesInfo(this.match.record);
    this.pileTops = new Set(
      zoneSlots(this.game.manifest, this.info.playerCount)
        .filter((slot) => slot.decl.layout === "pile-top")
        .map((slot) => slot.key),
    );
    const view = this.currentView();
    this.snapshot = {
      view,
      status: this.game.rules.describeTable?.(view, this.info) ?? null,
      turnSeats: pendingDecisions(this.game, this.match).map((d) => d.player),
      awaiting: null,
      selected: [],
      log: [],
      thinking: null,
      bubbles: Array.from({ length: this.info.playerCount }, () => null),
      summary: null,
      result: matchResult(this.game, this.match),
    };
  }

  get record(): MatchRecord<Action> {
    return this.match.record;
  }

  getSnapshot = (): SessionSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private update(patch: Partial<SessionSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  private currentView(): PlayerView<unknown> {
    return playerView(this.game, this.match, this.viewer);
  }

  attach(presenter: Presenter): void {
    this.presenter = presenter;
    presenter.setSpeed(this.speed);
    presenter.reset(this.snapshot.view);
    if (!this.running) {
      this.running = true;
      void this.run().catch((error: unknown) => {
        if (!this.disposed) console.error(error);
      });
    }
  }

  setSpeed(speed: Speed): void {
    this.speed = speed;
    this.presenter?.setSpeed(speed);
  }

  // 選択が変わったら true。どの手にも使えない札なら false
  toggleCard(card: CardId): boolean {
    const awaiting = this.snapshot.awaiting;
    if (!awaiting) return false;
    const next = nextSelection(awaiting.actions, this.snapshot.selected, card);
    if (!next) return false;
    this.update({ selected: next });
    return true;
  }

  clearSelection(): void {
    this.update({ selected: [] });
  }

  submit(action: Action): void {
    const resolve = this.humanResolve;
    if (!resolve) return;
    this.humanResolve = null;
    this.update({ awaiting: null, selected: [] });
    resolve(action);
  }

  // 演出の「summary」から呼ばれ、画面で「次へ」が押されるまで待つ
  showSummary(event: GameEvent): Promise<void> {
    if (this.speed === "instant" && this.humanSeat === null) return Promise.resolve();
    return new Promise((resolve) => {
      this.summaryResolve = resolve;
      this.update({ summary: this.summaryOf(event) });
      // 全員 CPU のときは押す人がいないので、少し見せてから先へ進む
      if (this.humanSeat === null) setTimeout(() => this.continueSummary(), 2500);
    });
  }

  // ルールが表を作らなければ、placements（1位から順の席）だけを並べる
  private summaryOf(event: GameEvent): SummaryTable {
    const table = this.game.rules.describeSummary?.(event, this.info);
    if (table) return table;
    const placements = Array.isArray(event["placements"]) ? (event["placements"] as PlayerId[]) : [];
    return { title: { key: "summary.title" }, rows: placements.map((seat) => ({ seat, cells: [] })) };
  }

  continueSummary(): void {
    const resolve = this.summaryResolve;
    this.summaryResolve = null;
    this.update({ summary: null });
    resolve?.();
  }

  dispose(): void {
    this.disposed = true;
    this.cpu.dispose();
    this.listeners.clear();
  }

  private async run(): Promise<void> {
    while (!this.disposed) {
      const pending = pendingDecisions(this.game, this.match);
      this.update({ turnSeats: pending.map((d) => d.player) });
      if (pending.length === 0) {
        this.finish();
        return;
      }
      // 同時に決める場面では CPU の分を先に済ませる。どちらが先でも結果は変わらない
      const cpuDecision = this.cpuDecisionIn(pending);
      const decision = cpuDecision ?? (pending[0] as Decision);
      const action = cpuDecision ? await this.takeCpuTurn(cpuDecision.player) : await this.takeHumanTurn(decision);
      if (this.disposed) return;
      await this.step(decision.player, action);
    }
  }

  private cpuDecisionIn(pending: Decision[]): Decision | undefined {
    return pending.find((d) => d.player !== this.humanSeat);
  }

  private async takeCpuTurn(player: PlayerId): Promise<Action> {
    this.update({ thinking: player });
    const [action] = await Promise.all([this.takePrefetch(player) ?? this.requestCpu(player), delay(THINK_MS[this.speed])]);
    this.update({ thinking: null });
    return action;
  }

  private takeHumanTurn(decision: Decision): Promise<Action> {
    const actions = legalActionsFor(this.game, this.match, decision.player);
    const prompt = this.game.rules.describeDecision?.(decision, this.snapshot.view, this.info) ?? { key: "decision.default" };
    return new Promise<Action>((resolve) => {
      this.humanResolve = resolve;
      this.update({ awaiting: { decision, actions, prompt }, selected: [] });
    });
  }

  private requestCpu(player: PlayerId): Promise<Action> {
    return this.cpu.choose({
      gameId: this.config.gameId,
      view: playerView(this.game, this.match, player),
      player,
      info: this.info,
      level: this.config.level,
      seed: `${this.match.record.seed}:${this.match.record.actions.length}`,
    });
  }

  // 次が CPU の番なら、この手の演出のあいだに考え始めておく。局面と乱数の種は同じなので、選ぶ手は変わらない
  private prefetchCpu(): void {
    const next = this.cpuDecisionIn(pendingDecisions(this.game, this.match));
    if (!next) {
      this.prefetch = null;
      return;
    }
    const action = this.requestCpu(next.player);
    // 使われずに捨てられても、失敗が未処理のまま残らないようにする（使うときは改めて待つ）
    action.catch(() => undefined);
    this.prefetch = { at: this.match.record.actions.length, player: next.player, action };
  }

  // 先に考えておいた手が今の局面のものなら受け取る
  private takePrefetch(player: PlayerId): Promise<Action> | null {
    const prefetched = this.prefetch;
    this.prefetch = null;
    return prefetched && prefetched.at === this.match.record.actions.length && prefetched.player === player ? prefetched.action : null;
  }

  private async step(player: PlayerId, action: Action): Promise<void> {
    const applied = applyAction(this.game, this.match, player, action);
    this.match = applied.match;
    this.config.onProgress?.(this.match.record);
    this.prefetchCpu();

    const manifest = this.game.manifest;
    const n = this.info.playerCount;
    const events = applied.events.map((event) => eventFor(manifest, n, event, this.viewer));

    const log = [...this.snapshot.log];
    for (const event of events) {
      const text = this.game.rules.describeEvent?.(event, this.info);
      if (text) log.push({ id: ++this.logId, text });
    }
    // 場が流れたら吹き出しを消す
    const cleared = events.some((event) => event.type === "move" && this.pileTops.has(String(event["from"])));
    const bubbles = cleared ? this.snapshot.bubbles.map(() => null) : [...this.snapshot.bubbles];
    if (!cleared) bubbles[player] = this.game.rules.describeAction?.(action, this.info) ?? null;
    this.update({ log: log.slice(-MAX_LOG), bubbles });

    const view = this.currentView();
    if (this.presenter) await this.presenter.present(events, view);
    if (this.disposed) return;
    this.update({ view, status: this.game.rules.describeTable?.(view, this.info) ?? null });
  }

  private finish(): void {
    const result = matchResult(this.game, this.match);
    if (!result) return;
    this.update({ result, awaiting: null, thinking: null });
    this.config.onFinish?.(this.match, result);
  }
}
