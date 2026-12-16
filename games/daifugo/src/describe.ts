// 画面に出す文言。文言そのものは manifest.json の messages にあり、ここではキーと埋め込む値を決める
import { rankLabel, suitSymbol, type CardId, type Rank, type Suit } from "@cards/cards";
import type { GameEvent, GameRules, PlayerView, Text, TextParam } from "@cards/engine";
import { handKey, isActive, type Combo, type DaifugoAction, type DaifugoVars } from "./types.ts";

const RANK_BY_STRENGTH: Rank[] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 1, 2];

function strengthLabel(strength: number): string {
  const rank = RANK_BY_STRENGTH[strength];
  return rank === undefined ? "JOKER" : rankLabel(rank);
}

function suitsLabel(suits: readonly Suit[]): string {
  return suits.map(suitSymbol).join("");
}

function describeCombo(cards: CardId[], combo: Combo): Text {
  const params: Record<string, TextParam> = { cards: { cards } };
  switch (combo.kind) {
    case "single":
      return { key: "combo.single", params };
    case "group":
      return { key: "combo.group", params: { ...params, count: combo.count } };
    case "sequence":
      return {
        key: "combo.sequence",
        params: { ...params, from: strengthLabel(combo.low), to: strengthLabel(combo.low + combo.length - 1) },
      };
  }
}

function nextActiveSeat(vars: DaifugoVars, from: number, playerCount: number): number {
  for (let i = 1; i <= playerCount; i++) {
    const seat = (from + i) % playerCount;
    if (isActive(vars, seat)) return seat;
  }
  return from;
}

function handCount(view: PlayerView<DaifugoVars>, seat: number): number {
  const zone = view.zones[handKey(seat)];
  if (!zone) return 0;
  return zone.visible ? zone.cards.length : zone.count;
}

type DescribeHooks = Pick<
  GameRules<DaifugoVars, DaifugoAction>,
  "describeAction" | "describeDecision" | "describeEvent" | "describeTable" | "describeSummary"
>;

export const describeHooks: Required<DescribeHooks> = {
  describeAction(action) {
    if (action.type === "play") return describeCombo(action.cards, action.combo);
    return { key: `action.${action.type}` };
  },

  describeDecision(decision, view, info) {
    const vars = view.vars;
    const seat = decision.player;
    switch (decision.kind) {
      case "exchange": {
        const task = vars.exchanges.find((t) => t.from === seat);
        return { key: "decision.exchange", params: { seat: { seat: task?.to ?? seat }, count: task?.count ?? 0 } };
      }
      case "sevenPass":
      case "tenDiscard": {
        const task = vars.tasks[0];
        const count = Math.min(task?.count ?? 0, handCount(view, seat));
        const to = nextActiveSeat(vars, seat, info.playerCount);
        return { key: `decision.${decision.kind}`, params: { seat: { seat: to }, count } };
      }
      default:
        return { key: "decision.play" };
    }
  },

  describeEvent(event: GameEvent) {
    const seat = typeof event["player"] === "number" ? { seat: event["player"] } : null;
    const to = typeof event["to"] === "number" ? { seat: event["to"] } : null;
    const cards = Array.isArray(event["cards"]) ? { cards: event["cards"] as CardId[] } : null;
    const count = typeof event["count"] === "number" ? event["count"] : 0;
    switch (event.type) {
      case "play":
        return seat && cards ? { key: "log.play", params: { seat, cards } } : null;
      case "pass":
      case "foul":
      case "miyakoochi":
        return seat ? { key: `log.${event.type}`, params: { seat } } : null;
      case "finish":
        return seat ? { key: "log.finish", params: { seat, place: Number(event["place"]) } } : null;
      case "lock":
        return { key: "log.lock", params: { suits: suitsLabel((event["suits"] as Suit[] | undefined) ?? []) } };
      case "sevenPass":
      case "tribute":
      case "exchange":
        return seat && to ? { key: `log.${event.type}`, params: { seat, to, count } } : null;
      case "tenDiscard":
        return seat && cards ? { key: "log.tenDiscard", params: { seat, cards } } : null;
      case "elevenBack":
        return event["active"] === true ? { key: "log.elevenBack" } : null;
      case "roundStart":
      case "roundEnd":
        return { key: `log.${event.type}`, params: { round: Number(event["round"]) } };
      case "revolution":
      case "counterRevolution":
      case "eightCut":
      case "spade3":
      case "fieldCleared":
        return { key: `log.${event.type}` };
      default:
        return null;
    }
  },

  describeTable(view, info) {
    const vars = view.vars;
    const banners: Text[] = [{ key: "status.round", params: { round: vars.round, rounds: Number(info.options["rounds"]) } }];
    if (vars.revolution) banners.push({ key: "status.revolution" });
    if (vars.elevenBack) banners.push({ key: "status.elevenBack" });
    if (vars.lock) banners.push({ key: "status.lock", params: { suits: suitsLabel(vars.lock) } });

    const seats = Array.from({ length: info.playerCount }, (_, seat) => {
      const badges: Text[] = [];
      const title = vars.titles[seat];
      if (title) badges.push({ key: `title.${title}` });
      const place = vars.finished.indexOf(seat);
      if (place >= 0) badges.push({ key: "status.place", params: { place: place + 1 } });
      if (vars.losers.includes(seat)) badges.push({ key: "status.out" });
      badges.push({ key: "status.score", params: { score: vars.scores[seat] ?? 0 } });
      return badges;
    });
    return { banners, seats };
  },

  // roundEnd のイベントから、そのラウンドの点（placements と同じ順の points）と累計の点を並べる
  describeSummary(event) {
    const placements = (event["placements"] as number[] | undefined) ?? [];
    const points = (event["points"] as number[] | undefined) ?? [];
    const scores = (event["scores"] as number[] | undefined) ?? [];
    return {
      title: { key: "summary.round", params: { round: Number(event["round"]) } },
      rows: placements.map((seat, place) => ({
        seat,
        cells: [
          { key: "summary.points", params: { points: points[place] ?? 0 } },
          { key: "summary.total", params: { score: scores[seat] ?? 0 } },
        ],
      })),
    };
  },
};
