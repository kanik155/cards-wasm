// 大富豪の判定部
// 札の取り出し（先頭から探して抜く）と追加（末尾に足す）は、エンジンの moveCards と同じにしてある
use crate::cards::*;
use crate::combos::*;
pub use cards_sdk::events::Events;
use cards_sdk::random::Random;
use serde_json::{json, Value};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Phase {
    Exchange,
    Play,
    Over,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Title {
    Daifugo,
    Fugo,
    Heimin,
    Hinmin,
    Daihinmin,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum TaskKind {
    SevenPass,
    TenDiscard,
}

// JSON での名前（JS の rules.ts の文字列と同じ）
impl Phase {
    pub const ALL: [Phase; 3] = [Phase::Exchange, Phase::Play, Phase::Over];

    pub fn name(self) -> &'static str {
        match self {
            Phase::Exchange => "exchange",
            Phase::Play => "play",
            Phase::Over => "over",
        }
    }
}

impl Title {
    pub const ALL: [Title; 5] = [Title::Daifugo, Title::Fugo, Title::Heimin, Title::Hinmin, Title::Daihinmin];

    pub fn name(self) -> &'static str {
        match self {
            Title::Daifugo => "daifugo",
            Title::Fugo => "fugo",
            Title::Heimin => "heimin",
            Title::Hinmin => "hinmin",
            Title::Daihinmin => "daihinmin",
        }
    }
}

impl TaskKind {
    pub const ALL: [TaskKind; 2] = [TaskKind::SevenPass, TaskKind::TenDiscard];

