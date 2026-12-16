// 卓の周りの 3D の部品。卓、床、照明、席のコマ、飾りのチップとサイコロ
// どれもゲームの中身は知らない。席の位置とカード置き場の位置、ゲーム名だけを受け取る
import {
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  InstancedMesh,
  Fog,
  Group,
  HemisphereLight,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  RingGeometry,
  Scene,
  ShapeGeometry,
  SphereGeometry,
  Vector2,
  type Object3D,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { canvasTexture, FONT_FAMILY, roundedRectShape } from "./cardArt.ts";
import { SUITS } from "@cards/cards";
import { CARD_H, CARD_W, gridSlot, SEAT_COLORS, TABLE_D, TABLE_W, type ZonePlace } from "./layout.ts";

const BACKGROUND = 0xeef1f6;
const FELT = "#27a48f";
const FELT_DARK = "#1d8a78";
const RIM = 0x1b7d6d;
const TABLE_THICKNESS = 3.4;
const FLOOR_Y = -TABLE_THICKNESS;

export function setupScene(scene: Scene): void {
  scene.background = new Color(BACKGROUND);
  scene.fog = new Fog(BACKGROUND, 170, 420);
  scene.add(new HemisphereLight(0xffffff, 0xc9d3e2, 1.9));
  const sun = new DirectionalLight(0xffffff, 2.3);
  sun.position.set(-34, 96, 46);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const cam = sun.shadow.camera;
  cam.left = -80;
  cam.right = 80;
  cam.top = 64;
  cam.bottom = -64;
  cam.near = 20;
  cam.far = 260;
  sun.shadow.radius = 3;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
}

// 紙吹雪。席の色に1色を足した色で、板を1枚ずつ色分けして描く
export const CONFETTI_COLORS = [...SEAT_COLORS, "#4ecdc4"];

export function createConfettiMesh(count: number, width: number, height: number): InstancedMesh<PlaneGeometry, MeshBasicMaterial> {
  return new InstancedMesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ side: DoubleSide }), count);
}

