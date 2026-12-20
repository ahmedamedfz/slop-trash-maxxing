type AudioContextConstructor = typeof AudioContext;

function getAudioContextClass(): AudioContextConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = globalThis as unknown as {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export class GameAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private listenersAttached = false;

  constructor() {
    this.attachUnlockListeners();
  }

  private attachUnlockListeners(): void {
    if (this.listenersAttached || typeof window === 'undefined') return;
    this.listenersAttached = true;

    const handleFirstGesture = () => {
      this.unlock();
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };

    window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
    window.addEventListener('keydown', handleFirstGesture, { passive: true });
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const Ctor = getAudioContextClass();
      if (!Ctor) return null;
      try {
        this.ctx = new Ctor();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Ignore autoplay policy rejection until user gesture
      });
    }
    return this.ctx;
  }

  public unlock(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Silent fallback
      });
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    type: OscillatorType,
    volume: number,
    delaySec = 0,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime + delaySec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + durationSec);
      }

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.015, durationSec * 0.2));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    } catch {
      // Never crash gameplay on audio failure
    }
  }

  /** Crisp upward pop when picking up trash. */
  public playPickup(): void {
    this.playTone(420, 780, 0.09, 'sine', 0.14);
    this.playTone(680, 960, 0.06, 'triangle', 0.08, 0.03);
  }

  /** Bright double coin/register ching when selling at Lapak Loak or machine payout. */
  public playSell(): void {
    this.playTone(987.77, 1046.5, 0.1, 'triangle', 0.14, 0);
    this.playTone(1318.51, 1567.98, 0.22, 'sine', 0.16, 0.07);
  }

  /** Comedic low buzz / thud on pickup rejection or sharp injury. */
  public playReject(): void {
    this.playTone(190, 110, 0.16, 'sawtooth', 0.11, 0);
    this.playTone(130, 85, 0.14, 'square', 0.07, 0.07);
  }

  /** Triumphant ascending triad when purchasing an upgrade or building a machine. */
  public playUpgrade(): void {
    this.playTone(523.25, 523.25, 0.1, 'triangle', 0.13, 0);
    this.playTone(659.25, 659.25, 0.1, 'triangle', 0.13, 0.07);
    this.playTone(783.99, 1046.5, 0.22, 'sine', 0.16, 0.14);
  }

  /** Deep satirical two-tone Indonesian orange garbage truck air-horn. */
  public playTruckHorn(): void {
    this.playTone(215, 208, 0.22, 'sawtooth', 0.09, 0);
    this.playTone(272, 264, 0.22, 'sawtooth', 0.07, 0);
    this.playTone(215, 205, 0.34, 'sawtooth', 0.09, 0.28);
    this.playTone(272, 260, 0.34, 'sawtooth', 0.07, 0.28);
  }

  /** Celebratory chord fanfare for TPA milestones. */
  public playMilestone(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this.playTone(freq, freq * 1.01, 0.32, 'triangle', 0.13, idx * 0.08);
    });
  }

  /** Comedic squeak-pump foley for manual [E] nguli effort on active stations. */
  public playNguliPump(): void {
    this.playTone(180, 340, 0.09, 'sawtooth', 0.09, 0);
    this.playTone(260, 145, 0.11, 'triangle', 0.08, 0.08);
  }

  /** Sharp double-pea Mandor whistle ([V]) to wake slacking workers & boost speed. */
  public playMandorWhistle(): void {
    this.playTone(2480, 2720, 0.14, 'sine', 0.14, 0);
    this.playTone(2640, 2420, 0.12, 'triangle', 0.09, 0.04);
    this.playTone(2520, 2860, 0.22, 'sine', 0.15, 0.18);
  }
}

export const gameAudio = new GameAudio();

export const playPickup = () => gameAudio.playPickup();
export const playSell = () => gameAudio.playSell();
export const playReject = () => gameAudio.playReject();
export const playUpgrade = () => gameAudio.playUpgrade();
export const playTruckHorn = () => gameAudio.playTruckHorn();
export const playMilestone = () => gameAudio.playMilestone();
export const playNguliPump = () => gameAudio.playNguliPump();
export const playMandorWhistle = () => gameAudio.playMandorWhistle();
export const setMuted = (muted: boolean) => gameAudio.setMuted(muted);
export const isMuted = () => gameAudio.isMuted();
export const unlockAudio = () => gameAudio.unlock();
