// 端末への保存。設定・途中再開・戦績は localStorage、リプレイは件数が増えるので IndexedDB に置く
// どれも読めなくても遊べるように、失敗は握りつぶして既定値で続ける
import type { Level } from "@cards/ai";
import type { Action, MatchRecord, MatchResult, Options, PlayerId } from "@cards/engine";
import { del, entries, set } from "idb-keyval";

export type Speed = "normal" | "fast" | "instant";
export const SPEEDS: readonly Speed[] = ["normal", "fast", "instant"];

// ゲームごとの人数とルール設定
export interface GameSettings {
  playerCount: number;
  options: Options;
}

export interface Settings {
  // 最後に選んだゲーム
  gameId: string;
  games: Record<string, GameSettings>;
  level: Level;
  speed: Speed;
  sound: boolean;
  bgm: boolean;
}

// 1つのゲームしかなかったころの保存（設定の人数とルール、戦績）は、そのゲームのものとして読む
export const LEGACY_GAME_ID = "daifugo";

// そのころの設定は、人数とルールが直下にある
type SavedSettings = Partial<Settings> & Partial<GameSettings>;

export interface SavedMatch {
  gameId: string;
  level: Level;
  humanSeat: PlayerId;
  record: MatchRecord<Action>;
  savedAt: number;
}

export interface LevelStats {
  matches: number;
  wins: number;
  placeTotal: number;
  rounds: number;
  roundWins: number;
}

export type Stats = Partial<Record<Level, LevelStats>>;

// ゲームごとの戦績
export type AllStats = Record<string, Stats>;

export interface ReplayEntry {
  id: string;
  gameId: string;
  level: Level;
  humanSeat: PlayerId;
  record: MatchRecord<Action>;
  result: MatchResult;
  finishedAt: number;
}

const SETTINGS_KEY = "cards.settings.v1";
const RESUME_KEY = "cards.resume.v1";
const STATS_KEY = "cards.stats.v1";
const REPLAY_PREFIX = "cards.replay.v1.";
const MAX_REPLAYS = 30;

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 容量不足や無効化された保存領域では保存をあきらめる
  }
}

function remove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // 同上
  }
}

export function loadSettings(): SavedSettings {
  return readJson<SavedSettings>(SETTINGS_KEY) ?? {};
}

export function saveSettings(settings: Settings): void {
  writeJson(SETTINGS_KEY, settings);
}

export function loadResume(): SavedMatch | null {
  return readJson<SavedMatch>(RESUME_KEY);
}

export function saveResume(saved: SavedMatch): void {
  writeJson(RESUME_KEY, saved);
}

export function clearResume(): void {
  remove(RESUME_KEY);
}

export function loadStats(): AllStats {
  const saved = readJson<Record<string, unknown>>(STATS_KEY) ?? {};
  // 1つのゲームしかなかったころの戦績は、難易度ごとの値が直下にある
  const levels = new Set<string>(["weak", "normal", "strong"]);
  if (Object.keys(saved).some((key) => levels.has(key))) return { [LEGACY_GAME_ID]: saved as Stats };
  return saved as AllStats;
}

export function clearStats(): void {
  remove(STATS_KEY);
}

export function recordStats(gameId: string, level: Level, place: number, rounds: number, roundWins: number): void {
  const all = loadStats();
  const stats = all[gameId] ?? {};
  const current = stats[level] ?? { matches: 0, wins: 0, placeTotal: 0, rounds: 0, roundWins: 0 };
  stats[level] = {
    matches: current.matches + 1,
    wins: current.wins + (place === 1 ? 1 : 0),
    placeTotal: current.placeTotal + place,
    rounds: current.rounds + rounds,
    roundWins: current.roundWins + roundWins,
  };
  writeJson(STATS_KEY, { ...all, [gameId]: stats });
}

export async function listReplays(): Promise<ReplayEntry[]> {
  try {
    const all = await entries<string, ReplayEntry>();
    return all
      .filter(([key]) => typeof key === "string" && key.startsWith(REPLAY_PREFIX))
      .map(([, value]) => value)
      .sort((a, b) => b.finishedAt - a.finishedAt);
  } catch {
    return [];
  }
}

export async function saveReplay(entry: ReplayEntry): Promise<void> {
  try {
    await set(REPLAY_PREFIX + entry.id, entry);
    const all = await listReplays();
    for (const old of all.slice(MAX_REPLAYS)) await del(REPLAY_PREFIX + old.id);
  } catch {
    // リプレイを残せなくても対戦は続ける
  }
}

export async function deleteReplay(id: string): Promise<void> {
  try {
    await del(REPLAY_PREFIX + id);
  } catch {
    // 同上
  }
}