export function createFloor(): Mesh {
  const texture = canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = "#eef1f6";
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "#dde3ec";
    ctx.lineWidth = 3;
    ctx.strokeRect(0, 0, 256, 256);
    ctx.strokeStyle = "#e5e9f0";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(128, 0);
    ctx.lineTo(128, 256);
    ctx.moveTo(0, 128);
    ctx.lineTo(256, 128);
    ctx.stroke();
  }, 8);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(70, 70);
  const floor = new Mesh(new PlaneGeometry(1400, 1400), new MeshStandardMaterial({ map: texture, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR_Y;
  floor.receiveShadow = true;
  return floor;
}

export interface TableDecor {
  title: string;
  places: ZonePlace[];
  seats: { spot: { x: number; z: number }; yaw: number; color: string; self: boolean }[];
}

// 卓の天板に、ゲーム名、席の区画、捨て札の枠、スートごとの列の枠を描く
function drawFelt(ctx: CanvasRenderingContext2D, scale: number, decor: TableDecor): void {
  const w = TABLE_W * scale;
  const h = TABLE_D * scale;
  ctx.fillStyle = FELT;
  ctx.fillRect(0, 0, w, h);
  const gradient = ctx.createRadialGradient(w / 2, h / 2, h * 0.1, w / 2, h / 2, w * 0.62);
  gradient.addColorStop(0, "rgba(255, 255, 255, 0.10)");
  gradient.addColorStop(1, "rgba(0, 40, 30, 0.10)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);
  const at = (x: number, z: number) => [(x + TABLE_W / 2) * scale, (z + TABLE_D / 2) * scale] as const;

  ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
  ctx.lineWidth = 0.35 * scale;
  ctx.beginPath();
  ctx.roundRect(2.2 * scale, 2.2 * scale, w - 4.4 * scale, h - 4.4 * scale, 3.5 * scale);
  ctx.stroke();

  // ゲーム名を天板に大きく印字する
  ctx.save();
  const [tx, ty] = at(0, -1);
  ctx.translate(tx, ty);
  ctx.font = `800 ${14 * scale}px ${FONT_FAMILY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(255, 255, 255, 0.15)";
  ctx.fillText(decor.title, 0, 0);
  ctx.restore();

  // 席の区画。席の色の縁取りを付ける。席が多いときは隣と重ならない幅にする
  const centers = decor.seats.filter((seat) => !seat.self).map((seat) => ({ x: seat.spot.x * 0.8, z: seat.spot.z * 0.8 }));
  let nearest = Infinity;
  for (const a of centers) for (const b of centers) if (a !== b) nearest = Math.min(nearest, Math.hypot(a.x - b.x, a.z - b.z));
  const matWidth = Math.max(14, Math.min(24, nearest * 0.92));
  for (const seat of decor.seats) {
    const [sx, sy] = seat.self ? at(0, TABLE_D / 2 - 4.6) : at(seat.spot.x * 0.8, seat.spot.z * 0.8);
    const mw = (seat.self ? 72 : matWidth) * scale;
    const mh = (seat.self ? 8 : 13) * scale;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(-seat.yaw);
    ctx.beginPath();
    ctx.roundRect(-mw / 2, -mh / 2, mw, mh, 2.4 * scale);
    ctx.fillStyle = FELT_DARK;
    ctx.globalAlpha = 0.55;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 0.45 * scale;
    ctx.strokeStyle = seat.color;
    ctx.stroke();
    ctx.restore();
  }

  // 捨て札の山の枠
  ctx.setLineDash([1.2 * scale, 0.9 * scale]);
  ctx.lineWidth = 0.32 * scale;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.42)";
  for (const place of decor.places) {
    if (place.kind === "pile") {
      const [px, py] = at(place.anchor.x, place.anchor.z);
      ctx.beginPath();
      ctx.arc(px, py, (CARD_W + 1.6) * scale, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);
  for (const place of decor.places) {
    if (place.kind === "grid") drawGrid(ctx, scale, at, place);
  }
}

// スートごとの列。札を置く位置の枠を描く
function drawGrid(ctx: CanvasRenderingContext2D, scale: number, at: (x: number, z: number) => readonly [number, number], place: ZonePlace): void {
  ctx.save();
  ctx.lineWidth = 0.22 * scale;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.3)";
  ctx.fillStyle = "rgba(0, 40, 30, 0.12)";
  SUITS.forEach((_, row) => {
    for (let rank = 1; rank <= 13; rank++) {
      const slot = gridSlot(place, row, rank);
      const [x, y] = at(slot.x, slot.z);
      const w = CARD_W * slot.scale * scale;
      const h = CARD_H * slot.scale * scale;
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - h / 2, w, h, 0.5 * scale);
      ctx.fill();
      ctx.stroke();
    }
  });
  ctx.restore();
}

export function createTable(decor: TableDecor, anisotropy: number): Group {
  const group = new Group();
  const body = new Mesh(
    new RoundedBoxGeometry(TABLE_W, TABLE_THICKNESS, TABLE_D, 4, 2.4),
    new MeshStandardMaterial({ color: RIM, roughness: 0.7 }),
  );
  body.position.y = -TABLE_THICKNESS / 2;
  body.receiveShadow = true;
  body.castShadow = true;
  group.add(body);

  const scale = 2048 / TABLE_W;
  const texture = canvasTexture(2048, Math.round(TABLE_D * scale), (ctx) => drawFelt(ctx, scale, decor), anisotropy);
  const geometry = new ShapeGeometry(roundedRectShape(TABLE_W - 1.6, TABLE_D - 1.6, 1.8), 8);
  // 形の座標から、天板全体に対する絵の位置を求める
  const uv = geometry.attributes.uv;
  const position = geometry.attributes.position;
  if (uv && position) {
    for (let i = 0; i < uv.count; i++) uv.setXY(i, position.getX(i) / TABLE_W + 0.5, position.getY(i) / TABLE_D + 0.5);
  }
  geometry.rotateX(-Math.PI / 2);
  const felt = new Mesh(geometry, new MeshStandardMaterial({ map: texture, roughness: 0.95 }));
  felt.position.y = 0.012;
  felt.receiveShadow = true;
  group.add(felt);
  return group;
}

// 席のコマ。頭の丸い駒の形をろくろで回して作る
export function createMeeple(color: string): Group {
  const group = new Group();
  const material = new MeshStandardMaterial({ color, roughness: 0.38 });
  const profile = [
    [0, 0],
    [1.55, 0],
    [1.62, 0.16],
    [1.58, 0.46],
    [1.2, 0.62],
    [0.98, 1.5],
    [0.76, 2.35],
    [0.98, 2.5],
    [1.0, 2.68],
    [0.62, 2.84],
    [0, 2.9],
  ].map(([r, y]) => new Vector2(r, y));
  const body = new Mesh(new LatheGeometry(profile, 28), material);
  const head = new Mesh(new SphereGeometry(1.02, 24, 18), material);
  head.position.y = 3.62;
  for (const part of [body, head]) {
    part.castShadow = true;
    part.receiveShadow = true;
  }
  group.add(body, head);
  group.scale.setScalar(1.12);
  return group;
}

// 番が来た席のコマの足元に出す輪
export function createTurnRing(): Mesh {
  const ring = new Mesh(new RingGeometry(2.3, 3.0, 48), new MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.95 }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.05;
  ring.visible = false;
  return ring;
}

export function createChipStack(color: string, count: number): Group {
  const group = new Group();
  const material = new MeshStandardMaterial({ color, roughness: 0.45 });
  const stripe = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
  const geometry = new CylinderGeometry(2.2, 2.2, 0.52, 32);
  const band = new CylinderGeometry(2.21, 2.21, 0.14, 32);
  for (let i = 0; i < count; i++) {
    const chip = new Mesh(geometry, material);
    chip.position.set(Math.sin(i * 2.1) * 0.12, 0.26 + i * 0.55, Math.cos(i * 1.7) * 0.12);
    const line = new Mesh(band, stripe);
    line.position.copy(chip.position);
    for (const part of [chip, line]) part.castShadow = true;
    group.add(chip, line);
  }
  return group;
}

// サイコロの目を面ごとに描く
function dieMaterials(): MeshStandardMaterial[] {
  const pips: Record<number, [number, number][]> = {
    1: [[0.5, 0.5]],
    2: [[0.28, 0.28], [0.72, 0.72]],
    3: [[0.26, 0.26], [0.5, 0.5], [0.74, 0.74]],
    4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
    5: [[0.27, 0.27], [0.73, 0.27], [0.5, 0.5], [0.27, 0.73], [0.73, 0.73]],
    6: [[0.28, 0.25], [0.72, 0.25], [0.28, 0.5], [0.72, 0.5], [0.28, 0.75], [0.72, 0.75]],
  };
  // three.js の箱の面の順（+x, -x, +y, -y, +z, -z）に、向かい合う面の和が 7 になるよう並べる
  return [3, 4, 1, 6, 2, 5].map(
    (value) =>
      new MeshStandardMaterial({
        roughness: 0.3,
        map: canvasTexture(128, 128, (ctx) => {
          ctx.fillStyle = "#ff4d5e";
          ctx.fillRect(0, 0, 128, 128);
          ctx.fillStyle = "#ffffff";
          for (const [x, y] of pips[value] ?? []) {
            ctx.beginPath();
            ctx.arc(x * 128, y * 128, value === 1 ? 17 : 12, 0, Math.PI * 2);
            ctx.fill();
          }
        }),
      }),
  );
}

export function createDie(): Mesh {
  const die = new Mesh(new RoundedBoxGeometry(5, 5, 5, 4, 0.9), dieMaterials());
  die.castShadow = true;
  return die;
}

// 卓の周りの床に置く飾り
export function createProps(): Object3D[] {
  const props: Object3D[] = [];
  const dice: [number, number, number][] = [
    [-55, -29, 0.5],
    [56, -24, 1.2],
  ];
  for (const [x, z, yaw] of dice) {
    const die = createDie();
    die.position.set(x, FLOOR_Y + 2.5, z);
    die.rotation.y = yaw;
    props.push(die);
  }
  const chips: [string, number, number, number][] = [
    ["#ffb703", 5, -60, -12],
    ["#3a86ff", 3, -66, 6],
    ["#ff5a5f", 4, 62, -8],
    ["#22b573", 2, 62, -38],
  ];
  for (const [color, count, x, z] of chips) {
    const stack = createChipStack(color, count);
    stack.position.set(x, FLOOR_Y, z);
    props.push(stack);
  }
  return props;
}

export function disposeTree(root: Object3D): void {
  root.traverse((object) => {
    // 影を落とすライトは影の領域を持っているので、それも手放す
    if (object instanceof DirectionalLight) object.dispose();
    if (!(object instanceof Mesh)) return;
    object.geometry.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (material instanceof MeshStandardMaterial || material instanceof MeshBasicMaterial) material.map?.dispose();
      material.dispose();
    }
  });
}

