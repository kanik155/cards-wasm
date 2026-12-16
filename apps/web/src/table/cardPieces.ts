// 卓の上の札の 3D の駒。カード置き場の見え方を手元に持ち、move イベントに合わせて札を出し入れし、
// 置き場ごとの並べ方（layout.ts）で決まる姿勢へ動かす
import type { CardId } from "@cards/cards";
import type { GameEvent, PlayerView } from "@cards/engine";
import { Color, Object3D, Quaternion, Vector3, type Mesh, type Scene } from "three";
import type { CardFactory } from "./cardArt.ts";
import { anchorPose, CARD_W, computeTargets, type HandState, type Model, type Pose, type Targets, type ZonePlace } from "./layout.ts";
import { linear, type Tweener } from "./tween.ts";

const STAGGER_WINDOW_MS = 1000;
const DISABLED_TINT = new Color(0x9aa1b1);
const WHITE = new Color(0xffffff);

const AXIS_X = new Vector3(1, 0, 0);
const AXIS_Y = new Vector3(0, 1, 0);
const AXIS_Z = new Vector3(0, 0, 1);
const qYaw = new Quaternion();
const qTilt = new Quaternion();
const qSpin = new Quaternion();
const qFlip = new Quaternion();

function applyPose(object: Object3D, pose: Pose): void {
  object.position.set(pose.x, pose.y, pose.z);
  qYaw.setFromAxisAngle(AXIS_Y, pose.yaw);
  qTilt.setFromAxisAngle(AXIS_X, pose.tilt);
  qSpin.setFromAxisAngle(AXIS_Y, pose.spin);
  qFlip.setFromAxisAngle(AXIS_Z, pose.flip);
  object.quaternion.copy(qYaw).multiply(qTilt).multiply(qSpin).multiply(qFlip);
  object.scale.setScalar(pose.scale);
}

// 向きは近い回り方で補間する
function nearAngle(from: number, to: number): number {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return from + delta;
}

function lerpPose(from: Pose, to: Pose, k: number, hop: number): Pose {
  const mix = (a: number, b: number) => a + (b - a) * k;
  return {
    x: mix(from.x, to.x),
    y: mix(from.y, to.y) + hop * Math.sin(Math.PI * Math.min(1, Math.max(0, k))),
    z: mix(from.z, to.z),
    yaw: mix(from.yaw, to.yaw),
    tilt: mix(from.tilt, to.tilt),
    spin: mix(from.spin, to.spin),
    flip: mix(from.flip, to.flip),
    scale: mix(from.scale, to.scale),
  };
}

function cloneModel(model: Model): Model {
  const copy: Model = {};
  for (const [key, zone] of Object.entries(model)) {
    copy[key] = zone.visible ? { visible: true, cards: [...zone.cards] } : { visible: false, count: zone.count };
  }
  return copy;
}

export class CardPieces {
  private scene: Scene;
  private factory: CardFactory;
  private tweener: Tweener;
  private places: Map<string, ZonePlace>;
  private model: Model = {};
  // 表の札は札ごと、裏の札は置き場ごとに数だけ持つ
  private faces = new Map<CardId, Mesh>();
  private backs = new Map<string, Mesh[]>();
  private poses = new WeakMap<Object3D, Pose>();
  // pile-top の置き場に出した組。組ごとに重ねる
  private groups = new Map<string, CardId[][]>();

  constructor(scene: Scene, factory: CardFactory, tweener: Tweener, places: Map<string, ZonePlace>) {
    this.scene = scene;
    this.factory = factory;
    this.tweener = tweener;
    this.places = places;
  }

  targets(hand: HandState): Targets {
    return computeTargets(this.model, this.places, this.groups, hand);
  }

  // 置き場の見える札。見えない置き場なら空
  cardsIn(zone: string | null): CardId[] {
    const view = zone ? this.model[zone] : undefined;
    return view?.visible ? view.cards : [];
  }

  face(card: CardId): Mesh | undefined {
    return this.faces.get(card);
  }

