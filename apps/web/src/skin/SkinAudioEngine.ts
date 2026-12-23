import type { SkinAudioConfig, SkinAudioEvent } from '@tradiya/shared';
import type { AssetResolver } from '@tradiya/skin-engine';

type AudioCategory = 'ui' | 'trade' | 'alert';

const ALL_AUDIO_EVENTS: readonly SkinAudioEvent[] = [
  'ui-click',
  'ui-hover',
  'ui-switch',
  'modal-open',
  'modal-close',
  'drawing-snap',
  'order-submit',
  'order-filled-buy',
  'order-filled-sell',
  'order-cancel',
  'order-rejected',
  'position-close-profit',
  'position-close-loss',
  'tp-hit',
  'sl-hit',
  'alert-trigger',
  'liquidation-alert',
];

const EVENT_CATEGORY: Record<SkinAudioEvent, AudioCategory> = {
  'ui-click': 'ui',
  'ui-hover': 'ui',
  'ui-switch': 'ui',
  'modal-open': 'ui',
  'modal-close': 'ui',
  'drawing-snap': 'ui',
  'order-submit': 'trade',
  'order-filled-buy': 'trade',
  'order-filled-sell': 'trade',
  'order-cancel': 'trade',
  'order-rejected': 'trade',
  'position-close-profit': 'trade',
  'position-close-loss': 'trade',
  'tp-hit': 'trade',
  'sl-hit': 'trade',
  'alert-trigger': 'alert',
  'liquidation-alert': 'alert',
};

const DEFAULT_AUDIO_CONFIG: SkinAudioConfig = {
  enabled: true,
  masterVolume: 0.65,
  uiVolume: 0.5,
  tradeVolume: 0.75,
  alertVolume: 0.85,
  useSynthFallback: true,
};

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function getAudioContextConstructor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

