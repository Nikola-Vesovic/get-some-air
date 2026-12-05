export type MusicTrack = 'menu' | 'ground' | 'air';

export type Sfx =
  | 'swipe'
  | 'jump'
  | 'crateHit'
  | 'crateShatter'
  | 'whiff'
  | 'splash'
  | 'squash'
  | 'roar'
  | 'typeKey'
  | 'kodee'
  | 'remaster'
  | 'stumble'
  | 'sonar'
  | 'gatePing'
  | 'merge'
  | 'revert'
  | 'delegate'
  | 'explosion'
  | 'pod'
  | 'core'
  | 'aura'
  | 'turbulence'
  | 'alarm'
  | 'shipped'
  | 'click';

/** Pulse duty cycles of the 8-bit voices: 12.5 % is the thin NES lead, 50 % a plain square. */
type Duty = 0.125 | 0.25 | 0.5;
type ChipWave = Duty | 'triangle';

interface TrackerNote {
  midi: number;
  length: number;
}

const MUTE_KEY = 'g2a.muted';
const LOOKAHEAD = 0.12;
const LOOP_STEPS = 128;
const NOTE_NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
const RISER_ARP = [0, 4, 7, 12];

function noteFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Chords as MIDI note numbers (root first). Both game tracks share this A minor progression.
const CHORDS = [
  [41, 45, 48, 53], // F
  [43, 47, 50, 55], // G
  [40, 44, 47, 52], // E
  [45, 48, 52, 57], // Am
];
const MENU_CHORDS = [
  [45, 48, 52, 57], // Am
  [41, 45, 48, 53], // F
  [48, 52, 55, 60], // C
  [43, 47, 50, 55], // G
];

// The hook of both game tracks, tracker-style: one token per 16th note, '---' holds the note.
const HOOK = parseTracker([
  'C-5 --- --- A-4 --- --- C-5 --- F-5 --- --- --- E-5 --- C-5 ---', // F
  'D-5 --- --- B-4 --- --- D-5 --- G-5 --- --- --- F-5 --- D-5 ---', // G
  'E-5 --- --- B-4 --- --- E-5 --- G#5 --- B-5 --- A-5 --- G#5 ---', // E
  'A-5 --- --- E-5 --- --- C-5 --- A-4 --- --- --- --- --- B-4 ---', // Am
]);

