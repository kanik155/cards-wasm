// リプレイ。記録を最初から再生して各手の局面を作っておき、全員の手札を表向きにして見せる
import {
  createMatch,
  fullView,
  matchResult,
  pendingDecisions,
  replayMatch,
  rulesInfo,
  type Action,
  type GameEvent,
  type Match,
} from "@cards/engine";
import { useEffect, useMemo, useRef, useState } from "react";
import { sound } from "../audio/sound.ts";
import type { LogEntry, SessionSnapshot } from "../game/session.ts";
import { gameById } from "../games.ts";
import { appText, createFormatter, gameMessages, seatNamer } from "../i18n.ts";
import type { ReplayEntry, Settings } from "../storage.ts";
import { TableRenderer } from "../table/renderer.ts";
import { fitCss } from "../table/stage.ts";
import { useFit } from "../ui/useFit.ts";
import { useScene } from "../ui/useScene.ts";
import { Banners, LogDrawer, SeatPanels } from "./hud.tsx";

interface Frame {
  match: Match<unknown, Action>;
  events: GameEvent[];
}

const PLAY_INTERVAL_MS = 350;

export function ReplayScreen({ entry, settings, onBack }: { entry: ReplayEntry; settings: Settings; onBack(): void }) {
  const game = gameById(entry.gameId);
  const record = entry.record;
  const info = useMemo(() => rulesInfo(record), [record]);
  const frames = useMemo<Frame[] | null>(() => {
    try {
      const list: Frame[] = [{ match: createMatch(game, record), events: [] }];
      replayMatch(game, record, (match, events) => list.push({ match, events }));
      return list;
    } catch {
      // ルール定義の版が違う記録や、今のルールでは成り立たない記録
      return null;
    }
  }, [game, record]);

  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<TableRenderer | null>(null);
  const busyRef = useRef(false);
  const fit = useFit(rootRef);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [logOpen, setLogOpen] = useState(true);
  const seatName = useMemo(() => seatNamer(entry.humanSeat), [entry.humanSeat]);
  const format = useMemo(() => createFormatter(gameMessages(game.manifest), seatName), [game, seatName]);

  const viewAt = (i: number) => {
    const frame = frames?.[i];
    return frame ? fullView(game.manifest, frame.match.state, { playerCount: record.playerCount, universe: frame.match.universe }) : null;
  };

  // 描画は最初に一度だけ作る
  useScene(
    canvasRef,
    rendererRef,
    (host) =>
      frames &&
      TableRenderer.create(host, game.manifest, record.playerCount, entry.humanSeat, {
        onCardTap: () => undefined,
        summary: () => Promise.resolve(),
        playSound: (name) => sound.play(name),
        format: (key) => format(key),
      }),
    (renderer) => {
      renderer.setSpeed(settings.speed === "instant" ? "fast" : settings.speed);
      const first = viewAt(0);
      if (first) renderer.reset(first);
      const frame = frames?.[0];
      if (frame) renderer.setActiveSeats(pendingDecisions(game, frame.match).map((d) => d.player));
    },
    [frames],
  );

  const goTo = async (next: number, animate: boolean) => {
    const renderer = rendererRef.current;
    if (!frames || !renderer || busyRef.current) return;
    const target = Math.max(0, Math.min(frames.length - 1, next));
    const view = viewAt(target);
    if (!view) return;
    busyRef.current = true;
    setIndex(target);
    if (animate && target === index + 1) await renderer.present(frames[target]?.events ?? [], view);
    else renderer.reset(view);
    busyRef.current = false;
  };

  useEffect(() => {
    const frame = frames?.[index];
    rendererRef.current?.setActiveSeats(frame && !matchResult(game, frame.match) ? pendingDecisions(game, frame.match).map((d) => d.player) : []);
  }, [frames, index, game]);

  useEffect(() => {
    if (!playing || !frames) return;
    if (index >= frames.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => void goTo(index + 1, true), PLAY_INTERVAL_MS);
    return () => clearTimeout(timer);
  }, [playing, index, frames]);

  if (!frames) {
    return (
      <div className="page-screen">
        <div className="page-card">
          <p className="empty">{appText("replay.incompatible")}</p>
          <button type="button" className="btn btn-secondary" onClick={onBack}>
            {appText("menu.back")}
          </button>
        </div>
      </div>
    );
  }

  const frame = frames[index] ?? frames[0];
  const view = viewAt(index);
  const log: LogEntry[] = [];
  let id = 0;
  for (const f of frames.slice(1, index + 1)) {
    for (const event of f.events) {
      const text = game.rules.describeEvent?.(event, info);
      if (text) log.push({ id: ++id, text });
    }
  }
  const snap: SessionSnapshot | null =
    frame && view
      ? {
          view,
          status: game.rules.describeTable?.(view, info) ?? null,
          turnSeats: pendingDecisions(game, frame.match).map((d) => d.player),
          awaiting: null,
          selected: [],
          log,
          thinking: null,
          bubbles: [],
          summary: null,
          result: matchResult(game, frame.match),
        }
      : null;

  return (
    <div className="game-screen" ref={rootRef}>
      <div className="canvas-host" ref={canvasRef} />
      <div className="overlay" style={{ transform: fitCss(fit) }}>
        {snap && (
          <>
            <Banners status={snap.status} format={format} />
            <SeatPanels game={game} snap={snap} viewer={entry.humanSeat} playerCount={record.playerCount} format={format} seatName={seatName} />
          </>
        )}
        <LogDrawer log={log} format={format} open={logOpen} onToggle={() => setLogOpen(!logOpen)} />
        <div className="replay-controls">
          <button type="button" className="hud-button" onClick={onBack}>
            {appText("menu.back")}
          </button>
          <button type="button" className="hud-button" aria-label={appText("replay.first")} onClick={() => void goTo(0, false)}>
            ⏮
          </button>
          <button type="button" className="hud-button" aria-label={appText("replay.prev")} onClick={() => void goTo(index - 1, false)}>
            ◀
          </button>
          <button type="button" className="hud-button hud-primary" onClick={() => setPlaying(!playing)}>
            {playing ? appText("replay.pause") : appText("replay.play")}
          </button>
          <button type="button" className="hud-button" aria-label={appText("replay.next")} onClick={() => void goTo(index + 1, true)}>
            ▶
          </button>
          <span className="replay-step">{appText("replay.step", { step: index, total: frames.length - 1 })}</span>
        </div>
      </div>
    </div>
  );
}
