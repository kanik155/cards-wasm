// 出し方（1枚、同じ数字の複数枚、階段）の列挙と、強さ・しばりの判定
// 列挙の順番は test/plays.test.ts の素直な実装と同じ。CPU の試し打ちは列挙の順番で乱数を使うので、順番が変わると選ぶ手が変わる
use crate::cards::*;

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Combo {
    Single { strength: u8 },
    Group { strength: u8, count: u8 },
    Sequence { low: u8, length: u8, suit: Suit },
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Single,
    Group,
    Sequence,
}

pub const MIN_SEQUENCE_LENGTH: u8 = 3;

impl Combo {
    pub fn kind(&self) -> Kind {
        match self {
            Combo::Single { .. } => Kind::Single,
            Combo::Group { .. } => Kind::Group,
            Combo::Sequence { .. } => Kind::Sequence,
        }
    }

    pub fn size(&self) -> u8 {
        match *self {
            Combo::Single { .. } => 1,
            Combo::Group { count, .. } => count,
            Combo::Sequence { length, .. } => length,
        }
    }

    fn power(&self) -> u8 {
        match *self {
            Combo::Sequence { low, .. } => low,
            Combo::Single { strength } | Combo::Group { strength, .. } => strength,
        }
    }

    // ジョーカー1枚、またはジョーカーだけの組。革命中も最強のまま
    pub fn is_joker_power(&self) -> bool {
        match *self {
            Combo::Sequence { .. } => false,
            Combo::Single { strength } | Combo::Group { strength, .. } => strength == JOKER_STRENGTH,
        }
    }

    pub fn represents_strength(&self, strength: u8) -> bool {
        match *self {
            Combo::Sequence { low, length, .. } => low <= strength && strength < low + length,
            Combo::Single { strength: s } | Combo::Group { strength: s, .. } => s == strength,
        }
    }

    pub fn represented_count(&self, strength: u8) -> u8 {
        match *self {
            Combo::Single { strength: s } => u8::from(s == strength),
            Combo::Group { strength: s, count } => {
                if s == strength {
                    count
                } else {
                    0
                }
            }
            Combo::Sequence { .. } => u8::from(self.represents_strength(strength)),
        }
    }
}

pub fn same_shape(a: &Combo, b: &Combo) -> bool {
    a.kind() == b.kind() && a.size() == b.size()
}

// next が場の prev に勝てるか。reversed は革命中
pub fn beats(prev: &Combo, next: &Combo, reversed: bool) -> bool {
    if !same_shape(prev, next) || prev.is_joker_power() {
        return false;
    }
    if next.is_joker_power() {
        return true;
    }
    if reversed {
        next.power() < prev.power()
    } else {
        next.power() > prev.power()
    }
}

// しばりの発動を判定するためのスートの組。ジョーカーを含む出し方は None
pub fn play_suits(cards: &[Card], combo: &Combo) -> Option<Vec<Suit>> {
    if cards.iter().any(|&card| is_joker(card)) {
        return None;
    }
    if let Combo::Sequence { suit, .. } = *combo {
        return Some(vec![suit]);
    }
    let mut suits: Vec<Suit> = cards.iter().filter_map(|&card| suit_of(card)).collect();
    suits.sort_unstable();
    Some(suits)
}

pub fn satisfies_lock(lock: &[Suit], cards: &[Card], combo: &Combo) -> bool {
    if let Combo::Sequence { suit, .. } = *combo {
        return lock.len() == 1 && lock[0] == suit;
    }
    cards.iter().all(|&card| suit_of(card).is_none_or(|suit| lock.contains(&suit)))
}

// 1回に出す札の上限（13 ランクの階段にジョーカー 2 枚）
pub const MAX_PLAY_CARDS: usize = 15;

// 出し方の札。試し打ちで確保が起きないよう固定長で持つ
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub struct Cards {
    len: u8,
    items: [Card; MAX_PLAY_CARDS],
}

impl Cards {
    pub fn from_slice(cards: &[Card]) -> Self {
        assert!(cards.len() <= MAX_PLAY_CARDS, "too many cards in one action");
        let mut items = [0; MAX_PLAY_CARDS];
        items[..cards.len()].copy_from_slice(cards);
        Self { len: cards.len() as u8, items }
    }

    pub fn as_slice(&self) -> &[Card] {
        &self.items[..self.len as usize]
    }

    pub fn len(&self) -> usize {
        self.len as usize
    }

    pub fn is_empty(&self) -> bool {
        self.len == 0
    }
}

// 0..n から k 個を、添字の小さい順の組み合わせで1つずつ渡す
// visit が false を返したら止め、false を返す
pub fn for_each_combination(n: usize, k: usize, visit: &mut impl FnMut(&[usize]) -> bool) -> bool {
    if k > n {
        return true;
    }
    let mut picked = [0usize; 16];
    for (i, slot) in picked.iter_mut().enumerate().take(k) {
        *slot = i;
    }
    loop {
        if !visit(&picked[..k]) {
            return false;
        }
        // 右から、まだ進められる位置を探して進める
        let mut i = k;
        loop {
            if i == 0 {
                return true;
            }
            i -= 1;
            if picked[i] < n - k + i {
                break;
            }
        }
        picked[i] += 1;
        for j in i + 1..k {
            picked[j] = picked[j - 1] + 1;
        }
    }
}

pub struct Shape {
    pub kind: Kind,
    pub size: u8,
}

