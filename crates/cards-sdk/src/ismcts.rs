// ISMCTS（Information Set Monte Carlo Tree Search）。見えない情報のあるゲーム向けの木探索
// 1回ごとに見えない札の配られ方を推測し、その局面で木をたどって最後まで（またはラウンドの終わりまで）試し打ちする
// 同じ見え方と同じ乱数の状態から始めれば、同じ手を選ぶ。試し打ちはすべて WASM の中で回す
use crate::math;
use crate::random::{Random, Sfc32};
use serde_json::Value;
use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hash, Hasher};

// 木の子を手で引くための軽いハッシュ（FxHash）。安全なハッシュ（SipHash）は試し打ちには重すぎる
#[derive(Default)]
struct FxHasher(u64);

impl FxHasher {
    fn add(&mut self, value: u64) {
        self.0 = (self.0.rotate_left(5) ^ value).wrapping_mul(0x51_7c_c1_b7_27_22_0a_95);
    }
}

impl Hasher for FxHasher {
    fn write(&mut self, bytes: &[u8]) {
        for &byte in bytes {
            self.add(byte as u64);
        }
    }

    fn write_u8(&mut self, value: u8) {
        self.add(value as u64);
    }

    fn write_usize(&mut self, value: usize) {
        self.add(value as u64);
    }

    fn finish(&self) -> u64 {
        self.0
    }
}

type FxMap<K, V> = HashMap<K, V, BuildHasherDefault<FxHasher>>;

pub trait Game {
    type State: Clone;
    type Action: Clone + Eq + Hash;
    // 見え方を、推測のたびに使える形にしたもの
    type Prepared;

    fn player_count(&self) -> usize;
    // 今決める人を out に入れる。同時に決める場面では複数（試し打ちで毎手呼ぶので、入れ物は使い回す）
    fn pending_players(&self, state: &Self::State, out: &mut Vec<usize>);
    fn legal_actions(&self, state: &Self::State, player: usize) -> Vec<Self::Action>;
    // 試し打ちの1手を乱数で選ぶ。既定は合法手から一様に選ぶ（legal_actions(..)[random.int(数)]）
    // 試し打ちで毎手呼ぶので、合法手を使い回しの入れ物に作れるゲームは上書きすると速くなる
    // 明らかに損な手を試し打ちで選ばないようにする（作戦を足す）のにも使える
    fn random_legal_action(&self, state: &Self::State, player: usize, random: &mut Sfc32, _scratch: &mut Vec<Self::Action>) -> Option<Self::Action> {
        let actions = self.legal_actions(state, player);
        let pick = random.int(actions.len());
        actions.get(pick).cloned()
    }
    // 試し打ちで1手進める。イベントは出さない
    fn apply_quiet(&self, state: &mut Self::State, player: usize, action: &Self::Action, random: &mut Sfc32) -> Result<(), String>;
    // 対戦が終わっていれば、1位から順に並べた席
    fn result(&self, state: &Self::State) -> Option<Vec<usize>>;
    // 試し打ちを途中で止めて評価してよい局面なら、席ごとの評価値（0〜1）
    fn rollout_cutoff(&self, _root: &Self::State, _current: &Self::State) -> Option<Vec<f64>> {
        None
    }
    fn determinize(&self, prepared: &Self::Prepared, random: &mut Sfc32) -> Result<Self::State, String>;
}

pub struct SearchOptions {
    pub iterations: usize,
    pub exploration: f64,
    pub max_rollout_steps: usize,
}

impl SearchOptions {
    // JS の SearchSettings（JSON）から読む。ない値は JS と同じ既定値にする
    pub fn from_json(value: &Value) -> Self {
        Self {
            iterations: value.get("iterations").and_then(Value::as_u64).unwrap_or(0) as usize,
            exploration: value.get("exploration").and_then(Value::as_f64).unwrap_or(0.7),
            max_rollout_steps: value.get("maxRolloutSteps").and_then(Value::as_u64).unwrap_or(2000) as usize,
        }
    }
}

struct Node<A> {
    action: Option<A>,
    // この手を選んだ席。根は -1
    player: i64,
    parent: Option<usize>,
    children: Vec<usize>,
    index: FxMap<A, usize>,
    visits: u32,
    reward: f64,
    // この手が選べる局面を通った回数。UCB の分母にする
    available: u32,
}

impl<A> Node<A> {
    fn new(action: Option<A>, player: i64, parent: Option<usize>) -> Self {
        Self { action, player, parent, children: Vec::new(), index: FxMap::default(), visits: 0, reward: 0.0, available: 1 }
    }
}

fn values_from_placements(placements: &[usize], player_count: usize) -> Vec<f64> {
    let mut values = vec![0.5; player_count];
    for (place, &player) in placements.iter().enumerate() {
        if player < player_count {
            values[player] = if player_count <= 1 { 1.0 } else { 1.0 - place as f64 / (player_count - 1) as f64 };
        }
    }
    values
}

fn terminal_values<G: Game>(game: &G, root: &G::State, state: &G::State) -> Option<Vec<f64>> {
    if let Some(values) = game.rollout_cutoff(root, state) {
        return Some(values);
    }
    game.result(state).map(|placements| values_from_placements(&placements, game.player_count()))
}

// 試し打ちで使い回す入れ物
struct Scratch<A> {
    decisions: Vec<usize>,
    actions: Vec<A>,
}

