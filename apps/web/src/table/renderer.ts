// 卓の描画。ゲームの中身は知らず、カード置き場の見え方と move イベントだけで札を動かす
// 卓は Three.js の 3D で描き、斜め上から見下ろす。文字の演出は論理座標 1280×720 の HTML の層に重ねる
import type { CardId } from "@cards/cards";
import type { GameEvent, GameManifest, PlayerId, PlayerView } from "@cards/engine";
import { Color, Object3D, Raycaster, Scene, Vector3, type Group, type Mesh, type WebGLRenderer } from "three";
import type { Presenter } from "../game/session.ts";
import type { Speed } from "../storage.ts";
import { CardFactory } from "./cardArt.ts";
import { CardPieces } from "./cardPieces.ts";
import { runEffects, type EffectSpec } from "./effects.ts";
import { CARD_H, CARD_W, seatColor, seatOf, zonePlaces, type HandState, type Targets, type ZonePlace } from "./layout.ts";
import {
  CONFETTI_COLORS,
  createConfettiMesh,
  createFloor,
  createMeeple,
  createProps,
  createTable,
  createTurnRing,
  disposeTree,
  setupScene,
} from "./scenery.ts";
import { cameraEye, createCamera, fitCss, fitTransform, frameCamera } from "./stage.ts";
import { linear, Tweener } from "./tween.ts";
import { prepareScene } from "./warmup.ts";
import { leaseRenderer, maxAnisotropy, ownsRenderer, pointerNdc, returnRenderer, waitForFont } from "./gl.ts";

export interface RendererHooks {
  onCardTap(card: CardId): void;
  summary(event: GameEvent): Promise<void>;
  playSound(name: string): void;
  format(key: string): string;
}

const SPEED_FACTOR: Record<Speed, number> = { normal: 1, fast: 0.5, instant: 0 };
const MOVE_MS = 360;
const STAGGER_MS = 45;
const CONFETTI_W = 0.7;
const CONFETTI_H = 1.1;

interface SeatPiece {
  meeple: Group;
  ring: Mesh;
  hop: number;
}

export class TableRenderer implements Presenter {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = createCamera();
  private eye = cameraEye();
  private host: HTMLElement;
  private layer: HTMLDivElement;
  private factory: CardFactory;
  private tweener = new Tweener();
  private places: Map<string, ZonePlace>;
  private manifest: GameManifest;
  private hooks: RendererHooks;
  private viewer: PlayerId;
  private playerCount: number;
  private cards: CardPieces;
  private selected = new Set<CardId>();
  private enabled: Set<CardId> | null = null;
  private hovered: CardId | null = null;
  private selfHand: string | null = null;
  private seats: SeatPiece[] = [];
  private active = new Set<PlayerId>();
  private speed: Speed = "normal";
  private shakeUntil = 0;
  private shakeStrength = 0;
  private raycaster = new Raycaster();
  private resizeObserver: ResizeObserver;
  private last = performance.now();
  private destroyed = false;

  private constructor(host: HTMLElement, manifest: GameManifest, playerCount: number, viewer: PlayerId, hooks: RendererHooks) {
    const renderer = leaseRenderer(this, host, true);
    this.host = host;
    this.renderer = renderer;
    this.manifest = manifest;
    this.hooks = hooks;
    this.viewer = viewer;
    this.playerCount = playerCount;
    this.places = zonePlaces(manifest, playerCount, viewer);
    for (const place of this.places.values()) if (place.kind === "hand-self") this.selfHand = place.key;
    const anisotropy = maxAnisotropy(renderer);
    this.factory = new CardFactory(anisotropy);
    this.cards = new CardPieces(this.scene, this.factory, this.tweener, this.places);

    setupScene(this.scene);
    this.scene.add(createFloor(), ...createProps());
    const seats = Array.from({ length: playerCount }, (_, seat) => ({ seat, ...seatOf(seat, viewer, playerCount) }));
    this.scene.add(
      createTable(
        {
          title: hooks.format("game.name"),
          places: [...this.places.values()],
          seats: seats.map(({ seat, spot, yaw }) => ({ spot, yaw, color: seatColor(seat), self: seat === viewer })),
        },
        anisotropy,
      ),
    );
    for (const { seat, spot, yaw } of seats) {
      const meeple = createMeeple(seatColor(seat));
      meeple.position.set(spot.x, 0, spot.z);
      meeple.rotation.y = yaw;
      const ring = createTurnRing();
      ring.position.set(spot.x, 0.05, spot.z);
      this.scene.add(meeple, ring);
      this.seats.push({ meeple, ring, hop: 0 });
    }

    this.layer = document.createElement("div");
    this.layer.className = "fx-layer";
    host.append(this.layer);
    this.resize();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);

