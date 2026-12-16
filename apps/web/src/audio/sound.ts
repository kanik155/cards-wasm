// 効果音と BGM。今はすべて Web Audio でその場で合成している（外部の素材は使っていない）
// 本番の素材に差し替えるときは SOUND_FILES に名前と URL を足す。ファイルがあればそちらを優先する

const SOUND_FILES: Record<string, string> = {};

type Synth = (ctx: AudioContext, out: AudioNode, at: number) => void;

function envelope(ctx: AudioContext, out: AudioNode, at: number, peak: number, attack: number, release: number): GainNode {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(peak, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + release);
  gain.connect(out);
  return gain;
}

function tone(
  ctx: AudioContext,
  out: AudioNode,
  at: number,
  options: { type: OscillatorType; from: number; to?: number; peak: number; attack?: number; release: number },
): void {
  const attack = options.attack ?? 0.005;
  const osc = ctx.createOscillator();
  osc.type = options.type;
  osc.frequency.setValueAtTime(options.from, at);
  if (options.to) osc.frequency.exponentialRampToValueAtTime(options.to, at + attack + options.release);
  osc.connect(envelope(ctx, out, at, options.peak, attack, options.release));
  osc.start(at);
  osc.stop(at + attack + options.release + 0.05);
}

let noiseBuffer: AudioBuffer | null = null;

function noise(
  ctx: AudioContext,
  out: AudioNode,
  at: number,
  options: { filter: BiquadFilterType; from: number; to?: number; q?: number; peak: number; release: number },
): void {
  if (!noiseBuffer || noiseBuffer.sampleRate !== ctx.sampleRate) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = options.filter;
  filter.Q.value = options.q ?? 1;
  filter.frequency.setValueAtTime(options.from, at);
  if (options.to) filter.frequency.exponentialRampToValueAtTime(options.to, at + options.release);
  source.connect(filter);
  filter.connect(envelope(ctx, out, at, options.peak, 0.003, options.release));
  source.start(at);
  source.stop(at + options.release + 0.05);
}

const note = (semitonesFromA4: number) => 440 * 2 ** (semitonesFromA4 / 12);

const SYNTHS: Record<string, Synth> = {
  card: (ctx, out, at) => noise(ctx, out, at, { filter: "bandpass", from: 2400, q: 1.2, peak: 0.5, release: 0.07 }),
  deal: (ctx, out, at) => {
    for (let i = 0; i < 5; i++) noise(ctx, out, at + i * 0.06, { filter: "bandpass", from: 2800, q: 1.4, peak: 0.3, release: 0.05 });
  },
  pass: (ctx, out, at) => tone(ctx, out, at, { type: "sine", from: 560, to: 380, peak: 0.18, release: 0.14 }),
  click: (ctx, out, at) => tone(ctx, out, at, { type: "triangle", from: 900, peak: 0.12, release: 0.04 }),
  impact: (ctx, out, at) => {
    tone(ctx, out, at, { type: "sine", from: 140, to: 38, peak: 0.9, release: 0.5 });
    noise(ctx, out, at, { filter: "lowpass", from: 900, to: 120, peak: 0.5, release: 0.45 });
  },
  slash: (ctx, out, at) => noise(ctx, out, at, { filter: "bandpass", from: 5000, to: 700, q: 3, peak: 0.6, release: 0.28 }),
  lock: (ctx, out, at) => {
    tone(ctx, out, at, { type: "square", from: 1300, peak: 0.08, release: 0.05 });
    tone(ctx, out, at + 0.07, { type: "square", from: 900, peak: 0.08, release: 0.08 });
  },
  swap: (ctx, out, at) => {
    tone(ctx, out, at, { type: "sine", from: 300, to: 1100, peak: 0.2, release: 0.18 });
    tone(ctx, out, at + 0.18, { type: "sine", from: 1100, to: 300, peak: 0.2, release: 0.18 });
  },
  fanfare: (ctx, out, at) => {
    [3, 7, 10, 15].forEach((semi, i) => tone(ctx, out, at + i * 0.1, { type: "triangle", from: note(semi), peak: 0.25, release: 0.25 }));
    [3, 7, 10].forEach((semi) => tone(ctx, out, at + 0.42, { type: "square", from: note(semi + 12), peak: 0.05, release: 0.5 }));
  },
  buzzer: (ctx, out, at) => tone(ctx, out, at, { type: "square", from: 150, to: 110, peak: 0.12, release: 0.35 }),
};

