// ゲームを選ぶ世界。中央の広場の噴水に大きなサイコロが浮かび、まわりの土地にボクセルの模型が建つ
// 土地ごとに HTML の名札を重ねる。名札の位置は毎コマ 3D の位置から求める
import {
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  Scene,
  Vector3,
  type WebGLRenderer,
} from "three";
import { canvasTexture, FONT_FAMILY } from "./cardArt.ts";
import { SEAT_COLORS } from "./layout.ts";
import { CONFETTI_COLORS, createConfettiMesh, createDie, createMeeple, disposeTree } from "./scenery.ts";
import { easeInOutCubic, Tweener } from "./tween.ts";
import { prepareScene } from "./warmup.ts";
import { leaseRenderer, maxAnisotropy, ownsRenderer, pointerNdc, prefersStill, returnRenderer, waitForFont } from "./gl.ts";
import { hash3, type Voxels } from "./voxels.ts";
import { buildBarn, buildCastle, buildForest, buildIsland, buildMountains, buildPig } from "./worldModels.ts";

export const AREA_IDS = ["castle", "mountains", "lake", "farm"] as const;
export type AreaId = (typeof AREA_IDS)[number];

const BACKGROUND = 0xf5f0e8;
const VOXEL = 0.5;
const GROUND = 200;
const PLAZA = new Vector3(0, 0, 4);
const HOME_EYE = new Vector3(0, 44, 72);
const HOME_TARGET = new Vector3(0, 0, 0);
const FOV = 32;

interface AreaDef {
  id: AreaId;
  at: Vector3;
  label: Vector3;
  eye: Vector3;
  target: Vector3;
}

const AREAS: AreaDef[] = [
  { id: "castle", at: new Vector3(24, 0, -8), label: new Vector3(24, 18, -8), eye: new Vector3(14, 30, 30), target: new Vector3(24, 4, -5) },
  { id: "mountains", at: new Vector3(-26, 0, -10), label: new Vector3(-21, 9, -1), eye: new Vector3(-16, 30, 30), target: new Vector3(-26, 3, -6) },
  { id: "lake", at: new Vector3(-22, 0, 18), label: new Vector3(-17, 8, 21), eye: new Vector3(-12, 28, 52), target: new Vector3(-22, 2, 18) },
  { id: "farm", at: new Vector3(24, 0, 20), label: new Vector3(20, 8, 25), eye: new Vector3(14, 28, 54), target: new Vector3(24, 2, 20) },
];

// 地面に描く、なめらかな形の土地
function blob(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, seed: number): void {
  const points = Array.from({ length: 20 }, (_, i) => {
    const a = (i / 20) * Math.PI * 2;
    const k = 1 + (hash3(i, seed, 0, 5) - 0.5) * 0.22;
    return [cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k] as const;
  });
  ctx.beginPath();
  points.forEach((point, i) => {
    const next = points[(i + 1) % points.length] ?? point;
    const mid = [(point[0] + next[0]) / 2, (point[1] + next[1]) / 2] as const;
    if (i === 0) ctx.moveTo(mid[0], mid[1]);
    else ctx.quadraticCurveTo(point[0], point[1], mid[0], mid[1]);
  });
  const first = points[0];
  const second = points[1];
  if (first && second) ctx.quadraticCurveTo(first[0], first[1], (first[0] + second[0]) / 2, (first[1] + second[1]) / 2);
  ctx.closePath();
  ctx.fill();
}

