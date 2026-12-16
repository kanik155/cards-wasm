// 画面をまたいで WebGL を1つだけ使い回す
// 画面ごとに作り直すと切り替えのたびに 0.1〜0.2 秒止まり、シェーダーも準備し直しになる
// 使えるのは最後に借りた画面だけ。前の画面があとから片付けても、今の画面の描画は止めない
import { NeutralToneMapping, PCFShadowMap, SRGBColorSpace, Vector2, WebGLRenderer } from "three";
import { FONT_FAMILY } from "./cardArt.ts";

let shared: WebGLRenderer | null = null;
let owner: object | null = null;

export function leaseRenderer(by: object, host: HTMLElement, shadows: boolean): WebGLRenderer {
  if (!shared) {
    shared = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    shared.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    shared.outputColorSpace = SRGBColorSpace;
    shared.toneMapping = NeutralToneMapping;
    shared.shadowMap.type = PCFShadowMap;
    // シェーダーの誤りの検査は開発中だけ。本番では最初の描画が少し速くなる
    shared.debug.checkShaderErrors = import.meta.env.DEV;
  }
  owner = by;
  shared.setAnimationLoop(null);
  shared.shadowMap.enabled = shadows;
  shared.domElement.style.cursor = "default";
  host.appendChild(shared.domElement);
  return shared;
}

export function ownsRenderer(by: object): boolean {
  return owner === by;
}

export function returnRenderer(by: object): void {
  if (!shared || owner !== by) return;
  shared.setAnimationLoop(null);
  shared.domElement.remove();
  owner = null;
}

// 札や看板の文字を Canvas に描く前に、字体の読み込みを待つ。読めなくても 1.5 秒で先へ進む
export async function waitForFont(): Promise<void> {
  await Promise.race([
    document.fonts.load(`800 32px ${FONT_FAMILY}`).catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ]);
}

// 斜めから見た札の絵をぼやけさせないための異方性フィルタ。強すぎても見た目は変わらないので 8 までにする
export function maxAnisotropy(renderer: WebGLRenderer): number {
  return Math.min(8, renderer.capabilities.getMaxAnisotropy());
}

// マウスの位置を、光線を飛ばすための座標（左下 -1、右上 1）にする
export function pointerNdc(event: MouseEvent, canvas: HTMLCanvasElement): Vector2 {
  const rect = canvas.getBoundingClientRect();
  return new Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
}

// 動きを減らす設定の人には、漂う動きを止めて見せる
export function prefersStill(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