// BGM：明るい4和音の進行（C - Am - F - G）を繰り返す
const BPM = 112;
const BEAT = 60 / BPM;
const CHORDS = [
  [-9, -5, -2], // C
  [-12, -9, -5], // Am
  [-16, -12, -9], // F
  [-14, -10, -7], // G
];
const MELODY = [3, 7, 10, 7, 12, 10, 7, 5, 3, 0, 3, 5, 7, 5, 3, 2];

export class SoundSystem {
  private ctx: AudioContext | null = null;
  private sfxGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private bgmTimer: ReturnType<typeof setInterval> | null = null;
  private nextBeat = 0;
  private beatIndex = 0;
  sfxEnabled = true;
  private bgmEnabled = true;

  // 音の出力を作る。作るだけで 0.2 秒ほどかかるので、クリックの前の手が空いた時間に済ませておく
  // 操作の前に作った出力は一時停止の状態で始まり、unlock で再開する
  prepare(): void {
    if (!this.ctx) {
      const ctx = new AudioContext();
      this.ctx = ctx;
      this.sfxGain = ctx.createGain();
      this.sfxGain.gain.value = 0.7;
      this.sfxGain.connect(ctx.destination);
      this.bgmGain = ctx.createGain();
      this.bgmGain.gain.value = 0.16;
      this.bgmGain.connect(ctx.destination);
      for (const [name, url] of Object.entries(SOUND_FILES)) void this.load(name, url);
    }
  }

  // ブラウザは操作のあとでないと音を出せないので、最初のクリックで呼ぶ
  unlock(): void {
    this.prepare();
    if (this.ctx?.state === "suspended") void this.ctx.resume();
  }

  private async load(name: string, url: string): Promise<void> {
    if (!this.ctx) return;
    try {
      const response = await fetch(url);
      this.buffers.set(name, await this.ctx.decodeAudioData(await response.arrayBuffer()));
    } catch {
      // 読めなければ合成音のまま
    }
  }

  play(name: string): void {
    if (!this.sfxEnabled || !this.ctx || !this.sfxGain) return;
    const at = this.ctx.currentTime + 0.01;
    const buffer = this.buffers.get(name);
    if (buffer) {
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.sfxGain);
      source.start(at);
      return;
    }
    SYNTHS[name]?.(this.ctx, this.sfxGain, at);
  }

  private startBgm(): void {
    if (!this.bgmEnabled || !this.ctx || this.bgmTimer) return;
    this.nextBeat = this.ctx.currentTime + 0.1;
    this.bgmTimer = setInterval(() => this.scheduleBgm(), 100);
  }

  private stopBgm(): void {
    if (this.bgmTimer) clearInterval(this.bgmTimer);
    this.bgmTimer = null;
  }

  setBgmEnabled(enabled: boolean): void {
    this.bgmEnabled = enabled;
    if (enabled) this.startBgm();
    else this.stopBgm();
  }

  private scheduleBgm(): void {
    const ctx = this.ctx;
    const out = this.bgmGain;
    if (!ctx || !out) return;
    while (this.nextBeat < ctx.currentTime + 0.4) {
      const at = this.nextBeat;
      const bar = Math.floor(this.beatIndex / 4) % CHORDS.length;
      const chord = CHORDS[bar] ?? [];
      const beat = this.beatIndex % 4;
      tone(ctx, out, at, { type: "triangle", from: note((chord[0] ?? 0) - 12), peak: 0.5, release: BEAT * 0.8 });
      if (beat === 0 || beat === 2) {
        for (const semi of chord) tone(ctx, out, at, { type: "sine", from: note(semi), peak: 0.12, attack: 0.03, release: BEAT * 1.6 });
      }
      const melody = MELODY[this.beatIndex % MELODY.length];
      if (melody !== undefined && this.beatIndex % 2 === 0) {
        tone(ctx, out, at, { type: "square", from: note(melody), peak: 0.06, release: BEAT * 0.7 });
      }
      noise(ctx, out, at, { filter: "highpass", from: 7000, peak: beat % 2 === 1 ? 0.12 : 0.05, release: 0.04 });
      this.nextBeat += BEAT;
      this.beatIndex += 1;
    }
  }
}

export const sound = new SoundSystem();