fn rollout<G: Game>(
    game: &G,
    root: &G::State,
    state: &mut G::State,
    random: &mut Sfc32,
    max_steps: usize,
    scratch: &mut Scratch<G::Action>,
) -> Result<Vec<f64>, String> {
    for _ in 0..max_steps {
        if let Some(values) = terminal_values(game, root, state) {
            return Ok(values);
        }
        game.pending_players(state, &mut scratch.decisions);
        let player = scratch.decisions[random.int(scratch.decisions.len())];
        let action = game.random_legal_action(state, player, random, &mut scratch.actions).ok_or("No legal action in a rollout")?;
        game.apply_quiet(state, player, &action, random)?;
    }
    Ok(vec![0.5; game.player_count()])
}

// 1回の探索の木と、探索のあいだ変わらない値
struct Search<'a, G: Game> {
    game: &'a G,
    player: usize,
    options: &'a SearchOptions,
    // 試し打ちを止める判定に使う基準の局面。公開されている値は推測によらず同じ
    reference: G::State,
    // 0 が根
    nodes: Vec<Node<G::Action>>,
    scratch: Scratch<G::Action>,
}

impl<G: Game> Search<'_, G> {
    // 木をたどる。まだ試していない手があれば、それを1つ足して止まる。止まった節を返す
    fn descend(&mut self, state: &mut G::State, random: &mut Sfc32) -> Result<usize, String> {
        let game = self.game;
        let mut node = 0;
        loop {
            if terminal_values(game, &self.reference, state).is_some() {
                return Ok(node);
            }
            let actor = if node == 0 {
                self.player
            } else {
                game.pending_players(state, &mut self.scratch.decisions);
                match self.scratch.decisions.first() {
                    Some(&actor) => actor,
                    None => return Ok(node),
                }
            };
            let mut untried: Vec<G::Action> = Vec::new();
            let mut available: Vec<usize> = Vec::new();
            for action in game.legal_actions(state, actor) {
                match self.nodes[node].index.get(&action) {
                    Some(&child) => {
                        self.nodes[child].available += 1;
                        available.push(child);
                    }
                    None => untried.push(action),
                }
            }
            if !untried.is_empty() {
                let pick = random.int(untried.len());
                let action = untried.swap_remove(pick);
                let child = self.add_child(node, action.clone(), actor);
                game.apply_quiet(state, actor, &action, random)?;
                return Ok(child);
            }
            let Some(best) = self.select_child(&available) else { return Ok(node) };
            let Some(action) = self.nodes[best].action.clone() else { return Ok(node) };
            game.apply_quiet(state, actor, &action, random)?;
            node = best;
        }
    }

    fn add_child(&mut self, parent: usize, action: G::Action, actor: usize) -> usize {
        let child = self.nodes.len();
        self.nodes.push(Node::new(Some(action.clone()), actor as i64, Some(parent)));
        self.nodes[parent].children.push(child);
        self.nodes[parent].index.insert(action, child);
        child
    }

    // 試した手の中から UCB でいちばんよい手を選ぶ
    fn select_child(&self, available: &[usize]) -> Option<usize> {
        let mut best: Option<usize> = None;
        let mut best_score = f64::NEG_INFINITY;
        for &child in available {
            let c = &self.nodes[child];
            let visits = c.visits as f64;
            let score = c.reward / visits + self.options.exploration * (math::log(c.available as f64) / visits).sqrt();
            if score > best_score {
                best_score = score;
                best = Some(child);
            }
        }
        best
    }

    // 試し打ちの結果を、止まった節から根までに足す
    fn backpropagate(&mut self, node: usize, values: &[f64]) {
        let mut current = Some(node);
        while let Some(index) = current {
            let n = &mut self.nodes[index];
            n.visits += 1;
            if n.player >= 0 {
                n.reward += values.get(n.player as usize).copied().unwrap_or(0.0);
            }
            current = n.parent;
        }
    }

    // いちばん多く試した手。同じ回数なら先に試した手
    fn most_visited(&self) -> Option<G::Action> {
        let mut chosen: Option<usize> = None;
        for &child in &self.nodes[0].children {
            if chosen.is_none_or(|c| self.nodes[child].visits > self.nodes[c].visits) {
                chosen = Some(child);
            }
        }
        chosen.and_then(|index| self.nodes[index].action.clone())
    }
}

pub fn choose_action<G: Game>(game: &G, prepared: &G::Prepared, player: usize, options: &SearchOptions, random: &mut Sfc32) -> Result<G::Action, String> {
    let first = game.determinize(prepared, random)?;
    let root_actions = game.legal_actions(&first, player);
    if root_actions.is_empty() {
        return Err(format!("Player {player} has no legal action"));
    }
    if root_actions.len() == 1 || options.iterations == 0 {
        let pick = random.int(root_actions.len());
        return Ok(root_actions[pick].clone());
    }

    let mut search = Search {
        game,
        player,
        options,
        reference: game.determinize(prepared, random)?,
        nodes: vec![Node::new(None, -1, None)],
        scratch: Scratch { decisions: Vec::new(), actions: Vec::new() },
    };
    for _ in 0..options.iterations {
        let mut state = game.determinize(prepared, random)?;
        let node = search.descend(&mut state, random)?;
        let values = rollout(game, &search.reference, &mut state, random, options.max_rollout_steps, &mut search.scratch)?;
        search.backpropagate(node, &values);
    }
    Ok(search.most_visited().unwrap_or_else(|| root_actions[0].clone()))
}
