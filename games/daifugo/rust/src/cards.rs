// 大富豪での札の強さと並び順。札の番号と ID の変換は cards-sdk の cards にある
pub use cards_sdk::cards::*;

pub const JOKER_STRENGTH: u8 = 13;
pub const MAX_NATURAL_STRENGTH: u8 = 12;

// 3 → 0、4 → 1、…、K → 10、A → 11、2 → 12
pub const fn strength_of_rank(rank: u8) -> u8 {
    (rank + 10) % 13
}

pub const SEVEN_STRENGTH: u8 = strength_of_rank(7);
pub const EIGHT_STRENGTH: u8 = strength_of_rank(8);
pub const TEN_STRENGTH: u8 = strength_of_rank(10);
pub const JACK_STRENGTH: u8 = strength_of_rank(11);
pub const SPADE_THREE: Card = 2;
pub const DIAMOND_THREE: Card = 2 * 13 + 2;

pub fn strength_of(card: Card) -> u8 {
    if is_joker(card) {
        JOKER_STRENGTH
    } else {
        strength_of_rank(rank_of(card))
    }
}

// 並び順。弱い順、同じ強さならスート順。ジョーカーは最後に番号順
pub fn order_of(card: Card) -> u16 {
    if is_joker(card) {
        100 + (card - JOKER_FIRST) as u16 + 1
    } else {
        strength_of(card) as u16 * 4 + (card / 13) as u16
    }
}

pub fn sort_cards(cards: &[Card]) -> Vec<Card> {
    let mut sorted = cards.to_vec();
    sorted.sort_by_key(|&card| order_of(card));
    sorted
}
