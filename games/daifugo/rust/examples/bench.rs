// CPU の探索の速さを測る（ネイティブで動かす）。使い方: cargo run -p daifugo-rules --release --example bench
// 決まった局面で「つよい」の探索を走らせ、時間と選んだ手の要約を出す。高速化の前後で要約が同じなら、選ぶ手は変わっていない
use cards_sdk::random::{Random, Sfc32};
use daifugo_rules::cards::card_id;
use daifugo_rules::json::{rules_from, state_json};
use daifugo_rules::rules::{Action, Events, State};
use serde_json::{json, Map, Value};
use std::time::Instant;

fn view_of(state: &State, viewer: usize) -> Value {
    let full = state_json(state);
    let mut zones = Map::new();
    let n = state.hands.len();
    for player in 0..n {
        let key = format!("hand:{player}");
        let cards = full["zones"][&key].clone();
        zones.insert(
            key,
            if player == viewer { json!({ "visible": true, "cards": cards }) } else { json!({ "visible": false, "count": cards.as_array().unwrap().len() }) },
        );
    }
    zones.insert("field".into(), json!({ "visible": true, "cards": full["zones"]["field"] }));
    zones.insert("discard".into(), json!({ "visible": true, "cards": full["zones"]["discard"] }));
    zones.insert("deck".into(), json!({ "visible": false, "count": state.deck.len() }));
    let mut universe: Vec<String> = state.hands.iter().flatten().chain(&state.field).chain(&state.discard).chain(&state.deck).map(|&c| card_id(c)).collect();
    universe.sort();
    json!({ "viewer": viewer, "playerCount": n, "zones": zones, "vars": full["vars"], "universe": universe })
}

fn main() {
    let info = json!({ "playerCount": 4, "options": { "rounds": 5, "jokers": 1, "exchange": true, "sequences": true, "revolution": true,
        "sequenceRevolution": false, "eightCut": true, "lock": true, "elevenBack": true, "spade3Return": true, "miyakoochi": true,
        "forbiddenFinish": true, "sevenPass": false, "tenDiscard": false } });
    let rules = rules_from(&info).expect("info");
    let iterations: u64 = std::env::args().nth(1).and_then(|a| a.parse().ok()).unwrap_or(1000);
    let mut picks = String::new();
    let mut total = 0.0;
    let mut count = 0;
    for game in 0..3u32 {
        let mut random = Sfc32::from_state([game + 1, 7, 11, 13]);
        let mut state = rules.setup(&mut random);
        for step in 0..60 {
            let pending = rules.pending(&state);
            let Some(&(player, _)) = pending.first() else { break };
            let legal = rules.legal_actions(&state, player);
            if step % 4 == 0 {
                let payload = json!({ "view": view_of(&state, player), "player": player, "info": info, "options": { "iterations": iterations },
                    "rng": [game, step, 3, 5] });
                let start = Instant::now();
                let reply = daifugo_rules::dispatch("search", payload).expect("search");
                total += start.elapsed().as_secs_f64() * 1000.0;
                count += 1;
                picks.push_str(&reply["action"].to_string());
            }
            let action: Action = legal[random.int(legal.len())];
            rules.apply(&mut state, player, &action, &mut random, &mut Events::quiet()).expect("apply");
        }
    }
    let mut hash: u64 = 1469598103934665603;
    for byte in picks.bytes() {
        hash = (hash ^ byte as u64).wrapping_mul(1099511628211);
    }
    println!("{count} 手 合計 {total:.0} ms（1手 {:.1} ms）要約 {hash:016x}", total / count as f64);
}
