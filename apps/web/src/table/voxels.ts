// ボクセル（小さな立方体の集まり）の模型を組み立て、1つの InstancedMesh にする
// 座標は整数の格子で書き、表に出ている立方体だけを描く
import { BoxGeometry, Color, InstancedMesh, MeshStandardMaterial, Object3D } from "three";

type ColorAt = number | ((x: number, y: number, z: number) => number | null);

// 座標から決まる 0〜1 の値。同じ場所は毎回同じ見た目になる
export function hash3(x: number, y: number, z: number, salt = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647) ^ Math.imul(salt, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// 色の候補から、座標で1つを選ぶ（石や葉のまだら模様）
export function mottled(colors: readonly number[], salt = 0): (x: number, y: number, z: number) => number {
  return (x, y, z) => colors[Math.floor(hash3(x, y, z, salt) * colors.length)] ?? colors[0] ?? 0xffffff;
}

// 座標は各軸 -512〜511 に収まる前提で、1つの数値にまとめて引く（文字列より速い）
const OFFSET = 512;
const SPAN = 1024;

export class Voxels {
  private cells = new Map<number, number>();

  private static key(x: number, y: number, z: number): number {
    return ((x + OFFSET) * SPAN + (y + OFFSET)) * SPAN + (z + OFFSET);
  }

  set(x: number, y: number, z: number, color: ColorAt): void {
    const value = typeof color === "number" ? color : color(x, y, z);
    if (value === null) this.cells.delete(Voxels.key(x, y, z));
    else this.cells.set(Voxels.key(x, y, z), value);
  }

  has(x: number, y: number, z: number): boolean {
    return this.cells.has(Voxels.key(x, y, z));
  }

  // 両端を含む直方体を埋める
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: ColorAt): void {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) {
      for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) {
        for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) this.set(x, y, z, color);
      }
    }
  }

  // 外から見える面のある立方体だけを描く。scale は1つの立方体の大きさ
  build(scale: number, material = new MeshStandardMaterial({ roughness: 0.85 })): InstancedMesh {
    const visible: [number, number, number, number][] = [];
    for (const [key, color] of this.cells) {
      const z = (key % SPAN) - OFFSET;
      const y = (Math.floor(key / SPAN) % SPAN) - OFFSET;
      const x = Math.floor(key / (SPAN * SPAN)) - OFFSET;
      const hidden =
        this.has(x + 1, y, z) && this.has(x - 1, y, z) && this.has(x, y + 1, z) && this.has(x, y - 1, z) && this.has(x, y, z + 1) && this.has(x, y, z - 1);
      if (!hidden) visible.push([x, y, z, color]);
    }
    const mesh = new InstancedMesh(new BoxGeometry(scale, scale, scale), material, Math.max(1, visible.length));
    const dummy = new Object3D();
    const color = new Color();
    visible.forEach(([x, y, z, value], i) => {
      dummy.position.set((x + 0.5) * scale, (y + 0.5) * scale, (z + 0.5) * scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.setHex(value));
    });
    mesh.count = visible.length;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
}
