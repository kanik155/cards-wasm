// WASM で書いたルールを読み込み、普通の GameRules として使えるようにする
// 約束（crates/cards-sdk の abi.rs）：
//   cards_alloc(len) / cards_free(ptr, len)：文字列を渡す領域
//   cards_call(method, payload) -> (ptr << 32) | len：{"ok": 値} か {"error": 文言} の JSON を返す
//   env.cards_random() -> f64：ホストの乱数。setup と apply のときだけ使える
// ルールに渡す外の関数はこの乱数だけなので、WASM のルールは画面や通信に触れられない
import { RulesError, rulesFromCall, type Action, type GameRules, type Random, type RulesCall } from "@cards/engine";

interface RulesExports {
  memory: WebAssembly.Memory;
  cards_alloc(len: number): number;
  cards_free(pointer: number, len: number): void;
  cards_call(method: number, methodLen: number, payload: number, payloadLen: number): bigint;
}

// Node（テストと自動対戦）ではファイルから読む。fs を import 文で読まないのは、ブラウザ向けのビルドに含めないため
interface NodeFs {
  readFileSync(path: URL): Uint8Array;
}

async function readBytes(source: URL): Promise<ArrayBuffer> {
  if (source.protocol === "file:") {
    const process = (globalThis as { process?: { getBuiltinModule?(id: string): unknown } }).process;
    const fs = process?.getBuiltinModule?.("node:fs") as NodeFs | undefined;
    if (!fs) throw new Error("Cannot read a WASM file here");
    const data = fs.readFileSync(source);
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  }
  const response = await fetch(source);
  if (!response.ok) throw new Error(`Failed to load ${source.href}: ${response.status}`);
  return response.arrayBuffer();
}

export async function loadWasmRules<Vars, A extends Action>(source: URL): Promise<GameRules<Vars, A>> {
  let current: Random | null = null;
  const { instance } = await WebAssembly.instantiate(await readBytes(source), {
    env: {
      cards_random() {
        if (!current) throw new RulesError("Random is only available in setup and apply");
        return current.next();
      },
    },
  });
  const exports = instance.exports as unknown as RulesExports;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const write = (text: string): [number, number] => {
    const bytes = encoder.encode(text);
    const pointer = exports.cards_alloc(bytes.length);
    new Uint8Array(exports.memory.buffer, pointer, bytes.length).set(bytes);
    return [pointer, bytes.length];
  };

  const call: RulesCall = (method, payload, random) => {
    const [methodPointer, methodLen] = write(method);
    const [payloadPointer, payloadLen] = write(JSON.stringify(payload));
    current = random;
    let packed: bigint;
    try {
      packed = exports.cards_call(methodPointer, methodLen, payloadPointer, payloadLen);
    } finally {
      current = null;
      exports.cards_free(methodPointer, methodLen);
      exports.cards_free(payloadPointer, payloadLen);
    }
    const pointer = Number(packed >> 32n);
    const len = Number(packed & 0xffffffffn);
    // 呼び出しのあいだにメモリが増えると古い buffer は使えなくなるので、ここで改めて読む
    const text = decoder.decode(new Uint8Array(exports.memory.buffer, pointer, len));
    exports.cards_free(pointer, len);
    const reply = JSON.parse(text) as { ok?: unknown; error?: string };
    if (reply.error !== undefined) throw new RulesError(`${method} failed in WASM: ${reply.error}`);
    return reply.ok;
  };

  return rulesFromCall<Vars, A>(call);
}
