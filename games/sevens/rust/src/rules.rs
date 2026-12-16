// 七並べの判定部
// 7 をスートごとに場へ並べ、並んだ札の隣の札を1枚ずつ出していく。パスには回数の上限があり、超えると失格になる
use cards_sdk::cards::*;
pub use cards_sdk::events::Events;
use cards_sdk::random::Random;
use serde_json::{json, Value};

pub const SEVEN: u8 = 7;
// ♦7 を持っていた人から始める
pub const DIAMOND_SEVEN: Card = 2 * 13 + SEVEN - 1;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Phase {
    Play,
    Over,
}

impl Phase {
    pub const ALL: [Phase; 2] = [Phase::Play, Phase::Over];

    pub fn name(self) -> &'static str {
        match self {
            Phase::Play => "play",
            Phase::Over => "over",
        }
    }
}

#[derive(Clone, Debug)]
pub struct Vars {
    pub phase: Phase,
    pub round: i64,
    pub turn: usize,
    // このラウンドで席ごとにパスした回数
    pub passes: Vec<usize>,
    // このラウンドで上がった順
    pub finished: Vec<usize>,
    // パスの上限を超えて失格になった順。先に失格した人ほど下の順位
    pub outs: Vec<usize>,
    // 累計点
    pub scores: Vec<i64>,
    // 各ラウンドの順位（1位から順に並べた席）
    pub history: Vec<Vec<usize>>,
}

#[derive(Clone, Debug)]
pub struct State {
    pub hands: Vec<Vec<Card>>,
    pub board: Vec<Card>,
    pub deck: Vec<Card>,
    pub vars: Vars,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Zone {
    Hand(usize),
    Board,
    Deck,
}

impl Zone {
    pub fn key(&self) -> String {
        match self {
            Zone::Hand(player) => format!("hand:{player}"),
            Zone::Board => "board".into(),
            Zone::Deck => "deck".into(),
        }
    }

    pub fn parse(key: &str) -> Option<Zone> {
        match key {
            "board" => Some(Zone::Board),
            "deck" => Some(Zone::Deck),
            _ => key.strip_prefix("hand:").and_then(|p| p.parse().ok()).map(Zone::Hand),
        }
    }
}

impl State {
    pub fn zone(&self, zone: Zone) -> &Vec<Card> {
        match zone {
            Zone::Hand(player) => &self.hands[player],
            Zone::Board => &self.board,
            Zone::Deck => &self.deck,
        }
    }

    fn zone_mut(&mut self, zone: Zone) -> &mut Vec<Card> {
        match zone {
            Zone::Hand(player) => &mut self.hands[player],
            Zone::Board => &mut self.board,
            Zone::Deck => &mut self.deck,
        }
    }

    // 札の取り出し（先頭から探して抜く）と追加（末尾に足す）は、エンジンの moveCards と同じ
    fn move_cards(&mut self, from: Zone, to: Zone, cards: &[Card], events: &mut Events) -> Result<(), String> {
        for &card in cards {
            let source = self.zone_mut(from);
            let index = source.iter().position(|&c| c == card).ok_or_else(|| format!("Card {} is not in {}", card_id(card), from.key()))?;
            source.remove(index);
        }
        self.zone_mut(to).extend_from_slice(cards);
        events.emit(|| json!({ "type": "move", "from": from.key(), "to": to.key(), "cards": ids(cards) }));
        Ok(())
    }

