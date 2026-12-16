// 演出部品。ルール定義の effects で、イベントの種類ごとに部品を割り当てる
// どのゲームでも使えるように、部品は文言と色だけを受け取る。文字の演出は 3D の卓の上に HTML で重ねる
import type { GameEvent, PlayerId } from "@cards/engine";
import { easeInCubic, easeOutBack, easeOutCubic, type Tweener } from "./tween.ts";

export interface EffectSpec {
  preset: string;
  [key: string]: string | number | boolean;
}

export interface EffectHost {
  // 論理座標 1280×720 の HTML の層
  layer: HTMLElement;
  tweener: Tweener;
  format(key: string): string;
  playSound(name: string): void;
  summary(event: GameEvent): Promise<void>;
  shake(strength: number, ms: number): void;
  confetti(seat: PlayerId | null): Promise<void>;
  // 演出なしの設定では、見た目の演出と効果音を飛ばす
  quiet(): boolean;
}

function parseColor(value: unknown, fallback: string): string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

function element(className: string, parent: HTMLElement, text?: string): HTMLDivElement {
  const div = document.createElement("div");
  div.className = className;
  if (text !== undefined) div.textContent = text;
  parent.appendChild(div);
  return div;
}

async function cutin(host: EffectHost, text: string, color: string): Promise<void> {
  const root = element("fx-cutin", host.layer);
  root.style.setProperty("--fx-color", color);
  const band = element("fx-cutin-band", root);
  const label = element("fx-cutin-text", root, text);
  const place = (node: HTMLElement, x: number) => {
    node.style.transform = `translateX(${x}px)`;
  };
  place(band, 1600);
  place(label, 1900);
  await Promise.all([
    host.tweener.run(260, (k) => place(band, 1600 * (1 - k))),
    host.tweener.run(340, (k) => place(label, 1900 * (1 - k)), { ease: easeOutBack }),
  ]);
  await host.tweener.wait(560);
  await Promise.all([
    host.tweener.run(230, (k) => place(band, -1600 * k), { ease: easeInCubic }),
    host.tweener.run(230, (k) => place(label, -1900 * k), { ease: easeInCubic }),
  ]);
  root.remove();
}

async function banner(host: EffectHost, text: string, color: string): Promise<void> {
  const root = element("fx-banner", host.layer, text);
  root.style.setProperty("--fx-color", color);
  const show = (scale: number, alpha: number, rise: number) => {
    root.style.transform = `translate(-50%, calc(-50% - ${rise}px)) scale(${scale})`;
    root.style.opacity = String(alpha);
  };
  show(0.4, 0, 0);
  await host.tweener.run(220, (k) => show(0.4 + 0.6 * k, Math.min(1, k * 1.6), 0), { ease: easeOutBack });
  await host.tweener.wait(520);
  await host.tweener.run(200, (k) => show(1, 1 - k, 30 * k), { ease: easeOutCubic });
  root.remove();
}

async function flash(host: EffectHost): Promise<void> {
  const overlay = element("fx-flash", host.layer);
  await host.tweener.run(320, (k) => {
    overlay.style.opacity = String(0.85 * (1 - k));
  });
  overlay.remove();
}

export async function runEffects(host: EffectHost, event: GameEvent, specs: readonly EffectSpec[]): Promise<void> {
  const quiet = host.quiet();
  const running: Promise<void>[] = [];
  for (const spec of specs) {
    switch (spec.preset) {
      case "sfx":
        if (!quiet && typeof spec["sound"] === "string") host.playSound(spec["sound"]);
        break;
      case "cutin":
        if (!quiet) running.push(cutin(host, host.format(String(spec["text"] ?? "")), parseColor(spec["color"], "#ff4f81")));
        break;
      case "banner":
        if (!quiet) running.push(banner(host, host.format(String(spec["text"] ?? "")), parseColor(spec["color"], "#3a86ff")));
        break;
      case "shake":
        if (!quiet) host.shake(Number(spec["strength"] ?? 10), 380);
        break;
      case "flash":
        if (!quiet) running.push(flash(host));
        break;
      case "confetti": {
        // seat にはイベントの項目名を書く。その項目の席の上で紙吹雪を舞わせる
        const field = typeof spec["seat"] === "string" ? spec["seat"] : null;
        const seat = field !== null && typeof event[field] === "number" ? (event[field] as PlayerId) : null;
        if (!quiet) running.push(host.confetti(seat));
        break;
      }
      case "summary":
        running.push(host.summary(event));
        break;
      default:
        // 知らない部品は飛ばす（新しい部品を足す前に作られたゲームでも動くように）
        break;
    }
  }
  await Promise.all(running);
}
