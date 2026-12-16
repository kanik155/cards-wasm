import { useEffect, type DependencyList, type RefObject } from "react";

// 3D の場面を画面にいるあいだだけ持つ。場面は字体やシェーダーの用意を待ってからできあがるので、
// できる前に画面を離れたら（開発中の StrictMode の二度呼びも含む）、できた時点で片付けて onReady は呼ばない
export function useScene<T extends { destroy(): void }>(
  hostRef: RefObject<HTMLElement | null>,
  sceneRef: RefObject<T | null>,
  create: (host: HTMLElement) => Promise<T> | null,
  onReady: (scene: T) => void,
  deps: DependencyList,
): void {
  useEffect(() => {
    const host = hostRef.current;
    const creating = host ? create(host) : null;
    if (!creating) return;
    let cancelled = false;
    let scene: T | null = null;
    void creating.then((created) => {
      if (cancelled) {
        created.destroy();
        return;
      }
      scene = created;
      sceneRef.current = created;
      onReady(created);
    });
    return () => {
      cancelled = true;
      sceneRef.current = null;
      scene?.destroy();
    };
  }, deps);
}
