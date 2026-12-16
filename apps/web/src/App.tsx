import type { Level } from "@cards/ai";
import { resolveOptions, type Action, type Match, type MatchResult, type Options } from "@cards/engine";
import { useCallback, useEffect, useState } from "react";
import { sound } from "./audio/sound.ts";
import { countRoundWins } from "./game/rounds.ts";
import { GameSession, type SessionStart } from "./game/session.ts";
import { DEFAULT_GAME_ID, GAMES, gameById } from "./games.ts";
import { GameScreen } from "./screens/GameScreen.tsx";
import { ReplayScreen } from "./screens/ReplayScreen.tsx";
import { ReplaysScreen } from "./screens/ReplaysScreen.tsx";
import { StatsScreen } from "./screens/StatsScreen.tsx";
import { TitleScreen } from "./screens/TitleScreen.tsx";
import { WorldScreen } from "./screens/WorldScreen.tsx";
import {
  clearResume,
  LEGACY_GAME_ID,
  loadResume,
  loadSettings,
  recordStats,
  saveReplay,
  saveResume,
  saveSettings,
  type GameSettings,
  type ReplayEntry,
  type SavedMatch,
  type Settings,
} from "./storage.ts";

type Screen =
  | { kind: "title" }
  | { kind: "world" }
  | { kind: "game"; session: GameSession; level: Level }
  | { kind: "stats" }
  | { kind: "replays" }
  | { kind: "replay"; entry: ReplayEntry };

// 保存された設定が今のルール定義に合わなければ、合う分だけ残す
function sanitizeOptions(gameId: string, options: Options | undefined): Options {
  const manifest = gameById(gameId).manifest;
  const kept: Options = {};
  for (const option of manifest.options) {
    const value = options?.[option.id];
    if (value === undefined) continue;
    try {
      resolveOptions(manifest, { [option.id]: value });
      kept[option.id] = value;
    } catch {
      // 型や範囲が合わない値は捨てる
    }
  }
  return kept;
}

type SavedGame = { playerCount?: number | undefined; options?: Options | undefined };

// 保存された人数とルール設定のうち、今のルール定義に合うものを使う
function sanitizeGame(gameId: string, saved: SavedGame | undefined): GameSettings {
  const players = gameById(gameId).manifest.players;
  const count = saved?.playerCount;
  const playerCount = count !== undefined && count >= players.min && count <= players.max ? count : players.default;
  return { playerCount, options: sanitizeOptions(gameId, saved?.options) };
}

function initialSettings(): Settings {
  const saved = loadSettings();
  const savedGames: Record<string, SavedGame> = saved.games ?? {
    [LEGACY_GAME_ID]: { playerCount: saved.playerCount, options: saved.options },
  };
  return {
    gameId: saved.gameId !== undefined && saved.gameId in GAMES ? saved.gameId : DEFAULT_GAME_ID,
    games: Object.fromEntries(Object.keys(GAMES).map((id) => [id, sanitizeGame(id, savedGames[id])])),
    level: saved.level ?? "normal",
    speed: saved.speed ?? "normal",
    sound: saved.sound ?? true,
    bgm: saved.bgm ?? true,
  };
}

function randomSeed(): string {
  return crypto.randomUUID();
}

// URL に ?auto を付けると全員 CPU で対戦する（動作確認用。&game=sevens でゲームを、&players=6 で人数を選べる）
const autoParams = new URLSearchParams(window.location.search);
const AUTO = autoParams.has("auto");
let autoStarted = false;

