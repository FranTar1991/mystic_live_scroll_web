/**
 * Spotify-Friendly Web Audio API Controller
 * - Uses 100% Web Audio API (AudioContext + AudioBufferSourceNode) with ZERO HTML <audio> elements
 * - Sets navigator.audioSession.type = "ambient" (iOS Safari 17+) so background music (Spotify / Apple Music)
 *   NEVER pauses when pencil ASMR, paper slide, or round reset sounds play!
 * - Soft 3% default pencil ASMR volume
 * - Single-channel sequential SFX playback (zero overlapping clips)
 */

const SOUND_URLS = {
  pencil: "./assets/pencil-asmr.wav",
  writing: "./assets/writing-name-asmr.wav",
  paperRemove: "./assets/paper-remove.mp3",
  calloutReset: "./assets/callout-reset.m4a",
  fanfare: "./assets/tier-fanfare.mp3"
};

export class AudioController {
  constructor() {
    this.ctx = null;
    this.unlocked = false;
    this.pencilVolume = 0.16; // Soft, clearly audible Web Audio pencil ASMR alongside Spotify
    this.sfxVolume = 0.65;

    /** @type {Map<string, AudioBuffer>} */
    this.bufferCache = new Map();
    /** @type {Map<string, Promise<AudioBuffer|null>>} */
    this.pendingLoads = new Map();

    // Active looping drawing node
    this.activeLoopMode = null;
    this.activeLoopSource = null;
    this.activeLoopGain = null;

    // Single-channel sequential SFX queue
    this.activeSfxSource = null;
    this.sfxQueue = [];
  }

  unlock() {
    if (!this.ctx) {
      // Request ambient audio mixing on iOS Safari so Spotify keeps playing
      try {
        if ("audioSession" in navigator && navigator.audioSession) {
          navigator.audioSession.type = "ambient";
        }
      } catch {
        // Ignore if unsupported
      }

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }

    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }

    // Play a 1-sample silent buffer synchronously inside the tap gesture to reliably unlock iOS Safari Web Audio
    if (this.ctx) {
      try {
        const silentBuf = this.ctx.createBuffer(1, 1, 22050);
        const silentSrc = this.ctx.createBufferSource();
        silentSrc.buffer = silentBuf;
        silentSrc.connect(this.ctx.destination);
        silentSrc.start(0);
      } catch {
        // ignore
      }
    }

