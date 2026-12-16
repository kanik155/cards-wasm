// ゲームのルールを Rust で書き、WASM にして動かすための共通の部品
// ルールはここにある乱数だけを使い、外の世界には触れない。JS のエンジンとは「メソッド名と JSON」でやり取りする
pub mod abi;
pub mod cards;
pub mod events;
pub mod ismcts;
pub mod json;
pub mod math;
pub mod random;
pub mod view;
