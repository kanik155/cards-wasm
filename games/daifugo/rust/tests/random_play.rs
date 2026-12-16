// ランダムに打つ CPU どうしで大量に対戦し、判定の不具合を探す（Rust の中で直接回すので速い）
// 使い方: cargo test -p daifugo-rules --release（局数は RANDOM_PLAY_GAMES で変えられる）
use cards_sdk::random::{Random, Sfc32};
use daifugo_rules::cards::{create_deck, Card};
use daifugo_rules::rules::{Events, Options, Phase, Rules, State};

const MAX_STEPS: usize = 5000;

fn all_cards(state: &State) -> Vec<Card> {
    let mut cards: Vec<Card> = state.hands.iter().flatten().chain(&state.field).chain(&state.discard).chain(&state.deck).copied().collect();
    cards.sort_unstable();
    cards
}

fn random_options(random: &mut Sfc32) -> Options {
    let mut flag = || random.int(2) == 1;
    Options {
        rounds: 0,
        jokers: 0,
        exchange: flag(),
        sequences: flag(),
        revolution: flag(),
        sequence_revolution: flag(),
        eight_cut: flag(),
        lock: flag(),
        eleven_back: flag(),
        spade3_return: flag(),
        miyakoochi: flag(),
        forbidden_finish: flag(),
        seven_pass: flag(),
        ten_discard: flag(),
    }
}

#[test]
fn ランダムな対戦はカードの総数を保ったまま必ず終わり_全員に順位が付く() {
    let games: u32 = std::env::var("RANDOM_PLAY_GAMES").ok().and_then(|v| v.parse().ok()).unwrap_or(2000);
    let mut total_steps = 0;
    for game in 0..games {
        let mut random = Sfc32::from_seed(&format!("random-play-{game}"));
        let player_count = 3 + random.int(4);
        let mut options = random_options(&mut random);
        options.rounds = 1 + random.int(3) as i64;
        options.jokers = random.int(3);
        let rules = Rules { options, player_count };
        let mut state = rules.setup(&mut random);
        let mut expected = create_deck(rules.options.jokers);
        expected.sort_unstable();
        assert_eq!(all_cards(&state), expected);

        let mut steps = 0;
        loop {
            let pending = rules.pending(&state);
            if pending.is_empty() {
                break;
            }
            steps += 1;
            assert!(steps <= MAX_STEPS, "game {game} did not end within {MAX_STEPS} steps");
            let (player, _) = pending[random.int(pending.len())];
            let legal = rules.legal_actions(&state, player);
            assert!(!legal.is_empty(), "game {game}: player {player} has no legal action");
            let action = legal[random.int(legal.len())];
            rules.apply(&mut state, player, &action, &mut random, &mut Events::quiet()).unwrap_or_else(|e| panic!("game {game}: {e}"));
            assert_eq!(all_cards(&state), expected, "game {game}: cards changed after {action:?}");
        }
        assert_eq!(state.vars.phase, Phase::Over);
        let (placements, _) = rules.result(&state).expect("result");
        let mut seats = placements.clone();
        seats.sort_unstable();
        assert_eq!(seats, (0..player_count).collect::<Vec<_>>(), "game {game}: everyone must be placed");
        total_steps += steps;
    }
    assert!(total_steps > games as usize * 50);
}
