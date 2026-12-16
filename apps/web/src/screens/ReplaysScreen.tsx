import { useEffect, useState } from "react";
import { gameById } from "../games.ts";
import { appText, gameName, LOCALE } from "../i18n.ts";
import { deleteReplay, listReplays, type ReplayEntry } from "../storage.ts";

export function ReplaysScreen({ onBack, onOpen }: { onBack(): void; onOpen(entry: ReplayEntry): void }) {
  const [entries, setEntries] = useState<ReplayEntry[] | null>(null);

  useEffect(() => {
    void listReplays().then(setEntries);
  }, []);

  const dateFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="page-screen">
      <div className="page-card">
        <h1 className="page-title">{appText("replays.title")}</h1>
        {entries === null ? null : entries.length === 0 ? (
          <p className="empty">{appText("replays.empty")}</p>
        ) : (
          <ul className="replay-list">
            {entries.map((entry) => {
              const name = gameName(gameById(entry.gameId).manifest);
              const place = entry.result.placements.indexOf(entry.humanSeat) + 1;
              return (
                <li key={entry.id} className="replay-item">
                  <div>
                    <div className="replay-date">{dateFormat.format(entry.finishedAt)}</div>
                    <div className="replay-summary">
                      {name}・
                      {appText("replays.summary", {
                        players: entry.record.playerCount,
                        level: appText(`level.${entry.level}`),
                        place,
                      })}
                    </div>
                  </div>
                  <div className="replay-buttons">
                    <button type="button" className="btn btn-primary btn-small" onClick={() => onOpen(entry)}>
                      {appText("replays.open")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-small"
                      onClick={() => {
                        void deleteReplay(entry.id).then(() => setEntries(entries.filter((e) => e.id !== entry.id)));
                      }}
                    >
                      {appText("replays.delete")}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={onBack}>
            {appText("menu.back")}
          </button>
        </div>
      </div>
    </div>
  );
}
