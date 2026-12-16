// WASM とホスト（JS）の受け渡し。どの言語で書いたルールでも同じ約束で呼べるよう、最小限にしてある
//   cards_alloc(len) / cards_free(ptr, len)：ホストが文字列を書き込む領域の確保と解放
//   cards_call(method, payload) -> (ptr << 32) | len：メソッド名と JSON を受け取り、{"ok": 値} か {"error": 文言} の JSON を返す
//   env.cards_random() -> f64：ホストの乱数（setup と apply のときだけ使える）。ルールはこれ以外で外に触れられない
use crate::random::Random;
use serde_json::{json, Value};

#[cfg(target_arch = "wasm32")]
extern "C" {
    fn cards_random() -> f64;
}

// ホストの乱数。JS の ctx.random と同じ列を使うので、配り方が JS と同じになる
pub struct HostRandom;

impl Random for HostRandom {
    #[cfg(target_arch = "wasm32")]
    fn next(&mut self) -> f64 {
        unsafe { cards_random() }
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn next(&mut self) -> f64 {
        panic!("HostRandom is only available in WASM")
    }
}

pub fn alloc(len: usize) -> *mut u8 {
    let mut buffer = Vec::<u8>::with_capacity(len.max(1));
    let pointer = buffer.as_mut_ptr();
    std::mem::forget(buffer);
    pointer
}

/// # Safety
/// alloc か call が返した領域を、同じ長さで1回だけ解放すること
pub unsafe fn free(pointer: *mut u8, len: usize) {
    drop(Vec::from_raw_parts(pointer, 0, len.max(1)));
}

/// # Safety
/// ホストが cards_alloc で確保し、UTF-8 の文字列を書き込んだ領域を渡すこと
pub unsafe fn call(dispatch: fn(&str, Value) -> Result<Value, String>, method: (*const u8, usize), payload: (*const u8, usize)) -> u64 {
    let method = std::str::from_utf8(std::slice::from_raw_parts(method.0, method.1)).unwrap_or("");
    let payload = std::str::from_utf8(std::slice::from_raw_parts(payload.0, payload.1)).unwrap_or("null");
    let reply = match serde_json::from_str::<Value>(payload) {
        Ok(value) => match dispatch(method, value) {
            Ok(value) => json!({ "ok": value }),
            Err(message) => json!({ "error": message }),
        },
        Err(error) => json!({ "error": format!("Invalid JSON: {error}") }),
    };
    let bytes = serde_json::to_vec(&reply).unwrap_or_else(|_| b"{\"error\":\"serialize\"}".to_vec());
    // 長さと容量をそろえてから渡す（cards_free で同じ長さを指定して解放できるように）
    let bytes = bytes.into_boxed_slice();
    let len = bytes.len();
    let pointer = Box::into_raw(bytes) as *mut u8;
    ((pointer as u64) << 32) | len as u64
}

// ルールのクレートで1回だけ呼び、受け渡しの関数を WASM から見えるようにする
#[macro_export]
macro_rules! export_game {
    ($dispatch:path) => {
        #[no_mangle]
        pub extern "C" fn cards_alloc(len: usize) -> *mut u8 {
            $crate::abi::alloc(len)
        }

        /// # Safety
        /// cards_alloc か cards_call が返した領域を渡すこと
        #[no_mangle]
        pub unsafe extern "C" fn cards_free(pointer: *mut u8, len: usize) {
            $crate::abi::free(pointer, len)
        }

        /// # Safety
        /// cards_alloc で確保し、文字列を書き込んだ領域を渡すこと
        #[no_mangle]
        pub unsafe extern "C" fn cards_call(method: *const u8, method_len: usize, payload: *const u8, payload_len: usize) -> u64 {
            $crate::abi::call($dispatch, (method, method_len), (payload, payload_len))
        }
    };
}
