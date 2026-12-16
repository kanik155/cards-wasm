// 卓を見下ろすカメラと、画面の論理座標 1280×720 の対応
// カメラは固定する。画面が 16:9 より広くても狭くても、論理座標の枠の中はいつも同じに見え、
// 枠の外には卓の周りが余分に見える。HTML の表示は論理座標で置けば 3D の卓とずれない
import { PerspectiveCamera, Vector3 } from "three";

export const WIDTH = 1280;
export const HEIGHT = 720;

export interface Point {
  x: number;
  y: number;
}

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

const FOV = 30;
const EYE = new Vector3(0, 84, 76);
const TARGET = new Vector3(0, 0, 4);

export function fitTransform(width: number, height: number): { scale: number; x: number; y: number } {
  const scale = Math.min(width / WIDTH, height / HEIGHT);
  return { scale, x: (width - WIDTH * scale) / 2, y: (height - HEIGHT * scale) / 2 };
}

// 1280×720 の重ね合わせを、画面の大きさに合わせる CSS の transform
export function fitCss(fit: { scale: number; x: number; y: number }): string {
  return `translate(${fit.x}px, ${fit.y}px) scale(${fit.scale})`;
}

export function createCamera(): PerspectiveCamera {
  const camera = new PerspectiveCamera(FOV, WIDTH / HEIGHT, 1, 900);
  camera.position.copy(EYE);
  camera.lookAt(TARGET);
  camera.updateMatrixWorld();
  return camera;
}

export function cameraEye(): Vector3 {
  return EYE.clone();
}

// 画面の大きさに合わせ、論理座標の枠が画面の中央に収まるように見える範囲を広げる
export function frameCamera(camera: PerspectiveCamera, width: number, height: number): void {
  const fit = fitTransform(width, height);
  if (fit.scale <= 0) return;
  camera.setViewOffset(WIDTH, HEIGHT, -fit.x / fit.scale, -fit.y / fit.scale, width / fit.scale, height / fit.scale);
  camera.updateProjectionMatrix();
}

const designCamera = createCamera();
designCamera.updateProjectionMatrix();

// 卓の上の点が、論理座標のどこに見えるか
export function toDesign(point: Point3): Point {
  const v = new Vector3(point.x, point.y, point.z).project(designCamera);
  return { x: ((v.x + 1) / 2) * WIDTH, y: ((1 - v.y) / 2) * HEIGHT };
}
