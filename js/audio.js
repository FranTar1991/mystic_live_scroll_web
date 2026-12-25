/**
 * Mobile-Friendly Single-Channel Audio Controller (Desktop Standard Mode SFX & Callouts)
 * - Plays ONE SFX / voice callout at a time (strict FIFO queue, max 2 queued) — zero overlapping clips!
 * - Soft 3% default pencil ASMR loop
 * - Zero sound on viewer joins, likes, comments, or ranking changes
 */

const SFX_FILES = {
  giftExplosion: "./assets/gift-explosion.mp3",
  rose: "./assets/rose.wav",
  gift: "./assets/gift.wav",
  legendary: "./assets/legendary.wav",
  fanfare: "./assets/tier-fanfare.mp3",
  superLeyenda: "./assets/super-leyenda.mp3",
  calloutFan: "./assets/callout-fan.m4a",
  calloutVip: "./assets/callout-vip.m4a",
  calloutSuperVip: "./assets/callout-super-vip.m4a",
  calloutLegend: "./assets/callout-legend.m4a",
  calloutReset: "./assets/callout-reset.m4a",
  paperRemove: "./assets/paper-remove.mp3"
};

export class AudioController {
  constructor() {
    this.unlocked = false;
    this.pencilVolume = 0.03; // 3% default per user preference
    this.sfxVolume = 0.58;

    this.pencilAudio = new Audio("./assets/pencil-asmr.wav");
    this.pencilAudio.loop = true;
    this.pencilAudio.volume = this.pencilVolume;
    this.pencilAudio.preload = "auto";

    this.writingAudio = new Audio("./assets/writing-name-asmr.wav");
    this.writingAudio.loop = true;
    this.writingAudio.volume = this.pencilVolume;
    this.writingAudio.preload = "auto";

    this.activeLoop = null;

    // Single-channel sequential SFX/Voice player so sounds NEVER overlap
    this.activeSfx = null;
    this.sfxQueue = [];
  }

  unlock() {
    if (this.unlocked) return;
    this.unlocked = true;
    for (const track of [this.pencilAudio, this.writingAudio]) {
      const prevVol = track.volume;
      track.volume = 0;
      track.play().then(() => {
        track.pause();
        track.currentTime = 0;
        track.volume = prevVol;
      }).catch(() => {
        track.volume = prevVol;
      });
    }
  }

  startDrawingLoop(mode = "sketch") {
    if (!this.unlocked) return;
    const target = mode === "signature" ? this.writingAudio : this.pencilAudio;
    if (this.activeLoop === target && !target.paused) return;

    this.stopDrawingLoop();
    this.activeLoop = target;
    target.volume = this.pencilVolume;
    target.play().catch(() => {});
  }

  stopDrawingLoop() {
    if (this.activeLoop) {
      try {
        this.activeLoop.pause();
      } catch {
        // ignore
      }
      this.activeLoop = null;
    }
  }

  /**
   * Queues a single SFX/voice clip so only ONE sound plays at a time.
   * Paper-remove can play softly without blocking voice callouts.
   */
  playSfx(name, volumeScale = 1.0, { interrupt = false } = {}) {
    if (!this.unlocked) return;
    const src = SFX_FILES[name];
    if (!src) return;

    // Paper swap is a brief foley sound — don't stall or interrupt a voice callout
    if (name === "paperRemove") {
      try {
        const paper = new Audio(src);
        paper.volume = Math.max(0, Math.min(1, this.sfxVolume * volumeScale));
        paper.play().catch(() => {});
      } catch {
        // ignore
      }
      return;
    }

    if (interrupt) {
      this._stopActiveSfx();
      this.sfxQueue = [];
    } else if (this.sfxQueue.length >= 2) {
      // Keep queue bounded so bursts never create a long backlog
      this.sfxQueue.shift();
    }

    this.sfxQueue.push({ src, volumeScale });
    if (!this.activeSfx) {
      this._drainSfxQueue();
    }
  }

  _stopActiveSfx() {
    if (this.activeSfx) {
      try {
        this.activeSfx.onended = null;
        this.activeSfx.onerror = null;
        this.activeSfx.pause();
      } catch {
        // ignore
      }
      this.activeSfx = null;
    }
  }

  _drainSfxQueue() {
    if (this.activeSfx || this.sfxQueue.length === 0) return;
    const next = this.sfxQueue.shift();
    try {
      const clip = new Audio(next.src);
      clip.volume = Math.max(0, Math.min(1, this.sfxVolume * next.volumeScale));
      this.activeSfx = clip;
      const done = () => {
        if (this.activeSfx === clip) {
          this.activeSfx = null;
          this._drainSfxQueue();
        }
      };
      clip.onended = done;
      clip.onerror = done;
      clip.play().catch(done);
    } catch {
      this.activeSfx = null;
      this._drainSfxQueue();
    }
  }

  /**
   * Plays ONE clean impact sound when a gift arrives (no overlap).
   */
  playGiftArrivalSound(tierKey) {
    if (!this.unlocked) return;
    if (tierKey === "superBig" || tierKey === "big" || tierKey === "medium") {
      this.playSfx("giftExplosion", 0.88);
    } else {
      this.playSfx("rose", 0.82);
    }
  }

  /**
   * Plays ONE clean tier voice callout when the gift portrait starts drawing.
   */
  playTierCallout(tierKey) {
    if (!this.unlocked) return;
    if (tierKey === "superBig") {
      this.playSfx("calloutLegend", 1.0);
    } else if (tierKey === "big") {
      this.playSfx("calloutSuperVip", 1.0);
    } else if (tierKey === "medium") {
      this.playSfx("calloutVip", 1.0);
    } else if (tierKey === "small") {
      this.playSfx("calloutFan", 0.95);
    }
  }
}
