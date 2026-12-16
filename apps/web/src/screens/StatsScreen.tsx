import { LEVELS } from "@cards/ai";
import { useState } from "react";
import { GAMES } from "../games.ts";
import { appText, gameName } from "../i18n.ts";
import { clearStats, loadStats } from "../storage.ts";

export function StatsScreen({ onBack }: { onBack(): void }) {
  const [stats, setStats] = useState(loadStats);
  // 遊んだことのあるゲームごとに、難易度ごとの行を並べる
  const tables = Object.entries(GAMES).flatMap(([id, game]) => {
    const rows = LEVELS.flatMap((level) => {
      const s = stats[id]?.[level];
      return s ? [{ level, ...s }] : [];
    });
    return rows.length > 0 ? [{ id, name: gameName(game.manifest), rows }] : [];
  });
  const percent = (a: number, b: number) => (b === 0 ? "-" : `${Math.round((a / b) * 100)}%`);

  return (
    <div className="page-screen">
      <div className="page-card">
        <h1 className="page-title">{appText("stats.title")}</h1>
        {tables.length === 0 ? (
          <p className="empty">{appText("stats.empty")}</p>
        ) : (
          tables.map((table) => (
            <section key={table.id} className="stats-game">
              {tables.length > 1 && <h2 className="stats-game-name">{table.name}</h2>}
              <table className="stats-table">
                <thead>
                  <tr>
                    <th>{appText("settings.level")}</th>
                    <th>{appText("stats.matches")}</th>
                    <th>{appText("stats.winRate")}</th>
                    <th>{appText("stats.avgPlace")}</th>
                    <th>{appText("stats.roundWins")}</th>
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row) => (
                    <tr key={row.level}>
                      <td>{appText(`level.${row.level}`)}</td>
                      <td>{row.matches}</td>
                      <td>{percent(row.wins, row.matches)}</td>
                      <td>{(row.placeTotal / row.matches).toFixed(2)}</td>
                      <td>
                        {row.roundWins} / {row.rounds}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))
        )}
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={onBack}>
            {appText("menu.back")}
          </button>
          {tables.length > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => {
                clearStats();
                setStats({});
              }}
            >
              {appText("stats.reset")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
