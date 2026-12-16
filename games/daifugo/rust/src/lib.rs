// 大富豪のルールと CPU の思考。WASM にして、JS のエンジンから「メソッド名と JSON」で呼ぶ
// setup と apply の乱数はホスト（JS）の乱数を使い、CPU の探索は中で完結させる
pub mod cards;
pub mod combos;
pub mod json;
pub mod rules;

use cards::Card;
use cards_sdk::abi::HostRandom;
use cards_sdk::ismcts::{choose_action, Game, SearchOptions};
use cards_sdk::json::{field, uint};
use cards_sdk::random::Sfc32;
use cards_sdk::view::{determinize_cards, PlayerView, ZoneTemplate};
use json::*;
use rules::*;
use serde_json::{json, Value};

// 推測のたびに使う、見え方を読み直したもの
pub struct Prepared {
    zones: Vec<Zone>,
    templates: Vec<ZoneTemplate>,
    universe: Vec<Card>,
    vars: Vars,
}

impl Game for Rules {
    type State = State;
    type Action = Action;
    type Prepared = Prepared;

    fn player_count(&self) -> usize {
        self.player_count
    }

    fn pending_players(&self, state: &State, out: &mut Vec<usize>) {
        out.clear();
        let vars = &state.vars;
        match vars.phase {
            Phase::Over => {}
            Phase::Exchange => out.extend(vars.exchanges.iter().map(|task| task.from)),
            Phase::Play => out.push(vars.tasks.first().map_or(vars.turn, |task| task.player)),
        }
    }

    fn legal_actions(&self, state: &State, player: usize) -> Vec<Action> {
        Rules::legal_actions(self, state, player)
    }

    fn random_legal_action(&self, state: &State, player: usize, random: &mut Sfc32, scratch: &mut Vec<Action>) -> Option<Action> {
        self.random_action(state, player, random, scratch)
    }

    fn apply_quiet(&self, state: &mut State, player: usize, action: &Action, random: &mut Sfc32) -> Result<(), String> {
        self.apply(state, player, action, random, &mut Events::quiet())
    }

    fn result(&self, state: &State) -> Option<Vec<usize>> {
        Rules::result(self, state).map(|(placements, _)| placements)
    }

    fn rollout_cutoff(&self, root: &State, current: &State) -> Option<Vec<f64>> {
        Rules::rollout_cutoff(self, root, current)
    }

    fn determinize(&self, prepared: &Prepared, random: &mut Sfc32) -> Result<State, String> {
        let cards = determinize_cards(&prepared.templates, &prepared.universe, random)?;
        let mut state =
            State { hands: vec![Vec::new(); self.player_count], field: Vec::new(), discard: Vec::new(), deck: Vec::new(), vars: prepared.vars.clone() };
        for (zone, cards) in prepared.zones.iter().zip(cards) {
            match *zone {
                Zone::Hand(player) if player < self.player_count => state.hands[player] = cards,
                Zone::Hand(_) => {}
                Zone::Field => state.field = cards,
                Zone::Discard => state.discard = cards,
                Zone::Deck => state.deck = cards,
            }
        }
        Ok(state)
    }
}

fn prepare(view: &PlayerView) -> Result<Prepared, String> {
    let mut zones = Vec::with_capacity(view.zones.len());
    let mut templates = Vec::with_capacity(view.zones.len());
    for zone in &view.zones {
        zones.push(Zone::parse(&zone.key).ok_or_else(|| format!("Unknown zone: {}", zone.key))?);
        let visible = match &zone.cards {
            Some(cards) => Some(cards.iter().map(|id| cards::parse_card(id)).collect::<Result<Vec<_>, _>>()?),
            None => None,
        };
        templates.push(ZoneTemplate { visible, count: zone.count });
    }
    Ok(Prepared {
        zones,
        templates,
        universe: view.universe.iter().map(|id| cards::parse_card(id)).collect::<Result<Vec<_>, _>>()?,
        vars: vars_from(&view.vars)?,
    })
}

fn player_in(payload: &Value) -> Result<usize, String> {
    uint(payload, "player")
}

fn rules_in(payload: &Value) -> Result<Rules, String> {
    rules_from(field(payload, "info")?)
}

fn state_in(payload: &Value, key: &str, rules: &Rules) -> Result<State, String> {
    state_from(field(payload, key)?, rules.player_count)
}

fn search(payload: &Value) -> Result<Value, String> {
    let rules = rules_in(payload)?;
    let view = PlayerView::parse(field(payload, "view")?)?;
    let player = player_in(payload)?;
    let settings = SearchOptions::from_json(field(payload, "options")?);
    let mut random = Sfc32::from_json(field(payload, "rng")?)?;
    let prepared = prepare(&view)?;
    let action = choose_action(&rules, &prepared, player, &settings, &mut random)?;
    Ok(json!({ "action": action_json(&action), "rng": random.state() }))
}

pub fn dispatch(method: &str, payload: Value) -> Result<Value, String> {
    match method {
        "setup" => Ok(state_json(&rules_in(&payload)?.setup(&mut HostRandom))),
        "pending" => {
            let rules = rules_in(&payload)?;
            let state = state_in(&payload, "state", &rules)?;
            Ok(Value::from(rules.pending(&state).into_iter().map(|(player, kind)| json!({ "player": player, "kind": kind })).collect::<Vec<_>>()))
        }
        "legalActions" => {
            let rules = rules_in(&payload)?;
            let state = state_in(&payload, "state", &rules)?;
            Ok(Value::from(rules.legal_actions(&state, player_in(&payload)?).iter().map(action_json).collect::<Vec<_>>()))
        }
        "apply" => {
            let rules = rules_in(&payload)?;
            let mut state = state_in(&payload, "state", &rules)?;
            let action = action_from(field(&payload, "action")?)?;
            let mut events = Events::recording();
            rules.apply(&mut state, player_in(&payload)?, &action, &mut HostRandom, &mut events)?;
            Ok(json!({ "state": state_json(&state), "events": events.into_list() }))
        }
        "result" => {
            let rules = rules_in(&payload)?;
            let state = state_in(&payload, "state", &rules)?;
            Ok(rules.result(&state).map_or(Value::Null, |(placements, scores)| json!({ "placements": placements, "scores": scores })))
        }
        "search" => search(&payload),
        _ => Err(format!("Unknown method: {method}")),
    }
}

cards_sdk::export_game!(dispatch);
