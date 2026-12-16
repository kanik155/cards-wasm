// ルール定義の宣言部。投稿ゲームでは AI が生成した JSON をそのまま受け取るので、実行前に必ず検証する
import { z } from "zod";

const identifier = z.string().regex(/^[a-z][a-zA-Z0-9]*$/);

const zoneSchema = z.object({
  id: identifier,
  // each-player はプレイヤーごとに1つ（手札など）、table は卓に1つ（場、捨て札など）
  owner: z.enum(["each-player", "table"]),
  // public は全員に見え、owner は持ち主だけに見え、hidden は誰にも見えず枚数だけ分かる
  visibility: z.enum(["public", "owner", "hidden"]),
  // 画面の並べ方のヒント
  layout: z.string().min(1),
});

const optionSchema = z.discriminatedUnion("type", [
  z.object({ id: identifier, type: z.literal("boolean"), default: z.boolean(), label: z.string() }),
  z.object({
    id: identifier,
    type: z.literal("integer"),
    min: z.number().int(),
    max: z.number().int(),
    default: z.number().int(),
    label: z.string(),
  }),
  z.object({
    id: identifier,
    type: z.literal("select"),
    choices: z.array(z.object({ value: z.string(), label: z.string() })).min(1),
    default: z.string(),
    label: z.string(),
  }),
]);

// 演出部品の指定。preset 以外の項目は部品ごとの設定
const effectSchema = z
  .object({ preset: z.string().min(1) })
  .catchall(z.union([z.string(), z.number(), z.boolean()]));

export const manifestSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]*$/),
    version: z.string().regex(/^\d+\.\d+\.\d+$/),
    players: z.object({
      min: z.number().int().min(1),
      max: z.number().int().min(1),
      default: z.number().int().min(1),
    }),
    zones: z.array(zoneSchema).min(1),
    options: z.array(optionSchema),
    effects: z.record(z.string(), z.array(effectSchema)),
    messages: z.record(z.string(), z.record(z.string(), z.string())),
  })
  .superRefine((manifest, ctx) => {
    const { min, max } = manifest.players;
    if (min > max || manifest.players.default < min || manifest.players.default > max) {
      ctx.addIssue({ code: "custom", path: ["players"], message: "players must satisfy min <= default <= max" });
    }
    checkUnique(manifest.zones.map((zone) => zone.id), ["zones"], ctx);
    checkUnique(manifest.options.map((option) => option.id), ["options"], ctx);
    manifest.options.forEach((option, index) => {
      const path = ["options", index];
      if (option.type === "integer" && (option.min > option.max || option.default < option.min || option.default > option.max)) {
        ctx.addIssue({ code: "custom", path, message: `option ${option.id} must satisfy min <= default <= max` });
      }
      if (option.type === "select" && !option.choices.some((choice) => choice.value === option.default)) {
        ctx.addIssue({ code: "custom", path, message: `option ${option.id} default must be one of its choices` });
      }
    });
  });

function checkUnique(ids: string[], path: string[], ctx: z.RefinementCtx): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) ctx.addIssue({ code: "custom", path, message: `duplicate id: ${id}` });
    seen.add(id);
  }
}

export type GameManifest = z.infer<typeof manifestSchema>;
export type ZoneDecl = GameManifest["zones"][number];
export type OptionDecl = GameManifest["options"][number];

export function parseManifest(raw: unknown): GameManifest {
  return manifestSchema.parse(raw);
}

export type OptionValue = boolean | number | string;
export type Options = Record<string, OptionValue>;

// 指定のない設定は既定値で埋め、宣言にない設定や型の合わない値はエラーにする
export function resolveOptions(manifest: GameManifest, input: Readonly<Options> = {}): Options {
  const declared = new Map(manifest.options.map((option) => [option.id, option]));
  for (const key of Object.keys(input)) {
    if (!declared.has(key)) throw new Error(`Unknown option: ${key}`);
  }
  const resolved: Options = {};
  for (const option of manifest.options) {
    const value = input[option.id] ?? option.default;
    switch (option.type) {
      case "boolean":
        if (typeof value !== "boolean") throw new Error(`Option ${option.id} must be a boolean`);
        break;
      case "integer":
        if (typeof value !== "number" || !Number.isInteger(value) || value < option.min || value > option.max) {
          throw new Error(`Option ${option.id} must be an integer between ${option.min} and ${option.max}`);
        }
        break;
      case "select":
        if (typeof value !== "string" || !option.choices.some((choice) => choice.value === value)) {
          throw new Error(`Option ${option.id} must be one of its choices`);
        }
        break;
    }
    resolved[option.id] = value;
  }
  return resolved;
}
