// タイトル画面の背景。白い空間に、札、コマ、チップ、サイコロがゆっくり回りながら浮かぶ
// 中央にはロゴとメニューが載るので、部品は画面の端と角に寄せる
import type { CardId } from "@cards/cards";
import {
  Color,
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  Vector3,
  type WebGLRenderer,
  type Object3D,
} from "three";
import { CardFactory } from "./cardArt.ts";
import { SEAT_COLORS } from "./layout.ts";
import { createChipStack, createDie, createMeeple, disposeTree } from "./scenery.ts";
import { prepareScene } from "./warmup.ts";
import { leaseRenderer, maxAnisotropy, ownsRenderer, prefersStill, returnRenderer, waitForFont } from "./gl.ts";

const BACKGROUND = 0xf7f8fb;
const DISTANCE = 90;
const FOV = 34;

type Kind = { card: CardId } | { back: true } | { meeple: string } | { chips: string; count: number } | { die: true };

// 画面の端からの位置（-1〜1）、奥行き、大きさ
interface Placement {
  kind: Kind;
  nx: number;
  ny: number;
  z: number;
  scale: number;
}

const PLACEMENTS: Placement[] = [
  { kind: { card: "SA" }, nx: -0.84, ny: 0.5, z: 8, scale: 1.25 },
  { kind: { meeple: SEAT_COLORS[0] ?? "#ff5a5f" }, nx: -0.74, ny: -0.12, z: 4, scale: 1.4 },
  { kind: { chips: "#ffb703", count: 5 }, nx: -0.9, ny: -0.58, z: 0, scale: 1.2 },
  { kind: { back: true }, nx: -0.66, ny: -0.88, z: 14, scale: 1.2 },
  { kind: { die: true }, nx: -0.58, ny: 0.86, z: -8, scale: 1 },
  { kind: { card: "X1" }, nx: -0.96, ny: 0.02, z: -14, scale: 1.2 },
  { kind: { meeple: SEAT_COLORS[3] ?? "#ffb703" }, nx: -0.36, ny: 0.95, z: -26, scale: 1 },
  { kind: { die: true }, nx: 0.8, ny: 0.42, z: 10, scale: 1.5 },
  { kind: { card: "HK" }, nx: 0.9, ny: -0.16, z: 4, scale: 1.25 },
  { kind: { meeple: SEAT_COLORS[1] ?? "#3a86ff" }, nx: 0.72, ny: -0.66, z: 2, scale: 1.4 },
  { kind: { chips: "#ff5a5f", count: 4 }, nx: 0.95, ny: 0.86, z: -6, scale: 1.1 },
  { kind: { card: "D7" }, nx: 0.6, ny: 0.9, z: -14, scale: 1.1 },
  { kind: { meeple: SEAT_COLORS[2] ?? "#22b573" }, nx: 0.96, ny: -0.86, z: 12, scale: 1.2 },
  { kind: { back: true }, nx: 0.62, ny: -0.98, z: 16, scale: 1.2 },
  { kind: { card: "C2" }, nx: 0.36, ny: 0.98, z: -28, scale: 1 },
  { kind: { chips: "#3a86ff", count: 3 }, nx: -0.98, ny: 0.92, z: -20, scale: 1 },
];

interface Item {
  object: Object3D;
  placement: Placement;
  axis: Vector3;
  speed: number;
  phase: number;
}

export class TitleScene {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(FOV, 16 / 9, 1, 400);
  private host: HTMLElement;
  private factory: CardFactory;
  private items: Item[] = [];
  private observer: ResizeObserver;
  private still: boolean;
  private stopped = false;

  private constructor(host: HTMLElement) {
    const renderer = leaseRenderer(this, host, false);
    this.host = host;
    this.renderer = renderer;
    this.factory = new CardFactory(maxAnisotropy(renderer));
    this.still = prefersStill();
    this.scene.background = new Color(BACKGROUND);
    this.scene.add(new HemisphereLight(0xffffff, 0xd5dbe6, 2.2));
    const sun = new DirectionalLight(0xffffff, 1.8);
    sun.position.set(-30, 60, 80);
    this.scene.add(sun);
    this.camera.position.set(0, 0, DISTANCE);

    PLACEMENTS.forEach((placement, i) => {
      const object = this.build(placement.kind);
      object.scale.multiplyScalar(placement.scale);
      object.rotation.set(i * 1.3, i * 2.1, i * 0.7);
      this.scene.add(object);
      // 回り方は並び順から決める（毎回同じ見た目にする）
      const axis = new Vector3(Math.sin(i * 1.7), Math.cos(i * 2.3), Math.sin(i * 0.9 + 1)).normalize();
      this.items.push({ object, placement, axis, speed: 0.18 + (i % 5) * 0.05, phase: i * 0.9 });
    });

    this.resize();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
  }

  // シェーダーと絵を先に用意してから描き始める
  private async start(): Promise<void> {
    await prepareScene(this.renderer, this.scene, this.camera);
    if (this.stopped || !ownsRenderer(this)) return;
    this.renderer.setAnimationLoop((time) => this.tick(time));
  }

  static async create(host: HTMLElement): Promise<TitleScene> {
    await waitForFont();
    const created = new TitleScene(host);
    await created.start();
    return created;
  }

  private build(kind: Kind): Object3D {
    if ("card" in kind) return this.factory.face(kind.card);
    if ("back" in kind) return this.factory.back();
    if ("meeple" in kind) return createMeeple(kind.meeple);
    if ("chips" in kind) return createChipStack(kind.chips, kind.count);
    return createDie();
  }

  private resize(): void {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    if (width === 0 || height === 0) return;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    // 画面の端の位置は、奥行きごとの見える範囲から求める
    const tan = Math.tan(((FOV / 2) * Math.PI) / 180);
    for (const item of this.items) {
      const { nx, ny, z } = item.placement;
      const halfHeight = (DISTANCE - z) * tan;
      item.object.position.set(nx * halfHeight * this.camera.aspect, ny * halfHeight, z);
    }
  }

  private tick(time: number): void {
    if (!this.still) {
      const t = time / 1000;
      for (const item of this.items) {
        item.object.rotateOnAxis(item.axis, item.speed * 0.016);
        const halfHeight = (DISTANCE - item.placement.z) * Math.tan(((FOV / 2) * Math.PI) / 180);
        item.object.position.y = item.placement.ny * halfHeight + Math.sin(t * 0.9 + item.phase) * 1.2;
      }
    }
    this.renderer.render(this.scene, this.camera);
  }

  destroy(): void {
    this.stopped = true;
    returnRenderer(this);
    this.observer.disconnect();
    for (const item of this.items) this.scene.remove(item.object);
    for (const item of this.items) if (!("card" in item.placement.kind) && !("back" in item.placement.kind)) disposeTree(item.object);
    this.factory.dispose();
  }
}
