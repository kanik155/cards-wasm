// タイトル画面。白い空間に 3D の道具が浮かぶ背景に、カードゲームワールドのロゴと入口を置く
import { useRef } from "react";
import { sound } from "../audio/sound.ts";
import { appText } from "../i18n.ts";
import { TitleScene } from "../table/titleScene.ts";
import { useScene } from "../ui/useScene.ts";

interface Props {
  canResume: boolean;
  onPlay(): void;
  onResume(): void;
  onStats(): void;
  onReplays(): void;
}

// ロゴの上に並べる、トランプの道具の絵
function LogoIcons() {
  return (
    <div className="logo-icons" aria-hidden="true">
      <svg viewBox="0 0 40 40" width="38" height="38">
        <rect x="6" y="9" width="17" height="24" rx="3" fill="#2ec4b6" transform="rotate(-14 14 21)" />
        <rect x="16" y="7" width="17" height="24" rx="3" fill="#ff5a5f" stroke="#fff" strokeWidth="2" transform="rotate(10 24 19)" />
      </svg>
      <svg viewBox="0 0 40 40" width="38" height="38">
        <path d="M20 5 C28 13 35 17 35 24 C35 29 29 31 24 28 L26 35 H14 L16 28 C11 31 5 29 5 24 C5 17 12 13 20 5 Z" fill="#2b2d42" />
      </svg>
      <svg viewBox="0 0 40 40" width="38" height="38">
        <path d="M6 31 L8 12 L15 20 L20 7 L25 20 L32 12 L34 31 Z" fill="#ffb703" />
        <rect x="6" y="29" width="28" height="5" rx="2" fill="#e0a93a" />
        <circle cx="20" cy="22" r="2.6" fill="#ff5a5f" />
      </svg>
      <svg viewBox="0 0 40 40" width="38" height="38">
        <path d="M20 34 C8 26 5 20 5 14 C5 9 9 6 13 6 C16 6 18.5 8 20 10.5 C21.5 8 24 6 27 6 C31 6 35 9 35 14 C35 20 32 26 20 34 Z" fill="#ff4d6d" />
      </svg>
      <svg viewBox="0 0 40 40" width="38" height="38">
        <ellipse cx="20" cy="30" rx="13" ry="5" fill="#e0a93a" />
        <rect x="7" y="20" width="26" height="10" fill="#ffb703" />
        <ellipse cx="20" cy="20" rx="13" ry="5" fill="#ffd166" />
        <ellipse cx="20" cy="20" rx="7" ry="2.6" fill="none" stroke="#e0a93a" strokeWidth="2" />
      </svg>
    </div>
  );
}

export function TitleScreen({ canResume, onPlay, onResume, onStats, onReplays }: Props) {
  // 背景の 3D。画面を離れたら片付ける
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<TitleScene | null>(null);
  useScene(hostRef, sceneRef, (host) => TitleScene.create(host), () => undefined, []);

  return (
    <div className="title-screen" onPointerDown={() => sound.unlock()}>
      <div className="title-scene" ref={hostRef} aria-hidden="true" />
      <main className="title-main">
        <div className="logo-plate">
          <LogoIcons />
          <h1 className="logo">{appText("app.name")}</h1>
          <span className="logo-sub" aria-hidden="true">
            CARD GAME WORLD
          </span>
        </div>
        <p className="subtitle">{appText("app.subtitle")}</p>
        <nav className="title-menu">
          <button type="button" className="btn btn-primary btn-big btn-play" onClick={onPlay}>
            {appText("menu.play")}
          </button>
          {canResume && (
            <button type="button" className="btn btn-secondary" onClick={onResume}>
              {appText("menu.resume")}
            </button>
          )}
          <div className="title-links">
            <button type="button" className="btn btn-ghost" onClick={onStats}>
              {appText("menu.stats")}
            </button>
            <button type="button" className="btn btn-ghost" onClick={onReplays}>
              {appText("menu.replays")}
            </button>
          </div>
        </nav>
      </main>
    </div>
  );
}
