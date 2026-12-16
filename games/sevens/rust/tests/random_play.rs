// ランダムに打つ CPU どうしで大量に対戦し、判定の不具合を探す（Rust の中で直接回すので速い）
// 使い方: cargo test -p sevens-rules --release（局数は RANDOM_PLAY_GAMES で変えられる）
use cards_sdk::cards::{create_deck, Card};
use cards_sdk::random::{Random, Sfc32};
use sevens_rules::rules::{Action, Events, Options, Phase, Rules, State};

// パスの上限があるので、1ラウンドは「札の枚数 ＋ 人数 ×（上限 ＋ 1）」手で必ず終わる
const MAX_STEPS: usize = 5000;

fn all_cards(state: &State) -> Vec<Card> {
    let mut cards: Vec<Card> = state.hands.iter().flatten().chain(&state.board).chain(&state.deck).copied().collect();
    cards.sort_unstable();
    cards
}

#[test]
fn ランダムな対戦はカードの総数を保ったまま必ず終わり_全員に順位が付く() {
    let games: u32 = std::env::var("RANDOM_PLAY_GAMES").ok().and_then(|v| v.parse().ok()).unwrap_or(2000);
    let mut total_steps = 0;
    for game in 0..games {
        let mut random = Sfc32::from_seed(&format!("random-play-{game}"));
        let player_count = 2 + random.int(5);
        let options = Options { rounds: 1 + random.int(3) as i64, passes: random.int(6), tunnel: random.int(2) == 1 };
        let rules = Rules { options, player_count };
        let mut state = rules.setup(&mut random);
        let expected = create_deck(0);
        assert_eq!(all_cards(&state), expected);
        assert_eq!(state.board.len(), 4, "7 は4枚とも場に並ぶ");

        let mut steps = 0;
        loop {
            let pending = rules.pending(&state);
            if pending.is_empty() {
                break;
            }
            steps += 1;
            assert!(steps <= MAX_STEPS, "game {game} did not end within {MAX_STEPS} steps");
            let (player, _) = pending[0];
            let legal = rules.legal_actions(&state, player);
            assert!(legal.contains(&Action::Pass), "パスはいつでもできる");
            let placed = state.placed();
            for action in &legal {
                if let Action::Play(card) = *action {
                    assert!(state.hands[player].contains(&card));
                    assert!(rules.can_place(placed, card));
                }
            }
            let action = legal[random.int(legal.len())];
            rules.apply(&mut state, player, &action, &mut random, &mut Events::quiet()).unwrap();
            assert_eq!(all_cards(&state), expected, "game {game}: 札の総数が変わった");
        }
        total_steps += steps;
        assert_eq!(state.vars.phase, Phase::Over);
        assert_eq!(state.vars.history.len() as i64, rules.options.rounds);
        for placements in &state.vars.history {
            let mut sorted = placements.clone();
            sorted.sort_unstable();
            assert_eq!(sorted, (0..player_count).collect::<Vec<_>>(), "全員に順位が1つずつ付く");
        }
        let (placements, scores) = rules.result(&state).unwrap();
        assert_eq!(placements.len(), player_count);
        let total: i64 = scores.iter().sum();
        let per_round = (player_count * (player_count - 1) / 2) as i64;
        assert_eq!(total, per_round * rules.options.rounds, "点の合計はラウンドごとに一定");
    }
    assert!(total_steps > 0);
}
