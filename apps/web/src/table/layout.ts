// 卓の配置。卓の中心を原点に、x を右、z を手前、y を上にとる（単位はおよそ cm）
// カード置き場の並べ方は manifest の layout から決めるので、ゲームごとに画面を書かなくてよい
import { parseCard, SUITS, type CardId } from "@cards/cards";
import { zoneSlots, type GameManifest, type PlayerId, type ZoneView } from "@cards/engine";
import { toDesign, type Point, type Point3 } from "./stage.ts";

// トランプの大きさ（63×88 mm）。厚みは重ねたときに見えるよう少し厚くしている
export const CARD_W = 6.3;
export const CARD_H = 8.8;
export const CARD_T = 0.07;
// 卓の大きさ
export const TABLE_W = 96;
export const TABLE_D = 64;

// 席の色。コマ、席の表示、卓の上の区画に使う
export const SEAT_COLORS = ["#ff5a5f", "#3a86ff", "#22b573", "#ffb703", "#9b5de5", "#ff7f3f"];

export function seatColor(seat: PlayerId): string {
  return SEAT_COLORS[seat % SEAT_COLORS.length] ?? "#ffffff";
}

// 札の置き方。yaw は卓の上での向き、tilt は手前への傾き、spin は札の面の中での回転、flip は裏返し
export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  tilt: number;
  spin: number;
  flip: number;
  scale: number;
}

export type ZoneKind = "hand-self" | "hand-other" | "pile-top" | "pile" | "deck" | "row" | "grid";

export interface ZonePlace {
  key: string;
  kind: ZoneKind;
  anchor: Point3;
  yaw: number;
  owner: PlayerId | null;
  // 札を横に広げてよい幅。席が多いときは隣の席と重ならない幅にする
  span: number;
}

export type ModelZone = ZoneView;
export type Model = Record<string, ModelZone>;

export interface Targets {
  faces: Map<CardId, Pose>;
  backs: Map<string, Pose[]>;
}

export interface Seat {
  spot: Point3;
  yaw: number;
}

// 札が卓に触れないよう、厚みの半分だけ浮かせる
const LIFT = CARD_T / 2 + 0.02;
const LAYER = CARD_T + 0.006;
const CENTER: Point3 = { x: 0, y: 0, z: -2 };
const SELF_SPOT: Point3 = { x: -36, y: 0, z: 18 };
// 自分の手札は卓の手前の宙に持ち、カメラに向けて傾ける
const SELF_HAND: Point3 = { x: 0, y: 10, z: 33 };
const SELF_TILT = 0.55;
// 自分以外の席を楕円の上に置く角度（度）。自分の次の席を左に置き、奥を回って右へ並べる
const OPPONENT_ANGLES: Record<number, number[]> = {
  1: [270],
  2: [215, 325],
  3: [190, 270, 350],
  4: [190, 243, 297, 350],
  5: [188, 228, 270, 312, 352],
};
const RING_X = 36;
const RING_Z = 22.5;
// スートごとの列（suit-grid）。行はスート（♠♥♦♣）、列は A〜K
// 幅は、奥の席の手札に重ならないよう、5人以上では狭める。札の大きさと行の間隔は幅に合わせる
const GRID_CENTER: Point3 = { x: 0, y: 0, z: 1 };
const GRID_WIDTH = 44;
const GRID_WIDTH_CROWDED = 36;
const GRID_ROW_RATIO = 1.56;

export function seatOf(seat: PlayerId, viewer: PlayerId, playerCount: number): Seat {
  if (seat === viewer) return { spot: SELF_SPOT, yaw: 0 };
  const angles = OPPONENT_ANGLES[playerCount - 1] ?? OPPONENT_ANGLES[5] ?? [];
  const index = (seat - viewer - 1 + playerCount) % playerCount;
  const angle = ((angles[index] ?? 270) * Math.PI) / 180;
  const spot = { x: RING_X * Math.cos(angle), y: 0, z: RING_Z * Math.sin(angle) };
  // 札の上側が卓の中心を向くように回す
  return { spot, yaw: Math.atan2(spot.x, spot.z) };
}