/**
 * Fully procedural Web Audio: music is sequenced with a look-ahead scheduler and every
 * sound effect is synthesised from oscillators and noise (no audio files). The ground stage
 * uses raw 8-bit voices (pulse waves, a triangle and LFSR noise), and both game tracks play
 * the same hook, so the air track sounds like the ground track remastered.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private keepAlive: HTMLAudioElement | null = null;
  private sfxBus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private lfsrNoise: AudioBuffer | null = null;
  private pulseWaves = new Map<Duty, PeriodicWave>();
  private echo: { input: GainNode; delay: DelayNode } | null = null;
  private muted = readMuted();
  private track: MusicTrack | null = null;
  private bpm = 120;
  private step = 0;
  private nextNoteTime = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private intensity = 0;
  private hum: { osc: OscillatorNode[]; gain: GainNode } | null = null;

  get isMuted(): boolean {
    return this.muted;
  }

  /** Must be called from a user gesture (iOS Safari only allows audio after one). */
  unlock(): void {
    this.ignoreSilentSwitch();
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) {
        return;
      }
      const ctx = new AudioCtor();
      this.ctx = ctx;
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.ratio.value = 4;
      compressor.connect(ctx.destination);
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(compressor);
      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = 0.5;
      this.musicBus.connect(this.master);
      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = 0.9;
      this.sfxBus.connect(this.master);
      this.noise = createNoiseBuffer(ctx);
      this.lfsrNoise = createLfsrNoiseBuffer(ctx);
      const silent = ctx.createBufferSource();
      silent.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      silent.connect(ctx.destination);
      silent.start();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      // Storage can be unavailable in private browsing; muting still works for this session.
    }
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.ctx.currentTime, 0.05);
    }
  }

  suspend(): void {
    void this.ctx?.suspend();
    this.keepAlive?.pause();
  }

  resume(): void {
    if (this.ctx?.state === 'suspended') {
      void this.ctx.resume();
    }
    if (this.keepAlive?.paused) {
      void this.keepAlive.play().catch(() => undefined);
    }
  }

  /** For automated playtests (exposed with ?debug=1). */
  debugState(): { state: string; muted: boolean; track: MusicTrack | null } {
    return { state: this.ctx?.state ?? 'none', muted: this.muted, track: this.track };
  }

  /**
   * iPhones mute Web Audio when the ring/silent switch is on. Asking for a "playback" audio
   * session (Safari 16.4+), or on older iOS looping a silent <audio> element, makes the game
   * audible like a video would be.
   */
  private ignoreSilentSwitch(): void {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) {
      try {
        session.type = 'playback';
      } catch {
        // Not allowed here: fall back to the default session.
      }
      return;
    }
    const ios =
      /iP(hone|od|ad)/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (!ios || this.keepAlive) {
      return;
    }
    const audio = new Audio(silentWavUrl());
    audio.loop = true;
    audio.setAttribute('playsinline', '');
    void audio.play().catch(() => undefined);
    this.keepAlive = audio;
  }

  playMusic(track: MusicTrack, bpm?: number): void {
    const ctx = this.ctx;
    if (!ctx) {
      return;
    }
    this.track = track;
    this.bpm = bpm ?? (track === 'ground' ? 112 : track === 'air' ? 122 : 90);
    this.step = 0;
    this.intensity = 0;
    this.nextNoteTime = ctx.currentTime + 0.05;
    const level = track === 'menu' ? 0.32 : track === 'ground' ? 0.62 : 0.5;
    this.musicBus?.gain.setTargetAtTime(level, ctx.currentTime, 0.1);
    if (!this.timer) {
      this.timer = setInterval(() => this.schedule(), 25);
    }
  }

  setTempo(bpm: number): void {
    this.bpm = bpm;
  }

  /** 0–1: layers in arpeggios, hats and a doubled lead as the tension rises. */
  setIntensity(value: number): void {
    this.intensity = value;
  }

  stopMusic(): void {
    this.track = null;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  setHum(on: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) {
      return;
    }
    if (on && !this.hum) {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(0.018, ctx.currentTime, 0.4);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 520;
      filter.connect(gain);
      gain.connect(this.sfxBus);
      const osc = [220, 221.7].map((freq) => {
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.value = freq;
        o.connect(filter);
        o.start();
        return o;
      });
      this.hum = { osc, gain };
    } else if (!on && this.hum) {
      const { osc, gain } = this.hum;
      gain.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
      osc.forEach((o) => o.stop(ctx.currentTime + 0.6));
      this.hum = null;
    }
  }

  /** 8-bit riser: a quickening pulse arpeggio and a noise-channel jet that bloom into a whoosh. */
  takeoffRiser(duration: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) {
      return;
    }
    const t = ctx.currentTime;
    const end = t + duration;
    const arp = this.chipOsc(t, 0.25, duration, 0.012, 5, this.sfxBus);
    for (let time = t, i = 0; time < end; i++) {
      const progress = (time - t) / duration;
      const midi = 48 + Math.floor(progress * 25) + RISER_ARP[i % RISER_ARP.length];
      arp.frequency.setValueAtTime(noteFreq(midi), time);
      time += 0.075 - progress * 0.045;
    }
    const jet = this.noiseSource(this.lfsrNoise);
    frameSweep(jet.playbackRate, 0.06, 1.2, t, duration);
    const jetGain = ctx.createGain();
    jetGain.gain.setValueAtTime(0.01, t);
    jetGain.gain.linearRampToValueAtTime(0.08, end);
    jetGain.gain.linearRampToValueAtTime(0, end + 0.01);
    jet.connect(jetGain).connect(this.sfxBus);
    jet.start(t);
    jet.stop(end + 0.03);
    const whoosh = this.noiseSource();
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 1.4;
    band.frequency.setValueAtTime(320, t);
    band.frequency.exponentialRampToValueAtTime(5200, end);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.4, end);
    g.gain.setValueAtTime(0.0001, end + 0.02);
    whoosh.connect(band).connect(g).connect(this.sfxBus);
    whoosh.start(t);
    whoosh.stop(end + 0.05);
  }

  /** Big wide chord that lands right after the takeoff silence. */
  chordDrop(): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) {
      return;
    }
    const t = ctx.currentTime;
    for (const midi of [41, 53, 57, 60, 64, 67, 72]) {
      for (const detune of [-7, 7]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = noteFreq(midi);
        osc.detune.value = detune;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(5200, t);
        lp.frequency.exponentialRampToValueAtTime(900, t + 2.4);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.045, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 2.8);
        osc.connect(lp).connect(g).connect(this.sfxBus);
        osc.start(t);
        osc.stop(t + 2.9);
      }
    }
    this.kick(t, 1);
  }

  sfx(name: Sfx): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) {
      return;
    }
    const t = ctx.currentTime;
    switch (name) {
      case 'swipe':
        this.chipNoise(t, 0.07, 1, 0.032, 2.6);
        break;
      case 'jump':
        this.chip(t, 0.25, 280, 0.13, 0.055, 840);
        break;
      case 'crateHit':
        this.chip(t, 'triangle', 220, 0.09, 0.16, 70);
        this.chipNoise(t, 0.05, 0.35, 0.08);
        break;
      case 'crateShatter':
        this.chipNoise(t, 0.22, 0.9, 0.06, 0.12);
        this.chip(t + 0.03, 0.5, [1047, 1319, 1568], 0.13, 0.035);
        break;
      case 'whiff':
        this.chipNoise(t, 0.05, 2, 0.031, 1);
        this.chip(t, 0.25, 900, 0.04, 0.014, 450);
        break;
      case 'splash':
        this.chipNoise(t, 0.22, 1.4, 0.039, 0.3);
        [1500, 1150, 1700].forEach((freq, i) =>
          this.chip(t + 0.03 + i * 0.06, 'triangle', freq, 0.05, 0.023, freq / 2),
        );
        this.chip(t + 0.1, 0.5, 784, 0.45, 0.023, 98);
        break;
      case 'squash':
        this.chip(t, 0.25, 600, 0.1, 0.05, 80);
        this.chipNoise(t, 0.13, 0.7, 0.09, 0.1);
        break;
      case 'roar':
        this.growl(t, 0.42);
        break;
      case 'typeKey':
        this.chipNoise(t, 0.015, 1.8, 0.06);
        this.chip(t, 0.5, 1600 + Math.random() * 600, 0.012, 0.02);
        break;
      case 'kodee':
        this.tone(t, 'sine', 320, 0.05, 0.18, 960);
        this.tone(t + 0.06, 'triangle', noteFreq(84), 0.09, 0.13, noteFreq(86));
        this.tone(t + 0.13, 'triangle', noteFreq(89), 0.16, 0.11, noteFreq(91));
        break;
      case 'remaster':
        this.chip(t, 0.125, [65, 69, 72, 77, 81, 84].map(noteFreq), 0.3, 0.05);
        for (const midi of [77, 81, 84]) {
          for (const spread of [1, 1.006]) {
            const from = noteFreq(midi - 12) * spread;
            this.tone(t + 0.1, 'sine', from, 0.55, 0.04, from * 2, 0.3);
          }
        }
        this.tone(t + 0.42, 'triangle', noteFreq(96), 0.2, 0.025);
        break;
      case 'stumble':
        this.tone(t, 'sawtooth', 92, 0.2, 0.22, 70);
        this.noiseBurst(t, 0.12, 'lowpass', 700, 0.3);
        break;
      case 'sonar':
        this.tone(t, 'sine', 1180, 0.5, 0.2, 1160);
        this.tone(t + 0.18, 'sine', 1180, 0.4, 0.07, 1160);
        break;
      case 'gatePing':
        this.tone(t, 'square', 1568, 0.06, 0.06);
        this.tone(t + 0.08, 'square', 2093, 0.08, 0.06);
        break;
      case 'merge':
        [72, 76, 79, 84].forEach((m, i) =>
          this.tone(t + i * 0.035, 'triangle', noteFreq(m), 0.45, 0.13),
        );
        break;
      case 'revert':
        this.tone(t, 'square', 880, 0.06, 0.09);
        this.tone(t + 0.07, 'square', 1320, 0.1, 0.09);
        break;
      case 'delegate':
        this.tone(t, 'triangle', 600, 0.14, 0.16, 1800);
        this.tone(t + 0.09, 'sine', 1800, 0.08, 0.08);
        break;
      case 'explosion':
        this.noiseBurst(t, 0.6, 'lowpass', 1800, 0.5, 200);
        this.tone(t, 'sine', 110, 0.5, 0.5, 40);
        break;
      case 'pod':
        [79, 84, 88].forEach((m, i) => this.tone(t + i * 0.06, 'sine', noteFreq(m), 0.25, 0.12));
        break;
      case 'core':
        this.tone(t, 'sine', 1760, 0.18, 0.1, 2637);
        this.tone(t + 0.05, 'triangle', 2637, 0.2, 0.06);
        break;
      case 'aura':
        [67, 71, 74, 79, 83].forEach((m, i) =>
          this.tone(t + i * 0.05, 'triangle', noteFreq(m), 0.4, 0.08),
        );
        break;
      case 'turbulence':
        this.noiseBurst(t, 0.45, 'lowpass', 500, 0.5, 120);
        this.tone(t, 'sawtooth', 70, 0.35, 0.12, 50);
        break;
      case 'alarm':
        for (let i = 0; i < 3; i++) {
          this.tone(t + i * 0.42, 'sawtooth', 920, 0.36, 0.12, 160);
        }
        break;
      case 'shipped':
        [60, 64, 67, 72, 76, 79, 84].forEach((m, i) =>
          this.tone(t + i * 0.07, 'square', noteFreq(m), 0.3, 0.07),
        );
        [60, 64, 67, 72].forEach((m) => this.tone(t + 0.5, 'triangle', noteFreq(m), 1.4, 0.08));
        break;
      case 'click':
        this.tone(t, 'square', 1200, 0.03, 0.05);
        break;
    }
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || !this.track) {
      return;
    }
    while (this.nextNoteTime < ctx.currentTime + LOOKAHEAD) {
      this.playStep(this.track, this.step, this.nextNoteTime);
      this.nextNoteTime += 60 / this.bpm / 4;
      this.step = (this.step + 1) % LOOP_STEPS;
    }
  }

  private playStep(track: MusicTrack, step: number, time: number): void {
    const sixteenth = 60 / this.bpm / 4;
    if (track === 'ground') {
      this.groundStep(step, time, sixteenth);
    } else if (track === 'air') {
      this.airStep(step, time, sixteenth);
    } else {
      const chord = MENU_CHORDS[Math.floor(step / 16) % 4];
      const s = step % 16;
      if (s === 0) {
        this.pad(time, chord, sixteenth * 16, 0.04);
      }
      if (s % 2 === 0) {
        this.pluck(time, noteFreq(chord[(s / 2) % 4] + 12), sixteenth * 2, 0.03, 'sine');
      }
    }
  }

  /** 8-bit arrangement: pulse lead, triangle bass, noise-channel drums and chip-chord arpeggios. */
  private groundStep(step: number, time: number, sixteenth: number): void {
    const s = step % 16;
    const chord = CHORDS[Math.floor(step / 16) % 4];
    const note = HOOK.get(step % 64);
    const gallop = this.intensity > 0.6;
    const peak = this.intensity > 0.8;
    if (note) {
      const length = note.length * sixteenth - 0.02;
      this.chipLead(time, 0.125, note.midi, length, 0.06);
      if (peak) {
        this.chipLead(time, 0.25, note.midi - 12, length, 0.02);
      }
    }
    if (s % 2 === 0 || (gallop && s % 8 === 7)) {
      const length = gallop && s % 8 >= 6 ? 0.85 : 1.1;
      const bass = this.chipOsc(time, 'triangle', sixteenth * length, 0.07, 1, this.musicBus!);
      // An octave up from a classic bass line, so phone speakers can actually play it.
      bass.frequency.setValueAtTime(noteFreq(chord[0] + 12 + (s % 4 === 0 ? 0 : 12)), time);
    }
    {
      const gain = this.intensity > 0.3 ? 0.022 : 0.013;
      const arp = this.chipOsc(time, 0.25, sixteenth, gain, 0.3, this.musicBus!);
      const tones = chord.slice(0, 3).map((midi) => noteFreq(midi + 24));
      arpeggiate(arp.frequency, tones, time, sixteenth);
    }
    if (s === 0 || s === 8 || (peak && s === 10)) {
      this.chipKick(time);
    }
    if (s === 4 || s === 12) {
      this.chipSnare(time);
    }
    if (s % 4 === 2 || (gallop && s % 2 === 1)) {
      this.chipHat(time, s % 4 === 2 ? 0.017 : 0.01);
    }
  }

  /** Modern arrangement: the hook on a detuned-saw lead over pads, plucks, bass and drums. */
  private airStep(step: number, time: number, sixteenth: number): void {
    const s = step % 16;
    const chord = CHORDS[Math.floor(step / 16) % 4];
    const note = HOOK.get(step % 64);
    const climax = this.intensity > 0.6;
    const withHook = step < 64 || climax;
    if (s % 4 === 0) {
      this.kick(time, 0.8);
    }
    if (s === 4 || s === 12) {
      this.snare(time);
    }
    if (s % 2 === 0 || climax) {
      this.hat(time, s % 2 === 0 ? 0.07 : 0.035);
    }
    if (s % 2 === 0) {
      this.bass(time, noteFreq(chord[0] - 12 + (s % 4 === 2 ? 12 : 0)), sixteenth * 1.8, 700);
    }
    const arpNote = chord[s % 4] + (s >= 8 && !withHook ? 24 : 12);
    this.pluck(time, noteFreq(arpNote), sixteenth * 1.4, 0.05);
    if (s === 0) {
      this.pad(time, chord, sixteenth * 16, 0.035);
    }
    if (note && withHook) {
      this.lead(time, note.midi, note.length * sixteenth, 0.06);
      if (climax) {
        this.lead(time, note.midi + 12, note.length * sixteenth, 0.022);
      }
    }
  }

  private noiseSource(buffer = this.noise): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    return src;
  }

  private tone(
    time: number,
    type: OscillatorType,
    freq: number,
    duration: number,
    gain: number,
    endFreq?: number,
    attack = 0.008,
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, time);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, time + duration);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    osc.connect(g).connect(this.sfxBus!);
    osc.start(time);
    osc.stop(time + duration + 0.02);
  }

  private noiseBurst(
    time: number,
    duration: number,
    filterType: BiquadFilterType,
    freq: number,
    gain: number,
    endFreq?: number,
  ): void {
    const ctx = this.ctx!;
    const src = this.noiseSource();
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, time);
    if (endFreq) {
      filter.frequency.exponentialRampToValueAtTime(endFreq, time + duration);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    src.connect(filter).connect(g).connect(this.sfxBus!);
    src.start(time, Math.random());
    src.stop(time + duration + 0.02);
  }

  private kick(time: number, gain: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(150, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.13);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain * 0.9, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.28);
    osc.connect(g).connect(this.musicBus!);
    osc.start(time);
    osc.stop(time + 0.3);
  }

  private snare(time: number): void {
    const ctx = this.ctx!;
    const src = this.noiseSource();
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1900;
    band.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.16);
    src.connect(band).connect(g).connect(this.musicBus!);
    src.start(time, Math.random());
    src.stop(time + 0.18);
  }

  private hat(time: number, gain: number): void {
    const ctx = this.ctx!;
    const src = this.noiseSource();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);
    src.connect(hp).connect(g).connect(this.musicBus!);
    src.start(time, Math.random());
    src.stop(time + 0.06);
  }

  private bass(time: number, freq: number, duration: number, cutoff: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(cutoff * 1.8, time);
    lp.frequency.exponentialRampToValueAtTime(cutoff, time + duration);
    lp.Q.value = 5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(0.22, time + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    osc.connect(lp).connect(g).connect(this.musicBus!);
    osc.start(time);
    osc.stop(time + duration + 0.02);
  }

  private pluck(
    time: number,
    freq: number,
    duration: number,
    gain: number,
    type: OscillatorType = 'square',
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    osc.connect(lp).connect(g).connect(this.musicBus!);
    osc.start(time);
    osc.stop(time + duration + 0.02);
  }

  private pad(time: number, chord: readonly number[], duration: number, gain: number): void {
    const ctx = this.ctx!;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1300;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + 0.35);
    g.gain.setValueAtTime(gain, time + duration * 0.75);
    g.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    lp.connect(g).connect(this.musicBus!);
    for (const midi of chord) {
      for (const detune of [-8, 8]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = noteFreq(midi + 12);
        osc.detune.value = detune;
        osc.connect(lp);
        osc.start(time);
        osc.stop(time + duration + 0.05);
      }
    }
  }

  /** Modern lead: two detuned saws through an enveloped lowpass, sent to a dotted-8th echo. */
  private lead(time: number, midi: number, duration: number, gain: number): void {
    const ctx = this.ctx!;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 2;
    lp.frequency.setValueAtTime(4800, time);
    lp.frequency.exponentialRampToValueAtTime(1900, time + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + 0.012);
    g.gain.exponentialRampToValueAtTime(gain * 0.7, time + duration);
    g.gain.exponentialRampToValueAtTime(0.0001, time + duration + 0.18);
    lp.connect(g).connect(this.musicBus!);
    g.connect(this.echoInput());
    for (const detune of [-11, 11]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = noteFreq(midi);
      osc.detune.value = detune;
      osc.connect(lp);
      osc.start(time);
      osc.stop(time + duration + 0.2);
    }
  }

  /** Feedback echo for the lead, built once and kept at a dotted 8th of the current tempo. */
  private echoInput(): GainNode {
    const ctx = this.ctx!;
    const delayTime = (60 / this.bpm) * 0.75;
    if (!this.echo) {
      const input = ctx.createGain();
      input.gain.value = 0.3;
      const delay = ctx.createDelay(1.5);
      delay.delayTime.value = delayTime;
      const feedback = ctx.createGain();
      feedback.gain.value = 0.35;
      const damp = ctx.createBiquadFilter();
      damp.type = 'lowpass';
      damp.frequency.value = 2600;
      input.connect(delay).connect(damp).connect(feedback).connect(delay);
      damp.connect(this.musicBus!);
      this.echo = { input, delay };
    }
    this.echo.delay.delayTime.setTargetAtTime(delayTime, ctx.currentTime, 0.05);
    return this.echo.input;
  }

  /** Pulse wave of the given duty cycle with a gentle top-end roll-off; built once and reused. */
  private pulseWave(duty: Duty): PeriodicWave {
    let wave = this.pulseWaves.get(duty);
    if (!wave) {
      const real = new Float32Array(32);
      const imag = new Float32Array(32);
      for (let n = 1; n < 32; n++) {
        const level = 1 / (n * (1 + (n / 12) ** 2));
        real[n] = Math.sin(2 * Math.PI * n * duty) * level;
        imag[n] = (1 - Math.cos(2 * Math.PI * n * duty)) * level;
      }
      wave = this.ctx!.createPeriodicWave(real, imag);
      this.pulseWaves.set(duty, wave);
    }
    return wave;
  }

  /**
   * A raw 8-bit voice (no filters, like a sound chip) whose volume moves linearly from `gain`
   * to `gain * sustain` over the note, then cuts. The caller sets the pitch.
   */
  private chipOsc(
    time: number,
    wave: ChipWave,
    duration: number,
    gain: number,
    sustain: number,
    dest: AudioNode,
  ): OscillatorNode {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    if (wave === 'triangle') {
      osc.type = 'triangle';
    } else {
      osc.setPeriodicWave(this.pulseWave(wave));
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(gain, time + 0.002);
    g.gain.linearRampToValueAtTime(gain * sustain, time + duration);
    g.gain.linearRampToValueAtTime(0, time + duration + 0.006);
    osc.connect(g).connect(dest);
    osc.start(time);
    osc.stop(time + duration + 0.02);
    return osc;
  }

  /** 8-bit sfx voice: a list of frequencies plays as an arpeggio, `endFreq` sweeps per frame. */
  private chip(
    time: number,
    wave: ChipWave,
    freq: number | readonly number[],
    duration: number,
    gain: number,
    endFreq?: number,
  ): void {
    const osc = this.chipOsc(time, wave, duration, gain, 0, this.sfxBus!);
    if (typeof freq !== 'number') {
      arpeggiate(osc.frequency, freq, time, duration);
    } else if (endFreq) {
      frameSweep(osc.frequency, freq, endFreq, time, duration);
    } else {
      osc.frequency.setValueAtTime(freq, time);
    }
  }

  /** Noise-channel burst: `rate` is the 8-bit noise pitch (higher is brighter). */
  private chipNoise(
    time: number,
    duration: number,
    rate: number,
    gain: number,
    endRate?: number,
    dest: AudioNode = this.sfxBus!,
  ): void {
    const ctx = this.ctx!;
    const src = this.noiseSource(this.lfsrNoise);
    if (endRate) {
      frameSweep(src.playbackRate, rate, endRate, time, duration);
    } else {
      src.playbackRate.setValueAtTime(rate, time);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(gain, time + 0.001);
    g.gain.linearRampToValueAtTime(0, time + duration);
    src.connect(g).connect(dest);
    src.start(time, Math.random() * 0.9);
    src.stop(time + duration + 0.02);
  }

  /** Pulse lead note with the delayed, frame-stepped vibrato of 8-bit sound drivers. */
  private chipLead(time: number, duty: Duty, midi: number, duration: number, gain: number): void {
    const osc = this.chipOsc(time, duty, duration, gain, 0.4, this.musicBus!);
    const freq = noteFreq(midi);
    osc.frequency.setValueAtTime(freq, time);
    for (let at = 0.22, i = 0; at < duration; at += 1 / 60, i++) {
      osc.frequency.setValueAtTime(freq * (1 + 0.01 * Math.sin(i * 0.65)), time + at);
    }
  }

  private chipKick(time: number): void {
    const osc = this.chipOsc(time, 'triangle', 0.11, 0.2, 0, this.musicBus!);
    osc.frequency.setValueAtTime(200, time);
    osc.frequency.exponentialRampToValueAtTime(45, time + 0.09);
    this.chipNoise(time, 0.02, 0.6, 0.04, undefined, this.musicBus!);
  }

  private chipSnare(time: number): void {
    const body = this.chipOsc(time, 'triangle', 0.05, 0.045, 0, this.musicBus!);
    frameSweep(body.frequency, 280, 140, time, 0.05);
    this.chipNoise(time, 0.12, 0.45, 0.031, 0.28, this.musicBus!);
  }

  private chipHat(time: number, gain: number): void {
    this.chipNoise(time, 0.03, 1.7, gain, undefined, this.musicBus!);
  }

  /** 8-bit monster roar: a buzzy pulse and a faint screech wobbling per frame over low noise. */
  private growl(time: number, duration: number): void {
    const frames = Math.round(duration * 60);
    const buzz = this.chipOsc(time, 0.125, duration, 0.045, 0.25, this.sfxBus!);
    const screech = this.chipOsc(time + 0.03, 0.25, duration * 0.7, 0.01, 0, this.sfxBus!);
    for (let i = 0; i <= frames; i++) {
      const arc = Math.sin((i / frames) * Math.PI);
      const wobble = i % 2 ? 1.12 : 0.9;
      buzz.frequency.setValueAtTime((62 + arc * 38) * wobble, time + i / 60);
      screech.frequency.setValueAtTime((520 + arc * 260) * wobble, time + 0.03 + i / 60);
    }
    this.chipNoise(time, duration, 0.16, 0.05, 0.07);
  }
}

/** Sets a pitch (or noise rate) once per 60 Hz frame, the way 8-bit sound drivers swept. */
function frameSweep(
  param: AudioParam,
  from: number,
  to: number,
  time: number,
  duration: number,
): void {
  const frames = Math.max(1, Math.round(duration * 60));
  for (let i = 0; i <= frames; i++) {
    param.setValueAtTime(from * Math.pow(to / from, i / frames), time + (i * duration) / frames);
  }
}

/** Steps through `values` evenly over `duration`, like a chip arpeggio. */
function arpeggiate(
  param: AudioParam,
  values: readonly number[],
  time: number,
  duration: number,
): void {
  values.forEach((value, i) => param.setValueAtTime(value, time + (i * duration) / values.length));
}

/** Parses tracker rows into notes keyed by step: 'C-5' or 'G#4' starts a note, '---' holds it. */
function parseTracker(rows: readonly string[]): Map<number, TrackerNote> {
  const notes = new Map<number, TrackerNote>();
  const tokens = rows.flatMap((row) => row.trim().split(/\s+/));
  let current: TrackerNote | undefined;
  tokens.forEach((token, step) => {
    if (token !== '---') {
      const midi = NOTE_NAMES.indexOf(token.slice(0, 2)) + 12 * (Number(token[2]) + 1);
      current = { midi, length: 0 };
      notes.set(step, current);
    }
    if (current) {
      current.length++;
    }
  });
  return notes;
}

/** 1-bit noise from a 15-bit LFSR, like the NES noise channel; playbackRate sets its pitch. */
function createLfsrNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let lfsr = 1;
  for (let i = 0; i < data.length; i++) {
    if (i % 4 === 0) {
      lfsr = (lfsr >> 1) | (((lfsr ^ (lfsr >> 1)) & 1) << 14);
    }
    data[i] = lfsr & 1 ? 0.6 : -0.6;
  }
  return buffer;
}

function createNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

/** A short silent 8-bit mono WAV, looped by an <audio> element to keep iOS in playback mode. */
function silentWavUrl(): string {
  const samples = 4410;
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) =>
    [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 44100, true);
  view.setUint32(28, 44100, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, 'data');
  view.setUint32(40, samples, true);
  bytes.fill(128, 44);
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
}
