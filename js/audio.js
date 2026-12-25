/**
 * Mobile-Friendly Audio Controller (Desktop Standard Mode SFX & Callouts)
 * - Unlocks cleanly on the first user tap (required by iOS Safari & Android Chrome)
 * - Soft 3% default pencil ASMR volume
 * - Exact desktop gift sounds & tier callout voices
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
    this.sfxVolume = 0.55;

    this.pencilAudio = new Audio("./assets/pencil-asmr.wav");
    this.pencilAudio.loop = true;
    this.pencilAudio.volume = this.pencilVolume;
    this.pencilAudio.preload = "auto";

    this.writingAudio = new Audio("./assets/writing-name-asmr.wav");
    this.writingAudio.loop = true;
    this.writingAudio.volume = this.pencilVolume;
    this.writingAudio.preload = "auto";

    this.activeLoop = null;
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

  playSfx(name, volumeScale = 1.0) {
    if (!this.unlocked) return;
    const src = SFX_FILES[name];
    if (!src) return;
    try {
      const clip = new Audio(src);
      clip.volume = Math.max(0, Math.min(1, this.sfxVolume * volumeScale));
      clip.play().catch(() => {});
    } catch {
      // ignore playback errors
    }
  }

  /**
   * Plays the exact desktop gift impact + tier voice callout sequence.
   */
  playGiftTierSounds(tierKey) {
    if (!this.unlocked) return;
    this.playSfx("giftExplosion", 0.9);

    if (tierKey === "superBig") {
      this.playSfx("legendary", 0.85);
      window.setTimeout(() => this.playSfx("superLeyenda", 0.9), 220);
      window.setTimeout(() => this.playSfx("calloutLegend", 1.0), 380);
    } else if (tierKey === "big") {
      this.playSfx("fanfare", 0.85);
      window.setTimeout(() => this.playSfx("calloutSuperVip", 1.0), 260);
    } else if (tierKey === "medium") {
      this.playSfx("gift", 0.85);
      window.setTimeout(() => this.playSfx("calloutVip", 1.0), 220);
    } else {
      this.playSfx("rose", 0.85);
      window.setTimeout(() => this.playSfx("calloutFan", 1.0), 180);
    }
  }
}