    if (!this.unlocked) {
      this.unlocked = true;
      this._loadBuffer("pencil");
      this._loadBuffer("writing");
      this._loadBuffer("paperRemove");
    }
  }

  async _loadBuffer(key) {
    if (!this.ctx) return null;
    if (this.bufferCache.has(key)) return this.bufferCache.get(key);
    if (this.pendingLoads.has(key)) return this.pendingLoads.get(key);

    const url = SOUND_URLS[key];
    if (!url) return null;

    const promise = fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((arr) => (arr && this.ctx ? this.ctx.decodeAudioData(arr) : null))
      .then((buf) => {
        if (buf) this.bufferCache.set(key, buf);
        this.pendingLoads.delete(key);
        return buf || null;
      })
      .catch(() => {
        this.pendingLoads.delete(key);
        return null;
      });

    this.pendingLoads.set(key, promise);
    return promise;
  }

  startDrawingLoop() {
    if (!this.unlocked || !this.ctx) return;
    const key = "pencil";
    // Already running — return immediately without cancelling/resetting gain automation!
    if (this.activeLoopSource) return;

    this.activeLoopMode = key;
    const cached = this.bufferCache.get(key);
    if (cached) {
      this._beginLoopNode(key, cached);
    } else {
      this._loadBuffer(key).then((buf) => {
        if (buf && this.activeLoopMode === key && !this.activeLoopSource) {
          this._beginLoopNode(key, buf);
        }
      });
    }
  }

  _beginLoopNode(key, buffer) {
    if (!this.ctx || this.activeLoopMode !== key || this.activeLoopSource) return;
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    try {
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const gain = this.ctx.createGain();
      gain.gain.value = this.pencilVolume;

      source.connect(gain);
      gain.connect(this.ctx.destination);
      source.start(0);

      this.activeLoopSource = source;
      this.activeLoopGain = gain;
    } catch {
      // Ignore Web Audio start errors
    }
  }

  stopDrawingLoop() {
    this.activeLoopMode = null;
    if (this.activeLoopGain && this.ctx) {
      try {
        const now = this.ctx.currentTime;
        this.activeLoopGain.gain.cancelScheduledValues(now);
        this.activeLoopGain.gain.setTargetAtTime(0.0001, now, 0.06);
      } catch {
        // ignore
      }
    }
    const srcToStop = this.activeLoopSource;
    const gainToDisc = this.activeLoopGain;
    this.activeLoopSource = null;
    this.activeLoopGain = null;
    if (srcToStop) {
      window.setTimeout(() => {
        try {
          srcToStop.stop();
          srcToStop.disconnect();
          if (gainToDisc) gainToDisc.disconnect();
        } catch {
          // ignore
        }
      }, 220);
    }
  }

  playSfx(name, volumeScale = 1.0, { interrupt = false } = {}) {
    if (!this.unlocked || !this.ctx || !SOUND_URLS[name]) return;

    // Paper-remove is brief foley; play directly via Web Audio without blocking other SFX
    if (name === "paperRemove") {
      this._loadBuffer(name).then((buf) => {
        if (!buf || !this.ctx) return;
        this._playOneShotBuffer(buf, volumeScale);
      });
      return;
    }

    if (interrupt) {
      this._stopActiveSfx();
      this.sfxQueue = [];
    } else if (this.sfxQueue.length >= 2) {
      this.sfxQueue.shift();
    }

    this.sfxQueue.push({ name, volumeScale });
    if (!this.activeSfxSource) {
      this._drainSfxQueue();
    }
  }

  _playOneShotBuffer(buffer, volumeScale) {
    if (!this.ctx) return;
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    try {
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      const gain = this.ctx.createGain();
      gain.gain.value = Math.max(0, Math.min(1, this.sfxVolume * volumeScale));
      source.connect(gain);
      gain.connect(this.ctx.destination);
      source.start(0);
    } catch {
      // ignore
    }
  }

  _stopActiveSfx() {
    if (this.activeSfxSource) {
      try {
        this.activeSfxSource.onended = null;
        this.activeSfxSource.stop();
        this.activeSfxSource.disconnect();
      } catch {
        // ignore
      }
      this.activeSfxSource = null;
    }
  }

  _drainSfxQueue() {
    if (this.activeSfxSource || this.sfxQueue.length === 0 || !this.ctx) return;
    const next = this.sfxQueue.shift();

    this._loadBuffer(next.name).then((buf) => {
      if (!buf || !this.ctx) {
        this._drainSfxQueue();
        return;
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      try {
        const source = this.ctx.createBufferSource();
        source.buffer = buf;
        const gain = this.ctx.createGain();
        gain.gain.value = Math.max(0, Math.min(1, this.sfxVolume * next.volumeScale));
        source.connect(gain);
        gain.connect(this.ctx.destination);
        this.activeSfxSource = source;
        source.onended = () => {
          if (this.activeSfxSource === source) {
            this.activeSfxSource = null;
            this._drainSfxQueue();
          }
        };
        source.start(0);
      } catch {
        this.activeSfxSource = null;
        this._drainSfxQueue();
      }
    });
  }

  /**
   * Gift explosion & voice callout sounds remain muted per user request.
   */
  playDrawStartSound() {}

  /* =========================================================
     INSECT SURVIVAL: PURE WEB AUDIO SYNTH SFX (SPOTIFY-SAFE)
     ========================================================= */
  _getNoiseBuffer() {
    if (this._noiseBuf || !this.ctx) return this._noiseBuf;
    const sampleRate = this.ctx.sampleRate || 44100;
    const len = Math.floor(sampleRate * 0.25);
    const buf = this.ctx.createBuffer(1, len, sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this._noiseBuf = buf;
    return buf;
  }

  /**
   * Crisp slap/thud when hitting a surviving insect (-10 pts).
   */
  playInsectHit() {
    if (!this.unlocked || !this.ctx) return;
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(65, now + 0.055);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.065);
    } catch {
      // ignore
    }
  }

  /**
   * Realistic crunchy + wet squash sound when an insect is eliminated.
   */
  playInsectSquash() {
    if (!this.unlocked || !this.ctx) return;
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    try {
      const now = this.ctx.currentTime;

      // 1. Chitin shell crunch (bandpass-filtered noise burst)
      const noiseBuf = this._getNoiseBuffer();
      if (noiseBuf) {
        const src = this.ctx.createBufferSource();
        src.buffer = noiseBuf;
        const filter = this.ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(1650, now);
        filter.frequency.exponentialRampToValueAtTime(420, now + 0.14);
        filter.Q.value = 1.4;

        const nGain = this.ctx.createGain();
        nGain.gain.setValueAtTime(0.32, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

        src.connect(filter);
        filter.connect(nGain);
        nGain.connect(this.ctx.destination);
        src.start(now);
        src.stop(now + 0.16);
      }

      // 2. Wet low-mid squelch drop
      const osc = this.ctx.createOscillator();
      const oGain = this.ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.13);
      oGain.gain.setValueAtTime(0.18, now);
      oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

      const lp = this.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(650, now);

      osc.connect(lp);
      lp.connect(oGain);
      oGain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.15);
    } catch {
      // ignore
    }
  }

  /**
   * Subtle organic skittering / crawling rustle while insects move on screen.
   */
  playInsectScurry(intensity = 0.5) {
    if (!this.unlocked || !this.ctx) return;
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    try {
      const noiseBuf = this._getNoiseBuffer();
      if (!noiseBuf) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = noiseBuf;

      const hp = this.ctx.createBiquadFilter();
      hp.type = "bandpass";
      hp.frequency.setValueAtTime(2800 + Math.random() * 1400, now);
      hp.Q.value = 3.2;

      const vol = Math.max(0.015, Math.min(0.065, 0.025 + intensity * 0.04));
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);

      src.connect(hp);
      hp.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(now, Math.random() * 0.1, 0.07);
    } catch {
      // ignore
    }
  }
}
