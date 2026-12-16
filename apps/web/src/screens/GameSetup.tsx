// ゲームを選んだあとに開く、人数やルールを決める欄。項目はルール定義の宣言部から組む
import { LEVELS } from "@cards/ai";
import type { OptionDecl } from "@cards/engine";
import { sound } from "../audio/sound.ts";
import type { AnyGame } from "../games.ts";
import { appText, gameMessages, gameName, playersText } from "../i18n.ts";
import { SPEEDS, type GameSettings, type Settings } from "../storage.ts";

function Segmented<T extends string | number>(props: {
  value: T;
  choices: readonly T[];
  label(choice: T): string;
  onChange(value: T): void;
}) {
  return (
    <div className="segmented">
      {props.choices.map((choice) => (
        <button
          key={String(choice)}
          type="button"
          className={choice === props.value ? "chip chip-on" : "chip"}
          onClick={() => {
            sound.play("click");
            props.onChange(choice);
          }}
        >
          {props.label(choice)}
        </button>
      ))}
    </div>
  );
}

interface Props {
  game: AnyGame;
  settings: Settings;
  onChange(settings: Settings): void;
  onStart(): void;
  onClose(): void;
}

export function GameSetup({ game, settings, onChange, onStart, onClose }: Props) {
  const messages = gameMessages(game.manifest);
  const t = (key: string) => messages[key] ?? key;
  const name = gameName(game.manifest);
  const { min, max } = game.manifest.players;
  const players = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  const current = settings.games[game.manifest.id] ?? { playerCount: game.manifest.players.default, options: {} };
  const setGame = (patch: Partial<GameSettings>) => onChange({ ...settings, games: { ...settings.games, [game.manifest.id]: { ...current, ...patch } } });
  const optionValue = (option: OptionDecl) => current.options[option.id] ?? option.default;
  const setOption = (id: string, value: boolean | number | string) => setGame({ options: { ...current.options, [id]: value } });
  const toggles = game.manifest.options.filter((option) => option.type === "boolean");
  const others = game.manifest.options.filter((option) => option.type !== "boolean");

  return (
    <section className="setup" aria-label={name}>
      <header className="setup-header">
        <h2 className="setup-title">{name}</h2>
        <p className="setup-meta">{playersText(game.manifest)}</p>
        {messages["game.description"] && <p className="setup-description">{messages["game.description"]}</p>}
      </header>

      <div className="setup-rows">
        <div className="setting-row">
          <h3>{appText("settings.players")}</h3>
          <Segmented
            value={current.playerCount}
            choices={players}
            label={(n) => appText("settings.playersValue", { n })}
            onChange={(playerCount) => setGame({ playerCount })}
          />
        </div>
        <div className="setting-row">
          <h3>{appText("settings.level")}</h3>
          <Segmented value={settings.level} choices={LEVELS} label={(level) => appText(`level.${level}`)} onChange={(level) => onChange({ ...settings, level })} />
        </div>
        {others.map((option) => (
          <div className="setting-row" key={option.id}>
            <h3>{t(option.label)}</h3>
            {option.type === "integer" ? (
              <div className="stepper">
                <button
                  type="button"
                  className="chip"
                  disabled={Number(optionValue(option)) <= option.min}
                  onClick={() => setOption(option.id, Number(optionValue(option)) - 1)}
                >
                  −
                </button>
                <span className="stepper-value">{String(optionValue(option))}</span>
                <button
                  type="button"
                  className="chip"
                  disabled={Number(optionValue(option)) >= option.max}
                  onClick={() => setOption(option.id, Number(optionValue(option)) + 1)}
                >
                  ＋
                </button>
              </div>
            ) : option.type === "select" ? (
              <Segmented
                value={String(optionValue(option))}
                choices={option.choices.map((choice) => choice.value)}
                label={(value) => t(option.choices.find((choice) => choice.value === value)?.label ?? value)}
                onChange={(value) => setOption(option.id, value)}
              />
            ) : null}
          </div>
        ))}
        <div className="setting-row setting-rules">
          <h3>{appText("settings.rules")}</h3>
          <div className="rule-chips">
            {toggles.map((option) => {
              const on = optionValue(option) === true;
              return (
                <button
                  key={option.id}
                  type="button"
                  className={on ? "chip chip-on" : "chip"}
                  aria-pressed={on}
                  onClick={() => {
                    sound.play("click");
                    setOption(option.id, !on);
                  }}
                >
                  {t(option.label)}
                </button>
              );
            })}
          </div>
        </div>
        <div className="setting-row">
          <h3>{appText("settings.speed")}</h3>
          <Segmented value={settings.speed} choices={SPEEDS} label={(speed) => appText(`speed.${speed}`)} onChange={(speed) => onChange({ ...settings, speed })} />
        </div>
        <div className="setting-row">
          <h3>{appText("settings.sound")}</h3>
          <Segmented
            value={settings.sound ? "on" : "off"}
            choices={["on", "off"] as const}
            label={(value) => appText(`settings.${value}`)}
            onChange={(value) => onChange({ ...settings, sound: value === "on" })}
          />
        </div>
        <div className="setting-row">
          <h3>{appText("settings.bgm")}</h3>
          <Segmented
            value={settings.bgm ? "on" : "off"}
            choices={["on", "off"] as const}
            label={(value) => appText(`settings.${value}`)}
            onChange={(value) => onChange({ ...settings, bgm: value === "on" })}
          />
        </div>
      </div>

      <div className="setup-actions">
        <button type="button" className="btn btn-primary btn-big" onClick={onStart}>
          {appText("menu.start")}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          {appText("world.others")}
        </button>
      </div>
    </section>
  );
}
