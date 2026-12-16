// 状態・手・設定（JSON）と、Rust の型の相互変換。形は src/types.ts の型と同じ
use crate::cards::*;
use crate::combos::{Cards, Combo, MAX_PLAY_CARDS};
use crate::rules::*;
use cards_sdk::json::*;
use serde_json::{json, Map, Value};

pub fn combo_from(value: &Value) -> Result<Combo, String> {
    let byte = |key: &str| -> Result<u8, String> { Ok(uint(value, key)? as u8) };
    match field(value, "kind")?.as_str() {
        Some("single") => Ok(Combo::Single { strength: byte("strength")? }),
        Some("group") => Ok(Combo::Group { strength: byte("strength")?, count: byte("count")? }),
        Some("sequence") => Ok(Combo::Sequence {
            low: byte("low")?,
            length: byte("length")?,
            suit: parse_suit(field(value, "suit")?.as_str().ok_or("suit must be a string")?)?,
        }),
        _ => Err("Unknown combo kind".into()),
    }
}

// 1回に出す（渡す、捨てる）札
fn play_cards_from(value: &Value) -> Result<Cards, String> {
    let cards = cards_from(value)?;
    if cards.len() > MAX_PLAY_CARDS {
        return Err("too many cards in one action".into());
    }
    Ok(Cards::from_slice(&cards))
}

pub fn action_from(value: &Value) -> Result<Action, String> {
    match field(value, "type")?.as_str() {
        Some("play") => Ok(Action::Play { cards: play_cards_from(field(value, "cards")?)?, combo: combo_from(field(value, "combo")?)? }),
        Some("pass") => Ok(Action::Pass),
        Some("give") => Ok(Action::Give { cards: play_cards_from(field(value, "cards")?)? }),
        Some("discard") => Ok(Action::Discard { cards: play_cards_from(field(value, "cards")?)? }),
        _ => Err("Unknown action type".into()),
    }
}

pub fn action_json(action: &Action) -> Value {
    match action {
        Action::Play { cards, combo } => json!({ "type": "play", "cards": ids(cards.as_slice()), "combo": combo_json(combo) }),
        Action::Pass => json!({ "type": "pass" }),
        Action::Give { cards } => json!({ "type": "give", "cards": ids(cards.as_slice()) }),
        Action::Discard { cards } => json!({ "type": "discard", "cards": ids(cards.as_slice()) }),
    }
}

// 設定と人数（JS の RulesInfo）。設定は manifest の既定値で埋まった状態で届く
// 真偽は true だけを真とみなす
pub fn rules_from(info: &Value) -> Result<Rules, String> {
    let options = field(info, "options")?;
    let flag = |key: &str| options.get(key) == Some(&Value::Bool(true));
    let number = |key: &str| options.get(key).and_then(Value::as_f64).unwrap_or(0.0);
    Ok(Rules {
        options: Options {
            rounds: number("rounds") as i64,
            jokers: number("jokers") as usize,
            exchange: flag("exchange"),
            sequences: flag("sequences"),
            revolution: flag("revolution"),
            sequence_revolution: flag("sequenceRevolution"),
            eight_cut: flag("eightCut"),
            lock: flag("lock"),
            eleven_back: flag("elevenBack"),
            spade3_return: flag("spade3Return"),
            miyakoochi: flag("miyakoochi"),
            forbidden_finish: flag("forbiddenFinish"),
            seven_pass: flag("sevenPass"),
            ten_discard: flag("tenDiscard"),
        },
        player_count: uint(info, "playerCount")?,
    })
}

fn title_from(value: &Value) -> Result<Option<Title>, String> {
    match value {
        Value::Null => Ok(None),
        Value::String(name) => by_name(&Title::ALL, Title::name, Some(name), &format!("title: {name}")).map(Some),
        _ => Err("title must be a string or null".into()),
    }
}

