// プレイヤーごとの見え方（JS の PlayerView）を読み、見えない札を推測して配り直す
use crate::random::Random;
use serde_json::Value;

pub struct ViewZone {
    pub key: String,
    // 見えるときは札、見えないときは None
    pub cards: Option<Vec<String>>,
    pub count: usize,
}

pub struct PlayerView {
    pub player_count: usize,
    // カード置き場は JS の見え方と同じ並び順で持つ（推測した札の配り方が、置き場の並び順で決まるため）
    pub zones: Vec<ViewZone>,
    pub vars: Value,
    pub universe: Vec<String>,
}

fn strings(value: &Value, what: &str) -> Result<Vec<String>, String> {
    value
        .as_array()
        .ok_or_else(|| format!("{what} must be an array"))?
        .iter()
        .map(|item| item.as_str().map(str::to_owned).ok_or_else(|| format!("{what} must contain strings")))
        .collect()
}

impl PlayerView {
    pub fn parse(value: &Value) -> Result<Self, String> {
        let zones_value = value.get("zones").and_then(Value::as_object).ok_or("view.zones is missing")?;
        let mut zones = Vec::with_capacity(zones_value.len());
        for (key, zone) in zones_value {
            let visible = zone.get("visible").and_then(Value::as_bool).unwrap_or(false);
            if visible {
                let cards = strings(zone.get("cards").unwrap_or(&Value::Null), "zone.cards")?;
                zones.push(ViewZone { key: key.clone(), count: cards.len(), cards: Some(cards) });
            } else {
                let count = zone.get("count").and_then(Value::as_u64).ok_or("zone.count is missing")? as usize;
                zones.push(ViewZone { key: key.clone(), cards: None, count });
            }
        }
        Ok(Self {
            player_count: value.get("playerCount").and_then(Value::as_u64).ok_or("view.playerCount is missing")? as usize,
            zones,
            vars: value.get("vars").cloned().unwrap_or(Value::Null),
            universe: strings(value.get("universe").unwrap_or(&Value::Null), "view.universe")?,
        })
    }
}

// 見え方を番号の札で持ち直したもの。札の番号は 64 未満
pub struct ZoneTemplate {
    pub visible: Option<Vec<u8>>,
    pub count: usize,
}

// 見えていない札を集めて混ぜ、見えない置き場に、並び順どおり枚数を保って配る
pub fn determinize_cards<R: Random>(zones: &[ZoneTemplate], universe: &[u8], random: &mut R) -> Result<Vec<Vec<u8>>, String> {
    let mut seen: u64 = 0;
    for zone in zones {
        if let Some(cards) = &zone.visible {
            for &card in cards {
                seen |= 1 << card;
            }
        }
    }
    let mut unseen: Vec<u8> = universe.iter().copied().filter(|&card| seen & (1 << card) == 0).collect();
    random.shuffle(&mut unseen);
    let mut next = 0;
    let mut result = Vec::with_capacity(zones.len());
    for zone in zones {
        match &zone.visible {
            Some(cards) => result.push(cards.clone()),
            None => {
                let end = next + zone.count;
                if end > unseen.len() {
                    return Err(format!("View is inconsistent: {} unseen cards for more hidden slots", unseen.len()));
                }
                result.push(unseen[next..end].to_vec());
                next = end;
            }
        }
    }
    if next != unseen.len() {
        return Err(format!("View is inconsistent: {} unseen cards for {} hidden slots", unseen.len(), next));
    }
    Ok(result)
}
