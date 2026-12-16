import type { Action } from "@cards/engine";
import type { CpuRequest, CpuResponse } from "./cpu.worker.ts";

export class CpuClient {
  private worker = new Worker(new URL("./cpu.worker.ts", import.meta.url), { type: "module" });
  private nextId = 1;
  private waiting = new Map<number, { resolve: (action: Action) => void; reject: (error: Error) => void }>();

  constructor() {
    this.worker.onmessage = (event: MessageEvent<CpuResponse>) => {
      const response = event.data;
      const entry = this.waiting.get(response.id);
      if (!entry) return;
      this.waiting.delete(response.id);
      if ("error" in response) entry.reject(new Error(response.error));
      else entry.resolve(response.action as Action);
    };
  }

  choose(request: Omit<CpuRequest, "id">): Promise<Action> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.worker.postMessage({ ...request, id });
    });
  }

  dispose(): void {
    this.worker.terminate();
    for (const entry of this.waiting.values()) entry.reject(new Error("CPU was disposed"));
    this.waiting.clear();
  }
}
