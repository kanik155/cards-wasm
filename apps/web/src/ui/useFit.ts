import { useEffect, useState, type RefObject } from "react";
import { fitTransform } from "../table/stage.ts";

// 論理座標 1280×720 の重ね合わせ用の拡大率と位置。Canvas 側と同じ計算を使う
export function useFit(ref: RefObject<HTMLElement | null>): { scale: number; x: number; y: number } {
  const [fit, setFit] = useState({ scale: 1, x: 0, y: 0 });
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => setFit(fitTransform(element.clientWidth, element.clientHeight));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return fit;
}
