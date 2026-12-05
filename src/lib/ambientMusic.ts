export type AmbientTrackId = 'off' | 'piano' | 'lofi' | 'musicbox' | 'rain';

export interface AmbientTrackOption {
  id: AmbientTrackId;
  label: string;
  subtitle: string;
}

export const AMBIENT_TRACKS: AmbientTrackOption[] = [
  { id: 'off', label: 'Mati', subtitle: 'Tanpa musik latar' },
  { id: 'piano', label: 'Piano Senja', subtitle: 'Arpeggio piano lembut & hangat' },
  { id: 'lofi', label: 'Lofi Santai', subtitle: 'Akord rhodes tenang & rileks' },
  { id: 'musicbox', label: 'Kotak Musik', subtitle: 'Melodi celesta manis & nostalgia' },
  { id: 'rain', label: 'Hujan & Akustik', subtitle: 'Rintik hujan halus & pad hangat' },
];

class AmbientMusicEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private timerId: number | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;
  private noiseGain: GainNode | null = null;
  private cachedPinkNoiseBuffer: AudioBuffer | null = null;
  private currentTrack: AmbientTrackId = 'off';
  private volume = 0.35;
  private muted = false;
  private step = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.08);
    }
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.08);
    }
  }

  public playPageFlipSound() {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const duration = 0.14;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const env = Math.sin((i / bufferSize) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env * 0.14;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1600, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(650, ctx.currentTime + duration);
    const gain = ctx.createGain();
    gain.gain.value = 0.55;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain ?? ctx.destination);
    src.start();
  }

  private playTone(freq: number, duration: number, type: OscillatorType, gainPeak: number, detune = 0) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.detune.setValueAtTime(detune, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(type === 'sine' ? 2400 : 1100, now);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gainPeak, now + 0.045);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    osc.start(now);
    osc.stop(now + duration + 0.05);
  }

  private startPinkRainNoise() {
    if (!this.ctx || !this.masterGain) return;
    if (!this.cachedPinkNoiseBuffer || this.cachedPinkNoiseBuffer.sampleRate !== this.ctx.sampleRate) {
      const sampleRate = this.ctx.sampleRate;
      const length = sampleRate * 3;
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const out = buffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.025;
        b6 = white * 0.115926;
      }
      this.cachedPinkNoiseBuffer = buffer;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = this.cachedPinkNoiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1200;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.45;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start();
    this.noiseSource = src;
    this.noiseFilter = filter;
    this.noiseGain = gain;
  }

  public start(track: AmbientTrackId) {
    this.stop();
    this.currentTrack = track;
    if (track === 'off') return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    this.step = 0;

    if (track === 'piano') {
      // Warm Fmaj7 -> Dm7 -> Bbmaj7 -> C9 arpeggios
      const chords = [
        [174.61, 220.0, 261.63, 329.63, 440.0],
        [146.83, 220.0, 261.63, 349.23, 392.0],
        [116.54, 174.61, 220.0, 293.66, 349.23],
        [130.81, 196.0, 246.94, 293.66, 329.63],
      ];
      const tick = () => {
        const chord = chords[Math.floor(this.step / 8) % chords.length];
        const note = chord[this.step % chord.length];
        this.playTone(note, 2.3, 'triangle', 0.16);
        if (this.step % 4 === 0) {
          this.playTone(chord[0] * 0.5, 3.2, 'sine', 0.14);
        }
        this.step++;
      };
      tick();
      this.timerId = window.setInterval(tick, 640);
    } else if (track === 'lofi') {
      const chords = [
        [196.0, 246.94, 293.66, 369.99],
        [164.81, 196.0, 246.94, 293.66],
        [130.81, 164.81, 196.0, 246.94],
        [146.83, 196.0, 220.0, 261.63],
      ];
      const tick = () => {
        const chord = chords[this.step % chords.length];
        chord.forEach((f, idx) => {
          this.playTone(f, 3.6, 'sine', 0.09, (idx - 1.5) * 4);
        });
        this.step++;
      };
      tick();
      this.timerId = window.setInterval(tick, 2400);
    } else if (track === 'musicbox') {
      const melody = [523.25, 659.25, 783.99, 987.77, 783.99, 659.25, 587.33, 698.46, 880.0, 698.46, 587.33, 523.25];
      const tick = () => {
        const f = melody[this.step % melody.length];
        this.playTone(f, 1.9, 'sine', 0.11);
        this.playTone(f * 2, 0.85, 'sine', 0.035);
        this.step++;
      };
      tick();
      this.timerId = window.setInterval(tick, 540);
    } else if (track === 'rain') {
      this.startPinkRainNoise();
      const chords = [
        [164.81, 246.94, 329.63],
        [146.83, 220.0, 293.66],
        [130.81, 196.0, 261.63],
      ];
      const tick = () => {
        const chord = chords[this.step % chords.length];
        chord.forEach((f) => this.playTone(f, 4.4, 'sine', 0.08));
        this.step++;
      };
      tick();
      this.timerId = window.setInterval(tick, 3200);
    }
  }

  public stop() {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.noiseSource) {
      try {
        this.noiseSource.stop();
        this.noiseSource.disconnect();
      } catch {
        // ignore
      }
      this.noiseSource = null;
    }
    if (this.noiseFilter) {
      try {
        this.noiseFilter.disconnect();
      } catch {
        // ignore
      }
      this.noiseFilter = null;
    }
    if (this.noiseGain) {
      try {
        this.noiseGain.disconnect();
      } catch {
        // ignore
      }
      this.noiseGain = null;
    }
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
    this.currentTrack = 'off';
  }

  public getTrack(): AmbientTrackId {
    return this.currentTrack;
  }
}

export const ambientMusic = new AmbientMusicEngine();
