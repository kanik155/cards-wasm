// 小さなトゥイーン。描画のループから update を呼ぶ。速さの設定で全体の時間を伸び縮みさせる
// 動かす中身は呼び出し側が update(k) で書く。3D の札も、HTML の演出も同じ仕組みで動かし、まとめて飛ばせる

export type Ease = (t: number) => number;

export const linear: Ease = (t) => t;
export const easeOutCubic: Ease = (t) => 1 - (1 - t) ** 3;
export const easeInCubic: Ease = (t) => t ** 3;
export const easeInOutCubic: Ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
export const easeOutBack: Ease = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

export interface TweenOptions {
  delay?: number;
  ease?: Ease;
  // 同じ key の古いトゥイーンは打ち切る（最後の指示を優先する）
  key?: object;
}

interface Tween {
  key: object | null;
  update: (k: number) => void;
  duration: number;
  delay: number;
  elapsed: number;
  ease: Ease;
  resolve: () => void;
}

export class Tweener {
  private tweens = new Set<Tween>();
  // 1 で標準、小さいほど速い。0 なら即座に終わる
  factor = 1;

  get busy(): boolean {
    return this.tweens.size > 0;
  }

  // update には ease を通した進み具合（0 から 1）を渡す
  run(duration: number, update: (k: number) => void, options: TweenOptions = {}): Promise<void> {
    const key = options.key ?? null;
    if (key) {
      for (const tween of this.tweens) {
        if (tween.key === key) {
          this.tweens.delete(tween);
          tween.resolve();
        }
      }
    }
    return new Promise((resolve) => {
      const tween: Tween = {
        key,
        update,
        duration: duration * this.factor,
        delay: (options.delay ?? 0) * this.factor,
        elapsed: 0,
        ease: options.ease ?? easeOutCubic,
        resolve,
      };
      if (tween.duration + tween.delay <= 0) {
        update(1);
        resolve();
        return;
      }
      this.tweens.add(tween);
    });
  }

  // 何も動かさずに待つ。速さの設定に従い、finishAll で打ち切れる
  wait(ms: number): Promise<void> {
    return this.run(ms, () => undefined);
  }

  update(deltaMs: number): void {
    for (const tween of [...this.tweens]) {
      tween.elapsed += deltaMs;
      if (tween.elapsed < tween.delay) continue;
      const t = Math.min(1, (tween.elapsed - tween.delay) / Math.max(1, tween.duration));
      tween.update(tween.ease(t));
      if (t >= 1) {
        this.tweens.delete(tween);
        tween.resolve();
      }
    }
  }

  // 動いているものをすべて終点まで進める
  finishAll(): void {
    for (const tween of [...this.tweens]) {
      tween.update(1);
      this.tweens.delete(tween);
      tween.resolve();
    }
  }
}