    // 場に並んでいる札（札の番号のビット）
    pub fn placed(&self) -> u64 {
        self.board.iter().fold(0, |bits, &card| bits | 1 << card)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Action {
    Play(Card),
    Pass,
}

#[derive(Clone, Debug)]
pub struct Options {
    pub rounds: i64,
    // 1ラウンドにパスできる回数。これを超えてパスすると失格
    pub passes: usize,
    // トンネル。A と K がつながり、A が出ていれば K を、K が出ていれば A を出せる
    pub tunnel: bool,
}

pub struct Rules {
    pub options: Options,
    pub player_count: usize,
}

pub fn initial_vars(player_count: usize, first_player: usize) -> Vars {
    Vars {
        phase: Phase::Play,
        round: 1,
        turn: first_player,
        passes: vec![0; player_count],
        finished: Vec::new(),
        outs: Vec::new(),
        scores: vec![0; player_count],
        history: Vec::new(),
    }
}

pub fn is_active(vars: &Vars, player: usize) -> bool {
    !vars.finished.contains(&player) && !vars.outs.contains(&player)
}

// 配った手札から 7 を抜き出す。♦7 を持っていた人と、抜いた 7 を返す
fn take_sevens(hands: &mut [Vec<Card>]) -> (usize, Vec<Card>) {
    let first = hands.iter().position(|hand| hand.contains(&DIAMOND_SEVEN)).unwrap_or(0);
    let mut sevens = Vec::new();
    for hand in hands.iter_mut() {
        sevens.extend(hand.iter().copied().filter(|&card| rank_of(card) == SEVEN));
        hand.retain(|&card| rank_of(card) != SEVEN);
    }
    (first, sevens)
}

impl Rules {
    fn next_active(&self, vars: &Vars, from: usize) -> usize {
        let n = self.player_count;
        (1..=n).map(|i| (from + i) % n).find(|&player| is_active(vars, player)).unwrap_or(from)
    }

    // 場の札の隣（同じスートで数字が1つ違う札）なら出せる。失格した人の札が離れて並んでいれば、その隣にも出せる
    pub fn can_place(&self, placed: u64, card: Card) -> bool {
        let Some(suit) = suit_of(card) else { return false };
        let rank = rank_of(card);
        let has = |r: u8| placed & (1 << card_of(suit, r)) != 0;
        (rank > 1 && has(rank - 1)) || (rank < 13 && has(rank + 1)) || (self.options.tunnel && ((rank == 13 && has(1)) || (rank == 1 && has(13))))
    }

    pub fn setup<R: Random>(&self, random: &mut R) -> State {
        let mut deck = create_deck(0);
        random.shuffle(&mut deck);
        let mut hands = deal(&deck, self.player_count);
        let (first, sevens) = take_sevens(&mut hands);
        for hand in hands.iter_mut() {
            hand.sort_unstable();
        }
        State { hands, board: sevens, deck: Vec::new(), vars: initial_vars(self.player_count, first) }
    }

    pub fn pending(&self, state: &State) -> Vec<(usize, &'static str)> {
        match state.vars.phase {
            Phase::Play => vec![(state.vars.turn, "play")],
            Phase::Over => Vec::new(),
        }
    }

    // 出せる札（手札の並び順）と、パス。パスは出せる札があってもできる
    pub fn legal_actions(&self, state: &State, player: usize) -> Vec<Action> {
        let vars = &state.vars;
        if vars.phase != Phase::Play || player != vars.turn {
            return Vec::new();
        }
        let placed = state.placed();
        let mut actions: Vec<Action> = state.hands[player].iter().filter(|&&card| self.can_place(placed, card)).map(|&card| Action::Play(card)).collect();
        actions.push(Action::Pass);
        actions
    }

    // CPU の試し打ちの1手。出せる札があればその中から選び、パスは出せないときだけにする
    // （試し打ちで気まぐれにパスして失格すると、局面の評価が大きくぶれるため）
    pub fn rollout_action<R: Random>(&self, state: &State, player: usize, random: &mut R, scratch: &mut Vec<Action>) -> Option<Action> {
        let vars = &state.vars;
        if vars.phase != Phase::Play || player != vars.turn {
            return None;
        }
        let placed = state.placed();
        scratch.clear();
        scratch.extend(state.hands[player].iter().filter(|&&card| self.can_place(placed, card)).map(|&card| Action::Play(card)));
        if scratch.is_empty() {
            return Some(Action::Pass);
        }
        Some(scratch[random.int(scratch.len())])
    }

    pub fn apply<R: Random>(&self, state: &mut State, player: usize, action: &Action, random: &mut R, events: &mut Events) -> Result<(), String> {
        if state.vars.phase != Phase::Play || player != state.vars.turn {
            return Err(format!("Player {player} cannot act now"));
        }
        match *action {
            Action::Play(card) => {
                if !self.can_place(state.placed(), card) {
                    return Err(format!("Card {} cannot be placed", card_id(card)));
                }
                state.move_cards(Zone::Hand(player), Zone::Board, &[card], events)?;
                events.emit(|| json!({ "type": "play", "player": player, "cards": [card_id(card)] }));
                if state.hands[player].is_empty() {
                    state.vars.finished.push(player);
                    let place = state.vars.finished.len();
                    events.emit(|| json!({ "type": "finish", "player": player, "place": place }));
                }
            }
            Action::Pass => {
                state.vars.passes[player] += 1;
                let count = state.vars.passes[player];
                events.emit(|| json!({ "type": "pass", "player": player, "count": count }));
                if count > self.options.passes {
                    // 失格。手札は全部、場のそれぞれの位置に並べる
                    let hand = state.hands[player].clone();
                    if !hand.is_empty() {
                        state.move_cards(Zone::Hand(player), Zone::Board, &hand, events)?;
                    }
                    state.vars.outs.push(player);
                    events.emit(|| json!({ "type": "out", "player": player }));
                }
            }
        }
        if self.check_round_end(state, random, events)? {
            return Ok(());
        }
        state.vars.turn = self.next_active(&state.vars, player);
        Ok(())
    }

    // 残りが1人以下になったらラウンドを終える。残った人は次の順位になる
    fn check_round_end<R: Random>(&self, state: &mut State, random: &mut R, events: &mut Events) -> Result<bool, String> {
        let active: Vec<usize> = (0..self.player_count).filter(|&player| is_active(&state.vars, player)).collect();
        if active.len() > 1 {
            return Ok(false);
        }
        for player in active {
            state.vars.finished.push(player);
            let place = state.vars.finished.len();
            events.emit(|| json!({ "type": "finish", "player": player, "place": place }));
        }
        self.end_round(state, random, events)?;
        Ok(true)
    }

    fn end_round<R: Random>(&self, state: &mut State, random: &mut R, events: &mut Events) -> Result<(), String> {
        let n = self.player_count;
        let vars = &mut state.vars;
        let mut placements = vars.finished.clone();
        placements.extend(vars.outs.iter().rev());
        // 1位から順に「人数−1」点ずつ減らし、最下位は0点。points は placements と同じ順
        let points: Vec<i64> = (0..placements.len()).map(|place| (n - 1 - place) as i64).collect();
        for (&player, &gained) in placements.iter().zip(&points) {
            if let Some(score) = vars.scores.get_mut(player) {
                *score += gained;
            }
        }
        vars.history.push(placements.clone());
        events.emit(|| json!({ "type": "roundEnd", "round": vars.round, "placements": placements, "points": points, "scores": vars.scores }));
        if vars.round >= self.options.rounds {
            vars.phase = Phase::Over;
            events.emit(|| json!({ "type": "matchEnd", "scores": vars.scores }));
            return Ok(());
        }
        self.start_round(state, random, events)
    }

    // 全部の札を山札に集めて配り直し、7 を場に並べる
    fn start_round<R: Random>(&self, state: &mut State, random: &mut R, events: &mut Events) -> Result<(), String> {
        let n = self.player_count;
        let mut sources: Vec<Zone> = (0..n).map(Zone::Hand).collect();
        sources.push(Zone::Board);
        for zone in sources {
            let cards = state.zone(zone).clone();
            if !cards.is_empty() {
                state.move_cards(zone, Zone::Deck, &cards, events)?;
            }
        }
        random.shuffle(&mut state.deck);
        let mut hands = deal(&state.deck, n);
        for (player, hand) in hands.iter().enumerate() {
            state.move_cards(Zone::Deck, Zone::Hand(player), hand, events)?;
        }
        let (first, _) = take_sevens(&mut hands);
        for player in 0..n {
            let sevens: Vec<Card> = state.hands[player].iter().copied().filter(|&card| rank_of(card) == SEVEN).collect();
            if !sevens.is_empty() {
                state.move_cards(Zone::Hand(player), Zone::Board, &sevens, events)?;
            }
            state.hands[player].sort_unstable();
        }

        let vars = &mut state.vars;
        vars.round += 1;
        vars.turn = first;
        vars.passes = vec![0; n];
        vars.finished.clear();
        vars.outs.clear();
        events.emit(|| json!({ "type": "roundStart", "round": vars.round }));
        Ok(())
    }

    // 累計点の高い順。同点なら最後のラウンドの順位が上の人を上にする
    pub fn result(&self, state: &State) -> Option<(Vec<usize>, Vec<i64>)> {
        let vars = &state.vars;
        if vars.phase != Phase::Over {
            return None;
        }
        let empty = Vec::new();
        let last_round = vars.history.last().unwrap_or(&empty);
        let index_of = |player: usize| last_round.iter().position(|&p| p == player).map_or(-1, |i| i as i64);
        let mut placements: Vec<usize> = (0..vars.scores.len()).collect();
        placements.sort_by(|&a, &b| vars.scores[b].cmp(&vars.scores[a]).then_with(|| index_of(a).cmp(&index_of(b))));
        Some((placements, vars.scores.clone()))
    }

    // CPU の試し打ちは今のラウンドの終わりで止め、そのラウンドの順位で評価する
    pub fn rollout_cutoff(&self, root: &State, current: &State) -> Option<Vec<f64>> {
        let base = root.vars.history.len();
        let round = current.vars.history.get(base)?;
        let n = self.player_count;
        let mut values = vec![0.0; n];
        for (place, &player) in round.iter().enumerate() {
            if player < n {
                values[player] = 1.0 - place as f64 / (n.saturating_sub(1).max(1)) as f64;
            }
        }
        Some(values)
    }
}

pub fn action_json(action: &Action) -> Value {
    match *action {
        Action::Play(card) => json!({ "type": "play", "cards": [card_id(card)] }),
        Action::Pass => json!({ "type": "pass" }),
    }
}
