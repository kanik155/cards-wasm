// ゲームを選ぶ画面。ボクセルの世界の土地にゲームが置かれ、選ぶと寄って設定の欄が開く
import { useEffect, useRef, useState } from "react";
import { sound } from "../audio/sound.ts";
import { gameById, WORLD_GAMES } from "../games.ts";
import { appText, gameName, playersText } from "../i18n.ts";
import type { Settings } from "../storage.ts";
import { AREA_IDS, WorldScene, type AreaId } from "../table/worldScene.ts";
import { useScene } from "../ui/useScene.ts";
import { GameSetup } from "./GameSetup.tsx";

const PANEL_WIDTH = 500;

interface Props {
  settings: Settings;
  onChange(settings: Settings): void;
  onStart(): void;
  onBack(): void;
}

export function WorldScreen({ settings, onChange, onStart, onBack }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<WorldScene | null>(null);
  const labelsRef = useRef(new Map<AreaId, HTMLElement>());
  const [focused, setFocused] = useState<AreaId | null>(null);
  const focusedGame = focused ? WORLD_GAMES[focused] : undefined;

  const panelWidth = () => {
    const width = hostRef.current?.clientWidth ?? 0;
    return width > 900 ? PANEL_WIDTH : 0;
  };

  const open = (area: AreaId) => {
    const gameId = WORLD_GAMES[area];
    if (!gameId) return;
    sound.play("click");
    if (settings.gameId !== gameId) onChange({ ...settings, gameId });
    setFocused(area);
    void sceneRef.current?.focus(area, panelWidth());
  };

  const close = () => {
    setFocused(null);
    void sceneRef.current?.focus(null, 0);
  };
  // 3D の土地のクリックからも、いちばん新しい設定で開く
  const openRef = useRef(open);
  openRef.current = open;

  // 世界は最初に一度だけ作る
  useScene(
    hostRef,
    sceneRef,
    (host) => {
      const playable = new Set(AREA_IDS.filter((area) => WORLD_GAMES[area] !== undefined));
      return WorldScene.create(host, { playable, onPick: (area) => openRef.current(area) });
    },
    (scene) => {
      for (const [area, element] of labelsRef.current) scene.bindLabel(area, element);
    },
    [],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const bind = (area: AreaId) => (element: HTMLElement | null) => {
    if (element) labelsRef.current.set(area, element);
    else labelsRef.current.delete(area);
    sceneRef.current?.bindLabel(area, element);
  };

  return (
    <div className={focused ? "world-screen world-focused" : "world-screen"} onPointerDown={() => sound.unlock()}>
      <div className="world-canvas" ref={hostRef} />
      <div className="world-labels">
        {AREA_IDS.map((area) => {
          const gameId = WORLD_GAMES[area];
          if (!gameId) {
            return (
              <div key={area} className="world-anchor" ref={bind(area)}>
                <div className="world-label world-label-locked">{appText("world.locked")}</div>
              </div>
            );
          }
          const { manifest } = gameById(gameId);
          return (
            <div key={area} className="world-anchor" ref={bind(area)}>
              <button
                type="button"
                className="world-label world-label-game"
                onClick={() => open(area)}
                onPointerEnter={() => sceneRef.current?.setHovered(area)}
                onPointerLeave={() => sceneRef.current?.setHovered(null)}
              >
                <span className="world-label-name">{gameName(manifest)}</span>
                <span className="world-label-meta">{playersText(manifest)}</span>
              </button>
            </div>
          );
        })}
      </div>

      <div className="world-top">
        <button type="button" className="hud-button" onClick={onBack}>
          {appText("menu.back")}
        </button>
        <div className="world-hint">{appText("world.hint")}</div>
      </div>

      {focused && focusedGame && (
        <aside className="world-panel">
          <GameSetup game={gameById(focusedGame)} settings={settings} onChange={onChange} onStart={onStart} onClose={close} />
        </aside>
      )}
    </div>
  );
}