  // 札を置き直す（開始時、途中再開、リプレイの巻き戻し）
  reset(view: PlayerView<unknown>, hand: HandState): void {
    this.clear();
    this.groups.clear();
    this.model = cloneModel(view.zones);
    for (const [key, place] of this.places) {
      const zone = this.model[key];
      if (place.kind === "pile-top" && zone?.visible && zone.cards.length > 0) this.groups.set(key, [[...zone.cards]]);
    }
    const targets = this.targets(hand);
    for (const [card, pose] of targets.faces) this.faces.set(card, this.spawn(this.factory.face(card), pose));
    for (const [key, list] of targets.backs) this.backs.set(key, list.map((pose) => this.spawn(this.factory.back(), pose)));
  }

  // move イベントを1つ手元の見え方に当てはめ、要る札を出す。動かすのは animateTo。札が動いたら true
  applyMove(event: GameEvent): boolean {
    const from = String(event["from"]);
    const to = String(event["to"]);
    const cards = Array.isArray(event["cards"]) ? (event["cards"] as CardId[]) : null;
    const count = cards ? cards.length : Number(event["count"] ?? 0);
    const source = this.model[from];
    const target = this.model[to];
    if (!source || !target || count === 0) return false;

    let movingBacks: Mesh[] = [];
    if (source.visible) {
      if (cards) source.cards = source.cards.filter((card) => !cards.includes(card));
    } else {
      source.count = Math.max(0, source.count - count);
      movingBacks = this.takeBacks(from, count);
    }

    if (target.visible && cards) {
      target.cards.push(...cards);
      cards.forEach((card, i) => {
        if (!this.faces.has(card)) {
          // 伏せていた札は、裏向きのまま出して飛びながら表に返す
          const back = movingBacks[i] ?? null;
          this.faces.set(card, this.spawnAt(this.factory.face(card), back, from, true));
        }
      });
      for (const back of movingBacks) this.scene.remove(back);
    } else if (!target.visible) {
      target.count += count;
      const list = this.backs.get(to) ?? [];
      if (source.visible && cards) {
        // 表の札はそのまま伏せ札として扱い、飛びながら裏に返す
        for (const card of cards) {
          const face = this.faces.get(card);
          this.faces.delete(card);
          list.push(face ?? this.spawnAt(this.factory.back(), null, from, true));
        }
      } else {
        list.push(...movingBacks);
      }
      this.backs.set(to, list);
    }

    if (cards && this.places.get(to)?.kind === "pile-top") {
      this.groups.set(to, [...(this.groups.get(to) ?? []), [...cards]]);
    }
    if (cards && this.places.get(from)?.kind === "pile-top") {
      const remaining = (this.groups.get(from) ?? [])
        .map((group) => group.filter((card) => !cards.includes(card)))
        .filter((group) => group.length > 0);
      this.groups.set(from, remaining);
    }
    return true;
  }

  // 演出のあと、エンジンが返した見え方に合わせて食い違いを直す（手札の並べ替えなど）
  sync(view: PlayerView<unknown>): void {
    const fresh = cloneModel(view.zones);
    const visibleCards = new Set<CardId>();
    for (const [key, zone] of Object.entries(fresh)) {
      if (zone.visible) {
        for (const card of zone.cards) {
          visibleCards.add(card);
          if (!this.faces.has(card)) this.faces.set(card, this.spawnAt(this.factory.face(card), null, key, false));
        }
      } else {
        const list = this.backs.get(key) ?? [];
        while (list.length > zone.count) {
          const mesh = list.pop();
          if (mesh) this.scene.remove(mesh);
        }
        while (list.length < zone.count) list.push(this.spawnAt(this.factory.back(), null, key, true));
        this.backs.set(key, list);
      }
    }
    for (const [card, mesh] of this.faces) {
      if (!visibleCards.has(card)) {
        this.scene.remove(mesh);
        this.faces.delete(card);
      }
    }
    for (const [key, place] of this.places) {
      if (place.kind !== "pile-top") continue;
      const zone = fresh[key];
      const cards = zone?.visible ? zone.cards : [];
      const kept = (this.groups.get(key) ?? [])
        .map((group) => group.filter((card) => cards.includes(card)))
        .filter((group) => group.length > 0);
      const known = new Set(kept.flat());
      const missing = cards.filter((card) => !known.has(card));
      if (missing.length > 0) kept.push(missing);
      this.groups.set(key, kept);
    }
    this.model = fresh;
  }

