// The soundtrack, vehicle and event cues meet at the same live/recording mix.
import {clamp, sectorAt} from './physics.mjs';

const BEAT = 60 / 125;
const MUSIC_BARS = 32;
const vehicleKeys = [
  'gear', 'wallHits', 'driftActive', 'driftCount', 'earnedStock', 'miniCount',
  'nitroCount', 'padHits', 'airBoosts', 'cleanLandings', 'wastedMini', 'lastMiniInput', 'lastNitroInput', 'lap'
];

// Short motifs in the key of the score. Pitches are MIDI notes.
const signals = {
  countdown: [76], go: [88], lap: [73, 78], finish: [66, 69, 73, 78],
  crash: [43, 36], respawn: [69, 78], pause: [69, 64], resume: [64, 69], restart: [61], select: [78],
  driftReady: [78, 81], stock: [81, 85], expired: [57, 54], unavailable: [50],
  WW: [73, 78], CW: [69, 76], CWW: [69, 73, 80], 'BEST CWW': [69, 73, 80, 85], WCW: [78, 73, 81]
};

export class RaceAudio {
  constructor(live, unlockButton, levels) {
    this.live = live;
    this.unlockButton = unlockButton;
    this.ctx = null;
    this.capture = null;
    this.voices = new Set();
    this.previous = {};
    this.lastCountdown = null;
    this.driving = false;
    this.monitorPlaying = false;
    try {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) {
        unlockButton.hidden = true;
        return;
      }
      const c = this.ctx = new Context();
      this.mix = c.createGain();
      this.direct = c.createGain();
      this.mix.connect(this.direct).connect(c.destination);
      this.capture = c.createMediaStreamDestination?.();
      if (this.capture) {
        this.mix.connect(this.capture);
        live.srcObject = this.capture.stream;
        live.playsInline = true;
        live.autoplay = false;
        live.addEventListener('playing', () => { this.monitorPlaying = true; this.status(); });
        for (const event of ['pause', 'ended', 'error', 'waiting', 'stalled']) {
          live.addEventListener(event, () => { this.monitorPlaying = false; this.status(); });
        }
      }

      this.musicGain = c.createGain();
      this.musicGain.connect(this.mix);
      this.vehicleGain = c.createGain();
      this.vehicleGain.gain.value = 0;
      this.vehicleGain.connect(this.mix);
      this.setLevels(levels);
      this.buildVehicle();
      this.loadMusic();
      c.addEventListener('statechange', () => this.status());
      unlockButton.addEventListener('click', () => this.unlock());
      window.addEventListener('pageshow', () => this.recover());
      document.addEventListener('visibilitychange', () => { if (!document.hidden) this.recover(); });
      this.status();
    } catch (e) {
      console.warn('Audio unavailable', e);
      this.ctx?.close().catch(() => {});
      this.ctx = this.capture = null;
      unlockButton.hidden = true;
    }
  }

  async loadMusic() {
    if (this.musicSource || this.loadingMusic) return;
    this.loadingMusic = true;
    try {
      const response = await fetch(new URL('./neon-rush.mp3', import.meta.url));
      if (!response.ok) throw Error('HTTP ' + response.status);
      const buffer = await this.ctx.decodeAudioData(await response.arrayBuffer());
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      // The file has one wrapped beat at each end to keep codec padding outside the loop.
      source.loopStart = BEAT;
      source.loopEnd = BEAT + MUSIC_BARS * 4 * BEAT;
      source.connect(this.musicGain);
      source.start(this.ctx.currentTime, source.loopStart);
      this.musicSource = source;
    } catch (e) {
      console.warn('Soundtrack unavailable', e);
    } finally {
      this.loadingMusic = false;
    }
  }

  setLevels({volume, musicVolume}) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.mix.gain.setTargetAtTime(volume * .72, now, .015);
    this.musicGain.gain.setTargetAtTime(musicVolume * .82, now, .015);
  }

  status() {
    if (!this.ctx) return;
    const running = this.ctx.state === 'running';
    this.unlockButton.hidden = running;
    this.direct.gain.value = running && this.monitorPlaying ? 0 : 1;
  }

  unlock() {
    if (!this.ctx) return;
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
    this.recover();
    if (this.capture && this.live.paused) {
      try { this.live.play()?.catch(() => this.status()); } catch { this.status(); }
    }
    this.loadMusic();
  }

  recover() {
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  buildVehicle() {
    const c = this.ctx;
    const oscillator = (type, level) => {
      const osc = c.createOscillator(), gain = c.createGain();
      osc.type = type;
      osc.frequency.value = 40;
      gain.gain.value = level;
      osc.connect(gain);
      osc.start();
      return {osc, gain};
    };
    this.low = oscillator('triangle', .38);
    this.high = oscillator('sawtooth', .19);
    this.harmonic = oscillator('square', .07);
    this.motor = c.createBiquadFilter();
    this.motor.type = 'lowpass';
    this.motor.frequency.value = 400;
    this.motor.Q.value = 1.2;
    for (const voice of [this.low, this.high, this.harmonic]) voice.gain.connect(this.motor);
    this.motor.connect(this.vehicleGain);

    this.noiseBuffer = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const samples = this.noiseBuffer.getChannelData(0);
    let previous = 0;
    for (let i = 0; i < samples.length; i++) {
      previous = previous * .62 + (Math.random() * 2 - 1) * .38;
      samples[i] = previous;
    }
    const noise = c.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    noise.start();
    const channel = (type, frequency, q) => {
      const filter = c.createBiquadFilter(), gain = c.createGain();
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      gain.gain.value = 0;
      noise.connect(filter).connect(gain).connect(this.vehicleGain);
      return {filter, gain};
    };
    this.wind = channel('lowpass', 800, .5);
    this.tires = channel('bandpass', 1550, 3.1);
    this.nitro = channel('highpass', 900, .4);
    this.gravel = channel('lowpass', 270, .9);
    this.squeal = oscillator('triangle', 0);
    this.squeal.gain.connect(this.vehicleGain);

    const echo = c.createDelay(.2), reflection = c.createBiquadFilter();
    echo.delayTime.value = .096;
    reflection.type = 'lowpass';
    reflection.frequency.value = 2400;
    this.tunnel = c.createGain();
    this.tunnel.gain.value = 0;
    this.motor.connect(echo);
    this.tires.gain.connect(echo);
    echo.connect(reflection).connect(this.tunnel).connect(this.vehicleGain);
  }

  update(car, active) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const target = (param, value, time = .055) => param.setTargetAtTime(value, now, time);
    if (active !== this.driving) {
      this.driving = active;
      target(this.vehicleGain.gain, active ? .53 : 0, .025);
    }
    if (!active) return;
    const base = car.rpm / 30, airflow = clamp(car.speed / 68, 0, 1);
    const boost = clamp(Math.max(car.boostPower, car.padRemaining > 0 ? .45 : 0, car.airRemaining > 0 || car.landingRemaining > 0 ? .58 : 0), 0, 1.3);
    const braking = car.brake * clamp(car.speed / 22, 0, 1);
    const scrub = car.airborne ? 0 : clamp(car.smoke + braking * .62, 0, 1);
    target(this.low.osc.frequency, base * .5);
    target(this.high.osc.frequency, base);
    target(this.harmonic.osc.frequency, base * 2.01);
    target(this.motor.frequency, 170 + car.rpm * .108 + car.throttle * 240);
    target(this.high.gain.gain, .10 + car.throttle * .16);
    target(this.wind.filter.frequency, 360 + car.speed * 36 + boost * 460, .10);
    target(this.wind.gain.gain, airflow ** 1.5 * (.30 + boost * .07), .11);
    target(this.tires.gain.gain, scrub * .46);
    target(this.tires.filter.frequency, 1350 + car.speed * 12 - braking * 620);
    target(this.squeal.osc.frequency, 750 + car.speed * 8 + Math.sin(car.time * 12) * 35);
    target(this.squeal.gain.gain, scrub * .075);
    target(this.gravel.filter.frequency, 160 + car.speed * 5);
    target(this.gravel.gain.gain, car.offroad ? .9 * Math.sqrt(airflow) : 0);
    target(this.nitro.gain.gain, boost * (.19 + .15 * airflow), .075);
    target(this.nitro.filter.frequency, 850 + car.speed * 12, .10);
    target(this.tunnel.gain, sectorAt(car.s, car.track.length).id === 'tunnel' ? .46 : 0, .11);
  }

  // Read edges after each physics step so a short press between rendered frames is audible.
  step(car, laps, command, manual) {
    const prev = this.previous;
    if (this.ctx?.state === 'running') {
      if (car.gear !== prev.gear) {
        this.tone('triangle', car.gear > prev.gear ? 120 : 175, 58, .085, .09);
        this.burst('highpass', 1200, .055, .17);
      }
      if (car.padHits > prev.padHits) this.tone('sine', 420, 870, .19, .095);
      if (car.airBoosts > prev.airBoosts) this.burst('highpass', 1900, .30, .32);
      if (car.cleanLandings > prev.cleanLandings) this.tone('triangle', 92, 180, .13, .10);
      if (car.wallHits > prev.wallHits) {
        this.tone('triangle', 104, 31, .23, .14 + car.wallImpact * .22);
        this.burst('bandpass', 850 + 1200 * car.wallImpact, .19, .32 + car.wallImpact * .55);
      }
      if (car.driftActive && !prev.driftActive) this.burst('bandpass', 1900, .11, .34);
      if (command.allowBoost && car.driftCount > prev.driftCount) this.cue('driftReady', .068);
      if (command.allowBoost && car.earnedStock > prev.earnedStock) this.cue('stock', .095);
      if (car.nitroCount > prev.nitroCount) {
        this.tone('sine', 135, 460, .32, .17);
        this.burst('highpass', 1150, .35, .59);
      }
      if (car.miniCount > prev.miniCount) {
        this.tone('sine', 365, 840, .15, .12);
        if (signals[car.combo]) this.cue(car.combo, .095, .075);
      }
      if (command.allowBoost && car.wastedMini > prev.wastedMini && car.miniWindow === 0 && car.wallHits === prev.wallHits && !car.driftActive) {
        this.cue('expired', .046);
      }
      if (manual && ((command.mini && !prev.lastMiniInput && car.miniCount === prev.miniCount && car.airBoosts === prev.airBoosts) ||
                     (command.boost && !prev.lastNitroInput && car.nitroCount === prev.nitroCount))) {
        this.cue('unavailable', .07);
      }
      if (car.lap > prev.lap) {
        if (car.lap >= laps) this.cue('finish', .19, .13, .30);
        else this.cue('lap', .16, .11, .22);
      }
    }
    this.remember(car);
  }

  remember(car) {
    for (const key of vehicleKeys) this.previous[key] = car[key];
  }

  countdown(digit) {
    if (this.ctx?.state !== 'running' || digit === this.lastCountdown) return;
    this.lastCountdown = digit;
    if (digit === 0) this.cue('go', .19, 0, .32);
    else this.cue('countdown', .15, 0, .12);
  }

  cue(name, level = .08, spacing = .066, duration = .13) {
    if (this.ctx?.state !== 'running') return;
    signals[name].forEach((note, index) => {
      const hz = 440 * 2 ** ((note - 69) / 12);
      this.tone('triangle', hz, hz, duration, level, index * spacing);
    });
  }

  tone(type, from, to, duration, level, delay = 0) {
    const c = this.ctx, now = c.currentTime + delay;
    const osc = c.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, now);
    osc.frequency.exponentialRampToValueAtTime(to, now + duration * .75);
    this.playVoice(osc, osc, now, duration, level);
  }

  burst(type, hz, duration, level) {
    const c = this.ctx, source = c.createBufferSource(), filter = c.createBiquadFilter();
    source.buffer = this.noiseBuffer;
    filter.type = type;
    filter.frequency.value = hz;
    filter.Q.value = .85;
    source.connect(filter);
    this.playVoice(source, filter, c.currentTime, duration, level);
  }

  playVoice(source, output, when, duration, level) {
    const gain = this.ctx.createGain(), end = when + duration;
    gain.gain.value = 0;
    gain.gain.setValueAtTime(.0001, when);
    gain.gain.linearRampToValueAtTime(level, when + .008);
    gain.gain.exponentialRampToValueAtTime(.0001, end);
    output.connect(gain).connect(this.mix);
    const voice = {source, gain};
    this.voices.add(voice);
    source.onended = () => {
      source.disconnect();
      if (output !== source) output.disconnect();
      gain.disconnect();
      this.voices.delete(voice);
    };
    source.start(when);
    source.stop(end + .005);
  }

  reset(car, countdown = null) {
    this.remember(car);
    this.lastCountdown = countdown;
    if (!this.ctx) return;
    this.update(car, false);
    const now = this.ctx.currentTime;
    for (const {source, gain} of this.voices) {
      if (gain.gain.cancelAndHoldAtTime) gain.gain.cancelAndHoldAtTime(now);
      else {
        const level = gain.gain.value;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(level, now);
      }
      gain.gain.setTargetAtTime(0, now, .006);
      source.stop(now + .03);
    }
  }
}
