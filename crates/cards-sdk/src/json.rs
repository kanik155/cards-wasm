// ホスト（JS）から届く JSON を読む補助。足りない項目や型の違いは、項目名の入ったエラーにする
use serde_json::Value;

pub fn field<'a>(value: &'a Value, key: &str) -> Result<&'a Value, String> {
    value.get(key).ok_or_else(|| format!("{key} is missing"))
}

pub fn uint(value: &Value, key: &str) -> Result<usize, String> {
    field(value, key)?.as_u64().map(|v| v as usize).ok_or_else(|| format!("{key} must be a non-negative integer"))
}

pub fn int(value: &Value, key: &str) -> Result<i64, String> {
    field(value, key)?.as_i64().ok_or_else(|| format!("{key} must be an integer"))
}

pub fn boolean(value: &Value, key: &str) -> bool {
    value.get(key).and_then(Value::as_bool).unwrap_or(false)
}

// 配列の各要素を読む
pub fn array_of<T>(value: &Value, key: &str, item: impl Fn(&Value) -> Result<T, String>) -> Result<Vec<T>, String> {
    field(value, key)?.as_array().ok_or_else(|| format!("{key} must be an array"))?.iter().map(item).collect()
}

pub fn uints(value: &Value, key: &str) -> Result<Vec<usize>, String> {
    array_of(value, key, |v| v.as_u64().map(|v| v as usize).ok_or_else(|| format!("{key} must contain integers")))
}

// 名前（JSON の文字列）から、その名前を持つ値を探す
pub fn by_name<T: Copy>(all: &[T], name: impl Fn(T) -> &'static str, value: Option<&str>, what: &str) -> Result<T, String> {
    all.iter().copied().find(|&item| Some(name(item)) == value).ok_or_else(|| format!("Unknown {what}"))
}

// 席ごとの順位の列（[[0, 2, 1], ...]）を読む
pub fn placements_from(value: &Value, key: &str) -> Result<Vec<Vec<usize>>, String> {
    array_of(value, key, |round| {
        round
            .as_array()
            .ok_or_else(|| format!("{key} must contain arrays"))?
            .iter()
            .map(|v| v.as_u64().map(|v| v as usize).ok_or_else(|| "placement must be an integer".to_string()))
            .collect()
    })
}