// 卓の中心へ向かう向きと、席から見た右向き
function axes(yaw: number): { inward: Point3; right: Point3 } {
  return {
    inward: { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) },
    right: { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) },
  };
}

function along(origin: Point3, ...steps: [Point3, number][]): Point3 {
  const point = { ...origin };
  for (const [dir, amount] of steps) {
    point.x += dir.x * amount;
    point.y += dir.y * amount;
    point.z += dir.z * amount;
  }
  return point;
}

// 席の名前や点を出す札（HUD）の位置。コマの頭の少し上
export function panelAnchor(seat: PlayerId, viewer: PlayerId, playerCount: number): Point {
  const { spot } = seatOf(seat, viewer, playerCount);
  return toDesign({ x: spot.x, y: 6.6, z: spot.z });
}

export function zonePlaces(manifest: GameManifest, playerCount: number, viewer: PlayerId): Map<string, ZonePlace> {
  const places = new Map<string, ZonePlace>();
  let piles = 0;
  let rows = 0;
  for (const slot of zoneSlots(manifest, playerCount)) {
    const layout = slot.decl.layout;
    if (slot.owner !== null) {
      const seat = seatOf(slot.owner, viewer, playerCount);
      const { inward } = axes(seat.yaw);
      if (layout === "hand" && slot.owner === viewer) {
        places.set(slot.key, { key: slot.key, kind: "hand-self", anchor: SELF_HAND, yaw: 0, owner: slot.owner, span: 62 });
      } else if (layout === "hand") {
        const anchor = along(seat.spot, [inward, 7.5]);
        places.set(slot.key, { key: slot.key, kind: "hand-other", anchor, yaw: seat.yaw, owner: slot.owner, span: 22 });
      } else {
        const anchor = slot.owner === viewer ? { x: 0, y: 0, z: 13 } : along(seat.spot, [inward, 15]);
        places.set(slot.key, { key: slot.key, kind: "row", anchor, yaw: seat.yaw, owner: slot.owner, span: 30 });
      }
      continue;
    }
    if (layout === "pile-top") places.set(slot.key, { key: slot.key, kind: "pile-top", anchor: CENTER, yaw: 0, owner: null, span: 28 });
    else if (layout === "suit-grid") {
      const span = playerCount <= 4 ? GRID_WIDTH : GRID_WIDTH_CROWDED;
      places.set(slot.key, { key: slot.key, kind: "grid", anchor: GRID_CENTER, yaw: 0, owner: null, span });
    }
    else if (layout === "deck") places.set(slot.key, { key: slot.key, kind: "deck", anchor: CENTER, yaw: 0, owner: null, span: 0 });
    else if (layout === "pile") {
      places.set(slot.key, { key: slot.key, kind: "pile", anchor: { x: 24 - piles * 48, y: 0, z: 12 }, yaw: 0, owner: null, span: 0 });
      piles += 1;
    } else {
      places.set(slot.key, { key: slot.key, kind: "row", anchor: { x: 0, y: 0, z: 10 + rows * 9 }, yaw: 0, owner: null, span: 30 });
      rows += 1;
    }
  }
  // 他の席の手札は、いちばん近い隣の手札との間隔に収める
  const others = [...places.values()].filter((place) => place.kind === "hand-other");
  for (const place of others) {
    for (const other of others) {
      if (other === place) continue;
      const gap = Math.hypot(place.anchor.x - other.anchor.x, place.anchor.z - other.anchor.z);
      place.span = Math.min(place.span, gap * 0.78);
    }
  }
  return places;
}

// suit-grid の、スートの行（0〜3）と数字（1〜13）の位置と札の大きさ。ジョーカーは K の右に置く
export function gridSlot(place: ZonePlace, row: number, rank: number): { x: number; z: number; scale: number } {
  const column = place.span / 13;
  return {
    x: place.anchor.x + (rank - 7) * column,
    z: place.anchor.z + (row - (SUITS.length - 1) / 2) * column * GRID_ROW_RATIO,
    scale: column / CARD_W,
  };
}

