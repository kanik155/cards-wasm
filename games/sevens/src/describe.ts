// 画面に出す文言。文言そのものは manifest.json の messages にあり、ここではキーと埋め込む値を決める
import type { CardId } from "@cards/cards";
import type { GameEvent, GameRules, Text } from "@cards/engine";
import type { SevensAction, SevensVars } from "./types.ts";

type DescribeHooks = Pick<
  GameRules<SevensVars, SevensAction>,
  "describeAction" | "describeDecision" | "describeEvent" | "describeTable" | "describeSummary"
>;

export const describeHooks: Required<DescribeHooks> = {
  describeAction(action) {
    if (action.type === "play") return { key: "play.card", params: { cards: { cards: action.cards } } };
    return { key: `action.${action.type}` };
  },

  describeDecision(decision, view, info) {
    const left = Number(info.options["passes"]) - (view.vars.passes[decision.player] ?? 0);
    return left > 0 ? { key: "decision.play", params: { left } } : { key: "decision.lastPass" };
  },

  describeEvent(event: GameEvent) {
    const seat = typeof event["player"] === "number" ? { seat: event["player"] } : null;
    switch (event.type) {
      case "play":
        return seat && Array.isArray(event["cards"]) ? { key: "log.play", params: { seat, cards: { cards: event["cards"] as CardId[] } } } : null;
      case "pass":
        return seat ? { key: "log.pass", params: { seat, count: Number(event["count"]) } } : null;
      case "out":
        return seat ? { key: "log.out", params: { seat } } : null;
      case "finish":
        return seat ? { key: "log.finish", params: { seat, place: Number(event["place"]) } } : null;
      case "roundStart":
      case "roundEnd":
        return { key: `log.${event.type}`, params: { round: Number(event["round"]) } };
      default:
        return null;
    }
  },

  describeTable(view, info) {
    const vars = view.vars;
    const maxPasses = Number(info.options["passes"]);
    const banners: Text[] = [{ key: "status.round", params: { round: vars.round, rounds: Number(info.options["rounds"]) } }];
    if (info.options["tunnel"] === true) banners.push({ key: "status.tunnel" });
    const seats = Array.from({ length: info.playerCount }, (_, seat) => {
      const badges: Text[] = [];
      const place = vars.finished.indexOf(seat);
      if (place >= 0) badges.push({ key: "status.place", params: { place: place + 1 } });
      else if (vars.outs.includes(seat)) badges.push({ key: "status.out" });
      else badges.push({ key: "status.passes", params: { count: vars.passes[seat] ?? 0, max: maxPasses } });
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
