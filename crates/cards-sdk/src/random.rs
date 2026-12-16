// シード付きの乱数。JS の @cards/engine の random.ts とまったく同じ列を出す
// 状態は JS と WASM のあいだで受け渡せ、同じ状態からは同じ列が続く

pub trait Random {
    // 0 以上 1 未満
    fn next(&mut self) -> f64;

    // 0 以上 max_exclusive 未満の整数。JS と同じく、1 のときも乱数を1つ使う
    fn int(&mut self, max_exclusive: usize) -> usize {
        assert!(max_exclusive > 0, "max_exclusive must be positive");
        (self.next() * max_exclusive as f64).floor() as usize
    }

    // JS の shuffle と同じ手順（後ろから入れ替える）。その場で並べ替える
    fn shuffle<T>(&mut self, items: &mut [T])
    where
        Self: Sized,
    {
        let mut i = items.len();
        while i > 1 {
            i -= 1;
            let j = self.int(i + 1);
            items.swap(i, j);
        }
    }
}

// sfc32。状態は4つの 32 ビット整数
#[derive(Clone, Debug)]
pub struct Sfc32 {
    a: u32,
    b: u32,
    c: u32,
    d: u32,
}

impl Sfc32 {
    pub fn from_state(state: [u32; 4]) -> Self {
        let [a, b, c, d] = state;
        Self { a, b, c, d }
    }

    // 文字列のシードから作る（cyrb128 で広げ、最初の 15 個を捨てる）。JS の createRandom(seed) と同じ
    pub fn from_seed(seed: &str) -> Self {
        let mut random = Self::from_state(hash_seed(seed));
        for _ in 0..15 {
            random.next_u32();
        }
        random
    }

    // JS の random.state() を JSON にしたもの（4つの整数の配列）から作る
    pub fn from_json(value: &serde_json::Value) -> Result<Self, String> {
        let state: Vec<u32> = value
            .as_array()
            .ok_or("rng must be an array")?
            .iter()
            .map(|v| v.as_u64().map(|v| v as u32).ok_or_else(|| "rng must contain integers".to_string()))
            .collect::<Result<_, _>>()?;
        let state: [u32; 4] = state.try_into().map_err(|_| "rng must have 4 integers".to_string())?;
        Ok(Self::from_state(state))
    }

    pub fn state(&self) -> [u32; 4] {
        [self.a, self.b, self.c, self.d]
    }

    pub fn next_u32(&mut self) -> u32 {
        let t = self.a.wrapping_add(self.b).wrapping_add(self.d);
        self.d = self.d.wrapping_add(1);
        self.a = self.b ^ (self.b >> 9);
        self.b = self.c.wrapping_add(self.c << 3);
        self.c = self.c.rotate_left(21);
        self.c = self.c.wrapping_add(t);
        t
    }
}

impl Random for Sfc32 {
    fn next(&mut self) -> f64 {
        self.next_u32() as f64 / 4294967296.0
    }
}

// cyrb128。JS の charCodeAt は UTF-16 の単位なので、そのとおりに読む
fn hash_seed(seed: &str) -> [u32; 4] {
    let mut h1: u32 = 1779033703;
    let mut h2: u32 = 3144134277;
    let mut h3: u32 = 1013904242;
    let mut h4: u32 = 2773480762;
    for k in seed.encode_utf16() {
        let k = k as u32;
        h1 = h2 ^ (h1 ^ k).wrapping_mul(597399067);
        h2 = h3 ^ (h2 ^ k).wrapping_mul(2869860233);
        h3 = h4 ^ (h3 ^ k).wrapping_mul(951274213);
        h4 = h1 ^ (h4 ^ k).wrapping_mul(2716044179);
    }
    h1 = (h3 ^ (h1 >> 18)).wrapping_mul(597399067);
    h2 = (h4 ^ (h2 >> 22)).wrapping_mul(2869860233);
    h3 = (h1 ^ (h3 >> 17)).wrapping_mul(951274213);
    h4 = (h2 ^ (h4 >> 19)).wrapping_mul(2716044179);
    h1 ^= h2 ^ h3 ^ h4;
    h2 ^= h1;
    h3 ^= h1;
    h4 ^= h1;
    [h1, h2, h3, h4]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 同じシードなら同じ列になる() {
        let mut a = Sfc32::from_seed("abc");
        let mut b = Sfc32::from_seed("abc");
        for _ in 0..100 {
            assert_eq!(a.next_u32(), b.next_u32());
        }
    }
}