function createGround(anisotropy: number): Mesh {
  const size = 2048;
  const scale = size / GROUND;
  const at = (x: number, z: number) => [(x + GROUND / 2) * scale, (z + GROUND / 2) * scale] as const;
  const texture = canvasTexture(size, size, (ctx) => {
    ctx.fillStyle = "#f2ede4";
    ctx.fillRect(0, 0, size, size);
    const patch = (x: number, z: number, rx: number, rz: number, color: string, seed: number) => {
      const [px, py] = at(x, z);
      ctx.fillStyle = color;
      blob(ctx, px, py, rx * scale, rz * scale, seed);
    };
    // 道：広場から各土地へ
    ctx.strokeStyle = "#ffffff";
    ctx.lineCap = "round";
    ctx.lineWidth = 3.2 * scale;
    for (const area of AREAS) {
      const [x0, y0] = at(PLAZA.x, PLAZA.z);
      const [x1, y1] = at(area.at.x * 0.7, area.at.z * 0.7);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    patch(24, -6, 21, 15, "#a7e39a", 1);
    patch(24, -6, 19, 13.5, "#5cc85a", 2);
    patch(-26, -8, 21, 15, "#f8dc9b", 3);
    patch(-26, -8, 19, 13.5, "#f4c46a", 4);
    patch(-22, 18, 15, 10.5, "#a6eef6", 5);
    patch(-22, 18, 13, 9, "#39cbe2", 6);
    patch(24, 21, 16, 10, "#b6e8a8", 7);
    patch(24, 21, 14.5, 8.8, "#86d677", 8);
    // 広場と、まわりの環状の道
    const [px, py] = at(PLAZA.x, PLAZA.z);
    ctx.beginPath();
    ctx.arc(px, py, 10.5 * scale, 0, Math.PI * 2);
    ctx.lineWidth = 3.2 * scale;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px, py, 7.5 * scale, 0, Math.PI * 2);
    ctx.fillStyle = "#e6e0d5";
    ctx.fill();
  }, anisotropy);
  const ground = new Mesh(new PlaneGeometry(GROUND, GROUND), new MeshStandardMaterial({ map: texture, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  return ground;
}

function createFountain(): Group {
  const group = new Group();
  const stone = new MeshStandardMaterial({ color: 0xdfe3ea, roughness: 0.6 });
  const basin = new Mesh(new CylinderGeometry(5, 5.4, 1.4, 8), stone);
  basin.position.y = 0.7;
  const water = new Mesh(new CylinderGeometry(4.4, 4.4, 0.2, 8), new MeshStandardMaterial({ color: 0x3fc5ea, roughness: 0.2 }));
  water.position.y = 1.35;
  const grass = new Mesh(new CylinderGeometry(3.2, 3.2, 0.3, 8), new MeshStandardMaterial({ color: 0x4cbf56, roughness: 0.9 }));
  grass.position.y = 1.5;
  const cone = new Mesh(new ConeGeometry(1.5, 4, 4), new MeshStandardMaterial({ color: 0xcfd6df, metalness: 0.7, roughness: 0.25 }));
  cone.position.y = 3.6;
  for (const part of [basin, water, grass, cone]) {
    part.castShadow = true;
    part.receiveShadow = true;
  }
  group.add(basin, water, grass, cone);
  return group;
}

// 準備中の土地に浮かべる「？」のコイン。縦に立てて、表と裏に「？」の面を貼る
function createQuestionCoin(): Group {
  const face = canvasTexture(128, 128, (ctx) => {
    ctx.fillStyle = "#ffc83d";
    ctx.beginPath();
    ctx.arc(64, 64, 64, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `800 84px ${FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.fillText("?", 64, 70);
  });
  const group = new Group();
  const rim = new Mesh(new CylinderGeometry(1.6, 1.6, 0.45, 40), new MeshStandardMaterial({ color: 0xe0a93a, roughness: 0.4 }));
  rim.rotation.x = Math.PI / 2;
  rim.castShadow = true;
  const material = new MeshStandardMaterial({ map: face, roughness: 0.4 });
  const front = new Mesh(new CircleGeometry(1.6, 40), material);
  front.position.z = 0.23;
  const back = new Mesh(new CircleGeometry(1.6, 40), material);
  back.position.z = -0.23;
  back.rotation.y = Math.PI;
  group.add(rim, front, back);
  return group;
}

interface Walker {
  meeple: Group;
  phase: number;
  speed: number;
}

interface Pig {
  body: Object3D;
  phase: number;
}

export interface WorldHooks {
  onPick(area: AreaId): void;
  // 選べる土地。ほかは準備中として扱う
  playable: ReadonlySet<AreaId>;
}

export class WorldScene {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(FOV, 16 / 9, 1, 600);
  private host: HTMLElement;
  private hooks: WorldHooks;
  private tweener = new Tweener();
  private areas = new Map<AreaId, Group>();
  private lifts = new Map<AreaId, number>();
  private coins: Group[] = [];
  private labels = new Map<AreaId, HTMLElement>();
  private walkers: Walker[] = [];
  private pigs: Pig[] = [];
  private die: Object3D;
  private confetti: InstancedMesh;
  private confettiParts: { origin: Vector3; fall: number; drift: number; axis: Vector3; spin: number }[] = [];
  private hovered: AreaId | null = null;
  private raycaster = new Raycaster();
  private observer: ResizeObserver;
  private eye = HOME_EYE.clone();
  private target = HOME_TARGET.clone();
  private shift = 0;
  private last = performance.now();
  private still: boolean;
  private stopped = false;

  private constructor(host: HTMLElement, hooks: WorldHooks) {
    const renderer = leaseRenderer(this, host, true);
    this.host = host;
    this.renderer = renderer;
    this.hooks = hooks;
    this.still = prefersStill();
    const anisotropy = maxAnisotropy(renderer);

    this.scene.background = new Color(BACKGROUND);
    this.scene.fog = new Fog(BACKGROUND, 95, 190);
    this.scene.add(new HemisphereLight(0xffffff, 0xd9cfc0, 1.9));
    const sun = new DirectionalLight(0xffffff, 2.4);
    sun.position.set(-40, 80, 50);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 50, bottom: -50, near: 10, far: 220 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.04;
    this.scene.add(sun, sun.target);
    this.scene.add(createGround(anisotropy));

    const fountain = createFountain();
    fountain.position.copy(PLAZA);
    this.die = createDie();
    this.die.scale.setScalar(1.15);
    this.scene.add(fountain, this.die);

    const models: Record<AreaId, () => Voxels> = {
      castle: buildCastle,
      mountains: buildMountains,
      lake: buildIsland,
      farm: buildBarn,
    };
    for (const area of AREAS) {
      const group = new Group();
      group.position.copy(area.at);
      group.userData["area"] = area.id;
      group.add(models[area.id]().build(VOXEL));
      if (!hooks.playable.has(area.id)) {
        const coin = createQuestionCoin();
        coin.position.copy(area.label).sub(area.at).setY(area.label.y - 3.2);
        group.add(coin);
        this.coins.push(coin);
      }
      this.scene.add(group);
      this.areas.set(area.id, group);
      this.lifts.set(area.id, 0);
    }

    // 土地のまわりと奥の木々
    const forest = buildForest(
      [
        [10, -46], [22, -50], [34, -44], [46, -50], [58, -42], [70, -34], [76, -18], [-12, -50], [-30, -54], [-46, -48], [-64, -40], [-78, -26],
        [4, -34], [80, 2], [84, 26], [-84, 6], [-86, 30], [72, 44], [40, 46], [-50, 50], [4, 52], [-6, 30], [8, 34],
      ],
      51,
    ).build(VOXEL);
    this.scene.add(forest);

    // 広場をまわるコマ
    SEAT_COLORS.forEach((color, i) => {
      const meeple = createMeeple(color);
      meeple.scale.setScalar(0.62);
      this.scene.add(meeple);
      this.walkers.push({ meeple, phase: (i / SEAT_COLORS.length) * Math.PI * 2, speed: 0.16 + (i % 3) * 0.03 });
    });
    // 牧場のブタ
    for (let i = 0; i < 3; i++) {
      const pig = buildPig().build(0.18);
      this.scene.add(pig);
      this.pigs.push({ body: pig, phase: i * 2.1 });
    }

    // 空から舞い落ちる紙吹雪
    const count = 160;
    this.confetti = createConfettiMesh(count, 0.55, 0.85);
    for (let i = 0; i < count; i++) {
      this.confetti.setColorAt(i, new Color(CONFETTI_COLORS[i % CONFETTI_COLORS.length]));
      this.confettiParts.push({
        origin: new Vector3((hash3(i, 1, 0, 61) - 0.5) * 110, 0, (hash3(i, 2, 0, 61) - 0.5) * 80),
        fall: 2.2 + hash3(i, 3, 0, 61) * 2.4,
        drift: hash3(i, 4, 0, 61) * Math.PI * 2,
        axis: new Vector3(hash3(i, 5, 0, 61) - 0.5, hash3(i, 6, 0, 61) - 0.5, hash3(i, 7, 0, 61) - 0.5).normalize(),
        spin: 1.5 + hash3(i, 8, 0, 61) * 3,
      });
    }
    this.scene.add(this.confetti);

    this.resize();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    const canvas = renderer.domElement;
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("click", this.onClick);
  }

  // シェーダーと絵を先に用意してから描き始める
  private async start(): Promise<void> {
    this.applyCamera();
    await prepareScene(this.renderer, this.scene, this.camera);
    if (this.stopped || !ownsRenderer(this)) return;
    this.last = performance.now();
    this.renderer.setAnimationLoop(() => this.tick());
  }

  static async create(host: HTMLElement, hooks: WorldHooks): Promise<WorldScene> {
    await waitForFont();
    const created = new WorldScene(host, hooks);
    await created.start();
    return created;
  }

  // 名札の要素を土地に結びつける。null で外す
  bindLabel(area: AreaId, element: HTMLElement | null): void {
    if (element) this.labels.set(area, element);
    else this.labels.delete(area);
  }

  // 土地に寄る。null なら全体を見る位置に戻る。panel は右に開く欄の幅（px）
  focus(area: AreaId | null, panel: number): Promise<void> {
    const def = AREAS.find((a) => a.id === area);
    const fromEye = this.eye.clone();
    const fromTarget = this.target.clone();
    const fromShift = this.shift;
    const toEye = def ? def.eye : HOME_EYE;
    const toTarget = def ? def.target : HOME_TARGET;
    const toShift = def ? panel / 2 : 0;
    return this.tweener.run(
      750,
      (k) => {
        this.eye.lerpVectors(fromEye, toEye, k);
        this.target.lerpVectors(fromTarget, toTarget, k);
        this.shift = fromShift + (toShift - fromShift) * k;
        this.applyCamera();
      },
      { key: this.camera, ease: easeInOutCubic },
    );
  }

  private applyCamera(): void {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    if (width === 0 || height === 0) return;
    // 縦長の画面では、横が切れないように後ろへ下がる
    const back = Math.max(1, 16 / 9 / (width / height));
    this.camera.position.copy(this.target).addScaledVector(this.eye.clone().sub(this.target), back);
    this.camera.lookAt(this.target);
    this.camera.aspect = width / height;
    // 右に欄が開いているときは、見る中心を左へずらす
    this.camera.setViewOffset(width, height, this.shift, 0, width, height);
    this.camera.updateProjectionMatrix();
  }

  private resize(): void {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    if (width === 0 || height === 0) return;
    this.renderer.setSize(width, height);
    this.applyCamera();
  }

  private tick(): void {
    const now = performance.now();
    const delta = Math.min(100, now - this.last);
    this.last = now;
    this.tweener.update(delta);
    const t = this.still ? 0 : now / 1000;

    this.die.position.set(PLAZA.x, 8.5 + Math.sin(t * 1.4) * 0.6, PLAZA.z);
    this.die.rotation.set(0.6 + t * 0.35, t * 0.5, 0.3);
    for (const coin of this.coins) coin.rotation.y = t * 1.6;

    // 選べる土地は、指したときに少し持ち上がる
    for (const [id, group] of this.areas) {
      const goal = id === this.hovered && this.hooks.playable.has(id) ? 1.2 : 0;
      const lift = (this.lifts.get(id) ?? 0) + (goal - (this.lifts.get(id) ?? 0)) * Math.min(1, delta / 90);
      this.lifts.set(id, lift);
      group.position.y = lift;
    }

    this.walkers.forEach((walker) => {
      const angle = walker.phase + t * walker.speed;
      const r = 10.5;
      walker.meeple.position.set(PLAZA.x + Math.cos(angle) * r, Math.abs(Math.sin(t * 7 + walker.phase * 3)) * 0.35, PLAZA.z + Math.sin(angle) * r);
      walker.meeple.rotation.y = -angle;
    });
    this.pigs.forEach((pig, i) => {
      const s = Math.sin(t * 0.5 + pig.phase);
      pig.body.position.set(20 + i * 3.5 + s * 1.6, 0, 24 + (i % 2) * 1.8);
      pig.body.rotation.y = Math.cos(t * 0.5 + pig.phase) >= 0 ? 0 : Math.PI;
    });

    const dummy = new Object3D();
    this.confettiParts.forEach((part, i) => {
      const y = 46 - ((t * part.fall + part.drift * 7) % 46);
      dummy.position.set(part.origin.x + Math.sin(t + part.drift) * 1.5, y, part.origin.z + Math.cos(t * 0.8 + part.drift) * 1.5);
      dummy.quaternion.setFromAxisAngle(part.axis, t * part.spin);
      dummy.updateMatrix();
      this.confetti.setMatrixAt(i, dummy.matrix);
    });
    this.confetti.instanceMatrix.needsUpdate = true;

    this.renderer.render(this.scene, this.camera);
    this.placeLabels();
  }

  private placeLabels(): void {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    for (const area of AREAS) {
      const element = this.labels.get(area.id);
      if (!element) continue;
      const point = area.label.clone().setY(area.label.y + (this.lifts.get(area.id) ?? 0)).project(this.camera);
      // 名札が画面の上や横にはみ出さないよう、根もとの位置を抑える
      const x = Math.min(width - 90, Math.max(90, ((point.x + 1) / 2) * width));
      const y = Math.max(150, ((1 - point.y) / 2) * height);
      element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      element.style.visibility = point.z < 1 ? "visible" : "hidden";
    }
  }

  private pick(event: MouseEvent): AreaId | null {
    this.raycaster.setFromCamera(pointerNdc(event, this.renderer.domElement), this.camera);
    const hit = this.raycaster.intersectObjects([...this.areas.values()], true)[0];
    let object: Object3D | null = hit?.object ?? null;
    while (object && object.userData["area"] === undefined) object = object.parent;
    return (object?.userData["area"] as AreaId | undefined) ?? null;
  }

  // 名札にマウスが乗ったときも、土地を持ち上げる
  setHovered(area: AreaId | null): void {
    this.hovered = area;
  }

  private onPointerMove = (event: PointerEvent): void => {
    const area = this.pick(event);
    this.hovered = area;
    this.renderer.domElement.style.cursor = area && this.hooks.playable.has(area) ? "pointer" : "default";
  };

  private onClick = (event: MouseEvent): void => {
    const area = this.pick(event);
    if (area && this.hooks.playable.has(area)) this.hooks.onPick(area);
  };

  destroy(): void {
    this.stopped = true;
    returnRenderer(this);
    this.observer.disconnect();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("pointermove", this.onPointerMove);
    canvas.removeEventListener("click", this.onClick);
    disposeTree(this.scene);
  }
}
