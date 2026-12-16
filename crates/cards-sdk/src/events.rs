// ルールが出すイベントの出し先。CPU の試し打ちでは出さない（JSON を作る手間も省く）
use serde_json::Value;

pub struct Events(Option<Vec<Value>>);

impl Events {
    pub fn recording() -> Self {
        Events(Some(Vec::new()))
    }

    pub fn quiet() -> Self {
        Events(None)
    }

    // イベントの中身は、記録するときだけ作る
    pub fn emit(&mut self, event: impl FnOnce() -> Value) {
        if let Some(list) = &mut self.0 {
            list.push(event());
        }
    }

    pub fn into_list(self) -> Vec<Value> {
        self.0.unwrap_or_default()
    }
}
