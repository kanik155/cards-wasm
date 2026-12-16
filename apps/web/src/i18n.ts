// 文言の整形。ゲーム固有の文言は manifest の messages、画面共通の文言はここに置く
import { cardLabel } from "@cards/cards";
import type { GameManifest, PlayerId, Text } from "@cards/engine";

export const LOCALE = "ja";

const APP_MESSAGES: Record<string, string> = {
  "app.name": "カードゲームワールド",
  "app.subtitle": "CPU と遊ぶ、トランプのせかい",
  "menu.play": "あそぶ",
  "world.hint": "遊ぶゲームをえらんでください",
  "world.locked": "準備中",
  "world.players": "{min}〜{max}人",
  "world.cpu": "CPU と対戦",
  "world.others": "ほかのゲームを見る",
  "seat.you": "あなた",
  "seat.cpu": "CPU {n}",
  "menu.start": "はじめる",
  "menu.resume": "続きから",
  "menu.stats": "戦績",
  "menu.replays": "リプレイ",
  "menu.back": "もどる",
  "menu.quit": "タイトルへ",
  "menu.settings": "設定",
  "menu.log": "ログ",
  "settings.players": "人数",
  "settings.playersValue": "{n}人",
  "settings.level": "CPU の強さ",
  "settings.rules": "ルール",
  "settings.speed": "演出の速さ",
  "settings.sound": "効果音",
  "settings.bgm": "BGM",
  "settings.on": "ON",
  "settings.off": "OFF",
  "level.weak": "やさしい",
  "level.normal": "ふつう",
  "level.strong": "つよい",
  "speed.normal": "ふつう",
  "speed.fast": "はやい",
  "speed.instant": "演出なし",
  "game.thinking": "考え中",
  "game.choose": "どの出し方にしますか？",
  "game.cancel": "やめる",
  "game.cards": "{n}枚",
  "decision.default": "手を選んでください",
  "summary.title": "ラウンドの結果",
  "summary.next": "次へ",
  "result.title": "最終結果",
  "result.again": "もう一度",
  "result.place": "{place}位",
  "result.score": "{score}点",
  "result.saved": "リプレイに保存しました",
  "stats.title": "戦績",
  "stats.matches": "対戦数",
  "stats.winRate": "1位率",
  "stats.avgPlace": "平均順位",
  "stats.roundWins": "ラウンド1位",
  "stats.empty": "まだ対戦の記録がありません",
  "stats.reset": "戦績を消す",
  "replays.title": "リプレイ",
  "replays.empty": "まだリプレイがありません",
  "replays.open": "見る",
  "replays.delete": "消す",
  "replays.summary": "{players}人・{level}・{place}位",
  "replay.step": "{step} / {total}",
  "replay.play": "再生",
  "replay.pause": "一時停止",
  "replay.prev": "1手もどる",
  "replay.next": "1手進む",
  "replay.first": "最初へ",
  "replay.incompatible": "このリプレイは、今のルール定義の版では再生できません。",
};

export type Formatter = (text: Text | string) => string;

// 文言の {name} を埋める。埋める値がないところはそのまま残す
function fill(template: string, value: (name: string) => string | undefined): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) => value(name) ?? match);
}

// seatName は席の番号を「あなた」「CPU 1」のような名前にする
export function createFormatter(gameMessages: Record<string, string>, seatName: (seat: PlayerId) => string): Formatter {
  return (text) => {
    const { key, params } = typeof text === "string" ? { key: text, params: undefined } : text;
    return fill(gameMessages[key] ?? APP_MESSAGES[key] ?? key, (name) => {
      const value = params?.[name];
      if (value === undefined) return undefined;
      if (typeof value === "object" && "seat" in value) return seatName(value.seat);
      if (typeof value === "object" && "cards" in value) return value.cards.map(cardLabel).join(" ");
      return String(value);
    });
  };
}

export function seatNamer(humanSeat: PlayerId | null): (seat: PlayerId) => string {
  return (seat) => (seat === humanSeat ? appText("seat.you") : appText("seat.cpu", { n: seat }));
}

// ゲーム固有の文言（manifest の messages）
export function gameMessages(manifest: GameManifest): Record<string, string> {
  return manifest.messages[LOCALE] ?? {};
}

export function gameName(manifest: GameManifest): string {
  return gameMessages(manifest)["game.name"] ?? manifest.id;
}

// 「2〜6人・CPU と対戦」のような、遊べる人数の説明
export function playersText(manifest: GameManifest): string {
  const { min, max } = manifest.players;
  return `${appText("world.players", { min, max })}・${appText("world.cpu")}`;
}

export function appText(key: string, params?: Record<string, string | number>): string {
  return fill(APP_MESSAGES[key] ?? key, (name) => (params?.[name] === undefined ? undefined : String(params[name])));
}