class SkinAudioEngine {
  private ctx: AudioContext | null = null;
  private config: SkinAudioConfig = { ...DEFAULT_AUDIO_CONFIG };
  private buffers = new Map<SkinAudioEvent, AudioBuffer>();
  private loadSeq = 0;

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = getAudioContextConstructor();
    if (!Ctor) return null;
    try {
      this.ctx = new Ctor();
      return this.ctx;
    } catch {
      return null;
    }
  }

  public updateConfig(config: SkinAudioConfig): void {
    this.config = {
      enabled: Boolean(config.enabled),
      masterVolume: clamp01(config.masterVolume),
      uiVolume: clamp01(config.uiVolume),
      tradeVolume: clamp01(config.tradeVolume),
      alertVolume: clamp01(config.alertVolume),
      useSynthFallback: Boolean(config.useSynthFallback),
    };
  }

  public async loadFromAssets(
    assets: AssetResolver,
    config: SkinAudioConfig,
  ): Promise<void> {
    this.updateConfig(config);
    const seq = ++this.loadSeq;

    const nextBuffers = new Map<SkinAudioEvent, AudioBuffer>();
    const pending: Array<{ event: SkinAudioEvent; bytes: Uint8Array }> = [];

    for (const event of ALL_AUDIO_EVENTS) {
      try {
        const resolved = assets.resolveAudio(`audio/${event}`);
        if (resolved && resolved.bytes.byteLength > 0) {
          pending.push({ event, bytes: resolved.bytes });
        }
      } catch {
        // Ignore single-asset resolution failures
      }
    }

    if (pending.length === 0) {
      if (seq === this.loadSeq) {
        this.buffers = nextBuffers;
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) {
      if (seq === this.loadSeq) {
        this.buffers = nextBuffers;
      }
      return;
    }

    await Promise.all(
      pending.map(async ({ event, bytes }) => {
        try {
          const copy = new Uint8Array(bytes.byteLength);
          copy.set(bytes);
          const decoded = await ctx.decodeAudioData(copy.buffer);
          if (seq === this.loadSeq) {
            nextBuffers.set(event, decoded);
          }
        } catch {
          // Gracefully ignore corrupt or unsupported audio files
        }
      }),
    );

    if (seq === this.loadSeq) {
      this.buffers = nextBuffers;
    }
  }

  private resolveGain(event: SkinAudioEvent): number {
    if (!this.config.enabled) return 0;
    const category = EVENT_CATEGORY[event];
    const catVol =
      category === 'ui'
        ? this.config.uiVolume
        : category === 'trade'
          ? this.config.tradeVolume
          : this.config.alertVolume;
    return clamp01(this.config.masterVolume) * clamp01(catVol);
  }

  public play(event: SkinAudioEvent): void {
    const volume = this.resolveGain(event);
    if (volume <= 0.001) return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const buffer = this.buffers.get(event);
    if (buffer) {
      try {
        const src = ctx.createBufferSource();
        const gain = ctx.createGain();
        src.buffer = buffer;
        gain.gain.value = volume;
        src.connect(gain);
        gain.connect(ctx.destination);
        src.start(0);
        return;
      } catch {
        // Fall through to synth if enabled
      }
    }

    if (this.config.useSynthFallback) {
      this.playSynth(ctx, event, volume);
    }
  }

  private playTone(
    ctx: AudioContext,
    options: {
      type: OscillatorType;
      freqStart: number;
      freqEnd?: number;
      duration: number;
      gain: number;
      delay?: number;
    },
  ): void {
    const start = ctx.currentTime + (options.delay ?? 0);
    const end = start + options.duration;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    osc.type = options.type;
    osc.frequency.setValueAtTime(Math.max(20, options.freqStart), start);
    if (options.freqEnd !== undefined && options.freqEnd !== options.freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.freqEnd), end);
    }

    const peak = Math.max(0.0001, options.gain);
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(peak, start + Math.min(0.01, options.duration * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0001, end);

    osc.connect(env);
    env.connect(ctx.destination);
    osc.start(start);
    osc.stop(end + 0.01);
  }

  private playSynth(ctx: AudioContext, event: SkinAudioEvent, volume: number): void {
    try {
      const base = volume * 0.22;
      switch (event) {
        case 'ui-click':
          this.playTone(ctx, { type: 'triangle', freqStart: 920, freqEnd: 520, duration: 0.032, gain: base * 0.55 });
          break;
        case 'ui-hover':
          this.playTone(ctx, { type: 'sine', freqStart: 1120, duration: 0.018, gain: base * 0.16 });
          break;
        case 'ui-switch':
          this.playTone(ctx, { type: 'sine', freqStart: 620, freqEnd: 840, duration: 0.048, gain: base * 0.42 });
          break;
        case 'modal-open':
          this.playTone(ctx, { type: 'sine', freqStart: 440, freqEnd: 660, duration: 0.09, gain: base * 0.4 });
          break;
        case 'modal-close':
          this.playTone(ctx, { type: 'sine', freqStart: 620, freqEnd: 410, duration: 0.08, gain: base * 0.36 });
          break;
        case 'drawing-snap':
          this.playTone(ctx, { type: 'sine', freqStart: 1020, duration: 0.025, gain: base * 0.32 });
          break;
        case 'order-submit':
          this.playTone(ctx, { type: 'triangle', freqStart: 523.25, freqEnd: 783.99, duration: 0.075, gain: base * 0.58 });
          break;
        case 'order-filled-buy':
          this.playTone(ctx, { type: 'sine', freqStart: 523.25, duration: 0.075, gain: base * 0.65, delay: 0 });
          this.playTone(ctx, { type: 'sine', freqStart: 659.25, duration: 0.085, gain: base * 0.62, delay: 0.045 });
          this.playTone(ctx, { type: 'sine', freqStart: 783.99, duration: 0.13, gain: base * 0.55, delay: 0.09 });
          break;
        case 'order-filled-sell':
          this.playTone(ctx, { type: 'sine', freqStart: 659.25, duration: 0.075, gain: base * 0.65, delay: 0 });
          this.playTone(ctx, { type: 'sine', freqStart: 523.25, duration: 0.085, gain: base * 0.6, delay: 0.045 });
          this.playTone(ctx, { type: 'sine', freqStart: 415.3, duration: 0.13, gain: base * 0.52, delay: 0.09 });
          break;
        case 'order-cancel':
          this.playTone(ctx, { type: 'triangle', freqStart: 460, freqEnd: 320, duration: 0.085, gain: base * 0.48 });
          break;
        case 'order-rejected':
          this.playTone(ctx, { type: 'sawtooth', freqStart: 220, freqEnd: 185, duration: 0.06, gain: base * 0.28, delay: 0 });
          this.playTone(ctx, { type: 'sawtooth', freqStart: 195, freqEnd: 155, duration: 0.085, gain: base * 0.26, delay: 0.075 });
          break;
        case 'position-close-profit':
          this.playTone(ctx, { type: 'sine', freqStart: 523.25, duration: 0.22, gain: base * 0.55, delay: 0 });
          this.playTone(ctx, { type: 'sine', freqStart: 659.25, duration: 0.24, gain: base * 0.52, delay: 0.05 });
          this.playTone(ctx, { type: 'sine', freqStart: 783.99, duration: 0.28, gain: base * 0.52, delay: 0.1 });
          this.playTone(ctx, { type: 'sine', freqStart: 987.77, duration: 0.32, gain: base * 0.42, delay: 0.15 });
          break;
        case 'position-close-loss':
          this.playTone(ctx, { type: 'triangle', freqStart: 210, freqEnd: 120, duration: 0.2, gain: base * 0.65 });
          break;
        case 'tp-hit':
          this.playTone(ctx, { type: 'sine', freqStart: 587.33, duration: 0.12, gain: base * 0.58, delay: 0 });
          this.playTone(ctx, { type: 'sine', freqStart: 783.99, duration: 0.14, gain: base * 0.56, delay: 0.06 });
          this.playTone(ctx, { type: 'sine', freqStart: 1046.5, duration: 0.24, gain: base * 0.52, delay: 0.12 });
          break;
        case 'sl-hit':
          this.playTone(ctx, { type: 'triangle', freqStart: 311.13, freqEnd: 207.65, duration: 0.21, gain: base * 0.6 });
          break;
        case 'alert-trigger':
          this.playTone(ctx, { type: 'sine', freqStart: 880, duration: 0.11, gain: base * 0.62, delay: 0 });
          this.playTone(ctx, { type: 'sine', freqStart: 1174.66, duration: 0.16, gain: base * 0.58, delay: 0.12 });
          break;
        case 'liquidation-alert':
          this.playTone(ctx, { type: 'square', freqStart: 660, duration: 0.075, gain: base * 0.22, delay: 0 });
          this.playTone(ctx, { type: 'square', freqStart: 520, duration: 0.075, gain: base * 0.22, delay: 0.09 });
          this.playTone(ctx, { type: 'square', freqStart: 660, duration: 0.12, gain: base * 0.24, delay: 0.18 });
          break;
      }
    } catch {
      // Ignore oscillator failures
    }
  }
}

export const skinAudioEngine = new SkinAudioEngine();