// 置き場の中心に置いたときの姿勢。札をどこからともなく出すときに使う
export function anchorPose(place: ZonePlace | undefined): Pose {
  const anchor = place?.anchor ?? CENTER;
  const tilt = place?.kind === "hand-self" ? SELF_TILT : 0;
  return { x: anchor.x, y: anchor.y + LIFT, z: anchor.z, yaw: place?.yaw ?? 0, tilt, spin: 0, flip: 0, scale: 1 };
}

// カードごとに揺らぎを決めるための、ID からの安定した疑似乱数
function jitter(card: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < card.length; i++) h = Math.imul(h ^ card.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000 - 0.5;
}

function spread(count: number, maxSpacing: number, maxWidth: number): { spacing: number; start: number } {
  const spacing = count <= 1 ? 0 : Math.min(maxSpacing, maxWidth / (count - 1));
  return { spacing, start: -(spacing * (count - 1)) / 2 };
}

export interface HandState {
  selected: ReadonlySet<CardId>;
  hovered: CardId | null;
  // 自分の番で押せる札。null なら自分の番ではない
  enabled: ReadonlySet<CardId> | null;
}

export function computeTargets(model: Model, places: Map<string, ZonePlace>, groups: Map<string, CardId[][]>, hand: HandState): Targets {
  const faces = new Map<CardId, Pose>();
  const backs = new Map<string, Pose[]>();
  for (const [key, zone] of Object.entries(model)) {
    const place = places.get(key);
    if (!place) continue;
    if (place.kind === "pile-top" && zone.visible) {
      placePileTop(place, groups.get(key) ?? [zone.cards], faces);
      continue;
    }
    const list = zonePoses(key, zone, place, hand);
    if (zone.visible) {
      zone.cards.forEach((card, i) => {
        const target = list[i];
        if (target) faces.set(card, target);
      });
    } else {
      backs.set(key, list);
    }
  }
  return { faces, backs };
}

// 置き場の札を置く順に並べたときの、札ごとの姿勢
function zonePoses(key: string, zone: ModelZone, place: ZonePlace, hand: HandState): Pose[] {
  const count = zone.visible ? zone.cards.length : zone.count;
  const flip = zone.visible ? 0 : Math.PI;
  switch (place.kind) {
    case "hand-self":
      return selfHandPoses(zone, count, flip, place, hand);
    case "hand-other":
      return otherHandPoses(zone.visible, count, flip, place);
    case "pile":
      return pilePoses(key, zone, count, flip, place);
    case "deck":
      return stackPoses(count, Math.PI, place);
    case "pile-top":
      // 見える pile-top は組ごとに placePileTop で置くので、ここに来るのは伏せた札だけ
      return stackPoses(count, flip, place);
    case "row":
      return rowPoses(count, flip, place);
    case "grid":
      return zone.visible ? gridPoses(zone.cards, place) : stackPoses(count, flip, place);
  }
}

// 手に持った札。手前に傾けて扇形に開く
function selfHandPoses(zone: ModelZone, count: number, flip: number, place: ZonePlace, hand: HandState): Pose[] {
  const { spacing, start } = spread(count, 4.3, place.span);
  const up = { x: 0, y: Math.sin(SELF_TILT), z: -Math.cos(SELF_TILT) };
  const normal = { x: 0, y: Math.cos(SELF_TILT), z: Math.sin(SELF_TILT) };
  const right = { x: 1, y: 0, z: 0 };
  const list: Pose[] = [];
  for (let i = 0; i < count; i++) {
    const offset = start + i * spacing;
    const u = offset / 31;
    const card = zone.visible ? zone.cards[i] : undefined;
    // 選んだ札は持ち上げ、今使えない札は沈める
    const sunk = card !== undefined && hand.enabled !== null && !hand.enabled.has(card);
    const raised = card === undefined ? 0 : hand.selected.has(card) ? 2.2 : card === hand.hovered ? 0.7 : sunk ? -1.1 : 0;
    const point = along(place.anchor, [right, offset * 0.88], [up, raised - u * u * 1.4], [normal, i * 0.035]);
    list.push({ ...point, yaw: 0, tilt: SELF_TILT, spin: -u * 0.14, flip, scale: 0.88 });
  }
  return list;
}

