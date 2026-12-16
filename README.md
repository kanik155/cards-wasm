# Cards

ブラウザで CPU と大富豪・七並べを遊べます。対局を途中で保存し、あとから一手ずつ振り返れます。

| 大富豪 | 七並べ |
| :---: | :---: |
| ![大富豪の対局画面](docs/daifugo.png) | ![七並べの対局画面](docs/sevens.png) |

## 起動

Node.js 22.23 と pnpm 10.25 で動作を確認しました。ビルド済みの WebAssembly を同梱しているので、遊ぶだけなら Rust のインストールは不要です。

```sh
pnpm install --frozen-lockfile
pnpm --filter @cards/web dev --host 127.0.0.1
```

[ローカルのゲーム画面](http://127.0.0.1:5181/) を開き、城で大富豪、牧場で七並べを選びます。

## 実装

- **相手の札が見えない状態で次の手を決める。** CPU が知っている情報から、残りの札の配り方を推測します。候補の手を何通りも試す [情報集合モンテカルロ木探索](crates/cards-sdk/src/ismcts.rs) を Rust で実装し、WebAssembly を [Web Worker](apps/web/src/game/cpu.worker.ts) で動かしています。
- **対局を再現する。** [対戦エンジン](packages/engine/src/match.ts) が乱数のシードとルールの設定、プレイヤーの操作を記録します。途中再開とリプレイのどちらも同じ記録を使います。
- **ルールを組み合わせて検証する。** [大富豪のテスト](games/daifugo/test/properties.test.ts) では、設定や出す札をランダムに変えて対局を最後まで進め、リプレイしても同じ状態になることを確かめます。

画面は React と Three.js で描画しています。[素材の出典](apps/web/CREDITS.md) と [Rust 依存ライブラリの表記](THIRD-PARTY-NOTICES.md) も掲載しています。

## テストとビルド

```sh
pnpm test
pnpm typecheck
pnpm --filter @cards/web build
pnpm --filter @cards/web exec playwright install chromium
pnpm --filter @cards/web e2e
```

Rust 側を変更した場合は、次の手順で WebAssembly を更新します。配布用のバイナリにホームディレクトリのパスを残さないため、ビルド時にパスを置き換えます。

```sh
rustup target add wasm32-unknown-unknown
RUSTFLAGS="--remap-path-prefix=$HOME=/build --remap-path-prefix=$(pwd -P)=/project" pnpm wasm
cargo test --workspace --locked --release
pnpm test
```
