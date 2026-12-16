// プレイヤーごとの見え方。画面にも CPU にも、将来のオンライン対戦の通信にも、ここで伏せたものだけを渡す
import type { CardId } from "@cards/cards";
import type { GameManifest } from "./manifest.ts";
import type { GameEvent, GameState, PlayerId, PlayerView, ZoneView } from "./types.ts";
import { cloneJson } from "./json.ts";
import { canSee, zoneSlots, type ZoneSlot } from "./zones.ts";

export function viewOf<Vars>(
  manifest: GameManifest,
  state: GameState<Vars>,
  options: { viewer: PlayerId | null; playerCount: number; universe: readonly CardId[] },
): PlayerView<Vars> {
  const zones: Record<string, ZoneView> = {};
  for (const slot of zoneSlots(manifest, options.playerCount)) {
    const cards = state.zones[slot.key] ?? [];
    zones[slot.key] = canSee(slot, options.viewer)
      ? { visible: true, cards: [...cards] }
      : { visible: false, count: cards.length };
  }
  return {
    viewer: options.viewer,
    playerCount: options.playerCount,
    zones,
    vars: cloneJson(state.vars),
    universe: [...options.universe],
  };
}

// リプレイ用。すべてのカード置き場を表向きにする
export function fullView<Vars>(
  manifest: GameManifest,
  state: GameState<Vars>,
  options: { playerCount: number; universe: readonly CardId[] },
): PlayerView<Vars> {
  const zones: Record<string, ZoneView> = {};
  for (const slot of zoneSlots(manifest, options.playerCount)) {
    zones[slot.key] = { visible: true, cards: [...(state.zones[slot.key] ?? [])] };
  }
  return { viewer: null, playerCount: options.playerCount, zones, vars: cloneJson(state.vars), universe: [...options.universe] };
}

// move イベントは、移動元か移動先が見える人にだけカードを見せ、それ以外には枚数だけを伝える
export function eventFor(
  manifest: GameManifest,
  playerCount: number,
  event: GameEvent,
  viewer: PlayerId | null,
): GameEvent {
  if (event.type !== "move") return event;
  const slots = new Map<string, ZoneSlot>(zoneSlots(manifest, playerCount).map((slot) => [slot.key, slot]));
  const from = slots.get(String(event["from"]));
  const to = slots.get(String(event["to"]));
  if ((from && canSee(from, viewer)) || (to && canSee(to, viewer))) return event;
  const cards = event["cards"];
  return { type: "move", from: event["from"], to: event["to"], count: Array.isArray(cards) ? cards.length : 0 };
}