    const canvas = renderer.domElement;
    // 演出中に卓をクリックすると、演出を最後まで飛ばす
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("click", this.onClick);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerleave", this.onPointerLeave);
  }

  // シェーダーと絵を先に用意してから描き始める。配る札と紙吹雪も、あとで固まらないよう見本で用意する
  private async start(): Promise<void> {
    const confetti = createConfettiMesh(1, CONFETTI_W, CONFETTI_H);
    confetti.setColorAt(0, new Color(CONFETTI_COLORS[0]));
    await prepareScene(this.renderer, this.scene, this.camera, [this.factory.face("SA"), this.factory.back(), confetti]);
    confetti.geometry.dispose();
    confetti.dispose();
    if (this.destroyed || !ownsRenderer(this)) return;
    this.last = performance.now();
    this.renderer.setAnimationLoop(() => this.tick());
  }

  static async create(
    host: HTMLElement,
    manifest: GameManifest,
    playerCount: number,
    viewer: PlayerId,
    hooks: RendererHooks,
  ): Promise<TableRenderer> {
    await waitForFont();
    const created = new TableRenderer(host, manifest, playerCount, viewer, hooks);
    await created.start();
    return created;
  }

  private resize(): void {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    if (width === 0 || height === 0) return;
    this.renderer.setSize(width, height);
    frameCamera(this.camera, width, height);
    this.layer.style.transform = fitCss(fitTransform(width, height));
  }

  private tick(): void {
    const now = performance.now();
    const delta = Math.min(100, now - this.last);
    this.last = now;
    this.tweener.update(delta);

    // 番の席のコマは弾み、足元の輪が脈打つ
    this.seats.forEach((piece, seat) => {
      const active = this.active.has(seat);
      const bob = active ? Math.abs(Math.sin(now / 260)) * 0.9 : 0;
      piece.meeple.position.y = bob + piece.hop;
      piece.ring.visible = active;
      if (active) piece.ring.scale.setScalar(1 + Math.sin(now / 200) * 0.06);
    });

    let shake = 0;
    if (now < this.shakeUntil) shake = this.shakeStrength * ((this.shakeUntil - now) / 380) * 0.07;
    this.camera.position.copy(this.eye);
    if (shake > 0) this.camera.position.add(new Vector3((Math.random() - 0.5) * 2 * shake, (Math.random() - 0.5) * shake, (Math.random() - 0.5) * 2 * shake));
    this.renderer.render(this.scene, this.camera);
  }

  setSpeed(speed: Speed): void {
    this.speed = speed;
    this.tweener.factor = SPEED_FACTOR[speed];
  }

  setSelection(selected: readonly CardId[], enabled: ReadonlySet<CardId> | null): void {
    this.selected = new Set(selected);
    this.enabled = enabled ? new Set(enabled) : null;
    if (!this.enabled) this.hovered = null;
    void this.cards.animateTo(this.targets(), 140, 0);
    this.refreshInteraction();
  }

  // 番が来ている席。コマを弾ませる
  setActiveSeats(seats: readonly PlayerId[]): void {
    this.active = new Set(seats);
  }

  // 局面を一気に描き直す（開始時、途中再開、リプレイの巻き戻し）
  reset(view: PlayerView<unknown>): void {
    this.tweener.finishAll();
    this.cards.reset(view, this.handState());
    this.refreshInteraction();
  }

  async present(events: GameEvent[], view: PlayerView<unknown>): Promise<void> {
    // move の続きと、それ以外のイベントを交互に処理する
    let moves: GameEvent[] = [];
    const flush = async () => {
      if (moves.length === 0) return;
      for (const event of moves) {
        if (this.cards.applyMove(event)) this.hopOwner(String(event["from"]));
      }
      moves = [];
      await this.cards.animateTo(this.targets(), MOVE_MS, STAGGER_MS);
    };
    for (const event of events) {
      if (this.destroyed) return;
      if (event.type === "move") {
        moves.push(event);
        continue;
      }
      await flush();
      const specs = (this.manifest.effects[event.type] ?? []) as EffectSpec[];
      if (specs.length > 0) await runEffects(this.effectHost(), event, specs);
    }
    await flush();
    if (this.destroyed) return;
    this.cards.sync(view);
    await this.cards.animateTo(this.targets(), 180, 0);
    this.refreshInteraction();
  }

  private handState(): HandState {
    return { selected: this.selected, hovered: this.hovered, enabled: this.enabled };
  }

  private targets(): Targets {
    return this.cards.targets(this.handState());
  }

  private effectHost() {
    return {
      layer: this.layer,
      tweener: this.tweener,
      format: (key: string) => this.hooks.format(key),
      playSound: (name: string) => this.hooks.playSound(name),
      summary: (event: GameEvent) => this.hooks.summary(event),
      shake: (strength: number, ms: number) => {
        this.shakeStrength = strength;
        this.shakeUntil = performance.now() + ms * Math.max(this.tweener.factor, 0.3);
      },
      confetti: (seat: PlayerId | null) => this.confetti(seat),
      quiet: () => this.speed === "instant",
    };
  }

  private hopSeat(seat: PlayerId): void {
    const piece = this.seats[seat];
    if (!piece) return;
    void this.tweener.run(260, (k) => {
      piece.hop = Math.sin(Math.PI * k) * 1.6;
    }, { key: piece, ease: linear });
  }

  // 他の席の札が動いたら、その席のコマを跳ねさせる
  private hopOwner(zone: string): void {
    const owner = this.places.get(zone)?.owner;
    if (owner !== null && owner !== undefined && owner !== this.viewer) this.hopSeat(owner);
  }

  // 自分の手札のうち、今触れる札
  private handCards(): Set<CardId> {
    return new Set(this.cards.cardsIn(this.selfHand));
  }

  private refreshInteraction(): void {
    // 選べない手札だけを暗くする。手札を離れた札は元の色に戻す
    const handCards = this.handCards();
    const enabled = this.enabled;
    this.cards.tint((card) => enabled !== null && handCards.has(card) && !enabled.has(card));
    if (this.hovered && !this.usable(this.hovered)) this.hovered = null;
    this.renderer.domElement.style.cursor = this.hovered ? "pointer" : "default";
  }

  // 選べる場面の自分の手札。使えない札も含む（押すと揺れて知らせる）
  private inOwnHand(card: CardId): boolean {
    return this.enabled !== null && this.handCards().has(card);
  }

  private usable(card: CardId): boolean {
    return this.inOwnHand(card) && this.enabled?.has(card) === true;
  }

  // 使えない札を押したとき、札を左右に揺らして知らせる
  reject(card: CardId): void {
    this.cards.wiggle(card);
  }

  private pick(event: MouseEvent): CardId | null {
    if (!this.enabled) return null;
    this.raycaster.setFromCamera(pointerNdc(event, this.renderer.domElement), this.camera);
    const meshes = new Map<Object3D, CardId>();
    for (const card of this.handCards()) {
      const mesh = this.cards.face(card);
      if (mesh) meshes.set(mesh, card);
    }
    const hit = this.raycaster.intersectObjects([...meshes.keys()], false)[0];
    return hit ? (meshes.get(hit.object) ?? null) : null;
  }

  private onPointerDown = (): void => {
    if (this.tweener.busy) this.tweener.finishAll();
  };

  private onClick = (event: MouseEvent): void => {
    const card = this.pick(event);
    if (card && this.inOwnHand(card)) this.hooks.onCardTap(card);
  };

  // 使える札に乗ると少し浮き、使えない札の上では「押せない」形のカーソルにする
  private onPointerMove = (event: PointerEvent): void => {
    const card = this.pick(event);
    const hovered = card && this.usable(card) ? card : null;
    this.renderer.domElement.style.cursor = hovered ? "pointer" : card && this.inOwnHand(card) ? "not-allowed" : "default";
    if (hovered === this.hovered) return;
    this.hovered = hovered;
    void this.cards.animateTo(this.targets(), 120, 0);
  };

  private onPointerLeave = (): void => {
    if (!this.hovered) return;
    this.hovered = null;
    void this.cards.animateTo(this.targets(), 120, 0);
  };

  // 紙吹雪。席の上（席がなければ卓の中央）から舞い上がって落ちる
  private async confetti(seat: PlayerId | null): Promise<void> {
    const count = 90;
    // 奥の席でも画面の上に飛び出さないよう、席より内側から低めに舞い上げる
    const origin = seat === null ? new Vector3(0, 8, -2) : (() => {
      const { spot } = seatOf(seat, this.viewer, this.playerCount);
      return new Vector3(spot.x * 0.6, 9, spot.z * 0.6);
    })();
    const mesh = createConfettiMesh(count, CONFETTI_W, CONFETTI_H);
    const parts = Array.from({ length: count }, (_, i) => {
      const angle = Math.random() * Math.PI * 2;
      const speed = 4 + Math.random() * 11;
      mesh.setColorAt(i, new Color(CONFETTI_COLORS[i % CONFETTI_COLORS.length]));
      return {
        velocity: new Vector3(Math.cos(angle) * speed, 9 + Math.random() * 11, Math.sin(angle) * speed),
        axis: new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
        spin: 4 + Math.random() * 10,
      };
    });
    this.scene.add(mesh);
    const dummy = new Object3D();
    const seconds = 1.5;
    await this.tweener.run(
      seconds * 1000,
      (k) => {
        const t = k * seconds;
        parts.forEach((part, i) => {
          dummy.position.copy(origin).addScaledVector(part.velocity, t);
          dummy.position.y = Math.max(0.2, dummy.position.y - 0.5 * 24 * t * t);
          dummy.quaternion.setFromAxisAngle(part.axis, part.spin * t);
          dummy.scale.setScalar(k > 0.8 ? (1 - k) * 5 : 1);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
      },
      { ease: linear },
    );
    this.scene.remove(mesh);
    mesh.geometry.dispose();
    mesh.material.dispose();
    mesh.dispose();
  }

  // 自動テスト用。手札の札の、ほかの札に隠れていない所の画面上の位置
  cardScreenPoint(card: CardId): { x: number; y: number } | null {
    const mesh = this.cards.face(card);
    if (!mesh) return null;
    mesh.updateMatrixWorld(true);
    const point = mesh.localToWorld(new Vector3(-CARD_W * 0.36, 0, -CARD_H * 0.1)).project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return { x: rect.left + ((point.x + 1) / 2) * rect.width, y: rect.top + ((1 - point.y) / 2) * rect.height };
  }

  destroy(): void {
    this.destroyed = true;
    this.tweener.finishAll();
    returnRenderer(this);
    this.resizeObserver.disconnect();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("pointerdown", this.onPointerDown);
    canvas.removeEventListener("click", this.onClick);
    canvas.removeEventListener("pointermove", this.onPointerMove);
    canvas.removeEventListener("pointerleave", this.onPointerLeave);
    this.cards.clear();
    this.factory.dispose();
    disposeTree(this.scene);
    this.layer.remove();
  }
}