// 卓に伏せて置いた札。席から卓の中心へ向けて扇形に開く
function otherHandPoses(visible: boolean, count: number, flip: number, place: ZonePlace): Pose[] {
  const { inward, right } = axes(place.yaw);
  const { spacing, start } = spread(count, visible ? 2.5 : 1.35, visible ? place.span : Math.min(15, place.span));
  const list: Pose[] = [];
  for (let i = 0; i < count; i++) {
    const offset = start + i * spacing;
    const u = offset / 11;
    const point = along(place.anchor, [right, offset], [inward, -u * u * 1.4]);
    list.push({ ...point, y: LIFT + i * LAYER, yaw: place.yaw, tilt: 0, spin: -u * 0.22, flip, scale: 0.78 });
  }
  return list;
}

// 出した単位（グループ）ごとに重ね、いちばん上の組をまっすぐ見せる
function placePileTop(place: ZonePlace, groups: readonly CardId[][], faces: Map<CardId, Pose>): void {
  const { anchor } = place;
  const top = groups.length - 1;
  groups.forEach((group, g) => {
    const depth = top - g;
    const back = Math.min(depth, 4);
    const { spacing, start } = spread(group.length, depth === 0 ? 5.2 : 3.6, place.span);
    group.forEach((card, i) => {
      const old = depth === 0 ? 0 : 1;
      faces.set(card, {
        x: anchor.x + start + i * spacing - back * 1.3 + jitter(card, 5) * 0.8 * old,
        y: LIFT + g * LAYER * 6 + i * LAYER,
        z: anchor.z - back * 1.1 + jitter(card, 6) * 0.8 * old,
        yaw: old * (-0.07 * back + jitter(card, 1) * 0.3),
        tilt: 0,
        spin: 0,
        flip: 0,
        scale: depth === 0 ? 1.12 : 1,
      });
    });
  });
}

// 少しずつずらして積んだ山（捨て札など）
function pilePoses(key: string, zone: ModelZone, count: number, flip: number, place: ZonePlace): Pose[] {
  const { anchor } = place;
  const list: Pose[] = [];
  for (let i = 0; i < count; i++) {
    const card = zone.visible ? (zone.cards[i] ?? "") : `${key}#${i}`;
    list.push({
      x: anchor.x + jitter(card, 2) * 3,
      y: LIFT + i * LAYER,
      z: anchor.z + jitter(card, 3) * 3,
      yaw: jitter(card, 4) * 1.1,
      tilt: 0,
      spin: 0,
      flip,
      scale: 0.84,
    });
  }
  return list;
}

// まっすぐ積んだ山
function stackPoses(count: number, flip: number, place: ZonePlace): Pose[] {
  const { anchor } = place;
  return Array.from({ length: count }, (_, i) => ({ x: anchor.x, y: LIFT + i * LAYER, z: anchor.z, yaw: 0, tilt: 0, spin: 0, flip, scale: 1 }));
}

// 札をスートの行と数字の列の決まった位置に置く
function gridPoses(cards: readonly CardId[], place: ZonePlace): Pose[] {
  return cards.map((id) => {
    const card = parseCard(id);
    const { x, z, scale } = card.kind === "joker" ? gridSlot(place, card.index - 1, 14) : gridSlot(place, SUITS.indexOf(card.suit), card.rank);
    return { x, y: LIFT, z, yaw: 0, tilt: 0, spin: 0, flip: 0, scale };
  });
}

// 席から見て横一列に並べる
function rowPoses(count: number, flip: number, place: ZonePlace): Pose[] {
  const { right } = axes(place.yaw);
  const { spacing, start } = spread(count, 4, place.span);
  const list: Pose[] = [];
  for (let i = 0; i < count; i++) {
    const point = along(place.anchor, [right, start + i * spacing]);
    list.push({ ...point, y: LIFT + i * LAYER, yaw: place.yaw, tilt: 0, spin: 0, flip, scale: 0.84 });
  }
  return list;
}
