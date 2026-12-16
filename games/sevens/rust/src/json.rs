// 状態・手・設定（JSON）と、Rust の型の相互変換。形は src/types.ts の型と同じ
use crate::rules::*;
use cards_sdk::cards::*;
use cards_sdk::json::*;
use serde_json::{json, Map, Value};

pub fn action_from(value: &Value) -> Result<Action, String> {
    match field(value, "type")?.as_str() {
        Some("play") => match cards_from(field(value, "cards")?)?.as_slice() {
            [card] => Ok(Action::Play(*card)),
            _ => Err("play must have exactly one card".into()),
        },
        Some("pass") => Ok(Action::Pass),
        _ => Err("Unknown action type".into()),
    }
}

// 設定と人数（JS の RulesInfo）。設定は manifest の既定値で埋まった状態で届く
pub fn rules_from(info: &Value) -> Result<Rules, String> {
    let options = field(info, "options")?;
    let number = |key: &str| options.get(key).and_then(Value::as_f64).unwrap_or(0.0);
    Ok(Rules {
        options: Options { rounds: number("rounds") as i64, passes: number("passes") as usize, tunnel: options.get("tunnel") == Some(&Value::Bool(true)) },
        player_count: uint(info, "playerCount")?,
    })
}

pub fn vars_from(value: &Value) -> Result<Vars, String> {
    Ok(Vars {
        phase: by_name(&Phase::ALL, Phase::name, field(value, "phase")?.as_str(), "phase")?,
        round: int(value, "round")?,
        turn: uint(value, "turn")?,
        passes: uints(value, "passes")?,
        finished: uints(value, "finished")?,
        outs: uints(value, "outs")?,
        scores: array_of(value, "scores", |v| v.as_i64().ok_or_else(|| "score must be an integer".to_string()))?,
        history: placements_from(value, "history")?,
    })
}

pub fn vars_json(vars: &Vars) -> Value {
    json!({
        "phase": vars.phase.name(),
        "round": vars.round,
        "turn": vars.turn,
        "passes": vars.passes,
        "finished": vars.finished,
        "outs": vars.outs,
        "scores": vars.scores,
        "history": vars.history,
    })
}

pub fn state_from(value: &Value, player_count: usize) -> Result<State, String> {
    let zones = field(value, "zones")?.as_object().ok_or("zones must be an object")?;
    let read = |key: &str| -> Result<Vec<Card>, String> { zones.get(key).map_or(Ok(Vec::new()), cards_from) };
    Ok(State {
        hands: (0..player_count).map(|player| read(&Zone::Hand(player).key())).collect::<Result<Vec<_>, _>>()?,
        board: read("board")?,
        deck: read("deck")?,
        vars: vars_from(field(value, "vars")?)?,
    })
}

pub fn state_json(state: &State) -> Value {
    let mut zones = Map::new();
    zones.insert("board".into(), Value::from(ids(&state.board)));
    zones.insert("deck".into(), Value::from(ids(&state.deck)));
    for (player, hand) in state.hands.iter().enumerate() {
        zones.insert(Zone::Hand(player).key(), Value::from(ids(hand)));
    }
    json!({ "zones": zones, "vars": vars_json(&state.vars) })
}