export function App() {
  const [settings, setSettings] = useState<Settings>(initialSettings);
  const [screen, setScreen] = useState<Screen>({ kind: "title" });
  const [resume, setResume] = useState<SavedMatch | null>(() => loadResume());

  useEffect(() => saveSettings(settings), [settings]);
  // 音の出力は作るのに 0.2 秒ほどかかり、最初のクリックで作ると画面が止まる。起動後の空いた時間に作っておく
  useEffect(() => {
    if ("requestIdleCallback" in window) window.requestIdleCallback(() => sound.prepare(), { timeout: 2000 });
    else setTimeout(() => sound.prepare(), 800);
  }, []);
  useEffect(() => {
    sound.sfxEnabled = settings.sound;
    sound.setBgmEnabled(settings.bgm && screen.kind === "game");
  }, [settings.sound, settings.bgm, screen.kind]);

  const finishMatch = useCallback((level: Level, humanSeat: number | null, match: Match<unknown, Action>, result: MatchResult) => {
    clearResume();
    setResume(null);
    if (humanSeat === null) return;
    const game = gameById(match.record.gameId);
    const place = result.placements.indexOf(humanSeat) + 1;
    const { rounds, roundWins } = countRoundWins(game, match.record, humanSeat);
    recordStats(match.record.gameId, level, place, rounds, roundWins);
    void saveReplay({
      id: crypto.randomUUID(),
      gameId: match.record.gameId,
      level,
      humanSeat,
      record: match.record,
      result,
      finishedAt: Date.now(),
    });
  }, []);

  const startGame = useCallback(
    (start: SessionStart, level: Level, humanSeat: number | null, speed = settings.speed, newGameId = settings.gameId) => {
      sound.unlock();
      const gameId = "record" in start ? start.record.gameId : newGameId;
      const session = new GameSession({
        gameId,
        humanSeat,
        level,
        speed,
        start,
        onProgress: (record) => {
          if (humanSeat !== null) saveResume({ gameId, level, humanSeat, record, savedAt: Date.now() });
        },
        onFinish: (match, result) => finishMatch(level, humanSeat, match, result),
      });
      setScreen({ kind: "game", session, level });
    },
    [settings.gameId, settings.speed, finishMatch],
  );

  const startNew = useCallback(() => {
    const game = settings.games[settings.gameId] ?? sanitizeGame(settings.gameId, undefined);
    startGame({ seed: randomSeed(), playerCount: game.playerCount, options: game.options }, settings.level, 0);
  }, [startGame, settings.games, settings.gameId, settings.level]);

  const resumeGame = useCallback(() => {
    if (!resume) return;
    try {
      startGame({ record: resume.record }, resume.level, resume.humanSeat);
    } catch {
      // ルール定義の版が変わった記録は再開できない
      clearResume();
      setResume(null);
    }
  }, [resume, startGame]);

  const leaveGame = useCallback(() => {
    if (screen.kind === "game") screen.session.dispose();
    setResume(loadResume());
    setScreen({ kind: "title" });
  }, [screen]);

  useEffect(() => {
    // StrictMode で effect が2回走っても、起動時に一度だけ始める
    if (!AUTO || autoStarted) return;
    autoStarted = true;
    const rounds = Number(autoParams.get("rounds") ?? "1");
    const speed = autoParams.get("speed") === "normal" ? "normal" : "instant";
    const gameId = autoParams.get("game") ?? DEFAULT_GAME_ID;
    const playerCount = Number(autoParams.get("players") ?? "4");
    startGame({ seed: autoParams.get("seed") ?? randomSeed(), playerCount, options: { rounds } }, "weak", null, speed, gameId);
  }, [startGame]);

  switch (screen.kind) {
    case "title":
      return (
        <TitleScreen
          canResume={resume !== null}
          onPlay={() => {
            sound.play("click");
            setScreen({ kind: "world" });
          }}
          onResume={resumeGame}
          onStats={() => setScreen({ kind: "stats" })}
          onReplays={() => setScreen({ kind: "replays" })}
        />
      );
    case "world":
      return <WorldScreen settings={settings} onChange={setSettings} onStart={startNew} onBack={() => setScreen({ kind: "title" })} />;
    case "game":
      return (
        <GameScreen
          key={screen.session.record.seed}
          session={screen.session}
          settings={settings}
          onSettings={setSettings}
          onQuit={leaveGame}
          onAgain={() => {
            screen.session.dispose();
            startNew();
          }}
        />
      );
    case "stats":
      return <StatsScreen onBack={() => setScreen({ kind: "title" })} />;
    case "replays":
      return <ReplaysScreen onBack={() => setScreen({ kind: "title" })} onOpen={(entry) => setScreen({ kind: "replay", entry })} />;
    case "replay":
      return <ReplayScreen entry={screen.entry} settings={settings} onBack={() => setScreen({ kind: "replays" })} />;
  }
}