    pub fn name(self) -> &'static str {
        match self {
            TaskKind::SevenPass => "sevenPass",
            TaskKind::TenDiscard => "tenDiscard",
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Play {
    pub player: usize,
    pub cards: Cards,
    pub combo: Combo,
}

#[derive(Clone, Debug)]
pub struct ExchangeTask {
    pub from: usize,
    pub to: usize,
    pub count: usize,
}

#[derive(Clone, Debug)]
pub struct PlayTask {
    pub player: usize,
    pub kind: TaskKind,
    pub count: usize,
}

#[derive(Clone, Debug)]
pub struct AfterTasks {
    pub player: usize,
    pub clears: bool,
}

#[derive(Clone, Debug)]
pub struct Vars {
    pub phase: Phase,
    pub round: i64,
    pub turn: usize,
    pub lead: Option<Play>,
    pub last_player: Option<usize>,
    pub pass_count: usize,
    pub lock: Option<Vec<Suit>>,
    pub revolution: bool,
    pub eleven_back: bool,
    pub finished: Vec<usize>,
    pub losers: Vec<usize>,
    pub exchanges: Vec<ExchangeTask>,
    pub tasks: Vec<PlayTask>,
    pub after_tasks: Option<AfterTasks>,
    pub titles: Vec<Option<Title>>,
    pub scores: Vec<i64>,
    pub history: Vec<Vec<usize>>,
}

#[derive(Clone, Debug)]
pub struct State {
    pub hands: Vec<Vec<Card>>,
    pub field: Vec<Card>,
    pub discard: Vec<Card>,
    pub deck: Vec<Card>,
    pub vars: Vars,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Zone {
    Hand(usize),
    Field,
    Discard,
    Deck,
}

impl Zone {
    pub fn key(&self) -> String {
        match self {
            Zone::Hand(player) => format!("hand:{player}"),
            Zone::Field => "field".into(),
            Zone::Discard => "discard".into(),
            Zone::Deck => "deck".into(),
        }
    }

    pub fn parse(key: &str) -> Option<Zone> {
        match key {
            "field" => Some(Zone::Field),
            "discard" => Some(Zone::Discard),
            "deck" => Some(Zone::Deck),
            _ => key.strip_prefix("hand:").and_then(|p| p.parse().ok()).map(Zone::Hand),
        }
    }
}

impl State {
    pub fn zone(&self, zone: Zone) -> &Vec<Card> {
        match zone {
            Zone::Hand(player) => &self.hands[player],
            Zone::Field => &self.field,
            Zone::Discard => &self.discard,
            Zone::Deck => &self.deck,
        }
    }

    fn zone_mut(&mut self, zone: Zone) -> &mut Vec<Card> {
        match zone {
            Zone::Hand(player) => &mut self.hands[player],
            Zone::Field => &mut self.field,
            Zone::Discard => &mut self.discard,
            Zone::Deck => &mut self.deck,
        }
    }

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

    fn sort_hand(&mut self, player: usize) {
        self.hands[player].sort_unstable_by_key(|&card| order_of(card));
    }

    // 場の札を全部、捨て札の末尾へ移す
    fn clear_field(&mut self, events: &mut Events) {
        events.emit(|| json!({ "type": "move", "from": "field", "to": "discard", "cards": ids(&self.field) }));
        let State { field, discard, .. } = self;
        discard.extend_from_slice(field);
        field.clear();
        let vars = &mut self.vars;
        vars.lead = None;
        vars.lock = None;
        vars.last_player = None;
        vars.pass_count = 0;
        vars.eleven_back = false;
        events.emit(|| json!({ "type": "fieldCleared" }));
    }
}

// 試し打ちの木では、同じ手を同じ子として扱う（JS では JSON の文字列で比べている）
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Action {
    Play { cards: Cards, combo: Combo },
    Pass,
    Give { cards: Cards },
    Discard { cards: Cards },
}

#[derive(Clone, Debug)]
pub struct Options {
    pub rounds: i64,
    pub jokers: usize,
    pub exchange: bool,
    pub sequences: bool,
    pub revolution: bool,
    pub sequence_revolution: bool,
    pub eight_cut: bool,
    pub lock: bool,
    pub eleven_back: bool,
    pub spade3_return: bool,
    pub miyakoochi: bool,
    pub forbidden_finish: bool,
    pub seven_pass: bool,
    pub ten_discard: bool,
}

pub fn suits_json(suits: &[Suit]) -> Value {
    Value::from(suits.iter().map(|&suit| suit_letter(suit)).collect::<Vec<_>>())
}

pub fn titles_json(titles: &[Option<Title>]) -> Value {
    Value::from(titles.iter().map(|title| title.map_or(Value::Null, |title| Value::from(title.name()))).collect::<Vec<_>>())
}

pub fn combo_json(combo: &Combo) -> Value {
    match *combo {
        Combo::Single { strength } => json!({ "kind": "single", "strength": strength }),
        Combo::Group { strength, count } => json!({ "kind": "group", "strength": strength, "count": count }),
        Combo::Sequence { low, length, suit } => json!({ "kind": "sequence", "low": low, "length": length, "suit": suit_letter(suit) }),
    }
}

pub fn initial_vars(player_count: usize, first_player: usize) -> Vars {
    Vars {
        phase: Phase::Play,
        round: 1,
        turn: first_player,
        lead: None,
        last_player: None,
        pass_count: 0,
        lock: None,
        revolution: false,
        eleven_back: false,
        finished: Vec::new(),
        losers: Vec::new(),
        exchanges: Vec::new(),
        tasks: Vec::new(),
        after_tasks: None,
        titles: vec![None; player_count],
        scores: vec![0; player_count],
        history: Vec::new(),
    }
}

pub struct Rules {
    pub options: Options,
    pub player_count: usize,
}

const SPADE_THREE_COMBO: Combo = Combo::Single { strength: 0 };

fn is_single_joker(combo: &Combo) -> bool {
    matches!(*combo, Combo::Single { strength } if strength == JOKER_STRENGTH)
}

pub fn is_reversed(vars: &Vars) -> bool {
    vars.revolution != vars.eleven_back
}

pub fn is_active(vars: &Vars, player: usize) -> bool {
    !vars.finished.contains(&player) && !vars.losers.contains(&player)
}

// 階級は人数で決まる。3人なら大富豪・平民・大貧民、4人以上なら富豪と貧民が入る
fn title_of_place(place: usize, player_count: usize) -> Title {
    if place == 0 {
        Title::Daifugo
    } else if place == player_count - 1 {
        Title::Daihinmin
    } else if player_count >= 4 && place == 1 {
        Title::Fugo
    } else if player_count >= 4 && place == player_count - 2 {
        Title::Hinmin
    } else {
        Title::Heimin
    }
}

fn card_choices(hand: &[Card], count: usize) -> Vec<Cards> {
    let sorted = sort_cards(hand);
    let mut choices = Vec::new();
    for_each_combination(sorted.len(), count.min(sorted.len()), &mut |picked| {
        let cards: Vec<Card> = picked.iter().map(|&i| sorted[i]).collect();
        choices.push(Cards::from_slice(&cards));
        true
    });
    choices
}

impl Rules {
    fn active_players(&self, vars: &Vars) -> Vec<usize> {
        (0..self.player_count).filter(|&player| is_active(vars, player)).collect()
    }

    fn next_active(&self, vars: &Vars, from: usize) -> Result<usize, String> {
        let n = self.player_count;
        for i in 1..=n {
            let player = (from + i) % n;
            if is_active(vars, player) {
                return Ok(player);
            }
        }
        Err("No active players".into())
    }

    fn is_revolution(&self, combo: &Combo) -> bool {
        match *combo {
            Combo::Group { count, .. } => count >= 4,
            Combo::Sequence { length, .. } => self.options.sequence_revolution && length >= 5,
            Combo::Single { .. } => false,
        }
    }

    // 最後の札にすると反則になる出し方。強さは、この出し方を出す前の向きで判定する
    fn is_forbidden_finish(&self, cards: &[Card], combo: &Combo, reversed: bool) -> bool {
        if cards.iter().any(|&card| is_joker(card)) {
            return true;
        }
        if combo.represents_strength(if reversed { 0 } else { MAX_NATURAL_STRENGTH }) {
            return true;
        }
        if self.options.eight_cut && combo.represents_strength(EIGHT_STRENGTH) {
            return true;
        }
        self.options.spade3_return && cards.len() == 1 && cards[0] == SPADE_THREE
    }

    fn handle_out(&self, state: &mut State, player: usize, foul: bool, events: &mut Events) {
        let vars = &mut state.vars;
        if foul {
            vars.losers.push(player);
            events.emit(|| json!({ "type": "foul", "player": player }));
            return;
        }
        let first = vars.finished.is_empty();
        vars.finished.push(player);
        let place = vars.finished.len();
        events.emit(|| json!({ "type": "finish", "player": player, "place": place }));
        if first && self.options.miyakoochi {
            if let Some(king) = vars.titles.iter().position(|&title| title == Some(Title::Daifugo)) {
                if king != player && is_active(vars, king) {
                    vars.losers.push(king);
                    events.emit(|| json!({ "type": "miyakoochi", "player": king }));
                }
            }
        }
    }

    // 残りが1人以下になったらラウンドを終える
    fn check_round_end<R: Random>(&self, state: &mut State, random: &mut R, events: &mut Events) -> Result<bool, String> {
        let active = self.active_players(&state.vars);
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
        placements.extend(vars.losers.iter().rev());
        // 1位から順に「人数−1」点ずつ減らし、最下位は0点。points は placements と同じ順
        let points: Vec<i64> = (0..placements.len()).map(|place| (n - 1 - place) as i64).collect();
        for (&player, &gained) in placements.iter().zip(&points) {
            if let Some(score) = vars.scores.get_mut(player) {
                *score += gained;
            }
        }
        vars.history.push(placements.clone());
        vars.tasks.clear();
        vars.after_tasks = None;
        // イベントの中身は、記録するときだけ作る（試し打ちでは作らない）
        events.emit(|| json!({ "type": "roundEnd", "round": vars.round, "placements": placements, "points": points, "scores": vars.scores }));
        if vars.round >= self.options.rounds {
            vars.phase = Phase::Over;
            events.emit(|| json!({ "type": "matchEnd", "scores": vars.scores }));
            return Ok(());
        }
        self.start_round(state, &placements, random, events)
    }

    fn start_round<R: Random>(&self, state: &mut State, placements: &[usize], random: &mut R, events: &mut Events) -> Result<(), String> {
        let n = self.player_count;
        // 全部の札を山札に集めて配り直す
        let mut sources: Vec<Zone> = (0..n).map(Zone::Hand).collect();
        sources.push(Zone::Field);
        sources.push(Zone::Discard);
        for zone in sources {
            let cards = state.zone(zone).clone();
            if !cards.is_empty() {
                state.move_cards(zone, Zone::Deck, &cards, events)?;
            }
        }
        random.shuffle(&mut state.deck);
        let hands = deal(&state.deck, n);
        for (player, hand) in hands.iter().enumerate() {
            state.move_cards(Zone::Deck, Zone::Hand(player), hand, events)?;
            state.sort_hand(player);
        }

        let vars = &mut state.vars;
        vars.round += 1;
        vars.lead = None;
        vars.last_player = None;
        vars.pass_count = 0;
        vars.lock = None;
        vars.revolution = false;
        vars.eleven_back = false;
        vars.finished.clear();
        vars.losers.clear();
        vars.tasks.clear();
        vars.after_tasks = None;
        vars.titles = vec![None; n];
        for (place, &player) in placements.iter().enumerate() {
            if player < n {
                vars.titles[player] = Some(title_of_place(place, n));
            }
        }
        events.emit(|| json!({ "type": "roundStart", "round": vars.round, "titles": titles_json(&vars.titles) }));

        // 貧者は強い札を自動で差し出し、富者はあとで返す札を選ぶ
        state.vars.exchanges.clear();
        if self.options.exchange {
            let mut pairs = vec![(placements.first().copied(), placements.get(n - 1).copied(), 2usize)];
            if n >= 4 {
                pairs.push((placements.get(1).copied(), placements.get(n - 2).copied(), 1));
            }
            for (rich, poor, count) in pairs {
                let (Some(rich), Some(poor)) = (rich, poor) else { continue };
                let sorted = sort_cards(&state.hands[poor]);
                let strongest = sorted[sorted.len().saturating_sub(count)..].to_vec();
                state.move_cards(Zone::Hand(poor), Zone::Hand(rich), &strongest, events)?;
                state.sort_hand(rich);
                let given = strongest.len();
                events.emit(|| json!({ "type": "tribute", "player": poor, "to": rich, "count": given }));
                state.vars.exchanges.push(ExchangeTask { from: rich, to: poor, count });
            }
        }
        state.vars.phase = if state.vars.exchanges.is_empty() { Phase::Play } else { Phase::Exchange };
        state.vars.turn = placements.get(n - 1).copied().unwrap_or(0);
        Ok(())
    }

    // 出したあとの手番を決める。clears なら場を流して、出した人（上がっていればその次の人）から再開する
    fn resolve_turn(&self, state: &mut State, player: usize, clears: bool, events: &mut Events) -> Result<(), String> {
        if clears {
            state.clear_field(events);
            state.vars.turn = if is_active(&state.vars, player) { player } else { self.next_active(&state.vars, player)? };
            return Ok(());
        }
        state.vars.turn = self.next_active(&state.vars, player)?;
        Ok(())
    }

    fn apply_play<R: Random>(
        &self,
        state: &mut State,
        player: usize,
        cards: &[Card],
        combo: &Combo,
        random: &mut R,
        events: &mut Events,
    ) -> Result<(), String> {
        let previous = state.vars.lead;
        let reversed_before = is_reversed(&state.vars);
        state.move_cards(Zone::Hand(player), Zone::Field, cards, events)?;
        events.emit(|| json!({ "type": "play", "player": player, "cards": ids(cards), "combo": combo_json(combo) }));
        let vars = &mut state.vars;
        vars.lead = Some(Play { player, cards: Cards::from_slice(cards), combo: *combo });
        vars.last_player = Some(player);
        vars.pass_count = 0;
        let clears = self.trigger_play_rules(vars, player, previous.as_ref(), cards, combo, events);

        if state.hands[player].is_empty() {
            let foul = self.options.forbidden_finish && self.is_forbidden_finish(cards, combo, reversed_before);
            self.handle_out(state, player, foul, events);
            if self.check_round_end(state, random, events)? {
                return Ok(());
            }
            return self.resolve_turn(state, player, clears, events);
        }
        if self.queue_tasks(&mut state.vars, player, combo, clears) {
            return Ok(());
        }
        self.resolve_turn(state, player, clears, events)
    }

    // 出した札で起きるローカルルール（しばり、革命、イレブンバック、8切り、スペ3返し）。場が流れるなら true
    fn trigger_play_rules(&self, vars: &mut Vars, player: usize, previous: Option<&Play>, cards: &[Card], combo: &Combo, events: &mut Events) -> bool {
        let options = &self.options;
        if options.lock && vars.lock.is_none() {
            if let Some(previous) = previous {
                let before = play_suits(previous.cards.as_slice(), &previous.combo);
                let after = play_suits(cards, combo);
                if let (Some(before), Some(after)) = (before, after) {
                    if before == after {
                        events.emit(|| json!({ "type": "lock", "suits": suits_json(&after) }));
                        vars.lock = Some(after);
                    }
                }
            }
        }
        if options.revolution && self.is_revolution(combo) {
            vars.revolution = !vars.revolution;
            let kind = if vars.revolution { "revolution" } else { "counterRevolution" };
            events.emit(|| json!({ "type": kind }));
        }
        if options.eleven_back && combo.represents_strength(JACK_STRENGTH) {
            vars.eleven_back = !vars.eleven_back;
            let active = vars.eleven_back;
            events.emit(|| json!({ "type": "elevenBack", "active": active }));
        }
        let eight_cut = options.eight_cut && combo.represents_strength(EIGHT_STRENGTH);
        if eight_cut {
            events.emit(|| json!({ "type": "eightCut", "player": player }));
        }
        let spade_three = options.spade3_return && previous.is_some_and(|lead| is_single_joker(&lead.combo)) && cards.len() == 1 && cards[0] == SPADE_THREE;
        if spade_three {
            events.emit(|| json!({ "type": "spade3", "player": player }));
        }
        eight_cut || spade_three
    }

    // 7渡しと10捨ての番を積む。積んだら true（手番はそれが済んでから決める）
    fn queue_tasks(&self, vars: &mut Vars, player: usize, combo: &Combo, clears: bool) -> bool {
        let sevens = if self.options.seven_pass { combo.represented_count(SEVEN_STRENGTH) } else { 0 };
        let tens = if self.options.ten_discard { combo.represented_count(TEN_STRENGTH) } else { 0 };
        if sevens > 0 {
            vars.tasks.push(PlayTask { player, kind: TaskKind::SevenPass, count: sevens as usize });
        }
        if tens > 0 {
            vars.tasks.push(PlayTask { player, kind: TaskKind::TenDiscard, count: tens as usize });
        }
        if vars.tasks.is_empty() {
            return false;
        }
        vars.after_tasks = Some(AfterTasks { player, clears });
        true
    }

    fn apply_pass(&self, state: &mut State, player: usize, events: &mut Events) -> Result<(), String> {
        let last_player = state.vars.last_player.ok_or("Cannot pass without a lead")?;
        state.vars.pass_count += 1;
        events.emit(|| json!({ "type": "pass", "player": player }));

        // 最後に出した人がまだ残っていれば、その人以外の全員がパスしたら流れる
        // 上がっていれば、残り全員がパスしたら流れ、上がった人の次の人から再開する
        let active = (0..self.player_count).filter(|&p| is_active(&state.vars, p)).count();
        let last_still_active = is_active(&state.vars, last_player);
        let needed = if last_still_active { active.saturating_sub(1) } else { active };
        if state.vars.pass_count >= needed {
            let leader = if last_still_active { last_player } else { self.next_active(&state.vars, last_player)? };
            state.clear_field(events);
            state.vars.turn = leader;
            return Ok(());
        }
        state.vars.turn = self.next_active(&state.vars, player)?;
        Ok(())
    }

    fn apply_exchange(&self, state: &mut State, player: usize, cards: &[Card], events: &mut Events) -> Result<(), String> {
        let index = state.vars.exchanges.iter().position(|task| task.from == player).ok_or_else(|| format!("Player {player} has no exchange"))?;
        let to = state.vars.exchanges[index].to;
        state.move_cards(Zone::Hand(player), Zone::Hand(to), cards, events)?;
        state.sort_hand(to);
        let count = cards.len();
        events.emit(|| json!({ "type": "exchange", "player": player, "to": to, "count": count }));
        state.vars.exchanges.remove(index);
        if state.vars.exchanges.is_empty() {
            state.vars.phase = Phase::Play;
        }
        Ok(())
    }

    fn apply_task<R: Random>(&self, state: &mut State, player: usize, cards: &[Card], random: &mut R, events: &mut Events) -> Result<(), String> {
        if state.vars.tasks.is_empty() || state.vars.tasks[0].player != player {
            return Err(format!("Player {player} has no task"));
        }
        let task = state.vars.tasks.remove(0);
        match task.kind {
            TaskKind::SevenPass => {
                let to = self.next_active(&state.vars, player)?;
                state.move_cards(Zone::Hand(player), Zone::Hand(to), cards, events)?;
                state.sort_hand(to);
                let count = cards.len();
                events.emit(|| json!({ "type": "sevenPass", "player": player, "to": to, "count": count }));
            }
            TaskKind::TenDiscard => {
                state.move_cards(Zone::Hand(player), Zone::Discard, cards, events)?;
                events.emit(|| json!({ "type": "tenDiscard", "player": player, "cards": ids(cards) }));
            }
        }

        // 渡したり捨てたりして手札がなくなったら、そのまま上がりになる
        if state.hands[player].is_empty() {
            state.vars.tasks.clear();
            self.handle_out(state, player, false, events);
            if self.check_round_end(state, random, events)? {
                return Ok(());
            }
        }
        if !state.vars.tasks.is_empty() {
            return Ok(());
        }
        if let Some(after) = state.vars.after_tasks.take() {
            self.resolve_turn(state, after.player, after.clears, events)?;
        }
        Ok(())
    }

    pub fn setup<R: Random>(&self, random: &mut R) -> State {
        let mut deck = create_deck(self.options.jokers);
        random.shuffle(&mut deck);
        let hands = deal(&deck, self.player_count);
        let first = hands.iter().position(|hand| hand.contains(&DIAMOND_THREE)).unwrap_or(usize::MAX);
        State {
            hands: hands.iter().map(|hand| sort_cards(hand)).collect(),
            field: Vec::new(),
            discard: Vec::new(),
            deck: Vec::new(),
            vars: initial_vars(self.player_count, first),
        }
    }

    // 今決める人と、決めることの種類
    pub fn pending(&self, state: &State) -> Vec<(usize, &'static str)> {
        let vars = &state.vars;
        match vars.phase {
            Phase::Over => Vec::new(),
            Phase::Exchange => vars.exchanges.iter().map(|task| (task.from, "exchange")).collect(),
            Phase::Play => match vars.tasks.first() {
                Some(task) => vec![(task.player, task.kind.name())],
                None => vec![(vars.turn, "play")],
            },
        }
    }

    pub fn legal_actions(&self, state: &State, player: usize) -> Vec<Action> {
        let vars = &state.vars;
        let Some(hand) = state.hands.get(player) else { return Vec::new() };
        if vars.phase == Phase::Over {
            return Vec::new();
        }
        if vars.phase == Phase::Exchange {
            return match vars.exchanges.iter().find(|task| task.from == player) {
                Some(task) => card_choices(hand, task.count).into_iter().map(|cards| Action::Give { cards }).collect(),
                None => Vec::new(),
            };
        }
        if let Some(task) = vars.tasks.first() {
            if task.player != player {
                return Vec::new();
            }
            let choices = card_choices(hand, task.count).into_iter();
            return match task.kind {
                TaskKind::SevenPass => choices.map(|cards| Action::Give { cards }).collect(),
                TaskKind::TenDiscard => choices.map(|cards| Action::Discard { cards }).collect(),
            };
        }
        if player != vars.turn {
            return Vec::new();
        }

        let mut actions = Vec::new();
        self.visit_play_actions(state, player, &mut |action| {
            actions.push(action);
            true
        });
        actions
    }

    // 手番の人の「出す」と「パス」の合法手を、legal_actions と同じ順番で1つずつ渡す（確保をしない）
    fn visit_play_actions(&self, state: &State, player: usize, visit: &mut impl FnMut(Action) -> bool) {
        let vars = &state.vars;
        let hand = &state.hands[player];
        let reversed = is_reversed(vars);
        let shape = vars.lead.as_ref().map(|lead| shape_of(&lead.combo));
        // 場に札があるときは、同じ形の出し方だけを作る（形が違えば beats が必ず false になる）
        let keep_going = visit_plays(hand, self.options.sequences, shape.as_ref(), &mut |cards, combo| {
            if let Some(lead) = &vars.lead {
                if !beats(&lead.combo, &combo, reversed) {
                    return true;
                }
            }
            if let Some(lock) = &vars.lock {
                if !satisfies_lock(lock, cards, &combo) {
                    return true;
                }
            }
            visit(Action::Play { cards: Cards::from_slice(cards), combo })
        });
        if !keep_going {
            return;
        }
        if self.options.spade3_return {
            if let Some(lead) = &vars.lead {
                if is_single_joker(&lead.combo)
                    && hand.contains(&SPADE_THREE)
                    && vars.lock.as_ref().is_none_or(|lock| satisfies_lock(lock, &[SPADE_THREE], &SPADE_THREE_COMBO))
                    && !visit(Action::Play { cards: Cards::from_slice(&[SPADE_THREE]), combo: SPADE_THREE_COMBO })
                {
                    return;
                }
            }
        }
        if vars.lead.is_some() {
            visit(Action::Pass);
        }
    }

    // 合法手から1つを乱数で選ぶ。legal_actions(..)[random.int(数)] と同じ手を、使い回しの入れ物に作って選ぶ
    pub fn random_action<R: Random>(&self, state: &State, player: usize, random: &mut R, scratch: &mut Vec<Action>) -> Option<Action> {
        let vars = &state.vars;
        let in_turn = vars.phase == Phase::Play && vars.tasks.is_empty() && player == vars.turn && player < state.hands.len();
        if !in_turn {
            let actions = self.legal_actions(state, player);
            let pick = random.int(actions.len());
            return actions.get(pick).copied();
        }
        scratch.clear();
        self.visit_play_actions(state, player, &mut |action| {
            scratch.push(action);
            true
        });
        let pick = random.int(scratch.len());
        scratch.get(pick).copied()
    }

    pub fn apply<R: Random>(&self, state: &mut State, player: usize, action: &Action, random: &mut R, events: &mut Events) -> Result<(), String> {
        match action {
            Action::Play { cards, combo } => self.apply_play(state, player, cards.as_slice(), combo, random, events),
            Action::Pass => self.apply_pass(state, player, events),
            Action::Give { cards } => {
                if state.vars.phase == Phase::Exchange {
                    self.apply_exchange(state, player, cards.as_slice(), events)
                } else {
                    self.apply_task(state, player, cards.as_slice(), random, events)
                }
            }
            Action::Discard { cards } => self.apply_task(state, player, cards.as_slice(), random, events),
        }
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
        placements.sort_by(|&a, &b| {
            let score = vars.scores[b].cmp(&vars.scores[a]);
            score.then_with(|| index_of(a).cmp(&index_of(b)))
        });
        Some((placements, vars.scores.clone()))
    }

    // CPU の試し打ちは今のラウンドの終わりで止め、そのラウンドの順位で評価する
    pub fn rollout_cutoff(&self, root: &State, current: &State) -> Option<Vec<f64>> {
        let finished = current.vars.history.len();
        let base = root.vars.history.len();
        if finished <= base {
            return None;
        }
        let n = self.player_count;
        let mut values = vec![0.0; n];
        for (place, &player) in current.vars.history[base].iter().enumerate() {
            if player < n {
                values[player] = 1.0 - place as f64 / (n.saturating_sub(1).max(1)) as f64;
            }
        }
        Some(values)
    }
}
