// 卓の上に重ねる表示。どれも論理座標 1280×720 の中に置く
import type { CardId } from "@cards/cards";
import {
  zoneKey,
  type Action,
  type MatchResult,
  type PlayerId,
  type PlayerView,
  type SummaryTable,
  type TableStatus,
  type Text,
} from "@cards/engine";
import { useState, type CSSProperties } from "react";
import { sound } from "../audio/sound.ts";
import { cardsOf, matchingActions } from "../game/selection.ts";
import type { LogEntry, SessionSnapshot } from "../game/session.ts";
import type { AnyGame } from "../games.ts";
import { appText, type Formatter } from "../i18n.ts";
import { panelAnchor, seatColor } from "../table/layout.ts";
import { WIDTH } from "../table/stage.ts";
import { SPEEDS, type Settings } from "../storage.ts";

export function handCount(game: AnyGame, view: PlayerView<unknown>, seat: PlayerId): number {
  let total = 0;
  for (const zone of game.manifest.zones) {
    if (zone.owner !== "each-player" || zone.layout !== "hand") continue;
    const zoneView = view.zones[zoneKey(zone.id, seat)];
    if (zoneView) total += zoneView.visible ? zoneView.cards.length : zoneView.count;
  }
  return total;
}

export function Banners({ status, format }: { status: TableStatus | null; format: Formatter }) {
  if (!status) return null;
  return (
    <div className="banners">
      {status.banners.map((text, i) => (
        <span key={`${text.key}-${i}`} className={i === 0 ? "banner banner-main" : "banner banner-alert"}>
          {format(text)}
        </span>
      ))}
    </div>
  );
}