pub fn shape_of(combo: &Combo) -> Shape {
    Shape { kind: combo.kind(), size: combo.size() }
}

// 手札から出せる出し方を1つずつ渡す。shape を渡すと、その形の出し方だけを渡す
// 試し打ちで何万回も呼ぶので、確保をせずに回す。visit が false を返したら止め、false を返す
pub fn visit_plays(hand: &[Card], allow_sequences: bool, shape: Option<&Shape>, visit: &mut impl FnMut(&[Card], Combo) -> bool) -> bool {
    let mut jokers = [0 as Card; 2];
    let mut joker_count = 0;
    // 強さごとの札（同じ強さはスート順）。手札の並びによらず、強さの弱い順に見る
    let mut by_strength = [[0 as Card; 4]; 13];
    let mut counts = [0usize; 13];
    let mut owned_by_suit = [[None::<Card>; 13]; 4];
    let mut suits_present = [false; 4];
    for &card in hand {
        if is_joker(card) {
            if joker_count < 2 {
                jokers[joker_count] = card;
                joker_count += 1;
            }
            continue;
        }
        let strength = strength_of(card) as usize;
        by_strength[strength][counts[strength]] = card;
        counts[strength] += 1;
        let suit = (card / 13) as usize;
        owned_by_suit[suit][strength] = Some(card);
        suits_present[suit] = true;
    }
    if joker_count == 2 && jokers[0] > jokers[1] {
        jokers.swap(0, 1);
    }
    for (strength, cards) in by_strength.iter_mut().enumerate() {
        cards[..counts[strength]].sort_unstable_by_key(|&card| order_of(card));
    }
    let jokers = &jokers[..joker_count];
    let mut buffer = [0 as Card; 16];

    if shape.is_none_or(|s| s.kind == Kind::Single && s.size == 1) {
        for strength in 0..13u8 {
            for &card in &by_strength[strength as usize][..counts[strength as usize]] {
                if !visit(&[card], Combo::Single { strength }) {
                    return false;
                }
            }
        }
        if let Some(&joker) = jokers.first() {
            if !visit(&[joker], Combo::Single { strength: JOKER_STRENGTH }) {
                return false;
            }
        }
    }

    // 札は強さ順、ジョーカーは番号順なので、つないだだけで並び順どおりになる
    if shape.is_none_or(|s| s.kind == Kind::Group) {
        for strength in 0..13u8 {
            let naturals = &by_strength[strength as usize][..counts[strength as usize]];
            for m in 1..=naturals.len() {
                if let Some(s) = shape {
                    let size = s.size as usize;
                    if size < m || size - m > jokers.len() {
                        continue;
                    }
                }
                let keep_going = for_each_combination(naturals.len(), m, &mut |picked| {
                    for j in 0..=jokers.len() {
                        let count = m + j;
                        if count < 2 || shape.is_some_and(|s| count != s.size as usize) {
                            continue;
                        }
                        for (slot, &i) in picked.iter().enumerate() {
                            buffer[slot] = naturals[i];
                        }
                        buffer[m..count].copy_from_slice(&jokers[..j]);
                        if !visit(&buffer[..count], Combo::Group { strength, count: count as u8 }) {
                            return false;
                        }
                    }
                    true
                });
                if !keep_going {
                    return false;
                }
            }
        }
        if jokers.len() >= 2
            && shape.is_none_or(|s| s.size as usize == jokers.len())
            && !visit(jokers, Combo::Group { strength: JOKER_STRENGTH, count: jokers.len() as u8 })
        {
            return false;
        }
    }

    if allow_sequences && shape.is_none_or(|s| s.kind == Kind::Sequence) {
        for suit in 0..4u8 {
            if !suits_present[suit as usize] {
                continue;
            }
            let owned = &owned_by_suit[suit as usize];
            let mut low = 0u8;
            while low + MIN_SEQUENCE_LENGTH - 1 <= MAX_NATURAL_STRENGTH {
                let mut length = shape.map_or(MIN_SEQUENCE_LENGTH, |s| s.size);
                while low + length - 1 <= MAX_NATURAL_STRENGTH {
                    let mut present = [0u8; 13];
                    let mut present_count = 0;
                    let mut missing = 0usize;
                    for position in low..low + length {
                        if owned[position as usize].is_none() {
                            missing += 1;
                        } else {
                            present[present_count] = position;
                            present_count += 1;
                        }
                    }
                    // 窓を伸ばしても足りない札は減らないので、ここで打ち切れる
                    if missing > jokers.len() {
                        break;
                    }
                    let present = &present[..present_count];
                    let spare = jokers.len() - missing;
                    for k in 0..=spare {
                        if present.len() < k + 1 {
                            break;
                        }
                        let keep_going = for_each_combination(present.len(), k, &mut |replaced| {
                            let mut count = 0;
                            for (i, &position) in present.iter().enumerate() {
                                if !replaced.contains(&i) {
                                    buffer[count] = owned[position as usize].expect("present");
                                    count += 1;
                                }
                            }
                            let total = count + missing + k;
                            buffer[count..total].copy_from_slice(&jokers[..missing + k]);
                            visit(&buffer[..total], Combo::Sequence { low, length, suit })
                        });
                        if !keep_going {
                            return false;
                        }
                    }
                    if shape.is_some() {
                        break;
                    }
                    length += 1;
                }
                low += 1;
            }
        }
    }
    true
}