pub fn vars_from(value: &Value) -> Result<Vars, String> {
    let phase = by_name(&Phase::ALL, Phase::name, field(value, "phase")?.as_str(), "phase")?;
    let lead = match field(value, "lead")? {
        Value::Null => None,
        lead => Some(Play { player: uint(lead, "player")?, cards: play_cards_from(field(lead, "cards")?)?, combo: combo_from(field(lead, "combo")?)? }),
    };
    let lock = match field(value, "lock")? {
        Value::Null => None,
        _ => Some(array_of(value, "lock", |s| s.as_str().ok_or_else(|| "suit must be a string".to_string()).and_then(parse_suit))?),
    };
    let exchanges = array_of(value, "exchanges", |task| Ok(ExchangeTask { from: uint(task, "from")?, to: uint(task, "to")?, count: uint(task, "count")? }))?;
    let tasks = array_of(value, "tasks", |task| {
        let kind = by_name(&TaskKind::ALL, TaskKind::name, field(task, "kind")?.as_str(), "task kind")?;
        Ok(PlayTask { player: uint(task, "player")?, kind, count: uint(task, "count")? })
    })?;
    let after_tasks = match field(value, "afterTasks")? {
        Value::Null => None,
        after => Some(AfterTasks { player: uint(after, "player")?, clears: boolean(after, "clears") }),
    };
    let titles = array_of(value, "titles", title_from)?;
    let scores = array_of(value, "scores", |v| v.as_i64().ok_or_else(|| "score must be an integer".to_string()))?;
    let history = placements_from(value, "history")?;
    Ok(Vars {
        phase,
        round: int(value, "round")?,
        turn: uint(value, "turn")?,
        lead,
        last_player: field(value, "lastPlayer")?.as_u64().map(|v| v as usize),
        pass_count: uint(value, "passCount")?,
        lock,
        revolution: boolean(value, "revolution"),
        eleven_back: boolean(value, "elevenBack"),
        finished: uints(value, "finished")?,
        losers: uints(value, "losers")?,
        exchanges,
        tasks,
        after_tasks,
        titles,
        scores,
        history,
    })
}

pub fn vars_json(vars: &Vars) -> Value {
    json!({
        "phase": vars.phase.name(),
        "round": vars.round,
        "turn": vars.turn,
        "lead": vars.lead.as_ref().map_or(Value::Null, |lead| json!({ "player": lead.player, "cards": ids(lead.cards.as_slice()), "combo": combo_json(&lead.combo) })),
        "lastPlayer": vars.last_player,
        "passCount": vars.pass_count,
        "lock": vars.lock.as_ref().map_or(Value::Null, |lock| suits_json(lock)),
        "revolution": vars.revolution,
        "elevenBack": vars.eleven_back,
        "finished": vars.finished,
        "losers": vars.losers,
        "exchanges": vars.exchanges.iter().map(|t| json!({ "from": t.from, "to": t.to, "count": t.count })).collect::<Vec<_>>(),
        "tasks": vars.tasks.iter().map(|t| json!({ "player": t.player, "kind": t.kind.name(), "count": t.count })).collect::<Vec<_>>(),
        "afterTasks": vars.after_tasks.as_ref().map_or(Value::Null, |a| json!({ "player": a.player, "clears": a.clears })),
        "titles": titles_json(&vars.titles),
        "scores": vars.scores,
        "history": vars.history,
    })
}

pub fn state_from(value: &Value, player_count: usize) -> Result<State, String> {
    let zones = field(value, "zones")?.as_object().ok_or("zones must be an object")?;
    let read = |key: &str| -> Result<Vec<Card>, String> { zones.get(key).map_or(Ok(Vec::new()), cards_from) };
    Ok(State {
        hands: (0..player_count).map(|player| read(&Zone::Hand(player).key())).collect::<Result<Vec<_>, _>>()?,
        field: read("field")?,
        discard: read("discard")?,
        deck: read("deck")?,
        vars: vars_from(field(value, "vars")?)?,
    })
}

pub fn state_json(state: &State) -> Value {
    let mut zones = Map::new();
    zones.insert("field".into(), Value::from(ids(&state.field)));
    zones.insert("discard".into(), Value::from(ids(&state.discard)));
    zones.insert("deck".into(), Value::from(ids(&state.deck)));
    for (player, hand) in state.hands.iter().enumerate() {
        zones.insert(Zone::Hand(player).key(), Value::from(ids(hand)));
    }
    json!({ "zones": zones, "vars": vars_json(&state.vars) })
}
