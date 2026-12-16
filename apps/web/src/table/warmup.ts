// 描き始める前の準備。シェーダーを画面を止めずに用意し、絵を先に GPU へ送る
// これをしないと、最初の1コマでシェーダーの準備を待って 0.3〜0.6 秒固まる
// （KHR_parallel_shader_compile が使えるブラウザでは、裏で並列に準備される）
import { Mesh, type Camera, type Material, type Object3D, type Scene, type Texture, type WebGLRenderer } from "three";

// extras は、あとから出てくる部品の見本（配る札、紙吹雪など）。準備のあいだだけ置く
export async function prepareScene(renderer: WebGLRenderer, scene: Scene, camera: Camera, extras: Object3D[] = []): Promise<void> {
  // 隠れている部品は準備の対象から漏れるので、いったん見える状態にする
  const hidden: Object3D[] = [];
  scene.traverse((object) => {
    if (object.visible) return;
    hidden.push(object);
    object.visible = true;
  });
  if (extras.length > 0) scene.add(...extras);
  try {
    await renderer.compileAsync(scene, camera);
    scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      const materials: Material[] = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        const map = (material as { map?: Texture | null }).map;
        if (map) renderer.initTexture(map);
      }
    });
  } finally {
    for (const object of hidden) object.visible = false;
    if (extras.length > 0) scene.remove(...extras);
  }
}
