// ゲームを選ぶ世界に置くボクセルの模型。座標はボクセルの格子（1マスは世界の 0.5）で、正面は +z
import { hash3, mottled, Voxels } from "./voxels.ts";

const STONE = [0xf1e7d3, 0xe6d8bf, 0xf6efe2, 0xdccdb2];
const BASE = [0xc9c1b4, 0xbdb4a6, 0xd3ccc0];
const ROOF = [0x2d4f9e, 0x35599f, 0x274585];
const GOLD = [0xffc83d, 0xffb703, 0xffd966, 0xf2a900];
const WINDOW = 0x34405a;
const DOOR = 0x5a3b28;
const FLAG = 0xe63946;
const TRUNK = [0x8b5a2b, 0x7a4e25];
const LEAVES = [0x2f9e44, 0x37b24d, 0x2b8a3e, 0x40c057];
const ROCK = [0x8d939c, 0x7f8590, 0x9aa1ab, 0x868c96];
const SEA_ROCK = [0x2f3e66, 0x3b4c7a, 0x34446f];

// 段々のピラミッドの屋根。1段ごとに1マスずつ狭める
function pyramid(v: Voxels, x0: number, x1: number, y: number, z0: number, z1: number, colors: readonly number[]): number {
  let top = y;
  for (let i = 0; x0 + i <= x1 - i && z0 + i <= z1 - i; i++) {
    v.box(x0 + i, y + i, z0 + i, x1 - i, y + i, z1 - i, mottled(colors, 3));
    top = y + i;
  }
  return top;
}

function coinPile(v: Voxels, cx: number, cz: number, radius: number, height: number): void {
  for (let x = -radius; x <= radius; x++) {
    for (let z = -radius; z <= radius; z++) {
      const d = Math.hypot(x, z) / radius;
      if (d > 1) continue;
      const h = Math.floor((1 - d) * height + hash3(cx + x, 0, cz + z, 9) * 1.2);
      for (let y = 0; y <= h; y++) v.set(cx + x, y, cz + z, mottled(GOLD, 4));
    }
  }
}

function tower(v: Voxels, cx: number, cz: number, height: number): void {
  const stone = mottled(STONE, 1);
  v.box(cx - 2, 2, cz - 2, cx + 2, height, cz + 2, stone);
  for (const y of [6, 7, 11, 12]) if (y < height - 1) v.set(cx, y, cz + 2, WINDOW);
  const top = pyramid(v, cx - 3, cx + 3, height + 1, cz - 3, cz + 3, ROOF);
  v.box(cx, top + 1, cz, cx, top + 4, cz, 0xb08d57);
  v.box(cx + 1, top + 3, cz, cx + 2, top + 4, cz, FLAG);
}

// 大富豪の城。金貨の山と宝箱を門の前に置く
export function buildCastle(): Voxels {
  const v = new Voxels();
  const stone = mottled(STONE, 1);
  const base = mottled(BASE, 2);
  v.box(-17, 0, -12, 16, 0, 13, base);
  v.box(-15, 1, -10, 14, 1, 11, base);

  // 外の城壁と、上の凸凹
  v.box(-13, 2, -8, 12, 8, -8, stone);
  v.box(-13, 2, 9, 12, 8, 9, stone);
  v.box(-13, 2, -8, -13, 8, 9, stone);
  v.box(12, 2, -8, 12, 8, 9, stone);
  for (let x = -13; x <= 12; x += 2) {
    v.set(x, 9, -8, stone);
    v.set(x, 9, 9, stone);
  }
  for (let z = -8; z <= 9; z += 2) {
    v.set(-13, 9, z, stone);
    v.set(12, 9, z, stone);
  }
  // 門
  v.box(-2, 2, 9, 1, 6, 9, () => null);
  v.box(-2, 2, 8, 1, 6, 8, DOOR);
  v.box(-3, 7, 9, 2, 7, 9, mottled(GOLD, 5));

  // 天守
  v.box(-7, 2, -5, 6, 16, 3, stone);
  for (const y of [6, 7, 11, 12]) {
    for (const x of [-5, -2, 1, 4]) v.set(x, y, 3, WINDOW);
    for (const z of [-3, 0]) {
      v.set(-7, y, z, WINDOW);
      v.set(6, y, z, WINDOW);
    }
  }
  pyramid(v, -8, 7, 17, -6, 4, ROOF);
  // 天守の上の高い塔
  v.box(-2, 17, -3, 1, 25, 0, stone);
  v.box(-1, 21, 0, 0, 22, 0, WINDOW);
  const top = pyramid(v, -3, 2, 26, -4, 1, ROOF);
  v.box(-1, top + 1, -2, 0, top + 2, -1, mottled(GOLD, 6));

  for (const [cx, cz] of [
    [-13, -8],
    [12, -8],
    [-13, 9],
    [12, 9],
  ] as const) {
    tower(v, cx, cz, 14);
  }

  // 門の前の金貨と宝箱
  coinPile(v, -8, 15, 3, 3);
  coinPile(v, 6, 16, 2, 2);
  coinPile(v, -3, 18, 1, 1);
  v.box(9, 0, 13, 11, 1, 14, mottled(TRUNK, 7));
  v.box(9, 2, 13, 11, 2, 14, mottled(GOLD, 8));
  return v;
}

