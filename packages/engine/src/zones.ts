import type { GameManifest, ZoneDecl } from "./manifest.ts";
import type { PlayerId } from "./types.ts";

export interface ZoneSlot {
  key: string;
  decl: ZoneDecl;
  // each-player の置き場なら持ち主の席、table なら null
  owner: PlayerId | null;
}

export function zoneKey(id: string, player?: PlayerId): string {
  return player === undefined ? id : `${id}:${player}`;
}

export function zoneSlots(manifest: GameManifest, playerCount: number): ZoneSlot[] {
  const slots: ZoneSlot[] = [];
  for (const decl of manifest.zones) {
    if (decl.owner === "table") {
      slots.push({ key: zoneKey(decl.id), decl, owner: null });
    } else {
      for (let player = 0; player < playerCount; player++) {
        slots.push({ key: zoneKey(decl.id, player), decl, owner: player });
      }
    }
  }
  return slots;
}

export function canSee(slot: ZoneSlot, viewer: PlayerId | null): boolean {
  switch (slot.decl.visibility) {
    case "public":
      return true;
    case "owner":
      return viewer !== null && slot.owner === viewer;
    case "hidden":
      return false;
  }
}
