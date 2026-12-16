// 札の番号。番号はスート（♠♥♦♣）× 13 ＋ ランク − 1、ジョーカーは 52 と 53
// JS の @cards/cards の ID（"S3"、"HT"、"X1" など）と相互に変換する
use serde_json::Value;

pub type Card = u8;
pub type Suit = u8;

pub const SUIT_LETTERS: [char; 4] = ['S', 'H', 'D', 'C'];
const RANK_LETTERS: [char; 13] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
pub const JOKER_FIRST: Card = 52;

pub fn is_joker(card: Card) -> bool {
    card >= JOKER_FIRST
}

pub fn suit_of(card: Card) -> Option<Suit> {
    if is_joker(card) {
        None
    } else {
        Some(card / 13)
    }
}

// 1 = A、11 = J、12 = Q、13 = K
pub fn rank_of(card: Card) -> u8 {
    card % 13 + 1
}

pub fn card_of(suit: Suit, rank: u8) -> Card {
    suit * 13 + rank - 1
}

pub fn parse_card(id: &str) -> Result<Card, String> {
    let mut chars = id.chars();
    let head = chars.next().ok_or_else(|| format!("Unknown card id: {id}"))?;
    let tail: String = chars.collect();
    if head == 'X' {
        return match tail.as_str() {
            "1" => Ok(JOKER_FIRST),
            "2" => Ok(JOKER_FIRST + 1),
            _ => Err(format!("Unknown card id: {id}")),
        };
    }
    let suit = SUIT_LETTERS.iter().position(|&s| s == head).ok_or_else(|| format!("Unknown card id: {id}"))?;
    let mut rank_chars = tail.chars();
    let rank_char = rank_chars.next().ok_or_else(|| format!("Unknown card id: {id}"))?;
    if rank_chars.next().is_some() {
        return Err(format!("Unknown card id: {id}"));
    }
    let rank = RANK_LETTERS.iter().position(|&r| r == rank_char).ok_or_else(|| format!("Unknown card id: {id}"))?;
    Ok((suit * 13 + rank) as Card)
}

pub fn card_id(card: Card) -> String {
    if is_joker(card) {
        format!("X{}", card - JOKER_FIRST + 1)
    } else {
        format!("{}{}", SUIT_LETTERS[(card / 13) as usize], RANK_LETTERS[(card % 13) as usize])
    }
}

pub fn ids(cards: &[Card]) -> Vec<String> {
    cards.iter().map(|&card| card_id(card)).collect()
}

// JSON の ID の配列から読む
pub fn cards_from(value: &Value) -> Result<Vec<Card>, String> {
    value
        .as_array()
        .ok_or("cards must be an array")?
        .iter()
        .map(|v| v.as_str().ok_or_else(|| "card must be a string".to_string()).and_then(parse_card))
        .collect()
}

pub fn suit_letter(suit: Suit) -> String {
    SUIT_LETTERS[suit as usize].to_string()
}

pub fn parse_suit(letter: &str) -> Result<Suit, String> {
    SUIT_LETTERS.iter().position(|&s| s.to_string() == letter).map(|s| s as Suit).ok_or_else(|| format!("Unknown suit: {letter}"))
}

// 52 枚とジョーカーを、スート順・ランク順に並べる（JS の createDeck と同じ）
pub fn create_deck(jokers: usize) -> Vec<Card> {
    let mut deck: Vec<Card> = (0..52).collect();
    for index in 0..jokers.min(2) {
        deck.push(JOKER_FIRST + index as Card);
    }
    deck
}

// 配る。山の上から順に、席 0、1、2、… と1枚ずつ
pub fn deal(deck: &[Card], player_count: usize) -> Vec<Vec<Card>> {
    let mut hands = vec![Vec::new(); player_count];
    for (i, &card) in deck.iter().enumerate() {
        hands[i % player_count].push(card);
    }
    hands
}
