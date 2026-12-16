// シード付きの乱数。状態を4つの整数で持ち、保存して続きから再開できる
// ルールは Math.random を使わず、必ずこの乱数を使う。シードと手の列から対戦を再現するため

export type RandomState = [number, number, number, number];

export interface Random {
  // 0 以上 1 未満
  next(): number;
  // 0 以上 maxExclusive 未満の整数
  int(maxExclusive: number): number;
  shuffle<T>(items: readonly T[]): T[];
  state(): RandomState;
  // 状態を置き換える。WASM の中で進めた乱数の続きを、呼び出し元に引き継ぐのに使う
  setState(state: RandomState): void;
}

// 文字列のシードを 128 ビットに広げる（cyrb128）
function hashSeed(seed: string): RandomState {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < seed.length; i++) {
    const k = seed.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

// sfc32。52枚の並べ替えに足りる 128 ビットの状態を持ち、速い
export function createRandom(seed: string | RandomState): Random {
  const fromString = typeof seed === "string";
  let [a, b, c, d] = fromString ? hashSeed(seed) : seed;

  const nextUint32 = (): number => {
    a |= 0;
    b |= 0;
    c |= 0;
    d |= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return t >>> 0;
  };

  // ハッシュ直後の偏りを捨てる。保存した状態から再開するときは捨てない
  if (fromString) {
    for (let i = 0; i < 15; i++) nextUint32();
  }

  return randomFromNext(
    () => nextUint32() / 4294967296,
    () => [a >>> 0, b >>> 0, c >>> 0, d >>> 0],
    (state) => {
      [a, b, c, d] = state;
    },
  );
}

// 0 以上 1 未満を返す関数から、int と shuffle を組み立てる
function randomFromNext(next: () => number, state: () => RandomState, setState: (state: RandomState) => void): Random {
  const random: Random = {
    next,
    int(maxExclusive) {
      if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
        throw new Error(`maxExclusive must be a positive integer: ${maxExclusive}`);
      }
      return Math.floor(random.next() * maxExclusive);
    },
    shuffle(items) {
      const result = [...items];
      for (let i = result.length - 1; i > 0; i--) {
        const j = random.int(i + 1);
        const tmp = result[i] as (typeof result)[number];
        result[i] = result[j] as (typeof result)[number];
        result[j] = tmp;
      }
      return result;
    },
    state,
    setState,
  };
  return random;
}