function addTree(v: Voxels, cx: number, cz: number, height: number, radius: number, salt: number): void {
  v.box(cx, 0, cz, cx, height - 1, cz, mottled(TRUNK, salt));
  const cy = height + radius - 1;
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dz = -radius; dz <= radius; dz++) {
        const d = Math.hypot(dx, dy * 1.15, dz);
        if (d <= radius + 0.3 - hash3(cx + dx, cy + dy, cz + dz, salt) * 0.9) v.set(cx + dx, cy + dy, cz + dz, mottled(LEAVES, salt + 1));
      }
    }
  }
}

// 段々の岩山
function addMountain(v: Voxels, cx: number, cz: number, radius: number, height: number, colors: readonly number[], salt: number): void {
  for (let y = 0; y < height; y++) {
    const r = radius * (1 - y / height);
    const reach = Math.ceil(r + 2);
    for (let x = -reach; x <= reach; x++) {
      for (let z = -reach; z <= reach; z++) {
        const noise = hash3((cx + x) >> 1, y >> 1, (cz + z) >> 1, salt) * 1.8;
        if (Math.hypot(x, z) <= r + noise - 0.9) v.set(cx + x, y, cz + z, mottled(colors, salt + 2));
      }
    }
  }
}

export function buildMountains(): Voxels {
  const v = new Voxels();
  addMountain(v, 0, 0, 9, 16, ROCK, 11);
  addMountain(v, -11, 5, 6, 10, ROCK, 12);
  addMountain(v, 10, 4, 5, 8, ROCK, 13);
  addMountain(v, -4, 10, 3, 4, ROCK, 14);
  return v;
}

// 湖に浮かぶ岩の島。根もとに白い波、上にヤシの木
export function buildIsland(): Voxels {
  const v = new Voxels();
  addMountain(v, 0, 0, 7, 9, SEA_ROCK, 21);
  for (let a = 0; a < 64; a++) {
    const angle = (a / 64) * Math.PI * 2;
    const r = 8 + hash3(a, 0, 0, 22) * 1.5;
    v.set(Math.round(Math.cos(angle) * r), 0, Math.round(Math.sin(angle) * r), hash3(a, 1, 0, 23) > 0.4 ? 0xffffff : 0xbfe8ff);
  }
  v.box(1, 9, 0, 1, 13, 0, mottled(TRUNK, 24));
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    for (let i = 1; i <= 3; i++) v.set(1 + dx * i, 14 - (i === 3 ? 1 : 0), dz * i, mottled(LEAVES, 25));
  }
  v.set(1, 14, 0, mottled(LEAVES, 25));
  return v;
}

// 牧場の赤い納屋と柵
export function buildBarn(): Voxels {
  const v = new Voxels();
  const red = mottled([0xd94848, 0xc93c3c, 0xe05555], 31);
  v.box(-6, 0, -4, 5, 6, 4, red);
  for (const [x, z] of [
    [-6, -4],
    [5, -4],
    [-6, 4],
    [5, 4],
  ] as const) {
    v.box(x, 0, z, x, 6, z, 0xf4f1ea);
  }
  v.box(-2, 0, 4, 1, 4, 4, 0xf4f1ea);
  for (let i = 0; i < 4; i++) {
    v.set(-2 + i, i, 4, 0xd94848);
    v.set(1 - i, i, 4, 0xd94848);
  }
  for (let i = 0; i <= 5; i++) v.box(-7, 7 + i, -5 + i, 6, 7 + i, 5 - i, mottled([0x6b4f3f, 0x5e4535], 32));
  // 柵
  const wood = mottled([0xa9784a, 0x9a6b40], 33);
  for (let x = -14; x <= 13; x += 3) {
    v.box(x, 0, 12, x, 2, 12, wood);
  }
  v.box(-14, 2, 12, 13, 2, 12, wood);
  for (let z = 6; z <= 12; z += 3) v.box(-14, 0, z, -14, 2, z, wood);
  v.box(-14, 2, 6, -14, 2, 12, wood);
  return v;
}

// 牧場を歩くブタ。正面は +x
export function buildPig(): Voxels {
  const v = new Voxels();
  const pink = mottled([0xf7b2b7, 0xf4a3a8, 0xf9bec2], 41);
  v.box(-3, 2, -2, 3, 5, 2, pink);
  v.box(4, 3, -2, 6, 6, 2, pink);
  v.box(7, 3, -1, 7, 4, 1, 0xe88990);
  v.set(6, 5, -2, 0x2b2d42);
  v.set(6, 5, 2, 0x2b2d42);
  v.set(5, 7, -2, 0xe88990);
  v.set(5, 7, 2, 0xe88990);
  for (const [x, z] of [
    [-2, -2],
    [2, -2],
    [-2, 2],
    [2, 2],
  ] as const) {
    v.box(x, 0, z, x, 1, z, 0xe88990);
  }
  v.set(-4, 4, 0, 0xe88990);
  return v;
}

// 世界のあちこちに置く木
export function buildForest(spots: readonly [number, number][], salt: number): Voxels {
  const v = new Voxels();
  spots.forEach(([x, z], i) => addTree(v, x, z, 3 + Math.floor(hash3(i, 0, 0, salt) * 3), 2 + Math.floor(hash3(i, 1, 0, salt) * 2), salt + i));
  return v;
}