export function SeatPanels(props: {
  game: AnyGame;
  snap: SessionSnapshot;
  viewer: PlayerId;
  playerCount: number;
  format: Formatter;
  seatName(seat: PlayerId): string;
}) {
  const { game, snap, viewer, playerCount, format, seatName } = props;
  return (
    <>
      {Array.from({ length: playerCount }, (_, seat) => {
        const anchor = panelAnchor(seat, viewer, playerCount);
        const active = snap.turnSeats.includes(seat) && !snap.result;
        const bubble = snap.bubbles[seat];
        const badges = snap.status?.seats[seat] ?? [];
        return (
          <div
            key={seat}
            className={`seat-panel${active ? " seat-active" : ""}${seat === viewer ? " seat-self" : ""}${anchor.x > WIDTH / 2 ? " seat-right" : ""}`}
            style={{ left: anchor.x, top: anchor.y, "--seat-color": seatColor(seat) } as CSSProperties}
          >
            {bubble && <div className="bubble">{format(bubble)}</div>}
            <div className="seat-name">
              <span className="seat-dot" aria-hidden="true" />
              {seatName(seat)}
              <span className="seat-count">{appText("game.cards", { n: handCount(game, snap.view, seat) })}</span>
            </div>
            <div className="seat-badges">
              {badges.map((text, i) => (
                <span key={`${text.key}-${i}`} className={`badge badge-${text.key.split(".")[0]}`}>
                  {format(text)}
                </span>
              ))}
            </div>
            {snap.thinking === seat && (
              <div className="thinking" aria-label={appText("game.thinking")}>
                <span />
                <span />
                <span />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

export function ActionBar(props: {
  snap: SessionSnapshot;
  format: Formatter;
  describe(action: Action): Text | null;
  onSubmit(action: Action): void;
  onClear(): void;
}) {
  const { snap, format, describe, onSubmit, onClear } = props;
  const [choices, setChoices] = useState<Action[] | null>(null);
  const awaiting = snap.awaiting;
  if (!awaiting) return null;

  const cardTypes = [...new Set(awaiting.actions.filter((a) => cardsOf(a) !== null).map((a) => a.type))];
  const others = awaiting.actions.filter((a) => cardsOf(a) === null);
  const matches = matchingActions(awaiting.actions, snap.selected as CardId[]);

  const submit = (action: Action) => {
    sound.play("click");
    setChoices(null);
    onSubmit(action);
  };

  return (
    <div className="action-bar">
      <div className="prompt">{format(awaiting.prompt)}</div>
      <div className="action-buttons">
        {cardTypes.map((type) => {
          const ofType = matches.filter((a) => a.type === type);
          return (
            <button
              key={type}
              type="button"
              className="btn btn-primary"
              disabled={ofType.length === 0}
              onClick={() => {
                const only = ofType[0];
                if (ofType.length === 1 && only) submit(only);
                else if (ofType.length > 1) setChoices(ofType);
              }}
            >
              {format({ key: `action.${type}` })}
            </button>
          );
        })}
        {others.map((action) => (
          <button key={action.type} type="button" className="btn btn-secondary" onClick={() => submit(action)}>
            {format(describe(action) ?? { key: `action.${action.type}` })}
          </button>
        ))}
        {snap.selected.length > 0 && (
          <button type="button" className="btn btn-ghost btn-small" onClick={onClear}>
            {appText("game.cancel")}
          </button>
        )}
      </div>
      {choices && (
        <div className="chooser">
          <div className="chooser-title">{appText("game.choose")}</div>
          {choices.map((action, i) => {
            const text = describe(action);
            return (
              <button key={i} type="button" className="btn btn-choice" onClick={() => submit(action)}>
                {text ? format(text) : format({ key: `action.${action.type}` })}
              </button>
            );
          })}
          <button type="button" className="btn btn-ghost btn-small" onClick={() => setChoices(null)}>
            {appText("game.cancel")}
          </button>
        </div>
      )}
    </div>
  );
}

export function LogDrawer({ log, format, open, onToggle }: { log: LogEntry[]; format: Formatter; open: boolean; onToggle(): void }) {
  return (
    <div className={open ? "log-drawer log-open" : "log-drawer"}>
      <button type="button" className="hud-button log-toggle" onClick={onToggle}>
        {appText("menu.log")}
      </button>
      {open && (
        <ol className="log-list">
          {[...log].reverse().map((entry) => (
            <li key={entry.id}>{format(entry.text)}</li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function SummaryModal(props: { table: SummaryTable; format: Formatter; seatName(seat: PlayerId): string; onNext(): void }) {
  const { table, format, seatName, onNext } = props;
  return (
    <div className="modal-backdrop">
      <div className="modal">
        <h2 className="modal-title">{format(table.title)}</h2>
        <ol className="ranking">
          {table.rows.map((row, place) => (
            <li key={row.seat} className={place === 0 ? "rank rank-first" : "rank"}>
              <span className="rank-place">{appText("result.place", { place: place + 1 })}</span>
              <span className="rank-name">{seatName(row.seat)}</span>
              {/* 最後の値（累計など）は控えめな色にする */}
              {row.cells.map((cell, i) => (
                <span key={i} className={i === row.cells.length - 1 ? "rank-total" : "rank-points"}>
                  {format(cell)}
                </span>
              ))}
            </li>
          ))}
        </ol>
        <button type="button" className="btn btn-primary btn-big" autoFocus onClick={onNext}>
          {appText("summary.next")}
        </button>
      </div>
    </div>
  );
}

export function ResultModal(props: {
  result: MatchResult;
  seatName(seat: PlayerId): string;
  saved: boolean;
  onAgain(): void;
  onQuit(): void;
}) {
  const { result, seatName, saved, onAgain, onQuit } = props;
  return (
    <div className="modal-backdrop">
      <div className="modal modal-result">
        <h2 className="modal-title">{appText("result.title")}</h2>
        <ol className="ranking">
          {result.placements.map((seat, place) => (
            <li key={seat} className={place === 0 ? "rank rank-first" : "rank"}>
              <span className="rank-place">{appText("result.place", { place: place + 1 })}</span>
              <span className="rank-name">{seatName(seat)}</span>
              <span className="rank-total">{appText("result.score", { score: result.scores[seat] ?? 0 })}</span>
            </li>
          ))}
        </ol>
        {saved && <p className="modal-note">{appText("result.saved")}</p>}
        <div className="modal-actions">
          <button type="button" className="btn btn-primary btn-big" onClick={onAgain}>
            {appText("result.again")}
          </button>
          <button type="button" className="btn btn-secondary" onClick={onQuit}>
            {appText("menu.quit")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function GameMenu(props: { settings: Settings; onSettings(settings: Settings): void; onQuit(): void }) {
  const { settings, onSettings, onQuit } = props;
  const [open, setOpen] = useState(false);
  return (
    <div className="game-menu">
      <button type="button" className="hud-button" onClick={() => setOpen(!open)} aria-expanded={open}>
        ≡ {appText("menu.settings")}
      </button>
      {open && (
        <div className="menu-panel">
          <div className="menu-row">
            <span>{appText("settings.speed")}</span>
            <div className="segmented">
              {SPEEDS.map((speed) => (
                <button
                  key={speed}
                  type="button"
                  className={settings.speed === speed ? "chip chip-on" : "chip"}
                  onClick={() => onSettings({ ...settings, speed })}
                >
                  {appText(`speed.${speed}`)}
                </button>
              ))}
            </div>
          </div>
          <div className="menu-row">
            <span>{appText("settings.sound")}</span>
            <button type="button" className={settings.sound ? "chip chip-on" : "chip"} onClick={() => onSettings({ ...settings, sound: !settings.sound })}>
              {appText(settings.sound ? "settings.on" : "settings.off")}
            </button>
            <span>{appText("settings.bgm")}</span>
            <button type="button" className={settings.bgm ? "chip chip-on" : "chip"} onClick={() => onSettings({ ...settings, bgm: !settings.bgm })}>
              {appText(settings.bgm ? "settings.on" : "settings.off")}
            </button>
          </div>
          <button type="button" className="btn btn-secondary btn-small" onClick={onQuit}>
            {appText("menu.quit")}
          </button>
        </div>
      )}
    </div>
  );
}
