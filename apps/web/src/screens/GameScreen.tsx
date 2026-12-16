import type { Action } from "@cards/engine";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { sound } from "../audio/sound.ts";
import { matchingActions, tappableCards } from "../game/selection.ts";
import type { GameSession } from "../game/session.ts";
import { createFormatter, gameMessages, seatNamer } from "../i18n.ts";
import type { Settings } from "../storage.ts";
import { TableRenderer } from "../table/renderer.ts";
import { fitCss } from "../table/stage.ts";
import { useFit } from "../ui/useFit.ts";
import { useScene } from "../ui/useScene.ts";
import { ActionBar, Banners, GameMenu, LogDrawer, ResultModal, SeatPanels, SummaryModal } from "./hud.tsx";

interface Props {
  session: GameSession;
  settings: Settings;
  onSettings(settings: Settings): void;
  onQuit(): void;
  onAgain(): void;
}

export function GameScreen({ session, settings, onSettings, onQuit, onAgain }: Props) {
  const snap = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<TableRenderer | null>(null);
  const fit = useFit(rootRef);
  const [logOpen, setLogOpen] = useState(false);
  const game = session.game;
  const playerCount = session.info.playerCount;
  const seatName = useMemo(() => seatNamer(session.humanSeat), [session]);
  const format = useMemo(() => createFormatter(gameMessages(game.manifest), seatName), [game, seatName]);
  const describe = (action: Action) => game.rules.describeAction?.(action, session.info) ?? null;

  useScene(
    canvasRef,
    rendererRef,
    (host) =>
      TableRenderer.create(host, game.manifest, playerCount, session.viewer, {
        // 使えない札を押したら、札を揺らして知らせる
        onCardTap: (card) => {
          if (session.toggleCard(card)) sound.play("click");
          else rendererRef.current?.reject(card);
        },
        summary: (event) => session.showSummary(event),
        playSound: (name) => sound.play(name),
        format: (key) => format(key),
      }),
    (renderer) => {
      session.attach(renderer);
      const current = session.getSnapshot();
      renderer.setActiveSeats(current.result ? [] : current.turnSeats);
      const debug = (window as unknown as { __cards?: { renderer?: TableRenderer } }).__cards;
      if (debug) debug.renderer = renderer;
    },
    [session, game, playerCount, format],
  );

  // 自動テストから局面を読めるように、開発中と ?debug のときだけセッションを公開する
  useEffect(() => {
    if (import.meta.env.DEV || new URLSearchParams(window.location.search).has("debug")) {
      const debug: { session: GameSession; renderer?: TableRenderer } = { session };
      if (rendererRef.current) debug.renderer = rendererRef.current;
      (window as unknown as { __cards?: typeof debug }).__cards = debug;
    }
  }, [session]);

  // 速さはセッションを作るときに渡しているので、あとから設定を変えたときだけ反映する
  const initialSpeed = useRef(settings.speed);
  useEffect(() => {
    if (settings.speed !== initialSpeed.current) session.setSpeed(settings.speed);
  }, [session, settings.speed]);

  useEffect(() => {
    const awaiting = snap.awaiting;
    rendererRef.current?.setSelection(snap.selected, awaiting ? tappableCards(awaiting.actions, snap.selected) : null);
  }, [snap.selected, snap.awaiting]);

  useEffect(() => {
    rendererRef.current?.setActiveSeats(snap.result ? [] : snap.turnSeats);
  }, [snap.turnSeats, snap.result]);

  // Enter で出す（出し方が1つに決まるとき）、P でパス、Esc で選択を外す
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const awaiting = session.getSnapshot().awaiting;
      if (!awaiting) return;
      if (event.key === "Escape") session.clearSelection();
      if (event.key === "Enter") {
        const matches = matchingActions(awaiting.actions, session.getSnapshot().selected);
        const only = matches[0];
        if (matches.length === 1 && only) session.submit(only);
      }
      if (event.key.toLowerCase() === "p") {
        const pass = awaiting.actions.find((action) => action.type === "pass");
        if (pass) session.submit(pass);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [session]);

  return (
    <div className="game-screen" ref={rootRef}>
      <div className="canvas-host" ref={canvasRef} />
      <div className="overlay" style={{ transform: fitCss(fit) }}>
        <Banners status={snap.status} format={format} />
        <SeatPanels game={game} snap={snap} viewer={session.viewer} playerCount={playerCount} format={format} seatName={seatName} />
        <ActionBar
          snap={snap}
          format={format}
          describe={describe}
          onSubmit={(action) => session.submit(action)}
          onClear={() => session.clearSelection()}
        />
        <GameMenu settings={settings} onSettings={onSettings} onQuit={onQuit} />
        <LogDrawer log={snap.log} format={format} open={logOpen} onToggle={() => setLogOpen(!logOpen)} />
        {snap.summary && (
          <SummaryModal
            table={snap.summary}
            format={format}
            seatName={seatName}
            onNext={() => {
              sound.play("click");
              session.continueSummary();
            }}
          />
        )}
        {snap.result && (
          <ResultModal result={snap.result} seatName={seatName} saved={session.humanSeat !== null} onAgain={onAgain} onQuit={onQuit} />
        )}
      </div>
    </div>
  );
}