  async animateTo(targets: Targets, duration: number, stagger: number): Promise<void> {
    const plans: { mesh: Mesh; from: Pose; target: Pose; distance: number; flipping: boolean }[] = [];
    const plan = (mesh: Mesh, to: Pose) => {
      const from = this.poses.get(mesh) ?? to;
      const target = { ...to, yaw: nearAngle(from.yaw, to.yaw), spin: nearAngle(from.spin, to.spin) };
      const distance = Math.hypot(from.x - target.x, from.y - target.y, from.z - target.z);
      const flipping = Math.abs(from.flip - target.flip) > 0.01;
      if (distance < 0.001 && !flipping && from.yaw === target.yaw && from.tilt === target.tilt && from.spin === target.spin && from.scale === target.scale) return;
      plans.push({ mesh, from, target, distance, flipping });
    };
    for (const [card, mesh] of this.faces) {
      const target = targets.faces.get(card);
      if (target) plan(mesh, target);
    }
    for (const [key, list] of this.backs) {
      const zoneTargets = targets.backs.get(key) ?? [];
      list.forEach((mesh, i) => {
        const target = zoneTargets[i];
        if (target) plan(mesh, target);
      });
    }

    // 配るときのように一度にたくさん飛ぶときは、時間差を詰めて全体を STAGGER_WINDOW_MS ほどに収める
    const flying = plans.filter((p) => p.distance > 3).length;
    const step = flying > 0 ? Math.min(stagger, STAGGER_WINDOW_MS / flying) : stagger;
    let moving = 0;
    await Promise.all(
      plans.map(({ mesh, from, target, distance, flipping }) => {
        const far = distance > 3;
        const delay = step > 0 && far ? moving++ * step : 0;
        // 遠くへ飛ぶ札と裏返る札は、弧を描いて持ち上げる
        const hop = Math.max(far ? Math.min(9, 1.5 + distance * 0.16) : 0, flipping ? CARD_W * 0.55 * target.scale : 0);
        return this.tweener.run(
          far || flipping ? duration : Math.min(duration, 200),
          (k) => {
            const pose = lerpPose(from, target, k, hop);
            applyPose(mesh, pose);
            this.poses.set(mesh, k >= 1 ? target : pose);
          },
          { delay, key: mesh },
        );
      }),
    );
  }

  // isDisabled の札だけを暗くし、ほかは元の色に戻す
  tint(isDisabled: (card: CardId) => boolean): void {
    for (const card of this.faces.keys()) {
      this.factory.faceMaterial(card).color.copy(isDisabled(card) ? DISABLED_TINT : WHITE);
    }
  }

  // 札を左右に揺らす（使えない札を押したとき）
  wiggle(card: CardId): void {
    const mesh = this.faces.get(card);
    const base = mesh ? this.poses.get(mesh) : undefined;
    if (!mesh || !base) return;
    void this.tweener.run(
      320,
      (k) => applyPose(mesh, { ...base, spin: base.spin + Math.sin(k * Math.PI * 4) * 0.1 * (1 - k) }),
      { key: mesh, ease: linear },
    );
  }

  clear(): void {
    for (const mesh of this.faces.values()) this.scene.remove(mesh);
    for (const list of this.backs.values()) for (const mesh of list) this.scene.remove(mesh);
    this.faces.clear();
    this.backs.clear();
  }

  private spawn(mesh: Mesh, pose: Pose): Mesh {
    applyPose(mesh, pose);
    this.poses.set(mesh, pose);
    this.scene.add(mesh);
    return mesh;
  }

  // 置き場の中央から（裏向きの札があればその場所から）札を出す
  private spawnAt(mesh: Mesh, from: Mesh | null, zone: string, faceDown: boolean): Mesh {
    const origin = from ? this.poses.get(from) : undefined;
    const pose = origin ? { ...origin } : anchorPose(this.places.get(zone));
    if (faceDown) pose.flip = Math.PI;
    return this.spawn(mesh, pose);
  }

  private takeBacks(zone: string, count: number): Mesh[] {
    const list = this.backs.get(zone) ?? [];
    const taken = list.splice(Math.max(0, list.length - count), count);
    while (taken.length < count) taken.push(this.spawnAt(this.factory.back(), null, zone, true));
    this.backs.set(zone, list);
    return taken;
  }
}
